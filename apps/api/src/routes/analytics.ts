import { Router } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireRole } from "../auth";
import {
  analyticsEventSchema,
  analyticsFiltersSchema,
  exportAnalyticsEventsCsv,
  getAnalyticsOverview,
  recordAnalyticsEvent
} from "../services/analytics";

export const analyticsRouter = Router();

const analyticsQuerySchema = analyticsFiltersSchema.extend({
  dateFrom: z.string().datetime().optional(),
  dateTo: z.string().datetime().optional()
});

analyticsRouter.get("/", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const filters = analyticsQuerySchema.parse(req.query);
    return res.json(await getAnalyticsOverview(req.user!.warehouseId, filters));
  } catch (error) {
    return next(error);
  }
});

analyticsRouter.get("/export", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const filters = analyticsQuerySchema.parse(req.query);
    const csv = await exportAnalyticsEventsCsv(req.user!.warehouseId, filters);

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="analytics-events.csv"');
    return res.send(csv);
  } catch (error) {
    return next(error);
  }
});

analyticsRouter.post("/events", async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = analyticsEventSchema
      .pick({
        category: true,
        eventName: true,
        status: true,
        route: true,
        pageKey: true,
        taskType: true,
        operationType: true,
        value: true,
        metadata: true
      })
      .extend({
        source: z.literal("web").default("web")
      })
      .parse(req.body);

    await recordAnalyticsEvent({
      tenantId: req.user!.tenantId,
      warehouseId: req.user!.warehouseId,
      actorUserId: req.user!.userId,
      actorRole: req.user!.role,
      ...body
    });

    return res.status(201).json({ ok: true });
  } catch (error) {
    return next(error);
  }
});
