import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { AuthError, type ConflictError, type DbError, NoActiveProfileError, type Profile, UnauthorizedError } from "@neobuni/contracts";
import type { DatabaseClient } from "@neobuni/db";
import { Database, ensurePersonalProfileForUser, getPreferredProfileIdForUser, getProfileForUser, setSessionActiveProfile } from "@neobuni/db";
import { betterAuth } from "better-auth";
import { Context, Effect, Layer } from "effect";

import { type EmailConfig, sendResetPasswordEmail } from "./email";

export interface AuthConfig {
  APP_URL?: string;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  CORS_ORIGIN: string;
  desktopOrigins?: readonly string[];
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
}

const buildEmailConfig = (env: AuthConfig): EmailConfig => ({
  appUrl: env.APP_URL ?? env.CORS_ORIGIN,
  resendApiKey: env.RESEND_API_KEY ?? null,
  fromEmail: env.RESEND_FROM_EMAIL ?? null,
});

const buildSessionCreatePayload = async (
  session: { userId: string; [key: string]: unknown },
  runDb: <A, E>(effect: Effect.Effect<A, E, Database>) => Promise<A>
) => ({
  ...session,
  activeProfileId: await runDb(getPreferredProfileIdForUser(session.userId)),
});

const handleUserCreated = async (input: { userId: string; name: string }, runDb: <A, E>(effect: Effect.Effect<A, E, Database>) => Promise<A>) => {
  await runDb(ensurePersonalProfileForUser(input.userId, input.name));
};

export function createAuth(env: AuthConfig, database: DatabaseClient, runDb: <A, E>(effect: Effect.Effect<A, E, Database>) => Promise<A>) {
  const emailConfig = buildEmailConfig(env);
  const desktopOrigins = env.desktopOrigins ?? [];
  const trustedOrigins = [env.CORS_ORIGIN, env.APP_URL, env.BETTER_AUTH_URL, "http://localhost:3000", "http://localhost:3001", ...desktopOrigins].filter(
    (origin): origin is string => Boolean(origin)
  );

  return betterAuth({
    database: drizzleAdapter(database, {
      provider: "sqlite",
    }),
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    trustedOrigins,
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      sendResetPassword: async ({ user, url }) => {
        await sendResetPasswordEmail(
          {
            user: { email: user.email, name: user.name },
            url,
          },
          emailConfig
        );
      },
    },
    session: {
      additionalFields: {
        activeProfileId: {
          type: "string",
          required: false,
          returned: true,
          input: false,
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await handleUserCreated({ userId: user.id, name: user.name }, runDb);
          },
        },
      },
      session: {
        create: {
          before: async (session) => ({
            data: await buildSessionCreatePayload(session, runDb),
          }),
        },
      },
    },
    advanced: {
      database: {
        validateSchema: false,
      },
      defaultCookieAttributes: {
        sameSite: "none",
        secure: true,
        httpOnly: true,
      },
    },
    plugins: [],
  });
}

export type Session = ReturnType<typeof createAuth>["$Infer"]["Session"];
export type AuthInstance = ReturnType<typeof createAuth>;
export type AuthSession = NonNullable<Awaited<ReturnType<AuthInstance["api"]["getSession"]>>>;

export interface ActiveProfileContext {
  readonly profile: Profile;
  readonly profileId: string;
  readonly session: AuthSession;
  readonly userId: string;
}

interface AuthShape {
  readonly api: AuthInstance["api"];
  readonly getActiveProfile: (session: AuthSession) => Effect.Effect<ActiveProfileContext, NoActiveProfileError | DbError | ConflictError>;
  readonly getSession: (headers: Headers) => Effect.Effect<AuthSession | null, AuthError>;
  readonly handler: AuthInstance["handler"];
  readonly instance: AuthInstance;
  readonly requireActiveProfile: (
    request: Request
  ) => Effect.Effect<ActiveProfileContext, UnauthorizedError | NoActiveProfileError | DbError | ConflictError | AuthError>;
  readonly requireSession: (request: Request) => Effect.Effect<AuthSession, UnauthorizedError>;
}

export class Auth extends Context.Service<Auth, AuthShape>()("@neobuni/auth/Auth") {
  static readonly layer = (config: AuthConfig): Layer.Layer<Auth, never, Database> =>
    Layer.effect(
      Auth,
      Effect.gen(function* () {
        const databaseService = yield* Database;
        const provideDatabase = <A, E>(effect: Effect.Effect<A, E, Database>) => Effect.provideService(effect, Database, databaseService);
        const runDb = <A, E>(effect: Effect.Effect<A, E, Database>) => Effect.runPromise(provideDatabase(effect));
        const instance = createAuth(config, databaseService.db, runDb);

        const getSession = (headers: Headers): Effect.Effect<AuthSession | null, AuthError> =>
          Effect.tryPromise({
            try: () => instance.api.getSession({ headers }) as Promise<AuthSession | null>,
            catch: (cause) =>
              new AuthError({
                operation: "getSession",
                message: "Failed to read auth session",
                cause,
              }),
          }).pipe(Effect.withSpan("auth.getSession"));

        const requireSession = (request: Request): Effect.Effect<AuthSession, UnauthorizedError> =>
          getSession(request.headers).pipe(
            Effect.catchTag("AuthError", (cause) => Effect.fail(new UnauthorizedError({ message: "Unauthorized", cause }))),
            Effect.flatMap((session) => (session ? Effect.succeed(session) : Effect.fail(new UnauthorizedError({ message: "Unauthorized" })))),
            Effect.withSpan("auth.requireSession")
          );

        const getActiveProfile = (session: AuthSession): Effect.Effect<ActiveProfileContext, NoActiveProfileError | DbError | ConflictError> =>
          Effect.gen(function* () {
            const userId = session.user.id;
            const preferredProfileId = session.session.activeProfileId ?? (yield* provideDatabase(getPreferredProfileIdForUser(userId)));

            if (!preferredProfileId) {
              return yield* Effect.fail(
                new NoActiveProfileError({
                  message: "No active profile available",
                })
              );
            }

            const profile = yield* provideDatabase(getProfileForUser(userId, preferredProfileId));

            if (!profile) {
              return yield* Effect.fail(
                new NoActiveProfileError({
                  message: "Active profile is unavailable",
                })
              );
            }

            if (session.session.activeProfileId !== profile.id) {
              yield* provideDatabase(setSessionActiveProfile(session.session.id, profile.id));
            }

            return {
              session,
              userId,
              profileId: profile.id,
              profile,
            } satisfies ActiveProfileContext;
          }).pipe(Effect.withSpan("auth.getActiveProfile"));

        const requireActiveProfile = (request: Request) =>
          requireSession(request).pipe(Effect.flatMap(getActiveProfile), Effect.withSpan("auth.requireActiveProfile"));

        return Auth.of({
          instance,
          api: instance.api,
          handler: instance.handler,
          getSession,
          getActiveProfile,
          requireSession,
          requireActiveProfile,
        });
      })
    );
}

export { NoActiveProfileError, UnauthorizedError } from "@neobuni/contracts";
