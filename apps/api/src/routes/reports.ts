import crypto from "node:crypto";
import { Router } from "express";
import { AuthenticatedRequest, requireRole } from "../auth";
import { withTransaction } from "../db";
import { recordAnalyticsEventTx } from "../services/analytics";
import { recordAudit } from "../services/inventory";
import { exportReportCsv, getReportsOverview } from "../services/reports";

export const reportsRouter = Router();

reportsRouter.get("/overview", requireRole(["owner"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    return res.json(await getReportsOverview(req.user!.warehouseId));
  } catch (error) {
    return next(error);
  }
});

reportsRouter.get(
  "/:kind/export",
  requireRole(["owner"]),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const kind = String(req.params.kind);
      if (!["discrepancies", "pending_tasks", "negative_balances"].includes(kind)) {
        return res.status(404).json({ error: "Отчет не найден" });
      }

      const csv = await exportReportCsv(
        req.user!.warehouseId,
        kind as "discrepancies" | "pending_tasks" | "negative_balances"
      );

      await withTransaction((client) =>
        Promise.all([
          recordAudit(client, req.user!.warehouseId, req.user!.userId, "report", crypto.randomUUID(), "exported", {
            kind,
            format: "csv"
          }),
          recordAnalyticsEventTx(client, {
            tenantId: req.user!.tenantId,
            warehouseId: req.user!.warehouseId,
            actorUserId: req.user!.userId,
            actorRole: req.user!.role,
            category: "report",
            eventName: "report.exported",
            source: "api",
            status: "completed",
            route: `/api/reports/${kind}/export`,
            httpMethod: "GET",
            entityType: "report",
            requestId: req.requestId ?? null,
            traceId: req.traceId ?? null,
            metadata: {
              kind,
              format: "csv"
            }
          })
        ]).then(() => undefined)
      );

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${kind}-report.csv"`);
      return res.send(csv);
    } catch (error) {
      return next(error);
    }
  }
);
