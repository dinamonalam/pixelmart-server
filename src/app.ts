import { toNodeHandler } from "better-auth/node";
import express, { Application } from "express";
import helmet from "helmet";
import morgan from "morgan";
import type { AuthInstance } from "./config/auth.js";
import { env } from "./config/env.js";
import { corsMiddleware } from "./middlewares/cors.js";
import { errorHandler } from "./middlewares/errorHandler.js";
import { notFoundHandler } from "./middlewares/notFound.js";
import apiRouter from "./routes/index.js";

export function createApp(auth: AuthInstance): Application {
  const app = express();

  // Trust proxy in production (Render/Railway/Vercel) so secure cookies & client IPs work
  if (env.isProduction) {
    app.set("trust proxy", 1);
  }

  // Security headers (crossOriginResourcePolicy relaxed for API images/assets)
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );

  // CORS must run before routes and auth handlers
  app.use(corsMiddleware);
  app.options("*", corsMiddleware);

  // Request logging
  app.use(morgan(env.isProduction ? "combined" : "dev"));

  // Mount Better Auth handler BEFORE express.json() so it parses its own raw stream
  app.all("/api/auth/*", toNodeHandler(auth));

  // Note: Phase 7 will mount Stripe webhook (/api/payments/webhook) with express.raw() BEFORE express.json()

  // Body parsers
  app.use(express.json({ limit: "2mb" }));
  app.use(express.urlencoded({ extended: true, limit: "2mb" }));

  // Root landing route (prevents 404 when examiner hits bare API URL)
  app.get("/", (_req, res) => {
    res.status(200).json({
      success: true,
      message: "Welcome to the PixelMart Digital Marketplace API",
      version: "1.0.0",
      health: "/api/health",
    });
  });

  // Mount REST API routes
  app.use("/api", apiRouter);

  // 404 & global error handlers (must stay last)
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
