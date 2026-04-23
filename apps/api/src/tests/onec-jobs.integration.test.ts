import assert from "node:assert/strict";
import http from "node:http";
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

async function login(email: string, password: string) {
  const response = await fetch(`${apiBaseUrl}/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify({ email, password })
  });

  assert.equal(response.status, 200);
  return (await response.json()) as { token: string; user: { id: string } };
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

async function updateEndpoint(
  token: string,
  payload: {
    baseUrl?: string | null;
    status?: "active" | "inactive";
    settings?: Record<string, unknown>;
  }
) {
  const response = await fetch(`${apiBaseUrl}/integrations/onec/endpoint`, {
    method: "PATCH",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify(payload)
  });

  assert.equal(response.status, 200);
  return response.json();
}

async function createSku(token: string, skuCode: string, barcode: string) {
  const response = await fetch(`${apiBaseUrl}/skus`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      skuCode,
      barcode,
      name: `1C export ${skuCode}`,
      unit: "шт",
      reorderPoint: 1
    })
  });

  assert.equal(response.status, 201);
  return (await response.json()) as { id: string };
}

after(async () => {
  await pool.end();
});

test("onec catalog and document imports support alias mapping and create warehouse tasks", async () => {
  await waitForApi();
  const owner = await login("admin@sklad.local", "demo1234");

  await updateEndpoint(owner.token, {
    baseUrl: null,
    status: "active",
    settings: {
      transport: "mock",
      fieldAliases: {
        catalog: {
          externalId: ["Ref"],
          skuCode: ["Code"],
          barcode: ["EAN13"],
          name: ["Description"],
          unit: ["Unit"],
          reorderPoint: ["MinBalance"]
        }
      }
    }
  });

  const suffix = crypto.randomUUID().slice(0, 6).toUpperCase();
  const skuCode = `1C-${suffix}`;
  const barcode = `46070009${suffix.replace(/[^0-9]/g, "1").padEnd(5, "7").slice(0, 5)}`;

  const catalogResponse = await fetch(`${apiBaseUrl}/integrations/onec/catalog`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      items: [
        {
          Ref: `CAT-${suffix}`,
          Code: skuCode,
          EAN13: barcode,
          Description: `SKU ${suffix} from 1C`,
          Unit: "шт",
          MinBalance: 4
        }
      ]
    })
  });

  assert.equal(catalogResponse.status, 201);
  const catalogPayload = (await catalogResponse.json()) as {
    status: string;
    responsePayload: {
      summary: { accepted: number; rejected: number };
      imported: Array<{ skuCode: string }>;
    };
  };

  assert.equal(catalogPayload.status, "completed");
  assert.equal(catalogPayload.responsePayload.summary.accepted, 1);
  assert.equal(catalogPayload.responsePayload.summary.rejected, 0);
  assert.equal(catalogPayload.responsePayload.imported[0]?.skuCode, skuCode);

  const documentNumber = `UPD-${suffix}`;
  const documentsResponse = await fetch(`${apiBaseUrl}/integrations/onec/documents`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      items: [
        {
          externalId: `DOC-${suffix}`,
          documentNumber,
          documentDate: "2026-04-23",
          documentType: "receipt",
          skuCode,
          quantity: 3,
          targetLocationCode: "RCV-01",
          counterparty: "1C supplier"
        }
      ]
    })
  });

  assert.equal(documentsResponse.status, 201);
  const documentsPayload = (await documentsResponse.json()) as {
    status: string;
    responsePayload: {
      summary: { accepted: number; rejected: number };
      created: Array<{ taskId: string }>;
    };
  };

  assert.equal(documentsPayload.status, "completed");
  assert.equal(documentsPayload.responsePayload.summary.accepted, 1);
  assert.equal(documentsPayload.responsePayload.summary.rejected, 0);
  assert.ok(typeof documentsPayload.responsePayload.created[0]?.taskId === "string");

  const storedTask = await query<{ id: string }>(
    `
      SELECT id
      FROM tasks
      WHERE warehouse_id = (SELECT warehouse_id FROM users WHERE email = 'admin@sklad.local' LIMIT 1)
        AND metadata ->> 'documentNumber' = $1
      LIMIT 1
    `,
    [documentNumber]
  );

  assert.equal(storedTask.rows[0]?.id, documentsPayload.responsePayload.created[0]?.taskId);
});

test("onec fact export retries transient connector failures and supports manual resend", async () => {
  await waitForApi();
  const owner = await login("admin@sklad.local", "demo1234");
  const locations = await getLocationIds();
  const suffix = crypto.randomUUID().slice(0, 6).toUpperCase();
  const skuCode = `FACT-${suffix}`;
  const barcode = `46079999${suffix.replace(/[^0-9]/g, "2").padEnd(5, "8").slice(0, 5)}`;
  const attempts = { count: 0 };

  const server = http.createServer((req, res) => {
    if (req.method !== "POST" || req.url !== "/exchange/facts") {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "not found" }));
      return;
    }

    attempts.count += 1;

    if (attempts.count <= 2) {
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "temporary outage" }));
      return;
    }

    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ accepted: true, batch: attempts.count }));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;

  try {
    await updateEndpoint(owner.token, {
      baseUrl: `http://host.docker.internal:${port}`,
      status: "active",
      settings: {
        transport: "http_service",
        autoRetryLimit: 1,
        paths: {
          factsExport: "/exchange/facts"
        }
      }
    });

    const sku = await createSku(owner.token, skuCode, barcode);
    const since = new Date().toISOString();

    const operationResponse = await fetch(`${apiBaseUrl}/operations`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${owner.token}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        type: "receive",
        skuId: sku.id,
        targetLocationId: locations.receivingId,
        quantity: 2,
        documentNumber: `FACT-DOC-${suffix}`,
        documentDate: "2026-04-23",
        counterparty: "1C export test",
        clientOperationId: crypto.randomUUID()
      })
    });

    assert.equal(operationResponse.status, 201);

    const exportResponse = await fetch(`${apiBaseUrl}/integrations/onec/facts/export`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${owner.token}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        since,
        limit: 50,
        includeInventoryAdjustments: true
      })
    });

    assert.equal(exportResponse.status, 201);
    const exportPayload = (await exportResponse.json()) as {
      id: string;
      status: string;
      attempts: number;
      deadLetter: boolean;
      lastErrorCode: string | null;
    };

    assert.equal(exportPayload.status, "failed");
    assert.equal(exportPayload.deadLetter, true);
    assert.equal(exportPayload.attempts, 2);
    assert.equal(exportPayload.lastErrorCode, "connector_remote_error");

    const retryResponse = await fetch(`${apiBaseUrl}/integrations/jobs/${exportPayload.id}/retry`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${owner.token}`
      }
    });

    assert.equal(retryResponse.status, 200);
    const retryPayload = (await retryResponse.json()) as {
      status: string;
      attempts: number;
      responsePayload: {
        summary: { factsSent: number };
        delivery: { remoteStatus: number };
      };
    };

    assert.equal(retryPayload.status, "completed");
    assert.equal(retryPayload.attempts, 3);
    assert.ok(retryPayload.responsePayload.summary.factsSent >= 1);
    assert.equal(retryPayload.responsePayload.delivery.remoteStatus, 200);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});
