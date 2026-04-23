import { z } from "zod";
import { PoolClient } from "pg";
import { badRequest } from "../utils";
import { createArtifact } from "./artifacts";
import { recordAudit } from "./inventory";

export const labelFormatSchema = z.enum(["A4", "A6"]);

export const labelRequestSchema = z.object({
  format: labelFormatSchema,
  skuIds: z.array(z.string().uuid()).min(1).max(48),
  copies: z.coerce.number().int().min(1).max(10).default(1),
  title: z.string().trim().min(2).max(120).optional()
});

type LabelSkuRow = {
  id: string;
  sku_code: string;
  barcode: string;
  name: string;
  unit: string;
  markable: boolean;
};

type PdfPage = {
  width: number;
  height: number;
  commands: string[];
};

function escapePdfText(value: string) {
  return value.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
}

function text(font: "F1" | "F2" | "F3", size: number, x: number, y: number, value: string) {
  return `BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${escapePdfText(value)}) Tj ET`;
}

function strokeRect(x: number, y: number, width: number, height: number) {
  return `${x} ${y} ${width} ${height} re S`;
}

function splitText(value: string, maxLineLength: number) {
  const words = value.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxLineLength) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
    }

    current = word;
  }

  if (current) {
    lines.push(current);
  }

  return lines.slice(0, 3);
}

function renderLabelCard(
  commands: string[],
  x: number,
  y: number,
  width: number,
  height: number,
  payload: {
    skuCode: string;
    barcode: string;
    name: string;
    unit: string;
    markable: boolean;
    copyNumber: number;
    format: "A4" | "A6";
  }
) {
  commands.push("0.6 w");
  commands.push(strokeRect(x, y, width, height));
  commands.push(text("F2", payload.format === "A6" ? 20 : 16, x + 16, y + height - 28, payload.skuCode));

  const nameLines = splitText(payload.name, payload.format === "A6" ? 24 : 20);
  nameLines.forEach((line, index) => {
    commands.push(text("F2", payload.format === "A6" ? 18 : 14, x + 16, y + height - 60 - index * 22, line));
  });

  commands.push(text("F3", payload.format === "A6" ? 16 : 12, x + 16, y + 64, payload.barcode));
  commands.push(text("F1", 11, x + 16, y + 42, `Ед.: ${payload.unit}`));
  commands.push(text("F1", 11, x + 16, y + 26, `Маркировка: ${payload.markable ? "Да" : "Нет"}`));
  commands.push(text("F1", 11, x + width - 98, y + 26, `Копия ${payload.copyNumber}`));
}

function buildPdf(pages: PdfPage[]) {
  const objects: string[] = [];
  const fontRegularId = 3;
  const fontBoldId = 4;
  const fontMonoId = 5;

  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = "";
  objects[fontRegularId] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  objects[fontBoldId] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>";
  objects[fontMonoId] = "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>";

  const pageIds: number[] = [];
  let nextObjectId = 6;

  for (const page of pages) {
    const content = page.commands.join("\n");
    const contentId = nextObjectId;
    const pageId = nextObjectId + 1;
    nextObjectId += 2;

    objects[contentId] = `<< /Length ${Buffer.byteLength(content, "utf-8")} >>\nstream\n${content}\nendstream`;
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.width} ${page.height}] ` +
      `/Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R /F3 ${fontMonoId} 0 R >> >> ` +
      `/Contents ${contentId} 0 R >>`;
    pageIds.push(pageId);
  }

  objects[2] = `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`;

  const lines = ["%PDF-1.4"];
  const offsets: number[] = [0];

  for (let index = 1; index < objects.length; index += 1) {
    const body = objects[index];
    if (!body) {
      continue;
    }

    offsets[index] = Buffer.byteLength(lines.join("\n"), "utf-8") + 1;
    lines.push(`${index} 0 obj`);
    lines.push(body);
    lines.push("endobj");
  }

  const xrefOffset = Buffer.byteLength(lines.join("\n"), "utf-8") + 1;
  lines.push(`xref`);
  lines.push(`0 ${objects.length}`);
  lines.push("0000000000 65535 f ");

  for (let index = 1; index < objects.length; index += 1) {
    const offset = offsets[index] ?? 0;
    lines.push(`${offset.toString().padStart(10, "0")} 00000 n `);
  }

  lines.push("trailer");
  lines.push(`<< /Size ${objects.length} /Root 1 0 R >>`);
  lines.push("startxref");
  lines.push(String(xrefOffset));
  lines.push("%%EOF");

  return Buffer.from(lines.join("\n"), "utf-8");
}

function buildLabelPdf(
  format: "A4" | "A6",
  items: Array<{
    skuCode: string;
    barcode: string;
    name: string;
    unit: string;
    markable: boolean;
    copyNumber: number;
  }>
) {
  if (items.length === 0) {
    throw badRequest("Нельзя сгенерировать пустой PDF этикеток.");
  }

  const pages: PdfPage[] = [];

  if (format === "A6") {
    for (const item of items) {
      const commands = [
        "0 G",
        text("F1", 10, 18, 392, "Склад Старт · A6"),
        text("F1", 10, 18, 14, `Сгенерировано ${new Date().toLocaleDateString("ru-RU")}`)
      ];
      renderLabelCard(commands, 18, 34, 262, 334, { ...item, format });
      pages.push({
        width: 298,
        height: 420,
        commands
      });
    }
  } else {
    const width = 595;
    const height = 842;
    const marginX = 36;
    const marginTop = 42;
    const columns = 2;
    const rows = 4;
    const cardWidth = 248;
    const cardHeight = 170;
    const gapX = 22;
    const gapY = 16;

    for (let start = 0; start < items.length; start += columns * rows) {
      const commands = [
        "0 G",
        text("F1", 10, 36, 812, "Склад Старт · A4"),
        text("F1", 10, 430, 812, `Сгенерировано ${new Date().toLocaleDateString("ru-RU")}`)
      ];
      const pageItems = items.slice(start, start + columns * rows);

      pageItems.forEach((item, index) => {
        const column = index % columns;
        const row = Math.floor(index / columns);
        const x = marginX + column * (cardWidth + gapX);
        const y = height - marginTop - (row + 1) * cardHeight - row * gapY;

        renderLabelCard(commands, x, y, cardWidth, cardHeight, { ...item, format });
      });

      pages.push({ width, height, commands });
    }
  }

  const pdf = buildPdf(pages);

  if (pdf.byteLength <= 32 || !pdf.toString("utf-8", 0, 8).startsWith("%PDF-1.4")) {
    throw badRequest("PDF этикеток не удалось сформировать корректно.");
  }

  return pdf;
}

export async function generateLabelArtifact(
  client: PoolClient,
  payload: {
    warehouseId: string;
    actorUserId: string;
    format: "A4" | "A6";
    skuIds: string[];
    copies: number;
    title?: string;
  }
) {
  const skuResult = await client.query<LabelSkuRow>(
    `
      SELECT id, sku_code, barcode, name, unit, markable
      FROM skus
      WHERE warehouse_id = $1
        AND id = ANY($2::uuid[])
      ORDER BY name ASC
    `,
    [payload.warehouseId, payload.skuIds]
  );

  if (skuResult.rows.length !== payload.skuIds.length) {
    throw badRequest("Часть выбранных SKU не найдена в каталоге текущего склада.");
  }

  const items = skuResult.rows.flatMap((sku) =>
    Array.from({ length: payload.copies }, (_value, index) => ({
      skuCode: sku.sku_code,
      barcode: sku.barcode,
      name: sku.name,
      unit: sku.unit,
      markable: sku.markable,
      copyNumber: index + 1
    }))
  );

  const pdf = buildLabelPdf(payload.format, items);
  const title =
    payload.title?.trim() ||
    `Этикетки ${payload.format} · ${skuResult.rows.length} SKU`;
  const filename = `labels-${payload.format.toLowerCase()}-${Date.now()}.pdf`;

  const artifactId = await createArtifact(client, {
    warehouseId: payload.warehouseId,
    actorUserId: payload.actorUserId,
    kind: "label_pdf",
    title,
    filename,
    mimeType: "application/pdf",
    metadata: {
      format: payload.format,
      copies: payload.copies,
      skuIds: skuResult.rows.map((sku) => sku.id),
      skuCodes: skuResult.rows.map((sku) => sku.sku_code)
    },
    content: pdf
  });

  await recordAudit(client, payload.warehouseId, payload.actorUserId, "artifact", artifactId, "generated", {
    kind: "label_pdf",
    title,
    filename,
    format: payload.format,
    copies: payload.copies,
    skuIds: skuResult.rows.map((sku) => sku.id),
    skuCodes: skuResult.rows.map((sku) => sku.sku_code)
  });

  return artifactId;
}
