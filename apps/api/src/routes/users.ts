import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireRole, roleSchema } from "../auth";
import { query, withTransaction } from "../db";
import { recordAudit } from "../services/inventory";
import { badRequest, forbidden } from "../utils";

export const usersRouter = Router();

const userSchema = z.object({
  fullName: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(6),
  role: roleSchema
});

usersRouter.get("/", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await query<{
      id: string;
      full_name: string;
      email: string;
      role: "owner" | "admin" | "worker";
      status: "active" | "inactive";
      created_at: string;
    }>(
      `
        SELECT id, full_name, email, role, status, created_at
        FROM users
        WHERE warehouse_id = $1
        ORDER BY created_at ASC
      `,
      [req.user!.warehouseId]
    );

    return res.json(
      result.rows.map((row: {
        id: string;
        full_name: string;
        email: string;
        role: "owner" | "admin" | "worker";
        status: "active" | "inactive";
        created_at: string;
      }) => ({
        id: row.id,
        fullName: row.full_name,
        email: row.email,
        role: row.role,
        status: row.status,
        createdAt: row.created_at
      }))
    );
  } catch (error) {
    return next(error);
  }
});

usersRouter.post("/", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = userSchema.parse(req.body);

    if (body.role === "owner") {
      throw badRequest("Создание владельца через интерфейс недоступно.");
    }

    if (req.user!.role === "admin" && body.role !== "worker") {
      throw forbidden("Администратор может добавлять только кладовщиков.");
    }

    const passwordHash = await bcrypt.hash(body.password, 10);

    const result = await withTransaction(async (client) => {
      const inserted = await client.query<{ id: string }>(
        `
          INSERT INTO users (warehouse_id, full_name, email, password_hash, role)
          VALUES ($1, $2, $3, $4, $5)
          RETURNING id
        `,
        [req.user!.warehouseId, body.fullName, body.email, passwordHash, body.role]
      );

      await recordAudit(
        client,
        req.user!.warehouseId,
        req.user!.userId,
        "user",
        inserted.rows[0].id,
        "created",
        {
          fullName: body.fullName,
          email: body.email,
          role: body.role
        }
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
