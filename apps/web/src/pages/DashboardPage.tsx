import { useEffect, useState } from "react";
import { api, DashboardData } from "../lib/api";

export function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        setData(await api.dashboard());
      } catch (requestError) {
        setError(requestError instanceof Error ? requestError.message : "Не удалось собрать обзор");
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, []);

  return (
    <div className="page-stack">
      <section className="page-hero surface-hero">
        <div className="hero-main">
          <div className="brand-kicker">Сегодня на площадке</div>
          <h2>Смотрите не на цифры, а на следующий правильный шаг</h2>
          <p className="hero-text">
            Здесь не просто статистика. Это рабочее поле владельца: что требует внимания, что уже двигается и
            где может случиться дефицит.
          </p>
        </div>
        <div className="hero-side">
          <div className="signal-card">
            <span className="signal-label">Продуктовый принцип</span>
            <strong>Сначала приоритет, потом детализация</strong>
            <p>За 15 секунд должно быть понятно, где нужно вмешаться прямо сейчас.</p>
          </div>
        </div>
      </section>

      {error ? <div className="notice error">{error}</div> : null}
      {loading ? <div className="surface-card">Собираем картину по складу...</div> : null}

      {data ? (
        <>
          <section className="metric-grid">
            <article className="metric-card">
              <span>Нужно запустить</span>
              <strong>{data.stats.openTasks}</strong>
              <small>открытых заданий</small>
            </article>
            <article className="metric-card">
              <span>Идет прямо сейчас</span>
              <strong>{data.stats.inProgressTasks}</strong>
              <small>операций в работе</small>
            </article>
            <article className="metric-card">
              <span>Каталог</span>
              <strong>{data.stats.skuCount}</strong>
              <small>активных SKU</small>
            </article>
            <article className="metric-card">
              <span>Физический объем</span>
              <strong>{data.stats.totalUnits}</strong>
              <small>единиц на площадке</small>
            </article>
          </section>

          <section className="content-grid">
            <article className="surface-card">
              <div className="section-heading">
                <div>
                  <div className="panel-kicker">Риски</div>
                  <h3>Что уже просит внимания</h3>
                </div>
                <span className="badge neutral">{data.lowStock.length} позиций</span>
              </div>

              {data.lowStock.length === 0 ? (
                <div className="empty-state">
                  Все позиции выше минимального порога. Сегодня можно работать без срочных дозаказов.
                </div>
              ) : (
                <div className="stack-list">
                  {data.lowStock.map((item) => (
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
                  <div className="panel-kicker">Лента смены</div>
                  <h3>Что происходило последним</h3>
                </div>
              </div>

              <div className="stack-list">
                {data.recentMovements.map((item) => (
                  <div key={item.id} className="data-row">
                    <div>
                      <strong>{item.skuName}</strong>
                      <div className="muted">
                        {item.type} · {new Date(item.createdAt).toLocaleString("ru-RU")}
                      </div>
                    </div>
                    <div className="value-pair">
                      <span>{item.quantity} шт</span>
                      <small>{item.performedByName}</small>
                    </div>
                  </div>
                ))}
              </div>
            </article>
          </section>
        </>
      ) : null}
    </div>
  );
}
