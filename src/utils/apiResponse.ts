import { Response } from "express";

interface SuccessPayload<T> {
  message?: string;
  data?: T;
  meta?: Record<string, unknown>;
  statusCode?: number;
}

export function sendSuccess<T>(
  res: Response,
  { message = "Success", data, meta, statusCode = 200 }: SuccessPayload<T>
): Response {
  return res.status(statusCode).json({
    success: true,
    message,
    ...(data !== undefined ? { data } : {}),
    ...(meta ? { meta } : {}),
  });
}
