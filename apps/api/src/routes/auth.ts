import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireAuth, signToken } from "../auth";
import { query } from "../db";
import { notFound } from "../utils";

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6)
});

authRouter.post("/login", async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const userResult = await query<{
      id: string;
      warehouse_id: string;
      full_name: string;
      email: string;
      password_hash: string;
      role: "owner" | "worker";
      warehouse_name: string;
    }>(
      `
        SELECT u.id,
               u.warehouse_id,
               u.full_name,
               u.email,
               u.password_hash,
               u.role,
               w.name AS warehouse_name
        FROM users u
        INNER JOIN warehouses w ON w.id = u.warehouse_id
        WHERE u.email = $1 AND u.status = 'active'
      `,
      [body.email]
    );

    const user = userResult.rows[0];

    if (!user) {
      return res.status(400).json({
        error: "Неверный логин или пароль"
      });
    }

    const passwordMatches = await bcrypt.compare(body.password, user.password_hash);

    if (!passwordMatches) {
      return res.status(400).json({
        error: "Неверный логин или пароль"
      });
    }

    const token = signToken({
      userId: user.id,
      warehouseId: user.warehouse_id,
      email: user.email,
      role: user.role
    });

    return res.json({
      token,
      user: {
        id: user.id,
        warehouseId: user.warehouse_id,
        warehouseName: user.warehouse_name,
        fullName: user.full_name,
        email: user.email,
        role: user.role
      }
    });
  } catch (error) {
    return next(error);
  }
});

authRouter.get("/me", requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userResult = await query<{
      id: string;
      full_name: string;
      email: string;
      role: "owner" | "worker";
      warehouse_id: string;
      warehouse_name: string;
    }>(
      `
        SELECT u.id,
               u.full_name,
               u.email,
               u.role,
               u.warehouse_id,
               w.name AS warehouse_name
        FROM users u
        INNER JOIN warehouses w ON w.id = u.warehouse_id
        WHERE u.id = $1
      `,
      [req.user?.userId]
    );

    const user = userResult.rows[0];

    if (!user) {
      throw notFound("Пользователь не найден");
    }

    return res.json({
      id: user.id,
      warehouseId: user.warehouse_id,
      warehouseName: user.warehouse_name,
      fullName: user.full_name,
      email: user.email,
      role: user.role
    });
  } catch (error) {
    return next(error);
  }
});
