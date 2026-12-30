import "dotenv/config";
import { getEnv } from "./src/config/env.js";
import connectDB from "./src/utils/db.js";
import app from "./src/app.js";
import jobManager from "./src/jobs/jobManager.js";
import { ensureStorageDirs } from "./src/utils/storage.js";
import { stopSubprocesses } from "./src/utils/subprocessLifecycle.js";

async function start() {
  const { port, host } = getEnv();
  ensureStorageDirs();

  try {
    await connectDB();
  } catch (err) {
    console.warn(`⚠️  MongoDB unavailable (${err.message}). Running with Demo Mode active.`);
  }

  await jobManager.start();

  const server = app.listen(port, host, () => {
    console.log(`🚀 StudySnap API running on http://${host}:${port}`);
  });

  server.on("error", (err) => {
    console.error("❌ Server listen error:", err.message);
    process.exit(1);
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\nReceived ${signal}, shutting down gracefully...`);
    const drainTimer = setTimeout(() => server.closeAllConnections?.(), 10_000);
    drainTimer.unref();
    const closed = new Promise((resolve) => server.close(resolve));
    await Promise.all([closed, stopSubprocesses()]);
    clearTimeout(drainTimer);
    process.exit(0);
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

start();
