import { ChangeEvent, useMemo, useState } from "react";
import { api } from "../lib/api";
import { parseCsv } from "../lib/csv";

interface ImportRow {
  skuCode: string;
  barcode: string;
  name: string;
  unit: string;
  reorderPoint: number;
}

export function ImportPage() {
  const [csvText, setCsvText] = useState(
    "skuCode,barcode,name,unit,reorderPoint\nBOX-004,4607000010042,Коробка M,шт,12"
  );
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const rows = useMemo<ImportRow[]>(() => {
    return parseCsv(csvText).map((row) => ({
      skuCode: row.skuCode ?? "",
      barcode: row.barcode ?? "",
      name: row.name ?? "",
      unit: row.unit || "шт",
      reorderPoint: Number(row.reorderPoint ?? 0)
    }));
  }, [csvText]);

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    setCsvText(await file.text());
  };

  const submit = async () => {
    try {
      setLoading(true);
      setError("");
      await api.importSkus(rows);
      setNotice(`Импорт завершен: ${rows.length} строк`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось импортировать CSV");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page-stack">
      <section className="page-hero surface-hero">
        <div className="hero-main">
          <div className="brand-kicker">Импорт каталога</div>
          <h2>Перенесите товары в систему за несколько минут</h2>
          <p className="hero-text">
            Подходит для первого запуска и для быстрых обновлений. CSV остается простым, а перед загрузкой вы
            видите чистый предпросмотр.
          </p>
        </div>
        <div className="hero-side">
          <div className="signal-card">
            <span className="signal-label">Нужные колонки</span>
            <strong>skuCode, barcode, name, unit, reorderPoint</strong>
            <p>Чем чище таблица на входе, тем быстрее склад начинает работать без ручной правки.</p>
          </div>
        </div>
      </section>

      {notice ? <div className="notice success">{notice}</div> : null}
      {error ? <div className="notice error">{error}</div> : null}

      <section className="content-grid">
        <article className="surface-card form-surface">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Шаг 1</div>
              <h3>Источник данных</h3>
            </div>
          </div>

          <input className="input" type="file" accept=".csv,text/csv" onChange={(event) => void handleFile(event)} />
          <label className="field">
            <span>CSV-данные</span>
            <textarea className="textarea code-area" value={csvText} onChange={(event) => setCsvText(event.target.value)} />
          </label>

          <button className="primary-button primary-button-wide" onClick={() => void submit()} disabled={loading || rows.length === 0}>
            {loading ? "Импортируем..." : "Загрузить в каталог"}
          </button>
        </article>

        <article className="surface-card">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Шаг 2</div>
              <h3>Предпросмотр</h3>
            </div>
            <span className="badge neutral">{rows.length} строк</span>
          </div>

          {rows.length === 0 ? (
            <div className="empty-state">Добавьте CSV, чтобы увидеть строки перед импортом.</div>
          ) : (
            <div className="preview-grid">
              {rows.map((row) => (
                <article key={`${row.skuCode}-${row.barcode}`} className="preview-card">
                  <strong>{row.name || "Без названия"}</strong>
                  <div className="muted">{row.skuCode || "Без SKU"} · {row.barcode || "Без штрихкода"}</div>
                  <div className="inventory-meta">
                    <span>Ед.: {row.unit}</span>
                    <span>Мин. остаток: {row.reorderPoint}</span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </article>
      </section>
    </div>
  );
}
