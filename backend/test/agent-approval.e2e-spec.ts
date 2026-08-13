import request from 'supertest';
import type { App } from 'supertest/types';

import { UPDATE_PREFERENCES_TOOL_ID } from '../src/mcp';
import { createToolCallingMockModel } from './support/mock-model';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

/**
 * The human-in-the-loop gate on the agent's only write path.
 *
 * **What makes this worth an e2e rather than unit specs.** Every part of the
 * approval flow is somebody else's code doing something subtle: Mastra suspends
 * a run and writes a snapshot to `mastra_workflow_snapshot`, `@mastra/ai-sdk`
 * translates the suspension into two UI message parts, and the resume is a
 * *second HTTP request* whose stream continues an assistant message the first
 * one began. None of that is observable without a real database, a real
 * controller and a model that actually calls the tool.
 *
 * The properties asserted here are the ones that would be embarrassing to get
 * wrong, in the order they matter:
 *
 * 1. **Nothing is written before a human says yes.** This is the whole feature.
 * 2. **The pending call is readable back from storage**, with the arguments that
 *    will actually run — so a browser that was reloaded can re-render the
 *    dialog.
 * 3. **Approving writes; declining does not**, and both continue the
 *    conversation rather than dead-ending it.
 * 4. **The approval cannot be answered by anyone but its owner**, and that is a
 *    property of the request shape rather than of a check: there is no `runId`
 *    field, so another user's run is unreachable rather than rejected.
 * 5. **A suspended run survives the process that created it.** Test 6 builds a
 *    second application against the same database and answers through it, which
 *    is the honest form of "survives a restart" — a different `Mastra`, a
 *    different agent instance, the same snapshot rows.
 *
 * The network is not touched: `mcpTools` defaults to the empty loader and the
 * model is a mock. The *database* is real, which is the point — the snapshot is
 * the thing under test.
 */

const PASSWORD = 'correct horse battery staple';

/** What the model proposes, and what must not be written until it is approved. */
const PATCH = { budgetTier: 'mid' } as const;

interface SessionBody {
  accessToken: string;
  user: { id: string };
}

interface PendingBody {
  pending: {
    toolCallId: string;
    toolName: string;
    args: Record<string, unknown>;
    suspendedAt: string;
  } | null;
}

interface PreferencesBody {
  budgetTier: string | null;
}

const agentModel = () =>
  createToolCallingMockModel(
    UPDATE_PREFERENCES_TOOL_ID,
    JSON.stringify(PATCH),
    ['Sačuvano. ', 'Budžet je sada srednji.'],
  );

describe('Agent tool approval (e2e)', () => {
  let context: TestApp;
  let server: App;
  let baseUrl: string;

  let token: string;
  let userId: string;

  /** A second account, for the ownership assertions. */
  let otherToken: string;

  beforeAll(async () => {
    context = await createTestApp({ agentModel: agentModel() });

    // Read with `fetch` rather than supertest, for the reason
    // `agent-chat.e2e-spec.ts` gives: supertest buffers the whole body, and
    // these responses are streams whose *parts* are the assertion.
    await context.app.listen(0);
    baseUrl = await context.app.getUrl();
    server = context.app.getHttpServer();

    const session = await register();
    token = session.token;
    userId = session.userId;

    otherToken = (await register()).token;
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  async function register(): Promise<{ token: string; userId: string }> {
    const response = await request(server)
      .post('/api/v1/auth/register')
      .send({
        email: uniqueEmail('approval'),
        password: PASSWORD,
        displayName: 'Approval E2E',
      })
      .expect(201);

    const body = response.body as SessionBody;
    context.track(body.user.id);

    return { token: body.accessToken, userId: body.user.id };
  }

  /** Sends a chat turn and returns the raw SSE body plus the thread it ran in. */
  async function chat(
    accessToken: string,
    message: string,
    threadId?: string,
  ): Promise<{ body: string; threadId: string }> {
    const response = await fetch(`${baseUrl}/api/v1/agent/chat`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(threadId ? { message, threadId } : { message }),
    });

    expect(response.status).toBe(200);

    return {
      body: await response.text(),
      threadId: response.headers.get('x-thread-id') ?? '',
    };
  }

  async function answer(
    accessToken: string,
    body: Record<string, unknown>,
  ): Promise<{ status: number; body: string }> {
    const response = await fetch(`${baseUrl}/api/v1/agent/chat/approval`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    return { status: response.status, body: await response.text() };
  }

  const pendingIn = async (
    accessToken: string,
    threadId: string,
  ): Promise<PendingBody> =>
    (
      await request(server)
        .get(`/api/v1/agent/threads/${threadId}/pending-approval`)
        .set('authorization', `Bearer ${accessToken}`)
        .expect(200)
    ).body as PendingBody;

  const budgetTierOf = async (accessToken: string): Promise<string | null> =>
    (
      (
        await request(server)
          .get('/api/v1/users/me/preferences')
          .set('authorization', `Bearer ${accessToken}`)
          .expect(200)
      ).body as PreferencesBody
    ).budgetTier;

  describe('a turn that proposes a write', () => {
    let threadId: string;
    let body: string;

    beforeAll(async () => {
      ({ body, threadId } = await chat(
        token,
        'Zapamti da putujem srednjim budžetom.',
      ));
    });

    it('suspends and asks, instead of answering', () => {
      // Both parts, because they carry different things and a client needs
      // both: the protocol-level request, and the data part naming the tool and
      // the arguments (@mastra/ai-sdk/dist/index.js:9195-9211).
      expect(body).toContain('tool-approval-request');
      expect(body).toContain('data-tool-call-approval');
      expect(body).toContain(UPDATE_PREFERENCES_TOOL_ID);
    });

    it('writes nothing to the profile', async () => {
      // The assertion the whole feature exists for. The tool's `execute` has
      // not run: Mastra pauses *before* it, so there is no window in which the
      // write happened and was rolled back.
      await expect(budgetTierOf(token)).resolves.toBeNull();
    });

    it('still reports the thread, because it is a real conversation', () => {
      // Unlike a guardrail refusal, a suspended turn persisted the user's
      // message and is waiting for them. Withholding the id here would strand
      // the approval in a thread the client cannot name.
      expect(threadId).not.toBe('');
    });

    it('offers the pending call back, with the arguments that will run', async () => {
      const { pending } = await pendingIn(token, threadId);

      expect(pending).toMatchObject({
        toolName: UPDATE_PREFERENCES_TOOL_ID,
        args: PATCH,
      });

      // Read out of the run's stored snapshot rather than remembered by the
      // client, which is what lets a reloaded browser show the real change at
      // stake rather than one it was told about.
      expect(typeof pending?.toolCallId).toBe('string');
      expect(Date.parse(pending?.suspendedAt ?? '')).not.toBeNaN();
    });

    it('is invisible to another user, who sees a thread they do not own', async () => {
      await request(server)
        .get(`/api/v1/agent/threads/${threadId}/pending-approval`)
        .set('authorization', `Bearer ${otherToken}`)
        .expect(403);
    });

    it('cannot be answered by another user', async () => {
      // 403 rather than 404, and the distinction is the point: the request
      // never reaches the run lookup, because `requireOwned` rejects the thread
      // first. There is no `runId` field through which the run could have been
      // named directly.
      const { status } = await answer(otherToken, { threadId, approved: true });

      expect(status).toBe(403);
    });

    it('rejects a body that tries to name a user', async () => {
      // `strictObject`, so hard rule 4 holds at the request boundary too: the
      // write is scoped to the JWT's subject and there is no field to say
      // otherwise.
      const { status } = await answer(token, {
        threadId,
        approved: true,
        userId,
      });

      expect(status).toBe(400);
    });

    it('rejects an answer naming a tool call that is not pending', async () => {
      const { status } = await answer(token, {
        threadId,
        approved: true,
        toolCallId: 'not-the-pending-call',
      });

      expect(status).toBe(404);
    });
  });

  describe('approving', () => {
    let threadId: string;

    beforeAll(async () => {
      ({ threadId } = await chat(
        token,
        'Zapamti da putujem srednjim budžetom.',
      ));
    });

    it('writes the change and continues the conversation', async () => {
      const { status, body } = await answer(token, {
        threadId,
        approved: true,
      });

      expect(status).toBe(200);
      // The continuation is a reply, not another question: the tool ran, its
      // result reached the model, and the model answered.
      expect(body).toContain('Sačuvano');

      await expect(budgetTierOf(token)).resolves.toBe('mid');
    });

    it('clears the pending approval once the run has finished', async () => {
      // Mastra deletes a run's snapshot when it reaches a terminal state, so
      // this also proves an approval cannot be replayed.
      await expect(pendingIn(token, threadId)).resolves.toEqual({
        pending: null,
      });
    });

    it('answers 404 when there is nothing left to approve', async () => {
      const { status } = await answer(token, { threadId, approved: true });

      expect(status).toBe(404);
    });
  });

  describe('declining', () => {
    let threadId: string;

    beforeAll(async () => {
      ({ threadId } = await chat(
        otherToken,
        'Zapamti da putujem srednjim budžetom.',
      ));
    });

    let declined: { status: number; body: string };

    it('writes nothing', async () => {
      declined = await answer(otherToken, { threadId, approved: false });

      expect(declined.status).toBe(200);
      await expect(budgetTierOf(otherToken)).resolves.toBeNull();
    });

    it('tells the model, which answers instead of asking again', () => {
      // **This is the assertion that settles a real open question.** Mastra's
      // `declineToolCall` takes no reason — it is `resumeStream({ approved:
      // false })` and nothing more (`@mastra/core/dist/agent-Dj30gJa3.js:35714`)
      // — so what the model actually *sees* was not obvious from the types. It
      // sees the call resolved: the mock in this suite answers with text only
      // once a `tool-result` part is in its prompt, and it answers, so a
      // declined call reaches the model as a resolved tool call carrying
      // Mastra's built-in "not approved" message rather than as an unanswered
      // one. Had it arrived as nothing, the mock would have called the tool
      // again and this turn would have suspended a second time.
      expect(declined.body).toContain('text-delta');
      expect(declined.body).not.toContain('tool-approval-request');
    });

    it('clears the pending approval', async () => {
      await expect(pendingIn(otherToken, threadId)).resolves.toEqual({
        pending: null,
      });
    });
  });

  describe('an unknown thread', () => {
    const unknown = '00000000-0000-7000-8000-000000000000';

    it('is 404 on the discovery route', async () => {
      await request(server)
        .get(`/api/v1/agent/threads/${unknown}/pending-approval`)
        .set('authorization', `Bearer ${token}`)
        .expect(404);
    });

    it('is 404 on the approval route', async () => {
      const { status } = await answer(token, {
        threadId: unknown,
        approved: true,
      });

      expect(status).toBe(404);
    });
  });

  describe('surviving the process that created it', () => {
    it('is answerable through a second application against the same database', async () => {
      // **The honest form of "survives a restart".** A second `createTestApp`
      // builds a second `Mastra`, a second agent instance and a second mock
      // model; nothing is shared but PostgreSQL. So the run can only be found
      // the way production would find it after a redeploy — by reading
      // `mastra_workflow_snapshot` through `listSuspendedRuns`.
      //
      // It is also not a special path: the approval route has no in-memory
      // shortcut to fall back on, so every approval in this file already went
      // through the same lookup. This test proves the storage is really what
      // was doing the work.
      const { threadId } = await chat(
        token,
        'Zapamti da putujem srednjim budžetom.',
      );

      const restarted = await createTestApp({ agentModel: agentModel() });

      try {
        await restarted.app.listen(0);
        const restartedUrl = await restarted.app.getUrl();

        const found = (
          await request(restarted.app.getHttpServer())
            .get(`/api/v1/agent/threads/${threadId}/pending-approval`)
            .set('authorization', `Bearer ${token}`)
            .expect(200)
        ).body as PendingBody;

        expect(found.pending).toMatchObject({
          toolName: UPDATE_PREFERENCES_TOOL_ID,
          args: PATCH,
        });

        const response = await fetch(
          `${restartedUrl}/api/v1/agent/chat/approval`,
          {
            method: 'POST',
            headers: {
              authorization: `Bearer ${token}`,
              'content-type': 'application/json',
            },
            body: JSON.stringify({ threadId, approved: true }),
          },
        );

        expect(response.status).toBe(200);
        expect(await response.text()).toContain('Sačuvano');
      } finally {
        // Not `restarted.close()`: that deletes the tracked users, and this
        // application tracked none — the accounts belong to the outer app,
        // which cleans them up in `afterAll`.
        await restarted.app.close();
      }
    }, 60_000);
  });
});
