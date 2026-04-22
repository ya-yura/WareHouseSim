import { Router } from "express";
import { AuthenticatedRequest, requireRole } from "../auth";
import { query } from "../db";

export const dashboardRouter = Router();

dashboardRouter.get("/", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const warehouseId = req.user!.warehouseId;

    const [taskStats, skuStats, lowStock, recent] = await Promise.all([
      query<{
        open_tasks: string;
        in_progress_tasks: string;
        completed_tasks: string;
      }>(
        `
          SELECT
            COUNT(*) FILTER (WHERE status = 'open')::text AS open_tasks,
            COUNT(*) FILTER (WHERE status = 'in_progress')::text AS in_progress_tasks,
            COUNT(*) FILTER (WHERE status = 'completed')::text AS completed_tasks
          FROM tasks
          WHERE warehouse_id = $1
        `,
        [warehouseId]
      ),
      query<{
        sku_count: string;
        location_count: string;
        total_units: string;
      }>(
        `
          SELECT
            (SELECT COUNT(*) FROM skus WHERE warehouse_id = $1)::text AS sku_count,
            (SELECT COUNT(*) FROM locations WHERE warehouse_id = $1)::text AS location_count,
            COALESCE((SELECT SUM(quantity) FROM stock_balances WHERE warehouse_id = $1), 0)::text AS total_units
        `,
        [warehouseId]
      ),
      query<{
        id: string;
        sku_code: string;
        name: string;
        total_quantity: string;
        reorder_point: number;
      }>(
        `
          SELECT s.id,
                 s.sku_code,
                 s.name,
                 COALESCE(SUM(sb.quantity), 0)::text AS total_quantity,
                 s.reorder_point
          FROM skus s
          LEFT JOIN stock_balances sb
            ON sb.sku_id = s.id
           AND sb.warehouse_id = s.warehouse_id
          WHERE s.warehouse_id = $1
          GROUP BY s.id
          HAVING COALESCE(SUM(sb.quantity), 0) <= s.reorder_point
          ORDER BY COALESCE(SUM(sb.quantity), 0) ASC, s.name ASC
          LIMIT 5
        `,
        [warehouseId]
      ),
      query<{
        id: string;
        type: string;
        quantity: number;
        created_at: string;
        sku_name: string;
        performed_by_name: string;
      }>(
        `
          SELECT m.id,
                 m.type,
                 m.quantity,
                 m.created_at,
                 s.name AS sku_name,
                 u.full_name AS performed_by_name
          FROM movements m
          INNER JOIN skus s ON s.id = m.sku_id
          INNER JOIN users u ON u.id = m.performed_by
          WHERE m.warehouse_id = $1
          ORDER BY m.created_at DESC
          LIMIT 6
        `,
        [warehouseId]
      )
    ]);

    return res.json({
      stats: {
        openTasks: Number(taskStats.rows[0]?.open_tasks ?? 0),
        inProgressTasks: Number(taskStats.rows[0]?.in_progress_tasks ?? 0),
        completedTasks: Number(taskStats.rows[0]?.completed_tasks ?? 0),
        skuCount: Number(skuStats.rows[0]?.sku_count ?? 0),
        locationCount: Number(skuStats.rows[0]?.location_count ?? 0),
        totalUnits: Number(skuStats.rows[0]?.total_units ?? 0)
      },
      lowStock: lowStock.rows.map((row: {
        id: string;
        sku_code: string;
        name: string;
        total_quantity: string;
        reorder_point: number;
      }) => ({
        id: row.id,
        skuCode: row.sku_code,
        name: row.name,
        totalQuantity: Number(row.total_quantity),
        reorderPoint: row.reorder_point
      })),
      recentMovements: recent.rows.map((row: {
        id: string;
        type: string;
        quantity: number;
        created_at: string;
        sku_name: string;
        performed_by_name: string;
      }) => ({
        id: row.id,
        type: row.type,
        quantity: row.quantity,
        createdAt: row.created_at,
        skuName: row.sku_name,
        performedByName: row.performed_by_name
      }))
    });
  } catch (error) {
    return next(error);
  }
});
