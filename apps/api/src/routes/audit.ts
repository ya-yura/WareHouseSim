import { Router } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireRole } from "../auth";
import { exportAuditEventsCsv, listAuditEvents } from "../services/audit";

export const auditRouter = Router();

const auditQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).optional(),
  dateFrom: z.string().trim().min(4).optional(),
  dateTo: z.string().trim().min(4).optional(),
  actorUserId: z.string().uuid().optional(),
  action: z.string().trim().min(2).max(120).optional(),
  skuQuery: z.string().trim().min(2).max(120).optional(),
  documentNumber: z.string().trim().min(2).max(120).optional()
});

auditRouter.get("/export", requireRole(["owner"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const filters = auditQuerySchema.parse(req.query);
    const csv = await exportAuditEventsCsv(req.user!.warehouseId, filters);

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="audit-events.csv"`);
    return res.send(csv);
  } catch (error) {
    return next(error);
  }
});

auditRouter.get("/", requireRole(["owner"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const filters = auditQuerySchema.parse(req.query);
    return res.json(await listAuditEvents(req.user!.warehouseId, filters));
  } catch (error) {
    return next(error);
  }
});
