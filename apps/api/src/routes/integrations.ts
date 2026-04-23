import { Router } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireRole } from "../auth";
import { query } from "../db";
import { recordAnalyticsEvent } from "../services/analytics";
import {
  exportOnecFacts,
  getOnecEndpoint,
  importOnecCatalog,
  importOnecDocuments,
  listIntegrationJobs,
  onecCatalogImportSchema,
  onecDocumentsImportSchema,
  onecEndpointUpdateSchema,
  onecFactsExportSchema,
  retryIntegrationJob,
  updateOnecEndpoint
} from "../services/onec";

export const integrationsRouter = Router();

integrationsRouter.get("/onec/endpoint", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    return res.json(await getOnecEndpoint(req.user!));
  } catch (error) {
    return next(error);
  }
});

integrationsRouter.patch("/onec/endpoint", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = onecEndpointUpdateSchema.parse(req.body);
    const endpoint = await updateOnecEndpoint(req.user!, body);

    await recordAnalyticsEvent({
      tenantId: req.user!.tenantId,
      warehouseId: req.user!.warehouseId,
      actorUserId: req.user!.userId,
      actorRole: req.user!.role,
      category: "integration",
      eventName: "integration.endpoint_updated",
      source: "api",
      status: endpoint.status,
      route: "/api/integrations/onec/endpoint",
      httpMethod: "PATCH",
      integrationStatus: endpoint.status,
      entityType: "integration_endpoint",
      entityId: endpoint.id,
      requestId: req.requestId ?? null,
      traceId: req.traceId ?? null,
      metadata: {
        transport: endpoint.settings.transport
      }
    });

    return res.json(endpoint);
  } catch (error) {
    return next(error);
  }
});

integrationsRouter.post("/onec/catalog", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = onecCatalogImportSchema.parse(req.body);
    const job = await importOnecCatalog(req.user!, body);

    await recordAnalyticsEvent({
      tenantId: req.user!.tenantId,
      warehouseId: req.user!.warehouseId,
      actorUserId: req.user!.userId,
      actorRole: req.user!.role,
      category: "integration",
      eventName: "integration.job_catalog_import",
      source: "api",
      status: job.deadLetter ? "dead_letter" : job.status,
      route: "/api/integrations/onec/catalog",
      httpMethod: "POST",
      integrationStatus: job.deadLetter ? "dead_letter" : job.status,
      entityType: "integration_job",
      entityId: job.id,
      value: body.items.length,
      requestId: req.requestId ?? null,
      traceId: req.traceId ?? null,
      metadata: {
        direction: job.direction,
        entityType: job.entityType,
        itemsCount: body.items.length
      }
    });

    return res.status(201).json(job);
  } catch (error) {
    return next(error);
  }
});

integrationsRouter.post("/onec/documents", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = onecDocumentsImportSchema.parse(req.body);
    const job = await importOnecDocuments(req.user!, body);

    await recordAnalyticsEvent({
      tenantId: req.user!.tenantId,
      warehouseId: req.user!.warehouseId,
      actorUserId: req.user!.userId,
      actorRole: req.user!.role,
      category: "integration",
      eventName: "integration.job_documents_import",
      source: "api",
      status: job.deadLetter ? "dead_letter" : job.status,
      route: "/api/integrations/onec/documents",
      httpMethod: "POST",
      integrationStatus: job.deadLetter ? "dead_letter" : job.status,
      entityType: "integration_job",
      entityId: job.id,
      value: body.items.length,
      requestId: req.requestId ?? null,
      traceId: req.traceId ?? null,
      metadata: {
        direction: job.direction,
        entityType: job.entityType,
        itemsCount: body.items.length
      }
    });

    return res.status(201).json(job);
  } catch (error) {
    return next(error);
  }
});

integrationsRouter.post("/onec/facts/export", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = onecFactsExportSchema.parse(req.body);
    const job = await exportOnecFacts(req.user!, body);

    await recordAnalyticsEvent({
      tenantId: req.user!.tenantId,
      warehouseId: req.user!.warehouseId,
      actorUserId: req.user!.userId,
      actorRole: req.user!.role,
      category: "integration",
      eventName: "integration.job_facts_export",
      source: "api",
      status: job.deadLetter ? "dead_letter" : job.status,
      route: "/api/integrations/onec/facts/export",
      httpMethod: "POST",
      integrationStatus: job.deadLetter ? "dead_letter" : job.status,
      entityType: "integration_job",
      entityId: job.id,
      value: body.limit ?? 0,
      requestId: req.requestId ?? null,
      traceId: req.traceId ?? null,
      metadata: {
        direction: job.direction,
        entityType: job.entityType,
        includeInventoryAdjustments: body.includeInventoryAdjustments ?? true
      }
    });

    return res.status(201).json(job);
  } catch (error) {
    return next(error);
  }
});

integrationsRouter.get("/jobs", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const limit = z.coerce.number().int().min(1).max(100).optional().parse(req.query.limit);
    const status = z
      .enum(["pending", "processing", "completed", "failed", "manual_retry"])
      .optional()
      .parse(req.query.status);

    return res.json(await listIntegrationJobs(req.user!, { limit, status }));
  } catch (error) {
    return next(error);
  }
});

integrationsRouter.post("/jobs/:id/retry", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const job = await retryIntegrationJob(req.user!, String(req.params.id));

    await recordAnalyticsEvent({
      tenantId: req.user!.tenantId,
      warehouseId: req.user!.warehouseId,
      actorUserId: req.user!.userId,
      actorRole: req.user!.role,
      category: "integration",
      eventName: "integration.job_retried",
      source: "api",
      status: job.deadLetter ? "dead_letter" : job.status,
      route: `/api/integrations/jobs/${String(req.params.id)}/retry`,
      httpMethod: "POST",
      integrationStatus: job.deadLetter ? "dead_letter" : job.status,
      entityType: "integration_job",
      entityId: job.id,
      requestId: req.requestId ?? null,
      traceId: req.traceId ?? null,
      metadata: {
        direction: job.direction,
        entityType: job.entityType,
        attempts: job.attempts
      }
    });

    return res.json(job);
  } catch (error) {
    return next(error);
  }
});

integrationsRouter.get("/onec/stock", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await query<{
      sku_code: string;
      barcode: string;
      name: string;
      location_code: string;
      quantity: number;
      updated_at: string;
    }>(
      `
        SELECT s.sku_code,
               s.barcode,
               s.name,
               l.code AS location_code,
               sb.quantity,
               sb.updated_at
        FROM stock_balances sb
        INNER JOIN skus s ON s.id = sb.sku_id
        INNER JOIN locations l ON l.id = sb.location_id
        WHERE sb.warehouse_id = $1
        ORDER BY s.sku_code ASC, l.code ASC
      `,
      [req.user!.warehouseId]
    );

    return res.json({
      items: result.rows.map((row) => ({
        skuCode: row.sku_code,
        barcode: row.barcode,
        name: row.name,
        locationCode: row.location_code,
        quantity: row.quantity,
        updatedAt: row.updated_at
      }))
    });
  } catch (error) {
    return next(error);
  }
});

integrationsRouter.get("/onec/movements", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await query<{
      id: string;
      type: string;
      quantity: number;
      note: string;
      created_at: string;
      sku_code: string;
      barcode: string;
      source_code: string | null;
      target_code: string | null;
    }>(
      `
        SELECT m.id,
               m.type,
               m.quantity,
               m.note,
               m.created_at,
               s.sku_code,
               s.barcode,
               source.code AS source_code,
               target.code AS target_code
        FROM movements m
        INNER JOIN skus s ON s.id = m.sku_id
        LEFT JOIN locations source ON source.id = m.source_location_id
        LEFT JOIN locations target ON target.id = m.target_location_id
        WHERE m.warehouse_id = $1
        ORDER BY m.created_at DESC
        LIMIT 500
      `,
      [req.user!.warehouseId]
    );

    return res.json({
      items: result.rows.map((row) => ({
        id: row.id,
        type: row.type,
        skuCode: row.sku_code,
        barcode: row.barcode,
        quantity: row.quantity,
        sourceLocationCode: row.source_code,
        targetLocationCode: row.target_code,
        note: row.note,
        createdAt: row.created_at
      }))
    });
  } catch (error) {
    return next(error);
  }
});
