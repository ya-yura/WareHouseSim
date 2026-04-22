import { useEffect, useState } from "react";
import { api, AuditItem } from "../lib/api";

function actionLabel(item: AuditItem) {
  const map: Record<string, string> = {
    created: "Создание",
    imported: "Импорт",
    status_changed: "Смена статуса",
    progressed: "Ход выполнения",
    onec_catalog_sync: "Синхронизация каталога 1С",
    onec_stock_sync: "Синхронизация остатков 1С"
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
    integration: "Интеграция"
  };

  return map[entityType] ?? entityType;
}

export function AuditPage() {
  const [rows, setRows] = useState<AuditItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const load = async () => {
      try {
        setRows(await api.getAudit());
      } catch (requestError) {
        setError(requestError instanceof Error ? requestError.message : "Не удалось загрузить аудит");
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
          <div className="brand-kicker">История системы</div>
          <h2>Когда нужно понять, что произошло, ответ уже здесь</h2>
          <p className="hero-text">
            Аудит нужен не для бюрократии. Он нужен, чтобы быстро разбирать ошибки, видеть реальные изменения и
            не спорить о фактах внутри смены.
          </p>
        </div>
        <div className="hero-side">
          <div className="signal-card">
            <span className="signal-label">Что фиксируется</span>
            <strong>Создание, импорт, прогресс, движения, интеграции</strong>
            <p>Каждое важное действие остается в следе и помогает быстро восстановить контекст.</p>
          </div>
        </div>
      </section>

      {error ? <div className="notice error">{error}</div> : null}

      {loading ? (
        <div className="surface-card">Загружаем историю действий...</div>
      ) : rows.length === 0 ? (
        <div className="surface-card empty-state">История пока пуста. Как только в системе начнутся действия, след появится здесь.</div>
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

              <div className="muted">{new Date(item.createdAt).toLocaleString("ru-RU")}</div>
              <pre className="audit-pre">{JSON.stringify(item.details, null, 2)}</pre>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
