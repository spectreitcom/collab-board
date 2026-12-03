import {
  type Board,
  DEFAULT_MAP_APPEARANCE,
  emptyTopicContent,
  type MindMapBoundary,
  type MindMapRelationship,
  type MindMapSnapshot,
  type MindMapSummary,
  type MindMapTopic,
  type TopicSide,
  type UserProfile,
} from '@board/contracts';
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
    ...emptyTopicContent(),
    version: 1,
    createdBy: USER,
    updatedBy: USER,
    createdAt: AT,
    updatedAt: AT,
    deletedAt: null,
    ...extra,
  };
}

const lifecycle = { version: 1, createdAt: AT, updatedAt: AT, deletedAt: null };

export function relationship(
  id: string,
  fromTopicId: string,
  toTopicId: string,
  extra: Partial<MindMapRelationship> = {},
): MindMapRelationship {
  return {
    id,
    boardId: BOARD,
    fromTopicId,
    toTopicId,
    label: '',
    controls: [
      { dx: 40, dy: 0 },
      { dx: -40, dy: 0 },
    ],
    startArrow: 'NONE',
    endArrow: 'ARROW',
    ...lifecycle,
    ...extra,
  };
}

export function boundary(
  id: string,
  parentTopicId: string,
  memberIds: string[],
  extra: Partial<MindMapBoundary> = {},
): MindMapBoundary {
  return { id, boardId: BOARD, parentTopicId, memberIds, title: '', ...lifecycle, ...extra };
}

export function summary(
  id: string,
  parentTopicId: string,
  memberIds: string[],
  topicId: string,
  extra: Partial<MindMapSummary> = {},
): MindMapSummary {
  return { id, boardId: BOARD, parentTopicId, memberIds, topicId, ...lifecycle, ...extra };
}

/** Root (`id === boardId`), the given topics and structure objects. */
export function snapshot(
  topics: MindMapTopic[] = [],
  structure: Partial<Pick<MindMapSnapshot, 'relationships' | 'boundaries' | 'summaries'>> = {},
): MindMapSnapshot {
  return {
    boardId: BOARD,
    revision: '1',
    settings: { layout: 'MAP', ...DEFAULT_MAP_APPEARANCE, version: 1 },
    topics: [topic(BOARD, null, 'a0', { title: 'Central' }), ...topics],
    relationships: [],
    boundaries: [],
    summaries: [],
    ...structure,
  };
}

export function treeOf(
  topics: Readonly<Record<string, MindMapTopic>>,
  structure: Partial<{
    relationships: Readonly<Record<string, MindMapRelationship>>;
    boundaries: Readonly<Record<string, MindMapBoundary>>;
    summaries: Readonly<Record<string, MindMapSummary>>;
  }> = {},
): MindMapTree {
  return buildTree(
    Object.values(topics).map((t) => ({ ...t, width: 100, height: 30 })),
    BOARD,
    {
      ranges: [
        ...Object.values(structure.boundaries ?? {}).map((b) => ({
          ...b,
          kind: 'BOUNDARY' as const,
        })),
        ...Object.values(structure.summaries ?? {}).map((s) => ({
          ...s,
          kind: 'SUMMARY' as const,
        })),
      ],
      relationships: Object.values(structure.relationships ?? {}),
    },
  );
}

/** Deterministic id generator for engine edits. */
export function ids(...values: string[]): () => string {
  let index = 0;
  return () => values[index++] ?? `generated-${index}`;
}

/** A UUID derived from a number (contract schemas require UUID ids). */
export function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

type LockCallback = (lock: { name: string } | null) => unknown;

/**
 * In-memory `navigator.locks` (exclusive locks only): a lock is held until the callback's promise settles. Waiting for
 * a held lock is not supported — tests use `ifAvailable` for foreign locks.
 */
export class FakeLocks {
  private readonly held = new Set<string>();

  request(
    name: string,
    options: { ifAvailable?: boolean },
    callback: LockCallback,
  ): Promise<unknown> {
    if (this.held.has(name)) {
      if (options.ifAvailable) return Promise.resolve().then(() => callback(null));
      return Promise.reject(new Error(`FakeLocks: ${name} is held`));
    }
    this.held.add(name);
    return Promise.resolve()
      .then(() => callback({ name }))
      .finally(() => this.held.delete(name));
  }

  isHeld(name: string): boolean {
    return this.held.has(name);
  }

  /** Holds `name` until the returned function is called (another live tab). */
  hold(name: string): () => void {
    const released = new Promise<void>((resolve) => {
      this.release.set(name, resolve);
    });
    void this.request(name, {}, () => released);
    return () => this.release.get(name)?.();
  }

  private readonly release = new Map<string, () => void>();
}

/** jsdom has no canvas: a 2D context whose methods do nothing and whose glyphs are 8 px wide. */
export function fakeCanvasContext(): CanvasRenderingContext2D {
  const target: Record<string | symbol, unknown> = {
    measureText: (text: string) => ({ width: text.length * 8 }),
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    createLinearGradient: () => ({ addColorStop: () => undefined }),
    createRadialGradient: () => ({ addColorStop: () => undefined }),
    createPattern: () => ({}),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  };
  return new Proxy(target, {
    get: (object, key) => (key in object ? object[key] : () => undefined),
    set: (object, key, value) => {
      object[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

/** A mind map board the user owns (editor tests). */
export const mindMapBoard: Board = {
  id: BOARD,
  workspaceId: USER,
  workspaceName: 'Team',
  ownerId: USER,
  name: 'Roadmap',
  description: '',
  kind: 'MIND_MAP',
  thumbnailUrl: null,
  visibility: 'WORKSPACE',
  status: 'ACTIVE',
  version: 1,
  role: 'OWNER',
  permissions: { canEdit: true, canComment: true, canManage: true, canDelete: true },
  isFavorite: false,
  createdAt: AT,
  updatedAt: AT,
  archivedAt: null,
};

export const profile: UserProfile = {
  id: USER,
  email: 'ada@example.com',
  displayName: 'Ada',
  createdAt: AT,
};
