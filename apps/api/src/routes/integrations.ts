import { Router } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireRole } from "../auth";
import { query, withTransaction } from "../db";
import { recordAudit, setBalance } from "../services/inventory";
import { notFound } from "../utils";

export const integrationsRouter = Router();

const catalogSchema = z.object({
  items: z.array(
    z.object({
      skuCode: z.string().min(2),
      barcode: z.string().min(6),
      name: z.string().min(2),
      unit: z.string().default("шт"),
      reorderPoint: z.coerce.number().int().min(0).default(0)
    })
  )
});

const stockSchema = z.object({
  items: z.array(
    z.object({
      skuCode: z.string().min(2),
      locationCode: z.string().min(2),
      quantity: z.coerce.number().int().min(0)
    })
  )
});

integrationsRouter.post("/onec/catalog", requireRole(["owner"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = catalogSchema.parse(req.body);

    await withTransaction(async (client) => {
      for (const item of body.items) {
        const result = await client.query<{ id: string }>(
          `
            INSERT INTO skus (warehouse_id, sku_code, barcode, name, unit, reorder_point)
            VALUES ($1, $2, $3, $4, $5, $6)
            ON CONFLICT (warehouse_id, sku_code) DO UPDATE
            SET barcode = EXCLUDED.barcode,
                name = EXCLUDED.name,
                unit = EXCLUDED.unit,
                reorder_point = EXCLUDED.reorder_point
            RETURNING id
          `,
          [req.user!.warehouseId, item.skuCode, item.barcode, item.name, item.unit, item.reorderPoint]
        );

        await recordAudit(
          client,
          req.user!.warehouseId,
          req.user!.userId,
          "integration",
          result.rows[0].id,
          "onec_catalog_sync",
          item
        );
      }
    });

    return res.json({
      synced: body.items.length
    });
  } catch (error) {
    return next(error);
  }
});

integrationsRouter.post("/onec/stock", requireRole(["owner"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = stockSchema.parse(req.body);

    await withTransaction(async (client) => {
      for (const item of body.items) {
        const skuResult = await client.query<{ id: string }>(
          `
            SELECT id
            FROM skus
            WHERE warehouse_id = $1 AND sku_code = $2
          `,
          [req.user!.warehouseId, item.skuCode]
        );
        const locationResult = await client.query<{ id: string }>(
          `
            SELECT id
            FROM locations
            WHERE warehouse_id = $1 AND code = $2
          `,
          [req.user!.warehouseId, item.locationCode]
        );

        if (!skuResult.rowCount || !locationResult.rowCount) {
          throw notFound(`Не найдено соответствие для ${item.skuCode} / ${item.locationCode}`);
        }

        await setBalance(
          client,
          req.user!.warehouseId,
          skuResult.rows[0].id,
          locationResult.rows[0].id,
          item.quantity
        );

        await recordAudit(
          client,
          req.user!.warehouseId,
          req.user!.userId,
          "integration",
          skuResult.rows[0].id,
          "onec_stock_sync",
          item
        );
      }
    });

    return res.json({
      synced: body.items.length
    });
  } catch (error) {
    return next(error);
  }
});

integrationsRouter.get("/onec/stock", requireRole(["owner"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await query<{
      sku_code: string;
      barcode: string;
      name: string;
      location_code: string;
      quantity: number;
      updated_at: string;
    }>(
      `
        SELECT s.sku_code,
               s.barcode,
               s.name,
               l.code AS location_code,
               sb.quantity,
               sb.updated_at
        FROM stock_balances sb
        INNER JOIN skus s ON s.id = sb.sku_id
        INNER JOIN locations l ON l.id = sb.location_id
        WHERE sb.warehouse_id = $1
        ORDER BY s.sku_code ASC, l.code ASC
      `,
      [req.user!.warehouseId]
    );

    return res.json({
      items: result.rows.map((row) => ({
        skuCode: row.sku_code,
        barcode: row.barcode,
        name: row.name,
        locationCode: row.location_code,
        quantity: row.quantity,
        updatedAt: row.updated_at
      }))
    });
  } catch (error) {
    return next(error);
  }
});

integrationsRouter.get("/onec/movements", requireRole(["owner"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await query<{
      id: string;
      type: string;
      quantity: number;
      note: string;
      created_at: string;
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
               s.sku_code,
               s.barcode,
               source.code AS source_code,
               target.code AS target_code
        FROM movements m
        INNER JOIN skus s ON s.id = m.sku_id
        LEFT JOIN locations source ON source.id = m.source_location_id
        LEFT JOIN locations target ON target.id = m.target_location_id
        WHERE m.warehouse_id = $1
        ORDER BY m.created_at DESC
        LIMIT 500
      `,
      [req.user!.warehouseId]
    );

    return res.json({
      items: result.rows.map((row) => ({
        id: row.id,
        type: row.type,
        skuCode: row.sku_code,
        barcode: row.barcode,
        quantity: row.quantity,
        sourceLocationCode: row.source_code,
        targetLocationCode: row.target_code,
        note: row.note,
        createdAt: row.created_at
      }))
    });
  } catch (error) {
    return next(error);
  }
});
