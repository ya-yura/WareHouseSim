import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, DashboardData } from "../lib/api";
import { useSession } from "../lib/session";

const taskTypeLabel: Record<string, string> = {
  receive: "Приемка",
  putaway: "Размещение",
  pick: "Сборка",
  count: "Инвентаризация",
  transfer: "Перемещение"
};

const priorityLabel: Record<string, string> = {
  high: "Срочно",
  normal: "Планово",
  low: "Низкий приоритет"
};

const actionToneLabel = {
  neutral: "neutral",
  warning: "warning",
  danger: "danger",
  success: "success"
} as const;

function formatTime(value: string) {
  return new Date(value).toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

export function DashboardPage() {
  const { user } = useSession();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    try {
      setLoading(true);
      setError("");
      setData(await api.dashboard());
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось собрать обзор");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const title =
    user?.role === "owner"
      ? "Экран правды на 15 секунд"
      : "Операционная картина без лишнего шума";

  return (
    <div className="page-stack">
      <section className="page-hero surface-hero">
        <div className="hero-main">
          <div className="brand-kicker">Сегодня на площадке</div>
          <h2>{title}</h2>
          <p className="hero-text">
            Этот экран нужен не для созерцания. Он должен быстро подсказать, где владельцу или администратору
            нужно вмешаться следующим действием.
          </p>
        </div>
        <div className="hero-side">
          <div className="mini-metric-stack">
            <div className="mini-metric">
              <span>Открыто</span>
              <strong>{data?.stats.openTasks ?? "—"}</strong>
            </div>
            <div className="mini-metric">
              <span>В работе</span>
              <strong>{data?.stats.inProgressTasks ?? "—"}</strong>
            </div>
            <div className="mini-metric">
              <span>Закрыто</span>
              <strong>{data?.stats.completedTasks ?? "—"}</strong>
            </div>
          </div>

          <div className="signal-card">
            <span className="signal-label">Снимок данных</span>
            <strong>{data ? formatTime(data.generatedAt) : "Ждем первое обновление"}</strong>
            <p>
              {data
                ? "Числа ниже не дублируют друг друга: каждый блок нужен для отдельного управленческого решения."
                : "Как только обзор загрузится, здесь появится время последней синхронизации."}
            </p>
          </div>
        </div>
      </section>

      {loading ? (
        <section className="state-card loading">
          <strong>Собираем картину по складу...</strong>
          <p>Подтягиваем задания, риски по SKU, расхождения и последние движения.</p>
        </section>
      ) : null}

      {error ? (
        <section className="state-card error">
          <strong>Обзор не обновился</strong>
          <p>{error}</p>
          <button className="primary-button" onClick={() => void load()}>
            Повторить загрузку
          </button>
        </section>
      ) : null}

      {data ? (
        <>
          <section className="metric-grid metric-grid-wide">
            <article className="metric-card">
              <span>Без назначения</span>
              <strong>{data.stats.unassignedOpenTasks}</strong>
              <small>заданий ждут распределения</small>
            </article>
            <article className="metric-card">
              <span>Расхождения</span>
              <strong>{data.stats.discrepancyLines}</strong>
              <small>строк не совпадают с фактом</small>
            </article>
            <article className="metric-card">
              <span>Отрицательные остатки</span>
              <strong>{data.stats.negativeBalances}</strong>
              <small>ячеек требуют жесткой проверки</small>
            </article>
            <article className="metric-card">
              <span>Проблемные SKU</span>
              <strong>{data.stats.problemSkuCount}</strong>
              <small>позиций на пороге дефицита</small>
            </article>
            <article className="metric-card">
              <span>Зависшие операции</span>
              <strong>{data.stats.stalledOperations}</strong>
              <small>давно не двигались к завершению</small>
            </article>
          </section>

          <section className="action-grid">
            {data.nextActions.map((item) => (
              <article key={item.id} className={`action-card ${item.tone}`}>
                <div className="section-heading">
                  <div>
                    <div className="panel-kicker">Следующее действие</div>
                    <h3>{item.title}</h3>
                  </div>
                  <span className={`badge ${actionToneLabel[item.tone]}`}>{item.label}</span>
                </div>

                <p className="muted">{item.description}</p>

                <Link className="ghost-button action-link" to={item.href}>
                  {item.label}
                </Link>
              </article>
            ))}
          </section>

          <section className="content-grid dashboard-detail-grid">
            <article className="surface-card">
              <div className="section-heading">
                <div>
                  <div className="panel-kicker">SKU под риском</div>
                  <h3>Что может уйти в дефицит следующим</h3>
                </div>
              </div>

              {data.problemSkus.length === 0 ? (
                <div className="empty-state">
                  Пороговые SKU не найдены. Запас по ключевым позициям выглядит спокойно.
                </div>
              ) : (
                <div className="stack-list">
                  {data.problemSkus.map((item) => (
                    <div key={item.id} className="data-row emphasis-row">
                      <div>
                        <strong>{item.name}</strong>
                        <div className="muted">Артикул {item.skuCode}</div>
                      </div>
                      <div className="value-pair">
                        <span>{item.totalQuantity} шт</span>
                        <small>минимум {item.reorderPoint}</small>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </article>

            <article className="surface-card">
              <div className="section-heading">
                <div>
                  <div className="panel-kicker">Расхождения</div>
                  <h3>Где система спорит с фактом</h3>
                </div>
              </div>

              {data.discrepancies.length === 0 ? (
                <div className="empty-state">
                  Последние пересчеты не показали расхождений. Это хороший знак для owner-обзора.
                </div>
              ) : (
                <div className="stack-list">
                  {data.discrepancies.map((item) => (
                    <div key={item.id} className="data-row">
                      <div>
                        <strong>{item.skuName}</strong>
                        <div className="muted">
                          {item.skuCode} · ячейка {item.locationCode}
                        </div>
                      </div>
                      <div className="value-pair">
                        <span>{item.deltaQuantity > 0 ? `+${item.deltaQuantity}` : item.deltaQuantity} шт</span>
                        <small>{formatTime(item.countedAt)}</small>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </article>
          </section>

          <section className="content-grid dashboard-detail-grid">
            <article className="surface-card">
              <div className="section-heading">
                <div>
                  <div className="panel-kicker">Незавершенный хвост</div>
                  <h3>Какие операции не дошли до финала</h3>
                </div>
              </div>

              {data.pendingOperations.length === 0 ? (
                <div className="empty-state">
                  Открытых и незавершенных операций нет. Контур смены выглядит чисто.
                </div>
              ) : (
                <div className="stack-list">
                  {data.pendingOperations.map((item) => (
                    <div key={item.id} className="data-row">
                      <div>
                        <strong>{item.title}</strong>
                        <div className="muted">
                          {taskTypeLabel[item.type] ?? item.type} · {priorityLabel[item.priority] ?? item.priority}
                        </div>
                      </div>
                      <div className="value-pair">
                        <span>{item.assigneeName ?? "Без исполнителя"}</span>
                        <small>{item.ageHours} ч без обновления</small>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </article>

            <article className="surface-card">
              <div className="section-heading">
                <div>
                  <div className="panel-kicker">Лента смены</div>
                  <h3>Что произошло последним</h3>
                </div>
              </div>

              {data.recentMovements.length === 0 ? (
                <div className="empty-state">
                  Движений пока нет. Как только смена начнет работать, лента появится здесь.
                </div>
              ) : (
                <div className="stack-list">
                  {data.recentMovements.map((item) => (
                    <div key={item.id} className="data-row">
                      <div>
                        <strong>{item.skuName}</strong>
                        <div className="muted">
                          {taskTypeLabel[item.type] ?? item.type} · {formatTime(item.createdAt)}
                        </div>
                      </div>
                      <div className="value-pair">
                        <span>{item.quantity} шт</span>
                        <small>{item.performedByName}</small>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </article>
          </section>
        </>
      ) : null}
    </div>
  );
}
