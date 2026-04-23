import crypto from "node:crypto";
import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { config } from "./config";

export const roles = ["owner", "admin", "worker"] as const;
export const roleSchema = z.enum(roles);
export const managerRoles = ["owner", "admin"] as const;
export type Role = (typeof roles)[number];

const tokenSchema = z.object({
  userId: z.string().uuid(),
  tenantId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  email: z.string().email(),
  role: roleSchema
});

export type AuthUser = z.infer<typeof tokenSchema>;

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  requestId?: string;
  traceId?: string;
  requestStartedAt?: number;
}

export function signToken(payload: AuthUser) {
  return jwt.sign(payload, config.jwtSecret, {
    expiresIn: "8h",
    jwtid: crypto.randomUUID()
  });
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    return res.status(401).json({
      error: "Требуется вход в систему"
    });
  }

  const token = authHeader.slice("Bearer ".length);

  try {
    req.user = tokenSchema.parse(jwt.verify(token, config.jwtSecret));
    return next();
  } catch {
    return res.status(401).json({
      error: "Сессия истекла. Войдите снова"
    });
  }
}

export function requireRole(allowedRoles: ReadonlyArray<AuthUser["role"]>) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({
        error: "Требуется вход в систему"
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: "Недостаточно прав для этого действия"
      });
    }

    return next();
  };
}
