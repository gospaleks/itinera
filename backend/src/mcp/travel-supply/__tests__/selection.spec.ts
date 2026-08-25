import {
  isSelectionTool,
  selectionContractFor,
  type SelectionContract,
} from '../selection';
import { StayOptionCardSchema } from '../supply.schemas';
import {
  CREATE_BOOKING_TOOL_ID,
  SEARCH_STAYS_TOOL_ID,
} from '../travel-supply.constants';

/**
 * The registry the resume route validates an answer against.
 *
 * What is worth proving here rather than in the e2e is the part that has no
 * observable behaviour until it is wrong: that an unreadable payload is
 * distinguishable from an empty one, and that a tool name read out of a stored
 * snapshot cannot reach anything it was not meant to.
 */

const card = (id: string) =>
  StayOptionCardSchema.parse({
    id,
    name: 'Casa do Castelo',
    kind: 'apartment',
    neighbourhood: 'Alfama',
    pricePerNight: 88,
    total: 264,
    currency: 'EUR',
    rating: 4.6,
    highlights: ['Castle view'],
    lat: 38.7139,
    lon: -9.1334,
    availability: 'available',
    note: null,
  });

const payload = (...ids: string[]) => ({
  kind: 'stay',
  options: ids.map(card),
  query: {
    destination: 'Lisbon',
    checkIn: '2026-10-10',
    nights: 3,
    guests: 2,
  },
  prompt: 'Choose where to stay in Lisbon.',
});

/** Narrowed once, so a registry that lost its entry fails loudly rather than vacuously. */
const stays = (): SelectionContract => {
  const contract = selectionContractFor(SEARCH_STAYS_TOOL_ID);

  if (!contract) {
    throw new Error(`${SEARCH_STAYS_TOOL_ID} has no selection contract`);
  }

  return contract;
};

describe('the selection registry', () => {
  it('knows the one tool that suspends for a choice', () => {
    expect(isSelectionTool(SEARCH_STAYS_TOOL_ID)).toBe(true);
  });

  /**
   * `create_booking` also pauses a run, and it must **not** be resumable here:
   * it pauses for an *approval*, which is answered on its own route with its
   * own vocabulary. This is the registry half of the branch plan 05 §5's
   * reconciliation note warns about — `args` and `suspendPayload` are mutually
   * exclusive, so a shared predicate would silently mix the two families.
   */
  it('does not know the tool that pauses for an approval instead', () => {
    expect(isSelectionTool(CREATE_BOOKING_TOOL_ID)).toBe(false);
    expect(selectionContractFor(CREATE_BOOKING_TOOL_ID)).toBeUndefined();
  });

  it('finds nothing for a tool it has never heard of', () => {
    expect(selectionContractFor('somesupplier_search_stays')).toBeUndefined();
  });

  /**
   * The negative control for the `Map`.
   *
   * On a plain object literal every one of these names resolves through the
   * prototype chain and comes back truthy, so the caller would treat `Object`'s
   * constructor as a selection contract. The tool name comes out of a stored run
   * snapshot, so this is not a shape the caller gets to sanitise first.
   */
  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])(
    'finds nothing for the inherited property %s',
    (name) => {
      expect(selectionContractFor(name)).toBeUndefined();
      expect(isSelectionTool(name)).toBe(false);
    },
  );
});

describe('the stay selection contract', () => {
  it('reads back the ids that were offered', () => {
    expect(
      stays().offeredIds(payload('stay_lisbon_00', 'stay_lisbon_01')),
    ).toEqual(['stay_lisbon_00', 'stay_lisbon_01']);
  });

  /**
   * **`null` and `[]` mean opposite things and the difference is the whole
   * reason this returns a nullable.** An empty list says "nothing was offered,
   * so no answer can be right"; `null` says "this server cannot read the
   * payload and so cannot judge the answer at all". Collapsing them would turn
   * a server-side defect into a message telling the traveller their choice was
   * invalid.
   */
  it('answers null for a payload it cannot read, not an empty list', () => {
    expect(stays().offeredIds({ kind: 'stay' })).toBeNull();
    expect(stays().offeredIds(undefined)).toBeNull();
  });

  it('answers an empty list for a payload that genuinely offered nothing', () => {
    expect(stays().offeredIds(payload())).toEqual([]);
  });

  it('reads the choice as an array, so multi-select needs no new caller', () => {
    expect(stays().chosenIds({ selectedOptionId: 'stay_lisbon_01' })).toEqual([
      'stay_lisbon_01',
    ]);
  });

  it('reads no choice at all from resume data it cannot parse', () => {
    expect(stays().chosenIds({ chosen: 'stay_lisbon_01' })).toEqual([]);
  });

  /**
   * `strictObject`, so an invented key is a rejection rather than an ignored
   * field — `userId` above all (hard rule 4 in the schema). The route reports
   * this as a 400 before the run is ever resumed.
   */
  it('rejects resume data carrying anything it did not ask for', () => {
    const { resumeSchema } = stays();

    expect(
      resumeSchema.safeParse({ selectedOptionId: 'stay_lisbon_01' }).success,
    ).toBe(true);
    expect(
      resumeSchema.safeParse({
        selectedOptionId: 'stay_lisbon_01',
        userId: 'somebody-else',
      }).success,
    ).toBe(false);
  });
});
