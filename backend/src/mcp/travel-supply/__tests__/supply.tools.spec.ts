import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

import type {
  SupplyContext,
  SupplyReservation,
  SupplySource,
} from '../supply-source';
import {
  StayOptionSchema,
  type ActivityOption,
  type SearchStaysInput,
  type StayOption,
} from '../supply.schemas';
import {
  CHECK_AVAILABILITY_TOOL_ID,
  CREATE_BOOKING_TOOL_ID,
  HOLD_OPTION_TOOL_ID,
  MAX_ACTIVITY_OPTIONS,
  SEARCH_ACTIVITIES_TOOL_ID,
  SEARCH_STAYS_TOOL_ID,
} from '../travel-supply.constants';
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

/** An activity fixture, for the tools stage 2 added. */
const activityOption = (
  overrides: Partial<ActivityOption> = {},
): ActivityOption => ({
  id: 'act_lisbon_00',
  name: 'Tram 28 to Graça',
  category: 'culture',
  neighbourhood: 'Alfama',
  price: 3,
  currency: 'EUR',
  durationMinutes: 45,
  timeOfDay: 'morning',
  rating: 4.4,
  indoor: false,
  highlights: ['Runs the old town'],
  lat: 38.7139,
  lon: -9.1334,
  distanceToCentreKm: 0.8,
  // Source-only, and the reason the card assertions below check for its
  // absence: it *filters* a dated search rather than appearing on a tile.
  closedWeekday: null,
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

/**
 * `search_stays`'s `toModelOutput`, narrowed the same way and for the same
 * reason.
 *
 * Worth driving directly, because it is the **only** thing the model ever reads
 * from this tool. The `execute` result is an internal shape: what reaches the
 * prompt is whatever this function renders, so a result carrying options the
 * renderer ignores is a result the agent cannot act on.
 */
const describeStays = (source: SupplySource = fakeSource()) => {
  const tool = createTravelSupplyTools(source, {
    selection: 'suspend',
    clock: CLOCK,
  })[SEARCH_STAYS_TOOL_ID];

  const render = tool?.toModelOutput;

  if (!render) {
    throw new Error(
      `${SEARCH_STAYS_TOOL_ID} was built without a toModelOutput`,
    );
  }

  return (output: unknown): string =>
    (render(output) as { value: string }).value;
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
   * **`checkAvailability` answers `null` only for an id it cannot parse.**
   *
   * For an id it *can* parse it returns the option re-quoted — including one
   * whose `availability` has become `sold_out`
   * (`simulated-supply-source.ts`, `quoteOption`). So testing `!option` alone
   * accepts a sold-out room as the traveller's confirmed choice and hands it
   * to `create_booking` in stage 4.
   *
   * The tell that this is the real contract rather than an implementation
   * detail: `check_availability`'s own spec below asserts the two are reported
   * *differently* — "the id names nothing" against "the room is gone" — which
   * only makes sense because the source distinguishes them.
   */
  it('reports a sold-out option as gone rather than as the choice', async () => {
    const result = await searchStays(
      fakeSource({
        checkAvailability: () =>
          Promise.resolve(option({ availability: 'sold_out', note: null })),
        searchStays: () => Promise.resolve([]),
      }),
      { selection: 'suspend', clock: CLOCK },
    )(QUERY, contextFor({ resumeData: { selectedOptionId: 'stay-lis-001' } }));

    expect(result).toMatchObject({ ok: false, selected: null });
    expect((result as { reason: string }).reason).toMatch(/no longer/i);
  });

  /**
   * A dead end is worse than a shorter list.
   *
   * `execute` is re-entered on resume with the **original** input and nothing
   * but `agent.resumeData` — the suspend payload is not handed back — so the
   * alternatives cannot be remembered and have to be found again. The
   * catalogue is seeded and in-process, so re-searching costs nothing.
   */
  it('offers what is left instead of a dead end', async () => {
    const result = await searchStays(
      fakeSource({
        checkAvailability: () => Promise.resolve(null),
        searchStays: () =>
          Promise.resolve([
            option(),
            option({ id: 'stay-lis-002', name: 'Pensão Rossio' }),
            option({ id: 'stay-lis-003', name: 'Baixa Rooms' }),
          ]),
      }),
      { selection: 'suspend', clock: CLOCK },
    )(QUERY, contextFor({ resumeData: { selectedOptionId: 'stay-lis-001' } }));

    // The one they picked is gone, so it is not among what is offered instead.
    expect(
      (result as { options: { id: string }[] }).options.map((card) => card.id),
    ).toEqual(['stay-lis-002', 'stay-lis-003']);
  });

  /**
   * **The options are useless unless `toModelOutput` renders them**, because
   * that function is the whole of what the model reads. The first version of
   * the failure branch returned the reason alone, so an agent told to "offer
   * the remaining ones" had none to offer.
   */
  it('tells the model what is left, not only that the choice is gone', () => {
    const rendered = describeStays()({
      ok: false,
      reason: 'That option is no longer available.',
      options: [
        {
          id: 'stay-lis-002',
          name: 'Pensão Rossio',
          kind: 'hotel',
          neighbourhood: 'Baixa',
          pricePerNight: 70,
          total: 210,
          currency: 'EUR',
          rating: 4.1,
          highlights: [],
          lat: 38.71,
          lon: -9.14,
          availability: 'available',
          note: null,
        },
      ],
      selected: null,
    });

    expect(rendered).toContain('no longer available');
    expect(rendered).toContain('stay-lis-002');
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

/**
 * The four tools stage 2 added, on the **agent** binding.
 *
 * `travel-supply.server.spec.ts` drives all five over the real protocol, which
 * is where the MCP-facing claims belong. What only this file can reach is the
 * in-process side: that the identity comes from the request context and never
 * from an input, that a failing source becomes a sentence rather than an
 * exception, and that none of these four ever pauses a run — `search_stays` is
 * the only tool in this project that suspends, and a second one acquiring the
 * behaviour by accident would hang a chat turn with nothing able to answer it.
 */
const toolNamed = (
  id: string,
  source: SupplySource,
  options: TravelSupplyToolOptions = { selection: 'suspend', clock: CLOCK },
) => {
  const tools = createTravelSupplyTools(source, options) as Record<
    string,
    { execute?: (input: never, context: never) => Promise<unknown> }
  >;
  const execute = tools[id]?.execute;

  if (!execute) {
    throw new Error(`${id} was built without an execute`);
  }

  return (input: unknown, context: unknown = contextFor()): Promise<unknown> =>
    execute(input as never, context as never);
};

const RESERVE_INPUT = {
  optionId: 'stay_lisbon_00',
  checkIn: '2026-10-10',
  nights: 3,
  guests: 2,
};

const reservation = (status: 'held' | 'confirmed'): SupplyReservation => ({
  id: 'booking-1',
  status,
  option: option(),
  tripId: null,
  checkIn: RESERVE_INPUT.checkIn,
  nights: RESERVE_INPUT.nights,
  guests: RESERVE_INPUT.guests,
  total: option().total,
  currency: option().currency,
  expiresAt: status === 'held' ? '2026-08-23T10:15:00.000Z' : null,
});

const inputFor = (id: string): Record<string, unknown> => {
  if (id === SEARCH_ACTIVITIES_TOOL_ID) {
    return { destination: 'Lisbon' };
  }

  if (id === CHECK_AVAILABILITY_TOOL_ID) {
    return {
      optionId: RESERVE_INPUT.optionId,
      checkIn: RESERVE_INPUT.checkIn,
      nights: RESERVE_INPUT.nights,
    };
  }

  return RESERVE_INPUT;
};

describe('the tools that cannot pause', () => {
  it.each([
    CHECK_AVAILABILITY_TOOL_ID,
    HOLD_OPTION_TOOL_ID,
    CREATE_BOOKING_TOOL_ID,
    SEARCH_ACTIVITIES_TOOL_ID,
  ])('%s never calls suspend, even when the run could', async (id) => {
    // The invariant that keeps a chat turn answerable. `search_stays` is the
    // only tool here that suspends; a second one picking the behaviour up would
    // pause a run with nothing on the client able to resume it — which is a
    // hang rather than a visible failure, and which no assertion on a return
    // value would catch.
    const { captured, agent } = suspending();
    const source = fakeSource({
      hold: () => Promise.resolve(reservation('held')),
      book: () => Promise.resolve(reservation('confirmed')),
    });

    await toolNamed(id, source)(inputFor(id), contextFor(agent));

    expect(captured).toEqual([]);
  });
});

describe('check_availability', () => {
  it('returns the card projection of a live option', async () => {
    const result = (await toolNamed(
      CHECK_AVAILABILITY_TOOL_ID,
      fakeSource(),
    )(inputFor(CHECK_AVAILABILITY_TOOL_ID))) as {
      ok: boolean;
      option: Record<string, unknown> | null;
    };

    expect(result.ok).toBe(true);
    // The card, not the whole option: `distanceToCentreKm` and `minimumNights`
    // are ranking inputs the traveller does not need on a tile, and everything
    // here is replayed into the model's context on every later turn.
    expect(result.option).not.toBeNull();
    expect(result.option).not.toHaveProperty('distanceToCentreKm');
  });

  it('says the id names nothing rather than that the room is gone', async () => {
    const result = (await toolNamed(
      CHECK_AVAILABILITY_TOOL_ID,
      fakeSource({ checkAvailability: () => Promise.resolve(null) }),
    )({
      optionId: 'stay_atlantis_99',
      checkIn: RESERVE_INPUT.checkIn,
      nights: 1,
    })) as { ok: boolean; reason: string | null };

    // `null` and a sold-out option are different answers. Collapsing them would
    // have the agent telling somebody their room is sold out because a digit
    // was wrong — a confident wrong cause, repeated to the traveller verbatim.
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/not one from a search/i);
  });

  it('reports a failing source instead of throwing', async () => {
    const result = (await toolNamed(
      CHECK_AVAILABILITY_TOOL_ID,
      fakeSource({
        checkAvailability: () => Promise.reject(new Error('upstream is down')),
      }),
    )(inputFor(CHECK_AVAILABILITY_TOOL_ID))) as {
      ok: boolean;
      option: unknown;
    };

    expect(result.ok).toBe(false);
    expect(result.option).toBeNull();
  });
});

describe('hold_option and create_booking', () => {
  it('takes the caller from the request context and never from an input', async () => {
    // Hard rule 4, at the one place it could be broken. The id is not in the
    // input schema at all — `strictObject` makes it unexpressible — so the only
    // way it can arrive is the reserved key a verified JWT wrote, which is what
    // `callerFrom` reads.
    const callers: (string | undefined)[] = [];
    const source = fakeSource({
      book: (userId) => {
        callers.push(userId);
        return Promise.resolve(reservation('confirmed'));
      },
    });

    await toolNamed(CREATE_BOOKING_TOOL_ID, source)(RESERVE_INPUT, {
      requestContext: { get: () => 'user-from-jwt' },
    });

    expect(callers).toEqual(['user-from-jwt']);
  });

  it('projects a reservation to the booking document', async () => {
    const result = (await toolNamed(
      HOLD_OPTION_TOOL_ID,
      fakeSource({ hold: () => Promise.resolve(reservation('held')) }),
    )(RESERVE_INPUT)) as {
      ok: boolean;
      booking: Record<string, unknown> | null;
    };

    expect(result.ok).toBe(true);
    expect(result.booking).toMatchObject({
      id: 'booking-1',
      status: 'held',
      expiresAt: '2026-08-23T10:15:00.000Z',
    });
    // The option travels as a card, so the snapshot a booking carries is the
    // shape a card renders — which is also what stage 4 stores in
    // `option_snapshot`.
    expect(result.booking?.option).not.toHaveProperty('minimumNights');
  });

  it('says nothing was reserved when the source declines', async () => {
    const result = (await toolNamed(
      CREATE_BOOKING_TOOL_ID,
      fakeSource({ book: () => Promise.resolve(null) }),
    )(RESERVE_INPUT)) as {
      ok: boolean;
      reason: string | null;
      booking: null;
    };

    expect(result.ok).toBe(false);
    expect(result.booking).toBeNull();
    // The reason must not guess a cause the tool cannot know — the source
    // collapses "no store", "unknown id" and "not available" into one `null`.
    expect(result.reason).toMatch(/nothing was reserved/i);
  });

  it('reports a throwing source instead of letting it escape', async () => {
    // The never-throw invariant on the write path. A tool runs inside a reply
    // that has already begun streaming, where an exception truncates the answer
    // and can never become an error envelope.
    const result = (await toolNamed(
      CREATE_BOOKING_TOOL_ID,
      fakeSource({ book: () => Promise.reject(new Error('store is down')) }),
    )(RESERVE_INPUT)) as { ok: boolean; booking: null };

    expect(result.ok).toBe(false);
    expect(result.booking).toBeNull();
  });
});

/**
 * The trip link, which exists on **one binding only**.
 *
 * This is the third application of the ADR-0003 pattern — one tool definition,
 * parameterised by what the transport can honour. `search_stays` already
 * suspends in-process and returns over MCP for the same reason. Here the
 * asymmetry is in the *input schema*: a remote client has no caller, therefore
 * no trips, therefore no honest way to answer "is this trip yours?", so it is
 * not offered the question at all.
 *
 * The alternative — one schema carrying `tripId` everywhere, ignored where it
 * cannot be checked — is the failure `ReserveOptionInputSchema`'s own note
 * argues against: an input the server accepts and ignores reads as a working
 * feature.
 */
describe('the trip link on create_booking', () => {
  const schemaOf = (options: TravelSupplyToolOptions) => {
    const tool = createTravelSupplyTools(fakeSource(), options)[
      CREATE_BOOKING_TOOL_ID
    ];

    return tool?.inputSchema as z.ZodObject<z.ZodRawShape> | undefined;
  };

  const verifier = (owned: string[]) => ({
    verify: (_userId: string, tripId: string) =>
      Promise.resolve(owned.includes(tripId)),
  });

  it('is absent from the schema on the binding that cannot check it', () => {
    const shape = schemaOf({ selection: 'return', clock: CLOCK })?.shape;

    expect(shape).toBeDefined();
    expect(Object.keys(shape ?? {})).not.toContain('tripId');
  });

  it('is in the schema on the binding that can', () => {
    const shape = schemaOf({
      selection: 'suspend',
      clock: CLOCK,
      tripLink: verifier([]),
    })?.shape;

    expect(Object.keys(shape ?? {})).toContain('tripId');
  });

  /**
   * `userId` stays unexpressible on both schemas. Widening one of them is
   * exactly the moment hard rule 4 could be lost by accident, so it is asserted
   * on the widened one rather than assumed to have been inherited.
   */
  it('does not widen the schema into accepting a user id', () => {
    const schema = schemaOf({
      selection: 'suspend',
      clock: CLOCK,
      tripLink: verifier(['trip-1']),
    });

    expect(
      schema?.safeParse({ ...RESERVE_INPUT, tripId: 'trip-1' }).success,
    ).toBe(true);
    expect(
      schema?.safeParse({ ...RESERVE_INPUT, userId: 'somebody-else' }).success,
    ).toBe(false);
  });

  it('passes a verified trip through to the source', async () => {
    let seen: unknown;

    await toolNamed(
      CREATE_BOOKING_TOOL_ID,
      fakeSource({
        book: (_userId, _context, request) => {
          seen = request;
          return Promise.resolve(reservation('confirmed'));
        },
      }),
      { selection: 'suspend', clock: CLOCK, tripLink: verifier(['trip-1']) },
    )(
      { ...RESERVE_INPUT, tripId: 'trip-1' },
      { requestContext: { get: () => 'user-from-jwt' } },
    );

    expect(seen).toMatchObject({ tripId: 'trip-1' });
  });

  /**
   * **The reason this check lives in the tool at all**, rather than being left
   * to the store's `null`. A store that refused the write would collapse this
   * into `NOT_RESERVED` — "that option is not available for those dates" — and
   * the agent would tell the traveller their room was gone when in fact their
   * trip id was wrong. Nothing is reserved either way; the difference is whether
   * the sentence the agent repeats is true.
   */
  it('names the trip as the problem, and never reaches the source', async () => {
    let booked = false;

    const result = (await toolNamed(
      CREATE_BOOKING_TOOL_ID,
      fakeSource({
        book: () => {
          booked = true;
          return Promise.resolve(reservation('confirmed'));
        },
      }),
      { selection: 'suspend', clock: CLOCK, tripLink: verifier(['trip-1']) },
    )(
      { ...RESERVE_INPUT, tripId: 'someone-elses-trip' },
      { requestContext: { get: () => 'user-from-jwt' } },
    )) as { ok: boolean; reason: string | null };

    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/trip id/i);
    // Nothing was attempted, so there is no row to undo and no hold to release.
    expect(booked).toBe(false);
  });

  it('treats a throwing verifier as a refusal rather than letting it escape', async () => {
    const result = (await toolNamed(CREATE_BOOKING_TOOL_ID, fakeSource(), {
      selection: 'suspend',
      clock: CLOCK,
      tripLink: {
        verify: () => Promise.reject(new Error('trips service is down')),
      },
    })(
      { ...RESERVE_INPUT, tripId: 'trip-1' },
      { requestContext: { get: () => 'user-from-jwt' } },
    )) as { ok: boolean };

    expect(result.ok).toBe(false);
  });
});

describe('search_activities', () => {
  it('caps the shortlist and sends card projections', async () => {
    const many = Array.from({ length: MAX_ACTIVITY_OPTIONS + 3 }, () =>
      activityOption(),
    );

    const result = (await toolNamed(
      SEARCH_ACTIVITIES_TOOL_ID,
      fakeSource({ searchActivities: () => Promise.resolve(many) }),
    )({ destination: 'Lisbon' })) as {
      ok: boolean;
      options: Record<string, unknown>[];
    };

    expect(result.options).toHaveLength(MAX_ACTIVITY_OPTIONS);
    // `closedWeekday` filters a dated search and never appears on a card.
    expect(result.options[0]).not.toHaveProperty('closedWeekday');
  });

  it('answers an empty result with a reason rather than an empty success', async () => {
    const result = (await toolNamed(
      SEARCH_ACTIVITIES_TOOL_ID,
      fakeSource({ searchActivities: () => Promise.resolve([]) }),
    )({ destination: 'Atlantis' })) as { ok: boolean; reason: string | null };

    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/nothing was found/i);
  });
});
