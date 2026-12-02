import type {
  BoardOperationRequest,
  BoardOperationResult,
  CanvasElement,
  ElementOperation,
} from '@board/contracts';
import { ApiError } from '@board/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SyncStatus } from '~/lib/sync/sync-store';

import { createElement } from '../model/element-model';
import { CanvasSync } from './canvas-sync';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const USER = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

function rect(x = 0): CanvasElement {
  return createElement(
    'RECTANGLE',
    { x, y: 0, width: 100, height: 50 },
    { boardId: BOARD, userId: USER, orderKey: 'a0', now: new Date('2026-12-02T10:00:00Z') },
  );
}

/** Commits like the server: versions +1 (deleted elements get `deletedAt`). */
function serverResult(batch: BoardOperationRequest, revision: string): BoardOperationResult {
  return {
    operationId: batch.operationId,
    revision,
    duplicate: false,
    elements: batch.operations.map((op: ElementOperation) => {
      const local = model[op.elementId] ?? confirmedState[op.elementId]!;
      const version = op.type === 'CREATE_ELEMENT' ? 1 : op.expectedVersion + 1;
      const element = { ...local, version, updatedAt: '2026-12-02T11:00:00.000Z' };
      return op.type === 'DELETE_ELEMENT'
        ? { ...element, deletedAt: '2026-12-02T11:00:00.000Z' }
        : element;
    }),
  };
}

let model: Record<string, CanvasElement>;
let confirmedState: Record<string, CanvasElement>;
let statuses: [SyncStatus, string | null][];
let apply: ReturnType<
  typeof vi.fn<(batch: BoardOperationRequest) => Promise<BoardOperationResult>>
>;
let authoritative: { elements: readonly CanvasElement[]; removed: readonly string[] }[];

function createSync(initial: CanvasElement[] = []) {
  confirmedState = Object.fromEntries(initial.map((e) => [e.id, e]));
  model = { ...confirmedState };
  return new CanvasSync({
    boardId: BOARD,
    clientId: 'tab-1',
    revision: '5',
    confirmed: initial,
    api: { apply },
    elements: () => model,
    applyAuthoritative: (elements, removed) => {
      authoritative.push({ elements, removed });
      for (const id of removed) delete model[id];
      for (const element of elements) model[element.id] = element;
    },
    acknowledge: (elements) => {
      for (const element of elements)
        if (model[element.id])
          model[element.id] = { ...model[element.id]!, version: element.version };
    },
    onStatus: (status, message) => statuses.push([status, message]),
  });
}

const sent = (call: number) => apply.mock.calls[call]![0];

describe('CanvasSync', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    statuses = [];
    authoritative = [];
    let revision = 5;
    apply = vi.fn((batch: BoardOperationRequest) =>
      Promise.resolve(serverResult(batch, String(++revision))),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('batches changes after a quiet period and takes over the committed versions', async () => {
    const existing = { ...rect(), version: 4 };
    const sync = createSync([existing]);
    const added = rect(300);
    model[added.id] = added;
    sync.markChanged([added.id]);
    model[existing.id] = { ...existing, x: 40 };
    sync.markChanged([existing.id]);
    expect(sync.unsaved).toBe(true);
    expect(apply).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(500);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(sent(0)).toMatchObject({ boardId: BOARD, clientId: 'tab-1', baseRevision: '5' });
    expect(sent(0).operations.map((op) => [op.type, op.elementId])).toEqual([
      ['CREATE_ELEMENT', added.id],
      ['MOVE_ELEMENT', existing.id],
    ]);
    expect(model[existing.id]!.version).toBe(5);
    expect(sync.unsaved).toBe(false);
    expect(statuses.at(-1)).toEqual(['saved', null]);

    // The next change is based on the acknowledged version.
    model[existing.id] = { ...model[existing.id]!, x: 80 };
    sync.markChanged([existing.id]);
    await sync.flush();
    expect(sent(1).operations[0]).toMatchObject({ expectedVersion: 5 });
    expect(sent(1).baseRevision).toBe('6');
  });

  it('saves continuous editing at least every two seconds', async () => {
    const element = rect();
    const sync = createSync([element]);
    for (let i = 1; i <= 8; i++) {
      model[element.id] = { ...element, x: i };
      sync.markChanged([element.id]);
      await vi.advanceTimersByTimeAsync(300);
    }
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('re-sends a failed batch with the same operation id', async () => {
    const element = rect();
    const sync = createSync([]);
    model[element.id] = element;
    apply.mockRejectedValueOnce(new ApiError(0, 'NETWORK_ERROR', 'offline'));
    sync.markChanged([element.id]);
    await vi.advanceTimersByTimeAsync(500);
    expect(statuses.at(-1)?.[0]).toBe('retrying');
    expect(sync.unsaved).toBe(true);

    await vi.advanceTimersByTimeAsync(1_000);
    expect(apply).toHaveBeenCalledTimes(2);
    expect(sent(1).operationId).toBe(sent(0).operationId);
    expect(statuses.at(-1)).toEqual(['saved', null]);
  });

  it('replaces conflicting elements with the server state and re-sends the rest', async () => {
    const a = { ...rect(), version: 2 };
    const b = { ...rect(500), version: 7 };
    const sync = createSync([a, b]);
    model[a.id] = { ...a, x: 10 };
    model[b.id] = { ...b, x: 20 };
    const theirs = { ...a, x: 999, version: 3 };
    apply.mockRejectedValueOnce(
      new ApiError(409, 'VERSION_CONFLICT', 'Changed', [], undefined, 'ELEMENT_VERSION_CONFLICT', {
        code: 'VERSION_CONFLICT',
        message: 'Changed',
        conflicts: [{ elementId: a.id, element: theirs }],
      }),
    );
    sync.markChanged([a.id, b.id]);
    await sync.flush();

    expect(model[a.id]).toEqual(theirs);
    expect(apply).toHaveBeenCalledTimes(2);
    expect(sent(1).operationId).not.toBe(sent(0).operationId);
    expect(sent(1).operations).toEqual([
      { type: 'MOVE_ELEMENT', elementId: b.id, expectedVersion: 7, payload: { x: 20, y: 0 } },
    ]);
    expect(statuses.at(-1)?.[1]).toMatch(/changed by someone else/);
  });

  it('removes elements that no longer exist on the server', async () => {
    const a = rect();
    const sync = createSync([a]);
    model[a.id] = { ...a, x: 10 };
    apply.mockRejectedValueOnce(
      new ApiError(409, 'VERSION_CONFLICT', 'Changed', [], undefined, undefined, {
        code: 'VERSION_CONFLICT',
        message: 'Changed',
        conflicts: [{ elementId: a.id, element: null }],
      }),
    );
    sync.markChanged([a.id]);
    await sync.flush();
    expect(model[a.id]).toBeUndefined();
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('reverts changes the server rejects', async () => {
    const a = rect();
    const sync = createSync([a]);
    const created = rect(200);
    model[a.id] = { ...a, x: 10 };
    model[created.id] = created;
    apply.mockRejectedValueOnce(new ApiError(422, 'VALIDATION_FAILED', 'Locked'));
    sync.markChanged([a.id, created.id]);
    await sync.flush();
    expect(model[a.id]).toEqual(a);
    expect(model[created.id]).toBeUndefined();
    expect(statuses.at(-1)?.[0]).toBe('error');
    expect(sync.unsaved).toBe(false);
  });

  it('unlocks before applying further changes to a locked element', async () => {
    const locked = { ...rect(), locked: true };
    const sync = createSync([locked]);
    model[locked.id] = { ...locked, locked: false, x: 30 };
    // The server applies only the unlock.
    apply.mockImplementationOnce((batch) =>
      Promise.resolve({
        operationId: batch.operationId,
        revision: '6',
        duplicate: false,
        elements: [{ ...locked, locked: false, version: 2 }],
      }),
    );
    sync.markChanged([locked.id]);
    await sync.flush();
    expect(sent(0).operations).toEqual([
      expect.objectContaining({ type: 'UPDATE_ELEMENT', payload: { changes: { locked: false } } }),
    ]);
    expect(sent(1).operations).toEqual([
      expect.objectContaining({ type: 'MOVE_ELEMENT', expectedVersion: 2 }),
    ]);
  });

  it('sends what is left when disposed, without touching the editor any more', async () => {
    const element = rect();
    const sync = createSync([]);
    model[element.id] = element;
    sync.markChanged([element.id]);
    const before = statuses.length;
    const done = sync.dispose();
    model = {};
    await done;
    expect(sent(0).operations[0]).toMatchObject({ type: 'CREATE_ELEMENT' });
    expect(statuses.length).toBe(before);
  });

  it('applies remote changes, ignoring older states', async () => {
    const a = rect();
    const sync = createSync([a]);
    sync.applyRemote([{ ...a, x: 70, version: 2 }]);
    expect(model[a.id]).toMatchObject({ x: 70, version: 2 });
    sync.applyRemote([{ ...a, x: 5, version: 1 }]);
    expect(model[a.id]!.x).toBe(70);
    const created = rect(400);
    sync.applyRemote([created, { ...a, version: 3, deletedAt: '2026-12-02T12:00:00.000Z' }]);
    expect(Object.keys(model)).toEqual([created.id]);
    // Remote state never becomes a local change.
    await sync.flush();
    expect(apply).not.toHaveBeenCalled();
  });

  it('never overwrites a remote change with an unsaved local one', async () => {
    const a = rect();
    const sync = createSync([a]);
    model[a.id] = { ...a, x: 10 };
    sync.markChanged([a.id]);
    const theirs = { ...a, x: 99, version: 2 };
    sync.applyRemote([theirs]);
    expect(model[a.id]!.x).toBe(10); // the local edit stays visible until the server decides
    apply.mockRejectedValueOnce(
      new ApiError(409, 'VERSION_CONFLICT', 'Changed', [], undefined, undefined, {
        code: 'VERSION_CONFLICT',
        message: 'Changed',
        conflicts: [{ elementId: a.id, element: theirs }],
      }),
    );
    await sync.flush();
    // The batch was still based on the version the user edited.
    expect(sent(0).operations[0]).toMatchObject({ expectedVersion: 1 });
    expect(model[a.id]).toEqual(theirs);
  });

  it('applies remote changes that arrive while a batch is in flight once it settles', async () => {
    const a = rect();
    const b = rect(300);
    const sync = createSync([a, b]);
    let release!: () => void;
    apply.mockImplementationOnce(
      (batch) =>
        new Promise((resolve) => {
          release = () => resolve(serverResult(batch, '6'));
        }),
    );
    model[a.id] = { ...a, x: 10 };
    sync.markChanged([a.id]);
    const flushing = sync.flush();
    await vi.advanceTimersByTimeAsync(0);
    // Another user then moves a (after our commit) and b.
    sync.applyRemote([
      { ...a, x: 10, y: 80, version: 3 },
      { ...b, x: 900, version: 2 },
    ]);
    expect(model[b.id]!.x).toBe(900);
    expect(model[a.id]!.y).toBe(0);
    release();
    await flushing;
    expect(model[a.id]).toMatchObject({ y: 80, version: 3 });
  });

  it('falls back to a complete snapshot', () => {
    const a = rect();
    const b = rect(300);
    const sync = createSync([a, b]);
    sync.resetFromSnapshot({ revision: '42', elements: [{ ...b, x: 1, version: 5 }] });
    expect(Object.keys(model)).toEqual([b.id]);
    expect(model[b.id]).toMatchObject({ x: 1, version: 5 });
    expect(sync.baseRevision).toBe('42');
  });

  it('sends grouping as one batch: the group first, then the members with their new parent', async () => {
    const a = rect();
    const b = rect(200);
    const sync = createSync([a, b]);
    const group = {
      ...rect(),
      id: crypto.randomUUID(),
      type: 'GROUP',
      properties: {},
    } as CanvasElement;
    model[a.id] = { ...a, parentId: group.id };
    model[group.id] = group;
    model[b.id] = { ...b, parentId: group.id };
    sync.markChanged([a.id, group.id, b.id]);
    await sync.flush();
    expect(sent(0).operations.map((op) => [op.type, op.elementId])).toEqual([
      ['CREATE_ELEMENT', group.id],
      ['UPDATE_ELEMENT', a.id],
      ['UPDATE_ELEMENT', b.id],
    ]);
    expect(sent(0).operations[1]).toMatchObject({ payload: { changes: { parentId: group.id } } });
  });

  it('leaves the deletion of members to the server cascade and removes what it deleted', async () => {
    const group = {
      ...rect(),
      id: crypto.randomUUID(),
      type: 'GROUP',
      properties: {},
    } as CanvasElement;
    const member = { ...rect(), parentId: group.id, locked: true };
    // A member added by someone else that this client already knows about.
    const other = { ...rect(300), parentId: group.id };
    const sync = createSync([group, member, other]);
    apply.mockImplementationOnce((batch) =>
      Promise.resolve({
        ...serverResult(batch, '6'),
        elements: [
          { ...group, version: 2, deletedAt: '2026-12-02T11:00:00.000Z' },
          { ...member, version: 2, deletedAt: '2026-12-02T11:00:00.000Z' },
          { ...other, version: 2, deletedAt: '2026-12-02T11:00:00.000Z' },
        ],
      }),
    );
    delete model[group.id];
    delete model[member.id];
    sync.markChanged([member.id, group.id]);
    await sync.flush();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(sent(0).operations.map((op) => [op.type, op.elementId])).toEqual([
      ['DELETE_ELEMENT', group.id],
    ]);
    expect(model[other.id]).toBeUndefined();
    expect(sync.unsaved).toBe(false);
  });
});
