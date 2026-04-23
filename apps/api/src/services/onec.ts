import { PoolClient } from "pg";
import { z } from "zod";
import { AuthUser, managerRoles } from "../auth";
import { query, withTransaction } from "../db";
import { SkuInput, importSkus, skuInputSchema } from "./catalog";
import { recordAudit } from "./inventory";
import { createTask } from "./tasks";
import { badRequest, notFound } from "../utils";

const onecTransportSchema = z.enum(["mock", "http_service", "odata"]);

const onecEndpointSettingsPatchSchema = z
  .object({
    transport: onecTransportSchema.optional(),
    autoRetryLimit: z.coerce.number().int().min(0).max(3).optional(),
    paths: z
      .object({
        factsExport: z.string().trim().min(1).optional(),
        catalogImport: z.string().trim().min(1).optional(),
        documentImport: z.string().trim().min(1).optional()
      })
      .partial()
      .optional(),
    fieldAliases: z
      .object({
        catalog: z.record(z.array(z.string().trim().min(1)).min(1)).optional(),
        document: z.record(z.array(z.string().trim().min(1)).min(1)).optional()
      })
      .partial()
      .optional()
  })
  .default({});

const defaultOnecSettings = {
  transport: "mock" as const,
  autoRetryLimit: 1,
  paths: {
    factsExport: "/exchange/facts",
    catalogImport: "/catalog/import",
    documentImport: "/documents/import"
  },
  fieldAliases: {
    catalog: {},
    document: {}
  }
};

export const onecEndpointUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  status: z.enum(["active", "inactive"]).optional(),
  baseUrl: z.union([z.string().trim().url(), z.literal(""), z.null()]).optional(),
  settings: onecEndpointSettingsPatchSchema.optional()
});

export const onecCatalogImportSchema = z.object({
  items: z.array(z.record(z.string(), z.unknown())).min(1).max(500)
});

export const onecDocumentsImportSchema = z.object({
  items: z.array(z.record(z.string(), z.unknown())).min(1).max(500)
});

export const onecFactsExportSchema = z.object({
  since: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  includeInventoryAdjustments: z.boolean().default(true)
});

type OnecEndpointSettings = ReturnType<typeof normalizeOnecSettings>;
type OnecEndpointUpdateInput = z.infer<typeof onecEndpointUpdateSchema>;
export type OnecCatalogImportInput = z.infer<typeof onecCatalogImportSchema>;
export type OnecDocumentsImportInput = z.infer<typeof onecDocumentsImportSchema>;
export type OnecFactsExportInput = z.infer<typeof onecFactsExportSchema>;

type EndpointRow = {
  id: string;
  name: string;
  status: "active" | "inactive";
  base_url: string | null;
  settings: Record<string, unknown> | null;
  updated_at: string;
};

type JobRow = {
  id: string;
  direction: "pull" | "push";
  entity_type: string;
  status: "pending" | "processing" | "completed" | "failed" | "manual_retry";
  request_payload: Record<string, unknown>;
  response_payload: Record<string, unknown>;
  last_error: string | null;
  last_error_code: string | null;
  attempts: number;
  dead_letter: boolean;
  created_at: string;
  updated_at: string;
  processed_at: string | null;
  endpoint_id: string | null;
  endpoint_name: string | null;
  endpoint_status: "active" | "inactive" | null;
};

export type IntegrationJobView = {
  id: string;
  direction: "pull" | "push";
  entityType: string;
  status: "pending" | "processing" | "completed" | "failed" | "manual_retry";
  attempts: number;
  deadLetter: boolean;
  lastError: string | null;
  lastErrorCode: string | null;
  createdAt: string;
  updatedAt: string;
  processedAt: string | null;
  endpoint: {
    id: string | null;
    name: string | null;
    status: "active" | "inactive" | null;
  };
  requestPayload: Record<string, unknown>;
  responsePayload: Record<string, unknown>;
  canRetry: boolean;
};

export type OnecEndpointView = {
  id: string;
  name: string;
  status: "active" | "inactive";
  baseUrl: string | null;
  settings: OnecEndpointSettings;
  updatedAt: string;
};

type MappingReject = {
  lineNumber: number;
  externalId: string | null;
  code: string;
  message: string;
};

type MappedCatalogItem = {
  lineNumber: number;
  externalId: string | null;
  payload: SkuInput;
};

type SupportedDocumentType = "receipt" | "transfer";

type MappedDocument = {
  lineNumber: number;
  externalId: string | null;
  documentNumber: string;
  documentDate: string | null;
  documentType: SupportedDocumentType;
  skuCode: string | null;
  barcode: string | null;
  quantity: number;
  sourceLocationCode: string | null;
  targetLocationCode: string | null;
  counterparty: string | null;
  assigneeEmail: string | null;
  title: string;
  note: string;
};

type ExportFact = {
  externalId: string;
  factType: "receipt" | "transfer" | "inventory_adjustment";
  occurredAt: string;
  skuCode: string;
  barcode: string;
  quantity: number;
  sourceLocationCode: string | null;
  targetLocationCode: string | null;
  documentNumber: string | null;
  documentDate: string | null;
  counterparty: string | null;
  note: string | null;
};

type ClassifiedJobError = {
  retryable: boolean;
  code: string;
  message: string;
};

const defaultCatalogAliases = {
  externalId: ["externalId", "id", "ref", "Ref"],
  skuCode: ["skuCode", "code", "Code", "article", "Артикул"],
  barcode: ["barcode", "ean13", "EAN13", "ean", "Barcode"],
  barcodes: ["barcodes", "extraBarcodes", "additionalBarcodes", "Barcodes"],
  name: ["name", "Name", "title", "Description", "description"],
  unit: ["unit", "Unit", "uom", "unitOfMeasure"],
  reorderPoint: ["reorderPoint", "ReorderPoint", "minBalance", "safetyStock"]
} as const;

const defaultDocumentAliases = {
  externalId: ["externalId", "id", "ref", "Ref"],
  documentNumber: ["documentNumber", "number", "Number", "docNo", "DocNumber"],
  documentDate: ["documentDate", "date", "Date"],
  documentType: ["documentType", "type", "Type", "kind", "operationType"],
  skuCode: ["skuCode", "sku", "code", "Code", "article"],
  barcode: ["barcode", "ean13", "EAN13", "Barcode"],
  quantity: ["quantity", "qty", "Quantity"],
  sourceLocationCode: ["sourceLocationCode", "sourceLocation", "fromCell", "SourceLocationCode"],
  targetLocationCode: ["targetLocationCode", "targetLocation", "toCell", "TargetLocationCode"],
  counterparty: ["counterparty", "supplier", "partner", "Counterparty"],
  assigneeEmail: ["assigneeEmail", "workerEmail", "employeeEmail", "AssigneeEmail"],
  title: ["title", "taskTitle", "Title"],
  note: ["note", "comment", "Comment"]
} as const;

function normalizeOnecSettings(raw: unknown) {
  const patch = onecEndpointSettingsPatchSchema.parse(raw ?? {});

  return {
    transport: patch.transport ?? defaultOnecSettings.transport,
    autoRetryLimit: patch.autoRetryLimit ?? defaultOnecSettings.autoRetryLimit,
    paths: {
      ...defaultOnecSettings.paths,
      ...(patch.paths ?? {})
    },
    fieldAliases: {
      catalog: patch.fieldAliases?.catalog ?? {},
      document: patch.fieldAliases?.document ?? {}
    }
  };
}

function mergeOnecSettings(current: OnecEndpointSettings, patch: unknown) {
  const parsed = onecEndpointSettingsPatchSchema.parse(patch ?? {});

  return normalizeOnecSettings({
    transport: parsed.transport ?? current.transport,
    autoRetryLimit: parsed.autoRetryLimit ?? current.autoRetryLimit,
    paths: {
      ...current.paths,
      ...(parsed.paths ?? {})
    },
    fieldAliases: {
      catalog: parsed.fieldAliases?.catalog ?? current.fieldAliases.catalog,
      document: parsed.fieldAliases?.document ?? current.fieldAliases.document
    }
  });
}

function mapEndpointRow(row: EndpointRow): OnecEndpointView {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    baseUrl: row.base_url,
    settings: normalizeOnecSettings(row.settings),
    updatedAt: row.updated_at
  };
}

function mapJobRow(row: JobRow): IntegrationJobView {
  return {
    id: row.id,
    direction: row.direction,
    entityType: row.entity_type,
    status: row.status,
    attempts: row.attempts,
    deadLetter: row.dead_letter,
    lastError: row.last_error,
    lastErrorCode: row.last_error_code,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    processedAt: row.processed_at,
    endpoint: {
      id: row.endpoint_id,
      name: row.endpoint_name,
      status: row.endpoint_status
    },
    requestPayload: row.request_payload ?? {},
    responsePayload: row.response_payload ?? {},
    canRetry: row.status === "failed" || row.status === "manual_retry"
  };
}

function pickFirstValue(raw: Record<string, unknown>, aliases: readonly string[]) {
  for (const alias of aliases) {
    if (!(alias in raw)) {
      continue;
    }

    const value = raw[alias];
    if (value === undefined || value === null) {
      continue;
    }

    if (typeof value === "string" && value.trim().length === 0) {
      continue;
    }

    return value;
  }

  return undefined;
}

function toStringValue(value: unknown) {
  if (value === undefined || value === null) {
    return null;
  }

  const normalized = String(value).trim();
  return normalized.length > 0 ? normalized : null;
}

function toNumberValue(value: unknown) {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const normalized = Number(value);
  return Number.isFinite(normalized) ? normalized : null;
}

function toStringArray(value: unknown) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }

  if (typeof value === "string") {
    return value
      .split(/[\n\r|;,]+/)
      .map((item) => item.trim())
      .filter(Boolean);
  }

  return [];
}

function buildCatalogAliases(settings: OnecEndpointSettings) {
  return {
    externalId: settings.fieldAliases.catalog.externalId ?? defaultCatalogAliases.externalId,
    skuCode: settings.fieldAliases.catalog.skuCode ?? defaultCatalogAliases.skuCode,
    barcode: settings.fieldAliases.catalog.barcode ?? defaultCatalogAliases.barcode,
    barcodes: settings.fieldAliases.catalog.barcodes ?? defaultCatalogAliases.barcodes,
    name: settings.fieldAliases.catalog.name ?? defaultCatalogAliases.name,
    unit: settings.fieldAliases.catalog.unit ?? defaultCatalogAliases.unit,
    reorderPoint: settings.fieldAliases.catalog.reorderPoint ?? defaultCatalogAliases.reorderPoint
  };
}

function buildDocumentAliases(settings: OnecEndpointSettings) {
  return {
    externalId: settings.fieldAliases.document.externalId ?? defaultDocumentAliases.externalId,
    documentNumber: settings.fieldAliases.document.documentNumber ?? defaultDocumentAliases.documentNumber,
    documentDate: settings.fieldAliases.document.documentDate ?? defaultDocumentAliases.documentDate,
    documentType: settings.fieldAliases.document.documentType ?? defaultDocumentAliases.documentType,
    skuCode: settings.fieldAliases.document.skuCode ?? defaultDocumentAliases.skuCode,
    barcode: settings.fieldAliases.document.barcode ?? defaultDocumentAliases.barcode,
    quantity: settings.fieldAliases.document.quantity ?? defaultDocumentAliases.quantity,
    sourceLocationCode:
      settings.fieldAliases.document.sourceLocationCode ?? defaultDocumentAliases.sourceLocationCode,
    targetLocationCode:
      settings.fieldAliases.document.targetLocationCode ?? defaultDocumentAliases.targetLocationCode,
    counterparty: settings.fieldAliases.document.counterparty ?? defaultDocumentAliases.counterparty,
    assigneeEmail: settings.fieldAliases.document.assigneeEmail ?? defaultDocumentAliases.assigneeEmail,
    title: settings.fieldAliases.document.title ?? defaultDocumentAliases.title,
    note: settings.fieldAliases.document.note ?? defaultDocumentAliases.note
  };
}

function normalizeDocumentType(rawType: string | null) {
  const normalized = rawType?.trim().toLowerCase() ?? "";

  if (["receipt", "receive", "incoming", "приемка"].includes(normalized)) {
    return "receipt" as const;
  }

  if (["transfer", "move", "relocation", "перемещение"].includes(normalized)) {
    return "transfer" as const;
  }

  return null;
}

export function mapOnecCatalogItems(items: Array<Record<string, unknown>>, settings?: unknown) {
  const normalizedSettings = normalizeOnecSettings(settings);
  const aliases = buildCatalogAliases(normalizedSettings);
  const accepted: MappedCatalogItem[] = [];
  const rejected: MappingReject[] = [];

  items.forEach((item, index) => {
    const lineNumber = index + 1;
    const externalId = toStringValue(pickFirstValue(item, aliases.externalId));
    const payloadCandidate = {
      skuCode: toStringValue(pickFirstValue(item, aliases.skuCode)) ?? "",
      barcode: toStringValue(pickFirstValue(item, aliases.barcode)) ?? "",
      barcodes: toStringArray(pickFirstValue(item, aliases.barcodes)),
      name: toStringValue(pickFirstValue(item, aliases.name)) ?? "",
      unit: toStringValue(pickFirstValue(item, aliases.unit)) ?? "шт",
      reorderPoint: toNumberValue(pickFirstValue(item, aliases.reorderPoint)) ?? 0,
      active: true,
      markable: false
    };

    const parsed = skuInputSchema.safeParse(payloadCandidate);
    if (!parsed.success) {
      rejected.push({
        lineNumber,
        externalId,
        code: "catalog_mapping_invalid",
        message: parsed.error.issues.map((issue) => issue.message).join(" | ")
      });
      return;
    }

    accepted.push({
      lineNumber,
      externalId,
      payload: parsed.data
    });
  });

  return {
    accepted,
    rejected
  };
}

export function mapOnecDocuments(items: Array<Record<string, unknown>>, settings?: unknown) {
  const normalizedSettings = normalizeOnecSettings(settings);
  const aliases = buildDocumentAliases(normalizedSettings);
  const accepted: MappedDocument[] = [];
  const rejected: MappingReject[] = [];

  items.forEach((item, index) => {
    const lineNumber = index + 1;
    const externalId = toStringValue(pickFirstValue(item, aliases.externalId));
    const documentType = normalizeDocumentType(toStringValue(pickFirstValue(item, aliases.documentType)));
    const documentNumber =
      toStringValue(pickFirstValue(item, aliases.documentNumber)) ??
      externalId ??
      `1C-DOC-${String(lineNumber).padStart(3, "0")}`;
    const documentDate = toStringValue(pickFirstValue(item, aliases.documentDate));
    const quantity = toNumberValue(pickFirstValue(item, aliases.quantity));
    const sourceLocationCode = toStringValue(pickFirstValue(item, aliases.sourceLocationCode));
    const targetLocationCode = toStringValue(pickFirstValue(item, aliases.targetLocationCode));
    const skuCode = toStringValue(pickFirstValue(item, aliases.skuCode));
    const barcode = toStringValue(pickFirstValue(item, aliases.barcode));

    if (!documentType) {
      rejected.push({
        lineNumber,
        externalId,
        code: "document_type_unsupported",
        message: "Сейчас поддерживаются только документы receipt/transfer."
      });
      return;
    }

    if (!quantity || !Number.isInteger(quantity) || quantity <= 0) {
      rejected.push({
        lineNumber,
        externalId,
        code: "document_quantity_invalid",
        message: "Количество документа должно быть целым числом больше нуля."
      });
      return;
    }

    if (!skuCode && !barcode) {
      rejected.push({
        lineNumber,
        externalId,
        code: "document_sku_missing",
        message: "Для документа нужен skuCode или barcode."
      });
      return;
    }

    if (documentType === "receipt" && !targetLocationCode) {
      rejected.push({
        lineNumber,
        externalId,
        code: "receipt_target_missing",
        message: "Для приемки нужна целевая ячейка."
      });
      return;
    }

    if (documentType === "transfer" && (!sourceLocationCode || !targetLocationCode)) {
      rejected.push({
        lineNumber,
        externalId,
        code: "transfer_locations_missing",
        message: "Для перемещения нужны и source, и target ячейки."
      });
      return;
    }

    accepted.push({
      lineNumber,
      externalId,
      documentNumber,
      documentDate,
      documentType,
      skuCode,
      barcode,
      quantity,
      sourceLocationCode,
      targetLocationCode,
      counterparty: toStringValue(pickFirstValue(item, aliases.counterparty)),
      assigneeEmail: toStringValue(pickFirstValue(item, aliases.assigneeEmail)),
      title:
        toStringValue(pickFirstValue(item, aliases.title)) ??
        (documentType === "receipt"
          ? `Приемка 1С ${documentNumber}`
          : `Перемещение 1С ${documentNumber}`),
      note:
        toStringValue(pickFirstValue(item, aliases.note)) ??
        `Импортировано из 1С по документу ${documentNumber}`
    });
  });

  return {
    accepted,
    rejected
  };
}

function classifyJobError(error: unknown): ClassifiedJobError {
  if (typeof error === "object" && error && "retryable" in error && error.retryable === true) {
    return {
      retryable: true,
      code:
        "errorCode" in error && typeof error.errorCode === "string"
          ? error.errorCode
          : "connector_unavailable",
      message:
        error instanceof Error && error.message ? error.message : "Внешний endpoint 1С временно недоступен"
    };
  }

  const status =
    typeof error === "object" && error && "status" in error && typeof error.status === "number"
      ? error.status
      : 500;

  if (status >= 500) {
    return {
      retryable: true,
      code: "connector_unavailable",
      message: error instanceof Error && error.message ? error.message : "Внешний endpoint 1С недоступен"
    };
  }

  return {
    retryable: false,
    code:
      typeof error === "object" && error && "errorCode" in error && typeof error.errorCode === "string"
        ? error.errorCode
        : "mapping_or_reconciliation_failed",
    message: error instanceof Error && error.message ? error.message : "Не удалось сопоставить данные 1С"
  };
}

function connectorFailure(message: string, errorCode = "connector_unavailable") {
  const error = new Error(message) as Error & {
    retryable?: boolean;
    errorCode?: string;
    status?: number;
  };

  error.retryable = true;
  error.errorCode = errorCode;
  error.status = 503;
  return error;
}

async function getOrCreateOnecEndpoint(actor: AuthUser) {
  const existing = await query<EndpointRow>(
    `
      SELECT id, name, status, base_url, settings, updated_at
      FROM integration_endpoints
      WHERE warehouse_id = $1
        AND provider = 'onec'
      ORDER BY updated_at DESC
      LIMIT 1
    `,
    [actor.warehouseId]
  );

  if (existing.rowCount) {
    return mapEndpointRow(existing.rows[0]);
  }

  const created = await query<EndpointRow>(
    `
      INSERT INTO integration_endpoints (
        tenant_id,
        warehouse_id,
        provider,
        name,
        status,
        base_url,
        settings
      )
      VALUES ($1, $2, 'onec', '1C connector', 'active', NULL, $3::jsonb)
      RETURNING id, name, status, base_url, settings, updated_at
    `,
    [actor.tenantId, actor.warehouseId, JSON.stringify(defaultOnecSettings)]
  );

  return mapEndpointRow(created.rows[0]);
}

export async function getOnecEndpoint(actor: AuthUser) {
  if (!managerRoles.includes(actor.role as (typeof managerRoles)[number])) {
    throw badRequest("Журнал интеграции доступен только владельцу или администратору");
  }

  return getOrCreateOnecEndpoint(actor);
}

export async function updateOnecEndpoint(actor: AuthUser, input: OnecEndpointUpdateInput) {
  const current = await getOrCreateOnecEndpoint(actor);
  const settings = input.settings ? mergeOnecSettings(current.settings, input.settings) : current.settings;
  const baseUrl = input.baseUrl === "" ? null : input.baseUrl ?? current.baseUrl;

  const updated = await query<EndpointRow>(
    `
      UPDATE integration_endpoints
      SET name = $2,
          status = $3,
          base_url = $4,
          settings = $5::jsonb,
          updated_at = NOW()
      WHERE id = $1
      RETURNING id, name, status, base_url, settings, updated_at
    `,
    [
      current.id,
      input.name ?? current.name,
      input.status ?? current.status,
      baseUrl,
      JSON.stringify(settings)
    ]
  );

  return mapEndpointRow(updated.rows[0]);
}

async function createIntegrationJob(
  actor: AuthUser,
  endpointId: string,
  direction: "pull" | "push",
  entityType: string,
  requestPayload: Record<string, unknown>
) {
  const result = await query<{ id: string }>(
    `
      INSERT INTO integration_jobs (
        tenant_id,
        warehouse_id,
        endpoint_id,
        direction,
        entity_type,
        status,
        request_payload,
        response_payload,
        attempts,
        dead_letter
      )
      VALUES ($1, $2, $3, $4, $5, 'pending', $6::jsonb, '{}'::jsonb, 0, FALSE)
      RETURNING id
    `,
    [actor.tenantId, actor.warehouseId, endpointId, direction, entityType, JSON.stringify(requestPayload)]
  );

  return result.rows[0].id;
}

async function loadIntegrationJob(warehouseId: string, jobId: string) {
  const result = await query<JobRow>(
    `
      SELECT jobs.id,
             jobs.direction,
             jobs.entity_type,
             jobs.status,
             jobs.request_payload,
             jobs.response_payload,
             jobs.last_error,
             jobs.last_error_code,
             jobs.attempts,
             jobs.dead_letter,
             jobs.created_at,
             jobs.updated_at,
             jobs.processed_at,
             endpoint.id AS endpoint_id,
             endpoint.name AS endpoint_name,
             endpoint.status AS endpoint_status
      FROM integration_jobs jobs
      LEFT JOIN integration_endpoints endpoint ON endpoint.id = jobs.endpoint_id
      WHERE jobs.warehouse_id = $1
        AND jobs.id = $2
      LIMIT 1
    `,
    [warehouseId, jobId]
  );

  if (!result.rowCount) {
    throw notFound("Integration job не найден");
  }

  return result.rows[0];
}

export async function listIntegrationJobs(
  actor: AuthUser,
  filters?: {
    limit?: number;
    status?: IntegrationJobView["status"];
  }
) {
  if (!managerRoles.includes(actor.role as (typeof managerRoles)[number])) {
    return [];
  }

  const params: unknown[] = [actor.warehouseId];
  let sql = `
    SELECT jobs.id,
           jobs.direction,
           jobs.entity_type,
           jobs.status,
           jobs.request_payload,
           jobs.response_payload,
           jobs.last_error,
           jobs.last_error_code,
           jobs.attempts,
           jobs.dead_letter,
           jobs.created_at,
           jobs.updated_at,
           jobs.processed_at,
           endpoint.id AS endpoint_id,
           endpoint.name AS endpoint_name,
           endpoint.status AS endpoint_status
    FROM integration_jobs jobs
    LEFT JOIN integration_endpoints endpoint ON endpoint.id = jobs.endpoint_id
    WHERE jobs.warehouse_id = $1
  `;

  if (filters?.status) {
    params.push(filters.status);
    sql += ` AND jobs.status = $${params.length}`;
  }

  params.push(Math.min(filters?.limit ?? 20, 100));
  sql += ` ORDER BY jobs.created_at DESC LIMIT $${params.length}`;

  const result = await query<JobRow>(sql, params);
  return result.rows.map(mapJobRow);
}

async function markJobProcessing(jobId: string, attemptNumber: number) {
  await query(
    `
      UPDATE integration_jobs
      SET status = 'processing',
          attempts = $2,
          dead_letter = FALSE,
          last_error = NULL,
          last_error_code = NULL,
          updated_at = NOW()
      WHERE id = $1
    `,
    [jobId, attemptNumber]
  );
}

async function markJobCompleted(jobId: string, responsePayload: Record<string, unknown>) {
  await query(
    `
      UPDATE integration_jobs
      SET status = 'completed',
          response_payload = $2::jsonb,
          last_error = NULL,
          last_error_code = NULL,
          dead_letter = FALSE,
          processed_at = NOW(),
          updated_at = NOW()
      WHERE id = $1
    `,
    [jobId, JSON.stringify(responsePayload)]
  );
}

async function markJobFailed(
  jobId: string,
  status: "failed" | "manual_retry",
  error: ClassifiedJobError,
  responsePayload: Record<string, unknown>,
  deadLetter: boolean
) {
  await query(
    `
      UPDATE integration_jobs
      SET status = $2,
          response_payload = $3::jsonb,
          last_error = $4,
          last_error_code = $5,
          dead_letter = $6,
          processed_at = NOW(),
          updated_at = NOW()
      WHERE id = $1
    `,
    [jobId, status, JSON.stringify(responsePayload), error.message, error.code, deadLetter]
  );
}

async function resolveLocationId(client: PoolClient, warehouseId: string, code: string | null) {
  if (!code) {
    return null;
  }

  const result = await client.query<{ id: string }>(
    `
      SELECT id
      FROM locations
      WHERE warehouse_id = $1
        AND code = $2
      LIMIT 1
    `,
    [warehouseId, code]
  );

  if (!result.rowCount) {
    throw badRequest(`Не найдено сопоставление ячейки ${code}`);
  }

  return result.rows[0].id;
}

async function resolveSkuId(
  client: PoolClient,
  warehouseId: string,
  skuCode: string | null,
  barcode: string | null
) {
  const result = await client.query<{ id: string }>(
    `
      SELECT s.id
      FROM skus s
      LEFT JOIN sku_barcodes sb ON sb.sku_id = s.id
      WHERE s.warehouse_id = $1
        AND (
          ($2::text IS NOT NULL AND s.sku_code = $2)
          OR
          ($3::text IS NOT NULL AND (s.barcode = $3 OR sb.code = $3))
        )
      LIMIT 1
    `,
    [warehouseId, skuCode, barcode]
  );

  if (!result.rowCount) {
    throw badRequest(`Не найдено сопоставление SKU для ${skuCode ?? barcode ?? "документа"}`);
  }

  return result.rows[0].id;
}

async function resolveAssigneeId(client: PoolClient, warehouseId: string, email: string | null) {
  if (!email) {
    return null;
  }

  const result = await client.query<{ id: string }>(
    `
      SELECT id
      FROM users
      WHERE warehouse_id = $1
        AND email = $2
      LIMIT 1
    `,
    [warehouseId, email]
  );

  if (!result.rowCount) {
    throw badRequest(`Не найден пользователь ${email} для назначения документа`);
  }

  return result.rows[0].id;
}

async function processCatalogImportJob(
  actor: AuthUser,
  endpoint: OnecEndpointView,
  requestPayload: Record<string, unknown>
) {
  const rawItems = onecCatalogImportSchema.parse(requestPayload).items;
  const mapped = mapOnecCatalogItems(rawItems, endpoint.settings);
  const imported: Array<{ lineNumber: number; externalId: string | null; skuId: string; skuCode: string }> = [];
  const rejected = [...mapped.rejected];

  for (const item of mapped.accepted) {
    try {
      const result = await withTransaction(async (client) => {
        const upserted = await importSkus(client, actor.warehouseId, [item.payload]);
        const importedSku = upserted[0];

        await recordAudit(client, actor.warehouseId, actor.userId, "integration", importedSku.id, "onec_catalog_sync", {
          source: "1c",
          externalId: item.externalId,
          skuCode: item.payload.skuCode
        });

        return importedSku.id;
      });

      imported.push({
        lineNumber: item.lineNumber,
        externalId: item.externalId,
        skuId: result,
        skuCode: item.payload.skuCode
      });
    } catch (error) {
      rejected.push({
        lineNumber: item.lineNumber,
        externalId: item.externalId,
        code: "catalog_import_failed",
        message: error instanceof Error ? error.message : "Не удалось импортировать строку каталога"
      });
    }
  }

  return {
    provider: "onec",
    mode: "catalog_import",
    summary: {
      total: rawItems.length,
      accepted: imported.length,
      rejected: rejected.length
    },
    imported,
    rejected
  };
}

function documentToTaskType(documentType: SupportedDocumentType): "receive" | "transfer" {
  return documentType === "receipt" ? "receive" : "transfer";
}

async function processDocumentImportJob(
  actor: AuthUser,
  endpoint: OnecEndpointView,
  requestPayload: Record<string, unknown>
) {
  const rawItems = onecDocumentsImportSchema.parse(requestPayload).items;
  const mapped = mapOnecDocuments(rawItems, endpoint.settings);
  const created: Array<{
    lineNumber: number;
    externalId: string | null;
    taskId: string;
    documentNumber: string;
    taskType: "receive" | "transfer";
    replayed: boolean;
  }> = [];
  const rejected = [...mapped.rejected];

  for (const item of mapped.accepted) {
    try {
      const result = await withTransaction(async (client) => {
        const skuId = await resolveSkuId(client, actor.warehouseId, item.skuCode, item.barcode);
        const sourceLocationId = await resolveLocationId(client, actor.warehouseId, item.sourceLocationCode);
        const targetLocationId = await resolveLocationId(client, actor.warehouseId, item.targetLocationCode);
        const assigneeId = await resolveAssigneeId(client, actor.warehouseId, item.assigneeEmail);
        const taskType = documentToTaskType(item.documentType);
        const createdTask = await createTask(client, actor.warehouseId, actor.userId, {
          type: taskType,
          title: item.title,
          note: item.note,
          priority: "normal",
          skuId,
          sourceLocationId,
          targetLocationId,
          plannedQuantity: item.quantity,
          assignedTo: assigneeId,
          idempotencyKey: `onec:${item.documentType}:${item.documentNumber}:${item.externalId ?? item.lineNumber}`,
          metadata: {
            source: "1c",
            externalId: item.externalId ?? undefined,
            documentNumber: item.documentNumber,
            documentDate: item.documentDate ?? undefined,
            counterparty: item.counterparty ?? undefined,
            sourceLabel: "1C exchange",
            receiptMode: item.documentType === "receipt" ? "document" : undefined
          }
        });

        await recordAudit(client, actor.warehouseId, actor.userId, "integration", createdTask.id, "onec_document_sync", {
          source: "1c",
          externalId: item.externalId,
          documentNumber: item.documentNumber,
          documentType: item.documentType,
          replayed: createdTask.replayed
        });

        return {
          taskId: createdTask.id,
          replayed: createdTask.replayed,
          taskType
        };
      });

      created.push({
        lineNumber: item.lineNumber,
        externalId: item.externalId,
        taskId: result.taskId,
        documentNumber: item.documentNumber,
        taskType: result.taskType,
        replayed: result.replayed
      });
    } catch (error) {
      rejected.push({
        lineNumber: item.lineNumber,
        externalId: item.externalId,
        code: "document_import_failed",
        message: error instanceof Error ? error.message : "Не удалось импортировать складской документ"
      });
    }
  }

  return {
    provider: "onec",
    mode: "documents_import",
    summary: {
      total: rawItems.length,
      accepted: created.length,
      rejected: rejected.length,
      replayed: created.filter((item) => item.replayed).length
    },
    created,
    rejected
  };
}

async function buildFactsPayload(
  warehouseId: string,
  filters: OnecFactsExportInput
): Promise<{
  provider: "onec";
  generatedAt: string;
  reconciliation: {
    factsCount: number;
    source: "movements";
  };
  facts: ExportFact[];
}> {
  const allowedTypes = filters.includeInventoryAdjustments
    ? ["receive", "transfer", "count"]
    : ["receive", "transfer"];

  const result = await query<{
    id: string;
    type: "receive" | "transfer" | "count";
    quantity: number;
    note: string | null;
    created_at: string;
    metadata: Record<string, unknown> | null;
    sku_code: string;
    barcode: string;
    source_code: string | null;
    target_code: string | null;
  }>(
    `
      SELECT m.id,
             m.type,
             m.quantity,
             m.note,
             m.created_at,
             m.metadata,
             s.sku_code,
             COALESCE(primary_barcode.code, s.barcode) AS barcode,
             source.code AS source_code,
             target.code AS target_code
      FROM movements m
      INNER JOIN skus s ON s.id = m.sku_id
      LEFT JOIN LATERAL (
        SELECT code
        FROM sku_barcodes sb
        WHERE sb.sku_id = s.id
          AND sb.is_primary = TRUE
        ORDER BY sb.created_at ASC
        LIMIT 1
      ) primary_barcode ON TRUE
      LEFT JOIN locations source ON source.id = m.source_location_id
      LEFT JOIN locations target ON target.id = m.target_location_id
      WHERE m.warehouse_id = $1
        AND m.type = ANY($2::text[])
        AND ($3::timestamptz IS NULL OR m.created_at >= $3::timestamptz)
      ORDER BY m.created_at ASC
      LIMIT $4
    `,
    [warehouseId, allowedTypes, filters.since ?? null, filters.limit]
  );

  const facts = result.rows.map<ExportFact>((row) => {
    const receipt =
      row.metadata && typeof row.metadata.receipt === "object" && row.metadata.receipt
        ? (row.metadata.receipt as Record<string, unknown>)
        : null;

    return {
      externalId: row.id,
      factType:
        row.type === "count"
          ? "inventory_adjustment"
          : row.type === "receive"
            ? "receipt"
            : "transfer",
      occurredAt: row.created_at,
      skuCode: row.sku_code,
      barcode: row.barcode,
      quantity: row.quantity,
      sourceLocationCode: row.source_code,
      targetLocationCode: row.target_code,
      documentNumber: typeof receipt?.documentNumber === "string" ? receipt.documentNumber : null,
      documentDate: typeof receipt?.documentDate === "string" ? receipt.documentDate : null,
      counterparty: typeof receipt?.counterparty === "string" ? receipt.counterparty : null,
      note: row.note
    };
  });

  return {
    provider: "onec",
    generatedAt: new Date().toISOString(),
    reconciliation: {
      factsCount: facts.length,
      source: "movements"
    },
    facts
  };
}

async function deliverFactsToEndpoint(
  endpoint: OnecEndpointView,
  payload: Record<string, unknown>
) {
  if (endpoint.settings.transport === "mock") {
    return {
      transport: "mock",
      remoteStatus: 200,
      remoteResponse: {
        accepted: true,
        mode: "mock"
      }
    };
  }

  if (!endpoint.baseUrl) {
    throw badRequest("Для HTTP/OData-коннектора нужно указать baseUrl");
  }

  const path = endpoint.settings.paths.factsExport.startsWith("/")
    ? endpoint.settings.paths.factsExport
    : `/${endpoint.settings.paths.factsExport}`;
  const url = new URL(path, endpoint.baseUrl).toString();

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-integration-provider": "onec"
      },
      body: JSON.stringify(payload)
    });
  } catch (error) {
    throw connectorFailure(
      error instanceof Error ? error.message : "Не удалось достучаться до endpoint 1С",
      "connector_network_error"
    );
  }

  const text = await response.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }

  if (!response.ok) {
    const error = new Error(
      `1C endpoint вернул ${response.status}: ${
        typeof parsed === "object" && parsed && "error" in parsed ? String(parsed.error) : text || "без сообщения"
      }`
    ) as Error & { retryable?: boolean; errorCode?: string; status?: number };

    error.status = response.status;
    error.errorCode = response.status >= 500 ? "connector_remote_error" : "connector_rejected";
    error.retryable = response.status >= 500;
    throw error;
  }

  return {
    transport: endpoint.settings.transport,
    remoteStatus: response.status,
    remoteResponse: parsed
  };
}

async function processFactsExportJob(
  actor: AuthUser,
  endpoint: OnecEndpointView,
  requestPayload: Record<string, unknown>
) {
  if (endpoint.status !== "active") {
    throw badRequest("Коннектор 1С отключен. Включите его перед экспортом фактов.");
  }

  const filters = onecFactsExportSchema.parse(requestPayload);
  const payload = await buildFactsPayload(actor.warehouseId, filters);
  const delivery = await deliverFactsToEndpoint(endpoint, payload as unknown as Record<string, unknown>);

  await withTransaction(async (client) => {
    await recordAudit(client, actor.warehouseId, actor.userId, "integration", endpoint.id, "onec_fact_export", {
      provider: "onec",
      transport: delivery.transport,
      factsCount: payload.facts.length,
      since: filters.since ?? null
    });
  });

  return {
    ...payload,
    delivery,
    summary: {
      factsSent: payload.facts.length,
      since: filters.since ?? null
    }
  };
}

async function executeIntegrationJob(
  actor: AuthUser,
  endpoint: OnecEndpointView,
  job: JobRow
) {
  if (job.direction === "pull" && job.entity_type === "catalog") {
    return processCatalogImportJob(actor, endpoint, job.request_payload);
  }

  if (job.direction === "pull" && job.entity_type === "documents") {
    return processDocumentImportJob(actor, endpoint, job.request_payload);
  }

  if (job.direction === "push" && job.entity_type === "fact_export") {
    return processFactsExportJob(actor, endpoint, job.request_payload);
  }

  throw badRequest(`Неподдерживаемый integration job: ${job.direction}/${job.entity_type}`);
}

async function runIntegrationJob(actor: AuthUser, jobId: string) {
  const endpoint = await getOrCreateOnecEndpoint(actor);
  const initialRow = await loadIntegrationJob(actor.warehouseId, jobId);
  const maxAttempts =
    initialRow.direction === "push" && initialRow.entity_type === "fact_export"
      ? Math.max(endpoint.settings.autoRetryLimit, 0) + 1
      : 1;

  let currentAttempt = initialRow.attempts;

  for (let attemptIndex = 0; attemptIndex < maxAttempts; attemptIndex += 1) {
    currentAttempt += 1;
    await markJobProcessing(jobId, currentAttempt);

    try {
      const latestRow = await loadIntegrationJob(actor.warehouseId, jobId);
      const responsePayload = await executeIntegrationJob(actor, endpoint, latestRow);
      await markJobCompleted(jobId, responsePayload as Record<string, unknown>);
      return mapJobRow(await loadIntegrationJob(actor.warehouseId, jobId));
    } catch (error) {
      const classified = classifyJobError(error);
      const hasMoreAutomaticAttempts = classified.retryable && attemptIndex + 1 < maxAttempts;

      if (hasMoreAutomaticAttempts) {
        continue;
      }

      await markJobFailed(
        jobId,
        classified.retryable ? "failed" : "manual_retry",
        classified,
        {
          retryable: classified.retryable,
          deadLetter: classified.retryable,
          message: classified.message
        },
        classified.retryable
      );

      return mapJobRow(await loadIntegrationJob(actor.warehouseId, jobId));
    }
  }

  return mapJobRow(await loadIntegrationJob(actor.warehouseId, jobId));
}

export async function importOnecCatalog(actor: AuthUser, input: OnecCatalogImportInput) {
  const endpoint = await getOrCreateOnecEndpoint(actor);
  const jobId = await createIntegrationJob(actor, endpoint.id, "pull", "catalog", input);
  return runIntegrationJob(actor, jobId);
}

export async function importOnecDocuments(actor: AuthUser, input: OnecDocumentsImportInput) {
  const endpoint = await getOrCreateOnecEndpoint(actor);
  const jobId = await createIntegrationJob(actor, endpoint.id, "pull", "documents", input);
  return runIntegrationJob(actor, jobId);
}

export async function exportOnecFacts(actor: AuthUser, input: OnecFactsExportInput) {
  const endpoint = await getOrCreateOnecEndpoint(actor);
  const jobId = await createIntegrationJob(actor, endpoint.id, "push", "fact_export", input);
  return runIntegrationJob(actor, jobId);
}

export async function retryIntegrationJob(actor: AuthUser, jobId: string) {
  const job = await loadIntegrationJob(actor.warehouseId, jobId);

  if (job.status !== "failed" && job.status !== "manual_retry") {
    throw badRequest("Повторная отправка доступна только для failed/manual_retry jobs");
  }

  await withTransaction(async (client) => {
    await recordAudit(client, actor.warehouseId, actor.userId, "integration", jobId, "integration_job_retry", {
      previousStatus: job.status,
      attempts: job.attempts
    });
  });

  return runIntegrationJob(actor, jobId);
}
