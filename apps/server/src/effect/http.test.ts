import { createServer } from "node:http";
import { expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";

import { HttpClient } from "./http";

const payloadSchema = Schema.Struct({ ok: Schema.Boolean });

const startServer = () =>
  Effect.tryPromise({
    try: () =>
      new Promise<ReturnType<typeof createServer>>((resolve, reject) => {
        const server = createServer((_request, response) => {
          setTimeout(() => {
            response.writeHead(200, { "content-type": "application/json" });
            response.end(JSON.stringify({ ok: true }));
          }, 15);
        });
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => resolve(server));
      }),
    catch: (cause) => cause,
  });

it.live("reads delayed streaming response bodies from real fetch", () =>
  Effect.gen(function* () {
    const server = yield* Effect.acquireRelease(startServer(), (instance) =>
      Effect.sync(() => {
        instance.close();
      })
    );
    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    const http = yield* HttpClient;
    const result = yield* http.json(payloadSchema, `http://127.0.0.1:${port}/data`, undefined, {
      operation: "test.realFetch",
      maxRetries: 0,
    });
    expect(result).toEqual({ ok: true });
  }).pipe(Effect.provide(HttpClient.layer))
);
