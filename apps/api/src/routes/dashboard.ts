import { Router } from "express";
import { AuthenticatedRequest, requireRole } from "../auth";
import { getDashboardData } from "../services/dashboard";

export const dashboardRouter = Router();

dashboardRouter.get("/", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    return res.json(await getDashboardData(req.user!.warehouseId));
  } catch (error) {
    return next(error);
  }
});
