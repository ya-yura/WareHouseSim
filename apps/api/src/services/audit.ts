import { query } from "../db";
import { toCsv } from "../utils";

export type AuditFilters = {
  limit?: number;
  dateFrom?: string;
  dateTo?: string;
  actorUserId?: string;
  action?: string;
  skuQuery?: string;
  documentNumber?: string;
};

type AuditRow = {
  id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
  actor_name: string | null;
  actor_user_id: string | null;
  sku_code: string | null;
  sku_name: string | null;
  document_number: string | null;
};

function mapAuditRow(row: AuditRow) {
  return {
    id: row.id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    action: row.action,
    details: row.details,
    createdAt: row.created_at,
    actorName: row.actor_name,
    actorUserId: row.actor_user_id,
    skuCode: row.sku_code,
    skuName: row.sku_name,
    documentNumber: row.document_number
  };
}

function buildAuditQuery(warehouseId: string, filters: AuditFilters, withLimit = true) {
  const params: unknown[] = [warehouseId];
  let sql = `
    SELECT a.id,
           a.entity_type,
           a.entity_id,
           a.action,
           a.details,
           a.created_at,
           a.actor_user_id,
           u.full_name AS actor_name,
           COALESCE(sku_entity.sku_code, sku_related.sku_code) AS sku_code,
           COALESCE(sku_entity.name, sku_related.name) AS sku_name,
           COALESCE(
             a.details ->> 'documentNumber',
             a.details #>> '{metadata,documentNumber}',
             a.details #>> '{metadata,receipt,documentNumber}'
           ) AS document_number
    FROM audit_events a
    LEFT JOIN users u ON u.id = a.actor_user_id
    LEFT JOIN skus sku_entity
      ON sku_entity.id = a.entity_id
     AND a.entity_type = 'sku'
    LEFT JOIN skus sku_related
      ON sku_related.id::text = COALESCE(
        a.details ->> 'skuId',
        a.details #>> '{metadata,skuId}',
        a.details #>> '{metadata,receipt,skuId}'
      )
     AND sku_related.warehouse_id = a.warehouse_id
    WHERE a.warehouse_id = $1
  `;

  if (filters.dateFrom) {
    params.push(filters.dateFrom);
    sql += ` AND a.created_at >= $${params.length}::timestamptz`;
  }

  if (filters.dateTo) {
    params.push(filters.dateTo);
    sql += ` AND a.created_at <= $${params.length}::timestamptz`;
  }

  if (filters.actorUserId) {
    params.push(filters.actorUserId);
    sql += ` AND a.actor_user_id = $${params.length}::uuid`;
  }

  if (filters.action) {
    params.push(filters.action);
    sql += ` AND a.action = $${params.length}`;
  }

  if (filters.skuQuery) {
    params.push(`%${filters.skuQuery}%`);
    sql += `
      AND (
        COALESCE(sku_entity.sku_code, sku_related.sku_code, '') ILIKE $${params.length}
        OR COALESCE(sku_entity.barcode, sku_related.barcode, '') ILIKE $${params.length}
        OR COALESCE(sku_entity.name, sku_related.name, '') ILIKE $${params.length}
        OR a.details::text ILIKE $${params.length}
      )
    `;
  }

  if (filters.documentNumber) {
    params.push(`%${filters.documentNumber}%`);
    sql += `
      AND COALESCE(
        a.details ->> 'documentNumber',
        a.details #>> '{metadata,documentNumber}',
        a.details #>> '{metadata,receipt,documentNumber}',
        ''
      ) ILIKE $${params.length}
    `;
  }

  sql += ` ORDER BY a.created_at DESC`;

  if (withLimit) {
    params.push(Math.min(filters.limit ?? 100, 500));
    sql += ` LIMIT $${params.length}`;
  }

  return { sql, params };
}

export async function listAuditEvents(warehouseId: string, filters: AuditFilters) {
  const { sql, params } = buildAuditQuery(warehouseId, filters, true);
  const result = await query<AuditRow>(sql, params);
  return result.rows.map(mapAuditRow);
}

export async function exportAuditEventsCsv(warehouseId: string, filters: AuditFilters) {
  const { sql, params } = buildAuditQuery(warehouseId, filters, false);
  const result = await query<AuditRow>(sql, params);

  return toCsv(
    result.rows.map((row) => ({
      created_at: row.created_at,
      actor: row.actor_name ?? "Система",
      entity_type: row.entity_type,
      action: row.action,
      sku_code: row.sku_code ?? "",
      sku_name: row.sku_name ?? "",
      document_number: row.document_number ?? "",
      details: JSON.stringify(row.details ?? {})
    }))
  );
}
