import type { MastraModelOutput } from '@mastra/core/stream';
import { APICallError } from 'ai';
import type { Response } from 'express';

import { ModelUnavailableException } from '../exceptions';
import type { UiMessageStream } from '../guardrails';
import {
  THREAD_ID_HEADER,
  prepareAgentStream,
  sendAgentStream,
} from '../stream-response';

/**
 * The sequence both streaming routes share.
 *
 * `POST /agent/chat` and `POST /agent/chat/approval` must put identical bytes on
 * the wire — the second is the continuation of an assistant message the first
 * began — so the sequence lives in one module and is asserted once, here.
 *
 * **The chunks below are Mastra's shape, not the AI SDK's**, and that distinction
 * cost a rewrite. `prepareAgentStream` starts with `toAISdkStream`, so its input
 * is a `fullStream` of `{ type, payload }` chunks and its *output* is the UI
 * message parts a client reads. Feeding it hand-written UI parts produces a spec
 * that passes while proving nothing: the transformer simply drops what it does
 * not recognise, so the assertions land on an empty stream.
 */

const streamOf = (chunks: unknown[]): ReadableStream =>
  new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });

/**
 * Enough of a `MastraModelOutput` for the helper.
 *
 * It reads exactly two things — the `fullStream` it converts, and `error` for
 * the status behind a failure — so the stand-in declares those and nothing else.
 */
const outputOf = (
  chunks: unknown[],
  error?: unknown,
): MastraModelOutput<unknown> =>
  ({
    fullStream: streamOf(chunks),
    error,
  }) as unknown as MastraModelOutput<unknown>;

const collect = async (stream: UiMessageStream): Promise<unknown[]> => {
  const seen: unknown[] = [];

  for await (const chunk of stream as unknown as AsyncIterable<unknown>) {
    seen.push(chunk);
  }

  return seen;
};

const typesOf = (chunks: unknown[]): string[] =>
  chunks.map((chunk) => String((chunk as { type?: unknown }).type));

const quotaError = () =>
  new APICallError({
    message: 'You exceeded your current quota',
    url: 'https://generativelanguage.googleapis.com/…',
    requestBodyValues: {},
    statusCode: 429,
  });

/** Records what a controller would have written, and in what order. */
function recordingResponse(): {
  response: Response;
  headers: Record<string, unknown>;
} {
  const headers: Record<string, unknown> = {};
  let piped = false;

  const response = {
    setHeader(name: string, value: unknown) {
      if (piped) {
        // The real failure mode, made loud. Express throws
        // ERR_HTTP_HEADERS_SENT here, and `pipeUIMessageStreamToResponse` calls
        // `writeHead` itself — so a header set after the pipe is a 500 landing
        // on top of a response that has already started. Throwing here is what
        // makes the ordering guarantee structural rather than asserted.
        throw new Error(`Header ${name} set after the stream began`);
      }

      headers[name] = value;
    },
    writeHead() {
      piped = true;
      return this;
    },
    write() {
      piped = true;
      return true;
    },
    end() {
      piped = true;
      return this;
    },
    on() {
      return this;
    },
    once() {
      return this;
    },
    emit() {
      return false;
    },
    removeListener() {
      return this;
    },
  } as unknown as Response;

  return { response, headers };
}

describe('prepareAgentStream', () => {
  it('converts a healthy turn into UI message parts, in order', async () => {
    const seen = await collect(
      await prepareAgentStream(
        outputOf([
          { type: 'text-start', payload: { id: 't1' } },
          { type: 'text-delta', payload: { id: 't1', text: 'Zdravo' } },
          { type: 'text-delta', payload: { id: 't1', text: ' iz Niša' } },
          { type: 'text-end', payload: { id: 't1' } },
        ]),
      ),
    );

    // No leading `start` part: the transformer emits one only when the Mastra
    // stream carries a `start` chunk of its own, and these stand-ins begin at
    // the text. A real turn has one, which is exactly why `start` and
    // `start-step` are the two types `peekUpstreamFailure` treats as undecided.
    expect(typesOf(seen)).toEqual([
      'text-start',
      'text-delta',
      'text-delta',
      'text-end',
    ]);

    // Nothing dropped and nothing reordered, including the chunks the peek had
    // to consume before it could decide anything. That replay is the reason
    // `peekUpstreamFailure` returns a stream rather than a boolean.
    expect(
      seen
        .filter((chunk) => (chunk as { type?: string }).type === 'text-delta')
        .map((chunk) => (chunk as { delta?: string }).delta),
    ).toEqual(['Zdravo', ' iz Niša']);
  });

  it('throws a 503 envelope when the provider failed before producing anything', async () => {
    await expect(
      prepareAgentStream(
        outputOf(
          [{ type: 'error', payload: { error: quotaError() } }],
          quotaError(),
        ),
      ),
    ).rejects.toBeInstanceOf(ModelUnavailableException);
  });

  it('carries the upstream status onto the exception', async () => {
    // 429 is what turns the generic "temporarily unavailable" wording into the
    // honest "reached its usage limit", so it has to survive the walk.
    const status = await prepareAgentStream(
      outputOf(
        [{ type: 'error', payload: { error: quotaError() } }],
        quotaError(),
      ),
    ).then(
      () => undefined,
      (thrown: ModelUnavailableException) => thrown.upstreamStatus,
    );

    expect(status).toBe(429);
  });

  it('lets an approval request through as an ordinary decisive chunk', async () => {
    // A suspended turn is not a failed one. The peek stops at the approval
    // request because it is decisive, and it must hand it on rather than read
    // the absence of text as a fault — otherwise every gated write would answer
    // 503 instead of asking the user.
    //
    // The two parts asserted below are Mastra's translation of a single
    // `tool-call-approval` chunk (@mastra/ai-sdk/dist/index.js:9195-9211): the
    // protocol-level request, and the data part carrying what is at stake.
    const seen = await collect(
      await prepareAgentStream(
        outputOf([
          {
            type: 'tool-call-approval',
            runId: 'run-1',
            payload: {
              toolCallId: 'call-1',
              toolName: 'update_preferences',
              args: { budgetTier: 'mid' },
            },
          },
        ]),
      ),
    );

    expect(typesOf(seen)).toEqual([
      'tool-approval-request',
      'data-tool-call-approval',
    ]);

    // The composite id is how the run reaches the browser. This project never
    // reads it back — the approval route finds the run from the thread and the
    // caller instead — but a client rendering the AI SDK's own approval UI
    // needs it, so it must not silently stop being emitted.
    expect(seen[0]).toMatchObject({
      approvalId: 'run-1::call-1',
      toolCallId: 'call-1',
    });

    expect(seen[1]).toMatchObject({
      data: { toolName: 'update_preferences', args: { budgetTier: 'mid' } },
    });
  });
});

describe('sendAgentStream', () => {
  it('announces the thread before the first byte', async () => {
    const { response, headers } = recordingResponse();

    await sendAgentStream({
      stream: streamOf([]) as UiMessageStream,
      response,
      threadId: 'thread-1',
    });

    // The recording response throws if this ordering is ever inverted, so the
    // ordering check is structural and this is only the value check.
    expect(headers[THREAD_ID_HEADER]).toBe('thread-1');
  });

  it('announces nothing when the thread is withheld', async () => {
    const { response, headers } = recordingResponse();

    await sendAgentStream({
      stream: streamOf([]) as UiMessageStream,
      response,
    });

    // The withdrawn-thread case: a refused turn that also created the thread it
    // ran in. Announcing an id about to be deleted would hand the client a
    // conversation whose next message answers 404.
    expect(headers[THREAD_ID_HEADER]).toBeUndefined();
  });
});
