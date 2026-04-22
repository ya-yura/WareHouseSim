import dotenv from "dotenv";

dotenv.config();

function env(name: string, fallback?: string) {
  const value = process.env[name] ?? fallback;

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

export const config = {
  port: Number(env("PORT", "4000")),
  databaseUrl: env("DATABASE_URL", "postgres://postgres:postgres@localhost:5432/sklad_start"),
  jwtSecret: env("JWT_SECRET", "demo-secret"),
  appOrigin: env("APP_ORIGIN", "http://localhost:5173")
};
