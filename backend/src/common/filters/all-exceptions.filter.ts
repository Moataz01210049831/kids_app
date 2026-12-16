import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';

import type { AppRequest } from '../http-request';

/** The single error shape every endpoint returns. */
export interface ErrorBody {
  statusCode: number;
  error: string;
  message: string | string[];
  /** Machine-readable reason, e.g. invalid_credentials, token_expired (auth errors). */
  code?: string;
  /** Which limit was hit (quota errors: child, parent or storage). */
  scope?: string;
  /** Publication conflicts: the artwork's current publication state. */
  state?: string;
  /** Seconds until the client may retry (429). Also sent as the Retry-After header. */
  retryAfterSeconds?: number;
  requestId?: string;
  path: string;
  timestamp: string;
}

/**
 * Turns every thrown error into ErrorBody.
 * - HttpExceptions keep their status and message (validation errors list the failed fields).
 * - Anything else becomes a generic 500: no stack traces, driver messages or internals reach clients.
 * - Logs carry the method, path, status and request id; never bodies, headers or query strings.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<AppRequest>();
    const response = http.getResponse<Response>();
    const body = toErrorBody(exception, request);

    const where = `${request.method} ${request.originalUrl.split('?')[0]} → ${body.statusCode} [${body.requestId ?? '-'}]`;
    if (body.statusCode >= 500) {
      const detail = exception instanceof Error ? `${exception.name}: ${exception.message}` : 'Unknown error';
      this.logger.error(`${where} ${detail}`, exception instanceof Error ? exception.stack : undefined);
    } else if (body.statusCode !== HttpStatus.NOT_FOUND) {
      this.logger.warn(where);
    }

    if (response.headersSent) return;
    if (body.retryAfterSeconds !== undefined) response.setHeader('Retry-After', String(body.retryAfterSeconds));
    response.status(body.statusCode).json(body);
  }
}

export function toErrorBody(exception: unknown, request: Pick<AppRequest, 'id' | 'originalUrl'>): ErrorBody {
  // originalUrl keeps the public prefix; the query string is dropped (it may carry tokens or personal data).
  const path = request.originalUrl.split('?')[0];
  const base = { requestId: request.id, path, timestamp: new Date().toISOString() };

  if (exception instanceof HttpException) {
    const statusCode = exception.getStatus();
    const payload = exception.getResponse();
    const fallback = HttpStatus[statusCode] ?? 'Error';
    if (typeof payload === 'string') {
      return { statusCode, error: humanize(fallback), message: payload, ...base };
    }
    const fields = payload as {
      error?: unknown;
      message?: unknown;
      code?: unknown;
      scope?: unknown;
      state?: unknown;
      retryAfterSeconds?: unknown;
    };
    // Multer's "File too large" carries no code; give every 413 a stable one.
    const code =
      typeof fields.code === 'string'
        ? fields.code
        : statusCode === HttpStatus.PAYLOAD_TOO_LARGE
          ? 'payload_too_large'
          : undefined;
    const message =
      typeof fields.message === 'string' || Array.isArray(fields.message) ? fields.message : exception.message;
    const error = typeof fields.error === 'string' ? fields.error : humanize(fallback);
    return {
      statusCode,
      error,
      message: withoutQuery(message as string | string[]),
      ...(code ? { code } : {}),
      ...(typeof fields.scope === 'string' ? { scope: fields.scope } : {}),
      ...(typeof fields.state === 'string' ? { state: fields.state } : {}),
      ...(typeof fields.retryAfterSeconds === 'number' ? { retryAfterSeconds: fields.retryAfterSeconds } : {}),
      ...base,
    };
  }

  return {
    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    error: 'Internal Server Error',
    message: 'Something went wrong. Please try again later.',
    ...base,
  };
}

/** Nest's default 404 message echoes the URL ("Cannot GET /x?token=…"); drop any query string. */
function withoutQuery(message: string | string[]): string | string[] {
  return typeof message === 'string' ? message.replace(/^(Cannot [A-Z]+ [^?\s]*)\?\S*$/, '$1') : message;
}

function humanize(constant: string): string {
  return constant
    .toLowerCase()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}
