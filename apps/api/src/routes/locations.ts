import { Router } from "express";
import { AuthenticatedRequest, requireRole } from "../auth";
import { withTransaction } from "../db";
import { recordAudit } from "../services/inventory";
import {
  bulkGenerateLocations,
  bulkLocationSchema,
  createLocation,
  listLocations,
  locationInputSchema,
  locationUpdateSchema,
  updateLocation
} from "../services/master-data";

export const locationsRouter = Router();

locationsRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    return res.json(await listLocations(req.user!.warehouseId));
  } catch (error) {
    return next(error);
  }
});

locationsRouter.post("/", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = locationInputSchema.parse(req.body);
    const result = await withTransaction(async (client) => {
      const inserted = await createLocation(client, req.user!.warehouseId, body);

      await recordAudit(client, req.user!.warehouseId, req.user!.userId, "location", inserted.id, "created", body);
      return inserted;
    });

    return res.status(201).json(result);
  } catch (error) {
    return next(error);
  }
});

locationsRouter.patch("/:id", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = locationUpdateSchema.parse(req.body);
    const result = await withTransaction(async (client) => {
      const updated = await updateLocation(client, req.user!.warehouseId, String(req.params.id), body);

      await recordAudit(client, req.user!.warehouseId, req.user!.userId, "location", updated.id, "updated", body);
      return updated;
    });

    return res.json(result);
  } catch (error) {
    return next(error);
  }
});

locationsRouter.post(
  "/bulk-generate",
  requireRole(["owner", "admin"]),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const body = bulkLocationSchema.parse(req.body);
      const result = await withTransaction(async (client) => {
        const generated = await bulkGenerateLocations(client, req.user!.warehouseId, body);

        for (const row of generated.rows.filter((item) => item.status === "created")) {
          await recordAudit(
            client,
            req.user!.warehouseId,
            req.user!.userId,
            "location",
            row.id!,
            "bulk_created",
            {
              code: row.code,
              name: row.name,
              zone: body.zone,
              kind: body.kind
            }
          );
        }

        return generated;
      });

      return res.json(result);
    } catch (error) {
      return next(error);
    }
  }
);
