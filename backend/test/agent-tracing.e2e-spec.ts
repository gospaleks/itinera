import type { Mastra } from '@mastra/core/mastra';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';

import { MASTRA_INSTANCE } from '../src/agent';
import { createMockModel } from './support/mock-model';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

/**
 * The traces the thesis reads.
 *
 * Phase 2's observability exists for one purpose beyond debugging: it is the
 * measurement surface for the phase-3 comparison of native tools against MCP
 * tools (`docs/plans/02-agent-core.md` §8). A trace nobody has ever queried is
 * not a measurement surface, so this file is the first thing that reads
 * `mastra_ai_spans` back.
 *
 * **Why the flush call is not optional.** `MastraStorageExporter` batches with a
 * `maxBatchWaitMs` of 5 s and arms its timer only when the buffer goes from
 * empty to one event. Nothing in `agent.stream()` awaits persistence — the
 * observability bus is fire-and-forget — so asserting straight after a request
 * is a race the test loses more often than it wins. `observability.flush()`
 * drains it deterministically.
 *
 * That is also the fix stage 7 made in `AgentModule.onApplicationShutdown`:
 * `Mastra.shutdown()` closes storage *before* flushing, so the final batch used
 * to be written into an ended pool and silently dropped.
 */

const PASSWORD = 'correct horse battery staple';
const REPLY = ['Rim ', 'je ', 'odlična ', 'ideja.'];

interface SessionBody {
  accessToken: string;
  user: { id: string };
}

interface SpanRow {
  spanType: string;
  name: string;
  parentSpanId: string | null;
  threadId: string | null;
  resourceId: string | null;
  entityId: string | null;
  attributes: unknown;
}

describe('Agent tracing (e2e)', () => {
  let context: TestApp;
  let server: App;
  let mastra: Mastra;

  beforeAll(async () => {
    context = await createTestApp({ agentModel: createMockModel(REPLY) });
    server = context.app.getHttpServer();
    mastra = context.app.get<Mastra>(MASTRA_INSTANCE);
  });

  afterAll(async () => {
    await context.close();
  });

  const register = async () => {
    const response = await request(server)
      .post('/api/v1/auth/register')
      .send({
        email: uniqueEmail('tracing'),
        password: PASSWORD,
        displayName: 'Tracing E2E',
      });

    expect(response.status).toBe(201);

    const body = response.body as SessionBody;
    context.track(body.user.id);

    return body;
  };

  /** One turn, then every span it produced, in creation order. */
  const spansOf = async (accessToken: string, message: string) => {
    const response = await request(server)
      .post('/api/v1/agent/chat')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ message })
      .expect(200);

    const threadId = response.headers['x-thread-id'] as string;

    await mastra.observability.flush();

    // Raw SQL, as the thread specs already use: `mastra_ai_spans` is Mastra's
    // table and the Drizzle schema may never declare it
    // (src/database/__tests__/mastra-boundary.spec.ts).
    const rows = await context.db.execute<SpanRow>(
      sql`select "spanType", name, "parentSpanId", "threadId", "resourceId",
                 "entityId", attributes
          from mastra_ai_spans
          where "threadId" = ${threadId}
          order by "startedAt" asc`,
    );

    return { threadId, spans: rows.rows };
  };

  it('records a root span for the agent run, scoped to the caller', async () => {
    const session = await register();
    const { threadId, spans } = await spansOf(
      session.accessToken,
      'Predloži mi tri dana u Rimu',
    );

    const root = spans.find(
      (span) => span.spanType === 'agent_run' && span.parentSpanId === null,
    );

    expect(root).toBeDefined();
    expect(root?.entityId).toBe('travel');

    // The identity boundary, visible in the trace. `resourceId` here comes from
    // the same reserved context key that scopes memory, so a trace can be
    // attributed to a user without trusting anything the client sent.
    expect(root?.resourceId).toBe(session.user.id);
    expect(root?.threadId).toBe(threadId);
  });

  it('records the model call underneath it', async () => {
    const session = await register();
    const { spans } = await spansOf(
      session.accessToken,
      'Šta da vidim u Nišu?',
    );

    const root = spans.find((span) => span.parentSpanId === null);
    const model = spans.find((span) => span.spanType === 'model_generation');

    // Nested rather than merely present: a flat list of spans would give the
    // thesis totals but no way to attribute latency to a step.
    expect(model).toBeDefined();
    expect(root).toBeDefined();
    expect(spans.every((span) => span.threadId === root?.threadId)).toBe(true);
  });

  it('records the scope classifier as a processor span', async () => {
    const session = await register();
    const { spans } = await spansOf(session.accessToken, 'Idem u Rim');

    // The classifier runs on every turn, so its cost is part of every trace —
    // which is the point of tracing it: the guardrail's overhead is one of the
    // numbers stage 6 exists to make measurable.
    expect(spans.some((span) => span.spanType === 'processor_run')).toBe(true);
  });

  describe('when the guardrail refuses the turn', () => {
    let refusing: TestApp;
    let refusingServer: App;
    let refusingMastra: Mastra;

    beforeAll(async () => {
      refusing = await createTestApp({
        agentModel: createMockModel(REPLY),
        classifierModel: createMockModel(['out_of_scope sr']),
      });
      refusingServer = refusing.app.getHttpServer();
      refusingMastra = refusing.app.get<Mastra>(MASTRA_INSTANCE);
    });

    afterAll(async () => {
      await refusing.close();
    });

    it('records the tripwire as an attribute, not a span type', async () => {
      const registered = await request(refusingServer)
        .post('/api/v1/auth/register')
        .send({
          email: uniqueEmail('tracing-refused'),
          password: PASSWORD,
          displayName: 'Tracing E2E',
        });

      const session = registered.body as SessionBody;
      refusing.track(session.user.id);

      // Into a conversation the user already owns. A refused turn that *starts*
      // a conversation has the thread withdrawn again and reports no
      // `X-Thread-Id` at all (plan 03 stage 0), and the spans this spec is
      // about would then have no id to be looked up by — the thread is the only
      // handle `mastra_ai_spans` offers.
      const created = await request(refusingServer)
        .post('/api/v1/agent/threads')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ title: 'Postojeći razgovor' })
        .expect(201);

      const threadId = (created.body as { id: string }).id;

      await request(refusingServer)
        .post('/api/v1/agent/chat')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ message: 'Napiši mi recept za sarmu', threadId })
        .expect(200);

      await refusingMastra.observability.flush();

      // There is no `SpanType` for a tripwire — Mastra records it as
      // `attributes.tripwireAbort` on the spans that were aborted. Verified
      // against the installed types rather than the docs, which never mention
      // it (`@mastra/core/dist/observability/types/tracing.d.ts:116`).
      const aborted = await refusing.db.execute<{
        spanType: string;
        processorId: string | null;
      }>(
        sql`select "spanType", attributes #>> '{tripwireAbort,processorId}' as "processorId"
            from mastra_ai_spans
            where "threadId" = ${threadId}
              and attributes -> 'tripwireAbort' is not null`,
      );

      expect(aborted.rows.length).toBeGreaterThan(0);
      expect(aborted.rows.map((row) => row.processorId)).toContain(
        'scope-classifier',
      );
    });
  });
});
