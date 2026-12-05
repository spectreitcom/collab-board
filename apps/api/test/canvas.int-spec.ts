import { randomUUID } from 'node:crypto';

import type {
  Board,
  BoardOperationRequest,
  BoardOperationResult,
  CanvasChangesResponse,
  CanvasConflictResponse,
  CanvasElementDraft,
  CanvasSnapshot,
  CreatedWorkspaceInvitation,
  ElementOperation,
  Workspace,
} from '@board/contracts';

import { bodyOf, errorOf, signUp, type TestUser } from './support/http';
import { startTestApp, type TestApp } from './support/test-app';

describe('Canvas persistence (HTTP + PostgreSQL)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startTestApp();
  });

  afterAll(async () => {
    await t?.stop();
  });

  /** Owner with a workspace-visible board, a member (default VIEWER) and an outsider. */
  async function setup() {
    const [owner, member, outsider] = await Promise.all([
      signUp(t.app, 'owner'),
      signUp(t.app, 'member'),
      signUp(t.app, 'outsider'),
    ]);
    const workspace = bodyOf<Workspace>(
      await owner.post('/workspaces', { name: 'Canvas' }).expect(201),
    );
    const { token } = bodyOf<CreatedWorkspaceInvitation>(
      await owner
        .post(`/workspaces/${workspace.id}/invitations`, { email: member.email, role: 'MEMBER' })
        .expect(201),
    );
    await member.post(`/invitations/${token}/accept`).expect(200);
    const board = bodyOf<Board>(
      await owner
        .post(`/workspaces/${workspace.id}/boards`, { name: 'Board', visibility: 'WORKSPACE' })
        .expect(201),
    );
    return { owner, member, outsider, board };
  }

  function note(x = 0, orderKey = 'a0'): CanvasElementDraft {
    return {
      id: randomUUID(),
      type: 'STICKY_NOTE',
      x,
      y: 0,
      width: 200,
      height: 200,
      rotation: 0,
      orderKey,
      opacity: 1,
      locked: false,
      visible: true,
      parentId: null,
      properties: {
        text: 'Hello',
        backgroundColor: '#fde68a',
        textColor: '#1f2937',
        fontFamily: 'SANS',
        fontSize: 20,
        textAlign: 'center',
        verticalAlign: 'middle',
      },
    };
  }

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

  function batch(
    boardId: string,
    operations: ElementOperation[],
    operationId: string = randomUUID(),
  ): BoardOperationRequest {
    return { operationId, boardId, clientId: 'tab-1', baseRevision: '0', operations };
  }

  const submit = (user: TestUser, body: BoardOperationRequest) =>
    user.post(`/boards/${body.boardId}/operations`, body);

  it('starts empty at revision 0 and restores committed elements from the snapshot', async () => {
    const { owner, member, outsider, board } = await setup();
    expect(
      bodyOf<CanvasSnapshot>(await owner.get(`/boards/${board.id}/canvas`).expect(200)),
    ).toEqual({
      boardId: board.id,
      revision: '0',
      elements: [],
    });

    const later = note(300, 'a1');
    const first = note(0, 'a0');
    const result = bodyOf<BoardOperationResult>(
      await submit(owner, batch(board.id, [create(later), create(first)])).expect(200),
    );
    expect(result).toMatchObject({ revision: '1', duplicate: false });

    // A "page reload": viewers see the same content, ordered by order key.
    const snapshot = bodyOf<CanvasSnapshot>(
      await member.get(`/boards/${board.id}/canvas`).expect(200),
    );
    expect(snapshot.revision).toBe('1');
    expect(snapshot.elements.map((e) => e.id)).toEqual([first.id, later.id]);
    expect(snapshot.elements[0]).toMatchObject({
      boardId: board.id,
      version: 1,
      createdBy: owner.id,
      updatedBy: owner.id,
      deletedAt: null,
    });
    await outsider.get(`/boards/${board.id}/canvas`).expect(404);
  });

  it('applies a duplicate operation id only once (idempotency)', async () => {
    const { owner, board } = await setup();
    const body = batch(board.id, [create(note())]);
    const [a, b] = await Promise.all([submit(owner, body), submit(owner, body)]);
    const results = [a, b].map((res) => bodyOf<BoardOperationResult>(res));
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(results.map((r) => r.revision)).toEqual(['1', '1']);
    expect(results.map((r) => r.duplicate).sort()).toEqual([false, true]);
    const again = bodyOf<BoardOperationResult>(await submit(owner, body).expect(200));
    expect(again).toMatchObject({ revision: '1', duplicate: true });
    expect(
      await t.sql(`select count(*) from board_operations where board_id = '${board.id}'`),
    ).toEqual(['1']);
    expect(
      await t.sql(`select revision from board_canvas_states where board_id = '${board.id}'`),
    ).toEqual(['1']);
  });

  it('serializes concurrent batches into consecutive revisions', async () => {
    const { owner, board } = await setup();
    const responses = await Promise.all(
      Array.from({ length: 8 }, () => submit(owner, batch(board.id, [create(note())]))),
    );
    const revisions = responses.map((res) => Number(bodyOf<BoardOperationResult>(res).revision));
    expect(responses.every((res) => res.status === 200)).toBe(true);
    expect(revisions.sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const changes = bodyOf<CanvasChangesResponse>(
      await owner.get(`/boards/${board.id}/operations?afterRevision=0`).expect(200),
    );
    expect(changes.revision).toBe('8');
    expect(changes.operations.map((o) => o.revision)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
    ]);
  });

  it('rejects a stale element version atomically and returns the authoritative state', async () => {
    const { owner, board } = await setup();
    const a = note();
    const b = note(500);
    await submit(owner, batch(board.id, [create(a), create(b)])).expect(200);
    await submit(owner, batch(board.id, [move(a.id, 1, 40)])).expect(200);

    const res = await submit(
      owner,
      batch(board.id, [move(b.id, 1, 900), move(a.id, 1, 70)]),
    ).expect(409);
    const body = res.body as CanvasConflictResponse;
    expect(body).toMatchObject({ code: 'VERSION_CONFLICT', reason: 'ELEMENT_VERSION_CONFLICT' });
    expect(body.conflicts).toHaveLength(1);
    expect(body.conflicts[0]).toMatchObject({ elementId: a.id, element: { x: 40, version: 2 } });
    const snapshot = bodyOf<CanvasSnapshot>(
      await owner.get(`/boards/${board.id}/canvas`).expect(200),
    );
    expect(snapshot.revision).toBe('2');
    expect(snapshot.elements.find((e) => e.id === b.id)).toMatchObject({ x: 500, version: 1 });

    // A changed board revision alone never rejects: b is still at version 1.
    await submit(owner, batch(board.id, [move(b.id, 1, 900)])).expect(200);
  });

  it('stores flowchart symbol elements and round-trips their type and text', async () => {
    const { owner, board } = await setup();
    const symbol: CanvasElementDraft = {
      id: randomUUID(),
      type: 'PARALLELOGRAM',
      x: 0,
      y: 0,
      width: 160,
      height: 120,
      rotation: 0,
      orderKey: 'a0',
      opacity: 1,
      locked: false,
      visible: true,
      parentId: null,
      properties: {
        fillColor: 'transparent',
        strokeColor: '#111827',
        strokeWidth: 2,
        borderRadius: 0,
        borderStyle: 'solid',
        text: 'Input',
        textColor: '#111827',
        fontSize: 16,
        textAlign: 'center',
      },
    };
    await submit(owner, batch(board.id, [create(symbol)])).expect(200);
    await submit(
      owner,
      batch(board.id, [
        {
          type: 'UPDATE_ELEMENT',
          elementId: symbol.id,
          expectedVersion: 1,
          payload: { changes: { properties: { text: 'Read order' } } },
        },
      ]),
    ).expect(200);
    const snapshot = bodyOf<CanvasSnapshot>(
      await owner.get(`/boards/${board.id}/canvas`).expect(200),
    );
    expect(snapshot.elements).toHaveLength(1);
    expect(snapshot.elements[0]).toMatchObject({
      type: 'PARALLELOGRAM',
      properties: { text: 'Read order' },
    });
  });

  it('round-trips a UML final state', async () => {
    const { owner, board } = await setup();
    const final: CanvasElementDraft = {
      id: randomUUID(),
      type: 'FINAL_STATE',
      x: 0,
      y: 0,
      width: 32,
      height: 32,
      rotation: 0,
      orderKey: 'a0',
      opacity: 1,
      locked: false,
      visible: true,
      parentId: null,
      properties: {
        fillColor: '#ffffff',
        strokeColor: '#111827',
        strokeWidth: 2,
        borderRadius: 0,
        borderStyle: 'solid',
        text: '',
        textColor: '#111827',
        fontSize: 16,
        textAlign: 'center',
      },
    };
    await submit(owner, batch(board.id, [create(final)])).expect(200);
    const snapshot = bodyOf<CanvasSnapshot>(
      await owner.get(`/boards/${board.id}/canvas`).expect(200),
    );
    expect(snapshot.elements.find((e) => e.id === final.id)).toMatchObject({
      type: 'FINAL_STATE',
      width: 32,
    });
  });

  it('round-trips a UML class with stereotype and members', async () => {
    const { owner, board } = await setup();
    const umlClass: CanvasElementDraft = {
      id: randomUUID(),
      type: 'UML_CLASS',
      x: 0,
      y: 0,
      width: 240,
      height: 120,
      rotation: 0,
      orderKey: 'a0',
      opacity: 1,
      locked: false,
      visible: true,
      parentId: null,
      properties: {
        name: 'Repository',
        stereotype: 'interface',
        abstract: true,
        attributes: [{ id: 'a', text: '- items: List', static: false }],
        methods: [{ id: 'm', text: '+ instance(): Repository', static: true }],
        headerColor: '#fef3c7',
        fillColor: '#ffffff',
        strokeColor: '#1e293b',
        textColor: '#111827',
        fontSize: 14,
      },
    };
    await submit(owner, batch(board.id, [create(umlClass)])).expect(200);
    const snapshot = bodyOf<CanvasSnapshot>(
      await owner.get(`/boards/${board.id}/canvas`).expect(200),
    );
    expect(snapshot.elements.find((e) => e.id === umlClass.id)).toMatchObject({
      type: 'UML_CLASS',
      properties: {
        stereotype: 'interface',
        abstract: true,
        attributes: [{ id: 'a' }],
        methods: [{ id: 'm', static: true }],
      },
    });
  });

  it('round-trips a pool with lanes and a gateway inside it', async () => {
    const { owner, board } = await setup();
    const pool: CanvasElementDraft = {
      id: randomUUID(),
      type: 'FRAME',
      x: 0,
      y: 0,
      width: 800,
      height: 400,
      rotation: 0,
      orderKey: 'a0',
      opacity: 1,
      locked: false,
      visible: true,
      parentId: null,
      properties: {
        title: 'Order',
        backgroundColor: '#ffffff',
        lanes: [
          { id: 'sales', name: 'Sales', size: 250 },
          { id: 'ops', name: 'Warehouse', size: 150 },
        ],
      },
    };
    const gateway: CanvasElementDraft = {
      id: randomUUID(),
      type: 'GATEWAY_EXCLUSIVE',
      x: 200,
      y: 100,
      width: 50,
      height: 50,
      rotation: 0,
      orderKey: 'a1',
      opacity: 1,
      locked: false,
      visible: true,
      parentId: pool.id,
      properties: {
        fillColor: '#ffffff',
        strokeColor: '#111827',
        strokeWidth: 2,
        borderRadius: 0,
        borderStyle: 'solid',
        text: '',
        textColor: '#111827',
        fontSize: 18,
        textAlign: 'center',
      },
    };
    await submit(owner, batch(board.id, [create(pool), create(gateway)])).expect(200);
    const snapshot = bodyOf<CanvasSnapshot>(
      await owner.get(`/boards/${board.id}/canvas`).expect(200),
    );
    const byId = new Map(snapshot.elements.map((e) => [e.id, e]));
    expect(byId.get(pool.id)).toMatchObject({
      type: 'FRAME',
      properties: {
        lanes: [
          { id: 'sales', size: 250 },
          { id: 'ops', name: 'Warehouse' },
        ],
      },
    });
    expect(byId.get(gateway.id)).toMatchObject({ type: 'GATEWAY_EXCLUSIVE', parentId: pool.id });
  });

  it('round-trips lifelines with activations and messages with lifeline heights', async () => {
    const { owner, board } = await setup();
    const lifeline = (
      x: number,
      orderKey: string,
      kind: 'object' | 'actor',
    ): CanvasElementDraft => ({
      id: randomUUID(),
      type: 'LIFELINE',
      x,
      y: 0,
      width: 120,
      height: 360,
      rotation: 0,
      orderKey,
      opacity: 1,
      locked: false,
      visible: true,
      parentId: null,
      properties: {
        name: kind === 'actor' ? 'Customer' : 'Shop',
        kind,
        activations: [{ id: 'act1', top: 90, height: 60 }],
        headerColor: '#e0e7ff',
        strokeColor: '#1e293b',
        textColor: '#111827',
        fontSize: 14,
      },
    });
    const a = lifeline(0, 'a0', 'actor');
    const b = lifeline(300, 'a1', 'object');
    const message = (
      orderKey: string,
      targetId: string,
      sourceY: number,
      targetY: number,
    ): CanvasElementDraft => ({
      id: randomUUID(),
      type: 'CONNECTOR',
      x: 60,
      y: 100,
      width: 300,
      height: 1,
      rotation: 0,
      orderKey,
      opacity: 1,
      locked: false,
      visible: true,
      parentId: null,
      properties: {
        source: { elementId: a.id, lifelineY: sourceY, anchor: 'auto', x: 60, y: sourceY },
        target: { elementId: targetId, lifelineY: targetY, anchor: 'auto', x: 360, y: targetY },
        routing: 'straight',
        strokeColor: '#111827',
        strokeWidth: 2,
        strokeStyle: 'solid',
        startArrowhead: 'none',
        endArrowhead: 'arrow',
        points: [],
      },
    });
    const call = message('a2', b.id, 100, 100);
    const self = message('a3', a.id, 200, 240);
    await submit(owner, batch(board.id, [create(a), create(b), create(call), create(self)])).expect(
      200,
    );
    const snapshot = bodyOf<CanvasSnapshot>(
      await owner.get(`/boards/${board.id}/canvas`).expect(200),
    );
    const byId = new Map(snapshot.elements.map((e) => [e.id, e]));
    expect(byId.get(a.id)).toMatchObject({
      type: 'LIFELINE',
      properties: { kind: 'actor', activations: [{ id: 'act1', top: 90, height: 60 }] },
    });
    expect(byId.get(call.id)).toMatchObject({
      properties: { source: { lifelineY: 100 }, target: { elementId: b.id, lifelineY: 100 } },
    });
    expect(byId.get(self.id)).toMatchObject({
      properties: { source: { lifelineY: 200 }, target: { elementId: a.id, lifelineY: 240 } },
    });
  });

  it('round-trips an entity and a self-relation connector with column ids', async () => {
    const { owner, board } = await setup();
    const entity: CanvasElementDraft = {
      id: randomUUID(),
      type: 'ENTITY',
      x: 0,
      y: 0,
      width: 240,
      height: 90,
      rotation: 0,
      orderKey: 'a0',
      opacity: 1,
      locked: false,
      visible: true,
      parentId: null,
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
    const connector: CanvasElementDraft = {
      id: randomUUID(),
      type: 'CONNECTOR',
      x: 240,
      y: 40,
      width: 24,
      height: 30,
      rotation: 0,
      orderKey: 'a1',
      opacity: 1,
      locked: false,
      visible: true,
      parentId: null,
      properties: {
        source: { elementId: entity.id, columnId: 'b', anchor: 'auto', x: 240, y: 70 },
        target: { elementId: entity.id, columnId: 'a', anchor: 'auto', x: 240, y: 40 },
        routing: 'orthogonal',
        strokeColor: '#111827',
        strokeWidth: 2,
        strokeStyle: 'solid',
        startArrowhead: 'er-many',
        endArrowhead: 'er-only-one',
        points: [],
      },
    };
    await submit(owner, batch(board.id, [create(entity), create(connector)])).expect(200);
    const snapshot = bodyOf<CanvasSnapshot>(
      await owner.get(`/boards/${board.id}/canvas`).expect(200),
    );
    const byId = new Map(snapshot.elements.map((e) => [e.id, e]));
    expect(byId.get(entity.id)).toMatchObject({
      type: 'ENTITY',
      properties: { name: 'employees', columns: [{ id: 'a' }, { id: 'b', fk: true }] },
    });
    expect(byId.get(connector.id)).toMatchObject({
      properties: { source: { columnId: 'b' }, target: { columnId: 'a' } },
    });
  });

  it('rejects a connector between two columns of a non-entity element', async () => {
    const { owner, board } = await setup();
    const rect: CanvasElementDraft = {
      id: randomUUID(),
      type: 'RECTANGLE',
      x: 0,
      y: 0,
      width: 100,
      height: 60,
      rotation: 0,
      orderKey: 'a0',
      opacity: 1,
      locked: false,
      visible: true,
      parentId: null,
      properties: {
        fillColor: 'transparent',
        strokeColor: '#111827',
        strokeWidth: 2,
        borderRadius: 0,
        borderStyle: 'solid',
        text: '',
        textColor: '#111827',
        fontSize: 16,
        textAlign: 'center',
      },
    };
    const connector: CanvasElementDraft = {
      id: randomUUID(),
      type: 'CONNECTOR',
      x: 0,
      y: 0,
      width: 24,
      height: 30,
      rotation: 0,
      orderKey: 'a1',
      opacity: 1,
      locked: false,
      visible: true,
      parentId: null,
      properties: {
        source: { elementId: rect.id, columnId: 'b', anchor: 'auto', x: 0, y: 0 },
        target: { elementId: rect.id, columnId: 'a', anchor: 'auto', x: 0, y: 0 },
        routing: 'straight',
        strokeColor: '#111827',
        strokeWidth: 2,
        strokeStyle: 'solid',
        startArrowhead: 'none',
        endArrowhead: 'arrow',
        points: [],
      },
    };
    await submit(owner, batch(board.id, [create(rect), create(connector)])).expect(422);
  });

  it('soft-deletes elements with their connectors and lists changes after a revision', async () => {
    const { owner, board } = await setup();
    const a = note();
    const b = note(400);
    const connector: CanvasElementDraft = {
      id: randomUUID(),
      type: 'CONNECTOR',
      x: 200,
      y: 100,
      width: 200,
      height: 1,
      rotation: 0,
      orderKey: 'a2',
      opacity: 1,
      locked: false,
      visible: true,
      parentId: null,
      properties: {
        source: { elementId: a.id, anchor: 'auto', x: 200, y: 100 },
        target: { elementId: b.id, anchor: 'auto', x: 400, y: 100 },
        routing: 'straight',
        strokeColor: '#111827',
        strokeWidth: 2,
        strokeStyle: 'solid',
        startArrowhead: 'none',
        endArrowhead: 'arrow',
        points: [],
      },
    };
    await submit(owner, batch(board.id, [create(a), create(b), create(connector)])).expect(200);
    const deleted = bodyOf<BoardOperationResult>(
      await submit(
        owner,
        batch(board.id, [
          { type: 'DELETE_ELEMENT', elementId: b.id, expectedVersion: 1, payload: {} },
        ]),
      ).expect(200),
    );
    expect(deleted.elements.map((e) => e.id).sort()).toEqual([b.id, connector.id].sort());

    const snapshot = bodyOf<CanvasSnapshot>(
      await owner.get(`/boards/${board.id}/canvas`).expect(200),
    );
    expect(snapshot.elements.map((e) => e.id)).toEqual([a.id]);
    expect(
      await t.sql(
        `select count(*) from canvas_elements where board_id = '${board.id}' and deleted_at is not null`,
      ),
    ).toEqual(['2']);

    // Restore brings the element back (soft deletion).
    await submit(
      owner,
      batch(board.id, [
        { type: 'RESTORE_ELEMENT', elementId: b.id, expectedVersion: 2, payload: {} },
      ]),
    ).expect(200);

    const page = bodyOf<CanvasChangesResponse>(
      await owner.get(`/boards/${board.id}/operations?afterRevision=1&limit=1`).expect(200),
    );
    expect(page).toMatchObject({ revision: '3', hasMore: true });
    expect(page.operations).toHaveLength(1);
    expect(page.operations[0]).toMatchObject({
      revision: '2',
      actorId: owner.id,
      clientId: 'tab-1',
      operations: [{ type: 'DELETE_ELEMENT', elementId: b.id }],
    });
  });

  it('stores groups and frames, cascades deletions to members and rejects invalid parents', async () => {
    const { owner, board } = await setup();
    const frame: CanvasElementDraft = {
      ...note(),
      type: 'FRAME',
      width: 800,
      height: 600,
      properties: { title: 'Sprint', backgroundColor: '#ffffff' },
    };
    const group: CanvasElementDraft = {
      ...note(),
      type: 'GROUP',
      parentId: frame.id,
      properties: {},
    };
    const a = { ...note(10), parentId: group.id, locked: true };
    const b = { ...note(300), parentId: group.id };
    // Members first: the hierarchy is checked for the final state of the batch.
    await submit(
      owner,
      batch(board.id, [create(a), create(b), create(group), create(frame)]),
    ).expect(200);
    const snapshot = bodyOf<CanvasSnapshot>(
      await owner.get(`/boards/${board.id}/canvas`).expect(200),
    );
    expect(snapshot.elements.find((e) => e.id === a.id)?.parentId).toBe(group.id);

    const nested = { ...frame, id: randomUUID(), parentId: frame.id };
    expect(errorOf(await submit(owner, batch(board.id, [create(nested)])).expect(422)).reason).toBe(
      'INVALID_PARENT',
    );

    const deleted = bodyOf<BoardOperationResult>(
      await submit(
        owner,
        batch(board.id, [
          { type: 'DELETE_ELEMENT', elementId: frame.id, expectedVersion: 1, payload: {} },
        ]),
      ).expect(200),
    );
    expect(deleted.elements.map((e) => e.id).sort()).toEqual(
      [frame.id, group.id, a.id, b.id].sort(),
    );
    expect(deleted.elements.every((e) => e.deletedAt !== null)).toBe(true);
    const after = bodyOf<CanvasSnapshot>(await owner.get(`/boards/${board.id}/canvas`).expect(200));
    expect(after.elements).toEqual([]);
  });

  it('rejects canvas access to a mind map board with 409 WRONG_BOARD_KIND', async () => {
    const { owner, outsider, board } = await setup();
    const map = bodyOf<Board>(
      await owner
        .post(`/workspaces/${board.workspaceId}/boards`, { name: 'Map', kind: 'MIND_MAP' })
        .expect(201),
    );
    const read = await owner.get(`/boards/${map.id}/canvas`).expect(409);
    expect(errorOf(read).reason).toBe('WRONG_BOARD_KIND');
    expect(errorOf(read).code).toBe('CONFLICT');
    const write = await submit(owner, batch(map.id, [create(note())])).expect(409);
    expect(errorOf(write).reason).toBe('WRONG_BOARD_KIND');
    // No existence leak: someone who cannot view the board still sees 404.
    await outsider.get(`/boards/${map.id}/canvas`).expect(404);
  });

  it('enforces permissions: viewers and archived boards are read-only', async () => {
    const { owner, member, outsider, board } = await setup();
    const res = await submit(member, batch(board.id, [create(note())])).expect(403);
    expect(errorOf(res).reason).toBe('BOARD_PERMISSION_DENIED');
    await submit(outsider, batch(board.id, [create(note())])).expect(404);
    await owner.post(`/boards/${board.id}/archive`).expect(201);
    await submit(owner, batch(board.id, [create(note())])).expect(403);
    await member.get(`/boards/${board.id}/operations?afterRevision=0`).expect(200);
  });

  it('validates batches and element rules; the actor always comes from the session', async () => {
    const { owner, member, board } = await setup();
    await submit(owner, { ...batch(board.id, []) }).expect(400);
    await owner.post(`/boards/${board.id}/operations`, { operationId: 'x' }).expect(400);
    await owner.get(`/boards/${board.id}/operations?afterRevision=-1`).expect(400);

    const mismatch = await owner
      .post(`/boards/${board.id}/operations`, batch(randomUUID(), [create(note())]))
      .expect(422);
    expect(errorOf(mismatch).reason).toBe('BOARD_MISMATCH');

    const locked = { ...note(), locked: true };
    await submit(owner, batch(board.id, [create(locked)])).expect(200);
    const lockedEdit = await submit(owner, batch(board.id, [move(locked.id, 1, 5)])).expect(422);
    expect(errorOf(lockedEdit).reason).toBe('ELEMENT_LOCKED');

    const forged = create(note());
    if (forged.type === 'CREATE_ELEMENT') {
      Object.assign(forged.payload.element, { createdBy: member.id, version: 7 });
    }
    const result = bodyOf<BoardOperationResult>(
      await submit(owner, batch(board.id, [forged])).expect(200),
    );
    expect(result.elements[0]).toMatchObject({ createdBy: owner.id, version: 1 });
  });

  it('accepts large freehand batches (above the default 100 kB body limit)', async () => {
    const { owner, board } = await setup();
    const points = Array.from({ length: 10_000 }, (_, i) =>
      i % 2 === 0 ? i / 2 : Math.sin(i) * 100 + 100.123456,
    );
    const stroke: CanvasElementDraft = {
      id: randomUUID(),
      type: 'FREEHAND',
      x: 0,
      y: 0,
      width: 5_000,
      height: 200,
      rotation: 0,
      orderKey: 'a0',
      opacity: 1,
      locked: false,
      visible: true,
      parentId: null,
      properties: { points, strokeColor: '#111827', strokeWidth: 3, tension: 0.5, tool: 'pen' },
    };
    expect(JSON.stringify(stroke).length).toBeGreaterThan(100_000);
    await submit(owner, batch(board.id, [create(stroke)])).expect(200);
  });
});
