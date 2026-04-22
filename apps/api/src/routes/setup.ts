import { Router } from "express";
import { AuthenticatedRequest, requireRole } from "../auth";
import { withTransaction } from "../db";
import { notFound } from "../utils";
import { buildAuthEnvelope, getAuthProfileById } from "../services/auth";
import { beginSetupIfNeeded, completeTenantSetup, getSetupState, setupCompletionSchema } from "../services/setup";

export const setupRouter = Router();

setupRouter.get("/state", async (req: AuthenticatedRequest, res, next) => {
  try {
    if (req.user!.role === "owner") {
      await withTransaction(async (client) => {
        await beginSetupIfNeeded(client, req.user!.tenantId);
      });
    }

    const state = await getSetupState(req.user!.tenantId);
    return res.json(state);
  } catch (error) {
    return next(error);
  }
});

setupRouter.post("/complete", requireRole(["owner"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = setupCompletionSchema.parse(req.body);

    await withTransaction(async (client) =>
      completeTenantSetup(client, {
        tenantId: req.user!.tenantId,
        warehouseId: req.user!.warehouseId,
        ownerUserId: req.user!.userId,
        data: body
      })
    );

    const user = await getAuthProfileById(req.user!.userId);

    if (!user) {
      throw notFound("Пользователь не найден");
    }

    return res.json(await buildAuthEnvelope(user));
  } catch (error) {
    return next(error);
  }
});
