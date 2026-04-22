import { useEffect, useMemo, useState } from "react";
import { BarcodeScanner } from "../components/BarcodeScanner";
import { useOfflineQueue } from "../hooks/useOfflineQueue";
import { api, OperationInput, WorkerBootstrap } from "../lib/api";
import { loadWorkerSnapshot, saveWorkerSnapshot } from "../lib/offlineQueue";

const operationLabel: Record<OperationInput["type"], string> = {
  receive: "Приемка",
  putaway: "Размещение",
  pick: "Сборка",
  count: "Инвентаризация",
  transfer: "Перемещение"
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
    note: ""
  };
}

export function WorkerPage() {
  const [data, setData] = useState<WorkerBootstrap | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [usingSnapshot, setUsingSnapshot] = useState(false);
  const [form, setForm] = useState(defaultForm());
  const [selectedTaskId, setSelectedTaskId] = useState("");

  const load = async () => {
    try {
      setLoading(true);
      const response = await api.getWorkerBootstrap();
      setData(response);
      saveWorkerSnapshot(response);
      setUsingSnapshot(false);
      setError("");
    } catch (requestError) {
      const snapshot = loadWorkerSnapshot();

      if (snapshot) {
        setData(snapshot);
        setUsingSnapshot(true);
        setError("");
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

    const remainingQuantity = Math.max(task.plannedQuantity - task.completedQuantity, 1);
    setForm({
      type: task.type,
      taskId: task.id,
      skuId: task.sku?.id ?? "",
      barcode: task.sku?.barcode ?? "",
      quantity: remainingQuantity,
      countedQuantity: task.plannedQuantity,
      sourceLocationId: task.sourceLocation?.id ?? "",
      targetLocationId: task.targetLocation?.id ?? "",
      note: task.note ?? ""
    });
  }, [selectedTaskId, data]);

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

  const submit = async () => {
    setNotice("");
    setError("");

    const payload: OperationInput = {
      type: form.type,
      taskId: form.taskId || null,
      skuId: form.skuId || undefined,
      barcode: form.skuId ? undefined : form.barcode || undefined,
      quantity: form.type === "count" ? undefined : Number(form.quantity),
      countedQuantity: form.type === "count" ? Number(form.countedQuantity) : undefined,
      sourceLocationId: form.sourceLocationId || null,
      targetLocationId: form.targetLocationId || null,
      note: form.note
    };

    if (!isOnline) {
      addToQueue(payload);
      setNotice("Связь пропала. Операция сохранена в очередь и уйдет при подключении.");
      return;
    }

    try {
      await api.postOperation(payload);
      setNotice("Операция проведена");
      await load();
    } catch (requestError) {
      addToQueue(payload);
      setError(
        requestError instanceof Error
          ? `${requestError.message}. Мы сохранили операцию в очередь, чтобы не потерять действие.`
          : "Операция сохранена в оффлайн-очередь"
      );
    }
  };

  const selectedTask = data?.tasks.find((item) => item.id === selectedTaskId) ?? null;
  const unmatchedBarcode = Boolean(form.barcode.trim()) && !matchedSku;

  return (
    <div className="page-stack">
      <section className="page-hero surface-hero">
        <div className="hero-main">
          <div className="brand-kicker">Мобильный режим</div>
          <h2>Один экран для действия на месте</h2>
          <p className="hero-text">
            Логика экрана предельно простая: выбрать задачу, проверить товар, подтвердить действие. Если связь
            пропала, работа не теряется.
          </p>
        </div>
        <div className="hero-side">
          <div className="mini-metric-stack">
            <div className="mini-metric">
              <span>Статус связи</span>
              <strong>{isOnline ? "Онлайн" : "Оффлайн"}</strong>
            </div>
            <div className="mini-metric">
              <span>В очереди</span>
              <strong>{queue.length}</strong>
            </div>
          </div>
        </div>
      </section>

      {notice ? <div className="notice success">{notice}</div> : null}
      {error ? <div className="notice error">{error}</div> : null}
      {syncError ? <div className="notice error">{syncError}</div> : null}
      {usingSnapshot ? (
        <div className="notice warning">Связь недоступна. На экране последний сохраненный снимок рабочей смены.</div>
      ) : null}

      <section className="worker-stage">
        <article className="surface-card">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Шаг 1</div>
              <h3>Выберите задачу</h3>
            </div>
            <span className="badge neutral">{data?.tasks.length ?? 0}</span>
          </div>

          {loading ? <div className="empty-state">Загружаем рабочий лист...</div> : null}

          {!loading && (data?.tasks.length ?? 0) === 0 ? (
            <div className="empty-state">
              В рабочем листе пока нет задач. Можно провести операцию вручную ниже, если нужно быстро закрыть действие.
            </div>
          ) : (
            <div className="task-selector-list">
              {data?.tasks.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  className={selectedTaskId === task.id ? "task-selector active" : "task-selector"}
                  onClick={() => setSelectedTaskId(task.id)}
                >
                  <div>
                    <strong>{task.title}</strong>
                    <div className="muted">
                      {task.sku?.name ?? "Без товара"} · {task.sourceLocation?.code ?? "—"} →{" "}
                      {task.targetLocation?.code ?? "—"}
                    </div>
                  </div>
                  <span className="badge neutral">{operationLabel[task.type]}</span>
                </button>
              ))}
            </div>
          )}
        </article>

        <article className="surface-card form-surface">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Шаг 2</div>
              <h3>Подтвердите действие</h3>
            </div>
            {matchedSku ? <span className="badge success">{matchedSku.name}</span> : null}
          </div>

          {selectedTask ? (
            <div className="selected-task-card">
              <strong>{selectedTask.title}</strong>
              <div className="inventory-meta">
                <span>{operationLabel[selectedTask.type]}</span>
                <span>План: {selectedTask.plannedQuantity}</span>
                <span>Сделано: {selectedTask.completedQuantity}</span>
              </div>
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
              <small className="field-hint">
                Если код найден, система сразу покажет товар. Если нет, действие все равно можно сохранить в
                оффлайн-очередь и разобрать позже.
              </small>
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

            {form.type === "count" ? (
              <label className="field">
                <span>Фактическое количество</span>
                <input
                  className="input"
                  type="number"
                  min={0}
                  value={form.countedQuantity}
                  onChange={(event) => setForm({ ...form, countedQuantity: Number(event.target.value) })}
                />
                <small className="field-hint">Укажите реальный пересчет по ячейке, даже если он не совпадает с планом.</small>
              </label>
            ) : (
              <label className="field">
                <span>Количество</span>
                <input
                  className="input"
                  type="number"
                  min={1}
                  value={form.quantity}
                  onChange={(event) => setForm({ ...form, quantity: Number(event.target.value) })}
                />
                <small className="field-hint">Лучше подтверждать фактическое количество сразу на месте, без черновиков на бумаге.</small>
              </label>
            )}

            <label className="field">
              <span>Откуда</span>
              <select className="input" value={form.sourceLocationId} onChange={(event) => setForm({ ...form, sourceLocationId: event.target.value })}>
                <option value="">Не указано</option>
                {data?.locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.code}
                  </option>
                ))}
              </select>
              <small className="field-hint">Для приемки поле можно оставить пустым, если товар только поступил на площадку.</small>
            </label>

            <label className="field">
              <span>Куда</span>
              <select className="input" value={form.targetLocationId} onChange={(event) => setForm({ ...form, targetLocationId: event.target.value })}>
                <option value="">Не указано</option>
                {data?.locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.code}
                  </option>
                ))}
              </select>
              <small className="field-hint">Для размещения и перемещения лучше сразу указывать конечную ячейку.</small>
            </label>

            <label className="field field-wide">
              <span>Комментарий</span>
              <textarea
                className="textarea"
                value={form.note}
                onChange={(event) => setForm({ ...form, note: event.target.value })}
                placeholder="Повреждена упаковка, не совпало количество, нужен разбор с владельцем"
              />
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
              <div className="muted">
                Проверьте скан, раскладку клавиатуры или внесите действие с комментарием, чтобы не задерживать смену.
              </div>
            </div>
          ) : null}

          <button className="primary-button primary-button-wide sticky-action" onClick={() => void submit()}>
            Подтвердить операцию
          </button>
        </article>
      </section>

      <section className="surface-card">
        <div className="section-heading">
          <div>
            <div className="panel-kicker">Шаг 3</div>
            <h3>Оффлайн-очередь</h3>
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
