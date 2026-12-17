import type { EffectRuntime } from "@neobuni/api/context";
import { Context, Layer } from "effect";

export class EffectRunner extends Context.Service<EffectRunner, EffectRuntime>()("@neobuni/server/EffectRunner") {
  static readonly layerFrom = (runtime: EffectRuntime): Layer.Layer<EffectRunner> => Layer.succeed(EffectRunner, EffectRunner.of(runtime));
}
