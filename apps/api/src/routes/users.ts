import { Router } from "express";
import { AuthenticatedRequest, requireRole } from "../auth";
import { withTransaction } from "../db";
import { recordAudit } from "../services/inventory";
import { createUser, listUsers, updateUser, userCreateSchema, userUpdateSchema } from "../services/master-data";

export const usersRouter = Router();

usersRouter.get("/", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    return res.json(await listUsers(req.user!.warehouseId));
  } catch (error) {
    return next(error);
  }
});

usersRouter.post("/", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = userCreateSchema.parse(req.body);
    const result = await withTransaction(async (client) => {
      const inserted = await createUser(client, req.user!, body);

      await recordAudit(client, req.user!.warehouseId, req.user!.userId, "user", inserted.id, "created", {
        fullName: inserted.fullName,
        email: inserted.email,
        role: inserted.role,
        phone: inserted.phone
      });

      return inserted;
    });

    return res.status(201).json(result);
  } catch (error) {
    return next(error);
  }
});

usersRouter.patch("/:id", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = userUpdateSchema.parse(req.body);
    const result = await withTransaction(async (client) => {
      const updated = await updateUser(client, req.user!, String(req.params.id), body);

      await recordAudit(client, req.user!.warehouseId, req.user!.userId, "user", updated.id, "updated", {
        fullName: updated.fullName,
        email: updated.email,
        role: updated.role,
        status: updated.status,
        phone: updated.phone,
        passwordReset: Boolean(body.password)
      });

      return updated;
    });

    return res.json(result);
  } catch (error) {
    return next(error);
  }
});
