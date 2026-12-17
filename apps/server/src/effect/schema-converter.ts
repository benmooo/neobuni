import type { ConditionalSchemaConverter, SchemaConvertOptions } from "@orpc/openapi";
import { Schema } from "effect";

interface EffectStandardSchema {
  readonly "~standard"?: {
    readonly vendor?: string;
  };
  readonly ast?: unknown;
}

export class EffectSchemaToJsonSchemaConverter implements ConditionalSchemaConverter {
  condition(schema: unknown): boolean {
    if (!schema || (typeof schema !== "object" && typeof schema !== "function")) {
      return false;
    }

    const candidate = schema as EffectStandardSchema;
    return candidate["~standard"]?.vendor === "effect" || ("ast" in candidate && typeof candidate.ast === "object");
  }

  convert(schema: unknown, options: SchemaConvertOptions): [boolean, Record<string, unknown>] {
    const effectSchema = schema as Schema.Top;
    const standard = Schema.toStandardJSONSchemaV1(effectSchema);
    const jsonSchema = standard["~standard"].jsonSchema[options.strategy]({
      target: "draft-2020-12",
    });

    return [true, jsonSchema as Record<string, unknown>];
  }
}
