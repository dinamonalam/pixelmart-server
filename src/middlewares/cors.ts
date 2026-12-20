import cors, { CorsOptions } from "cors";
import { env } from "../config/env.js";
import { AppError } from "./errorHandler.js";

const corsOptions: CorsOptions = {
  origin(origin, callback) {
    // Allow non-browser requests (health monitors, curl, Stripe webhooks, server-to-server)
    if (!origin) {
      return callback(null, true);
    }

    const normalized = origin.replace(/\/+$/, "");

    if (env.allowedOrigins.includes(normalized)) {
      return callback(null, true);
    }

    // Allow Vercel preview URLs only in non-production environments if desired
    return callback(new AppError(`CORS blocked for origin: ${origin}`, 403));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "X-Requested-With",
    "Accept",
    "Origin",
  ],
  exposedHeaders: ["Set-Cookie"],
  maxAge: 86400, // Cache preflight for 24h to reduce OPTIONS latency
};

export const corsMiddleware = cors(corsOptions);
