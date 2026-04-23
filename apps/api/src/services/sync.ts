import { PoolClient } from "pg";
import { z } from "zod";
import { AuthUser, managerRoles } from "../auth";
import { query, withTransaction } from "../db";
import { taskStatusSchema } from "../types";
import { executeOperation, operationSchema } from "./operations";
import { recordAudit } from "./inventory";
import { transitionTaskStatus } from "./tasks";

const syncDeviceSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(2).max(120),
  platform: z.enum(["web", "android"]).default("web"),
  appVersion: z.string().trim().min(1).max(40)
});

const taskStatusSyncPayloadSchema = z.object({
  taskId: z.string().uuid(),
  status: taskStatusSchema
});

const syncEventSchema = z.discriminatedUnion("kind", [
  z.object({
    clientEventId: z.string().uuid(),
    sequence: z.coerce.number().int().min(1),
    kind: z.literal("operation.execute"),
    payload: operationSchema
  }),
  z.object({
    clientEventId: z.string().uuid(),
    sequence: z.coerce.number().int().min(1),
    kind: z.literal("task.status.update"),
    payload: taskStatusSyncPayloadSchema
  })
]);

export const syncBatchSchema = z.object({
  batchId: z.string().uuid(),
  checkpoint: z.coerce.number().int().min(0).default(0),
  device: syncDeviceSchema,
  events: z.array(syncEventSchema).min(1).max(50)
});

export type SyncBatchInput = z.infer<typeof syncBatchSchema>;

type SyncSummary = {
  received: number;
  acked: number;
  replayed: number;
  conflicts: number;
  retryable: number;
};

type BatchRow = {
  id: string;
  status: "received" | "processing" | "processed" | "failed";
  checkpoint: string | null;
  ack_checkpoint: string | null;
  events_count: number;
  summary: SyncSummary | null;
  app_version: string | null;
  error_message: string | null;
  last_error_code: string | null;
  received_at: string;
  acknowledged_at: string | null;
  processed_at: string | null;
  device_id: string;
  device_name: string;
  device_platform: "web" | "android";
  issue_event_type: string | null;
  issue_status: "conflict" | "retryable" | null;
  issue_message: string | null;
  issue_at: string | null;
};

type StoredEventRow = {
  event_type: string;
  client_event_id: string | null;
  client_sequence: string | null;
  status: "acked" | "replayed" | "conflict" | "retryable";
  error_code: string | null;
  error_message: string | null;
  result: Record<string, unknown> | null;
};

type DeviceRow = {
  id: string;
  name: string;
  platform: "web" | "android";
  app_version: string;
  last_seen_at: string | null;
};

type ProcessedSyncEvent = {
  clientEventId: string;
  sequence: number;
  kind: "operation.execute" | "task.status.update";
  status: "acked" | "replayed" | "conflict" | "retryable";
  replayed: boolean;
  errorCode: string | null;
  errorMessage: string | null;
  result: Record<string, unknown>;
};

const emptySummary = (): SyncSummary => ({
  received: 0,
  acked: 0,
  replayed: 0,
  conflicts: 0,
  retryable: 0
});

function parseSummary(summary: SyncSummary | null | undefined, received = 0): SyncSummary {
  if (!summary) {
    return {
      received,
      acked: received,
      replayed: 0,
      conflicts: 0,
      retryable: 0
    };
  }

  return {
    received: Number(summary.received ?? received),
    acked: Number(summary.acked ?? 0),
    replayed: Number(summary.replayed ?? 0),
    conflicts: Number(summary.conflicts ?? 0),
    retryable: Number(summary.retryable ?? 0)
  };
}

function mapStoredEvent(row: StoredEventRow) {
  const result = row.result ?? {};

  return {
    clientEventId: row.client_event_id ?? "",
    sequence: Number(row.client_sequence ?? 0),
    kind: row.event_type as "operation.execute" | "task.status.update",
    status: row.status,
    replayed: row.status === "replayed" || result.replayed === true,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    movementId: typeof result.movementId === "string" ? result.movementId : null,
    taskState: typeof result.taskState === "object" && result.taskState ? result.taskState : null,
    createdAt: typeof result.createdAt === "string" ? result.createdAt : null
  };
}

function classifySyncError(error: unknown) {
  const status =
    typeof error === "object" && error && "status" in error && typeof error.status === "number"
      ? error.status
      : 500;
  const message =
    error instanceof Error && error.message
      ? error.message
      : "Не удалось обработать sync-событие";

  if (status >= 400 && status < 500) {
    return {
      status: "conflict" as const,
      errorCode:
        status === 400
          ? "business_validation"
          : status === 403
            ? "forbidden"
            : status === 404
              ? "not_found"
              : "business_conflict",
      errorMessage: message
    };
  }

  return {
    status: "retryable" as const,
    errorCode: "temporary_failure",
    errorMessage: message
  };
}

function getEventIdempotencyKey(event: z.infer<typeof syncEventSchema>) {
  if (event.kind === "operation.execute") {
    return event.payload.clientOperationId ?? event.clientEventId;
  }

  return event.clientEventId;
}

async function upsertDevice(client: PoolClient, actor: AuthUser, device: z.infer<typeof syncDeviceSchema>) {
  const result = await client.query<DeviceRow>(
    `
      INSERT INTO devices (
        id,
        tenant_id,
        warehouse_id,
        name,
        platform,
        app_version,
        status,
        last_seen_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, 'active', NOW())
      ON CONFLICT (id) DO UPDATE
      SET tenant_id = EXCLUDED.tenant_id,
          warehouse_id = EXCLUDED.warehouse_id,
          name = EXCLUDED.name,
          platform = EXCLUDED.platform,
          app_version = EXCLUDED.app_version,
          status = 'active',
          last_seen_at = NOW()
      RETURNING id, name, platform, app_version, last_seen_at
    `,
    [device.id, actor.tenantId, actor.warehouseId, device.name, device.platform, device.appVersion]
  );

  return result.rows[0];
}

async function insertBatch(actor: AuthUser, input: SyncBatchInput) {
  return withTransaction(async (client) => {
    const device = await upsertDevice(client, actor, input.device);
    const inserted = await client.query<{ id: string }>(
      `
        INSERT INTO sync_batches (
          id,
          tenant_id,
          warehouse_id,
          device_id,
          status,
          checkpoint,
          ack_checkpoint,
          events_count,
          summary,
          app_version,
          received_at,
          acknowledged_at,
          last_attempt_at
        )
        VALUES (
          $1,
          $2,
          $3,
          $4,
          'received',
          $5,
          $6,
          $7,
          $8::jsonb,
          $9,
          NOW(),
          NOW(),
          NOW()
        )
        ON CONFLICT (id) DO NOTHING
        RETURNING id
      `,
      [
        input.batchId,
        actor.tenantId,
        actor.warehouseId,
        device.id,
        String(input.checkpoint),
        input.checkpoint,
        input.events.length,
        JSON.stringify(emptySummary()),
        input.device.appVersion
      ]
    );

    return {
      device,
      inserted: Boolean(inserted.rowCount && inserted.rowCount > 0)
    };
  });
}

async function loadBatchResponse(warehouseId: string, batchId: string) {
  const batchResult = await query<BatchRow>(
    `
      SELECT batches.id,
             batches.status,
             batches.checkpoint,
             batches.ack_checkpoint,
             batches.events_count,
             batches.summary,
             batches.app_version,
             batches.error_message,
             batches.last_error_code,
             batches.received_at,
             batches.acknowledged_at,
             batches.processed_at,
             devices.id AS device_id,
             devices.name AS device_name,
             devices.platform AS device_platform,
             issue.event_type AS issue_event_type,
             issue.status AS issue_status,
             issue.error_message AS issue_message,
             issue.processed_at AS issue_at
      FROM sync_batches batches
      INNER JOIN devices ON devices.id = batches.device_id
      LEFT JOIN LATERAL (
        SELECT event_type, status, error_message, processed_at
        FROM sync_events
        WHERE batch_id = batches.id
          AND status IN ('conflict', 'retryable')
        ORDER BY processed_at DESC NULLS LAST, created_at DESC
        LIMIT 1
      ) issue ON TRUE
      WHERE batches.warehouse_id = $1
        AND batches.id = $2
      LIMIT 1
    `,
    [warehouseId, batchId]
  );

  if (!batchResult.rowCount) {
    return null;
  }

  const eventsResult = await query<StoredEventRow>(
    `
      SELECT event_type,
             client_event_id,
             client_sequence,
             status,
             error_code,
             error_message,
             result
      FROM sync_events
      WHERE batch_id = $1
      ORDER BY client_sequence ASC, created_at ASC
    `,
    [batchId]
  );

  const batch = batchResult.rows[0];
  const summary = parseSummary(batch.summary, batch.events_count);

  return {
    batchId: batch.id,
    status: batch.status === "failed" ? "failed" : "processed",
    acknowledgedAt: batch.acknowledged_at ?? batch.received_at,
    processedAt: batch.processed_at,
    checkpoint: {
      sent: Number(batch.checkpoint ?? 0),
      acknowledged: Number(batch.ack_checkpoint ?? 0)
    },
    summary,
    events: eventsResult.rows.map(mapStoredEvent),
    device: {
      id: batch.device_id,
      name: batch.device_name,
      appVersion: batch.app_version ?? "0.0.0",
      lastSeenAt: batch.processed_at ?? batch.acknowledged_at ?? batch.received_at
    }
  };
}

async function processSyncEvent(
  actor: AuthUser,
  batchId: string,
  deviceId: string,
  event: z.infer<typeof syncEventSchema>
) {
  return withTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`sync:${deviceId}:${event.clientEventId}`]);

    const previousResult = await client.query<StoredEventRow>(
      `
        SELECT event_type,
               client_event_id,
               client_sequence,
               status,
               error_code,
               error_message,
               result
        FROM sync_events
        WHERE device_id = $1
          AND client_event_id = $2
        ORDER BY created_at DESC
        LIMIT 1
      `,
      [deviceId, event.clientEventId]
    );

    if (previousResult.rowCount) {
      const previous = previousResult.rows[0];
      const replayStatus =
        previous.status === "conflict" || previous.status === "retryable" ? previous.status : "replayed";
      const replayError =
        replayStatus === "replayed" ? null : previous.error_message;
      const replayCode =
        replayStatus === "replayed" ? null : previous.error_code;
      const replayResult = previous.result ?? {};

      await client.query(
        `
          INSERT INTO sync_events (
            batch_id,
            device_id,
            event_type,
            payload,
            client_event_id,
            client_sequence,
            status,
            idempotency_key,
            error_code,
            error_message,
            acknowledged_at,
            processed_at,
            result
          )
          VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, NOW(), NOW(), $11::jsonb)
        `,
        [
          batchId,
          deviceId,
          event.kind,
          JSON.stringify(event.payload),
          event.clientEventId,
          event.sequence,
          replayStatus,
          getEventIdempotencyKey(event),
          replayCode,
          replayError,
          JSON.stringify({
            ...replayResult,
            replayed: replayStatus === "replayed" || replayResult.replayed === true
          })
        ]
      );

      return {
        clientEventId: event.clientEventId,
        sequence: event.sequence,
        kind: event.kind,
        status: replayStatus,
        replayed: replayStatus === "replayed",
        errorCode: replayCode,
        errorMessage: replayError,
        result: {
          ...replayResult,
          replayed: replayStatus === "replayed" || replayResult.replayed === true
        }
      } satisfies ProcessedSyncEvent;
    }

    try {
      if (event.kind === "operation.execute") {
        const payload = {
          ...event.payload,
          clientOperationId: event.payload.clientOperationId ?? event.clientEventId
        };
        const response = await executeOperation(client, actor, payload);
        const result = {
          movementId: response.movementId,
          taskState: response.taskState,
          createdAt: response.createdAt,
          replayed: response.replayed
        };
        const status = response.replayed ? "replayed" : "acked";

        await client.query(
          `
            INSERT INTO sync_events (
              batch_id,
              device_id,
              event_type,
              payload,
              client_event_id,
              client_sequence,
              status,
              idempotency_key,
              acknowledged_at,
              processed_at,
              result
            )
            VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, NOW(), NOW(), $9::jsonb)
          `,
          [
            batchId,
            deviceId,
            event.kind,
            JSON.stringify(payload),
            event.clientEventId,
            event.sequence,
            status,
            payload.clientOperationId,
            JSON.stringify(result)
          ]
        );

        return {
          clientEventId: event.clientEventId,
          sequence: event.sequence,
          kind: event.kind,
          status,
          replayed: response.replayed,
          errorCode: null,
          errorMessage: null,
          result
        } satisfies ProcessedSyncEvent;
      }

      const task = await transitionTaskStatus(
        client,
        actor.warehouseId,
        actor,
        event.payload.taskId,
        event.payload.status
      );

      await recordAudit(client, actor.warehouseId, actor.userId, "task", task.id, "status_changed", {
        status: task.status,
        completedQuantity: task.completedQuantity,
        plannedQuantity: task.plannedQuantity,
        source: "sync"
      });

      const result = {
        taskState: task,
        createdAt: new Date().toISOString(),
        replayed: false
      };

      await client.query(
        `
          INSERT INTO sync_events (
            batch_id,
            device_id,
            event_type,
            payload,
            client_event_id,
            client_sequence,
            status,
            idempotency_key,
            acknowledged_at,
            processed_at,
            result
          )
          VALUES ($1, $2, $3, $4::jsonb, $5, $6, 'acked', $7, NOW(), NOW(), $8::jsonb)
        `,
        [
          batchId,
          deviceId,
          event.kind,
          JSON.stringify(event.payload),
          event.clientEventId,
          event.sequence,
          getEventIdempotencyKey(event),
          JSON.stringify(result)
        ]
      );

      return {
        clientEventId: event.clientEventId,
        sequence: event.sequence,
        kind: event.kind,
        status: "acked",
        replayed: false,
        errorCode: null,
        errorMessage: null,
        result
      } satisfies ProcessedSyncEvent;
    } catch (error) {
      const classified = classifySyncError(error);

      await client.query(
        `
          INSERT INTO sync_events (
            batch_id,
            device_id,
            event_type,
            payload,
            client_event_id,
            client_sequence,
            status,
            idempotency_key,
            error_code,
            error_message,
            acknowledged_at,
            processed_at,
            result
          )
          VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, NOW(), NOW(), '{}'::jsonb)
        `,
        [
          batchId,
          deviceId,
          event.kind,
          JSON.stringify(event.payload),
          event.clientEventId,
          event.sequence,
          classified.status,
          getEventIdempotencyKey(event),
          classified.errorCode,
          classified.errorMessage
        ]
      );

      return {
        clientEventId: event.clientEventId,
        sequence: event.sequence,
        kind: event.kind,
        status: classified.status,
        replayed: false,
        errorCode: classified.errorCode,
        errorMessage: classified.errorMessage,
        result: {}
      } satisfies ProcessedSyncEvent;
    }
  });
}

export async function processSyncBatch(actor: AuthUser, input: SyncBatchInput) {
  const existing = await loadBatchResponse(actor.warehouseId, input.batchId);
  if (existing) {
    return existing;
  }

  const created = await insertBatch(actor, input);
  if (!created.inserted) {
    const concurrent = await loadBatchResponse(actor.warehouseId, input.batchId);
    if (concurrent) {
      return concurrent;
    }
  }

  await query(
    `
      UPDATE sync_batches
      SET status = 'processing',
          last_attempt_at = NOW()
      WHERE id = $1
        AND warehouse_id = $2
    `,
    [input.batchId, actor.warehouseId]
  );

  const processedEvents: ProcessedSyncEvent[] = [];
  const summary = emptySummary();
  let acknowledgedCheckpoint = input.checkpoint;

  for (const event of input.events) {
    const processed = await processSyncEvent(actor, input.batchId, created.device.id, event);
    processedEvents.push(processed);
    summary.received += 1;

    if (processed.status === "acked") {
      summary.acked += 1;
      acknowledgedCheckpoint = Math.max(acknowledgedCheckpoint, processed.sequence);
    } else if (processed.status === "replayed") {
      summary.replayed += 1;
      acknowledgedCheckpoint = Math.max(acknowledgedCheckpoint, processed.sequence);
    } else if (processed.status === "conflict") {
      summary.conflicts += 1;
      acknowledgedCheckpoint = Math.max(acknowledgedCheckpoint, processed.sequence);
    } else {
      summary.retryable += 1;
    }
  }

  const batchStatus = summary.retryable > 0 ? "failed" : "processed";
  const lastError =
    processedEvents.find((item) => item.status === "retryable") ??
    processedEvents.find((item) => item.status === "conflict") ??
    null;

  await query(
    `
      UPDATE sync_batches
      SET status = $3,
          events_count = $4,
          ack_checkpoint = $5,
          summary = $6::jsonb,
          error_message = $7,
          last_error_code = $8,
          acknowledged_at = COALESCE(acknowledged_at, NOW()),
          processed_at = NOW(),
          app_version = $9,
          last_attempt_at = NOW()
      WHERE id = $1
        AND warehouse_id = $2
    `,
    [
      input.batchId,
      actor.warehouseId,
      batchStatus,
      input.events.length,
      acknowledgedCheckpoint,
      JSON.stringify(summary),
      lastError?.errorMessage ?? null,
      lastError?.errorCode ?? null,
      input.device.appVersion
    ]
  );

  return {
    batchId: input.batchId,
    status: batchStatus === "failed" ? "failed" : "processed",
    acknowledgedAt: new Date().toISOString(),
    processedAt: new Date().toISOString(),
    checkpoint: {
      sent: input.checkpoint,
      acknowledged: acknowledgedCheckpoint
    },
    summary,
    events: processedEvents.map((event) => ({
      clientEventId: event.clientEventId,
      sequence: event.sequence,
      kind: event.kind,
      status: event.status,
      replayed: event.replayed,
      errorCode: event.errorCode,
      errorMessage: event.errorMessage,
      movementId: typeof event.result.movementId === "string" ? event.result.movementId : null,
      taskState: typeof event.result.taskState === "object" && event.result.taskState ? event.result.taskState : null,
      createdAt: typeof event.result.createdAt === "string" ? event.result.createdAt : null
    })),
    device: {
      id: created.device.id,
      name: created.device.name,
      appVersion: created.device.app_version,
      lastSeenAt: created.device.last_seen_at ?? new Date().toISOString()
    }
  };
}

export async function listSyncBatches(
  warehouseId: string,
  actor: AuthUser,
  filters?: { limit?: number; status?: "processed" | "failed" | "processing" | "received" }
) {
  if (!managerRoles.includes(actor.role as (typeof managerRoles)[number])) {
    return [];
  }

  const params: unknown[] = [warehouseId];
  let sql = `
    SELECT batches.id,
           batches.status,
           batches.checkpoint,
           batches.ack_checkpoint,
           batches.events_count,
           batches.summary,
           batches.app_version,
           batches.error_message,
           batches.last_error_code,
           batches.received_at,
           batches.acknowledged_at,
           batches.processed_at,
           devices.id AS device_id,
           devices.name AS device_name,
           devices.platform AS device_platform,
           issue.event_type AS issue_event_type,
           issue.status AS issue_status,
           issue.error_message AS issue_message,
           issue.processed_at AS issue_at
    FROM sync_batches batches
    INNER JOIN devices ON devices.id = batches.device_id
    LEFT JOIN LATERAL (
      SELECT event_type, status, error_message, processed_at
      FROM sync_events
      WHERE batch_id = batches.id
        AND status IN ('conflict', 'retryable')
      ORDER BY processed_at DESC NULLS LAST, created_at DESC
      LIMIT 1
    ) issue ON TRUE
    WHERE batches.warehouse_id = $1
  `;

  if (filters?.status) {
    params.push(filters.status);
    sql += ` AND batches.status = $${params.length}`;
  }

  params.push(Math.min(filters?.limit ?? 12, 50));
  sql += ` ORDER BY batches.received_at DESC LIMIT $${params.length}`;

  const result = await query<BatchRow>(sql, params);

  return result.rows.map((row) => {
    const summary = parseSummary(row.summary, row.events_count);

    return {
      id: row.id,
      status: row.status,
      deviceName: row.device_name,
      devicePlatform: row.device_platform,
      appVersion: row.app_version ?? "0.0.0",
      checkpoint: Number(row.checkpoint ?? 0),
      ackCheckpoint: Number(row.ack_checkpoint ?? 0),
      eventsCount: row.events_count,
      summary: {
        acked: summary.acked,
        replayed: summary.replayed,
        conflicts: summary.conflicts,
        retryable: summary.retryable
      },
      errorMessage: row.error_message,
      errorCode: row.last_error_code,
      receivedAt: row.received_at,
      acknowledgedAt: row.acknowledged_at,
      processedAt: row.processed_at,
      lastIssue:
        row.issue_event_type || row.issue_message
          ? {
              kind: row.issue_event_type,
              status: row.issue_status,
              message: row.issue_message,
              at: row.issue_at
            }
          : null
    };
  });
}
