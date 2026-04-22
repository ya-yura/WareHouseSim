import { FormEvent, useEffect, useMemo, useState } from "react";
import { api, LocationItem, SkuItem, TaskItem, UserItem } from "../lib/api";
import { useSession } from "../lib/session";

const taskTypeLabel: Record<TaskItem["type"], string> = {
  receive: "Приемка",
  putaway: "Размещение",
  pick: "Сборка",
  count: "Инвентаризация",
  transfer: "Перемещение"
};

const taskStatusLabel: Record<TaskItem["status"], string> = {
  open: "Ожидает",
  in_progress: "В работе",
  completed: "Готово",
  cancelled: "Отменено"
};

const taskPriorityLabel: Record<TaskItem["priority"], string> = {
  high: "Срочно",
  normal: "Планово",
  low: "Низкий приоритет"
};

function taskProgressPercent(task: Pick<TaskItem, "plannedQuantity" | "completedQuantity">) {
  if (task.plannedQuantity <= 0) {
    return 0;
  }

  return Math.max(0, Math.min(100, Math.round((task.completedQuantity / task.plannedQuantity) * 100)));
}

function targetOptionsFor(type: TaskItem["type"], locations: LocationItem[], sourceLocationId: string) {
  const active = locations.filter((location) => location.active);
  const byKind = (kinds: Array<LocationItem["kind"]>) =>
    active.filter((location) => kinds.includes(location.kind) && location.id !== sourceLocationId);

  switch (type) {
    case "receive":
      return byKind(["receiving", "staging"]).length > 0 ? byKind(["receiving", "staging"]) : active;
    case "putaway":
      return byKind(["storage", "picking"]);
    case "transfer":
      return active.filter((location) => location.id !== sourceLocationId);
    case "pick":
      return byKind(["staging", "picking", "storage"]);
    case "count":
      return [];
  }
}

function sourceOptionsFor(type: TaskItem["type"], locations: LocationItem[]) {
  const active = locations.filter((location) => location.active);

  switch (type) {
    case "receive":
      return [];
    case "putaway":
      return active.filter((location) => ["receiving", "staging"].includes(location.kind));
    case "transfer":
      return active;
    case "pick":
      return active.filter((location) => ["storage", "picking", "staging"].includes(location.kind));
    case "count":
      return active;
  }
}

function statusBadgeTone(status: TaskItem["status"]) {
  switch (status) {
    case "completed":
      return "success";
    case "in_progress":
      return "warning";
    case "cancelled":
      return "danger";
    default:
      return "neutral";
  }
}

export function TasksPage() {
  const { user } = useSession();
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [skus, setSkus] = useState<SkuItem[]>([]);
  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [taskForm, setTaskForm] = useState({
    type: "receive" as TaskItem["type"],
    title: "",
    note: "",
    priority: "normal" as TaskItem["priority"],
    skuId: "",
    sourceLocationId: "",
    targetLocationId: "",
    plannedQuantity: 1,
    assignedTo: "",
    documentNumber: "",
    documentDate: "",
    counterparty: "",
    sourceLabel: ""
  });

  const load = async () => {
    try {
      setLoading(true);
      setError("");
      const taskRows = await api.getTasks({ status: statusFilter || undefined });
      setTasks(taskRows);

      if (user?.role !== "worker") {
        const [skuRows, locationRows, userRows] = await Promise.all([
          api.getSkus(),
          api.getLocations(),
          api.getUsers()
        ]);
        setSkus(skuRows.filter((item) => item.active));
        setLocations(locationRows);
        setUsers(userRows.filter((row) => row.status === "active"));
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось загрузить задания");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [statusFilter, user?.role]);

  const availableSourceLocations = useMemo(
    () => sourceOptionsFor(taskForm.type, locations),
    [taskForm.type, locations]
  );
  const availableTargetLocations = useMemo(
    () => targetOptionsFor(taskForm.type, locations, taskForm.sourceLocationId),
    [taskForm.type, locations, taskForm.sourceLocationId]
  );

  useEffect(() => {
    if (taskForm.sourceLocationId && !availableSourceLocations.some((row) => row.id === taskForm.sourceLocationId)) {
      setTaskForm((current) => ({ ...current, sourceLocationId: "" }));
    }

    if (taskForm.targetLocationId && !availableTargetLocations.some((row) => row.id === taskForm.targetLocationId)) {
      setTaskForm((current) => ({ ...current, targetLocationId: "" }));
    }
  }, [availableSourceLocations, availableTargetLocations, taskForm.sourceLocationId, taskForm.targetLocationId]);

  const taskSummary = useMemo(
    () => ({
      open: tasks.filter((task) => task.status === "open").length,
      inProgress: tasks.filter((task) => task.status === "in_progress").length,
      completed: tasks.filter((task) => task.status === "completed").length,
      cancelled: tasks.filter((task) => task.status === "cancelled").length
    }),
    [tasks]
  );

  const submitTask = async (event: FormEvent) => {
    event.preventDefault();

    try {
      await api.createTask({
        ...taskForm,
        skuId: taskForm.skuId || null,
        sourceLocationId: taskForm.sourceLocationId || null,
        targetLocationId: taskForm.targetLocationId || null,
        assignedTo: taskForm.assignedTo || null,
        documentNumber: taskForm.documentNumber || null,
        documentDate: taskForm.documentDate || null,
        counterparty: taskForm.counterparty || null,
        sourceLabel: taskForm.sourceLabel || null
      });
      setTaskForm({
        type: "receive",
        title: "",
        note: "",
        priority: "normal",
        skuId: "",
        sourceLocationId: "",
        targetLocationId: "",
        plannedQuantity: 1,
        assignedTo: "",
        documentNumber: "",
        documentDate: "",
        counterparty: "",
        sourceLabel: ""
      });
      setNotice("Задание добавлено в смену");
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось создать задание");
    }
  };

  const updateStatus = async (taskId: string, status: TaskItem["status"]) => {
    try {
      await api.updateTaskStatus(taskId, status);
      setNotice(
        status === "in_progress"
          ? "Задание переведено в работу"
          : status === "cancelled"
            ? "Задание отменено"
            : "Статус задания обновлен"
      );
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось обновить статус");
    }
  };

  return (
    <div className="page-stack">
      <section className="page-hero surface-hero">
        <div className="hero-main">
          <div className="brand-kicker">{user?.role === "worker" ? "Мои задания" : "Операции смены"}</div>
          <h2>{user?.role === "worker" ? "Быстрый обзор того, что уже взято и что осталось сделать" : "Поток задач с понятным жизненным циклом и прогрессом"}</h2>
          <p className="hero-text">
            {user?.role === "worker"
              ? "Сначала взять задачу, потом подтвердить товар в «Моя смена», затем сразу увидеть, что уже закрыто и что осталось."
              : "Owner и администратор управляют потоком, а кладовщик видит только рабочий минимум и не теряется в служебных статусах."}
          </p>
        </div>
        <div className="hero-side">
          <div className="mini-metric-stack">
            <div className="mini-metric"><span>Ожидает</span><strong>{taskSummary.open}</strong></div>
            <div className="mini-metric"><span>В работе</span><strong>{taskSummary.inProgress}</strong></div>
            <div className="mini-metric"><span>Готово</span><strong>{taskSummary.completed}</strong></div>
            <div className="mini-metric"><span>Отменено</span><strong>{taskSummary.cancelled}</strong></div>
          </div>
        </div>
      </section>

      {error ? <div className="notice error">{error}</div> : null}
      {notice ? <div className="notice success">{notice}</div> : null}

      <section className="surface-card toolbar-card">
        <label className="field compact">
          <span>Показывать</span>
          <select className="input" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="">Все задания</option>
            <option value="open">Только ожидающие</option>
            <option value="in_progress">Только в работе</option>
            <option value="completed">Только завершенные</option>
            <option value="cancelled">Только отмененные</option>
          </select>
          <small className="field-hint">Фильтр перестраивает список сразу, без перезагрузки экрана.</small>
        </label>
        <button className="primary-button" onClick={() => void load()}>
          {user?.role === "worker" ? "Обновить смену" : "Обновить список"}
        </button>
      </section>

      {user?.role !== "worker" ? (
        <form className="surface-card form-surface" onSubmit={(event) => void submitTask(event)}>
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Новая задача</div>
              <h3>Поставить inbound, сборку или перемещение в смену</h3>
            </div>
          </div>

          <div className="form-grid">
            <label className="field">
              <span>Тип операции</span>
              <select className="input" value={taskForm.type} onChange={(event) => setTaskForm({ ...taskForm, type: event.target.value as TaskItem["type"] })}>
                <option value="receive">Приемка</option>
                <option value="putaway">Размещение</option>
                <option value="pick">Сборка</option>
                <option value="count">Инвентаризация</option>
                <option value="transfer">Перемещение</option>
              </select>
            </label>

            <label className="field">
              <span>Приоритет</span>
              <select className="input" value={taskForm.priority} onChange={(event) => setTaskForm({ ...taskForm, priority: event.target.value as TaskItem["priority"] })}>
                <option value="high">Высокий</option>
                <option value="normal">Нормальный</option>
                <option value="low">Низкий</option>
              </select>
            </label>

            <label className="field">
              <span>Товар</span>
              <select className="input" value={taskForm.skuId} onChange={(event) => setTaskForm({ ...taskForm, skuId: event.target.value })}>
                <option value="">Без товара</option>
                {skus.map((sku) => (
                  <option key={sku.id} value={sku.id}>
                    {sku.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Исполнитель</span>
              <select className="input" value={taskForm.assignedTo} onChange={(event) => setTaskForm({ ...taskForm, assignedTo: event.target.value })}>
                <option value="">Без назначения</option>
                {users.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.fullName}
                  </option>
                ))}
              </select>
            </label>

            {availableSourceLocations.length > 0 ? (
              <label className="field">
                <span>Откуда</span>
                <select className="input" value={taskForm.sourceLocationId} onChange={(event) => setTaskForm({ ...taskForm, sourceLocationId: event.target.value })}>
                  <option value="">Не указано</option>
                  {availableSourceLocations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.code}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            {availableTargetLocations.length > 0 ? (
              <label className="field">
                <span>Куда</span>
                <select className="input" value={taskForm.targetLocationId} onChange={(event) => setTaskForm({ ...taskForm, targetLocationId: event.target.value })}>
                  <option value="">Не указано</option>
                  {availableTargetLocations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.code} · {location.zone}
                    </option>
                  ))}
                </select>
                <small className="field-hint">
                  {taskForm.type === "putaway"
                    ? "Для размещения доступны только активные адреса хранения."
                    : "Список уже отфильтрован под выбранный тип операции."}
                </small>
              </label>
            ) : null}

            <label className="field">
              <span>Количество</span>
              <input
                className="input"
                type="number"
                min={1}
                value={taskForm.plannedQuantity}
                onChange={(event) => setTaskForm({ ...taskForm, plannedQuantity: Number(event.target.value) })}
              />
            </label>

            {taskForm.type === "receive" ? (
              <>
                <label className="field">
                  <span>Номер документа</span>
                  <input className="input" value={taskForm.documentNumber} onChange={(event) => setTaskForm({ ...taskForm, documentNumber: event.target.value })} placeholder="Оставьте пустым для приемки без документа" />
                </label>
                <label className="field">
                  <span>Дата документа</span>
                  <input className="input" type="date" value={taskForm.documentDate} onChange={(event) => setTaskForm({ ...taskForm, documentDate: event.target.value })} />
                </label>
                <label className="field">
                  <span>Контрагент</span>
                  <input className="input" value={taskForm.counterparty} onChange={(event) => setTaskForm({ ...taskForm, counterparty: event.target.value })} placeholder="Поставщик или отправитель" />
                </label>
                <label className="field">
                  <span>Источник поставки</span>
                  <input className="input" value={taskForm.sourceLabel} onChange={(event) => setTaskForm({ ...taskForm, sourceLabel: event.target.value })} placeholder="Машина, рампа, курьер" />
                </label>
              </>
            ) : null}

            <label className="field field-wide">
              <span>Название задания</span>
              <input className="input" value={taskForm.title} onChange={(event) => setTaskForm({ ...taskForm, title: event.target.value })} placeholder="Например Собрать кружки в PACK-01 или Разместить из RCV-01 в A-02-01" />
            </label>

            <label className="field field-wide">
              <span>Комментарий для смены</span>
              <textarea className="textarea" value={taskForm.note} onChange={(event) => setTaskForm({ ...taskForm, note: event.target.value })} placeholder="Что важно учесть: приоритет, комплектность, нюансы адреса или отборочного маршрута" />
            </label>
          </div>

          <button className="primary-button primary-button-wide" type="submit">
            Добавить в смену
          </button>
        </form>
      ) : null}

      <section className="task-feed">
        {loading ? <div className="surface-card">Загружаем задания смены...</div> : null}

        {!loading && tasks.length === 0 ? (
          <div className="surface-card empty-state">Заданий по текущему фильтру нет. Контур выглядит спокойно.</div>
        ) : null}

        {!loading &&
          tasks.map((task) => {
            const progress = taskProgressPercent(task);

            return (
              <article key={task.id} className="task-surface">
                <div className="section-heading">
                  <div>
                    <div className="panel-kicker">{taskTypeLabel[task.type]}</div>
                    <h3>{task.title}</h3>
                  </div>
                  <span className={`badge ${statusBadgeTone(task.status)}`}>
                    {taskStatusLabel[task.status]}
                  </span>
                </div>

                <div className="task-info-grid">
                  <span>Товар: {task.sku?.name ?? "Не указан"}</span>
                  <span>Откуда: {task.sourceLocation?.code ?? "—"}</span>
                  <span>Куда: {task.targetLocation?.code ?? "—"}</span>
                  <span>План: {task.plannedQuantity}</span>
                  <span>Сделано: {task.completedQuantity}</span>
                  <span>Осталось: {task.remainingQuantity}</span>
                  <span>Приоритет: {taskPriorityLabel[task.priority]}</span>
                  {task.assignee?.fullName ? <span>Исполнитель: {task.assignee.fullName}</span> : <span>Исполнитель: не назначен</span>}
                </div>

                <div className="task-progress">
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${progress}%` }} />
                  </div>
                  <small className="field-hint">Прогресс: {progress}%</small>
                </div>

                {task.metadata?.documentNumber ? (
                  <div className="inventory-meta">
                    <span>Документ: {task.metadata.documentNumber}</span>
                    {task.metadata.documentDate ? <span>Дата: {task.metadata.documentDate}</span> : null}
                    {task.metadata.counterparty ? <span>Контрагент: {task.metadata.counterparty}</span> : null}
                  </div>
                ) : task.type === "receive" ? (
                  <small className="field-hint">Приемка без документа, ad hoc inbound flow.</small>
                ) : null}

                {task.note ? <p className="muted">{task.note}</p> : null}
                {task.status === "cancelled" ? <div className="notice warning">Задание снято из работы. Для продолжения потребуется новое активное задание.</div> : null}

                <div className="action-row">
                  {task.status === "open" ? (
                    <button className="ghost-button" onClick={() => void updateStatus(task.id, "in_progress")}>
                      Взять в работу
                    </button>
                  ) : null}

                  {user?.role !== "worker" && task.status === "in_progress" ? (
                    <button className="primary-button" onClick={() => void updateStatus(task.id, "completed")}>
                      Пометить как готово
                    </button>
                  ) : null}

                  {user?.role !== "worker" && ["open", "in_progress"].includes(task.status) ? (
                    <button className="ghost-button" onClick={() => void updateStatus(task.id, "cancelled")}>
                      Отменить
                    </button>
                  ) : null}

                  {user?.role === "worker" && task.status === "in_progress" ? (
                    <button className="primary-button" onClick={() => window.location.assign("/worker")}>
                      Открыть в моей смене
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
      </section>
    </div>
  );
}
