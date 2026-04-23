import bcrypt from "bcryptjs";
import { PoolClient } from "pg";
import { z } from "zod";
import { AuthUser, managerRoles, roleSchema } from "../auth";
import { config } from "../config";
import { query } from "../db";
import { passwordPolicySchema } from "../security";
import { locationKindSchema } from "../types";
import { badRequest, forbidden, notFound } from "../utils";
import { revokeUserSessions } from "./auth";

const userStatusSchema = z.enum(["active", "inactive"]);

type WarehouseRow = {
  id: string;
  tenant_id: string;
  name: string;
  code: string;
  timezone: string;
  active: boolean;
  created_at: string;
  updated_at: string;
};

type LocationRow = {
  id: string;
  code: string;
  name: string;
  kind: z.infer<typeof locationKindSchema>;
  zone: string;
  active: boolean;
  created_at: string;
  updated_at: string;
};

type UserRow = {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: "owner" | "admin" | "worker";
  status: "active" | "inactive";
  created_at: string;
  updated_at: string;
};

function normalizeWarehouseCode(value: string) {
  return value.trim().toUpperCase().replace(/\s+/g, "-");
}

function normalizeLocationCode(value: string) {
  return value.trim().toUpperCase().replace(/\s+/g, "-");
}

function normalizeZone(value: string) {
  return value.trim().toUpperCase().replace(/\s+/g, "-");
}

function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

function normalizePhone(value: string | null | undefined) {
  const normalized = value?.trim() ?? "";
  return normalized.length > 0 ? normalized : null;
}

function mapWarehouseRow(row: WarehouseRow) {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    name: row.name,
    code: row.code,
    timezone: row.timezone,
    active: row.active,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapLocationRow(row: LocationRow) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    kind: row.kind,
    zone: row.zone,
    active: row.active,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapUserRow(row: UserRow) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export const warehouseUpdateSchema = z
  .object({
    name: z.string().trim().min(2).optional(),
    code: z.string().trim().min(2).optional(),
    timezone: z.string().trim().min(2).optional()
  })
  .refine((value) => Object.values(value).some((item) => item !== undefined), {
    message: "Нужно передать хотя бы одно поле склада."
  });

export type WarehouseUpdateInput = z.infer<typeof warehouseUpdateSchema>;

export async function getWarehouseSettings(warehouseId: string) {
  const result = await query<WarehouseRow>(
    `
      SELECT id, tenant_id, name, code, timezone, active, created_at, updated_at
      FROM warehouses
      WHERE id = $1
      LIMIT 1
    `,
    [warehouseId]
  );

  if (!result.rowCount) {
    throw notFound("Склад не найден");
  }

  return mapWarehouseRow(result.rows[0]);
}

export async function updateWarehouseSettings(
  client: PoolClient,
  warehouseId: string,
  payload: WarehouseUpdateInput
) {
  const currentResult = await client.query<WarehouseRow>(
    `
      SELECT id, tenant_id, name, code, timezone, active, created_at, updated_at
      FROM warehouses
      WHERE id = $1
      LIMIT 1
    `,
    [warehouseId]
  );

  if (!currentResult.rowCount) {
    throw notFound("Склад не найден");
  }

  const current = currentResult.rows[0];
  const nextName = payload.name?.trim() ?? current.name;
  const nextCode = payload.code ? normalizeWarehouseCode(payload.code) : current.code;
  const nextTimezone = payload.timezone?.trim() ?? current.timezone;

  const duplicateCode = await client.query<{ id: string }>(
    `
      SELECT id
      FROM warehouses
      WHERE tenant_id = $1
        AND code = $2
        AND id <> $3
      LIMIT 1
    `,
    [current.tenant_id, nextCode, warehouseId]
  );

  if (duplicateCode.rowCount) {
    throw badRequest("Код склада уже используется в текущем tenant.");
  }

  const updated = await client.query<WarehouseRow>(
    `
      UPDATE warehouses
      SET name = $2,
          code = $3,
          timezone = $4,
          updated_at = NOW()
      WHERE id = $1
      RETURNING id, tenant_id, name, code, timezone, active, created_at, updated_at
    `,
    [warehouseId, nextName, nextCode, nextTimezone]
  );

  return mapWarehouseRow(updated.rows[0]);
}

export const locationInputSchema = z
  .object({
    code: z.string().trim().min(2),
    name: z.string().trim().min(2),
    kind: locationKindSchema,
    zone: z.string().trim().min(1).optional(),
    active: z.boolean().optional().default(true)
  })
  .transform((value) => ({
    code: normalizeLocationCode(value.code),
    name: value.name.trim(),
    kind: value.kind,
    zone: normalizeZone(value.zone ?? value.code.split("-")[0] ?? "GENERAL"),
    active: value.active
  }));

export const locationUpdateSchema = z
  .object({
    code: z.string().trim().min(2).optional(),
    name: z.string().trim().min(2).optional(),
    kind: locationKindSchema.optional(),
    zone: z.string().trim().min(1).optional(),
    active: z.boolean().optional()
  })
  .refine((value) => Object.values(value).some((item) => item !== undefined), {
    message: "Нужно передать хотя бы одно поле адреса."
  });

export type LocationInput = z.infer<typeof locationInputSchema>;
export type LocationUpdateInput = z.infer<typeof locationUpdateSchema>;

export async function listLocations(warehouseId: string) {
  const result = await query<LocationRow>(
    `
      SELECT id, code, name, kind, zone, active, created_at, updated_at
      FROM locations
      WHERE warehouse_id = $1
      ORDER BY active DESC, code ASC
    `,
    [warehouseId]
  );

  return result.rows.map(mapLocationRow);
}

export async function createLocation(client: PoolClient, warehouseId: string, payload: LocationInput) {
  const duplicate = await client.query<{ id: string }>(
    `
      SELECT id
      FROM locations
      WHERE warehouse_id = $1
        AND code = $2
      LIMIT 1
    `,
    [warehouseId, payload.code]
  );

  if (duplicate.rowCount) {
    throw badRequest("Код ячейки уже существует.");
  }

  const inserted = await client.query<LocationRow>(
    `
      INSERT INTO locations (warehouse_id, code, name, kind, zone, active)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id, code, name, kind, zone, active, created_at, updated_at
    `,
    [warehouseId, payload.code, payload.name, payload.kind, payload.zone, payload.active]
  );

  return mapLocationRow(inserted.rows[0]);
}

export async function updateLocation(
  client: PoolClient,
  warehouseId: string,
  locationId: string,
  payload: LocationUpdateInput
) {
  const currentResult = await client.query<LocationRow>(
    `
      SELECT id, code, name, kind, zone, active, created_at, updated_at
      FROM locations
      WHERE warehouse_id = $1
        AND id = $2
      LIMIT 1
    `,
    [warehouseId, locationId]
  );

  if (!currentResult.rowCount) {
    throw notFound("Адрес не найден");
  }

  const current = currentResult.rows[0];
  const nextCode = payload.code ? normalizeLocationCode(payload.code) : current.code;
  const nextName = payload.name?.trim() ?? current.name;
  const nextKind = payload.kind ?? current.kind;
  const nextZone = payload.zone ? normalizeZone(payload.zone) : current.zone;
  const nextActive = payload.active ?? current.active;

  const duplicate = await client.query<{ id: string }>(
    `
      SELECT id
      FROM locations
      WHERE warehouse_id = $1
        AND code = $2
        AND id <> $3
      LIMIT 1
    `,
    [warehouseId, nextCode, locationId]
  );

  if (duplicate.rowCount) {
    throw badRequest("Код ячейки уже существует.");
  }

  const updated = await client.query<LocationRow>(
    `
      UPDATE locations
      SET code = $3,
          name = $4,
          kind = $5,
          zone = $6,
          active = $7,
          updated_at = NOW()
      WHERE warehouse_id = $1
        AND id = $2
      RETURNING id, code, name, kind, zone, active, created_at, updated_at
    `,
    [warehouseId, locationId, nextCode, nextName, nextKind, nextZone, nextActive]
  );

  return mapLocationRow(updated.rows[0]);
}

export const bulkLocationSchema = z
  .object({
    zone: z.string().trim().min(1),
    kind: locationKindSchema.default("storage"),
    rowFrom: z.coerce.number().int().min(1),
    rowTo: z.coerce.number().int().min(1),
    shelfFrom: z.coerce.number().int().min(1),
    shelfTo: z.coerce.number().int().min(1),
    binFrom: z.coerce.number().int().min(1),
    binTo: z.coerce.number().int().min(1),
    rowPad: z.coerce.number().int().min(1).max(4).default(2),
    shelfPad: z.coerce.number().int().min(1).max(4).default(2),
    binPad: z.coerce.number().int().min(1).max(4).default(2),
    separator: z.string().trim().min(1).max(2).default("-"),
    namePrefix: z.string().trim().min(2).default("Ячейка")
  })
  .superRefine((value, context) => {
    if (value.rowTo < value.rowFrom) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "rowTo не может быть меньше rowFrom",
        path: ["rowTo"]
      });
    }

    if (value.shelfTo < value.shelfFrom) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "shelfTo не может быть меньше shelfFrom",
        path: ["shelfTo"]
      });
    }

    if (value.binTo < value.binFrom) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "binTo не может быть меньше binFrom",
        path: ["binTo"]
      });
    }

    const total =
      (value.rowTo - value.rowFrom + 1) *
      (value.shelfTo - value.shelfFrom + 1) *
      (value.binTo - value.binFrom + 1);

    if (total > 500) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "За один проход можно создать не больше 500 адресов."
      });
    }
  })
  .transform((value) => ({
    ...value,
    zone: normalizeZone(value.zone),
    separator: value.separator.trim(),
    namePrefix: value.namePrefix.trim()
  }));

export type BulkLocationInput = z.infer<typeof bulkLocationSchema>;

function buildGeneratedLocationCode(payload: BulkLocationInput, row: number, shelf: number, bin: number) {
  return [
    payload.zone,
    String(row).padStart(payload.rowPad, "0"),
    String(shelf).padStart(payload.shelfPad, "0"),
    String(bin).padStart(payload.binPad, "0")
  ].join(payload.separator);
}

export async function bulkGenerateLocations(
  client: PoolClient,
  warehouseId: string,
  payload: BulkLocationInput
) {
  const rows: Array<{
    id?: string;
    code: string;
    name: string;
    status: "created" | "rejected";
    reason?: string;
  }> = [];

  for (let row = payload.rowFrom; row <= payload.rowTo; row += 1) {
    for (let shelf = payload.shelfFrom; shelf <= payload.shelfTo; shelf += 1) {
      for (let bin = payload.binFrom; bin <= payload.binTo; bin += 1) {
        const code = buildGeneratedLocationCode(payload, row, shelf, bin);
        const name = `${payload.namePrefix} ${code}`;

        const inserted = await client.query<LocationRow>(
          `
            INSERT INTO locations (warehouse_id, code, name, kind, zone, active)
            VALUES ($1, $2, $3, $4, $5, TRUE)
            ON CONFLICT (warehouse_id, code) DO NOTHING
            RETURNING id, code, name, kind, zone, active, created_at, updated_at
          `,
          [warehouseId, code, name, payload.kind, payload.zone]
        );

        if (!inserted.rowCount) {
          rows.push({
            code,
            name,
            status: "rejected",
            reason: "Код уже существует"
          });
          continue;
        }

        rows.push({
          id: inserted.rows[0].id,
          code,
          name,
          status: "created"
        });
      }
    }
  }

  return {
    summary: {
      generated: rows.length,
      created: rows.filter((row) => row.status === "created").length,
      rejected: rows.filter((row) => row.status === "rejected").length
    },
    rows
  };
}

export const userCreateSchema = z.object({
  fullName: z.string().trim().min(2),
  email: z.string().email().transform(normalizeEmail),
  phone: z.string().trim().min(5).optional(),
  password: passwordPolicySchema,
  role: roleSchema
});

export const userUpdateSchema = z
  .object({
    fullName: z.string().trim().min(2).optional(),
    email: z.string().email().transform(normalizeEmail).optional(),
    phone: z.string().trim().min(5).optional().nullable(),
    password: passwordPolicySchema.optional(),
    role: roleSchema.optional(),
    status: userStatusSchema.optional()
  })
  .refine((value) => Object.values(value).some((item) => item !== undefined), {
    message: "Нужно передать хотя бы одно поле пользователя."
  });

export type UserCreateInput = z.infer<typeof userCreateSchema>;
export type UserUpdateInput = z.infer<typeof userUpdateSchema>;

export async function listUsers(warehouseId: string) {
  const result = await query<UserRow>(
    `
      SELECT id, full_name, email, phone, role, status, created_at, updated_at
      FROM users
      WHERE warehouse_id = $1
      ORDER BY
        CASE role
          WHEN 'owner' THEN 0
          WHEN 'admin' THEN 1
          ELSE 2
        END,
        full_name ASC
    `,
    [warehouseId]
  );

  return result.rows.map(mapUserRow);
}

async function ensureEmailAvailable(
  client: PoolClient,
  email: string,
  currentUserId?: string
) {
  const result = await client.query<{ id: string }>(
    `
      SELECT id
      FROM users
      WHERE email = $1
        AND ($2::uuid IS NULL OR id <> $2::uuid)
      LIMIT 1
    `,
    [email, currentUserId ?? null]
  );

  if (result.rowCount) {
    throw badRequest("Пользователь с таким email уже существует.");
  }
}

function ensureManager(actor: AuthUser) {
  if (actor.role !== "owner" && actor.role !== "admin") {
    throw forbidden("Недостаточно прав для управления пользователями.");
  }
}

export async function createUser(
  client: PoolClient,
  actor: AuthUser,
  payload: UserCreateInput
) {
  ensureManager(actor);

  if (payload.role === "owner") {
    throw badRequest("Создание владельца через интерфейс недоступно.");
  }

  if (actor.role === "admin" && payload.role !== "worker") {
    throw forbidden("Администратор может добавлять только кладовщиков.");
  }

  await ensureEmailAvailable(client, payload.email);
  const passwordHash = await bcrypt.hash(payload.password, config.bcryptRounds);

  const inserted = await client.query<UserRow>(
    `
      INSERT INTO users (warehouse_id, full_name, email, phone, password_hash, role, status)
      VALUES ($1, $2, $3, $4, $5, $6, 'active')
      RETURNING id, full_name, email, phone, role, status, created_at, updated_at
    `,
    [
      actor.warehouseId,
      payload.fullName.trim(),
      payload.email,
      normalizePhone(payload.phone),
      passwordHash,
      payload.role
    ]
  );

  return mapUserRow(inserted.rows[0]);
}

async function getUserForUpdate(client: PoolClient, warehouseId: string, userId: string) {
  const result = await client.query<UserRow>(
    `
      SELECT id, full_name, email, phone, role, status, created_at, updated_at
      FROM users
      WHERE warehouse_id = $1
        AND id = $2
      LIMIT 1
    `,
    [warehouseId, userId]
  );

  if (!result.rowCount) {
    throw notFound("Пользователь не найден");
  }

  return result.rows[0];
}

export async function updateUser(
  client: PoolClient,
  actor: AuthUser,
  userId: string,
  payload: UserUpdateInput
) {
  ensureManager(actor);

  const current = await getUserForUpdate(client, actor.warehouseId, userId);

  if (actor.role === "admin" && current.role !== "worker") {
    throw forbidden("Администратор может управлять только кладовщиками.");
  }

  if (current.role === "owner" && current.id !== actor.userId) {
    throw forbidden("Управление другим владельцем через интерфейс недоступно.");
  }

  if (payload.role === "owner" && current.role !== "owner") {
    throw badRequest("Назначение роли владельца через интерфейс недоступно.");
  }

  if (actor.role === "admin" && payload.role && payload.role !== "worker") {
    throw forbidden("Администратор может назначать только роль кладовщика.");
  }

  if (current.role === "owner" && payload.role && payload.role !== "owner") {
    throw badRequest("Роль владельца нельзя изменить через этот экран.");
  }

  if (current.id === actor.userId && payload.status === "inactive") {
    throw badRequest("Нельзя деактивировать собственную учетную запись.");
  }

  if (current.role === "owner" && payload.status === "inactive") {
    throw badRequest("Владелец должен оставаться активным.");
  }

  const nextEmail = payload.email ?? current.email;
  await ensureEmailAvailable(client, nextEmail, current.id);

  const nextRole = payload.role ?? current.role;
  const nextStatus = payload.status ?? current.status;
  const nextFullName = payload.fullName?.trim() ?? current.full_name;
  const nextPhone = payload.phone !== undefined ? normalizePhone(payload.phone) : current.phone;
  const shouldRevokeSessions =
    Boolean(payload.password) ||
    nextEmail !== current.email ||
    nextRole !== current.role ||
    nextStatus !== current.status;

  let passwordHashFragment = "";
  const params: unknown[] = [
    actor.warehouseId,
    userId,
    nextFullName,
    nextEmail,
    nextPhone,
    nextRole,
    nextStatus
  ];

  if (payload.password) {
    passwordHashFragment = ", password_hash = $8";
    params.push(await bcrypt.hash(payload.password, config.bcryptRounds));
  }

  const updated = await client.query<UserRow>(
    `
      UPDATE users
      SET full_name = $3,
          email = $4,
          phone = $5,
          role = $6,
          status = $7
          ${passwordHashFragment},
          updated_at = NOW()
      WHERE warehouse_id = $1
        AND id = $2
      RETURNING id, full_name, email, phone, role, status, created_at, updated_at
    `,
    params
  );

  if (shouldRevokeSessions) {
    await revokeUserSessions(client, current.id);
  }

  return mapUserRow(updated.rows[0]);
}
