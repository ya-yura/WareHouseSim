import { FormEvent, useEffect, useState } from "react";
import { AnalyticsFilters, AnalyticsOverview, api } from "../lib/api";

function formatDateInput(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function startOfDayIso(value: string) {
  return value ? `${value}T00:00:00.000Z` : undefined;
}

function endOfDayIso(value: string) {
  return value ? `${value}T23:59:59.999Z` : undefined;
}

function buildFilters(form: FormState): AnalyticsFilters {
  return {
    dateFrom: startOfDayIso(form.dateFrom),
    dateTo: endOfDayIso(form.dateTo),
    actorRole: (form.actorRole || undefined) as AnalyticsFilters["actorRole"],
    actorUserId: form.actorUserId || undefined,
    category: form.category || undefined,
    source: (form.source || undefined) as AnalyticsFilters["source"],
    taskType: (form.taskType || undefined) as AnalyticsFilters["taskType"],
    operationType: (form.operationType || undefined) as AnalyticsFilters["operationType"],
    route: form.route || undefined,
    status: form.status || undefined
  };
}

function downloadBlob(blobPromise: Promise<Blob>, filename: string) {
  return blobPromise.then((blob) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  });
}

function formatPercent(value: number) {
  return `${value.toFixed(1)}%`;
}

function formatDateTime(value: string | null) {
  if (!value) {
    return "нет данных";
  }

  return new Date(value).toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function weekdayLabel(day: number) {
  const labels = ["", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
  return labels[day] ?? String(day);
}

type FormState = {
  dateFrom: string;
  dateTo: string;
  actorRole: string;
  actorUserId: string;
  category: string;
  source: string;
  taskType: string;
  operationType: string;
  route: string;
  status: string;
};

export function AnalyticsPage() {
  const today = new Date();
  const lastWeek = new Date(today);
  lastWeek.setDate(today.getDate() - 6);

  const [form, setForm] = useState<FormState>({
    dateFrom: formatDateInput(lastWeek),
    dateTo: formatDateInput(today),
    actorRole: "",
    actorUserId: "",
    category: "",
    source: "",
    taskType: "",
    operationType: "",
    route: "",
    status: ""
  });
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = async (nextForm = form) => {
    try {
      setLoading(true);
      setError("");
      setData(await api.getAnalyticsOverview(buildFilters(nextForm)));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось загрузить аналитику");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    await load(form);
  };

  const exportCsv = async () => {
    try {
      setError("");
      await downloadBlob(api.downloadAnalyticsCsv(buildFilters(form)), "analytics-events.csv");
      setNotice("Сырой слой аналитики выгружен в CSV");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось выгрузить аналитику");
    }
  };

  return (
    <div className="page-stack">
      <section className="page-hero surface-hero">
        <div className="hero-main">
          <div className="brand-kicker">Analytics Hub</div>
          <h2>Статистика поведения системы, команды и процессов в одном рабочем слое</h2>
          <p className="hero-text">
            Здесь видно не только что происходит на складе, но и как сама система проживает день: какие экраны
            используются, где тормозят маршруты, как идет offline sync, где ломаются интеграции и кто реально
            двигает поток.
          </p>
        </div>
        <div className="hero-side">
          <div className="signal-card">
            <span className="signal-label">Последний снимок</span>
            <strong>{data ? formatDateTime(data.generatedAt) : "Готовим витрину"}</strong>
            <p>Срез строится по сырому event-layer и живому operational state без внешнего BI.</p>
          </div>
        </div>
      </section>

      {error ? <div className="notice error">{error}</div> : null}
      {notice ? <div className="notice success">{notice}</div> : null}

      <section className="surface-card">
        <div className="section-heading">
          <div>
            <div className="panel-kicker">Фильтры</div>
            <h3>Соберите нужный срез по периоду, роли, человеку, каналу и маршруту</h3>
          </div>
        </div>

        <form className="form-grid" onSubmit={(event) => void onSubmit(event)}>
          <label className="field">
            <span>С даты</span>
            <input
              className="input"
              type="date"
              value={form.dateFrom}
              onChange={(event) => setForm({ ...form, dateFrom: event.target.value })}
            />
          </label>
          <label className="field">
            <span>По дату</span>
            <input
              className="input"
              type="date"
              value={form.dateTo}
              onChange={(event) => setForm({ ...form, dateTo: event.target.value })}
            />
          </label>
          <label className="field">
            <span>Роль</span>
            <select
              className="input"
              value={form.actorRole}
              onChange={(event) => setForm({ ...form, actorRole: event.target.value })}
            >
              <option value="">Все роли</option>
              {data?.filters.options.roles.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Пользователь</span>
            <select
              className="input"
              value={form.actorUserId}
              onChange={(event) => setForm({ ...form, actorUserId: event.target.value })}
            >
              <option value="">Вся команда</option>
              {data?.filters.options.users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.fullName} · {user.role}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Категория</span>
            <select
              className="input"
              value={form.category}
              onChange={(event) => setForm({ ...form, category: event.target.value })}
            >
              <option value="">Все категории</option>
              {data?.filters.options.categories.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Источник</span>
            <select
              className="input"
              value={form.source}
              onChange={(event) => setForm({ ...form, source: event.target.value })}
            >
              <option value="">Все источники</option>
              {data?.filters.options.sources.map((source) => (
                <option key={source} value={source}>
                  {source}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Тип операции</span>
            <select
              className="input"
              value={form.operationType}
              onChange={(event) => setForm({ ...form, operationType: event.target.value })}
            >
              <option value="">Все операции</option>
              {data?.filters.options.operationTypes.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Тип задания</span>
            <select
              className="input"
              value={form.taskType}
              onChange={(event) => setForm({ ...form, taskType: event.target.value })}
            >
              <option value="">Все задания</option>
              {data?.filters.options.taskTypes.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Маршрут API</span>
            <select
              className="input"
              value={form.route}
              onChange={(event) => setForm({ ...form, route: event.target.value })}
            >
              <option value="">Все маршруты</option>
              {data?.filters.options.routes.map((route) => (
                <option key={route} value={route}>
                  {route}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Статус</span>
            <input
              className="input"
              value={form.status}
              onChange={(event) => setForm({ ...form, status: event.target.value })}
              placeholder="ok, error, completed, failed..."
            />
          </label>

          <div className="action-row field-wide">
            <button className="primary-button" type="submit" disabled={loading}>
              Пересобрать срез
            </button>
            <button className="ghost-button" type="button" onClick={() => void exportCsv()}>
              Выгрузить raw events CSV
            </button>
          </div>
        </form>
      </section>

      {loading ? (
        <section className="state-card loading">
          <strong>Собираем статистику системы...</strong>
          <p>Подтягиваем usage, performance, события команды, sync и интеграции.</p>
        </section>
      ) : null}

      {data ? (
        <>
          <section className="metric-grid metric-grid-wide">
            <article className="metric-card">
              <span>События</span>
              <strong>{data.summary.totalEvents}</strong>
              <small>в сыром analytics-layer за выбранный период</small>
            </article>
            <article className="metric-card">
              <span>Активные пользователи</span>
              <strong>{data.summary.activeUsers}</strong>
              <small>уникальных участников с действиями в срезе</small>
            </article>
            <article className="metric-card">
              <span>Успех API</span>
              <strong>{formatPercent(data.summary.apiSuccessRate)}</strong>
              <small>{data.summary.apiRequests} запросов, среднее {data.summary.avgRequestMs} мс</small>
            </article>
            <article className="metric-card">
              <span>Операции</span>
              <strong>{data.summary.operationsExecuted}</strong>
              <small>исполненных складских движений</small>
            </article>
            <article className="metric-card">
              <span>Offline sync</span>
              <strong>{formatPercent(data.summary.syncSuccessRate)}</strong>
              <small>{data.summary.syncFailures} проблемных sync-событий</small>
            </article>
            <article className="metric-card">
              <span>Интеграции</span>
              <strong>{formatPercent(data.summary.integrationSuccessRate)}</strong>
              <small>{data.summary.integrationFailures} проблемных job-событий</small>
            </article>
          </section>

          <section className="content-grid analytics-primary-grid">
            <article className="surface-card">
              <div className="section-heading">
                <div>
                  <div className="panel-kicker">Сигналы</div>
                  <h3>Что требует внимания прямо сейчас</h3>
                </div>
              </div>
              <div className="stack-list">
                {data.alerts.map((alert) => (
                  <div key={alert.id} className={`notification-card ${alert.tone}`}>
                    <strong>{alert.title}</strong>
                    <p>{alert.description}</p>
                  </div>
                ))}
              </div>
            </article>

            <article className="surface-card">
              <div className="section-heading">
                <div>
                  <div className="panel-kicker">Live state</div>
                  <h3>Операционная сводка по складу</h3>
                </div>
              </div>
              <div className="analytics-mini-grid">
                <div className="data-row">
                  <span>Открытые задания</span>
                  <strong>{data.liveSnapshot.openTasks}</strong>
                </div>
                <div className="data-row">
                  <span>В работе</span>
                  <strong>{data.liveSnapshot.inProgressTasks}</strong>
                </div>
                <div className="data-row">
                  <span>Закрыто сегодня</span>
                  <strong>{data.liveSnapshot.completedToday}</strong>
                </div>
                <div className="data-row">
                  <span>Расхождения</span>
                  <strong>{data.liveSnapshot.discrepancyLines}</strong>
                </div>
                <div className="data-row">
                  <span>Проблемные sync batches</span>
                  <strong>{data.liveSnapshot.failedSyncBatches}</strong>
                </div>
                <div className="data-row">
                  <span>Dead-letter jobs</span>
                  <strong>{data.liveSnapshot.deadLetterJobs}</strong>
                </div>
                <div className="data-row">
                  <span>Готовые label PDF</span>
                  <strong>{data.liveSnapshot.generatedLabels}</strong>
                </div>
                <div className="data-row">
                  <span>Активные устройства</span>
                  <strong>{data.liveSnapshot.activeDevices}</strong>
                </div>
              </div>
            </article>
          </section>

          <section className="content-grid analytics-primary-grid">
            <article className="surface-card">
              <div className="section-heading">
                <div>
                  <div className="panel-kicker">Динамика</div>
                  <h3>Дни, в которые система и команда действительно работали</h3>
                </div>
              </div>
              <div className="stack-list">
                {data.timeline.length === 0 ? (
                  <div className="empty-state">В выбранном срезе пока нет событий.</div>
                ) : (
                  data.timeline.map((item) => (
                    <div key={item.bucket} className="data-row emphasis-row">
                      <div>
                        <strong>{item.bucket}</strong>
                        <div className="muted">
                          запросы {item.requests} · ошибки {item.errors} · page views {item.pageViews}
                        </div>
                      </div>
                      <div className="value-pair">
                        <span>{item.totalEvents}</span>
                        <small>{item.activeUsers} активных</small>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </article>

            <article className="surface-card">
              <div className="section-heading">
                <div>
                  <div className="panel-kicker">Нагрузка</div>
                  <h3>Какие маршруты API тянут день на себе</h3>
                </div>
              </div>
              <div className="stack-list">
                {data.routePerformance.length === 0 ? (
                  <div className="empty-state">Маршруты в выбранном срезе не найдены.</div>
                ) : (
                  data.routePerformance.map((item) => (
                    <div key={`${item.method}:${item.route}`} className="data-row">
                      <div>
                        <strong>
                          {item.method} {item.route}
                        </strong>
                        <div className="muted">
                          {item.requestCount} запросов · avg {item.avgDurationMs} мс · max {item.maxDurationMs} мс
                        </div>
                      </div>
                      <div className="value-pair">
                        <span>{formatPercent(item.errorRate)}</span>
                        <small>error rate</small>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </article>
          </section>

          <section className="content-grid analytics-primary-grid">
            <article className="surface-card">
              <div className="section-heading">
                <div>
                  <div className="panel-kicker">Usage</div>
                  <h3>Какие разделы реально используются</h3>
                </div>
              </div>
              <div className="stack-list">
                {data.pageUsage.length === 0 ? (
                  <div className="empty-state">Page usage появится после первых просмотров в защищенном контуре.</div>
                ) : (
                  data.pageUsage.map((item) => (
                    <div key={item.pageKey} className="data-row">
                      <div>
                        <strong>{item.pageKey}</strong>
                        <div className="muted">{item.uniqueViewers} уникальных зрителей</div>
                      </div>
                      <div className="value-pair">
                        <span>{item.views}</span>
                        <small>просмотров</small>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </article>

            <article className="surface-card">
              <div className="section-heading">
                <div>
                  <div className="panel-kicker">Команда</div>
                  <h3>Кто тянет поток и кто выпал из ритма</h3>
                </div>
              </div>
              <div className="stack-list">
                {data.teamActivity.length === 0 ? (
                  <div className="empty-state">Командная активность появится после событий пользователей.</div>
                ) : (
                  data.teamActivity.map((item) => (
                    <div key={`${item.userId ?? "system"}:${item.fullName}`} className="data-row">
                      <div>
                        <strong>{item.fullName}</strong>
                        <div className="muted">
                          {item.role} · операций {item.operationsExecuted} · task updates {item.taskUpdates}
                        </div>
                      </div>
                      <div className="value-pair">
                        <span>{item.totalEvents}</span>
                        <small>{formatDateTime(item.lastSeenAt)}</small>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </article>
          </section>

          <section className="content-grid analytics-primary-grid">
            <article className="surface-card">
              <div className="section-heading">
                <div>
                  <div className="panel-kicker">События</div>
                  <h3>Какие категории и event names доминируют в контуре</h3>
                </div>
              </div>
              <div className="stack-list">
                {data.categoryBreakdown.map((item) => (
                  <div key={`${item.category}:${item.eventName}`} className="data-row">
                    <div>
                      <strong>
                        {item.category} / {item.eventName}
                      </strong>
                      <div className="muted">{item.uniqueUsers} уникальных участников</div>
                    </div>
                    <div className="value-pair">
                      <span>{item.eventsCount}</span>
                      <small>событий</small>
                    </div>
                  </div>
                ))}
              </div>
            </article>

            <article className="surface-card">
              <div className="section-heading">
                <div>
                  <div className="panel-kicker">Heatmap</div>
                  <h3>Когда система нагружается сильнее всего</h3>
                </div>
              </div>
              <div className="stack-list">
                {data.heatmap.length === 0 ? (
                  <div className="empty-state">Тепловая карта появится после накопления событий.</div>
                ) : (
                  [...data.heatmap]
                    .sort((left, right) => right.eventsCount - left.eventsCount)
                    .slice(0, 12)
                    .map((item) => (
                      <div key={`${item.weekday}:${item.hour}`} className="data-row">
                        <div>
                          <strong>
                            {weekdayLabel(item.weekday)} · {String(item.hour).padStart(2, "0")}:00
                          </strong>
                          <div className="muted">часовой пик по собранным событиям</div>
                        </div>
                        <div className="value-pair">
                          <span>{item.eventsCount}</span>
                          <small>событий</small>
                        </div>
                      </div>
                    ))
                )}
              </div>
            </article>
          </section>
        </>
      ) : null}
    </div>
  );
}
