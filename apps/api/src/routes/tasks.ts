import { Router } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireRole } from "../auth";
import { query, withTransaction } from "../db";
import { recordAudit } from "../services/inventory";
import { prioritySchema, taskStatusSchema, taskTypeSchema } from "../types";

export const tasksRouter = Router();

const taskSchema = z.object({
  type: taskTypeSchema,
  title: z.string().min(2),
  note: z.string().default(""),
  priority: prioritySchema.default("normal"),
  skuId: z.string().uuid().nullable().optional(),
  sourceLocationId: z.string().uuid().nullable().optional(),
  targetLocationId: z.string().uuid().nullable().optional(),
  plannedQuantity: z.coerce.number().int().min(0).default(0),
  assignedTo: z.string().uuid().nullable().optional()
});

tasksRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const warehouseId = req.user!.warehouseId;
    const status = String(req.query.status ?? "").trim();
    const type = String(req.query.type ?? "").trim();
    const params: unknown[] = [warehouseId];
    let sql = `
      SELECT t.id,
             t.type,
             t.status,
             t.priority,
             t.title,
             t.note,
             t.planned_quantity,
             t.completed_quantity,
             t.created_at,
             t.updated_at,
             s.id AS sku_id,
             s.sku_code,
             s.barcode,
             s.name AS sku_name,
             source.id AS source_location_id,
             source.code AS source_location_code,
             target.id AS target_location_id,
             target.code AS target_location_code,
             assignee.id AS assignee_id,
             assignee.full_name AS assignee_name
      FROM tasks t
      LEFT JOIN skus s ON s.id = t.sku_id
      LEFT JOIN locations source ON source.id = t.source_location_id
      LEFT JOIN locations target ON target.id = t.target_location_id
      LEFT JOIN users assignee ON assignee.id = t.assigned_to
      WHERE t.warehouse_id = $1
    `;

    if (status) {
      params.push(status);
      sql += ` AND t.status = $${params.length}`;
    }

    if (type) {
      params.push(type);
      sql += ` AND t.type = $${params.length}`;
    }

    if (req.user!.role === "worker") {
      params.push(req.user!.userId);
      sql += ` AND (t.assigned_to = $${params.length} OR t.assigned_to IS NULL)`;
    }

    sql += " ORDER BY CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, t.created_at ASC";

    const result = await query<{
      id: string;
      type: string;
      status: string;
      priority: string;
      title: string;
      note: string;
      planned_quantity: number;
      completed_quantity: number;
      created_at: string;
      updated_at: string;
      sku_id: string | null;
      sku_code: string | null;
      barcode: string | null;
      sku_name: string | null;
      source_location_id: string | null;
      source_location_code: string | null;
      target_location_id: string | null;
      target_location_code: string | null;
      assignee_id: string | null;
      assignee_name: string | null;
    }>(sql, params);

    return res.json(
      result.rows.map((row: {
        id: string;
        type: string;
        status: string;
        priority: string;
        title: string;
        note: string;
        planned_quantity: number;
        completed_quantity: number;
        created_at: string;
        updated_at: string;
        sku_id: string | null;
        sku_code: string | null;
        barcode: string | null;
        sku_name: string | null;
        source_location_id: string | null;
        source_location_code: string | null;
        target_location_id: string | null;
        target_location_code: string | null;
        assignee_id: string | null;
        assignee_name: string | null;
      }) => ({
        id: row.id,
        type: row.type,
        status: row.status,
        priority: row.priority,
        title: row.title,
        note: row.note,
        plannedQuantity: row.planned_quantity,
        completedQuantity: row.completed_quantity,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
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
          : null,
        assignee: row.assignee_id
          ? {
              id: row.assignee_id,
              fullName: row.assignee_name
            }
          : null
      }))
    );
  } catch (error) {
    return next(error);
  }
});

tasksRouter.post("/", requireRole(["owner"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = taskSchema.parse(req.body);

    const result = await withTransaction(async (client) => {
      const inserted = await client.query<{ id: string }>(
        `
          INSERT INTO tasks (
            warehouse_id, type, title, note, priority, sku_id, source_location_id,
            target_location_id, planned_quantity, assigned_to, created_by
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
          RETURNING id
        `,
        [
          req.user!.warehouseId,
          body.type,
          body.title,
          body.note,
          body.priority,
          body.skuId ?? null,
          body.sourceLocationId ?? null,
          body.targetLocationId ?? null,
          body.plannedQuantity,
          body.assignedTo ?? null,
          req.user!.userId
        ]
      );

      await recordAudit(
        client,
        req.user!.warehouseId,
        req.user!.userId,
        "task",
        inserted.rows[0].id,
        "created",
        body
      );

      return inserted.rows[0];
    });

    return res.status(201).json({
      id: result.id
    });
  } catch (error) {
    return next(error);
  }
});

tasksRouter.patch("/:id/status", async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = z
      .object({
        status: taskStatusSchema
      })
      .parse(req.body);

    await withTransaction(async (client) => {
      const task = await client.query<{ id: string }>(
        `
          UPDATE tasks
          SET status = $3,
              updated_at = NOW()
          WHERE id = $1 AND warehouse_id = $2
          RETURNING id
        `,
        [req.params.id, req.user!.warehouseId, body.status]
      );

      if (!task.rowCount) {
        const error = new Error("Задание не найдено") as Error & { status?: number };
        error.status = 404;
        throw error;
      }

      await recordAudit(
        client,
        req.user!.warehouseId,
        req.user!.userId,
        "task",
        task.rows[0].id,
        "status_changed",
        body
      );
    });

    return res.json({
      ok: true
    });
  } catch (error) {
    return next(error);
  }
});
