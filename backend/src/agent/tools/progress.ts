import type { ToolExecutionContext } from '@mastra/core/tools';

/**
 * Progress events, as both native tools emit them.
 *
 * A tool call is the one part of a turn where the stream goes quiet: the model
 * has stopped producing text and is waiting on a third party over the network.
 * These chunks are what a client renders in that gap ("looking up Niš…").
 *
 * Three details, each of which is a bug if got wrong:
 *
 * 1. **`transient: true`.** A progress event is a live UI signal, never durable
 *    state — the plan says so in as many words (docs/plans/02-agent-core.md §5,
 *    "never rely on custom data parts for durable state"). Mastra 1.57 persists
 *    `data-*` chunks to message history *by default*, so omitting this flag
 *    would write "fetching…" into the transcript, where it would be replayed
 *    forever on every history read. The earlier draft of the plan assumed
 *    non-persistence came free from upstream bugs #9874/#12985; declaring it is
 *    the same outcome without depending on a defect staying unfixed.
 * 2. **`await`.** Not awaiting the write locks the stream, and the failure
 *    surfaces later and elsewhere as `WritableStream is locked`.
 * 3. **The optional chain.** `writer` is optional on `ToolExecutionContext`, and
 *    is genuinely absent when a tool is executed outside a stream — including in
 *    the unit specs.
 */

/** Where a tool has got to. `done` and `failed` are both terminal. */
export type ToolProgressStatus = 'geocoding' | 'fetching' | 'done' | 'failed';

export interface ToolProgress {
  /** The tool's id, so a client can tell two concurrent calls apart. */
  tool: string;
  status: ToolProgressStatus;
  /** A short human-readable phrase; the client may show it verbatim. */
  label: string;
}

export async function emitProgress(
  writer: ToolExecutionContext['writer'],
  progress: ToolProgress,
): Promise<void> {
  await writer?.custom({
    type: 'data-agent-step',
    data: progress,
    transient: true,
  });
}
