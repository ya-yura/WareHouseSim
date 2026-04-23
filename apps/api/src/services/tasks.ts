import { PoolClient } from "pg";
import { query } from "../db";
import { AuthenticatedRequest } from "../auth";
import { badRequest, forbidden, notFound } from "../utils";
import { OperationType, taskStatusSchema } from "../types";
import { z } from "zod";

export const taskMetadataSchema = z
  .object({
    receiptMode: z.enum(["document", "ad_hoc"]).optional(),
    documentNumber: z.string().min(2).max(80).optional(),
    documentDate: z.string().min(4).max(32).optional(),
    counterparty: z.string().min(2).max(120).optional(),
    sourceLabel: z.string().min(2).max(120).optional()
  })
  .passthrough()
  .default({});

export type TaskMetadata = z.infer<typeof taskMetadataSchema>;

export type TaskInput = {
  type: OperationType;
  title: string;
  note: string;
  priority: "low" | "normal" | "high";
  skuId?: string | null;
  sourceLocationId?: string | null;
  targetLocationId?: string | null;
  plannedQuantity: number;
  assignedTo?: string | null;
  metadata?: TaskMetadata;
  idempotencyKey?: string | null;
};

type TaskRow = {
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
  metadata: Record<string, unknown>;
};

type TaskTransition = {
  id: string;
  status: z.infer<typeof taskStatusSchema>;
  completedQuantity: number;
  plannedQuantity: number;
};

const allowedTransitions: Record<TaskTransition["status"], TaskTransition["status"][]> = {
  open: ["open", "in_progress", "cancelled"],
  in_progress: ["in_progress", "completed", "cancelled"],
  completed: ["completed"],
  cancelled: ["cancelled"]
};

function mapTaskRow(row: TaskRow) {
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    priority: row.priority,
    title: row.title,
    note: row.note,
    plannedQuantity: row.planned_quantity,
    completedQuantity: row.completed_quantity,
    remainingQuantity: Math.max(row.planned_quantity - row.completed_quantity, 0),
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
      : null,
    metadata: taskMetadataSchema.parse(row.metadata ?? {})
  };
}

export async function listTasks(
  warehouseId: string,
  user: AuthenticatedRequest["user"],
  filters: {
    status?: string;
    type?: string;
  }
) {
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
           assignee.full_name AS assignee_name,
           t.metadata
    FROM tasks t
    LEFT JOIN skus s ON s.id = t.sku_id
    LEFT JOIN locations source ON source.id = t.source_location_id
    LEFT JOIN locations target ON target.id = t.target_location_id
    LEFT JOIN users assignee ON assignee.id = t.assigned_to
    WHERE t.warehouse_id = $1
  `;

  if (filters.status) {
    params.push(filters.status);
    sql += ` AND t.status = $${params.length}`;
  }

  if (filters.type) {
    params.push(filters.type);
    sql += ` AND t.type = $${params.length}`;
  }

  if (user?.role === "worker") {
    params.push(user.userId);
    sql += ` AND (t.assigned_to = $${params.length} OR t.assigned_to IS NULL)`;
  }

  if (user?.role === "worker") {
    sql += `
      ORDER BY
        CASE t.status
          WHEN 'in_progress' THEN 0
          WHEN 'open' THEN 1
          WHEN 'completed' THEN 2
          ELSE 3
        END,
        CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
        t.updated_at DESC
    `;
  } else {
    sql += `
      ORDER BY
        CASE t.status
          WHEN 'open' THEN 0
          WHEN 'in_progress' THEN 1
          WHEN 'completed' THEN 2
          ELSE 3
        END,
        CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
        t.created_at ASC
    `;
  }

  const result = await query<TaskRow>(sql, params);
  return result.rows.map(mapTaskRow);
}

export async function createTask(client: PoolClient, warehouseId: string, createdBy: string, payload: TaskInput) {
  if (payload.sourceLocationId && payload.targetLocationId && payload.sourceLocationId === payload.targetLocationId) {
    throw badRequest("Источник и целевая ячейка не должны совпадать");
  }

  if (payload.idempotencyKey) {
    const existing = await client.query<{ id: string }>(
      `
        SELECT id
        FROM tasks
        WHERE warehouse_id = $1
          AND idempotency_key = $2
        LIMIT 1
      `,
      [warehouseId, payload.idempotencyKey]
    );

    if (existing.rowCount) {
      return {
        id: existing.rows[0].id,
        replayed: true
      };
    }
  }

  const inserted = await client.query<{ id: string }>(
    `
      INSERT INTO tasks (
        warehouse_id, type, title, note, priority, sku_id, source_location_id,
        target_location_id, planned_quantity, assigned_to, created_by, metadata, idempotency_key
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13)
      RETURNING id
    `,
    [
      warehouseId,
      payload.type,
      payload.title,
      payload.note,
      payload.priority,
      payload.skuId ?? null,
      payload.sourceLocationId ?? null,
      payload.targetLocationId ?? null,
      payload.plannedQuantity,
      payload.assignedTo ?? null,
      createdBy,
      JSON.stringify(taskMetadataSchema.parse(payload.metadata ?? {})),
      payload.idempotencyKey ?? null
    ]
  );

  return {
    id: inserted.rows[0].id,
    replayed: false
  };
}

export async function transitionTaskStatus(
  client: PoolClient,
  warehouseId: string,
  user: NonNullable<AuthenticatedRequest["user"]>,
  taskId: string,
  nextStatus: TaskTransition["status"]
) {
  const taskResult = await client.query<{
    id: string;
    status: TaskTransition["status"];
    completed_quantity: number;
    planned_quantity: number;
    assigned_to: string | null;
  }>(
    `
      SELECT id, status, completed_quantity, planned_quantity, assigned_to
      FROM tasks
      WHERE id = $1
        AND warehouse_id = $2
      FOR UPDATE
    `,
    [taskId, warehouseId]
  );

  const task = taskResult.rows[0];

  if (!task) {
    throw notFound("Задание не найдено");
  }

  if (user.role === "worker" && task.assigned_to && task.assigned_to !== user.userId) {
    throw forbidden("Нельзя менять статус чужого задания");
  }

  if (user.role === "worker" && nextStatus === "cancelled") {
    throw forbidden("Кладовщик не может отменять задания. Обратитесь к администратору смены.");
  }

  if (!allowedTransitions[task.status].includes(nextStatus)) {
    throw badRequest("Недопустимый переход статуса задания");
  }

  const completedQuantity =
    nextStatus === "completed"
      ? Math.max(task.completed_quantity, task.planned_quantity)
      : task.completed_quantity;

  await client.query(
    `
      UPDATE tasks
      SET status = $3,
          completed_quantity = $4,
          assigned_to = COALESCE(assigned_to, $5),
          updated_at = NOW()
      WHERE id = $1
        AND warehouse_id = $2
    `,
    [task.id, warehouseId, nextStatus, completedQuantity, user.role === "worker" ? user.userId : null]
  );

  return {
    id: task.id,
    status: nextStatus,
    completedQuantity,
    plannedQuantity: task.planned_quantity
  };
}
