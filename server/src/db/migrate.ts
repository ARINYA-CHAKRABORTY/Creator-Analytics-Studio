import { existsSync } from "node:fs";
import { createDb } from "./client";
import { runMigrations } from "./migrations";

if (existsSync(".env")) process.loadEnvFile();

const db = createDb();
try {
  const applied = await runMigrations(db);
  console.log(
    applied.length
      ? `Applied migrations: ${applied.join(", ")}`
      : "Database schema is up to date.",
  );
} finally {
  await db.close();
}
