import type { Mastra } from '@mastra/core/mastra';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types';

import { GET_WEATHER_FORECAST_TOOL_ID, MASTRA_INSTANCE } from '../src/agent';
import { stubFetch } from '../src/agent/__tests__/stub-fetch';
import { createToolCallingMockModel } from './support/mock-model';
import { createTestApp, uniqueEmail, type TestApp } from './support/test-app';

/**
 * What one tool-calling turn leaves behind, on the wire and in the database.
 *
 * **This file closes the debt recorded in CLAUDE.md §4.5.47.** Stage 5 asserted
 * the tools' progress events against a recording writer in unit specs and then
 * checked the rest by hand — a Postman run against real Gemini, plus a SQL query
 * — because doing it automatically needed a model that calls a tool, and there
 * was none. The findings were real but unrepeatable, which is the worst kind of
 * verified: nothing would notice if an upgrade broke them.
 *
 * The two properties are opposites and both matter. Progress events must
 * **arrive** (they are the only thing a client can render while the model waits
 * on a third party) and must **not persist** (they are declared
 * `transient: true`, or "Locating Niš…" replays on every history read forever).
 * The stream cannot show the second — `transient` is a persistence directive and
 * is stripped before the chunk goes out — so it is asserted in SQL.
 *
 * The network is stubbed. Open-Meteo is keyless but it is also third-party,
 * rate-limited and different every day; `src/agent/__tests__/stub-fetch.ts`
 * gives the reasoning for faking it here and for faking nothing else.
 */

const PASSWORD = 'correct horse battery staple';

const NIS = {
  results: [
    {
      name: 'Niš',
      latitude: 43.32472,
      longitude: 21.90333,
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

interface SessionBody {
  accessToken: string;
  user: { id: string };
}

describe('Agent tool turn (e2e)', () => {
  let context: TestApp;
  let server: App;
  let baseUrl: string;
  let mastra: Mastra;

  beforeAll(async () => {
    context = await createTestApp({
      agentModel: createToolCallingMockModel(
        GET_WEATHER_FORECAST_TOOL_ID,
        JSON.stringify({ location: 'Niš' }),
        ['U Nišu ', 'je sunčano.'],
      ),
      // Two responses, in the order the tool makes them: geocode, then
      // forecast. A third request would throw — the stub is deliberately strict
      // so an unexpected call is a failure rather than a plausible answer.
      toolHttp: { fetch: stubFetch([{ body: NIS }, { body: FORECAST }]).fetch },
    });

    server = context.app.getHttpServer();

    // A real socket: supertest buffers the body, and the stream is the subject.
    await context.app.listen(0);
    baseUrl = await context.app.getUrl();
    mastra = context.app.get<Mastra>(MASTRA_INSTANCE);
  });

  afterAll(async () => {
    await context.close();
  });

  const register = async () => {
    const response = await request(server)
      .post('/api/v1/auth/register')
      .send({
        email: uniqueEmail('tool-turn'),
        password: PASSWORD,
        displayName: 'Tool Turn E2E',
      });

    expect(response.status).toBe(201);

    const body = response.body as SessionBody;
    context.track(body.user.id);

    return body;
  };

  let body: string;
  let threadId: string;

  beforeAll(async () => {
    const session = await register();

    const response = await fetch(`${baseUrl}/api/v1/agent/chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ message: 'Kakvo je vreme u Nišu?' }),
    });

    body = await response.text();
    threadId = response.headers.get('x-thread-id') ?? '';

    expect(response.status).toBe(200);
  });

  it('puts the tool call on the wire under the tool id, not the variable name', () => {
    // Mastra derives `toolName` from the *record key* the tool is registered
    // under, which is why `tools/index.ts` keys by id. Until now this was only
    // known from a manual Postman run (CLAUDE.md §4.5.40).
    expect(body).toContain(GET_WEATHER_FORECAST_TOOL_ID);
    expect(body).not.toContain('weatherTool');
  });

  it('streams the tool progress events to the client', () => {
    // The whole reason the tools emit them: a tool call is the one part of a
    // turn where the stream goes quiet, and this is what a client renders in
    // that gap. `toAISdkStream` was suspected of swallowing custom data parts
    // (upstream #9874); it does not, and this is now asserted rather than
    // remembered.
    expect(body).toContain('data-agent-step');
    expect(body).toContain('Locating Niš');
    expect(body).toContain('Forecast for Niš');
  });

  it('keeps the assistant reply', () => {
    expect(body).toContain('sunčano');
  });

  it('writes no progress event into the transcript', async () => {
    const rows = await context.db.execute<{ count: string }>(
      sql`select count(*)::text as count
          from mastra_messages
          where thread_id = ${threadId}
            and content::text like '%data-agent-step%'`,
    );

    // `transient: true` doing its job. Without it Mastra 1.57 persists `data-*`
    // chunks by default and every history read replays "Locating Niš…" as part
    // of the conversation.
    expect(rows.rows[0]?.count).toBe('0');
  });

  it('keeps the tool call itself in the transcript', async () => {
    const rows = await context.db.execute<{ count: string }>(
      sql`select count(*)::text as count
          from mastra_messages
          where thread_id = ${threadId}
            and content::text like ${'%' + GET_WEATHER_FORECAST_TOOL_ID + '%'}`,
    );

    // The other half, and the reason "strip everything transient" would be the
    // wrong fix: the call and its result must survive, because the model needs
    // them in context on the next turn.
    expect(Number(rows.rows[0]?.count)).toBeGreaterThan(0);
  });

  it('records the tool call as its own span', async () => {
    await mastra.observability.flush();

    const rows = await context.db.execute<{ name: string }>(
      sql`select name from mastra_ai_spans
          where "threadId" = ${threadId} and "spanType" = 'tool_call'`,
    );

    // The span the phase-3 MCP comparison is measured on: this is the native
    // tool's baseline, and it did not exist in any automated run before now.
    expect(rows.rows.length).toBeGreaterThan(0);
    expect(rows.rows.map((row) => row.name).join(' ')).toContain(
      GET_WEATHER_FORECAST_TOOL_ID,
    );
  });
});
