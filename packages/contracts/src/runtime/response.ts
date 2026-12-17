import { Schema } from "effect";
import { intimacySignalSchema, stanceSchema, verbosityLevelSchema } from "../core-layer/soul";

const responseGoalSchema = Schema.Literals(["stay_present", "soothe", "clarify", "guard", "gently_mobilize"]);

const responseToolPolicySchema = Schema.Literals(["avoid", "allow", "prefer"]);

const responseSpecSchema = Schema.Struct({
  goal: responseGoalSchema,
  stance: stanceSchema,
  tone: Schema.Array(Schema.Trim.check(Schema.isMinLength(1))),
  mustAvoid: Schema.Array(Schema.Trim.check(Schema.isMinLength(1))),
  intimacyCap: intimacySignalSchema,
  verbosity: verbosityLevelSchema,
  shouldAskFollowup: Schema.Boolean,
  shouldSuggestAction: Schema.Boolean,
  toolPolicy: responseToolPolicySchema,
});

export { responseGoalSchema, responseSpecSchema, responseToolPolicySchema };

export type ResponseGoal = typeof responseGoalSchema.Type;
export type ResponseSpec = typeof responseSpecSchema.Type;
export type ResponseToolPolicy = typeof responseToolPolicySchema.Type;
