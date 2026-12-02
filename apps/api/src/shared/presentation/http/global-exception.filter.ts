import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ErrorCode, ErrorDetail, ErrorResponse } from '@board/contracts';
import type { Request, Response } from 'express';

import { type DomainErrorCategory, DomainException } from '../../domain';

const CATEGORY_TO_HTTP: Record<DomainErrorCategory, { status: number; code: ErrorCode }> = {
  UNAUTHENTICATED: { status: HttpStatus.UNAUTHORIZED, code: 'UNAUTHENTICATED' },
  NOT_FOUND: { status: HttpStatus.NOT_FOUND, code: 'NOT_FOUND' },
  FORBIDDEN: { status: HttpStatus.FORBIDDEN, code: 'FORBIDDEN' },
  CONFLICT: { status: HttpStatus.CONFLICT, code: 'CONFLICT' },
  VERSION_CONFLICT: { status: HttpStatus.CONFLICT, code: 'VERSION_CONFLICT' },
  RULE_VIOLATION: { status: HttpStatus.UNPROCESSABLE_ENTITY, code: 'VALIDATION_FAILED' },
};

function codeForStatus(status: number): ErrorCode {
  switch (status) {
    case 400:
    case 422:
      return 'VALIDATION_FAILED';
    case 401:
      return 'UNAUTHENTICATED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 413:
      return 'PAYLOAD_TOO_LARGE';
    case 429:
      return 'RATE_LIMITED';
    default:
      return 'INTERNAL_ERROR';
  }
}

/** ValidationPipe reports `message: string[]`; turn it into structured details. */
function detailsFrom(body: unknown): ErrorDetail[] | undefined {
  if (typeof body === 'object' && body !== null && 'message' in body) {
    const { message } = body;
    if (Array.isArray(message)) return message.map((m) => ({ message: String(m) }));
  }
  return undefined;
}

/**
 * Maps any exception to a status and the shared `ErrorResponse` contract. Used by HTTP and WebSocket transports.
 */
export function toErrorResponse(exception: unknown): { status: number; body: ErrorResponse } {
  if (exception instanceof DomainException) {
    const { status, code } = CATEGORY_TO_HTTP[exception.category];
    return {
      status,
      body: {
        ...exception.extensions,
        code,
        reason: exception.reason,
        message: exception.message,
      },
    };
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const code = codeForStatus(status);
    const details = detailsFrom(exception.getResponse());
    const message =
      status >= 500 ? 'Internal server error' : details ? 'Validation failed' : exception.message;
    return { status, body: { code, message, ...(details ? { details } : {}) } };
  }

  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    body: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
  };
}

/**
 * Maps every exception to the shared `ErrorResponse` contract (spec section 20).
 * Domain exceptions carry a category and reason; unknown errors become opaque 500s.
 */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    // WebSocket handlers map their own errors to acknowledgements (Collaboration gateway).
    if (host.getType() !== 'http') {
      this.logger.error({ err: exception }, 'Unhandled non-HTTP exception');
      return;
    }
    const http = host.switchToHttp();
    const request = http.getRequest<Request & { id?: unknown }>();
    const response = http.getResponse<Response>();
    const correlationId = typeof request.id === 'string' ? request.id : undefined;

    const { status, body } = toErrorResponse(exception);
    if (status >= 500) {
      this.logger.error({ err: exception, requestId: correlationId }, 'Unhandled exception');
    }

    response.status(status).json({ ...body, ...(correlationId ? { correlationId } : {}) });
  }
}
