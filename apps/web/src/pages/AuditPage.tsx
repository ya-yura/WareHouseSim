import { FormEvent, useEffect, useState } from "react";
import { api, AuditFilters, AuditItem, ReportsOverview, SyncBatchHistoryItem, UserItem } from "../lib/api";

function actionLabel(item: AuditItem) {
  const map: Record<string, string> = {
    created: "Создание",
    updated: "Обновление",
    imported: "Импорт",
    import_created: "Импорт: создание",
    import_updated: "Импорт: обновление",
    status_changed: "Смена статуса",
    progressed: "Ход выполнения",
    generated: "Генерация артефакта",
    downloaded: "Скачивание артефакта",
    exported: "Экспорт отчета",
    onec_catalog_sync: "Синхронизация каталога 1С",
    onec_stock_sync: "Синхронизация остатков 1С",
    onec_document_sync: "Импорт складского документа 1С",
    onec_fact_export: "Экспорт факта в 1С",
    integration_job_retry: "Повторный запуск integration job",
    line_counted: "Фиксация пересчета",
    closed: "Закрытие сессии"
  };

  return map[item.action] ?? item.action;
}

function entityLabel(entityType: string) {
  const map: Record<string, string> = {
    sku: "Товар",
    location: "Адрес",
    task: "Задание",
    user: "Пользователь",
    movement: "Движение",
    stock_balance: "Остаток",
    integration: "Интеграция",
    artifact: "Артефакт",
    report: "Отчет",
    inventory_session: "Инвентаризация",
    warehouse: "Склад",
    tenant: "Тенант"
  };

  return map[entityType] ?? entityType;
}

function buildAuditFilters(form: {
  dateFrom: string;
  dateTo: string;
  actorUserId: string;
  action: string;
  skuQuery: string;
  documentNumber: string;
}): AuditFilters {
  return {
    limit: 100,
    dateFrom: form.dateFrom ? `${form.dateFrom}T00:00:00.000Z` : undefined,
    dateTo: form.dateTo ? `${form.dateTo}T23:59:59.999Z` : undefined,
    actorUserId: form.actorUserId || undefined,
    action: form.action || undefined,
    skuQuery: form.skuQuery || undefined,
    documentNumber: form.documentNumber || undefined
  };
}

async function downloadBlob(blobPromise: Promise<Blob>, filename: string) {
  const blob = await blobPromise;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function AuditPage() {
  const [rows, setRows] = useState<AuditItem[]>([]);
  const [overview, setOverview] = useState<ReportsOverview | null>(null);
  const [syncBatches, setSyncBatches] = useState<SyncBatchHistoryItem[]>([]);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filters, setFilters] = useState({
    dateFrom: "",
    dateTo: "",
    actorUserId: "",
    action: "",
    skuQuery: "",
    documentNumber: ""
  });

  const load = async (nextFilters = filters) => {
    try {
      setLoading(true);
      setError("");
      const [auditRows, reportOverview, userRows, syncRows] = await Promise.all([
        api.getAudit(buildAuditFilters(nextFilters)),
        api.getReportsOverview(),
        api.getUsers(),
        api.getSyncBatches({ limit: 8 })
      ]);
      setRows(auditRows);
      setOverview(reportOverview);
      setUsers(userRows);
      setSyncBatches(syncRows);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось загрузить аудит и отчеты");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const applyFilters = async (event: FormEvent) => {
    event.preventDefault();
    await load(filters);
  };

  const exportAudit = async () => {
    try {
      setError("");
      await downloadBlob(api.downloadAuditCsv(buildAuditFilters(filters)), "audit-events.csv");
      setNotice("CSV журнала истории выгружен");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось выгрузить аудит");
    }
  };

  const exportReport = async (kind: "discrepancies" | "pending_tasks" | "negative_balances") => {
    try {
      setError("");
      await downloadBlob(api.downloadReportCsv(kind), `${kind}-report.csv`);
      setNotice("CSV отчета выгружен");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось выгрузить отчет");
    }
  };

  return (
    <div className="page-stack">
      <section className="page-hero surface-hero">
        <div className="hero-main">
          <div className="brand-kicker">История и контроль</div>
          <h2>Аудит, отчеты и проблемные сигналы без ручного разбора логов</h2>
          <p className="hero-text">
            Здесь владелец не просто смотрит историю. Он фильтрует спорные действия, выгружает журналы и сразу
            видит расхождения, незавершенную работу и аномалии по остаткам.
          </p>
        </div>
        <div className="hero-side">
          <div className="signal-card">
            <span className="signal-label">Этап 09</span>
            <strong>Печать, аудит и базовая аналитика</strong>
            <p>Все ключевые следы, отчеты и артефакты теперь доступны из рабочего owner-контура.</p>
          </div>
        </div>
      </section>

      {error ? <div className="notice error">{error}</div> : null}
      {notice ? <div className="notice success">{notice}</div> : null}

      <section className="surface-card">
        <div className="section-heading">
          <div>
            <div className="panel-kicker">Фильтры аудита</div>
            <h3>Найти историю по периоду, пользователю, SKU и документу</h3>
          </div>
        </div>
        <form className="form-grid" onSubmit={(event) => void applyFilters(event)}>
          <label className="field">
            <span>С даты</span>
            <input
              className="input"
              type="date"
              value={filters.dateFrom}
              onChange={(event) => setFilters({ ...filters, dateFrom: event.target.value })}
            />
          </label>
          <label className="field">
            <span>По дату</span>
            <input
              className="input"
              type="date"
              value={filters.dateTo}
              onChange={(event) => setFilters({ ...filters, dateTo: event.target.value })}
            />
          </label>
          <label className="field">
            <span>Пользователь</span>
            <select
              className="input"
              value={filters.actorUserId}
              onChange={(event) => setFilters({ ...filters, actorUserId: event.target.value })}
            >
              <option value="">Все пользователи</option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.fullName}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Тип действия</span>
            <input
              className="input"
              value={filters.action}
              onChange={(event) => setFilters({ ...filters, action: event.target.value })}
              placeholder="created, generated, exported..."
            />
          </label>
          <label className="field">
            <span>SKU или штрихкод</span>
            <input
              className="input"
              value={filters.skuQuery}
              onChange={(event) => setFilters({ ...filters, skuQuery: event.target.value })}
              placeholder="Например, BOX-001"
            />
          </label>
          <label className="field">
            <span>Документ</span>
            <input
              className="input"
              value={filters.documentNumber}
              onChange={(event) => setFilters({ ...filters, documentNumber: event.target.value })}
              placeholder="UPD-12345"
            />
          </label>
          <div className="action-row field-wide">
            <button className="primary-button" type="submit">
              Применить фильтры
            </button>
            <button className="ghost-button" type="button" onClick={() => void exportAudit()}>
              Выгрузить CSV журнала
            </button>
          </div>
        </form>
      </section>

      <section className="metric-grid">
        <article className="metric-card">
          <span>Расхождения</span>
          <strong>{overview?.summary.discrepancies ?? "—"}</strong>
          <small>закрытых строк пересчета требуют внимания</small>
        </article>
        <article className="metric-card">
          <span>Незавершенные задания</span>
          <strong>{overview?.summary.pendingTasks ?? "—"}</strong>
          <small>операций не дошли до финала</small>
        </article>
        <article className="metric-card">
          <span>Отрицательные остатки</span>
          <strong>{overview?.summary.negativeBalances ?? "—"}</strong>
          <small>аномалий в живом балансе</small>
        </article>
        <article className="metric-card">
          <span>Строк аудита</span>
          <strong>{rows.length}</strong>
          <small>попало в текущую выдачу после фильтрации</small>
        </article>
        <article className="metric-card">
          <span>Sync batch</span>
          <strong>{syncBatches.length}</strong>
          <small>последних технических отправок доступно владельцу</small>
        </article>
      </section>

      <section className="surface-card">
        <div className="section-heading">
          <div>
            <div className="panel-kicker">История sync</div>
            <h3>Что происходило с offline-batch и где были конфликты</h3>
          </div>
          <span className="badge neutral">{syncBatches.length}</span>
        </div>
        {syncBatches.length === 0 ? (
          <div className="empty-state">Sync-история пока пустая. Как только появятся batch-отправки, они будут видны здесь.</div>
        ) : (
          <div className="stack-list">
            {syncBatches.map((batch) => (
              <div key={batch.id} className="data-row sync-history-row">
                <div>
                  <strong>{batch.deviceName}</strong>
                  <div className="muted">
                    {batch.status} · checkpoint {batch.ackCheckpoint} · app {batch.appVersion}
                  </div>
                  <small className="field-hint">
                    {new Date(batch.receivedAt).toLocaleString("ru-RU")}
                    {batch.lastIssue?.message ? ` · ${batch.lastIssue.message}` : ""}
                  </small>
                </div>
                <div className="value-pair">
                  <span className={`badge ${batch.summary.retryable > 0 ? "danger" : batch.summary.conflicts > 0 ? "warning" : "success"}`}>
                    ack {batch.summary.acked}
                  </span>
                  <small>
                    replay {batch.summary.replayed} · conflict {batch.summary.conflicts} · retry {batch.summary.retryable}
                  </small>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="content-grid">
        <article className="surface-card">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Отчет по расхождениям</div>
              <h3>Где факт спорит с системой</h3>
            </div>
            <button className="ghost-button" type="button" onClick={() => void exportReport("discrepancies")}>
              CSV
            </button>
          </div>
          {!overview || overview.discrepancies.length === 0 ? (
            <div className="empty-state">Закрытых расхождений сейчас нет.</div>
          ) : (
            <div className="stack-list">
              {overview.discrepancies.slice(0, 5).map((item) => (
                <div key={item.id} className="data-row">
                  <div>
                    <strong>{item.skuName}</strong>
                    <div className="muted">{item.sessionTitle} · {item.locationCode}</div>
                  </div>
                  <div className="value-pair">
                    <span className={`badge ${Math.abs(item.deltaQuantity) >= 3 ? "danger" : "warning"}`}>
                      {item.deltaQuantity > 0 ? `+${item.deltaQuantity}` : item.deltaQuantity}
                    </span>
                    <small>{item.countedAt ? new Date(item.countedAt).toLocaleString("ru-RU") : "—"}</small>
                  </div>
                </div>
              ))}
            </div>
          )}
        </article>

        <article className="surface-card">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Незавершенные задания</div>
              <h3>Что тормозит текущий поток</h3>
            </div>
            <button className="ghost-button" type="button" onClick={() => void exportReport("pending_tasks")}>
              CSV
            </button>
          </div>
          {!overview || overview.pendingTasks.length === 0 ? (
            <div className="empty-state">Открытых и зависших заданий сейчас нет.</div>
          ) : (
            <div className="stack-list">
              {overview.pendingTasks.slice(0, 5).map((item) => (
                <div key={item.id} className="data-row">
                  <div>
                    <strong>{item.title}</strong>
                    <div className="muted">{item.skuCode ?? "без SKU"} · {item.assigneeName ?? "без исполнителя"}</div>
                  </div>
                  <div className="value-pair">
                    <span>{item.remainingQuantity} шт осталось</span>
                    <small>{item.ageHours} ч без обновления</small>
                  </div>
                </div>
              ))}
            </div>
          )}
        </article>
      </section>

      <section className="surface-card">
        <div className="section-heading">
          <div>
            <div className="panel-kicker">Отрицательные остатки</div>
            <h3>Аномалии баланса, если они появятся</h3>
          </div>
          <button className="ghost-button" type="button" onClick={() => void exportReport("negative_balances")}>
            CSV
          </button>
        </div>
        {!overview || overview.negativeBalances.length === 0 ? (
          <div className="empty-state">
            В текущем состоянии отрицательных остатков нет. Это ожидаемо при действующих ограничениях БД и service-layer.
          </div>
        ) : (
          <div className="stack-list">
            {overview.negativeBalances.map((item) => (
              <div key={item.id} className="data-row">
                <div>
                  <strong>{item.skuName}</strong>
                  <div className="muted">{item.skuCode} · {item.locationCode}</div>
                </div>
                <div className="value-pair">
                  <span className="badge danger">{item.quantity}</span>
                  <small>{new Date(item.updatedAt).toLocaleString("ru-RU")}</small>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {loading ? (
        <div className="surface-card">Загружаем историю действий и сводку отчетов...</div>
      ) : rows.length === 0 ? (
        <div className="surface-card empty-state">По текущим фильтрам журнал ничего не нашел.</div>
      ) : (
        <section className="timeline-stack">
          {rows.map((item) => (
            <article key={item.id} className="timeline-card">
              <div className="section-heading">
                <div>
                  <div className="panel-kicker">{entityLabel(item.entityType)}</div>
                  <h3>{actionLabel(item)}</h3>
                </div>
                <span className="badge neutral">{item.actorName ?? "Система"}</span>
              </div>

              <div className="task-info-grid">
                <span>{new Date(item.createdAt).toLocaleString("ru-RU")}</span>
                {item.skuCode ? <span>{item.skuCode}{item.skuName ? ` · ${item.skuName}` : ""}</span> : null}
                {item.documentNumber ? <span>Документ: {item.documentNumber}</span> : null}
              </div>
              <pre className="audit-pre">{JSON.stringify(item.details, null, 2)}</pre>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
