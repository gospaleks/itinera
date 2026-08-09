import {
  FORECAST_HORIZON_DAYS,
  GET_WEATHER_FORECAST_TOOL_ID,
  createWeatherForecastTool,
  type WeatherForecastOutput,
} from '../tools';
import {
  fixedClock,
  recordProgress,
  runTool,
  stubFetch,
  type StubbedResponse,
} from './stub-fetch';

/** Frozen so the horizon check is a fact rather than a function of the calendar. */
const TODAY = '2026-08-09T10:00:00Z';
const now = fixedClock(TODAY);

const NIS = {
  results: [
    {
      name: 'Niš',
      latitude: 43.32472,
      longitude: 21.90333,
      timezone: 'Europe/Belgrade',
      country: 'Serbia',
      country_code: 'RS',
      admin1: 'Central Serbia',
    },
    // The geocoder is ambiguous far more often than it looks: there is a second
    // Niš in Raški Okrug. Included so a spec can prove which one is taken.
    {
      name: 'Niš',
      latitude: 43.02506,
      longitude: 20.59824,
      timezone: 'Europe/Belgrade',
      country: 'Serbia',
      admin1: 'Central Serbia',
    },
  ],
};

const FORECAST = {
  timezone: 'Europe/Belgrade',
  daily: {
    time: ['2026-08-10', '2026-08-11'],
    weather_code: [0, 61],
    temperature_2m_max: [31.4, 24.8],
    temperature_2m_min: [17.2, 15.9],
    precipitation_sum: [0, 4.2],
    precipitation_probability_max: [5, 60],
    wind_speed_10m_max: [12.3, 19.7],
  },
};

const run = (
  responses: StubbedResponse[],
  input: Record<string, unknown> = { location: 'Nis' },
) => {
  const http = stubFetch(responses);
  const progress = recordProgress();
  const tool = createWeatherForecastTool({ fetch: http.fetch, now });

  return {
    http,
    progress,
    tool,
    result: runTool<WeatherForecastOutput>(tool, input, {
      writer: progress.writer,
    }),
  };
};

describe('get_weather_forecast', () => {
  it('is registered under the id the agent and the stream use', () => {
    expect(createWeatherForecastTool().id).toBe(GET_WEATHER_FORECAST_TOOL_ID);
    expect(GET_WEATHER_FORECAST_TOOL_ID).toBe('get_weather_forecast');
  });

  describe('a successful lookup', () => {
    it('geocodes the name, then fetches the forecast for those coordinates', async () => {
      const { http, result } = run([{ body: NIS }, { body: FORECAST }]);
      const output = await result;

      expect(output.ok).toBe(true);
      expect(output.reason).toBeNull();

      const [geocoding, forecast] = http.calls;

      expect(geocoding?.searchParams.get('name')).toBe('Nis');
      expect(forecast?.searchParams.get('latitude')).toBe('43.32472');
      expect(forecast?.searchParams.get('longitude')).toBe('21.90333');
    });

    it('forecasts in the location’s own timezone, not the server’s', async () => {
      // `timezone=auto` would resolve against wherever this process runs, so a
      // Serbian user asking about Kyoto would get days sliced at Belgrade
      // midnight. The regression is silent — the numbers still look plausible.
      const { http, result } = run([{ body: NIS }, { body: FORECAST }]);
      await result;

      expect(http.calls[1]?.searchParams.get('timezone')).toBe(
        'Europe/Belgrade',
      );
    });

    it('reports which place it resolved, so an ambiguous name can be corrected', async () => {
      const { result } = run([{ body: NIS }, { body: FORECAST }]);
      const output = await result;

      // The first result wins, and the agent is told enough to name it — there
      // is a second Niš in the payload and the user may have meant that one.
      expect(output.location).toMatchObject({
        name: 'Niš',
        country: 'Serbia',
        admin1: 'Central Serbia',
        latitude: 43.32472,
      });
    });

    it('turns WMO codes into words the model can put in a sentence', async () => {
      const { result } = run([{ body: NIS }, { body: FORECAST }]);
      const { days } = await result;

      expect(days).toHaveLength(2);
      expect(days[0]).toMatchObject({
        date: '2026-08-10',
        weatherCode: 0,
        weather: 'clear sky',
        tempMaxC: 31.4,
        tempMinC: 17.2,
        precipitationChance: 5,
      });
      // 61 is "slight rain"; left as a bare integer the model would guess.
      expect(days[1]?.weather).toBe('slight rain');
    });

    it('asks for an explicit window only when the caller gave one', async () => {
      const { http, result } = run([{ body: NIS }, { body: FORECAST }], {
        location: 'Nis',
        startDate: '2026-08-10',
        endDate: '2026-08-11',
      });
      await result;

      const forecast = http.calls[1];

      expect(forecast?.searchParams.get('start_date')).toBe('2026-08-10');
      expect(forecast?.searchParams.get('end_date')).toBe('2026-08-11');
      expect(forecast?.searchParams.get('forecast_days')).toBeNull();
    });

    it('treats a single date as a one-day window', async () => {
      // Open-Meteo needs both bounds or neither. Sending only `start_date`
      // would be rejected upstream; sending neither would silently return the
      // next 16 days as if they were the day asked about.
      const { http, result } = run([{ body: NIS }, { body: FORECAST }], {
        location: 'Nis',
        startDate: '2026-08-12',
      });
      await result;

      expect(http.calls[1]?.searchParams.get('end_date')).toBe('2026-08-12');
    });
  });

  describe('when it cannot answer', () => {
    it('refuses a date beyond the horizon without spending a request', async () => {
      const { http, result } = run([], {
        location: 'Rome',
        startDate: '2027-03-15',
      });
      const output = await result;

      expect(output.ok).toBe(false);
      expect(output.reason).toContain(String(FORECAST_HORIZON_DAYS));
      // The point of checking before calling: a trip three months out is a
      // reasonable question with no forecast, and the honest answer costs
      // nothing. Any HTTP call here would be waste.
      expect(http.calls).toHaveLength(0);
    });

    it('accepts the last day inside the horizon', async () => {
      // The boundary itself must not be rejected, or the tool quietly loses a
      // day of its advertised range.
      const { result } = run([{ body: NIS }, { body: FORECAST }], {
        location: 'Nis',
        startDate: '2026-08-25',
        endDate: '2026-08-25',
      });

      expect((await result).ok).toBe(true);
    });

    it('rejects a window that runs backwards', async () => {
      const { result } = run([], {
        location: 'Nis',
        startDate: '2026-08-12',
        endDate: '2026-08-10',
      });

      expect((await result).reason).toContain('after the end date');
    });

    it('says so when the geocoder knows no such place, and does not forecast', async () => {
      // `results` is absent rather than empty when nothing matched.
      const { http, result } = run([{ body: {} }]);
      const output = await result;

      expect(output.ok).toBe(false);
      expect(output.reason).toContain('Nis');
      expect(http.calls).toHaveLength(1);
    });

    it('survives an upstream 503 rather than throwing', async () => {
      // This runs inside a response that has already begun streaming, where a
      // throw truncates the reply and cannot reach the error envelope
      // (CLAUDE.md §4.5.17). Failing softly is the whole contract.
      const { result } = run([{ body: NIS }, { status: 503, body: {} }]);
      const output = await result;

      expect(output.ok).toBe(false);
      expect(output.reason).toContain('503');
      expect(output.days).toEqual([]);
    });

    it('survives a network failure', async () => {
      const { result } = run([{ networkError: true }]);

      expect((await result).ok).toBe(false);
    });

    it('rejects a payload whose parallel arrays do not line up', async () => {
      // Six arrays are only meaningful zipped. A short one would drop days
      // silently, which is worse than reporting that the shape changed.
      const { result } = run([
        { body: NIS },
        {
          body: {
            daily: { ...FORECAST.daily, temperature_2m_max: [31.4] },
          },
        },
      ]);
      const output = await result;

      expect(output.ok).toBe(false);
      expect(output.days).toEqual([]);
    });

    it('rejects a response that is not JSON at all', async () => {
      const { result } = run([{ text: '<html>maintenance</html>' }]);

      expect((await result).ok).toBe(false);
    });
  });

  describe('what the model is shown', () => {
    it('is a compact summary, while the full payload stays on the result', async () => {
      const { tool, result } = run([{ body: NIS }, { body: FORECAST }]);
      const output = await result;

      const shown = tool.toModelOutput?.(output);

      expect(shown?.type).toBe('text');
      const text = String(shown?.value);

      expect(text).toContain('Niš, Central Serbia, Serbia');
      expect(text).toContain('clear sky');
      expect(text).toContain('17–31°C');
      // Two days of eight fields is small; sixteen is not, and it would be
      // re-sent on every later turn of the conversation.
      expect(text.length).toBeLessThan(JSON.stringify(output).length);
      expect(output.days[0]?.windMaxKph).toBe(12.3);
    });

    it('shows the reason when the lookup failed', async () => {
      const { tool, result } = run([{ body: {} }]);
      const output = await result;

      expect(String(tool.toModelOutput?.(output).value)).toBe(output.reason);
    });
  });

  describe('progress events', () => {
    it('reports each phase, and marks every chunk transient', async () => {
      const { progress, result } = run([{ body: NIS }, { body: FORECAST }]);
      await result;

      expect(progress.chunks.map((chunk) => chunk.type)).toEqual([
        'data-agent-step',
        'data-agent-step',
        'data-agent-step',
      ]);
      expect(
        progress.chunks.map(
          (chunk) => (chunk.data as { status: string }).status,
        ),
      ).toEqual(['geocoding', 'fetching', 'done']);

      // Without `transient`, Mastra persists `data-*` chunks into the message
      // history, so "Locating Niš…" would be replayed on every history read
      // forever. The plan requires these to be transient UI signals only.
      expect(progress.chunks.every((chunk) => chunk.transient)).toBe(true);
    });

    it('reports a terminal event when it fails, not silence', async () => {
      const { progress, result } = run([{ body: NIS }, { status: 503 }]);
      await result;

      expect((progress.chunks.at(-1)?.data as { status: string }).status).toBe(
        'failed',
      );
    });

    it('runs without a writer at all', async () => {
      // `writer` is optional on the execution context and genuinely absent
      // outside a stream. An unguarded call would throw here.
      const http = stubFetch([{ body: NIS }, { body: FORECAST }]);
      const tool = createWeatherForecastTool({ fetch: http.fetch, now });

      const output = await runTool<WeatherForecastOutput>(tool, {
        location: 'Nis',
      });

      expect(output.ok).toBe(true);
    });
  });
});
