import { query } from "../db";

type NextActionTone = "neutral" | "warning" | "danger" | "success";

type TaskSummaryRow = {
  open_tasks: string;
  unassigned_open_tasks: string;
  high_priority_open_tasks: string;
  in_progress_tasks: string;
  completed_tasks: string;
  stalled_operations: string;
};

type InventorySummaryRow = {
  sku_count: string;
  location_count: string;
  total_units: string;
  discrepancy_lines: string;
  negative_balances: string;
  problem_sku_count: string;
};

type ProblemSkuRow = {
  id: string;
  sku_code: string;
  name: string;
  total_quantity: string;
  reorder_point: number;
};

type DiscrepancyRow = {
  id: string;
  sku_code: string;
  sku_name: string;
  location_code: string;
  delta_quantity: number;
  created_at: string;
};

type PendingOperationRow = {
  id: string;
  type: string;
  status: string;
  priority: string;
  title: string;
  updated_at: string;
  assignee_name: string | null;
  age_hours: string;
};

type RecentMovementRow = {
  id: string;
  type: string;
  quantity: number;
  created_at: string;
  sku_name: string;
  performed_by_name: string;
};

type DashboardStats = {
  openTasks: number;
  unassignedOpenTasks: number;
  highPriorityOpenTasks: number;
  inProgressTasks: number;
  completedTasks: number;
  stalledOperations: number;
  skuCount: number;
  locationCount: number;
  totalUnits: number;
  discrepancyLines: number;
  negativeBalances: number;
  problemSkuCount: number;
};

function toNumber(value: string | number | null | undefined) {
  return Number(value ?? 0);
}

function action(
  id: string,
  title: string,
  description: string,
  href: string,
  label: string,
  tone: NextActionTone
) {
  return { id, title, description, href, label, tone };
}

function buildNextActions(stats: DashboardStats) {
  const actions = [];

  if (stats.unassignedOpenTasks > 0) {
    actions.push(
      action(
        "assign-open-tasks",
        "Раздать незакрепленную работу",
        `${stats.unassignedOpenTasks} заданий еще без исполнителя. Команда может ждать старта.`,
        "/tasks",
        "Открыть операции",
        "warning"
      )
    );
  }

  if (stats.highPriorityOpenTasks > 0) {
    actions.push(
      action(
        "high-priority",
        "Закрыть срочный хвост",
        `${stats.highPriorityOpenTasks} приоритетных заданий ждут решения прямо сейчас.`,
        "/tasks",
        "Перейти к срочным",
        "danger"
      )
    );
  }

  if (stats.discrepancyLines > 0) {
    actions.push(
      action(
        "discrepancies",
        "Разобрать расхождения пересчета",
        `${stats.discrepancyLines} строк показывают расхождение между системой и фактом.`,
        "/stock",
        "Проверить остатки",
        "warning"
      )
    );
  }

  if (stats.problemSkuCount > 0) {
    actions.push(
      action(
        "problem-skus",
        "Подтянуть проблемные SKU",
        `${stats.problemSkuCount} позиций уже на границе минимального остатка.`,
        "/catalog",
        "Открыть основу",
        "warning"
      )
    );
  }

  if (stats.stalledOperations > 0) {
    actions.push(
      action(
        "stalled-operations",
        "Сдвинуть зависшие операции",
        `${stats.stalledOperations} операций давно не двигались и требуют вмешательства.`,
        "/tasks",
        "Проверить статус",
        "danger"
      )
    );
  }

  if (stats.negativeBalances > 0) {
    actions.push(
      action(
        "negative-balances",
        "Остановить неверный остаток",
        `${stats.negativeBalances} ячеек показывают отрицательный остаток. Нужна немедленная проверка.`,
        "/stock",
        "Открыть остатки",
        "danger"
      )
    );
  }

  if (actions.length === 0) {
    actions.push(
      action(
        "all-clear",
        "Контур сегодня выглядит стабильно",
        "Критичных сигналов нет. Можно перейти к постановке следующей волны задач.",
        "/tasks",
        "Планировать смену",
        "success"
      )
    );
  }

  return actions.slice(0, 4);
}

export async function getDashboardData(warehouseId: string) {
  const [taskSummary, inventorySummary, problemSkus, discrepancies, pendingOperations, recentMovements] =
    await Promise.all([
      query<TaskSummaryRow>(
        `
          SELECT
            COUNT(*) FILTER (WHERE status = 'open')::text AS open_tasks,
            COUNT(*) FILTER (WHERE status = 'open' AND assigned_to IS NULL)::text AS unassigned_open_tasks,
            COUNT(*) FILTER (WHERE status = 'open' AND priority = 'high')::text AS high_priority_open_tasks,
            COUNT(*) FILTER (WHERE status = 'in_progress')::text AS in_progress_tasks,
            COUNT(*) FILTER (WHERE status = 'completed')::text AS completed_tasks,
            COUNT(*) FILTER (
              WHERE status IN ('open', 'in_progress')
                AND updated_at < NOW() - INTERVAL '4 hours'
            )::text AS stalled_operations
          FROM tasks
          WHERE warehouse_id = $1
        `,
        [warehouseId]
      ),
      query<InventorySummaryRow>(
        `
          SELECT
            (SELECT COUNT(*) FROM skus WHERE warehouse_id = $1 AND active = TRUE)::text AS sku_count,
            (SELECT COUNT(*) FROM locations WHERE warehouse_id = $1 AND active = TRUE)::text AS location_count,
            COALESCE((SELECT SUM(quantity) FROM stock_balances WHERE warehouse_id = $1), 0)::text AS total_units,
            (
              SELECT COUNT(*)::text
              FROM inventory_count_lines icl
              INNER JOIN inventory_sessions sessions ON sessions.id = icl.session_id
              WHERE icl.warehouse_id = $1
                AND sessions.status = 'completed'
                AND icl.is_counted = TRUE
                AND icl.delta_quantity <> 0
            ) AS discrepancy_lines,
            (
              SELECT COUNT(*)::text
              FROM stock_balances
              WHERE warehouse_id = $1
                AND quantity < 0
            ) AS negative_balances,
            (
              SELECT COUNT(*)::text
              FROM (
                SELECT s.id
                FROM skus s
                LEFT JOIN stock_balances sb
                  ON sb.sku_id = s.id
                 AND sb.warehouse_id = s.warehouse_id
                WHERE s.warehouse_id = $1
                  AND s.active = TRUE
                GROUP BY s.id
                HAVING COALESCE(SUM(sb.quantity), 0) <= s.reorder_point
              ) risk_skus
            ) AS problem_sku_count
        `,
        [warehouseId]
      ),
      query<ProblemSkuRow>(
        `
          SELECT s.id,
                 s.sku_code,
                 s.name,
                 COALESCE(SUM(sb.quantity), 0)::text AS total_quantity,
                 s.reorder_point
          FROM skus s
          LEFT JOIN stock_balances sb
            ON sb.sku_id = s.id
           AND sb.warehouse_id = s.warehouse_id
          WHERE s.warehouse_id = $1
            AND s.active = TRUE
          GROUP BY s.id
          HAVING COALESCE(SUM(sb.quantity), 0) <= s.reorder_point
          ORDER BY COALESCE(SUM(sb.quantity), 0) ASC, s.name ASC
          LIMIT 5
        `,
        [warehouseId]
      ),
      query<DiscrepancyRow>(
        `
          SELECT icl.id,
                 s.sku_code,
                 s.name AS sku_name,
                 l.code AS location_code,
                 icl.delta_quantity,
                 icl.created_at
          FROM inventory_count_lines icl
          INNER JOIN inventory_sessions sessions ON sessions.id = icl.session_id
          INNER JOIN skus s ON s.id = icl.sku_id
          INNER JOIN locations l ON l.id = icl.location_id
          WHERE icl.warehouse_id = $1
            AND sessions.status = 'completed'
            AND icl.is_counted = TRUE
            AND icl.delta_quantity <> 0
          ORDER BY ABS(icl.delta_quantity) DESC, icl.created_at DESC
          LIMIT 5
        `,
        [warehouseId]
      ),
      query<PendingOperationRow>(
        `
          SELECT t.id,
                 t.type,
                 t.status,
                 t.priority,
                 t.title,
                 t.updated_at,
                 assignee.full_name AS assignee_name,
                 ROUND(EXTRACT(EPOCH FROM (NOW() - t.updated_at)) / 3600, 1)::text AS age_hours
          FROM tasks t
          LEFT JOIN users assignee ON assignee.id = t.assigned_to
          WHERE t.warehouse_id = $1
            AND t.status IN ('open', 'in_progress')
          ORDER BY
            CASE t.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
            t.updated_at ASC
          LIMIT 6
        `,
        [warehouseId]
      ),
      query<RecentMovementRow>(
        `
          SELECT m.id,
                 m.type,
                 m.quantity,
                 m.created_at,
                 s.name AS sku_name,
                 u.full_name AS performed_by_name
          FROM movements m
          INNER JOIN skus s ON s.id = m.sku_id
          INNER JOIN users u ON u.id = m.performed_by
          WHERE m.warehouse_id = $1
          ORDER BY m.created_at DESC
          LIMIT 6
        `,
        [warehouseId]
      )
    ]);

  const stats: DashboardStats = {
    openTasks: toNumber(taskSummary.rows[0]?.open_tasks),
    unassignedOpenTasks: toNumber(taskSummary.rows[0]?.unassigned_open_tasks),
    highPriorityOpenTasks: toNumber(taskSummary.rows[0]?.high_priority_open_tasks),
    inProgressTasks: toNumber(taskSummary.rows[0]?.in_progress_tasks),
    completedTasks: toNumber(taskSummary.rows[0]?.completed_tasks),
    stalledOperations: toNumber(taskSummary.rows[0]?.stalled_operations),
    skuCount: toNumber(inventorySummary.rows[0]?.sku_count),
    locationCount: toNumber(inventorySummary.rows[0]?.location_count),
    totalUnits: toNumber(inventorySummary.rows[0]?.total_units),
    discrepancyLines: toNumber(inventorySummary.rows[0]?.discrepancy_lines),
    negativeBalances: toNumber(inventorySummary.rows[0]?.negative_balances),
    problemSkuCount: toNumber(inventorySummary.rows[0]?.problem_sku_count)
  };

  return {
    generatedAt: new Date().toISOString(),
    stats,
    nextActions: buildNextActions(stats),
    problemSkus: problemSkus.rows.map((row) => ({
      id: row.id,
      skuCode: row.sku_code,
      name: row.name,
      totalQuantity: toNumber(row.total_quantity),
      reorderPoint: row.reorder_point
    })),
    discrepancies: discrepancies.rows.map((row) => ({
      id: row.id,
      skuCode: row.sku_code,
      skuName: row.sku_name,
      locationCode: row.location_code,
      deltaQuantity: row.delta_quantity,
      countedAt: row.created_at
    })),
    pendingOperations: pendingOperations.rows.map((row) => ({
      id: row.id,
      type: row.type,
      status: row.status,
      priority: row.priority,
      title: row.title,
      updatedAt: row.updated_at,
      assigneeName: row.assignee_name,
      ageHours: toNumber(row.age_hours)
    })),
    recentMovements: recentMovements.rows.map((row) => ({
      id: row.id,
      type: row.type,
      quantity: row.quantity,
      createdAt: row.created_at,
      skuName: row.sku_name,
      performedByName: row.performed_by_name
    }))
  };
}
