import { Router } from "express";
import { AuthenticatedRequest } from "../auth";
import { query } from "../db";

export const workerRouter = Router();

workerRouter.get("/bootstrap", async (req: AuthenticatedRequest, res, next) => {
  try {
    const warehouseId = req.user!.warehouseId;
    const [tasks, locations, skus] = await Promise.all([
      query<{
        id: string;
        type: string;
        status: string;
        priority: string;
        title: string;
        note: string;
        planned_quantity: number;
        completed_quantity: number;
        sku_id: string | null;
        sku_code: string | null;
        barcode: string | null;
        sku_name: string | null;
        source_location_id: string | null;
        source_location_code: string | null;
        target_location_id: string | null;
        target_location_code: string | null;
      }>(
        `
          SELECT t.id,
                 t.type,
                 t.status,
                 t.priority,
                 t.title,
                 t.note,
                 t.planned_quantity,
                 t.completed_quantity,
                 s.id AS sku_id,
                 s.sku_code,
                 s.barcode,
                 s.name AS sku_name,
                 source.id AS source_location_id,
                 source.code AS source_location_code,
                 target.id AS target_location_id,
                 target.code AS target_location_code
          FROM tasks t
          LEFT JOIN skus s ON s.id = t.sku_id
          LEFT JOIN locations source ON source.id = t.source_location_id
          LEFT JOIN locations target ON target.id = t.target_location_id
          WHERE t.warehouse_id = $1
            AND t.status IN ('open', 'in_progress')
            AND ($2 IN ('owner', 'admin') OR t.assigned_to = $3 OR t.assigned_to IS NULL)
          ORDER BY CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, t.created_at ASC
        `,
        [warehouseId, req.user!.role, req.user!.userId]
      ),
      query<{
        id: string;
        code: string;
        name: string;
        kind: string;
      }>(
        `
          SELECT id, code, name, kind
          FROM locations
          WHERE warehouse_id = $1
          ORDER BY code ASC
        `,
        [warehouseId]
      ),
      query<{
        id: string;
        sku_code: string;
        barcode: string;
        name: string;
        unit: string;
        total_quantity: string;
      }>(
        `
          SELECT s.id,
                 s.sku_code,
                 s.barcode,
                 s.name,
                 s.unit,
                 COALESCE(SUM(sb.quantity), 0) AS total_quantity
          FROM skus s
          LEFT JOIN stock_balances sb
            ON sb.sku_id = s.id
           AND sb.warehouse_id = s.warehouse_id
          WHERE s.warehouse_id = $1
          GROUP BY s.id
          ORDER BY s.name ASC
        `,
        [warehouseId]
      )
    ]);

    return res.json({
      generatedAt: new Date().toISOString(),
      tasks: tasks.rows.map((row: {
        id: string;
        type: string;
        status: string;
        priority: string;
        title: string;
        note: string;
        planned_quantity: number;
        completed_quantity: number;
        sku_id: string | null;
        sku_code: string | null;
        barcode: string | null;
        sku_name: string | null;
        source_location_id: string | null;
        source_location_code: string | null;
        target_location_id: string | null;
        target_location_code: string | null;
      }) => ({
        id: row.id,
        type: row.type,
        status: row.status,
        priority: row.priority,
        title: row.title,
        note: row.note,
        plannedQuantity: row.planned_quantity,
        completedQuantity: row.completed_quantity,
        sku: row.sku_id
          ? {
              id: row.sku_id,
              skuCode: row.sku_code,
              barcode: row.barcode,
              name: row.sku_name
            }
          : null,
        sourceLocation: row.source_location_id
          ? {
              id: row.source_location_id,
              code: row.source_location_code
            }
          : null,
        targetLocation: row.target_location_id
          ? {
              id: row.target_location_id,
              code: row.target_location_code
            }
          : null
      })),
      locations: locations.rows.map((row: {
        id: string;
        code: string;
        name: string;
        kind: string;
      }) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        kind: row.kind
      })),
      skus: skus.rows.map((row: {
        id: string;
        sku_code: string;
        barcode: string;
        name: string;
        unit: string;
        total_quantity: string;
      }) => ({
        id: row.id,
        skuCode: row.sku_code,
        barcode: row.barcode,
        name: row.name,
        unit: row.unit,
        totalQuantity: Number(row.total_quantity)
      }))
    });
  } catch (error) {
    return next(error);
  }
});
