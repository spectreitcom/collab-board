import { randomUUID } from 'node:crypto';

import type {
  Board,
  CreatedWorkspaceInvitation,
  MindMapChangesResponse,
  MindMapOperation,
  MindMapOperationRequest,
  MindMapOperationResult,
  MindMapSnapshot,
  MindMapViewState,
  Workspace,
} from '@board/contracts';

import { bodyOf, errorOf, signUp, type TestUser } from './support/http';
import { startTestApp, type TestApp } from './support/test-app';

describe('Mind maps (HTTP + PostgreSQL)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startTestApp();
  });

  afterAll(async () => {
    await t?.stop();
  });

  /** Owner with a workspace-visible mind map (and whiteboard), plus a workspace member (default VIEWER). */
  async function setup() {
    const [owner, member] = await Promise.all([signUp(t.app, 'owner'), signUp(t.app, 'member')]);
    const workspace = bodyOf<Workspace>(
      await owner.post('/workspaces', { name: 'MM' }).expect(201),
    );
    const { token } = bodyOf<CreatedWorkspaceInvitation>(
      await owner
        .post(`/workspaces/${workspace.id}/invitations`, { email: member.email, role: 'MEMBER' })
        .expect(201),
    );
    await member.post(`/invitations/${token}/accept`).expect(200);
    const createBoard = async (kind: 'MIND_MAP' | 'WHITEBOARD') =>
      bodyOf<Board>(
        await owner
          .post(`/workspaces/${workspace.id}/boards`, { name: kind, kind, visibility: 'WORKSPACE' })
          .expect(201),
      );
    return {
      owner,
      member,
      map: await createBoard('MIND_MAP'),
      whiteboard: await createBoard('WHITEBOARD'),
    };
  }

  const addTopic = (boardId: string, orderKey = 'a0', title = 'Idea') => ({
    type: 'ADD_TOPIC' as const,
    topicId: randomUUID(),
    payload: { parentId: boardId, orderKey, side: null, title },
  });

  const batch = (boardId: string, operations: MindMapOperation[]): MindMapOperationRequest => ({
    operationId: randomUUID(),
    boardId,
    clientId: 'tab-1',
    baseRevision: '0',
    operations,
  });

  const submit = (user: TestUser, body: MindMapOperationRequest) =>
    user.post(`/boards/${body.boardId}/mindmap/operations`, body);

  const count = async (table: string, boardId: string) =>
    (await t.sql(`select count(*) from ${table} where board_id = '${boardId}'`))[0];

  it('new mind map snapshot has revision 0 and root titled Central Topic with id = boardId', async () => {
    const { owner, map } = await setup();
    const snapshot = bodyOf<MindMapSnapshot>(
      await owner.get(`/boards/${map.id}/mindmap`).expect(200),
    );
    expect(snapshot).toMatchObject({ boardId: map.id, revision: '0' });
    expect(snapshot.topics).toHaveLength(1);
    expect(snapshot.topics[0]).toMatchObject({
      id: map.id,
      title: 'Central Topic',
      parentId: null,
    });
  });

  it('first batch creates map row lazily; revision becomes 1; snapshot returns the added topics', async () => {
    const { owner, map } = await setup();
    expect(await count('mind_maps', map.id)).toBe('0');
    const op = addTopic(map.id);
    const result = bodyOf<MindMapOperationResult>(
      await submit(owner, batch(map.id, [op])).expect(200),
    );
    expect(result).toMatchObject({ revision: '1', duplicate: false });
    expect(await count('mind_maps', map.id)).toBe('1');
    const snapshot = bodyOf<MindMapSnapshot>(
      await owner.get(`/boards/${map.id}/mindmap`).expect(200),
    );
    expect(snapshot.revision).toBe('1');
    expect(snapshot.topics.map((topic) => topic.id)).toContain(op.topicId);
  });

  it('changes?afterRevision=0 returns the committed batch', async () => {
    const { owner, map } = await setup();
    const body = batch(map.id, [addTopic(map.id)]);
    await submit(owner, body).expect(200);
    const changes = bodyOf<MindMapChangesResponse>(
      await owner.get(`/boards/${map.id}/mindmap/changes?afterRevision=0`).expect(200),
    );
    expect(changes).toMatchObject({ revision: '1', hasMore: false });
    expect(changes.operations).toHaveLength(1);
    expect(changes.operations[0]).toMatchObject({ operationId: body.operationId, revision: '1' });
  });

  it('editor member can write; viewer (BoardPermission VIEWER) gets 403 on POST and 200 on GET', async () => {
    const { owner, member, map } = await setup();
    const forbidden = await submit(member, batch(map.id, [addTopic(map.id)])).expect(403);
    expect(errorOf(forbidden).code).toBe('FORBIDDEN');
    await member.get(`/boards/${map.id}/mindmap`).expect(200);

    await owner
      .post(`/boards/${map.id}/permissions`, { userId: member.id, role: 'EDITOR' })
      .expect(201);
    await submit(member, batch(map.id, [addTopic(map.id)])).expect(200);

    await owner.patch(`/boards/${map.id}/permissions/${member.id}`, { role: 'VIEWER' }).expect(200);
    await submit(member, batch(map.id, [addTopic(map.id, 'a1')])).expect(403);
    await member.get(`/boards/${map.id}/mindmap`).expect(200);
  });

  it("viewer can PUT and GET own view state; another user's state is independent", async () => {
    const { owner, member, map } = await setup();
    const topic = addTopic(map.id);
    await submit(owner, batch(map.id, [topic])).expect(200);
    await member
      .put(`/boards/${map.id}/mindmap/view`, { collapsed: [topic.topicId, randomUUID()] })
      .expect(204);
    expect(
      bodyOf<MindMapViewState>(await member.get(`/boards/${map.id}/mindmap/view`).expect(200)),
    ).toEqual({ collapsed: [topic.topicId] });
    expect(
      bodyOf<MindMapViewState>(await owner.get(`/boards/${map.id}/mindmap/view`).expect(200)),
    ).toEqual({ collapsed: [] });
  });

  it('whiteboard board → 409 WRONG_BOARD_KIND on all mindmap routes', async () => {
    const { owner, whiteboard } = await setup();
    const base = `/boards/${whiteboard.id}/mindmap`;
    const responses = [
      await owner.get(base),
      await submit(owner, batch(whiteboard.id, [addTopic(whiteboard.id)])),
      await owner.get(`${base}/changes?afterRevision=0`),
      await owner.get(`${base}/view`),
      await owner.put(`${base}/view`, { collapsed: [] }),
    ];
    for (const res of responses) {
      expect(res.status).toBe(409);
      expect(errorOf(res)).toMatchObject({ code: 'CONFLICT', reason: 'WRONG_BOARD_KIND' });
    }
  });

  it('board deletion removes mind map rows', async () => {
    const { owner, map } = await setup();
    const topic = addTopic(map.id);
    await submit(owner, batch(map.id, [topic])).expect(200);
    await owner.put(`/boards/${map.id}/mindmap/view`, { collapsed: [topic.topicId] }).expect(204);
    expect(await count('mind_map_view_states', map.id)).toBe('1');
    await t.sql(`delete from boards where id = '${map.id}'`);
    for (const table of [
      'mind_maps',
      'mind_map_topics',
      'mind_map_operations',
      'mind_map_view_states',
    ]) {
      expect(await count(table, map.id)).toBe('0');
    }
  });

  it('concurrent batches from two users on different topics both commit (Promise.all)', async () => {
    const { owner, member, map } = await setup();
    await owner
      .post(`/boards/${map.id}/permissions`, { userId: member.id, role: 'EDITOR' })
      .expect(201);
    const [a, b] = await Promise.all([
      submit(owner, batch(map.id, [addTopic(map.id, 'a0', 'one')])),
      submit(member, batch(map.id, [addTopic(map.id, 'a1', 'two')])),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const snapshot = bodyOf<MindMapSnapshot>(
      await owner.get(`/boards/${map.id}/mindmap`).expect(200),
    );
    expect(snapshot.revision).toBe('2');
    expect(snapshot.topics.map((topic) => topic.title).sort()).toEqual([
      'Central Topic',
      'one',
      'two',
    ]);
  });

  it("a topic id equal to another user's board id does not take that board's root", async () => {
    const a = await setup();
    const b = await setup();
    // B uses A's board id as a topic id on B's own map before A's first edit.
    const squat = { ...addTopic(b.map.id, 'a0', 'Squat'), topicId: a.map.id };
    await submit(b.owner, batch(b.map.id, [squat])).expect(200);
    // One map still cannot hold the same id twice.
    const again = await submit(b.owner, {
      ...batch(b.map.id, [{ ...squat, payload: { ...squat.payload, orderKey: 'a1' } }]),
      baseRevision: '1',
    }).expect(409);
    expect(errorOf(again)).toMatchObject({ reason: 'TOPIC_EXISTS' });

    const added = addTopic(a.map.id, 'a0', 'Mine');
    await submit(a.owner, batch(a.map.id, [added])).expect(200);
    const snapshot = bodyOf<MindMapSnapshot>(
      await a.owner.get(`/boards/${a.map.id}/mindmap`).expect(200),
    );
    expect(snapshot.revision).toBe('1');
    expect(snapshot.topics).toHaveLength(2);
    expect(snapshot.topics.map((topic) => [topic.id, topic.parentId, topic.title])).toEqual(
      expect.arrayContaining([
        [a.map.id, null, 'Central Topic'],
        [added.topicId, a.map.id, 'Mine'],
      ]),
    );
    const rename = await submit(a.owner, {
      ...batch(a.map.id, [
        {
          type: 'UPDATE_TOPIC',
          topicId: a.map.id,
          expectedVersion: 1,
          payload: { changes: { title: 'Root' } },
        },
      ]),
      baseRevision: '1',
    }).expect(200);
    expect(bodyOf<MindMapOperationResult>(rename).revision).toBe('2');
    const bSnapshot = bodyOf<MindMapSnapshot>(
      await b.owner.get(`/boards/${b.map.id}/mindmap`).expect(200),
    );
    expect(bSnapshot.topics.find((topic) => topic.id === a.map.id)).toMatchObject({
      boardId: b.map.id,
      parentId: b.map.id,
      title: 'Squat',
    });
  });
});
