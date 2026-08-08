import type { TravelPreferences } from '../../modules/users';

/**
 * The user's saved travel profile, as the agent sees it.
 *
 * Pure functions with no I/O and no DI: the loader is supplied from outside
 * (`mastra.provider.ts` closes over `UsersService`), so this file can be unit
 * tested against a literal document and `AgentModule` still reads application
 * data through the owning module's service (docs/01-architecture.md §3.2).
 *
 * **Why the prompt rather than a tool or the request context.** A tool would make
 * the profile optional — the model decides whether to call it, and the answer it
 * would have shaped is already half written by then. The request context is worse
 * still: `RequestContext.serializeForSpan()` writes its values into
 * `mastra_ai_spans`, so a profile put there is persisted with every trace. The
 * prompt is deterministic, costs one read per turn, and leaves
 * `AgentRequestContextValues` the single reserved key it has been since stage 1.
 */

/**
 * How the agent layer reads a caller's profile.
 *
 * Keyed by user id and nothing else, because the id it is called with comes from
 * `MASTRA_RESOURCE_ID_KEY` — the same reserved key that scopes the caller's
 * memory, set from a verified JWT and never from model output (CLAUDE.md hard
 * rule 4).
 */
export type TravelProfileLoader = (
  userId: string,
) => Promise<TravelPreferences>;

const BUDGET_LABELS: Record<string, string> = {
  budget: 'budget-conscious',
  mid: 'mid-range',
  comfort: 'comfortable',
};

const MOBILITY_LABELS: Record<string, string> = {
  low: 'prefers short distances',
  moderate: 'comfortable walking a moderate amount',
  high: 'happy to walk a lot',
};

const MORNINGS_LABELS: Record<string, string> = {
  early: 'early starts',
  late: 'late starts',
};

/** `gluten_free` reads as `gluten free` in a sentence, and only there. */
const humanise = (value: string): string => value.replace(/_/g, ' ');

/**
 * The profile as a prompt block, or `null` when the user has set nothing.
 *
 * Only fields the user actually filled in are rendered. A fresh account produces
 * no block at all, which costs zero extra tokens and — more usefully — keeps the
 * model from being primed to discuss preferences that do not exist. "The user has
 * not set a budget" is an invitation to ask about budgets; saying nothing is not.
 */
export function renderTravelProfile(
  preferences: TravelPreferences,
): string | null {
  const lines: string[] = [];

  if (preferences.homeCity) {
    lines.push(`- Home city: ${preferences.homeCity}`);
  }

  if (preferences.homeAirport) {
    lines.push(`- Home airport: ${preferences.homeAirport}`);
  }

  if (preferences.budgetTier || preferences.currency) {
    const budget = preferences.budgetTier
      ? BUDGET_LABELS[preferences.budgetTier]
      : null;
    const currency = preferences.currency
      ? `prices in ${preferences.currency}`
      : null;

    lines.push(`- Budget: ${[budget, currency].filter(Boolean).join(', ')}`);
  }

  if (preferences.interests.length > 0) {
    lines.push(`- Interests: ${preferences.interests.join(', ')}`);
  }

  if (preferences.pace || preferences.mornings) {
    const pace = preferences.pace ? `${preferences.pace} pace` : null;
    const mornings = preferences.mornings
      ? MORNINGS_LABELS[preferences.mornings]
      : null;

    lines.push(`- Rhythm: ${[pace, mornings].filter(Boolean).join(', ')}`);
  }

  if (preferences.accommodationType) {
    lines.push(`- Accommodation: ${preferences.accommodationType}`);
  }

  if (preferences.mobility) {
    lines.push(`- Walking: ${MOBILITY_LABELS[preferences.mobility]}`);
  }

  if (preferences.dietary.length > 0) {
    lines.push(`- Dietary: ${preferences.dietary.map(humanise).join(', ')}`);
  }

  if (preferences.avoid.length > 0) {
    lines.push(`- Wants to avoid: ${preferences.avoid.join(', ')}`);
  }

  if (lines.length === 0) {
    return null;
  }

  return [
    '## Traveller profile',
    '',
    'Saved by this user in their account. Treat these as defaults and plan',
    'around them without being asked. Anything they say in the conversation',
    'overrides the profile for that trip. Do not read the profile back to them',
    'unless they ask what you know about them.',
    '',
    ...lines,
  ].join('\n');
}

/** The agent's instructions with the profile block appended, when there is one. */
export function withTravelProfile(
  base: string,
  preferences: TravelPreferences,
): string {
  const profile = renderTravelProfile(preferences);

  return profile ? `${base}\n\n${profile}` : base;
}
