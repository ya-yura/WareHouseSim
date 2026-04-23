import cors from "cors";
import express, { NextFunction, Request, Response } from "express";
import { AuthenticatedRequest, requireAuth } from "./auth";
import { config } from "./config";
import {
  canAccessMetrics,
  getHealthPayload,
  getReadinessPayload,
  logEvent,
  observabilityMiddleware,
  renderPrometheusMetrics
} from "./observability";
import { openApiSpec } from "./openapi";
import { analyticsRouter } from "./routes/analytics";
import { auditRouter } from "./routes/audit";
import { artifactsRouter } from "./routes/artifacts";
import { authRouter } from "./routes/auth";
import { dashboardRouter } from "./routes/dashboard";
import { integrationsRouter } from "./routes/integrations";
import { inventoryRouter } from "./routes/inventory";
import { labelsRouter } from "./routes/labels";
import { locationsRouter } from "./routes/locations";
import { operationsRouter } from "./routes/operations";
import { reportsRouter } from "./routes/reports";
import { skusRouter } from "./routes/skus";
import { setupRouter } from "./routes/setup";
import { stockRouter } from "./routes/stock";
import { syncRouter } from "./routes/sync";
import { tasksRouter } from "./routes/tasks";
import { usersRouter } from "./routes/users";
import { warehouseRouter } from "./routes/warehouse";
import { workerRouter } from "./routes/worker";
import { writeBurstGuard } from "./security";
import { ZodError } from "zod";

const app = express();
app.set("trust proxy", true);

app.use(
  cors({
    origin: config.appOrigin,
    credentials: true
  })
);
app.use(express.json({ limit: "2mb" }));
app.use(observabilityMiddleware);

app.get("/api/health", (_req, res) => {
  res.json(getHealthPayload());
});

app.get("/api/readiness", async (_req, res, next) => {
  try {
    const readiness = await getReadinessPayload();
    return res.status(readiness.status === "ready" ? 200 : 503).json(readiness);
  } catch (error) {
    return next(error);
  }
});

app.get("/api/metrics", async (req, res, next) => {
  try {
    if (!canAccessMetrics(req)) {
      return res.status(401).json({
        error: "Требуется токен метрик"
      });
    }

    res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
    return res.send(await renderPrometheusMetrics());
  } catch (error) {
    return next(error);
  }
});

app.get("/api/openapi.json", (_req, res) => {
  res.json(openApiSpec);
});

app.use("/api/auth", authRouter);
app.use("/api", requireAuth, writeBurstGuard);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/analytics", analyticsRouter);
app.use("/api/setup", setupRouter);
app.use("/api/warehouse", warehouseRouter);
app.use("/api/skus", skusRouter);
app.use("/api/labels", labelsRouter);
app.use("/api/artifacts", artifactsRouter);
app.use("/api/reports", reportsRouter);
app.use("/api/locations", locationsRouter);
app.use("/api/users", usersRouter);
app.use("/api/stock", stockRouter);
app.use("/api/inventory", inventoryRouter);
app.use("/api/tasks", tasksRouter);
app.use("/api/worker", workerRouter);
app.use("/api/operations", operationsRouter);
app.use("/api/sync", syncRouter);
app.use("/api/audit", auditRouter);
app.use("/api/integrations", integrationsRouter);

app.use((error: Error & { status?: number; details?: unknown }, req: Request, res: Response, _next: NextFunction) => {
  const authReq = req as AuthenticatedRequest;
  const isValidationError = error instanceof ZodError;
  const status = isValidationError ? 400 : error.status ?? 500;
  const details = isValidationError
    ? error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message
      }))
    : error.details ?? null;

  logEvent(status >= 500 ? "error" : "warn", "request.failed", {
    requestId: authReq.requestId ?? null,
    traceId: authReq.traceId ?? null,
    method: req.method,
    path: req.originalUrl,
    statusCode: status,
    actorUserId: authReq.user?.userId ?? null,
    actorRole: authReq.user?.role ?? null,
    errorName: error.name,
    errorMessage: error.message,
    details
  });

  res.status(status).json({
    error: isValidationError ? "Некорректные входные данные" : error.message || "INTERNAL_SERVER_ERROR",
    details
  });
});

app.listen(config.port, () => {
  logEvent("info", "server.started", {
    port: config.port
  });
});
