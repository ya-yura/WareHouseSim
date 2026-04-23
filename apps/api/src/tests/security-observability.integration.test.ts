import assert from "node:assert/strict";
import test, { after } from "node:test";
import { config } from "../config";
import { pool, query } from "../db";

const apiBaseUrl = process.env.API_URL ?? "http://localhost:4000/api";

type LoginResult = {
  token: string;
  user: {
    id: string;
    email: string;
    role: "owner" | "admin" | "worker";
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
      const response = await fetch(`${apiBaseUrl}/readiness`);
      const dbReady = await query<{ migrations: string }>(
        `
          SELECT COALESCE((SELECT COUNT(*)::text FROM schema_migrations), '0') AS migrations
        `
      );

      if (response.ok && Number(dbReady.rows[0]?.migrations ?? 0) >= 10) {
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

test("readiness and metrics endpoints expose service and business telemetry", async () => {
  await waitForApi();

  const readinessResponse = await fetch(`${apiBaseUrl}/readiness`);
  assert.equal(readinessResponse.status, 200);

  const readinessPayload = (await readinessResponse.json()) as {
    status: string;
    checks: {
      database: string;
      migrationsApplied: number;
      dbPool: { total: number; idle: number; waiting: number };
    };
  };

  assert.equal(readinessPayload.status, "ready");
  assert.equal(readinessPayload.checks.database, "ok");
  assert.ok(readinessPayload.checks.migrationsApplied >= 10);
  assert.ok(typeof readinessPayload.checks.dbPool.total === "number");

  const metricsHeaders: Record<string, string> = {};
  if (config.metricsToken) {
    metricsHeaders.authorization = `Bearer ${config.metricsToken}`;
  }

  const metricsResponse = await fetch(`${apiBaseUrl}/metrics`, {
    headers: metricsHeaders
  });
  assert.equal(metricsResponse.status, 200);

  const metricsText = await metricsResponse.text();
  assert.match(metricsText, /sklad_start_process_uptime_seconds/);
  assert.match(metricsText, /sklad_start_http_requests_total/);
  assert.match(metricsText, /sklad_start_tasks_open/);
});

test("password policy rejects weak passwords with validation details", async () => {
  await waitForApi();

  const owner = await login("admin@sklad.local", "demo1234");

  const createUserResponse = await fetch(`${apiBaseUrl}/users`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      fullName: "Weak Password Worker",
      email: `weak-${Date.now()}@sklad.local`,
      password: "short1",
      role: "worker"
    })
  });

  assert.equal(createUserResponse.status, 400);
  const payload = (await createUserResponse.json()) as {
    error: string;
    details: Array<{ path: string; message: string }>;
  };

  assert.equal(payload.error, "Некорректные входные данные");
  assert.ok(payload.details.some((item) => item.path === "password" && /8 символов/i.test(item.message)));
});

test("refresh rotation invalidates the previous token and detects reuse", async () => {
  await waitForApi();

  const owner = await login("admin@sklad.local", "demo1234");
  assert.ok(owner.cookie.startsWith("sklad_refresh_token="));

  const refreshResponse = await fetch(`${apiBaseUrl}/auth/refresh`, {
    method: "POST",
    headers: {
      cookie: owner.cookie
    }
  });

  assert.equal(refreshResponse.status, 200);
  const rotatedCookie = cookieFromResponse(refreshResponse);
  assert.ok(rotatedCookie.startsWith("sklad_refresh_token="));
  assert.notEqual(rotatedCookie, owner.cookie);

  const reusedOldCookieResponse = await fetch(`${apiBaseUrl}/auth/refresh`, {
    method: "POST",
    headers: {
      cookie: owner.cookie
    }
  });

  assert.equal(reusedOldCookieResponse.status, 401);

  const rotatedCookieAfterReuse = await fetch(`${apiBaseUrl}/auth/refresh`, {
    method: "POST",
    headers: {
      cookie: rotatedCookie
    }
  });

  assert.equal(rotatedCookieAfterReuse.status, 401);
});
