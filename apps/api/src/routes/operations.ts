import { Router } from "express";
import { AuthenticatedRequest } from "../auth";
import { withTransaction } from "../db";
import { executeOperation, operationSchema } from "../services/operations";

export const operationsRouter = Router();

operationsRouter.post("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    const body = operationSchema.parse(req.body);
    const response = await withTransaction((client) => executeOperation(client, req.user!, body));

    return res.status(response.replayed ? 200 : 201).json({
      ok: true,
      ...response,
      sku: response.sku
    });
  } catch (error) {
    return next(error);
  }
});
