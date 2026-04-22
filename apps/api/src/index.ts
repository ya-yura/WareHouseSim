import cors from "cors";
import express, { NextFunction, Request, Response } from "express";
import { requireAuth } from "./auth";
import { config } from "./config";
import { openApiSpec } from "./openapi";
import { auditRouter } from "./routes/audit";
import { authRouter } from "./routes/auth";
import { dashboardRouter } from "./routes/dashboard";
import { integrationsRouter } from "./routes/integrations";
import { locationsRouter } from "./routes/locations";
import { operationsRouter } from "./routes/operations";
import { skusRouter } from "./routes/skus";
import { setupRouter } from "./routes/setup";
import { stockRouter } from "./routes/stock";
import { tasksRouter } from "./routes/tasks";
import { usersRouter } from "./routes/users";
import { warehouseRouter } from "./routes/warehouse";
import { workerRouter } from "./routes/worker";

const app = express();

app.use(
  cors({
    origin: config.appOrigin,
    credentials: true
  })
);
app.use(express.json({ limit: "2mb" }));

app.use((req: Request & { requestId?: string }, res: Response, next: NextFunction) => {
  req.requestId = crypto.randomUUID();
  res.setHeader("X-Request-Id", req.requestId);
  next();
});

app.use((req: Request & { requestId?: string }, _res: Response, next: NextFunction) => {
  console.log(
    `[${new Date().toISOString()}] ${req.method} ${req.path} requestId=${req.requestId ?? "n/a"}`
  );
  next();
});

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "sklad-start-api",
    now: new Date().toISOString()
  });
});

app.get("/api/openapi.json", (_req, res) => {
  res.json(openApiSpec);
});

app.use("/api/auth", authRouter);
app.use("/api", requireAuth);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/setup", setupRouter);
app.use("/api/warehouse", warehouseRouter);
app.use("/api/skus", skusRouter);
app.use("/api/locations", locationsRouter);
app.use("/api/users", usersRouter);
app.use("/api/stock", stockRouter);
app.use("/api/tasks", tasksRouter);
app.use("/api/worker", workerRouter);
app.use("/api/operations", operationsRouter);
app.use("/api/audit", auditRouter);
app.use("/api/integrations", integrationsRouter);

app.use((error: Error & { status?: number; details?: unknown }, _req: Request, res: Response, _next: NextFunction) => {
  console.error(error);

  res.status(error.status ?? 500).json({
    error: error.message || "INTERNAL_SERVER_ERROR",
    details: error.details ?? null
  });
});

app.listen(config.port, () => {
  console.log(`Sklad Start API is running on port ${config.port}`);
});
