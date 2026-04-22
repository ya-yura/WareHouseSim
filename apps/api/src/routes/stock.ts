import { Router } from "express";
import { AuthenticatedRequest, requireRole } from "../auth";
import { query } from "../db";
import { toCsv } from "../utils";

export const stockRouter = Router();

stockRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const search = String(req.query.search ?? "").trim();
    const locationId = String(req.query.locationId ?? "").trim();
    const warehouseId = req.user!.warehouseId;
    const params: unknown[] = [warehouseId];
    let sql = `
      SELECT sb.id,
             sb.quantity,
             sb.updated_at,
             s.id AS sku_id,
             s.sku_code,
             s.barcode,
             s.name AS sku_name,
             s.unit,
             l.id AS location_id,
             l.code AS location_code,
             l.name AS location_name
      FROM stock_balances sb
      INNER JOIN skus s ON s.id = sb.sku_id
      INNER JOIN locations l ON l.id = sb.location_id
      WHERE sb.warehouse_id = $1
    `;

    if (locationId) {
      params.push(locationId);
      sql += ` AND sb.location_id = $${params.length}`;
    }

    if (search) {
      params.push(`%${search}%`);
      sql += ` AND (s.name ILIKE $${params.length} OR s.sku_code ILIKE $${params.length} OR s.barcode ILIKE $${params.length} OR l.code ILIKE $${params.length})`;
    }

    sql += " ORDER BY l.code ASC, s.name ASC";

    const result = await query<{
      id: string;
      quantity: number;
      updated_at: string;
      sku_id: string;
      sku_code: string;
      barcode: string;
      sku_name: string;
      unit: string;
      location_id: string;
      location_code: string;
      location_name: string;
    }>(sql, params);

    return res.json(
      result.rows.map((row: {
        id: string;
        quantity: number;
        updated_at: string;
        sku_id: string;
        sku_code: string;
        barcode: string;
        sku_name: string;
        unit: string;
        location_id: string;
        location_code: string;
        location_name: string;
      }) => ({
        id: row.id,
        quantity: row.quantity,
        updatedAt: row.updated_at,
        sku: {
          id: row.sku_id,
          skuCode: row.sku_code,
          barcode: row.barcode,
          name: row.sku_name,
          unit: row.unit
        },
        location: {
          id: row.location_id,
          code: row.location_code,
          name: row.location_name
        }
      }))
    );
  } catch (error) {
    return next(error);
  }
});

stockRouter.get("/export", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await query<{
      sku_code: string;
      barcode: string;
      sku_name: string;
      location_code: string;
      quantity: number;
      updated_at: string;
    }>(
      `
        SELECT s.sku_code,
               s.barcode,
               s.name AS sku_name,
               l.code AS location_code,
               sb.quantity,
               sb.updated_at
        FROM stock_balances sb
        INNER JOIN skus s ON s.id = sb.sku_id
        INNER JOIN locations l ON l.id = sb.location_id
        WHERE sb.warehouse_id = $1
        ORDER BY l.code ASC, s.sku_code ASC
      `,
      [req.user!.warehouseId]
    );

    const csv = toCsv(
      result.rows.map((row: {
        sku_code: string;
        barcode: string;
        sku_name: string;
        location_code: string;
        quantity: number;
        updated_at: string;
      }) => ({
        sku_code: row.sku_code,
        barcode: row.barcode,
        name: row.sku_name,
        location_code: row.location_code,
        quantity: row.quantity,
        updated_at: row.updated_at
      }))
    );

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", "attachment; filename=stock-export.csv");
    return res.send(csv);
  } catch (error) {
    return next(error);
  }
});
