import type { MindMapTopic } from '@board/contracts';
import {
  buildTree,
  childrenOf,
  layoutMindMap,
  type MindMapLayoutKind,
  type MindMapLayoutResult,
  type MindMapTree,
  type TopicNode,
  visibleTree,
} from '@board/mindmap-engine';
import { useMemo } from 'react';

import { useMindMapStore } from '../stores/mindmap-store';
import { engineLayoutKind } from './layout-kind';
import { descendantCount } from './mindmap-commands';
import { layoutTopicTitle } from './measure-topic';
import { type TopicLevel, topicLevel } from './topic-theme';

export interface MapLayout {
  /** The whole attached tree (folded branches included). */
  readonly tree: MindMapTree;
  /** What is drawn: folded topics keep their place, their descendants are hidden. */
  readonly visible: MindMapTree;
  readonly layout: MindMapLayoutResult;
  readonly kind: MindMapLayoutKind;
  readonly levels: ReadonlyMap<string, TopicLevel>;
  /** Hidden descendants of each visible folded topic. */
  readonly hidden: ReadonlyMap<string, number>;
}

/** Depth of every topic reachable from the root. */
function depths(
  topics: Readonly<Record<string, MindMapTopic>>,
  rootId: string,
): Map<string, number> {
  const children = new Map<string, string[]>();
  for (const topic of Object.values(topics)) {
    if (topic.parentId === null || topic.id === rootId) continue;
    const list = children.get(topic.parentId);
    if (list) list.push(topic.id);
    else children.set(topic.parentId, [topic.id]);
  }
  const result = new Map<string, number>([[rootId, 0]]);
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    const depth = result.get(id)! + 1;
    for (const child of children.get(id) ?? []) {
      if (result.has(child)) continue;
      result.set(child, depth);
      stack.push(child);
    }
  }
  return result;
}

/** Measures every topic at its level and lays out the visible tree (pure; memoized by `useMapLayout`). */
export function computeMapLayout(
  topics: Readonly<Record<string, MindMapTopic>>,
  rootId: string,
  collapsed: ReadonlySet<string>,
  kind: MindMapLayoutKind,
): MapLayout | null {
  if (!topics[rootId]) return null;
  const levels = new Map<string, TopicLevel>();
  const nodes: TopicNode[] = [];
  for (const [id, depth] of depths(topics, rootId)) {
    const topic = topics[id]!;
    const level = topicLevel(depth);
    levels.set(id, level);
    const size = layoutTopicTitle(topic.title, level);
    nodes.push({
      id,
      parentId: topic.parentId,
      orderKey: topic.orderKey,
      side: topic.side,
      width: size.width,
      height: size.height,
    });
  }
  const tree = buildTree(nodes, rootId);
  const visible = visibleTree(tree, collapsed);
  const hidden = new Map<string, number>();
  for (const id of collapsed) {
    if (visible.nodes.has(id) && childrenOf(tree, id).length > 0) {
      hidden.set(id, descendantCount(tree, id));
    }
  }
  return { tree, visible, layout: layoutMindMap(visible, kind), kind, levels, hidden };
}

/** The map as currently drawn, recomputed when topics, folding or the layout change. */
export function useMapLayout(): MapLayout | null {
  const topics = useMindMapStore((s) => s.topics);
  const rootId = useMindMapStore((s) => s.session?.boardId ?? null);
  const collapsed = useMindMapStore((s) => s.collapsed);
  const kind = useMindMapStore((s) => engineLayoutKind(s.settings?.layout));
  return useMemo(
    () => (rootId ? computeMapLayout(topics, rootId, collapsed, kind) : null),
    [topics, rootId, collapsed, kind],
  );
}
