import { NextFunction, Request, RequestHandler, Response } from "express";

/**
 * Wraps async route handlers/controllers so rejected promises pass straight to errorHandler.
 */
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
