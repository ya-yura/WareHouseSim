import { Router } from "express";
import { AuthenticatedRequest, requireRole } from "../auth";
import { withTransaction } from "../db";
import { recordAudit } from "../services/inventory";
import { getWarehouseSettings, updateWarehouseSettings, warehouseUpdateSchema } from "../services/master-data";

export const warehouseRouter = Router();

warehouseRouter.get("/", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    return res.json(await getWarehouseSettings(req.user!.warehouseId));
  } catch (error) {
    return next(error);
  }
});

warehouseRouter.patch("/", requireRole(["owner"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = warehouseUpdateSchema.parse(req.body);
    const result = await withTransaction(async (client) => {
      const updated = await updateWarehouseSettings(client, req.user!.warehouseId, body);

      await recordAudit(client, req.user!.warehouseId, req.user!.userId, "warehouse", updated.id, "updated", body);
      return updated;
    });

    return res.json(result);
  } catch (error) {
    return next(error);
  }
});
