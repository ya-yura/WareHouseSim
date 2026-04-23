import { query } from "../db";
import { toCsv } from "../utils";

type DiscrepancyRow = {
  id: string;
  session_id: string;
  session_title: string;
  session_type: string;
  sku_code: string;
  sku_name: string;
  unit: string;
  location_code: string;
  system_quantity: number;
  counted_quantity: number;
  delta_quantity: number;
  counted_at: string | null;
};

type PendingTaskRow = {
  id: string;
  type: string;
  status: string;
  priority: string;
  title: string;
  sku_code: string | null;
  sku_name: string | null;
  assignee_name: string | null;
  source_location_code: string | null;
  target_location_code: string | null;
  planned_quantity: number;
  completed_quantity: number;
  updated_at: string;
  age_hours: string;
};

type NegativeBalanceRow = {
  id: string;
  sku_code: string;
  sku_name: string;
  location_code: string;
  quantity: number;
  updated_at: string;
};

function toNumber(value: string | number | null | undefined) {
  return Number(value ?? 0);
}

export async function listDiscrepancyReport(warehouseId: string) {
  const result = await query<DiscrepancyRow>(
    `
      SELECT lines.id,
             sessions.id AS session_id,
             sessions.title AS session_title,
             sessions.session_type,
             sku.sku_code,
             sku.name AS sku_name,
             sku.unit,
             location.code AS location_code,
             lines.system_quantity,
             lines.counted_quantity,
             lines.delta_quantity,
             lines.counted_at
      FROM inventory_count_lines lines
      INNER JOIN inventory_sessions sessions ON sessions.id = lines.session_id
      INNER JOIN skus sku ON sku.id = lines.sku_id
      INNER JOIN locations location ON location.id = lines.location_id
      WHERE lines.warehouse_id = $1
        AND sessions.status = 'completed'
        AND lines.is_counted = TRUE
        AND lines.delta_quantity <> 0
      ORDER BY ABS(lines.delta_quantity) DESC, COALESCE(lines.counted_at, lines.updated_at) DESC
      LIMIT 100
    `,
    [warehouseId]
  );

  return result.rows.map((row) => ({
    id: row.id,
    sessionId: row.session_id,
    sessionTitle: row.session_title,
    sessionType: row.session_type,
    skuCode: row.sku_code,
    skuName: row.sku_name,
    unit: row.unit,
    locationCode: row.location_code,
    systemQuantity: row.system_quantity,
    countedQuantity: row.counted_quantity,
    deltaQuantity: row.delta_quantity,
    countedAt: row.counted_at
  }));
}

export async function listPendingTasksReport(warehouseId: string) {
  const result = await query<PendingTaskRow>(
    `
      SELECT tasks.id,
             tasks.type,
             tasks.status,
             tasks.priority,
             tasks.title,
             skus.sku_code,
             skus.name AS sku_name,
             assignee.full_name AS assignee_name,
             source.code AS source_location_code,
             target.code AS target_location_code,
             tasks.planned_quantity,
             tasks.completed_quantity,
             tasks.updated_at,
             ROUND(EXTRACT(EPOCH FROM (NOW() - tasks.updated_at)) / 3600, 1)::text AS age_hours
      FROM tasks
      LEFT JOIN skus ON skus.id = tasks.sku_id
      LEFT JOIN users assignee ON assignee.id = tasks.assigned_to
      LEFT JOIN locations source ON source.id = tasks.source_location_id
      LEFT JOIN locations target ON target.id = tasks.target_location_id
      WHERE tasks.warehouse_id = $1
        AND tasks.status IN ('open', 'in_progress')
      ORDER BY
        CASE tasks.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
        tasks.updated_at ASC
      LIMIT 100
    `,
    [warehouseId]
  );

  return result.rows.map((row) => ({
    id: row.id,
    type: row.type,
    status: row.status,
    priority: row.priority,
    title: row.title,
    skuCode: row.sku_code,
    skuName: row.sku_name,
    assigneeName: row.assignee_name,
    sourceLocationCode: row.source_location_code,
    targetLocationCode: row.target_location_code,
    plannedQuantity: row.planned_quantity,
    completedQuantity: row.completed_quantity,
    remainingQuantity: Math.max(row.planned_quantity - row.completed_quantity, 0),
    updatedAt: row.updated_at,
    ageHours: toNumber(row.age_hours)
  }));
}

export async function listNegativeBalancesReport(warehouseId: string) {
  const result = await query<NegativeBalanceRow>(
    `
      SELECT balances.id,
             skus.sku_code,
             skus.name AS sku_name,
             locations.code AS location_code,
             balances.quantity,
             balances.updated_at
      FROM stock_balances balances
      INNER JOIN skus ON skus.id = balances.sku_id
      INNER JOIN locations ON locations.id = balances.location_id
      WHERE balances.warehouse_id = $1
        AND balances.quantity < 0
      ORDER BY balances.updated_at DESC
      LIMIT 100
    `,
    [warehouseId]
  );

  return result.rows.map((row) => ({
    id: row.id,
    skuCode: row.sku_code,
    skuName: row.sku_name,
    locationCode: row.location_code,
    quantity: row.quantity,
    updatedAt: row.updated_at
  }));
}

export async function getReportsOverview(warehouseId: string) {
  const [discrepancies, pendingTasks, negativeBalances] = await Promise.all([
    listDiscrepancyReport(warehouseId),
    listPendingTasksReport(warehouseId),
    listNegativeBalancesReport(warehouseId)
  ]);

  return {
    generatedAt: new Date().toISOString(),
    summary: {
      discrepancies: discrepancies.length,
      pendingTasks: pendingTasks.length,
      negativeBalances: negativeBalances.length
    },
    discrepancies,
    pendingTasks,
    negativeBalances
  };
}

export async function exportReportCsv(
  warehouseId: string,
  kind: "discrepancies" | "pending_tasks" | "negative_balances"
) {
  if (kind === "discrepancies") {
    const rows = await listDiscrepancyReport(warehouseId);
    return toCsv(
      rows.map((row) => ({
        session_title: row.sessionTitle,
        session_type: row.sessionType,
        sku_code: row.skuCode,
        sku_name: row.skuName,
        location_code: row.locationCode,
        system_quantity: row.systemQuantity,
        counted_quantity: row.countedQuantity,
        delta_quantity: row.deltaQuantity,
        counted_at: row.countedAt ?? ""
      }))
    );
  }

  if (kind === "pending_tasks") {
    const rows = await listPendingTasksReport(warehouseId);
    return toCsv(
      rows.map((row) => ({
        type: row.type,
        status: row.status,
        priority: row.priority,
        title: row.title,
        sku_code: row.skuCode ?? "",
        sku_name: row.skuName ?? "",
        assignee: row.assigneeName ?? "",
        source_location: row.sourceLocationCode ?? "",
        target_location: row.targetLocationCode ?? "",
        planned_quantity: row.plannedQuantity,
        completed_quantity: row.completedQuantity,
        remaining_quantity: row.remainingQuantity,
        age_hours: row.ageHours,
        updated_at: row.updatedAt
      }))
    );
  }

  const rows = await listNegativeBalancesReport(warehouseId);
  return toCsv(
    rows.map((row) => ({
      sku_code: row.skuCode,
      sku_name: row.skuName,
      location_code: row.locationCode,
      quantity: row.quantity,
      updated_at: row.updatedAt
    }))
  );
}
