import type { BoardOperationRequest, CanvasElementDraft, ElementOperation } from '@board/contracts';

import type {
  BoardAccessSummary,
  BoardDirectory,
  TransactionManager,
} from '../../../shared/application';
import type { EventBus } from '@nestjs/cqrs';

import { UserId } from '../../../shared/domain';
import {
  type BoardRevisions,
  CanvasEditDeniedException,
  CanvasElement,
  type CanvasElementRepository,
  type ElementId,
  InvalidElementException,
  type JournalEntry,
  type OperationJournal,
  OperationIdReusedException,
} from '../domain';
import { ZodElementTypeRules } from '../infrastructure/zod-element-type-rules';
import { ApplyBoardOperationsCommand, ApplyBoardOperationsHandler } from './apply-board-operations';
import { CanvasAccess } from './canvas-access';
import { CanvasOperationsAppliedEvent } from './events';
import { CanvasConflictException } from './views';

const BOARD = '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const OTHER_BOARD = '1b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d';
const alice = UserId.generate();
const bob = UserId.generate();

class InMemoryElements implements CanvasElementRepository {
  readonly rows = new Map<string, ReturnType<CanvasElement['toSnapshot']>>();

  findByIds(boardId: string, ids: readonly string[]): Promise<CanvasElement[]> {
    return Promise.resolve(
      ids
        .map((id) => this.rows.get(id))
        .filter((row) => row?.boardId === boardId)
        .map((row) => CanvasElement.restore(row!)),
    );
  }
  existsOnOtherBoard(boardId: string, ids: readonly string[]): Promise<boolean> {
    return Promise.resolve(
      ids.some(
        (id) => this.rows.get(id)?.boardId !== undefined && this.rows.get(id)?.boardId !== boardId,
      ),
    );
  }
  findConnectorsAttachedTo(boardId: string, ids: readonly ElementId[]): Promise<CanvasElement[]> {
    const set = new Set<string>(ids);
    return Promise.resolve(
      [...this.rows.values()]
        .map((row) => CanvasElement.restore(row))
        .filter((e) => e.boardId === boardId && !e.isDeleted && e.isAttachedToAny(set)),
    );
  }
  findLiveChildren(boardId: string, parentIds: readonly string[]): Promise<CanvasElement[]> {
    const set = new Set(parentIds);
    return Promise.resolve(
      [...this.rows.values()]
        .filter((row) => row.boardId === boardId && !row.deletedAt && set.has(row.parentId ?? ''))
        .map((row) => CanvasElement.restore(row)),
    );
  }
  saveAll(elements: readonly CanvasElement[]): Promise<void> {
    for (const e of elements) this.rows.set(e.id, e.toSnapshot());
    return Promise.resolve();
  }
  get(id: string) {
    return this.rows.get(id);
  }
}

class InMemoryRevisions implements BoardRevisions {
  revision = 0n;
  lock(): Promise<bigint> {
    return Promise.resolve(this.revision);
  }
  advance(_boardId: string, revision: bigint): Promise<void> {
    this.revision = revision;
    return Promise.resolve();
  }
}

class InMemoryJournal implements OperationJournal {
  readonly entries: JournalEntry[] = [];
  find(boardId: string, operationId: string): Promise<JournalEntry | null> {
    return Promise.resolve(
      this.entries.find((e) => e.boardId === boardId && e.operationId === operationId) ?? null,
    );
  }
  append(entry: JournalEntry): Promise<void> {
    this.entries.push(entry);
    return Promise.resolve();
  }
}

function setup(canEdit = true) {
  const elements = new InMemoryElements();
  const revisions = new InMemoryRevisions();
  const journal = new InMemoryJournal();
  const directory: BoardDirectory = {
    access: (boardId): Promise<BoardAccessSummary | null> =>
      Promise.resolve(
        boardId === BOARD
          ? {
              boardId,
              workspaceId: 'ws',
              kind: 'WHITEBOARD',
              canView: true,
              canEdit,
              canComment: canEdit,
              canManage: false,
              archived: false,
            }
          : null,
      ),
    viewers: () => Promise.resolve([]),
    describe: () => Promise.resolve(null),
  };
  const tx: TransactionManager = {
    run: (work) => work(),
    afterCommit: (callback) => void callback(),
  };
  const published: unknown[] = [];
  const handler = new ApplyBoardOperationsHandler(
    new CanvasAccess(directory),
    tx,
    elements,
    revisions,
    journal,
    new ZodElementTypeRules(),
    { now: () => new Date('2026-12-02T10:00:00Z') },
    { publish: (event: unknown) => published.push(event) } as unknown as EventBus,
  );
  const apply = (
    actor: UserId,
    operations: ElementOperation[],
    operationId = crypto.randomUUID(),
  ) =>
    handler.execute(
      new ApplyBoardOperationsCommand(actor, BOARD, {
        operationId,
        boardId: BOARD,
        clientId: 'tab-1',
        baseRevision: '0',
        operations,
      } satisfies BoardOperationRequest),
    );
  return { elements, revisions, journal, apply, published };
}

function note(id = crypto.randomUUID(), x = 0): CanvasElementDraft {
  return {
    id,
    type: 'STICKY_NOTE',
    x,
    y: 0,
    width: 200,
    height: 200,
    rotation: 0,
    orderKey: 'a0',
    opacity: 1,
    locked: false,
    visible: true,
    parentId: null,
    properties: {
      text: '',
      backgroundColor: '#fde68a',
      textColor: '#1f2937',
      fontFamily: 'SANS',
      fontSize: 20,
      textAlign: 'center',
      verticalAlign: 'middle',
    },
  };
}

function connector(from: string, to: string | null): CanvasElementDraft {
  return {
    id: crypto.randomUUID(),
    type: 'CONNECTOR',
    x: 0,
    y: 0,
    width: 100,
    height: 1,
    rotation: 0,
    orderKey: 'a1',
    opacity: 1,
    locked: false,
    visible: true,
    parentId: null,
    properties: {
      source: { elementId: from, anchor: 'auto', x: 0, y: 0 },
      target: { elementId: to, anchor: 'auto', x: 100, y: 0 },
      routing: 'straight',
      strokeColor: '#111827',
      strokeWidth: 2,
      strokeStyle: 'solid',
      startArrowhead: 'none',
      endArrowhead: 'arrow',
      points: [],
    },
  };
}

function entity(id = crypto.randomUUID()): CanvasElementDraft {
  return {
    ...note(id),
    type: 'ENTITY',
    width: 240,
    height: 90,
    properties: {
      name: 'employees',
      columns: [
        { id: 'a', name: 'id', type: 'uuid', pk: true, fk: false },
        { id: 'b', name: 'manager_id', type: 'uuid', pk: false, fk: true },
      ],
      headerColor: '#bfdbfe',
      fillColor: '#ffffff',
      strokeColor: '#1e293b',
      textColor: '#111827',
      fontSize: 14,
    },
  };
}

/** A connector with both ends on `id`, joining two columns. */
function selfRelation(id: string): CanvasElementDraft {
  const base = connector(id, id);
  const { source, target } = base.properties as {
    source: Record<string, unknown>;
    target: Record<string, unknown>;
  };
  return {
    ...base,
    properties: {
      ...base.properties,
      source: { ...source, columnId: 'b' },
      target: { ...target, columnId: 'a' },
    },
  } as CanvasElementDraft;
}

function container(type: 'GROUP' | 'FRAME', id = crypto.randomUUID()): CanvasElementDraft {
  const base = {
    id,
    x: 0,
    y: 0,
    width: 400,
    height: 400,
    rotation: 0,
    orderKey: 'a0',
    opacity: 1,
    locked: false,
    visible: true,
    parentId: null,
  };
  return type === 'GROUP'
    ? { ...base, type, properties: {} }
    : { ...base, type, properties: { title: 'Frame', backgroundColor: '#ffffff' } };
}

const reparent = (
  id: string,
  expectedVersion: number,
  parentId: string | null,
): ElementOperation => ({
  type: 'UPDATE_ELEMENT',
  elementId: id,
  expectedVersion,
  payload: { changes: { parentId } },
});

const create = (element: CanvasElementDraft): ElementOperation => ({
  type: 'CREATE_ELEMENT',
  elementId: element.id,
  payload: { element },
});
const move = (id: string, expectedVersion: number, x: number): ElementOperation => ({
  type: 'MOVE_ELEMENT',
  elementId: id,
  expectedVersion,
  payload: { x, y: 0 },
});
const remove = (id: string, expectedVersion: number): ElementOperation => ({
  type: 'DELETE_ELEMENT',
  elementId: id,
  expectedVersion,
  payload: {},
});

describe('ApplyBoardOperationsHandler', () => {
  it('commits a batch as one revision with server-assigned authorship and journals it', async () => {
    const { apply, journal, elements } = setup();
    const a = note();
    const b = note();
    const result = await apply(alice, [create(a), create(b)]);
    expect(result).toMatchObject({ revision: '1', duplicate: false });
    expect(result.elements.map((e) => [e.id, e.version, e.createdBy])).toEqual([
      [a.id, 1, alice],
      [b.id, 1, alice],
    ]);
    expect(journal.entries).toHaveLength(1);
    expect(journal.entries[0]).toMatchObject({
      revision: 1n,
      type: 'CREATE_ELEMENT',
      actorId: alice,
    });
    expect(elements.get(a.id)?.boardId).toBe(BOARD);
  });

  it('returns the stored result for a duplicate operation id without applying it again', async () => {
    const { apply, revisions, journal, published } = setup();
    const a = note();
    const operationId = crypto.randomUUID();
    const first = await apply(alice, [create(a)], operationId);
    const again = await apply(alice, [create(a)], operationId);
    expect(again).toEqual({ ...first, duplicate: true });
    // Only the commit is broadcast, never the duplicate.
    expect(published).toHaveLength(1);
    expect(published[0]).toBeInstanceOf(CanvasOperationsAppliedEvent);
    expect(published[0]).toMatchObject({
      boardId: BOARD,
      operation: { operationId, revision: '1', actorId: alice, clientId: 'tab-1' },
    });
    expect(revisions.revision).toBe(1n);
    expect(journal.entries).toHaveLength(1);
    await expect(apply(bob, [create(note())], operationId)).rejects.toThrow(
      OperationIdReusedException,
    );
  });

  it('accepts changes to independent elements based on an old board revision', async () => {
    const { apply } = setup();
    const a = note();
    const b = note();
    await apply(alice, [create(a), create(b)]);
    await apply(alice, [move(a.id, 1, 10)]);
    // Bob still has revision 1, but element b is unchanged: accepted.
    const result = await apply(bob, [move(b.id, 1, 20)]);
    expect(result.revision).toBe('3');
    expect(result.elements[0]).toMatchObject({ x: 20, version: 2, updatedBy: bob });
  });

  it('rejects stale versions atomically and returns authoritative states', async () => {
    const { apply, elements, revisions, published } = setup();
    const a = note();
    const b = note();
    await apply(alice, [create(a), create(b)]);
    await apply(alice, [move(a.id, 1, 50)]);
    const error = await apply(bob, [move(b.id, 1, 99), move(a.id, 1, 70)]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CanvasConflictException);
    const { conflicts } = error as CanvasConflictException;
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({ elementId: a.id, element: { x: 50, version: 2 } });
    // Nothing from the batch was applied (b unchanged), no revision consumed.
    expect(elements.get(b.id)).toMatchObject({ x: 0, version: 1 });
    expect(revisions.revision).toBe(2n);
    expect(published).toHaveLength(2); // the rejected batch is not broadcast
  });

  it('reports missing elements as conflicts without state', async () => {
    const { apply } = setup();
    const missing = crypto.randomUUID();
    const error = (await apply(alice, [move(missing, 1, 1)]).catch(
      (e: unknown) => e,
    )) as CanvasConflictException;
    expect(error.conflicts).toEqual([{ elementId: missing, element: null }]);
  });

  it('deletes connectors together with the elements they are attached to', async () => {
    const { apply, elements } = setup();
    const a = note();
    const b = note();
    const c = connector(a.id, b.id);
    await apply(alice, [create(a), create(b), create(c)]);
    const result = await apply(alice, [remove(a.id, 1), remove(c.id, 1)]);
    expect(result.elements.map((e) => [e.id, e.deletedAt !== null])).toEqual(
      expect.arrayContaining([
        [a.id, true],
        [c.id, true],
      ]),
    );
    expect(result.elements).toHaveLength(2);
    expect(elements.get(b.id)?.deletedAt).toBeNull();
  });

  it('rejects connectors to elements that are not on the board', async () => {
    const { apply, elements } = setup();
    const a = note();
    await apply(alice, [create(a)]);
    await apply(alice, [remove(a.id, 1)]);
    const error = (await apply(bob, [create(connector(a.id, null))]).catch(
      (e: unknown) => e,
    )) as CanvasConflictException;
    expect(error).toBeInstanceOf(CanvasConflictException);
    expect(error.conflicts).toHaveLength(1);
    expect(error.conflicts[0]?.elementId).toBe(a.id);
    expect(typeof error.conflicts[0]?.element?.deletedAt).toBe('string');
    expect([...elements.rows.values()].filter((e) => e.type === 'CONNECTOR')).toHaveLength(0);
  });

  it('allows a connector between two columns of one entity', async () => {
    const { apply, elements } = setup();
    const e = entity();
    const c = selfRelation(e.id);
    await apply(alice, [create(e), create(c)]);
    expect(elements.get(c.id)).toBeDefined();
  });

  it('allows a self-message on one lifeline', async () => {
    const { apply, elements } = setup();
    const lifeline: CanvasElementDraft = {
      ...note(),
      type: 'LIFELINE',
      width: 120,
      height: 360,
      properties: {
        name: ':Server',
        kind: 'object',
        activations: [],
        headerColor: '#e0e7ff',
        strokeColor: '#1e293b',
        textColor: '#111827',
        fontSize: 14,
      },
    };
    const base = connector(lifeline.id, lifeline.id);
    const { source, target } = base.properties as {
      source: Record<string, unknown>;
      target: Record<string, unknown>;
    };
    const c = {
      ...base,
      properties: {
        ...base.properties,
        source: { ...source, lifelineY: 80 },
        target: { ...target, lifelineY: 120 },
      },
    } as CanvasElementDraft;
    await apply(alice, [create(lifeline), create(c)]);
    expect(elements.get(c.id)).toBeDefined();
  });

  it('rejects a connector with both ends on one element that is not an entity', async () => {
    const { apply, elements } = setup();
    const a = note();
    await apply(alice, [create(a)]);
    const c = selfRelation(a.id);
    const error = await apply(alice, [create(c)]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InvalidElementException);
    expect(elements.get(c.id)).toBeUndefined();
  });

  it('never reuses an element id from another board', async () => {
    const { apply, elements } = setup();
    const a = note();
    await elements.saveAll([
      CanvasElement.restore({
        ...CanvasElement.create(
          OTHER_BOARD,
          { ...a, id: a.id as ElementId },
          {
            actor: alice,
            now: new Date(),
            rules: new ZodElementTypeRules(),
          },
        ).toSnapshot(),
      }),
    ]);
    await expect(apply(alice, [create(a)])).rejects.toMatchObject({ reason: 'ELEMENT_ID_TAKEN' });
  });

  it('requires edit permission', async () => {
    const { apply } = setup(false);
    await expect(apply(alice, [create(note())])).rejects.toThrow(CanvasEditDeniedException);
  });

  describe('groups and frames (spec 10.13, 23)', () => {
    it('groups elements atomically and ungroups them by deleting the group', async () => {
      const { apply, elements } = setup();
      const a = note();
      const b = note();
      await apply(alice, [create(a), create(b)]);
      const group = container('GROUP');
      await apply(alice, [create(group), reparent(a.id, 1, group.id), reparent(b.id, 1, group.id)]);
      expect(elements.get(a.id)?.parentId).toBe(group.id);
      // Ungroup: members are moved out in the same batch, so the group's deletion does not cascade to them.
      const result = await apply(alice, [
        remove(group.id, 1),
        reparent(a.id, 2, null),
        reparent(b.id, 2, null),
      ]);
      expect(result.elements).toHaveLength(3);
      expect(elements.get(a.id)).toMatchObject({ parentId: null, deletedAt: null });
      expect(elements.get(group.id)?.deletedAt).not.toBeNull();
    });

    it('deletes members (recursively, locked ones too) and their connectors with the container', async () => {
      const { apply, elements } = setup();
      const frame = container('FRAME');
      const group = { ...container('GROUP'), parentId: frame.id };
      const a = { ...note(), parentId: group.id, locked: true };
      const outside = note();
      const link = connector(a.id, outside.id);
      await apply(alice, [create(frame), create(group), create(a), create(outside), create(link)]);
      const result = await apply(alice, [remove(frame.id, 1)]);
      expect(result.elements.map((e) => e.id).sort()).toEqual(
        [frame.id, group.id, a.id, link.id].sort(),
      );
      expect(elements.get(outside.id)?.deletedAt).toBeNull();
    });

    it('never deletes a locked element on its own', async () => {
      const { apply } = setup();
      const a = { ...note(), locked: true };
      await apply(alice, [create(a)]);
      await expect(apply(alice, [remove(a.id, 1)])).rejects.toMatchObject({
        reason: 'ELEMENT_LOCKED',
      });
    });

    it('rejects nested frames, non-container parents and cycles', async () => {
      const { apply } = setup();
      const frame = container('FRAME');
      const a = note();
      const g1 = container('GROUP');
      const g2 = { ...container('GROUP'), parentId: g1.id };
      await apply(alice, [create(frame), create(a), create(g1), create(g2)]);
      await expect(
        apply(alice, [create({ ...container('FRAME'), parentId: frame.id })]),
      ).rejects.toMatchObject({ reason: 'INVALID_PARENT' });
      await expect(apply(alice, [create({ ...note(), parentId: a.id })])).rejects.toMatchObject({
        reason: 'INVALID_PARENT',
      });
      await expect(apply(alice, [reparent(g1.id, 1, g2.id)])).rejects.toMatchObject({
        reason: 'INVALID_PARENT',
      });
    });

    it('reports a deleted or unknown parent as a conflict', async () => {
      const { apply } = setup();
      const group = container('GROUP');
      await apply(alice, [create(group)]);
      await apply(alice, [remove(group.id, 1)]);
      const error = (await apply(bob, [create({ ...note(), parentId: group.id })]).catch(
        (e: unknown) => e,
      )) as CanvasConflictException;
      expect(error).toBeInstanceOf(CanvasConflictException);
      expect(error.conflicts[0]?.elementId).toBe(group.id);
      const unknown = crypto.randomUUID();
      const missing = (await apply(bob, [create({ ...note(), parentId: unknown })]).catch(
        (e: unknown) => e,
      )) as CanvasConflictException;
      expect(missing.conflicts).toEqual([{ elementId: unknown, element: null }]);
    });
  });
});
