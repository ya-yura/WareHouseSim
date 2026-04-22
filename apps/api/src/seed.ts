import bcrypt from "bcryptjs";
import fs from "node:fs/promises";
import path from "node:path";
import { query, withTransaction } from "./db";

const ids = {
  warehouse: "11111111-1111-4111-8111-111111111111",
  owner: "21111111-1111-4111-8111-111111111111",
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
  taskTransfer: "f1111111-1111-4111-8111-111111111111"
};

async function migrate() {
  const filePath = path.resolve(process.cwd(), "sql", "001_init.sql");
  const sql = await fs.readFile(filePath, "utf-8");
  await query(sql);
  console.log("Migration applied: 001_init.sql");
}

async function seed() {
  const ownerPasswordHash = await bcrypt.hash("demo1234", 10);
  const workerPasswordHash = await bcrypt.hash("demo1234", 10);

  await withTransaction(async (client) => {
    await client.query(
      `
        INSERT INTO warehouses (id, name, code, timezone)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (id) DO UPDATE
        SET name = EXCLUDED.name,
            code = EXCLUDED.code,
            timezone = EXCLUDED.timezone
      `,
      [ids.warehouse, "Склад Старт Demo", "DEMO-MSK", "Europe/Moscow"]
    );

    await client.query(
      `
        INSERT INTO users (id, warehouse_id, full_name, email, password_hash, role, status)
        VALUES
          ($1, $3, $4, $5, $6, 'owner', 'active'),
          ($2, $3, $7, $8, $9, 'worker', 'active')
        ON CONFLICT (email) DO UPDATE
        SET full_name = EXCLUDED.full_name,
            password_hash = EXCLUDED.password_hash,
            role = EXCLUDED.role,
            warehouse_id = EXCLUDED.warehouse_id,
            status = EXCLUDED.status
      `,
      [
        ids.owner,
        ids.worker,
        ids.warehouse,
        "Алексей Владельцев",
        "admin@sklad.local",
        ownerPasswordHash,
        "Ирина Кладовщик",
        "worker@sklad.local",
        workerPasswordHash
      ]
    );

    await client.query(
      `
        INSERT INTO locations (id, warehouse_id, code, name, kind)
        VALUES
          ($1, $5, 'RCV-01', 'Зона приемки', 'receiving'),
          ($2, $5, 'A-01-01', 'Стеллаж A-01-01', 'storage'),
          ($3, $5, 'A-01-02', 'Стеллаж A-01-02', 'storage'),
          ($4, $5, 'PACK-01', 'Зона упаковки', 'staging')
        ON CONFLICT (id) DO UPDATE
        SET code = EXCLUDED.code,
            name = EXCLUDED.name,
            kind = EXCLUDED.kind
      `,
      [ids.locReceiving, ids.locA101, ids.locA102, ids.locPack, ids.warehouse]
    );

    await client.query(
      `
        INSERT INTO skus (id, warehouse_id, sku_code, barcode, name, unit, reorder_point)
        VALUES
          ($1, $4, 'BOX-001', '4607000010011', 'Коробка S', 'шт', 15),
          ($2, $4, 'TAPE-002', '4607000010028', 'Скотч прозрачный', 'шт', 8),
          ($3, $4, 'MUG-003', '4607000010035', 'Кружка белая', 'шт', 5)
        ON CONFLICT (id) DO UPDATE
        SET sku_code = EXCLUDED.sku_code,
            barcode = EXCLUDED.barcode,
            name = EXCLUDED.name,
            unit = EXCLUDED.unit,
            reorder_point = EXCLUDED.reorder_point
      `,
      [ids.skuBox, ids.skuTape, ids.skuMug, ids.warehouse]
    );

    await client.query(
      `
        INSERT INTO stock_balances (warehouse_id, sku_id, location_id, quantity)
        VALUES
          ($1, $2, $4, 24),
          ($1, $3, $4, 10),
          ($1, $5, $6, 6)
        ON CONFLICT (warehouse_id, sku_id, location_id) DO UPDATE
        SET quantity = EXCLUDED.quantity,
            updated_at = NOW()
      `,
      [ids.warehouse, ids.skuBox, ids.skuTape, ids.locA101, ids.skuMug, ids.locA102]
    );

    await client.query(
      `
        INSERT INTO tasks (
          id, warehouse_id, type, status, priority, title, note, sku_id,
          source_location_id, target_location_id, planned_quantity, completed_quantity,
          assigned_to, created_by
        )
        VALUES
          ($1, $7, 'receive', 'open', 'high', 'Принять коробки S', 'Поставщик уже на рампе', $8, NULL, $2, 12, 0, $10, $9),
          ($3, $7, 'putaway', 'open', 'normal', 'Разместить коробки на стеллаж', 'После приемки разложить по ячейкам', $8, $2, $4, 12, 0, $10, $9),
          ($5, $7, 'pick', 'open', 'high', 'Собрать кружки к отгрузке', 'Сборка для маркетплейса', $11, $6, NULL, 3, 0, $10, $9),
          ($12, $7, 'count', 'open', 'normal', 'Пересчитать скотч', 'Проверка остатков перед закупкой', $13, $4, NULL, 10, 0, $10, $9),
          ($14, $7, 'transfer', 'open', 'normal', 'Переместить кружки в упаковку', 'Подготовка к сборке', $11, $6, $15, 2, 0, $10, $9)
        ON CONFLICT (id) DO UPDATE
        SET title = EXCLUDED.title,
            note = EXCLUDED.note,
            status = EXCLUDED.status,
            assigned_to = EXCLUDED.assigned_to,
            updated_at = NOW()
      `,
      [
        ids.taskReceive,
        ids.locReceiving,
        ids.taskPutaway,
        ids.locA101,
        ids.taskPick,
        ids.locA102,
        ids.warehouse,
        ids.skuBox,
        ids.owner,
        ids.worker,
        ids.skuMug,
        ids.taskCount,
        ids.skuTape,
        ids.taskTransfer,
        ids.locPack
      ]
    );
  });

  console.log("Seed completed.");
  console.log("Owner login: admin@sklad.local / demo1234");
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
