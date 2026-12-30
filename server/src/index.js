import "dotenv/config";
import connectDB from "./utils/db.js";
import app from "./app.js";
import { ensureStorageDirs } from "./utils/storage.js";

ensureStorageDirs();
try {
  await connectDB();
} catch (err) {
  console.warn(`MongoDB unavailable (${err.message}). Demo Mode remains available.`);
}

export default app;
