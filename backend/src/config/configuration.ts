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
}

function buildConfiguration(env: Env): AppConfiguration {
  return {
    app: {
      nodeEnv: env.NODE_ENV,
      isProduction: env.NODE_ENV === 'production',
      isTest: env.NODE_ENV === 'test',
      port: env.PORT,
      apiUrl: env.API_URL,
      frontendUrl: env.FRONTEND_URL,
      corsOrigins: env.CORS_ORIGINS,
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
