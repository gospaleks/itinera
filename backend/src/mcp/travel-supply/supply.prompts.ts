import type { MCPServerPrompts } from '@mastra/mcp';
import type { Prompt, PromptMessage } from '@modelcontextprotocol/sdk/types.js';

import { CHOOSE_STAY_PROMPT } from './travel-supply.constants';

/**
 * The supply server's one reusable prompt template.
 *
 * The third MCP primitive on a second server, and the same caveat applies as on
 * `profile.prompts.ts`: this is not the agent's system prompt. It is a template
 * a *client* offers its user — the "slash commands" of MCP — which the client
 * fills in and sends as an ordinary message. Nothing in `src/` reads it.
 *
 * **What it is for is the phase's own subject.** Over MCP a search cannot pause
 * (decision 4.4), so a third-party client asking for stays gets a list back and
 * has to present it and wait *itself*. This prompt is where that instruction
 * lives: it is the selection pattern expressed as guidance, for the transport
 * that cannot express it as a mechanism. That asymmetry is the thing the thesis
 * points at, so making it visible in the protocol surface is worth one prompt.
 *
 * Two shipped-API facts, both inherited from `profile.prompts.ts` where they
 * were read out of the bundle rather than the documentation, and both of which
 * would compile while behaving wrongly:
 *
 * 1. **`getPromptMessages` returns a bare `PromptMessage[]`**, not
 *    `{ prompt, messages }`. The `description` a client sees comes from
 *    `listPrompts`.
 * 2. **`listPrompts` is called once and cached** (`definedPrompts`,
 *    `@mastra/mcp/dist/index.js:35448`), so this list is a module constant. A
 *    per-call list would suggest a dynamic set the server then never re-reads.
 *
 * No `version` field: deprecated in 1.15.0 and never sent over the wire. A
 * second version of a prompt gets a second name.
 */

const PROMPTS: Prompt[] = [
  {
    name: CHOOSE_STAY_PROMPT,
    title: 'Choose where to stay',
    description:
      'Search the simulated catalogue for somewhere to stay and present the ' +
      'options for the traveller to pick from, rather than choosing for them.',
    arguments: [
      {
        name: 'destination',
        description: 'Which city or town, e.g. "Lisbon" or "Niš".',
        required: true,
      },
      {
        name: 'dates',
        description:
          'When and for how long, in whatever form the traveller has it — ' +
          '"10–13 October", "three nights in May".',
        required: false,
      },
      {
        name: 'budget',
        description:
          'Roughly what they want to spend per night, and in what currency.',
        required: false,
      },
      {
        name: 'style',
        description:
          'What sort of place, and anything that matters about it: "quiet ' +
          'apartment near the old town", "hostel, walking distance to the station".',
        required: false,
      },
    ],
  },
];

/**
 * A prompt argument as text, or the empty string.
 *
 * Arguments arrive as `any` from the MCP layer and are strings on the wire, but
 * nothing in the protocol stops a client sending an object — and `String()`
 * would render that as `[object Object]` in a message a person then reads.
 */
const text = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

/** `undefined` renders as nothing rather than as the string "undefined". */
const optional = (label: string, value: unknown): string => {
  const rendered = text(value);

  return rendered.length > 0 ? `\n\n${label}: ${rendered}` : '';
};

function chooseStay(args: Record<string, unknown>): string {
  return (
    `Find me somewhere to stay in ${text(args.destination)}.` +
    optional('When', args.dates) +
    optional('Budget', args.budget) +
    optional('What I want', args.style) +
    '\n\nShow me the options side by side with their prices and ' +
    'neighbourhoods, including any that are over budget or unavailable, and ' +
    'let me pick — do not choose for me. The prices are simulated, so say so.'
  );
}

export function createTravelSupplyPrompts(): MCPServerPrompts {
  return {
    listPrompts: () => Promise.resolve(PROMPTS),

    getPromptMessages: ({ args }) => {
      // Required arguments are checked by the server against `prompt.arguments`
      // before this runs (`@mastra/mcp/dist/index.js:35485-35491`), so a missing
      // `destination` never reaches here as `undefined`. And there is one
      // prompt, so `name` is not branched on — a second prompt reintroduces the
      // switch `profile.prompts.ts` has.
      const values: Record<string, unknown> =
        (args as Record<string, unknown> | undefined) ?? {};

      const messages: PromptMessage[] = [
        { role: 'user', content: { type: 'text', text: chooseStay(values) } },
      ];

      return Promise.resolve(messages);
    },
  };
}
