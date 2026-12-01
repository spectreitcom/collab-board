import { Global, Module } from '@nestjs/common';

import { CLOCK, SECURE_TOKENS, systemClock } from './application';
import { CryptoSecureTokens } from './infrastructure/crypto-secure-tokens';

/** Framework-level providers shared by every module. */
@Global()
@Module({
  providers: [
    { provide: CLOCK, useValue: systemClock },
    { provide: SECURE_TOKENS, useClass: CryptoSecureTokens },
  ],
  exports: [CLOCK, SECURE_TOKENS],
})
export class SharedModule {}
