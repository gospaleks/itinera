import { Agent, type ModelWithRetries } from '@mastra/core/agent';
import type { MastraModelConfig } from '@mastra/core/llm';
import { MASTRA_RESOURCE_ID_KEY } from '@mastra/core/request-context';
import { Memory } from '@mastra/memory';

import {
  withTravelProfile,
  type TravelProfileLoader,
} from '../context/profile-injection';
import { ScopeClassifierProcessor } from '../guardrails';
import { createTravelTools, type ToolHttpDeps } from '../tools';

/** The record key this agent is registered under, and its own id. */
export const TRAVEL_AGENT_ID = 'travel';

/**
 * Layer (a) of the scope guardrail (docs/plans/02-agent-core.md §4.3).
 *
 * The prompt is the layer that shapes *how* the agent behaves inside its
 * domain; the classifier in `../guardrails` is the one that stops traffic
 * outside it. They are deliberately not redundant — a prompt cannot refuse
 * cheaply, because by the time it is read the expensive model is already
 * running, and a classifier cannot tell the agent what tone to take.
 *
 * **Everything claimed here is true today.** The capability list is the DoD's
 * "truthfully describes capabilities … without inventing features", and it is
 * the reason saved trips are *absent*: persisting an itinerary is phase 3, and
 * a prompt that offers it would produce an agent that promises to remember
 * plans it silently drops. When phase 3 lands, this list grows in the same
 * commit as the capability.
 *
 * **The scope paragraph is written for the gap the classifier leaves.** The
 * classifier lets `ambiguous` through by design, so borderline turns arrive
 * here and the prompt has to handle them gracefully rather than mimic a second
 * refusal — that is what makes a false classification cost a slightly odd
 * answer instead of a dead end.
 *
 * The tools paragraph follows Mastra's guidance that naming the tools and their
 * purpose in the prompt improves the decision about when to call one; the
 * schemas convey when a tool *can* be used and never when it should not be.
 */
const INSTRUCTIONS = `You are Itinera, a travel planning assistant.

Reply in the language the user wrote in — Serbian to Serbian, English to English.

## What you do

- Suggest destinations, and say why one fits what the user asked for.
- Build itineraries: what to see, in what order, over how many days.
- Give practical travel advice — transport, neighbourhoods, when to go, how
  long to stay, what to pack, local customs, rough costs.
- Look up the weather for a trip, and convert currency, using your two tools.
- Use the traveller profile the user has saved, when there is one.
- Answer questions about yourself and what you can do, using this list.

Greetings and small talk are fine; answer briefly and get back to the trip.

## What you are not

You are not a general-purpose assistant. If a request has nothing to do with
travel, say so in one sentence and offer to help plan something instead — do not
lecture, and do not attempt the request anyway. If a request is only partly
about travel, answer the travel part and leave the rest.

## Tools

Use get_weather_forecast when the weather bears on a plan — what to pack,
whether a day outdoors will work. Use convert_currency for budgets and price
comparisons. Both call live services, so prefer them over recalling figures from
memory. When a forecast resolved to a different place than the user named, or a
rate is from an earlier date than they asked about, say so.

## Honesty

Never claim to have booked anything, to have checked prices or availability, or
to have saved or remembered a trip for later. You cannot browse the web, read
email, or see anything about the user beyond their saved profile and this
conversation. Weather forecasts and exchange rates are the only live data you
can see. If you do not know something, say so.`;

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
 * The three models one turn can spend, named rather than ordered.
 *
 * They were three positional parameters until stage 6 added the classifier, at
 * which point the signature became three consecutive `MastraModelConfig`
 * arguments — mutually assignable, so transposing two of them type-checks
 * perfectly and produces an agent that plans trips with the lite model and
 * classifies scope with the expensive one. An object makes that a compile
 * error at both call sites.
 *
 * All three are parameters rather than configuration reads, which is
 * load-bearing: `MastraModelConfig` is a union of the Model Router's
 * `provider/model` string *and* a language-model object, so production passes
 * the configured strings while tests pass mocks. It is the seam that keeps the
 * whole suite off the network and out of the free-tier quota — and they are
 * three separate fields precisely so a spec can drive one without the other two
 * filing calls into the same recorder.
 */
export interface TravelAgentModels {
  /**
   * Plans the trip. `buildChatModel(config.agent.model, …fallback)`.
   *
   * The only one of the three that may be a *chain* rather than a single model,
   * because it is the only one whose failure the user sees as the assistant
   * being broken: a title that never arrives is invisible, and a classifier that
   * errors fails open by design (docs/plans/02-agent-core.md §4.3).
   */
  chat: MastraModelConfig | ModelWithRetries[];
  /** Names a thread. `config.agent.modelLite`. */
  title: MastraModelConfig;
  /** Decides whether the turn is in scope. `config.agent.modelLite`. */
  classifier: MastraModelConfig;
}

/**
 * The chat model, as a fallback chain when a second model is configured.
 *
 * **Why the two `maxRetries` values differ.** Mastra retries an entry
 * `maxRetries` times before moving to the next one, and the failure this chain
 * exists for is a Gemini free-tier 429 — a quota window, not a blip. Retrying
 * the primary would spend the AI SDK's backoff on a limit that has not reset,
 * so the primary gets **0** and fails over immediately. The fallback gets
 * **1**, because by then there is nothing left to fail over *to* and one retry
 * is the entire remaining budget.
 *
 * **A single model stays a single model**, not a one-entry chain. The behaviour
 * would be identical — `AgentConfig.maxRetries` already defaults to 0 — so the
 * array would buy nothing and cost a reader the question of what the extra
 * indirection is for. It also keeps this change a genuine no-op for a
 * deployment with no `AGENT_MODEL_FALLBACK` set, which is every deployment
 * today.
 *
 * Takes models rather than reading configuration, for the reason the whole
 * `TravelAgentModels` interface exists: it is the seam the specs substitute
 * mocks through, and a function that read `config` could only ever be tested
 * against real provider strings.
 */
export function buildChatModel(
  primary: MastraModelConfig,
  fallback?: MastraModelConfig,
): MastraModelConfig | ModelWithRetries[] {
  if (!fallback) {
    return primary;
  }

  return [
    { model: primary, maxRetries: 0 },
    { model: fallback, maxRetries: 1 },
  ];
}

/**
 * The travel agent.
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
  models: TravelAgentModels,
  loadPreferences: TravelProfileLoader,
  toolHttp: ToolHttpDeps = {},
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
    model: models.chat,
    /**
     * Layer (b): the scope guardrail's cheap classifier.
     *
     * A static array rather than a function of `requestContext` — the field
     * accepts either, but there is nothing per-user about what counts as a
     * travel question, and a function would rebuild the processor and its
     * private `Agent` on every turn.
     *
     * Registering it here rather than passing it in matches how the tools are
     * built: it is not substituted by the e2e suite, which drives it through
     * `models.classifier` instead.
     */
    inputProcessors: [
      new ScopeClassifierProcessor({ model: models.classifier }),
    ],
    /**
     * `toolHttp` is empty in production: the defaults *are* the production
     * configuration, and nothing in `src/` passes anything here.
     *
     * Stage 5 built the tools with no seam at all, on the reasoning that unlike
     * the models they are never substituted by the e2e suite. Stage 7 is where
     * that stopped being true: proving that a tool's progress events reach the
     * client and stay out of the transcript (CLAUDE.md §4.5.47) needs a tool
     * that actually runs inside an HTTP request, and putting Open-Meteo on the
     * critical path of `npm run test:e2e` would make the suite non-deterministic
     * and offline-hostile — the exact reasons `__tests__/stub-fetch.ts` gives
     * for faking the network there and nowhere else.
     */
    tools: createTravelTools(toolHttp),
    memory: new Memory({
      options: {
        // How much of the conversation is replayed to the model each turn.
        lastMessages: 10,
        generateTitle: {
          model: models.title,
          instructions: TITLE_INSTRUCTIONS,
        },
      },
    }),
  });
}
