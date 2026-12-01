import { describe, expect, it } from 'vitest';

import {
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

  it('defaults new boards to workspace visibility and rejects share links for now', () => {
    expect(CreateBoardRequestSchema.parse({ name: 'Roadmap' }).visibility).toBe('WORKSPACE');
    expect(
      CreateBoardRequestSchema.safeParse({ name: 'x', visibility: 'SHARED_LINK' }).success,
    ).toBe(false);
  });

  it('requires an expected version and at least one change', () => {
    expect(UpdateBoardRequestSchema.safeParse({ name: 'x' }).success).toBe(false);
    expect(UpdateBoardRequestSchema.safeParse({ expectedVersion: 1 }).success).toBe(false);
    expect(UpdateBoardRequestSchema.safeParse({ expectedVersion: 1, name: 'x' }).success).toBe(
      true,
    );
  });
});
