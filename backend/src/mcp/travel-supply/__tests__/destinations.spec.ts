import { STAY_KINDS } from '../supply.schemas';
import {
  DESTINATIONS,
  resolveDestination,
  toSupplyDestination,
} from '../data/destinations';
import { haversineKm } from '../simulation/geo';

/**
 * The curated skeleton every generated stay and activity is placed against.
 *
 * Two of the claims below are the interesting ones.
 *
 * **The 15 km invariant is this stage's substitute for a live cross-check.** Plan
 * 05 offers an optional `verify:supply-skeleton` script that geocodes the ten
 * centres against Open-Meteo and prints the diff; it was skipped, because
 * coordinates do not drift and a script that can only ever pass is a script
 * nobody runs. What it would actually have caught is a *transposed or mistyped*
 * coordinate at curation time — and that is catchable offline, by asserting that
 * every district sits near the city it belongs to. Which is what this does, with
 * no network and inside `npm test`.
 *
 * **Resolution is exact, and the spec proves the absence of fuzziness.** A
 * `startsWith` scan would make `Nišville` resolve to Niš, and four confident
 * hotel cards for a city the traveller never named are worse than none.
 */

/** No district of a European city centre is further out than this. */
const NEIGHBOURHOOD_MAX_KM = 15;

describe('the curated destinations', () => {
  it('parses ten records at module load', () => {
    // The parse happens on import, so a bad coordinate is already a failure
    // before this line. The count is here so that quietly losing one is visible.
    expect(DESTINATIONS).toHaveLength(10);
  });

  it('includes the two the demo is built around', () => {
    const ids = DESTINATIONS.map((record) => record.id);

    // Niš is the project's running example, and Rome is the destination of a
    // trip already in `travel-profile.demo.ts` — so the two demo surfaces
    // compose rather than describing different worlds.
    expect(ids).toContain('nis');
    expect(ids).toContain('rome');
  });

  it('gives every destination a band for every kind of stay', () => {
    for (const record of DESTINATIONS) {
      for (const kind of STAY_KINDS) {
        const band = record.basePriceBand[kind];

        expect(band).toBeDefined();
        expect(band[0]).toBeLessThanOrEqual(band[1]);
      }
    }
  });

  it('keeps every id free of the character option ids split on', () => {
    // `stay_<destinationId>_<nn>` is parsed by splitting on underscores, so an
    // id containing one produces options that can never be re-resolved — and
    // `checkAvailability` is handed nothing but an id.
    for (const record of DESTINATIONS) {
      expect(record.id).toMatch(/^[a-z][a-z0-9-]*$/);
    }
  });

  it('places every neighbourhood near the city it belongs to', () => {
    const strays = DESTINATIONS.flatMap((record) =>
      record.neighbourhoods
        .map((area) => ({
          where: `${record.name} / ${area.name}`,
          km: haversineKm(record, area),
        }))
        .filter((entry) => entry.km > NEIGHBOURHOOD_MAX_KM),
    );

    // Reported as a list rather than asserted one by one, so a transposed
    // coordinate names itself in the failure output.
    expect(strays).toEqual([]);
  });

  it('projects to the shape listDestinations serves', () => {
    const nis = DESTINATIONS.find((record) => record.id === 'nis')!;

    expect(toSupplyDestination(nis)).toEqual({
      id: 'nis',
      name: 'Niš',
      country: 'Serbia',
      lat: nis.lat,
      lon: nis.lon,
    });
  });
});

describe('resolveDestination', () => {
  it('sees through case and surrounding whitespace', () => {
    for (const spelling of ['Niš', 'Nis', 'nis', 'NIŠ', 'nish', '  niš  ']) {
      expect(resolveDestination(spelling)?.id).toBe('nis');
    }
  });

  it('sees through Latin diacritics that no alias spells out', () => {
    // The claim above proves less than it looks: the query and the alias go
    // through the *same* normaliser, so mangling diacritics identically on both
    // sides still matches — and `Nis` is in Niš's alias list anyway. The strip is
    // only load-bearing for a diacritic-free spelling nobody thought to list,
    // which is exactly what a traveller types on a keyboard without them.
    expect(resolveDestination('Bec')?.id).toBe('vienna');
    expect(resolveDestination('Budimpesta')?.id).toBe('budapest');
    expect(resolveDestination('Vraca')).toBeNull();
  });

  it('resolves the Cyrillic and local spellings that are listed', () => {
    // These work *only* because they are in an alias list — the normaliser does
    // no transliteration. The demo is in Serbian, so the list is not optional.
    expect(resolveDestination('Ниш')?.id).toBe('nis');
    expect(resolveDestination('Beograd')?.id).toBe('belgrade');
    expect(resolveDestination('Београд')?.id).toBe('belgrade');
    expect(resolveDestination('Wien')?.id).toBe('vienna');
    expect(resolveDestination('Beč')?.id).toBe('vienna');
    expect(resolveDestination('Praha')?.id).toBe('prague');
    expect(resolveDestination('Roma')?.id).toBe('rome');
    expect(resolveDestination('Lisboa')?.id).toBe('lisbon');
    expect(resolveDestination('Budimpešta')?.id).toBe('budapest');
    expect(resolveDestination('Αθήνα')?.id).toBe('athens');
  });

  it('never answers for an empty or punctuation-only query', () => {
    // A regression, not a hypothetical. The normaliser's kept-alphabet list
    // originally omitted Greek, so `Αθήνα` reduced to `''`, that key entered the
    // table, and every unrecognised query resolved to Athens.
    for (const nothing of ['', '   ', '...', ',', '???']) {
      expect(resolveDestination(nothing)).toBeNull();
    }
  });

  it('takes the city out of "City, Country"', () => {
    expect(resolveDestination('Lisbon, Portugal')?.id).toBe('lisbon');
    expect(resolveDestination('Niš, Srbija')?.id).toBe('nis');
  });

  it('refuses a name it does not cover', () => {
    expect(resolveDestination('Paris')).toBeNull();
    expect(resolveDestination('')).toBeNull();
  });

  it('does not match on a prefix', () => {
    // The negative control for "exact match, no fuzzy matching". A `startsWith`
    // scan passes every claim above and fails this one.
    expect(resolveDestination('Nišville')).toBeNull();
    expect(resolveDestination('Romeo')).toBeNull();
  });
});
