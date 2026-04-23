import { Router } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireRole } from "../auth";
import { withTransaction } from "../db";
import { getArtifactContent, listArtifacts } from "../services/artifacts";
import { recordAudit } from "../services/inventory";

export const artifactsRouter = Router();

artifactsRouter.get("/", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const kind = z.enum(["label_pdf"]).optional().parse(req.query.kind);
    const limit = z.coerce.number().int().min(1).max(100).optional().parse(req.query.limit);

    return res.json(await listArtifacts(req.user!.warehouseId, { kind, limit }));
  } catch (error) {
    return next(error);
  }
});

artifactsRouter.get("/:id/download", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const artifactId = String(req.params.id);
    const artifact = await withTransaction((client) =>
      getArtifactContent(client, req.user!.warehouseId, artifactId)
    );

    await withTransaction((client) =>
      recordAudit(client, req.user!.warehouseId, req.user!.userId, "artifact", artifactId, "downloaded", {
        kind: artifact.metadata.kind,
        title: artifact.metadata.title,
        filename: artifact.metadata.filename
      })
    );

    res.setHeader("Content-Type", artifact.metadata.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${artifact.metadata.filename}"`);
    return res.send(artifact.content);
  } catch (error) {
    return next(error);
  }
});
