import { Router } from "express";
import { AuthenticatedRequest, requireRole } from "../auth";
import { withTransaction } from "../db";
import { getArtifactMetadata } from "../services/artifacts";
import { recordAnalyticsEventTx } from "../services/analytics";
import { generateLabelArtifact, labelRequestSchema } from "../services/labels";

export const labelsRouter = Router();

labelsRouter.post("/", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = labelRequestSchema.parse(req.body);
    const artifactId = await withTransaction(async (client) => {
      const createdArtifactId = await generateLabelArtifact(client, {
        warehouseId: req.user!.warehouseId,
        actorUserId: req.user!.userId,
        format: body.format,
        skuIds: body.skuIds,
        copies: body.copies,
        title: body.title
      });

      await recordAnalyticsEventTx(client, {
        tenantId: req.user!.tenantId,
        warehouseId: req.user!.warehouseId,
        actorUserId: req.user!.userId,
        actorRole: req.user!.role,
        category: "report",
        eventName: "labels.generated",
        source: "api",
        status: "ready",
        route: "/api/labels",
        httpMethod: "POST",
        entityType: "artifact",
        entityId: createdArtifactId,
        value: body.copies * body.skuIds.length,
        requestId: req.requestId ?? null,
        traceId: req.traceId ?? null,
        metadata: {
          format: body.format,
          copies: body.copies,
          skuCount: body.skuIds.length
        }
      });

      return createdArtifactId;
    });

    return res.status(201).json(await getArtifactMetadata(req.user!.warehouseId, artifactId));
  } catch (error) {
    return next(error);
  }
});
