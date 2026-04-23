import { PoolClient } from "pg";
import { z } from "zod";
import { AuthUser } from "../auth";
import { query } from "../db";
import { inventorySessionStatusSchema, inventorySessionTypeSchema } from "../types";
import { badRequest, notFound } from "../utils";
import { getBalanceForUpdate, lockBalanceKeys, recordAudit, setBalance } from "./inventory";

export const inventoryScopeKindSchema = z.enum(["all", "locations", "skus", "tasks"]);

export type InventoryScopeKind = z.infer<typeof inventoryScopeKindSchema>;
export type InventorySessionType = z.infer<typeof inventorySessionTypeSchema>;
export type InventorySessionStatus = z.infer<typeof inventorySessionStatusSchema>;

export type InventorySessionCreateInput = {
  title: string;
  note: string;
  sessionType: InventorySessionType;
  scopeKind: InventoryScopeKind;
  locationIds?: string[];
  skuIds?: string[];
  taskIds?: string[];
};

export type InventoryCountInput = {
  countedQuantity: number;
  note: string;
};

type InventoryScope = {
  locationIds?: string[];
  skuIds?: string[];
  taskIds?: string[];
};

type SessionSummaryRow = {
  id: string;
  title: string;
  note: string;
  session_type: InventorySessionType;
  status: InventorySessionStatus;
  scope_kind: InventoryScopeKind;
  scope: InventoryScope | null;
  started_at: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
  created_by_name: string | null;
  closed_by_name: string | null;
  planned_lines: string;
  counted_lines: string;
  discrepancy_lines: string;
  adjusted_lines: string;
};

type SessionLineRow = {
  id: string;
  system_quantity: number;
  counted_quantity: number;
  delta_quantity: number;
  is_counted: boolean;
  counted_at: string | null;
  note: string;
  adjustment_movement_id: string | null;
  counted_by_name: string | null;
  sku_id: string;
  sku_code: string;
  barcode: string;
  sku_name: string;
  unit: string;
  location_id: string;
  location_code: string;
  location_name: string;
};

type DiscrepancyRow = {
  id: string;
  session_id: string;
  session_title: string;
  session_type: InventorySessionType;
  sku_id: string;
  sku_code: string;
  barcode: string;
  sku_name: string;
  unit: string;
  location_id: string;
  location_code: string;
  location_name: string;
  system_quantity: number;
  counted_quantity: number;
  delta_quantity: number;
  counted_at: string | null;
  counted_by_name: string | null;
  note: string;
  adjustment_movement_id: string | null;
};

type PreparedLine = {
  skuId: string;
  locationId: string;
  systemQuantity: number;
};

type SessionForUpdateRow = {
  id: string;
  title: string;
  session_type: InventorySessionType;
  status: InventorySessionStatus;
};

type CountLineForUpdateRow = {
  id: string;
  sku_id: string;
  location_id: string;
  system_quantity: number;
  counted_quantity: number;
  delta_quantity: number;
  is_counted: boolean;
  adjustment_movement_id: string | null;
};

type CountLineCloseRow = CountLineForUpdateRow;

function toNumber(value: string | number | null | undefined) {
  return Number(value ?? 0);
}

function uniqueIds(ids?: string[]) {
  return [...new Set((ids ?? []).filter(Boolean))];
}

function normalizeScope(scopeKind: InventoryScopeKind, payload: InventorySessionCreateInput): InventoryScope {
  switch (scopeKind) {
    case "all":
      return {};
    case "locations":
      return { locationIds: uniqueIds(payload.locationIds) };
    case "skus":
      return { skuIds: uniqueIds(payload.skuIds) };
    case "tasks":
      return { taskIds: uniqueIds(payload.taskIds) };
  }
}

function scopeLabel(scopeKind: InventoryScopeKind, scope: InventoryScope) {
  switch (scopeKind) {
    case "all":
      return "Весь склад";
    case "locations":
      return `${scope.locationIds?.length ?? 0} адресов`;
    case "skus":
      return `${scope.skuIds?.length ?? 0} SKU`;
    case "tasks":
      return `${scope.taskIds?.length ?? 0} заданий`;
  }
}

function mapSessionSummary(row: SessionSummaryRow) {
  const scope = row.scope ?? {};

  return {
    id: row.id,
    title: row.title,
    note: row.note,
    sessionType: row.session_type,
    status: row.status,
    scopeKind: row.scope_kind,
    scope,
    scopeLabel: scopeLabel(row.scope_kind, scope),
    startedAt: row.started_at,
    closedAt: row.closed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdByName: row.created_by_name,
    closedByName: row.closed_by_name,
    summary: {
      plannedLines: toNumber(row.planned_lines),
      countedLines: toNumber(row.counted_lines),
      discrepancyLines: toNumber(row.discrepancy_lines),
      adjustedLines: toNumber(row.adjusted_lines)
    }
  };
}

function mapSessionLine(row: SessionLineRow) {
  return {
    id: row.id,
    systemQuantity: row.system_quantity,
    countedQuantity: row.counted_quantity,
    deltaQuantity: row.delta_quantity,
    isCounted: row.is_counted,
    countedAt: row.counted_at,
    note: row.note,
    adjustmentMovementId: row.adjustment_movement_id,
    countedByName: row.counted_by_name,
    sku: {
      id: row.sku_id,
      skuCode: row.sku_code,
      barcode: row.barcode,
      name: row.sku_name,
      unit: row.unit
    },
    location: {
      id: row.location_id,
      code: row.location_code,
      name: row.location_name
    }
  };
}

function mapDiscrepancy(row: DiscrepancyRow) {
  return {
    id: row.id,
    sessionId: row.session_id,
    sessionTitle: row.session_title,
    sessionType: row.session_type,
    systemQuantity: row.system_quantity,
    countedQuantity: row.counted_quantity,
    deltaQuantity: row.delta_quantity,
    countedAt: row.counted_at,
    countedByName: row.counted_by_name,
    note: row.note,
    adjustmentMovementId: row.adjustment_movement_id,
    sku: {
      id: row.sku_id,
      skuCode: row.sku_code,
      barcode: row.barcode,
      name: row.sku_name,
      unit: row.unit
    },
    location: {
      id: row.location_id,
      code: row.location_code,
      name: row.location_name
    }
  };
}

async function getSessionForUpdate(client: PoolClient, warehouseId: string, sessionId: string) {
  const result = await client.query<SessionForUpdateRow>(
    `
      SELECT id, title, session_type, status
      FROM inventory_sessions
      WHERE warehouse_id = $1
        AND id = $2
      FOR UPDATE
    `,
    [warehouseId, sessionId]
  );

  if (!result.rowCount) {
    throw notFound("Сессия инвентаризации не найдена");
  }

  return result.rows[0];
}

async function assertSelectedLocations(client: PoolClient, warehouseId: string, locationIds: string[]) {
  if (locationIds.length === 0) {
    throw badRequest("Для выборочной инвентаризации выберите хотя бы одну ячейку.");
  }

  const result = await client.query<{ id: string }>(
    `
      SELECT id
      FROM locations
      WHERE warehouse_id = $1
        AND id = ANY($2::uuid[])
    `,
    [warehouseId, locationIds]
  );

  if (result.rows.length !== locationIds.length) {
    throw badRequest("Часть выбранных адресов не найдена в текущем складе.");
  }
}

async function assertSelectedSkus(client: PoolClient, warehouseId: string, skuIds: string[]) {
  if (skuIds.length === 0) {
    throw badRequest("Для выборочной инвентаризации выберите хотя бы один SKU.");
  }

  const result = await client.query<{ id: string }>(
    `
      SELECT id
      FROM skus
      WHERE warehouse_id = $1
        AND id = ANY($2::uuid[])
    `,
    [warehouseId, skuIds]
  );

  if (result.rows.length !== skuIds.length) {
    throw badRequest("Часть выбранных SKU не найдена в текущем складе.");
  }
}

async function prepareBalanceLines(
  client: PoolClient,
  warehouseId: string,
  filters: {
    locationIds?: string[];
    skuIds?: string[];
  }
) {
  const params: unknown[] = [warehouseId];
  let sql = `
    SELECT sb.sku_id,
           sb.location_id,
           sb.quantity
    FROM stock_balances sb
    WHERE sb.warehouse_id = $1
  `;

  if (filters.locationIds?.length) {
    params.push(filters.locationIds);
    sql += ` AND sb.location_id = ANY($${params.length}::uuid[])`;
  }

  if (filters.skuIds?.length) {
    params.push(filters.skuIds);
    sql += ` AND sb.sku_id = ANY($${params.length}::uuid[])`;
  }

  sql += " ORDER BY sb.location_id ASC, sb.sku_id ASC";

  const result = await client.query<{ sku_id: string; location_id: string; quantity: number }>(sql, params);

  return result.rows.map((row) => ({
    skuId: row.sku_id,
    locationId: row.location_id,
    systemQuantity: row.quantity
  }));
}

async function prepareTaskLines(client: PoolClient, warehouseId: string, taskIds: string[]) {
  if (taskIds.length === 0) {
    throw badRequest("Для task-based инвентаризации выберите хотя бы одно задание.");
  }

  const result = await client.query<{
    id: string;
    type: string;
    title: string;
    sku_id: string | null;
    location_id: string | null;
    system_quantity: number | null;
  }>(
    `
      SELECT t.id,
             t.type,
             t.title,
             t.sku_id,
             COALESCE(t.source_location_id, t.target_location_id) AS location_id,
             sb.quantity AS system_quantity
      FROM tasks t
      LEFT JOIN stock_balances sb
        ON sb.warehouse_id = t.warehouse_id
       AND sb.sku_id = t.sku_id
       AND sb.location_id = COALESCE(t.source_location_id, t.target_location_id)
      WHERE t.warehouse_id = $1
        AND t.id = ANY($2::uuid[])
    `,
    [warehouseId, taskIds]
  );

  if (result.rows.length !== taskIds.length) {
    throw badRequest("Часть выбранных задач не найдена в текущем складе.");
  }

  const lines = new Map<string, PreparedLine>();

  for (const row of result.rows) {
    if (row.type !== "count") {
      throw badRequest(`Задание «${row.title}» нельзя использовать для инвентаризации по задачам.`);
    }

    if (!row.sku_id || !row.location_id) {
      throw badRequest(`Задание «${row.title}» не содержит пары SKU + адрес для пересчета.`);
    }

    lines.set(`${row.sku_id}:${row.location_id}`, {
      skuId: row.sku_id,
      locationId: row.location_id,
      systemQuantity: row.system_quantity ?? 0
    });
  }

  return [...lines.values()];
}

async function prepareInventoryLines(
  client: PoolClient,
  warehouseId: string,
  payload: InventorySessionCreateInput
) {
  const scope = normalizeScope(payload.scopeKind, payload);

  let lines: PreparedLine[] = [];

  switch (payload.scopeKind) {
    case "all":
      lines = await prepareBalanceLines(client, warehouseId, {});
      break;
    case "locations":
      await assertSelectedLocations(client, warehouseId, scope.locationIds ?? []);
      lines = await prepareBalanceLines(client, warehouseId, {
        locationIds: scope.locationIds
      });
      break;
    case "skus":
      await assertSelectedSkus(client, warehouseId, scope.skuIds ?? []);
      lines = await prepareBalanceLines(client, warehouseId, {
        skuIds: scope.skuIds
      });
      break;
    case "tasks":
      lines = await prepareTaskLines(client, warehouseId, scope.taskIds ?? []);
      break;
  }

  if (lines.length === 0) {
    throw badRequest("В выбранном контуре нет строк для пересчета. Уточните scope или подготовьте остатки.");
  }

  return {
    scope,
    lines
  };
}

async function insertInventoryLines(
  client: PoolClient,
  actor: AuthUser,
  sessionId: string,
  lines: PreparedLine[]
) {
  for (const line of lines) {
    await client.query(
      `
        INSERT INTO inventory_count_lines (
          tenant_id,
          warehouse_id,
          session_id,
          sku_id,
          location_id,
          system_quantity,
          counted_quantity,
          delta_quantity,
          is_counted,
          note
        )
        VALUES ($1, $2, $3, $4, $5, $6, $6, 0, FALSE, '')
      `,
      [actor.tenantId, actor.warehouseId, sessionId, line.skuId, line.locationId, line.systemQuantity]
    );
  }
}

async function getCountLineForUpdate(client: PoolClient, sessionId: string, lineId: string) {
  const result = await client.query<CountLineForUpdateRow>(
    `
      SELECT id,
             sku_id,
             location_id,
             system_quantity,
             counted_quantity,
             delta_quantity,
             is_counted,
             adjustment_movement_id
      FROM inventory_count_lines
      WHERE session_id = $1
        AND id = $2
      FOR UPDATE
    `,
    [sessionId, lineId]
  );

  if (!result.rowCount) {
    throw notFound("Строка пересчета не найдена");
  }

  return result.rows[0];
}

function assertStatus(
  current: InventorySessionStatus,
  allowed: InventorySessionStatus[],
  message: string
) {
  if (!allowed.includes(current)) {
    throw badRequest(message);
  }
}

async function transitionInventorySession(
  client: PoolClient,
  actor: AuthUser,
  sessionId: string,
  nextStatus: InventorySessionStatus,
  allowedStatuses: InventorySessionStatus[],
  errorMessage: string,
  action: "started" | "paused" | "resumed"
) {
  const session = await getSessionForUpdate(client, actor.warehouseId, sessionId);
  assertStatus(session.status, allowedStatuses, errorMessage);

  await client.query(
    `
      UPDATE inventory_sessions
      SET status = $3,
          started_at = CASE
            WHEN $3 = 'in_progress' AND started_at IS NULL THEN NOW()
            ELSE started_at
          END,
          updated_at = NOW()
      WHERE warehouse_id = $1
        AND id = $2
    `,
    [actor.warehouseId, session.id, nextStatus]
  );

  await recordAudit(client, actor.warehouseId, actor.userId, "inventory_session", session.id, action, {
    status: nextStatus,
    title: session.title,
    sessionType: session.session_type
  });
}

export async function createInventorySession(client: PoolClient, actor: AuthUser, payload: InventorySessionCreateInput) {
  const prepared = await prepareInventoryLines(client, actor.warehouseId, payload);

  const inserted = await client.query<{ id: string }>(
    `
      INSERT INTO inventory_sessions (
        tenant_id,
        warehouse_id,
        session_type,
        status,
        created_by,
        title,
        note,
        scope_kind,
        scope
      )
      VALUES ($1, $2, $3, 'draft', $4, $5, $6, $7, $8::jsonb)
      RETURNING id
    `,
    [
      actor.tenantId,
      actor.warehouseId,
      payload.sessionType,
      actor.userId,
      payload.title,
      payload.note,
      payload.scopeKind,
      JSON.stringify(prepared.scope)
    ]
  );

  await insertInventoryLines(client, actor, inserted.rows[0].id, prepared.lines);

  await recordAudit(client, actor.warehouseId, actor.userId, "inventory_session", inserted.rows[0].id, "created", {
    title: payload.title,
    note: payload.note,
    sessionType: payload.sessionType,
    scopeKind: payload.scopeKind,
    scope: prepared.scope,
    plannedLines: prepared.lines.length
  });

  return inserted.rows[0].id;
}

export async function startInventorySession(client: PoolClient, actor: AuthUser, sessionId: string) {
  return transitionInventorySession(
    client,
    actor,
    sessionId,
    "in_progress",
    ["draft"],
    "Сессию можно запустить только из черновика.",
    "started"
  );
}

export async function pauseInventorySession(client: PoolClient, actor: AuthUser, sessionId: string) {
  return transitionInventorySession(
    client,
    actor,
    sessionId,
    "paused",
    ["in_progress"],
    "Поставить на паузу можно только активную сессию.",
    "paused"
  );
}

export async function resumeInventorySession(client: PoolClient, actor: AuthUser, sessionId: string) {
  return transitionInventorySession(
    client,
    actor,
    sessionId,
    "in_progress",
    ["paused"],
    "Возобновить можно только сессию на паузе.",
    "resumed"
  );
}

export async function countInventoryLine(
  client: PoolClient,
  actor: AuthUser,
  sessionId: string,
  lineId: string,
  payload: InventoryCountInput
) {
  const session = await getSessionForUpdate(client, actor.warehouseId, sessionId);
  assertStatus(
    session.status,
    ["in_progress"],
    "Фиксировать факт можно только в активной сессии инвентаризации."
  );

  const line = await getCountLineForUpdate(client, session.id, lineId);
  const deltaQuantity = payload.countedQuantity - line.system_quantity;

  await client.query(
    `
      UPDATE inventory_count_lines
      SET counted_quantity = $3,
          delta_quantity = $4,
          counted_by = $5,
          is_counted = TRUE,
          counted_at = NOW(),
          updated_at = NOW(),
          note = $6
      WHERE session_id = $1
        AND id = $2
    `,
    [session.id, line.id, payload.countedQuantity, deltaQuantity, actor.userId, payload.note]
  );

  await client.query(
    `
      UPDATE inventory_sessions
      SET updated_at = NOW()
      WHERE warehouse_id = $1
        AND id = $2
    `,
    [actor.warehouseId, session.id]
  );

  await recordAudit(client, actor.warehouseId, actor.userId, "inventory_session", session.id, "line_counted", {
    lineId: line.id,
    countedQuantity: payload.countedQuantity,
    previousCountedQuantity: line.counted_quantity,
    systemQuantity: line.system_quantity,
    deltaQuantity,
    note: payload.note
  });
}

export async function closeInventorySession(client: PoolClient, actor: AuthUser, sessionId: string) {
  const session = await getSessionForUpdate(client, actor.warehouseId, sessionId);
  assertStatus(
    session.status,
    ["in_progress", "paused"],
    "Закрыть можно только активную или приостановленную сессию."
  );

  const linesResult = await client.query<CountLineCloseRow>(
    `
      SELECT id,
             sku_id,
             location_id,
             system_quantity,
             counted_quantity,
             delta_quantity,
             is_counted,
             adjustment_movement_id
      FROM inventory_count_lines
      WHERE session_id = $1
      ORDER BY location_id ASC, sku_id ASC
      FOR UPDATE
    `,
    [session.id]
  );

  const lines = linesResult.rows;
  const countedLines = lines.filter((line) => line.is_counted);

  if (countedLines.length === 0) {
    throw badRequest("Нельзя закрыть инвентаризацию без хотя бы одной посчитанной строки.");
  }

  if (session.session_type === "full" && countedLines.length !== lines.length) {
    throw badRequest("Полная инвентаризация требует посчитать все строки перед закрытием.");
  }

  await lockBalanceKeys(
    client,
    countedLines.map((line) => ({
      warehouseId: actor.warehouseId,
      skuId: line.sku_id,
      locationId: line.location_id
    }))
  );

  let adjustmentLines = 0;

  for (const line of countedLines) {
    const currentBalance = await getBalanceForUpdate(client, actor.warehouseId, line.sku_id, line.location_id);
    const liveQuantity = currentBalance?.quantity ?? 0;

    if (line.adjustment_movement_id) {
      continue;
    }

    if (liveQuantity === line.counted_quantity) {
      continue;
    }

    const applied = await setBalance(client, actor.warehouseId, line.sku_id, line.location_id, line.counted_quantity);
    const movement = await client.query<{ id: string }>(
      `
        INSERT INTO movements (
          tenant_id,
          warehouse_id,
          type,
          sku_id,
          quantity,
          source_location_id,
          target_location_id,
          performed_by,
          note,
          metadata,
          idempotency_key
        )
        VALUES ($1, $2, 'count', $3, $4, $5, NULL, $6, $7, $8::jsonb, $9)
        RETURNING id
      `,
      [
        actor.tenantId,
        actor.warehouseId,
        line.sku_id,
        line.counted_quantity,
        line.location_id,
        actor.userId,
        "Inventory reconciliation close",
        JSON.stringify({
          inventorySessionId: session.id,
          inventoryLineId: line.id,
          systemQuantity: line.system_quantity,
          countedQuantity: line.counted_quantity,
          discrepancyDelta: line.delta_quantity,
          liveQuantityBeforeClose: liveQuantity,
          adjustmentDelta: line.counted_quantity - liveQuantity,
          appliedBalance: applied
        }),
        `inventory-close:${session.id}:${line.id}`
      ]
    );

    await client.query(
      `
        UPDATE inventory_count_lines
        SET adjustment_movement_id = $3,
            updated_at = NOW()
        WHERE session_id = $1
          AND id = $2
      `,
      [session.id, line.id, movement.rows[0].id]
    );

    await recordAudit(client, actor.warehouseId, actor.userId, "movement", movement.rows[0].id, "created", {
      type: "count",
      skuId: line.sku_id,
      locationId: line.location_id,
      inventorySessionId: session.id,
      inventoryLineId: line.id,
      systemQuantity: line.system_quantity,
      countedQuantity: line.counted_quantity,
      liveQuantityBeforeClose: liveQuantity
    });

    adjustmentLines += 1;
  }

  await client.query(
    `
      UPDATE inventory_sessions
      SET status = 'completed',
          closed_at = NOW(),
          closed_by = $3,
          updated_at = NOW()
      WHERE warehouse_id = $1
        AND id = $2
    `,
    [actor.warehouseId, session.id, actor.userId]
  );

  await recordAudit(client, actor.warehouseId, actor.userId, "inventory_session", session.id, "closed", {
    status: "completed",
    title: session.title,
    sessionType: session.session_type,
    countedLines: countedLines.length,
    plannedLines: lines.length,
    discrepancyLines: countedLines.filter((line) => line.delta_quantity !== 0).length,
    adjustmentLines
  });
}

export async function listInventorySessions(warehouseId: string) {
  const result = await query<SessionSummaryRow>(
    `
      SELECT sessions.id,
             sessions.title,
             sessions.note,
             sessions.session_type,
             sessions.status,
             sessions.scope_kind,
             sessions.scope,
             sessions.started_at,
             sessions.closed_at,
             sessions.created_at,
             sessions.updated_at,
             creator.full_name AS created_by_name,
             closer.full_name AS closed_by_name,
             COUNT(lines.id)::text AS planned_lines,
             COUNT(lines.id) FILTER (WHERE lines.is_counted = TRUE)::text AS counted_lines,
             COUNT(lines.id) FILTER (WHERE lines.is_counted = TRUE AND lines.delta_quantity <> 0)::text AS discrepancy_lines,
             COUNT(lines.id) FILTER (WHERE lines.adjustment_movement_id IS NOT NULL)::text AS adjusted_lines
      FROM inventory_sessions sessions
      LEFT JOIN inventory_count_lines lines ON lines.session_id = sessions.id
      LEFT JOIN users creator ON creator.id = sessions.created_by
      LEFT JOIN users closer ON closer.id = sessions.closed_by
      WHERE sessions.warehouse_id = $1
      GROUP BY sessions.id, creator.full_name, closer.full_name
      ORDER BY sessions.updated_at DESC, sessions.created_at DESC
    `,
    [warehouseId]
  );

  return result.rows.map(mapSessionSummary);
}

export async function getInventorySession(warehouseId: string, sessionId: string) {
  const sessionResult = await query<SessionSummaryRow>(
    `
      SELECT sessions.id,
             sessions.title,
             sessions.note,
             sessions.session_type,
             sessions.status,
             sessions.scope_kind,
             sessions.scope,
             sessions.started_at,
             sessions.closed_at,
             sessions.created_at,
             sessions.updated_at,
             creator.full_name AS created_by_name,
             closer.full_name AS closed_by_name,
             COUNT(lines.id)::text AS planned_lines,
             COUNT(lines.id) FILTER (WHERE lines.is_counted = TRUE)::text AS counted_lines,
             COUNT(lines.id) FILTER (WHERE lines.is_counted = TRUE AND lines.delta_quantity <> 0)::text AS discrepancy_lines,
             COUNT(lines.id) FILTER (WHERE lines.adjustment_movement_id IS NOT NULL)::text AS adjusted_lines
      FROM inventory_sessions sessions
      LEFT JOIN inventory_count_lines lines ON lines.session_id = sessions.id
      LEFT JOIN users creator ON creator.id = sessions.created_by
      LEFT JOIN users closer ON closer.id = sessions.closed_by
      WHERE sessions.warehouse_id = $1
        AND sessions.id = $2
      GROUP BY sessions.id, creator.full_name, closer.full_name
    `,
    [warehouseId, sessionId]
  );

  if (!sessionResult.rowCount) {
    throw notFound("Сессия инвентаризации не найдена");
  }

  const linesResult = await query<SessionLineRow>(
    `
      SELECT lines.id,
             lines.system_quantity,
             lines.counted_quantity,
             lines.delta_quantity,
             lines.is_counted,
             lines.counted_at,
             lines.note,
             lines.adjustment_movement_id,
             counter.full_name AS counted_by_name,
             sku.id AS sku_id,
             sku.sku_code,
             sku.barcode,
             sku.name AS sku_name,
             sku.unit,
             location.id AS location_id,
             location.code AS location_code,
             location.name AS location_name
      FROM inventory_count_lines lines
      INNER JOIN skus sku ON sku.id = lines.sku_id
      INNER JOIN locations location ON location.id = lines.location_id
      LEFT JOIN users counter ON counter.id = lines.counted_by
      WHERE lines.session_id = $1
      ORDER BY
        CASE WHEN lines.is_counted THEN 1 ELSE 0 END ASC,
        location.code ASC,
        sku.name ASC
    `,
    [sessionId]
  );

  return {
    ...mapSessionSummary(sessionResult.rows[0]),
    lines: linesResult.rows.map(mapSessionLine)
  };
}

export async function listInventoryDiscrepancies(warehouseId: string) {
  const result = await query<DiscrepancyRow>(
    `
      SELECT lines.id,
             sessions.id AS session_id,
             sessions.title AS session_title,
             sessions.session_type,
             sku.id AS sku_id,
             sku.sku_code,
             sku.barcode,
             sku.name AS sku_name,
             sku.unit,
             location.id AS location_id,
             location.code AS location_code,
             location.name AS location_name,
             lines.system_quantity,
             lines.counted_quantity,
             lines.delta_quantity,
             lines.counted_at,
             counter.full_name AS counted_by_name,
             lines.note,
             lines.adjustment_movement_id
      FROM inventory_count_lines lines
      INNER JOIN inventory_sessions sessions ON sessions.id = lines.session_id
      INNER JOIN skus sku ON sku.id = lines.sku_id
      INNER JOIN locations location ON location.id = lines.location_id
      LEFT JOIN users counter ON counter.id = lines.counted_by
      WHERE lines.warehouse_id = $1
        AND sessions.status = 'completed'
        AND lines.is_counted = TRUE
        AND lines.delta_quantity <> 0
      ORDER BY ABS(lines.delta_quantity) DESC, COALESCE(lines.counted_at, lines.updated_at) DESC
      LIMIT 40
    `,
    [warehouseId]
  );

  return result.rows.map(mapDiscrepancy);
}
