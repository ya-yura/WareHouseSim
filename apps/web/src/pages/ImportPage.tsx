import { ChangeEvent, useEffect, useMemo, useState } from "react";
import { api, IntegrationJobItem, OnecEndpointItem, SkuImportDraftRow, SkuImportReport } from "../lib/api";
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

function parseJsonPayload(text: string, label: string) {
  try {
    const parsed = JSON.parse(text) as unknown;

    if (Array.isArray(parsed)) {
      return {
        items: parsed
      };
    }

    if (typeof parsed === "object" && parsed && "items" in parsed) {
      return parsed as { items: Array<Record<string, unknown>> };
    }

    throw new Error(`${label}: ожидается массив или объект с полем items.`);
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : `${label}: не удалось разобрать JSON.`);
  }
}

function summarizeJob(job: IntegrationJobItem) {
  const summary =
    typeof job.responsePayload.summary === "object" && job.responsePayload.summary
      ? (job.responsePayload.summary as Record<string, unknown>)
      : null;

  if (!summary) {
    return "Без итоговой сводки";
  }

  const parts = [
    typeof summary.accepted === "number" ? `accepted ${summary.accepted}` : null,
    typeof summary.rejected === "number" ? `rejected ${summary.rejected}` : null,
    typeof summary.replayed === "number" ? `replay ${summary.replayed}` : null,
    typeof summary.factsSent === "number" ? `facts ${summary.factsSent}` : null
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(" · ") : "Сводка готова";
}

function defaultOnecCatalogPayload() {
  return JSON.stringify(
    [
      {
        Ref: "CAT-001",
        Code: "1C-BOX-001",
        EAN13: "4607000011001",
        Description: "Коробка из 1С",
        Unit: "шт",
        MinBalance: 5
      }
    ],
    null,
    2
  );
}

function defaultOnecDocumentPayload() {
  return JSON.stringify(
    [
      {
        externalId: "DOC-001",
        documentNumber: "UPD-001",
        documentDate: "2026-04-23",
        documentType: "receipt",
        skuCode: "1C-BOX-001",
        quantity: 3,
        targetLocationCode: "RCV-01",
        counterparty: "ООО Поставщик"
      }
    ],
    null,
    2
  );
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

  const [endpoint, setEndpoint] = useState<OnecEndpointItem | null>(null);
  const [jobs, setJobs] = useState<IntegrationJobItem[]>([]);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [endpointForm, setEndpointForm] = useState({
    status: "active" as OnecEndpointItem["status"],
    transport: "mock" as OnecEndpointItem["settings"]["transport"],
    baseUrl: "",
    autoRetryLimit: 1,
    factsExport: "/exchange/facts"
  });
  const [onecCatalogText, setOnecCatalogText] = useState(defaultOnecCatalogPayload());
  const [onecDocumentText, setOnecDocumentText] = useState(defaultOnecDocumentPayload());
  const [factsSince, setFactsSince] = useState("");
  const [savingEndpoint, setSavingEndpoint] = useState(false);
  const [runningOnecCatalog, setRunningOnecCatalog] = useState(false);
  const [runningOnecDocuments, setRunningOnecDocuments] = useState(false);
  const [runningFactsExport, setRunningFactsExport] = useState(false);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);

  const rows = useMemo<SkuImportDraftRow[]>(() => {
    return parseCsvWithMeta(csvText).map((row) => toDraftRow(row.values, row.lineNumber));
  }, [csvText]);

  useEffect(() => {
    setPreview(null);
    setImportResult(null);
  }, [csvText]);

  const loadIntegrations = async () => {
    try {
      setJobsLoading(true);
      const [endpointData, jobsData] = await Promise.all([
        api.getOnecEndpoint(),
        api.getIntegrationJobs({ limit: 10 })
      ]);
      setEndpoint(endpointData);
      setJobs(jobsData);
      setEndpointForm({
        status: endpointData.status,
        transport: endpointData.settings.transport,
        baseUrl: endpointData.baseUrl ?? "",
        autoRetryLimit: endpointData.settings.autoRetryLimit,
        factsExport: endpointData.settings.paths.factsExport
      });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось загрузить контур 1С");
    } finally {
      setJobsLoading(false);
    }
  };

  useEffect(() => {
    void loadIntegrations();
  }, []);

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

  const saveEndpoint = async () => {
    try {
      setSavingEndpoint(true);
      setError("");
      const updated = await api.updateOnecEndpoint({
        status: endpointForm.status,
        baseUrl: endpointForm.baseUrl.trim() ? endpointForm.baseUrl.trim() : null,
        settings: {
          transport: endpointForm.transport,
          autoRetryLimit: endpointForm.autoRetryLimit,
          paths: {
            factsExport: endpointForm.factsExport,
            catalogImport: endpoint?.settings.paths.catalogImport ?? "/catalog/import",
            documentImport: endpoint?.settings.paths.documentImport ?? "/documents/import"
          }
        }
      });
      setEndpoint(updated);
      setNotice("Параметры 1С-коннектора сохранены");
      await loadIntegrations();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось сохранить настройки 1С");
    } finally {
      setSavingEndpoint(false);
    }
  };

  const submitOnecCatalog = async () => {
    try {
      setRunningOnecCatalog(true);
      setError("");
      const job = await api.importOnecCatalog(parseJsonPayload(onecCatalogText, "Каталог 1С"));
      setNotice(`1С-каталог обработан: ${summarizeJob(job)}`);
      await loadIntegrations();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось запустить импорт каталога 1С");
    } finally {
      setRunningOnecCatalog(false);
    }
  };

  const submitOnecDocuments = async () => {
    try {
      setRunningOnecDocuments(true);
      setError("");
      const job = await api.importOnecDocuments(parseJsonPayload(onecDocumentText, "Документы 1С"));
      setNotice(`Документы 1С обработаны: ${summarizeJob(job)}`);
      await loadIntegrations();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось запустить импорт документов 1С");
    } finally {
      setRunningOnecDocuments(false);
    }
  };

  const submitFactsExport = async () => {
    try {
      setRunningFactsExport(true);
      setError("");
      const job = await api.exportOnecFacts({
        since: factsSince ? new Date(factsSince).toISOString() : undefined,
        limit: 100,
        includeInventoryAdjustments: true
      });
      setNotice(`Экспорт фактов выполнен: ${summarizeJob(job)}`);
      await loadIntegrations();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось экспортировать факты в 1С");
    } finally {
      setRunningFactsExport(false);
    }
  };

  const retryJob = async (jobId: string) => {
    try {
      setRetryingJobId(jobId);
      setError("");
      const job = await api.retryIntegrationJob(jobId);
      setNotice(`Повторный запуск job завершен: ${summarizeJob(job)}`);
      await loadIntegrations();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Не удалось повторить integration job");
    } finally {
      setRetryingJobId(null);
    }
  };

  const activeReport = importResult ?? preview;

  return (
    <div className="page-stack">
      <section className="page-hero surface-hero">
        <div className="hero-main">
          <div className="brand-kicker">Импорт и обмен</div>
          <h2>CSV/XLSX и 1С теперь живут в одном контролируемом контуре с журналом jobs</h2>
          <p className="hero-text">
            Здесь можно быстро поднять каталог вручную, а затем переключиться на JSON-пакеты 1С, посмотреть retry,
            dead-letter и понять, что именно ушло во внешний обмен.
          </p>
        </div>
        <div className="hero-side">
          <div className="signal-card">
            <span className="signal-label">Stage 11</span>
            <strong>1С connector, retry и журнал обмена</strong>
            <p>Новые jobs больше не теряются в логах и видны владельцу или администратору прямо в продукте.</p>
          </div>
        </div>
      </section>

      {notice ? <div className="notice success">{notice}</div> : null}
      {error ? <div className="notice error">{error}</div> : null}

      <section className="surface-card">
        <div className="section-heading">
          <div>
            <div className="panel-kicker">1С connector</div>
            <h3>Транспорт, retry и базовый endpoint обмена</h3>
          </div>
          <span className={`badge ${endpointForm.status === "active" ? "success" : "warning"}`}>
            {endpointForm.status === "active" ? "Активен" : "Отключен"}
          </span>
        </div>

        <div className="form-grid">
          <label className="field">
            <span>Статус</span>
            <select
              className="input"
              value={endpointForm.status}
              onChange={(event) =>
                setEndpointForm({ ...endpointForm, status: event.target.value as OnecEndpointItem["status"] })
              }
            >
              <option value="active">active</option>
              <option value="inactive">inactive</option>
            </select>
          </label>

          <label className="field">
            <span>Транспорт</span>
            <select
              className="input"
              value={endpointForm.transport}
              onChange={(event) =>
                setEndpointForm({
                  ...endpointForm,
                  transport: event.target.value as OnecEndpointItem["settings"]["transport"]
                })
              }
            >
              <option value="mock">mock</option>
              <option value="http_service">http_service</option>
              <option value="odata">odata</option>
            </select>
          </label>

          <label className="field">
            <span>Base URL</span>
            <input
              className="input"
              value={endpointForm.baseUrl}
              onChange={(event) => setEndpointForm({ ...endpointForm, baseUrl: event.target.value })}
              placeholder="https://1c.example.local"
            />
          </label>

          <label className="field">
            <span>Авто-retry</span>
            <input
              className="input"
              type="number"
              min={0}
              max={3}
              value={endpointForm.autoRetryLimit}
              onChange={(event) =>
                setEndpointForm({
                  ...endpointForm,
                  autoRetryLimit: Number(event.target.value || 0)
                })
              }
            />
          </label>

          <label className="field field-wide">
            <span>Path для фактов</span>
            <input
              className="input"
              value={endpointForm.factsExport}
              onChange={(event) => setEndpointForm({ ...endpointForm, factsExport: event.target.value })}
              placeholder="/exchange/facts"
            />
            <small className="field-hint">
              Каталог и документы используют совместимый adapter-парсер, а факты могут уходить во внешний HTTP/OData endpoint.
            </small>
          </label>

          <div className="action-row field-wide">
            <button className="primary-button" onClick={() => void saveEndpoint()} disabled={savingEndpoint}>
              {savingEndpoint ? "Сохраняем..." : "Сохранить connector"}
            </button>
            <span className="field-hint">
              Последнее обновление: {endpoint ? new Date(endpoint.updatedAt).toLocaleString("ru-RU") : "—"}
            </span>
          </div>
        </div>
      </section>

      <section className="content-grid">
        <article className="surface-card form-surface">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">Шаг 1</div>
              <h3>Источник CSV/XLSX</h3>
            </div>
            <span className="badge neutral">{sourceLabel}</span>
          </div>

          <input
            className="input"
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(event) => void handleFile(event)}
          />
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
                  <div className="muted">
                    Строка {row.lineNumber} · {row.skuCode || "Без SKU"} · {row.barcode || "Без штрихкода"}
                  </div>
                  <div className="inventory-meta">
                    <span>Ед.: {row.unit}</span>
                    <span>Мин. остаток: {Number.isFinite(row.reorderPoint) ? row.reorderPoint : "?"}</span>
                  </div>
                  {row.barcodes.length > 0 ? (
                    <small className="field-hint">Доп. коды: {row.barcodes.join(", ")}</small>
                  ) : null}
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
                <div
                  key={`${row.lineNumber}-${row.skuCode}-${row.barcode}`}
                  className={`data-row ${row.status === "rejected" ? "emphasis-row" : ""}`}
                >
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

      <section className="content-grid">
        <article className="surface-card">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">1С каталог</div>
              <h3>Импорт номенклатуры через alias-based JSON</h3>
            </div>
          </div>
          <label className="field">
            <span>Payload 1С</span>
            <textarea className="textarea code-area" value={onecCatalogText} onChange={(event) => setOnecCatalogText(event.target.value)} />
            <small className="field-hint">Можно передать массив строк или объект с ключом `items`.</small>
          </label>
          <div className="action-row">
            <button className="primary-button" onClick={() => void submitOnecCatalog()} disabled={runningOnecCatalog}>
              {runningOnecCatalog ? "Обрабатываем..." : "Импортировать каталог 1С"}
            </button>
          </div>
        </article>

        <article className="surface-card">
          <div className="section-heading">
            <div>
              <div className="panel-kicker">1С документы</div>
              <h3>Импорт receipt/transfer без ручного создания задач</h3>
            </div>
          </div>
          <label className="field">
            <span>Payload документов</span>
            <textarea className="textarea code-area" value={onecDocumentText} onChange={(event) => setOnecDocumentText(event.target.value)} />
            <small className="field-hint">Сейчас поддерживаются документы `receipt` и `transfer`.</small>
          </label>
          <div className="action-row">
            <button className="primary-button" onClick={() => void submitOnecDocuments()} disabled={runningOnecDocuments}>
              {runningOnecDocuments ? "Обрабатываем..." : "Импортировать документы 1С"}
            </button>
          </div>
        </article>
      </section>

      <section className="surface-card">
        <div className="section-heading">
          <div>
            <div className="panel-kicker">Экспорт фактов</div>
            <h3>Receipt, transfer и inventory adjustment во внешний обмен</h3>
          </div>
        </div>
        <div className="form-grid">
          <label className="field">
            <span>Начиная с</span>
            <input
              className="input"
              type="datetime-local"
              value={factsSince}
              onChange={(event) => setFactsSince(event.target.value)}
            />
          </label>
          <div className="action-row field-wide">
            <button className="primary-button" onClick={() => void submitFactsExport()} disabled={runningFactsExport}>
              {runningFactsExport ? "Экспортируем..." : "Отправить факты в 1С"}
            </button>
            <span className="field-hint">
              Для `mock` транспорта job завершится локально, для `http_service/odata` уйдет на внешний endpoint.
            </span>
          </div>
        </div>
      </section>

      <section className="surface-card">
        <div className="section-heading">
          <div>
            <div className="panel-kicker">Журнал обмена</div>
            <h3>Retry, dead-letter и последняя ошибка по integration jobs</h3>
          </div>
          <span className="badge neutral">{jobs.length}</span>
        </div>

        {jobsLoading ? (
          <div className="empty-state">Загружаем jobs 1С...</div>
        ) : jobs.length === 0 ? (
          <div className="empty-state">Jobs пока нет. Первый импорт или экспорт появится здесь автоматически.</div>
        ) : (
          <div className="stack-list">
            {jobs.map((job) => (
              <div key={job.id} className="data-row sync-history-row">
                <div>
                  <strong>{job.entityType} · {job.direction}</strong>
                  <div className="muted">
                    {job.endpoint.name ?? "1C connector"} · attempts {job.attempts} · status {job.status}
                  </div>
                  <small className="field-hint">
                    {new Date(job.createdAt).toLocaleString("ru-RU")}
                    {job.lastError ? ` · ${job.lastError}` : ""}
                  </small>
                </div>
                <div className="value-pair">
                  <span className={`badge ${job.status === "completed" ? "success" : job.deadLetter ? "danger" : "warning"}`}>
                    {summarizeJob(job)}
                  </span>
                  {job.canRetry ? (
                    <button
                      className="ghost-button"
                      onClick={() => void retryJob(job.id)}
                      disabled={retryingJobId === job.id}
                    >
                      {retryingJobId === job.id ? "Повторяем..." : "Retry"}
                    </button>
                  ) : (
                    <small>{job.deadLetter ? "dead-letter" : "ok"}</small>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
