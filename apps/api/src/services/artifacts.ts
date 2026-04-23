import { PoolClient } from "pg";
import { query } from "../db";
import { notFound } from "../utils";

export const artifactKinds = ["label_pdf"] as const;
export type ArtifactKind = (typeof artifactKinds)[number];

type ArtifactRow = {
  id: string;
  kind: ArtifactKind;
  title: string;
  filename: string;
  mime_type: string;
  status: "ready" | "failed";
  byte_size: number;
  metadata: Record<string, unknown>;
  created_by_name: string | null;
  created_at: string;
  downloaded_at: string | null;
};

type ArtifactContentRow = ArtifactRow & {
  content: Buffer | null;
};

function mapArtifactRow(row: ArtifactRow) {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    filename: row.filename,
    mimeType: row.mime_type,
    status: row.status,
    byteSize: row.byte_size,
    metadata: row.metadata ?? {},
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    downloadedAt: row.downloaded_at
  };
}

export async function createArtifact(
  client: PoolClient,
  payload: {
    warehouseId: string;
    actorUserId: string;
    kind: ArtifactKind;
    title: string;
    filename: string;
    mimeType: string;
    metadata: Record<string, unknown>;
    content: Buffer;
  }
) {
  const inserted = await client.query<{ id: string }>(
    `
      INSERT INTO generated_artifacts (
        warehouse_id,
        kind,
        title,
        filename,
        mime_type,
        status,
        byte_size,
        metadata,
        content,
        created_by
      )
      VALUES ($1, $2, $3, $4, $5, 'ready', $6, $7::jsonb, $8, $9)
      RETURNING id
    `,
    [
      payload.warehouseId,
      payload.kind,
      payload.title,
      payload.filename,
      payload.mimeType,
      payload.content.byteLength,
      JSON.stringify(payload.metadata),
      payload.content,
      payload.actorUserId
    ]
  );

  return inserted.rows[0].id;
}

export async function listArtifacts(warehouseId: string, filters?: { kind?: ArtifactKind; limit?: number }) {
  const params: unknown[] = [warehouseId];
  let sql = `
    SELECT artifacts.id,
           artifacts.kind,
           artifacts.title,
           artifacts.filename,
           artifacts.mime_type,
           artifacts.status,
           artifacts.byte_size,
           artifacts.metadata,
           users.full_name AS created_by_name,
           artifacts.created_at,
           artifacts.downloaded_at
    FROM generated_artifacts artifacts
    LEFT JOIN users ON users.id = artifacts.created_by
    WHERE artifacts.warehouse_id = $1
      AND artifacts.status = 'ready'
  `;

  if (filters?.kind) {
    params.push(filters.kind);
    sql += ` AND artifacts.kind = $${params.length}`;
  }

  params.push(Math.min(filters?.limit ?? 25, 100));
  sql += ` ORDER BY artifacts.created_at DESC LIMIT $${params.length}`;

  const result = await query<ArtifactRow>(sql, params);
  return result.rows.map(mapArtifactRow);
}

export async function getArtifactMetadata(warehouseId: string, artifactId: string) {
  const result = await query<ArtifactRow>(
    `
      SELECT artifacts.id,
             artifacts.kind,
             artifacts.title,
             artifacts.filename,
             artifacts.mime_type,
             artifacts.status,
             artifacts.byte_size,
             artifacts.metadata,
             users.full_name AS created_by_name,
             artifacts.created_at,
             artifacts.downloaded_at
      FROM generated_artifacts artifacts
      LEFT JOIN users ON users.id = artifacts.created_by
      WHERE artifacts.warehouse_id = $1
        AND artifacts.id = $2
        AND artifacts.status = 'ready'
    `,
    [warehouseId, artifactId]
  );

  if (!result.rowCount) {
    throw notFound("Артефакт не найден");
  }

  return mapArtifactRow(result.rows[0]);
}

export async function getArtifactContent(client: PoolClient, warehouseId: string, artifactId: string) {
  const result = await client.query<ArtifactContentRow>(
    `
      SELECT artifacts.id,
             artifacts.kind,
             artifacts.title,
             artifacts.filename,
             artifacts.mime_type,
             artifacts.status,
             artifacts.byte_size,
             artifacts.metadata,
             users.full_name AS created_by_name,
             artifacts.created_at,
             artifacts.downloaded_at,
             artifacts.content
      FROM generated_artifacts artifacts
      LEFT JOIN users ON users.id = artifacts.created_by
      WHERE artifacts.warehouse_id = $1
        AND artifacts.id = $2
        AND artifacts.status = 'ready'
      FOR UPDATE OF artifacts
    `,
    [warehouseId, artifactId]
  );

  if (!result.rowCount || !result.rows[0]?.content) {
    throw notFound("Файл артефакта недоступен");
  }

  await client.query(
    `
      UPDATE generated_artifacts
      SET downloaded_at = NOW()
      WHERE warehouse_id = $1
        AND id = $2
    `,
    [warehouseId, artifactId]
  );

  return {
    metadata: mapArtifactRow(result.rows[0]),
    content: result.rows[0].content
  };
}
