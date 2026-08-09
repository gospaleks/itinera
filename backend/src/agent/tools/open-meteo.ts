import { z } from 'zod';

import { UpstreamError, requestJson, type ToolHttpDeps } from './http';

/**
 * Open-Meteo clients: geocoding and daily forecast.
 *
 * Two endpoints on two hosts, both keyless and both free for non-commercial use,
 * which is why neither base URL is configuration (docs/03-backend-conventions.md
 * §7.1 — an operator could not be right to point these somewhere else).
 *
 * They are separated from the tool that calls them so the tool file stays about
 * tool concerns — schemas, `toModelOutput`, progress events — and so a spec can
 * exercise the wire format directly.
 */

const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

/**
 * How far ahead Open-Meteo will forecast.
 *
 * Named because the tool advertises it to the model and enforces it before
 * spending a request: a trip three months out is a perfectly reasonable thing to
 * ask about and a forecast for it does not exist, so the honest answer is a
 * refusal rather than whatever the API does with the request.
 */
export const FORECAST_HORIZON_DAYS = 16;

/** The daily variables requested, in the order they are read back. */
const DAILY_VARIABLES = [
  'weather_code',
  'temperature_2m_max',
  'temperature_2m_min',
  'precipitation_sum',
  'precipitation_probability_max',
  'wind_speed_10m_max',
] as const;

/**
 * WMO 4677 weather codes, as Open-Meteo reports them.
 *
 * Kept as a lookup rather than left as a bare integer because the number reaches
 * the model: `weather_code: 61` is something it would have to guess at, while
 * "slight rain" is something it can put in a sentence.
 */
const WEATHER_CODES: Readonly<Record<number, string>> = {
  0: 'clear sky',
  1: 'mainly clear',
  2: 'partly cloudy',
  3: 'overcast',
  45: 'fog',
  48: 'depositing rime fog',
  51: 'light drizzle',
  53: 'moderate drizzle',
  55: 'dense drizzle',
  56: 'light freezing drizzle',
  57: 'dense freezing drizzle',
  61: 'slight rain',
  63: 'moderate rain',
  65: 'heavy rain',
  66: 'light freezing rain',
  67: 'heavy freezing rain',
  71: 'slight snowfall',
  73: 'moderate snowfall',
  75: 'heavy snowfall',
  77: 'snow grains',
  80: 'slight rain showers',
  81: 'moderate rain showers',
  82: 'violent rain showers',
  85: 'slight snow showers',
  86: 'heavy snow showers',
  95: 'thunderstorm',
  96: 'thunderstorm with slight hail',
  99: 'thunderstorm with heavy hail',
};

export function describeWeatherCode(code: number): string {
  return WEATHER_CODES[code] ?? 'unknown conditions';
}

/**
 * A place the geocoder resolved.
 *
 * `admin1` and `country` travel with it because the search is ambiguous far more
 * often than it looks — "Nis" matches two different Serbian settlements and an
 * Iranian one. The tool reports back which it picked so the agent can name it and
 * the user can correct it.
 */
const GeocodingResultSchema = z.object({
  name: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  timezone: z.string().optional(),
  country: z.string().optional(),
  country_code: z.string().optional(),
  admin1: z.string().optional(),
});

// `results` is absent — not empty — when nothing matched.
const GeocodingResponseSchema = z.object({
  results: z.array(GeocodingResultSchema).optional(),
});

export interface ResolvedLocation {
  name: string;
  country: string | null;
  admin1: string | null;
  latitude: number;
  longitude: number;
  timezone: string;
}

/** Resolves a place name, or `null` when the geocoder knows no such place. */
export async function geocodeLocation(
  location: string,
  deps: ToolHttpDeps = {},
  signal?: AbortSignal,
): Promise<ResolvedLocation | null> {
  const url = new URL(GEOCODING_URL);
  url.searchParams.set('name', location);
  url.searchParams.set('count', '1');
  // English place names regardless of the conversation's language: the agent
  // translates for the user, and a fixed language keeps the payload predictable.
  url.searchParams.set('language', 'en');
  url.searchParams.set('format', 'json');

  const body = await requestJson(url, {
    schema: GeocodingResponseSchema,
    signal,
    fetch: deps.fetch,
    timeoutMs: deps.timeoutMs,
  });

  const first = body.results?.[0];

  if (!first) {
    return null;
  }

  return {
    name: first.name,
    country: first.country ?? null,
    admin1: first.admin1 ?? null,
    latitude: first.latitude,
    longitude: first.longitude,
    // The forecast call needs a zone to render local dates in. Falling back to
    // UTC is better than `auto`, which would resolve against the request's own
    // origin — a server in another country — rather than against the place.
    timezone: first.timezone ?? 'UTC',
  };
}

const DailyBlockSchema = z.object({
  time: z.array(z.string()),
  weather_code: z.array(z.number()),
  // Open-Meteo reports a null for a variable it has no value for.
  temperature_2m_max: z.array(z.number().nullable()),
  temperature_2m_min: z.array(z.number().nullable()),
  precipitation_sum: z.array(z.number().nullable()),
  precipitation_probability_max: z.array(z.number().nullable()),
  wind_speed_10m_max: z.array(z.number().nullable()),
});

const ForecastResponseSchema = z.object({
  timezone: z.string().optional(),
  daily: DailyBlockSchema,
});

export interface ForecastDay {
  date: string;
  weatherCode: number;
  weather: string;
  tempMaxC: number | null;
  tempMinC: number | null;
  precipitationMm: number | null;
  precipitationChance: number | null;
  windMaxKph: number | null;
}

export interface ForecastWindow {
  startDate?: string;
  endDate?: string;
}

/** Fetches the daily forecast for a resolved location. */
export async function fetchDailyForecast(
  place: ResolvedLocation,
  window: ForecastWindow,
  deps: ToolHttpDeps = {},
  signal?: AbortSignal,
): Promise<ForecastDay[]> {
  const url = new URL(FORECAST_URL);
  url.searchParams.set('latitude', String(place.latitude));
  url.searchParams.set('longitude', String(place.longitude));
  url.searchParams.set('daily', DAILY_VARIABLES.join(','));
  url.searchParams.set('timezone', place.timezone);

  if (window.startDate && window.endDate) {
    url.searchParams.set('start_date', window.startDate);
    url.searchParams.set('end_date', window.endDate);
  } else {
    url.searchParams.set('forecast_days', String(FORECAST_HORIZON_DAYS));
  }

  const { daily } = await requestJson(url, {
    schema: ForecastResponseSchema,
    signal,
    fetch: deps.fetch,
    timeoutMs: deps.timeoutMs,
  });

  // The response is six parallel arrays that are only meaningful zipped
  // together. A short one would silently drop days rather than fail, so the
  // mismatch is caught here and reported as what it is.
  const length = daily.time.length;
  const ragged = [
    daily.weather_code,
    daily.temperature_2m_max,
    daily.temperature_2m_min,
    daily.precipitation_sum,
    daily.precipitation_probability_max,
    daily.wind_speed_10m_max,
  ].some((series) => series.length !== length);

  if (ragged) {
    throw new UpstreamError(
      'malformed',
      'the forecast arrays did not line up with the dates',
    );
  }

  return daily.time.map((date, index) => {
    const code = daily.weather_code[index] ?? 0;

    return {
      date,
      weatherCode: code,
      weather: describeWeatherCode(code),
      tempMaxC: daily.temperature_2m_max[index] ?? null,
      tempMinC: daily.temperature_2m_min[index] ?? null,
      precipitationMm: daily.precipitation_sum[index] ?? null,
      precipitationChance: daily.precipitation_probability_max[index] ?? null,
      windMaxKph: daily.wind_speed_10m_max[index] ?? null,
    };
  });
}
