import { idType, UserId } from '../../../../shared/domain';
import type { Brand } from '../../../../shared/domain';

export { UserId };

export type SessionId = Brand<string, 'SessionId'>;
export const SessionId = idType<'SessionId'>();
