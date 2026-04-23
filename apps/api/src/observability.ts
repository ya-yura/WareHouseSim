import crypto from "node:crypto";
import { NextFunction, Request, Response } from "express";
import { AuthenticatedRequest } from "./auth";
import { config } from "./config";
import { pool, query } from "./db";
import { recordRequestAnalytics } from "./services/analytics";

type LogLevel = "debug" | "info" | "warn" | "error";

type AggregatedRequestMetric = {
  count: number;
  durationMsSum: number;
};

type ReadinessPayload = {
  status: "ready" | "degraded";
  service: string;
  version: string;
  environment: string;
  now: string;
  uptimeSeconds: number;
  checks: {
    database: "ok" | "failed";
    migrationsApplied: number;
    dbPool: {
      total: number;
      idle: number;
      waiting: number;
    };
  };
};

type RequestWithTelemetry = AuthenticatedRequest & {
  traceId?: string;
  requestStartedAt?: number;
};

const processStartedAt = Date.now();
const requestMetrics = new Map<string, AggregatedRequestMetric>();
const logLevelWeight: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40
};

function shouldLog(level: LogLevel) {
  const configured = config.logLevel.toLowerCase();
  const normalizedLevel = (configured in logLevelWeight ? configured : "info") as LogLevel;
  const threshold = logLevelWeight[normalizedLevel];
  return logLevelWeight[level] >= threshold;
}

function normalizeTraceId(raw: string | null | undefined) {
  if (!raw) {
    return null;
  }

  const cleaned = raw.trim().toLowerCase();
  return /^[a-f0-9]{32}$/.test(cleaned) ? cleaned : null;
}

function parseTraceparent(header: string | undefined) {
  if (!header) {
    return null;
  }

  const match = header
    .trim()
    .match(/^[a-f0-9]{2}-([a-f0-9]{32})-([a-f0-9]{16})-[a-f0-9]{2}$/i);

  return match ? normalizeTraceId(match[1]) : null;
}

function makeTraceIdFromRequestId(requestId: string) {
  const compact = requestId.replace(/[^a-fA-F0-9]/g, "").toLowerCase();
  if (compact.length >= 32) {
    return compact.slice(0, 32);
  }

  return `${compact}${crypto.randomBytes(16).toString("hex")}`.slice(0, 32);
}

function buildTraceparent(traceId: string) {
  return `00-${traceId}-${crypto.randomBytes(8).toString("hex")}-01`;
}

function routePattern(req: Request) {
  const routePath =
    typeof req.route?.path === "string"
      ? req.route.path
      : Array.isArray(req.route?.path)
        ? req.route.path.join("|")
        : req.path || req.originalUrl.split("?")[0];

  return `${req.baseUrl ?? ""}${routePath}` || "/";
}

function shouldPersistRequestAnalytics(route: string) {
  return ![
    "/api/health",
    "/api/readiness",
    "/api/metrics",
    "/api/openapi.json",
    "/api/analytics/events"
  ].includes(route);
}

function metricsKey(method: string, route: string, statusCode: number) {
  return `${method}|${route}|${statusCode}`;
}

function quoteMetricLabel(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
}

function recordRequestMetric(method: string, route: string, statusCode: number, durationMs: number) {
  const key = metricsKey(method, route, statusCode);
  const current = requestMetrics.get(key) ?? {
    count: 0,
    durationMsSum: 0
  };

  current.count += 1;
  current.durationMsSum += durationMs;
  requestMetrics.set(key, current);
}

export function logEvent(level: LogLevel, message: string, fields: Record<string, unknown> = {}) {
  if (!shouldLog(level)) {
    return;
  }

  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service: "sklad-start-api",
    version: config.appVersion,
    environment: config.nodeEnv,
    message,
    ...fields
  };

  const logger =
    level === "error" ? console.error : level === "warn" ? console.warn : console.log;

  logger(JSON.stringify(entry));
}

export function observabilityMiddleware(req: Request, res: Response, next: NextFunction) {
  const telemetryReq = req as RequestWithTelemetry;
  const requestId = String(req.header("x-request-id") ?? crypto.randomUUID());
  const traceId =
    normalizeTraceId(req.header("x-trace-id")) ??
    parseTraceparent(req.header("traceparent")) ??
    makeTraceIdFromRequestId(requestId);

  telemetryReq.requestId = requestId;
  telemetryReq.traceId = traceId;
  telemetryReq.requestStartedAt = Date.now();

  res.setHeader("X-Request-Id", requestId);
  res.setHeader("X-Trace-Id", traceId);
  res.setHeader("traceparent", buildTraceparent(traceId));

  res.on("finish", () => {
    const durationMs = Date.now() - (telemetryReq.requestStartedAt ?? Date.now());
    const route = routePattern(req);
    recordRequestMetric(req.method.toUpperCase(), route, res.statusCode, durationMs);

    if (shouldPersistRequestAnalytics(route)) {
      void recordRequestAnalytics({
        tenantId: telemetryReq.user?.tenantId ?? null,
        warehouseId: telemetryReq.user?.warehouseId ?? null,
        actorUserId: telemetryReq.user?.userId ?? null,
        actorRole: telemetryReq.user?.role ?? null,
        method: req.method.toUpperCase(),
        route,
        path: req.originalUrl,
        statusCode: res.statusCode,
        durationMs,
        requestId,
        traceId
      }).catch((error) => {
        logEvent("warn", "analytics.request_persist_failed", {
          requestId,
          traceId,
          route,
          errorMessage: error instanceof Error ? error.message : "Unknown analytics error"
        });
      });
    }

    logEvent(
      res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info",
      "request.completed",
      {
        requestId,
        traceId,
        method: req.method.toUpperCase(),
        route,
        path: req.originalUrl,
        statusCode: res.statusCode,
        durationMs,
        actorUserId: telemetryReq.user?.userId ?? null,
        actorRole: telemetryReq.user?.role ?? null,
        ipAddress: req.ip
      }
    );
  });

  next();
}

export function getHealthPayload() {
  return {
    status: "ok" as const,
    service: "sklad-start-api",
    version: config.appVersion,
    environment: config.nodeEnv,
    now: new Date().toISOString(),
    uptimeSeconds: Math.floor((Date.now() - processStartedAt) / 1000)
  };
}

export async function getReadinessPayload(): Promise<ReadinessPayload> {
  try {
    const result = await query<{ migrations_applied: string }>(
      `
        SELECT COALESCE((SELECT COUNT(*)::text FROM schema_migrations), '0') AS migrations_applied
      `
    );

    return {
      status: "ready",
      service: "sklad-start-api",
      version: config.appVersion,
      environment: config.nodeEnv,
      now: new Date().toISOString(),
      uptimeSeconds: Math.floor((Date.now() - processStartedAt) / 1000),
      checks: {
        database: "ok",
        migrationsApplied: Number(result.rows[0]?.migrations_applied ?? 0),
        dbPool: {
          total: pool.totalCount,
          idle: pool.idleCount,
          waiting: pool.waitingCount
        }
      }
    };
  } catch (error) {
    logEvent("error", "readiness.failed", {
      error:
        error instanceof Error
          ? {
              name: error.name,
              message: error.message
            }
          : { message: "Unknown readiness error" }
    });

    return {
      status: "degraded",
      service: "sklad-start-api",
      version: config.appVersion,
      environment: config.nodeEnv,
      now: new Date().toISOString(),
      uptimeSeconds: Math.floor((Date.now() - processStartedAt) / 1000),
      checks: {
        database: "failed",
        migrationsApplied: 0,
        dbPool: {
          total: pool.totalCount,
          idle: pool.idleCount,
          waiting: pool.waitingCount
        }
      }
    };
  }
}

export function canAccessMetrics(req: Request) {
  if (!config.metricsToken) {
    return true;
  }

  const bearer = req.header("authorization");
  if (bearer?.startsWith("Bearer ") && bearer.slice("Bearer ".length) === config.metricsToken) {
    return true;
  }

  return req.header("x-metrics-token") === config.metricsToken;
}

function pushMetric(
  lines: string[],
  name: string,
  help: string,
  value: number,
  labels?: Record<string, string>,
  type: "counter" | "gauge" = "gauge"
) {
  lines.push(`# HELP ${name} ${help}`);
  lines.push(`# TYPE ${name} ${type}`);

  const labelText = labels
    ? `{${Object.entries(labels)
        .map(([key, labelValue]) => `${key}="${quoteMetricLabel(labelValue)}"`)
        .join(",")}}`
    : "";

  lines.push(`${name}${labelText} ${value}`);
}

export async function renderPrometheusMetrics() {
  const snapshot = await query<{
    warehouses_active: string;
    users_active: string;
    tasks_open: string;
    tasks_in_progress: string;
    inventory_discrepancies: string;
    sync_batches_failed: string;
    integration_jobs_manual_retry: string;
    integration_jobs_failed: string;
    artifacts_ready: string;
  }>(
    `
      SELECT
        (SELECT COUNT(*)::text FROM warehouses WHERE active = TRUE) AS warehouses_active,
        (SELECT COUNT(*)::text FROM users WHERE status = 'active') AS users_active,
        (SELECT COUNT(*)::text FROM tasks WHERE status = 'open') AS tasks_open,
        (SELECT COUNT(*)::text FROM tasks WHERE status = 'in_progress') AS tasks_in_progress,
        (
          SELECT COUNT(*)::text
          FROM inventory_count_lines lines
          INNER JOIN inventory_sessions sessions ON sessions.id = lines.session_id
          WHERE sessions.status = 'completed'
            AND lines.is_counted = TRUE
            AND lines.delta_quantity <> 0
        ) AS inventory_discrepancies,
        (SELECT COUNT(*)::text FROM sync_batches WHERE status = 'failed') AS sync_batches_failed,
        (SELECT COUNT(*)::text FROM integration_jobs WHERE status = 'manual_retry') AS integration_jobs_manual_retry,
        (SELECT COUNT(*)::text FROM integration_jobs WHERE status = 'failed') AS integration_jobs_failed,
        (SELECT COUNT(*)::text FROM generated_artifacts WHERE status = 'ready') AS artifacts_ready
    `
  );

  const lines: string[] = [];
  const current = snapshot.rows[0] ?? {
    warehouses_active: "0",
    users_active: "0",
    tasks_open: "0",
    tasks_in_progress: "0",
    inventory_discrepancies: "0",
    sync_batches_failed: "0",
    integration_jobs_manual_retry: "0",
    integration_jobs_failed: "0",
    artifacts_ready: "0"
  };

  pushMetric(
    lines,
    "sklad_start_release_info",
    "Build and environment information.",
    1,
    {
      version: config.appVersion,
      environment: config.nodeEnv
    }
  );
  pushMetric(
    lines,
    "sklad_start_process_uptime_seconds",
    "Process uptime in seconds.",
    Math.floor((Date.now() - processStartedAt) / 1000)
  );
  pushMetric(lines, "sklad_start_db_pool_total", "Total postgres pool size.", pool.totalCount);
  pushMetric(lines, "sklad_start_db_pool_idle", "Idle postgres connections.", pool.idleCount);
  pushMetric(lines, "sklad_start_db_pool_waiting", "Waiting postgres clients.", pool.waitingCount);
  pushMetric(
    lines,
    "sklad_start_warehouses_active",
    "Active warehouses across the deployment.",
    Number(current.warehouses_active)
  );
  pushMetric(
    lines,
    "sklad_start_users_active",
    "Active users across the deployment.",
    Number(current.users_active)
  );
  pushMetric(
    lines,
    "sklad_start_tasks_open",
    "Open warehouse tasks.",
    Number(current.tasks_open)
  );
  pushMetric(
    lines,
    "sklad_start_tasks_in_progress",
    "Tasks currently in progress.",
    Number(current.tasks_in_progress)
  );
  pushMetric(
    lines,
    "sklad_start_inventory_discrepancies",
    "Completed inventory lines with non-zero discrepancy.",
    Number(current.inventory_discrepancies)
  );
  pushMetric(
    lines,
    "sklad_start_sync_batches_failed",
    "Failed offline sync batches.",
    Number(current.sync_batches_failed)
  );
  pushMetric(
    lines,
    "sklad_start_integration_jobs_manual_retry",
    "Integration jobs waiting for manual retry.",
    Number(current.integration_jobs_manual_retry)
  );
  pushMetric(
    lines,
    "sklad_start_integration_jobs_failed",
    "Failed integration jobs.",
    Number(current.integration_jobs_failed)
  );
  pushMetric(
    lines,
    "sklad_start_artifacts_ready",
    "Generated ready-to-download artifacts.",
    Number(current.artifacts_ready)
  );

  lines.push("# HELP sklad_start_http_requests_total Total HTTP requests handled by the API.");
  lines.push("# TYPE sklad_start_http_requests_total counter");
  lines.push("# HELP sklad_start_http_request_duration_ms_sum Sum of request durations in milliseconds.");
  lines.push("# TYPE sklad_start_http_request_duration_ms_sum counter");
  lines.push("# HELP sklad_start_http_request_duration_ms_count Count of timed requests.");
  lines.push("# TYPE sklad_start_http_request_duration_ms_count counter");

  for (const [key, metric] of requestMetrics) {
    const [method, route, statusCode] = key.split("|");
    const labels = `method="${quoteMetricLabel(method)}",route="${quoteMetricLabel(route)}",status="${quoteMetricLabel(statusCode)}"`;
    lines.push(`sklad_start_http_requests_total{${labels}} ${metric.count}`);
    lines.push(`sklad_start_http_request_duration_ms_sum{${labels}} ${metric.durationMsSum}`);
    lines.push(`sklad_start_http_request_duration_ms_count{${labels}} ${metric.count}`);
  }

  return `${lines.join("\n")}\n`;
}
