import { PoolClient } from "pg";
import { z } from "zod";
import { Role } from "../auth";
import { query } from "../db";
import { taskTypeSchema } from "../types";
import { toCsv } from "../utils";

const analyticsSourceSchema = z.enum(["web", "mobile", "api", "system"]);
const analyticsCategorySchema = z.enum([
  "request",
  "ux",
  "task",
  "operation",
  "inventory",
  "sync",
  "integration",
  "report",
  "catalog",
  "auth",
  "custom"
]);

export const analyticsEventSchema = z.object({
  category: analyticsCategorySchema,
  eventName: z.string().trim().min(2).max(80),
  source: analyticsSourceSchema.default("system"),
  status: z.string().trim().min(1).max(40).nullable().optional(),
  route: z.string().trim().min(1).max(160).nullable().optional(),
  httpMethod: z.string().trim().min(1).max(12).nullable().optional(),
  httpStatus: z.coerce.number().int().min(100).max(599).nullable().optional(),
  durationMs: z.coerce.number().int().min(0).max(600000).nullable().optional(),
  pageKey: z.string().trim().min(1).max(120).nullable().optional(),
  taskType: taskTypeSchema.nullable().optional(),
  operationType: taskTypeSchema.nullable().optional(),
  syncStatus: z.string().trim().min(1).max(40).nullable().optional(),
  integrationStatus: z.string().trim().min(1).max(40).nullable().optional(),
  entityType: z.string().trim().min(1).max(40).nullable().optional(),
  entityId: z.string().uuid().nullable().optional(),
  skuId: z.string().uuid().nullable().optional(),
  locationId: z.string().uuid().nullable().optional(),
  value: z.coerce.number().finite().nullable().optional(),
  requestId: z.string().trim().max(120).nullable().optional(),
  traceId: z.string().trim().max(120).nullable().optional(),
  metadata: z.record(z.any()).default({}),
  occurredAt: z.string().datetime().nullable().optional()
});

export const analyticsFiltersSchema = z.object({
  dateFrom: z.string().datetime().optional(),
  dateTo: z.string().datetime().optional(),
  actorRole: z.enum(["owner", "admin", "worker"]).optional(),
  actorUserId: z.string().uuid().optional(),
  category: analyticsCategorySchema.optional(),
  source: analyticsSourceSchema.optional(),
  taskType: taskTypeSchema.optional(),
  operationType: taskTypeSchema.optional(),
  route: z.string().trim().min(1).max(160).optional(),
  status: z.string().trim().min(1).max(40).optional()
});

type AnalyticsEventInput = z.infer<typeof analyticsEventSchema> & {
  tenantId: string;
  warehouseId: string;
  actorUserId?: string | null;
  actorRole?: Role | null;
};

type AnalyticsFilters = z.infer<typeof analyticsFiltersSchema>;

type SummaryRow = {
  total_events: string;
  active_users: string;
  api_requests: string;
  api_errors: string;
  avg_request_ms: string | null;
  operations_executed: string;
  task_events: string;
  sync_events: string;
  sync_failures: string;
  integration_events: string;
  integration_failures: string;
  page_views: string;
};

type TimelineRow = {
  bucket: string;
  total_events: string;
  active_users: string;
  requests: string;
  errors: string;
  operations: string;
  page_views: string;
};

type RouteRow = {
  route: string | null;
  http_method: string | null;
  request_count: string;
  avg_duration_ms: string | null;
  max_duration_ms: string | null;
  error_count: string;
};

type CategoryRow = {
  category: string;
  event_name: string;
  events_count: string;
  unique_users: string;
};

type PageRow = {
  page_key: string | null;
  views: string;
  unique_viewers: string;
};

type ActorRow = {
  actor_user_id: string | null;
  full_name: string | null;
  actor_role: string | null;
  total_events: string;
  operations_executed: string;
  task_updates: string;
  page_views: string;
  last_seen_at: string | null;
};

type HeatmapRow = {
  weekday: string;
  hour: string;
  events_count: string;
};

type SnapshotRow = {
  open_tasks: string;
  in_progress_tasks: string;
  completed_today: string;
  discrepancy_lines: string;
  negative_balances: string;
  sync_batches_failed: string;
  sync_batches_processed: string;
  integration_jobs_dead_letter: string;
  integration_jobs_failed: string;
  generated_labels: string;
  active_devices: string;
};

type UserOptionRow = {
  id: string;
  full_name: string;
  role: Role;
};

type DistinctValueRow = {
  value: string | null;
};

function toNumber(value: string | number | null | undefined) {
  return Number(value ?? 0);
}

function normalizeStatus(input: AnalyticsEventInput["status"]) {
  return input ? input.trim().toLowerCase() : null;
}

function normalizeRole(input: AnalyticsEventInput["actorRole"]) {
  return input ? input.toLowerCase() : null;
}

function classifyHttpStatus(statusCode: number) {
  if (statusCode >= 500) {
    return "error";
  }

  if (statusCode >= 400) {
    return "warn";
  }

  return "ok";
}

function buildFiltersWhereClause(warehouseId: string, filters: AnalyticsFilters, alias = "e") {
  const params: unknown[] = [warehouseId];
  let sql = `WHERE ${alias}.warehouse_id = $1`;

  if (filters.dateFrom) {
    params.push(filters.dateFrom);
    sql += ` AND ${alias}.occurred_at >= $${params.length}::timestamptz`;
  }

  if (filters.dateTo) {
    params.push(filters.dateTo);
    sql += ` AND ${alias}.occurred_at <= $${params.length}::timestamptz`;
  }

  if (filters.actorRole) {
    params.push(filters.actorRole);
    sql += ` AND ${alias}.actor_role = $${params.length}`;
  }

  if (filters.actorUserId) {
    params.push(filters.actorUserId);
    sql += ` AND ${alias}.actor_user_id = $${params.length}::uuid`;
  }

  if (filters.category) {
    params.push(filters.category);
    sql += ` AND ${alias}.category = $${params.length}`;
  }

  if (filters.source) {
    params.push(filters.source);
    sql += ` AND ${alias}.source = $${params.length}`;
  }

  if (filters.taskType) {
    params.push(filters.taskType);
    sql += ` AND ${alias}.task_type = $${params.length}`;
  }

  if (filters.operationType) {
    params.push(filters.operationType);
    sql += ` AND ${alias}.operation_type = $${params.length}`;
  }

  if (filters.route) {
    params.push(filters.route);
    sql += ` AND ${alias}.route = $${params.length}`;
  }

  if (filters.status) {
    params.push(filters.status.toLowerCase());
    sql += ` AND ${alias}.status = $${params.length}`;
  }

  return { sql, params };
}

function mapSummary(row: SummaryRow | undefined) {
  const current = row ?? {
    total_events: "0",
    active_users: "0",
    api_requests: "0",
    api_errors: "0",
    avg_request_ms: "0",
    operations_executed: "0",
    task_events: "0",
    sync_events: "0",
    sync_failures: "0",
    integration_events: "0",
    integration_failures: "0",
    page_views: "0"
  };

  const apiRequests = toNumber(current.api_requests);
  const apiErrors = toNumber(current.api_errors);
  const syncEvents = toNumber(current.sync_events);
  const syncFailures = toNumber(current.sync_failures);
  const integrationEvents = toNumber(current.integration_events);
  const integrationFailures = toNumber(current.integration_failures);

  return {
    totalEvents: toNumber(current.total_events),
    activeUsers: toNumber(current.active_users),
    apiRequests,
    apiErrors,
    apiSuccessRate: apiRequests === 0 ? 100 : Number((((apiRequests - apiErrors) / apiRequests) * 100).toFixed(1)),
    avgRequestMs: Number(Number(current.avg_request_ms ?? 0).toFixed(1)),
    operationsExecuted: toNumber(current.operations_executed),
    taskEvents: toNumber(current.task_events),
    syncEvents,
    syncFailures,
    syncSuccessRate: syncEvents === 0 ? 100 : Number((((syncEvents - syncFailures) / syncEvents) * 100).toFixed(1)),
    integrationEvents,
    integrationFailures,
    integrationSuccessRate:
      integrationEvents === 0 ? 100 : Number((((integrationEvents - integrationFailures) / integrationEvents) * 100).toFixed(1)),
    pageViews: toNumber(current.page_views)
  };
}

function buildAlerts(
  summary: ReturnType<typeof mapSummary>,
  snapshot: ReturnType<typeof mapSnapshot>
) {
  const alerts: Array<{ id: string; tone: "neutral" | "warning" | "danger"; title: string; description: string }> = [];

  if (summary.apiSuccessRate < 97) {
    alerts.push({
      id: "api-errors",
      tone: "danger",
      title: "API даёт слишком много ошибок",
      description: `Успешность API упала до ${summary.apiSuccessRate}%. Сначала проверьте маршруты с высоким error rate.`
    });
  }

  if (snapshot.failedSyncBatches > 0) {
    alerts.push({
      id: "sync-failed",
      tone: "warning",
      title: "Есть проблемные offline sync batches",
      description: `${snapshot.failedSyncBatches} пакетов синхронизации не дошли до стабильного ack.`
    });
  }

  if (snapshot.deadLetterJobs > 0) {
    alerts.push({
      id: "integration-dead-letter",
      tone: "danger",
      title: "Есть dead-letter jobs интеграции",
      description: `${snapshot.deadLetterJobs} обменов 1С/интеграций требуют ручного разбора.`
    });
  }

  if (snapshot.discrepancyLines > 0) {
    alerts.push({
      id: "inventory-discrepancies",
      tone: "warning",
      title: "Остались расхождения инвентаризации",
      description: `${snapshot.discrepancyLines} строк инвентаризации расходятся с системным остатком.`
    });
  }

  if (alerts.length === 0) {
    alerts.push({
      id: "stable",
      tone: "neutral",
      title: "Контур статистики выглядит спокойно",
      description: "Критичных сигналов по API, синхронизации и интеграциям в текущем срезе не видно."
    });
  }

  return alerts.slice(0, 4);
}

function mapSnapshot(row: SnapshotRow | undefined) {
  const current = row ?? {
    open_tasks: "0",
    in_progress_tasks: "0",
    completed_today: "0",
    discrepancy_lines: "0",
    negative_balances: "0",
    sync_batches_failed: "0",
    sync_batches_processed: "0",
    integration_jobs_dead_letter: "0",
    integration_jobs_failed: "0",
    generated_labels: "0",
    active_devices: "0"
  };

  return {
    openTasks: toNumber(current.open_tasks),
    inProgressTasks: toNumber(current.in_progress_tasks),
    completedToday: toNumber(current.completed_today),
    discrepancyLines: toNumber(current.discrepancy_lines),
    negativeBalances: toNumber(current.negative_balances),
    failedSyncBatches: toNumber(current.sync_batches_failed),
    processedSyncBatches: toNumber(current.sync_batches_processed),
    deadLetterJobs: toNumber(current.integration_jobs_dead_letter),
    failedIntegrationJobs: toNumber(current.integration_jobs_failed),
    generatedLabels: toNumber(current.generated_labels),
    activeDevices: toNumber(current.active_devices)
  };
}

async function insertAnalyticsEvent(client: PoolClient | null, input: AnalyticsEventInput) {
  const sql = `
    INSERT INTO analytics_events (
      tenant_id,
      warehouse_id,
      actor_user_id,
      actor_role,
      category,
      event_name,
      source,
      status,
      route,
      http_method,
      http_status,
      duration_ms,
      page_key,
      task_type,
      operation_type,
      sync_status,
      integration_status,
      entity_type,
      entity_id,
      sku_id,
      location_id,
      value,
      request_id,
      trace_id,
      metadata,
      occurred_at
    )
    VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25::jsonb,
      COALESCE($26::timestamptz, NOW())
    )
  `;

  const params = [
    input.tenantId,
    input.warehouseId,
    input.actorUserId ?? null,
    normalizeRole(input.actorRole),
    input.category,
    input.eventName,
    input.source,
    normalizeStatus(input.status),
    input.route ?? null,
    input.httpMethod?.toUpperCase() ?? null,
    input.httpStatus ?? null,
    input.durationMs ?? null,
    input.pageKey ?? null,
    input.taskType ?? null,
    input.operationType ?? null,
    normalizeStatus(input.syncStatus),
    normalizeStatus(input.integrationStatus),
    input.entityType ?? null,
    input.entityId ?? null,
    input.skuId ?? null,
    input.locationId ?? null,
    input.value ?? null,
    input.requestId ?? null,
    input.traceId ?? null,
    JSON.stringify(input.metadata ?? {}),
    input.occurredAt ?? null
  ];

  if (client) {
    await client.query(sql, params);
    return;
  }

  await query(sql, params);
}

export async function recordAnalyticsEvent(input: AnalyticsEventInput) {
  const parsed = analyticsEventSchema.parse(input);
  await insertAnalyticsEvent(null, {
    ...input,
    ...parsed
  });
}

export async function recordAnalyticsEventTx(client: PoolClient, input: AnalyticsEventInput) {
  const parsed = analyticsEventSchema.parse(input);
  await insertAnalyticsEvent(client, {
    ...input,
    ...parsed
  });
}

export async function recordRequestAnalytics(input: {
  tenantId?: string | null;
  warehouseId?: string | null;
  actorUserId?: string | null;
  actorRole?: Role | null;
  method: string;
  route: string;
  path: string;
  statusCode: number;
  durationMs: number;
  requestId?: string | null;
  traceId?: string | null;
}) {
  if (!input.tenantId || !input.warehouseId) {
    return;
  }

  await recordAnalyticsEvent({
    tenantId: input.tenantId,
    warehouseId: input.warehouseId,
    actorUserId: input.actorUserId ?? null,
    actorRole: input.actorRole ?? null,
    category: "request",
    eventName: "request.completed",
    source: "api",
    status: classifyHttpStatus(input.statusCode),
    route: input.route,
    httpMethod: input.method,
    httpStatus: input.statusCode,
    durationMs: input.durationMs,
    requestId: input.requestId ?? null,
    traceId: input.traceId ?? null,
    metadata: {
      path: input.path
    }
  });
}

export async function getAnalyticsOverview(warehouseId: string, filters: AnalyticsFilters) {
  const normalizedFilters = analyticsFiltersSchema.parse(filters);
  const scoped = buildFiltersWhereClause(warehouseId, normalizedFilters);

  const [summaryResult, timelineResult, routeResult, categoryResult, pageResult, actorResult, heatmapResult, snapshotResult, userResult, categoryOptionsResult, routeOptionsResult] =
    await Promise.all([
      query<SummaryRow>(
        `
          SELECT
            COUNT(*)::text AS total_events,
            COUNT(DISTINCT actor_user_id)::text AS active_users,
            COUNT(*) FILTER (WHERE category = 'request')::text AS api_requests,
            COUNT(*) FILTER (WHERE category = 'request' AND status = 'error')::text AS api_errors,
            ROUND(AVG(duration_ms) FILTER (WHERE category = 'request' AND duration_ms IS NOT NULL), 1)::text AS avg_request_ms,
            COUNT(*) FILTER (WHERE category = 'operation')::text AS operations_executed,
            COUNT(*) FILTER (WHERE category = 'task')::text AS task_events,
            COUNT(*) FILTER (WHERE category = 'sync')::text AS sync_events,
            COUNT(*) FILTER (WHERE category = 'sync' AND COALESCE(sync_status, status) IN ('retryable', 'conflict', 'failed'))::text AS sync_failures,
            COUNT(*) FILTER (WHERE category = 'integration')::text AS integration_events,
            COUNT(*) FILTER (
              WHERE category = 'integration'
                AND COALESCE(integration_status, status) IN ('failed', 'manual_retry', 'dead_letter')
            )::text AS integration_failures,
            COUNT(*) FILTER (WHERE category = 'ux' AND event_name = 'page.view')::text AS page_views
          FROM analytics_events e
          ${scoped.sql}
        `,
        scoped.params
      ),
      query<TimelineRow>(
        `
          SELECT
            TO_CHAR(DATE_TRUNC('day', e.occurred_at), 'YYYY-MM-DD') AS bucket,
            COUNT(*)::text AS total_events,
            COUNT(DISTINCT e.actor_user_id)::text AS active_users,
            COUNT(*) FILTER (WHERE e.category = 'request')::text AS requests,
            COUNT(*) FILTER (WHERE e.category = 'request' AND e.status = 'error')::text AS errors,
            COUNT(*) FILTER (WHERE e.category = 'operation')::text AS operations,
            COUNT(*) FILTER (WHERE e.category = 'ux' AND e.event_name = 'page.view')::text AS page_views
          FROM analytics_events e
          ${scoped.sql}
          GROUP BY 1
          ORDER BY 1 ASC
          LIMIT 31
        `,
        scoped.params
      ),
      query<RouteRow>(
        `
          SELECT
            e.route,
            e.http_method,
            COUNT(*)::text AS request_count,
            ROUND(AVG(e.duration_ms), 1)::text AS avg_duration_ms,
            MAX(e.duration_ms)::text AS max_duration_ms,
            COUNT(*) FILTER (WHERE e.status = 'error')::text AS error_count
          FROM analytics_events e
          ${scoped.sql}
            AND e.category = 'request'
            AND e.route IS NOT NULL
          GROUP BY e.route, e.http_method
          ORDER BY COUNT(*) DESC, AVG(e.duration_ms) DESC
          LIMIT 10
        `,
        scoped.params
      ),
      query<CategoryRow>(
        `
          SELECT
            e.category,
            e.event_name,
            COUNT(*)::text AS events_count,
            COUNT(DISTINCT e.actor_user_id)::text AS unique_users
          FROM analytics_events e
          ${scoped.sql}
          GROUP BY e.category, e.event_name
          ORDER BY COUNT(*) DESC, e.category ASC, e.event_name ASC
          LIMIT 12
        `,
        scoped.params
      ),
      query<PageRow>(
        `
          SELECT
            COALESCE(e.page_key, e.route, e.metadata ->> 'title', 'unknown') AS page_key,
            COUNT(*)::text AS views,
            COUNT(DISTINCT e.actor_user_id)::text AS unique_viewers
          FROM analytics_events e
          ${scoped.sql}
            AND e.category = 'ux'
          GROUP BY 1
          ORDER BY COUNT(*) DESC
          LIMIT 10
        `,
        scoped.params
      ),
      query<ActorRow>(
        `
          SELECT
            e.actor_user_id,
            COALESCE(u.full_name, 'Система') AS full_name,
            COALESCE(e.actor_role, u.role) AS actor_role,
            COUNT(*)::text AS total_events,
            COUNT(*) FILTER (WHERE e.category = 'operation')::text AS operations_executed,
            COUNT(*) FILTER (WHERE e.category = 'task')::text AS task_updates,
            COUNT(*) FILTER (WHERE e.category = 'ux' AND e.event_name = 'page.view')::text AS page_views,
            MAX(e.occurred_at)::text AS last_seen_at
          FROM analytics_events e
          LEFT JOIN users u ON u.id = e.actor_user_id
          ${scoped.sql}
          GROUP BY e.actor_user_id, COALESCE(u.full_name, 'Система'), COALESCE(e.actor_role, u.role)
          ORDER BY COUNT(*) DESC, MAX(e.occurred_at) DESC
          LIMIT 10
        `,
        scoped.params
      ),
      query<HeatmapRow>(
        `
          SELECT
            EXTRACT(ISODOW FROM e.occurred_at)::text AS weekday,
            EXTRACT(HOUR FROM e.occurred_at)::text AS hour,
            COUNT(*)::text AS events_count
          FROM analytics_events e
          ${scoped.sql}
          GROUP BY 1, 2
          ORDER BY 1 ASC, 2 ASC
        `,
        scoped.params
      ),
      query<SnapshotRow>(
        `
          SELECT
            (SELECT COUNT(*)::text FROM tasks WHERE warehouse_id = $1 AND status = 'open') AS open_tasks,
            (SELECT COUNT(*)::text FROM tasks WHERE warehouse_id = $1 AND status = 'in_progress') AS in_progress_tasks,
            (
              SELECT COUNT(*)::text
              FROM analytics_events
              WHERE warehouse_id = $1
                AND category = 'task'
                AND status = 'completed'
                AND occurred_at >= NOW() - INTERVAL '1 day'
            ) AS completed_today,
            (
              SELECT COUNT(*)::text
              FROM inventory_count_lines lines
              INNER JOIN inventory_sessions sessions ON sessions.id = lines.session_id
              WHERE lines.warehouse_id = $1
                AND sessions.status = 'completed'
                AND lines.is_counted = TRUE
                AND lines.delta_quantity <> 0
            ) AS discrepancy_lines,
            (
              SELECT COUNT(*)::text
              FROM stock_balances
              WHERE warehouse_id = $1
                AND quantity < 0
            ) AS negative_balances,
            (
              SELECT COUNT(*)::text
              FROM sync_batches
              WHERE warehouse_id = $1
                AND status = 'failed'
            ) AS sync_batches_failed,
            (
              SELECT COUNT(*)::text
              FROM sync_batches
              WHERE warehouse_id = $1
                AND status = 'processed'
            ) AS sync_batches_processed,
            (
              SELECT COUNT(*)::text
              FROM integration_jobs
              WHERE warehouse_id = $1
                AND dead_letter = TRUE
            ) AS integration_jobs_dead_letter,
            (
              SELECT COUNT(*)::text
              FROM integration_jobs
              WHERE warehouse_id = $1
                AND status = 'failed'
            ) AS integration_jobs_failed,
            (
              SELECT COUNT(*)::text
              FROM generated_artifacts
              WHERE warehouse_id = $1
                AND kind = 'label_pdf'
                AND status = 'ready'
            ) AS generated_labels,
            (
              SELECT COUNT(*)::text
              FROM devices
              WHERE warehouse_id = $1
                AND status = 'active'
                AND COALESCE(last_seen_at, created_at) >= NOW() - INTERVAL '7 days'
            ) AS active_devices
        `,
        [warehouseId]
      ),
      query<UserOptionRow>(
        `
          SELECT id, full_name, role
          FROM users
          WHERE warehouse_id = $1
            AND status = 'active'
          ORDER BY
            CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END,
            full_name ASC
        `,
        [warehouseId]
      ),
      query<DistinctValueRow>(
        `
          SELECT DISTINCT category AS value
          FROM analytics_events
          WHERE warehouse_id = $1
          ORDER BY category ASC
        `,
        [warehouseId]
      ),
      query<DistinctValueRow>(
        `
          SELECT DISTINCT route AS value
          FROM analytics_events
          WHERE warehouse_id = $1
            AND route IS NOT NULL
          ORDER BY route ASC
          LIMIT 50
        `,
        [warehouseId]
      )
    ]);

  const summary = mapSummary(summaryResult.rows[0]);
  const snapshot = mapSnapshot(snapshotResult.rows[0]);

  return {
    generatedAt: new Date().toISOString(),
    filters: {
      applied: normalizedFilters,
      options: {
        roles: ["owner", "admin", "worker"],
        categories:
          categoryOptionsResult.rows.map((row) => row.value).filter((value): value is string => Boolean(value)),
        taskTypes: ["receive", "putaway", "pick", "count", "transfer"],
        operationTypes: ["receive", "putaway", "pick", "count", "transfer"],
        sources: ["web", "mobile", "api", "system"],
        routes: routeOptionsResult.rows.map((row) => row.value).filter((value): value is string => Boolean(value)),
        users: userResult.rows.map((row) => ({
          id: row.id,
          fullName: row.full_name,
          role: row.role
        }))
      }
    },
    summary,
    liveSnapshot: snapshot,
    alerts: buildAlerts(summary, snapshot),
    timeline: timelineResult.rows.map((row) => ({
      bucket: row.bucket,
      totalEvents: toNumber(row.total_events),
      activeUsers: toNumber(row.active_users),
      requests: toNumber(row.requests),
      errors: toNumber(row.errors),
      operations: toNumber(row.operations),
      pageViews: toNumber(row.page_views)
    })),
    routePerformance: routeResult.rows.map((row) => {
      const requestCount = toNumber(row.request_count);
      const errorCount = toNumber(row.error_count);

      return {
        route: row.route ?? "unknown",
        method: row.http_method ?? "GET",
        requestCount,
        avgDurationMs: Number(Number(row.avg_duration_ms ?? 0).toFixed(1)),
        maxDurationMs: toNumber(row.max_duration_ms),
        errorRate: requestCount === 0 ? 0 : Number(((errorCount / requestCount) * 100).toFixed(1))
      };
    }),
    categoryBreakdown: categoryResult.rows.map((row) => ({
      category: row.category,
      eventName: row.event_name,
      eventsCount: toNumber(row.events_count),
      uniqueUsers: toNumber(row.unique_users)
    })),
    pageUsage: pageResult.rows.map((row) => ({
      pageKey: row.page_key ?? "unknown",
      views: toNumber(row.views),
      uniqueViewers: toNumber(row.unique_viewers)
    })),
    teamActivity: actorResult.rows.map((row) => ({
      userId: row.actor_user_id,
      fullName: row.full_name ?? "Система",
      role: (row.actor_role ?? "system") as Role | "system",
      totalEvents: toNumber(row.total_events),
      operationsExecuted: toNumber(row.operations_executed),
      taskUpdates: toNumber(row.task_updates),
      pageViews: toNumber(row.page_views),
      lastSeenAt: row.last_seen_at
    })),
    heatmap: heatmapResult.rows.map((row) => ({
      weekday: toNumber(row.weekday),
      hour: toNumber(row.hour),
      eventsCount: toNumber(row.events_count)
    }))
  };
}

export async function exportAnalyticsEventsCsv(warehouseId: string, filters: AnalyticsFilters) {
  const normalizedFilters = analyticsFiltersSchema.parse(filters);
  const scoped = buildFiltersWhereClause(warehouseId, normalizedFilters);

  const result = await query<{
    occurred_at: string;
    category: string;
    event_name: string;
    source: string;
    status: string | null;
    route: string | null;
    page_key: string | null;
    actor_role: string | null;
    actor_name: string | null;
    http_method: string | null;
    http_status: number | null;
    duration_ms: number | null;
    task_type: string | null;
    operation_type: string | null;
    sync_status: string | null;
    integration_status: string | null;
    entity_type: string | null;
    entity_id: string | null;
    metadata: Record<string, unknown>;
  }>(
    `
      SELECT
        e.occurred_at,
        e.category,
        e.event_name,
        e.source,
        e.status,
        e.route,
        e.page_key,
        e.actor_role,
        u.full_name AS actor_name,
        e.http_method,
        e.http_status,
        e.duration_ms,
        e.task_type,
        e.operation_type,
        e.sync_status,
        e.integration_status,
        e.entity_type,
        e.entity_id::text AS entity_id,
        e.metadata
      FROM analytics_events e
      LEFT JOIN users u ON u.id = e.actor_user_id
      ${scoped.sql}
      ORDER BY e.occurred_at DESC
      LIMIT 5000
    `,
    scoped.params
  );

  return toCsv(
    result.rows.map(
      (row): Record<string, string | number | null> => ({
        occurred_at: row.occurred_at,
        category: row.category,
        event_name: row.event_name,
        source: row.source,
        status: row.status,
        route: row.route,
        page_key: row.page_key,
        actor_role: row.actor_role,
        actor_name: row.actor_name,
        http_method: row.http_method,
        http_status: row.http_status,
        duration_ms: row.duration_ms,
        task_type: row.task_type,
        operation_type: row.operation_type,
        sync_status: row.sync_status,
        integration_status: row.integration_status,
        entity_type: row.entity_type,
        entity_id: row.entity_id,
        metadata: JSON.stringify(row.metadata ?? {})
      })
    )
  );
}
