import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireAuth } from "../auth";
import { withTransaction } from "../db";
import { authBurstGuard } from "../security";
import { notFound, unauthorized } from "../utils";
import {
  assertLoginAllowed,
  buildAuthEnvelope,
  clearRefreshCookie,
  createRefreshSession,
  getAuthProfileByEmail,
  getAuthProfileById,
  readRefreshToken,
  revokeRefreshSession,
  rotateRefreshSession,
  setRefreshCookie
} from "../services/auth";

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().trim().email().transform((value) => value.toLowerCase()),
  password: z.string().min(1)
});

authRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

authRouter.post("/login", authBurstGuard, async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const user = await getAuthProfileByEmail(body.email);

    if (!user) {
      return res.status(401).json({
        error: "Неверный логин или пароль"
      });
    }

    const passwordMatches = await bcrypt.compare(body.password, user.password_hash);

    if (!passwordMatches) {
      return res.status(401).json({
        error: "Неверный логин или пароль"
      });
    }

    const response = await buildAuthEnvelope(user);
    assertLoginAllowed(response.setup, user.role);

    const refreshToken = await withTransaction(async (client) =>
      createRefreshSession(client, {
        tenantId: user.tenant_id,
        userId: user.id,
        userAgent: req.headers["user-agent"],
        ipAddress: req.ip
      })
    );

    setRefreshCookie(res, refreshToken);
    return res.json(response);
  } catch (error) {
    return next(error);
  }
});

authRouter.get("/me", requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = await getAuthProfileById(req.user!.userId);

    if (!user) {
      throw notFound("Пользователь не найден");
    }

    const response = await buildAuthEnvelope(user);

    return res.json({
      user: response.user,
      setup: response.setup
    });
  } catch (error) {
    return next(error);
  }
});

authRouter.post("/refresh", authBurstGuard, async (req, res, next) => {
  try {
    const refreshToken = readRefreshToken(req);

    if (!refreshToken) {
      throw unauthorized("Сессия обновления не найдена. Войдите снова.");
    }

    const refreshResult = await withTransaction(async (client) =>
      rotateRefreshSession(client, refreshToken, {
        userAgent: req.headers["user-agent"],
        ipAddress: req.ip
      })
    );

    if (refreshResult.invalidated) {
      throw unauthorized(refreshResult.message);
    }

    const user = await getAuthProfileById(refreshResult.userId);

    if (!user) {
      throw unauthorized("Пользователь не найден или отключен.");
    }

    const response = await buildAuthEnvelope(user);
    assertLoginAllowed(response.setup, user.role);
    setRefreshCookie(res, refreshResult.refreshToken);

    return res.json(response);
  } catch (error) {
    clearRefreshCookie(res);
    return next(error);
  }
});

authRouter.post("/logout", async (req, res, next) => {
  try {
    await revokeRefreshSession(readRefreshToken(req));
    clearRefreshCookie(res);
    return res.status(204).send();
  } catch (error) {
    return next(error);
  }
});
