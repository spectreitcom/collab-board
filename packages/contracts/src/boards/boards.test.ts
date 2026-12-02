import { describe, expect, it } from 'vitest';

import {
  CreateBoardInvitationRequestSchema,
  CreateShareLinkRequestSchema,
  BoardSchema,
  CreateBoardRequestSchema,
  InviteWorkspaceMemberRequestSchema,
  UpdateBoardRequestSchema,
  WorkspaceNameSchema,
} from '../index.js';

const sampleBoard = {
  id: '0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
  workspaceId: '0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c',
  workspaceName: 'W',
  ownerId: '0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5d',
  name: 'B',
  description: '',
  kind: 'WHITEBOARD',
  thumbnailUrl: null,
  visibility: 'WORKSPACE',
  status: 'ACTIVE',
  version: 1,
  role: 'OWNER',
  permissions: { canEdit: true, canComment: true, canManage: true, canDelete: true },
  isFavorite: false,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  archivedAt: null,
};

describe('workspace and board contracts', () => {
  it('trims and limits workspace names', () => {
    expect(WorkspaceNameSchema.parse('  Design  ')).toBe('Design');
    expect(WorkspaceNameSchema.safeParse('').success).toBe(false);
  });

  it('does not allow inviting an owner', () => {
    expect(
      InviteWorkspaceMemberRequestSchema.safeParse({ email: 'a@b.co', role: 'OWNER' }).success,
    ).toBe(false);
    expect(
      InviteWorkspaceMemberRequestSchema.safeParse({ email: 'a@b.co', role: 'MEMBER' }).success,
    ).toBe(true);
  });

  it('defaults new boards to workspace visibility and accepts link sharing', () => {
    expect(CreateBoardRequestSchema.parse({ name: 'Roadmap' }).visibility).toBe('WORKSPACE');
    expect(
      CreateBoardRequestSchema.safeParse({ name: 'x', visibility: 'SHARED_LINK' }).success,
    ).toBe(true);
  });

  it('defaults the board kind to WHITEBOARD and requires it on boards', () => {
    expect(CreateBoardRequestSchema.parse({ name: 'A' }).kind).toBe('WHITEBOARD');
    expect(CreateBoardRequestSchema.parse({ name: 'A', kind: 'MIND_MAP' }).kind).toBe('MIND_MAP');
    expect(CreateBoardRequestSchema.safeParse({ name: 'A', kind: 'NOPE' }).success).toBe(false);
    expect(BoardSchema.safeParse({}).success).toBe(false);
    const { kind: _kind, ...withoutKind } = sampleBoard;
    expect(BoardSchema.safeParse(sampleBoard).success).toBe(true);
    expect(BoardSchema.safeParse(withoutKind).success).toBe(false);
  });

  it('validates board invitations and share links (never ownership)', () => {
    expect(
      CreateBoardInvitationRequestSchema.safeParse({ email: ' a@b.co ', role: 'EDITOR' }).success,
    ).toBe(true);
    expect(
      CreateBoardInvitationRequestSchema.safeParse({ email: 'nope', role: 'EDITOR' }).success,
    ).toBe(false);
    expect(CreateShareLinkRequestSchema.safeParse({ role: 'OWNER' }).success).toBe(false);
    expect(CreateShareLinkRequestSchema.safeParse({ role: 'VIEWER' }).success).toBe(true);
    expect(
      CreateShareLinkRequestSchema.safeParse({ role: 'VIEWER', expiresInDays: 0 }).success,
    ).toBe(false);
    expect(
      CreateShareLinkRequestSchema.safeParse({ role: 'VIEWER', expiresInDays: null }).success,
    ).toBe(true);
  });

  it('requires an expected version and at least one change', () => {
    expect(UpdateBoardRequestSchema.safeParse({ name: 'x' }).success).toBe(false);
    expect(UpdateBoardRequestSchema.safeParse({ expectedVersion: 1 }).success).toBe(false);
    expect(UpdateBoardRequestSchema.safeParse({ expectedVersion: 1, name: 'x' }).success).toBe(
      true,
    );
  });
});
