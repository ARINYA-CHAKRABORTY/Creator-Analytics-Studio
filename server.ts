import { existsSync } from "node:fs";
import path from "node:path";
import express from "express";
import { createApp } from "./server/src/app";
import { createDb } from "./server/src/db/client";
import { runMigrations } from "./server/src/db/migrations";
import { seedDemoData } from "./server/src/db/seed";

if (existsSync(".env")) process.loadEnvFile();

const db = createDb();
await runMigrations(db);
await seedDemoData(db);

const app = createApp(db);
const port = Number(process.env.PORT || 4173);

if (process.argv.includes("--production")) {
  const distDir = path.resolve("dist");
  app.use(express.static(distDir));
  app.get(/.*/, (_req, res) => {
    res.sendFile(path.join(distDir, "index.html"));
  });
} else {
  const { createServer } = await import("vite");
  const vite = await createServer({
    server: {
      middlewareMode: true,
      fs: {
        deny: [
          ".env*",
          "**/.data*/**",
          "**/docs/**",
          "**/*.docx",
          "**/*.log",
          "**/*.pem",
        ],
      },
    },
  });
  app.use(vite.middlewares);
}

app.listen(port, "127.0.0.1", () => {
  console.log(`Pulsekit http://127.0.0.1:${port}`);
});
