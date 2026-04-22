import { Router } from "express";
import { z } from "zod";
import { AuthenticatedRequest, requireRole } from "../auth";
import { withTransaction } from "../db";
import { createSku, findSkuByIdentifier, importSkus, listSkus, skuInputSchema } from "../services/catalog";
import { recordAudit } from "../services/inventory";

export const skusRouter = Router();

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

      await recordAudit(client, warehouseId, req.user!.userId, "sku", inserted.id, "created", body);
      return inserted;
    });

    return res.status(201).json({
      id: result.id
    });
  } catch (error) {
    return next(error);
  }
});

skusRouter.post("/import", requireRole(["owner", "admin"]), async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = z
      .object({
        rows: z.array(skuInputSchema).min(1)
      })
      .parse(req.body);

    await withTransaction(async (client) => {
      const imported = await importSkus(client, req.user!.warehouseId, body.rows);

      for (const row of imported) {
        await recordAudit(
          client,
          req.user!.warehouseId,
          req.user!.userId,
          "sku",
          row.id,
          "imported",
          row.payload
        );
      }
    });

    return res.json({
      imported: body.rows.length
    });
  } catch (error) {
    return next(error);
  }
});
