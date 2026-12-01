import type { Request } from 'express';

import type { ClientInfo } from '../../application';

/** `req.ip` honours X-Forwarded-For from Nginx (trust proxy is set in configureApp). */
export function clientInfo(req: Request): ClientInfo {
  return { userAgent: req.headers['user-agent'] ?? null, ipAddress: req.ip ?? null };
}
