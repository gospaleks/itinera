import { MASTRA_RESOURCE_ID_KEY } from '@mastra/core/request-context';
import { createTool, type ToolExecutionContext } from '@mastra/core/tools';
import type {
  ElicitRequest,
  ElicitResult,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';

import {
  TravelPreferencesSchema,
  UpdatePreferencesRequestSchema,
  type TravelPreferences,
  type UpdatePreferencesRequest,
} from '../../modules/users/dto';
import {
  ELICITATION_TIMEOUT_MS,
  GET_TRAVELER_PROFILE_TOOL_ID,
  UPDATE_PREFERENCES_TOOL_ID,
} from './travel-profile.constants';
import type { TravelProfileSource } from './travel-profile.types';

/**
 * The travel-profile server's two tools.
 *
 * Written once and bound to a `TravelProfileSource` by the caller, which is what
 * lets the agent serve a signed-in user's own row while the stdio entry point
 * serves a demo document — see the reasoning on `TravelProfileSource`.
 *
 * **Identity is read in exactly one place and never taken from input.**
 * `get_traveler_profile` declares an *empty* input schema, so a model cannot even
 * express a `userId`; `update_preferences` reuses the same closed patch schema
 * `PATCH /users/me/preferences` validates against, which has no such field and
 * rejects unknown keys. That makes hard rule 4 a property of the schemas rather
 * than of a check somebody has to remember to write.
 *
 * **Neither tool throws.** Both run inside a reply that has already begun
 * streaming, where `AllExceptionsFilter` returns early on `headersSent`
 * (CLAUDE.md §4.5.17), so an escaping exception truncates the user's answer and
 * never becomes an error envelope. They return a dense `{ ok, reason, … }`
 * shape, exactly as the native tools do.
 */

/** Dense, like the native tools' — an unset field is `null`, never absent. */
const ProfileOutputSchema = z.object({
  ok: z.boolean(),
  reason: z.string().nullable(),
  profile: TravelPreferencesSchema.nullable(),
});

export type TravelProfileOutput = z.infer<typeof ProfileOutputSchema>;

const UpdateOutputSchema = z.object({
  ok: z.boolean(),
  reason: z.string().nullable(),
  profile: TravelPreferencesSchema.nullable(),
  /** Which fields this call actually changed, for a client rendering a receipt. */
  updated: z.array(z.string()),
});

export type UpdatePreferencesOutput = z.infer<typeof UpdateOutputSchema>;

const NO_CALLER =
  'No signed-in traveller could be identified, so there is no profile to read.';

const profileFailure = (reason: string): TravelProfileOutput => ({
  ok: false,
  reason,
  profile: null,
});

const updateFailure = (reason: string): UpdatePreferencesOutput => ({
  ok: false,
  reason,
  profile: null,
  updated: [],
});

/**
 * The caller's id, from the one key that carries it.
 *
 * `MASTRA_RESOURCE_ID_KEY` is set only by `createAgentRequestContext(user)`, from
 * a verified JWT. Over MCP the runtime hands the tool a fresh `RequestContext`
 * built from the transport's `extra`, so this is `undefined` there — which is
 * the whole reason the stdio path is bound to a demo source instead.
 *
 * `get` is typed as returning a string but answers `undefined` for a key that was
 * never set.
 */
function callerFrom(context: ToolExecutionContext): string | undefined {
  const userId: string | undefined = context?.requestContext?.get(
    MASTRA_RESOURCE_ID_KEY,
  );

  return userId;
}

/** The fields a patch actually names. */
function changedFields(patch: Record<string, unknown>): string[] {
  return Object.keys(patch);
}

/**
 * A preference value as text.
 *
 * Every value in this document is a string, a number, a boolean, `null` or an
 * array of strings, so `JSON.stringify` is exact for the ones `String()` would
 * mangle and `String()` is right for the rest. Written out rather than reaching
 * for `String(value)` on an `unknown`, which produces `[object Object]` for
 * anything that ever stops being a scalar.
 */
function scalarText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/**
 * A patch as a human-readable summary, for the elicited confirmation.
 *
 * Separate from `describeProfile` because the two disagree about `null` and
 * `[]`: in a stored document they mean "unset" and are worth hiding, while in a
 * patch they mean "clear this", which is precisely the change somebody is being
 * asked to confirm.
 */
function describeChanges(patch: Record<string, unknown>): string {
  return Object.entries(patch)
    .map(([key, value]) => {
      if (Array.isArray(value)) {
        return value.length > 0
          ? `${key}: ${value.join(', ')}`
          : `${key}: cleared`;
      }

      return value === null
        ? `${key}: cleared`
        : `${key}: ${scalarText(value)}`;
    })
    .join('\n');
}

/**
 * Renders a profile for the model.
 *
 * Only fields the user set, one per line, and a plain sentence when there are
 * none. Deliberately *not* `renderTravelProfile` from `agent/context/`: that one
 * is a system-prompt block carrying instructions about how to treat the profile,
 * and `src/agent` imports `src/mcp` rather than the reverse. This is a tool
 * result, and the model has already been told what a profile means.
 */
function describeProfile(profile: TravelPreferences): string {
  const lines = Object.entries(profile)
    .filter(([key]) => key !== 'schemaVersion')
    .filter(([, value]) =>
      Array.isArray(value) ? value.length > 0 : value !== null,
    )
    .map(([key, value]) =>
      Array.isArray(value)
        ? `${key}: ${value.join(', ')}`
        : `${key}: ${scalarText(value)}`,
    );

  return lines.length > 0
    ? lines.join('\n')
    : 'The traveller has not saved any preferences yet.';
}

/**
 * Asks the connected MCP client to confirm a write, when it can be asked.
 *
 * Returns `true` when the write should go ahead. Three paths, all deliberate:
 *
 * - **The agent path** has no `context.mcp` at all, so nothing is asked and the
 *   write proceeds. HITL there is stage 3's `requireApproval`, which is an
 *   agent-runtime gate — nothing in `@mastra/mcp`'s `tools/call` handler reads
 *   that field, so it could not serve this path.
 * - **A client that advertises elicitation** sees a form; `decline` and `cancel`
 *   both stop the write.
 * - **A client that does not** makes `elicitInput()` reject, and the write
 *   proceeds. Degrading rather than failing is the same posture Mapbox's own
 *   `search_and_geocode_tool` takes against this client, which advertises no
 *   elicitation capability (CLAUDE.md §4.6.16): a half-supported elicitation
 *   must never turn into a hang.
 */
async function confirmWrite(
  context: ToolExecutionContext,
  summary: string,
): Promise<boolean> {
  const elicitation = context?.mcp?.elicitation;

  if (!elicitation) {
    return true;
  }

  // The declared and the shipped signatures disagree, and the narrower one is
  // the declaration. `MCPToolExecutionContext.elicitation.sendRequest` is typed
  // with a single parameter (@mastra/core/dist/tools/types.d.ts:171-192), while
  // the implementation forwards a second — `sendRequest: async (request,
  // options) => this.handleElicitationRequest(request, serverInstance, options)`
  // (@mastra/mcp/dist/index.js:35202) — into `Server.elicitInput(request,
  // options)`, whose `RequestOptions` is where `timeout` lives. Widening it here
  // rather than dropping the timeout, because an unbounded elicitation is a hang
  // waiting for a client that never answers.
  //
  // A type *annotation* rather than an `as` assertion, deliberately: a function
  // taking fewer parameters is assignable to one taking more, so this needs no
  // escape hatch — and `eslint --fix` strips an assertion it judges redundant,
  // which silently put the timeout back out of reach once already.
  const send: (
    request: ElicitRequest['params'],
    options?: { timeout?: number },
  ) => Promise<ElicitResult> = elicitation.sendRequest;

  try {
    const result = await send(
      {
        message: `Save these changes to the traveller profile?\n\n${summary}`,
        requestedSchema: {
          type: 'object',
          properties: {
            confirm: {
              type: 'boolean',
              title: 'Save the changes',
              description: 'Uncheck to leave the profile as it is.',
            },
          },
          required: ['confirm'],
        },
      },
      // Bounded, because nothing in the protocol obliges a client to answer.
      { timeout: ELICITATION_TIMEOUT_MS },
    );

    return result.action === 'accept' && result.content?.confirm !== false;
  } catch {
    // The client does not support elicitation, or did not answer in time.
    return true;
  }
}

/** Every tool the travel-profile server exposes, keyed by id (= wire name). */
export function createTravelProfileTools(source: TravelProfileSource) {
  return {
    [GET_TRAVELER_PROFILE_TOOL_ID]: createTool({
      id: GET_TRAVELER_PROFILE_TOOL_ID,
      description:
        'Read the signed-in traveller’s saved profile: home city and airport, ' +
        'budget tier and currency, interests, pace, dietary needs, ' +
        'accommodation and walking preferences, and things they want to avoid. ' +
        'Call it when you need a preference you were not told in this ' +
        'conversation, or after the profile has been changed.',
      // Empty on purpose. There is no argument a caller could supply, which is
      // what makes "the model cannot choose whose profile to read" structural
      // rather than a validation rule (hard rule 4).
      inputSchema: z.object({}),
      outputSchema: ProfileOutputSchema,
      execute: async (_input, context) => {
        try {
          const profile = await source.read(callerFrom(context));

          if (!profile) {
            return profileFailure(NO_CALLER);
          }

          return { ok: true, reason: null, profile };
        } catch {
          // The source reaches the database. A rejection here would otherwise
          // escape into a reply that has already begun streaming, truncating it
          // — `AllExceptionsFilter` returns early once `headersSent`, so it can
          // never become an error envelope (CLAUDE.md §4.5.17, §4.5.39).
          return profileFailure(
            'The saved profile could not be read just now.',
          );
        }
      },
      toModelOutput: (output: TravelProfileOutput) => ({
        type: 'text' as const,
        value: output.profile
          ? describeProfile(output.profile)
          : (output.reason ?? NO_CALLER),
      }),
    }),

    [UPDATE_PREFERENCES_TOOL_ID]: createTool({
      id: UPDATE_PREFERENCES_TOOL_ID,
      description:
        'Save one or more changes to the signed-in traveller’s profile. Send ' +
        'only the fields that change: a scalar is cleared with null, a list ' +
        'with an empty array, and anything not sent keeps its stored value.',
      inputSchema: UpdatePreferencesRequestSchema,
      outputSchema: UpdateOutputSchema,
      /**
       * The human-in-the-loop gate — **and it protects only one of the two paths
       * this definition serves.**
       *
       * On the agent path it is real: Mastra pauses before `execute`, emits a
       * `tool-call-approval` chunk carrying the proposed `args`, and waits for
       * `approveToolCall`/`declineToolCall` (stage 3).
       *
       * On the MCP path it is **inert**, and that is verified rather than
       * assumed: `@mastra/mcp`'s `tools/call` handler validates arguments
       * (`dist/index.js:35169`) and calls `execute` (`:35256`) without ever
       * reading this field. A write tool reached over MCP is ungated whatever it
       * declares — which is half the argument for binding the stdio server to a
       * demo document instead of real user rows (ADR-0003, finding 2). The other
       * half is that stdio identifies nobody.
       *
       * So do not read this line as "the write is gated everywhere". It is gated
       * where an approval can actually be surfaced and answered, and the stdio
       * server compensates by having nothing worth gating. `confirmWrite` below
       * is the MCP path's own, weaker answer.
       */
      requireApproval: true,
      execute: async (input: UpdatePreferencesRequest, context) => {
        // `input` arrives **already validated and already normalised**, and this
        // function deliberately does not re-parse it. Verified against the
        // installed 1.15.0 on all three paths that can reach here: Mastra's
        // `Tool.execute` wrapper checks `inputSchema` and answers
        // `{ error: true, message }` without calling this body; `tools/call`
        // runs `tool.parameters.validate()` first
        // (@mastra/mcp/dist/index.js:35169); and `executeTool()` does the same
        // at :36660. All three honour the `.refine()` that rejects an empty
        // patch and the `strictObject` that rejects an unknown key — a patch
        // carrying `userId` never gets this far — and the value handed over is
        // the parsed one, so `currency: 'rsd'` is already `'RSD'`.
        //
        // A `safeParse` here was written first and removed: it could not fail,
        // and unreachable defence reads like necessary defence to the next
        // person.
        //
        // The parameter is annotated because Mastra cannot infer a useful type
        // through a schema carrying a `.refine()` — it widens to `any`, and an
        // `any` flowing into `source.update` is exactly the kind of hole the
        // `no-unsafe-argument` rule exists to catch. Naming the type restores
        // the check without changing what runs.
        const patch: UpdatePreferencesRequest = input;
        const updated = changedFields(patch);

        if (!(await confirmWrite(context, describeChanges(patch)))) {
          return updateFailure(
            'The traveller did not confirm the change, so nothing was saved.',
          );
        }

        try {
          const profile = await source.update(callerFrom(context), patch);

          if (!profile) {
            return updateFailure(
              'No signed-in traveller could be identified, so nothing was saved.',
            );
          }

          return { ok: true, reason: null, profile, updated };
        } catch {
          // Same reason as the read tool's catch, with more at stake: the caller
          // must be told the write did not happen rather than left to infer it
          // from a truncated reply.
          return updateFailure('The change could not be saved just now.');
        }
      },
      toModelOutput: (output: UpdatePreferencesOutput) => ({
        type: 'text' as const,
        value: output.ok
          ? `Saved: ${output.updated.join(', ')}.`
          : (output.reason ?? 'Nothing was saved.'),
      }),
    }),
  };
}
