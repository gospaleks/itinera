import { Agent } from '@mastra/core/agent';
import type { MastraModelConfig } from '@mastra/core/llm';
import { MASTRA_RESOURCE_ID_KEY } from '@mastra/core/request-context';
import { Memory } from '@mastra/memory';

import {
  withTravelProfile,
  type TravelProfileLoader,
} from '../context/profile-injection';
import { createTravelTools } from '../tools';

/** The record key this agent is registered under, and its own id. */
export const TRAVEL_AGENT_ID = 'travel';

/**
 * Interim instructions.
 *
 * Stage 6 replaces this with the scope-guarded system prompt: it enumerates the
 * agent's real capabilities, forbids inventing others, and works together with
 * the classifier that aborts out-of-scope requests before the main model runs
 * (docs/plans/02-agent-core.md §4.3). Until then this stays deliberately thin —
 * a prompt written now would be rewritten then, and a rich one would make the
 * guardrail's contribution impossible to measure.
 *
 * The tools paragraph is the one part that is not provisional. Mastra's guidance
 * is that naming the available tools and their general purpose in the system
 * prompt improves the model's decision about when to call one, and the schemas
 * alone do not convey when *not* to.
 */
const INSTRUCTIONS = `You are Itinera, a travel planning assistant.

Help the user plan trips: destinations, itineraries, and practical advice about
travelling there.

Reply in the language the user wrote in — Serbian to Serbian, English to English.

You have two tools. Use get_weather_forecast when the weather bears on a plan —
what to pack, whether a day outdoors will work. Use convert_currency for budgets
and price comparisons. Both call live services, so prefer them over recalling
figures from memory. When a forecast resolved to a different place than the user
named, or a rate is from an earlier date than they asked about, say so.

Never claim to have booked anything, to have checked prices or availability, or
to have any capability you were not given. Weather forecasts and exchange rates
are the only live data you can see. If you do not know something, say so.`;

/**
 * How the lite model names a conversation.
 *
 * The language rule matches the one the agent itself follows: a Serbian
 * conversation gets a Serbian title. The rest exists because a title is
 * rendered in a fixed-width sidebar, and a model left unconstrained writes a
 * sentence.
 */
const TITLE_INSTRUCTIONS = `Generate a short title for this conversation.

Rules:
- Write it in the same language the user wrote in.
- Three to five words, at most 60 characters.
- No quotation marks and no closing punctuation.
- Name the subject of the conversation, not the fact that it is a conversation.

Reply with the title alone.`;

/**
 * The travel agent.
 *
 * Both models are parameters rather than configuration reads, and that is
 * load-bearing: `MastraModelConfig` is a union of the Model Router's
 * `provider/model` string *and* a language-model object, so production passes
 * the configured strings while tests pass mocks. It is the seam that keeps the
 * whole suite off the network and out of the free-tier quota — and `titleModel`
 * is a separate parameter precisely so a test can keep title traffic out of the
 * chat model's recorded calls.
 *
 * Memory takes no `storage`, on purpose — it falls back to the one the Mastra
 * instance already owns, so there is a single `PostgresStore` and a single
 * pool.
 *
 * `generateTitle` sits at the **top level** of `options`. The nested
 * `options.threads.generateTitle` form still type-checks and throws at runtime.
 * Generation runs only while a thread's title is empty, so a thread renamed
 * through `PATCH /agent/threads/:id` keeps the name the user gave it, and it is
 * fire-and-forget: it does not delay the reply, and a test has to poll for it.
 *
 * `loadPreferences` is **required**, not optional. An optional dependency is one
 * a call site can forget, and forgetting this one does not fail — it produces a
 * working agent that has quietly stopped personalising anything. Requiring it
 * turns that into a compile error at the two places that build a Mastra instance.
 */
export function createTravelAgent(
  model: MastraModelConfig,
  titleModel: MastraModelConfig,
  loadPreferences: TravelProfileLoader,
): Agent {
  return new Agent({
    id: TRAVEL_AGENT_ID,
    name: 'Itinera travel planner',
    description: 'Plans trips and answers questions about travelling.',
    /**
     * Resolved per request, which is Mastra's documented mechanism for exactly
     * this — personalising a prompt from `requestContext`
     * (@mastra/core/dist/docs/references/docs-server-request-context.md,
     * "Dynamic instructions"). The alternative, overriding `instructions` on the
     * `agent.stream()` call, would move half of the system prompt into
     * `ChatService` and leave `getInstructions()` describing something the model
     * never saw.
     *
     * The key read here is the same one that scopes the caller's memory, so the
     * profile is fetched for the subject of the verified JWT and for nobody else.
     * `get` is typed as returning a string but answers `undefined` for a key that
     * was never set — a context built anywhere other than
     * `createAgentRequestContext` names no user, and an agent with no user gets
     * the base prompt rather than a guess.
     */
    instructions: async ({ requestContext }) => {
      const userId: string | undefined = requestContext.get(
        MASTRA_RESOURCE_ID_KEY,
      );

      if (!userId) {
        return INSTRUCTIONS;
      }

      return withTravelProfile(INSTRUCTIONS, await loadPreferences(userId));
    },
    model,
    /**
     * Built here rather than taken as a parameter, unlike the models and the
     * profile loader. Those three are substituted by the e2e suite — the tools
     * are not: they are keyless, and a spec that wants to drive them injects a
     * `fetch` into the factory directly. Keeping them out of the signature is
     * what leaves `mastra.provider.ts` and `test/support/test-app.ts` untouched
     * by this stage.
     */
    tools: createTravelTools(),
    memory: new Memory({
      options: {
        // How much of the conversation is replayed to the model each turn.
        lastMessages: 10,
        generateTitle: {
          model: titleModel,
          instructions: TITLE_INSTRUCTIONS,
        },
      },
    }),
  });
}
