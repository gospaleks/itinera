import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { Params } from 'nestjs-pino';

import type { AppConfiguration } from './configuration';

/**
 * Values that must never reach a log line, redacted by configuration rather
 * than by remembering to omit them at each call site
 * (docs/03-backend-conventions.md §9).
 *
 * `cookie` and `set-cookie` are here for a specific reason: the refresh token
 * travels in exactly those two headers. Redacting the Authorization header but
 * not the cookie would leave the longer-lived credential — the one whose
 * rotation and family revocation the whole design protects — in plain text on
 * every authentication response.
 */
const REDACTED_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'req.body.password',
  'req.body.newPassword',
  'req.body.currentPassword',
  'req.body.token',
];

export function buildLoggerOptions(config: AppConfiguration): Params {
  const { isProduction, isTest } = config.app;
  const isDevelopment = !isProduction && !isTest;

  return {
    pinoHttp: {
      // Tests assert on behaviour, not on log output; leaving this at `info`
      // buries a failing assertion under request noise.
      level: isTest ? 'silent' : isDevelopment ? 'debug' : 'info',

      /**
       * One id per request, echoed back so a user reporting a failure can quote
       * the same value that appears in the error envelope and in the log.
       */
      genReqId: (req: IncomingMessage, res: ServerResponse): string => {
        const forwarded = req.headers['x-request-id'];
        const id =
          typeof forwarded === 'string' && forwarded.length > 0
            ? forwarded
            : randomUUID();

        res.setHeader('X-Request-Id', id);
        return id;
      },

      redact: {
        paths: REDACTED_PATHS,
        censor: '[Redacted]',
      },

      // pino-http already logs method, path, status and duration for every
      // request. A separate LoggingInterceptor would only duplicate it.
      autoLogging: true,

      transport: isDevelopment
        ? {
            target: 'pino-pretty',
            options: {
              singleLine: true,
              colorize: true,
              translateTime: 'SYS:HH:MM:ss.l',
              ignore: 'pid,hostname',
            },
          }
        : undefined,
    },
  };
}
