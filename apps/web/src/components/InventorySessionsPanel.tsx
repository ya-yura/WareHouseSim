import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from "react";
import {
  api,
  InventoryDiscrepancyItem,
  InventoryScopeKind,
  InventorySessionDetail,
  InventorySessionLine,
  InventorySessionSummary,
  LocationItem,
  SkuItem,
  TaskItem
} from "../lib/api";

const sessionTypeLabel: Record<InventorySessionSummary["sessionType"], string> = {
  full: "Полная",
  cycle: "Циклическая"
};

const sessionStatusLabel: Record<InventorySessionSummary["status"], string> = {
  draft: "Черновик",
  in_progress: "В работе",
  paused: "На паузе",
  completed: "Закрыта",
  cancelled: "Отменена"
};

const scopeKindLabel: Record<InventoryScopeKind, string> = {
  all: "Весь склад",
  locations: "По адресам",
  skus: "По SKU",
  tasks: "По задачам"
};

function formatDateTime(value: string | null) {
  if (!value) {
    return "еще не зафиксировано";
  }

  return new Date(value).toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatDelta(value: number) {
  return value > 0 ? `+${value}` : `${value}`;
}

function getBadgeTone(status: InventorySessionSummary["status"]) {
  if (status === "completed") {
    return "success";
  }

  if (status === "paused") {
    return "warning";
  }

  if (status === "in_progress") {
    return "neutral";
  }

  return "neutral";
}

function getLineTone(line: InventorySessionLine) {
  if (!line.isCounted) {
    return "neutral";
  }

  if (line.deltaQuantity !== 0) {
    return "warning";
  }

  return "success";
}

function getDiscrepancyTone(item: InventoryDiscrepancyItem) {
  return Math.abs(item.deltaQuantity) >= 3 ? "danger" : "warning";
}

function readMultiSelect(event: ChangeEvent<HTMLSelectElement>) {
  return Array.from(event.target.selectedOptions, (option) => option.value);
}

export function InventorySessionsPanel({
  onInventoryApplied
}: {
  onInventoryApplied?: () => Promise<void> | void;
}) {
  const [sessions, setSessions] = useState<InventorySessionSummary[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [selectedSession, setSelectedSession] = useState<InventorySessionDetail | null>(null);
  const [discrepancies, setDiscrepancies] = useState<InventoryDiscrepancyItem[]>([]);
  const [locations, setLocations] = useState<LocationItem[]>([]);
  const [skus, setSkus] = useState<SkuItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [createForm, setCreateForm] = useState({
    title: "Новая инвентаризация",
    note: "",
    sessionType: "cycle" as InventorySessionSummary["sessionType"],
    scopeKind: "locations" as InventoryScopeKind,
    locationIds: [] as string[],
    skuIds: [] as string[],
    taskIds: [] as string[]
  });
  const [countForm, setCountForm] = useState({
    lineId: "",
    countedQuantity: "0",
    note: ""
  });

  const selectedLine = useMemo(
    () => selectedSession?.lines.find((line) => line.id === countForm.lineId) ?? null,
    [countForm.lineId, selectedSession]
  );

  const countableLines = useMemo(
    () => selectedSession?.lines ?? [],
    [selectedSession]
  );

  const refreshInventory = async (preferredSessionId?: string | null) => {
    try {
      setLoading(true);
      setError("");

      const [sessionsResponse, discrepanciesResponse, locationsResponse, skusResponse, tasksResponse] =
        await Promise.all([
          api.getInventorySessions(),
          api.getInventoryDiscrepancies(),
          api.getLocations(),
          api.getSkus(),
          api.getTasks({ type: "count" })
        ]);

      setSessions(sessionsResponse);
      setDiscrepancies(discrepanciesResponse);
      setLocations(locationsResponse);
      setSkus(skusResponse);
      setTasks(tasksResponse);

      const nextSessionId =
        preferredSessionId === undefined
          ? selectedSessionId
          : preferredSessionId ?? "";
      const fallbackSessionId =
        nextSessionId && sessionsResponse.some((session) => session.id === nextSessionId)
          ? nextSessionId
          : sessionsResponse[0]?.id ?? "";

      if (fallbackSessionId) {
        setSelectedSessionId(fallbackSessionId);
        setSelectedSession(await api.getInventorySession(fallbackSessionId));
      } else {
        setSelectedSessionId("");
        setSelectedSession(null);
      }
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Не удалось загрузить инвентаризацию"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshInventory();
  }, []);

  useEffect(() => {
    if (!selectedSession || selectedSession.lines.length === 0) {
      setCountForm({ lineId: "", countedQuantity: "0", note: "" });
      return;
    }

    setCountForm((previous) => {
      if (selectedSession.lines.some((line) => line.id === previous.lineId)) {
        return previous;
      }

      const firstLine = selectedSession.lines.find((line) => !line.isCounted) ?? selectedSession.lines[0];
      return {
        lineId: firstLine.id,
        countedQuantity: String(firstLine.systemQuantity),
        note: ""
      };
    });
  }, [selectedSession]);

  const handleSelectSession = async (sessionId: string) => {
    try {
      setError("");
      setSelectedSessionId(sessionId);
      setSelectedSession(await api.getInventorySession(sessionId));
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Не удалось открыть сессию инвентаризации"
      );
    }
  };

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    try {
      setSaving(true);
      setError("");
      setSuccess("");

      const created = await api.createInventorySession({
        title: createForm.title,
        note: createForm.note,
        sessionType: createForm.sessionType,
        scopeKind: createForm.scopeKind,
        locationIds: createForm.scopeKind === "locations" ? createForm.locationIds : undefined,
        skuIds: createForm.scopeKind === "skus" ? createForm.skuIds : undefined,
        taskIds: createForm.scopeKind === "tasks" ? createForm.taskIds : undefined
      });

      setSuccess("Сессия инвентаризации создана. Можно запускать и фиксировать факт.");
      await refreshInventory(created.id);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Не удалось создать сессию инвентаризации"
      );
    } finally {
      setSaving(false);
    }
  };

  const runSessionAction = async (
    sessionId: string,
    action: () => Promise<unknown>,
    successMessage: string,
    refreshStock = false
  ) => {
    try {
      setSaving(true);
      setError("");
      setSuccess("");
      await action();
      await refreshInventory(sessionId);

      if (refreshStock) {
        await onInventoryApplied?.();
      }

      setSuccess(successMessage);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Не удалось выполнить действие с инвентаризацией"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCountLine = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!selectedSession || !countForm.lineId) {
      setError("Сначала выберите сессию и строку пересчета.");
      return;
    }

    try {
      setSaving(true);
      setError("");
      setSuccess("");

      await api.countInventoryLine(selectedSession.id, countForm.lineId, {
        countedQuantity: Number(countForm.countedQuantity),
        note: countForm.note
      });

      await refreshInventory(selectedSession.id);
      setSuccess("Фактическое количество записано в сессию.");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Не удалось записать факт инвентаризации"
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <section className="surface-card">
        <div className="section-heading">
          <div>
            <div className="panel-kicker">Инвентаризация</div>
            <h3>Полные и циклические сессии с безопасным закрытием</h3>
          </div>
          <span className="badge neutral">{sessions.length}</span>
        </div>

        <form className="form-grid" onSubmit={(event) => void handleCreate(event)}>
          <label className="field">
            <span>Название сессии</span>
            <input
              className="input"
              value={createForm.title}
              onChange={(event) => setCreateForm((previous) => ({ ...previous, title: event.target.value }))}
              placeholder="Например, цикл по зоне A"
            />
          </label>

          <label className="field">
            <span>Тип сессии</span>
            <select
              className="input"
              value={createForm.sessionType}
              onChange={(event) =>
                setCreateForm((previous) => ({
                  ...previous,
                  sessionType: event.target.value as InventorySessionSummary["sessionType"]
                }))
              }
            >
              <option value="cycle">Циклическая</option>
              <option value="full">Полная</option>
            </select>
          </label>

          <label className="field">
            <span>Scope</span>
            <select
              className="input"
              value={createForm.scopeKind}
              onChange={(event) =>
                setCreateForm((previous) => ({
                  ...previous,
                  scopeKind: event.target.value as InventoryScopeKind
                }))
              }
            >
              <option value="all">Весь склад</option>
              <option value="locations">По адресам</option>
              <option value="skus">По SKU</option>
              <option value="tasks">По count-задачам</option>
            </select>
          </label>

          <label className="field">
            <span>Комментарий</span>
            <input
              className="input"
              value={createForm.note}
              onChange={(event) => setCreateForm((previous) => ({ ...previous, note: event.target.value }))}
              placeholder="Короткая причина или зона внимания"
            />
          </label>

          {createForm.scopeKind === "locations" ? (
            <label className="field field-wide">
              <span>Какие адреса считать</span>
              <select
                className="input select-multi"
                multiple
                size={Math.min(Math.max(locations.length, 3), 8)}
                value={createForm.locationIds}
                onChange={(event) =>
                  setCreateForm((previous) => ({
                    ...previous,
                    locationIds: readMultiSelect(event)
                  }))
                }
              >
                {locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.code} · {location.name}
                  </option>
                ))}
              </select>
              <div className="field-hint">Выберите одну или несколько ячеек. Для полной сессии все строки нужно будет посчитать до закрытия.</div>
            </label>
          ) : null}

          {createForm.scopeKind === "skus" ? (
            <label className="field field-wide">
              <span>Какие SKU считать</span>
              <select
                className="input select-multi"
                multiple
                size={Math.min(Math.max(skus.length, 3), 8)}
                value={createForm.skuIds}
                onChange={(event) =>
                  setCreateForm((previous) => ({
                    ...previous,
                    skuIds: readMultiSelect(event)
                  }))
                }
              >
                {skus.map((sku) => (
                  <option key={sku.id} value={sku.id}>
                    {sku.skuCode} · {sku.name}
                  </option>
                ))}
              </select>
              <div className="field-hint">Сессия соберет все текущие адресные остатки по выбранным товарам.</div>
            </label>
          ) : null}

          {createForm.scopeKind === "tasks" ? (
            <label className="field field-wide">
              <span>Какие count-задачи взять в сессию</span>
              <select
                className="input select-multi"
                multiple
                size={Math.min(Math.max(tasks.length, 3), 8)}
                value={createForm.taskIds}
                onChange={(event) =>
                  setCreateForm((previous) => ({
                    ...previous,
                    taskIds: readMultiSelect(event)
                  }))
                }
              >
                {tasks.map((task) => (
                  <option key={task.id} value={task.id}>
                    {task.title} · {task.sku?.skuCode ?? "без SKU"} · {task.sourceLocation?.code ?? "без адреса"}
                  </option>
                ))}
              </select>
              <div className="field-hint">Для task-based сессии используются только задания типа «Инвентаризация» с привязкой к SKU и адресу.</div>
            </label>
          ) : null}

          <div className="field field-wide">
            <button className="primary-button" type="submit" disabled={saving}>
              Создать сессию
            </button>
          </div>
        </form>
      </section>

      {error ? <div className="notice error">{error}</div> : null}
      {success ? <div className="notice success">{success}</div> : null}

      <section className="surface-card">
        <div className="section-heading">
          <div>
            <div className="panel-kicker">Сессии</div>
            <h3>Какие пересчеты уже открыты и чем они закончились</h3>
          </div>
        </div>

        {loading ? (
          <div className="empty-state">Подтягиваем активные и завершенные сессии...</div>
        ) : sessions.length === 0 ? (
          <div className="empty-state">Пока нет ни одной сессии инвентаризации.</div>
        ) : (
          <div className="task-selector-list">
            {sessions.map((session) => (
              <button
                key={session.id}
                className={selectedSessionId === session.id ? "task-selector active" : "task-selector"}
                type="button"
                onClick={() => void handleSelectSession(session.id)}
              >
                <div className="task-selector-copy">
                  <strong>{session.title}</strong>
                  <div className="muted">
                    {sessionTypeLabel[session.sessionType]} · {scopeKindLabel[session.scopeKind]} · {session.scopeLabel}
                  </div>
                  <div className="task-info-grid">
                    <span>
                      Посчитано: {session.summary.countedLines}/{session.summary.plannedLines}
                    </span>
                    <span>Расхождения: {session.summary.discrepancyLines}</span>
                    <span>Закрыто: {formatDateTime(session.closedAt)}</span>
                  </div>
                </div>
                <span className={`badge ${getBadgeTone(session.status)}`}>
                  {sessionStatusLabel[session.status]}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {selectedSession ? (
        <section className="surface-card">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Текущая сессия</div>
              <h3>{selectedSession.title}</h3>
            </div>
            <span className={`badge ${getBadgeTone(selectedSession.status)}`}>
              {sessionStatusLabel[selectedSession.status]}
            </span>
          </div>

          <div className="task-info-grid">
            <span>Тип: {sessionTypeLabel[selectedSession.sessionType]}</span>
            <span>Scope: {selectedSession.scopeLabel}</span>
            <span>Старт: {formatDateTime(selectedSession.startedAt)}</span>
            <span>Обновлено: {formatDateTime(selectedSession.updatedAt)}</span>
          </div>

          {selectedSession.note ? <p className="muted">{selectedSession.note}</p> : null}

          <div className="action-row">
            {selectedSession.status === "draft" ? (
              <button
                className="primary-button"
                type="button"
                disabled={saving}
                onClick={() =>
                  void runSessionAction(
                    selectedSession.id,
                    () => api.startInventorySession(selectedSession.id),
                    "Сессия запущена. Можно фиксировать факт.",
                    false
                  )
                }
              >
                Запустить
              </button>
            ) : null}

            {selectedSession.status === "in_progress" ? (
              <button
                className="ghost-button"
                type="button"
                disabled={saving}
                onClick={() =>
                  void runSessionAction(
                    selectedSession.id,
                    () => api.pauseInventorySession(selectedSession.id),
                    "Сессия поставлена на паузу.",
                    false
                  )
                }
              >
                Пауза
              </button>
            ) : null}

            {selectedSession.status === "paused" ? (
              <button
                className="ghost-button"
                type="button"
                disabled={saving}
                onClick={() =>
                  void runSessionAction(
                    selectedSession.id,
                    () => api.resumeInventorySession(selectedSession.id),
                    "Сессия снова в работе.",
                    false
                  )
                }
              >
                Продолжить
              </button>
            ) : null}

            {selectedSession.status === "in_progress" || selectedSession.status === "paused" ? (
              <button
                className="primary-button"
                type="button"
                disabled={saving}
                onClick={() =>
                  void runSessionAction(
                    selectedSession.id,
                    () => api.closeInventorySession(selectedSession.id),
                    "Сессия закрыта, корректировки применены и аудит записан.",
                    true
                  )
                }
              >
                Закрыть с корректировками
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {selectedSession ? (
        <section className="content-grid">
          <article className="surface-card">
            <div className="section-heading">
              <div>
                <div className="panel-kicker">Фиксация факта</div>
                <h3>Записать пересчет по строке</h3>
              </div>
            </div>

            {selectedSession.status === "in_progress" ? (
              <form className="form-grid" onSubmit={(event) => void handleCountLine(event)}>
                <label className="field field-wide">
                  <span>Строка пересчета</span>
                  <select
                    className="input"
                    value={countForm.lineId}
                    onChange={(event) => {
                      const line = countableLines.find((item) => item.id === event.target.value);
                      setCountForm((previous) => ({
                        ...previous,
                        lineId: event.target.value,
                        countedQuantity: line ? String(line.systemQuantity) : previous.countedQuantity
                      }));
                    }}
                  >
                    {countableLines.map((line) => (
                      <option key={line.id} value={line.id}>
                        {line.location.code} · {line.sku.skuCode} · система {line.systemQuantity} {line.sku.unit}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  <span>Фактическое количество</span>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    value={countForm.countedQuantity}
                    onChange={(event) =>
                      setCountForm((previous) => ({
                        ...previous,
                        countedQuantity: event.target.value
                      }))
                    }
                  />
                </label>

                <label className="field">
                  <span>Комментарий</span>
                  <input
                    className="input"
                    value={countForm.note}
                    onChange={(event) =>
                      setCountForm((previous) => ({ ...previous, note: event.target.value }))
                    }
                    placeholder="Например, короб был вскрыт"
                  />
                </label>

                {selectedLine ? (
                  <div className="field field-wide">
                    <div className="notice warning">
                      Система ожидает {selectedLine.systemQuantity} {selectedLine.sku.unit} в ячейке {selectedLine.location.code}.
                    </div>
                  </div>
                ) : null}

                <div className="field field-wide">
                  <button className="primary-button" type="submit" disabled={saving}>
                    Записать факт
                  </button>
                </div>
              </form>
            ) : (
              <div className="empty-state">
                Чтобы записывать пересчет, сначала переведите сессию в статус «В работе».
              </div>
            )}
          </article>

          <article className="surface-card">
            <div className="section-heading">
              <div>
                <div className="panel-kicker">Строки сессии</div>
                <h3>Что уже посчитано и где есть расхождение</h3>
              </div>
              <span className="badge neutral">{selectedSession.lines.length}</span>
            </div>

            {selectedSession.lines.length === 0 ? (
              <div className="empty-state">Для этой сессии не подготовлено ни одной строки.</div>
            ) : (
              <div className="stack-list">
                {selectedSession.lines.map((line) => (
                  <div key={line.id} className="data-row">
                    <div>
                      <strong>{line.sku.name}</strong>
                      <div className="muted">
                        {line.sku.skuCode} · {line.location.code} · система {line.systemQuantity} {line.sku.unit}
                      </div>
                      <div className="task-info-grid">
                        <span>Факт: {line.isCounted ? `${line.countedQuantity} ${line.sku.unit}` : "еще не считали"}</span>
                        <span>Дельта: {line.isCounted ? formatDelta(line.deltaQuantity) : "—"}</span>
                        <span>Кто считал: {line.countedByName ?? "—"}</span>
                      </div>
                    </div>
                    <div className="value-pair">
                      <span className={`badge ${getLineTone(line)}`}>
                        {line.isCounted ? (line.deltaQuantity === 0 ? "Совпало" : "Расхождение") : "Ждет"}
                      </span>
                      <small>{formatDateTime(line.countedAt)}</small>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </article>
        </section>
      ) : null}

      <section className="surface-card">
        <div className="section-heading">
          <div>
            <div className="panel-kicker">Расхождения после закрытия</div>
            <h3>Какие строки требуют внимания владельца</h3>
          </div>
          <span className="badge neutral">{discrepancies.length}</span>
        </div>

        {loading ? (
          <div className="empty-state">Собираем закрытые расхождения...</div>
        ) : discrepancies.length === 0 ? (
          <div className="empty-state">Закрытых расхождений пока нет. Последние пересчеты легли в систему без споров.</div>
        ) : (
          <div className="stack-list">
            {discrepancies.map((item) => (
              <div key={item.id} className="data-row">
                <div>
                  <strong>{item.sku.name}</strong>
                  <div className="muted">
                    {item.sessionTitle} · {item.location.code}
                  </div>
                  <div className="task-info-grid">
                    <span>Система: {item.systemQuantity} {item.sku.unit}</span>
                    <span>Факт: {item.countedQuantity} {item.sku.unit}</span>
                    <span>Кто считал: {item.countedByName ?? "—"}</span>
                  </div>
                </div>
                <div className="value-pair">
                  <span className={`badge ${getDiscrepancyTone(item)}`}>
                    {formatDelta(item.deltaQuantity)}
                  </span>
                  <small>{formatDateTime(item.countedAt)}</small>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
