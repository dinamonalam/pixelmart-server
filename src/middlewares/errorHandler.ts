import { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { env } from "../config/env.js";

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly isOperational: boolean;
  public readonly details?: unknown;

  constructor(message: string, statusCode = 500, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = true;
    this.details = details;
    Error.captureStackTrace(this, this.constructor);
  }
}

export function errorHandler(
  err: Error & { statusCode?: number; code?: number; keyValue?: Record<string, unknown> },
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  let statusCode = err.statusCode ?? 500;
  let message = err.message || "Internal server error";
  let details: unknown = undefined;

  // Zod request validation errors
  if (err instanceof ZodError) {
    statusCode = 400;
    message = "Validation failed";
    details = err.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    }));
  }

  // MongoDB duplicate key error (E11000)
  if (err.code === 11000) {
    statusCode = 409;
    const fields = err.keyValue ? Object.keys(err.keyValue).join(", ") : "field";
    message = `Duplicate value for ${fields}. Please use a different value.`;
  }

  // Malformed JSON request body
  if (err instanceof SyntaxError && "body" in err) {
    statusCode = 400;
    message = "Invalid JSON payload";
  }

  if (env.isDevelopment) {
    console.error(`[${req.method} ${req.originalUrl}]`, statusCode, message, err.stack);
  } else if (statusCode >= 500) {
    console.error(`[${req.method} ${req.originalUrl}]`, statusCode, message);
  }

  res.status(statusCode).json({
    success: false,
    message,
    ...(details ? { errors: details } : {}),
    ...(env.isDevelopment && statusCode >= 500 ? { stack: err.stack } : {}),
  });
}
