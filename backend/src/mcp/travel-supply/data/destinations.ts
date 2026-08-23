import { z } from 'zod';

import type { SupplyDestination } from '../supply-source';
import { StayKindSchema } from '../supply.schemas';

/**
 * The catalogue's real skeleton: ten cities, their districts, and the coordinates
 * everything else in the simulation is placed against.
 *
 * ## Attribution
 *
 * City and district centres are hand-curated from **GeoNames**
 * (https://www.geonames.org), licensed **CC BY 4.0**. They are approximate
 * centroids for orientation, not a points-of-interest database: there is no
 * address, no venue and no business here, and the stays and activities placed
 * around them are **invented** by `simulation/`.
 *
 * ## Why not Mapbox, which this project already pays for
 *
 * Mapbox's Product Terms (1 October 2025) §2.7 forbid using geocoding results
 * "to develop a general database of points-of-interest, locations, addresses",
 * and results from the temporary tier may not be stored at all. A seed script
 * that geocoded these ten cities and wrote the answers into this file would
 * breach the terms of the one paid-capable account this project has. So the
 * curation is **offline and by hand**, and Mapbox stays what it is: the runtime
 * map and the live geospatial tools.
 *
 * OpenStreetMap via Overpass was the other obvious source and is also declined:
 * ODbL's share-alike attaches to a derivative *database*, and a stored table of
 * places is close enough to one that the question would have to be answered
 * rather than waved at.
 *
 * ## What the numbers are for
 *
 * `peakMonths` drives the season factor per destination rather than from one
 * northern-hemisphere curve. `basePriceBand` is the per-night range a stay of
 * each kind is drawn from, in **EUR** — see `CATALOGUE_CURRENCY`. Each
 * neighbourhood carries a `priceIndex` where 1.0 is the city average, so a
 * central district is dearer without needing its own band.
 *
 * The whole list is parsed through its schema **at module load**, so a
 * mistyped coordinate or a month of 13 is a boot failure rather than a map pin
 * in the sea. The `superRefine` also rejects a duplicated id or an alias claimed
 * by two cities, which is the curation slip that would otherwise resolve
 * "Vienna" to Ljubljana in the middle of a demo.
 */

const PriceBandSchema = z
  .tuple([z.number().int().positive(), z.number().int().positive()])
  .refine(([min, max]) => min <= max, {
    message: 'a price band must be [min, max]',
  });

const NeighbourhoodSchema = z.strictObject({
  name: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  /** 1.0 is the city average. Central is dearer, outer is cheaper. */
  priceIndex: z.number().min(0.6).max(1.6),
});

const DestinationRecordSchema = z.strictObject({
  /**
   * The slug that appears verbatim inside every option id.
   *
   * **`_` is forbidden on purpose.** Option ids are `stay_<destinationId>_<nn>`
   * and the parser splits on underscores, so a destination called `old_town`
   * would make its own ids unparseable — and `checkAvailability` is handed
   * nothing but an id, so an unparseable one is an option that can never be
   * re-resolved. There is a spec that fails when this pattern is relaxed.
   */
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  name: z.string().min(1),
  country: z.string().min(1),
  /** ISO 3166-1 alpha-2. Nothing at runtime reads it; it is provenance. */
  countryCode: z.string().length(2),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  /**
   * Every spelling a traveller or a model might send.
   *
   * The resolver normalises Latin diacritics away, so `Niš` matches `nis`
   * without help — but **Cyrillic and language-specific names work only because
   * they are listed here**. The demo is in Serbian, so that is not optional.
   */
  aliases: z.array(z.string().min(1)).min(1),
  peakMonths: z.array(z.number().int().min(1).max(12)).min(1).max(5),
  basePriceBand: z.record(StayKindSchema, PriceBandSchema),
  neighbourhoods: z.array(NeighbourhoodSchema).min(3).max(5),
});

export type DestinationRecord = z.infer<typeof DestinationRecordSchema>;

const DestinationsSchema = z
  .array(DestinationRecordSchema)
  .min(1)
  .superRefine((records, context) => {
    const ids = new Set<string>();
    const claimed = new Map<string, string>();

    for (const record of records) {
      if (ids.has(record.id)) {
        context.addIssue({
          code: 'custom',
          message: `duplicate destination id: ${record.id}`,
        });
      }

      ids.add(record.id);

      for (const spelling of [record.name, ...record.aliases]) {
        const key = normalise(spelling);
        const owner = claimed.get(key);

        if (owner !== undefined && owner !== record.id) {
          context.addIssue({
            code: 'custom',
            message: `"${spelling}" is claimed by both ${owner} and ${record.id}`,
          });
        }

        claimed.set(key, record.id);
      }
    }
  });

/**
 * A name reduced to the form the lookup table is keyed on.
 *
 * NFD then stripping the combining marks is what makes `Niš`, `Nis` and `NIŠ`
 * one key — and it is the *only* transliteration that happens. Cyrillic and
 * Greek pass through unchanged and therefore match only if they are in an alias
 * list. Saying so here rather than letting the next reader assume the resolver
 * is cleverer than it is.
 *
 * **The kept alphabets are an allowlist, and that had a bug in it.** The first
 * version stripped everything outside `[a-z0-9]` plus Cyrillic, which reduced
 * Athens's `Αθήνα` to the **empty string** — so the empty key was claimed, and
 * `resolveDestination('')` answered *Athens*. Found by the spec that asserts an
 * uncovered name resolves to nothing, not by reading. Greek is now in the set,
 * and {@link resolveDestination} refuses an empty key outright, because the next
 * alphabet somebody adds an alias in will not be in the list either.
 */
function normalise(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0370-\u03ff\u0400-\u04ff]+/g, ' ')
    .trim();
}

export const DESTINATIONS: readonly DestinationRecord[] =
  DestinationsSchema.parse([
    {
      id: 'nis',
      name: 'Niš',
      country: 'Serbia',
      countryCode: 'RS',
      lat: 43.3209,
      lon: 21.8958,
      aliases: ['Nis', 'Nish', 'Ниш'],
      peakMonths: [7, 8],
      basePriceBand: { hotel: [45, 80], apartment: [30, 60], hostel: [12, 22] },
      neighbourhoods: [
        { name: 'Centar', lat: 43.3209, lon: 21.8958, priceIndex: 1.15 },
        { name: 'Medijana', lat: 43.3175, lon: 21.913, priceIndex: 1.0 },
        { name: 'Palilula', lat: 43.305, lon: 21.908, priceIndex: 0.88 },
        { name: 'Crveni Krst', lat: 43.332, lon: 21.885, priceIndex: 0.9 },
        { name: 'Niška Banja', lat: 43.293, lon: 22.006, priceIndex: 0.95 },
      ],
    },
    {
      id: 'belgrade',
      name: 'Belgrade',
      country: 'Serbia',
      countryCode: 'RS',
      lat: 44.7866,
      lon: 20.4489,
      aliases: ['Beograd', 'Београд'],
      peakMonths: [6, 7, 9],
      basePriceBand: {
        hotel: [55, 110],
        apartment: [35, 75],
        hostel: [14, 26],
      },
      neighbourhoods: [
        { name: 'Stari Grad', lat: 44.8186, lon: 20.46, priceIndex: 1.2 },
        { name: 'Vračar', lat: 44.7986, lon: 20.475, priceIndex: 1.05 },
        { name: 'Savamala', lat: 44.8115, lon: 20.4515, priceIndex: 1.0 },
        { name: 'Dorćol', lat: 44.825, lon: 20.465, priceIndex: 1.08 },
        { name: 'Novi Beograd', lat: 44.815, lon: 20.41, priceIndex: 0.85 },
      ],
    },
    {
      id: 'rome',
      name: 'Rome',
      country: 'Italy',
      countryCode: 'IT',
      lat: 41.9028,
      lon: 12.4964,
      aliases: ['Roma', 'Rim'],
      peakMonths: [4, 5, 9, 10],
      basePriceBand: {
        hotel: [95, 190],
        apartment: [70, 150],
        hostel: [28, 50],
      },
      neighbourhoods: [
        { name: 'Centro Storico', lat: 41.8986, lon: 12.4768, priceIndex: 1.3 },
        { name: 'Trastevere', lat: 41.889, lon: 12.4695, priceIndex: 1.15 },
        { name: 'Monti', lat: 41.8946, lon: 12.4922, priceIndex: 1.1 },
        { name: 'Prati', lat: 41.91, lon: 12.462, priceIndex: 1.0 },
        { name: 'Testaccio', lat: 41.876, lon: 12.475, priceIndex: 0.9 },
      ],
    },
    {
      id: 'lisbon',
      name: 'Lisbon',
      country: 'Portugal',
      countryCode: 'PT',
      lat: 38.7223,
      lon: -9.1393,
      aliases: ['Lisboa', 'Lisabon'],
      peakMonths: [6, 7, 8, 9],
      basePriceBand: {
        hotel: [85, 165],
        apartment: [60, 130],
        hostel: [22, 42],
      },
      neighbourhoods: [
        { name: 'Baixa', lat: 38.71, lon: -9.139, priceIndex: 1.2 },
        { name: 'Alfama', lat: 38.712, lon: -9.13, priceIndex: 1.12 },
        { name: 'Bairro Alto', lat: 38.7135, lon: -9.145, priceIndex: 1.15 },
        { name: 'Príncipe Real', lat: 38.7175, lon: -9.149, priceIndex: 1.05 },
        { name: 'Belém', lat: 38.697, lon: -9.206, priceIndex: 0.88 },
      ],
    },
    {
      id: 'prague',
      name: 'Prague',
      country: 'Czechia',
      countryCode: 'CZ',
      lat: 50.0755,
      lon: 14.4378,
      aliases: ['Praha', 'Prag', 'Prague CZ'],
      peakMonths: [5, 6, 9, 12],
      basePriceBand: {
        hotel: [70, 135],
        apartment: [50, 105],
        hostel: [18, 34],
      },
      neighbourhoods: [
        { name: 'Staré Město', lat: 50.087, lon: 14.421, priceIndex: 1.25 },
        { name: 'Malá Strana', lat: 50.088, lon: 14.404, priceIndex: 1.2 },
        { name: 'Nové Město', lat: 50.079, lon: 14.425, priceIndex: 1.05 },
        { name: 'Vinohrady', lat: 50.076, lon: 14.447, priceIndex: 0.98 },
        { name: 'Žižkov', lat: 50.087, lon: 14.45, priceIndex: 0.86 },
      ],
    },
    {
      id: 'vienna',
      name: 'Vienna',
      country: 'Austria',
      countryCode: 'AT',
      lat: 48.2082,
      lon: 16.3738,
      aliases: ['Wien', 'Beč', 'Беч'],
      peakMonths: [7, 8, 12],
      basePriceBand: {
        hotel: [95, 175],
        apartment: [70, 140],
        hostel: [24, 44],
      },
      neighbourhoods: [
        { name: 'Innere Stadt', lat: 48.2085, lon: 16.372, priceIndex: 1.3 },
        { name: 'Leopoldstadt', lat: 48.217, lon: 16.39, priceIndex: 0.95 },
        { name: 'Neubau', lat: 48.202, lon: 16.351, priceIndex: 1.05 },
        { name: 'Landstraße', lat: 48.199, lon: 16.394, priceIndex: 0.95 },
        { name: 'Mariahilf', lat: 48.197, lon: 16.348, priceIndex: 1.0 },
      ],
    },
    {
      id: 'athens',
      name: 'Athens',
      country: 'Greece',
      countryCode: 'GR',
      lat: 37.9838,
      lon: 23.7275,
      aliases: ['Athina', 'Atina', 'Αθήνα'],
      peakMonths: [6, 7, 8],
      basePriceBand: {
        hotel: [65, 130],
        apartment: [45, 95],
        hostel: [18, 34],
      },
      neighbourhoods: [
        { name: 'Plaka', lat: 37.972, lon: 23.729, priceIndex: 1.25 },
        { name: 'Monastiraki', lat: 37.976, lon: 23.7255, priceIndex: 1.12 },
        { name: 'Koukaki', lat: 37.964, lon: 23.725, priceIndex: 1.0 },
        { name: 'Kolonaki', lat: 37.979, lon: 23.744, priceIndex: 1.15 },
        { name: 'Exarchia', lat: 37.986, lon: 23.733, priceIndex: 0.88 },
      ],
    },
    {
      id: 'barcelona',
      name: 'Barcelona',
      country: 'Spain',
      countryCode: 'ES',
      lat: 41.3874,
      lon: 2.1686,
      aliases: ['Barna', 'Барселона'],
      peakMonths: [6, 7, 8, 9],
      basePriceBand: {
        hotel: [95, 185],
        apartment: [70, 145],
        hostel: [25, 48],
      },
      neighbourhoods: [
        { name: 'Gòtic', lat: 41.383, lon: 2.177, priceIndex: 1.25 },
        { name: 'Eixample', lat: 41.391, lon: 2.164, priceIndex: 1.1 },
        { name: 'El Born', lat: 41.385, lon: 2.182, priceIndex: 1.15 },
        { name: 'Gràcia', lat: 41.403, lon: 2.156, priceIndex: 0.95 },
        { name: 'Barceloneta', lat: 41.38, lon: 2.19, priceIndex: 1.05 },
      ],
    },
    {
      id: 'budapest',
      name: 'Budapest',
      country: 'Hungary',
      countryCode: 'HU',
      lat: 47.4979,
      lon: 19.0402,
      aliases: ['Budimpešta', 'Будимпешта'],
      peakMonths: [7, 8, 12],
      basePriceBand: {
        hotel: [65, 125],
        apartment: [45, 95],
        hostel: [16, 30],
      },
      neighbourhoods: [
        { name: 'Belváros', lat: 47.493, lon: 19.053, priceIndex: 1.2 },
        { name: 'Várkerület', lat: 47.496, lon: 19.039, priceIndex: 1.18 },
        { name: 'Erzsébetváros', lat: 47.499, lon: 19.065, priceIndex: 1.02 },
        { name: 'Terézváros', lat: 47.507, lon: 19.062, priceIndex: 1.0 },
        { name: 'Újlipótváros', lat: 47.517, lon: 19.053, priceIndex: 0.9 },
      ],
    },
    {
      id: 'ljubljana',
      name: 'Ljubljana',
      country: 'Slovenia',
      countryCode: 'SI',
      lat: 46.0569,
      lon: 14.5058,
      aliases: ['Laibach', 'Љубљана'],
      peakMonths: [6, 7, 8],
      basePriceBand: {
        hotel: [70, 130],
        apartment: [50, 100],
        hostel: [20, 36],
      },
      neighbourhoods: [
        { name: 'Center', lat: 46.051, lon: 14.506, priceIndex: 1.2 },
        { name: 'Trnovo', lat: 46.041, lon: 14.5, priceIndex: 1.0 },
        { name: 'Bežigrad', lat: 46.07, lon: 14.512, priceIndex: 0.9 },
        { name: 'Šiška', lat: 46.073, lon: 14.49, priceIndex: 0.88 },
      ],
    },
  ]);

/**
 * Every spelling, normalised, to the record that owns it. Built once.
 *
 * The `superRefine` above guarantees no key is claimed twice, so this cannot
 * silently lose a destination to a later one.
 */
const BY_NAME: ReadonlyMap<string, DestinationRecord> = new Map(
  DESTINATIONS.flatMap((record) =>
    [record.name, ...record.aliases].map(
      (spelling) => [normalise(spelling), record] as const,
    ),
  ),
);

/**
 * The record a free-text place name refers to, or `null`.
 *
 * **Exact match after normalisation, and no fuzzy matching.** The reason is the
 * one already written on `SearchStaysInputSchema.destination`: a model's guess at
 * a place is a guess, and a *confidently wrong* city produces four plausible
 * hotel cards for somewhere the traveller never mentioned — strictly worse than
 * "I do not cover that one". `Nišville` must not resolve to Niš, and there is a
 * spec that says so.
 *
 * Exactly one accommodation is made, because it is a real model habit rather than
 * a guess about one: a miss is retried with the text before the first comma, so
 * `"Lisbon, Portugal"` resolves.
 */
export function resolveDestination(name: string): DestinationRecord | null {
  const key = normalise(name);

  // An empty key never resolves, whatever the table happens to hold.
  //
  // **Unreachable today, and kept anyway** — the same shape as
  // `parseStoredItinerary`'s null branch (CLAUDE.md §4.6.58). It is unreachable
  // *because* Greek was added to the normaliser's allowlist above; before that
  // the table really did hold an empty key, and `resolveDestination('')`
  // answered Athens. The next alias somebody adds in an alphabet nobody listed
  // reopens it, and the failure is silent in the worst way: every unrecognised
  // query starts answering with one arbitrary city. A mutation that removes this
  // line therefore reddens nothing, which is stated here so the next reader does
  // not delete it as dead code.
  if (key === '') {
    return null;
  }

  const direct = BY_NAME.get(key);

  if (direct) {
    return direct;
  }

  const head = name.split(',')[0] ?? name;

  if (head === name) {
    return null;
  }

  const headKey = normalise(head);

  return headKey === '' ? null : (BY_NAME.get(headKey) ?? null);
}

/** The projection `listDestinations` serves and the MCP resource publishes. */
export function toSupplyDestination(
  record: DestinationRecord,
): SupplyDestination {
  return {
    id: record.id,
    name: record.name,
    country: record.country,
    lat: record.lat,
    lon: record.lon,
  };
}
