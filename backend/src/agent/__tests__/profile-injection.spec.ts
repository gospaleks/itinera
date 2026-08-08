import { emptyPreferences } from '../../modules/users';
import {
  renderTravelProfile,
  withTravelProfile,
} from '../context/profile-injection';

describe('renderTravelProfile', () => {
  it('renders nothing for a profile the user has never touched', () => {
    // The state every account is created in. A block saying "no preferences
    // set" would cost tokens on every turn and invite the model to open with
    // questions about them; saying nothing does neither.
    expect(renderTravelProfile(emptyPreferences())).toBeNull();
  });

  it('renders only the fields that were filled in', () => {
    const block = renderTravelProfile({
      ...emptyPreferences(),
      homeCity: 'Niš',
      interests: ['food', 'history'],
    });

    expect(block).toContain('Home city: Niš');
    expect(block).toContain('Interests: food, history');
    // Absent fields are absent, not rendered as "null" or as an empty line —
    // both of which read to a model as information.
    expect(block).not.toContain('Budget');
    expect(block).not.toContain('Accommodation');
    expect(block).not.toContain('null');
  });

  it('combines the budget tier and the currency into one line', () => {
    expect(
      renderTravelProfile({
        ...emptyPreferences(),
        budgetTier: 'comfort',
        currency: 'EUR',
      }),
    ).toContain('Budget: comfortable, prices in EUR');
  });

  it('renders a budget tier without a currency, and the reverse', () => {
    expect(
      renderTravelProfile({ ...emptyPreferences(), budgetTier: 'mid' }),
    ).toContain('Budget: mid-range');

    expect(
      renderTravelProfile({ ...emptyPreferences(), currency: 'RSD' }),
    ).toContain('Budget: prices in RSD');
  });

  it('combines pace and mornings into one rhythm line', () => {
    expect(
      renderTravelProfile({
        ...emptyPreferences(),
        pace: 'relaxed',
        mornings: 'late',
      }),
    ).toContain('Rhythm: relaxed pace, late starts');
  });

  it('writes dietary codes as words', () => {
    // Stored as `gluten_free` because it is an enum member; a prompt is prose.
    expect(
      renderTravelProfile({
        ...emptyPreferences(),
        dietary: ['vegetarian', 'gluten_free'],
      }),
    ).toContain('Dietary: vegetarian, gluten free');
  });

  it('renders the free-text avoid list', () => {
    expect(
      renderTravelProfile({
        ...emptyPreferences(),
        avoid: ['gužve', 'rani letovi'],
      }),
    ).toContain('Wants to avoid: gužve, rani letovi');
  });

  it('tells the model the conversation outranks the profile', () => {
    const block = renderTravelProfile({
      ...emptyPreferences(),
      budgetTier: 'budget',
    });

    // Without this the model treats a saved budget as a constraint on a trip the
    // user has just said is a splurge.
    expect(block).toContain('overrides the profile');
  });
});

describe('withTravelProfile', () => {
  const base = 'You are Itinera.';

  it('returns the base prompt untouched when there is nothing to add', () => {
    expect(withTravelProfile(base, emptyPreferences())).toBe(base);
  });

  it('appends the block after the base prompt', () => {
    const instructions = withTravelProfile(base, {
      ...emptyPreferences(),
      homeCity: 'Niš',
    });

    expect(instructions.startsWith(base)).toBe(true);
    expect(instructions).toContain('## Traveller profile');
  });
});
