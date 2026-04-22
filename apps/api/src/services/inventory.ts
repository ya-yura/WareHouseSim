import { PoolClient } from "pg";
import { query } from "../db";
import { badRequest, notFound } from "../utils";

export async function recordAudit(
  client: PoolClient,
  warehouseId: string,
  actorUserId: string | null,
  entityType: string,
  entityId: string,
  action: string,
  details: Record<string, unknown>
) {
  await client.query(
    `
      INSERT INTO audit_events (warehouse_id, actor_user_id, entity_type, entity_id, action, details)
      VALUES ($1, $2, $3, $4, $5, $6::jsonb)
    `,
    [warehouseId, actorUserId, entityType, entityId, action, JSON.stringify(details)]
  );
}

export async function getBalanceForUpdate(
  client: PoolClient,
  warehouseId: string,
  skuId: string,
  locationId: string
) {
  const result = await client.query<{ id: string; quantity: number }>(
    `
      SELECT id, quantity
      FROM stock_balances
      WHERE warehouse_id = $1 AND sku_id = $2 AND location_id = $3
      FOR UPDATE
    `,
    [warehouseId, skuId, locationId]
  );

  return result.rows[0] ?? null;
}

export async function adjustBalance(
  client: PoolClient,
  warehouseId: string,
  skuId: string,
  locationId: string,
  delta: number
) {
  const current = await getBalanceForUpdate(client, warehouseId, skuId, locationId);

  if (!current) {
    if (delta < 0) {
      throw badRequest("Недостаточно остатка для операции");
    }

    await client.query(
      `
        INSERT INTO stock_balances (warehouse_id, sku_id, location_id, quantity)
        VALUES ($1, $2, $3, $4)
      `,
      [warehouseId, skuId, locationId, delta]
    );
    return delta;
  }

  const nextQuantity = current.quantity + delta;

  if (nextQuantity < 0) {
    throw badRequest("Недостаточно остатка для операции");
  }

  await client.query(
    `
      UPDATE stock_balances
      SET quantity = $2,
          updated_at = NOW()
      WHERE id = $1
    `,
    [current.id, nextQuantity]
  );

  return nextQuantity;
}

export async function setBalance(
  client: PoolClient,
  warehouseId: string,
  skuId: string,
  locationId: string,
  quantity: number
) {
  const current = await getBalanceForUpdate(client, warehouseId, skuId, locationId);

  if (!current) {
    await client.query(
      `
        INSERT INTO stock_balances (warehouse_id, sku_id, location_id, quantity)
        VALUES ($1, $2, $3, $4)
      `,
      [warehouseId, skuId, locationId, quantity]
    );
    return {
      previousQuantity: 0,
      nextQuantity: quantity
    };
  }

  await client.query(
    `
      UPDATE stock_balances
      SET quantity = $2,
          updated_at = NOW()
      WHERE id = $1
    `,
    [current.id, quantity]
  );

  return {
    previousQuantity: current.quantity,
    nextQuantity: quantity
  };
}

export async function resolveSkuId(
  warehouseId: string,
  payload: {
    skuId?: string;
    barcode?: string;
    skuCode?: string;
  }
) {
  if (payload.skuId) {
    const result = await query<{ id: string; sku_code: string; barcode: string; name: string }>(
      `
        SELECT id, sku_code, barcode, name
        FROM skus
        WHERE warehouse_id = $1 AND id = $2
      `,
      [warehouseId, payload.skuId]
    );

    if (!result.rowCount) {
      throw notFound("SKU не найден");
    }

    return result.rows[0];
  }

  if (payload.barcode || payload.skuCode) {
    const result = await query<{ id: string; sku_code: string; barcode: string; name: string }>(
      `
        SELECT id, sku_code, barcode, name
        FROM skus
        WHERE warehouse_id = $1
          AND (barcode = $2 OR sku_code = $3)
        LIMIT 1
      `,
      [warehouseId, payload.barcode ?? null, payload.skuCode ?? null]
    );

    if (!result.rowCount) {
      throw notFound("SKU по штрихкоду или коду не найден");
    }

    return result.rows[0];
  }

  throw badRequest("Нужно передать skuId или barcode/skuCode");
}
