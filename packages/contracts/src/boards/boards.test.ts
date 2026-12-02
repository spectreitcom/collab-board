import { describe, expect, it } from 'vitest';

import {
  CreateBoardInvitationRequestSchema,
  CreateShareLinkRequestSchema,
  CreateBoardRequestSchema,
  InviteWorkspaceMemberRequestSchema,
  UpdateBoardRequestSchema,
  WorkspaceNameSchema,
} from '../index.js';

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
