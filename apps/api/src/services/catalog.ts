import { PoolClient } from "pg";
import { z } from "zod";
import { query } from "../db";
import { badRequest, notFound } from "../utils";

export const skuInputSchema = z.object({
  skuCode: z.string().min(2),
  barcode: z.string().min(6),
  name: z.string().min(2),
  unit: z.string().min(1).default("шт"),
  reorderPoint: z.coerce.number().int().min(0).default(0)
});

export type SkuInput = z.infer<typeof skuInputSchema>;

type SkuRow = {
  id: string;
  sku_code: string;
  barcode: string;
  name: string;
  unit: string;
  reorder_point: number;
  created_at: string;
};

type IdentifierPayload = {
  skuId?: string;
  barcode?: string;
  skuCode?: string;
};

const skuProjection = `
  SELECT s.id,
         s.sku_code,
         COALESCE(primary_barcode.code, s.barcode) AS barcode,
         s.name,
         s.unit,
         s.reorder_point,
         s.created_at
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

export function mapSkuRow(row: SkuRow) {
  return {
    id: row.id,
    skuCode: row.sku_code,
    barcode: row.barcode,
    name: row.name,
    unit: row.unit,
    reorderPoint: row.reorder_point,
    createdAt: row.created_at
  };
}

async function syncPrimaryBarcode(
  client: PoolClient,
  warehouseId: string,
  skuId: string,
  barcode: string
) {
  await client.query(
    `
      UPDATE sku_barcodes
      SET is_primary = FALSE
      WHERE sku_id = $1
        AND code <> $2
        AND is_primary = TRUE
    `,
    [skuId, barcode]
  );

  await client.query(
    `
      INSERT INTO sku_barcodes (warehouse_id, sku_id, code, kind, is_primary)
      VALUES ($1, $2, $3, 'ean13', TRUE)
      ON CONFLICT (warehouse_id, code) DO UPDATE
      SET sku_id = EXCLUDED.sku_id,
          kind = EXCLUDED.kind,
          is_primary = EXCLUDED.is_primary
    `,
    [warehouseId, skuId, barcode]
  );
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

  sql += " ORDER BY s.created_at DESC";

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
      [warehouseId, payload.skuCode ?? null, payload.barcode ?? null]
    );

    if (!result.rowCount) {
      throw notFound("SKU по штрихкоду или коду не найден");
    }

    return result.rows[0];
  }

  throw badRequest("Нужно передать skuId или barcode/skuCode");
}

export async function createSku(client: PoolClient, warehouseId: string, payload: SkuInput) {
  const inserted = await client.query<{ id: string }>(
    `
      INSERT INTO skus (warehouse_id, sku_code, barcode, name, unit, reorder_point)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id
    `,
    [warehouseId, payload.skuCode, payload.barcode, payload.name, payload.unit, payload.reorderPoint]
  );

  await syncPrimaryBarcode(client, warehouseId, inserted.rows[0].id, payload.barcode);
  return inserted.rows[0];
}

export async function importSkus(client: PoolClient, warehouseId: string, rows: SkuInput[]) {
  const upserted: Array<{ id: string; payload: SkuInput }> = [];

  for (const row of rows) {
    const result = await client.query<{ id: string }>(
      `
        INSERT INTO skus (warehouse_id, sku_code, barcode, name, unit, reorder_point)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (warehouse_id, sku_code) DO UPDATE
        SET barcode = EXCLUDED.barcode,
            name = EXCLUDED.name,
            unit = EXCLUDED.unit,
            reorder_point = EXCLUDED.reorder_point,
            updated_at = NOW()
        RETURNING id
      `,
      [warehouseId, row.skuCode, row.barcode, row.name, row.unit, row.reorderPoint]
    );

    await syncPrimaryBarcode(client, warehouseId, result.rows[0].id, row.barcode);
    upserted.push({
      id: result.rows[0].id,
      payload: row
    });
  }

  return upserted;
}
