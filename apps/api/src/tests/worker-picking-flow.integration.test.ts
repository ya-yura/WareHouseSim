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

      if (response.ok && Number(dbReady.rows[0]?.migrations ?? 0) >= 5) {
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
  return (await response.json()) as {
    token: string;
    user: {
      id: string;
      email: string;
      role: "owner" | "admin" | "worker";
    };
  };
}

async function createWorkerPickFixture() {
  const suffix = crypto.randomUUID().slice(0, 8).toUpperCase();
  const workerContext = await query<{
    tenant_id: string;
    warehouse_id: string;
    worker_id: string;
  }>(
    `
      SELECT
        tenant_id::text AS tenant_id,
        warehouse_id::text AS warehouse_id,
        id::text AS worker_id
      FROM users
      WHERE email = 'worker@sklad.local'
      LIMIT 1
    `
  );
  const adminContext = await query<{ admin_id: string }>(
    `
      SELECT id::text AS admin_id
      FROM users
      WHERE email = 'lead@sklad.local'
      LIMIT 1
    `
  );

  const skuId = crypto.randomUUID();
  const skuCode = `PICK-${suffix}`;
  const barcode = `PICK-${suffix}`;
  const tenantId = workerContext.rows[0]!.tenant_id;
  const warehouseId = workerContext.rows[0]!.warehouse_id;
  const workerId = workerContext.rows[0]!.worker_id;
  const adminId = adminContext.rows[0]!.admin_id;

  const locations = await query<{ code: string; id: string }>(
    `
      SELECT code, id
      FROM locations
      WHERE code IN ('A-01-01', 'PACK-01')
    `
  );

  const storageId = locations.rows.find((row) => row.code === "A-01-01")!.id;
  const packId = locations.rows.find((row) => row.code === "PACK-01")!.id;

  await query(
    `
      INSERT INTO skus (id, tenant_id, warehouse_id, sku_code, barcode, name, unit, reorder_point, active, markable)
      VALUES ($1, $2, $3, $4, $5, $6, 'шт', 0, TRUE, FALSE)
    `,
    [skuId, tenantId, warehouseId, skuCode, barcode, `Pick SKU ${suffix}`]
  );

  await query(
    `
      INSERT INTO sku_barcodes (tenant_id, warehouse_id, sku_id, code, kind, is_primary)
      VALUES ($1, $2, $3, $4, 'code128', TRUE)
    `,
    [tenantId, warehouseId, skuId, barcode]
  );

  await query(
    `
      INSERT INTO stock_balances (tenant_id, warehouse_id, sku_id, location_id, quantity)
      VALUES ($1, $2, $3, $4, 8)
    `,
    [tenantId, warehouseId, skuId, storageId]
  );

  return {
    skuId,
    skuCode,
    barcode,
    storageId,
    packId,
    workerId,
    adminId
  };
}

after(async () => {
  await pool.end();
});

test("worker can start pick task, confirm item and complete task with stock update", async () => {
  await waitForApi();

  const owner = await login("admin@sklad.local", "demo1234");
  const worker = await login("worker@sklad.local", "demo1234");
  const fixture = await createWorkerPickFixture();

  const createTaskResponse = await fetch(`${apiBaseUrl}/tasks`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "pick",
      title: `Собрать ${fixture.skuCode}`,
      note: "Stage 07 worker flow",
      priority: "high",
      skuId: fixture.skuId,
      sourceLocationId: fixture.storageId,
      targetLocationId: fixture.packId,
      plannedQuantity: 3,
      assignedTo: fixture.workerId
    })
  });

  assert.equal(createTaskResponse.status, 201);
  const createdTask = (await createTaskResponse.json()) as { id: string };

  const startTaskResponse = await fetch(`${apiBaseUrl}/tasks/${createdTask.id}/status`, {
    method: "PATCH",
    headers: {
      authorization: `Bearer ${worker.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      status: "in_progress"
    })
  });

  assert.equal(startTaskResponse.status, 200);

  const bootstrapResponse = await fetch(`${apiBaseUrl}/worker/bootstrap`, {
    headers: {
      authorization: `Bearer ${worker.token}`
    }
  });

  assert.equal(bootstrapResponse.status, 200);
  const bootstrap = (await bootstrapResponse.json()) as {
    tasks: Array<{ id: string; status: string; remainingQuantity: number }>;
  };
  const bootstrapTask = bootstrap.tasks.find((task) => task.id === createdTask.id);
  assert.equal(bootstrapTask?.status, "in_progress");
  assert.equal(bootstrapTask?.remainingQuantity, 3);

  const operationResponse = await fetch(`${apiBaseUrl}/operations`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${worker.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "pick",
      taskId: createdTask.id,
      barcode: fixture.barcode,
      quantity: 3,
      clientOperationId: crypto.randomUUID()
    })
  });

  assert.equal(operationResponse.status, 201);
  const operationPayload = (await operationResponse.json()) as {
    movementId: string;
    taskState: { status: string; completedQuantity: number; plannedQuantity: number };
    sku: { skuCode: string };
  };

  assert.equal(operationPayload.sku.skuCode, fixture.skuCode);
  assert.equal(operationPayload.taskState.status, "completed");
  assert.equal(operationPayload.taskState.completedQuantity, 3);
  assert.equal(operationPayload.taskState.plannedQuantity, 3);

  const taskState = await query<{ status: string; completed_quantity: number; assigned_to: string | null }>(
    `
      SELECT status, completed_quantity, assigned_to
      FROM tasks
      WHERE id = $1
    `,
    [createdTask.id]
  );

  assert.equal(taskState.rows[0]?.status, "completed");
  assert.equal(taskState.rows[0]?.completed_quantity, 3);
  assert.equal(taskState.rows[0]?.assigned_to, fixture.workerId);

  const balances = await query<{ location_id: string; quantity: number }>(
    `
      SELECT location_id, quantity
      FROM stock_balances
      WHERE sku_id = $1
        AND location_id = ANY($2::uuid[])
    `,
    [fixture.skuId, [fixture.storageId, fixture.packId]]
  );

  assert.equal(balances.rows.find((row) => row.location_id === fixture.storageId)?.quantity, 5);
  assert.equal(balances.rows.find((row) => row.location_id === fixture.packId)?.quantity, 3);

  const movementRow = await query<{ task_id: string | null; performed_by: string; type: string }>(
    `
      SELECT task_id, performed_by, type
      FROM movements
      WHERE id = $1
    `,
    [operationPayload.movementId]
  );

  assert.equal(movementRow.rows[0]?.task_id, createdTask.id);
  assert.equal(movementRow.rows[0]?.performed_by, worker.user.id);
  assert.equal(movementRow.rows[0]?.type, "pick");
});

test("worker role restrictions protect task cancellation and чужие задания", async () => {
  await waitForApi();

  const owner = await login("admin@sklad.local", "demo1234");
  const worker = await login("worker@sklad.local", "demo1234");
  const fixture = await createWorkerPickFixture();

  const ownTaskResponse = await fetch(`${apiBaseUrl}/tasks`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "pick",
      title: `Моя задача ${fixture.skuCode}`,
      note: "Нельзя отменять worker-ролью",
      priority: "normal",
      skuId: fixture.skuId,
      sourceLocationId: fixture.storageId,
      targetLocationId: fixture.packId,
      plannedQuantity: 1,
      assignedTo: fixture.workerId
    })
  });

  assert.equal(ownTaskResponse.status, 201);
  const ownTask = (await ownTaskResponse.json()) as { id: string };

  const cancelResponse = await fetch(`${apiBaseUrl}/tasks/${ownTask.id}/status`, {
    method: "PATCH",
    headers: {
      authorization: `Bearer ${worker.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      status: "cancelled"
    })
  });

  assert.equal(cancelResponse.status, 403);
  const cancelPayload = (await cancelResponse.json()) as { error: string };
  assert.match(cancelPayload.error, /не может отменять/i);

  const foreignTaskResponse = await fetch(`${apiBaseUrl}/tasks`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "pick",
      title: `Чужая задача ${fixture.skuCode}`,
      note: "Назначена администратору",
      priority: "normal",
      skuId: fixture.skuId,
      sourceLocationId: fixture.storageId,
      targetLocationId: fixture.packId,
      plannedQuantity: 1,
      assignedTo: fixture.adminId
    })
  });

  assert.equal(foreignTaskResponse.status, 201);
  const foreignTask = (await foreignTaskResponse.json()) as { id: string };

  const startForeignResponse = await fetch(`${apiBaseUrl}/tasks/${foreignTask.id}/status`, {
    method: "PATCH",
    headers: {
      authorization: `Bearer ${worker.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      status: "in_progress"
    })
  });

  assert.equal(startForeignResponse.status, 403);
  const foreignPayload = (await startForeignResponse.json()) as { error: string };
  assert.match(foreignPayload.error, /чужого задания/i);
});
