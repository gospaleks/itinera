import { sha256Hex } from '../../../common/utils/crypto.util';

/**
 * The catalogue's source of randomness, and the contract every consumer of it
 * must keep.
 *
 * `Math.random` is forbidden under `src/mcp/travel-supply/` by a static spec
 * (`__tests__/supply-boundaries.spec.ts`), and a CSPRNG is no substitute: the
 * point of a *seeded* catalogue is that the same query answers the same way on
 * any machine, so every value in it is **derived** from `SEED` rather than drawn
 * from the runtime. That is also the answer to the question this whole phase
 * invites at a defence — why is this a simulation and not a mock — and it is only
 * true if nothing here ever reaches for entropy.
 *
 * ## The stream-derivation contract
 *
 * Values are never drawn from one long stream. Each entity gets its own,
 * identified by a key:
 *
 * | Stream | Key | Governs |
 * |---|---|---|
 * | inventory | `[seed, 'stay', destinationId, index]` | one property's name, kind, neighbourhood, base price, coordinates, rating, highlights, minimum stay, capacity |
 * | quote | `[seed, 'quote', optionId, checkIn, nights]` | price noise and the sold-out roll |
 * | activity inventory | `[seed, 'activity', destinationId, index]` | as above, for an activity |
 * | activity quote | `[seed, 'activity-quote', optionId, date]` | price noise |
 *
 * Two of those keys are decisions rather than details.
 *
 * **Inventory is keyed per *property*, not per destination.** With one stream per
 * destination, every property's price depends on how many draws the properties
 * before it happened to make — so adding a fourth name template shifts the whole
 * catalogue, silently. Per-property substreams make each one independently
 * regenerable, which is exactly what `checkAvailability` needs: it is handed one
 * option id and must rebuild that option and no other.
 *
 * **The quote key is exactly the `AvailabilityQuery`.** So a search and a later
 * re-check cannot disagree — not because they call the same function, but because
 * they cannot construct different streams. `guests`, `budgetPerNight` and `kind`
 * are deliberately absent from it: they filter and they flag, and neither may move
 * a price.
 *
 * ## Two rules for consumers, because breaking either is invisible
 *
 * 1. **Draw order is a contract.** Draw in a fixed order and draw
 *    *unconditionally* — never inside a branch. A new factor appends; it does not
 *    insert.
 * 2. **The draw count per entity is fixed.** {@link shuffle} and
 *    {@link weightedIndex} consume a number of draws that depends only on the
 *    length of what they are given, never on its values, so a consumer can be read
 *    for its draw count without simulating it.
 */

/** A draw in `[0, 1)`. The one shape every generator in here produces. */
export type Random = () => number;

/**
 * How the parts of a seed key are joined.
 *
 * `\u0000`, and the choice is load-bearing rather than fussy. With any printable
 * separator the key space collides: under `':'`, `['a:b', 'c']` and
 * `['a', 'b:c']` hash to the same seed, so two different queries would silently
 * share a price stream and one of them would be wrong with nothing to show for
 * it. NUL cannot occur in a destination id, an option id or an ISO date, so the
 * encoding is unambiguous by construction. There is a spec whose only job is that
 * pair.
 */
const SEED_PART_SEPARATOR = '\u0000';

/** 2³², the divisor that turns a uint32 into a draw in `[0, 1)`. */
const UINT32_RANGE = 4294967296;

/**
 * A 32-bit seed derived from the parts of a key.
 *
 * SHA-256 rather than a cheap string hash, because the parts are short, similar
 * and highly structured — `stay_lisbon_03` and `stay_lisbon_04` differ in one
 * character, and a weak hash would hand them neighbouring seeds, which
 * `splitmix32` would then turn into visibly related catalogues. The first four
 * bytes are enough: the generator's job is plausibility, not cryptography.
 */
export function seedFrom(parts: readonly string[]): number {
  return (
    Number.parseInt(
      sha256Hex(parts.join(SEED_PART_SEPARATOR)).slice(0, 8),
      16,
    ) >>> 0
  );
}

/**
 * `splitmix32` — the standard dependency-free 32-bit generator.
 *
 * Full 2³² period from the Weyl increment `0x9e3779b9`, eight lines, no package.
 * Not cryptographic, which is irrelevant here: nothing about a hotel price needs
 * to be unpredictable, only reproducible.
 *
 * The `>>> 0` before the division is the part worth not losing. Without it the
 * final xorshift can leave a negative int32 and the generator quietly starts
 * returning negative draws — which does not throw anywhere, it just produces
 * coordinates on the wrong side of a city and prices below the floor. It has its
 * own spec for that reason.
 */
export function splitmix32(seed: number): Random {
  let state = seed | 0;

  return () => {
    state = (state + 0x9e3779b9) | 0;

    let value = state ^ (state >>> 16);
    value = Math.imul(value, 0x21f0aaad);
    value = value ^ (value >>> 15);
    value = Math.imul(value, 0x735a2d97);
    value = value ^ (value >>> 15);

    return (value >>> 0) / UINT32_RANGE;
  };
}

/** A stream for a key, in one call — the form every consumer actually wants. */
export function streamFor(parts: readonly string[]): Random {
  return splitmix32(seedFrom(parts));
}

/** A float in `[min, max)`. One draw. */
export function inRange(random: Random, min: number, max: number): number {
  return min + random() * (max - min);
}

/** An integer in `[min, max]`, both ends included. One draw. */
export function intInRange(random: Random, min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1));
}

/** One item. One draw. Throws on an empty list, which is a programming error. */
export function pick<T>(random: Random, items: readonly T[]): T {
  if (items.length === 0) {
    throw new Error('pick() was given an empty list');
  }

  // The index is bounded by the length checked above, so the assertion is
  // justified here rather than repeated at every call site — the reason this
  // helper exists at all under `noUncheckedIndexedAccess`.
  return items[intInRange(random, 0, items.length - 1)] as T;
}

/**
 * An index chosen in proportion to its weight. **Exactly one draw**, whatever the
 * weights are, which is what keeps a consumer's draw count readable.
 *
 * A non-positive total is treated as uniform rather than as an error: this runs
 * inside a source that must never throw, and a weight table that sums to zero is
 * a typo in a constants file, not a condition worth taking a reply down for.
 */
export function weightedIndex(
  random: Random,
  weights: readonly number[],
): number {
  if (weights.length === 0) {
    throw new Error('weightedIndex() was given an empty list');
  }

  const total = weights.reduce((sum, weight) => sum + Math.max(weight, 0), 0);

  if (total <= 0) {
    return intInRange(random, 0, weights.length - 1);
  }

  let remaining = random() * total;

  for (let index = 0; index < weights.length; index += 1) {
    remaining -= Math.max(weights[index] ?? 0, 0);

    if (remaining < 0) {
      return index;
    }
  }

  // Unreachable except through floating-point accumulation at the very top of
  // the range. Returning the last index is the only answer that keeps the
  // function total.
  return weights.length - 1;
}

/**
 * One item, chosen in proportion to a parallel list of weights. One draw.
 *
 * The pairing form of {@link weightedIndex}, and the one consumers should reach
 * for: `items[weightedIndex(...)]` is an unchecked index, which this project's
 * `noUncheckedIndexedAccess` correctly widens to `T | undefined` and which then
 * gets "fixed" with a `!` at every call site. Doing the lookup here means the
 * assertion is written once, beside the bounds check that justifies it.
 */
export function pickWeighted<T>(
  random: Random,
  items: readonly T[],
  weights: readonly number[],
): T {
  if (items.length === 0) {
    throw new Error('pickWeighted() was given an empty list');
  }

  // `weightedIndex` is bounded by `weights.length`; a caller whose lists differ
  // in length gets the last item rather than `undefined`.
  const index = Math.min(weightedIndex(random, weights), items.length - 1);

  return items[index] as T;
}

/**
 * A seeded Fisher–Yates shuffle, returning a new array.
 *
 * **Exactly `max(length - 1, 0)` draws** — a function of the length alone, never
 * of the contents, which is the second consumer rule above. A consumer that
 * shuffles a per-kind vocabulary can therefore be read for its draw count without
 * knowing what is in the vocabulary; what it may *not* do is shorten one and
 * expect the streams after it to stay aligned.
 */
export function shuffle<T>(random: Random, items: readonly T[]): T[] {
  const result = [...items];

  for (let index = result.length - 1; index >= 1; index -= 1) {
    const swap = intInRange(random, 0, index);

    [result[index], result[swap]] = [result[swap] as T, result[index] as T];
  }

  return result;
}
