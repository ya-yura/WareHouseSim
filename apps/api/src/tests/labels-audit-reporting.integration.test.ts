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

      if (response.ok && Number(dbReady.rows[0]?.migrations ?? 0) >= 7) {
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

async function getReceivingLocationId() {
  const result = await query<{ id: string }>(
    `
      SELECT id
      FROM locations
      WHERE code = 'RCV-01'
      LIMIT 1
    `
  );

  return result.rows[0]!.id;
}

async function createIsolatedSku() {
  const suffix = crypto.randomUUID().slice(0, 8).toUpperCase();
  const context = await getWarehouseContext();
  const skuId = crypto.randomUUID();
  const skuCode = `LBL-${suffix}`;
  const barcode = `LBL-${suffix}`;

  await query(
    `
      INSERT INTO skus (id, tenant_id, warehouse_id, sku_code, barcode, name, unit, reorder_point, active, markable)
      VALUES ($1, $2, $3, $4, $5, $6, 'шт', 0, TRUE, FALSE)
    `,
    [skuId, context.tenantId, context.warehouseId, skuCode, barcode, `Label SKU ${suffix}`]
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
    skuCode
  };
}

after(async () => {
  await pool.end();
});

test("label PDF generation stores downloadable artifacts for A4 and A6", async () => {
  await waitForApi();
  const owner = await login("admin@sklad.local", "demo1234");
  const sku = await createIsolatedSku();

  const a4Response = await fetch(`${apiBaseUrl}/labels`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      title: `A4 labels ${sku.skuCode}`,
      format: "A4",
      skuIds: [sku.skuId],
      copies: 2
    })
  });

  assert.equal(a4Response.status, 201);
  const a4Artifact = (await a4Response.json()) as { id: string; kind: string; filename: string; byteSize: number };
  assert.equal(a4Artifact.kind, "label_pdf");
  assert.ok(a4Artifact.byteSize > 100);

  const a6Response = await fetch(`${apiBaseUrl}/labels`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      title: `A6 labels ${sku.skuCode}`,
      format: "A6",
      skuIds: [sku.skuId],
      copies: 1
    })
  });

  assert.equal(a6Response.status, 201);
  const a6Artifact = (await a6Response.json()) as { id: string; filename: string };

  const listResponse = await fetch(`${apiBaseUrl}/artifacts?kind=label_pdf&limit=20`, {
    headers: {
      authorization: `Bearer ${owner.token}`
    }
  });
  assert.equal(listResponse.status, 200);
  const listed = (await listResponse.json()) as Array<{ id: string }>;
  assert.ok(listed.some((item) => item.id === a4Artifact.id));
  assert.ok(listed.some((item) => item.id === a6Artifact.id));

  const downloadResponse = await fetch(`${apiBaseUrl}/artifacts/${a4Artifact.id}/download`, {
    headers: {
      authorization: `Bearer ${owner.token}`
    }
  });
  assert.equal(downloadResponse.status, 200);
  assert.match(downloadResponse.headers.get("content-type") ?? "", /application\/pdf/i);
  const pdfBuffer = Buffer.from(await downloadResponse.arrayBuffer());
  assert.ok(pdfBuffer.byteLength > 100);
  assert.equal(pdfBuffer.toString("utf-8", 0, 8), "%PDF-1.4");

  const repeatedDownload = await fetch(`${apiBaseUrl}/artifacts/${a4Artifact.id}/download`, {
    headers: {
      authorization: `Bearer ${owner.token}`
    }
  });
  assert.equal(repeatedDownload.status, 200);
});

test("audit filters find warehouse operation by user, sku and document number", async () => {
  await waitForApi();
  const owner = await login("admin@sklad.local", "demo1234");
  const sku = await createIsolatedSku();
  const receivingLocationId = await getReceivingLocationId();
  const documentNumber = `DOC-${sku.skuCode}`;

  const receiveResponse = await fetch(`${apiBaseUrl}/operations`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      type: "receive",
      skuId: sku.skuId,
      targetLocationId: receivingLocationId,
      quantity: 4,
      documentNumber,
      documentDate: "2026-04-23",
      counterparty: "Тестовый поставщик",
      clientOperationId: crypto.randomUUID()
    })
  });

  assert.equal(receiveResponse.status, 201);

  const auditResponse = await fetch(
    `${apiBaseUrl}/audit?actorUserId=${owner.user.id}&action=created&skuQuery=${encodeURIComponent(sku.skuCode)}&documentNumber=${documentNumber}`,
    {
      headers: {
        authorization: `Bearer ${owner.token}`
      }
    }
  );

  assert.equal(auditResponse.status, 200);
  const auditRows = (await auditResponse.json()) as Array<{
    entityType: string;
    action: string;
    skuCode: string | null;
    documentNumber: string | null;
  }>;

  const movementAudit = auditRows.find((row) => row.entityType === "movement");
  assert.ok(movementAudit);
  assert.equal(movementAudit?.action, "created");
  assert.equal(movementAudit?.skuCode, sku.skuCode);
  assert.equal(movementAudit?.documentNumber, documentNumber);

  const exportResponse = await fetch(
    `${apiBaseUrl}/audit/export?actorUserId=${owner.user.id}&action=created&skuQuery=${encodeURIComponent(sku.skuCode)}&documentNumber=${documentNumber}`,
    {
      headers: {
        authorization: `Bearer ${owner.token}`
      }
    }
  );

  assert.equal(exportResponse.status, 200);
  const csv = await exportResponse.text();
  assert.match(csv, new RegExp(documentNumber));
  assert.match(csv, new RegExp(sku.skuCode));
});
