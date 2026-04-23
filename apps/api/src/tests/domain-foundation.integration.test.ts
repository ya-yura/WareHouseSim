import assert from "node:assert/strict";
import test, { after } from "node:test";
import { pool, query } from "../db";

async function waitForDatabase() {
  let lastError: unknown;
  const requiredMigrations = [
    "001_init.sql",
    "002_domain_foundation.sql",
    "003_auth_rbac_setup.sql",
    "004_task_metadata_and_inbound_rules.sql",
    "005_task_worker_flow.sql",
    "006_inventory_sessions_and_reconciliation.sql",
    "007_labels_reporting_artifacts.sql",
    "008_offline_sync_resilience.sql",
    "009_integration_jobs_connector.sql"
  ];

  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const readiness = await query<{ migrations: string; barcodes: string }>(
        `
          SELECT
            COALESCE((SELECT COUNT(*)::text FROM schema_migrations), '0') AS migrations,
            COALESCE((SELECT COUNT(*)::text FROM sku_barcodes WHERE is_primary = TRUE), '0') AS barcodes
        `
      );

      if (
        Number(readiness.rows[0]?.migrations ?? 0) >= requiredMigrations.length &&
        Number(readiness.rows[0]?.barcodes ?? 0) >= 3
      ) {
        return;
      }
    } catch (error) {
      lastError = error;
    }

    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  throw lastError ?? new Error("Database is unavailable");
}

after(async () => {
  await pool.end();
});

test("domain foundation tables and constraints are applied", async () => {
  await waitForDatabase();
  const requiredMigrations = [
    "001_init.sql",
    "002_domain_foundation.sql",
    "003_auth_rbac_setup.sql",
    "004_task_metadata_and_inbound_rules.sql",
    "005_task_worker_flow.sql",
    "006_inventory_sessions_and_reconciliation.sql",
    "007_labels_reporting_artifacts.sql",
    "008_offline_sync_resilience.sql",
    "009_integration_jobs_connector.sql"
  ];

  const requiredTables = [
    "schema_migrations",
    "tenants",
    "sku_barcodes",
    "inventory_sessions",
    "inventory_count_lines",
    "devices",
    "sync_batches",
    "sync_events",
    "integration_endpoints",
    "integration_jobs",
    "generated_artifacts"
  ];

  const tablesResult = await query<{ table_name: string }>(
    `
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = ANY($1::text[])
    `,
    [requiredTables]
  );

  assert.deepEqual(
    tablesResult.rows.map((row) => row.table_name).sort(),
    [...requiredTables].sort()
  );

  const migrationResult = await query<{ filename: string }>(
    `
      SELECT filename
      FROM schema_migrations
      ORDER BY filename ASC
    `
  );

  const appliedMigrations = migrationResult.rows.map((row) => row.filename);
  for (const migration of requiredMigrations) {
    assert.ok(appliedMigrations.includes(migration), `Missing migration ${migration}`);
  }

  const inventoryColumns = await query<{ table_name: string; column_name: string }>(
    `
      SELECT table_name, column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND (
          (table_name = 'inventory_sessions' AND column_name = ANY($1::text[]))
          OR
          (table_name = 'inventory_count_lines' AND column_name = ANY($2::text[]))
          OR
          (table_name = 'sync_batches' AND column_name = ANY($3::text[]))
          OR
          (table_name = 'sync_events' AND column_name = ANY($4::text[]))
          OR
          (table_name = 'integration_jobs' AND column_name = ANY($5::text[]))
        )
    `,
    [
      ["title", "scope_kind", "scope", "closed_by", "updated_at"],
      ["is_counted", "counted_at", "note", "adjustment_movement_id", "updated_at"],
      ["acknowledged_at", "ack_checkpoint", "summary", "app_version", "last_attempt_at"],
      ["device_id", "client_event_id", "client_sequence", "status", "result"],
      ["processed_at", "last_error_code", "dead_letter"]
    ]
  );

  const inventorySessionColumns = inventoryColumns.rows
    .filter((row) => row.table_name === "inventory_sessions")
    .map((row) => row.column_name);
  const inventoryLineColumns = inventoryColumns.rows
    .filter((row) => row.table_name === "inventory_count_lines")
    .map((row) => row.column_name);
  const syncBatchColumns = inventoryColumns.rows
    .filter((row) => row.table_name === "sync_batches")
    .map((row) => row.column_name);
  const syncEventColumns = inventoryColumns.rows
    .filter((row) => row.table_name === "sync_events")
    .map((row) => row.column_name);
  const integrationJobColumns = inventoryColumns.rows
    .filter((row) => row.table_name === "integration_jobs")
    .map((row) => row.column_name);

  for (const column of ["title", "scope_kind", "scope", "closed_by", "updated_at"]) {
    assert.ok(inventorySessionColumns.includes(column), `Missing inventory_sessions.${column}`);
  }

  for (const column of ["is_counted", "counted_at", "note", "adjustment_movement_id", "updated_at"]) {
    assert.ok(inventoryLineColumns.includes(column), `Missing inventory_count_lines.${column}`);
  }

  for (const column of ["acknowledged_at", "ack_checkpoint", "summary", "app_version", "last_attempt_at"]) {
    assert.ok(syncBatchColumns.includes(column), `Missing sync_batches.${column}`);
  }

  for (const column of ["device_id", "client_event_id", "client_sequence", "status", "result"]) {
    assert.ok(syncEventColumns.includes(column), `Missing sync_events.${column}`);
  }

  for (const column of ["processed_at", "last_error_code", "dead_letter"]) {
    assert.ok(integrationJobColumns.includes(column), `Missing integration_jobs.${column}`);
  }

  const barcodeResult = await query<{ barcode_count: string }>(
    `
      SELECT COUNT(*)::text AS barcode_count
      FROM sku_barcodes
      WHERE is_primary = TRUE
    `
  );

  assert.ok(Number(barcodeResult.rows[0]?.barcode_count ?? 0) >= 3);

  await assert.rejects(
    () =>
      query(
        `
          INSERT INTO locations (warehouse_id, code, name, kind)
          VALUES ($1, 'RCV-01', 'Дубликат зоны приемки', 'receiving')
        `,
        ["11111111-1111-4111-8111-111111111111"]
      ),
    (error: { code?: string }) => error.code === "23505"
  );

  await assert.rejects(
    () =>
      query(
        `
          UPDATE stock_balances
          SET quantity = -1
          WHERE id = (
            SELECT id
            FROM stock_balances
            ORDER BY updated_at DESC
            LIMIT 1
          )
        `
      ),
    (error: { code?: string }) => error.code === "23514"
  );
});
