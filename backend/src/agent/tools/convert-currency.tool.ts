import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

import { CurrencyCodeSchema } from '../../modules/users';
import { fetchRate } from './frankfurter';
import {
  UpstreamError,
  describeUpstreamFailure,
  type ToolHttpDeps,
} from './http';
import { emitProgress } from './progress';

/** The tool's id, and the key it is registered under. */
export const CONVERT_CURRENCY_TOOL_ID = 'convert_currency';

const InputSchema = z.object({
  amount: z
    .number()
    .positive()
    .finite()
    .describe('How much to convert, in the source currency.'),
  // Reused rather than rewritten: this is the ISO 4217 check the travel profile
  // already validates its default currency with, and it carries the Zod 4
  // ordering fix (normalise, then check) that a fresh one would get wrong —
  // `.regex(...).toUpperCase()` rejects the lower-case input it was meant to
  // repair (docs/03-backend-conventions.md §3). A model writing `eur` is
  // therefore accepted.
  from: CurrencyCodeSchema.describe('ISO 4217 code to convert from, e.g. EUR.'),
  to: CurrencyCodeSchema.describe('ISO 4217 code to convert to, e.g. RSD.'),
  date: z.iso
    .date()
    .optional()
    .describe(
      'YYYY-MM-DD for a historical rate. Omit for the most recent rate.',
    ),
});

/** Dense, like the weather tool's — see the note there. */
const OutputSchema = z.object({
  ok: z.boolean(),
  reason: z.string().nullable(),
  amount: z.number().nullable(),
  from: z.string().nullable(),
  to: z.string().nullable(),
  rate: z.number().nullable(),
  result: z.number().nullable(),
  /** The date the rate is actually for. */
  date: z.string().nullable(),
  /** The date that was asked for, when one was. */
  requestedDate: z.string().nullable(),
});

/** What the tool returns, and what a UI consuming the stream receives. */
export type ConvertCurrencyOutput = z.infer<typeof OutputSchema>;

type CurrencyOutput = ConvertCurrencyOutput;

const failure = (
  reason: string,
  requestedDate: string | null,
): CurrencyOutput => ({
  ok: false,
  reason,
  amount: null,
  from: null,
  to: null,
  rate: null,
  result: null,
  date: null,
  requestedDate,
});

/**
 * Converts an amount between currencies at a published reference rate.
 *
 * The arithmetic is ours because the API has no `amount` parameter, which is the
 * better side of that trade: the payload keeps full precision and rounding
 * happens once, in the text handed to the model.
 *
 * No nearest-business-day search is implemented. The service already rolls back
 * to the last published figure when asked about a day it has none for and says
 * which day it used, so the tool's job is to *surface* that — `date` against
 * `requestedDate` — rather than to repeat the search and disagree with it.
 */
export function createConvertCurrencyTool(deps: ToolHttpDeps = {}) {
  return createTool({
    id: CONVERT_CURRENCY_TOOL_ID,
    description:
      'Convert an amount between currencies at a published reference rate, ' +
      'either the latest or for a specific past date. Use it for budgeting and ' +
      'price comparisons. It reports the date the rate is actually for, which ' +
      'may be earlier than the date requested when markets were closed.',
    inputSchema: InputSchema,
    outputSchema: OutputSchema,
    execute: async ({ amount, from, to, date }, { writer, abortSignal }) => {
      const requestedDate = date ?? null;

      // Not a conversion, and no reason to spend a request finding that out.
      if (from === to) {
        return {
          ok: true,
          reason: null,
          amount,
          from,
          to,
          rate: 1,
          result: amount,
          date: requestedDate,
          requestedDate,
        };
      }

      try {
        await emitProgress(writer, {
          tool: CONVERT_CURRENCY_TOOL_ID,
          status: 'fetching',
          label: `Converting ${from} to ${to}`,
        });

        const quote = await fetchRate(from, to, date, deps, abortSignal);

        if (!quote) {
          await emitProgress(writer, {
            tool: CONVERT_CURRENCY_TOOL_ID,
            status: 'failed',
            label: `No ${from}/${to} rate`,
          });

          return failure(
            `No published ${from} to ${to} rate was available.`,
            requestedDate,
          );
        }

        await emitProgress(writer, {
          tool: CONVERT_CURRENCY_TOOL_ID,
          status: 'done',
          label: `${from} to ${to} at ${quote.rate}`,
        });

        return {
          ok: true,
          reason: null,
          amount,
          from,
          to,
          rate: quote.rate,
          result: amount * quote.rate,
          date: quote.date,
          requestedDate,
        };
      } catch (error) {
        await emitProgress(writer, {
          tool: CONVERT_CURRENCY_TOOL_ID,
          status: 'failed',
          label: 'Rate lookup failed',
        });

        // 422 is how the service reports a currency code it does not know, and
        // 404 a date it has no data for. Both are the user's question being
        // answerable-in-principle but wrong in detail, so they get a reason that
        // says what to change rather than the generic upstream-failed sentence.
        if (error instanceof UpstreamError && error.kind === 'http') {
          if (error.status === 422) {
            return failure(
              `"${from}" or "${to}" is not a currency code this service publishes rates for.`,
              requestedDate,
            );
          }

          if (error.status === 404) {
            return failure(
              `No ${from} to ${to} rate is published for ${date ?? 'that date'}.`,
              requestedDate,
            );
          }
        }

        return failure(
          describeUpstreamFailure(error, 'exchange rate'),
          requestedDate,
        );
      }
    },
    toModelOutput: (output: CurrencyOutput) => {
      if (!output.ok || output.result === null) {
        return {
          type: 'text' as const,
          value: output.reason ?? 'No conversion available.',
        };
      }

      const stale =
        output.requestedDate && output.requestedDate !== output.date
          ? ` — no rate was published on ${output.requestedDate}, so this is the most recent one before it`
          : '';

      return {
        type: 'text' as const,
        value:
          `${output.amount} ${output.from} = ${output.result.toFixed(2)} ${output.to} ` +
          `(rate ${output.rate}${output.date ? `, ${output.date}` : ''})${stale}`,
      };
    },
  });
}
