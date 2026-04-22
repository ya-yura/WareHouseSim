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
const receiptResult = await postJson(
  `${apiBaseUrl}/operations`,
  owner.token,
  {
    type: "receive",
    skuId: inboundSkuId,
    targetLocationId: receivingLocation.id,
    quantity: 7,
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
      }
    },
    null,
    2
  )
);
