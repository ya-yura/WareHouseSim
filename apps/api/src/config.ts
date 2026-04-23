import dotenv from "dotenv";

dotenv.config();

function env(name: string, fallback?: string) {
  const value = process.env[name] ?? fallback;

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function envOptional(name: string) {
  return process.env[name] ?? null;
}

function envNumber(name: string, fallback: number) {
  const raw = process.env[name];

  if (raw === undefined || raw === null || raw === "") {
    return fallback;
  }

  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Environment variable ${name} must be a valid number`);
  }

  return parsed;
}

function envBoolean(name: string, fallback: boolean) {
  const raw = process.env[name];

  if (raw === undefined || raw === null || raw === "") {
    return fallback;
  }

  if (["1", "true", "yes", "on"].includes(raw.toLowerCase())) {
    return true;
  }

  if (["0", "false", "no", "off"].includes(raw.toLowerCase())) {
    return false;
  }

  throw new Error(`Environment variable ${name} must be a boolean-like value`);
}

const nodeEnv = env("NODE_ENV", "development");
const appOrigin = env("APP_ORIGIN", "http://localhost:5173");
const jwtSecret = env("JWT_SECRET", "local-dev-only-sklad-start-jwt-secret-change-before-pilot");
const cookieSecureDefault = appOrigin.startsWith("https://") && !appOrigin.includes("localhost");
const knownWeakSecrets = new Set([
  "demo-secret",
  "change-me",
  "change-me-local",
  "super-secret-demo-key",
  "local-dev-only-sklad-start-jwt-secret-change-before-pilot"
]);

if (jwtSecret.length < 16) {
  throw new Error("JWT_SECRET must contain at least 16 characters");
}

if (nodeEnv === "production" && knownWeakSecrets.has(jwtSecret)) {
  throw new Error("JWT_SECRET uses a known weak placeholder and must be replaced before production launch");
}

export const config = {
  nodeEnv,
  isProduction: nodeEnv === "production",
  port: envNumber("PORT", 4000),
  databaseUrl: env("DATABASE_URL", "postgres://postgres:postgres@localhost:5432/sklad_start"),
  jwtSecret,
  appOrigin,
  cookieSecure: envBoolean("COOKIE_SECURE", cookieSecureDefault),
  bcryptRounds: envNumber("BCRYPT_ROUNDS", 10),
  writeBurstLimit: envNumber("WRITE_BURST_LIMIT", 240),
  writeBurstWindowMs: envNumber("WRITE_BURST_WINDOW_MS", 60_000),
  authBurstLimit: envNumber("AUTH_BURST_LIMIT", 200),
  authBurstWindowMs: envNumber("AUTH_BURST_WINDOW_MS", 300_000),
  metricsToken: envOptional("METRICS_TOKEN"),
  appVersion: env("APP_VERSION", "0.12.0"),
  logLevel: env("LOG_LEVEL", "info")
};
