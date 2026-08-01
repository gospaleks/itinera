import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { ZodValidationException } from 'nestjs-zod';

import {
  DomainException,
  ERROR_CODES,
  type ErrorCode,
  type ErrorResponse,
} from '../exceptions';

/** Fallback mapping for framework-thrown `HttpException`s. */
const STATUS_TO_CODE: Partial<Record<number, ErrorCode>> = {
  [HttpStatus.BAD_REQUEST]: ERROR_CODES.VALIDATION_FAILED,
  [HttpStatus.UNAUTHORIZED]: ERROR_CODES.UNAUTHENTICATED,
  [HttpStatus.FORBIDDEN]: ERROR_CODES.FORBIDDEN,
  [HttpStatus.NOT_FOUND]: ERROR_CODES.NOT_FOUND,
  [HttpStatus.TOO_MANY_REQUESTS]: ERROR_CODES.RATE_LIMITED,
};

/**
 * A plain number rather than `HttpStatus.INTERNAL_SERVER_ERROR`, because the
 * status being compared originates in `DomainException`, which deliberately
 * knows nothing about NestJS. Comparing the two would mix an enum with a number.
 */
const SERVER_ERROR_STATUS = 500;

interface Described {
  statusCode: number;
  code: ErrorCode;
  message: string;
  details?: ErrorResponse['details'];
}

/**
 * Turns every failure into the one envelope described in
 * docs/03-backend-conventions.md §4.
 *
 * Catching everything is deliberate: a route that throws something unforeseen
 * must still answer in the documented shape, and must not leak a stack trace, a
 * SQL fragment, or an internal identifier while doing it.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: PinoLogger) {
    this.logger.setContext(AllExceptionsFilter.name);
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request & { id?: unknown }>();
    const response = http.getResponse<Response>();

    const described = this.describe(exception);

    const body: ErrorResponse = {
      statusCode: described.statusCode,
      code: described.code,
      message: described.message,
      timestamp: new Date().toISOString(),
      path: request.originalUrl || request.url,
      ...(typeof request.id === 'string' || typeof request.id === 'number'
        ? { requestId: String(request.id) }
        : {}),
      ...(described.details ? { details: described.details } : {}),
    };

    if (described.statusCode >= SERVER_ERROR_STATUS) {
      // Full detail goes to the log and nowhere near the response.
      this.logger.error(
        { err: exception, code: body.code, path: body.path },
        'request.failed',
      );
    } else {
      this.logger.warn(
        { code: body.code, statusCode: body.statusCode, path: body.path },
        'request.rejected',
      );
    }

    response.status(described.statusCode).json(body);
  }

  private describe(exception: unknown): Described {
    if (exception instanceof DomainException) {
      return {
        statusCode: exception.httpStatus,
        code: exception.code,
        message: exception.message,
      };
    }

    if (exception instanceof ZodValidationException) {
      return {
        statusCode: HttpStatus.BAD_REQUEST,
        code: ERROR_CODES.VALIDATION_FAILED,
        message: 'Request validation failed',
        details: toFieldErrors(exception.getZodError()),
      };
    }

    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();

      // A 5xx from the framework is still an internal failure: report it as one
      // rather than forwarding a message that was never written for a user.
      if (statusCode >= SERVER_ERROR_STATUS) {
        return {
          statusCode,
          code: ERROR_CODES.INTERNAL_ERROR,
          message: 'An unexpected error occurred',
        };
      }

      return {
        statusCode,
        code: STATUS_TO_CODE[statusCode] ?? ERROR_CODES.INTERNAL_ERROR,
        message: exception.message,
      };
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: ERROR_CODES.INTERNAL_ERROR,
      message: 'An unexpected error occurred',
    };
  }
}

/**
 * `getZodError()` is typed `unknown`, so narrow rather than assert — a shape
 * change in nestjs-zod should degrade to "no details", not crash the filter
 * that exists to stop crashes from escaping.
 */
function toFieldErrors(error: unknown): ErrorResponse['details'] {
  if (typeof error !== 'object' || error === null || !('issues' in error)) {
    return undefined;
  }

  const { issues } = error;
  if (!Array.isArray(issues)) {
    return undefined;
  }

  return issues.map((raw): { field: string; message: string } => {
    const issue = raw as { path?: unknown; message?: unknown };
    return {
      field: Array.isArray(issue.path) ? issue.path.join('.') : '',
      message:
        typeof issue.message === 'string' ? issue.message : 'Invalid value',
    };
  });
}
