import { Router } from "express";
import { AuthenticatedRequest } from "../auth";
import { withTransaction } from "../db";
import { recordAnalyticsEventTx } from "../services/analytics";
import { executeOperation, operationSchema } from "../services/operations";

export const operationsRouter = Router();

operationsRouter.post("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = operationSchema.parse(req.body);
    const response = await withTransaction(async (client) => {
      const result = await executeOperation(client, req.user!, body);

      await recordAnalyticsEventTx(client, {
        tenantId: req.user!.tenantId,
        warehouseId: req.user!.warehouseId,
        actorUserId: req.user!.userId,
        actorRole: req.user!.role,
        category: "operation",
        eventName: "operation.executed",
        source: "api",
        status: result.replayed ? "replayed" : "completed",
        route: "/api/operations",
        httpMethod: "POST",
        operationType: body.type,
        taskType: body.type,
        entityType: "movement",
        entityId: result.movementId,
        skuId: result.sku?.id ?? null,
        value: body.quantity ?? body.countedQuantity ?? 0,
        requestId: req.requestId ?? null,
        traceId: req.traceId ?? null,
        metadata: {
          taskId: body.taskId ?? null,
          replayed: result.replayed,
          taskState: result.taskState
        }
      });

      return result;
    });

    return res.status(response.replayed ? 200 : 201).json({
      ok: true,
      ...response,
      sku: response.sku
    });
  } catch (error) {
    return next(error);
  }
});
