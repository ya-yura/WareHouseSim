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

      if (response.ok && Number(dbReady.rows[0]?.migrations ?? 0) >= 4) {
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

async function createIsolatedSku() {
  const suffix = crypto.randomUUID().slice(0, 8).toUpperCase();
  const warehouse = await query<{ tenant_id: string; warehouse_id: string }>(
    `
      SELECT tenant_id, warehouse_id
      FROM users
      WHERE email = 'admin@sklad.local'
      LIMIT 1
    `
  );

  const skuId = crypto.randomUUID();
  const skuCode = `INB-${suffix}`;
  const barcode = `INB-${suffix}`;
  const tenantId = warehouse.rows[0]!.tenant_id;
  const warehouseId = warehouse.rows[0]!.warehouse_id;

  await query(
    `
      INSERT INTO skus (id, tenant_id, warehouse_id, sku_code, barcode, name, unit, reorder_point, active, markable)
      VALUES ($1, $2, $3, $4, $5, $6, 'шт', 0, TRUE, FALSE)
    `,
    [skuId, tenantId, warehouseId, skuCode, barcode, `Inbound SKU ${suffix}`]
  );

  await query(
    `
      INSERT INTO sku_barcodes (tenant_id, warehouse_id, sku_id, code, kind, is_primary)
      VALUES ($1, $2, $3, $4, 'code128', TRUE)
    `,
    [tenantId, warehouseId, skuId, barcode]
  );

  return {
    skuId,
    skuCode,
    barcode,
    warehouseId
  };
}

async function getLocationIds() {
  const result = await query<{ code: string; id: string }>(
    `
      SELECT code, id
      FROM locations
      WHERE code IN ('RCV-01', 'A-01-01', 'A-01-02')
    `
  );

  return {
    receivingId: result.rows.find((row) => row.code === "RCV-01")!.id,
    storageAId: result.rows.find((row) => row.code === "A-01-01")!.id,
    storageBId: result.rows.find((row) => row.code === "A-01-02")!.id
  };
}

after(async () => {
  await pool.end();
});

test("receipt by document, putaway and idempotent move keep stock, movements and audit aligned", async () => {
  await waitForApi();
  const owner = await login("admin@sklad.local", "demo1234");
  const sku = await createIsolatedSku();
  const locations = await getLocationIds();

  const receiveTaskResponse = await fetch(`${apiBaseUrl}/tasks`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "receive",
      title: `Принять ${sku.skuCode}`,
      note: "Приемка по УПД",
      priority: "high",
      skuId: sku.skuId,
      targetLocationId: locations.receivingId,
      plannedQuantity: 9,
      documentNumber: `UPD-${sku.skuCode}`,
      documentDate: "2026-04-22",
      counterparty: "Тестовый поставщик",
      sourceLabel: "Рампа 3"
    })
  });

  assert.equal(receiveTaskResponse.status, 201);
  const receiveTask = (await receiveTaskResponse.json()) as { id: string };

  const receiveKey = crypto.randomUUID();
  const receiveResponse = await fetch(`${apiBaseUrl}/operations`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "receive",
      taskId: receiveTask.id,
      quantity: 9,
      clientOperationId: receiveKey
    })
  });

  assert.equal(receiveResponse.status, 201);
  const received = (await receiveResponse.json()) as {
    movementId: string;
    taskState: { status: string; completedQuantity: number };
    sku: { skuCode: string };
  };

  assert.equal(received.taskState.status, "completed");
  assert.equal(received.taskState.completedQuantity, 9);
  assert.equal(received.sku.skuCode, sku.skuCode);

  const receivedMovement = await query<{ metadata: { receipt: { receiptMode: string; documentNumber: string } } }>(
    `
      SELECT metadata
      FROM movements
      WHERE id = $1
    `,
    [received.movementId]
  );

  assert.equal(receivedMovement.rows[0]?.metadata.receipt.receiptMode, "document");
  assert.equal(receivedMovement.rows[0]?.metadata.receipt.documentNumber, `UPD-${sku.skuCode}`);

  const putawayTaskResponse = await fetch(`${apiBaseUrl}/tasks`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "putaway",
      title: `Разместить ${sku.skuCode}`,
      note: "Из приемки в хранение",
      priority: "normal",
      skuId: sku.skuId,
      sourceLocationId: locations.receivingId,
      targetLocationId: locations.storageAId,
      plannedQuantity: 6
    })
  });

  assert.equal(putawayTaskResponse.status, 201);
  const putawayTask = (await putawayTaskResponse.json()) as { id: string };

  const putawayResponse = await fetch(`${apiBaseUrl}/operations`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "putaway",
      taskId: putawayTask.id,
      quantity: 6,
      clientOperationId: crypto.randomUUID()
    })
  });

  assert.equal(putawayResponse.status, 201);

  const moveKey = crypto.randomUUID();
  const moveResponse = await fetch(`${apiBaseUrl}/operations`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "transfer",
      skuId: sku.skuId,
      sourceLocationId: locations.storageAId,
      targetLocationId: locations.storageBId,
      quantity: 2,
      clientOperationId: moveKey
    })
  });

  assert.equal(moveResponse.status, 201);

  const replayedMove = await fetch(`${apiBaseUrl}/operations`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "transfer",
      skuId: sku.skuId,
      sourceLocationId: locations.storageAId,
      targetLocationId: locations.storageBId,
      quantity: 2,
      clientOperationId: moveKey
    })
  });

  assert.equal(replayedMove.status, 200);
  const replayedPayload = (await replayedMove.json()) as { replayed: boolean };
  assert.equal(replayedPayload.replayed, true);

  const balances = await query<{ location_id: string; quantity: number }>(
    `
      SELECT location_id, quantity
      FROM stock_balances
      WHERE sku_id = $1
        AND location_id = ANY($2::uuid[])
    `,
    [sku.skuId, [locations.receivingId, locations.storageAId, locations.storageBId]]
  );

  assert.equal(balances.rows.find((row) => row.location_id === locations.receivingId)?.quantity, 3);
  assert.equal(balances.rows.find((row) => row.location_id === locations.storageAId)?.quantity, 4);
  assert.equal(balances.rows.find((row) => row.location_id === locations.storageBId)?.quantity, 2);

  const moveCount = await query<{ movement_count: string }>(
    `
      SELECT COUNT(*)::text AS movement_count
      FROM movements
      WHERE idempotency_key = $1
    `,
    [moveKey]
  );

  assert.equal(Number(moveCount.rows[0]?.movement_count ?? 0), 1);

  const auditCounts = await query<{ movement_audit: string; task_audit: string }>(
    `
      SELECT
        (SELECT COUNT(*)::text FROM audit_events WHERE entity_type = 'movement' AND action = 'created' AND details ->> 'skuId' = $1) AS movement_audit,
        (SELECT COUNT(*)::text FROM audit_events WHERE entity_type = 'task' AND action = 'progressed') AS task_audit
    `,
    [sku.skuId]
  );

  assert.ok(Number(auditCounts.rows[0]?.movement_audit ?? 0) >= 3);
  assert.ok(Number(auditCounts.rows[0]?.task_audit ?? 0) >= 2);
});

test("ad hoc receipt works without document and negative stock plus completed-task conflicts are blocked", async () => {
  await waitForApi();
  const owner = await login("admin@sklad.local", "demo1234");
  const sku = await createIsolatedSku();
  const locations = await getLocationIds();

  const receiveResponse = await fetch(`${apiBaseUrl}/operations`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "receive",
      skuId: sku.skuId,
      targetLocationId: locations.receivingId,
      quantity: 2,
      clientOperationId: crypto.randomUUID()
    })
  });

  assert.equal(receiveResponse.status, 201);
  const adHocMovementId = ((await receiveResponse.json()) as { movementId: string }).movementId;

  const adHocMovement = await query<{ metadata: { receipt: { receiptMode: string } } }>(
    `
      SELECT metadata
      FROM movements
      WHERE id = $1
    `,
    [adHocMovementId]
  );

  assert.equal(adHocMovement.rows[0]?.metadata.receipt.receiptMode, "ad_hoc");

  const blockedMoveKey = crypto.randomUUID();
  const blockedMove = await fetch(`${apiBaseUrl}/operations`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "transfer",
      skuId: sku.skuId,
      sourceLocationId: locations.receivingId,
      targetLocationId: locations.storageAId,
      quantity: 5,
      clientOperationId: blockedMoveKey
    })
  });

  assert.equal(blockedMove.status, 400);
  const blockedMovePayload = (await blockedMove.json()) as { error: string };
  assert.match(blockedMovePayload.error, /Недостаточно остатка/i);

  const postBlockedBalance = await query<{ quantity: number }>(
    `
      SELECT quantity
      FROM stock_balances
      WHERE sku_id = $1
        AND location_id = $2
    `,
    [sku.skuId, locations.receivingId]
  );

  assert.equal(postBlockedBalance.rows[0]?.quantity, 2);

  const blockedMoveCount = await query<{ movement_count: string }>(
    `
      SELECT COUNT(*)::text AS movement_count
      FROM movements
      WHERE idempotency_key = $1
    `,
    [blockedMoveKey]
  );

  assert.equal(Number(blockedMoveCount.rows[0]?.movement_count ?? 0), 0);

  const taskResponse = await fetch(`${apiBaseUrl}/tasks`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "receive",
      title: `Повторная приемка ${sku.skuCode}`,
      note: "Проверка конфликта статуса",
      priority: "normal",
      skuId: sku.skuId,
      targetLocationId: locations.receivingId,
      plannedQuantity: 1
    })
  });

  assert.equal(taskResponse.status, 201);
  const task = (await taskResponse.json()) as { id: string };

  const completeTask = await fetch(`${apiBaseUrl}/operations`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "receive",
      taskId: task.id,
      quantity: 1,
      clientOperationId: crypto.randomUUID()
    })
  });

  assert.equal(completeTask.status, 201);

  const conflictTask = await fetch(`${apiBaseUrl}/operations`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "receive",
      taskId: task.id,
      quantity: 1,
      clientOperationId: crypto.randomUUID()
    })
  });

  assert.equal(conflictTask.status, 400);
  const conflictPayload = (await conflictTask.json()) as { error: string };
  assert.match(conflictPayload.error, /Конфликт статуса/i);
});
