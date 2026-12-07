import { Inject, Injectable } from '@nestjs/common';

import {
  CLOCK,
  type Clock,
  type NotificationInbox,
  TRANSACTION_MANAGER,
  type TransactionManager,
} from '../../../shared/application';
import { NOTIFICATION_REPOSITORY, type NotificationRepository } from '../domain';
import { NotificationPusher } from './notification-pusher';

/** What other modules may do with a user's notifications (the `NOTIFICATION_INBOX` port). */
@Injectable()
export class NotificationInboxService implements NotificationInbox {
  constructor(
    @Inject(NOTIFICATION_REPOSITORY) private readonly notifications: NotificationRepository,
    @Inject(TRANSACTION_MANAGER) private readonly tx: TransactionManager,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly pusher: NotificationPusher,
  ) {}

  markSubjectRead(userId: string, subjectId: string): Promise<void> {
    return this.tx.run(async () => {
      const changed = await this.notifications.markReadBySubject(
        userId,
        subjectId,
        this.clock.now(),
      );
      if (changed.length > 0) this.pusher.changed(changed);
    });
  }
}
