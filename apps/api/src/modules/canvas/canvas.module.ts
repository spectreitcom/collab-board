import { Module } from '@nestjs/common';

import { BoardsModule } from '../boards/boards.module';
import {
  ApplyBoardOperationsHandler,
  CANVAS_READ_MODEL,
  CanvasAccess,
  GetCanvasChangesHandler,
  GetCanvasRevisionHandler,
  GetCanvasSnapshotHandler,
} from './application';
import {
  BOARD_REVISIONS,
  CANVAS_ELEMENT_REPOSITORY,
  ELEMENT_TYPE_RULES,
  OPERATION_JOURNAL,
} from './domain';
import { PrismaCanvasReadModel } from './infrastructure/prisma-canvas.read-model';
import {
  PrismaBoardRevisions,
  PrismaCanvasElementRepository,
  PrismaOperationJournal,
} from './infrastructure/prisma-canvas.repositories';
import { ZodElementTypeRules } from './infrastructure/zod-element-type-rules';
import { CanvasController } from './presentation/canvas.controller';

/**
 * Canvas bounded context (spec section 10): canvas elements, board revisions and the operation journal.
 * Board access via BoardDirectory.
 */
@Module({
  imports: [BoardsModule],
  controllers: [CanvasController],
  providers: [
    { provide: CANVAS_ELEMENT_REPOSITORY, useClass: PrismaCanvasElementRepository },
    { provide: BOARD_REVISIONS, useClass: PrismaBoardRevisions },
    { provide: OPERATION_JOURNAL, useClass: PrismaOperationJournal },
    { provide: ELEMENT_TYPE_RULES, useClass: ZodElementTypeRules },
    { provide: CANVAS_READ_MODEL, useClass: PrismaCanvasReadModel },
    CanvasAccess,
    ApplyBoardOperationsHandler,
    GetCanvasSnapshotHandler,
    GetCanvasChangesHandler,
    GetCanvasRevisionHandler,
  ],
})
export class CanvasModule {}
