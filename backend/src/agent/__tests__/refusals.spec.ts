import {
  DEFAULT_REFUSAL_LANGUAGE,
  FALLBACK_REFUSAL,
  REFUSAL_LANGUAGES,
  pickRefusal,
  toRefusalLanguage,
} from '../guardrails';

describe('refusals', () => {
  describe('toRefusalLanguage', () => {
    it('keeps a language there is copy for', () => {
      expect(toRefusalLanguage('sr')).toBe('sr');
      expect(toRefusalLanguage('en')).toBe('en');
    });

    it('falls back for anything else', () => {
      // The classifier is a language model told to answer `sr` or `en`, so
      // every one of these is a thing it will eventually do. None of them may
      // produce an undefined lookup and a blank refusal.
      for (const value of ['de', 'SR', 'serbian', '', undefined]) {
        expect(toRefusalLanguage(value)).toBe(DEFAULT_REFUSAL_LANGUAGE);
      }
    });
  });

  describe('pickRefusal', () => {
    it('answers in the language it was given', () => {
      // Not a test of the prose: it is the assertion that the two tables are
      // actually different, which a copy-paste would silently undo.
      expect(pickRefusal('sr', () => 0)).not.toBe(pickRefusal('en', () => 0));
      expect(pickRefusal('sr', () => 0)).toMatch(/putovanj/i);
    });

    it('varies with the random source', () => {
      const variants = new Set(
        [0, 0.5, 0.99].map((value) => pickRefusal('en', () => value)),
      );

      // Three distinct variants, so a user who wanders off topic twice does not
      // get the identical string back and conclude they hit a canned wall.
      expect(variants.size).toBe(3);
    });

    it('stays in range at both ends', () => {
      // `Math.random()` is documented as [0, 1), but the source is injectable
      // and a caller could hand over anything. An out-of-range index would
      // return `undefined` and stream the word "undefined" at the user.
      for (const language of REFUSAL_LANGUAGES) {
        for (const value of [-1, 0, 0.999999, 1, 42]) {
          expect(typeof pickRefusal(language, () => value)).toBe('string');
          expect(pickRefusal(language, () => value).length).toBeGreaterThan(20);
        }
      }
    });

    it('names something the agent can actually do', () => {
      // Every variant has to redirect, not just decline — a bare "I can't help"
      // leaves the user to guess where the boundary is, and guessing wrong
      // earns them a second refusal.
      for (const language of REFUSAL_LANGUAGES) {
        for (const value of [0, 0.5, 0.99]) {
          expect(pickRefusal(language, () => value)).toMatch(
            /itinerar|plan|destinacij|destination|currency|valut|weather|vreme|forecast|prognoz/i,
          );
        }
      }
    });
  });

  it('has a fallback for a tripwire that carries no text', () => {
    expect(FALLBACK_REFUSAL.length).toBeGreaterThan(20);
  });
});
