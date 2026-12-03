import {
  BOUNDARY_TITLE_MAX_LENGTH,
  LABEL_MAX_LENGTH,
  MAX_LABELS_PER_TOPIC,
  MAX_RANGE_MEMBERS,
  MAX_RELATIONSHIPS_PER_MAP,
  MAX_TOPICS_PER_MAP,
  type MarkerId,
  MarkerIdSchema,
  markerGroupOf,
  RELATIONSHIP_LABEL_MAX_LENGTH,
  TOPIC_NOTE_MAX_LENGTH,
  TOPIC_TITLE_MAX_LENGTH,
  TopicImageSchema,
  type TopicStyle,
  TopicStyleSchema,
  WebUrlSchema,
} from '@board/contracts';
import {
  BRANCH_CLIPBOARD_FORMAT,
  BRANCH_CLIPBOARD_VERSION,
  type BranchClipboard,
  compareTopicOrder,
  exportMarkdown,
  importedToEdit,
  importOutline,
  instantiateBranches,
  type MapPoint,
  type MindMapSource,
  type PasteTarget,
  serializeBranches,
  type SourceTopic,
  type TopicContent,
  type TopicSide,
  type TreeEdit,
} from '@board/mindmap-engine';
import { z } from 'zod';

/*
 * The mind map clipboard (MM4): copied branches travel as JSON under their own MIME type, with their Markdown as
 * `text/plain` (for other apps, and as the fallback). Pasted text is read as an outline. Everything pasted is fitted
 * into the contract limits here, so a paste never sends the server a batch it would reject. Pure functions over the
 * editor state: the commands (`clipboard-commands.ts`) apply the results.
 */

/** MIME type of copied branches (whiteboard elements use `web application/x-board-elements`, ignored here). */
export const MINDMAP_CLIPBOARD_MIME = 'web application/x-board-mindmap';
/** At most this many topics per paste (and never more than the map has room for). */
export const MAX_PASTE_TOPICS = 2_000;
/** A duplicated floating topic lands this far right and down of the original. */
const DUPLICATE_OFFSET: MapPoint = { x: 40, y: 40 };

/** The editor state a copy or paste works on (the root has `id === boardId`). */
export interface ClipboardMapState extends MindMapSource {
  readonly boardId: string;
}

/**
 * A paste or duplicate: the edit to apply with a notice of what was left out or shortened (`null`: nothing), the
 * notice of a refused paste, or `null` (nothing to paste: left to the browser).
 */
export type PasteResult = { edit: TreeEdit; notice: string | null } | { error: string } | null;
export type DuplicateResult = PasteResult;

export const IMAGES_NOTICE = 'Images were not copied: they belong to another board.';
export const SHORTENED_NOTICE =
  'Some pasted text, labels, markers, links or styles did not fit the limits and were shortened or left out.';
export const LARGE_RANGES_NOTICE = `Boundaries and summaries over more than ${MAX_RANGE_MEMBERS} topics were left out.`;
export const FLOATING_RANGES_NOTICE =
  'Boundaries and summaries need a parent topic: they were left out of the floating copy.';

/** What a clipboard JSON carries besides the engine's `BranchClipboard`: the board it was copied from. */
interface CopiedBranches {
  readonly clip: BranchClipboard;
  readonly boardId: string | null;
}

/** The last branches written by this tab: menu pastes and some browsers only get the Markdown back. */
let lastCopy: { text: string; copied: CopiedBranches } | null = null;

const normalizeText = (text: string) => text.replace(/\r\n?/g, '\n').trimEnd();

/** The Markdown of copied branches, root by root in map order. */
function markdownOf(state: ClipboardMapState, clip: BranchClipboard): string {
  return clip.roots
    .map((rootId) =>
      exportMarkdown({
        topics: state.topics,
        summaries: state.summaries,
        rootId,
        includeCollapsed: true,
      }),
    )
    .join('\n');
}

/**
 * Writes the topmost of `ids` with their subtrees to a copy or cut event: the JSON under the mind map MIME type and
 * the Markdown as `text/plain`. False when nothing was copied (then nothing is written).
 */
export function writeBranches(
  data: Pick<DataTransfer, 'setData'>,
  state: ClipboardMapState,
  ids: readonly string[],
): boolean {
  const clip = serializeBranches(state, ids);
  if (clip.roots.length === 0) return false;
  const text = markdownOf(state, clip);
  data.setData('text/plain', text);
  data.setData(MINDMAP_CLIPBOARD_MIME, JSON.stringify({ ...clip, boardId: state.boardId }));
  lastCopy = { text: normalizeText(text), copied: { clip, boardId: state.boardId } };
  return true;
}

/** The Markdown `writeBranches` would write (for the async Clipboard API, which takes text only everywhere). */
export function branchesMarkdown(state: ClipboardMapState, ids: readonly string[]): string | null {
  const clip = serializeBranches(state, ids);
  if (clip.roots.length === 0) return null;
  const text = markdownOf(state, clip);
  lastCopy = { text: normalizeText(text), copied: { clip, boardId: state.boardId } };
  return text;
}

// Shape check of pasted JSON (it may come from another version or another app); content is fitted afterwards.
const PointSchema = z.object({ x: z.number(), y: z.number() });
const OffsetSchema = z.object({ dx: z.number(), dy: z.number() });
const ArrowSchema = z.enum(['NONE', 'ARROW']);
const ClipboardSchema = z.object({
  format: z.literal(BRANCH_CLIPBOARD_FORMAT),
  version: z.literal(BRANCH_CLIPBOARD_VERSION),
  boardId: z.string().optional(),
  roots: z.array(z.string()),
  topics: z.array(
    z.object({
      id: z.string(),
      parentId: z.string().nullable(),
      title: z.string().catch(''),
      note: z.string().catch(''),
      markers: z.array(z.string()).catch([]),
      labels: z.array(z.string()).catch([]),
      hyperlink: z.string().nullable().catch(null),
      image: z.object({ assetId: z.string(), width: z.number() }).nullable().catch(null),
      style: z
        .record(z.string(), z.unknown())
        .catch({})
        .transform((style) => fitStyle(style)),
      summaryId: z.string().nullable().catch(null),
      floatingPosition: PointSchema.nullable().catch(null),
    }),
  ),
  relationships: z
    .array(
      z.object({
        id: z.string(),
        fromTopicId: z.string(),
        toTopicId: z.string(),
        label: z.string().catch(''),
        controls: z.tuple([OffsetSchema, OffsetSchema]).catch([
          { dx: 0, dy: 0 },
          { dx: 0, dy: 0 },
        ]),
        startArrow: ArrowSchema.catch('NONE'),
        endArrow: ArrowSchema.catch('ARROW'),
      }),
    )
    .catch([]),
  boundaries: z
    .array(
      z.object({
        id: z.string(),
        parentTopicId: z.string().nullable(),
        memberIds: z.array(z.string()),
        title: z.string().catch(''),
      }),
    )
    .catch([]),
  summaries: z
    .array(
      z.object({
        id: z.string(),
        parentTopicId: z.string().nullable(),
        memberIds: z.array(z.string()),
        topicId: z.string(),
      }),
    )
    .catch([]),
});

function parseCopied(json: string): CopiedBranches | null {
  if (!json.includes(BRANCH_CLIPBOARD_FORMAT)) return null;
  try {
    const parsed = ClipboardSchema.safeParse(JSON.parse(json));
    if (!parsed.success) return null;
    const { boardId, ...clip } = parsed.data;
    return { clip, boardId: boardId ?? null };
  } catch {
    return null;
  }
}

/** The text cut to `max` UTF-16 code units (as the API counts) without splitting a surrogate pair. */
function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

/** Style overrides the contract accepts; invalid ones are left out (the theme applies). */
function fitStyle(style: object): TopicStyle {
  const shape = TopicStyleSchema.shape;
  const source = style as Readonly<Record<string, unknown>>;
  const fitted: Record<string, unknown> = {};
  for (const key of Object.keys(shape) as (keyof typeof shape)[]) {
    const value = source[key];
    if (value !== undefined && shape[key].safeParse(value).success) fitted[key] = value;
  }
  return fitted;
}

/** Labels as the contract wants them: trimmed, non-empty, cut to length, unique ignoring case, at most 10. */
function fitLabels(labels: readonly string[]): string[] {
  const fitted: string[] = [];
  const seen = new Set<string>();
  for (const raw of labels) {
    const label = truncate(raw.trim(), LABEL_MAX_LENGTH).trim();
    if (label === '' || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    fitted.push(label);
    if (fitted.length === MAX_LABELS_PER_TOPIC) break;
  }
  return fitted;
}

/** Known markers, the first of each group. */
function fitMarkers(markers: readonly string[]): MarkerId[] {
  const fitted: MarkerId[] = [];
  const groups = new Set<string>();
  for (const marker of markers) {
    const parsed = MarkerIdSchema.safeParse(marker);
    if (!parsed.success || groups.has(markerGroupOf(parsed.data))) continue;
    groups.add(markerGroupOf(parsed.data));
    fitted.push(parsed.data);
  }
  return fitted;
}

/** What fitting pasted content lost: images of another board, or anything else cut or left out. */
interface Losses {
  images: boolean;
  shortened: boolean;
}

/**
 * Pasted content within the contract; images only on the board they were copied from (assets are per board). A title
 * over the limit continues at the start of the note, so no text is lost below the note limit.
 */
function fitTopic(
  title: string,
  content: TopicContent,
  keepImage: boolean,
  losses: Losses,
): { title: string; content: TopicContent } {
  const fittedTitle = truncate(title, TOPIC_TITLE_MAX_LENGTH);
  const overflow = title.slice(fittedTitle.length);
  const fullNote =
    overflow === ''
      ? content.note
      : content.note === ''
        ? overflow
        : `${overflow}\n\n${content.note}`;
  const note = truncate(fullNote, TOPIC_NOTE_MAX_LENGTH);
  const hyperlink = content.hyperlink === null ? null : WebUrlSchema.safeParse(content.hyperlink);
  const image = keepImage && content.image ? TopicImageSchema.safeParse(content.image) : null;
  const fitted: TopicContent = {
    note,
    markers: fitMarkers(content.markers),
    labels: fitLabels(content.labels),
    hyperlink: hyperlink?.success ? hyperlink.data : null,
    image: image?.success ? image.data : null,
    style: fitStyle(content.style),
  };
  if (content.image && !keepImage) losses.images = true;
  if (
    note !== fullNote ||
    (hyperlink !== null && !hyperlink.success) ||
    (image !== null && !image.success) ||
    fitted.markers.length !== content.markers.length ||
    !sameStrings(fitted.labels, content.labels) ||
    Object.keys(fitted.style).length !== Object.keys(content.style).length
  )
    losses.shortened = true;
  return { title: fittedTitle, content: fitted };
}

const sameStrings = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((value, i) => value === b[i]);

/** `text` cut to `max`, noting the loss. */
function fitText(text: string, max: number, losses: Losses): string {
  const fitted = truncate(text, max);
  if (fitted !== text) losses.shortened = true;
  return fitted;
}

/**
 * Leaves out boundaries and summaries over more than `MAX_RANGE_MEMBERS` topics (only a crafted clipboard has them):
 * a summary goes with its summary topic's subtree and the relationships touching it.
 */
function withoutLargeRanges(edit: TreeEdit): { edit: TreeEdit; dropped: boolean } {
  const large = (edit.ranges?.add ?? []).filter((r) => r.memberIds.length > MAX_RANGE_MEMBERS);
  if (large.length === 0) return { edit, dropped: false };
  const removed = new Set(
    large.flatMap((r) => (r.kind === 'SUMMARY' && r.topicId ? [r.topicId] : [])),
  );
  // `add` is parent-first (pre-order), so one pass takes whole subtrees.
  for (const add of edit.add ?? [])
    if (add.parentId !== null && removed.has(add.parentId)) removed.add(add.id);
  const largeIds = new Set(large.map((r) => r.id));
  return {
    edit: {
      ...edit,
      add: edit.add?.filter((add) => !removed.has(add.id)),
      ranges: { ...edit.ranges, add: edit.ranges?.add?.filter((r) => !largeIds.has(r.id)) },
      ...(edit.relationships && {
        relationships: {
          ...edit.relationships,
          add: edit.relationships.add?.filter(
            (r) => !removed.has(r.fromTopicId) && !removed.has(r.toTopicId),
          ),
        },
      }),
    },
    dropped: true,
  };
}

/**
 * The pasted edit checked against the limits (topics per paste and per map, relationships per map) and fitted into
 * the contract. A refused paste changes nothing and says why; what was left out or shortened gets a notice.
 */
function finish(
  pasted: TreeEdit,
  state: ClipboardMapState,
  keepImages: boolean,
  extraNotice: string | null = null,
): PasteResult {
  const { edit, dropped } = withoutLargeRanges(pasted);
  const topics = edit.add?.length ?? 0;
  const room = Math.max(0, MAX_TOPICS_PER_MAP - Object.keys(state.topics).length);
  const topicLimit = Math.min(MAX_PASTE_TOPICS, room);
  if (topics > topicLimit)
    return { error: `Too many topics to paste (${topics}). The limit is ${topicLimit}.` };
  const relationships = edit.relationships?.add?.length ?? 0;
  const relationshipRoom = Math.max(
    0,
    MAX_RELATIONSHIPS_PER_MAP - Object.keys(state.relationships).length,
  );
  if (relationships > relationshipRoom)
    return {
      error: `Too many relationships to paste (${relationships}). The limit is ${relationshipRoom}.`,
    };
  const losses: Losses = { images: false, shortened: false };
  const fitted: TreeEdit = {
    ...edit,
    add: edit.add?.map((add) => {
      if (!add.content)
        return { ...add, title: fitText(add.title, TOPIC_TITLE_MAX_LENGTH, losses) };
      return { ...add, ...fitTopic(add.title, add.content, keepImages, losses) };
    }),
    ...(edit.ranges && {
      ranges: {
        ...edit.ranges,
        add: edit.ranges.add?.map((range) =>
          range.title === undefined
            ? range
            : { ...range, title: fitText(range.title, BOUNDARY_TITLE_MAX_LENGTH, losses) },
        ),
      },
    }),
    ...(edit.relationships && {
      relationships: {
        ...edit.relationships,
        add: edit.relationships.add?.map((relationship) =>
          relationship.label === undefined
            ? relationship
            : {
                ...relationship,
                label: fitText(relationship.label, RELATIONSHIP_LABEL_MAX_LENGTH, losses),
              },
        ),
      },
    }),
  };
  const notices = [
    extraNotice,
    dropped ? LARGE_RANGES_NOTICE : null,
    losses.images ? IMAGES_NOTICE : null,
    losses.shortened ? SHORTENED_NOTICE : null,
  ].filter((notice) => notice !== null);
  return { edit: fitted, notice: notices.length > 0 ? notices.join(' ') : null };
}

/** Ordinary children of `parentId` (no summary topics) in sibling order. */
function childrenOf(state: ClipboardMapState, parentId: string): SourceTopic[] {
  return Object.values(state.topics)
    .filter((t) => t.parentId === parentId && t.summaryId === null)
    .sort(compareTopicOrder);
}

/** The root-child side with fewer topics (a tie goes to `RIGHT`), as new root children get. */
function lighterSide(state: ClipboardMapState): TopicSide {
  const children = new Map<string, string[]>();
  for (const t of Object.values(state.topics)) {
    if (t.parentId === null) continue;
    const list = children.get(t.parentId);
    if (list) list.push(t.id);
    else children.set(t.parentId, [t.id]);
  }
  const weight: Record<TopicSide, number> = { LEFT: 0, RIGHT: 0 };
  for (const child of childrenOf(state, state.boardId)) {
    const stack = [child.id];
    while (stack.length > 0) {
      weight[child.side ?? 'RIGHT']++;
      stack.push(...(children.get(stack.pop()!) ?? []));
    }
  }
  return weight.LEFT < weight.RIGHT ? 'LEFT' : 'RIGHT';
}

/** Pasted roots go last among the children of `parentId`. */
function appendTarget(state: ClipboardMapState, parentId: string): PasteTarget {
  return {
    parentId,
    afterOrderKey: childrenOf(state, parentId).at(-1)?.orderKey ?? null,
    beforeOrderKey: null,
    side: parentId === state.boardId ? lighterSide(state) : null,
  };
}

/**
 * What a paste event's data gives at `target` (the primary selection; `null` or an unknown topic: the root), in this
 * order: copied branches (the mind map JSON, or the branches this tab copied when only their Markdown came back),
 * then `text/plain` as an outline. `null` when there is nothing to paste (blank text, images, files).
 */
export function readPaste(
  data: Pick<DataTransfer, 'getData'>,
  state: ClipboardMapState,
  target: string | null,
  newId: () => string = () => crypto.randomUUID(),
): PasteResult {
  const parentId = target !== null && state.topics[target] ? target : state.boardId;
  if (!state.topics[parentId]) return null;
  const where = appendTarget(state, parentId);
  const text = data.getData('text/plain');
  const copied =
    parseCopied(data.getData(MINDMAP_CLIPBOARD_MIME)) ??
    (lastCopy && text !== '' && normalizeText(text) === lastCopy.text ? lastCopy.copied : null);
  const pasted = copied && instantiateBranches(copied.clip, where, newId);
  if (pasted) return finish(pasted, state, copied.boardId === state.boardId);
  if (text.trim() === '') return null;
  const imported = importedToEdit(importOutline(text), where, newId);
  return imported && finish(imported, state, true);
}

/**
 * A floating paste cannot hold boundaries or summaries over its roots (they need a parent): summary topics become
 * extra roots (nothing of them is lost), the ranges go and the notice says so.
 */
function floatingCopy(clip: BranchClipboard): { clip: BranchClipboard; notice: string | null } {
  const summaries = clip.summaries.filter((s) => s.parentTopicId === null);
  const boundaries = clip.boundaries.filter((b) => b.parentTopicId === null);
  if (summaries.length === 0 && boundaries.length === 0) return { clip, notice: null };
  const summaryTopics = new Set(summaries.map((s) => s.topicId));
  return {
    clip: {
      ...clip,
      roots: [...clip.roots, ...summaryTopics],
      topics: clip.topics.map((t) => (summaryTopics.has(t.id) ? { ...t, summaryId: null } : t)),
      summaries: clip.summaries.filter((s) => s.parentTopicId !== null),
      boundaries: clip.boundaries.filter((b) => b.parentTopicId !== null),
    },
    notice: FLOATING_RANGES_NOTICE,
  };
}

/**
 * Duplicates the topmost of `ids` (the central topic is never duplicated) right after `primary` among its siblings: a
 * summary topic's copy goes last, a floating topic's copy is floating, next to the original.
 */
export function duplicateBranches(
  state: ClipboardMapState,
  ids: readonly string[],
  primary: string,
  newId: () => string = () => crypto.randomUUID(),
): DuplicateResult {
  const topic = state.topics[primary];
  if (!topic || primary === state.boardId) return null;
  const copyIds = [...new Set([...ids, primary])].filter((id) => id !== state.boardId);
  let clip = serializeBranches(state, copyIds);
  if (clip.roots.length === 0) return null;

  let target: PasteTarget;
  let notice: string | null = null;
  if (topic.parentId === null) {
    const first = clip.topics.find((t) => t.id === clip.roots[0])?.floatingPosition;
    const from = first ?? topic.floatingPosition ?? { x: 0, y: 0 };
    target = {
      parentId: null,
      afterOrderKey: null,
      beforeOrderKey: null,
      side: null,
      floatingPosition: { x: from.x + DUPLICATE_OFFSET.x, y: from.y + DUPLICATE_OFFSET.y },
    };
    ({ clip, notice } = floatingCopy(clip));
  } else if (topic.summaryId !== null) {
    target = appendTarget(state, topic.parentId);
  } else {
    const siblings = childrenOf(state, topic.parentId);
    const next = siblings[siblings.findIndex((t) => t.id === primary) + 1];
    target = {
      parentId: topic.parentId,
      afterOrderKey: topic.orderKey,
      beforeOrderKey: next?.orderKey ?? null,
      side: topic.parentId === state.boardId ? (topic.side ?? lighterSide(state)) : null,
    };
  }
  const edit = instantiateBranches(clip, target, newId);
  return edit && finish(edit, state, true, notice);
}
