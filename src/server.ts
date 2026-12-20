import http from "http";
import { createApp } from "./app.js";
import { initAuth } from "./config/auth.js";
import { closeDatabase, connectDatabase } from "./config/db.js";
import { env } from "./config/env.js";
import { ensureIndexes } from "./config/indexes.js";

let server: http.Server | null = null;

async function bootstrap(): Promise<void> {
  try {
    const db = await connectDatabase();
    await ensureIndexes();

    const auth = initAuth(db);
    const app = createApp(auth);
    server = app.listen(env.PORT, () => {
      console.log(
        `PixelMart server running in ${env.NODE_ENV} mode on http://localhost:${env.PORT}`
      );
      console.log(`Allowed CORS origins: ${env.allowedOrigins.join(", ")}`);
    });
  } catch (error) {
    console.error("Failed to start PixelMart server:", error);
    process.exit(1);
  }
}

async function shutdown(signal: string): Promise<void> {
  console.log(`\n${signal} received. Shutting down gracefully...`);
  if (server) {
    await new Promise<void>((resolve) => {
      server?.close(() => resolve());
    });
    console.log("HTTP server closed.");
  }
  await closeDatabase();
  process.exit(0);
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled Promise Rejection:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("Uncaught Exception:", err);
  process.exit(1);
});

void bootstrap();
