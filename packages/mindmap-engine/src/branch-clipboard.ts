import type { ImportedNode } from './markdown-import.js';
import { compareTopicOrder, keyBetween, keysBetween } from './ordering.js';
import type { TreeEdit, TreeEditAdd, TreeEditRange, TreeEditRelationship } from './structure.js';
import type {
  ControlOffset,
  MapPoint,
  MindMapSource,
  RelationshipArrow,
  SourceSummary,
  SourceTopic,
  TopicContent,
  TopicSide,
} from './types.js';

export const BRANCH_CLIPBOARD_FORMAT = 'board-mindmap';
export const BRANCH_CLIPBOARD_VERSION = 1;

/** A copied topic. Its tree place is its parent in the clipboard; ordering is the order of `topics`. */
export interface ClipboardTopic extends TopicContent {
  readonly id: string;
  /** `null` for a root, and for the summary topic of a summary over roots (`parentTopicId: null`). */
  readonly parentId: string | null;
  readonly title: string;
  /** Set on a summary topic copied with its summary. */
  readonly summaryId: string | null;
  /** The position a floating root had (informational: the paste target decides). */
  readonly floatingPosition: MapPoint | null;
}

export interface ClipboardRelationship {
  readonly id: string;
  readonly fromTopicId: string;
  readonly toTopicId: string;
  readonly label: string;
  readonly controls: readonly [ControlOffset, ControlOffset];
  readonly startArrow: RelationshipArrow;
  readonly endArrow: RelationshipArrow;
}

/** A copied boundary; `parentTopicId: null` when its members are roots (it then joins the paste target). */
export interface ClipboardBoundary {
  readonly id: string;
  readonly parentTopicId: string | null;
  readonly memberIds: readonly string[];
  readonly title: string;
}

/** A copied summary; `parentTopicId: null` when its members are roots (it then joins the paste target). */
export interface ClipboardSummary {
  readonly id: string;
  readonly parentTopicId: string | null;
  readonly memberIds: readonly string[];
  readonly topicId: string;
}

/** Copied branches: what the mind-map clipboard MIME type carries as JSON. */
export interface BranchClipboard {
  readonly format: typeof BRANCH_CLIPBOARD_FORMAT;
  readonly version: typeof BRANCH_CLIPBOARD_VERSION;
  /** Topmost copied topics, in map order. */
  readonly roots: readonly string[];
  /** Copied topics in pre-order (children in sibling order, then summary topics). */
  readonly topics: readonly ClipboardTopic[];
  readonly relationships: readonly ClipboardRelationship[];
  readonly boundaries: readonly ClipboardBoundary[];
  readonly summaries: readonly ClipboardSummary[];
}

/** Where pasted roots go. */
export interface PasteTarget {
  /** The new parent; `null` pastes the roots as floating topics (`floatingPosition` required). */
  readonly parentId: string | null;
  /** Order keys of the neighbours the roots go between (`null`: no neighbour on that side). */
  readonly afterOrderKey: string | null;
  readonly beforeOrderKey: string | null;
  /** Side of the roots when the parent is the map's root; ignored for floating pastes. */
  readonly side: TopicSide | null;
  /** Floating pastes: the first root's centre (relative to the root's centre). */
  readonly floatingPosition?: MapPoint;
}

/** Vertical step between pasted floating roots that had no floating position of their own. */
const FLOATING_PASTE_STEP = 60;

const byIdOrder = (a: { id: string }, b: { id: string }) =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

const copyContent = (content: TopicContent): TopicContent => ({
  note: content.note,
  markers: [...content.markers],
  labels: [...content.labels],
  hyperlink: content.hyperlink,
  image: content.image && { assetId: content.image.assetId, width: content.image.width },
  style: { ...content.style },
});

const copyControls = (
  controls: readonly [ControlOffset, ControlOffset],
): [ControlOffset, ControlOffset] => [
  { dx: controls[0].dx, dy: controls[0].dy },
  { dx: controls[1].dx, dy: controls[1].dy },
];

/**
 * Copies the topmost of `ids` with their subtrees: relationships with both ends inside and boundaries and summaries
 * whose members are all inside come along. A summary topic comes as such only with its summary; copied alone it is
 * an ordinary topic. Ranges over copied siblings whose parent is not copied are kept with `parentTopicId: null`.
 */
export function serializeBranches(state: MindMapSource, ids: readonly string[]): BranchClipboard {
  const { topics } = state;
  const children = new Map<string, SourceTopic[]>();
  const parentless: SourceTopic[] = [];
  for (const topic of Object.values(topics)) {
    if (topic.parentId === null) parentless.push(topic);
    else if (topic.summaryId === null) {
      const list = children.get(topic.parentId);
      if (list) list.push(topic);
      else children.set(topic.parentId, [topic]);
    }
  }
  for (const list of children.values()) list.sort(compareTopicOrder);
  const summariesOf = new Map<string, SourceSummary[]>();
  for (const summary of Object.values(state.summaries).sort(byIdOrder)) {
    const topic = topics[summary.topicId];
    if (topic?.summaryId !== summary.id || topic.parentId !== summary.parentTopicId) continue;
    const list = summariesOf.get(summary.parentTopicId);
    if (list) list.push(summary);
    else summariesOf.set(summary.parentTopicId, [summary]);
  }
  const childrenOf = (id: string) => children.get(id) ?? [];

  // Map order: the root, then floating topics; children before summary topics.
  const position = new Map<string, number>();
  const order = parentless.sort(
    (a, b) =>
      Number(a.floatingPosition !== null) - Number(b.floatingPosition !== null) ||
      compareTopicOrder(a, b),
  );
  const walk = [...order].reverse().map((topic) => topic.id);
  while (walk.length > 0) {
    const id = walk.pop()!;
    if (position.has(id)) continue;
    position.set(id, position.size);
    const next = [
      ...childrenOf(id).map((child) => child.id),
      ...(summariesOf.get(id) ?? []).map((summary) => summary.topicId),
    ];
    for (let i = next.length - 1; i >= 0; i--) walk.push(next[i]!);
  }
  const mapOrder = (a: string, b: string) =>
    (position.get(a) ?? Infinity) - (position.get(b) ?? Infinity) || (a < b ? -1 : a > b ? 1 : 0);

  const selected = new Set(ids.filter((id) => topics[id] !== undefined));
  const hasSelectedAncestor = (id: string) => {
    const seen = new Set([id]);
    for (let current = topics[id]?.parentId ?? null; current !== null;) {
      if (selected.has(current)) return true;
      if (seen.has(current)) return false;
      seen.add(current);
      current = topics[current]?.parentId ?? null;
    }
    return false;
  };
  let roots = [...selected].filter((id) => !hasSelectedAncestor(id)).sort(mapOrder);

  /** Topics inside the copy, in pre-order; summaries come along when their parent does. */
  const inside = new Set<string>();
  const ordered: string[] = [];
  const included = new Set<string>();
  const collect = (rootId: string) => {
    const stack = [rootId];
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (inside.has(id) || !topics[id]) continue;
      inside.add(id);
      ordered.push(id);
      const own = summariesOf.get(id) ?? [];
      for (const summary of own) included.add(summary.id);
      const next = [
        ...childrenOf(id).map((child) => child.id),
        ...own.map((summary) => summary.topicId),
      ];
      for (let i = next.length - 1; i >= 0; i--) stack.push(next[i]!);
    }
  };
  for (const id of roots) collect(id);

  // Ranges over copied siblings whose parent stays behind: their members are all roots.
  const rootSet = new Set(roots);
  const overRoots = (range: { parentTopicId: string; memberIds: readonly string[] }) =>
    !inside.has(range.parentTopicId) &&
    range.memberIds.length > 0 &&
    range.memberIds.every((id) => rootSet.has(id));
  const summaryTopicOfRoots = new Set<string>();
  for (const summary of Object.values(state.summaries).sort(byIdOrder)) {
    if (included.has(summary.id) || !overRoots(summary)) continue;
    const topic = topics[summary.topicId];
    if (topic?.summaryId !== summary.id || topic.parentId !== summary.parentTopicId) continue;
    if (rootSet.has(summary.topicId)) {
      // Selected along with its members: it comes as the summary topic, not as a root.
      roots = roots.filter((id) => id !== summary.topicId);
    } else collect(summary.topicId);
    included.add(summary.id);
    summaryTopicOfRoots.add(summary.topicId);
  }

  const finalRoots = new Set(roots);
  const clipTopics: ClipboardTopic[] = ordered.map((id) => {
    const topic = topics[id]!;
    const isRoot = finalRoots.has(id);
    const summaryId =
      topic.summaryId !== null && included.has(topic.summaryId) && !isRoot ? topic.summaryId : null;
    return {
      id,
      parentId: isRoot || summaryTopicOfRoots.has(id) ? null : topic.parentId,
      title: topic.title,
      ...copyContent(topic),
      summaryId,
      floatingPosition:
        isRoot && topic.floatingPosition
          ? { x: topic.floatingPosition.x, y: topic.floatingPosition.y }
          : null,
    };
  });

  const relationships: ClipboardRelationship[] = Object.values(state.relationships)
    .filter(
      (r) => r.fromTopicId !== r.toTopicId && inside.has(r.fromTopicId) && inside.has(r.toTopicId),
    )
    .sort(byIdOrder)
    .map((r) => ({
      id: r.id,
      fromTopicId: r.fromTopicId,
      toTopicId: r.toTopicId,
      label: r.label,
      controls: copyControls(r.controls),
      startArrow: r.startArrow,
      endArrow: r.endArrow,
    }));
  const boundaries: ClipboardBoundary[] = Object.values(state.boundaries)
    .filter(
      (b) =>
        (inside.has(b.parentTopicId) && b.memberIds.every((id) => inside.has(id))) || overRoots(b),
    )
    .sort(byIdOrder)
    .map((b) => ({
      id: b.id,
      parentTopicId: inside.has(b.parentTopicId) ? b.parentTopicId : null,
      memberIds: [...b.memberIds],
      title: b.title,
    }));
  const summaries: ClipboardSummary[] = Object.values(state.summaries)
    .filter((s) => included.has(s.id))
    .sort(byIdOrder)
    .map((s) => ({
      id: s.id,
      parentTopicId: inside.has(s.parentTopicId) ? s.parentTopicId : null,
      memberIds: [...s.memberIds],
      topicId: s.topicId,
    }));

  return {
    format: BRANCH_CLIPBOARD_FORMAT,
    version: BRANCH_CLIPBOARD_VERSION,
    roots,
    topics: clipTopics,
    relationships,
    boundaries,
    summaries,
  };
}

/** Root keys between the neighbours; tied or invalid neighbours fall back to after `afterOrderKey`, then anywhere. */
function rootKeys(after: string | null, before: string | null, n: number): string[] {
  for (const [a, b] of [
    [after, before],
    [after, null],
    [null, null],
  ] as const) {
    try {
      return keysBetween(a, b, n);
    } catch {
      // next fallback
    }
  }
  return keysBetween(null, null, n);
}

/**
 * Pastes a clipboard at `target`: every id (topics, relationships, ranges) is new, the roots get order keys between
 * the target's neighbours and its side, descendants keep their order. Roots are pasted under the target's parent
 * (never as summary topics or floating) unless the target is floating. Ranges over roots join the target parent and
 * are left out of floating pastes. Dangling references are ignored. `null` for another format or version, nothing to
 * paste, or a floating target without a position.
 */
export function instantiateBranches(
  clip: BranchClipboard,
  target: PasteTarget,
  newId: () => string,
): TreeEdit | null {
  if (clip.format !== BRANCH_CLIPBOARD_FORMAT || clip.version !== BRANCH_CLIPBOARD_VERSION)
    return null;
  const floating = target.parentId === null;
  if (floating && !target.floatingPosition) return null;

  const byId = new Map<string, ClipboardTopic>();
  for (const topic of clip.topics) if (!byId.has(topic.id)) byId.set(topic.id, topic);
  const roots = [...new Set(clip.roots)].filter((id) => byId.get(id)?.parentId === null);
  if (roots.length === 0) return null;
  const rootSet = new Set(roots);

  const children = new Map<string, string[]>();
  for (const topic of byId.values()) {
    if (topic.parentId === null || topic.summaryId !== null) continue;
    const list = children.get(topic.parentId);
    if (list) list.push(topic.id);
    else children.set(topic.parentId, [topic.id]);
  }
  const isMemberOf = (parentId: string | null, id: string) => {
    const topic = byId.get(id);
    if (!topic || topic.summaryId !== null) return false;
    return parentId === null ? rootSet.has(id) : topic.parentId === parentId && !rootSet.has(id);
  };
  const validMembers = (range: { parentTopicId: string | null; memberIds: readonly string[] }) =>
    range.memberIds.length > 0 &&
    new Set(range.memberIds).size === range.memberIds.length &&
    range.memberIds.every((id) => isMemberOf(range.parentTopicId, id)) &&
    (range.parentTopicId === null ? !floating : byId.has(range.parentTopicId));
  const summaries = [...new Map(clip.summaries.map((s) => [s.id, s])).values()].filter(
    (summary) => {
      const topic = byId.get(summary.topicId);
      return (
        topic?.summaryId === summary.id &&
        topic.parentId === summary.parentTopicId &&
        !rootSet.has(summary.topicId) &&
        validMembers(summary)
      );
    },
  );
  const summariesOf = new Map<string | null, ClipboardSummary[]>();
  for (const summary of summaries) {
    const list = summariesOf.get(summary.parentTopicId);
    if (list) list.push(summary);
    else summariesOf.set(summary.parentTopicId, [summary]);
  }

  // Reachable topics in pre-order: roots, their children, their summaries' topics; then summaries over roots.
  const reached: string[] = [];
  const seen = new Set<string>();
  const summaryTopics = new Set<string>();
  const visit = (start: string) => {
    const stack = [start];
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      reached.push(id);
      const own = summariesOf.get(id) ?? [];
      for (const summary of own) summaryTopics.add(summary.topicId);
      const next = [...(children.get(id) ?? []), ...own.map((summary) => summary.topicId)];
      for (let i = next.length - 1; i >= 0; i--) stack.push(next[i]!);
    }
  };
  for (const id of roots) visit(id);
  for (const summary of summariesOf.get(null) ?? []) {
    summaryTopics.add(summary.topicId);
    visit(summary.topicId);
  }

  const topicIds = new Map(reached.map((id) => [id, newId()]));
  const mapped = (id: string) => topicIds.get(id)!;
  const pastedSummaries = summaries.filter((summary) => seen.has(summary.topicId));
  const summaryIds = new Map(pastedSummaries.map((summary) => [summary.id, newId()]));

  const keys = new Map<string, string>();
  rootKeys(target.afterOrderKey, target.beforeOrderKey, roots.length).forEach((key, i) =>
    keys.set(roots[i]!, key),
  );
  for (const list of children.values()) {
    const live = list.filter((id) => seen.has(id) && !rootSet.has(id));
    if (live.length === 0) continue;
    keysBetween(null, null, live.length).forEach((key, i) => keys.set(live[i]!, key));
  }

  const origin = target.floatingPosition ?? { x: 0, y: 0 };
  const first = byId.get(roots[0]!)!.floatingPosition;
  const relative = roots.every((id) => byId.get(id)!.floatingPosition !== null);
  const rootSide = floating ? null : target.side;

  const add: TreeEditAdd[] = reached.map((id) => {
    const topic = byId.get(id)!;
    const isRoot = rootSet.has(id);
    const isSummaryTopic = summaryTopics.has(id);
    // Roots and summary topics of summaries over roots hang from the target.
    const atTarget = isRoot || topic.parentId === null;
    const entry: TreeEditAdd = {
      id: mapped(id),
      parentId: atTarget ? target.parentId : mapped(topic.parentId),
      orderKey: keys.get(id) ?? keyBetween(null, null),
      side: atTarget ? rootSide : null,
      title: topic.title,
      content: copyContent(topic),
      ...(isSummaryTopic && { summaryId: summaryIds.get(topic.summaryId!)! }),
    };
    if (!floating || !isRoot) return entry;
    const own = topic.floatingPosition;
    const offset =
      relative && own && first
        ? { x: own.x - first.x, y: own.y - first.y }
        : { x: 0, y: roots.indexOf(id) * FLOATING_PASTE_STEP };
    return { ...entry, floatingPosition: { x: origin.x + offset.x, y: origin.y + offset.y } };
  });

  const rangeParent = (parentTopicId: string | null) =>
    parentTopicId === null ? target.parentId! : mapped(parentTopicId);
  const ranges: TreeEditRange[] = [
    ...clip.boundaries
      .filter(
        (boundary) =>
          validMembers(boundary) &&
          (boundary.parentTopicId === null || seen.has(boundary.parentTopicId)),
      )
      .map((boundary) => ({
        id: newId(),
        kind: 'BOUNDARY' as const,
        parentTopicId: rangeParent(boundary.parentTopicId),
        memberIds: boundary.memberIds.map(mapped),
        title: boundary.title,
      })),
    ...pastedSummaries.map((summary) => ({
      id: summaryIds.get(summary.id)!,
      kind: 'SUMMARY' as const,
      parentTopicId: rangeParent(summary.parentTopicId),
      memberIds: summary.memberIds.map(mapped),
      topicId: mapped(summary.topicId),
    })),
  ];
  const relationships: TreeEditRelationship[] = clip.relationships
    .filter(
      (r) => r.fromTopicId !== r.toTopicId && seen.has(r.fromTopicId) && seen.has(r.toTopicId),
    )
    .map((r) => ({
      id: newId(),
      fromTopicId: mapped(r.fromTopicId),
      toTopicId: mapped(r.toTopicId),
      controls: copyControls(r.controls),
      label: r.label,
      startArrow: r.startArrow,
      endArrow: r.endArrow,
    }));

  return {
    add,
    ...(ranges.length > 0 && { ranges: { add: ranges } }),
    ...(relationships.length > 0 && { relationships: { add: relationships } }),
    select: mapped(roots[0]!),
    edit: false,
  };
}

const EMPTY_CONTENT: TopicContent = {
  note: '',
  markers: [],
  labels: [],
  hyperlink: null,
  image: null,
  style: {},
};

/** Imported text as a paste at `target` (see `instantiateBranches`); `null` when there is nothing to paste. */
export function importedToEdit(
  nodes: readonly ImportedNode[],
  target: PasteTarget,
  newId: () => string,
): TreeEdit | null {
  const topics: ClipboardTopic[] = [];
  const roots: string[] = [];
  const stack: { node: ImportedNode; parentId: string | null }[] = [...nodes]
    .reverse()
    .map((node) => ({ node, parentId: null }));
  while (stack.length > 0) {
    const { node, parentId } = stack.pop()!;
    const id = `i${topics.length}`;
    if (parentId === null) roots.push(id);
    topics.push({
      id,
      parentId,
      title: node.title,
      ...EMPTY_CONTENT,
      note: node.note ?? '',
      labels: [...(node.labels ?? [])],
      hyperlink: node.hyperlink ?? null,
      summaryId: null,
      floatingPosition: null,
    });
    for (let i = node.children.length - 1; i >= 0; i--)
      stack.push({ node: node.children[i]!, parentId: id });
  }
  return instantiateBranches(
    {
      format: BRANCH_CLIPBOARD_FORMAT,
      version: BRANCH_CLIPBOARD_VERSION,
      roots,
      topics,
      relationships: [],
      boundaries: [],
      summaries: [],
    },
    target,
    newId,
  );
}
