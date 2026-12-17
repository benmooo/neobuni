import { type Infer, optional, passthrough, standardSchema, trimmedString } from "../schema";

const chatForwardedPropsSchema = standardSchema(
  passthrough({
    conversationId: optional(trimmedString({ min: 1 })),
    timezone: optional(trimmedString({ min: 1 })),
  })
);

type ChatForwardedProps = Infer<typeof chatForwardedPropsSchema>;

export type { ChatForwardedProps };
export { chatForwardedPropsSchema };
