import { Module } from '@nestjs/common';

import { AssetsModule } from '../assets/assets.module';
import { BoardsModule } from '../boards/boards.module';
import {
  ApplyMindMapOperationsHandler,
  GetMindMapChangesHandler,
  GetMindMapSnapshotHandler,
  GetMindMapViewStateHandler,
  MIND_MAP_READ_MODEL,
  MindMapAccess,
  SaveMindMapViewStateHandler,
  VIEW_STATE_STORE,
} from './application';
import { MIND_MAP_JOURNAL, MIND_MAP_REPOSITORY, TOPIC_REPOSITORY } from './domain';
import { PrismaMindMapReadModel } from './infrastructure/prisma-mindmap.read-model';
import {
  PrismaMindMapJournal,
  PrismaMindMapRepository,
  PrismaMindMapViewStateStore,
  PrismaTopicRepository,
} from './infrastructure/prisma-mindmap.repositories';
import { MindMapsController } from './presentation/mindmaps.controller';

/** Mind maps bounded context: topics, per-map revision, operation journal and per-user view state. */
@Module({
  imports: [BoardsModule, AssetsModule],
  controllers: [MindMapsController],
  providers: [
    { provide: MIND_MAP_REPOSITORY, useClass: PrismaMindMapRepository },
    { provide: TOPIC_REPOSITORY, useClass: PrismaTopicRepository },
    { provide: MIND_MAP_JOURNAL, useClass: PrismaMindMapJournal },
    { provide: MIND_MAP_READ_MODEL, useClass: PrismaMindMapReadModel },
    { provide: VIEW_STATE_STORE, useClass: PrismaMindMapViewStateStore },
    MindMapAccess,
    ApplyMindMapOperationsHandler,
    GetMindMapSnapshotHandler,
    GetMindMapChangesHandler,
    GetMindMapViewStateHandler,
    SaveMindMapViewStateHandler,
  ],
})
export class MindMapsModule {}
