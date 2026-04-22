import { Router } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireRole } from "../auth";
import { withTransaction } from "../db";
import { recordAudit } from "../services/inventory";
import { createTask, listTasks, taskMetadataSchema, transitionTaskStatus } from "../services/tasks";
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
  assignedTo: z.string().uuid().nullable().optional(),
  documentNumber: z.string().trim().min(2).max(80).nullable().optional(),
  documentDate: z.string().trim().min(4).max(32).nullable().optional(),
  counterparty: z.string().trim().min(2).max(120).nullable().optional(),
  sourceLabel: z.string().trim().min(2).max(120).nullable().optional()
});

tasksRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const status = String(req.query.status ?? "").trim();
    const type = String(req.query.type ?? "").trim();
    const rows = await listTasks(req.user!.warehouseId, req.user, {
      status: status || undefined,
      type: type || undefined
    });

    return res.json(rows);
  } catch (error) {
    return next(error);
  }
});

tasksRouter.post("/", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = taskSchema.parse(req.body);
    const metadata = taskMetadataSchema.parse({
      receiptMode:
        body.type === "receive" ? (body.documentNumber ? "document" : "ad_hoc") : undefined,
      documentNumber: body.documentNumber ?? undefined,
      documentDate: body.documentDate ?? undefined,
      counterparty: body.counterparty ?? undefined,
      sourceLabel: body.sourceLabel ?? undefined
    });

    const result = await withTransaction(async (client) => {
      const inserted = await createTask(client, req.user!.warehouseId, req.user!.userId, {
        ...body,
        metadata
      });

      await recordAudit(
        client,
        req.user!.warehouseId,
        req.user!.userId,
        "task",
        inserted.id,
        "created",
        {
          ...body,
          metadata
        }
      );

      return inserted;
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
    const taskId = String(req.params.id);

    await withTransaction(async (client) => {
      const task = await transitionTaskStatus(client, req.user!.warehouseId, req.user!, taskId, body.status);

      await recordAudit(
        client,
        req.user!.warehouseId,
        req.user!.userId,
        "task",
        task.id,
        "status_changed",
        {
          status: task.status,
          completedQuantity: task.completedQuantity,
          plannedQuantity: task.plannedQuantity
        }
      );
    });

    return res.json({
      ok: true
    });
  } catch (error) {
    return next(error);
  }
});
