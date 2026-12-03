import type { MarkerId, MindMapTopic, TopicStyle } from '@board/contracts';
import {
  addChild,
  addSibling,
  buildTree,
  childrenOf,
  indent,
  insertParent,
  type MindMapLayoutKind,
  type MindMapTree,
  type MoveTarget,
  moveAmongSiblings,
  moveTo,
  outdent,
  parentOf,
  removeTopicKeepChildren,
  removeTopics,
  summaryTopicsOf,
  type TreeEdit,
} from '@board/mindmap-engine';

import {
  isFolded,
  type MapSettingsChanges,
  type TopicContentChanges,
  useMindMapStore,
} from '../stores/mindmap-store';
import { type MindMapStructure, treeExtrasOf } from './structure';
import { setPriorityMarker, toggleMarker } from './topic-content';

/*
 * Editor commands shared by the keyboard, the mouse, the context menu and the toolbar: they read the store, run a
 * structure edit of `@board/mindmap-engine` and apply it. Edits are refused on read-only maps.
 */

const store = () => useMindMapStore.getState();
const newId = () => crypto.randomUUID();

let cached: {
  topics: Readonly<Record<string, MindMapTopic>>;
  structure: MindMapStructure;
  tree: MindMapTree;
} | null = null;

/**
 * The tree of the store's topics with their boundaries, summaries and relationships (sizes do not matter for structure
 * edits): the attached tree with summary topics, and the floating subtrees. Cached per topics and structure state.
 */
export function structureTree(): MindMapTree | null {
  const { topics, session, relationships, boundaries, summaries } = store();
  if (!session || !topics[session.boardId]) return null;
  if (
    cached?.topics !== topics ||
    cached.structure.relationships !== relationships ||
    cached.structure.boundaries !== boundaries ||
    cached.structure.summaries !== summaries
  ) {
    const structure = { relationships, boundaries, summaries };
    const nodes = Object.values(topics).map((t) => ({ ...t, width: 0, height: 0 }));
    cached = {
      topics,
      structure,
      tree: buildTree(nodes, session.boardId, treeExtrasOf(structure)),
    };
  }
  return cached.tree;
}

export const canEditMap = (): boolean => store().session?.canEdit ?? false;
const layoutKind = (): MindMapLayoutKind => store().settings?.layout ?? 'MAP';

/** Unfolds the folded ancestors of `id`, so a topic just created or moved is on screen. */
function reveal(tree: MindMapTree, id: string): void {
  for (let current = parentOf(tree, id); current !== null; current = parentOf(tree, current)) {
    if (isFolded(store(), current)) store().toggleCollapsed(current);
  }
}

/**
 * Runs a structure edit on the current tree and applies it (unfolding around the selected result); false when the map
 * is read-only or the edit is refused (`make` returns null), and then nothing changes.
 */
export function edit(make: (tree: MindMapTree) => TreeEdit | null): boolean {
  const tree = canEditMap() ? structureTree() : null;
  if (!tree) return false;
  const result = make(tree);
  if (!result) return false;
  store().applyEdit(result);
  const after = structureTree();
  if (after) reveal(after, result.select);
  return true;
}

/**
 * Whether `id` is the focus topic. While focused it acts as the central topic: Enter adds a child, and edits that
 * would put topics outside the focus (a sibling, a parent, moving or indenting it, outdenting its children, a
 * boundary or summary around it, a duplicate) are refused.
 */
export const isFocusRoot = (id: string): boolean => store().focusId === id;
const isFocusChild = (id: string): boolean => {
  const parentId = store().topics[id]?.parentId;
  return parentId !== undefined && parentId !== null && isFocusRoot(parentId);
};

export const addChildTopic = (id: string) => edit((tree) => addChild(tree, id, newId));
export const addSiblingTopic = (id: string, where: 'after' | 'before') =>
  isFocusRoot(id) ? addChildTopic(id) : edit((tree) => addSibling(tree, id, newId, where));
export const insertParentTopic = (id: string) =>
  !isFocusRoot(id) && edit((tree) => insertParent(tree, id, newId));
export const deleteTopics = (ids: readonly string[]) =>
  edit((tree) => removeTopics(tree, ids, layoutKind()));
export const deleteTopicKeepChildren = (id: string) =>
  edit((tree) => removeTopicKeepChildren(tree, id, layoutKind()));
export const moveTopicAmongSiblings = (id: string, dir: -1 | 1) =>
  !isFocusRoot(id) && edit((tree) => moveAmongSiblings(tree, id, dir, layoutKind()));
export const indentTopic = (id: string) =>
  !isFocusRoot(id) && edit((tree) => indent(tree, id, layoutKind()));
export const outdentTopic = (id: string) => !isFocusChild(id) && edit((tree) => outdent(tree, id));
/** Drag and drop: false when the drop is invalid (the topic snaps back). */
export const moveTopicTo = (id: string, target: MoveTarget) =>
  edit((tree) => moveTo(tree, id, target));

/** Starts editing a title (`text` replaces it). */
export function startEditingTopic(id: string, text?: string): void {
  if (canEditMap()) store().startEditing(id, text);
}

/**
 * Ends an edit session: the title is renamed once, on commit (one operation and one undo step per edit), then the
 * editor optionally adds a child of the topic.
 */
export function commitTopicTitle(id: string, title: string, then: 'stop' | 'addChild'): void {
  const { editing, rename, stopEditing } = store();
  if (editing?.id === id) stopEditing();
  if (!canEditMap() || !store().topics[id]) return;
  rename(id, title);
  if (then === 'addChild') addChildTopic(id);
}

export function cancelEditingTopic(): void {
  store().stopEditing();
}

/** Folds or unfolds a topic with children (the central topic and the focus topic are never folded). */
export function toggleTopicCollapsed(id: string): void {
  const tree = structureTree();
  if (!tree || id === tree.rootId || isFocusRoot(id)) return;
  if (!isFolded(store(), id) && childrenOf(tree, id).length === 0) return;
  store().toggleCollapsed(id);
}

/** Number of topics below `id` (its whole subtree, the topic itself not counted). */
export function descendantCount(tree: MindMapTree, id: string): number {
  let count = 0;
  const below = (topic: string) => [...childrenOf(tree, topic), ...summaryTopicsOf(tree, topic)];
  const stack = below(id);
  while (stack.length > 0) {
    count++;
    stack.push(...below(stack.pop()!));
  }
  return count;
}

/** The topics content edits apply to: the selection (the primary topic last). */
export function editTargetsOf(state: {
  selection: readonly string[];
  primary: string | null;
}): string[] {
  const { selection, primary } = state;
  return primary === null ? [...selection] : [...selection.filter((id) => id !== primary), primary];
}

export const editTargets = (): string[] => editTargetsOf(store());

/** Changes content of the selected topics as one undo step (refused on read-only maps). */
export function updateSelectedTopics(
  changes: TopicContentChanges | ((topic: MindMapTopic) => TopicContentChanges),
): void {
  if (canEditMap()) store().updateTopics(editTargets(), changes);
}

/** Toggles a marker on the selected topics; a marker of the same group is replaced. */
export const toggleTopicMarker = (id: MarkerId) =>
  updateSelectedTopics((topic) => ({ markers: toggleMarker(topic.markers, id) }));

/** Priority 1–9 on the selected topics; 0 removes it. */
export const setTopicPriority = (priority: number) =>
  updateSelectedTopics((topic) => ({ markers: setPriorityMarker(topic.markers, priority) }));

/**
 * Merges style overrides into the styles of `ids` (`null` colours fall back to the theme). The ids are the ones the
 * edit started on: a draft committed after the selection moved still lands on its own topics.
 */
export function updateTopicStyle(ids: readonly string[], changes: TopicStyle): void {
  if (canEditMap())
    store().updateTopics(ids, (topic) => ({ style: { ...topic.style, ...changes } }));
}

/** Drops every style override of `ids`. */
export function resetTopicStyle(ids: readonly string[]): void {
  if (canEditMap()) store().updateTopics(ids, { style: {} });
}

/** Changes the map settings (layout, theme, branch colouring, line style) as one undo step. */
export function updateMapSettings(changes: MapSettingsChanges): void {
  if (canEditMap()) store().updateSettings(changes);
}
