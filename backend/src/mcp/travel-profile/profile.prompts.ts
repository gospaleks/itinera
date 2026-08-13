import type { MCPServerPrompts } from '@mastra/mcp';
import type { Prompt, PromptMessage } from '@modelcontextprotocol/sdk/types.js';

import {
  PLAN_TRIP_PROMPT,
  REFINE_ITINERARY_PROMPT,
} from './travel-profile.constants';

/**
 * The server's reusable prompt templates.
 *
 * The third MCP primitive, and the one whose purpose is easiest to mistake:
 * these are not the agent's system prompt. They are templates a *client* offers
 * its user — the "slash commands" of MCP — which the client fills in and sends
 * as an ordinary message. Nothing in `src/` reads them; the agent's own
 * instructions live in `agent/agents/travel.agent.ts` and are unaffected.
 *
 * Two facts about the shipped API had to be read out of the bundle rather than
 * the documentation, and both would have compiled while behaving wrongly:
 *
 * 1. **`getPromptMessages` returns a bare `PromptMessage[]`.** The reference
 *    shipped with the package (`dist/docs/references/reference-tools-mcp-server.md:693`)
 *    says `{ prompt, messages }`; the installed `.d.ts` and the handler at
 *    `dist/index.js:35495` say otherwise. The `description` a client sees comes
 *    from the entry in `listPrompts`, not from here.
 * 2. **`listPrompts` is called once and cached** (`definedPrompts`,
 *    `dist/index.js:35448`), which is why this list is a module constant rather
 *    than something built per call — a per-call list would create the impression
 *    of a dynamic set that the server would then never re-read.
 *
 * No `version` field, though `MastraPrompt` offers one: it is deprecated in
 * 1.15.0 and never travels over the wire, so it would be versioning that no
 * client can observe. A second version of a prompt gets a second name.
 */

const PROMPTS: Prompt[] = [
  {
    name: PLAN_TRIP_PROMPT,
    title: 'Plan a trip',
    description:
      'Start planning a trip to a destination, using the traveller’s saved ' +
      'profile for anything not stated.',
    arguments: [
      {
        name: 'destination',
        description: 'Where the trip is to, e.g. "Rome" or "northern Italy".',
        required: true,
      },
      {
        name: 'dates',
        description:
          'When, in whatever form the traveller has it — "12–16 September", ' +
          '"a long weekend in May", "sometime this autumn".',
        required: false,
      },
      {
        name: 'notes',
        description:
          'Anything specific about this trip that the saved profile would not ' +
          'know: who is coming, the occasion, a fixed budget.',
        required: false,
      },
    ],
  },
  {
    name: REFINE_ITINERARY_PROMPT,
    title: 'Refine an itinerary',
    description:
      'Ask for a change to an itinerary that already exists, keeping the rest ' +
      'of it intact.',
    arguments: [
      {
        name: 'change',
        description:
          'What should be different, e.g. "day two is too packed" or ' +
          '"swap the museum for something outdoors".',
        required: true,
      },
      {
        name: 'itinerary',
        description:
          'The itinerary to change. Omit it when the conversation already ' +
          'contains the plan being discussed.',
        required: false,
      },
    ],
  },
];

/**
 * A prompt argument as text, or the empty string.
 *
 * Prompt arguments arrive as `any` from the MCP layer and are strings on the
 * wire, but nothing in the protocol stops a client sending an object — and
 * `String()` would render that as `[object Object]` in a message a person then
 * reads. Narrowing here means a malformed argument disappears rather than
 * appearing as noise.
 */
const text = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

/** `undefined` renders as nothing rather than as the string "undefined". */
const optional = (label: string, value: unknown): string => {
  const rendered = text(value);

  return rendered.length > 0 ? `\n\n${label}: ${rendered}` : '';
};

function planTrip(args: Record<string, unknown>): string {
  return (
    `Plan a trip to ${text(args.destination)}.` +
    optional('When', args.dates) +
    optional('For this trip specifically', args.notes) +
    '\n\nUse my saved profile for anything I have not said here, and tell me ' +
    'where the plan follows a preference rather than something I asked for.'
  );
}

function refineItinerary(args: Record<string, unknown>): string {
  return (
    `Change this itinerary: ${text(args.change)}` +
    optional('The itinerary', args.itinerary) +
    '\n\nKeep everything I have not asked you to change, and say what moved as ' +
    'a result.'
  );
}

export function createTravelProfilePrompts(): MCPServerPrompts {
  return {
    listPrompts: () => Promise.resolve(PROMPTS),

    getPromptMessages: ({ name, args }) => {
      // Required arguments are checked by the server against `prompt.arguments`
      // before this runs (`dist/index.js:35485-35491`), so a missing
      // `destination` never reaches here as `undefined`.
      const values: Record<string, unknown> =
        (args as Record<string, unknown> | undefined) ?? {};

      const text =
        name === PLAN_TRIP_PROMPT ? planTrip(values) : refineItinerary(values);

      const messages: PromptMessage[] = [
        { role: 'user', content: { type: 'text', text } },
      ];

      return Promise.resolve(messages);
    },
  };
}
