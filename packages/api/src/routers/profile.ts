import { profileUpdateInputSchema } from "@neobuni/contracts";
import { getProfile, listEvents, updateProfile } from "@neobuni/db";
import { Effect } from "effect";

import { notFound, procedure, procedureWithInput, routesFor } from "./shared";

const profileRoute = routesFor(["Profile"]);

export const profileRouter = {
  get: procedure(
    "profile.get",
    profileRoute("GET", "/profile", "Get the profile", "Return the current profile, including its timezone and display settings."),
    (context) => getProfile(context.profileId)
  ),
  update: procedureWithInput(
    "profile.update",
    profileRoute("PATCH", "/profile", "Update the profile", "Update mutable profile fields such as the timezone used for local dates and reminders."),
    profileUpdateInputSchema,
    (input, context) =>
      updateProfile(context.profileId, input).pipe(
        Effect.flatMap((profile) => (profile ? Effect.succeed(profile) : Effect.fail(notFound("profile", context.profileId, "Profile not found"))))
      )
  ),
  events: procedure(
    "profile.events",
    profileRoute(
      "GET",
      "/profile/events",
      "List profile events",
      "Return the append-only event log for the current profile, used for activity and audit views."
    ),
    (context) => listEvents(context.profileId)
  ),
};
