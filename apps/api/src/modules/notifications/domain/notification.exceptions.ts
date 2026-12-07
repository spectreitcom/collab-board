import { DomainException } from '../../../shared/domain';

/** Also returned for another user's notification, so ids are not revealed. */
export class NotificationNotFoundException extends DomainException {
  readonly reason = 'NOTIFICATION_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor() {
    super('Notification not found');
  }
}
