import type { MindMapLayout } from '@board/contracts';
import type { MindMapLayoutKind } from '@board/mindmap-engine';

/**
 * Placeholder until the layout engine learns `LOGIC_LEFT` and `TREE` (later MM2 task): maps without engine support are
 * drawn as `MAP`.
 */
export function engineLayoutKind(layout: MindMapLayout | undefined): MindMapLayoutKind {
  return layout === 'LOGIC_RIGHT' || layout === 'ORG_DOWN' ? layout : 'MAP';
}
