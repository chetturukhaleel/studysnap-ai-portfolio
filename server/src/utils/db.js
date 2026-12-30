import mongoose from "mongoose";
import { getEnv } from "../config/env.js";

export function isDbConnected() {
  return mongoose.connection.readyState === 1;
}

export default async function connectDB() {
  if (isDbConnected()) return true;

  const { mongoUri } = getEnv();
  if (!mongoUri) {
    console.warn("⚠️  MONGODB_URI not configured — database-backed jobs are disabled (Demo Mode still available).");
    return false;
  }

  mongoose.set("strictQuery", false);
  await mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 5000,
  });
  console.log("✅ MongoDB connected");
  return true;
}
