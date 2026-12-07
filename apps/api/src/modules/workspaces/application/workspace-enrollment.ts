import { Inject, Injectable } from '@nestjs/common';

import { CLOCK, type Clock, type WorkspaceEnrollment } from '../../../shared/application';
import { UserId } from '../../../shared/domain';
import { WorkspaceMemberNotFoundException } from '../domain';
import { WorkspaceUnitOfWork } from './commands';
import { WorkspaceLoader } from './workspace-loader';

/**
 * WorkspaceEnrollment port: people who accept a board invitation or open a share link become workspace guests
 * (guests only see boards shared with them — ADR-018). Existing members keep their role.
 */
@Injectable()
export class WorkspaceGuestEnrollment implements WorkspaceEnrollment {
  constructor(
    private readonly loader: WorkspaceLoader,
    private readonly uow: WorkspaceUnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async ensureMember(
    workspaceId: string,
    rawUserId: string,
    rawInvitedBy: string,
  ): Promise<{ joined: boolean }> {
    const userId = UserId.parse(rawUserId);
    const invitedBy = UserId.parse(rawInvitedBy);
    if (!userId || !invitedBy) throw new WorkspaceMemberNotFoundException();
    const workspace = await this.loader.load(workspaceId);
    if (workspace.roleOf(userId)) return { joined: false };
    workspace.join(userId, 'GUEST', invitedBy, this.clock.now(), null);
    await this.uow.commit({ workspace });
    return { joined: true };
  }
}
