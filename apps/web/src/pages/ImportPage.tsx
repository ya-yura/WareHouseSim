import { ChangeEvent, useEffect, useMemo, useState } from "react";
import { api, SkuImportDraftRow, SkuImportReport } from "../lib/api";
import { parseCsvWithMeta, stringifyCsv } from "../lib/csv";

function parseBarcodes(text: string) {
  return text
    .split(/[\n\r|;,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function toDraftRow(values: Record<string, string>, lineNumber: number): SkuImportDraftRow {
  return {
    lineNumber,
    skuCode: values.skuCode ?? "",
    barcode: values.barcode ?? "",
    barcodes: parseBarcodes(values.barcodes ?? ""),
    name: values.name ?? "",
    unit: values.unit || "шт",
    reorderPoint: Number(values.reorderPoint ?? 0)
  };
}

async function workbookToCsvText(file: File) {
  const { Workbook } = await import("exceljs");
  const workbook = new Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const sheet = workbook.worksheets[0];

  if (!sheet) {
    return "";
  }

  const rows: Array<Record<string, string>> = [];
  const headerCells = sheet.getRow(1).values as Array<string | number | null>;
  const headers = headerCells.slice(1).map((cell) => String(cell ?? "").trim());

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) {
      return;
    }

    const record = headers.reduce<Record<string, string>>((accumulator, header, index) => {
      const cellValue = row.getCell(index + 1).value;
      accumulator[header] =
        typeof cellValue === "object" && cellValue && "text" in cellValue
          ? String(cellValue.text ?? "")
          : String(cellValue ?? "");
      return accumulator;
    }, {});

    if (Object.values(record).some((value) => value.trim().length > 0)) {
      rows.push(record);
    }
  });

  return stringifyCsv(rows);
}

function downloadTextFile(fileName: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export function ImportPage() {
  const [csvText, setCsvText] = useState(
    "skuCode,barcode,barcodes,name,unit,reorderPoint\nBOX-004,4607000010042,BOX-004-A|BOX-004-B,Коробка M,шт,12"
  );
  const [sourceLabel, setSourceLabel] = useState("Ручной ввод");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<SkuImportReport | null>(null);
  const [importResult, setImportResult] = useState<SkuImportReport | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [loadingImport, setLoadingImport] = useState(false);

  const rows = useMemo<SkuImportDraftRow[]>(() => {
    return parseCsvWithMeta(csvText).map((row) => toDraftRow(row.values, row.lineNumber));
  }, [csvText]);

  useEffect(() => {
    setPreview(null);
    setImportResult(null);
  }, [csvText]);

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    try {
      setError("");
      const lowerName = file.name.toLowerCase();
      const nextText = lowerName.endsWith(".xlsx") ? await workbookToCsvText(file) : await file.text();
      setCsvText(nextText);
      setSourceLabel(file.name);
      setNotice(`Файл ${file.name} загружен в предпросмотр`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось разобрать файл импорта");
    }
  };

  const runPreview = async () => {
    try {
      setLoadingPreview(true);
      setError("");
      const result = await api.previewSkuImport(rows);
      setPreview(result);
      setImportResult(null);
      setNotice(`Проверено ${result.summary.total} строк: готово ${result.summary.ready}, отклонено ${result.summary.rejected}`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось выполнить предпросмотр");
    } finally {
      setLoadingPreview(false);
    }
  };

  const submitImport = async () => {
    try {
      setLoadingImport(true);
      setError("");
      const result = await api.importSkus(rows);
      setImportResult(result);
      setPreview(result);
      setNotice(`Импорт завершен: принято ${result.summary.accepted}, отклонено ${result.summary.rejected}`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось выполнить импорт");
    } finally {
      setLoadingImport(false);
    }
  };

  const exportErrors = () => {
    const report = importResult ?? preview;
    if (!report?.errorReportCsv) {
      return;
    }

    downloadTextFile("sku-import-errors.csv", report.errorReportCsv, "text/csv;charset=utf-8");
  };

  const activeReport = importResult ?? preview;

  return (
    <div className="page-stack">
      <section className="page-hero surface-hero">
        <div className="hero-main">
          <div className="brand-kicker">Импорт каталога</div>
          <h2>CSV и Excel теперь проходят через validation report, а не через слепую загрузку</h2>
          <p className="hero-text">
            Сначала система показывает, что будет создано и что обновится, потом применяет только валидные строки и
            сразу отдает файл с причинами отклонения.
          </p>
        </div>
        <div className="hero-side">
          <div className="signal-card">
            <span className="signal-label">Шаблоны</span>
            <strong>CSV и XLSX готовы для скачивания</strong>
            <p>
              <a href="/templates/sku-import-template.csv">Скачать CSV</a>
              {" · "}
              <a href="/templates/sku-import-template.xlsx">Скачать Excel</a>
            </p>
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
            <span className="badge neutral">{sourceLabel}</span>
          </div>

          <input className="input" type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => void handleFile(event)} />
          <label className="field">
            <span>Колонки</span>
            <small className="field-hint">`skuCode`, `barcode`, `barcodes`, `name`, `unit`, `reorderPoint`</small>
          </label>
          <label className="field">
            <span>Импорт-данные</span>
            <textarea className="textarea code-area" value={csvText} onChange={(event) => setCsvText(event.target.value)} />
          </label>

          <div className="action-row">
            <button className="ghost-button" onClick={() => void runPreview()} disabled={loadingPreview || rows.length === 0}>
              {loadingPreview ? "Проверяем..." : "Проверить файл"}
            </button>
            <button className="primary-button" onClick={() => void submitImport()} disabled={loadingImport || rows.length === 0}>
              {loadingImport ? "Импортируем..." : "Импортировать валидные строки"}
            </button>
            <button className="ghost-button" onClick={exportErrors} disabled={!activeReport?.errorReportCsv}>
              Скачать reject-отчет
            </button>
          </div>
        </article>

        <article className="surface-card">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Шаг 2</div>
              <h3>Предпросмотр строк</h3>
            </div>
            <span className="badge neutral">{rows.length} строк</span>
          </div>

          {rows.length === 0 ? (
            <div className="empty-state">Добавьте CSV или XLSX, чтобы увидеть строки перед импортом.</div>
          ) : (
            <div className="preview-grid">
              {rows.map((row) => (
                <article key={`${row.lineNumber}-${row.skuCode}-${row.barcode}`} className="preview-card">
                  <strong>{row.name || "Без названия"}</strong>
                  <div className="muted">Строка {row.lineNumber} · {row.skuCode || "Без SKU"} · {row.barcode || "Без штрихкода"}</div>
                  <div className="inventory-meta">
                    <span>Ед.: {row.unit}</span>
                    <span>Мин. остаток: {Number.isFinite(row.reorderPoint) ? row.reorderPoint : "?"}</span>
                  </div>
                  {row.barcodes.length > 0 ? <small className="field-hint">Доп. коды: {row.barcodes.join(", ")}</small> : null}
                </article>
              ))}
            </div>
          )}
        </article>
      </section>

      <section className="content-grid">
        <article className="surface-card">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Шаг 3</div>
              <h3>Validation report</h3>
            </div>
            <span className="badge neutral">{activeReport ? activeReport.summary.total : 0}</span>
          </div>

          {activeReport ? (
            <div className="metric-grid metric-grid-wide">
              <div className="metric-card"><span>Всего</span><strong>{activeReport.summary.total}</strong></div>
              <div className="metric-card"><span>Готово</span><strong>{activeReport.summary.ready || activeReport.summary.accepted}</strong></div>
              <div className="metric-card"><span>Принято</span><strong>{activeReport.summary.accepted}</strong></div>
              <div className="metric-card"><span>Отклонено</span><strong>{activeReport.summary.rejected}</strong></div>
              <div className="metric-card"><span>Create / update</span><strong>{activeReport.summary.create} / {activeReport.summary.update}</strong></div>
            </div>
          ) : (
            <div className="empty-state">Сначала выполните предпросмотр, чтобы получить validation report.</div>
          )}
        </article>

        <article className="surface-card">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Шаг 4</div>
              <h3>Строки с результатом</h3>
            </div>
            <span className="badge neutral">{activeReport?.rows.length ?? 0}</span>
          </div>

          {activeReport ? (
            <div className="stack-list">
              {activeReport.rows.map((row) => (
                <div key={`${row.lineNumber}-${row.skuCode}-${row.barcode}`} className={`data-row ${row.status === "rejected" ? "emphasis-row" : ""}`}>
                  <div>
                    <strong>Строка {row.lineNumber}: {row.name || row.skuCode || "Без имени"}</strong>
                    <div className="muted">{row.mode === "create" ? "Создание" : "Обновление"} · {row.skuCode} · {row.barcode}</div>
                    {row.errors.length > 0 ? (
                      <small className="field-hint">{row.errors.map((item) => item.message).join(" | ")}</small>
                    ) : (
                      <small className="field-hint">Доп. коды: {row.barcodes.length > 0 ? row.barcodes.join(", ") : "нет"}</small>
                    )}
                  </div>
                  <div className="value-pair">
                    <span className={`badge ${row.status === "rejected" ? "danger" : row.status === "accepted" ? "success" : "warning"}`}>
                      {row.status === "rejected" ? "Отклонено" : row.status === "accepted" ? "Принято" : "Готово"}
                    </span>
                    <small>{row.unit} · мин. {Number.isFinite(row.reorderPoint) ? row.reorderPoint : "?"}</small>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state">Здесь появятся причины отклонений и статусы строк после preview/import.</div>
          )}
        </article>
      </section>
    </div>
  );
}
