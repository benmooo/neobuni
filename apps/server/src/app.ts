import { toORPCError } from "@neobuni/api";
import { Auth } from "@neobuni/auth";
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { OpenAPIReferencePlugin } from "@orpc/openapi/plugins";
import { onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { Effect } from "effect";
import { initLogger } from "evlog";
import { type BetterAuthInstance, createAuthMiddleware } from "evlog/better-auth";
import { createFsDrain } from "evlog/fs";
import { type EvlogVariables, evlog } from "evlog/hono";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";

import { createContext } from "./context";
import { EffectSchemaToJsonSchemaConverter } from "./effect/schema-converter";
import { ENV } from "./env.server";
import { router } from "./router";
import { chatRoutes } from "./routes/chat";
import { discordIntegrationRoutes } from "./routes/integrations-discord";
import { telegramIntegrationRoutes } from "./routes/integrations-telegram";
import { serverRuntimeFacade } from "./runtime/server-runtime";

initLogger({
  env: { service: "neobuni-server" },
});

const authService = await serverRuntimeFacade.runPromise(
  Effect.gen(function* () {
    return yield* Auth;
  })
);

const identifyUser = createAuthMiddleware(authService.instance as BetterAuthInstance, {
  exclude: ["/api/auth/**"],
  maskEmail: true,
});

const ORPC_HTTP_STATUS: Record<string, ContentfulStatusCode> = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UNPROCESSABLE_CONTENT: 422,
  TOO_MANY_REQUESTS: 429,
  INTERNAL_SERVER_ERROR: 500,
  BAD_GATEWAY: 502,
  SERVICE_UNAVAILABLE: 503,
};

export const app = new Hono<EvlogVariables>();

app.onError((error, c) => {
  if (error instanceof HTTPException) {
    return c.json({ code: "HTTP_ERROR", message: error.message }, error.status);
  }
  const mapped = toORPCError(error);
  const status = ORPC_HTTP_STATUS[mapped.code] ?? 500;
  return c.json({ code: mapped.code, message: mapped.message }, status);
});

app.use(
  evlog({
    drain: process.env.NODE_ENV === "production" ? undefined : createFsDrain(),
  })
);
app.use("*", async (c, next) => {
  await identifyUser(c.get("log"), c.req.raw.headers, c.req.path);
  await next();
});

app.use(
  "/*",
  cors({
    origin: ENV.CORS_ORIGIN,
    allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "X-Run-Id", "Last-Event-ID"],
    credentials: true,
  })
);

app.on(["POST", "GET"], "/api/auth/*", async (c) => authService.handler(c.req.raw));

export const apiHandler = new OpenAPIHandler(router, {
  plugins: [
    new OpenAPIReferencePlugin({
      schemaConverters: [new EffectSchemaToJsonSchemaConverter()],
    }),
  ],
  interceptors: [
    onError((error) => {
      console.error(error);
    }),
  ],
});

export const rpcHandler = new RPCHandler(router, {
  interceptors: [
    onError((error) => {
      console.error(error);
    }),
  ],
});

app.use("/*", async (c, next) => {
  const context = await createContext({ context: c });

  const rpcResult = await rpcHandler.handle(c.req.raw, {
    prefix: "/rpc",
    context,
  });

  if (rpcResult.matched) {
    return c.newResponse(rpcResult.response.body, rpcResult.response);
  }

  const apiResult = await apiHandler.handle(c.req.raw, {
    prefix: "/api-reference",
    context,
  });

  if (apiResult.matched) {
    return c.newResponse(apiResult.response.body, apiResult.response);
  }

  await next();
});

app.route("/v1/chat", chatRoutes);
app.route("/v1/integrations/discord", discordIntegrationRoutes);
app.route("/v1/integrations/telegram", telegramIntegrationRoutes);

app.get("/", (c) => c.text("OK"));
