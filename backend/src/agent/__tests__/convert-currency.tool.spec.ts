import {
  CONVERT_CURRENCY_TOOL_ID,
  createConvertCurrencyTool,
  type ConvertCurrencyOutput,
} from '../tools';
import {
  recordProgress,
  runTool,
  stubFetch,
  type StubbedResponse,
} from './stub-fetch';

/** One entry per requested quote, which is the v2 shape — not v1's rates map. */
const rates = (quote: string, rate: number, date: string) => [
  { date, base: 'EUR', quote, rate },
];

const run = (responses: StubbedResponse[], input: Record<string, unknown>) => {
  const http = stubFetch(responses);
  const progress = recordProgress();
  const tool = createConvertCurrencyTool({ fetch: http.fetch });

  return {
    http,
    progress,
    tool,
    result: runTool<ConvertCurrencyOutput>(tool, input, {
      writer: progress.writer,
    }),
  };
};

describe('convert_currency', () => {
  it('is registered under the id the agent and the stream use', () => {
    expect(createConvertCurrencyTool().id).toBe(CONVERT_CURRENCY_TOOL_ID);
    expect(CONVERT_CURRENCY_TOOL_ID).toBe('convert_currency');
  });

  describe('a successful conversion', () => {
    it('multiplies the amount by the published rate', async () => {
      const { result } = run([{ body: rates('RSD', 117.44, '2026-08-07') }], {
        amount: 250,
        from: 'EUR',
        to: 'RSD',
      });
      const output = await result;

      expect(output.ok).toBe(true);
      expect(output.rate).toBe(117.44);
      expect(output.result).toBe(250 * 117.44);
      expect(output.date).toBe('2026-08-07');
    });

    it('converts to RSD at all — the case the older API version could not answer', async () => {
      // Frankfurter v1 serves only the ~31-currency ECB set, which excludes RSD,
      // and drops an unsupported code from the response *silently*. For an app
      // whose users travel from Serbia this is the most likely question there
      // is, and it is why the client is pinned to v2.
      const { http, result } = run(
        [{ body: rates('RSD', 117.44, '2026-08-07') }],
        { amount: 100, from: 'EUR', to: 'RSD' },
      );
      const output = await result;

      expect(output.ok).toBe(true);
      expect(http.calls[0]?.pathname).toBe('/v2/rates');
      expect(http.calls[0]?.searchParams.get('quotes')).toBe('RSD');
    });

    it('keeps full precision on the payload and rounds only for the model', async () => {
      const { tool, result } = run(
        [{ body: rates('RSD', 117.4437, '2026-08-07') }],
        { amount: 3, from: 'EUR', to: 'RSD' },
      );
      const output = await result;

      // The arithmetic is ours because v2 has no `amount` parameter, so this is
      // the only place rounding could creep into stored data.
      expect(output.result).toBeCloseTo(352.3311, 6);
      expect(String(tool.toModelOutput?.(output).value)).toContain('352.33');
    });

    it('accepts a lower-case code from the model', async () => {
      // The reused CurrencyCodeSchema normalises before it validates. Written
      // the other way round — regex first, then toUpperCase — this rejects the
      // very input it was meant to repair.
      const { http, result } = run(
        [{ body: rates('USD', 1.1535, '2026-08-07') }],
        { amount: 10, from: 'eur', to: 'usd' },
      );
      const output = await result;

      expect(output.from).toBe('EUR');
      expect(output.to).toBe('USD');
      expect(http.calls[0]?.searchParams.get('base')).toBe('EUR');
    });

    it('short-circuits an identical pair without calling the service', async () => {
      const { http, result } = run([], { amount: 42, from: 'EUR', to: 'EUR' });
      const output = await result;

      expect(output.ok).toBe(true);
      expect(output.rate).toBe(1);
      expect(output.result).toBe(42);
      expect(http.calls).toHaveLength(0);
    });

    it('passes a historical date through', async () => {
      const { http, result } = run(
        [{ body: rates('USD', 1.1535, '2026-08-07') }],
        { amount: 1, from: 'EUR', to: 'USD', date: '2026-08-07' },
      );
      await result;

      expect(http.calls[0]?.searchParams.get('date')).toBe('2026-08-07');
    });
  });

  describe('when the requested date has no rate of its own', () => {
    it('surfaces the effective date alongside the one asked for', async () => {
      // Asked about a Saturday; the service rolls back to Friday and says so.
      // No nearest-business-day search is implemented here on purpose — the
      // answer is already in the response, and repeating the search would only
      // create a second opinion.
      const { result } = run([{ body: rates('USD', 1.1535, '2026-08-07') }], {
        amount: 100,
        from: 'EUR',
        to: 'USD',
        date: '2026-08-08',
      });
      const output = await result;

      expect(output.ok).toBe(true);
      expect(output.requestedDate).toBe('2026-08-08');
      expect(output.date).toBe('2026-08-07');
    });

    it('tells the model the rate is not from the date it asked about', async () => {
      const { tool, result } = run(
        [{ body: rates('USD', 1.1535, '2026-08-07') }],
        { amount: 100, from: 'EUR', to: 'USD', date: '2026-08-08' },
      );
      const shown = String(tool.toModelOutput?.(await result).value);

      // Silently answering with Friday's rate for a Saturday question is the
      // failure this guards: correct number, quietly wrong premise.
      expect(shown).toContain('2026-08-08');
      expect(shown).toContain('2026-08-07');
    });

    it('says nothing about staleness when the dates agree', async () => {
      const { tool, result } = run(
        [{ body: rates('USD', 1.1535, '2026-08-07') }],
        { amount: 100, from: 'EUR', to: 'USD', date: '2026-08-07' },
      );

      expect(String(tool.toModelOutput?.(await result).value)).not.toContain(
        'no rate was published',
      );
    });
  });

  describe('when it cannot answer', () => {
    it('names the codes when the service rejects one as unknown', async () => {
      // v2 answers 422 for a code it does not publish. v1 returned 200 with the
      // currency silently missing, which is the behaviour this whole error path
      // exists because of.
      const { result } = run([{ status: 422, body: {} }], {
        amount: 5,
        from: 'EUR',
        to: 'XYZ',
      });
      const output = await result;

      expect(output.ok).toBe(false);
      expect(output.reason).toContain('XYZ');
      expect(output.result).toBeNull();
    });

    it('reports a date with no published data', async () => {
      const { result } = run([{ status: 404, body: {} }], {
        amount: 5,
        from: 'EUR',
        to: 'USD',
        date: '1970-01-01',
      });
      const output = await result;

      expect(output.ok).toBe(false);
      expect(output.reason).toContain('1970-01-01');
    });

    it('handles an empty array — a pair the service knows nothing about', async () => {
      const { result } = run([{ body: [] }], {
        amount: 5,
        from: 'EUR',
        to: 'USD',
      });

      expect((await result).ok).toBe(false);
    });

    it('survives an upstream 503 rather than throwing', async () => {
      const { result } = run([{ status: 503, body: {} }], {
        amount: 5,
        from: 'EUR',
        to: 'USD',
      });
      const output = await result;

      expect(output.ok).toBe(false);
      expect(output.reason).toContain('503');
    });

    it('survives a network failure', async () => {
      const { result } = run([{ networkError: true }], {
        amount: 5,
        from: 'EUR',
        to: 'USD',
      });

      expect((await result).ok).toBe(false);
    });

    it('rejects a v1-shaped response', async () => {
      // The exact regression that pinning v2 is about: v1's
      // `{ base, date, rates: { USD: 1.15 } }` must not be read as a rate.
      const { result } = run(
        [
          {
            body: {
              amount: 1,
              base: 'EUR',
              date: '2026-08-07',
              rates: { USD: 1.1535 },
            },
          },
        ],
        { amount: 5, from: 'EUR', to: 'USD' },
      );

      expect((await result).ok).toBe(false);
    });

    it('shows the reason to the model when it failed', async () => {
      const { tool, result } = run([{ status: 422, body: {} }], {
        amount: 5,
        from: 'EUR',
        to: 'XYZ',
      });
      const output = await result;

      expect(String(tool.toModelOutput?.(output).value)).toBe(output.reason);
    });
  });

  describe('progress events', () => {
    it('reports fetching then done, all transient', async () => {
      const { progress, result } = run(
        [{ body: rates('RSD', 117.44, '2026-08-07') }],
        { amount: 1, from: 'EUR', to: 'RSD' },
      );
      await result;

      expect(
        progress.chunks.map(
          (chunk) => (chunk.data as { status: string }).status,
        ),
      ).toEqual(['fetching', 'done']);
      expect(progress.chunks.every((chunk) => chunk.transient)).toBe(true);
      expect(
        progress.chunks.every((chunk) => chunk.type === 'data-agent-step'),
      ).toBe(true);
    });

    it('emits nothing for a pair that needs no lookup', async () => {
      const { progress, result } = run([], {
        amount: 1,
        from: 'EUR',
        to: 'EUR',
      });
      await result;

      expect(progress.chunks).toHaveLength(0);
    });

    it('runs without a writer at all', async () => {
      const http = stubFetch([{ body: rates('USD', 1.15, '2026-08-07') }]);
      const tool = createConvertCurrencyTool({ fetch: http.fetch });

      const output = await runTool<ConvertCurrencyOutput>(tool, {
        amount: 1,
        from: 'EUR',
        to: 'USD',
      });

      expect(output.ok).toBe(true);
    });
  });
});
