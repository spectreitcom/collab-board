import type { BoardVisibility } from '@board/contracts';

/** Options of the "Who can see it" selects (spec 9; SHARED_LINK = workspace + share links, ADR-018). */
export const VISIBILITY_OPTIONS: ReadonlyArray<{ value: BoardVisibility; label: string }> = [
  { value: 'WORKSPACE', label: 'Everyone in the workspace' },
  { value: 'SHARED_LINK', label: 'Workspace and anyone with a link' },
  { value: 'PRIVATE', label: 'Only people with access' },
];

export const VISIBILITY_SUMMARY: Record<BoardVisibility, string> = {
  PRIVATE: 'Private',
  WORKSPACE: 'Visible to the workspace',
  SHARED_LINK: 'Shared by link',
};
