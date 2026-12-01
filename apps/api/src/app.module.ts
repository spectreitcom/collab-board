import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { CqrsModule } from '@nestjs/cqrs';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

import { AppConfig } from './config/app-config';
import { AppConfigModule } from './config/config.module';
import { HealthModule } from './modules/health/health.module';
import { IdentityModule } from './modules/identity/identity.module';
import { AccessTokenGuard } from './modules/identity/presentation/access-token.guard';
import { LoggerModule } from './shared/infrastructure/logging/logger.module';
import { PrismaModule } from './shared/infrastructure/prisma/prisma.module';
import { RedisModule } from './shared/infrastructure/redis/redis.module';
import { RedisThrottlerStorage } from './shared/infrastructure/redis/redis-throttler.storage';
import { RedisService } from './shared/infrastructure/redis/redis.service';
import { CsrfGuard } from './shared/presentation/http/csrf.guard';
import { GlobalExceptionFilter } from './shared/presentation/http/global-exception.filter';
import { isAuthRateLimited } from './shared/presentation/http/rate-limit';
import { SharedModule } from './shared/shared.module';

/**
 * Composition root of the modular monolith. Business modules are registered here as their phases are implemented.
 * Global guards run in order: rate limiting → CSRF → authentication.
 */
@Module({
  imports: [
    AppConfigModule,
    LoggerModule,
    SharedModule,
    CqrsModule.forRoot(),
    PrismaModule,
    RedisModule,
    ThrottlerModule.forRootAsync({
      inject: [AppConfig, RedisService],
      useFactory: (config: AppConfig, redis: RedisService) => ({
        storage: new RedisThrottlerStorage(redis),
        throttlers: [
          { name: 'default', ttl: 60_000, limit: config.rateLimitPerMinute },
          {
            name: 'auth',
            ttl: 60_000,
            limit: config.authRateLimitPerMinute,
            skipIf: (context) => !isAuthRateLimited(context),
          },
        ],
      }),
    }),
    HealthModule,
    IdentityModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useExisting: AccessTokenGuard },
  ],
})
export class AppModule {}
