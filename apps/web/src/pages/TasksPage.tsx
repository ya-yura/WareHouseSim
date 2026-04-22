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
  completed: "Готово"
};

const taskPriorityLabel: Record<TaskItem["priority"], string> = {
  high: "Срочно",
  normal: "Планово",
  low: "Низкий приоритет"
};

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
    assignedTo: ""
  });

  const load = async () => {
    try {
      setLoading(true);
      const taskRows = await api.getTasks({ status: statusFilter || undefined });
      setTasks(taskRows);

      if (user?.role !== "worker") {
        const [skuRows, locationRows, userRows] = await Promise.all([
          api.getSkus(),
          api.getLocations(),
          api.getUsers()
        ]);
        setSkus(skuRows);
        setLocations(locationRows);
        setUsers(userRows);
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

  const taskSummary = useMemo(
    () => ({
      open: tasks.filter((task) => task.status === "open").length,
      inProgress: tasks.filter((task) => task.status === "in_progress").length,
      completed: tasks.filter((task) => task.status === "completed").length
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
        assignedTo: taskForm.assignedTo || null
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
        assignedTo: ""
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
      setNotice("Статус задания обновлен");
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось обновить статус");
    }
  };

  return (
    <div className="page-stack">
      <section className="page-hero surface-hero">
        <div className="hero-main">
          <div className="brand-kicker">Операции смены</div>
          <h2>{user?.role === "worker" ? "Ваш список действий на смену" : "Работа, которую команда видит без созвонов"}</h2>
          <p className="hero-text">
            Каждое задание описывает конкретный следующий шаг: что сделать, с каким товаром и между какими зонами.
          </p>
        </div>
        <div className="hero-side">
          <div className="mini-metric-stack">
            <div className="mini-metric">
              <span>Ожидает</span>
              <strong>{taskSummary.open}</strong>
            </div>
            <div className="mini-metric">
              <span>В работе</span>
              <strong>{taskSummary.inProgress}</strong>
            </div>
            <div className="mini-metric">
              <span>Готово</span>
              <strong>{taskSummary.completed}</strong>
            </div>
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
          </select>
          <small className="field-hint">Фильтр перестраивает список сразу, без перезагрузки экрана.</small>
        </label>
        <button className="primary-button" onClick={() => void load()}>
          Обновить список
        </button>
      </section>

      {user?.role !== "worker" ? (
        <form className="surface-card form-surface" onSubmit={(event) => void submitTask(event)}>
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Новая задача</div>
              <h3>Поставить операцию в смену</h3>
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

            <label className="field">
              <span>Откуда</span>
              <select className="input" value={taskForm.sourceLocationId} onChange={(event) => setTaskForm({ ...taskForm, sourceLocationId: event.target.value })}>
                <option value="">Не указано</option>
                {locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.code}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Куда</span>
              <select className="input" value={taskForm.targetLocationId} onChange={(event) => setTaskForm({ ...taskForm, targetLocationId: event.target.value })}>
                <option value="">Не указано</option>
                {locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.code}
                  </option>
                ))}
              </select>
            </label>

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

            <label className="field field-wide">
              <span>Название задания</span>
              <input
                className="input"
                value={taskForm.title}
                onChange={(event) => setTaskForm({ ...taskForm, title: event.target.value })}
                placeholder="Например Разместить коробки из приемки в A-01"
              />
              <small className="field-hint">Заголовок должен звучать как понятное действие, а не как служебная запись.</small>
            </label>

            <label className="field field-wide">
              <span>Комментарий для смены</span>
              <textarea
                className="textarea"
                value={taskForm.note}
                onChange={(event) => setTaskForm({ ...taskForm, note: event.target.value })}
                placeholder="Что важно учесть: приоритет клиента, пометку по партии, особенности упаковки"
              />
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
          <div className="surface-card empty-state">Заданий по текущему фильтру нет. Список выглядит чисто.</div>
        ) : null}

        {!loading &&
          tasks.map((task) => (
            <article key={task.id} className="task-surface">
              <div className="section-heading">
                <div>
                  <div className="panel-kicker">{taskTypeLabel[task.type]}</div>
                  <h3>{task.title}</h3>
                </div>
                <span
                  className={`badge ${
                    task.status === "completed" ? "success" : task.status === "in_progress" ? "warning" : "neutral"
                  }`}
                >
                  {taskStatusLabel[task.status]}
                </span>
              </div>

              <div className="task-info-grid">
                <span>Товар: {task.sku?.name ?? "Не указан"}</span>
                <span>Откуда: {task.sourceLocation?.code ?? "—"}</span>
                <span>Куда: {task.targetLocation?.code ?? "—"}</span>
                <span>План: {task.plannedQuantity}</span>
                <span>Сделано: {task.completedQuantity}</span>
                <span>Приоритет: {taskPriorityLabel[task.priority]}</span>
              </div>

              {task.note ? <p className="muted">{task.note}</p> : null}

              <div className="action-row">
                {task.status !== "in_progress" ? (
                  <button className="ghost-button" onClick={() => void updateStatus(task.id, "in_progress")}>
                    Взять в работу
                  </button>
                ) : null}
                {task.status !== "completed" ? (
                  <button className="primary-button" onClick={() => void updateStatus(task.id, "completed")}>
                    Пометить как готово
                  </button>
                ) : null}
              </div>
            </article>
          ))}
      </section>
    </div>
  );
}
