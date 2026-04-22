import { Router } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireRole } from "../auth";
import { withTransaction, query } from "../db";
import { recordAudit } from "../services/inventory";
import { locationKindSchema } from "../types";

export const locationsRouter = Router();

const locationSchema = z.object({
  code: z.string().min(2),
  name: z.string().min(2),
  kind: locationKindSchema
});

locationsRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await query<{
      id: string;
      code: string;
      name: string;
      kind: z.infer<typeof locationKindSchema>;
      created_at: string;
    }>(
      `
        SELECT id, code, name, kind, created_at
        FROM locations
        WHERE warehouse_id = $1
        ORDER BY code ASC
      `,
      [req.user!.warehouseId]
    );

    return res.json(
      result.rows.map((row: {
        id: string;
        code: string;
        name: string;
        kind: z.infer<typeof locationKindSchema>;
        created_at: string;
      }) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        kind: row.kind,
        createdAt: row.created_at
      }))
    );
  } catch (error) {
    return next(error);
  }
});

locationsRouter.post("/", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = locationSchema.parse(req.body);
    const result = await withTransaction(async (client) => {
      const inserted = await client.query<{ id: string }>(
        `
          INSERT INTO locations (warehouse_id, code, name, kind)
          VALUES ($1, $2, $3, $4)
          RETURNING id
        `,
        [req.user!.warehouseId, body.code, body.name, body.kind]
      );

      await recordAudit(
        client,
        req.user!.warehouseId,
        req.user!.userId,
        "location",
        inserted.rows[0].id,
        "created",
        body
      );

      return inserted.rows[0];
    });

    return res.status(201).json({
      id: result.id
    });
  } catch (error) {
    return next(error);
  }
});
