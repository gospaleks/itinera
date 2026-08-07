import { TRAVEL_AGENT_ID, createTravelAgent } from '../agents/travel.agent';

describe('travel agent', () => {
  // A plain string stands in for the model: this asserts the agent's shape,
  // and nothing here reaches a provider.
  const agent = createTravelAgent('google/gemini-2.5-flash');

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
});
