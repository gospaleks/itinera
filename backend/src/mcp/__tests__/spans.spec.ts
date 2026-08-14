import {
  TOOL_SPAN_TYPES,
  median,
  percentile,
  spanFailed,
  type ToolCallSpan,
} from '../eval/spans';

/**
 * The pure parts of the span reader.
 *
 * The queries themselves need a database and are exercised by
 * `npm run eval:mcp`; what is asserted here is the statistics and the one piece
 * of interpretation that is easy to get wrong and impossible to notice.
 */

const span = (overrides: Partial<ToolCallSpan> = {}): ToolCallSpan => ({
  spanType: 'tool_call',
  name: 'convert_currency',
  entityId: 'convert_currency',
  threadId: 'thread-1',
  durationMs: 120,
  attributes: { success: true },
  input: { amount: 1, from: 'EUR', to: 'RSD' },
  output: { ok: true, result: 117.2 },
  error: null,
  ...overrides,
});

describe('spanFailed', () => {
  it('is false for a successful call', () => {
    expect(spanFailed(span())).toBe(false);
  });

  it('is true for a tool that answered `ok: false`', () => {
    // The case that matters, and the reason this function exists rather than a
    // read of `attributes.success`. Both tool families are built never to
    // throw, so an upstream failure returns a value and the span is recorded as
    // a success — reading the span's own flag would score a run of refusals as
    // a clean sweep, and the report would look best exactly when the service
    // was most broken.
    expect(
      spanFailed(
        span({
          attributes: { success: true },
          output: { ok: false, reason: 'The exchange rate service …' },
        }),
      ),
    ).toBe(true);
  });

  it('is true when the span really did carry an error', () => {
    expect(spanFailed(span({ error: { message: 'boom' } }))).toBe(true);
  });

  it('does not mistake an absent output for a failure', () => {
    // A span still in flight, or one whose output was filtered. Counting it as
    // a failure would quietly bias the success rate downward.
    expect(spanFailed(span({ output: null }))).toBe(false);
  });

  it('recognises both arms of the experiment', () => {
    expect(TOOL_SPAN_TYPES).toEqual(['tool_call', 'mcp_tool_call']);
    expect(spanFailed(span({ spanType: 'mcp_tool_call' }))).toBe(false);
  });
});

describe('median', () => {
  it('is null for an empty sample, rather than zero', () => {
    // Zero would be a latency, and a missing arm would silently read as the
    // fastest one in the table.
    expect(median([])).toBeNull();
  });

  it('takes the middle of an odd sample', () => {
    expect(median([30, 10, 20])).toBe(20);
  });

  it('averages the two middles of an even sample', () => {
    expect(median([10, 20, 30, 40])).toBe(25);
  });
});

describe('percentile', () => {
  it('is null for an empty sample', () => {
    expect(percentile([], 95)).toBeNull();
  });

  it('reports a value that was actually measured', () => {
    // Nearest rank, not interpolation: with samples in the tens, interpolating
    // between two observations invents a latency nothing ever recorded.
    const sample = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

    expect(sample).toContain(percentile(sample, 95));
    expect(percentile(sample, 95)).toBe(100);
    expect(percentile(sample, 50)).toBe(50);
  });

  it('never runs off either end', () => {
    expect(percentile([5], 95)).toBe(5);
    expect(percentile([5, 9], 0)).toBe(5);
    expect(percentile([5, 9], 100)).toBe(9);
  });
});
