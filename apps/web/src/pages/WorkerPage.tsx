import { useEffect, useMemo, useState } from "react";
import { BarcodeScanner } from "../components/BarcodeScanner";
import { useOfflineQueue } from "../hooks/useOfflineQueue";
import { api, ApiError, LocationItem, OperationInput, OperationResponse, WorkerBootstrap } from "../lib/api";
import { loadWorkerSnapshot, saveWorkerSnapshot } from "../lib/offlineQueue";

const operationLabel: Record<OperationInput["type"], string> = {
  receive: "Приемка",
  putaway: "Размещение",
  pick: "Сборка",
  count: "Инвентаризация",
  transfer: "Перемещение"
};

const taskStatusLabel = {
  open: "Ожидает старта",
  in_progress: "В работе",
  completed: "Готово",
  cancelled: "Отменено"
} as const;

type LastConfirmation = {
  skuName: string;
  skuCode: string;
  quantity: number;
  type: OperationInput["type"];
  taskTitle: string | null;
  taskStatus: WorkerBootstrap["tasks"][number]["status"] | null;
  remainingQuantity: number | null;
  createdAt: string;
};

function defaultForm() {
  return {
    type: "receive" as OperationInput["type"],
    taskId: "",
    skuId: "",
    barcode: "",
    quantity: 1,
    countedQuantity: 0,
    sourceLocationId: "",
    targetLocationId: "",
    note: "",
    documentNumber: "",
    documentDate: "",
    counterparty: "",
    sourceLabel: ""
  };
}

function sourceOptionsFor(type: OperationInput["type"], locations: LocationItem[]) {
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

function targetOptionsFor(type: OperationInput["type"], locations: LocationItem[], sourceLocationId: string) {
  const active = locations.filter((location) => location.active);
  const excludingSource = active.filter((location) => location.id !== sourceLocationId);

  switch (type) {
    case "receive": {
      const receiptZones = excludingSource.filter((location) => ["receiving", "staging"].includes(location.kind));
      return receiptZones.length > 0 ? receiptZones : excludingSource;
    }
    case "putaway":
      return excludingSource.filter((location) => ["storage", "picking"].includes(location.kind));
    case "transfer":
      return excludingSource;
    case "pick":
      return excludingSource.filter((location) => ["staging", "picking", "storage"].includes(location.kind));
    case "count":
      return [];
  }
}

function taskProgressPercent(task: { plannedQuantity: number; completedQuantity: number }) {
  if (task.plannedQuantity <= 0) {
    return 0;
  }

  return Math.max(0, Math.min(100, Math.round((task.completedQuantity / task.plannedQuantity) * 100)));
}

function selectDefaultTaskId(tasks: WorkerBootstrap["tasks"]) {
  return tasks.find((task) => task.status === "in_progress")?.id ?? tasks.find((task) => task.status === "open")?.id ?? "";
}

function matchSkuSearch(query: string, skus: WorkerBootstrap["skus"]) {
  const normalized = query.trim().toLowerCase();

  if (!normalized) {
    return [];
  }

  return skus.filter((sku) => {
    const haystack = `${sku.name} ${sku.skuCode} ${sku.barcode}`.toLowerCase();
    return haystack.includes(normalized);
  });
}

export function WorkerPage() {
  const [data, setData] = useState<WorkerBootstrap | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [takingTask, setTakingTask] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [usingSnapshot, setUsingSnapshot] = useState(false);
  const [form, setForm] = useState(defaultForm());
  const [selectedTaskId, setSelectedTaskId] = useState("");
  const [skuSearch, setSkuSearch] = useState("");
  const [lastConfirmation, setLastConfirmation] = useState<LastConfirmation | null>(null);

  const load = async () => {
    try {
      setLoading(true);
      const response = await api.getWorkerBootstrap();
      setData(response);
      saveWorkerSnapshot(response);
      setUsingSnapshot(false);
      setError("");
      setSelectedTaskId((current) =>
        current && response.tasks.some((task) => task.id === current) ? current : selectDefaultTaskId(response.tasks)
      );
    } catch (requestError) {
      const snapshot = loadWorkerSnapshot();

      if (snapshot) {
        setData(snapshot);
        setUsingSnapshot(true);
        setError("");
        setSelectedTaskId((current) =>
          current && snapshot.tasks.some((task) => task.id === current) ? current : selectDefaultTaskId(snapshot.tasks)
        );
      } else {
        setError(requestError instanceof Error ? requestError.message : "Не удалось открыть рабочий режим");
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);

    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);

    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  const { queue, isSyncing, syncError, addToQueue, syncQueue } = useOfflineQueue(async () => {
    await load();
    setNotice("Оффлайн-очередь синхронизирована");
  });

  useEffect(() => {
    if (!data || !selectedTaskId) {
      return;
    }

    const task = data.tasks.find((item) => item.id === selectedTaskId);
    if (!task) {
      return;
    }

    const remainingQuantity = Math.max(task.remainingQuantity, 1);
    setForm({
      type: task.type,
      taskId: task.id,
      skuId: task.sku?.id ?? "",
      barcode: task.sku?.barcode ?? "",
      quantity: remainingQuantity,
      countedQuantity: task.plannedQuantity,
      sourceLocationId: task.sourceLocation?.id ?? "",
      targetLocationId: task.targetLocation?.id ?? "",
      note: task.note ?? "",
      documentNumber: task.metadata?.documentNumber ?? "",
      documentDate: task.metadata?.documentDate ?? "",
      counterparty: task.metadata?.counterparty ?? "",
      sourceLabel: task.metadata?.sourceLabel ?? ""
    });
    setSkuSearch("");
  }, [selectedTaskId, data]);

  const availableSourceLocations = useMemo(
    () => sourceOptionsFor(form.type, data?.locations ?? []),
    [form.type, data?.locations]
  );
  const availableTargetLocations = useMemo(
    () => targetOptionsFor(form.type, data?.locations ?? [], form.sourceLocationId),
    [form.type, data?.locations, form.sourceLocationId]
  );

  useEffect(() => {
    if (form.sourceLocationId && !availableSourceLocations.some((row) => row.id === form.sourceLocationId)) {
      setForm((current) => ({ ...current, sourceLocationId: "" }));
    }

    if (form.targetLocationId && !availableTargetLocations.some((row) => row.id === form.targetLocationId)) {
      setForm((current) => ({ ...current, targetLocationId: "" }));
    }
  }, [availableSourceLocations, availableTargetLocations, form.sourceLocationId, form.targetLocationId]);

  const matchedSku = useMemo(() => {
    if (!data) {
      return null;
    }

    return (
      data.skus.find((item) => item.id === form.skuId) ??
      data.skus.find((item) => item.barcode === form.barcode || item.skuCode === form.barcode) ??
      null
    );
  }, [data, form.skuId, form.barcode]);

  const selectedTask = data?.tasks.find((item) => item.id === selectedTaskId) ?? null;
  const unmatchedBarcode = Boolean(form.barcode.trim()) && !matchedSku;
  const taskStats = useMemo(
    () => ({
      open: (data?.tasks ?? []).filter((task) => task.status === "open").length,
      inProgress: (data?.tasks ?? []).filter((task) => task.status === "in_progress").length,
      active: (data?.tasks ?? []).filter((task) => ["open", "in_progress"].includes(task.status)).length
    }),
    [data?.tasks]
  );
  const needsTaskStart = Boolean(selectedTask && selectedTask.status === "open");
  const selectedTaskProgress = selectedTask ? taskProgressPercent(selectedTask) : 0;
  const skuMatches = useMemo(
    () =>
      matchSkuSearch(skuSearch || (unmatchedBarcode ? form.barcode : ""), data?.skus ?? [])
        .filter((sku) => sku.id !== matchedSku?.id)
        .slice(0, 6),
    [data?.skus, form.barcode, matchedSku?.id, skuSearch, unmatchedBarcode]
  );

  const resetToAdHoc = () => {
    setSelectedTaskId("");
    setForm(defaultForm());
    setSkuSearch("");
  };

  const takeTask = async () => {
    if (!selectedTask || selectedTask.status !== "open") {
      return;
    }

    try {
      setTakingTask(true);
      setError("");
      setNotice("");
      await api.updateTaskStatus(selectedTask.id, "in_progress");
      setNotice(`Задание «${selectedTask.title}» взято в работу`);
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось взять задание в работу");
    } finally {
      setTakingTask(false);
    }
  };

  const chooseSku = (sku: WorkerBootstrap["skus"][number]) => {
    setForm((current) => ({
      ...current,
      skuId: sku.id,
      barcode: sku.barcode
    }));
    setSkuSearch(sku.name);
  };

  const submit = async () => {
    setNotice("");
    setError("");

    if (needsTaskStart) {
      setError("Сначала возьмите выбранное задание в работу, затем подтверждайте товар.");
      return;
    }

    setSubmitting(true);

    const payload: OperationInput = {
      clientOperationId: crypto.randomUUID(),
      type: form.type,
      taskId: form.taskId || null,
      skuId: form.skuId || undefined,
      barcode: form.skuId ? undefined : form.barcode || undefined,
      quantity: form.type === "count" ? undefined : Number(form.quantity),
      countedQuantity: form.type === "count" ? Number(form.countedQuantity) : undefined,
      sourceLocationId: form.sourceLocationId || null,
      targetLocationId: form.targetLocationId || null,
      note: form.note,
      documentNumber: form.type === "receive" ? form.documentNumber || null : null,
      documentDate: form.type === "receive" ? form.documentDate || null : null,
      counterparty: form.type === "receive" ? form.counterparty || null : null,
      sourceLabel: form.type === "receive" ? form.sourceLabel || null : null
    };

    if (!isOnline) {
      addToQueue(payload);
      setNotice("Связь пропала. Операция сохранена в очередь и уйдет при подключении.");
      setSubmitting(false);
      return;
    }

    try {
      const response = await api.postOperation(payload);
      const quantity = payload.quantity ?? payload.countedQuantity ?? 0;
      const skuName = response.sku?.name ?? matchedSku?.name ?? "Товар";
      const skuCode = response.sku?.skuCode ?? matchedSku?.skuCode ?? (form.barcode || "Без SKU");
      const remainingQuantity = response.taskState
        ? Math.max(response.taskState.plannedQuantity - response.taskState.completedQuantity, 0)
        : null;

      setLastConfirmation({
        skuName,
        skuCode,
        quantity,
        type: payload.type,
        taskTitle: selectedTask?.title ?? null,
        taskStatus: response.taskState?.status ?? null,
        remainingQuantity,
        createdAt: response.createdAt
      });

      setNotice(
        response.taskState?.status === "completed"
          ? `Операция проведена. Задание «${selectedTask?.title ?? skuName}» закрыто.`
          : "Операция проведена"
      );

      await load();

      if (response.taskState?.status === "completed") {
        resetToAdHoc();
      }
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.status >= 400 && requestError.status < 500) {
        setError(requestError.message);
      } else {
        addToQueue(payload);
        setError(
          requestError instanceof Error
            ? `${requestError.message}. Мы сохранили действие в очередь, чтобы не потерять факт операции.`
            : "Операция сохранена в оффлайн-очередь"
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page-stack">
      <section className="page-hero surface-hero">
        <div className="hero-main">
          <div className="brand-kicker">Моя смена</div>
          <h2>Три шага на смену: взять задачу, подтвердить товар, закрыть факт</h2>
          <p className="hero-text">
            Экран держит в фокусе только рабочий минимум: активные задания, быстрый поиск товара и понятный прогресс по каждому подтверждению.
          </p>
        </div>
        <div className="hero-side">
          <div className="mini-metric-stack">
            <div className="mini-metric"><span>Активно</span><strong>{taskStats.active}</strong></div>
            <div className="mini-metric"><span>В работе</span><strong>{taskStats.inProgress}</strong></div>
            <div className="mini-metric"><span>В очереди</span><strong>{queue.length}</strong></div>
          </div>
        </div>
      </section>

      {notice ? <div className="notice success">{notice}</div> : null}
      {error ? <div className="notice error">{error}</div> : null}
      {syncError ? <div className="notice warning">{syncError}</div> : null}
      {usingSnapshot ? <div className="notice warning">Связь недоступна. На экране последний сохраненный снимок рабочей смены.</div> : null}

      <section className="worker-stage">
        <article className="surface-card">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Шаг 1</div>
              <h3>Выберите и возьмите задачу</h3>
            </div>
            <button type="button" className="ghost-button" onClick={resetToAdHoc}>
              Ad hoc
            </button>
          </div>

          {loading ? <div className="empty-state">Загружаем рабочий лист...</div> : null}

          {!loading && (data?.tasks.length ?? 0) === 0 ? (
            <div className="empty-state">В рабочем листе пока нет активных задач. Ниже можно провести ad hoc операцию вручную.</div>
          ) : (
            <div className="task-selector-list">
              {data?.tasks.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  className={selectedTaskId === task.id ? "task-selector active" : "task-selector"}
                  onClick={() => setSelectedTaskId(task.id)}
                >
                  <div className="task-selector-copy">
                    <strong>{task.title}</strong>
                    <div className="muted">
                      {task.sku?.name ?? "Без товара"} · {task.sourceLocation?.code ?? "—"} → {task.targetLocation?.code ?? "—"}
                    </div>
                    <div className="inventory-meta">
                      <span>{taskStatusLabel[task.status]}</span>
                      <span>Осталось: {task.remainingQuantity}</span>
                    </div>
                    <div className="task-progress">
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${taskProgressPercent(task)}%` }} />
                      </div>
                    </div>
                  </div>
                  <span className="badge neutral">{operationLabel[task.type]}</span>
                </button>
              ))}
            </div>
          )}

          {selectedTask ? (
            <div className="selected-task-card">
              <div className="section-heading">
                <div>
                  <strong>{selectedTask.title}</strong>
                  <div className="inventory-meta">
                    <span>{taskStatusLabel[selectedTask.status]}</span>
                    <span>Подтверждено: {selectedTask.completedQuantity}</span>
                    <span>Осталось: {selectedTask.remainingQuantity}</span>
                  </div>
                </div>
                <span className={`badge ${selectedTask.status === "in_progress" ? "warning" : "neutral"}`}>
                  {selectedTaskProgress}%
                </span>
              </div>

              <div className="task-progress">
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${selectedTaskProgress}%` }} />
                </div>
              </div>

              {selectedTask.metadata?.documentNumber ? (
                <div className="inventory-meta">
                  <span>Документ: {selectedTask.metadata.documentNumber}</span>
                  {selectedTask.metadata.documentDate ? <span>Дата: {selectedTask.metadata.documentDate}</span> : null}
                  {selectedTask.metadata.counterparty ? <span>{selectedTask.metadata.counterparty}</span> : null}
                </div>
              ) : null}

              {selectedTask.status === "open" ? (
                <div className="action-row">
                  <button type="button" className="primary-button" onClick={() => void takeTask()} disabled={takingTask}>
                    {takingTask ? "Берем..." : "Взять задачу в работу"}
                  </button>
                  <small className="field-hint">После старта экран откроет подтверждение товара и не даст потерять прогресс.</small>
                </div>
              ) : null}
            </div>
          ) : null}
        </article>

        <article className="surface-card form-surface">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Шаг 2</div>
              <h3>Подтвердите товар и действие</h3>
            </div>
            {matchedSku ? <span className="badge success">{matchedSku.name}</span> : null}
          </div>

          {needsTaskStart ? (
            <div className="selected-task-card warning">
              <strong>Сначала возьмите задачу</strong>
              <div className="muted">Это фиксирует начало работы и показывает смене, что задача уже занята вами.</div>
            </div>
          ) : null}

          <div className="worker-form-grid">
            <label className="field">
              <span>Тип операции</span>
              <select className="input" value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value as OperationInput["type"] })}>
                <option value="receive">Приемка</option>
                <option value="putaway">Размещение</option>
                <option value="pick">Сборка</option>
                <option value="count">Инвентаризация</option>
                <option value="transfer">Перемещение</option>
              </select>
            </label>

            <label className="field">
              <span>Задание</span>
              <select className="input" value={selectedTaskId} onChange={(event) => setSelectedTaskId(event.target.value)}>
                <option value="">Без привязки</option>
                {data?.tasks.map((task) => (
                  <option key={task.id} value={task.id}>
                    {task.title}
                  </option>
                ))}
              </select>
            </label>

            <label className="field field-wide">
              <span>Штрихкод или код товара</span>
              <input
                className="input"
                value={form.barcode}
                onChange={(event) => setForm({ ...form, barcode: event.target.value, skuId: "" })}
                placeholder="Сканируйте камерой или введите вручную"
              />
              <small className="field-hint">Если скан не сработал, ниже можно выбрать товар поиском по названию, SKU или штрихкоду.</small>
            </label>

            <div className="field field-wide">
              <BarcodeScanner
                onDetected={(value) =>
                  setForm((previous) => ({
                    ...previous,
                    barcode: value,
                    skuId: ""
                  }))
                }
              />
            </div>

            <label className="field field-wide">
              <span>Быстрый поиск товара</span>
              <input
                className="input"
                value={skuSearch}
                onChange={(event) => setSkuSearch(event.target.value)}
                placeholder="Например кружка, BOX-001 или 4607000010011"
              />
            </label>

            {skuMatches.length > 0 ? (
              <div className="quick-pick-grid">
                {skuMatches.map((sku) => (
                  <button key={sku.id} type="button" className="ghost-button quick-pick-button" onClick={() => chooseSku(sku)}>
                    <strong>{sku.name}</strong>
                    <small>{sku.skuCode} · {sku.barcode}</small>
                  </button>
                ))}
              </div>
            ) : null}

            {form.type === "receive" ? (
              <>
                <label className="field">
                  <span>Количество</span>
                  <input className="input" type="number" min={1} value={form.quantity} onChange={(event) => setForm({ ...form, quantity: Number(event.target.value) })} />
                </label>
                <label className="field">
                  <span>Номер документа</span>
                  <input className="input" value={form.documentNumber} onChange={(event) => setForm({ ...form, documentNumber: event.target.value })} placeholder="Пусто = приемка без документа" />
                </label>
                <label className="field">
                  <span>Дата документа</span>
                  <input className="input" type="date" value={form.documentDate} onChange={(event) => setForm({ ...form, documentDate: event.target.value })} />
                </label>
                <label className="field">
                  <span>Контрагент</span>
                  <input className="input" value={form.counterparty} onChange={(event) => setForm({ ...form, counterparty: event.target.value })} placeholder="Поставщик" />
                </label>
                <label className="field">
                  <span>Источник поставки</span>
                  <input className="input" value={form.sourceLabel} onChange={(event) => setForm({ ...form, sourceLabel: event.target.value })} placeholder="Машина, рампа, курьер" />
                </label>
              </>
            ) : form.type === "count" ? (
              <label className="field">
                <span>Фактическое количество</span>
                <input className="input" type="number" min={0} value={form.countedQuantity} onChange={(event) => setForm({ ...form, countedQuantity: Number(event.target.value) })} />
              </label>
            ) : (
              <label className="field">
                <span>Количество</span>
                <input className="input" type="number" min={1} value={form.quantity} onChange={(event) => setForm({ ...form, quantity: Number(event.target.value) })} />
              </label>
            )}

            {availableSourceLocations.length > 0 ? (
              <label className="field">
                <span>Откуда</span>
                <select className="input" value={form.sourceLocationId} onChange={(event) => setForm({ ...form, sourceLocationId: event.target.value })}>
                  <option value="">Не указано</option>
                  {availableSourceLocations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.code} · {location.zone}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            {availableTargetLocations.length > 0 ? (
              <label className="field">
                <span>Куда</span>
                <select className="input" value={form.targetLocationId} onChange={(event) => setForm({ ...form, targetLocationId: event.target.value })}>
                  <option value="">Не указано</option>
                  {availableTargetLocations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.code} · {location.zone}
                    </option>
                  ))}
                </select>
                <small className="field-hint">
                  {form.type === "putaway"
                    ? "Для размещения доступны только активные адреса хранения."
                    : "Список автоматически очищен от неактивных и неподходящих адресов."}
                </small>
              </label>
            ) : null}

            <label className="field field-wide">
              <span>Комментарий</span>
              <textarea className="textarea" value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} placeholder="Повреждена упаковка, частичное размещение, нужен разбор" />
            </label>
          </div>

          {matchedSku ? (
            <div className="selected-task-card">
              <strong>Найден товар: {matchedSku.name}</strong>
              <div className="inventory-meta">
                <span>SKU: {matchedSku.skuCode}</span>
                <span>Штрихкод: {matchedSku.barcode}</span>
                <span>Остаток: {matchedSku.totalQuantity} {matchedSku.unit}</span>
              </div>
            </div>
          ) : null}

          {unmatchedBarcode ? (
            <div className="selected-task-card warning">
              <strong>Код пока не распознан</strong>
              <div className="muted">Проверьте скан или выберите товар поиском. Если это не сетевой сбой, система вернет понятную бизнес-ошибку и не сложит ее в очередь.</div>
            </div>
          ) : null}

          {availableTargetLocations.length > 0 ? (
            <div className="selected-task-card">
              <strong>Быстрый выбор целевой ячейки</strong>
              <div className="action-row">
                {availableTargetLocations.slice(0, 5).map((location) => (
                  <button key={location.id} type="button" className="ghost-button" onClick={() => setForm({ ...form, targetLocationId: location.id })}>
                    {location.code}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <button className="primary-button primary-button-wide sticky-action" onClick={() => void submit()} disabled={submitting || needsTaskStart}>
            {needsTaskStart
              ? "Сначала взять задачу"
              : submitting
                ? "Проводим..."
                : selectedTask && selectedTask.remainingQuantity <= form.quantity
                  ? "Подтвердить и закрыть задачу"
                  : "Подтвердить операцию"}
          </button>
        </article>
      </section>

      <section className="surface-card">
        <div className="section-heading">
          <div>
            <div className="panel-kicker">Шаг 3</div>
            <h3>Что уже подтверждено</h3>
          </div>
          <span className="badge neutral">{lastConfirmation ? "Есть новое подтверждение" : "Ждем действие"}</span>
        </div>

        {lastConfirmation ? (
          <div className="selected-task-card success">
            <strong>{lastConfirmation.taskTitle ?? `${operationLabel[lastConfirmation.type]} без задания`}</strong>
            <div className="inventory-meta">
              <span>{lastConfirmation.skuName}</span>
              <span>{lastConfirmation.skuCode}</span>
              <span>Подтверждено: {lastConfirmation.quantity}</span>
            </div>
            <div className="inventory-meta">
              <span>Время: {new Date(lastConfirmation.createdAt).toLocaleString("ru-RU")}</span>
              {lastConfirmation.remainingQuantity != null ? <span>Осталось: {lastConfirmation.remainingQuantity}</span> : null}
              {lastConfirmation.taskStatus ? <span>Статус: {taskStatusLabel[lastConfirmation.taskStatus]}</span> : null}
            </div>
          </div>
        ) : (
          <div className="empty-state">После подтверждения здесь сразу появится последняя проведенная операция и остаток по задаче.</div>
        )}
      </section>

      <section className="surface-card">
        <div className="section-heading">
          <div>
            <div className="panel-kicker">Оффлайн-очередь</div>
            <h3>Что уйдет автоматически при связи</h3>
          </div>
          <button className="ghost-button" onClick={() => void syncQueue()} disabled={isSyncing || queue.length === 0}>
            {isSyncing ? "Синхронизация..." : "Отправить сейчас"}
          </button>
        </div>

        {queue.length === 0 ? (
          <div className="empty-state">Очередь пуста. Все подтвержденные действия уже синхронизированы.</div>
        ) : (
          <div className="stack-list">
            {queue.map((item) => (
              <div key={item.clientId} className="data-row">
                <div>
                  <strong>{operationLabel[item.payload.type]}</strong>
                  <div className="muted">{new Date(item.createdAt).toLocaleString("ru-RU")}</div>
                </div>
                <div className="value-pair">
                  <span>{item.payload.barcode ?? item.payload.skuId ?? "Без SKU"}</span>
                  <small>{item.payload.quantity ?? item.payload.countedQuantity ?? 0} шт</small>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
