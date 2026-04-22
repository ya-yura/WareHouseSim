import { z } from "zod";

export const taskTypes = ["receive", "putaway", "pick", "count", "transfer"] as const;
export const taskTypeSchema = z.enum(taskTypes);
export const taskStatusSchema = z.enum(["open", "in_progress", "completed"]);
export const locationKindSchema = z.enum(["receiving", "storage", "picking", "staging"]);
export const prioritySchema = z.enum(["low", "normal", "high"]);

export type OperationType = z.infer<typeof taskTypeSchema>;
