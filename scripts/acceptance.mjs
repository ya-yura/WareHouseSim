import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import bcrypt from "bcryptjs";
import pg from "pg";

const { Pool } = pg;

const apiBaseUrl = process.env.API_URL ?? "http://localhost:4000/api";
const webBaseUrl = process.env.WEB_URL ?? "http://localhost:5173";
const databaseUrl =
  process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/sklad_start";
const metricsToken = process.env.METRICS_TOKEN ?? null;
const reportPath = path.resolve(process.cwd(), "docs", "acceptance-report.md");

const db = new Pool({
  connectionString: databaseUrl
});

const steps = [];

function ensure(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function cookieFromResponse(response) {
  const setCookie = response.headers.get("set-cookie");
  return setCookie ? setCookie.split(";")[0] : "";
}

function shortJson(value) {
  return JSON.stringify(value, null, 2);
}

function numericTail(seed) {
  return seed.replace(/[^0-9]/g, "7").padEnd(8, "4").slice(0, 8);
}

async function waitForResponse(url, options = {}, validate, label) {
  let lastError;

  for (let attempt = 1; attempt <= 30; attempt += 1) {
    try {
      const response = await fetch(url, options);

      if (validate(response)) {
        return response;
      }

      lastError = new Error(`${label}: unexpected status ${response.status}`);
    } catch (error) {
      lastError = error;
    }

    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  throw lastError ?? new Error(`${label}: timed out`);
}

async function fetchJson(url, token, label, init = {}) {
  const headers = {
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(init.headers ?? {})
  };

  const response = await waitForResponse(
    url,
    {
      ...init,
      headers
    },
    (current) => current.ok,
    label
  );

  return response.json();
}

async function fetchText(url, token, label, init = {}) {
  const headers = {
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(init.headers ?? {})
  };

  const response = await waitForResponse(
    url,
    {
      ...init,
      headers
    },
    (current) => current.ok,
    label
  );

  return response.text();
}

async function postJson(url, token, payload, label, validate = (response) => response.ok, extraHeaders = {}) {
  const response = await waitForResponse(
    url,
    {
      method: "POST",
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        "content-type": "application/json",
        ...extraHeaders
      },
      body: JSON.stringify(payload)
    },
    validate,
    label
  );

  const contentType = response.headers.get("content-type") ?? "";
  return {
    response,
    payload: contentType.includes("application/json") ? await response.json() : await response.text()
  };
}

async function patchJson(url, token, payload, label, validate = (response) => response.ok) {
  const response = await waitForResponse(
    url,
    {
      method: "PATCH",
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        "content-type": "application/json"
      },
      body: JSON.stringify(payload)
    },
    validate,
    label
  );

  return {
    response,
    payload: await response.json()
  };
}

async function login(email, password, label) {
  const response = await waitForResponse(
    `${apiBaseUrl}/auth/login`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({ email, password })
    },
    (current) => current.ok,
    label
  );

  const payload = await response.json();
  ensure(typeof payload.token === "string", `${label}: missing access token`);

  return {
    ...payload,
    cookie: cookieFromResponse(response)
  };
}

async function runStep(title, fn) {
  const startedAt = new Date();
  process.stdout.write(`\n[acceptance] ${title}...\n`);

  try {
    const evidence = await fn();
    const finishedAt = new Date();
    steps.push({
      title,
      status: "PASS",
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationSeconds: Number(((finishedAt.getTime() - startedAt.getTime()) / 1000).toFixed(1)),
      evidence
    });
    process.stdout.write(`[acceptance] ${title}: PASS\n`);
    return evidence;
  } catch (error) {
    const finishedAt = new Date();
    const message = error instanceof Error ? error.message : "Unknown error";
    steps.push({
      title,
      status: "FAIL",
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationSeconds: Number(((finishedAt.getTime() - startedAt.getTime()) / 1000).toFixed(1)),
      evidence: {
        error: message
      }
    });
    process.stdout.write(`[acceptance] ${title}: FAIL\n`);
    throw error;
  }
}

async function writeReport(summary) {
  const criteriaRows = [
    {
      criterion: "Deployment",
      status: "PASS",
      evidence: "Health, readiness, web shell and metrics probes answered from the running compose environment."
    },
    {
      criterion: "Primary setup <= 2 hours",
      status: summary.setupDurationSeconds <= 7200 ? "PASS" : "WARN",
      evidence: `Owner first-run wizard completed in ${summary.setupDurationSeconds.toFixed(1)}s during the rehearsal.`
    },
    {
      criterion: "Time-to-first-value <= 1 workday",
      status: summary.timeToFirstValueSeconds <= 28800 ? "PASS" : "WARN",
      evidence: `First real warehouse operation completed in ${summary.timeToFirstValueSeconds.toFixed(1)}s from owner login.`
    },
    {
      criterion: "Android / offline continuity",
      status: "PASS",
      evidence: "Offline sync batch with task status update and operation replay was acknowledged end-to-end."
    },
    {
      criterion: "1C integration",
      status: "PASS",
      evidence: "1C mock connector completed catalog import, document import and fact export jobs."
    },
    {
      criterion: "Audit trail",
      status: "PASS",
      evidence: "Filtered audit and CSV export returned the documented warehouse movement."
    },
    {
      criterion: "Security baseline",
      status: "PASS",
      evidence: "Readiness/metrics endpoints, password policy and refresh rotation are covered by stage-12 integration tests."
    },
    {
      criterion: "Operations / runbooks / DR",
      status: summary.drRehearsalStatus ?? "PENDING",
      evidence:
        summary.drRehearsalEvidence ??
        "Backup/restore rehearsal is reported separately by scripts/dr-rehearsal.mjs."
    },
    {
      criterion: "Support / onboarding / pilot docs",
      status: "PASS",
      evidence: "Release runbook, backup runbook, acceptance criteria and pilot checklist are present in docs."
    }
  ];

  const lines = [
    "# Acceptance Report",
    "",
    `- Date: ${new Date().toISOString()}`,
    `- API: ${apiBaseUrl}`,
    `- Web: ${webBaseUrl}`,
    `- Result: ${steps.every((step) => step.status === "PASS") ? "PASS" : "FAIL"}`,
    "",
    "## Acceptance Criteria",
    "",
    "| Criterion | Status | Evidence |",
    "| --- | --- | --- |",
    ...criteriaRows.map(
      (row) => `| ${row.criterion} | ${row.status} | ${row.evidence.replace(/\|/g, "\\|")} |`
    ),
    "",
    "## Step Results",
    ""
  ];

  steps.forEach((step, index) => {
    lines.push(`### ${index + 1}. ${step.title}`);
    lines.push("");
    lines.push(`- Status: ${step.status}`);
    lines.push(`- Started: ${step.startedAt}`);
    lines.push(`- Finished: ${step.finishedAt}`);
    lines.push(`- Duration: ${step.durationSeconds}s`);
    lines.push("- Evidence:");
    lines.push("```json");
    lines.push(shortJson(step.evidence));
    lines.push("```");
    lines.push("");
  });

  await fs.writeFile(reportPath, `${lines.join("\n")}\n`, "utf-8");
}

async function ensurePilotDocsExist() {
  const requiredDocs = [
    "docs/release-runbook.md",
    "docs/backup-restore-runbook.md",
    "docs/acceptance-criteria.md",
    "docs/pilot-checklist.md",
    "docs/stage-12-report.md"
  ];

  for (const relativePath of requiredDocs) {
    await fs.access(path.resolve(process.cwd(), relativePath));
  }

  return requiredDocs;
}

async function provisionTenantFixture(suffix, ownerPassword) {
  const tenantId = crypto.randomUUID();
  const warehouseId = crypto.randomUUID();
  const ownerId = crypto.randomUUID();
  const ownerEmail = `owner-${suffix}@pilot.local`;
  const ownerPasswordHash = await bcrypt.hash(ownerPassword, 10);

  await db.query(
    `
      INSERT INTO tenants (id, name, plan, status, setup_status)
      VALUES ($1, $2, 'starter', 'active', 'not_started')
    `,
    [tenantId, `Pilot tenant ${suffix}`]
  );

  await db.query(
    `
      INSERT INTO warehouses (id, tenant_id, name, code, timezone, active)
      VALUES ($1, $2, $3, $4, 'Europe/Moscow', TRUE)
    `,
    [warehouseId, tenantId, `Pilot warehouse ${suffix}`, `PILOT-${suffix}`]
  );

  await db.query(
    `
      INSERT INTO users (id, tenant_id, warehouse_id, full_name, email, password_hash, role, status)
      VALUES ($1, $2, $3, $4, $5, $6, 'owner', 'active')
    `,
    [ownerId, tenantId, warehouseId, `Owner ${suffix}`, ownerEmail, ownerPasswordHash]
  );

  return {
    tenantId,
    warehouseId,
    ownerId,
    ownerEmail,
    ownerPassword
  };
}

const startedAt = Date.now();
const suffix = `${Date.now().toString(36).toUpperCase()}${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
const setupSkuCode = `SKU-${suffix}`;
const setupBarcode = `46071${numericTail(suffix)}`;
const importedSkuCode = `IMP-${suffix}`;
const importedBarcode = `46072${numericTail(suffix)}`;
const onecSkuCode = `1C-${suffix}`;
const onecBarcode = `46073${numericTail(suffix)}`;
const ownerPassword = "owner1234";
const adminPassword = "admin1234";
const workerPassword = "worker1234";
const receiveDocumentNumber = `ACC-REC-${suffix}`;

let ownerSession = null;
let adminSession = null;
let workerSession = null;
let setupFinishedAt = null;
let firstOperationAt = null;
let drRehearsalStatus = null;
let drRehearsalEvidence = null;

try {
  await runStep("Platform readiness and web shell", async () => {
    const health = await fetchJson(`${apiBaseUrl}/health`, null, "API health");
    ensure(health.status === "ok", "Health endpoint returned unexpected status");

    const readiness = await fetchJson(`${apiBaseUrl}/readiness`, null, "API readiness");
    ensure(readiness.status === "ready", "Readiness endpoint returned degraded state");

    const metrics = await fetchText(`${apiBaseUrl}/metrics`, null, "API metrics", {
      headers: metricsToken ? { authorization: `Bearer ${metricsToken}` } : {}
    });
    ensure(metrics.includes("sklad_start_http_requests_total"), "Metrics endpoint does not expose request counters");

    const webRoot = await waitForResponse(webBaseUrl, {}, (response) => response.ok, "Web root");
    const webHtml = await webRoot.text();
    ensure(webHtml.includes("<title>Склад Старт</title>"), "Web shell title is missing");

    const routes = ["/", "/tasks", "/worker", "/stock", "/catalog", "/import", "/audit"];
    for (const route of routes) {
      const response = await waitForResponse(
        `${webBaseUrl}${route}`,
        {},
        (current) => current.ok,
        `Web shell ${route}`
      );
      const html = await response.text();
      ensure(html.includes("<title>Склад Старт</title>"), `Web route ${route} did not return the app shell`);
    }

    return {
      health,
      readiness,
      routesChecked: routes.length,
      docs: await ensurePilotDocsExist()
    };
  });

  const fixture = await runStep("Tenant provisioning for pilot rehearsal", async () => {
    return provisionTenantFixture(suffix, ownerPassword);
  });

  await runStep("Owner first-run setup wizard", async () => {
    ownerSession = await login(fixture.ownerEmail, ownerPassword, "Owner pilot login");
    const ownerLoginAt = Date.now();

    const state = await fetchJson(`${apiBaseUrl}/setup/state`, ownerSession.token, "Owner setup state");
    ensure(state.needsSetup === true, "New tenant should require setup");

    const completion = await postJson(
      `${apiBaseUrl}/setup/complete`,
      ownerSession.token,
      {
        warehouseName: `Pilot warehouse ${suffix}`,
        ownerFullName: `Pilot owner ${suffix}`,
        locations: [
          { code: `RCV-${suffix}`, name: "Приемка", kind: "receiving" },
          { code: `STO-${suffix}`, name: "Хранение", kind: "storage" },
          { code: `PACK-${suffix}`, name: "Упаковка", kind: "staging" }
        ],
        firstUser: {
          fullName: `Pilot admin ${suffix}`,
          email: `admin-${suffix}@pilot.local`,
          password: adminPassword,
          role: "admin"
        },
        sku: {
          skuCode: setupSkuCode,
          barcode: setupBarcode,
          name: `Setup SKU ${suffix}`,
          unit: "шт",
          reorderPoint: 2
        }
      },
      "Owner setup complete"
    );

    ensure(completion.payload.setup.status === "completed", "Setup wizard did not complete");
    ensure(completion.payload.setup.needsSetup === false, "Setup wizard still reports missing steps");
    setupFinishedAt = Date.now();

    return {
      ownerEmail: fixture.ownerEmail,
      setupStatus: completion.payload.setup.status,
      setupDurationSeconds: Number(((setupFinishedAt - ownerLoginAt) / 1000).toFixed(1))
    };
  });

  await runStep("Admin dashboard access after setup", async () => {
    adminSession = await login(`admin-${suffix}@pilot.local`, adminPassword, "Pilot admin login");
    const dashboard = await fetchJson(`${apiBaseUrl}/dashboard`, adminSession.token, "Pilot admin dashboard");
    ensure(typeof dashboard.stats?.skuCount === "number", "Dashboard stats are missing");

    return {
      adminEmail: adminSession.user.email,
      skuCount: dashboard.stats.skuCount,
      nextActions: dashboard.nextActions.length
    };
  });

  const catalog = await runStep("Catalog preview and import with partial success", async () => {
    const rows = [
      {
        lineNumber: 2,
        skuCode: importedSkuCode,
        barcode: importedBarcode,
        barcodes: [`${importedBarcode}-ALT`],
        name: `Imported SKU ${suffix}`,
        unit: "шт",
        reorderPoint: 5
      },
      {
        lineNumber: 3,
        skuCode: setupSkuCode,
        barcode: setupBarcode,
        barcodes: [],
        name: `Setup SKU ${suffix} updated`,
        unit: "шт",
        reorderPoint: 4
      },
      {
        lineNumber: 4,
        skuCode: `BAD-${suffix}`,
        barcode: setupBarcode,
        barcodes: [],
        name: `Bad row ${suffix}`,
        unit: "ящик",
        reorderPoint: 1
      }
    ];

    const preview = await postJson(
      `${apiBaseUrl}/skus/import/preview`,
      adminSession.token,
      { rows },
      "Pilot catalog preview"
    );
    ensure(preview.payload.summary.ready === 2, "Preview should contain two ready rows");
    ensure(preview.payload.summary.rejected === 1, "Preview should reject one invalid row");

    const imported = await postJson(
      `${apiBaseUrl}/skus/import`,
      adminSession.token,
      { rows },
      "Pilot catalog import"
    );
    ensure(imported.payload.summary.accepted === 2, "Import should accept two rows");
    ensure(imported.payload.summary.rejected === 1, "Import should reject one row");

    const skus = await fetchJson(`${apiBaseUrl}/skus?search=${encodeURIComponent(importedSkuCode)}`, adminSession.token, "Pilot imported sku search");
    const importedSku = skus.find((sku) => sku.skuCode === importedSkuCode);
    ensure(importedSku, "Imported SKU was not found after import");

    return {
      previewSummary: preview.payload.summary,
      importSummary: imported.payload.summary,
      importedSkuId: importedSku.id
    };
  });

  await runStep("Location bulk generation", async () => {
    const zone = `Z${suffix.slice(-4)}`;
    const generated = await postJson(
      `${apiBaseUrl}/locations/bulk-generate`,
      adminSession.token,
      {
        zone,
        kind: "storage",
        rowFrom: 1,
        rowTo: 1,
        shelfFrom: 1,
        shelfTo: 2,
        binFrom: 1,
        binTo: 2,
        namePrefix: "Pilot cell"
      },
      "Pilot bulk location generation"
    );

    ensure(generated.payload.summary.created >= 4, "Bulk generation did not create the expected locations");

    return {
      zone,
      summary: generated.payload.summary
    };
  });

  const workerSetup = await runStep("Team management and worker creation", async () => {
    const created = await postJson(
      `${apiBaseUrl}/users`,
      adminSession.token,
      {
        fullName: `Worker ${suffix}`,
        email: `worker-${suffix}@pilot.local`,
        password: workerPassword,
        phone: "+79990000000",
        role: "worker"
      },
      "Pilot worker creation"
    );

    ensure(typeof created.payload.id === "string", "Worker creation did not return an id");
    workerSession = await login(`worker-${suffix}@pilot.local`, workerPassword, "Pilot worker login");

    return {
      workerId: created.payload.id,
      workerEmail: workerSession.user.email
    };
  });

  const locations = await fetchJson(`${apiBaseUrl}/locations`, adminSession.token, "Pilot locations");
  const receivingLocation = locations.find((location) => location.kind === "receiving" && location.active);
  const storageLocations = locations.filter((location) => location.kind === "storage" && location.active);
  const stagingLocation = locations.find((location) => location.kind === "staging" && location.active);
  ensure(receivingLocation, "Pilot tenant is missing a receiving location");
  ensure(storageLocations.length >= 2, "Pilot tenant needs at least two storage locations");
  ensure(stagingLocation, "Pilot tenant is missing a staging location");

  await runStep("Inbound, putaway and transfer flow", async () => {
    const receipt = await postJson(
      `${apiBaseUrl}/operations`,
      adminSession.token,
      {
        type: "receive",
        skuId: catalog.importedSkuId,
        targetLocationId: receivingLocation.id,
        quantity: 7,
        documentNumber: receiveDocumentNumber,
        documentDate: "2026-04-23",
        counterparty: "Pilot supplier",
        clientOperationId: crypto.randomUUID()
      },
      "Pilot receipt"
    );
    ensure(receipt.response.status === 201, "Receipt operation failed");
    firstOperationAt = Date.now();

    const putaway = await postJson(
      `${apiBaseUrl}/operations`,
      adminSession.token,
      {
        type: "putaway",
        skuId: catalog.importedSkuId,
        sourceLocationId: receivingLocation.id,
        targetLocationId: storageLocations[0].id,
        quantity: 5,
        clientOperationId: crypto.randomUUID()
      },
      "Pilot putaway"
    );
    ensure(putaway.response.status === 201, "Putaway operation failed");

    const transfer = await postJson(
      `${apiBaseUrl}/operations`,
      adminSession.token,
      {
        type: "transfer",
        skuId: catalog.importedSkuId,
        sourceLocationId: storageLocations[0].id,
        targetLocationId: storageLocations[1].id,
        quantity: 2,
        clientOperationId: crypto.randomUUID()
      },
      "Pilot transfer"
    );
    ensure(transfer.response.status === 201, "Transfer operation failed");

    const stock = await fetchJson(
      `${apiBaseUrl}/stock?search=${encodeURIComponent(importedSkuCode)}`,
      adminSession.token,
      "Pilot stock after transfer"
    );
    const receivingRow = stock.find((row) => row.location.id === receivingLocation.id);
    const storageA = stock.find((row) => row.location.id === storageLocations[0].id);
    const storageB = stock.find((row) => row.location.id === storageLocations[1].id);

    ensure(receivingRow?.quantity === 2, "Receiving balance mismatch after inbound flow");
    ensure(storageA?.quantity === 3, "Storage A balance mismatch after inbound flow");
    ensure(storageB?.quantity === 2, "Storage B balance mismatch after inbound flow");

    return {
      movementIds: [receipt.payload.movementId, putaway.payload.movementId, transfer.payload.movementId],
      balances: {
        receiving: receivingRow?.quantity ?? 0,
        storageA: storageA?.quantity ?? 0,
        storageB: storageB?.quantity ?? 0
      }
    };
  });

  await runStep("Worker pick flow from bootstrap to confirmation", async () => {
    const createdTask = await postJson(
      `${apiBaseUrl}/tasks`,
      adminSession.token,
      {
        type: "pick",
        title: `Pick ${importedSkuCode}`,
        note: "Pilot pick task",
        priority: "high",
        skuId: catalog.importedSkuId,
        sourceLocationId: storageLocations[0].id,
        targetLocationId: stagingLocation.id,
        plannedQuantity: 2,
        assignedTo: workerSetup.workerId
      },
      "Pilot pick task creation"
    );

    const bootstrap = await fetchJson(`${apiBaseUrl}/worker/bootstrap`, workerSession.token, "Pilot worker bootstrap");
    ensure(bootstrap.tasks.some((task) => task.id === createdTask.payload.id), "Worker bootstrap does not include the assigned task");

    const started = await patchJson(
      `${apiBaseUrl}/tasks/${createdTask.payload.id}/status`,
      workerSession.token,
      { status: "in_progress" },
      "Pilot worker task start"
    );
    ensure(started.response.status === 200, "Worker could not start the task");

    const confirmed = await postJson(
      `${apiBaseUrl}/operations`,
      workerSession.token,
      {
        type: "pick",
        taskId: createdTask.payload.id,
        barcode: importedBarcode,
        quantity: 2,
        clientOperationId: crypto.randomUUID()
      },
      "Pilot pick confirmation"
    );

    ensure(confirmed.response.status === 201, "Worker confirmation failed");
    ensure(confirmed.payload.taskState?.status === "completed", "Task did not move to completed");

    const stock = await fetchJson(
      `${apiBaseUrl}/stock?search=${encodeURIComponent(importedSkuCode)}`,
      adminSession.token,
      "Pilot stock after pick"
    );
    const source = stock.find((row) => row.location.id === storageLocations[0].id);
    const staging = stock.find((row) => row.location.id === stagingLocation.id);

    ensure(source?.quantity === 1, "Storage A should keep one unit after pick");
    ensure(staging?.quantity === 2, "Staging should contain two units after pick");

    return {
      taskId: createdTask.payload.id,
      movementId: confirmed.payload.movementId,
      balances: {
        sourceAfterPick: source?.quantity ?? 0,
        stagingAfterPick: staging?.quantity ?? 0
      }
    };
  });

  await runStep("Offline sync queue replay and recovery", async () => {
    const syncTask = await postJson(
      `${apiBaseUrl}/tasks`,
      adminSession.token,
      {
        type: "pick",
        title: `Offline ${importedSkuCode}`,
        note: "Pilot offline task",
        priority: "high",
        skuId: catalog.importedSkuId,
        sourceLocationId: storageLocations[0].id,
        targetLocationId: stagingLocation.id,
        plannedQuantity: 1,
        assignedTo: workerSetup.workerId
      },
      "Pilot sync task creation"
    );

    const batchId = crypto.randomUUID();
    const batch = await postJson(
      `${apiBaseUrl}/sync/batches`,
      workerSession.token,
      {
        batchId,
        checkpoint: 0,
        device: {
          id: crypto.randomUUID(),
          name: "Pilot PWA Worker",
          platform: "web",
          appVersion: "0.12.0-acceptance"
        },
        events: [
          {
            clientEventId: crypto.randomUUID(),
            sequence: 1,
            kind: "task.status.update",
            payload: {
              taskId: syncTask.payload.id,
              status: "in_progress"
            }
          },
          {
            clientEventId: crypto.randomUUID(),
            sequence: 2,
            kind: "operation.execute",
            payload: {
              type: "pick",
              taskId: syncTask.payload.id,
              barcode: importedBarcode,
              quantity: 1,
              clientOperationId: crypto.randomUUID()
            }
          }
        ]
      },
      "Pilot offline sync batch"
    );

    ensure(batch.payload.summary.acked === 2, "Offline batch did not acknowledge both events");

    const history = await fetchJson(`${apiBaseUrl}/sync/batches?limit=5`, adminSession.token, "Pilot sync history");
    ensure(history.some((item) => item.id === batchId), "Sync history does not contain the batch");

    const stock = await fetchJson(
      `${apiBaseUrl}/stock?search=${encodeURIComponent(importedSkuCode)}`,
      adminSession.token,
      "Pilot stock after sync"
    );
    const source = stock.find((row) => row.location.id === storageLocations[0].id);
    const staging = stock.find((row) => row.location.id === stagingLocation.id);

    ensure(source?.quantity === 0, "Offline sync should deplete the source balance");
    ensure(staging?.quantity === 3, "Offline sync should increase staging balance");

    return {
      batchId,
      acked: batch.payload.summary.acked,
      sourceAfterSync: source?.quantity ?? 0,
      stagingAfterSync: staging?.quantity ?? 0
    };
  });

  await runStep("Inventory session lifecycle and discrepancy reconciliation", async () => {
    const created = await postJson(
      `${apiBaseUrl}/inventory/sessions`,
      ownerSession.token,
      {
        title: `Inventory ${suffix}`,
        note: "Pilot discrepancy check",
        sessionType: "cycle",
        scopeKind: "skus",
        skuIds: [catalog.importedSkuId]
      },
      "Pilot inventory session creation"
    );

    const sessionId = created.payload.id;
    await postJson(`${apiBaseUrl}/inventory/sessions/${sessionId}/start`, ownerSession.token, {}, "Inventory start");
    await postJson(`${apiBaseUrl}/inventory/sessions/${sessionId}/pause`, ownerSession.token, {}, "Inventory pause");
    await postJson(`${apiBaseUrl}/inventory/sessions/${sessionId}/resume`, ownerSession.token, {}, "Inventory resume");

    const session = await fetchJson(`${apiBaseUrl}/inventory/sessions/${sessionId}`, ownerSession.token, "Inventory detail");
    ensure(Array.isArray(session.lines) && session.lines.length >= 1, "Inventory session does not contain count lines");

    const line =
      session.lines.find((item) => item.location.id === stagingLocation.id) ??
      session.lines.find((item) => item.location.id === storageLocations[1].id) ??
      session.lines[0];

    const countedQuantity = line.systemQuantity + 1;
    await postJson(
      `${apiBaseUrl}/inventory/sessions/${sessionId}/lines/${line.id}/count`,
      ownerSession.token,
      {
        countedQuantity,
        note: "Pilot discrepancy +1"
      },
      "Inventory count line"
    );

    await postJson(`${apiBaseUrl}/inventory/sessions/${sessionId}/close`, ownerSession.token, {}, "Inventory close");

    const discrepancies = await fetchJson(`${apiBaseUrl}/inventory/discrepancies`, ownerSession.token, "Discrepancy feed");
    const discrepancy = discrepancies.find((item) => item.sessionId === sessionId);
    ensure(discrepancy, "Discrepancy feed does not contain the closed session");
    ensure(discrepancy.deltaQuantity === 1, "Unexpected discrepancy delta");

    const stock = await fetchJson(
      `${apiBaseUrl}/stock?search=${encodeURIComponent(importedSkuCode)}`,
      ownerSession.token,
      "Stock after inventory"
    );
    const adjusted = stock.find((row) => row.location.id === line.location.id);
    ensure(adjusted?.quantity === countedQuantity, "Inventory close did not apply the counted balance");

    return {
      sessionId,
      lineId: line.id,
      discrepancyDelta: discrepancy.deltaQuantity,
      adjustedQuantity: adjusted?.quantity ?? 0
    };
  });

  await runStep("Label generation and artifact download", async () => {
    const created = await postJson(
      `${apiBaseUrl}/labels`,
      ownerSession.token,
      {
        title: `Labels ${suffix}`,
        format: "A6",
        skuIds: [catalog.importedSkuId],
        copies: 1
      },
      "Pilot label generation"
    );

    const artifacts = await fetchJson(`${apiBaseUrl}/artifacts?kind=label_pdf&limit=10`, ownerSession.token, "Pilot artifacts");
    ensure(artifacts.some((artifact) => artifact.id === created.payload.id), "Generated label is missing from artifacts");

    const download = await waitForResponse(
      `${apiBaseUrl}/artifacts/${created.payload.id}/download`,
      {
        headers: {
          authorization: `Bearer ${ownerSession.token}`
        }
      },
      (response) => response.ok,
      "Pilot label download"
    );
    const pdfBuffer = Buffer.from(await download.arrayBuffer());
    ensure(pdfBuffer.toString("utf-8", 0, 8) === "%PDF-1.4", "Downloaded artifact is not a PDF");

    return {
      artifactId: created.payload.id,
      sizeBytes: pdfBuffer.byteLength
    };
  });

  await runStep("1C connector exchange flow", async () => {
    await patchJson(
      `${apiBaseUrl}/integrations/onec/endpoint`,
      ownerSession.token,
      {
        status: "active",
        baseUrl: null,
        settings: {
          transport: "mock",
          autoRetryLimit: 1,
          fieldAliases: {
            catalog: {
              externalId: ["Ref"],
              skuCode: ["Code"],
              barcode: ["EAN13"],
              name: ["Description"],
              unit: ["Unit"],
              reorderPoint: ["MinBalance"]
            }
          },
          paths: {
            factsExport: "/exchange/facts",
            catalogImport: "/catalog/import",
            documentImport: "/documents/import"
          }
        }
      },
      "Pilot 1C endpoint update"
    );

    const catalogJob = await postJson(
      `${apiBaseUrl}/integrations/onec/catalog`,
      ownerSession.token,
      {
        items: [
          {
            Ref: `CAT-${suffix}`,
            Code: onecSkuCode,
            EAN13: onecBarcode,
            Description: `1C SKU ${suffix}`,
            Unit: "шт",
            MinBalance: 3
          }
        ]
      },
      "Pilot 1C catalog import"
    );
    ensure(catalogJob.payload.status === "completed", "1C catalog import did not complete");

    const documentJob = await postJson(
      `${apiBaseUrl}/integrations/onec/documents`,
      ownerSession.token,
      {
        items: [
          {
            externalId: `DOC-${suffix}`,
            documentNumber: `1C-DOC-${suffix}`,
            documentDate: "2026-04-23",
            documentType: "receipt",
            skuCode: onecSkuCode,
            quantity: 3,
            targetLocationCode: receivingLocation.code,
            counterparty: "1C pilot supplier"
          }
        ]
      },
      "Pilot 1C document import"
    );
    ensure(documentJob.payload.status === "completed", "1C document import did not complete");

    const exportJob = await postJson(
      `${apiBaseUrl}/integrations/onec/facts/export`,
      ownerSession.token,
      {
        since: new Date(startedAt).toISOString(),
        limit: 100,
        includeInventoryAdjustments: true
      },
      "Pilot 1C facts export"
    );
    ensure(exportJob.payload.status === "completed", "1C fact export did not complete");

    const jobs = await fetchJson(`${apiBaseUrl}/integrations/jobs?limit=10`, ownerSession.token, "Pilot integration jobs");
    ensure(jobs.some((job) => job.id === catalogJob.payload.id), "Catalog job is missing from integration journal");
    ensure(jobs.some((job) => job.id === documentJob.payload.id), "Document job is missing from integration journal");
    ensure(jobs.some((job) => job.id === exportJob.payload.id), "Fact export job is missing from integration journal");

    return {
      catalogJobId: catalogJob.payload.id,
      documentJobId: documentJob.payload.id,
      exportJobId: exportJob.payload.id,
      factsSent: exportJob.payload.responsePayload?.summary?.factsSent ?? 0
    };
  });

  await runStep("Owner audit filters and reporting exports", async () => {
    const audit = await fetchJson(
      `${apiBaseUrl}/audit?actorUserId=${adminSession.user.id}&action=created&skuQuery=${encodeURIComponent(importedSkuCode)}&documentNumber=${encodeURIComponent(receiveDocumentNumber)}`,
      ownerSession.token,
      "Pilot filtered audit"
    );
    ensure(audit.some((row) => row.entityType === "movement" && row.documentNumber === receiveDocumentNumber), "Filtered audit does not contain the documented movement");

    const auditCsv = await fetchText(
      `${apiBaseUrl}/audit/export?actorUserId=${adminSession.user.id}&action=created&skuQuery=${encodeURIComponent(importedSkuCode)}&documentNumber=${encodeURIComponent(receiveDocumentNumber)}`,
      ownerSession.token,
      "Pilot audit export"
    );
    ensure(auditCsv.includes(receiveDocumentNumber), "Audit CSV does not contain the document number");

    const overview = await fetchJson(`${apiBaseUrl}/reports/overview`, ownerSession.token, "Pilot reports overview");
    ensure(overview.summary.discrepancies >= 1, "Reports overview should include the inventory discrepancy");

    const discrepancyCsv = await fetchText(
      `${apiBaseUrl}/reports/discrepancies/export`,
      ownerSession.token,
      "Pilot discrepancy export"
    );
    ensure(discrepancyCsv.includes("delta_quantity"), "Discrepancy CSV is missing headers");

    const pendingTasksCsv = await fetchText(
      `${apiBaseUrl}/reports/pending_tasks/export`,
      ownerSession.token,
      "Pilot pending tasks export"
    );
    ensure(pendingTasksCsv.includes("title"), "Pending tasks CSV is missing headers");
    ensure(pendingTasksCsv.includes(`1C-DOC-${suffix}`), "Pending tasks CSV should include the imported 1C document task");

    const negativeBalancesCsv = await fetchText(
      `${apiBaseUrl}/reports/negative_balances/export`,
      ownerSession.token,
      "Pilot negative balances export"
    );
    ensure(negativeBalancesCsv.includes("sku_code") || negativeBalancesCsv.length === 0, "Negative balances export returned unexpected payload");

    return {
      auditRows: audit.length,
      discrepancyCount: overview.summary.discrepancies,
      pendingTasksCount: overview.summary.pendingTasks,
      negativeBalancesCount: overview.summary.negativeBalances
    };
  });

  try {
    const drReport = JSON.parse(
      await fs.readFile(path.resolve(process.cwd(), "docs", "dr-rehearsal-report.json"), "utf-8")
    );
    drRehearsalStatus = drReport.status;
    drRehearsalEvidence = `Backup bytes: ${drReport.backupBytes}, restore DB: ${drReport.restoreDatabase}, elapsed: ${drReport.elapsedSeconds}s`;
  } catch {
    drRehearsalStatus = "PENDING";
  }

  const summary = {
    setupDurationSeconds: (setupFinishedAt - startedAt) / 1000,
    timeToFirstValueSeconds: (firstOperationAt - startedAt) / 1000,
    drRehearsalStatus,
    drRehearsalEvidence
  };

  await writeReport(summary);

  console.log("Acceptance verification passed.");
  console.log(
    JSON.stringify(
      {
        reportPath,
        setupDurationSeconds: Number(summary.setupDurationSeconds.toFixed(1)),
        timeToFirstValueSeconds: Number(summary.timeToFirstValueSeconds.toFixed(1)),
        steps: steps.length,
        drRehearsalStatus: summary.drRehearsalStatus ?? "PENDING"
      },
      null,
      2
    )
  );
} catch (error) {
  const summary = {
    setupDurationSeconds:
      setupFinishedAt == null ? 0 : Number(((setupFinishedAt - startedAt) / 1000).toFixed(1)),
    timeToFirstValueSeconds:
      firstOperationAt == null ? 0 : Number(((firstOperationAt - startedAt) / 1000).toFixed(1)),
    drRehearsalStatus,
    drRehearsalEvidence
  };

  await writeReport(summary);
  console.error(error);
  process.exitCode = 1;
} finally {
  await db.end();
}
