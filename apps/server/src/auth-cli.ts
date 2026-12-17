import "varlock/auto-load";

import { Auth } from "@neobuni/auth";
import { Database } from "@neobuni/db";
import { Effect, Layer, ManagedRuntime } from "effect";

import { buildAppConfig } from "./config";

const config = buildAppConfig();
const layer = Auth.layer(config.auth).pipe(Layer.provideMerge(Database.layerFromConfig({ url: "file::memory:" })));
const runtime = ManagedRuntime.make(layer);
const auth = await runtime.runPromise(
  Effect.gen(function* () {
    const service = yield* Auth;
    return service.instance;
  })
);

export { auth };
