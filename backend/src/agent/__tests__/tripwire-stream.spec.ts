import {
  FALLBACK_REFUSAL,
  TRIPWIRE_CHUNK_TYPE,
  withFixedRefusal,
  type UiMessageStream,
} from '../guardrails';

/**
 * Hand-built UI message chunks, because the real ones are unreachable here.
 *
 * Producing a genuine `data-tripwire` would mean running an agent, which means
 * a model and a database — an e2e, and there is one
 * (`test/agent-guardrail.e2e-spec.ts`). What this file is for is the transform
 * in isolation: the shapes below are exactly what `@mastra/ai-sdk` emits
 * (`dist/index.js:9113`), and the e2e is what proves that claim still holds.
 */
const streamOf = (chunks: unknown[]): UiMessageStream =>
  new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        // Cast here rather than typing the literals: several cases are *about*
        // chunks that are not valid `UIMessageChunk`s.
        controller.enqueue(chunk as never);
      }
      controller.close();
    },
  });

const collect = async (stream: UiMessageStream): Promise<unknown[]> => {
  const out: unknown[] = [];

  for await (const chunk of stream as unknown as AsyncIterable<unknown>) {
    out.push(chunk);
  }

  return out;
};

const tripwire = (metadata: unknown) => ({
  type: TRIPWIRE_CHUNK_TYPE,
  data: { reason: 'out_of_scope', processorId: 'scope-classifier', metadata },
});

const ids = () => {
  let n = 0;
  return () => `id-${++n}`;
};

describe('withFixedRefusal', () => {
  it('leaves an ordinary turn untouched', async () => {
    // Almost every turn takes this path, so "changes nothing" is the important
    // case rather than the trivial one.
    const chunks = [
      { type: 'start' },
      { type: 'text-start', id: 'a' },
      { type: 'text-delta', id: 'a', delta: 'Rim je' },
      { type: 'text-end', id: 'a' },
      { type: 'finish' },
    ];

    expect(await collect(withFixedRefusal(streamOf(chunks), ids()))).toEqual(
      chunks,
    );
  });

  it('turns a tripwire into readable assistant text', async () => {
    const refusal = 'Ostanimo na putovanjima.';
    const chunk = tripwire({ category: 'scope', language: 'sr', refusal });

    const out = await collect(
      withFixedRefusal(streamOf([{ type: 'start' }, chunk]), ids()),
    );

    // Without this the stream carries a data part and no text at all, and a
    // `useChat` client renders an empty assistant message — the user is
    // refused in silence.
    expect(out).toEqual([
      { type: 'start' },
      { type: 'text-start', id: 'id-1' },
      { type: 'text-delta', id: 'id-1', delta: refusal },
      { type: 'text-end', id: 'id-1' },
      chunk,
    ]);
  });

  it('forwards the tripwire part as well as the text', async () => {
    const out = await collect(
      withFixedRefusal(
        streamOf([
          tripwire({ category: 'scope', language: 'en', refusal: 'x' }),
        ]),
        ids(),
      ),
    );

    // Kept rather than swallowed: the user has their answer from the text, and
    // the part is what lets a client tell "declined" from "answered" without
    // reading the prose back.
    expect(out.at(-1)).toMatchObject({ type: TRIPWIRE_CHUNK_TYPE });
  });

  it('falls back when the tripwire carries no refusal of its own', async () => {
    // A tripwire raised by some other processor — a built-in added later —
    // arrives with metadata this file has never seen. Streaming nothing would
    // be the one outcome worse than a generic sentence.
    for (const metadata of [
      undefined,
      null,
      {},
      { refusal: '' },
      { refusal: 7 },
    ]) {
      const out = await collect(
        withFixedRefusal(streamOf([tripwire(metadata)]), ids()),
      );

      expect(out[1]).toEqual({
        type: 'text-delta',
        id: 'id-1',
        delta: FALLBACK_REFUSAL,
      });
    }
  });

  it('is not fooled by a chunk that merely looks like one', async () => {
    // `data-agent-step` is the tools' progress event and travels the same
    // stream. Matching on a prefix rather than the exact type would turn every
    // "Locating Niš…" into a refusal.
    const progress = { type: 'data-agent-step', data: { label: 'Locating' } };

    expect(
      await collect(withFixedRefusal(streamOf([progress]), ids())),
    ).toEqual([progress]);
  });

  it('survives chunks that are not objects', async () => {
    // Defensive rather than expected: the transform sees whatever the upstream
    // library emits, and a `null` must not take the whole response down after
    // the headers have already gone out.
    expect(
      await collect(withFixedRefusal(streamOf([null, 'x', 3]), ids())),
    ).toEqual([null, 'x', 3]);
  });
});
