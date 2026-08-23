import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

import type {
  SupplyContext,
  SupplyReservation,
  SupplySource,
} from '../supply-source';
import {
  StayOptionSchema,
  type SearchStaysInput,
  type StayOption,
} from '../supply.schemas';
import { SEARCH_STAYS_TOOL_ID } from '../travel-supply.constants';
import {
  createTravelSupplyTools,
  type TravelSupplyToolOptions,
} from '../travel-supply.tools';

/**
 * `search_stays`, driven directly rather than through an agent.
 *
 * The same shape as `trip.tools.spec.ts`: the source is a plain object, because
 * a `SupplySource` is six methods and a spec can write one. **No `jest.mock`
 * anywhere in this repository** and none here.
 *
 * What is worth proving at this level, as opposed to in the e2e:
 *
 * - the `selection` switch actually switches — the same definition returns on
 *   one binding and suspends on the other, which is plan 05 decision 4.4;
 * - the suspend path returns **`undefined`**, which is what keeps Mastra's
 *   output-validation bypass applicable (`tool-qGw4ZhYO.js:671-679`);
 * - the tool never throws, on every failure a source can produce;
 * - the card projection drops the source-only fields, so the suspend payload
 *   stays the size it was designed to be.
 */

const CLOCK = () => new Date('2026-08-23T10:00:00.000Z');

const option = (overrides: Partial<StayOption> = {}): StayOption =>
  StayOptionSchema.parse({
    id: 'stay-lis-001',
    name: 'Casa do Castelo',
    kind: 'apartment',
    neighbourhood: 'Alfama',
    pricePerNight: 88,
    total: 264,
    currency: 'EUR',
    rating: 4.6,
    highlights: ['Castle view', 'Two bedrooms'],
    lat: 38.7139,
    lon: -9.1334,
    availability: 'available',
    note: null,
    distanceToCentreKm: 1.2,
    minimumNights: 2,
    // Source-only, added in stage 1: the free-text `destination` a model sends
    // is resolved by the source, and these two are how the resolved place
    // travels back. Dropped by `toStayCard`, so nothing here changes what the
    // card assertions below expect.
    destinationId: 'lisbon',
    destinationName: 'Lisbon',
    ...overrides,
  });

const QUERY = {
  destination: 'Lisbon',
  checkIn: '2026-10-10',
  nights: 3,
  guests: 2,
};

/** A source whose every method is a spy, so a spec can assert what was asked. */
function fakeSource(overrides: Partial<SupplySource> = {}): SupplySource {
  return {
    listDestinations: () => Promise.resolve([]),
    searchStays: () => Promise.resolve([option()]),
    searchActivities: () => Promise.resolve([]),
    checkAvailability: () => Promise.resolve(option()),
    hold: () => Promise.resolve(null as SupplyReservation | null),
    book: () => Promise.resolve(null as SupplyReservation | null),
    ...overrides,
  };
}

/**
 * The execution context Mastra hands a tool, with only the parts this one
 * reads.
 *
 * Deliberately built as the **nested** shape (`agent.suspend`,
 * `agent.resumeData`) rather than the flat one the runtime constructs before
 * the `Tool` wrapper normalises it — because these specs call `execute`
 * directly and skip that wrapper, and the nested form is what the typed public
 * surface promises.
 */
const contextFor = (agent?: {
  suspend?: (payload: unknown) => Promise<void>;
  resumeData?: unknown;
}) => ({ agent }) as never;

const suspending = () => {
  const captured: unknown[] = [];

  return {
    captured,
    agent: {
      suspend: (payload: unknown) => {
        captured.push(payload);
        return Promise.resolve();
      },
    },
  };
};

/**
 * `search_stays`, with its `execute` narrowed once.
 *
 * `Tool.execute` is optional — the type allows a definition that is executed
 * elsewhere — so every call site would otherwise be a "possibly undefined"
 * error. Narrowed here rather than asserted away at each call with `!`, which
 * also makes the throw a guard on the guard: a factory that stopped returning
 * the tool would fail loudly instead of making every spec below vacuous.
 */
const searchStays = (
  source: SupplySource,
  options: TravelSupplyToolOptions = { selection: 'suspend', clock: CLOCK },
) => {
  const tool = createTravelSupplyTools(source, options)[SEARCH_STAYS_TOOL_ID];
  const execute = tool?.execute;

  if (!execute) {
    throw new Error(`${SEARCH_STAYS_TOOL_ID} was built without an execute`);
  }

  return (input: SearchStaysInput, context: unknown): Promise<unknown> =>
    execute(input, context as never);
};

describe('search_stays, on the agent binding', () => {
  it('suspends with the options rather than returning them', async () => {
    const { agent, captured } = suspending();

    const result = await searchStays(fakeSource())(QUERY, contextFor(agent));

    // Two assertions, and the second is the load-bearing one. Mastra skips
    // output validation for a suspending tool **only** while it returns
    // `undefined`, so a future edit that returns a status object here would
    // pass this file's other specs and fail the moment an `outputSchema` is
    // added — which is the kind of coupling worth naming in a test.
    expect(captured).toHaveLength(1);
    expect(result).toBeUndefined();
  });

  it('sends the card projection, not the whole option', async () => {
    const { agent, captured } = suspending();

    await searchStays(fakeSource())(QUERY, contextFor(agent));

    const payload = captured[0] as { options: Record<string, unknown>[] };

    // The suspend payload is persisted into the run snapshot and replayed on
    // every later turn, so the two source-only fields staying out of it is not
    // tidiness — it is the reason `toStayCard` is written field-by-field.
    expect(payload.options[0]).not.toHaveProperty('distanceToCentreKm');
    expect(payload.options[0]).not.toHaveProperty('minimumNights');
    expect(payload.options[0]).toMatchObject({ id: 'stay-lis-001' });
  });

  it('captions the payload with what was searched for', async () => {
    const { agent, captured } = suspending();

    await searchStays(fakeSource())(QUERY, contextFor(agent));

    // A reloaded page reads this out of the snapshot to caption the cards; a
    // client that had to reconstruct it from the transcript would be parsing
    // prose.
    expect(captured[0]).toMatchObject({
      kind: 'stay',
      query: QUERY,
    });
  });

  it('returns the options when the run cannot pause', async () => {
    // No `suspend` in the context: a tool executed outside an agent run. Mastra's
    // own `askUserTool` degrades the same way, and for the same reason — an
    // unanswerable pause is worse than a list.
    const result = await searchStays(fakeSource())(QUERY, contextFor());

    expect(result).toMatchObject({ ok: true, selected: null });
    expect((result as { options: unknown[] }).options).toHaveLength(1);
  });

  it('caps the options at four', async () => {
    const many = Array.from({ length: 9 }, (_, index) =>
      option({ id: `stay-${index}` }),
    );

    const { agent, captured } = suspending();

    await searchStays(fakeSource({ searchStays: () => Promise.resolve(many) }))(
      QUERY,
      contextFor(agent),
    );

    expect((captured[0] as { options: unknown[] }).options).toHaveLength(4);
  });

  it('does not suspend when nothing was found', async () => {
    const { agent, captured } = suspending();

    const result = await searchStays(
      fakeSource({ searchStays: () => Promise.resolve([]) }),
      { selection: 'suspend', clock: CLOCK },
    )(QUERY, contextFor(agent));

    // Pausing to offer a choice between nothing would hang the turn on a
    // question with no answers.
    expect(captured).toHaveLength(0);
    expect(result).toMatchObject({ ok: false });
  });

  it('reports a failing source instead of throwing', async () => {
    const result = await searchStays(
      fakeSource({ searchStays: () => Promise.reject(new Error('upstream')) }),
      { selection: 'suspend', clock: CLOCK },
    )(QUERY, contextFor(suspending().agent));

    // The invariant every tool in this project holds: a throw inside a reply
    // that has already begun streaming truncates it and can never become an
    // error envelope (CLAUDE.md §4.5.17, §4.5.39).
    expect(result).toMatchObject({ ok: false });
    expect((result as { reason: string }).reason).toMatch(/could not be/i);
  });

  it('passes the injected clock to the source, never a live one', async () => {
    let seen: SupplyContext | undefined;

    await searchStays(
      fakeSource({
        searchStays: (context) => {
          seen = context;
          return Promise.resolve([option()]);
        },
      }),
      { selection: 'suspend', clock: CLOCK },
    )(QUERY, contextFor(suspending().agent));

    // A catalogue whose specs depend on today's date is not deterministic, and
    // a demo that cannot be frozen cannot be rehearsed.
    expect(seen?.now).toEqual(new Date('2026-08-23T10:00:00.000Z'));
  });
});

describe('search_stays, on the MCP binding', () => {
  it('returns the options and never suspends, even when it could', async () => {
    const { agent, captured } = suspending();

    const result = await searchStays(fakeSource(), {
      selection: 'return',
      clock: CLOCK,
    })(QUERY, contextFor(agent));

    // `suspend` is available here and is deliberately not used. Over MCP
    // `tools/call` is one request and one response, so there is no channel on
    // which a suspension could reach a remote client — the same structural
    // absence `requireApproval` has on that path (ADR-0003 finding 2).
    expect(captured).toHaveLength(0);
    expect(result).toMatchObject({ ok: true });
  });
});

describe('search_stays, resumed with a choice', () => {
  it('re-checks the option rather than trusting the payload', async () => {
    let asked: unknown;

    const result = await searchStays(
      fakeSource({
        checkAvailability: (_context, query) => {
          asked = query;
          return Promise.resolve(option());
        },
      }),
      { selection: 'suspend', clock: CLOCK },
    )(QUERY, contextFor({ resumeData: { selectedOptionId: 'stay-lis-001' } }));

    // A traveller may have taken a minute to decide, and the point of a
    // simulation with real price dynamics is that an answer can go stale.
    expect(asked).toEqual({
      optionId: 'stay-lis-001',
      checkIn: QUERY.checkIn,
      nights: QUERY.nights,
    });
    expect(result).toMatchObject({
      ok: true,
      selected: { id: 'stay-lis-001' },
    });
  });

  it('reports a vanished option instead of substituting one', async () => {
    const result = await searchStays(
      fakeSource({ checkAvailability: () => Promise.resolve(null) }),
      { selection: 'suspend', clock: CLOCK },
    )(QUERY, contextFor({ resumeData: { selectedOptionId: 'gone' } }));

    expect(result).toMatchObject({ ok: false, selected: null });
    expect((result as { reason: string }).reason).toMatch(/no longer/i);
  });

  /**
   * **Mastra rejects a malformed answer before `execute` runs, and this spec
   * was written expecting the opposite.**
   *
   * The first draft asserted that unreadable `resumeData` falls through to a
   * fresh search — reasonable, since `execute` distinguishes its two halves by
   * `safeParse`. It does not get the chance: the `Tool` wrapper validates
   * `resumeData` against `resumeSchema` (`tool-qGw4ZhYO.js:667-670`) and
   * returns an error object without calling the body, exactly as it already
   * does for `inputSchema`.
   *
   * That is the better behaviour and it is worth pinning, because it is what
   * lets stage 3's resume route treat "an option id that was never offered" as
   * a validation failure rather than something the tool has to police.
   */
  it('is rejected by the framework before execute sees it', async () => {
    const { agent, captured } = suspending();

    const result = await searchStays(fakeSource())(
      QUERY,
      contextFor({ ...agent, resumeData: { chosen: 'stay-lis-001' } }),
    );

    // No search, no suspend — the body never ran.
    expect(captured).toHaveLength(0);
    expect(result).toMatchObject({ error: true });
  });
});

/**
 * Mastra issue #10439, on the installed bundle.
 *
 * **The claim being tested is not "does suspend work" but "may a suspending
 * tool declare an `outputSchema`".** Plan 05 §5 assumed it may not, on an issue
 * report; the bundle says it may, *conditionally*:
 *
 * ```js
 * const skiptOutputValidation = !!(typeof output === "undefined" && suspendData);
 * const outputValidation = validateToolOutput(this.outputSchema, output, this.id, skiptOutputValidation);
 * ```
 * (`@mastra/core/dist/tool-qGw4ZhYO.js:671-679`, and `validateToolOutput` at
 * `:313-314` short-circuits on the flag.)
 *
 * So the condition is that the tool returns `undefined` after suspending. Both
 * arms are run, because a bypass asserted only on its happy path is a bypass
 * nobody has measured — `03-backend-conventions.md` §10.2, applied the other
 * way round.
 *
 * **No agent is needed, and that surprised the first draft**, which built one
 * and reached for `agent.executeTool` — not a method on `Agent` in 1.57.0. It
 * is unnecessary anyway: the bypass lives in the `Tool` constructor's wrapper,
 * which captures `suspendData` by wrapping the caller's `suspend`
 * (`tool-qGw4ZhYO.js:603-606`) and then validates. `tool.execute` **is** that
 * wrapper, so calling it directly exercises the whole mechanism with no model,
 * no storage and no run.
 */
describe('a suspending tool that declares an outputSchema', () => {
  const probeTool = (returns: 'undefined' | 'a partial object') =>
    createTool({
      id: 'suspend_probe',
      description: 'Pauses once, then answers.',
      inputSchema: z.object({ question: z.string() }),
      outputSchema: z.object({ answer: z.string() }),
      suspendSchema: z.object({ ask: z.string() }),
      resumeSchema: z.object({ reply: z.string() }),
      execute: async (input, context) => {
        const reply = context?.agent?.resumeData?.reply;

        if (reply !== undefined) {
          return { answer: reply };
        }

        await context?.agent?.suspend?.({ ask: input.question });

        return returns === 'undefined'
          ? undefined
          : // Deliberately wrong: a partial object on the suspend path.
            ({ pending: true } as never);
      },
    });

  const suspendingContext = () =>
    ({ agent: { suspend: () => Promise.resolve() } }) as never;

  /** Narrowed once, for the reason on `searchStays` above. */
  const runProbe = (
    returns: 'undefined' | 'a partial object',
    context: unknown,
  ): Promise<unknown> => {
    const execute = probeTool(returns).execute;

    if (!execute) {
      throw new Error('the probe tool was built without an execute');
    }

    return execute({ question: 'Which city?' }, context as never);
  };

  it('is accepted when the tool returns undefined after suspending', async () => {
    const result = await runProbe('undefined', suspendingContext());

    // No validation error: the bypass applied. What comes back is whatever the
    // tool returned, which on this path is nothing.
    expect(result).toBeUndefined();
  });

  it('is rejected when the tool returns a value after suspending', async () => {
    const result = await runProbe('a partial object', suspendingContext());

    // The negative control, and the half that decides the design: if this ever
    // starts passing, the bypass has been widened upstream and `search_stays`
    // may safely declare an `outputSchema`.
    expect(result).toMatchObject({ error: true });
  });

  it('validates the output normally when the tool did not suspend', async () => {
    // The third arm, and the one that proves the bypass is *conditional* rather
    // than a suspending tool being exempt from validation altogether.
    const result = await runProbe('undefined', {
      agent: { resumeData: { reply: 'Lisbon' } },
    });

    expect(result).toEqual({ answer: 'Lisbon' });
  });
});
