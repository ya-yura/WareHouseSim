import { Router } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireRole } from "../auth";
import { withTransaction } from "../db";
import { recordAnalyticsEventTx } from "../services/analytics";
import { inventorySessionTypeSchema } from "../types";
import {
  closeInventorySession,
  countInventoryLine,
  createInventorySession,
  getInventorySession,
  inventoryScopeKindSchema,
  listInventoryDiscrepancies,
  listInventorySessions,
  pauseInventorySession,
  resumeInventorySession,
  startInventorySession
} from "../services/inventory-sessions";

export const inventoryRouter = Router();

inventoryRouter.use(requireRole(["owner", "admin"]));

const createSessionSchema = z.object({
  title: z.string().trim().min(2).max(120).default("Инвентаризация"),
  note: z.string().trim().max(500).default(""),
  sessionType: inventorySessionTypeSchema,
  scopeKind: inventoryScopeKindSchema.default("all"),
  locationIds: z.array(z.string().uuid()).optional(),
  skuIds: z.array(z.string().uuid()).optional(),
  taskIds: z.array(z.string().uuid()).optional()
});

const countLineSchema = z.object({
  countedQuantity: z.coerce.number().int().min(0),
  note: z.string().trim().max(500).default("")
});

inventoryRouter.get("/sessions", async (req: AuthenticatedRequest, res, next) => {
  try {
    return res.json(await listInventorySessions(req.user!.warehouseId));
  } catch (error) {
    return next(error);
  }
});

inventoryRouter.get("/sessions/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    return res.json(await getInventorySession(req.user!.warehouseId, String(req.params.id)));
  } catch (error) {
    return next(error);
  }
});

inventoryRouter.post("/sessions", async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = createSessionSchema.parse(req.body);
    const id = await withTransaction(async (client) => {
      const createdId = await createInventorySession(client, req.user!, body);

      await recordAnalyticsEventTx(client, {
        tenantId: req.user!.tenantId,
        warehouseId: req.user!.warehouseId,
        actorUserId: req.user!.userId,
        actorRole: req.user!.role,
        category: "inventory",
        eventName: "inventory.session_created",
        source: "api",
        status: "draft",
        route: "/api/inventory/sessions",
        httpMethod: "POST",
        entityType: "inventory_session",
        entityId: createdId,
        requestId: req.requestId ?? null,
        traceId: req.traceId ?? null,
        metadata: {
          sessionType: body.sessionType,
          scopeKind: body.scopeKind
        }
      });

      return createdId;
    });

    return res.status(201).json({ id });
  } catch (error) {
    return next(error);
  }
});

inventoryRouter.post("/sessions/:id/start", async (req: AuthenticatedRequest, res, next) => {
  try {
    await withTransaction(async (client) => {
      const sessionId = String(req.params.id);
      await startInventorySession(client, req.user!, sessionId);
      await recordAnalyticsEventTx(client, {
        tenantId: req.user!.tenantId,
        warehouseId: req.user!.warehouseId,
        actorUserId: req.user!.userId,
        actorRole: req.user!.role,
        category: "inventory",
        eventName: "inventory.session_started",
        source: "api",
        status: "in_progress",
        route: `/api/inventory/sessions/${sessionId}/start`,
        httpMethod: "POST",
        entityType: "inventory_session",
        entityId: sessionId,
        requestId: req.requestId ?? null,
        traceId: req.traceId ?? null,
        metadata: {}
      });
    });
    return res.json({ ok: true });
  } catch (error) {
    return next(error);
  }
});

inventoryRouter.post("/sessions/:id/pause", async (req: AuthenticatedRequest, res, next) => {
  try {
    await withTransaction(async (client) => {
      const sessionId = String(req.params.id);
      await pauseInventorySession(client, req.user!, sessionId);
      await recordAnalyticsEventTx(client, {
        tenantId: req.user!.tenantId,
        warehouseId: req.user!.warehouseId,
        actorUserId: req.user!.userId,
        actorRole: req.user!.role,
        category: "inventory",
        eventName: "inventory.session_paused",
        source: "api",
        status: "paused",
        route: `/api/inventory/sessions/${sessionId}/pause`,
        httpMethod: "POST",
        entityType: "inventory_session",
        entityId: sessionId,
        requestId: req.requestId ?? null,
        traceId: req.traceId ?? null,
        metadata: {}
      });
    });
    return res.json({ ok: true });
  } catch (error) {
    return next(error);
  }
});

inventoryRouter.post("/sessions/:id/resume", async (req: AuthenticatedRequest, res, next) => {
  try {
    await withTransaction(async (client) => {
      const sessionId = String(req.params.id);
      await resumeInventorySession(client, req.user!, sessionId);
      await recordAnalyticsEventTx(client, {
        tenantId: req.user!.tenantId,
        warehouseId: req.user!.warehouseId,
        actorUserId: req.user!.userId,
        actorRole: req.user!.role,
        category: "inventory",
        eventName: "inventory.session_resumed",
        source: "api",
        status: "in_progress",
        route: `/api/inventory/sessions/${sessionId}/resume`,
        httpMethod: "POST",
        entityType: "inventory_session",
        entityId: sessionId,
        requestId: req.requestId ?? null,
        traceId: req.traceId ?? null,
        metadata: {}
      });
    });
    return res.json({ ok: true });
  } catch (error) {
    return next(error);
  }
});

inventoryRouter.post("/sessions/:id/close", async (req: AuthenticatedRequest, res, next) => {
  try {
    await withTransaction(async (client) => {
      const sessionId = String(req.params.id);
      await closeInventorySession(client, req.user!, sessionId);
      await recordAnalyticsEventTx(client, {
        tenantId: req.user!.tenantId,
        warehouseId: req.user!.warehouseId,
        actorUserId: req.user!.userId,
        actorRole: req.user!.role,
        category: "inventory",
        eventName: "inventory.session_closed",
        source: "api",
        status: "completed",
        route: `/api/inventory/sessions/${sessionId}/close`,
        httpMethod: "POST",
        entityType: "inventory_session",
        entityId: sessionId,
        requestId: req.requestId ?? null,
        traceId: req.traceId ?? null,
        metadata: {}
      });
    });
    return res.json({ ok: true });
  } catch (error) {
    return next(error);
  }
});

inventoryRouter.post("/sessions/:id/lines/:lineId/count", async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = countLineSchema.parse(req.body);
    await withTransaction(async (client) => {
      const sessionId = String(req.params.id);
      const lineId = String(req.params.lineId);
      await countInventoryLine(client, req.user!, sessionId, lineId, body);
      await recordAnalyticsEventTx(client, {
        tenantId: req.user!.tenantId,
        warehouseId: req.user!.warehouseId,
        actorUserId: req.user!.userId,
        actorRole: req.user!.role,
        category: "inventory",
        eventName: "inventory.line_counted",
        source: "api",
        status: "counted",
        route: `/api/inventory/sessions/${sessionId}/lines/${lineId}/count`,
        httpMethod: "POST",
        entityType: "inventory_count_line",
        entityId: lineId,
        value: body.countedQuantity,
        requestId: req.requestId ?? null,
        traceId: req.traceId ?? null,
        metadata: {
          sessionId
        }
      });
    });
    return res.json({ ok: true });
  } catch (error) {
    return next(error);
  }
});

inventoryRouter.get("/discrepancies", async (req: AuthenticatedRequest, res, next) => {
  try {
    return res.json(await listInventoryDiscrepancies(req.user!.warehouseId));
  } catch (error) {
    return next(error);
  }
});
