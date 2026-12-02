import { type ArgumentsHost, BadRequestException, Logger, NotFoundException } from '@nestjs/common';

import { DomainException } from '../../domain';
import { GlobalExceptionFilter } from './global-exception.filter';

class ElementVersionConflict extends DomainException {
  readonly reason = 'ELEMENT_VERSION_CONFLICT';
  readonly category = 'VERSION_CONFLICT' as const;
}

function run(exception: unknown, requestId?: string) {
  const json = jest.fn((_body: Record<string, unknown>) => undefined);
  const status = jest.fn((_status: number) => ({ json }));
  const response = { status };
  const host = {
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => ({ id: requestId }),
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;

  new GlobalExceptionFilter().catch(exception, host);

  return {
    status: status.mock.calls[0]?.[0],
    body: json.mock.calls[0]?.[0],
  };
}

describe('GlobalExceptionFilter', () => {
  let loggerError: jest.SpiedFunction<Logger['error']>;

  beforeEach(() => {
    loggerError = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('maps domain exceptions by category and keeps the domain reason', () => {
    expect(run(new ElementVersionConflict('Element was modified'), 'req-1')).toEqual({
      status: 409,
      body: {
        code: 'VERSION_CONFLICT',
        reason: 'ELEMENT_VERSION_CONFLICT',
        message: 'Element was modified',
        correlationId: 'req-1',
      },
    });
  });

  it('adds exception extensions without letting them override the contract fields', () => {
    class WithConflicts extends ElementVersionConflict {
      override readonly extensions = { conflicts: [{ elementId: 'e1' }], code: 'NOPE' };
    }
    expect(run(new WithConflicts('Conflict')).body).toEqual({
      code: 'VERSION_CONFLICT',
      reason: 'ELEMENT_VERSION_CONFLICT',
      message: 'Conflict',
      conflicts: [{ elementId: 'e1' }],
    });
  });

  it('turns ValidationPipe messages into structured details', () => {
    const { status, body } = run(new BadRequestException(['name must be a string']));
    expect(status).toBe(400);
    expect(body).toEqual({
      code: 'VALIDATION_FAILED',
      message: 'Validation failed',
      details: [{ message: 'name must be a string' }],
    });
  });

  it('maps standard HTTP exceptions', () => {
    expect(run(new NotFoundException()).body).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('hides internals of unexpected errors', () => {
    const { status, body } = run(new Error('db password leaked in message'));
    expect(status).toBe(500);
    expect(loggerError).toHaveBeenCalled();
    expect(body).toEqual({ code: 'INTERNAL_ERROR', message: 'Internal server error' });
  });
});
