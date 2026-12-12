import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';

import type { AppRequest } from '../http-request';

/** The single error shape every endpoint returns. */
export interface ErrorBody {
  statusCode: number;
  error: string;
  message: string | string[];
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

    if (!response.headersSent) response.status(body.statusCode).json(body);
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
    const fields = payload as { error?: unknown; message?: unknown };
    const message =
      typeof fields.message === 'string' || Array.isArray(fields.message) ? fields.message : exception.message;
    const error = typeof fields.error === 'string' ? fields.error : humanize(fallback);
    return { statusCode, error, message: withoutQuery(message as string | string[]), ...base };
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
