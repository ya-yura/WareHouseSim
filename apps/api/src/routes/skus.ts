import { Router } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireRole } from "../auth";
import { withTransaction } from "../db";
import {
  createSku,
  executeSkuImport,
  findSkuByIdentifier,
  previewSkuImport,
  skuInputSchema,
  skuUpdateSchema,
  updateSku,
  listSkus
} from "../services/catalog";
import { recordAudit } from "../services/inventory";

export const skusRouter = Router();

const importRowsSchema = z.object({
  rows: z.array(z.record(z.unknown())).min(1)
});

skusRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const search = String(req.query.search ?? "").trim();
    const rows = await listSkus(req.user!.warehouseId, search);
    return res.json(rows);
  } catch (error) {
    return next(error);
  }
});

skusRouter.get("/lookup/:barcodeOrCode", async (req: AuthenticatedRequest, res, next) => {
  try {
    const barcodeOrCode = String(req.params.barcodeOrCode);
    const sku = await findSkuByIdentifier(req.user!.warehouseId, {
      barcode: barcodeOrCode,
      skuCode: barcodeOrCode
    });

    return res.json({
      id: sku.id,
      skuCode: sku.sku_code,
      barcode: sku.barcode,
      name: sku.name
    });
  } catch (error) {
    return next(error);
  }
});

skusRouter.post("/", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = skuInputSchema.parse(req.body);
    const warehouseId = req.user!.warehouseId;

    const result = await withTransaction(async (client) => {
      const inserted = await createSku(client, warehouseId, body);

      await recordAudit(client, warehouseId, req.user!.userId, "sku", inserted.id, "created", {
        ...body,
        barcodes: [body.barcode, ...body.barcodes]
      });
      return inserted;
    });

    return res.status(201).json(result);
  } catch (error) {
    return next(error);
  }
});

skusRouter.patch("/:id", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = skuUpdateSchema.parse(req.body);
    const result = await withTransaction(async (client) => {
      const updated = await updateSku(client, req.user!.warehouseId, String(req.params.id), body);

      await recordAudit(client, req.user!.warehouseId, req.user!.userId, "sku", updated.id, "updated", body);
      return updated;
    });

    return res.json(result);
  } catch (error) {
    return next(error);
  }
});

skusRouter.post("/import/preview", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = importRowsSchema.parse(req.body);
    const preview = await previewSkuImport(req.user!.warehouseId, body.rows);
    return res.json(preview);
  } catch (error) {
    return next(error);
  }
});

skusRouter.post("/import", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = importRowsSchema.parse(req.body);
    const preview = await previewSkuImport(req.user!.warehouseId, body.rows);

    const applied = await executeSkuImport(req.user!.warehouseId, preview, async (row, payload) => {
      await withTransaction(async (client) => {
        const saved = row.skuId
          ? await updateSku(client, req.user!.warehouseId, row.skuId, payload)
          : await createSku(client, req.user!.warehouseId, payload);

        await recordAudit(
          client,
          req.user!.warehouseId,
          req.user!.userId,
          "sku",
          saved.id,
          row.mode === "create" ? "import_created" : "import_updated",
          {
            lineNumber: row.lineNumber,
            skuCode: row.skuCode,
            barcode: row.barcode,
            barcodes: [row.barcode, ...row.barcodes],
            name: row.name,
            unit: row.unit,
            reorderPoint: row.reorderPoint
          }
        );
      });
    });

    return res.json(applied);
  } catch (error) {
    return next(error);
  }
});
