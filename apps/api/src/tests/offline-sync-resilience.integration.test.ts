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

      if (response.ok && Number(dbReady.rows[0]?.migrations ?? 0) >= 8) {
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
  return (await response.json()) as { token: string; user: { id: string; warehouseId: string } };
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
  const locations = await query<{ code: string; id: string }>(
    `
      SELECT code, id
      FROM locations
      WHERE code IN ('RCV-01', 'A-01-01', 'PACK-01')
    `
  );

  return {
    receivingId: locations.rows.find((row) => row.code === "RCV-01")!.id,
    storageId: locations.rows.find((row) => row.code === "A-01-01")!.id,
    stagingId: locations.rows.find((row) => row.code === "PACK-01")!.id
  };
}

async function createIsolatedSku() {
  const suffix = crypto.randomUUID().slice(0, 8).toUpperCase();
  const context = await getWarehouseContext();
  const skuId = crypto.randomUUID();
  const skuCode = `SYNC-${suffix}`;
  const barcode = `SYNC-${suffix}`;

  await query(
    `
      INSERT INTO skus (id, tenant_id, warehouse_id, sku_code, barcode, name, unit, reorder_point, active, markable)
      VALUES ($1, $2, $3, $4, $5, $6, 'шт', 0, TRUE, FALSE)
    `,
    [skuId, context.tenantId, context.warehouseId, skuCode, barcode, `Sync SKU ${suffix}`]
  );

  await query(
    `
      INSERT INTO sku_barcodes (tenant_id, warehouse_id, sku_id, code, kind, is_primary)
      VALUES ($1, $2, $3, $4, 'code128', TRUE)
    `,
    [context.tenantId, context.warehouseId, skuId, barcode]
  );

  return {
    context,
    skuId,
    skuCode,
    barcode
  };
}

async function seedStock(skuId: string, locationId: string, quantity: number) {
  await query(
    `
      INSERT INTO stock_balances (tenant_id, warehouse_id, sku_id, location_id, quantity)
      SELECT tenant_id, id, $1, $2, $3
      FROM warehouses
      WHERE id = (SELECT warehouse_id FROM users WHERE email = 'admin@sklad.local' LIMIT 1)
      ON CONFLICT (warehouse_id, sku_id, location_id) DO UPDATE
      SET quantity = EXCLUDED.quantity,
          updated_at = NOW()
    `,
    [skuId, locationId, quantity]
  );
}

after(async () => {
  await pool.end();
});

test("offline sync batch applies queued task start and operation on reconnect", async () => {
  await waitForApi();
  const owner = await login("admin@sklad.local", "demo1234");
  const worker = await login("worker@sklad.local", "demo1234");
  const sku = await createIsolatedSku();
  const locations = await getLocationIds();
  await seedStock(sku.skuId, locations.storageId, 1);

  const createTaskResponse = await fetch(`${apiBaseUrl}/tasks`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "pick",
      title: `Offline sync task ${sku.skuCode}`,
      note: "Reconnect scenario",
      priority: "high",
      skuId: sku.skuId,
      sourceLocationId: locations.storageId,
      targetLocationId: locations.stagingId,
      plannedQuantity: 1,
      assignedTo: worker.user.id
    })
  });

  assert.equal(createTaskResponse.status, 201);
  const createdTask = (await createTaskResponse.json()) as { id: string };

  const batchId = crypto.randomUUID();
  const syncResponse = await fetch(`${apiBaseUrl}/sync/batches`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${worker.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      batchId,
      checkpoint: 0,
      device: {
        id: crypto.randomUUID(),
        name: "Integration PWA Worker",
        platform: "web",
        appVersion: "0.3.0-test"
      },
      events: [
        {
          clientEventId: crypto.randomUUID(),
          sequence: 1,
          kind: "task.status.update",
          payload: {
            taskId: createdTask.id,
            status: "in_progress"
          }
        },
        {
          clientEventId: crypto.randomUUID(),
          sequence: 2,
          kind: "operation.execute",
          payload: {
            type: "pick",
            taskId: createdTask.id,
            barcode: sku.barcode,
            quantity: 1,
            clientOperationId: crypto.randomUUID()
          }
        }
      ]
    })
  });

  assert.equal(syncResponse.status, 201);
  const syncPayload = (await syncResponse.json()) as {
    summary: { acked: number; retryable: number };
    checkpoint: { acknowledged: number };
    events: Array<{ status: string }>;
  };

  assert.equal(syncPayload.summary.acked, 2);
  assert.equal(syncPayload.summary.retryable, 0);
  assert.equal(syncPayload.checkpoint.acknowledged, 2);
  assert.equal(syncPayload.events[0]?.status, "acked");
  assert.equal(syncPayload.events[1]?.status, "acked");

  const taskState = await query<{ status: string; completed_quantity: number }>(
    `
      SELECT status, completed_quantity
      FROM tasks
      WHERE id = $1
    `,
    [createdTask.id]
  );

  assert.equal(taskState.rows[0]?.status, "completed");
  assert.equal(taskState.rows[0]?.completed_quantity, 1);

  const syncHistory = await fetch(`${apiBaseUrl}/sync/batches?limit=5`, {
    headers: {
      authorization: `Bearer ${owner.token}`
    }
  });
  assert.equal(syncHistory.status, 200);
  const historyRows = (await syncHistory.json()) as Array<{ id: string }>;
  assert.ok(historyRows.some((row) => row.id === batchId));
});

test("repeated delivery of the same operation is replayed only once", async () => {
  await waitForApi();
  const worker = await login("worker@sklad.local", "demo1234");
  const sku = await createIsolatedSku();
  const locations = await getLocationIds();
  const operationId = crypto.randomUUID();

  const firstBatch = await fetch(`${apiBaseUrl}/sync/batches`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${worker.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      batchId: crypto.randomUUID(),
      checkpoint: 0,
      device: {
        id: crypto.randomUUID(),
        name: "Replay device",
        platform: "web",
        appVersion: "0.3.0-test"
      },
      events: [
        {
          clientEventId: crypto.randomUUID(),
          sequence: 1,
          kind: "operation.execute",
          payload: {
            type: "receive",
            skuId: sku.skuId,
            targetLocationId: locations.receivingId,
            quantity: 2,
            clientOperationId: operationId
          }
        }
      ]
    })
  });

  assert.equal(firstBatch.status, 201);

  const replayBatch = await fetch(`${apiBaseUrl}/sync/batches`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${worker.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      batchId: crypto.randomUUID(),
      checkpoint: 1,
      device: {
        id: crypto.randomUUID(),
        name: "Replay device",
        platform: "web",
        appVersion: "0.3.0-test"
      },
      events: [
        {
          clientEventId: crypto.randomUUID(),
          sequence: 2,
          kind: "operation.execute",
          payload: {
            type: "receive",
            skuId: sku.skuId,
            targetLocationId: locations.receivingId,
            quantity: 2,
            clientOperationId: operationId
          }
        }
      ]
    })
  });

  assert.equal(replayBatch.status, 201);
  const replayPayload = (await replayBatch.json()) as {
    summary: { replayed: number };
    events: Array<{ status: string; replayed: boolean }>;
  };

  assert.equal(replayPayload.summary.replayed, 1);
  assert.equal(replayPayload.events[0]?.status, "replayed");
  assert.equal(replayPayload.events[0]?.replayed, true);

  const movementCount = await query<{ count: string }>(
    `
      SELECT COUNT(*)::text AS count
      FROM movements
      WHERE idempotency_key = $1
    `,
    [operationId]
  );

  assert.equal(Number(movementCount.rows[0]?.count ?? 0), 1);
});
