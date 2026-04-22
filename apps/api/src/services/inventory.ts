import { PoolClient } from "pg";
import { badRequest } from "../utils";
import { findSkuByIdentifier } from "./catalog";
import { locationKindSchema } from "../types";
import { z } from "zod";

type LocationRow = {
  id: string;
  code: string;
  name: string;
  kind: z.infer<typeof locationKindSchema>;
  zone: string;
  active: boolean;
};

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

function advisoryKey(warehouseId: string, skuId: string, locationId: string) {
  return `${warehouseId}:${skuId}:${locationId}`;
}

export async function lockBalanceKeys(
  client: PoolClient,
  keys: Array<{ warehouseId: string; skuId: string; locationId: string }>
) {
  const uniqueKeys = [...new Set(keys.map((key) => advisoryKey(key.warehouseId, key.skuId, key.locationId)))].sort();

  for (const key of uniqueKeys) {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [key]);
  }
}

export async function getLocationsByIds(
  client: PoolClient,
  warehouseId: string,
  locationIds: string[]
) {
  if (locationIds.length === 0) {
    return new Map<string, LocationRow>();
  }

  const result = await client.query<LocationRow>(
    `
      SELECT id, code, name, kind, zone, active
      FROM locations
      WHERE warehouse_id = $1
        AND id = ANY($2::uuid[])
    `,
    [warehouseId, locationIds]
  );

  return new Map(result.rows.map((row) => [row.id, row]));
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
    return {
      previousQuantity: 0,
      nextQuantity: delta
    };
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

  return {
    previousQuantity: current.quantity,
    nextQuantity
  };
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
  return findSkuByIdentifier(warehouseId, payload);
}
