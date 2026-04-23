import assert from "node:assert/strict";
import crypto from "node:crypto";
import test, { after } from "node:test";
import { pool, query } from "../db";

const apiBaseUrl = process.env.API_URL ?? "http://localhost:4000/api";

async function waitForApi() {
  let lastError: unknown;

  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const response = await fetch(`${apiBaseUrl}/health`);
      const dbReady = await query<{ migrations: string }>(
        `
          SELECT COALESCE((SELECT COUNT(*)::text FROM schema_migrations), '0') AS migrations
        `
      );

      if (response.ok && Number(dbReady.rows[0]?.migrations ?? 0) >= 6) {
        return;
      }
    } catch (error) {
      lastError = error;
    }

    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  throw lastError ?? new Error("API is unavailable");
}

async function login(email: string, password: string) {
  const response = await fetch(`${apiBaseUrl}/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({ email, password })
  });

  assert.equal(response.status, 200);
  return (await response.json()) as { token: string };
}

async function getWarehouseContext() {
  const warehouse = await query<{ tenant_id: string; warehouse_id: string }>(
    `
      SELECT tenant_id, warehouse_id
      FROM users
      WHERE email = 'admin@sklad.local'
      LIMIT 1
    `
  );

  return {
    tenantId: warehouse.rows[0]!.tenant_id,
    warehouseId: warehouse.rows[0]!.warehouse_id
  };
}

async function getLocationIds() {
  const result = await query<{ code: string; id: string }>(
    `
      SELECT code, id
      FROM locations
      WHERE code IN ('A-01-01', 'A-01-02')
    `
  );

  return {
    storageAId: result.rows.find((row) => row.code === "A-01-01")!.id,
    storageBId: result.rows.find((row) => row.code === "A-01-02")!.id
  };
}

async function createSkuWithBalance(quantity: number, locationId: string) {
  const suffix = crypto.randomUUID().slice(0, 8).toUpperCase();
  const context = await getWarehouseContext();
  const skuId = crypto.randomUUID();
  const skuCode = `INV-${suffix}`;
  const barcode = `INV-${suffix}`;

  await query(
    `
      INSERT INTO skus (id, tenant_id, warehouse_id, sku_code, barcode, name, unit, reorder_point, active, markable)
      VALUES ($1, $2, $3, $4, $5, $6, 'шт', 0, TRUE, FALSE)
    `,
    [skuId, context.tenantId, context.warehouseId, skuCode, barcode, `Inventory SKU ${suffix}`]
  );

  await query(
    `
      INSERT INTO sku_barcodes (tenant_id, warehouse_id, sku_id, code, kind, is_primary)
      VALUES ($1, $2, $3, $4, 'code128', TRUE)
    `,
    [context.tenantId, context.warehouseId, skuId, barcode]
  );

  await query(
    `
      INSERT INTO stock_balances (tenant_id, warehouse_id, sku_id, location_id, quantity)
      VALUES ($1, $2, $3, $4, $5)
    `,
    [context.tenantId, context.warehouseId, skuId, locationId, quantity]
  );

  return {
    context,
    skuId,
    skuCode
  };
}

async function fetchJson<T>(path: string, token: string, init?: RequestInit) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      ...(init?.headers ?? {})
    }
  });

  const payload = await response.json();
  return {
    response,
    payload: payload as T
  };
}

after(async () => {
  await pool.end();
});

test("inventory session supports start, pause, resume and safe close without double closing", async () => {
  await waitForApi();
  const owner = await login("admin@sklad.local", "demo1234");
  const locations = await getLocationIds();
  const isolated = await createSkuWithBalance(6, locations.storageAId);

  const created = await fetchJson<{ id: string }>("/inventory/sessions", owner.token, {
    method: "POST",
    body: JSON.stringify({
      title: `Полная инвентаризация ${isolated.skuCode}`,
      note: "Проверка lifecycle",
      sessionType: "full",
      scopeKind: "skus",
      skuIds: [isolated.skuId]
    })
  });

  assert.equal(created.response.status, 201);

  const sessionId = created.payload.id;

  const start = await fetchJson<{ ok: true }>(`/inventory/sessions/${sessionId}/start`, owner.token, {
    method: "POST",
    body: JSON.stringify({})
  });
  assert.equal(start.response.status, 200);

  const pause = await fetchJson<{ ok: true }>(`/inventory/sessions/${sessionId}/pause`, owner.token, {
    method: "POST",
    body: JSON.stringify({})
  });
  assert.equal(pause.response.status, 200);

  const resume = await fetchJson<{ ok: true }>(`/inventory/sessions/${sessionId}/resume`, owner.token, {
    method: "POST",
    body: JSON.stringify({})
  });
  assert.equal(resume.response.status, 200);

  const detail = await fetchJson<{
    status: string;
    lines: Array<{ id: string; systemQuantity: number; countedQuantity: number }>;
  }>(`/inventory/sessions/${sessionId}`, owner.token);

  assert.equal(detail.response.status, 200);
  assert.equal(detail.payload.status, "in_progress");
  assert.equal(detail.payload.lines.length, 1);

  const lineId = detail.payload.lines[0]!.id;
  const count = await fetchJson<{ ok: true }>(
    `/inventory/sessions/${sessionId}/lines/${lineId}/count`,
    owner.token,
    {
      method: "POST",
      body: JSON.stringify({
        countedQuantity: 4,
        note: "Часть короба ушла в пересортицу"
      })
    }
  );

  assert.equal(count.response.status, 200);

  const close = await fetchJson<{ ok: true }>(`/inventory/sessions/${sessionId}/close`, owner.token, {
    method: "POST",
    body: JSON.stringify({})
  });
  assert.equal(close.response.status, 200);

  const closedSession = await fetchJson<{
    status: string;
    summary: { discrepancyLines: number; adjustedLines: number };
    lines: Array<{ adjustmentMovementId: string | null; deltaQuantity: number }>;
  }>(`/inventory/sessions/${sessionId}`, owner.token);

  assert.equal(closedSession.payload.status, "completed");
  assert.equal(closedSession.payload.summary.discrepancyLines, 1);
  assert.equal(closedSession.payload.summary.adjustedLines, 1);
  assert.ok(typeof closedSession.payload.lines[0]?.adjustmentMovementId === "string");
  assert.equal(closedSession.payload.lines[0]?.deltaQuantity, -2);

  const updatedBalance = await query<{ quantity: number }>(
    `
      SELECT quantity
      FROM stock_balances
      WHERE warehouse_id = $1
        AND sku_id = $2
        AND location_id = $3
    `,
    [isolated.context.warehouseId, isolated.skuId, locations.storageAId]
  );

  assert.equal(updatedBalance.rows[0]?.quantity, 4);

  const movementMetadata = await query<{ metadata: { inventorySessionId: string; inventoryLineId: string } }>(
    `
      SELECT metadata
      FROM movements
      WHERE warehouse_id = $1
        AND type = 'count'
        AND metadata ->> 'inventorySessionId' = $2
      ORDER BY created_at DESC
      LIMIT 1
    `,
    [isolated.context.warehouseId, sessionId]
  );

  assert.equal(movementMetadata.rows[0]?.metadata.inventorySessionId, sessionId);
  assert.equal(movementMetadata.rows[0]?.metadata.inventoryLineId, lineId);

  const secondClose = await fetchJson<{ error: string }>(`/inventory/sessions/${sessionId}/close`, owner.token, {
    method: "POST",
    body: JSON.stringify({})
  });

  assert.equal(secondClose.response.status, 400);
  assert.match(secondClose.payload.error, /Закрыть можно только/i);
});

test("task-based inventory session forms discrepancy and exposes it in discrepancy feed", async () => {
  await waitForApi();
  const owner = await login("admin@sklad.local", "demo1234");
  const locations = await getLocationIds();
  const isolated = await createSkuWithBalance(9, locations.storageBId);

  const createdTask = await fetchJson<{ id: string }>("/tasks", owner.token, {
    method: "POST",
    body: JSON.stringify({
      type: "count",
      title: `Пересчитать ${isolated.skuCode}`,
      note: "Task-based inventory session",
      priority: "normal",
      skuId: isolated.skuId,
      sourceLocationId: locations.storageBId,
      plannedQuantity: 9
    })
  });

  assert.equal(createdTask.response.status, 201);

  const createdSession = await fetchJson<{ id: string }>("/inventory/sessions", owner.token, {
    method: "POST",
    body: JSON.stringify({
      title: `Task inventory ${isolated.skuCode}`,
      note: "Проверка task-based scope",
      sessionType: "cycle",
      scopeKind: "tasks",
      taskIds: [createdTask.payload.id]
    })
  });

  assert.equal(createdSession.response.status, 201);

  const sessionId = createdSession.payload.id;

  const start = await fetchJson<{ ok: true }>(`/inventory/sessions/${sessionId}/start`, owner.token, {
    method: "POST",
    body: JSON.stringify({})
  });
  assert.equal(start.response.status, 200);

  const detail = await fetchJson<{
    lines: Array<{ id: string; systemQuantity: number; deltaQuantity: number }>;
  }>(`/inventory/sessions/${sessionId}`, owner.token);

  assert.equal(detail.payload.lines.length, 1);
  assert.equal(detail.payload.lines[0]?.systemQuantity, 9);

  const counted = await fetchJson<{ ok: true }>(
    `/inventory/sessions/${sessionId}/lines/${detail.payload.lines[0]!.id}/count`,
    owner.token,
    {
      method: "POST",
      body: JSON.stringify({
        countedQuantity: 12,
        note: "Фактический остаток выше системного"
      })
    }
  );
  assert.equal(counted.response.status, 200);

  const close = await fetchJson<{ ok: true }>(`/inventory/sessions/${sessionId}/close`, owner.token, {
    method: "POST",
    body: JSON.stringify({})
  });
  assert.equal(close.response.status, 200);

  const discrepancyFeed = await fetchJson<
    Array<{ sessionId: string; deltaQuantity: number; countedQuantity: number; systemQuantity: number }>
  >("/inventory/discrepancies", owner.token);

  const discrepancyLine = discrepancyFeed.payload.find((item) => item.sessionId === sessionId);
  assert.ok(discrepancyLine);
  assert.equal(discrepancyLine?.systemQuantity, 9);
  assert.equal(discrepancyLine?.countedQuantity, 12);
  assert.equal(discrepancyLine?.deltaQuantity, 3);

  const dashboard = await fetchJson<{ stats: { discrepancyLines: number } }>("/dashboard", owner.token);
  assert.ok(dashboard.payload.stats.discrepancyLines >= 1);
});
