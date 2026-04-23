import assert from "node:assert/strict";
import test, { after } from "node:test";
import { pool, query } from "../db";

const apiBaseUrl = process.env.API_URL ?? "http://localhost:4000/api";

type LoginResult = {
  token: string;
  user: {
    id: string;
    email: string;
    role: "owner" | "admin" | "worker";
  };
};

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
  return (await response.json()) as LoginResult;
}

after(async () => {
  await pool.end();
});

test("analytics dashboard aggregates raw events, UX signals and exports CSV", async () => {
  await waitForApi();

  const owner = await login("admin@sklad.local", "demo1234");

  const skusResponse = await fetch(`${apiBaseUrl}/skus`, {
    headers: {
      authorization: `Bearer ${owner.token}`
    }
  });
  assert.equal(skusResponse.status, 200);
  const skus = (await skusResponse.json()) as Array<{ id: string }>;
  assert.ok(skus.length > 0);

  const uxEventResponse = await fetch(`${apiBaseUrl}/analytics/events`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      category: "ux",
      eventName: "page.view",
      route: "/analytics",
      pageKey: "Аналитика",
      metadata: {
        title: "Аналитика"
      }
    })
  });

  assert.equal(uxEventResponse.status, 201);

  const createTaskResponse = await fetch(`${apiBaseUrl}/tasks`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "count",
      title: `Analytics task ${Date.now()}`,
      note: "Проверка analytics dashboard",
      priority: "normal",
      skuId: skus[0]!.id,
      plannedQuantity: 2
    })
  });

  assert.equal(createTaskResponse.status, 201);

  await new Promise((resolve) => setTimeout(resolve, 250));

  const actorFilter = `actorUserId=${encodeURIComponent(owner.user.id)}`;
  const dateFilter = "dateFrom=2026-04-01T00:00:00.000Z&dateTo=2026-04-30T23:59:59.999Z";

  const overviewResponse = await fetch(
    `${apiBaseUrl}/analytics?${dateFilter}&${actorFilter}`,
    {
      headers: {
        authorization: `Bearer ${owner.token}`
      }
    }
  );

  assert.equal(overviewResponse.status, 200);
  const overview = (await overviewResponse.json()) as {
    summary: {
      totalEvents: number;
      pageViews: number;
    };
    pageUsage: Array<{ pageKey: string }>;
    categoryBreakdown: Array<{ category: string; eventName: string }>;
    teamActivity: Array<{ role: string }>;
  };

  assert.ok(overview.summary.totalEvents >= 2);
  assert.ok(overview.summary.pageViews >= 1);
  assert.ok(overview.pageUsage.some((item) => item.pageKey === "Аналитика"));
  assert.ok(
    overview.categoryBreakdown.some((item) => item.category === "ux" && item.eventName === "page.view")
  );
  assert.ok(overview.teamActivity.some((item) => item.role === "owner"));

  const exportResponse = await fetch(
    `${apiBaseUrl}/analytics/export?${dateFilter}&${actorFilter}`,
    {
      headers: {
        authorization: `Bearer ${owner.token}`
      }
    }
  );

  assert.equal(exportResponse.status, 200);
  const csv = await exportResponse.text();
  assert.match(csv, /page\.view/);
  assert.match(csv, /task\.created/);
});
