import { Router } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireRole } from "../auth";
import { query, withTransaction } from "../db";
import { recordAudit, resolveSkuId } from "../services/inventory";

export const skusRouter = Router();

const skuSchema = z.object({
  skuCode: z.string().min(2),
  barcode: z.string().min(6),
  name: z.string().min(2),
  unit: z.string().min(1).default("шт"),
  reorderPoint: z.coerce.number().int().min(0).default(0)
});

skusRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const search = String(req.query.search ?? "").trim();
    const warehouseId = req.user!.warehouseId;
    const params: unknown[] = [warehouseId];
    let sql = `
      SELECT id, sku_code, barcode, name, unit, reorder_point, created_at
      FROM skus
      WHERE warehouse_id = $1
    `;

    if (search) {
      params.push(`%${search}%`);
      sql += ` AND (name ILIKE $2 OR sku_code ILIKE $2 OR barcode ILIKE $2)`;
    }

    sql += " ORDER BY created_at DESC";

    const result = await query<{
      id: string;
      sku_code: string;
      barcode: string;
      name: string;
      unit: string;
      reorder_point: number;
      created_at: string;
    }>(sql, params);

    return res.json(
      result.rows.map((row: {
        id: string;
        sku_code: string;
        barcode: string;
        name: string;
        unit: string;
        reorder_point: number;
        created_at: string;
      }) => ({
        id: row.id,
        skuCode: row.sku_code,
        barcode: row.barcode,
        name: row.name,
        unit: row.unit,
        reorderPoint: row.reorder_point,
        createdAt: row.created_at
      }))
    );
  } catch (error) {
    return next(error);
  }
});

skusRouter.get("/lookup/:barcodeOrCode", async (req: AuthenticatedRequest, res, next) => {
  try {
    const barcodeOrCode = String(req.params.barcodeOrCode);
    const sku = await resolveSkuId(req.user!.warehouseId, {
      barcode: barcodeOrCode,
      skuCode: barcodeOrCode
    });

    return res.json({
      id: sku.id,
      skuCode: sku.sku_code,
      barcode: sku.barcode,
      name: sku.name
    });
  } catch (error) {
    return next(error);
  }
});

skusRouter.post("/", requireRole(["owner"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = skuSchema.parse(req.body);
    const warehouseId = req.user!.warehouseId;

    const result = await withTransaction(async (client) => {
      const inserted = await client.query<{ id: string }>(
        `
          INSERT INTO skus (warehouse_id, sku_code, barcode, name, unit, reorder_point)
          VALUES ($1, $2, $3, $4, $5, $6)
          RETURNING id
        `,
        [warehouseId, body.skuCode, body.barcode, body.name, body.unit, body.reorderPoint]
      );

      await recordAudit(client, warehouseId, req.user!.userId, "sku", inserted.rows[0].id, "created", body);
      return inserted.rows[0];
    });

    return res.status(201).json({
      id: result.id
    });
  } catch (error) {
    return next(error);
  }
});

skusRouter.post("/import", requireRole(["owner"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = z
      .object({
        rows: z.array(skuSchema).min(1)
      })
      .parse(req.body);

    await withTransaction(async (client) => {
      for (const row of body.rows) {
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
          [req.user!.warehouseId, row.skuCode, row.barcode, row.name, row.unit, row.reorderPoint]
        );

        await recordAudit(
          client,
          req.user!.warehouseId,
          req.user!.userId,
          "sku",
          result.rows[0].id,
          "imported",
          row
        );
      }
    });

    return res.json({
      imported: body.rows.length
    });
  } catch (error) {
    return next(error);
  }
});
