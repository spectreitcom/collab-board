import type { MindMapSnapshot, MindMapTopic, TopicSide } from '@board/contracts';
import { buildTree, type MindMapTree } from '@board/mindmap-engine';

/** Test fixtures for mind map store, history and sync tests. */
export const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
export const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
export const SESSION = { boardId: BOARD, userId: USER, canEdit: true };

const AT = '2026-12-02T10:00:00.000Z';

export function topic(
  id: string,
  parentId: string | null,
  orderKey = 'a0',
  extra: Partial<MindMapTopic> = {},
): MindMapTopic {
  return {
    id,
    boardId: BOARD,
    parentId,
    orderKey,
    side: null as TopicSide | null,
    title: id,
    version: 1,
    createdBy: USER,
    updatedBy: USER,
    createdAt: AT,
    updatedAt: AT,
    deletedAt: null,
    ...extra,
  };
}

/** Root (`id === boardId`) and the given topics. */
export function snapshot(topics: MindMapTopic[] = []): MindMapSnapshot {
  return {
    boardId: BOARD,
    revision: '1',
    settings: { layout: 'MAP', version: 1 },
    topics: [topic(BOARD, null, 'a0', { title: 'Central' }), ...topics],
  };
}

export function treeOf(topics: Readonly<Record<string, MindMapTopic>>): MindMapTree {
  return buildTree(
    Object.values(topics).map((t) => ({ ...t, width: 100, height: 30 })),
    BOARD,
  );
}

/** Deterministic id generator for engine edits. */
export function ids(...values: string[]): () => string {
  let index = 0;
  return () => values[index++] ?? `generated-${index}`;
}
