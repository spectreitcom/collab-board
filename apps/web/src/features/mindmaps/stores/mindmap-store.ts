import {
  BOUNDARY_TITLE_MAX_LENGTH,
  emptyTopicContent,
  type MarkerId,
  type MindMapLayout,
  type MindMapRelationship,
  type MindMapSettings,
  type MindMapSnapshot,
  type MindMapTopic,
  TOPIC_TITLE_MAX_LENGTH,
} from '@board/contracts';
import type { TopicContent, TreeEdit } from '@board/mindmap-engine';
import { enableMapSet } from 'immer';

import {
  idSets,
  idsOfSets,
  listOf,
  type MindMapStructure,
  perKind,
  recordsOf,
  settleStructure,
  statesOf,
  STRUCTURE_KINDS,
  type StructureIds,
  type StructureIdSets,
  type StructureKind,
  type StructureStates,
  type StructureUpdate,
  structureOf,
  withDescendants,
} from '../model/structure';
import { sameValue } from '../model/topic-content';
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';

// `collapsed` is a Set inside the immer-managed state.
enableMapSet();

export interface MindMapSession {
  boardId: string;
  userId: string;
  /** From the board's effective permissions (the API stays the authority). */
  canEdit: boolean;
}

export interface MindMapSelection {
  selection: readonly string[];
  /** The topic keyboard actions apply to (the last one clicked or created); null when nothing is selected. */
  primary: string | null;
}

export type MindMapView = 'map' | 'outline';

/** A selected relationship or boundary; it replaces the topic selection (selecting topics clears it). */
export interface StructureSelection {
  kind: Extract<StructureKind, 'relationships' | 'boundaries'>;
  id: string;
}

/** Content fields edited from the side panel, markers and shortcuts (the title has `rename`). */
export type TopicContentChanges = Partial<
  Pick<MindMapTopic, 'note' | 'markers' | 'labels' | 'hyperlink' | 'image' | 'style'>
>;

/** Fields of a relationship the user edits. */
export type RelationshipChanges = Partial<
  Pick<MindMapRelationship, 'label' | 'controls' | 'startArrow' | 'endArrow'>
>;

/** Map settings the user edits (layout and appearance). */
export type MapSettingsChanges = Partial<
  Pick<
    MindMapSettings,
    | 'layout'
    | 'theme'
    | 'branchColoring'
    | 'lineStyle'
    | 'spacing'
    | 'lineWidth'
    | 'taperedBranches'
    | 'fontFamily'
    | 'backgroundPattern'
  >
>;

interface MindMapState extends MindMapStructure {
  session: MindMapSession | null;
  /** Live topics by id (the root has `id === boardId`) — the client-side editor model. */
  topics: Record<string, MindMapTopic>;
  // `relationships`, `boundaries`, `summaries`: live structure objects by id (`MindMapStructure`).
  settings: MindMapSettings | null;
  selection: string[];
  primary: string | null;
  /** The selected relationship or boundary (then no topic is selected). */
  structureSelection: StructureSelection | null;
  /** The topic whose title is being edited; `initialText` replaces the title (a printable key started editing). */
  editing: { id: string; initialText?: string } | null;
  /** The user's folded topics (view state: never reported as a change, never undone). */
  collapsed: Set<string>;
  /**
   * Folded topics shown unfolded while the search is open (local only: never saved as view state). They fold again
   * when the search closes (`endSearchReveal`), unless the user edited inside them (`keepSearchReveal`).
   */
  searchRevealed: Set<string>;
  view: MindMapView;
  /**
   * Focus (drill down): this topic is shown as the root, its ancestors and the other branches are hidden; the
   * selection stays inside it. Per-tab view state: never saved, never undone; ends when the topic is deleted.
   */
  focusId: string | null;
  /** Zen mode: the toolbar, the side panel and the focus breadcrumb are hidden (per tab, never saved or undone). */
  zen: boolean;

  start: (session: MindMapSession, snapshot: MindMapSnapshot, collapsed: Iterable<string>) => void;
  /**
   * Applies a structure edit of `@board/mindmap-engine` (removed topics take their subtrees), with the server's
   * cascades (`settleStructure`): relationships of removed topics go, ranges keep their contiguous members, a summary
   * and its summary topic go together. Pasted topics, ranges and relationships keep their content. Then selects.
   */
  applyEdit: (edit: TreeEdit) => void;
  /** Changes a relationship (label, control points, arrows) as one change. */
  updateRelationship: (id: string, changes: RelationshipChanges) => void;
  /** Changes a boundary's title as one change (cut to the length limit). */
  renameBoundary: (id: string, title: string) => void;
  rename: (id: string, title: string) => void;
  select: (ids: readonly string[], primary: string | null) => void;
  /** Selects a live relationship or boundary instead of topics (unknown ids change nothing); `null` clears it. */
  selectStructure: (selection: StructureSelection | null) => void;
  startEditing: (id: string, initialText?: string) => void;
  stopEditing: () => void;
  toggleCollapsed: (id: string) => void;
  expandAll: () => void;
  /** Unfolds the folded ancestors of `id` for the search (temporarily, see `searchRevealed`). */
  revealForSearch: (id: string) => void;
  /** The search closed: its unfolded branches fold again; selected topics inside them hand over to the folded topic. */
  endSearchReveal: () => void;
  /**
   * The user edited `ids` (`previous`: their states before, for deleted topics): branches the search unfolded around
   * them become real unfolds (saved as view state).
   */
  keepSearchReveal: (
    ids: Iterable<string>,
    previous?: Readonly<Record<string, MindMapTopic>>,
  ) => void;
  /**
   * Changes content fields of several topics as one change (one undo step). `changes` may depend on the topic (e.g.
   * toggling a marker); topics whose content would not change are skipped.
   */
  updateTopics: (
    ids: readonly string[],
    changes: TopicContentChanges | ((topic: MindMapTopic) => TopicContentChanges),
  ) => void;
  /** Changes the map settings as one change (one undo step). Never touches topics (a layout switch keeps `side`). */
  updateSettings: (changes: MapSettingsChanges) => void;
  setLayout: (layout: MindMapLayout) => void;
  setView: (view: MindMapView) => void;
  /** Focuses a topic (the central topic or an unknown id ends the focus instead). */
  enterFocus: (id: string) => void;
  /** Ends the focus; selected topics inside a folded focus topic hand the selection over to it. */
  exitFocus: () => void;
  setZen: (zen: boolean) => void;
  /**
   * Applies server state that replaces the local one (commits, conflicts, remote changes): upserts `topics` and
   * structure objects, drops soft-deleted ones, takes over `settings`. Not reported as a local change.
   */
  applyAuthoritative: (
    topics: readonly MindMapTopic[],
    settings?: MindMapSettings | null,
    structure?: StructureUpdate,
  ) => void;
  /**
   * Takes over server metadata (version, authors, timestamps) of committed topics and structure objects and the
   * settings version, keeping the local content (edits made while the batch was in flight). Not reported as a local
   * change.
   */
  acknowledge: (
    topics: readonly MindMapTopic[],
    settings?: MindMapSettings | null,
    structure?: StructureUpdate,
  ) => void;
  /**
   * Puts topics and structure objects back into given states (null = absent; an absent topic takes its local
   * descendants) as a local change — used by undo and redo, which also restore the settings and the selection of the
   * step, and by adoption. Relationships without both endpoints and ranges without their parent or summary topic are
   * left out (e.g. the other endpoint was deleted by someone else meanwhile).
   */
  restoreStates: (
    states: ReadonlyMap<string, MindMapTopic | null>,
    options?: {
      settings?: MindMapSettings;
      selection?: MindMapSelection;
      structure?: StructureStates;
      /**
       * Undo / redo (Ruling P8): when nothing restored is inside the focus, the focus ends so the change is seen.
       * Settings count as inside (they show in any focus).
       */
      leaveFocusOutside?: boolean;
    },
  ) => void;
  reset: () => void;
}

/** Locally changed topics with their states before the change (absent = did not exist). */
export interface MindMapChange {
  ids: readonly string[];
  previous: Readonly<Record<string, MindMapTopic>>;
  /** Settings before the change, when they changed (layout, appearance). */
  settingsPrevious?: MindMapSettings;
  /** Selection before the change (undo restores it). */
  selectionPrevious: MindMapSelection;
  /** Changed relationships, boundaries and summaries with the structure before the change. */
  structure?: { ids: StructureIds; previous: MindMapStructure };
}
type ChangeListener = (change: MindMapChange) => void;
const changeListeners = new Set<ChangeListener>();

/**
 * Local edits (structure edits, renames, content, settings, history) are reported to subscribers — the mind map sync turns them
 * into operations, the undo history records them. Folding, selection and server state are not reported.
 */
export function subscribeMindMapChanges(listener: ChangeListener): () => void {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

function changed(change: MindMapChange): void {
  const structure = change.structure;
  const structureChanged =
    !!structure && STRUCTURE_KINDS.some((kind) => structure.ids[kind].length > 0);
  if (change.ids.length === 0 && !change.settingsPrevious && !structureChanged) return;
  for (const listener of changeListeners) listener(change);
}

/** Whether `ancestorId` is a proper ancestor of `id`. */
function hasAncestor(
  topics: Readonly<Record<string, MindMapTopic>>,
  id: string,
  ancestorId: string,
): boolean {
  const seen = new Set<string>();
  for (let current = topics[id]?.parentId ?? null; current !== null;) {
    if (current === ancestorId) return true;
    if (seen.has(current)) return false;
    seen.add(current);
    current = topics[current]?.parentId ?? null;
  }
  return false;
}

/** Whether a topic is drawn folded: folded by the user and not unfolded by the search. */
export function isFolded(
  state: Pick<MindMapState, 'collapsed' | 'searchRevealed'>,
  id: string,
): boolean {
  return state.collapsed.has(id) && !state.searchRevealed.has(id);
}

/** Ancestors of `id` among `topics` (topics missing there are looked up in `previous`), nearest first. */
function ancestorsOf(
  topics: Readonly<Record<string, MindMapTopic>>,
  id: string,
  previous: Readonly<Record<string, MindMapTopic>> = {},
): string[] {
  const parentOf = (topicId: string) => (topics[topicId] ?? previous[topicId])?.parentId ?? null;
  const result: string[] = [];
  const seen = new Set<string>([id]);
  for (let current = parentOf(id); current !== null && !seen.has(current);) {
    seen.add(current);
    result.push(current);
    current = parentOf(current);
  }
  return result;
}

type Draft = Pick<
  MindMapState,
  | 'focusId'
  | 'topics'
  | 'selection'
  | 'primary'
  | 'structureSelection'
  | 'editing'
  | 'session'
  | 'relationships'
  | 'boundaries'
>;

const structureOfState = (state: MindMapStructure): MindMapStructure => ({
  relationships: state.relationships,
  boundaries: state.boundaries,
  summaries: state.summaries,
});

function mergeTouched(into: StructureIdSets, from: StructureIdSets): void {
  for (const kind of STRUCTURE_KINDS) for (const id of from[kind]) into[kind].add(id);
}

/** Upserts live server states of structure objects and drops soft-deleted ones. */
function putStructure(state: MindMapStructure, update: StructureUpdate | undefined): void {
  for (const kind of STRUCTURE_KINDS) {
    const records = recordsOf(state, kind);
    for (const item of listOf(update, kind)) {
      if (item.deletedAt === null) records[item.id] = item;
      else delete records[item.id];
    }
  }
}

const changedIds = (kind: StructureKind, id: string): StructureIds =>
  perKind((k) => (k === kind ? [id] : []));

/** Selected (and edited) topics inside folded branches hand the selection over to the folded topic. */
function selectFoldedInstead(state: Draft, folded: (id: string) => boolean): void {
  const replacement = new Map<string, string>();
  for (const id of state.selection) {
    // The outermost folded ancestor is the one still drawn.
    const hiddenBy = ancestorsOf(state.topics, id).filter(folded).at(-1);
    if (hiddenBy) replacement.set(id, hiddenBy);
  }
  if (replacement.size === 0) return;
  state.selection = [...new Set(state.selection.map((id) => replacement.get(id) ?? id))];
  if (state.primary !== null) state.primary = replacement.get(state.primary) ?? state.primary;
  if (state.editing && replacement.has(state.editing.id)) state.editing = null;
}

/** Whether `id` is shown in the focus: the focus topic or one of its descendants (any topic without a focus). */
function inFocus(state: Pick<Draft, 'focusId' | 'topics'>, id: string): boolean {
  const { focusId } = state;
  return focusId === null || id === focusId || hasAncestor(state.topics, id, focusId);
}

/**
 * Keeps selection and editing on existing topics (inside the focus) and the structure selection on an existing
 * object; an emptied selection falls back to the root, or the focus topic (unless a relationship or boundary is
 * selected). A deleted focus topic ends the focus.
 */
function repairSelection(state: Draft): void {
  if (state.focusId !== null && !state.topics[state.focusId]) state.focusId = null;
  const picked = state.structureSelection;
  if (picked && !state[picked.kind][picked.id]) state.structureSelection = null;
  const selection = state.selection.filter((id) => state.topics[id] && inFocus(state, id));
  const root = state.focusId ?? state.session?.boardId;
  const keepEmpty = !root || !state.topics[root] || state.structureSelection !== null;
  state.selection = selection.length > 0 || keepEmpty ? selection : [root];
  if (state.primary === null || !state.selection.includes(state.primary)) {
    state.primary = state.selection.at(-1) ?? null;
  }
  if (state.editing && !(state.topics[state.editing.id] && inFocus(state, state.editing.id)))
    state.editing = null;
}

/**
 * Whether restoring `states` and `structure` touches the focus (without one: true): a topic inside it before or after,
 * a relationship with an end inside it, a boundary or summary of a parent inside it.
 */
function restoresInsideFocus(
  focusId: string | null,
  previous: Readonly<Record<string, MindMapTopic>>,
  structurePrevious: MindMapStructure,
  states: ReadonlyMap<string, MindMapTopic | null>,
  structure: StructureStates | undefined,
): boolean {
  if (focusId === null) return true;
  const after: Record<string, MindMapTopic> = { ...previous };
  for (const [id, topic] of states) if (topic) after[id] = topic;
  const inside = (id: string) =>
    inFocus({ focusId, topics: after }, id) || inFocus({ focusId, topics: previous }, id);
  for (const [id, topic] of states) if ((topic ?? previous[id]) && inside(id)) return true;
  for (const kind of STRUCTURE_KINDS) {
    for (const [id, object] of statesOf(structure, kind)) {
      const current = object ?? recordsOf(structurePrevious, kind)[id];
      if (!current) continue;
      if ('fromTopicId' in current && (inside(current.fromTopicId) || inside(current.toTopicId)))
        return true;
      if ('parentTopicId' in current && inside(current.parentTopicId)) return true;
    }
  }
  return false;
}

/**
 * Content of a pasted topic as stored (fresh copies). Its markers and style are taken as valid: the clipboard fits
 * pasted content into the contract before the edit is applied (`mindmap-clipboard.ts`).
 */
function contentOf(content: TopicContent): Required<TopicContentChanges> {
  return {
    note: content.note,
    markers: [...content.markers] as MarkerId[],
    labels: [...content.labels],
    hyperlink: content.hyperlink,
    image: content.image && { assetId: content.image.assetId, width: content.image.width },
    style: { ...content.style },
  };
}

/**
 * Local mind map model (spec "Saving model in the editor"): loaded from the snapshot; local changes apply instantly and
 * are reported to the mind map sync, which persists them as operation batches (versions are assigned by the server).
 */
/**
 * The title cut to the length limit (UTF-16 code units, as the API counts) without splitting a surrogate pair: a
 * character straddling the limit is dropped whole.
 */
function truncateTitle(title: string): string {
  if (title.length <= TOPIC_TITLE_MAX_LENGTH) return title;
  const last = title.charCodeAt(TOPIC_TITLE_MAX_LENGTH - 1);
  const splitsPair = last >= 0xd800 && last <= 0xdbff;
  return title.slice(0, splitsPair ? TOPIC_TITLE_MAX_LENGTH - 1 : TOPIC_TITLE_MAX_LENGTH);
}

export const useMindMapStore = create<MindMapState>()(
  immer((set, get) => {
    const selectionOf = (): MindMapSelection => ({
      selection: get().selection,
      primary: get().primary,
    });

    return {
      session: null,
      topics: {},
      relationships: {},
      boundaries: {},
      summaries: {},
      settings: null,
      selection: [],
      primary: null,
      structureSelection: null,
      editing: null,
      collapsed: new Set<string>(),
      searchRevealed: new Set<string>(),
      view: 'map',
      focusId: null,
      zen: false,

      start: (session, snapshot, collapsed) =>
        set((state) => {
          state.session = session;
          state.topics = Object.fromEntries(snapshot.topics.map((t) => [t.id, t]));
          Object.assign(state, structureOf(snapshot));
          state.settings = snapshot.settings;
          state.selection = state.topics[session.boardId] ? [session.boardId] : [];
          state.primary = state.selection[0] ?? null;
          state.structureSelection = null;
          state.editing = null;
          state.collapsed = new Set(collapsed);
          state.searchRevealed = new Set();
          state.view = 'map';
          state.focusId = null;
          state.zen = false;
        }),

      applyEdit: (edit) => {
        const previous = get().topics;
        const structurePrevious = structureOfState(get());
        const selectionPrevious = selectionOf();
        const touched: string[] = [];
        const touchedStructure = idSets();
        set((state) => {
          const now = new Date().toISOString();
          const userId = state.session?.userId ?? '';
          const boardId = state.session?.boardId ?? '';
          // Parents whose children change: their ranges are normalised (as the server does).
          const affected = new Set<string>();
          for (const add of edit.add ?? []) {
            state.topics[add.id] = {
              id: add.id,
              boardId,
              parentId: add.parentId,
              orderKey: add.orderKey,
              side: add.side,
              title: add.title,
              ...emptyTopicContent(),
              ...(add.content && contentOf(add.content)),
              summaryId: add.summaryId ?? null,
              floatingPosition: add.floatingPosition ? { ...add.floatingPosition } : null,
              version: 1,
              createdBy: userId,
              updatedBy: userId,
              createdAt: now,
              updatedAt: now,
              deletedAt: null,
            };
            if (add.parentId !== null) affected.add(add.parentId);
            touched.push(add.id);
          }
          for (const move of edit.move ?? []) {
            const topic = state.topics[move.id];
            if (!topic) continue;
            if (topic.parentId !== null) affected.add(topic.parentId);
            topic.parentId = move.parentId;
            topic.orderKey = move.orderKey;
            topic.side = move.side;
            if (move.parentId !== null) topic.floatingPosition = null;
            else if (move.floatingPosition !== undefined)
              topic.floatingPosition = move.floatingPosition && { ...move.floatingPosition };
            if (move.parentId !== null) affected.add(move.parentId);
            topic.updatedAt = now;
            topic.updatedBy = userId;
            touched.push(move.id);
          }
          // Topics moved out of a removed topic (remove keeping children) survive: `move` is applied first.
          for (const id of withDescendants(state.topics, edit.remove ?? [])) {
            const parentId = state.topics[id]!.parentId;
            if (parentId !== null) affected.add(parentId);
            affected.add(id);
            delete state.topics[id];
            touched.push(id);
          }
          for (const add of edit.relationships?.add ?? []) {
            const [start, end] = add.controls;
            state.relationships[add.id] = {
              id: add.id,
              boardId,
              fromTopicId: add.fromTopicId,
              toTopicId: add.toTopicId,
              label: add.label ?? '',
              controls: [{ ...start }, { ...end }],
              startArrow: add.startArrow ?? 'NONE',
              endArrow: add.endArrow ?? 'ARROW',
              version: 1,
              createdAt: now,
              updatedAt: now,
              deletedAt: null,
            };
            touchedStructure.relationships.add(add.id);
          }
          for (const id of edit.relationships?.remove ?? []) {
            if (!state.relationships[id]) continue;
            delete state.relationships[id];
            touchedStructure.relationships.add(id);
          }
          for (const range of edit.ranges?.add ?? []) {
            const common = {
              id: range.id,
              boardId,
              parentTopicId: range.parentTopicId,
              memberIds: [...range.memberIds],
              version: 1,
              createdAt: now,
              updatedAt: now,
              deletedAt: null,
            };
            if (range.kind === 'BOUNDARY') {
              state.boundaries[range.id] = { ...common, title: range.title ?? '' };
              touchedStructure.boundaries.add(range.id);
            } else {
              // A summary without its summary topic is a bug in the edit, never a valid state.
              if (!range.topicId) throw new Error(`Summary ${range.id} has no summary topic`);
              state.summaries[range.id] = { ...common, topicId: range.topicId };
              touchedStructure.summaries.add(range.id);
            }
            affected.add(range.parentTopicId);
          }
          const removedSummaryTopics: string[] = [];
          for (const id of edit.ranges?.remove ?? []) {
            if (state.boundaries[id]) {
              delete state.boundaries[id];
              touchedStructure.boundaries.add(id);
            }
            const summary = state.summaries[id];
            if (summary) {
              removedSummaryTopics.push(summary.topicId);
              delete state.summaries[id];
              touchedStructure.summaries.add(id);
            }
          }
          const settled = settleStructure(state, affected, {
            removedSummaryTopics,
            before: previous,
            now,
          });
          touched.push(...settled.removedTopics);
          mergeTouched(touchedStructure, settled.touched);
          if (state.topics[edit.select]) {
            state.selection = [edit.select];
            state.primary = edit.select;
            state.structureSelection = null;
          }
          state.editing = edit.edit && state.topics[edit.select] ? { id: edit.select } : null;
          repairSelection(state);
        });
        changed({
          ids: [...new Set(touched)],
          previous,
          selectionPrevious,
          structure: { ids: idsOfSets(touchedStructure), previous: structurePrevious },
        });
      },

      updateRelationship: (id, changes) => {
        const current = get().relationships[id];
        if (!current) return;
        const fields = (Object.keys(changes) as (keyof RelationshipChanges)[]).filter(
          (field) => changes[field] !== undefined && !sameValue(current[field], changes[field]),
        );
        if (fields.length === 0) return;
        const structurePrevious = structureOfState(get());
        const selectionPrevious = selectionOf();
        set((state) => {
          const relationship = state.relationships[id]!;
          Object.assign(relationship, Object.fromEntries(fields.map((f) => [f, changes[f]])));
          relationship.updatedAt = new Date().toISOString();
        });
        changed({
          ids: [],
          previous: get().topics,
          selectionPrevious,
          structure: {
            ids: changedIds('relationships', id),
            previous: structurePrevious,
          },
        });
      },

      renameBoundary: (id, title) => {
        const current = get().boundaries[id];
        const next = title.slice(0, BOUNDARY_TITLE_MAX_LENGTH);
        if (!current || current.title === next) return;
        const structurePrevious = structureOfState(get());
        const selectionPrevious = selectionOf();
        set((state) => {
          const boundary = state.boundaries[id]!;
          boundary.title = next;
          boundary.updatedAt = new Date().toISOString();
        });
        changed({
          ids: [],
          previous: get().topics,
          selectionPrevious,
          structure: {
            ids: changedIds('boundaries', id),
            previous: structurePrevious,
          },
        });
      },

      rename: (id, title) => {
        const previous = get().topics;
        const current = previous[id];
        const next = truncateTitle(title);
        if (!current || current.title === next) return;
        const selectionPrevious = selectionOf();
        set((state) => {
          const topic = state.topics[id]!;
          topic.title = next;
          topic.updatedAt = new Date().toISOString();
          if (state.session) topic.updatedBy = state.session.userId;
        });
        changed({ ids: [id], previous, selectionPrevious });
      },

      select: (ids, primary) =>
        set((state) => {
          const known = [...new Set(ids)].filter((id) => state.topics[id]);
          state.selection = known.filter((id) => inFocus(state, id));
          // Topics outside the focus are not on screen: the focus topic stands in for them.
          if (state.selection.length === 0 && known.length > 0 && state.focusId !== null)
            state.selection = [state.focusId];
          state.primary = primary !== null && state.selection.includes(primary) ? primary : null;
          if (state.primary === null) state.primary = state.selection.at(-1) ?? null;
          state.structureSelection = null;
        }),

      selectStructure: (selection) =>
        set((state) => {
          if (selection === null) {
            state.structureSelection = null;
            return;
          }
          if (!state[selection.kind][selection.id]) return;
          state.structureSelection = { ...selection };
          state.selection = [];
          state.primary = null;
          state.editing = null;
        }),

      startEditing: (id, initialText) =>
        set((state) => {
          if (!state.topics[id]) return;
          state.selection = [id];
          state.primary = id;
          state.structureSelection = null;
          state.editing = initialText === undefined ? { id } : { id, initialText };
        }),

      stopEditing: () =>
        set((state) => {
          state.editing = null;
        }),

      toggleCollapsed: (id) =>
        set((state) => {
          if (isFolded(state, id)) {
            state.collapsed.delete(id);
            return;
          }
          // Folding a branch the search unfolded only ends that unfold (the user's fold is still there).
          if (state.searchRevealed.has(id)) state.searchRevealed.delete(id);
          else state.collapsed.add(id);
          // Selected topics that disappear in the fold hand the selection to the folded topic.
          const hidden = state.selection.filter((s) => hasAncestor(state.topics, s, id));
          if (hidden.length === 0) return;
          state.selection = [
            ...new Set([...state.selection.filter((s) => !hidden.includes(s)), id]),
          ];
          if (state.primary !== null && hidden.includes(state.primary)) state.primary = id;
          if (state.editing && hidden.includes(state.editing.id)) state.editing = null;
        }),

      expandAll: () =>
        set((state) => {
          state.collapsed.clear();
          state.searchRevealed.clear();
        }),

      revealForSearch: (id) => {
        const folded = ancestorsOf(get().topics, id).filter((a) => isFolded(get(), a));
        if (folded.length === 0) return;
        set((state) => {
          for (const ancestor of folded) state.searchRevealed.add(ancestor);
        });
      },

      endSearchReveal: () => {
        if (get().searchRevealed.size === 0) return;
        set((state) => {
          state.searchRevealed = new Set();
          selectFoldedInstead(state, (id) => state.collapsed.has(id));
        });
      },

      keepSearchReveal: (ids, previous = {}) => {
        const { topics, searchRevealed } = get();
        if (searchRevealed.size === 0) return;
        const kept = new Set<string>();
        for (const id of ids) {
          for (const ancestor of ancestorsOf(topics, id, previous)) {
            if (searchRevealed.has(ancestor)) kept.add(ancestor);
          }
        }
        if (kept.size === 0) return;
        set((state) => {
          for (const id of kept) {
            state.searchRevealed.delete(id);
            state.collapsed.delete(id);
          }
        });
      },

      updateTopics: (ids, changes) => {
        const previous = get().topics;
        const updates = new Map<string, TopicContentChanges>();
        for (const id of new Set(ids)) {
          const topic = previous[id];
          if (!topic) continue;
          const next = typeof changes === 'function' ? changes(topic) : changes;
          const differs = (Object.keys(next) as (keyof TopicContentChanges)[]).some(
            (field) => !sameValue(topic[field], next[field]),
          );
          if (differs) updates.set(id, next);
        }
        if (updates.size === 0) return;
        const selectionPrevious = selectionOf();
        set((state) => {
          const now = new Date().toISOString();
          for (const [id, next] of updates) {
            const topic = state.topics[id]!;
            Object.assign(topic, next);
            topic.updatedAt = now;
            if (state.session) topic.updatedBy = state.session.userId;
          }
        });
        changed({ ids: [...updates.keys()], previous, selectionPrevious });
      },

      updateSettings: (changes) => {
        const settingsPrevious = get().settings;
        if (!settingsPrevious) return;
        const fields = (Object.keys(changes) as (keyof MapSettingsChanges)[]).filter(
          (field) => changes[field] !== undefined && changes[field] !== settingsPrevious[field],
        );
        if (fields.length === 0) return;
        const selectionPrevious = selectionOf();
        set((state) => {
          Object.assign(state.settings!, Object.fromEntries(fields.map((f) => [f, changes[f]])));
        });
        changed({ ids: [], previous: get().topics, settingsPrevious, selectionPrevious });
      },

      setLayout: (layout) => get().updateSettings({ layout }),

      setView: (view) =>
        set((state) => {
          state.view = view;
        }),

      enterFocus: (id) => {
        const { focusId, session, topics } = get();
        if (id === session?.boardId || !topics[id]) {
          get().exitFocus();
          return;
        }
        if (id === focusId) return;
        set((state) => {
          state.focusId = id;
          // A selected relationship or boundary may be outside the focus.
          state.structureSelection = null;
          repairSelection(state);
        });
      },

      exitFocus: () => {
        if (get().focusId === null) return;
        set((state) => {
          state.focusId = null;
          // The focus topic was drawn unfolded: a selection below it may now be folded away.
          selectFoldedInstead(state, (id) => isFolded(state, id));
        });
      },

      setZen: (zen) =>
        set((state) => {
          state.zen = zen;
        }),

      applyAuthoritative: (topics, settings, structure) =>
        set((state) => {
          for (const topic of topics) {
            if (topic.deletedAt === null) state.topics[topic.id] = topic;
            else delete state.topics[topic.id];
          }
          putStructure(state, structure);
          if (settings) state.settings = settings;
          repairSelection(state);
        }),

      acknowledge: (topics, settings, structure) =>
        set((state) => {
          for (const kind of STRUCTURE_KINDS) {
            const records = recordsOf(state, kind);
            for (const committed of listOf(structure, kind)) {
              const object = records[committed.id];
              if (!object || committed.deletedAt !== null) continue;
              object.version = committed.version;
              object.createdAt = committed.createdAt;
              object.updatedAt = committed.updatedAt;
            }
          }
          for (const committed of topics) {
            const topic = state.topics[committed.id];
            if (!topic || committed.deletedAt !== null) continue;
            topic.version = committed.version;
            topic.createdBy = committed.createdBy;
            topic.updatedBy = committed.updatedBy;
            topic.createdAt = committed.createdAt;
            topic.updatedAt = committed.updatedAt;
          }
          if (settings && state.settings) state.settings.version = settings.version;
        }),

      restoreStates: (states, options = {}) => {
        const previous = get().topics;
        const structurePrevious = structureOfState(get());
        const settingsPrevious = get().settings;
        const selectionPrevious = selectionOf();
        const ids = new Set(states.keys());
        const touchedStructure = idSets();
        const leaveFocus =
          options.leaveFocusOutside === true &&
          !options.settings &&
          !restoresInsideFocus(
            get().focusId,
            previous,
            structurePrevious,
            states,
            options.structure,
          );
        set((state) => {
          if (leaveFocus) state.focusId = null;
          const absent: string[] = [];
          for (const [id, topic] of states) {
            if (topic) state.topics[id] = topic;
            else absent.push(id);
          }
          // Descendants (e.g. added by someone else under an added topic being undone) would be orphans.
          for (const id of withDescendants(state.topics, absent)) {
            delete state.topics[id];
            ids.add(id);
          }
          for (const kind of STRUCTURE_KINDS) {
            const records = recordsOf(state, kind);
            for (const [id, object] of statesOf(options.structure, kind)) {
              if (object) records[id] = object;
              else delete records[id];
              touchedStructure[kind].add(id);
            }
          }
          // Objects whose topics are gone (deleted by someone else meanwhile) are left out.
          const settled = settleStructure(state, []);
          for (const id of settled.removedTopics) ids.add(id);
          mergeTouched(touchedStructure, settled.touched);
          if (options.settings) state.settings = options.settings;
          if (options.selection) {
            state.selection = [...options.selection.selection];
            state.primary = options.selection.primary;
            state.structureSelection = null;
          }
          state.editing = null;
          // A focus topic drawn unfolded: the restored selection may be folded away now.
          if (leaveFocus) selectFoldedInstead(state, (id) => isFolded(state, id));
          repairSelection(state);
        });
        changed({
          ids: [...ids],
          previous,
          ...(options.settings && settingsPrevious ? { settingsPrevious } : {}),
          selectionPrevious,
          structure: { ids: idsOfSets(touchedStructure), previous: structurePrevious },
        });
      },

      reset: () =>
        set((state) => {
          state.session = null;
          state.topics = {};
          state.relationships = {};
          state.boundaries = {};
          state.summaries = {};
          state.settings = null;
          state.selection = [];
          state.primary = null;
          state.structureSelection = null;
          state.editing = null;
          state.collapsed = new Set();
          state.searchRevealed = new Set();
          state.view = 'map';
          state.focusId = null;
          state.zen = false;
        }),
    };
  }),
);
