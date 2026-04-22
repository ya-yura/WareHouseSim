import assert from "node:assert/strict";
import crypto from "node:crypto";
import test, { after } from "node:test";
import { pool, query } from "../db";

const apiBaseUrl = process.env.API_URL ?? "http://localhost:4000/api";

function cookieFromResponse(response: Response) {
  const setCookie = response.headers.get("set-cookie");
  return setCookie ? setCookie.split(";")[0] : "";
}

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

      if (response.ok && Number(dbReady.rows[0]?.migrations ?? 0) >= 3) {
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
  const payload = (await response.json()) as { token: string; user: { email: string; role: string } };
  return {
    ...payload,
    cookie: cookieFromResponse(response)
  };
}

after(async () => {
  await pool.end();
});

test("preview and import accept valid SKU rows while rejecting invalid ones", async () => {
  await waitForApi();
  const owner = await login("admin@sklad.local", "demo1234");
  const suffix = crypto.randomUUID().slice(0, 8).toUpperCase();

  const rows = [
    {
      lineNumber: 2,
      skuCode: `NEW-${suffix}`,
      barcode: `NEW-${suffix}`,
      barcodes: [`NEW-${suffix}-ALT`],
      name: `Новый товар ${suffix}`,
      unit: "шт",
      reorderPoint: 7
    },
    {
      lineNumber: 3,
      skuCode: "BOX-001",
      barcode: "4607000010011",
      barcodes: [`BOX-${suffix}-ALT`],
      name: `Коробка S ${suffix}`,
      unit: "шт",
      reorderPoint: 21
    },
    {
      lineNumber: 4,
      skuCode: `BAD-${suffix}`,
      barcode: "4607000010028",
      barcodes: [],
      name: `Плохой товар ${suffix}`,
      unit: "ящик",
      reorderPoint: 3
    }
  ];

  const previewResponse = await fetch(`${apiBaseUrl}/skus/import/preview`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({ rows })
  });

  assert.equal(previewResponse.status, 200);
  const preview = (await previewResponse.json()) as {
    summary: { total: number; ready: number; rejected: number; create: number; update: number };
    rows: Array<{ lineNumber: number; status: string; mode: string; errors: Array<{ message: string }> }>;
  };

  assert.equal(preview.summary.total, 3);
  assert.equal(preview.summary.ready, 2);
  assert.equal(preview.summary.rejected, 1);
  assert.equal(preview.summary.create, 1);
  assert.equal(preview.summary.update, 1);
  assert.equal(preview.rows.find((row) => row.lineNumber === 4)?.status, "rejected");
  assert.ok(preview.rows.find((row) => row.lineNumber === 4)?.errors.length);

  const importResponse = await fetch(`${apiBaseUrl}/skus/import`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({ rows })
  });

  assert.equal(importResponse.status, 200);
  const imported = (await importResponse.json()) as {
    summary: { accepted: number; rejected: number; create: number; update: number };
  };

  assert.equal(imported.summary.accepted, 2);
  assert.equal(imported.summary.rejected, 1);
  assert.equal(imported.summary.create, 1);
  assert.equal(imported.summary.update, 1);

  const createdSku = await query<{ name: string; reorder_point: number }>(
    `
      SELECT name, reorder_point
      FROM skus
      WHERE sku_code = $1
      LIMIT 1
    `,
    [`NEW-${suffix}`]
  );

  assert.equal(createdSku.rows[0]?.name, `Новый товар ${suffix}`);
  assert.equal(createdSku.rows[0]?.reorder_point, 7);

  const updatedSku = await query<{ name: string; reorder_point: number }>(
    `
      SELECT name, reorder_point
      FROM skus
      WHERE sku_code = 'BOX-001'
      LIMIT 1
    `
  );

  assert.equal(updatedSku.rows[0]?.name, `Коробка S ${suffix}`);
  assert.equal(updatedSku.rows[0]?.reorder_point, 21);
});

test("preview refuses duplicate and bad master-data rows", async () => {
  await waitForApi();
  const owner = await login("admin@sklad.local", "demo1234");
  const suffix = crypto.randomUUID().slice(0, 8).toUpperCase();

  const rows = [
    {
      lineNumber: 2,
      skuCode: `BADUNIT-${suffix}`,
      barcode: `BADUNIT-${suffix}`,
      barcodes: [],
      name: `Неверная единица ${suffix}`,
      unit: "ящик",
      reorderPoint: 1
    },
    {
      lineNumber: 3,
      skuCode: `DUP-${suffix}`,
      barcode: "4607000010035",
      barcodes: [],
      name: `Конфликт штрихкода ${suffix}`,
      unit: "шт",
      reorderPoint: 2
    }
  ];

  const previewResponse = await fetch(`${apiBaseUrl}/skus/import/preview`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({ rows })
  });

  assert.equal(previewResponse.status, 200);
  const preview = (await previewResponse.json()) as {
    summary: { total: number; ready: number; rejected: number };
    rows: Array<{ lineNumber: number; status: string; errors: Array<{ message: string }> }>;
    errorReportCsv: string;
  };

  assert.equal(preview.summary.total, 2);
  assert.equal(preview.summary.ready, 0);
  assert.equal(preview.summary.rejected, 2);
  assert.ok(preview.rows.every((row) => row.status === "rejected"));
  assert.ok(preview.rows.some((row) => row.errors.some((error) => error.message.includes("единица"))));
  assert.ok(preview.rows.some((row) => row.errors.some((error) => error.message.includes("Штрихкод"))));
  assert.ok(preview.errorReportCsv.includes("reasons"));
});
