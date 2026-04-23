import crypto from "node:crypto";

const apiBaseUrl = process.env.API_URL ?? "http://localhost:4000/api";
const webBaseUrl = process.env.WEB_URL ?? "http://localhost:5173";

async function waitForResponse(url, options = {}, validate, label) {
  let lastError;

  for (let attempt = 1; attempt <= 20; attempt += 1) {
    try {
      const response = await fetch(url, options);

      if (validate(response)) {
        return response;
      }

      lastError = new Error(`${label}: unexpected status ${response.status}`);
    } catch (error) {
      lastError = error;
    }

    await new Promise((resolve) => setTimeout(resolve, 2000));
  }

  throw lastError ?? new Error(`${label}: timed out`);
}

function ensure(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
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
  ensure(typeof payload.token === "string" && payload.token.length > 20, `${label}: token is missing`);
  return payload;
}

async function fetchJson(url, token, label) {
  const response = await waitForResponse(
    url,
    {
      headers: {
        authorization: `Bearer ${token}`
      }
    },
    (current) => current.ok,
    label
  );

  return response.json();
}

async function postJson(url, token, payload, label, validate = (response) => response.ok) {
  const response = await waitForResponse(
    url,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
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

async function patchJson(url, token, payload, label, validate = (response) => response.ok) {
  const response = await waitForResponse(
    url,
    {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${token}`,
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

const healthResponse = await waitForResponse(
  `${apiBaseUrl}/health`,
  {},
  (response) => response.ok,
  "API health"
);
const health = await healthResponse.json();
ensure(health.status === "ok", "API health returned unexpected payload");

const webResponse = await waitForResponse(webBaseUrl, {}, (response) => response.ok, "Web root");
const webHtml = await webResponse.text();
ensure(webHtml.includes("<title>Склад Старт</title>"), "Web root does not contain product title");

const owner = await login("admin@sklad.local", "demo1234", "Owner login");
const worker = await login("worker@sklad.local", "demo1234", "Worker login");

const dashboardResponse = await waitForResponse(
  `${apiBaseUrl}/dashboard`,
  {
    headers: {
      authorization: `Bearer ${owner.token}`
    }
  },
  (response) => response.ok,
  "Dashboard"
);
const dashboard = await dashboardResponse.json();
ensure(typeof dashboard.stats?.skuCount === "number", "Dashboard payload does not contain numeric stats");
ensure(Array.isArray(dashboard.nextActions), "Dashboard payload does not contain next actions");

const ownerApiChecks = await Promise.all([
  fetchJson(`${apiBaseUrl}/tasks`, owner.token, "Owner tasks"),
  fetchJson(`${apiBaseUrl}/stock`, owner.token, "Owner stock"),
  fetchJson(`${apiBaseUrl}/skus`, owner.token, "Owner catalog"),
  fetchJson(`${apiBaseUrl}/audit`, owner.token, "Owner audit")
]);

ensure(Array.isArray(ownerApiChecks[0]), "Owner tasks payload is not an array");
ensure(Array.isArray(ownerApiChecks[1]), "Owner stock payload is not an array");
ensure(Array.isArray(ownerApiChecks[2]), "Owner catalog payload is not an array");
ensure(Array.isArray(ownerApiChecks[3]), "Owner audit payload is not an array");

const bulkPrefix = `SMK${Date.now().toString().slice(-5)}`;
const bulkLocationResponse = await waitForResponse(
  `${apiBaseUrl}/locations/bulk-generate`,
  {
    method: "POST",
    headers: {
      authorization: `Bearer ${owner.token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      zone: bulkPrefix,
      kind: "storage",
      rowFrom: 1,
      rowTo: 1,
      shelfFrom: 1,
      shelfTo: 2,
      binFrom: 1,
      binTo: 2,
      namePrefix: "Smoke cell"
    })
  },
  (response) => response.ok,
  "Bulk location generation"
);
const bulkLocationResult = await bulkLocationResponse.json();
ensure(
  typeof bulkLocationResult.summary?.created === "number" && bulkLocationResult.summary.created >= 4,
  "Bulk location generation did not create the expected addresses"
);

const ownerRoutes = ["/", "/tasks", "/worker", "/stock", "/catalog", "/import", "/audit"];
for (const route of ownerRoutes) {
  const routeResponse = await waitForResponse(
    `${webBaseUrl}${route}`,
    {},
    (response) => response.ok,
    `Owner route ${route}`
  );
  const routeHtml = await routeResponse.text();
  ensure(routeHtml.includes("<title>Склад Старт</title>"), `Owner route ${route} did not return the app shell`);
}

const workerBootstrapResponse = await waitForResponse(
  `${apiBaseUrl}/worker/bootstrap`,
  {
    headers: {
      authorization: `Bearer ${worker.token}`
    }
  },
  (response) => response.ok,
  "Worker bootstrap"
);
const workerBootstrap = await workerBootstrapResponse.json();
ensure(Array.isArray(workerBootstrap.tasks), "Worker bootstrap does not contain tasks array");

const locations = await fetchJson(`${apiBaseUrl}/locations`, owner.token, "Locations");
const receivingLocation = locations.find((location) => location.active && location.kind === "receiving");
const storageLocations = locations.filter((location) => location.active && location.kind === "storage");
const stagingLocation = locations.find((location) => location.active && location.kind === "staging");
ensure(receivingLocation, "Smoke inbound flow requires an active receiving location");
ensure(storageLocations.length >= 2, "Smoke inbound flow requires at least two active storage locations");
ensure(stagingLocation, "Smoke worker flow requires an active staging location");
ensure(typeof worker.user?.id === "string", "Worker login payload does not contain user id");

const inboundSuffix = `SMK-INB-${Date.now().toString(36).toUpperCase()}`;
const createdSku = await postJson(
  `${apiBaseUrl}/skus`,
  owner.token,
  {
    skuCode: inboundSuffix,
    barcode: inboundSuffix,
    name: `Smoke inbound ${inboundSuffix}`,
    unit: "шт",
    reorderPoint: 1
  },
  "Smoke SKU creation"
);

ensure(typeof createdSku.payload.id === "string", "Smoke SKU creation did not return SKU id");

const inboundSkuId = createdSku.payload.id;
const smokeDocumentNumber = `SMK-DOC-${Date.now().toString(36).toUpperCase()}`;
const receiptResult = await postJson(
  `${apiBaseUrl}/operations`,
  owner.token,
  {
    type: "receive",
    skuId: inboundSkuId,
    targetLocationId: receivingLocation.id,
    quantity: 7,
    documentNumber: smokeDocumentNumber,
    documentDate: "2026-04-23",
    counterparty: "Smoke supplier",
    clientOperationId: crypto.randomUUID()
  },
  "Smoke receipt"
);

ensure(receiptResult.response.status === 201, "Smoke receipt did not create a movement");

const putawayResult = await postJson(
  `${apiBaseUrl}/operations`,
  owner.token,
  {
    type: "putaway",
    skuId: inboundSkuId,
    sourceLocationId: receivingLocation.id,
    targetLocationId: storageLocations[0].id,
    quantity: 5,
    clientOperationId: crypto.randomUUID()
  },
  "Smoke putaway"
);

ensure(putawayResult.response.status === 201, "Smoke putaway did not create a movement");

const transferResult = await postJson(
  `${apiBaseUrl}/operations`,
  owner.token,
  {
    type: "transfer",
    skuId: inboundSkuId,
    sourceLocationId: storageLocations[0].id,
    targetLocationId: storageLocations[1].id,
    quantity: 2,
    clientOperationId: crypto.randomUUID()
  },
  "Smoke transfer"
);

ensure(transferResult.response.status === 201, "Smoke transfer did not create a movement");

const inboundStock = await fetchJson(
  `${apiBaseUrl}/stock?search=${encodeURIComponent(inboundSuffix)}`,
  owner.token,
  "Smoke inbound stock"
);
const inboundReceiving = inboundStock.find((row) => row.location.id === receivingLocation.id);
const inboundStorageOne = inboundStock.find((row) => row.location.id === storageLocations[0].id);
const inboundStorageTwo = inboundStock.find((row) => row.location.id === storageLocations[1].id);
ensure(inboundReceiving?.quantity === 2, "Smoke inbound stock mismatch in receiving location");
ensure(inboundStorageOne?.quantity === 3, "Smoke inbound stock mismatch in first storage location");
ensure(inboundStorageTwo?.quantity === 2, "Smoke inbound stock mismatch in second storage location");

const labelArtifact = await postJson(
  `${apiBaseUrl}/labels`,
  owner.token,
  {
    title: `Smoke labels ${inboundSuffix}`,
    format: "A6",
    skuIds: [inboundSkuId],
    copies: 1
  },
  "Smoke label generation"
);

ensure(typeof labelArtifact.payload.id === "string", "Smoke label generation did not return artifact id");

const listedArtifacts = await fetchJson(
  `${apiBaseUrl}/artifacts?kind=label_pdf&limit=10`,
  owner.token,
  "Smoke artifact list"
);
ensure(
  listedArtifacts.some((artifact) => artifact.id === labelArtifact.payload.id),
  "Smoke artifact list does not contain the generated label file"
);

const labelDownloadResponse = await waitForResponse(
  `${apiBaseUrl}/artifacts/${labelArtifact.payload.id}/download`,
  {
    headers: {
      authorization: `Bearer ${owner.token}`
    }
  },
  (response) => response.ok,
  "Smoke label download"
);
const labelPdfBuffer = Buffer.from(await labelDownloadResponse.arrayBuffer());
ensure(labelPdfBuffer.toString("utf-8", 0, 8) === "%PDF-1.4", "Smoke label artifact is not a PDF");

const workerTask = await postJson(
  `${apiBaseUrl}/tasks`,
  owner.token,
  {
    type: "pick",
    title: `Собрать ${inboundSuffix} в PACK`,
    note: "Smoke worker execution flow",
    priority: "high",
    skuId: inboundSkuId,
    sourceLocationId: storageLocations[0].id,
    targetLocationId: stagingLocation.id,
    plannedQuantity: 2,
    assignedTo: worker.user.id
  },
  "Smoke worker task creation"
);

ensure(typeof workerTask.payload.id === "string", "Smoke worker task creation did not return task id");

const startedTask = await patchJson(
  `${apiBaseUrl}/tasks/${workerTask.payload.id}/status`,
  worker.token,
  {
    status: "in_progress"
  },
  "Smoke worker task start"
);

ensure(startedTask.response.status === 200, "Smoke worker task did not start");

const workerConfirmation = await postJson(
  `${apiBaseUrl}/operations`,
  worker.token,
  {
    type: "pick",
    taskId: workerTask.payload.id,
    barcode: inboundSuffix,
    quantity: 2,
    clientOperationId: crypto.randomUUID()
  },
  "Smoke worker confirm item"
);

ensure(workerConfirmation.response.status === 201, "Smoke worker confirmation did not create a movement");
ensure(workerConfirmation.payload.taskState?.status === "completed", "Smoke worker task was not completed");

const workerCompletedTasks = await fetchJson(
  `${apiBaseUrl}/tasks?status=completed`,
  worker.token,
  "Smoke worker completed tasks"
);
ensure(
  workerCompletedTasks.some((task) => task.id === workerTask.payload.id),
  "Smoke worker completed task is not visible in worker task list"
);

const workerFlowStock = await fetchJson(
  `${apiBaseUrl}/stock?search=${encodeURIComponent(inboundSuffix)}`,
  owner.token,
  "Smoke worker flow stock"
);
const workerStorageOne = workerFlowStock.find((row) => row.location.id === storageLocations[0].id);
const workerPack = workerFlowStock.find((row) => row.location.id === stagingLocation.id);
ensure(workerStorageOne?.quantity === 1, "Smoke worker flow stock mismatch in pick source");
ensure(workerPack?.quantity === 2, "Smoke worker flow stock mismatch in staging target");

const offlineSyncTask = await postJson(
  `${apiBaseUrl}/tasks`,
  owner.token,
  {
    type: "pick",
    title: `Оффлайн sync ${inboundSuffix}`,
    note: "Smoke offline sync flow",
    priority: "high",
    skuId: inboundSkuId,
    sourceLocationId: storageLocations[0].id,
    targetLocationId: stagingLocation.id,
    plannedQuantity: 1,
    assignedTo: worker.user.id
  },
  "Smoke offline sync task creation"
);

const syncBatch = await postJson(
  `${apiBaseUrl}/sync/batches`,
  worker.token,
  {
    batchId: crypto.randomUUID(),
    checkpoint: 0,
    device: {
      id: crypto.randomUUID(),
      name: "Smoke PWA Worker",
      platform: "web",
      appVersion: "0.3.0-smoke"
    },
    events: [
      {
        clientEventId: crypto.randomUUID(),
        sequence: 1,
        kind: "task.status.update",
        payload: {
          taskId: offlineSyncTask.payload.id,
          status: "in_progress"
        }
      },
      {
        clientEventId: crypto.randomUUID(),
        sequence: 2,
        kind: "operation.execute",
        payload: {
          type: "pick",
          taskId: offlineSyncTask.payload.id,
          barcode: inboundSuffix,
          quantity: 1,
          clientOperationId: crypto.randomUUID()
        }
      }
    ]
  },
  "Smoke offline sync batch"
);

ensure(syncBatch.payload.summary?.acked === 2, "Smoke offline sync batch did not ack both events");

const syncHistory = await fetchJson(
  `${apiBaseUrl}/sync/batches?limit=5`,
  owner.token,
  "Smoke sync history"
);
ensure(syncHistory.some((batch) => batch.id === syncBatch.payload.batchId), "Smoke sync history does not contain the latest batch");

const stockAfterSync = await fetchJson(
  `${apiBaseUrl}/stock?search=${encodeURIComponent(inboundSuffix)}`,
  owner.token,
  "Smoke sync adjusted stock"
);
const syncSource = stockAfterSync.find((row) => row.location.id === storageLocations[0].id);
const syncPack = stockAfterSync.find((row) => row.location.id === stagingLocation.id);
ensure(syncSource?.quantity === 0, "Smoke sync flow did not reduce the source balance");
ensure(syncPack?.quantity === 3, "Smoke sync flow did not increase the staging balance");

const inventorySession = await postJson(
  `${apiBaseUrl}/inventory/sessions`,
  owner.token,
  {
    title: `Smoke inventory ${inboundSuffix}`,
    note: "Smoke reconciliation flow",
    sessionType: "cycle",
    scopeKind: "skus",
    skuIds: [inboundSkuId]
  },
  "Smoke inventory session creation"
);

ensure(typeof inventorySession.payload.id === "string", "Smoke inventory session creation did not return session id");

const inventorySessionId = inventorySession.payload.id;

const startedInventory = await postJson(
  `${apiBaseUrl}/inventory/sessions/${inventorySessionId}/start`,
  owner.token,
  {},
  "Smoke inventory session start"
);

ensure(startedInventory.response.status === 200, "Smoke inventory session did not start");

const inventoryDetail = await fetchJson(
  `${apiBaseUrl}/inventory/sessions/${inventorySessionId}`,
  owner.token,
  "Smoke inventory session detail"
);

ensure(Array.isArray(inventoryDetail.lines) && inventoryDetail.lines.length >= 1, "Smoke inventory session has no prepared lines");

const discrepancyTarget =
  inventoryDetail.lines.find((line) => line.location.id === storageLocations[1].id) ?? inventoryDetail.lines[0];

const countedLine = await postJson(
  `${apiBaseUrl}/inventory/sessions/${inventorySessionId}/lines/${discrepancyTarget.id}/count`,
  owner.token,
  {
    countedQuantity: discrepancyTarget.systemQuantity + 1,
    note: "Smoke discrepancy"
  },
  "Smoke inventory line count"
);

ensure(countedLine.response.status === 200, "Smoke inventory line count did not succeed");

const closedInventory = await postJson(
  `${apiBaseUrl}/inventory/sessions/${inventorySessionId}/close`,
  owner.token,
  {},
  "Smoke inventory session close"
);

ensure(closedInventory.response.status === 200, "Smoke inventory session did not close");

const discrepancyFeed = await fetchJson(
  `${apiBaseUrl}/inventory/discrepancies`,
  owner.token,
  "Smoke discrepancy feed"
);

const smokeDiscrepancy = discrepancyFeed.find((line) => line.sessionId === inventorySessionId);
ensure(smokeDiscrepancy, "Smoke discrepancy feed does not contain the closed session");
ensure(smokeDiscrepancy.deltaQuantity === 1, "Smoke discrepancy delta is unexpected");

const stockAfterInventory = await fetchJson(
  `${apiBaseUrl}/stock?search=${encodeURIComponent(inboundSuffix)}`,
  owner.token,
  "Smoke inventory adjusted stock"
);
const discrepancyLocationStock = stockAfterInventory.find((row) => row.location.id === discrepancyTarget.location.id);
ensure(
  discrepancyLocationStock?.quantity === discrepancyTarget.systemQuantity + 1,
  "Smoke inventory close did not apply the adjustment to stock"
);

const auditFiltered = await fetchJson(
  `${apiBaseUrl}/audit?actorUserId=${owner.user.id}&action=created&skuQuery=${encodeURIComponent(inboundSuffix)}&documentNumber=${encodeURIComponent(smokeDocumentNumber)}`,
  owner.token,
  "Smoke filtered audit"
);
ensure(Array.isArray(auditFiltered) && auditFiltered.length >= 1, "Smoke filtered audit did not return rows");
ensure(
  auditFiltered.some((row) => row.entityType === "movement" && row.documentNumber === smokeDocumentNumber),
  "Smoke filtered audit does not contain the documented movement"
);

await patchJson(
  `${apiBaseUrl}/integrations/onec/endpoint`,
  owner.token,
  {
    status: "active",
    baseUrl: null,
    settings: {
      transport: "mock",
      autoRetryLimit: 1,
      paths: {
        factsExport: "/exchange/facts",
        catalogImport: "/catalog/import",
        documentImport: "/documents/import"
      }
    }
  },
  "Smoke 1C endpoint config"
);

const onecSuffix = `1C-${Date.now().toString(36).toUpperCase()}`;
const onecBarcode = `46071111${Date.now().toString().slice(-5)}`;
const onecCatalogJob = await postJson(
  `${apiBaseUrl}/integrations/onec/catalog`,
  owner.token,
  {
    items: [
      {
        Ref: `CAT-${onecSuffix}`,
        Code: onecSuffix,
        EAN13: onecBarcode,
        Description: `Smoke 1C ${onecSuffix}`,
        Unit: "шт",
        MinBalance: 2
      }
    ]
  },
  "Smoke 1C catalog import"
);

ensure(onecCatalogJob.payload.status === "completed", "Smoke 1C catalog import did not complete");
ensure(onecCatalogJob.payload.responsePayload?.summary?.accepted === 1, "Smoke 1C catalog import did not accept the SKU");

const onecImportedSkuId = onecCatalogJob.payload.responsePayload?.imported?.[0]?.skuId;
ensure(typeof onecImportedSkuId === "string", "Smoke 1C catalog import did not return imported sku id");

const exchangeSince = new Date().toISOString();
const onecReceipt = await postJson(
  `${apiBaseUrl}/operations`,
  owner.token,
  {
    type: "receive",
    skuId: onecImportedSkuId,
    targetLocationId: receivingLocation.id,
    quantity: 1,
    documentNumber: `1C-DOC-${onecSuffix}`,
    documentDate: "2026-04-23",
    counterparty: "Smoke 1C supplier",
    clientOperationId: crypto.randomUUID()
  },
  "Smoke 1C receipt"
);

ensure(onecReceipt.response.status === 201, "Smoke 1C receipt did not create a movement");

const onecExportJob = await postJson(
  `${apiBaseUrl}/integrations/onec/facts/export`,
  owner.token,
  {
    since: exchangeSince,
    limit: 20,
    includeInventoryAdjustments: true
  },
  "Smoke 1C fact export"
);

ensure(onecExportJob.payload.status === "completed", "Smoke 1C fact export did not complete");
ensure(
  Number(onecExportJob.payload.responsePayload?.summary?.factsSent ?? 0) >= 1,
  "Smoke 1C fact export did not include any facts"
);

const integrationJobs = await fetchJson(
  `${apiBaseUrl}/integrations/jobs?limit=5`,
  owner.token,
  "Smoke integration jobs"
);
ensure(
  integrationJobs.some((job) => job.id === onecCatalogJob.payload.id && job.status === "completed"),
  "Smoke integration jobs do not contain the 1C catalog import job"
);
ensure(
  integrationJobs.some((job) => job.id === onecExportJob.payload.id && job.status === "completed"),
  "Smoke integration jobs do not contain the 1C fact export job"
);

console.log("Smoke verification passed.");
console.log(
  JSON.stringify(
    {
      api: health.service,
      owner: owner.user?.email,
      worker: worker.user?.email,
      skuCount: dashboard.stats.skuCount,
      nextActions: dashboard.nextActions.length,
      bulkLocationsCreated: bulkLocationResult.summary.created,
      inboundSku: inboundSuffix,
      ownerRoutesChecked: ownerRoutes.length,
      workerTasks: workerBootstrap.tasks.length,
      inboundFlow: {
        receiving: inboundReceiving?.quantity ?? 0,
        storageA: inboundStorageOne?.quantity ?? 0,
        storageB: inboundStorageTwo?.quantity ?? 0
      },
      workerFlow: {
        startedTaskId: workerTask.payload.id,
        completedTaskVisible: workerCompletedTasks.length,
        sourceAfterPick: workerStorageOne?.quantity ?? 0,
        stagingAfterPick: workerPack?.quantity ?? 0
      },
      syncFlow: {
        batchId: syncBatch.payload.batchId,
        acked: syncBatch.payload.summary?.acked ?? 0,
        sourceAfterSync: syncSource?.quantity ?? 0,
        stagingAfterSync: syncPack?.quantity ?? 0
      },
      inventoryFlow: {
        sessionId: inventorySessionId,
        discrepancyDelta: smokeDiscrepancy?.deltaQuantity ?? 0,
        adjustedQuantity: discrepancyLocationStock?.quantity ?? 0
      },
      labels: {
        artifactId: labelArtifact.payload.id,
        sizeBytes: labelPdfBuffer.byteLength
      },
      auditFilters: {
        rows: auditFiltered.length,
        documentNumber: smokeDocumentNumber
      },
      onecExchange: {
        catalogJobId: onecCatalogJob.payload.id,
        exportJobId: onecExportJob.payload.id,
        importedSkuId: onecImportedSkuId,
        factsSent: onecExportJob.payload.responsePayload?.summary?.factsSent ?? 0
      }
    },
    null,
    2
  )
);
