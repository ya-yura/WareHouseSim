import { Router } from "express";
import { z } from "zod";
import { AuthenticatedRequest } from "../auth";
import { withTransaction } from "../db";
import { adjustBalance, recordAudit, resolveSkuId, setBalance } from "../services/inventory";
import { badRequest, forbidden, notFound } from "../utils";
import { OperationType, taskTypeSchema } from "../types";

export const operationsRouter = Router();

const operationSchema = z.object({
  type: taskTypeSchema,
  clientOperationId: z.string().uuid().nullable().optional(),
  taskId: z.string().uuid().nullable().optional(),
  skuId: z.string().uuid().nullable().optional(),
  barcode: z.string().nullable().optional(),
  skuCode: z.string().nullable().optional(),
  quantity: z.coerce.number().int().positive().optional(),
  countedQuantity: z.coerce.number().int().min(0).optional(),
  sourceLocationId: z.string().uuid().nullable().optional(),
  targetLocationId: z.string().uuid().nullable().optional(),
  note: z.string().default("")
});

operationsRouter.post("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = operationSchema.parse(req.body);
    const warehouseId = req.user!.warehouseId;
    const sku = await resolveSkuId(warehouseId, {
      skuId: body.skuId ?? undefined,
      barcode: body.barcode ?? undefined,
      skuCode: body.skuCode ?? undefined
    });

    const response = await withTransaction(async (client) => {
      if (body.clientOperationId) {
        const existingMovement = await client.query<{ id: string; created_at: string }>(
          `
            SELECT id, created_at
            FROM movements
            WHERE warehouse_id = $1
              AND (
                idempotency_key = $2
                OR metadata ->> 'clientOperationId' = $2
              )
            LIMIT 1
          `,
          [warehouseId, body.clientOperationId]
        );

        if (existingMovement.rowCount) {
          return {
            movementId: existingMovement.rows[0].id,
            createdAt: existingMovement.rows[0].created_at,
            taskState: null
          };
        }
      }

      let movementQuantity = body.quantity ?? 0;
      const metadata: Record<string, unknown> = body.clientOperationId
        ? { clientOperationId: body.clientOperationId }
        : {};

      switch (body.type) {
        case "receive": {
          if (!body.targetLocationId || !body.quantity) {
            throw badRequest("Для приемки нужны targetLocationId и quantity");
          }

          await adjustBalance(client, warehouseId, sku.id, body.targetLocationId, body.quantity);
          break;
        }

        case "putaway":
        case "transfer": {
          if (!body.sourceLocationId || !body.targetLocationId || !body.quantity) {
            throw badRequest("Для перемещения нужны sourceLocationId, targetLocationId и quantity");
          }

          await adjustBalance(client, warehouseId, sku.id, body.sourceLocationId, -body.quantity);
          await adjustBalance(client, warehouseId, sku.id, body.targetLocationId, body.quantity);
          break;
        }

        case "pick": {
          if (!body.sourceLocationId || !body.quantity) {
            throw badRequest("Для сборки нужны sourceLocationId и quantity");
          }

          await adjustBalance(client, warehouseId, sku.id, body.sourceLocationId, -body.quantity);

          if (body.targetLocationId) {
            await adjustBalance(client, warehouseId, sku.id, body.targetLocationId, body.quantity);
          }
          break;
        }

        case "count": {
          if (!body.sourceLocationId || typeof body.countedQuantity !== "number") {
            throw badRequest("Для инвентаризации нужны sourceLocationId и countedQuantity");
          }

          const { previousQuantity, nextQuantity } = await setBalance(
            client,
            warehouseId,
            sku.id,
            body.sourceLocationId,
            body.countedQuantity
          );

          movementQuantity = body.countedQuantity;
          metadata.previousQuantity = previousQuantity;
          metadata.delta = nextQuantity - previousQuantity;
          break;
        }
      }

      let taskState: { id: string; status: string; completedQuantity: number; plannedQuantity: number } | null =
        null;

      if (body.taskId) {
        const taskResult = await client.query<{
          id: string;
          type: OperationType;
          completed_quantity: number;
          planned_quantity: number;
          assigned_to: string | null;
        }>(
          `
            SELECT id, type, completed_quantity, planned_quantity, assigned_to
            FROM tasks
            WHERE id = $1 AND warehouse_id = $2
            FOR UPDATE
          `,
          [body.taskId, warehouseId]
        );

        const task = taskResult.rows[0];

        if (!task) {
          throw notFound("Задание не найдено");
        }

        if (req.user!.role === "worker" && task.assigned_to && task.assigned_to !== req.user!.userId) {
          throw forbidden("Нельзя выполнять чужое задание.");
        }

        if (task.type !== body.type) {
          throw badRequest("Тип операции не совпадает с типом задания");
        }

        const nextCompletedQuantity =
          body.type === "count"
            ? task.planned_quantity
            : Math.min(task.planned_quantity, task.completed_quantity + (body.quantity ?? 0));
        const nextStatus = nextCompletedQuantity >= task.planned_quantity ? "completed" : "in_progress";

        await client.query(
          `
            UPDATE tasks
            SET completed_quantity = $3,
                status = $4,
                assigned_to = COALESCE(assigned_to, $5),
                updated_at = NOW()
            WHERE id = $1 AND warehouse_id = $2
          `,
          [task.id, warehouseId, nextCompletedQuantity, nextStatus, req.user!.role === "worker" ? req.user!.userId : null]
        );

        taskState = {
          id: task.id,
          status: nextStatus,
          completedQuantity: nextCompletedQuantity,
          plannedQuantity: task.planned_quantity
        };

        await recordAudit(client, warehouseId, req.user!.userId, "task", task.id, "progressed", {
          operationType: body.type,
          completedQuantity: nextCompletedQuantity,
          plannedQuantity: task.planned_quantity,
          status: nextStatus
        });
      }

      const movement = await client.query<{ id: string; created_at: string }>(
        `
          INSERT INTO movements (
            warehouse_id, type, sku_id, quantity, source_location_id, target_location_id,
            performed_by, task_id, note, metadata, idempotency_key
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11)
          RETURNING id, created_at
        `,
        [
          warehouseId,
          body.type,
          sku.id,
          movementQuantity,
          body.sourceLocationId ?? null,
          body.targetLocationId ?? null,
          req.user!.userId,
          body.taskId ?? null,
          body.note,
          JSON.stringify(metadata),
          body.clientOperationId ?? null
        ]
      );

      await recordAudit(client, warehouseId, req.user!.userId, "movement", movement.rows[0].id, "created", {
        type: body.type,
        skuId: sku.id,
        quantity: movementQuantity,
        sourceLocationId: body.sourceLocationId ?? null,
        targetLocationId: body.targetLocationId ?? null,
        taskId: body.taskId ?? null,
        metadata
      });

      return {
        movementId: movement.rows[0].id,
        createdAt: movement.rows[0].created_at,
        taskState
      };
    });

    return res.status(201).json({
      ok: true,
      ...response,
      sku: {
        id: sku.id,
        skuCode: sku.sku_code,
        barcode: sku.barcode,
        name: sku.name
      }
    });
  } catch (error) {
    return next(error);
  }
});
