import bcrypt from "bcryptjs";
import { PoolClient } from "pg";
import { z } from "zod";
import { config } from "../config";
import { pool } from "../db";
import { passwordPolicySchema } from "../security";
import { badRequest, notFound } from "../utils";
import { importSkus, skuInputSchema } from "./catalog";
import { recordAudit } from "./inventory";

const nonOwnerRoleSchema = z.enum(["admin", "worker"]);
const setupLocationSchema = z.object({
  code: z.string().min(2),
  name: z.string().min(2),
  kind: z.enum(["receiving", "storage", "picking", "staging"])
});

export const setupCompletionSchema = z.object({
  warehouseName: z.string().min(2),
  ownerFullName: z.string().min(2),
  locations: z.array(setupLocationSchema).min(2).max(8),
  firstUser: z.object({
    fullName: z.string().min(2),
    email: z.string().trim().email().transform((value) => value.toLowerCase()),
    password: passwordPolicySchema,
    role: nonOwnerRoleSchema
  }),
  sku: skuInputSchema
});

export type SetupStatus = "not_started" | "in_progress" | "completed";
export type SetupState = {
  status: SetupStatus;
  completedAt: string | null;
  needsSetup: boolean;
  missing: string[];
  counts: {
    locations: number;
    users: number;
    skus: number;
  };
};

type SetupStateRow = {
  setup_status: SetupStatus;
  setup_completed_at: string | null;
  active_locations: string;
  active_non_owner_users: string;
  active_skus: string;
};

function zoneForKind(kind: z.infer<typeof setupLocationSchema>["kind"]) {
  switch (kind) {
    case "receiving":
      return "RECEIVE";
    case "picking":
      return "PICK";
    case "staging":
      return "STAGE";
    default:
      return "STORAGE";
  }
}

function buildSetupState(row: SetupStateRow): SetupState {
  const counts = {
    locations: Number(row.active_locations ?? 0),
    users: Number(row.active_non_owner_users ?? 0),
    skus: Number(row.active_skus ?? 0)
  };
  const missing: string[] = [];

  if (counts.locations === 0) {
    missing.push("locations");
  }

  if (counts.users === 0) {
    missing.push("team");
  }

  if (counts.skus === 0) {
    missing.push("catalog");
  }

  let status = row.setup_status;

  if (status === "completed" && missing.length > 0) {
    status = "in_progress";
  } else if (status !== "completed" && counts.locations + counts.users + counts.skus > 0) {
    status = "in_progress";
  }

  return {
    status,
    completedAt: row.setup_completed_at,
    needsSetup: status !== "completed" || missing.length > 0,
    missing,
    counts
  };
}

export async function getSetupStateForClient(client: PoolClient, tenantId: string): Promise<SetupState> {
  const result = await client.query<SetupStateRow>(
    `
      SELECT t.setup_status,
             t.setup_completed_at,
             (
               SELECT COUNT(*)::text
               FROM locations l
               WHERE l.tenant_id = t.id
                 AND l.active = TRUE
             ) AS active_locations,
             (
               SELECT COUNT(*)::text
               FROM users u
               WHERE u.tenant_id = t.id
                 AND u.status = 'active'
                 AND u.role <> 'owner'
             ) AS active_non_owner_users,
             (
               SELECT COUNT(*)::text
               FROM skus s
               WHERE s.tenant_id = t.id
                 AND s.active = TRUE
             ) AS active_skus
      FROM tenants t
      WHERE t.id = $1
      LIMIT 1
    `,
    [tenantId]
  );

  const row = result.rows[0];

  if (!row) {
    throw notFound("Tenant настройки не найден");
  }

  return buildSetupState(row);
}

export async function getSetupState(tenantId: string) {
  const client = await pool.connect();

  try {
    return await getSetupStateForClient(client, tenantId);
  } finally {
    client.release();
  }
}

export async function beginSetupIfNeeded(client: PoolClient, tenantId: string) {
  await client.query(
    `
      UPDATE tenants
      SET setup_status = 'in_progress'
      WHERE id = $1
        AND setup_status = 'not_started'
    `,
    [tenantId]
  );
}

export async function completeTenantSetup(
  client: PoolClient,
  payload: {
    tenantId: string;
    warehouseId: string;
    ownerUserId: string;
    data: z.infer<typeof setupCompletionSchema>;
  }
) {
  const currentState = await getSetupStateForClient(client, payload.tenantId);

  if (!currentState.needsSetup && currentState.status === "completed") {
    throw badRequest("Первый запуск уже завершен.");
  }

  await client.query(
    `
      UPDATE warehouses
      SET name = $2,
          updated_at = NOW()
      WHERE id = $1
    `,
    [payload.warehouseId, payload.data.warehouseName]
  );

  await recordAudit(client, payload.warehouseId, payload.ownerUserId, "warehouse", payload.warehouseId, "setup_updated", {
    warehouseName: payload.data.warehouseName
  });

  await client.query(
    `
      UPDATE users
      SET full_name = $2,
          updated_at = NOW()
      WHERE id = $1
    `,
    [payload.ownerUserId, payload.data.ownerFullName]
  );

  for (const location of payload.data.locations) {
    const locationResult = await client.query<{ id: string }>(
      `
        INSERT INTO locations (warehouse_id, code, name, kind, zone, active)
        VALUES ($1, $2, $3, $4, $5, TRUE)
        ON CONFLICT (warehouse_id, code) DO UPDATE
        SET name = EXCLUDED.name,
            kind = EXCLUDED.kind,
            zone = EXCLUDED.zone,
            active = TRUE,
            updated_at = NOW()
        RETURNING id
      `,
      [payload.warehouseId, location.code, location.name, location.kind, zoneForKind(location.kind)]
    );

    await recordAudit(client, payload.warehouseId, payload.ownerUserId, "location", locationResult.rows[0].id, "setup_upserted", location);
  }

  const importedSkus = await importSkus(client, payload.warehouseId, [payload.data.sku]);

  for (const sku of importedSkus) {
    await recordAudit(client, payload.warehouseId, payload.ownerUserId, "sku", sku.id, "setup_upserted", sku.payload);
  }

  const existingUserResult = await client.query<{ id: string }>(
    `
      SELECT id
      FROM users
      WHERE email = $1
      LIMIT 1
    `,
    [payload.data.firstUser.email]
  );

  if (existingUserResult.rowCount) {
    throw badRequest("Пользователь с таким email уже существует.");
  }

  const passwordHash = await bcrypt.hash(payload.data.firstUser.password, config.bcryptRounds);
  const userResult = await client.query<{ id: string }>(
    `
      INSERT INTO users (warehouse_id, full_name, email, password_hash, role, status)
      VALUES ($1, $2, $3, $4, $5, 'active')
      RETURNING id
    `,
    [
      payload.warehouseId,
      payload.data.firstUser.fullName,
      payload.data.firstUser.email,
      passwordHash,
      payload.data.firstUser.role
    ]
  );

  await recordAudit(client, payload.warehouseId, payload.ownerUserId, "user", userResult.rows[0].id, "created", {
    fullName: payload.data.firstUser.fullName,
    email: payload.data.firstUser.email,
    role: payload.data.firstUser.role,
    source: "setup"
  });

  await client.query(
    `
      UPDATE tenants
      SET setup_status = 'completed',
          setup_completed_at = NOW()
      WHERE id = $1
    `,
    [payload.tenantId]
  );

  await recordAudit(client, payload.warehouseId, payload.ownerUserId, "tenant", payload.tenantId, "setup_completed", {
    firstUserRole: payload.data.firstUser.role,
    skuCode: payload.data.sku.skuCode
  });

  return getSetupStateForClient(client, payload.tenantId);
}
