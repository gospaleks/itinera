import { APICallError } from 'ai';

import type { UiMessageStream } from '../guardrails';
import { peekUpstreamFailure, upstreamStatusOf } from '../model-failure';

/** The shape Gemini's 429 arrives in, via the AI SDK. */
const quotaError = () =>
  new APICallError({
    message: 'You exceeded your current quota',
    url: 'https://generativelanguage.googleapis.com/…',
    requestBodyValues: {},
    statusCode: 429,
  });

/**
 * The cast is on `enqueue`, deliberately: these are hand-written chunk literals
 * standing in for what `toAISdkStream` emits, and typing them as real
 * `UIMessageChunk`s would mean constructing valid ones for cases that are
 * *about* the malformed ones.
 */
const streamOf = (chunks: unknown[]): UiMessageStream =>
  new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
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

describe('upstreamStatusOf', () => {
  it('reads the status off an AI SDK provider error', () => {
    expect(upstreamStatusOf(quotaError())).toBe(429);
  });

  it('finds it through a wrapping error', () => {
    // This is the case that makes the walk necessary rather than tidy. When a
    // fallback chain is exhausted Mastra throws a plain Error whose message is
    // "Exhausted all fallback models…" and whose only link to the provider is
    // `cause` — reading the top level alone would report no status for the
    // failure most likely to be a quota exhaustion.
    const wrapped = new Error('Exhausted all fallback models. Last error: …', {
      cause: quotaError(),
    });

    expect(upstreamStatusOf(wrapped)).toBe(429);
  });

  it('finds it through several layers', () => {
    const deep = new Error('outer', {
      cause: new Error('middle', { cause: quotaError() }),
    });

    expect(upstreamStatusOf(deep)).toBe(429);
  });

  it('accepts a provider SDK that throws its own shape', () => {
    expect(upstreamStatusOf({ statusCode: 503 })).toBe(503);
    expect(upstreamStatusOf({ status: 500 })).toBe(500);
  });

  it('answers undefined when there is no status to find', () => {
    for (const value of [undefined, null, 'nope', new Error('plain'), {}]) {
      expect(upstreamStatusOf(value)).toBeUndefined();
    }
  });

  it('terminates on a cause cycle', () => {
    // A self-referential `cause` is not hypothetical — error-wrapping libraries
    // produce them. An unbounded walk here would hang the request thread.
    const looped: { cause?: unknown } = {};
    looped.cause = looped;

    expect(upstreamStatusOf(looped)).toBeUndefined();
  });
});

describe('peekUpstreamFailure', () => {
  it('detects the error chunk and still replays the whole stream', async () => {
    const chunks = [{ type: 'start' }, { type: 'error', errorText: 'quota' }];
    const peeked = await peekUpstreamFailure(streamOf(chunks));

    expect(peeked.failed).toBe(true);
    // Replayed rather than consumed: the caller decides whether to throw or to
    // pipe, and a peek that ate the chunks would leave it nothing to pipe.
    expect(await collect(peeked.stream)).toEqual(chunks);
  });

  it('passes a healthy turn through untouched, in order', async () => {
    const chunks = [
      { type: 'start' },
      { type: 'start-step' },
      { type: 'text-start', id: 'a' },
      { type: 'text-delta', id: 'a', delta: 'Rim ' },
      { type: 'text-delta', id: 'a', delta: 'je lep' },
      { type: 'text-end', id: 'a' },
      { type: 'finish' },
    ];

    const peeked = await peekUpstreamFailure(streamOf(chunks));

    expect(peeked.failed).toBe(false);
    expect(await collect(peeked.stream)).toEqual(chunks);
  });

  it('stops reading at the first content chunk', async () => {
    // The peek must not drain the stream: a long reply has to keep arriving
    // incrementally, which is the entire point of the endpoint. Asserted by
    // leaving the source open and checking the peek resolved anyway.
    let push!: (chunk: unknown) => void;
    let finish!: () => void;

    const source = new ReadableStream({
      start(controller) {
        push = (chunk) => controller.enqueue(chunk);
        finish = () => controller.close();
      },
    }) as UiMessageStream;

    const pending = peekUpstreamFailure(source);

    push({ type: 'start' });
    push({ type: 'text-start', id: 'a' });

    const peeked = await pending;

    expect(peeked.failed).toBe(false);

    push({ type: 'text-delta', id: 'a', delta: 'later' });
    finish();

    expect(await collect(peeked.stream)).toEqual([
      { type: 'start' },
      { type: 'text-start', id: 'a' },
      { type: 'text-delta', id: 'a', delta: 'later' },
    ]);
  });

  it('treats a tripwire as a healthy turn', async () => {
    // A scope refusal is not a provider failure. Confusing the two would turn
    // every out-of-scope message into a 503 and undo stage 6 entirely.
    const chunks = [
      { type: 'start' },
      { type: 'text-start', id: 'a' },
      { type: 'text-delta', id: 'a', delta: 'Ostanimo na putovanjima.' },
      { type: 'text-end', id: 'a' },
      { type: 'data-tripwire', data: { reason: 'out_of_scope' } },
    ];

    expect((await peekUpstreamFailure(streamOf(chunks))).failed).toBe(false);
  });

  it('survives a stream that ends without producing anything', async () => {
    const peeked = await peekUpstreamFailure(streamOf([]));

    expect(peeked.failed).toBe(false);
    expect(await collect(peeked.stream)).toEqual([]);
  });
});
