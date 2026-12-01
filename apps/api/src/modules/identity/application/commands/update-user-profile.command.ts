import { Inject } from '@nestjs/common';
import { CommandHandler, EventBus, type ICommandHandler } from '@nestjs/cqrs';

import { CLOCK, type Clock } from '../../../../shared/application';
import {
  DisplayName,
  USER_REPOSITORY,
  type UserId,
  UserNotFoundException,
  type UserRepository,
} from '../../domain';
import { toUserView, type UserView } from '../dto/identity.views';

export class UpdateUserProfileCommand {
  constructor(
    readonly userId: UserId,
    readonly displayName: string,
  ) {}
}

@CommandHandler(UpdateUserProfileCommand)
export class UpdateUserProfileHandler implements ICommandHandler<
  UpdateUserProfileCommand,
  UserView
> {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly events: EventBus,
  ) {}

  async execute(command: UpdateUserProfileCommand): Promise<UserView> {
    const user = await this.users.findById(command.userId);
    if (!user) throw new UserNotFoundException();

    user.updateProfile(DisplayName.create(command.displayName), this.clock.now());
    await this.users.save(user);
    this.events.publishAll(user.pullDomainEvents());
    return toUserView(user);
  }
}
