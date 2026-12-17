import { intimacySignalSchema, stanceSchema, verbosityLevelSchema } from "../core-layer/soul";
import { array, type Infer, literals, Schema, standardSchema, trimmedString } from "../schema";

const responseGoalSchema = standardSchema(literals(["stay_present", "soothe", "clarify", "guard", "gently_mobilize"]));

const responseToolPolicySchema = standardSchema(literals(["avoid", "allow", "prefer"]));

const responseSpecSchema = standardSchema(
  Schema.Struct({
    goal: responseGoalSchema,
    stance: stanceSchema,
    tone: array(trimmedString({ min: 1 })),
    mustAvoid: array(trimmedString({ min: 1 })),
    intimacyCap: intimacySignalSchema,
    verbosity: verbosityLevelSchema,
    shouldAskFollowup: Schema.Boolean,
    shouldSuggestAction: Schema.Boolean,
    toolPolicy: responseToolPolicySchema,
  })
);

export { responseGoalSchema, responseSpecSchema, responseToolPolicySchema };

export type ResponseGoal = Infer<typeof responseGoalSchema>;
export type ResponseSpec = Infer<typeof responseSpecSchema>;
export type ResponseToolPolicy = Infer<typeof responseToolPolicySchema>;
