import { DESTINATIONS } from '../../data/destinations';
import { STAY_KINDS } from '../../supply.schemas';
import {
  COORDINATE_OFFSET_MAX_M,
  RATING_MAX,
  RATING_MIN,
  STAYS_PER_DESTINATION,
} from '../catalogue.constants';
import {
  generateStays,
  parseStayOptionId,
  stayOptionId,
  staysFor,
} from '../catalogue';
import { haversineKm } from '../geo';

/**
 * The inventory: twelve stays per destination, the same twelve on every machine.
 *
 * The three claims worth reading are the memo key, the 800 m radius and the id
 * round trip, because each defends against a failure that produces *plausible*
 * data rather than an error:
 *
 * - a memo keyed on the destination alone serves seed 43 the catalogue of seed
 *   42, and nothing anywhere says so;
 * - a longitude offset without its `cos(lat)` divisor puts stays outside the
 *   district they are labelled with, and further out the further north the city
 *   is;
 * - an id that cannot be parsed back is an option the traveller can choose and
 *   the server can never find again, because `checkAvailability` is handed
 *   nothing else.
 */

const NIS = DESTINATIONS.find((record) => record.id === 'nis')!;
const VIENNA = DESTINATIONS.find((record) => record.id === 'vienna')!;

const SEED = 42;

describe('the generated inventory', () => {
  it('gives every destination the same number of stays', () => {
    for (const destination of DESTINATIONS) {
      expect(staysFor(destination, SEED)).toHaveLength(STAYS_PER_DESTINATION);
    }
  });

  it('is byte-equal for the same seed', () => {
    // Against a *fresh* generation rather than a second cache read, or the memo
    // would make this trivially true and prove nothing about the generator.
    expect(JSON.stringify(staysFor(NIS, SEED))).toBe(
      JSON.stringify(generateStays(NIS, SEED)),
    );
  });

  it('differs for a different seed', () => {
    const names = (seed: number) =>
      staysFor(NIS, seed).map((stay) => stay.name);

    // Asserted on the names rather than the whole document, so the failure
    // output is legible. Both seeds are resolved through `staysFor`, which is
    // what puts the memo key under test: an id-only key answers the second call
    // with the first call's array.
    expect(names(42)).not.toEqual(names(43));
  });

  it('keeps the two seeds apart in the cache', () => {
    expect(staysFor(NIS, 42)[0]!.name).not.toBe(staysFor(NIS, 43)[0]!.name);
    // …and reading 42 again after 43 still answers 42.
    expect(JSON.stringify(staysFor(NIS, 42))).toBe(
      JSON.stringify(generateStays(NIS, 42)),
    );
  });

  it('round-trips every id back to its own destination and index', () => {
    for (const destination of DESTINATIONS) {
      for (const stay of staysFor(destination, SEED)) {
        expect(parseStayOptionId(stay.id)).toEqual({
          destinationId: destination.id,
          index: stay.index,
        });
      }
    }
  });

  it('refuses an id that names nothing', () => {
    for (const bad of ['', 'stay_nis', 'stay_nis_7', 'nis_07', 'stay__07']) {
      expect(parseStayOptionId(bad)).toBeNull();
    }
  });

  it('pads the index so ids sort the way they read', () => {
    expect(stayOptionId('nis', 7)).toBe('stay_nis_07');
  });

  it('places every stay inside its neighbourhood radius', () => {
    const strays = DESTINATIONS.flatMap((destination) =>
      staysFor(destination, SEED)
        .map((stay) => {
          const area = destination.neighbourhoods.find(
            (candidate) => candidate.name === stay.neighbourhood,
          )!;

          return {
            where: `${destination.name} / ${stay.name}`,
            metres: haversineKm(area, stay) * 1000,
          };
        })
        // A metre of slack for the coordinate rounding the catalogue publishes.
        .filter((entry) => entry.metres > COORDINATE_OFFSET_MAX_M + 1),
    );

    expect(strays).toEqual([]);
  });

  it('spreads stays over a round disc, not an east–west squashed one', () => {
    // **The radius check above cannot catch the `cos(lat)` bug, and that was
    // measured rather than assumed.** Dropping the divisor makes the longitude
    // offset *smaller* than intended, so stays land closer in — the maximum
    // barely moves (797 m → 790 m) and a max-radius assertion stays green while
    // every district is quietly squashed into an ellipse.
    //
    // What does move is the shape. Measured over 30 seeds: with the divisor the
    // mean east and north extents match to within 3 %; without it the ratio is
    // 0.73 at Niš, 0.80 at Athens and **0.69 at Vienna** — worse the further
    // north, which is the signature of the bug.
    const extents = (
      destination: typeof VIENNA,
    ): { east: number; north: number } => {
      let east = 0;
      let north = 0;

      for (let seed = 1; seed <= 30; seed += 1) {
        for (const stay of generateStays(destination, seed)) {
          const area = destination.neighbourhoods.find(
            (candidate) => candidate.name === stay.neighbourhood,
          )!;

          east += haversineKm(area, { lat: area.lat, lon: stay.lon }) * 1000;
          north += haversineKm(area, { lat: stay.lat, lon: area.lon }) * 1000;
        }
      }

      return { east, north };
    };

    // Vienna is the northernmost destination and therefore the strictest test.
    const vienna = extents(VIENNA);

    expect(vienna.east / vienna.north).toBeGreaterThan(0.9);
    expect(vienna.east / vienna.north).toBeLessThan(1.1);
  });

  it('actually reaches the radius it claims', () => {
    // The other half of the same defence: a placement that never gets near
    // 800 m would satisfy every bound above while putting twelve properties on
    // one street corner.
    const furthest = Math.max(
      ...staysFor(VIENNA, SEED).map((stay) => {
        const area = VIENNA.neighbourhoods.find(
          (candidate) => candidate.name === stay.neighbourhood,
        )!;

        return haversineKm(area, stay) * 1000;
      }),
    );

    expect(furthest).toBeGreaterThan(COORDINATE_OFFSET_MAX_M * 0.6);
  });

  it('gives every stay a kind, a real neighbourhood and a sane capacity', () => {
    for (const destination of DESTINATIONS) {
      for (const stay of staysFor(destination, SEED)) {
        expect(STAY_KINDS).toContain(stay.kind);
        expect(destination.neighbourhoods.map((area) => area.name)).toContain(
          stay.neighbourhood,
        );
        expect(stay.maxGuests).toBeGreaterThanOrEqual(1);
        expect(stay.minimumNights).toBeGreaterThanOrEqual(1);
        expect(stay.basePricePerNight).toBeGreaterThan(0);
        expect(Number.isInteger(stay.basePricePerNight)).toBe(true);
      }
    }
  });

  it('keeps ratings inside a believable band', () => {
    for (const destination of DESTINATIONS) {
      for (const stay of staysFor(destination, SEED)) {
        expect(stay.rating).toBeGreaterThanOrEqual(RATING_MIN);
        expect(stay.rating).toBeLessThanOrEqual(RATING_MAX);
        // One decimal place, the precision a card renders.
        expect(Math.round(stay.rating * 10) / 10).toBe(stay.rating);
      }
    }
  });

  it('rates the dearer stays of one kind in one city above the cheaper ones', () => {
    // The claim behind `RATING_PRICE_SPREAD`: without the tilt, a €40 hostel
    // rated 4.9 sits beside a €180 hotel rated 3.1 and four cards stop being
    // comparable — which is the judgement the cards exist to support.
    //
    // **Grouped by destination *and* kind, and that is the whole subtlety.** The
    // tilt is applied to a stay's position within its own kind's band in its own
    // city, so pooling absolute prices across cities compares a Rome hotel with a
    // Niš hostel and finds nothing. The first draft did exactly that and failed
    // — a spec measuring the wrong quantity, not a generator that was wrong.
    //
    // Twenty seeds, because the tilt is ±0.3 end to end and the jitter is also
    // ±0.3: one seed cannot separate them. Measured over 1 054 pairs — cheaper
    // 3.875, dearer 4.098.
    const mean = (values: number[]) =>
      values.reduce((sum, value) => sum + value, 0) / values.length;

    const cheaper: number[] = [];
    const dearer: number[] = [];

    for (let seed = 1; seed <= 20; seed += 1) {
      for (const destination of DESTINATIONS) {
        for (const kind of STAY_KINDS) {
          const group = generateStays(destination, seed)
            .filter((stay) => stay.kind === kind)
            .sort((a, b) => a.basePricePerNight - b.basePricePerNight);

          const half = Math.floor(group.length / 2);

          if (half === 0) {
            continue;
          }

          cheaper.push(...group.slice(0, half).map((stay) => stay.rating));
          dearer.push(
            ...group.slice(group.length - half).map((stay) => stay.rating),
          );
        }
      }
    }

    expect(cheaper.length).toBeGreaterThan(500);
    expect(mean(dearer)).toBeGreaterThan(mean(cheaper) + 0.1);
  });

  it('never shows the same name twice in one destination', () => {
    for (const destination of DESTINATIONS) {
      const names = staysFor(destination, SEED).map((stay) => stay.name);

      expect(new Set(names).size).toBe(names.length);
    }
  });

  it('suffixes a collision rather than hoping there is none', () => {
    // The invariant above passes vacuously if seed 42 happens not to collide, so
    // the dedupe pass needs its own evidence. Scanning seeds for a destination
    // that *did* collide is how to get it without constructing a fake catalogue:
    // a suffixed name is the visible trace of the pass having run.
    const suffixed: string[] = [];

    for (let seed = 1; seed <= 40 && suffixed.length === 0; seed += 1) {
      for (const destination of DESTINATIONS) {
        suffixed.push(
          ...generateStays(destination, seed)
            .map((stay) => stay.name)
            .filter((name) => / \d+$/.test(name)),
        );
      }
    }

    expect(suffixed.length).toBeGreaterThan(0);
  });
});
