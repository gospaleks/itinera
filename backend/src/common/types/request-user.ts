/**
 * The authenticated caller, as attached to the request by `JwtStrategy`
 * (stage 5) after verifying the access token signature and expiry.
 *
 * This is the only place a user identity enters the application. In phase 2 it
 * is copied into the Mastra request context, and agent tools read it from
 * there — never from model output (CLAUDE.md hard rule 4).
 */
export interface RequestUser {
  id: string;
  email: string;
}
