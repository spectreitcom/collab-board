import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { SessionListResponse, UserProfile } from '@board/contracts';

import { CurrentAuth, type RequestAuth } from '../../../../shared/presentation/http/request-auth';
import {
  ChangePasswordCommand,
  GetCurrentUserQuery,
  GetUserSessionsQuery,
  RevokeSessionCommand,
  type SessionView,
  UpdateUserProfileCommand,
  type UserView,
} from '../../application';
import type { SessionId, UserId } from '../../domain';
import {
  ChangePasswordDto,
  SessionListResponseDto,
  UpdateProfileDto,
  UserProfileResponse,
} from './dto/auth.dto';

@ApiTags('users')
@ApiCookieAuth()
@Controller('users/me')
export class UsersController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  @Get()
  @ApiOkResponse({ type: UserProfileResponse })
  me(@CurrentAuth() auth: RequestAuth): Promise<UserProfile> {
    return this.queries.execute<GetCurrentUserQuery, UserView>(
      new GetCurrentUserQuery(auth.userId as UserId),
    );
  }

  @Patch()
  @ApiOkResponse({ type: UserProfileResponse })
  updateProfile(
    @CurrentAuth() auth: RequestAuth,
    @Body() body: UpdateProfileDto,
  ): Promise<UserProfile> {
    return this.commands.execute<UpdateUserProfileCommand, UserView>(
      new UpdateUserProfileCommand(auth.userId as UserId, body.displayName),
    );
  }

  @Post('password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Password changed; all other sessions are signed out.' })
  async changePassword(
    @CurrentAuth() auth: RequestAuth,
    @Body() body: ChangePasswordDto,
  ): Promise<void> {
    await this.commands.execute(
      new ChangePasswordCommand(
        auth.userId as UserId,
        auth.sessionId as SessionId,
        body.currentPassword,
        body.newPassword,
      ),
    );
  }

  @Get('sessions')
  @ApiOkResponse({ type: SessionListResponseDto })
  async sessions(@CurrentAuth() auth: RequestAuth): Promise<SessionListResponse> {
    const items = await this.queries.execute<GetUserSessionsQuery, SessionView[]>(
      new GetUserSessionsQuery(auth.userId as UserId, auth.sessionId),
    );
    return { items };
  }

  @Delete('sessions/:sessionId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiNotFoundResponse()
  async revokeSession(
    @CurrentAuth() auth: RequestAuth,
    @Param('sessionId') sessionId: string,
  ): Promise<void> {
    await this.commands.execute(new RevokeSessionCommand(auth.userId as UserId, sessionId));
  }
}
