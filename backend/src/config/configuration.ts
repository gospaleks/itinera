import { validateEnv, type Env } from './env.schema';

/**
 * The shape every consumer sees. Variables are flat in the environment and
 * grouped by concern here, so a service asks for `mail.host` rather than
 * remembering a screaming-snake-case name.
 */
export interface AppConfiguration {
  app: {
    nodeEnv: Env['NODE_ENV'];
    isProduction: boolean;
    isTest: boolean;
    port: number;
    apiUrl: string;
    frontendUrl: string;
    corsOrigins: string[];
    /** Reverse-proxy hops to trust. `0` means Express's `trust proxy` stays off. */
    trustProxy: number;
    /** The release tag this build is, e.g. `v1.4.0`; `dev` outside a release build. */
    version: string;
  };
  database: {
    url: string;
    testUrl?: string;
  };
  jwt: {
    accessSecret: string;
    refreshSecret: string;
    accessTtl: string;
    refreshTtl: string;
  };
  argon2: {
    memoryCost: number;
    timeCost: number;
    parallelism: number;
  };
  tokens: {
    emailVerificationTtlHours: number;
    passwordResetTtlMinutes: number;
  };
  mail: {
    host: string;
    port: number;
    secure: boolean;
    user?: string;
    password?: string;
    fromName: string;
    fromAddress: string;
  };
  agent: {
    /** Main conversational model, a Mastra Model Router `provider/model` string. */
    model: string;
    /** Cheap model for the scope classifier and thread titles. */
    modelLite: string;
    /** Optional fallback tried when the main model errors. */
    modelFallback?: string;
    googleApiKey: string;
    openRouterApiKey?: string;
  };
  /**
   * Credentials for the MCP servers the agent consumes.
   *
   * Its own block rather than a field on `agent`, because what belongs here is
   * "how a server is reached" and the consumer is `src/mcp/`, not the agent.
   * Phase 3 stage 4 adds Frankfurter alongside — which needs no key at all, and
   * would read very oddly hanging off `agent`.
   */
  mcp: {
    /** Absent means the Mapbox server is not registered at all. */
    mapboxToken?: string;
  };
  /**
   * Where the agent's stays and activities come from.
   *
   * Its own block for the same reason `mcp` is: the consumer is
   * `src/mcp/travel-supply/`, and a future real provider would add credentials
   * here rather than to `agent`. `off` means the supply tools are never built —
   * see the reasoning on `SUPPLY_PROVIDER` in `env.schema.ts`.
   */
  supply: {
    provider: Env['SUPPLY_PROVIDER'];
    seed: number;
  };
}

/**
 * Exported for the config specs: it lets a test drive the env → configuration
 * mapping from a constructed `Env` without mutating `process.env`, which
 * persists across spec files in a Jest worker and would leak between suites.
 */
export function buildConfiguration(env: Env): AppConfiguration {
  return {
    app: {
      nodeEnv: env.NODE_ENV,
      isProduction: env.NODE_ENV === 'production',
      isTest: env.NODE_ENV === 'test',
      port: env.PORT,
      apiUrl: env.API_URL,
      frontendUrl: env.FRONTEND_URL,
      corsOrigins: env.CORS_ORIGINS,
      trustProxy: env.TRUST_PROXY,
      version: env.APP_VERSION,
    },
    database: {
      url: env.DATABASE_URL,
      testUrl: env.DATABASE_URL_TEST,
    },
    jwt: {
      accessSecret: env.JWT_ACCESS_SECRET,
      refreshSecret: env.JWT_REFRESH_SECRET,
      accessTtl: env.JWT_ACCESS_TTL,
      refreshTtl: env.JWT_REFRESH_TTL,
    },
    argon2: {
      memoryCost: env.ARGON2_MEMORY_COST,
      timeCost: env.ARGON2_TIME_COST,
      parallelism: env.ARGON2_PARALLELISM,
    },
    tokens: {
      emailVerificationTtlHours: env.EMAIL_VERIFICATION_TTL_HOURS,
      passwordResetTtlMinutes: env.PASSWORD_RESET_TTL_MINUTES,
    },
    mail: {
      host: env.MAIL_HOST,
      port: env.MAIL_PORT,
      secure: env.MAIL_SECURE,
      user: env.MAIL_USER,
      password: env.MAIL_PASSWORD,
      fromName: env.MAIL_FROM_NAME,
      fromAddress: env.MAIL_FROM_ADDRESS,
    },
    agent: {
      model: env.AGENT_MODEL,
      modelLite: env.AGENT_MODEL_LITE,
      modelFallback: env.AGENT_MODEL_FALLBACK,
      googleApiKey: env.GOOGLE_GENERATIVE_AI_API_KEY,
      openRouterApiKey: env.OPENROUTER_API_KEY,
    },
    mcp: {
      mapboxToken: env.MAPBOX_ACCESS_TOKEN,
    },
    supply: {
      provider: env.SUPPLY_PROVIDER,
      seed: env.SEED,
    },
  };
}

let cached: AppConfiguration | undefined;

/**
 * `process.env` is read here and in `env.schema.ts` and nowhere else in `src/`
 * (docs/03-backend-conventions.md §7). Memoised because NestJS invokes the
 * factory more than once and re-validating is pointless work.
 */
export function loadConfiguration(): AppConfiguration {
  cached ??= buildConfiguration(validateEnv(process.env));
  return cached;
}

export default loadConfiguration;
