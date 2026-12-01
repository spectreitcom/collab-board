import { Global, Module } from '@nestjs/common';

import { CLOCK, systemClock } from './application';

/** Framework-level providers shared by every module. */
@Global()
@Module({
  providers: [{ provide: CLOCK, useValue: systemClock }],
  exports: [CLOCK],
})
export class SharedModule {}
