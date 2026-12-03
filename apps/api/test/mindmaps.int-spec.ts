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
import { MindMapChangesResponseSchema } from '@board/contracts';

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

  const CONTROLS: [{ dx: number; dy: number }, { dx: number; dy: number }] = [
    { dx: 40, dy: -20 },
    { dx: -40, dy: 20 },
  ];
  const addRelationship = (relationshipId: string, from: string, to: string) => ({
    type: 'ADD_RELATIONSHIP' as const,
    relationshipId,
    payload: {
      fromTopicId: from,
      toTopicId: to,
      label: 'causes',
      controls: CONTROLS,
      startArrow: 'NONE' as const,
      endArrow: 'ARROW' as const,
    },
  });
  const addBoundary = (boundaryId: string, parentTopicId: string, memberIds: string[]) => ({
    type: 'ADD_BOUNDARY' as const,
    boundaryId,
    payload: { parentTopicId, memberIds, title: 'Group' },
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

  const insertAsset = async (
    map: Board,
    uploaderId: string,
    boardId: string,
    status: 'READY' | 'PENDING',
  ): Promise<string> => {
    const id = randomUUID();
    await t.sql(
      `insert into assets (id, workspace_id, board_id, uploaded_by, storage_key, original_file_name, mime_type, size, status, created_at)
       values ('${id}', '${map.workspaceId}', '${boardId}', '${uploaderId}', 'k/${id}', 'a.png', 'image/png', 10, '${status}', now())`,
    );
    return id;
  };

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
    const other = addTopic(map.id, 'a1');
    await submit(
      owner,
      batch(map.id, [
        topic,
        other,
        addRelationship(randomUUID(), topic.topicId, other.topicId),
        addBoundary(randomUUID(), map.id, [topic.topicId]),
      ]),
    ).expect(200);
    await owner.put(`/boards/${map.id}/mindmap/view`, { collapsed: [topic.topicId] }).expect(204);
    expect(await count('mind_map_view_states', map.id)).toBe('1');
    expect(await count('mind_map_relationships', map.id)).toBe('1');
    expect(await count('mind_map_ranges', map.id)).toBe('1');
    await t.sql(`delete from boards where id = '${map.id}'`);
    for (const table of [
      'mind_maps',
      'mind_map_topics',
      'mind_map_relationships',
      'mind_map_ranges',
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

  it('round-trips relationships, boundaries, summaries and floating topics through the result, snapshot and changes', async () => {
    const { owner, map } = await setup();
    const [a, b, c, floating] = ['a0', 'a1', 'a2', 'a3'].map((key) => addTopic(map.id, key)) as [
      ReturnType<typeof addTopic>,
      ReturnType<typeof addTopic>,
      ReturnType<typeof addTopic>,
      ReturnType<typeof addTopic>,
    ];
    const relationshipId = randomUUID();
    const boundaryId = randomUUID();
    const summaryId = randomUUID();
    const summaryTopicId = randomUUID();
    const result = bodyOf<MindMapOperationResult>(
      await submit(
        owner,
        batch(map.id, [
          a,
          b,
          c,
          floating,
          addRelationship(relationshipId, a.topicId, b.topicId),
          addBoundary(boundaryId, map.id, [a.topicId, b.topicId]),
          {
            type: 'ADD_SUMMARY',
            summaryId,
            payload: {
              parentTopicId: map.id,
              memberIds: [b.topicId, c.topicId],
              topicId: summaryTopicId,
              title: 'Sum',
            },
          },
          {
            type: 'MOVE_TOPIC',
            topicId: floating.topicId,
            expectedVersion: 1,
            payload: {
              parentId: null,
              orderKey: 'a0',
              side: null,
              floatingPosition: { x: 250.5, y: -80 },
            },
          },
        ]),
      ).expect(200),
    );
    const relationship = {
      id: relationshipId,
      boardId: map.id,
      fromTopicId: a.topicId,
      toTopicId: b.topicId,
      label: 'causes',
      controls: CONTROLS,
      startArrow: 'NONE',
      endArrow: 'ARROW',
      version: 1,
      deletedAt: null,
    };
    const boundary = {
      id: boundaryId,
      parentTopicId: map.id,
      memberIds: [a.topicId, b.topicId],
      title: 'Group',
      version: 1,
    };
    const summary = {
      id: summaryId,
      parentTopicId: map.id,
      memberIds: [b.topicId, c.topicId],
      topicId: summaryTopicId,
      version: 1,
    };
    const floatingTopic = {
      id: floating.topicId,
      parentId: null,
      side: null,
      floatingPosition: { x: 250.5, y: -80 },
      summaryId: null,
    };
    const summaryTopic = { id: summaryTopicId, parentId: map.id, summaryId, title: 'Sum' };
    expect(result).toMatchObject({
      relationships: [relationship],
      boundaries: [boundary],
      summaries: [summary],
      resolutions: [],
    });

    const snapshot = bodyOf<MindMapSnapshot>(
      await owner.get(`/boards/${map.id}/mindmap`).expect(200),
    );
    expect(snapshot).toMatchObject({
      relationships: [relationship],
      boundaries: [boundary],
      summaries: [summary],
    });
    expect(snapshot.topics).toEqual(
      expect.arrayContaining([
        expect.objectContaining(floatingTopic),
        expect.objectContaining(summaryTopic),
        expect.objectContaining({ id: a.topicId, summaryId: null, floatingPosition: null }),
      ]),
    );
    const changes = bodyOf<MindMapChangesResponse>(
      await owner.get(`/boards/${map.id}/mindmap/changes?afterRevision=0`).expect(200),
    );
    expect(changes.operations[0]).toMatchObject({
      relationships: [relationship],
      boundaries: [boundary],
      summaries: [summary],
    });

    // Deleting a member deletes its relationship and shrinks the boundary.
    const deleted = bodyOf<MindMapOperationResult>(
      await submit(owner, {
        ...batch(map.id, [
          { type: 'DELETE_TOPIC', topicId: a.topicId, expectedVersion: 1, payload: {} },
        ]),
        baseRevision: '1',
      }).expect(200),
    );
    expect(deleted.resolutions).toEqual([{ kind: 'RANGE_NORMALISED', rangeId: boundaryId }]);
    const after = bodyOf<MindMapSnapshot>(await owner.get(`/boards/${map.id}/mindmap`).expect(200));
    expect(after.relationships).toEqual([]);
    expect(after.boundaries).toMatchObject([
      { id: boundaryId, memberIds: [b.topicId], version: 2 },
    ]);

    const invalid = await submit(owner, {
      ...batch(map.id, [addBoundary(randomUUID(), map.id, [a.topicId])]),
      baseRevision: '2',
    }).expect(422);
    expect(errorOf(invalid)).toMatchObject({ code: 'VALIDATION_FAILED', reason: 'RANGE_INVALID' });
  });

  it('insert parent over the first boundary member and its undo keep the boundary exact (S12b, S12c)', async () => {
    const { owner, map } = await setup();
    const [c1, c2, c3] = ['a1', 'a2', 'a3'].map((key) => addTopic(map.id, key)) as [
      ReturnType<typeof addTopic>,
      ReturnType<typeof addTopic>,
      ReturnType<typeof addTopic>,
    ];
    const members = [c1.topicId, c2.topicId, c3.topicId];
    const boundaryId = randomUUID();
    await submit(
      owner,
      batch(map.id, [c1, c2, c3, addBoundary(boundaryId, map.id, members)]),
    ).expect(200);
    const parent = randomUUID();
    const wrapped = bodyOf<MindMapOperationResult>(
      await submit(owner, {
        ...batch(map.id, [
          {
            type: 'ADD_TOPIC',
            topicId: parent,
            payload: { parentId: map.id, orderKey: 'a1', side: null, title: '' },
          },
          {
            type: 'MOVE_TOPIC',
            topicId: c1.topicId,
            expectedVersion: 1,
            payload: { parentId: parent, orderKey: 'a0', side: null, floatingPosition: null },
          },
        ]),
        baseRevision: '1',
      }).expect(200),
    );
    expect(wrapped.boundaries).toMatchObject([
      { id: boundaryId, memberIds: [parent, c2.topicId, c3.topicId], version: 2 },
    ]);

    const undone = bodyOf<MindMapOperationResult>(
      await submit(owner, {
        ...batch(map.id, [
          {
            type: 'MOVE_TOPIC',
            topicId: c1.topicId,
            expectedVersion: 2,
            payload: { parentId: map.id, orderKey: 'a1', side: null, floatingPosition: null },
          },
          { type: 'DELETE_TOPIC', topicId: parent, expectedVersion: 1, payload: {} },
        ]),
        baseRevision: '2',
      }).expect(200),
    );
    expect(undone.resolutions).toEqual([{ kind: 'RANGE_NORMALISED', rangeId: boundaryId }]);
    const snapshot = bodyOf<MindMapSnapshot>(
      await owner.get(`/boards/${map.id}/mindmap`).expect(200),
    );
    expect(snapshot.boundaries).toMatchObject([{ id: boundaryId, memberIds: members, version: 3 }]);
  });

  describe('topic content and map appearance', () => {
    const updateTopic = (
      topicId: string,
      expectedVersion: number,
      changes: Extract<MindMapOperation, { type: 'UPDATE_TOPIC' }>['payload']['changes'],
    ): MindMapOperation => ({
      type: 'UPDATE_TOPIC',
      topicId,
      expectedVersion,
      payload: { changes },
    });

    it('round-trips note, markers, labels, hyperlink and style through the result, snapshot and changes', async () => {
      const { owner, map } = await setup();
      const topic = addTopic(map.id);
      await submit(owner, batch(map.id, [topic])).expect(200);
      const content = {
        note: 'Some **note**',
        markers: ['priority-1' as const, 'flag-red' as const],
        labels: ['Alpha', 'beta'],
        hyperlink: 'https://example.com/x',
        style: { fill: '#ff0000', shape: 'ELLIPSE' as const, fontSize: 20, bold: true },
      };
      const result = bodyOf<MindMapOperationResult>(
        await submit(owner, {
          ...batch(map.id, [updateTopic(topic.topicId, 1, content)]),
          baseRevision: '1',
        }).expect(200),
      );
      expect(result.topics[0]).toMatchObject({ ...content, version: 2, image: null });
      const snapshot = bodyOf<MindMapSnapshot>(
        await owner.get(`/boards/${map.id}/mindmap`).expect(200),
      );
      expect(snapshot.topics.find((x) => x.id === topic.topicId)).toMatchObject({
        ...content,
        version: 2,
      });
      const changes = bodyOf<MindMapChangesResponse>(
        await owner.get(`/boards/${map.id}/mindmap/changes?afterRevision=1`).expect(200),
      );
      expect(changes.operations[0]!.topics[0]).toMatchObject(content);

      // style replaces the whole object; null clears the hyperlink
      const second = bodyOf<MindMapOperationResult>(
        await submit(owner, {
          ...batch(map.id, [
            updateTopic(topic.topicId, 2, { style: { italic: true }, hyperlink: null }),
          ]),
          baseRevision: '2',
        }).expect(200),
      );
      expect(second.topics[0]).toMatchObject({ style: { italic: true }, hyperlink: null });
    });

    it('an update with unchanged values is a no-op: no version bump, nothing reported', async () => {
      const { owner, map } = await setup();
      const topic = addTopic(map.id);
      await submit(owner, batch(map.id, [topic])).expect(200);
      await submit(owner, {
        ...batch(map.id, [updateTopic(topic.topicId, 1, { note: 'x', style: { bold: true } })]),
        baseRevision: '1',
      }).expect(200);
      const result = bodyOf<MindMapOperationResult>(
        await submit(owner, {
          ...batch(map.id, [
            updateTopic(topic.topicId, 2, { note: 'x', style: { bold: true }, labels: [] }),
          ]),
          baseRevision: '2',
        }).expect(200),
      );
      expect(result.topics).toEqual([]);
      const snapshot = bodyOf<MindMapSnapshot>(
        await owner.get(`/boards/${map.id}/mindmap`).expect(200),
      );
      expect(snapshot.topics.find((x) => x.id === topic.topicId)!.version).toBe(2);
    });

    it('accepts a READY asset of the same board and rejects foreign or pending assets', async () => {
      const { owner, map } = await setup();
      const other = await setup();
      const topic = addTopic(map.id);
      await submit(owner, batch(map.id, [topic])).expect(200);
      const ready = await insertAsset(map, owner.id, map.id, 'READY');
      const foreign = await insertAsset(other.map, other.owner.id, other.map.id, 'READY');
      const pending = await insertAsset(map, owner.id, map.id, 'PENDING');

      for (const assetId of [foreign, pending, randomUUID()]) {
        const res = await submit(owner, {
          ...batch(map.id, [updateTopic(topic.topicId, 1, { image: { assetId, width: 200 } })]),
          baseRevision: '1',
        }).expect(422);
        expect(errorOf(res)).toMatchObject({ reason: 'ASSET_NOT_USABLE' });
      }
      const ok = bodyOf<MindMapOperationResult>(
        await submit(owner, {
          ...batch(map.id, [
            updateTopic(topic.topicId, 1, { image: { assetId: ready, width: 200 } }),
          ]),
          baseRevision: '1',
        }).expect(200),
      );
      expect(ok.topics[0]!.image).toEqual({ assetId: ready, width: 200 });
      // clearing the image needs no asset
      await submit(owner, {
        ...batch(map.id, [updateTopic(topic.topicId, 2, { image: null })]),
        baseRevision: '2',
      }).expect(200);
    });

    it('persists map appearance; an unchanged value is a no-op', async () => {
      const { owner, map } = await setup();
      const update = (expectedVersion: number, changes: object): MindMapOperation => ({
        type: 'UPDATE_MAP',
        expectedVersion,
        payload: { changes },
      });
      const first = bodyOf<MindMapOperationResult>(
        await submit(
          owner,
          batch(map.id, [update(1, { theme: 'dark', lineStyle: 'ELBOW' })]),
        ).expect(200),
      );
      expect(first.settings).toEqual({
        layout: 'MAP',
        theme: 'dark',
        branchColoring: 'NONE',
        lineStyle: 'ELBOW',
        spacing: 'NORMAL',
        lineWidth: 'NORMAL',
        taperedBranches: false,
        fontFamily: 'SANS',
        backgroundPattern: 'NONE',
        version: 2,
      });
      const snapshot = bodyOf<MindMapSnapshot>(
        await owner.get(`/boards/${map.id}/mindmap`).expect(200),
      );
      expect(snapshot.settings).toEqual(first.settings);
      const noop = bodyOf<MindMapOperationResult>(
        await submit(owner, {
          ...batch(map.id, [update(2, { theme: 'dark' })]),
          baseRevision: '1',
        }).expect(200),
      );
      expect(noop.settings).toBeNull();
      const changes = bodyOf<MindMapChangesResponse>(
        await owner.get(`/boards/${map.id}/mindmap/changes?afterRevision=0`).expect(200),
      );
      expect(changes.operations[0]!.settings).toEqual(first.settings);
    });

    it('round-trips the style settings and the new topic style fields', async () => {
      const { owner, map } = await setup();
      const appearance = {
        theme: 'ocean' as const,
        branchColoring: 'RAINBOW_FILL' as const,
        spacing: 'COMPACT' as const,
        lineWidth: 'THICK' as const,
        taperedBranches: true,
        fontFamily: 'HANDWRITTEN' as const,
        backgroundPattern: 'GRID' as const,
      };
      const topic = addTopic(map.id);
      const style = {
        borderWidth: 2,
        borderStyle: 'DASHED' as const,
        textAlign: 'RIGHT' as const,
        underline: true,
        strikethrough: true,
        lineColor: '#00ff00',
        lineWidth: 2.5,
      };
      const first = bodyOf<MindMapOperationResult>(
        await submit(owner, {
          ...batch(map.id, [
            topic,
            { type: 'UPDATE_MAP', expectedVersion: 1, payload: { changes: appearance } },
          ]),
        }).expect(200),
      );
      expect(first.settings).toMatchObject({ ...appearance, version: 2 });
      await submit(owner, {
        ...batch(map.id, [updateTopic(topic.topicId, 1, { style })]),
        baseRevision: '1',
      }).expect(200);
      const snapshot = bodyOf<MindMapSnapshot>(
        await owner.get(`/boards/${map.id}/mindmap`).expect(200),
      );
      expect(snapshot.settings).toEqual(first.settings);
      expect(snapshot.topics.find((x) => x.id === topic.topicId)!.style).toEqual(style);
      const changes = bodyOf<MindMapChangesResponse>(
        await owner.get(`/boards/${map.id}/mindmap/changes?afterRevision=0`).expect(200),
      );
      expect(changes.operations[0]!.settings).toEqual(first.settings);
    });

    it('shows an MM1-shaped topic row (only MM1 columns) with default content', async () => {
      const { owner, map } = await setup();
      await submit(owner, batch(map.id, [addTopic(map.id)])).expect(200);
      const id = randomUUID();
      await t.sql(
        `insert into mind_map_topics (id, board_id, parent_id, order_key, title, version, created_by, updated_by, created_at, updated_at)
         values ('${id}', '${map.id}', '${map.id}', 'a5', 'Legacy', 1, '${owner.id}', '${owner.id}', now(), now())`,
      );
      const snapshot = bodyOf<MindMapSnapshot>(
        await owner.get(`/boards/${map.id}/mindmap`).expect(200),
      );
      expect(snapshot.topics.find((x) => x.id === id)).toMatchObject({
        title: 'Legacy',
        note: '',
        markers: [],
        labels: [],
        hyperlink: null,
        image: null,
        style: {},
        summaryId: null,
        floatingPosition: null,
      });
      expect(snapshot).toMatchObject({ relationships: [], boundaries: [], summaries: [] });
      expect(snapshot.settings).toMatchObject({
        theme: 'default',
        branchColoring: 'NONE',
        lineStyle: 'CURVED',
        spacing: 'NORMAL',
        lineWidth: 'NORMAL',
        taperedBranches: false,
        fontFamily: 'SANS',
        backgroundPattern: 'NONE',
      });
    });
  });

  describe('duplicate (POST /boards/:id/duplicate)', () => {
    const snapshotOf = async (user: TestUser, boardId: string) =>
      bodyOf<MindMapSnapshot>(await user.get(`/boards/${boardId}/mindmap`).expect(200));

    const sorted = <T>(rows: T[]): T[] =>
      rows
        .map((row) => [JSON.stringify(row), row] as const)
        .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
        .map(([, row]) => row);

    /** Ids replaced by titles: equal for a map and its copy when the content is the same. */
    function shape(snapshot: MindMapSnapshot) {
      const title = new Map(snapshot.topics.map((topic) => [topic.id, topic.title]));
      const name = (topicId: string | null) => (topicId === null ? null : title.get(topicId));
      // The sibling order by (orderKey, id), not the keys: the copier re-keys tied siblings. Floating topics are
      // ranked among themselves (the root is not ordered).
      const ranked = snapshot.topics
        .filter((topic) => topic.parentId !== null || topic.floatingPosition !== null)
        .sort((x, y) =>
          x.orderKey < y.orderKey ? -1 : x.orderKey > y.orderKey ? 1 : x.id < y.id ? -1 : 1,
        );
      const position = (topic: MindMapSnapshot['topics'][number]) =>
        ranked.filter((other) => other.parentId === topic.parentId).indexOf(topic);
      return {
        topics: snapshot.topics
          .map((topic) => ({
            title: topic.title,
            parent: name(topic.parentId),
            position: position(topic),
            side: topic.side,
            note: topic.note,
            style: topic.style,
            floatingPosition: topic.floatingPosition,
            summary: topic.summaryId === null ? null : 'summary',
          }))
          .sort((x, y) => x.title.localeCompare(y.title)),
        // Sorted: the snapshot does not order these arrays.
        relationships: sorted(
          snapshot.relationships.map((r) => [name(r.fromTopicId), name(r.toTopicId)]),
        ),
        boundaries: sorted(
          snapshot.boundaries.map((r) => [name(r.parentTopicId), r.memberIds.map(name)]),
        ),
        summaries: sorted(
          snapshot.summaries.map((r) => [
            name(r.parentTopicId),
            r.memberIds.map(name),
            name(r.topicId),
          ]),
        ),
        settings: { ...snapshot.settings, version: undefined },
      };
    }

    async function populated() {
      const ctx = await setup();
      const { owner, map } = ctx;
      const [a, b, c] = ['a0', 'a1', 'a2'].map((key, i) => addTopic(map.id, key, `T${i}`)) as [
        ReturnType<typeof addTopic>,
        ReturnType<typeof addTopic>,
        ReturnType<typeof addTopic>,
      ];
      const floating = addTopic(map.id, 'a3', 'Floating');
      const child = { ...addTopic(a.topicId, 'a0', 'Child') };
      const summaryTopicId = randomUUID();
      await submit(owner, {
        ...batch(map.id, [
          a,
          b,
          c,
          floating,
          child,
          {
            type: 'UPDATE_TOPIC',
            topicId: map.id,
            expectedVersion: 1,
            payload: { changes: { title: 'Plan', note: 'Root note', style: { bold: true } } },
          },
          addRelationship(randomUUID(), a.topicId, c.topicId),
          addBoundary(randomUUID(), map.id, [a.topicId, b.topicId]),
          {
            type: 'ADD_SUMMARY',
            summaryId: randomUUID(),
            payload: {
              parentTopicId: map.id,
              memberIds: [b.topicId, c.topicId],
              topicId: summaryTopicId,
              title: 'Sum',
            },
          },
          {
            type: 'MOVE_TOPIC',
            topicId: floating.topicId,
            expectedVersion: 1,
            payload: {
              parentId: null,
              orderKey: 'a0',
              side: null,
              floatingPosition: { x: 10, y: 20 },
            },
          },
          {
            type: 'UPDATE_MAP',
            expectedVersion: 1,
            payload: { changes: { theme: 'ocean', taperedBranches: true } },
          },
        ]),
      }).expect(200);
      // A deleted topic is not copied.
      const gone = addTopic(map.id, 'a9', 'Gone');
      await submit(owner, { ...batch(map.id, [gone]), baseRevision: '1' }).expect(200);
      await submit(owner, {
        ...batch(map.id, [
          { type: 'DELETE_TOPIC', topicId: gone.topicId, expectedVersion: 1, payload: {} },
        ]),
        baseRevision: '2',
      }).expect(200);
      return { ...ctx, a, b, c };
    }

    it('gives a copy with the same titles and structure, revision 1 and new ids except root id = copy id', async () => {
      const { owner, map, a } = await populated();
      await owner.put(`/boards/${map.id}/mindmap/view`, { collapsed: [a.topicId] }).expect(204);
      const source = await snapshotOf(owner, map.id);
      const copy = bodyOf<Board>(await owner.post(`/boards/${map.id}/duplicate`).expect(201));
      expect(copy.kind).toBe('MIND_MAP');
      const copied = await snapshotOf(owner, copy.id);

      expect(copied.revision).toBe('1');
      expect(shape(copied)).toEqual(shape(source));
      expect(copied.topics.map((t) => t.title)).not.toContain('Gone');
      expect(copied.settings).toMatchObject({ theme: 'ocean', taperedBranches: true, version: 1 });
      const root = copied.topics.find((t) => t.parentId === null && t.floatingPosition === null)!;
      expect(root).toMatchObject({ id: copy.id, title: 'Plan', note: 'Root note' });
      const sourceIds = new Set([
        ...source.topics.map((t) => t.id),
        ...source.relationships.map((r) => r.id),
        ...source.boundaries.map((r) => r.id),
        ...source.summaries.map((r) => r.id),
      ]);
      for (const object of [
        ...copied.topics,
        ...copied.relationships,
        ...copied.boundaries,
        ...copied.summaries,
      ]) {
        expect(object.boardId).toBe(copy.id);
        expect(sourceIds.has(object.id)).toBe(false);
        expect(object.version).toBe(1);
      }
      expect(copied.topics.every((t) => t.createdBy === owner.id)).toBe(true);

      // The copy is a normal map: it accepts a batch at revision 2, and the source is untouched.
      await submit(owner, {
        ...batch(copy.id, [addTopic(copy.id, 'b0', 'New')]),
        baseRevision: '1',
      }).expect(200);
      expect((await snapshotOf(owner, copy.id)).revision).toBe('2');
      expect(await snapshotOf(owner, map.id)).toEqual(source);
      // Personal view states (folding) are not copied.
      expect(await count('mind_map_view_states', copy.id)).toBe('0');
    });

    it('journals one COPY entry that the changes endpoint returns as a committed operation without operations', async () => {
      const { owner, map } = await populated();
      const source = await snapshotOf(owner, map.id);
      const copy = bodyOf<Board>(await owner.post(`/boards/${map.id}/duplicate`).expect(201));
      const changes = MindMapChangesResponseSchema.parse(
        bodyOf<MindMapChangesResponse>(
          await owner.get(`/boards/${copy.id}/mindmap/changes?afterRevision=0`).expect(200),
        ),
      );
      expect(changes).toMatchObject({ boardId: copy.id, revision: '1', hasMore: false });
      expect(changes.operations).toEqual([
        expect.objectContaining({
          revision: '1',
          actorId: owner.id,
          clientId: 'server-copy',
          operations: [],
          topics: [],
          relationships: [],
          boundaries: [],
          summaries: [],
          settings: null,
        }),
      ]);
      const [type, payload] = (
        await t.sql(`select type, payload from mind_map_operations where board_id = '${copy.id}'`)
      )[0]!.split('\t') as [string, string];
      expect(type).toBe('COPY');
      expect(JSON.parse(payload)).toEqual({
        sourceBoardId: map.id,
        sourceRevision: source.revision,
      });
    });

    it('duplicating a whiteboard behaves as before (no mind map rows)', async () => {
      const { owner, whiteboard } = await setup();
      const copy = bodyOf<Board>(
        await owner.post(`/boards/${whiteboard.id}/duplicate`).expect(201),
      );
      expect(copy.kind).toBe('WHITEBOARD');
      expect(await count('mind_maps', copy.id)).toBe('0');
      expect(await count('mind_map_topics', copy.id)).toBe('0');
      expect(await count('mind_map_operations', copy.id)).toBe('0');
    });

    it('a copy made while the source is edited equals the pre-batch or the post-batch state, never a mix', async () => {
      const { owner, map, a, b } = await populated();
      for (let round = 0; round < 3; round++) {
        const before = await snapshotOf(owner, map.id);
        const version = (topicId: string) => before.topics.find((x) => x.id === topicId)!.version;
        const edit = {
          ...batch(map.id, [
            addTopic(map.id, `c${round}`, `Added ${round}`),
            {
              type: 'UPDATE_TOPIC' as const,
              topicId: a.topicId,
              expectedVersion: version(a.topicId),
              payload: { changes: { title: `A ${round}` } },
            },
            {
              type: 'DELETE_TOPIC' as const,
              topicId: b.topicId,
              expectedVersion: version(b.topicId),
              payload: {},
            },
            {
              type: 'RESTORE_TOPIC' as const,
              topicId: b.topicId,
              expectedVersion: version(b.topicId) + 1,
              payload: {},
            },
          ]),
          baseRevision: before.revision,
        };
        const [duplicated] = await Promise.all([
          owner.post(`/boards/${map.id}/duplicate`).expect(201),
          submit(owner, edit).expect(200),
        ]);
        const after = await snapshotOf(owner, map.id);
        expect(after.revision).not.toBe(before.revision);
        const copied = shape(await snapshotOf(owner, bodyOf<Board>(duplicated).id));
        expect([shape(before), shape(after)]).toContainEqual(copied);
      }
    });

    it('a copy inside the duplicated map may show an image the map already shows (P9)', async () => {
      const { owner, map } = await setup();
      const image = addTopic(map.id, 'a0', 'Pictured');
      await submit(owner, batch(map.id, [image])).expect(200);
      const asset = await insertAsset(map, owner.id, map.id, 'READY');
      await submit(owner, {
        ...batch(map.id, [
          {
            type: 'UPDATE_TOPIC',
            topicId: image.topicId,
            expectedVersion: 1,
            payload: { changes: { image: { assetId: asset, width: 120 } } },
          },
        ]),
        baseRevision: '1',
      }).expect(200);
      const copy = bodyOf<Board>(await owner.post(`/boards/${map.id}/duplicate`).expect(201));
      // The copy's topic keeps the source board's asset (P5).
      expect((await snapshotOf(owner, copy.id)).topics.map((x) => x.image)).toContainEqual({
        assetId: asset,
        width: 120,
      });

      // Pasting that topic in the copy: ADD_TOPIC, then the content including the image.
      const pasted = addTopic(copy.id, 'b0', 'Pasted');
      await submit(owner, { ...batch(copy.id, [pasted]), baseRevision: '1' }).expect(200);
      const ok = bodyOf<MindMapOperationResult>(
        await submit(owner, {
          ...batch(copy.id, [
            {
              type: 'UPDATE_TOPIC',
              topicId: pasted.topicId,
              expectedVersion: 1,
              payload: { changes: { note: 'n', image: { assetId: asset, width: 120 } } },
            },
          ]),
          baseRevision: '2',
        }).expect(200),
      );
      expect(ok.topics[0]).toMatchObject({ note: 'n', image: { assetId: asset, width: 120 } });

      // An asset of the source board no topic of the copy shows is still refused there.
      const unused = await insertAsset(map, owner.id, map.id, 'READY');
      const refused = await submit(owner, {
        ...batch(copy.id, [
          {
            type: 'UPDATE_TOPIC',
            topicId: pasted.topicId,
            expectedVersion: 2,
            payload: { changes: { image: { assetId: unused, width: 120 } } },
          },
        ]),
        baseRevision: '3',
      }).expect(422);
      expect(errorOf(refused).reason).toBe('ASSET_NOT_USABLE');
    });

    it('copies a map at the topic limit (10 000 topics) within the transaction timeout', async () => {
      const { owner, map } = await setup();
      // Creates the map row and its root; the other topics are inserted directly (batches are capped).
      await submit(owner, batch(map.id, [addTopic(map.id, 'a0', 'First')])).expect(200);
      await t.sql(
        `insert into mind_map_topics (id, board_id, parent_id, order_key, side, title, version, created_by, updated_by, created_at, updated_at)
         select gen_random_uuid(), '${map.id}', '${map.id}', 'b' || lpad(i::text, 5, '0'), null, 'T' || i, 1, '${owner.id}', '${owner.id}', now(), now()
         from generate_series(1, 9998) as i`,
      );
      expect(await count('mind_map_topics', map.id)).toBe('10000');

      const started = performance.now();
      const copy = bodyOf<Board>(await owner.post(`/boards/${map.id}/duplicate`).expect(201));
      const elapsed = Math.round(performance.now() - started);
      // Recorded in PROGRESS.md (final review of MM4).
      process.stdout.write(`duplicate of a 10 000-topic map took ${elapsed} ms\n`);
      expect(await count('mind_map_topics', copy.id)).toBe('10000');
    }, 60_000);
  });
});
