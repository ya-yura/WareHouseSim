import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { config } from "./config";

export const roles = ["owner", "worker"] as const;
export const roleSchema = z.enum(roles);

const tokenSchema = z.object({
  userId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  email: z.string().email(),
  role: roleSchema
});

export type AuthUser = z.infer<typeof tokenSchema>;

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  requestId?: string;
}

export function signToken(payload: AuthUser) {
  return jwt.sign(payload, config.jwtSecret, {
    expiresIn: "7d"
  });
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    return res.status(401).json({
      error: "AUTH_REQUIRED"
    });
  }

  const token = authHeader.slice("Bearer ".length);

  try {
    req.user = tokenSchema.parse(jwt.verify(token, config.jwtSecret));
    return next();
  } catch {
    return res.status(401).json({
      error: "INVALID_TOKEN"
    });
  }
}

export function requireRole(allowedRoles: ReadonlyArray<AuthUser["role"]>) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({
        error: "AUTH_REQUIRED"
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: "FORBIDDEN"
      });
    }

    return next();
  };
}
