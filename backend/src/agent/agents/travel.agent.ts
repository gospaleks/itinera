import { Agent } from '@mastra/core/agent';
import type { MastraModelConfig } from '@mastra/core/llm';
import { Memory } from '@mastra/memory';

/** The record key this agent is registered under, and its own id. */
export const TRAVEL_AGENT_ID = 'travel';

/**
 * Placeholder instructions.
 *
 * Stage 6 replaces this with the scope-guarded system prompt: it enumerates the
 * agent's real capabilities, forbids inventing others, and works together with
 * the classifier that aborts out-of-scope requests before the main model runs
 * (docs/plans/02-agent-core.md §4.3). Until then this stays deliberately thin —
 * a prompt written now would be rewritten then, and a rich one would make the
 * guardrail's contribution impossible to measure.
 */
const INSTRUCTIONS = `You are Itinera, a travel planning assistant.

Help the user plan trips: destinations, itineraries, and practical advice about
travelling there.

Reply in the language the user wrote in — Serbian to Serbian, English to English.

Never claim to have booked anything, to have consulted live prices or
availability, or to have any capability you were not given. If you do not know
something, say so.`;

/**
 * The travel agent.
 *
 * The model is a parameter rather than read from configuration in here, and
 * that is load-bearing: `MastraModelConfig` is a union of the Model Router's
 * `provider/model` string *and* a language-model object, so production passes
 * the configured string while tests pass a mock. It is the seam that keeps the
 * whole suite off the network and out of the free-tier quota.
 *
 * Memory takes no `storage`, on purpose — it falls back to the one the Mastra
 * instance already owns, so there is a single `PostgresStore` and a single
 * pool. `lastMessages` is the only option set: `semanticRecall` and
 * `generateTitle` already default to off, and titles arrive in stage 3.
 *
 * Note for anyone adding title generation later: it goes at the top level of
 * `options`. The nested `options.threads.generateTitle` form still exists in
 * the types but throws at runtime.
 */
export function createTravelAgent(model: MastraModelConfig): Agent {
  return new Agent({
    id: TRAVEL_AGENT_ID,
    name: 'Itinera travel planner',
    description: 'Plans trips and answers questions about travelling.',
    instructions: INSTRUCTIONS,
    model,
    memory: new Memory({
      options: {
        // How much of the conversation is replayed to the model each turn.
        lastMessages: 10,
      },
    }),
  });
}
