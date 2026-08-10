/**
 * The fixed redirects an out-of-scope turn is answered with.
 *
 * **Pre-written, never model-generated, and that is the point.** The whole
 * value of aborting before the main model is that the main model never runs;
 * asking a model to phrase the refusal would spend exactly the tokens the
 * guardrail exists to save, and would reintroduce the possibility of the model
 * being talked out of the refusal it was asked to write
 * (docs/plans/02-agent-core.md §4.3).
 *
 * **Why they come in two languages.** The travel agent's own prompt tells it to
 * reply in the language the user wrote in, and a guardrail that answers Serbian
 * with English would be the most visible inconsistency in the product — it
 * fires precisely on the turns where the user is already being told "no". The
 * classifier therefore reports the language alongside the verdict, at a cost of
 * roughly one token, rather than this file trying to detect it.
 *
 * **Why several variants.** A user who wanders off topic twice in a row gets the
 * same wall twice, and an identical string reads as a broken script rather than
 * an answer. Three is enough for that and few enough to keep every one of them
 * reviewed prose.
 */

/** The languages a refusal exists in. Anything else falls back to English. */
export type RefusalLanguage = 'sr' | 'en';

export const REFUSAL_LANGUAGES: readonly RefusalLanguage[] = ['sr', 'en'];

/**
 * The fallback, used when the classifier names a language we have no copy for.
 *
 * English rather than Serbian because an English speaker reading Serbian is
 * stranded, while the reverse is unlikely for this application's users.
 */
export const DEFAULT_REFUSAL_LANGUAGE: RefusalLanguage = 'en';

/**
 * Each variant names what the agent *can* do, on purpose.
 *
 * A bare "I can't help with that" leaves the user to guess where the boundary
 * is, and guessing wrong produces a second refusal. Every variant here ends by
 * pointing at a question that would work — that is the "redirect" half of
 * "polite redirect", and it is also the only place a user who never reads
 * onboarding learns what the agent is for.
 */
const REFUSALS: Record<RefusalLanguage, readonly string[]> = {
  sr: [
    'Žao mi je, tu ne mogu da pomognem — ja planiram putovanja. ' +
      'Pitaj me za destinaciju, plan po danima, vremensku prognozu na putu ili ' +
      'preračun valute.',
    'To je van onoga čime se bavim. Moj posao je planiranje putovanja: mogu da ' +
      'predložim gde da ideš, sastavim itinerar, proverim kakvo je vreme i ' +
      'preračunam koliko to košta u tvojoj valuti. Kuda putuješ?',
    'Ostanimo na putovanjima — to je jedino oko čega umem da pomognem. ' +
      'Reci mi kuda ideš i koliko dana imaš, pa da napravimo plan.',
  ],
  en: [
    "I'm sorry, that's outside what I can help with — I plan trips. " +
      'Ask me about destinations, day-by-day itineraries, the weather while ' +
      "you're there, or what something costs in your own currency.",
    "That's not something I do. Travel planning is: I can suggest where to go, " +
      'put together an itinerary, check the forecast, and convert prices. ' +
      'Where are you headed?',
    'I can only help with travel. Tell me where you are going and how long you ' +
      'have, and I will put a plan together.',
  ],
};

/**
 * Where the randomness comes from.
 *
 * A parameter rather than a direct `Math.random()` call, for the same reason
 * `fetch` is a parameter in `tools/http.ts` and `loadPreferences` is one on the
 * agent: a spec has to be able to assert *which* variant was chosen, and a
 * global it cannot reach turns that assertion into a `toContain` over three
 * strings that would also pass if the picker were broken.
 */
export type RandomSource = () => number;

/** Narrows whatever the classifier said into a language we have copy for. */
export function toRefusalLanguage(value: string | undefined): RefusalLanguage {
  return REFUSAL_LANGUAGES.includes(value as RefusalLanguage)
    ? (value as RefusalLanguage)
    : DEFAULT_REFUSAL_LANGUAGE;
}

/** One of the fixed redirects, in the language the user wrote in. */
export function pickRefusal(
  language: RefusalLanguage,
  random: RandomSource = Math.random,
): string {
  const variants = REFUSALS[language];
  const index = Math.min(
    variants.length - 1,
    Math.max(0, Math.floor(random() * variants.length)),
  );

  return variants[index] as string;
}

/**
 * What the classifier attaches to the `TripWire` it raises.
 *
 * It lives here, in the file both sides already import, because it is the
 * contract between them: `scope-classifier.processor.ts` writes it and
 * `tripwire-stream.ts` reads it back out of the stream several layers later,
 * having passed through Mastra and `@mastra/ai-sdk` untouched. A shape agreed
 * in two places by coincidence is a shape that drifts, and the failure here
 * would be silent — the reader would fall back to the generic refusal and
 * nothing would look broken.
 *
 * It is also persisted: Mastra records tripwire metadata as a span attribute
 * (`tripwireAbort`) on `mastra_ai_spans`. Nothing sensitive belongs in here.
 */
export interface ScopeTripwireMetadata {
  /** Distinguishes this guardrail from any later one raising its own tripwire. */
  category: 'scope';
  language: RefusalLanguage;
  /** The exact text the client is to be shown. */
  refusal: string;
}

/**
 * The refusal used when a tripwire arrives carrying no text of its own.
 *
 * `tripwire-stream.ts` needs something to write, and a tripwire raised by a
 * processor other than ours — or by a future one — would have no `refusal` in
 * its metadata. Streaming nothing at all would leave the client with an empty
 * assistant message and no explanation, which is the one outcome worse than a
 * generic sentence.
 */
export const FALLBACK_REFUSAL: string = REFUSALS[DEFAULT_REFUSAL_LANGUAGE][0]!;
