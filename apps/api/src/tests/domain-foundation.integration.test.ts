import assert from "node:assert/strict";
import test, { after } from "node:test";
import { pool, query } from "../db";

async function waitForDatabase() {
  let lastError: unknown;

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
        Number(readiness.rows[0]?.migrations ?? 0) >= 5 &&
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
    "integration_jobs"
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

  assert.deepEqual(migrationResult.rows.map((row) => row.filename), [
    "001_init.sql",
    "002_domain_foundation.sql",
    "003_auth_rbac_setup.sql",
    "004_task_metadata_and_inbound_rules.sql",
    "005_task_worker_flow.sql"
  ]);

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
