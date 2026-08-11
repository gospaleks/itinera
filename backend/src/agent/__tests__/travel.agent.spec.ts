import {
  MASTRA_RESOURCE_ID_KEY,
  RequestContext,
} from '@mastra/core/request-context';

import { emptyPreferences, type TravelPreferences } from '../../modules/users';
import { TRAVEL_AGENT_ID, createTravelAgent } from '../agents/travel.agent';
import { SCOPE_CLASSIFIER_ID } from '../guardrails';
import { createAgentRequestContext } from '../request-context';
import {
  CONVERT_CURRENCY_TOOL_ID,
  GET_WEATHER_FORECAST_TOOL_ID,
  createTravelTools,
} from '../tools';

/** Counts its calls, so a spec can assert how many reads one resolution costs. */
const loaderFor = (preferences: TravelPreferences) => {
  const calls: string[] = [];

  return {
    calls,
    load: (userId: string) => {
      calls.push(userId);
      return Promise.resolve(preferences);
    },
  };
};

/**
 * Plain strings stand in for the models: this file asserts the agent's shape,
 * and nothing in it reaches a provider — not even the classifier, whose
 * `processInput` is never invoked because no turn is ever run.
 */
const MODELS = {
  chat: 'google/gemini-2.5-flash',
  title: 'google/gemini-2.5-flash-lite',
  classifier: 'google/gemini-2.5-flash-lite',
};

describe('travel agent', () => {
  const agent = createTravelAgent(MODELS, () =>
    Promise.resolve(emptyPreferences()),
  );

  it('is registered under the id the chat service resolves', () => {
    expect(agent.id).toBe(TRAVEL_AGENT_ID);
    expect(TRAVEL_AGENT_ID).toBe('travel');
  });

  it('has memory, so a conversation survives between turns', async () => {
    // The regression this guards is silent: without memory the endpoint still
    // answers, still persists nothing, and every turn starts from scratch.
    expect(agent.hasOwnMemory()).toBe(true);
    await expect(agent.getMemory()).resolves.toBeDefined();
  });

  it('replays a bounded window of the conversation', async () => {
    const memory = await agent.getMemory();

    expect(memory?.getMergedThreadConfig().lastMessages).toBe(10);
  });

  it('carries both native tools, keyed by their own ids', async () => {
    const tools = await agent.listTools();

    // Keyed by id rather than by variable name, and that is the assertion.
    // Mastra derives the `toolName` that appears in the stream and the
    // transcript from the *record key*, so a key of `weatherTool` would put one
    // name on the wire while the tool's id said another, and every client and
    // trace would have to know both.
    expect(Object.keys(tools).sort()).toEqual([
      CONVERT_CURRENCY_TOOL_ID,
      GET_WEATHER_FORECAST_TOOL_ID,
    ]);
  });

  it('describes each tool, since the description is what the model chooses on', () => {
    const tools = createTravelTools();

    for (const tool of Object.values(tools)) {
      expect(tool.description.length).toBeGreaterThan(40);
    }
  });

  it('names its tools in the prompt', async () => {
    // The schemas say what a tool takes; only the prompt says when not to reach
    // for one. Mastra's own guidance is to name them in the instructions.
    const instructions = await agent.getInstructions({
      requestContext: new RequestContext(),
    });

    expect(instructions).toContain(GET_WEATHER_FORECAST_TOOL_ID);
    expect(instructions).toContain(CONVERT_CURRENCY_TOOL_ID);
  });

  it('names threads with the lite model, from the top-level option', async () => {
    const memory = await agent.getMemory();
    const { generateTitle, threads } = memory!.getMergedThreadConfig();

    // Two regressions in one assertion. The first is silent: `generateTitle`
    // left at its default of `false` means every thread stays untitled and the
    // sidebar shows a list of blanks. The second is not silent but is easy to
    // reintroduce from any older example — the nested `threads.generateTitle`
    // form still type-checks and throws at runtime, so it must stay absent.
    expect(threads?.generateTitle).toBeUndefined();
    expect(generateTitle).toMatchObject({
      model: 'google/gemini-2.5-flash-lite',
    });
  });

  it('runs the scope classifier before the model, and nothing else', async () => {
    // The registration is the whole of layer (b) being switched on. Getting it
    // wrong fails open in the most expensive possible way: every out-of-scope
    // message would reach the main model and be answered, and the only symptom
    // would be a bill.
    //
    // `listConfiguredInputProcessors` rather than `listInputProcessors`: the
    // latter also returns the ones Memory installs for itself, which are
    // Mastra's business and would make this assertion a list of names that
    // changes on upgrade.
    const processors = await agent.listConfiguredInputProcessors();

    expect(processors.map((processor) => processor.id)).toEqual([
      SCOPE_CLASSIFIER_ID,
    ]);
  });

  describe('the system prompt', () => {
    // Not annotated `string`: `getInstructions` is typed `SystemMessage`, a
    // union that includes `string[]`. Every assertion below is a `toContain`,
    // which is happy either way.
    let prompt: unknown;

    beforeAll(async () => {
      prompt = await agent.getInstructions({
        requestContext: new RequestContext(),
      });
    });

    it('enumerates what the agent can actually do', () => {
      // Layer (a). The classifier lets `ambiguous` through by design, so the
      // prompt is what handles a borderline turn — and it is also the only
      // answer to "what can you do?", which the classifier is told to pass.
      expect(prompt).toContain('itineraries');
      expect(prompt).toContain('What you do');
      expect(prompt).toContain('What you are not');
    });

    it('claims no capability the agent does not have', () => {
      // The DoD's "without inventing features", as an assertion rather than a
      // reading. Saved trips are the live risk: they are phase 3, they are the
      // obvious next thing to promise, and a prompt that offers them produces
      // an agent that cheerfully remembers plans it drops on the floor.
      expect(prompt).toContain('Never claim to have booked anything');
      expect(prompt).toContain('to have saved or remembered a trip for later');
      expect(prompt).toContain('cannot browse the web');
      expect(prompt).not.toMatch(/\bbook (a |the )?(flight|hotel)/i);
    });
  });

  describe('instructions', () => {
    const user = {
      id: '0199f2f0-0000-7000-8000-000000000001',
      email: 'traveller@example.test',
    };

    it('carries the profile of the caller the context names', async () => {
      const loader = loaderFor({
        ...emptyPreferences(),
        homeCity: 'Niš',
        budgetTier: 'budget',
        interests: ['food', 'history'],
      });
      const personalised = createTravelAgent(MODELS, loader.load);

      const instructions = await personalised.getInstructions({
        requestContext: createAgentRequestContext(user),
      });

      expect(instructions).toContain('Niš');
      expect(instructions).toContain('budget-conscious');
      expect(instructions).toContain('food, history');
      // Keyed by the reserved resource id and by nothing else, which is what
      // makes "the profile is the caller's" structural rather than careful.
      expect(loader.calls).toEqual([user.id]);
    });

    it('resolves once per request, so a turn costs one profile read', async () => {
      const loader = loaderFor(emptyPreferences());
      const personalised = createTravelAgent(MODELS, loader.load);

      await personalised.getInstructions({
        requestContext: createAgentRequestContext(user),
      });

      expect(loader.calls).toHaveLength(1);
    });

    it('falls back to the base prompt when no user is named', async () => {
      const loader = loaderFor(emptyPreferences());
      const personalised = createTravelAgent(MODELS, loader.load);

      // A context built anywhere other than `createAgentRequestContext` names
      // nobody. The agent must then plan without a profile rather than guess at
      // one — reading a profile for an unidentified caller is the failure this
      // guards, and it would be invisible in a reply.
      const instructions = await personalised.getInstructions({
        requestContext: new RequestContext(),
      });

      expect(instructions).toContain('You are Itinera');
      expect(instructions).not.toContain('Traveller profile');
      expect(loader.calls).toHaveLength(0);
    });

    it('adds nothing for a user who has set no preferences', async () => {
      const { load } = loaderFor(emptyPreferences());
      const personalised = createTravelAgent(MODELS, load);

      const context = new RequestContext();
      context.set(MASTRA_RESOURCE_ID_KEY, user.id);

      // Every account starts here, so this is the common case rather than the
      // edge one: an empty profile must cost no tokens and must not prime the
      // model to ask about preferences it has not been given.
      expect(
        await personalised.getInstructions({ requestContext: context }),
      ).not.toContain('Traveller profile');
    });
  });
});
