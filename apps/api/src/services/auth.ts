import crypto from "node:crypto";
import { Request, Response } from "express";
import { PoolClient } from "pg";
import { AuthUser, Role, signToken } from "../auth";
import { config } from "../config";
import { query } from "../db";
import { unauthorized } from "../utils";
import { getSetupState, SetupState } from "./setup";

const REFRESH_COOKIE_NAME = "sklad_refresh_token";
const REFRESH_TOKEN_TTL_DAYS = 30;
const REFRESH_COOKIE_PATH = "/api/auth";

type AuthProfileRow = {
  id: string;
  tenant_id: string;
  warehouse_id: string;
  warehouse_name: string;
  full_name: string;
  email: string;
  password_hash: string;
  role: Role;
};

type RefreshSessionRow = {
  id: string;
  tenant_id: string;
  user_id: string;
  expires_at: string;
  revoked_at: string | null;
};

export type SessionUser = {
  id: string;
  warehouseId: string;
  warehouseName: string;
  fullName: string;
  email: string;
  role: Role;
};

export type AuthEnvelope = {
  token: string;
  user: SessionUser;
  setup: SetupState;
};

function getRefreshExpiryDate() {
  return new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
}

function hashToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function createRefreshToken() {
  return `${crypto.randomUUID()}.${crypto.randomBytes(24).toString("hex")}`;
}

function getCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: config.cookieSecure,
    path: REFRESH_COOKIE_PATH,
    expires: getRefreshExpiryDate()
  };
}

function authProjection() {
  return `
    SELECT u.id,
           u.tenant_id,
           u.warehouse_id,
           w.name AS warehouse_name,
           u.full_name,
           u.email,
           u.password_hash,
           u.role
    FROM users u
    INNER JOIN warehouses w ON w.id = u.warehouse_id
    WHERE u.status = 'active'
  `;
}

export function toSessionUser(profile: AuthProfileRow): SessionUser {
  return {
    id: profile.id,
    warehouseId: profile.warehouse_id,
    warehouseName: profile.warehouse_name,
    fullName: profile.full_name,
    email: profile.email,
    role: profile.role
  };
}

export function toAuthUser(profile: AuthProfileRow): AuthUser {
  return {
    userId: profile.id,
    tenantId: profile.tenant_id,
    warehouseId: profile.warehouse_id,
    email: profile.email,
    role: profile.role
  };
}

export async function getAuthProfileByEmail(email: string) {
  const result = await query<AuthProfileRow>(
    `
      ${authProjection()}
        AND LOWER(u.email) = LOWER($1)
      LIMIT 1
    `,
    [email]
  );

  return result.rows[0] ?? null;
}

export async function getAuthProfileById(userId: string) {
  const result = await query<AuthProfileRow>(
    `
      ${authProjection()}
        AND u.id = $1
      LIMIT 1
    `,
    [userId]
  );

  return result.rows[0] ?? null;
}

export async function buildAuthEnvelope(profile: AuthProfileRow): Promise<AuthEnvelope> {
  const setup = await getSetupState(profile.tenant_id);
  return {
    token: signToken(toAuthUser(profile)),
    user: toSessionUser(profile),
    setup
  };
}

export function assertLoginAllowed(setup: SetupState, role: Role) {
  if (setup.needsSetup && role !== "owner") {
    throw unauthorized("Первый запуск еще не завершен. Войдите как владелец и завершите настройку.");
  }
}

export function readRefreshToken(req: Request) {
  const cookieHeader = req.headers.cookie;

  if (!cookieHeader) {
    return null;
  }

  for (const part of cookieHeader.split(";")) {
    const [rawName, ...rawValue] = part.trim().split("=");
    if (rawName === REFRESH_COOKIE_NAME) {
      return decodeURIComponent(rawValue.join("="));
    }
  }

  return null;
}

export function setRefreshCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE_NAME, token, getCookieOptions());
}

export function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.cookieSecure,
    path: REFRESH_COOKIE_PATH
  });
}

export async function createRefreshSession(
  client: PoolClient,
  payload: {
    tenantId: string;
    userId: string;
    userAgent?: string;
    ipAddress?: string;
  }
) {
  const token = createRefreshToken();

  await client.query(
    `
      INSERT INTO auth_sessions (tenant_id, user_id, refresh_token_hash, user_agent, ip_address, expires_at)
      VALUES ($1, $2, $3, $4, $5, $6)
    `,
    [
      payload.tenantId,
      payload.userId,
      hashToken(token),
      payload.userAgent ?? null,
      payload.ipAddress ?? null,
      getRefreshExpiryDate()
    ]
  );

  return token;
}

export async function revokeUserSessions(client: PoolClient, userId: string, exceptSessionId?: string) {
  await client.query(
    `
      UPDATE auth_sessions
      SET revoked_at = COALESCE(revoked_at, NOW()),
          last_used_at = NOW()
      WHERE user_id = $1
        AND revoked_at IS NULL
        AND ($2::uuid IS NULL OR id <> $2::uuid)
    `,
    [userId, exceptSessionId ?? null]
  );
}

export async function rotateRefreshSession(
  client: PoolClient,
  refreshToken: string,
  payload: {
    userAgent?: string;
    ipAddress?: string;
  }
) {
  const sessionResult = await client.query<RefreshSessionRow>(
    `
      SELECT id, tenant_id, user_id, expires_at, revoked_at
      FROM auth_sessions
      WHERE refresh_token_hash = $1
      FOR UPDATE
    `,
    [hashToken(refreshToken)]
  );

  const session = sessionResult.rows[0];

  if (!session) {
    return {
      invalidated: true as const,
      message: "Сессия обновления истекла. Войдите снова."
    };
  }

  if (session.revoked_at) {
    await revokeUserSessions(client, session.user_id);
    return {
      invalidated: true as const,
      message: "Сессия обновления уже использована. Войдите снова."
    };
  }

  if (new Date(session.expires_at).getTime() <= Date.now()) {
    await client.query(
      `
        UPDATE auth_sessions
        SET revoked_at = COALESCE(revoked_at, NOW()),
            last_used_at = NOW()
        WHERE id = $1
      `,
      [session.id]
    );
    return {
      invalidated: true as const,
      message: "Сессия обновления истекла. Войдите снова."
    };
  }

  await client.query(
    `
      UPDATE auth_sessions
      SET revoked_at = NOW(),
          last_used_at = NOW()
      WHERE id = $1
    `,
    [session.id]
  );

  const nextToken = await createRefreshSession(client, {
    tenantId: session.tenant_id,
    userId: session.user_id,
    userAgent: payload.userAgent,
    ipAddress: payload.ipAddress
  });

  return {
    invalidated: false as const,
    tenantId: session.tenant_id,
    userId: session.user_id,
    refreshToken: nextToken
  };
}

export async function revokeRefreshSession(refreshToken: string | null) {
  if (!refreshToken) {
    return;
  }

  await query(
    `
      UPDATE auth_sessions
      SET revoked_at = COALESCE(revoked_at, NOW())
      WHERE refresh_token_hash = $1
        AND revoked_at IS NULL
    `,
    [hashToken(refreshToken)]
  );
}
