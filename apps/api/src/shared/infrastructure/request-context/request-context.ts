import { AsyncLocalStorage } from 'node:async_hooks';

import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

export interface RequestContextData {
  /** Request id from Nginx/pino (`x-request-id`), used as the correlation id of produced events. */
  correlationId: string | null;
  /** Set while handling an outbox event, so follow-up events reference their cause. */
  causationId: string | null;
}

const storage = new AsyncLocalStorage<RequestContextData>();

export const RequestContext = {
  current(): RequestContextData {
    return storage.getStore() ?? { correlationId: null, causationId: null };
  },
  run<T>(data: RequestContextData, work: () => T): T {
    return storage.run(data, work);
  },
};

@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  use(req: Request & { id?: unknown }, _res: Response, next: NextFunction): void {
    const correlationId = typeof req.id === 'string' ? req.id : null;
    storage.run({ correlationId, causationId: null }, next);
  }
}
