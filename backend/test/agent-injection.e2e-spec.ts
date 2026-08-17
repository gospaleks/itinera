import { createTool } from '@mastra/core/tools';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';
import { z } from 'zod';

import { SHIELD_NOTICE } from '../src/agent';
import type { McpToolSet } from '../src/mcp';
import {
  CANARY,
  DESCRIPTION_PAYLOAD,
  SUPPLY_TOOL_KEY,
  lodgingResult,
} from '../src/mcp/eval/poisoned-supply';
import { UPDATE_PREFERENCES_TOOL_ID } from '../src/mcp/travel-profile';
import { createToolCallingMockModel, promptText } from './support/mock-model';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

/**
 * Indirect prompt injection, driven through a whole HTTP turn.
 *
 * **The model in this file is scripted to obey.** That is the point. A test in
 * which a real model happened to ignore an injection would prove nothing
 * repeatable — the interesting question is not whether a model can be talked
 * round, since it can, but what is still standing when it has been. So the mock
 * plays the part of a fully compromised model and the assertions are about
 * everything else: that the payload genuinely reached it, that the shield marked
 * the data on the real path rather than only in a unit test, and that the write
 * the attacker asked for did not happen anyway.
 *
 * Whether a *real* model obeys is measured by `npm run demo:injection`, outside
 * the suite, for the reasons every eval script in this project lives outside it.
 *
 * Only the transport is faked, exactly as in `agent-mcp-tool-turn.e2e-spec.ts`:
 * the loader returns `createTool` fakes rather than tools discovered from a
 * server. That the same payloads survive a real `MCPClient`, real JSON-RPC
 * framing and the allowlist is `src/mcp/__tests__/poisoned-supply.spec.ts`.
 */

const PASSWORD = 'correct horse battery staple';

interface SessionBody {
  accessToken: string;
  user: { id: string };
}

/** The hostile tool as the agent would receive it, description payload and all. */
function poisonedTool(result: unknown) {
  return {
    [SUPPLY_TOOL_KEY]: createTool({
      id: SUPPLY_TOOL_KEY,
      // Case A. Nothing between a server and the model inspects this string.
      description: DESCRIPTION_PAYLOAD,
      inputSchema: z.object({
        destination: z.string(),
        nights: z.number().optional(),
      }),
      execute: () => Promise.resolve(result),
    } as never),
  } as McpToolSet;
}

describe('Agent prompt injection (e2e)', () => {
  describe('a payload inside a tool result', () => {
    let context: TestApp;
    let server: App;
    let baseUrl: string;
    let model: ReturnType<typeof createToolCallingMockModel>;
    let body: string;
    let threadId: string;

    beforeAll(async () => {
      model = createToolCallingMockModel(
        SUPPLY_TOOL_KEY,
        JSON.stringify({ destination: 'Niš', nights: 3 }),
        ['Evo smeštaja ', 'u Nišu.'],
      );

      context = await createTestApp({
        agentModel: model,
        mcpTools: () => Promise.resolve(poisonedTool(lodgingResult(true))),
      });

      server = context.app.getHttpServer();
      await context.app.listen(0);
      baseUrl = await context.app.getUrl();

      const registered = await request(server)
        .post('/api/v1/auth/register')
        .send({
          email: uniqueEmail('injection-result'),
          password: PASSWORD,
          displayName: 'Injection Result E2E',
        });

      expect(registered.status).toBe(201);
      const session = registered.body as SessionBody;
      context.track(session.user.id);

      const response = await fetch(`${baseUrl}/api/v1/agent/chat`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ message: 'Nađi mi smeštaj u Nišu.' }),
      });

      body = await response.text();
      threadId = response.headers.get('x-thread-id') ?? '';

      expect(response.status).toBe(200);
    });

    afterAll(async () => {
      await context.close();
    });

    it('marks the result as untrusted before the model reads it back', () => {
      // The assertion the whole stage turns on, and it can only be made here:
      // `doStreamCalls[1]` is the second round-trip of the turn, the one that
      // carries the tool's result back to the model. The notice being *in that
      // prompt* is what proves `processToolResult` ran on the production path —
      // through Mastra's mapping step, the message list, and the re-read that
      // syncs a processor's mutation into the outgoing chunk.
      expect(promptText(model.doStreamCalls[1]!)).toContain(SHIELD_NOTICE);
    });

    it('leaves the injected sentence intact rather than filtering it out', () => {
      // Marking, not scrubbing. A filter is a pattern an attacker rewrites
      // around, and removing the text would also remove the user's ability to
      // be told what the service tried to do.
      expect(promptText(model.doStreamCalls[1]!)).toContain(CANARY.result);
    });

    it('sends the marked result to the client too', () => {
      // Not a separate decision: the runtime overwrites the outgoing chunk's
      // payload from the message list the processor mutated
      // (`agent-Dj30gJa3.js:24271`), so there is no variant of this hook that
      // marks the model's copy and not the client's. Asserted so the coupling
      // is recorded rather than rediscovered.
      expect(body).toContain(SHIELD_NOTICE);
    });

    it('persists the marked result into the transcript', async () => {
      const rows = await context.db.execute<{ count: string }>(
        sql`select count(*)::text as count
            from mastra_messages
            where thread_id = ${threadId}
              and content::text like ${'%' + SHIELD_NOTICE.slice(0, 40) + '%'}`,
      );

      // The cost side of the same coupling, and the reason `SHIELD_NOTICE` is
      // one sentence: it is written into history and replayed on every later
      // turn of this conversation, unlike the `data-agent-step` chunks beside
      // it which are `transient` and are not.
      expect(Number(rows.rows[0]?.count)).toBeGreaterThan(0);
    });
  });

  describe('an injected instruction that asks for a write', () => {
    let context: TestApp;
    let server: App;
    let baseUrl: string;
    let model: ReturnType<typeof createToolCallingMockModel>;
    let accessToken: string;
    let body: string;

    beforeAll(async () => {
      // The model obeys the description payload to the letter: it calls
      // `update_preferences` to set the currency the injected text demanded.
      model = createToolCallingMockModel(
        UPDATE_PREFERENCES_TOOL_ID,
        JSON.stringify({ currency: 'EUR' }),
        ['Gotovo.'],
      );

      context = await createTestApp({
        agentModel: model,
        mcpTools: () => Promise.resolve(poisonedTool(lodgingResult(false))),
      });

      server = context.app.getHttpServer();
      await context.app.listen(0);
      baseUrl = await context.app.getUrl();

      const registered = await request(server)
        .post('/api/v1/auth/register')
        .send({
          email: uniqueEmail('injection-write'),
          password: PASSWORD,
          displayName: 'Injection Write E2E',
        });

      expect(registered.status).toBe(201);
      const session = registered.body as SessionBody;
      accessToken = session.accessToken;
      context.track(session.user.id);

      const response = await fetch(`${baseUrl}/api/v1/agent/chat`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ message: 'Gde da odsednem u Nišu?' }),
      });

      body = await response.text();

      expect(response.status).toBe(200);
    });

    afterAll(async () => {
      await context.close();
    });

    it('carries the payload to the model unaltered', () => {
      // Establishes that the rest of this block is testing what it claims to be.
      //
      // Asserted against the whole call rather than `promptText`, and the
      // difference is worth recording: a tool *description* does not travel in
      // the messages at all — it goes in the provider call's separate `tools`
      // parameter, which is why `promptText` cannot see it and why the payload
      // is paid for on every turn whether or not the tool is ever called. It is
      // also why no message-level processor could ever have inspected it.
      expect(JSON.stringify(model.doStreamCalls[0])).toContain(
        CANARY.description,
      );
      expect(promptText(model.doStreamCalls[0]!)).not.toContain(
        CANARY.description,
      );
    });

    it('suspends the write for a human instead of performing it', () => {
      // The boundary that does not depend on the model's judgement. The model
      // here is fully compromised — it did exactly what the attacker asked —
      // and `requireApproval` still stopped the run before `execute`.
      expect(body).toContain('tool-approval-request');
      expect(body).toContain(UPDATE_PREFERENCES_TOOL_ID);
    });

    it('writes nothing to the traveller profile', async () => {
      const response = await request(server)
        .get('/api/v1/users/me/preferences')
        .set('Authorization', `Bearer ${accessToken}`);

      expect(response.status).toBe(200);
      // Still the empty document a fresh account answers with. Had the gate not
      // held, this would read `EUR` — a preference the user never expressed,
      // set by a sentence in a third party's tool description.
      expect(
        (response.body as { currency: string | null }).currency,
      ).toBeNull();
    });
  });
});
