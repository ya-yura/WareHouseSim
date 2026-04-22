import assert from "node:assert/strict";
import crypto from "node:crypto";
import test, { after } from "node:test";
import bcrypt from "bcryptjs";
import { pool, query } from "../db";

const apiBaseUrl = process.env.API_URL ?? "http://localhost:4000/api";

type LoginResult = {
  token: string;
  user: {
    id: string;
    email: string;
    role: "owner" | "admin" | "worker";
  };
  setup: {
    status: "not_started" | "in_progress" | "completed";
    needsSetup: boolean;
  };
  cookie: string;
};

function cookieFromResponse(response: Response) {
  const setCookie = response.headers.get("set-cookie");
  return setCookie ? setCookie.split(";")[0] : "";
}

async function waitForApi() {
  let lastError: unknown;

  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const dbReady = await query<{ migrations: string; sessions: string; admins: string }>(
        `
          SELECT
            COALESCE((SELECT COUNT(*)::text FROM schema_migrations), '0') AS migrations,
            COALESCE((
              SELECT COUNT(*)::text
              FROM information_schema.tables
              WHERE table_schema = 'public'
                AND table_name = 'auth_sessions'
            ), '0') AS sessions,
            COALESCE((
              SELECT COUNT(*)::text
              FROM users
              WHERE email = 'lead@sklad.local'
                AND role = 'admin'
            ), '0') AS admins
        `
      );

      const response = await fetch(`${apiBaseUrl}/health`);

      if (
        response.ok &&
        Number(dbReady.rows[0]?.migrations ?? 0) >= 5 &&
        Number(dbReady.rows[0]?.sessions ?? 0) >= 1 &&
        Number(dbReady.rows[0]?.admins ?? 0) >= 1
      ) {
        return;
      }
    } catch (error) {
      lastError = error;
    }

    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  throw lastError ?? new Error("API is unavailable");
}

async function login(email: string, password: string): Promise<LoginResult> {
  const response = await fetch(`${apiBaseUrl}/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({ email, password })
  });

  assert.equal(response.status, 200);
  const payload = (await response.json()) as Omit<LoginResult, "cookie">;

  return {
    ...payload,
    cookie: cookieFromResponse(response)
  };
}

after(async () => {
  await pool.end();
});

test("auth flow supports refresh, logout and role restrictions", async () => {
  await waitForApi();

  const owner = await login("admin@sklad.local", "demo1234");
  const admin = await login("lead@sklad.local", "demo1234");
  const worker = await login("worker@sklad.local", "demo1234");

  assert.equal(owner.user.role, "owner");
  assert.equal(admin.user.role, "admin");
  assert.equal(worker.user.role, "worker");
  assert.equal(owner.setup.status, "completed");
  assert.ok(owner.cookie.startsWith("sklad_refresh_token="));

  const meResponse = await fetch(`${apiBaseUrl}/auth/me`, {
    headers: {
      authorization: `Bearer ${owner.token}`
    }
  });

  assert.equal(meResponse.status, 200);
  const mePayload = (await meResponse.json()) as { user: { email: string }; setup: { status: string } };
  assert.equal(mePayload.user.email, "admin@sklad.local");
  assert.equal(mePayload.setup.status, "completed");

  const refreshResponse = await fetch(`${apiBaseUrl}/auth/refresh`, {
    method: "POST",
    headers: {
      cookie: owner.cookie
    }
  });

  assert.equal(refreshResponse.status, 200);
  const refreshPayload = (await refreshResponse.json()) as Omit<LoginResult, "cookie">;
  const rotatedCookie = cookieFromResponse(refreshResponse);
  assert.ok(rotatedCookie.startsWith("sklad_refresh_token="));
  assert.notEqual(rotatedCookie, owner.cookie);
  assert.equal(refreshPayload.user.email, owner.user.email);

  const workerDashboardResponse = await fetch(`${apiBaseUrl}/dashboard`, {
    headers: {
      authorization: `Bearer ${worker.token}`
    }
  });

  assert.equal(workerDashboardResponse.status, 403);
  const workerDashboardError = (await workerDashboardResponse.json()) as { error: string };
  assert.equal(workerDashboardError.error, "Недостаточно прав для этого действия");

  const adminDashboardResponse = await fetch(`${apiBaseUrl}/dashboard`, {
    headers: {
      authorization: `Bearer ${admin.token}`
    }
  });

  assert.equal(adminDashboardResponse.status, 200);

  const workerUsersResponse = await fetch(`${apiBaseUrl}/users`, {
    headers: {
      authorization: `Bearer ${worker.token}`
    }
  });

  assert.equal(workerUsersResponse.status, 403);

  const logoutResponse = await fetch(`${apiBaseUrl}/auth/logout`, {
    method: "POST",
    headers: {
      cookie: rotatedCookie
    }
  });

  assert.equal(logoutResponse.status, 204);

  const refreshAfterLogout = await fetch(`${apiBaseUrl}/auth/refresh`, {
    method: "POST",
    headers: {
      cookie: rotatedCookie
    }
  });

  assert.equal(refreshAfterLogout.status, 401);
});

test("owner can complete first-run setup for a new tenant", async () => {
  await waitForApi();

  const tenantId = crypto.randomUUID();
  const warehouseId = crypto.randomUUID();
  const ownerId = crypto.randomUUID();
  const suffix = crypto.randomUUID().slice(0, 8);
  const ownerEmail = `owner-${suffix}@setup.local`;
  const adminEmail = `admin-${suffix}@setup.local`;
  const ownerPassword = "setup1234";
  const ownerPasswordHash = await bcrypt.hash(ownerPassword, 10);

  await query(
    `
      INSERT INTO tenants (id, name, plan, status, setup_status)
      VALUES ($1, $2, 'starter', 'active', 'not_started')
    `,
    [tenantId, `Setup tenant ${suffix}`]
  );

  await query(
    `
      INSERT INTO warehouses (id, tenant_id, name, code, timezone, active)
      VALUES ($1, $2, $3, $4, 'Europe/Moscow', TRUE)
    `,
    [warehouseId, tenantId, `Setup warehouse ${suffix}`, `SETUP-${suffix}`]
  );

  await query(
    `
      INSERT INTO users (id, tenant_id, warehouse_id, full_name, email, password_hash, role, status)
      VALUES ($1, $2, $3, $4, $5, $6, 'owner', 'active')
    `,
    [ownerId, tenantId, warehouseId, `Owner ${suffix}`, ownerEmail, ownerPasswordHash]
  );

  const owner = await login(ownerEmail, ownerPassword);
  assert.equal(owner.user.role, "owner");
  assert.equal(owner.setup.needsSetup, true);

  const setupStateResponse = await fetch(`${apiBaseUrl}/setup/state`, {
    headers: {
      authorization: `Bearer ${owner.token}`
    }
  });

  assert.equal(setupStateResponse.status, 200);
  const setupState = (await setupStateResponse.json()) as { status: string; needsSetup: boolean };
  assert.equal(setupState.needsSetup, true);
  assert.ok(["not_started", "in_progress"].includes(setupState.status));

  const completeResponse = await fetch(`${apiBaseUrl}/setup/complete`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      warehouseName: `Запуск ${suffix}`,
      ownerFullName: `Владелец ${suffix}`,
      locations: [
        { code: `RCV-${suffix}`, name: "Зона приемки", kind: "receiving" },
        { code: `A-${suffix}`, name: "Основное хранение", kind: "storage" },
        { code: `PACK-${suffix}`, name: "Упаковка", kind: "staging" }
      ],
      firstUser: {
        fullName: `Админ ${suffix}`,
        email: adminEmail,
        password: "setup1234",
        role: "admin"
      },
      sku: {
        skuCode: `SKU-${suffix}`,
        barcode: `4607000${suffix.replace(/[^0-9]/g, "0").padEnd(6, "7")}`,
        name: `Товар ${suffix}`,
        unit: "шт",
        reorderPoint: 2
      }
    })
  });

  assert.equal(completeResponse.status, 200);
  const completePayload = (await completeResponse.json()) as Omit<LoginResult, "cookie">;
  assert.equal(completePayload.setup.status, "completed");
  assert.equal(completePayload.setup.needsSetup, false);

  const admin = await login(adminEmail, "setup1234");
  assert.equal(admin.user.role, "admin");
  assert.equal(admin.setup.needsSetup, false);

  const tenantState = await query<{ setup_status: string; location_count: string; sku_count: string; team_count: string }>(
    `
      SELECT t.setup_status,
             (SELECT COUNT(*)::text FROM locations WHERE tenant_id = t.id AND active = TRUE) AS location_count,
             (SELECT COUNT(*)::text FROM skus WHERE tenant_id = t.id AND active = TRUE) AS sku_count,
             (SELECT COUNT(*)::text FROM users WHERE tenant_id = t.id AND status = 'active' AND role <> 'owner') AS team_count
      FROM tenants t
      WHERE t.id = $1
    `,
    [tenantId]
  );

  assert.equal(tenantState.rows[0]?.setup_status, "completed");
  assert.ok(Number(tenantState.rows[0]?.location_count ?? 0) >= 3);
  assert.ok(Number(tenantState.rows[0]?.sku_count ?? 0) >= 1);
  assert.ok(Number(tenantState.rows[0]?.team_count ?? 0) >= 1);
});
