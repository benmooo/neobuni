import "varlock/auto-load";

import { buildAppConfig } from "./config";
import { serverRuntime } from "./runtime/server-runtime";

const { app } = await import("./app");

await serverRuntime.context();

const port = buildAppConfig().port;
const server = Bun.serve({
  port,
  fetch: app.fetch,
  idleTimeout: 0,
});

let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  server.stop(true);
  await serverRuntime.dispose();
  process.exit(0);
};

process.on("SIGINT", () => {
  void shutdown();
});
process.on("SIGTERM", () => {
  void shutdown();
});

process.stdout.write(`[neobuni/server] listening on http://localhost:${server.port}\n`);
