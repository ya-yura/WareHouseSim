import { NextFunction, Request, Response } from "express";

export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req, res, next).catch(next);
  };
}

export function badRequest(message: string, details?: unknown) {
  const error = new Error(message) as Error & {
    status?: number;
    details?: unknown;
  };

  error.status = 400;
  error.details = details;
  return error;
}

export function notFound(message: string) {
  const error = new Error(message) as Error & {
    status?: number;
  };

  error.status = 404;
  return error;
}

export function unauthorized(message: string, details?: unknown) {
  const error = new Error(message) as Error & {
    status?: number;
    details?: unknown;
  };

  error.status = 401;
  error.details = details;
  return error;
}

export function forbidden(message: string, details?: unknown) {
  const error = new Error(message) as Error & {
    status?: number;
    details?: unknown;
  };

  error.status = 403;
  error.details = details;
  return error;
}

export function tooManyRequests(message: string, details?: unknown) {
  const error = new Error(message) as Error & {
    status?: number;
    details?: unknown;
  };

  error.status = 429;
  error.details = details;
  return error;
}

export function getCookieValue(cookieHeader: string | undefined, name: string) {
  if (!cookieHeader) {
    return null;
  }

  for (const part of cookieHeader.split(";")) {
    const [rawName, ...rawValue] = part.trim().split("=");
    if (rawName === name) {
      return decodeURIComponent(rawValue.join("="));
    }
  }

  return null;
}

export function toCsv(rows: Array<Record<string, string | number | null>>) {
  if (rows.length === 0) {
    return "";
  }

  const headers = Object.keys(rows[0]);
  const escape = (value: string | number | null) => {
    const normalized = value == null ? "" : String(value);
    return `"${normalized.replaceAll("\"", "\"\"")}"`;
  };

  return [headers.join(","), ...rows.map((row) => headers.map((key) => escape(row[key])).join(","))].join(
    "\n"
  );
}
