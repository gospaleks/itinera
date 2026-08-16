import {
  MASTRA_RESOURCE_ID_KEY,
  RequestContext,
} from '@mastra/core/request-context';

import type { CreateTripRequest } from '../../../modules/trips/dto/create-trip.dto';
import {
  ItineraryInputSchema,
  ItinerarySchema,
} from '../../../modules/trips/dto/itinerary.schema';
import type {
  TripResponse,
  TripSummary,
} from '../../../modules/trips/dto/trip.dto';
import {
  LIST_PAST_TRIPS_TOOL_ID,
  SAVE_TRIP_TOOL_ID,
  tripResourceUri,
} from '../travel-profile.constants';
import { DEMO_TRIPS, createDemoTripSource } from '../travel-profile.demo';
import { createTravelTripTools } from '../trip.tools';
import type { TravelTripSource } from '../travel-profile.types';

/**
 * The trip tools, driven directly rather than through a server or an agent.
 *
 * The same two things `profile.tools.spec.ts` defends, on the pair of tools
 * where they matter more: identity comes from `requestContext` and from nowhere
 * else (hard rule 4), and neither tool ever throws — they run inside a reply
 * that has already begun streaming, where an exception truncates the answer and
 * can never become the error envelope (CLAUDE.md §4.5.17, §4.5.39).
 *
 * **Faked:** the data source, which is the seam the whole design turns on. No
 * `jest.mock` anywhere — a source is a three-method object, so a spec writes one.
 */

/** The execution context Mastra hands a tool, with only the parts these read. */
const contextFor = (userId?: string) => {
  const requestContext = new RequestContext();

  if (userId) {
    requestContext.set(MASTRA_RESOURCE_ID_KEY, userId);
  }

  return { requestContext } as never;
};

const USER = '0199f2f0-0000-7000-8000-000000000001';

const SUMMARY: TripSummary = {
  id: '0198f2c1-4a10-7b3e-9c22-6f1d4a8e0001',
  title: 'Rim, produženi vikend',
  status: 'completed',
  destination: 'Rome',
  startDate: '2026-04-10',
  endDate: '2026-04-12',
  dayCount: 2,
  createdAt: '2026-04-02T09:15:00.000Z',
  updatedAt: '2026-04-02T09:15:00.000Z',
};

/**
 * What a model may propose, which is the *input* shape rather than the stored
 * one.
 *
 * Built with `ItineraryInputSchema`, and it has to be: `schemaVersion` is the
 * server's field and `CreateTripRequestSchema` is strict, so a proposal
 * carrying one is rejected before `execute` runs. Parsing this fixture with the
 * stored schema is how the difference first showed up here.
 */
const PROPOSAL: CreateTripRequest = {
  title: 'Rim, produženi vikend',
  itinerary: ItineraryInputSchema.parse({
    destination: 'Rome',
    days: [{ day: 1, items: [{ title: 'Pantheon' }] }],
  }),
};

/** Records what it was asked, so a spec can assert *which* user was served. */
function recordingSource(): {
  source: TravelTripSource;
  lists: (string | undefined)[];
  reads: { userId: string | undefined; tripId: string }[];
  saves: { userId: string | undefined; input: CreateTripRequest }[];
} {
  const lists: (string | undefined)[] = [];
  const reads: { userId: string | undefined; tripId: string }[] = [];
  const saves: { userId: string | undefined; input: CreateTripRequest }[] = [];

  const saved = (input: CreateTripRequest): TripResponse => ({
    id: SUMMARY.id,
    title: input.title,
    status: 'draft',
    // Parsed, not echoed: a response carries `schemaVersion` and an input does
    // not, which is exactly the step `toTripResponse` performs in the real
    // sources.
    itinerary: ItinerarySchema.parse(input.itinerary),
    createdAt: SUMMARY.createdAt,
    updatedAt: SUMMARY.updatedAt,
  });

  return {
    lists,
    reads,
    saves,
    source: {
      list: (userId) => {
        lists.push(userId);
        return Promise.resolve(userId ? [SUMMARY] : null);
      },
      read: (userId, tripId) => {
        reads.push({ userId, tripId });
        return Promise.resolve(null);
      },
      save: (userId, input) => {
        saves.push({ userId, input });
        return Promise.resolve(userId ? saved(input) : null);
      },
    },
  };
}

/** A source whose every method rejects, for the never-throw assertions. */
const brokenSource: TravelTripSource = {
  list: () => Promise.reject(new Error('the database is on fire')),
  read: () => Promise.reject(new Error('the database is still on fire')),
  save: () => Promise.reject(new Error('the database remains on fire')),
};

type ListResult = {
  ok: boolean;
  reason: string | null;
  trips: { id: string; uri: string }[];
};

type SaveResult = {
  ok: boolean;
  reason: string | null;
  id: string | null;
  title: string | null;
  uri: string | null;
  dayCount: number | null;
};

const runList = (source: TravelTripSource, userId?: string) => {
  const tool = createTravelTripTools(source)[LIST_PAST_TRIPS_TOOL_ID];

  return tool.execute!({}, contextFor(userId)) as Promise<ListResult>;
};

const runSave = (
  source: TravelTripSource,
  input: CreateTripRequest,
  userId?: string,
) => {
  const tool = createTravelTripTools(source)[SAVE_TRIP_TOOL_ID];

  return tool.execute!(input, contextFor(userId)) as Promise<SaveResult>;
};

describe('createTravelTripTools', () => {
  it('registers both tools under their ids, which are their wire names', () => {
    // Mastra derives the wire `toolName` from the *record key*, not from
    // `tool.id` (CLAUDE.md §4.5.40), so a key that differed from the id would
    // put one name in the stream and another in every trace.
    const tools = createTravelTripTools(createDemoTripSource());

    expect(Object.keys(tools).sort()).toEqual(
      [LIST_PAST_TRIPS_TOOL_ID, SAVE_TRIP_TOOL_ID].sort(),
    );
    expect(tools[LIST_PAST_TRIPS_TOOL_ID].id).toBe(LIST_PAST_TRIPS_TOOL_ID);
    expect(tools[SAVE_TRIP_TOOL_ID].id).toBe(SAVE_TRIP_TOOL_ID);
  });

  it('gates the write and only the write', () => {
    // The typed declaration. `travel.agent.spec.ts` asserts what survives the
    // trip through `Agent`, which is the object Mastra actually reads the flag
    // off; neither assertion is sufficient alone.
    const tools = createTravelTripTools(createDemoTripSource());

    expect(tools[SAVE_TRIP_TOOL_ID].requireApproval).toBe(true);
    expect(tools[LIST_PAST_TRIPS_TOOL_ID].requireApproval).not.toBe(true);
  });

  describe('identity', () => {
    it('lists the trips of the caller in the request context', async () => {
      const { source, lists } = recordingSource();

      const result = await runList(source, USER);

      expect(result.ok).toBe(true);
      expect(lists).toEqual([USER]);
    });

    it('declines when no caller can be identified', async () => {
      // The MCP path, and the wiring-fault path. Both must fail closed rather
      // than fall back to anything.
      const { source, lists } = recordingSource();

      const result = await runList(source);

      expect(result.ok).toBe(false);
      expect(result.trips).toEqual([]);
      expect(lists).toEqual([undefined]);
    });

    it('saves against the caller in the request context', async () => {
      const { source, saves } = recordingSource();

      const result = await runSave(source, PROPOSAL, USER);

      expect(result.ok).toBe(true);
      expect(saves).toEqual([{ userId: USER, input: PROPOSAL }]);
    });

    it('writes nothing when no caller can be identified', async () => {
      const { source, saves } = recordingSource();

      const result = await runSave(source, PROPOSAL);

      expect(result.ok).toBe(false);
      expect(result.id).toBeNull();
      // The source is still called — it is what decides — but it is called with
      // `undefined` and answers `null`, which is the contract.
      expect(saves).toEqual([{ userId: undefined, input: PROPOSAL }]);
    });

    it('ignores a userId that arrives as input', async () => {
      // Hard rule 4 from the other side. The *schema* half — that
      // `list_past_trips` advertises no arguments at all, so one cannot even be
      // expressed — is asserted over the real protocol in
      // `travel-profile.server.spec.ts`, where a client reads
      // `inputSchema.properties` off the wire. That is the stronger statement
      // and it belongs there; reaching into Mastra's `StandardSchemaWithJSON`
      // from here would assert the same thing against an internal shape.
      //
      // What this adds is the behaviour if one ever *did* arrive: the source is
      // asked about the caller in the request context and about nobody else.
      const { source, lists } = recordingSource();
      const tool = createTravelTripTools(source)[LIST_PAST_TRIPS_TOOL_ID];

      await tool.execute!(
        { userId: 'someone-else' } as never,
        contextFor(USER),
      );

      expect(lists).toEqual([USER]);
    });
  });

  describe('what the model is shown', () => {
    it('gives each trip the URI it can be read at', async () => {
      // The tool result is where a client learns that `traveler://trips/<id>`
      // exists at all: the id alone would make it guess the URI shape.
      const { source } = recordingSource();

      const result = await runList(source, USER);

      expect(result.trips[0]).toMatchObject({
        id: SUMMARY.id,
        uri: tripResourceUri(SUMMARY.id),
      });
    });

    it('renders a trip as one readable line, not as JSON', async () => {
      const tool = createTravelTripTools(recordingSource().source)[
        LIST_PAST_TRIPS_TOOL_ID
      ];
      const output = await runList(recordingSource().source, USER);

      const rendered = tool.toModelOutput!(output as never) as {
        type: string;
        value: string;
      };

      expect(rendered.value).toContain('Rim, produženi vikend');
      expect(rendered.value).toContain('Rome');
      expect(rendered.value).toContain('2026-04-10');
      expect(rendered.value).not.toContain('{');
    });

    it('says so plainly when there are no trips', async () => {
      const empty: TravelTripSource = {
        list: () => Promise.resolve([]),
        read: () => Promise.resolve(null),
        save: () => Promise.resolve(null),
      };

      const tool = createTravelTripTools(empty)[LIST_PAST_TRIPS_TOOL_ID];
      const output = await runList(empty, USER);

      const rendered = tool.toModelOutput!(output as never) as {
        value: string;
      };

      expect(rendered.value).toContain('has not saved any trips');
    });

    it('confirms a save by name and length', async () => {
      const { source } = recordingSource();
      const tool = createTravelTripTools(source)[SAVE_TRIP_TOOL_ID];
      const output = await runSave(source, PROPOSAL, USER);

      const rendered = tool.toModelOutput!(output) as {
        value: string;
      };

      expect(rendered.value).toContain('Rim, produženi vikend');
      expect(rendered.value).toContain('1 day');
    });
  });

  describe('failure handling', () => {
    it('never throws when the list source rejects', async () => {
      // The invariant that matters most: a throw here truncates a reply that has
      // already started streaming, and `AllExceptionsFilter` returns early once
      // `headersSent`, so it could never become an error envelope.
      const result = await runList(brokenSource, USER);

      expect(result.ok).toBe(false);
      expect(result.reason).toContain('could not be read');
    });

    it('never throws when the save source rejects, and says nothing was saved', async () => {
      const result = await runSave(brokenSource, PROPOSAL, USER);

      expect(result.ok).toBe(false);
      // The caller must be told the write did not happen rather than left to
      // infer it from a reply that stopped mid-sentence.
      expect(result.reason).toContain('could not be saved');
      expect(result.id).toBeNull();
    });
  });

  describe('against the demo source', () => {
    it('lists the demo trips', async () => {
      const result = await runList(createDemoTripSource(), USER);

      expect(result.trips.map((trip) => trip.id)).toEqual(
        DEMO_TRIPS.map((trip) => trip.id),
      );
    });

    it('ignores the caller entirely, which is what stdio can honestly offer', async () => {
      // The demo source is bound where there *is* no caller. Answering the same
      // thing with and without one is the honest statement of that, and the
      // alternative — pretending to scope — is the lie the two-source design
      // exists to prevent.
      const source = createDemoTripSource();

      const withCaller = await runList(source, USER);
      const withoutCaller = await runList(source);

      expect(withoutCaller.trips).toEqual(withCaller.trips);
    });

    it('keeps a saved trip for the rest of the process', async () => {
      // What makes the Inspector demo show that `resources/list` is dynamic
      // rather than a hard-coded pair.
      const source = createDemoTripSource();

      const saved = await runSave(source, PROPOSAL, USER);
      const listed = await runList(source, USER);

      expect(saved.ok).toBe(true);
      expect(listed.trips.map((trip) => trip.id)).toContain(saved.id);
    });

    it('gives each factory call its own list', async () => {
      const first = createDemoTripSource();
      const second = createDemoTripSource();

      await runSave(first, PROPOSAL, USER);

      expect((await runList(second, USER)).trips).toHaveLength(
        DEMO_TRIPS.length,
      );
    });
  });
});
