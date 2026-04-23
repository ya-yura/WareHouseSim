import { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { AuthenticatedRequest } from "./auth";
import { config } from "./config";
import { tooManyRequests } from "./utils";

type RateLimitBucket = {
  count: number;
  resetAt: number;
};

type RateLimitOptions = {
  name: string;
  limit: number;
  windowMs: number;
  keyBuilder: (req: Request) => string | null;
  shouldApply?: (req: Request) => boolean;
};

const unsafeMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export const passwordPolicySchema = z
  .string()
  .min(8, "Пароль должен содержать минимум 8 символов.")
  .max(72, "Пароль должен содержать не больше 72 символов.")
  .refine((value) => !/\s/.test(value), "Пароль не должен содержать пробелы.")
  .refine((value) => /[A-Za-z]/.test(value), "Пароль должен содержать хотя бы одну латинскую букву.")
  .refine((value) => /\d/.test(value), "Пароль должен содержать хотя бы одну цифру.");

export const passwordPolicyHelpText =
  "Минимум 8 символов, минимум одна латинская буква и одна цифра, без пробелов.";

function sweepExpiredBuckets(buckets: Map<string, RateLimitBucket>, now: number) {
  if (buckets.size < 1000) {
    return;
  }

  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  }
}

function createRateLimitMiddleware(options: RateLimitOptions) {
  const buckets = new Map<string, RateLimitBucket>();

  return (req: Request, res: Response, next: NextFunction) => {
    if (options.shouldApply && !options.shouldApply(req)) {
      return next();
    }

    const key = options.keyBuilder(req);
    if (!key) {
      return next();
    }

    const now = Date.now();
    sweepExpiredBuckets(buckets, now);

    const current = buckets.get(key);
    const bucket =
      !current || current.resetAt <= now
        ? {
            count: 0,
            resetAt: now + options.windowMs
          }
        : current;

    bucket.count += 1;
    buckets.set(key, bucket);

    const remaining = Math.max(options.limit - bucket.count, 0);
    res.setHeader("X-RateLimit-Limit", String(options.limit));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    res.setHeader("X-RateLimit-Reset", String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count <= options.limit) {
      return next();
    }

    const retryAfterSeconds = Math.max(Math.ceil((bucket.resetAt - now) / 1000), 1);
    res.setHeader("Retry-After", String(retryAfterSeconds));

    return next(
      tooManyRequests("Превышен допустимый темп запросов. Подождите и повторите попытку.", {
        limiter: options.name,
        retryAfterSeconds
      })
    );
  };
}

export const authBurstGuard = createRateLimitMiddleware({
  name: "auth",
  limit: config.authBurstLimit,
  windowMs: config.authBurstWindowMs,
  keyBuilder: (req) => {
    const email =
      typeof req.body === "object" &&
      req.body &&
      "email" in req.body &&
      typeof req.body.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "anonymous";

    return `${req.ip ?? "unknown"}:${email}`;
  },
  shouldApply: (req) => req.method === "POST"
});

export const writeBurstGuard = createRateLimitMiddleware({
  name: "write",
  limit: config.writeBurstLimit,
  windowMs: config.writeBurstWindowMs,
  keyBuilder: (req) => {
    const authReq = req as AuthenticatedRequest;
    return authReq.user ? `${authReq.user.userId}:${req.ip ?? "unknown"}` : req.ip ?? "unknown";
  },
  shouldApply: (req) => unsafeMethods.has(req.method.toUpperCase())
});
