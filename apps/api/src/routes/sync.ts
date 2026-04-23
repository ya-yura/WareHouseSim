import { Router } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireRole } from "../auth";
import { recordAnalyticsEvent } from "../services/analytics";
import { listSyncBatches, processSyncBatch, syncBatchSchema } from "../services/sync";

export const syncRouter = Router();

syncRouter.post("/batches", async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = syncBatchSchema.parse(req.body);
    const result = await processSyncBatch(req.user!, body);

    await recordAnalyticsEvent({
      tenantId: req.user!.tenantId,
      warehouseId: req.user!.warehouseId,
      actorUserId: req.user!.userId,
      actorRole: req.user!.role,
      category: "sync",
      eventName: "sync.batch_processed",
      source: body.device.platform === "android" ? "mobile" : "web",
      status: result.status,
      route: "/api/sync/batches",
      httpMethod: "POST",
      syncStatus: result.status,
      entityType: "sync_batch",
      entityId: body.batchId,
      value: body.events.length,
      requestId: req.requestId ?? null,
      traceId: req.traceId ?? null,
      metadata: {
        deviceId: body.device.id,
        appVersion: body.device.appVersion,
        summary: result.summary
      }
    });

    return res.status(result.status === "failed" ? 202 : 201).json(result);
  } catch (error) {
    return next(error);
  }
});

syncRouter.get("/batches", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const limit = z.coerce.number().int().min(1).max(50).optional().parse(req.query.limit);
    const status = z.enum(["received", "processing", "processed", "failed"]).optional().parse(req.query.status);
    return res.json(await listSyncBatches(req.user!.warehouseId, req.user!, { limit, status }));
  } catch (error) {
    return next(error);
  }
});
