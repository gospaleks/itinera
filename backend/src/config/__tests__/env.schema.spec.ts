import { buildConfiguration } from '../configuration';
import { validateEnv } from '../env.schema';

/**
 * A minimal raw environment that passes validation. Specs clone and mutate it
 * rather than touching `process.env`, which persists across spec files in a
 * Jest worker.
 */
function validRawEnv(): Record<string, unknown> {
  return {
    NODE_ENV: 'development',
    API_URL: 'http://localhost:3000',
    FRONTEND_URL: 'http://localhost:5173',
    CORS_ORIGINS: 'http://localhost:5173',
    DATABASE_URL: 'postgresql://itinera:itinera@localhost:5432/itinera',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
    MAIL_HOST: 'localhost',
    MAIL_FROM_ADDRESS: 'noreply@example.com',
    AGENT_MODEL: 'google/gemini-3.6-flash',
    AGENT_MODEL_LITE: 'google/gemini-3.5-flash-lite',
    GOOGLE_GENERATIVE_AI_API_KEY: 'test-key',
  };
}

describe('EnvSchema — agent variables', () => {
  it('parses the model strings and hands them to the agent config section', () => {
    const config = buildConfiguration(validateEnv(validRawEnv()));

    expect(config.agent).toEqual({
      model: 'google/gemini-3.6-flash',
      modelLite: 'google/gemini-3.5-flash-lite',
      modelFallback: undefined,
      googleApiKey: 'test-key',
      openRouterApiKey: undefined,
    });
  });

  it.each(['AGENT_MODEL', 'AGENT_MODEL_LITE', 'GOOGLE_GENERATIVE_AI_API_KEY'])(
    'refuses to start without %s',
    (variable) => {
      const raw = validRawEnv();
      delete raw[variable];

      expect(() => validateEnv(raw)).toThrow(variable);
    },
  );

  it('rejects a model identifier that is not provider/model shaped', () => {
    const raw = validRawEnv();
    raw.AGENT_MODEL = 'gemini-3.6-flash';

    expect(() => validateEnv(raw)).toThrow('AGENT_MODEL');
  });

  it('accepts gateway identifiers carrying a second slash', () => {
    const raw = validRawEnv();
    raw.AGENT_MODEL_FALLBACK = 'openrouter/deepseek/deepseek-chat';
    raw.OPENROUTER_API_KEY = 'or-key';

    const env = validateEnv(raw);
    expect(env.AGENT_MODEL_FALLBACK).toBe('openrouter/deepseek/deepseek-chat');
  });

  it('requires OPENROUTER_API_KEY the moment any model routes through the gateway', () => {
    // Without this pairing the misconfiguration would only surface
    // mid-conversation, on the first fallback attempt.
    const raw = validRawEnv();
    raw.AGENT_MODEL_FALLBACK = 'openrouter/deepseek/deepseek-chat';

    expect(() => validateEnv(raw)).toThrow('OPENROUTER_API_KEY');
  });

  it('keeps the fallback truly optional', () => {
    const env = validateEnv(validRawEnv());

    expect(env.AGENT_MODEL_FALLBACK).toBeUndefined();
    expect(env.OPENROUTER_API_KEY).toBeUndefined();
  });
});

describe('EnvSchema — mcp variables', () => {
  it('boots without a Mapbox token', () => {
    // The degraded mode is not an edge case: it is the mode every spec in this
    // suite runs in, and the mode a fresh clone starts in. If this ever became
    // required, `npm test` would need a Mapbox account.
    const config = buildConfiguration(validateEnv(validRawEnv()));

    expect(config.mcp).toEqual({ mapboxToken: undefined });
  });

  it('carries the token into the mcp section, not the agent one', () => {
    const raw = validRawEnv();
    raw.MAPBOX_ACCESS_TOKEN = 'pk.test-token';

    const config = buildConfiguration(validateEnv(raw));

    expect(config.mcp.mapboxToken).toBe('pk.test-token');
    // The grouping is the assertion. `src/mcp/` reads `config.mcp`; putting a
    // server credential on `agent` would read as a model setting and would have
    // nowhere sensible to put Frankfurter, which needs no credential at all.
    expect(config.agent).not.toHaveProperty('mapboxToken');
  });

  it('rejects an empty token rather than treating it as absent', () => {
    // An empty string is a half-finished .env, not a decision to run without
    // maps. Absent and empty must not mean the same thing.
    const raw = validRawEnv();
    raw.MAPBOX_ACCESS_TOKEN = '';

    expect(() => validateEnv(raw)).toThrow('MAPBOX_ACCESS_TOKEN');
  });
});

describe('EnvSchema — release version', () => {
  it('defaults to dev, so a clone boots without knowing about releases', () => {
    const config = buildConfiguration(validateEnv(validRawEnv()));

    expect(config.app.version).toBe('dev');
  });

  it('carries a baked-in release tag through unchanged', () => {
    const raw = validRawEnv();
    raw.APP_VERSION = 'v1.4.0';

    const config = buildConfiguration(validateEnv(raw));

    expect(config.app.version).toBe('v1.4.0');
  });

  it('rejects an empty value rather than reporting a blank version', () => {
    // An empty build argument is a broken release build, not a decision to be
    // unversioned. Reporting "" would make the deploy check fail with nothing
    // pointing at why.
    const raw = validRawEnv();
    raw.APP_VERSION = '';

    expect(() => validateEnv(raw)).toThrow('APP_VERSION');
  });
});
