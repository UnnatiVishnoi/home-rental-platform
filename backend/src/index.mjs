// backend/src/index.mjs — Render production entry point.
import http from "node:http";
import * as appwrite from "node-appwrite";
import { createBackendApp } from "./app.mjs";

const corsOrigins = (process.env.CORS_ORIGINS ?? "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

if (!corsOrigins.length) {
  corsOrigins.push("https://home-rental-platform-six.vercel.app");
}

const app = createBackendApp({
  appwrite,
  config: {
    corsOrigins,
    isProduction: process.env.NODE_ENV === "production",
    sameSite: process.env.COOKIE_SAMESITE ?? "Lax",
    env: process.env,
  },
});

const port = Number(process.env.PORT ?? 10000);
const server = http.createServer((req, res) => {
  void app(req, res);
});

server.listen(port, "0.0.0.0", () => {
  console.log(`[backend] listening on ${port}`);
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
