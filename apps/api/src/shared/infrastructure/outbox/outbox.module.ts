import { Global, Module } from '@nestjs/common';

import { OUTBOX, OUTBOX_HANDLER_REGISTRY } from '../../application';
import { OutboxProcessor } from './outbox-processor';
import { PrismaOutbox } from './prisma-outbox';

/** Transactional outbox (spec section 28, ADR-015): writer, background processor and handler registry. */
@Global()
@Module({
  providers: [
    PrismaOutbox,
    OutboxProcessor,
    { provide: OUTBOX, useExisting: PrismaOutbox },
    { provide: OUTBOX_HANDLER_REGISTRY, useExisting: OutboxProcessor },
  ],
  exports: [OUTBOX, OUTBOX_HANDLER_REGISTRY, OutboxProcessor],
})
export class OutboxModule {}
