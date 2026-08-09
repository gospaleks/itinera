import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

import { describeUpstreamFailure, type ToolHttpDeps } from './http';
import {
  FORECAST_HORIZON_DAYS,
  fetchDailyForecast,
  geocodeLocation,
} from './open-meteo';
import { emitProgress } from './progress';

/** The tool's id, and the key it is registered under. */
export const GET_WEATHER_FORECAST_TOOL_ID = 'get_weather_forecast';

const InputSchema = z.object({
  location: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .describe(
      'City or place name, for example "Rome", "Niš" or "Kyoto, Japan". ' +
        'Add the country when the name is ambiguous.',
    ),
  startDate: z.iso
    .date()
    .optional()
    .describe('First day of the trip, YYYY-MM-DD. Defaults to today.'),
  endDate: z.iso
    .date()
    .optional()
    .describe('Last day of the trip, YYYY-MM-DD.'),
});

const LocationSchema = z.object({
  name: z.string(),
  country: z.string().nullable(),
  admin1: z.string().nullable(),
  latitude: z.number(),
  longitude: z.number(),
  timezone: z.string(),
});

const DaySchema = z.object({
  date: z.string(),
  weatherCode: z.number(),
  weather: z.string(),
  tempMaxC: z.number().nullable(),
  tempMinC: z.number().nullable(),
  precipitationMm: z.number().nullable(),
  precipitationChance: z.number().nullable(),
  windMaxKph: z.number().nullable(),
});

/**
 * One dense shape, whether the lookup worked or not.
 *
 * The same decision the travel profile made (CLAUDE.md §4.5.28): every field is
 * always present, an unset scalar is `null` and an unset list is `[]`. A
 * discriminated union would be the obvious alternative and would force every
 * reader — including `toModelOutput` — to narrow before touching anything, for
 * no gain over reading `ok`.
 */
const OutputSchema = z.object({
  ok: z.boolean(),
  /** Why it failed, in a sentence the agent can say. `null` when `ok`. */
  reason: z.string().nullable(),
  location: LocationSchema.nullable(),
  days: z.array(DaySchema),
});

/** What the tool returns, and what a UI consuming the stream receives. */
export type WeatherForecastOutput = z.infer<typeof OutputSchema>;

type WeatherOutput = WeatherForecastOutput;

const failure = (reason: string): WeatherOutput => ({
  ok: false,
  reason,
  location: null,
  days: [],
});

const utcDay = (date: Date): number =>
  Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());

const DAY_MS = 86_400_000;

/**
 * Rejects a window the forecast cannot cover, before spending a request.
 *
 * A trip planned three months out is an entirely reasonable question and there
 * is no forecast for it. Answering "I can only see 16 days ahead" is the honest
 * result; letting the request through would either return today's 16 days as if
 * they were the trip's, or produce an upstream 400 that says nothing useful.
 */
function checkWindow(
  start: string | undefined,
  end: string | undefined,
  now: Date,
): string | null {
  if (start && end && start > end) {
    return 'The start date is after the end date.';
  }

  const furthest = end ?? start;

  if (!furthest) {
    return null;
  }

  const daysAhead = Math.round(
    (Date.parse(`${furthest}T00:00:00Z`) - utcDay(now)) / DAY_MS,
  );

  if (daysAhead > FORECAST_HORIZON_DAYS) {
    return (
      `Forecasts only reach ${FORECAST_HORIZON_DAYS} days ahead, and ${furthest} ` +
      'is beyond that. Typical weather for the season is the best available answer.'
    );
  }

  return null;
}

const formatDay = (day: WeatherOutput['days'][number]): string => {
  const range =
    day.tempMinC !== null && day.tempMaxC !== null
      ? `${Math.round(day.tempMinC)}–${Math.round(day.tempMaxC)}°C`
      : 'temperature n/a';

  const rain =
    day.precipitationMm !== null
      ? `${day.precipitationMm} mm${
          day.precipitationChance !== null
            ? ` (${day.precipitationChance}%)`
            : ''
        }`
      : 'n/a';

  const wind =
    day.windMaxKph !== null ? `${Math.round(day.windMaxKph)} km/h` : 'n/a';

  return `${day.date}  ${day.weather}, ${range}, rain ${rain}, wind ${wind}`;
};

/**
 * Daily weather forecast for a place, by name.
 *
 * Takes a place name rather than coordinates on purpose. The model does know
 * roughly where Rome is, but it is guessing, and it guesses worse the smaller
 * the town — while a wrong coordinate produces a confident forecast for the
 * wrong valley rather than an error. Geocoding also yields the location's
 * timezone, which the forecast needs to put days in local time; `timezone=auto`
 * would resolve against this server's location instead.
 *
 * Phase 3 introduces geocoding over MCP (Mapbox). This tool stays native and
 * deliberately simple: it is the control group the MCP comparison is measured
 * against (docs/plans/02-agent-core.md §4.4), so the transport is the only
 * variable that changes.
 */
export function createWeatherForecastTool(deps: ToolHttpDeps = {}) {
  const now = deps.now ?? (() => new Date());

  return createTool({
    id: GET_WEATHER_FORECAST_TOOL_ID,
    description:
      'Daily weather forecast for a city or place, up to ' +
      `${FORECAST_HORIZON_DAYS} days ahead. Use it when the weather affects a plan — ` +
      'what to pack, whether an outdoor activity works on a given day. It cannot ' +
      'answer about dates further ahead than that, and it reports which place it ' +
      'resolved so an ambiguous name can be corrected.',
    inputSchema: InputSchema,
    outputSchema: OutputSchema,
    execute: async (
      { location, startDate, endDate },
      { writer, abortSignal },
    ) => {
      // Open-Meteo needs both bounds or neither; one date alone means one day.
      const start = startDate ?? endDate;
      const end = endDate ?? startDate;

      const windowProblem = checkWindow(start, end, now());

      if (windowProblem) {
        await emitProgress(writer, {
          tool: GET_WEATHER_FORECAST_TOOL_ID,
          status: 'failed',
          label: 'Outside the forecast range',
        });

        return failure(windowProblem);
      }

      try {
        await emitProgress(writer, {
          tool: GET_WEATHER_FORECAST_TOOL_ID,
          status: 'geocoding',
          label: `Locating ${location}`,
        });

        const place = await geocodeLocation(location, deps, abortSignal);

        if (!place) {
          await emitProgress(writer, {
            tool: GET_WEATHER_FORECAST_TOOL_ID,
            status: 'failed',
            label: `No place called ${location}`,
          });

          return failure(
            `No place called "${location}" could be found. A country or region alongside the name usually resolves it.`,
          );
        }

        await emitProgress(writer, {
          tool: GET_WEATHER_FORECAST_TOOL_ID,
          status: 'fetching',
          label: `Fetching the forecast for ${place.name}`,
        });

        const days = await fetchDailyForecast(
          place,
          { startDate: start, endDate: end },
          deps,
          abortSignal,
        );

        await emitProgress(writer, {
          tool: GET_WEATHER_FORECAST_TOOL_ID,
          status: 'done',
          label: `Forecast for ${place.name}`,
        });

        return { ok: true, reason: null, location: place, days };
      } catch (error) {
        // Never rethrown: this runs inside a response that has already begun
        // streaming, where an exception truncates the reply instead of
        // producing the error envelope. See `UpstreamError` in ./http.
        await emitProgress(writer, {
          tool: GET_WEATHER_FORECAST_TOOL_ID,
          status: 'failed',
          label: 'Forecast lookup failed',
        });

        return failure(describeUpstreamFailure(error, 'weather'));
      }
    },
    /**
     * The model gets a compact table; the full payload stays on the tool result
     * for the UI stream. Sixteen days of eight numeric fields is a lot of JSON
     * to re-read on every subsequent turn of the conversation.
     */
    toModelOutput: (output: WeatherOutput) => {
      if (!output.ok || !output.location) {
        return {
          type: 'text' as const,
          value: output.reason ?? 'No forecast.',
        };
      }

      const { name, country, admin1, timezone } = output.location;
      const where = [name, admin1, country].filter(Boolean).join(', ');

      return {
        type: 'text' as const,
        value: [`${where} (${timezone})`, ...output.days.map(formatDay)].join(
          '\n',
        ),
      };
    },
  });
}
