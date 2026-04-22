import { z } from "zod";

export const taskTypes = ["receive", "putaway", "pick", "count", "transfer"] as const;
export const taskTypeSchema = z.enum(taskTypes);
export const taskStatusSchema = z.enum(["open", "in_progress", "completed", "cancelled"]);
export const locationKindSchema = z.enum(["receiving", "storage", "picking", "staging"]);
export const prioritySchema = z.enum(["low", "normal", "high"]);
export const skuBarcodeKindSchema = z.enum(["ean13", "ean8", "code128", "custom"]);
export const inventorySessionTypeSchema = z.enum(["full", "cycle"]);
export const inventorySessionStatusSchema = z.enum([
  "draft",
  "in_progress",
  "paused",
  "completed",
  "cancelled"
]);
export const integrationProviderSchema = z.enum(["onec", "ozon", "wildberries", "yandex_market"]);
export const integrationJobStatusSchema = z.enum([
  "pending",
  "processing",
  "completed",
  "failed",
  "manual_retry"
]);
export const syncBatchStatusSchema = z.enum(["received", "processing", "processed", "failed"]);

export type OperationType = z.infer<typeof taskTypeSchema>;
