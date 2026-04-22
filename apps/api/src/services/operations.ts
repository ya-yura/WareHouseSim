import { PoolClient } from "pg";
import { z } from "zod";
import { AuthUser } from "../auth";
import { taskTypeSchema } from "../types";
import { badRequest, forbidden, notFound } from "../utils";
import {
  adjustBalance,
  getLocationsByIds,
  lockBalanceKeys,
  recordAudit,
  resolveSkuId,
  setBalance
} from "./inventory";
import { taskMetadataSchema } from "./tasks";

const nullableTrimmedString = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .nullable()
  .optional()
  .transform((value) => value ?? null);

export const operationSchema = z.object({
  type: taskTypeSchema,
  clientOperationId: z.string().uuid().nullable().optional(),
  taskId: z.string().uuid().nullable().optional(),
  skuId: z.string().uuid().nullable().optional(),
  barcode: nullableTrimmedString,
  skuCode: nullableTrimmedString,
  quantity: z.coerce.number().int().positive().optional(),
  countedQuantity: z.coerce.number().int().min(0).optional(),
  sourceLocationId: z.string().uuid().nullable().optional(),
  targetLocationId: z.string().uuid().nullable().optional(),
  note: z.string().trim().max(500).default(""),
  documentNumber: nullableTrimmedString,
  documentDate: nullableTrimmedString,
  counterparty: nullableTrimmedString,
  sourceLabel: nullableTrimmedString
});

export type OperationInput = z.infer<typeof operationSchema>;

type TaskRow = {
  id: string;
  type: z.infer<typeof taskTypeSchema>;
  status: "open" | "in_progress" | "completed" | "cancelled";
  planned_quantity: number;
  completed_quantity: number;
  assigned_to: string | null;
  sku_id: string | null;
  source_location_id: string | null;
  target_location_id: string | null;
  metadata: Record<string, unknown>;
};

type ExistingMovementRow = {
  id: string;
  created_at: string;
  task_id: string | null;
};

type TaskProgressState = {
  id: string;
  status: "open" | "in_progress" | "completed";
  completedQuantity: number;
  plannedQuantity: number;
};

function compactRecord(record: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined && value !== null));
}

async function lockIdempotencyKey(client: PoolClient, warehouseId: string, key: string) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`op:${warehouseId}:${key}`]);
}

async function findExistingMovementByKey(client: PoolClient, warehouseId: string, key: string) {
  const result = await client.query<ExistingMovementRow>(
    `
      SELECT id, created_at, task_id
      FROM movements
      WHERE warehouse_id = $1
        AND (
          idempotency_key = $2
          OR metadata ->> 'clientOperationId' = $2
        )
      LIMIT 1
    `,
    [warehouseId, key]
  );

  return result.rows[0] ?? null;
}

async function getTaskForOperation(client: PoolClient, warehouseId: string, taskId: string) {
  const result = await client.query<TaskRow>(
    `
      SELECT id,
             type,
             status,
             planned_quantity,
             completed_quantity,
             assigned_to,
             sku_id,
             source_location_id,
             target_location_id,
             metadata
      FROM tasks
      WHERE warehouse_id = $1
        AND id = $2
      FOR UPDATE
    `,
    [warehouseId, taskId]
  );

  if (!result.rowCount) {
    throw notFound("Задание не найдено");
  }

  return result.rows[0];
}

function assertLocation(
  locations: Map<string, { id: string; code: string; active: boolean; kind: string }>,
  locationId: string | null | undefined,
  message: string
) {
  if (!locationId) {
    throw badRequest(message);
  }

  const location = locations.get(locationId);
  if (!location) {
    throw notFound("Ячейка не найдена");
  }

  if (!location.active) {
    throw badRequest(`Ячейка ${location.code} отключена. Выберите активную ячейку.`);
  }

  return location;
}

function mergeReceiptMetadata(taskMetadata: Record<string, unknown>, input: OperationInput) {
  const merged = taskMetadataSchema.parse({
    ...taskMetadata,
    documentNumber: input.documentNumber ?? taskMetadata.documentNumber,
    documentDate: input.documentDate ?? taskMetadata.documentDate,
    counterparty: input.counterparty ?? taskMetadata.counterparty,
    sourceLabel: input.sourceLabel ?? taskMetadata.sourceLabel,
    receiptMode:
      input.type === "receive"
        ? input.documentNumber || taskMetadata.documentNumber
          ? "document"
          : "ad_hoc"
        : taskMetadata.receiptMode
  });

  return compactRecord(merged);
}

function ensureTaskConsistency(task: TaskRow, input: OperationInput, skuId: string, actor: AuthUser) {
  if (task.status === "completed") {
    throw badRequest("Конфликт статуса: задание уже завершено. Обновите список смены.");
  }

  if (task.status === "cancelled") {
    throw badRequest("Конфликт статуса: задание отменено. Возьмите новое задание у администратора смены.");
  }

  if (task.type !== input.type) {
    throw badRequest("Конфликт статуса: тип операции не совпадает с типом задания.");
  }

  if (actor.role === "worker" && task.assigned_to && task.assigned_to !== actor.userId) {
    throw forbidden("Нельзя выполнять чужое задание.");
  }

  if (task.sku_id && task.sku_id !== skuId) {
    throw badRequest("Сканирован другой товар, не соответствующий заданию.");
  }

  if (input.type !== "count") {
    const remaining = task.planned_quantity - task.completed_quantity;
    if ((input.quantity ?? 0) > remaining) {
      throw badRequest("Количество превышает незавершенный объем задания. Скорректируйте план или разбейте операцию.");
    }
  }
}

async function applyTaskProgress(
  client: PoolClient,
  warehouseId: string,
  actor: AuthUser,
  task: TaskRow | null,
  input: OperationInput
) {
  if (!task) {
    return null;
  }

  const nextCompletedQuantity =
    input.type === "count" ? task.planned_quantity : task.completed_quantity + (input.quantity ?? 0);
  const nextStatus = nextCompletedQuantity >= task.planned_quantity ? "completed" : "in_progress";

  await client.query(
    `
      UPDATE tasks
      SET completed_quantity = $3,
          status = $4,
          assigned_to = COALESCE(assigned_to, $5),
          updated_at = NOW()
      WHERE warehouse_id = $1
        AND id = $2
    `,
    [warehouseId, task.id, nextCompletedQuantity, nextStatus, actor.role === "worker" ? actor.userId : null]
  );

  await recordAudit(client, warehouseId, actor.userId, "task", task.id, "progressed", {
    operationType: input.type,
    completedQuantity: nextCompletedQuantity,
    plannedQuantity: task.planned_quantity,
    status: nextStatus
  });

  return {
    id: task.id,
    status: nextStatus,
    completedQuantity: nextCompletedQuantity,
    plannedQuantity: task.planned_quantity
  } satisfies TaskProgressState;
}

export async function executeOperation(client: PoolClient, actor: AuthUser, input: OperationInput) {
  const warehouseId = actor.warehouseId;
  const idempotencyKey = input.clientOperationId ?? null;

  if (idempotencyKey) {
    await lockIdempotencyKey(client, warehouseId, idempotencyKey);
    const existing = await findExistingMovementByKey(client, warehouseId, idempotencyKey);
    if (existing) {
      return {
        movementId: existing.id,
        createdAt: existing.created_at,
        taskState: null,
        replayed: true
      };
    }
  }

  const task = input.taskId ? await getTaskForOperation(client, warehouseId, input.taskId) : null;

  const sku = await resolveSkuId(warehouseId, {
    skuId: input.skuId ?? task?.sku_id ?? undefined,
    barcode: input.barcode ?? undefined,
    skuCode: input.skuCode ?? undefined
  });

  if (!sku.active) {
    throw badRequest("Товар отключен в каталоге. Включите карточку или выберите другой товар.");
  }

  if (task) {
    ensureTaskConsistency(task, input, sku.id, actor);
  }

  const effectiveSourceLocationId = input.sourceLocationId ?? task?.source_location_id ?? null;
  const effectiveTargetLocationId = input.targetLocationId ?? task?.target_location_id ?? null;
  const locationIds = [effectiveSourceLocationId, effectiveTargetLocationId].filter(
    (value): value is string => Boolean(value)
  );
  const locations = await getLocationsByIds(client, warehouseId, locationIds);
  const taskMetadata = taskMetadataSchema.parse(task?.metadata ?? {});
  const receiptMetadata = mergeReceiptMetadata(taskMetadata, input);

  if (
    effectiveSourceLocationId &&
    effectiveTargetLocationId &&
    effectiveSourceLocationId === effectiveTargetLocationId
  ) {
    throw badRequest("Источник и целевая ячейка не должны совпадать.");
  }

  const balanceKeys: Array<{ warehouseId: string; skuId: string; locationId: string }> = [];
  if (effectiveSourceLocationId) {
    balanceKeys.push({ warehouseId, skuId: sku.id, locationId: effectiveSourceLocationId });
  }
  if (effectiveTargetLocationId) {
    balanceKeys.push({ warehouseId, skuId: sku.id, locationId: effectiveTargetLocationId });
  }
  if (balanceKeys.length > 0) {
    await lockBalanceKeys(client, balanceKeys);
  }

  const stockEffects: Array<{
    locationId: string;
    locationCode: string;
    previousQuantity: number;
    nextQuantity: number;
  }> = [];
  let movementQuantity = input.quantity ?? 0;

  switch (input.type) {
    case "receive": {
      if (effectiveSourceLocationId) {
        throw badRequest("Для приемки источник не нужен. Используйте перемещение, если товар уже на складе.");
      }

      if (!input.quantity) {
        throw badRequest("Для приемки нужно указать количество.");
      }

      const target = assertLocation(
        locations,
        effectiveTargetLocationId,
        "Для приемки укажите ячейку приемки или буфера."
      );
      const receiptResult = await adjustBalance(client, warehouseId, sku.id, target.id, input.quantity);
      stockEffects.push({
        locationId: target.id,
        locationCode: target.code,
        previousQuantity: receiptResult.previousQuantity,
        nextQuantity: receiptResult.nextQuantity
      });
      break;
    }

    case "putaway": {
      if (!input.quantity) {
        throw badRequest("Для размещения нужно указать количество.");
      }

      const source = assertLocation(locations, effectiveSourceLocationId, "Для размещения укажите источник.");
      const target = assertLocation(locations, effectiveTargetLocationId, "Для размещения укажите целевую ячейку.");
      if (!["storage", "picking"].includes(target.kind)) {
        throw badRequest("Для размещения выберите адрес хранения, а не зону приемки или отгрузки.");
      }

      const sourceResult = await adjustBalance(client, warehouseId, sku.id, source.id, -input.quantity);
      const targetResult = await adjustBalance(client, warehouseId, sku.id, target.id, input.quantity);
      stockEffects.push(
        {
          locationId: source.id,
          locationCode: source.code,
          previousQuantity: sourceResult.previousQuantity,
          nextQuantity: sourceResult.nextQuantity
        },
        {
          locationId: target.id,
          locationCode: target.code,
          previousQuantity: targetResult.previousQuantity,
          nextQuantity: targetResult.nextQuantity
        }
      );
      break;
    }

    case "transfer": {
      if (!input.quantity) {
        throw badRequest("Для перемещения нужно указать количество.");
      }

      const source = assertLocation(locations, effectiveSourceLocationId, "Для перемещения укажите источник.");
      const target = assertLocation(locations, effectiveTargetLocationId, "Для перемещения укажите целевую ячейку.");

      const sourceResult = await adjustBalance(client, warehouseId, sku.id, source.id, -input.quantity);
      const targetResult = await adjustBalance(client, warehouseId, sku.id, target.id, input.quantity);
      stockEffects.push(
        {
          locationId: source.id,
          locationCode: source.code,
          previousQuantity: sourceResult.previousQuantity,
          nextQuantity: sourceResult.nextQuantity
        },
        {
          locationId: target.id,
          locationCode: target.code,
          previousQuantity: targetResult.previousQuantity,
          nextQuantity: targetResult.nextQuantity
        }
      );
      break;
    }

    case "pick": {
      if (!input.quantity) {
        throw badRequest("Для сборки нужно указать количество.");
      }

      const source = assertLocation(locations, effectiveSourceLocationId, "Для сборки укажите ячейку отбора.");
      const sourceResult = await adjustBalance(client, warehouseId, sku.id, source.id, -input.quantity);
      stockEffects.push({
        locationId: source.id,
        locationCode: source.code,
        previousQuantity: sourceResult.previousQuantity,
        nextQuantity: sourceResult.nextQuantity
      });

      if (effectiveTargetLocationId) {
        const target = assertLocation(locations, effectiveTargetLocationId, "Целевая ячейка не найдена.");
        const targetResult = await adjustBalance(client, warehouseId, sku.id, target.id, input.quantity);
        stockEffects.push({
          locationId: target.id,
          locationCode: target.code,
          previousQuantity: targetResult.previousQuantity,
          nextQuantity: targetResult.nextQuantity
        });
      }
      break;
    }

    case "count": {
      const source = assertLocation(locations, effectiveSourceLocationId, "Для инвентаризации укажите ячейку.");
      if (typeof input.countedQuantity !== "number") {
        throw badRequest("Для инвентаризации нужно указать фактическое количество.");
      }

      const countResult = await setBalance(client, warehouseId, sku.id, source.id, input.countedQuantity);
      movementQuantity = input.countedQuantity;
      stockEffects.push({
        locationId: source.id,
        locationCode: source.code,
        previousQuantity: countResult.previousQuantity,
        nextQuantity: countResult.nextQuantity
      });
      break;
    }
  }

  const taskState = await applyTaskProgress(client, warehouseId, actor, task, input);
  const movementMetadata = compactRecord({
    clientOperationId: idempotencyKey,
    taskStatusBefore: task?.status,
    taskStatusAfter: taskState?.status,
    receipt: input.type === "receive" ? receiptMetadata : undefined,
    stockEffects
  });

  const movement = await client.query<{ id: string; created_at: string }>(
    `
      INSERT INTO movements (
        warehouse_id,
        type,
        sku_id,
        quantity,
        source_location_id,
        target_location_id,
        performed_by,
        task_id,
        note,
        metadata,
        idempotency_key
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11)
      RETURNING id, created_at
    `,
    [
      warehouseId,
      input.type,
      sku.id,
      movementQuantity,
      effectiveSourceLocationId,
      effectiveTargetLocationId,
      actor.userId,
      task?.id ?? null,
      input.note,
      JSON.stringify(movementMetadata),
      idempotencyKey
    ]
  );

  await recordAudit(client, warehouseId, actor.userId, "movement", movement.rows[0].id, "created", {
    type: input.type,
    skuId: sku.id,
    quantity: movementQuantity,
    sourceLocationId: effectiveSourceLocationId,
    targetLocationId: effectiveTargetLocationId,
    taskId: task?.id ?? null,
    metadata: movementMetadata
  });

  return {
    movementId: movement.rows[0].id,
    createdAt: movement.rows[0].created_at,
    taskState,
    replayed: false,
    sku: {
      id: sku.id,
      skuCode: sku.sku_code,
      barcode: sku.barcode,
      name: sku.name
    }
  };
}
