// src/config/mongo.js
// Purpose: Connect once to MongoDB using mongoose.
// Notes:
// - Reads MONGODB_URI from env
// - Exits the process if missing to avoid silent failures

import mongoose from "mongoose";

export async function connectMongo() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("[mongo] MONGODB_URI missing in .env");
    process.exit(1);
  }

  // strictQuery avoids deprecated filters; good hygiene.
  mongoose.set("strictQuery", true);

  try {
    await mongoose.connect(uri, { autoIndex: true });
    console.log("[mongo] connected");
  } catch (err) {
    console.error("[mongo] connection error:", err.message);
    process.exit(1);
  }
}
