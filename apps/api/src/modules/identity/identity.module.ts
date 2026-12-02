import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';

import { AppConfig } from '../../config/app-config';
import { SESSION_AUTHENTICATOR, USER_DIRECTORY } from '../../shared/application';
import {
  ACCESS_TOKEN_SERVICE,
  AUTH_SETTINGS,
  type AuthSettings,
  ChangePasswordHandler,
  GetCurrentUserHandler,
  GetUserSessionsHandler,
  LoginUserHandler,
  LogoutUserHandler,
  PASSWORD_HASHER,
  REFRESH_TOKEN_CODEC,
  RefreshSessionHandler,
  RegisterUserHandler,
  RevokeSessionHandler,
  SESSION_REVOCATION_LIST,
  SessionIssuer,
  TokenSessionAuthenticator,
  UpdateUserProfileHandler,
} from './application';
import { SESSION_REPOSITORY, USER_REPOSITORY } from './domain';
import { PrismaSessionRepository } from './infrastructure/persistence/prisma-session.repository';
import { PrismaUserDirectory } from './infrastructure/persistence/prisma-user-directory';
import { PrismaUserRepository } from './infrastructure/persistence/prisma-user.repository';
import { Argon2PasswordHasher } from './infrastructure/security/argon2-password-hasher';
import { CryptoRefreshTokenCodec } from './infrastructure/security/crypto-refresh-token.codec';
import { JwtAccessTokenService } from './infrastructure/security/jwt-access-token.service';
import { RedisSessionRevocationList } from './infrastructure/security/redis-session-revocation.list';
import { AccessTokenGuard } from './presentation/access-token.guard';
import { AuthController } from './presentation/http/auth.controller';
import { AuthCookies } from './presentation/http/auth-cookies';
import { UsersController } from './presentation/http/users.controller';

/** Identity and Access bounded context (spec section 7, ADR-014). */
@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController, UsersController],
  providers: [
    {
      provide: AUTH_SETTINGS,
      inject: [AppConfig],
      useFactory: (config: AppConfig): AuthSettings => ({
        accessTokenTtlMs: config.accessTokenTtlMs,
        refreshTokenTtlMs: config.refreshTokenTtlMs,
        refreshGraceMs: 15_000,
      }),
    },
    { provide: USER_REPOSITORY, useClass: PrismaUserRepository },
    { provide: SESSION_REPOSITORY, useClass: PrismaSessionRepository },
    { provide: PASSWORD_HASHER, useClass: Argon2PasswordHasher },
    { provide: ACCESS_TOKEN_SERVICE, useClass: JwtAccessTokenService },
    { provide: REFRESH_TOKEN_CODEC, useClass: CryptoRefreshTokenCodec },
    { provide: SESSION_REVOCATION_LIST, useClass: RedisSessionRevocationList },
    { provide: USER_DIRECTORY, useClass: PrismaUserDirectory },
    { provide: SESSION_AUTHENTICATOR, useClass: TokenSessionAuthenticator },
    SessionIssuer,
    TokenSessionAuthenticator,
    AuthCookies,
    AccessTokenGuard,
    RegisterUserHandler,
    LoginUserHandler,
    RefreshSessionHandler,
    LogoutUserHandler,
    UpdateUserProfileHandler,
    ChangePasswordHandler,
    RevokeSessionHandler,
    GetCurrentUserHandler,
    GetUserSessionsHandler,
  ],
  exports: [AccessTokenGuard, USER_DIRECTORY, SESSION_AUTHENTICATOR],
})
export class IdentityModule {}
