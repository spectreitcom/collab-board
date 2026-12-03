import { exportMarkdown } from '@board/mindmap-engine';

import { downloadBlob, exportFileName } from '~/lib/download';

import { useMindMapStore } from '../stores/mindmap-store';

/** What an export covers: the whole map (root and floating topics) or the primary selection's branch. */
export type MindMapExportScope = 'map' | 'branch';

/**
 * The map (or the primary selection's branch) as Markdown (`exportMarkdown`): `includeCollapsed: false` leaves out the
 * descendants of the topics the user folded. Null when there is no map, or no selection for a branch.
 */
export function mindMapMarkdown(
  scope: MindMapExportScope,
  includeCollapsed: boolean,
): string | null {
  const { session, topics, summaries, collapsed, primary } = useMindMapStore.getState();
  const rootId = scope === 'branch' ? primary : (session?.boardId ?? null);
  if (!rootId || !topics[rootId]) return null;
  return exportMarkdown({ topics, summaries, rootId, collapsed, includeCollapsed });
}

/** Downloads the Markdown of the map or branch as `<board name>.md` (client-side only). False: nothing to export. */
export function exportMindMapMarkdown(
  scope: MindMapExportScope,
  options: { boardName: string; includeCollapsed: boolean },
): boolean {
  const markdown = mindMapMarkdown(scope, options.includeCollapsed);
  if (markdown === null) return false;
  downloadBlob(
    new Blob([markdown], { type: 'text/markdown;charset=utf-8' }),
    exportFileName(options.boardName, 'md'),
  );
  return true;
}
