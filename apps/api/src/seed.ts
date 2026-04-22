import bcrypt from "bcryptjs";
import fs from "node:fs/promises";
import path from "node:path";
import { query, withTransaction } from "./db";

const ids = {
  tenant: "10111111-1111-4111-8111-111111111111",
  warehouse: "11111111-1111-4111-8111-111111111111",
  owner: "21111111-1111-4111-8111-111111111111",
  admin: "26111111-1111-4111-8111-111111111111",
  worker: "31111111-1111-4111-8111-111111111111",
  locReceiving: "41111111-1111-4111-8111-111111111111",
  locA101: "51111111-1111-4111-8111-111111111111",
  locA102: "61111111-1111-4111-8111-111111111111",
  locPack: "71111111-1111-4111-8111-111111111111",
  skuBox: "81111111-1111-4111-8111-111111111111",
  skuTape: "91111111-1111-4111-8111-111111111111",
  skuMug: "a1111111-1111-4111-8111-111111111111",
  taskReceive: "b1111111-1111-4111-8111-111111111111",
  taskPutaway: "c1111111-1111-4111-8111-111111111111",
  taskPick: "d1111111-1111-4111-8111-111111111111",
  taskCount: "e1111111-1111-4111-8111-111111111111",
  taskTransfer: "f1111111-1111-4111-8111-111111111111",
  inventorySession: "12111111-1111-4111-8111-111111111111",
  integrationEndpoint: "13111111-1111-4111-8111-111111111111",
  integrationJob: "14111111-1111-4111-8111-111111111111",
  device: "15111111-1111-4111-8111-111111111111",
  syncBatch: "16111111-1111-4111-8111-111111111111",
  syncEvent: "17111111-1111-4111-8111-111111111111"
};

async function ensureMigrationsTable() {
  await query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id BIGSERIAL PRIMARY KEY,
      filename TEXT NOT NULL UNIQUE,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

async function migrate() {
  const migrationsDir = path.resolve(process.cwd(), "sql");
  const files = (await fs.readdir(migrationsDir))
    .filter((file) => file.endsWith(".sql"))
    .sort((left, right) => left.localeCompare(right));

  await ensureMigrationsTable();

  const applied = await query<{ filename: string }>(
    `
      SELECT filename
      FROM schema_migrations
    `
  );
  const appliedSet = new Set(applied.rows.map((row) => row.filename));

  for (const file of files) {
    if (appliedSet.has(file)) {
      continue;
    }

    const filePath = path.resolve(migrationsDir, file);
    const sql = await fs.readFile(filePath, "utf-8");

    await withTransaction(async (client) => {
      await client.query(sql);
      await client.query(
        `
          INSERT INTO schema_migrations (filename)
          VALUES ($1)
        `,
        [file]
      );
    });

    console.log(`Migration applied: ${file}`);
  }
}

async function seed() {
  const ownerPasswordHash = await bcrypt.hash("demo1234", 10);
  const adminPasswordHash = await bcrypt.hash("demo1234", 10);
  const workerPasswordHash = await bcrypt.hash("demo1234", 10);

  await withTransaction(async (client) => {
    await client.query(
      `
        INSERT INTO tenants (id, name, plan, status)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (id) DO UPDATE
        SET name = EXCLUDED.name,
            plan = EXCLUDED.plan,
            status = EXCLUDED.status
      `,
      [ids.tenant, "Склад Старт Demo Tenant", "demo", "active"]
    );

    await client.query(
      `
        INSERT INTO warehouses (id, tenant_id, name, code, timezone, active)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (id) DO UPDATE
        SET tenant_id = EXCLUDED.tenant_id,
            name = EXCLUDED.name,
            code = EXCLUDED.code,
            timezone = EXCLUDED.timezone,
            active = EXCLUDED.active,
            updated_at = NOW()
      `,
      [ids.warehouse, ids.tenant, "Склад Старт Demo", "DEMO-MSK", "Europe/Moscow", true]
    );

    await client.query(
      `
        INSERT INTO users (id, tenant_id, warehouse_id, full_name, email, password_hash, role, status)
        VALUES
          ($1, $4, $5, $6, $7, $8, 'owner', 'active'),
          ($2, $4, $5, $9, $10, $11, 'admin', 'active'),
          ($3, $4, $5, $12, $13, $14, 'worker', 'active')
        ON CONFLICT (email) DO UPDATE
        SET tenant_id = EXCLUDED.tenant_id,
            full_name = EXCLUDED.full_name,
            password_hash = EXCLUDED.password_hash,
            role = EXCLUDED.role,
            warehouse_id = EXCLUDED.warehouse_id,
            status = EXCLUDED.status,
            updated_at = NOW()
      `,
      [
        ids.owner,
        ids.admin,
        ids.worker,
        ids.tenant,
        ids.warehouse,
        "Алексей Владельцев",
        "admin@sklad.local",
        ownerPasswordHash,
        "Мария Администратор",
        "lead@sklad.local",
        adminPasswordHash,
        "Ирина Кладовщик",
        "worker@sklad.local",
        workerPasswordHash
      ]
    );

    await client.query(
      `
        INSERT INTO locations (id, tenant_id, warehouse_id, code, name, kind, zone, active)
        VALUES
          ($1, $5, $6, 'RCV-01', 'Зона приемки', 'receiving', 'RECEIVE', TRUE),
          ($2, $5, $6, 'A-01-01', 'Стеллаж A-01-01', 'storage', 'A', TRUE),
          ($3, $5, $6, 'A-01-02', 'Стеллаж A-01-02', 'storage', 'A', TRUE),
          ($4, $5, $6, 'PACK-01', 'Зона упаковки', 'staging', 'PACK', TRUE)
        ON CONFLICT (id) DO UPDATE
        SET tenant_id = EXCLUDED.tenant_id,
            code = EXCLUDED.code,
            name = EXCLUDED.name,
            kind = EXCLUDED.kind,
            zone = EXCLUDED.zone,
            active = EXCLUDED.active,
            updated_at = NOW()
      `,
      [ids.locReceiving, ids.locA101, ids.locA102, ids.locPack, ids.tenant, ids.warehouse]
    );

    await client.query(
      `
        INSERT INTO skus (id, tenant_id, warehouse_id, sku_code, barcode, name, unit, reorder_point, active, markable)
        VALUES
          ($1, $4, $5, 'BOX-001', '4607000010011', 'Коробка S', 'шт', 15, TRUE, FALSE),
          ($2, $4, $5, 'TAPE-002', '4607000010028', 'Скотч прозрачный', 'шт', 8, TRUE, FALSE),
          ($3, $4, $5, 'MUG-003', '4607000010035', 'Кружка белая', 'шт', 5, TRUE, FALSE)
        ON CONFLICT (id) DO UPDATE
        SET tenant_id = EXCLUDED.tenant_id,
            sku_code = EXCLUDED.sku_code,
            barcode = EXCLUDED.barcode,
            name = EXCLUDED.name,
            unit = EXCLUDED.unit,
            reorder_point = EXCLUDED.reorder_point,
            active = EXCLUDED.active,
            markable = EXCLUDED.markable,
            updated_at = NOW()
      `,
      [ids.skuBox, ids.skuTape, ids.skuMug, ids.tenant, ids.warehouse]
    );

    await client.query(
      `
        INSERT INTO sku_barcodes (tenant_id, warehouse_id, sku_id, code, kind, is_primary)
        VALUES
          ($1, $2, $3, '4607000010011', 'ean13', TRUE),
          ($1, $2, $4, '4607000010028', 'ean13', TRUE),
          ($1, $2, $5, '4607000010035', 'ean13', TRUE)
        ON CONFLICT (warehouse_id, code) DO UPDATE
        SET sku_id = EXCLUDED.sku_id,
            kind = EXCLUDED.kind,
            is_primary = EXCLUDED.is_primary
      `,
      [ids.tenant, ids.warehouse, ids.skuBox, ids.skuTape, ids.skuMug]
    );

    await client.query(
      `
        INSERT INTO stock_balances (tenant_id, warehouse_id, sku_id, location_id, quantity)
        VALUES
          ($1, $2, $3, $5, 24),
          ($1, $2, $4, $5, 10),
          ($1, $2, $6, $7, 6)
        ON CONFLICT (warehouse_id, sku_id, location_id) DO UPDATE
        SET tenant_id = EXCLUDED.tenant_id,
            quantity = EXCLUDED.quantity,
            updated_at = NOW()
      `,
      [ids.tenant, ids.warehouse, ids.skuBox, ids.skuTape, ids.locA101, ids.skuMug, ids.locA102]
    );

    await client.query(
      `
        INSERT INTO tasks (
          id, tenant_id, warehouse_id, type, status, priority, title, note, sku_id,
          source_location_id, target_location_id, planned_quantity, completed_quantity,
          assigned_to, created_by
        )
        VALUES
          ($1, $6, $7, 'receive', 'open', 'high', 'Принять коробки S', 'Поставщик уже на рампе', $12, NULL, $8, 12, 0, $16, $15),
          ($2, $6, $7, 'putaway', 'open', 'normal', 'Разместить коробки на стеллаж', 'После приемки разложить по ячейкам', $12, $8, $9, 12, 0, $16, $15),
          ($3, $6, $7, 'pick', 'open', 'high', 'Собрать кружки к отгрузке', 'Сборка для маркетплейса', $14, $10, NULL, 3, 0, $16, $15),
          ($4, $6, $7, 'count', 'open', 'normal', 'Пересчитать скотч', 'Проверка остатков перед закупкой', $13, $9, NULL, 10, 0, $16, $15),
          ($5, $6, $7, 'transfer', 'open', 'normal', 'Переместить кружки в упаковку', 'Подготовка к сборке', $14, $10, $11, 2, 0, $16, $15)
        ON CONFLICT (id) DO UPDATE
        SET tenant_id = EXCLUDED.tenant_id,
            title = EXCLUDED.title,
            note = EXCLUDED.note,
            status = EXCLUDED.status,
            assigned_to = EXCLUDED.assigned_to,
            updated_at = NOW()
      `,
      [
        ids.taskReceive,
        ids.taskPutaway,
        ids.taskPick,
        ids.taskCount,
        ids.taskTransfer,
        ids.tenant,
        ids.warehouse,
        ids.locReceiving,
        ids.locA101,
        ids.locA102,
        ids.locPack,
        ids.skuBox,
        ids.skuTape,
        ids.skuMug,
        ids.owner,
        ids.worker
      ]
    );

    await client.query(
      `
        INSERT INTO inventory_sessions (
          id, tenant_id, warehouse_id, session_type, status, started_at, closed_at, created_by
        )
        VALUES ($1, $2, $3, 'cycle', 'completed', NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day' + INTERVAL '15 minutes', $4)
        ON CONFLICT (id) DO UPDATE
        SET status = EXCLUDED.status,
            closed_at = EXCLUDED.closed_at
      `,
      [ids.inventorySession, ids.tenant, ids.warehouse, ids.owner]
    );

    await client.query(
      `
        INSERT INTO inventory_count_lines (
          tenant_id, warehouse_id, session_id, sku_id, location_id, system_quantity, counted_quantity, delta_quantity, counted_by
        )
        VALUES ($1, $2, $3, $4, $5, 10, 10, 0, $6)
        ON CONFLICT (session_id, sku_id, location_id) DO UPDATE
        SET counted_quantity = EXCLUDED.counted_quantity,
            delta_quantity = EXCLUDED.delta_quantity,
            counted_by = EXCLUDED.counted_by
      `,
      [ids.tenant, ids.warehouse, ids.inventorySession, ids.skuTape, ids.locA101, ids.worker]
    );

    await client.query(
      `
        INSERT INTO integration_endpoints (
          id, tenant_id, warehouse_id, provider, name, status, base_url, settings
        )
        VALUES ($1, $2, $3, 'onec', 'Demo 1C endpoint', 'active', 'https://1c.demo.local', '{"mode":"demo"}'::jsonb)
        ON CONFLICT (id) DO UPDATE
        SET status = EXCLUDED.status,
            base_url = EXCLUDED.base_url,
            settings = EXCLUDED.settings,
            updated_at = NOW()
      `,
      [ids.integrationEndpoint, ids.tenant, ids.warehouse]
    );

    await client.query(
      `
        INSERT INTO integration_jobs (
          id, tenant_id, warehouse_id, endpoint_id, direction, entity_type, status, request_payload, response_payload, attempts
        )
        VALUES (
          $1, $2, $3, $4, 'pull', 'catalog', 'completed',
          '{"source":"seed"}'::jsonb,
          '{"imported":3}'::jsonb,
          1
        )
        ON CONFLICT (id) DO UPDATE
        SET status = EXCLUDED.status,
            response_payload = EXCLUDED.response_payload,
            attempts = EXCLUDED.attempts,
            updated_at = NOW()
      `,
      [ids.integrationJob, ids.tenant, ids.warehouse, ids.integrationEndpoint]
    );

    await client.query(
      `
        INSERT INTO devices (
          id, tenant_id, warehouse_id, name, platform, app_version, status, last_seen_at
        )
        VALUES ($1, $2, $3, $4, 'web', '0.2.0', 'active', NOW())
        ON CONFLICT (id) DO UPDATE
        SET status = EXCLUDED.status,
            app_version = EXCLUDED.app_version,
            last_seen_at = EXCLUDED.last_seen_at
      `,
      [ids.device, ids.tenant, ids.warehouse, "Demo PWA Worker"]
    );

    await client.query(
      `
        INSERT INTO sync_batches (
          id, tenant_id, warehouse_id, device_id, status, checkpoint, events_count, received_at, processed_at
        )
        VALUES ($1, $2, $3, $4, 'processed', 'seed-checkpoint-1', 1, NOW() - INTERVAL '12 hours', NOW() - INTERVAL '12 hours' + INTERVAL '20 seconds')
        ON CONFLICT (id) DO UPDATE
        SET status = EXCLUDED.status,
            checkpoint = EXCLUDED.checkpoint,
            events_count = EXCLUDED.events_count,
            processed_at = EXCLUDED.processed_at
      `,
      [ids.syncBatch, ids.tenant, ids.warehouse, ids.device]
    );

    await client.query(
      `
        INSERT INTO sync_events (id, batch_id, event_type, payload)
        VALUES ($1, $2, 'operation.receive', '{"source":"seed"}'::jsonb)
        ON CONFLICT (id) DO UPDATE
        SET payload = EXCLUDED.payload
      `,
      [ids.syncEvent, ids.syncBatch]
    );
  });

  console.log("Seed completed.");
  console.log("Owner login: admin@sklad.local / demo1234");
  console.log("Admin login: lead@sklad.local / demo1234");
  console.log("Worker login: worker@sklad.local / demo1234");
}

async function run() {
  const command = process.argv[2];

  if (command === "migrate") {
    await migrate();
    return;
  }

  if (command === "seed") {
    await seed();
    return;
  }

  throw new Error("Unknown command. Use: migrate | seed");
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
