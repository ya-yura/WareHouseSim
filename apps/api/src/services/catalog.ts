import { PoolClient } from "pg";
import { z } from "zod";
import { query } from "../db";
import { badRequest, notFound, toCsv } from "../utils";

export const allowedSkuUnits = ["шт", "уп", "кор", "пал", "кг", "л", "м"] as const;

type SkuBarcodeRow = {
  code: string;
  kind: "ean13" | "ean8" | "code128" | "custom";
  isPrimary?: boolean;
  is_primary?: boolean;
};

type SkuRow = {
  id: string;
  sku_code: string;
  barcode: string;
  name: string;
  unit: string;
  reorder_point: number;
  active: boolean;
  markable: boolean;
  created_at: string;
  updated_at: string;
  barcodes_json: SkuBarcodeRow[] | null;
};

type IdentifierPayload = {
  skuId?: string;
  barcode?: string;
  skuCode?: string;
};

type ExistingSkuContext = {
  id: string;
  skuCode: string;
  barcode: string;
  name: string;
  unit: string;
  reorderPoint: number;
  active: boolean;
  markable: boolean;
  barcodes: SkuBarcodeRow[];
};

type NormalizedImportCandidate = {
  lineNumber: number;
  data: SkuInput;
  errors: ImportIssue[];
};

const unitAliases: Record<string, (typeof allowedSkuUnits)[number]> = {
  pcs: "шт",
  piece: "шт",
  pieces: "шт",
  штука: "шт",
  штук: "шт",
  шт: "шт",
  package: "уп",
  pack: "уп",
  уп: "уп",
  упак: "уп",
  упаковка: "уп",
  box: "кор",
  короб: "кор",
  кор: "кор",
  pallet: "пал",
  palette: "пал",
  пал: "пал",
  палета: "пал",
  kg: "кг",
  кг: "кг",
  liter: "л",
  litre: "л",
  литр: "л",
  л: "л",
  meter: "м",
  metre: "м",
  м: "м"
};

function normalizeSkuCode(value: string) {
  return value.trim().toUpperCase().replace(/\s+/g, "-");
}

function normalizeBarcode(value: string) {
  return value.trim().replace(/\s+/g, "");
}

function parseBarcodes(value: string | string[] | null | undefined) {
  if (!value) {
    return [];
  }

  const rawParts = Array.isArray(value) ? value : value.split(/[\n\r|;,]+/);
  return rawParts.map((item) => normalizeBarcode(String(item))).filter(Boolean);
}

function normalizeUnit(value: string) {
  const key = value.trim().toLowerCase();
  return unitAliases[key] ?? null;
}

function buildBarcodeList(primaryBarcode: string, additionalBarcodes: string[]) {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const code of [primaryBarcode, ...additionalBarcodes.map((item) => normalizeBarcode(item))]) {
    const normalized = normalizeBarcode(code);
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    result.push(normalized);
  }

  return result;
}

function hasDuplicateBarcodeInputs(primaryBarcode: string, additionalBarcodes: string[]) {
  const raw = [normalizeBarcode(primaryBarcode), ...additionalBarcodes.map((item) => normalizeBarcode(item))].filter(
    Boolean
  );
  return raw.length !== new Set(raw).size;
}

function detectBarcodeKind(code: string): SkuBarcodeRow["kind"] {
  if (/^\d{13}$/.test(code)) {
    return "ean13";
  }

  if (/^\d{8}$/.test(code)) {
    return "ean8";
  }

  if (/^[A-Z0-9\-_.]+$/i.test(code)) {
    return "code128";
  }

  return "custom";
}

function validateNormalizedSkuPayload(
  payload: {
    skuCode: string;
    barcode: string;
    barcodes: string[];
    name: string;
    unit: string;
    reorderPoint: number;
  },
  context: z.RefinementCtx
) {
  if (payload.skuCode.length < 2) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Артикул SKU должен содержать минимум 2 символа.",
      path: ["skuCode"]
    });
  }

  if (payload.barcode.length < 4) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Основной штрихкод должен содержать минимум 4 символа.",
      path: ["barcode"]
    });
  }

  if (payload.name.trim().length < 2) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Название товара должно содержать минимум 2 символа.",
      path: ["name"]
    });
  }

  if (!normalizeUnit(payload.unit)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Поддерживаются единицы: ${allowedSkuUnits.join(", ")}.`,
      path: ["unit"]
    });
  }

  const allBarcodes = buildBarcodeList(payload.barcode, payload.barcodes);
  if (allBarcodes.length === 0) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Нужен хотя бы один штрихкод.",
      path: ["barcode"]
    });
  }

  if (hasDuplicateBarcodeInputs(payload.barcode, payload.barcodes)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Штрихкоды внутри одной карточки не должны повторяться.",
      path: ["barcodes"]
    });
  }
}

const skuBaseSchema = z
  .object({
    skuCode: z.string(),
    barcode: z.string(),
    barcodes: z.array(z.string()).optional().default([]),
    name: z.string(),
    unit: z.string().optional().default("шт"),
    reorderPoint: z.coerce.number().int().min(0).default(0),
    active: z.boolean().optional().default(true),
    markable: z.boolean().optional().default(false)
  })
  .superRefine((value, context) =>
    validateNormalizedSkuPayload(
      {
        skuCode: normalizeSkuCode(value.skuCode),
        barcode: normalizeBarcode(value.barcode),
        barcodes: parseBarcodes(value.barcodes),
        name: value.name.trim(),
        unit: value.unit,
        reorderPoint: value.reorderPoint
      },
      context
    )
  )
  .transform((value) => ({
    skuCode: normalizeSkuCode(value.skuCode),
    barcode: normalizeBarcode(value.barcode),
    barcodes: buildBarcodeList(normalizeBarcode(value.barcode), parseBarcodes(value.barcodes)).slice(1),
    name: value.name.trim(),
    unit: normalizeUnit(value.unit ?? "шт") ?? "шт",
    reorderPoint: value.reorderPoint,
    active: value.active ?? true,
    markable: value.markable ?? false
  }));

export const skuInputSchema = skuBaseSchema;

export const skuUpdateSchema = z
  .object({
    skuCode: z.string().optional(),
    barcode: z.string().optional(),
    barcodes: z.array(z.string()).optional(),
    name: z.string().optional(),
    unit: z.string().optional(),
    reorderPoint: z.coerce.number().int().min(0).optional(),
    active: z.boolean().optional(),
    markable: z.boolean().optional()
  })
  .superRefine((value, context) => {
    if (!Object.values(value).some((item) => item !== undefined)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Нужно передать хотя бы одно поле товара."
      });
    }

    if (value.barcodes && !value.barcode) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Чтобы заменить набор штрихкодов, передайте основной штрихкод.",
        path: ["barcodes"]
      });
    }

    if (value.barcode || value.skuCode || value.name || value.unit || value.reorderPoint !== undefined) {
      validateNormalizedSkuPayload(
        {
          skuCode: normalizeSkuCode(value.skuCode ?? "TMP"),
          barcode: normalizeBarcode(value.barcode ?? "0000"),
          barcodes: parseBarcodes(value.barcodes),
          name: value.name?.trim() ?? "TMP",
          unit: value.unit ?? "шт",
          reorderPoint: value.reorderPoint ?? 0
        },
        context
      );
    }
  })
  .transform((value) => ({
    skuCode: value.skuCode ? normalizeSkuCode(value.skuCode) : undefined,
    barcode: value.barcode ? normalizeBarcode(value.barcode) : undefined,
    barcodes:
      value.barcode && value.barcodes
        ? buildBarcodeList(normalizeBarcode(value.barcode), parseBarcodes(value.barcodes)).slice(1)
        : undefined,
    name: value.name?.trim(),
    unit: value.unit ? normalizeUnit(value.unit) ?? value.unit : undefined,
    reorderPoint: value.reorderPoint,
    active: value.active,
    markable: value.markable
  }));

export type SkuInput = z.infer<typeof skuInputSchema>;
export type SkuUpdateInput = z.infer<typeof skuUpdateSchema>;

export type ImportIssue = {
  code: string;
  field: string;
  message: string;
};

export type SkuImportRow = {
  lineNumber: number;
  status: "ready" | "accepted" | "rejected";
  mode: "create" | "update";
  skuId: string | null;
  skuCode: string;
  barcode: string;
  barcodes: string[];
  name: string;
  unit: string;
  reorderPoint: number;
  errors: ImportIssue[];
};

export type SkuImportSummary = {
  total: number;
  ready: number;
  accepted: number;
  rejected: number;
  create: number;
  update: number;
};

export type SkuImportReport = {
  summary: SkuImportSummary;
  rows: SkuImportRow[];
  errorReportCsv: string;
};

const skuProjection = `
  SELECT s.id,
         s.sku_code,
         COALESCE(primary_barcode.code, s.barcode) AS barcode,
         s.name,
         s.unit,
         s.reorder_point,
         s.active,
         s.markable,
         s.created_at,
         s.updated_at,
         COALESCE((
           SELECT json_agg(
             json_build_object(
               'code', sb.code,
               'kind', sb.kind,
               'isPrimary', sb.is_primary
             )
             ORDER BY sb.is_primary DESC, sb.created_at ASC
           )
           FROM sku_barcodes sb
           WHERE sb.sku_id = s.id
         ), '[]'::json) AS barcodes_json
  FROM skus s
  LEFT JOIN LATERAL (
    SELECT sb.code
    FROM sku_barcodes sb
    WHERE sb.sku_id = s.id
      AND sb.is_primary = TRUE
    ORDER BY sb.created_at ASC
    LIMIT 1
  ) primary_barcode ON TRUE
`;

function mapBarcodes(value: SkuRow["barcodes_json"]) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.map((row) => ({
    code: row.code,
    kind: row.kind,
    isPrimary: Boolean(row.isPrimary ?? row.is_primary)
  }));
}

export function mapSkuRow(row: SkuRow) {
  const barcodes = mapBarcodes(row.barcodes_json);
  const primaryBarcode = barcodes.find((item) => item.isPrimary)?.code ?? row.barcode;

  return {
    id: row.id,
    skuCode: row.sku_code,
    barcode: primaryBarcode,
    barcodes,
    name: row.name,
    unit: row.unit,
    reorderPoint: row.reorder_point,
    active: row.active,
    markable: row.markable,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function getSkuRowById(client: PoolClient, warehouseId: string, skuId: string) {
  const result = await client.query<SkuRow>(
    `
      ${skuProjection}
      WHERE s.warehouse_id = $1
        AND s.id = $2
      LIMIT 1
    `,
    [warehouseId, skuId]
  );

  if (!result.rowCount) {
    throw notFound("SKU не найден");
  }

  return result.rows[0];
}

function toExistingSkuContext(row: SkuRow): ExistingSkuContext {
  const mapped = mapSkuRow(row);
  return {
    id: mapped.id,
    skuCode: mapped.skuCode,
    barcode: mapped.barcode,
    name: mapped.name,
    unit: mapped.unit,
    reorderPoint: mapped.reorderPoint,
    active: mapped.active,
    markable: mapped.markable,
    barcodes: mapped.barcodes
  };
}

async function validateSkuConflicts(
  client: PoolClient,
  warehouseId: string,
  payload: SkuInput,
  currentSkuId?: string
) {
  const duplicateSkuCode = await client.query<{ id: string }>(
    `
      SELECT id
      FROM skus
      WHERE warehouse_id = $1
        AND sku_code = $2
        AND ($3::uuid IS NULL OR id <> $3::uuid)
      LIMIT 1
    `,
    [warehouseId, payload.skuCode, currentSkuId ?? null]
  );

  if (duplicateSkuCode.rowCount) {
    throw badRequest("Артикул SKU уже используется.");
  }

  const allBarcodes = buildBarcodeList(payload.barcode, payload.barcodes);
  const barcodeConflicts = await client.query<{ code: string; sku_id: string }>(
    `
      SELECT code, sku_id
      FROM sku_barcodes
      WHERE warehouse_id = $1
        AND code = ANY($2::text[])
        AND ($3::uuid IS NULL OR sku_id <> $3::uuid)
    `,
    [warehouseId, allBarcodes, currentSkuId ?? null]
  );

  if (barcodeConflicts.rowCount) {
    throw badRequest(`Штрихкод ${barcodeConflicts.rows[0].code} уже привязан к другому товару.`);
  }
}

async function syncSkuBarcodes(
  client: PoolClient,
  warehouseId: string,
  skuId: string,
  primaryBarcode: string,
  additionalBarcodes: string[]
) {
  const allBarcodes = buildBarcodeList(primaryBarcode, additionalBarcodes);

  await client.query(
    `
      DELETE FROM sku_barcodes
      WHERE sku_id = $1
        AND NOT (code = ANY($2::text[]))
    `,
    [skuId, allBarcodes]
  );

  for (const code of allBarcodes) {
    await client.query(
      `
        INSERT INTO sku_barcodes (warehouse_id, sku_id, code, kind, is_primary)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (sku_id, code) DO UPDATE
        SET kind = EXCLUDED.kind,
            is_primary = EXCLUDED.is_primary
      `,
      [warehouseId, skuId, code, detectBarcodeKind(code), code === primaryBarcode]
    );
  }

  await client.query(
    `
      UPDATE sku_barcodes
      SET is_primary = (code = $2)
      WHERE sku_id = $1
    `,
    [skuId, primaryBarcode]
  );
}

async function saveSkuRecord(
  client: PoolClient,
  warehouseId: string,
  payload: SkuInput,
  currentSkuId?: string
) {
  await validateSkuConflicts(client, warehouseId, payload, currentSkuId);

  let skuId = currentSkuId;

  if (currentSkuId) {
    const updated = await client.query<{ id: string }>(
      `
        UPDATE skus
        SET sku_code = $3,
            barcode = $4,
            name = $5,
            unit = $6,
            reorder_point = $7,
            active = $8,
            markable = $9,
            updated_at = NOW()
        WHERE warehouse_id = $1
          AND id = $2
        RETURNING id
      `,
      [
        warehouseId,
        currentSkuId,
        payload.skuCode,
        payload.barcode,
        payload.name,
        payload.unit,
        payload.reorderPoint,
        payload.active,
        payload.markable
      ]
    );

    if (!updated.rowCount) {
      throw notFound("SKU не найден");
    }
  } else {
    const inserted = await client.query<{ id: string }>(
      `
        INSERT INTO skus (warehouse_id, sku_code, barcode, name, unit, reorder_point, active, markable)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING id
      `,
      [
        warehouseId,
        payload.skuCode,
        payload.barcode,
        payload.name,
        payload.unit,
        payload.reorderPoint,
        payload.active,
        payload.markable
      ]
    );

    skuId = inserted.rows[0].id;
  }

  await syncSkuBarcodes(client, warehouseId, skuId!, payload.barcode, payload.barcodes);
  return mapSkuRow(await getSkuRowById(client, warehouseId, skuId!));
}

export async function listSkus(warehouseId: string, search: string) {
  const params: unknown[] = [warehouseId];
  let sql = `
    ${skuProjection}
    WHERE s.warehouse_id = $1
  `;

  if (search) {
    params.push(`%${search}%`);
    sql += `
      AND (
        s.name ILIKE $2
        OR s.sku_code ILIKE $2
        OR s.barcode ILIKE $2
        OR EXISTS (
          SELECT 1
          FROM sku_barcodes sb
          WHERE sb.sku_id = s.id
            AND sb.code ILIKE $2
        )
      )
    `;
  }

  sql += " ORDER BY s.active DESC, s.created_at DESC";

  const result = await query<SkuRow>(sql, params);
  return result.rows.map(mapSkuRow);
}

export async function findSkuByIdentifier(warehouseId: string, payload: IdentifierPayload) {
  if (payload.skuId) {
    const result = await query<SkuRow>(
      `
        ${skuProjection}
        WHERE s.warehouse_id = $1
          AND s.id = $2
      `,
      [warehouseId, payload.skuId]
    );

    if (!result.rowCount) {
      throw notFound("SKU не найден");
    }

    return result.rows[0];
  }

  if (payload.barcode || payload.skuCode) {
    const normalizedBarcode = payload.barcode ? normalizeBarcode(payload.barcode) : null;
    const normalizedSkuCode = payload.skuCode ? normalizeSkuCode(payload.skuCode) : null;
    const result = await query<SkuRow>(
      `
        ${skuProjection}
        WHERE s.warehouse_id = $1
          AND (
            s.sku_code = $2
            OR s.barcode = $3
            OR EXISTS (
              SELECT 1
              FROM sku_barcodes sb
              WHERE sb.sku_id = s.id
                AND sb.code = $3
            )
          )
        LIMIT 1
      `,
      [warehouseId, normalizedSkuCode, normalizedBarcode]
    );

    if (!result.rowCount) {
      throw notFound("SKU по штрихкоду или коду не найден");
    }

    return result.rows[0];
  }

  throw badRequest("Нужно передать skuId или barcode/skuCode");
}

export async function createSku(client: PoolClient, warehouseId: string, payload: SkuInput) {
  return saveSkuRecord(client, warehouseId, payload);
}

export async function updateSku(
  client: PoolClient,
  warehouseId: string,
  skuId: string,
  payload: SkuUpdateInput
) {
  const current = toExistingSkuContext(await getSkuRowById(client, warehouseId, skuId));
  const merged: SkuInput = {
    skuCode: payload.skuCode ?? current.skuCode,
    barcode: payload.barcode ?? current.barcode,
    barcodes:
      payload.barcodes ??
      current.barcodes.filter((barcode) => !barcode.isPrimary).map((barcode) => barcode.code),
    name: payload.name ?? current.name,
    unit: normalizeUnit(payload.unit ?? current.unit) ?? "шт",
    reorderPoint: payload.reorderPoint ?? current.reorderPoint,
    active: payload.active ?? current.active,
    markable: payload.markable ?? current.markable
  };

  return saveSkuRecord(client, warehouseId, merged, skuId);
}

function createIssue(field: string, message: string, code: string): ImportIssue {
  return {
    code,
    field,
    message
  };
}

function normalizeImportRow(raw: Record<string, unknown>, index: number): NormalizedImportCandidate {
  const lineNumber =
    typeof raw.lineNumber === "number" && Number.isFinite(raw.lineNumber) ? Math.max(2, raw.lineNumber) : index + 2;

  const skuCode = normalizeSkuCode(String(raw.skuCode ?? ""));
  const barcode = normalizeBarcode(String(raw.barcode ?? ""));
  const additionalBarcodes = parseBarcodes(raw.barcodes as string | string[] | undefined);
  const name = String(raw.name ?? "").trim();
  const unitInput = String(raw.unit ?? "шт");
  const normalizedUnit = normalizeUnit(unitInput);
  const reorderPointValue = raw.reorderPoint ?? 0;
  const reorderPoint = Number(reorderPointValue);
  const errors: ImportIssue[] = [];

  if (skuCode.length < 2) {
    errors.push(createIssue("skuCode", "SKU должен содержать минимум 2 символа.", "sku_code_invalid"));
  }

  if (barcode.length < 4) {
    errors.push(createIssue("barcode", "Основной штрихкод должен содержать минимум 4 символа.", "barcode_invalid"));
  }

  if (name.length < 2) {
    errors.push(createIssue("name", "Название должно содержать минимум 2 символа.", "name_invalid"));
  }

  if (!normalizedUnit) {
    errors.push(
      createIssue(
        "unit",
        `Неподдерживаемая единица. Разрешены: ${allowedSkuUnits.join(", ")}.`,
        "unit_invalid"
      )
    );
  }

  if (!Number.isFinite(reorderPoint) || !Number.isInteger(reorderPoint) || reorderPoint < 0) {
    errors.push(
      createIssue("reorderPoint", "Минимальный остаток должен быть целым числом 0 или больше.", "reorder_invalid")
    );
  }

  if (hasDuplicateBarcodeInputs(barcode, additionalBarcodes)) {
    errors.push(
      createIssue("barcodes", "Штрихкоды внутри одной строки не должны повторяться.", "barcodes_duplicate")
    );
  }

  return {
    lineNumber,
    data: {
      skuCode,
      barcode,
      barcodes: buildBarcodeList(barcode, additionalBarcodes).slice(1),
      name,
      unit: normalizedUnit ?? "шт",
      reorderPoint: Number.isFinite(reorderPoint) ? reorderPoint : 0,
      active: true,
      markable: false
    },
    errors
  };
}

async function loadExistingSkuContext(warehouseId: string) {
  const rows = await listSkus(warehouseId, "");
  const bySkuCode = new Map<string, ExistingSkuContext>();
  const byBarcode = new Map<string, ExistingSkuContext>();

  for (const row of rows) {
    const existing: ExistingSkuContext = {
      id: row.id,
      skuCode: row.skuCode,
      barcode: row.barcode,
      name: row.name,
      unit: row.unit,
      reorderPoint: row.reorderPoint,
      active: row.active,
      markable: row.markable,
      barcodes: row.barcodes
    };

    bySkuCode.set(existing.skuCode, existing);

    for (const barcode of existing.barcodes) {
      byBarcode.set(barcode.code, existing);
    }
  }

  return {
    bySkuCode,
    byBarcode
  };
}

function buildErrorReportCsv(rows: SkuImportRow[]) {
  const rejected = rows.filter((row) => row.status === "rejected");
  if (rejected.length === 0) {
    return "";
  }

  return toCsv(
    rejected.map((row) => ({
      lineNumber: row.lineNumber,
      mode: row.mode,
      skuCode: row.skuCode,
      barcode: row.barcode,
      barcodes: row.barcodes.join("|"),
      name: row.name,
      unit: row.unit,
      reorderPoint: row.reorderPoint,
      reasons: row.errors.map((error) => error.message).join(" | ")
    }))
  );
}

function buildImportSummary(rows: SkuImportRow[]): SkuImportSummary {
  return {
    total: rows.length,
    ready: rows.filter((row) => row.status === "ready").length,
    accepted: rows.filter((row) => row.status === "accepted").length,
    rejected: rows.filter((row) => row.status === "rejected").length,
    create: rows.filter((row) => row.mode === "create" && row.status !== "rejected").length,
    update: rows.filter((row) => row.mode === "update" && row.status !== "rejected").length
  };
}

export async function previewSkuImport(
  warehouseId: string,
  rawRows: Array<Record<string, unknown>>
): Promise<SkuImportReport> {
  const existing = await loadExistingSkuContext(warehouseId);
  const seenSkuCodes = new Map<string, number>();
  const seenBarcodes = new Map<string, number>();
  const rows: SkuImportRow[] = [];

  for (const [index, rawRow] of rawRows.entries()) {
    const normalized = normalizeImportRow(rawRow, index);
    const targetSku = existing.bySkuCode.get(normalized.data.skuCode) ?? null;

    if (normalized.errors.length === 0) {
      const previousSkuLine = seenSkuCodes.get(normalized.data.skuCode);
      if (previousSkuLine) {
        normalized.errors.push(
          createIssue(
            "skuCode",
            `SKU уже встречался в строке ${previousSkuLine}. Объедините данные в одну строку.`,
            "sku_code_duplicate_in_batch"
          )
        );
      } else {
        seenSkuCodes.set(normalized.data.skuCode, normalized.lineNumber);
      }

      for (const barcode of buildBarcodeList(normalized.data.barcode, normalized.data.barcodes)) {
        const previousBarcodeLine = seenBarcodes.get(barcode);
        if (previousBarcodeLine) {
          normalized.errors.push(
            createIssue(
              "barcodes",
              `Штрихкод ${barcode} уже встречался в строке ${previousBarcodeLine}.`,
              "barcode_duplicate_in_batch"
            )
          );
          continue;
        }

        seenBarcodes.set(barcode, normalized.lineNumber);

        const owner = existing.byBarcode.get(barcode);
        if (owner && owner.id !== targetSku?.id) {
          normalized.errors.push(
            createIssue(
              "barcodes",
              `Штрихкод ${barcode} уже привязан к SKU ${owner.skuCode}.`,
              "barcode_conflict_existing"
            )
          );
        }
      }
    }

    const status = normalized.errors.length === 0 ? "ready" : "rejected";
    const mode: "create" | "update" = targetSku ? "update" : "create";

    rows.push({
      lineNumber: normalized.lineNumber,
      status,
      mode,
      skuId: targetSku?.id ?? null,
      skuCode: normalized.data.skuCode,
      barcode: normalized.data.barcode,
      barcodes: normalized.data.barcodes,
      name: normalized.data.name,
      unit: normalized.data.unit,
      reorderPoint: normalized.data.reorderPoint,
      errors: normalized.errors
    });
  }

  return {
    summary: buildImportSummary(rows),
    rows,
    errorReportCsv: buildErrorReportCsv(rows)
  };
}

export async function executeSkuImport(
  warehouseId: string,
  preview: SkuImportReport,
  runner: (row: SkuImportRow, payload: SkuInput) => Promise<void>
) {
  const appliedRows: SkuImportRow[] = [];

  for (const row of preview.rows) {
    if (row.status !== "ready") {
      appliedRows.push({
        ...row,
        status: "rejected"
      });
      continue;
    }

    const payload: SkuInput = {
      skuCode: row.skuCode,
      barcode: row.barcode,
      barcodes: row.barcodes,
      name: row.name,
      unit: normalizeUnit(row.unit) ?? "шт",
      reorderPoint: row.reorderPoint,
      active: true,
      markable: false
    };

    try {
      await runner(row, payload);
      appliedRows.push({
        ...row,
        status: "accepted"
      });
    } catch (error) {
      appliedRows.push({
        ...row,
        status: "rejected",
        errors: [
          ...row.errors,
          createIssue(
            "row",
            error instanceof Error ? error.message : "Не удалось применить строку импорта.",
            "import_apply_failed"
          )
        ]
      });
    }
  }

  return {
    summary: buildImportSummary(appliedRows),
    rows: appliedRows,
    errorReportCsv: buildErrorReportCsv(appliedRows)
  } satisfies SkuImportReport;
}

export async function importSkus(client: PoolClient, warehouseId: string, rows: SkuInput[]) {
  const upserted: Array<{ id: string; payload: SkuInput }> = [];

  for (const row of rows) {
    const existing = await client.query<{ id: string }>(
      `
        SELECT id
        FROM skus
        WHERE warehouse_id = $1
          AND sku_code = $2
        LIMIT 1
      `,
      [warehouseId, row.skuCode]
    );

    const sku = await saveSkuRecord(client, warehouseId, row, existing.rows[0]?.id);
    upserted.push({
      id: sku.id,
      payload: row
    });
  }

  return upserted;
}
