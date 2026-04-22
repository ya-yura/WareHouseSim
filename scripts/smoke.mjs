const apiBaseUrl = process.env.API_URL ?? "http://localhost:4000/api";
const webBaseUrl = process.env.WEB_URL ?? "http://localhost:5173";
const loginPayload = {
  email: process.env.SMOKE_USER_EMAIL ?? "admin@sklad.local",
  password: process.env.SMOKE_USER_PASSWORD ?? "demo1234"
};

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

const loginResponse = await waitForResponse(
  `${apiBaseUrl}/auth/login`,
  {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify(loginPayload)
  },
  (response) => response.ok,
  "Auth login"
);
const login = await loginResponse.json();
ensure(typeof login.token === "string" && login.token.length > 20, "Login did not return a valid token");

const dashboardResponse = await waitForResponse(
  `${apiBaseUrl}/dashboard`,
  {
    headers: {
      authorization: `Bearer ${login.token}`
    }
  },
  (response) => response.ok,
  "Dashboard"
);
const dashboard = await dashboardResponse.json();
ensure(typeof dashboard.stats?.skuCount === "number", "Dashboard payload does not contain numeric stats");

console.log("Smoke verification passed.");
console.log(
  JSON.stringify(
    {
      api: health.service,
      owner: login.user?.email,
      skuCount: dashboard.stats.skuCount
    },
    null,
    2
  )
);
