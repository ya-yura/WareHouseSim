import { Router } from "express";
import { AuthenticatedRequest, requireRole } from "../auth";
import { query } from "../db";

export const auditRouter = Router();

auditRouter.get("/", requireRole(["owner"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const limit = Number(req.query.limit ?? 50);
    const result = await query<{
      id: string;
      entity_type: string;
      entity_id: string;
      action: string;
      details: Record<string, unknown>;
      created_at: string;
      actor_name: string | null;
    }>(
      `
        SELECT a.id,
               a.entity_type,
               a.entity_id,
               a.action,
               a.details,
               a.created_at,
               u.full_name AS actor_name
        FROM audit_events a
        LEFT JOIN users u ON u.id = a.actor_user_id
        WHERE a.warehouse_id = $1
        ORDER BY a.created_at DESC
        LIMIT $2
      `,
      [req.user!.warehouseId, limit]
    );

    return res.json(
      result.rows.map((row: {
        id: string;
        entity_type: string;
        entity_id: string;
        action: string;
        details: Record<string, unknown>;
        created_at: string;
        actor_name: string | null;
      }) => ({
        id: row.id,
        entityType: row.entity_type,
        entityId: row.entity_id,
        action: row.action,
        details: row.details,
        createdAt: row.created_at,
        actorName: row.actor_name
      }))
    );
  } catch (error) {
    return next(error);
  }
});
