import { TRAVEL_AGENT_ID, createTravelAgent } from '../agents/travel.agent';

describe('travel agent', () => {
  // Plain strings stand in for the models: this asserts the agent's shape, and
  // nothing here reaches a provider.
  const agent = createTravelAgent(
    'google/gemini-2.5-flash',
    'google/gemini-2.5-flash-lite',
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
});
