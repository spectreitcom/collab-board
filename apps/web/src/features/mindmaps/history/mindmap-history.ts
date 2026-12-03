import type { MindMapSettings, MindMapTopic } from '@board/contracts';

import { type MindMapSelection, useMindMapStore } from '../stores/mindmap-store';
import {
  type AnyStructureObject,
  emptyStates,
  type MindMapStructure,
  sameStructureObject,
  STRUCTURE_KINDS,
  type StructureIds,
  type StructureKind,
  type StructureStates,
  setState,
} from '../model/structure';
import {
  contentChanges,
  type MAP_SETTING_FIELDS,
  sameValue,
  settingsChanges,
} from '../model/topic-content';

/*
 * User-specific undo and redo for mind maps (spec "Undo/redo per user, as inverse operations"), the same model as the
 * canvas `UndoHistory`: each step stores the topic states before and after one of this user's changes. Undoing applies
 * the previous states as a new local change, which the sync sends as ordinary operations with the expected versions.
 * Every reported change is its own step — a structure edit (with the selection it made), one rename per edit session
 * (the store reports a rename once, on commit), a content change of the selected topics, a settings change. Folding is view state and never recorded.
 * Relationships, boundaries and summaries changed with a step (also by the store's cascades, e.g. the relationships
 * of a deleted topic) are part of it: undoing a topic delete restores the topic and its relationships together.
 */

/** Undo entries kept per editor session. */
export const HISTORY_LIMIT = 100;

interface TopicChange {
  before: MindMapTopic | null;
  after: MindMapTopic | null;
}

interface StructureChange {
  kind: StructureKind;
  id: string;
  before: AnyStructureObject | null;
  after: AnyStructureObject | null;
}

interface HistoryEntry {
  topics: Map<string, TopicChange>;
  /** By `kind:id`. */
  structure: Map<string, StructureChange>;
  settings: { before: MindMapSettings; after: MindMapSettings } | null;
  selection: { before: MindMapSelection; after: MindMapSelection };
}

export type HistoryResult = 'applied' | 'empty' | 'blocked';

/** Same document content (position and content fields); server metadata (version, authors, timestamps) is ignored. */
function sameTopic(a: MindMapTopic | null, b: MindMapTopic | null): boolean {
  if (!a || !b) return a === b;
  return (
    a.id === b.id &&
    a.parentId === b.parentId &&
    a.orderKey === b.orderKey &&
    a.side === b.side &&
    (a.summaryId ?? null) === (b.summaryId ?? null) &&
    sameValue(a.floatingPosition, b.floatingPosition) &&
    Object.keys(contentChanges(a, b)).length === 0
  );
}

const sameSettings = (a: MindMapSettings | null, b: MindMapSettings | null) =>
  !a || !b ? a === b : Object.keys(settingsChanges(a, b)).length === 0;

/** The user-edited fields of `settings` (layout and appearance). */
function editedSettings(
  settings: MindMapSettings,
): Pick<MindMapSettings, (typeof MAP_SETTING_FIELDS)[number]> {
  const {
    layout,
    theme,
    branchColoring,
    lineStyle,
    spacing,
    lineWidth,
    taperedBranches,
    fontFamily,
    backgroundPattern,
  } = settings;
  return {
    layout,
    theme,
    branchColoring,
    lineStyle,
    spacing,
    lineWidth,
    taperedBranches,
    fontFamily,
    backgroundPattern,
  };
}

export interface MindMapHistoryTarget {
  topics(): Readonly<Record<string, MindMapTopic>>;
  structure(): MindMapStructure;
  settings(): MindMapSettings | null;
  selection(): MindMapSelection;
  restore(
    states: ReadonlyMap<string, MindMapTopic | null>,
    options: {
      settings?: MindMapSettings;
      selection: MindMapSelection;
      structure: StructureStates;
    },
  ): void;
}

/** The history target backed by `useMindMapStore`. */
export function storeHistoryTarget(): MindMapHistoryTarget {
  const store = () => useMindMapStore.getState();
  return {
    topics: () => store().topics,
    structure: () => store(),
    settings: () => store().settings,
    selection: () => ({ selection: store().selection, primary: store().primary }),
    restore: (states, options) =>
      store().restoreStates(states, { ...options, leaveFocusOutside: true }),
  };
}

export class MindMapHistory {
  private readonly undoStack: HistoryEntry[] = [];
  private readonly redoStack: HistoryEntry[] = [];
  private applying = false;

  constructor(private readonly target: MindMapHistoryTarget) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /**
   * Records a local change (topics and structure objects changed, with their states before). Changes made by
   * undo/redo are skipped.
   */
  record(
    ids: readonly string[],
    previous: Readonly<Record<string, MindMapTopic>>,
    extra: {
      settingsPrevious?: MindMapSettings;
      selectionPrevious?: MindMapSelection;
      structure?: { ids: StructureIds; previous: MindMapStructure };
    } = {},
  ): void {
    if (this.applying) return;
    const current = this.target.topics();
    const topics = new Map<string, TopicChange>();
    for (const id of ids) {
      const before = previous[id] ?? null;
      const after = current[id] ?? null;
      if (!sameTopic(before, after)) topics.set(id, { before, after });
    }
    const structure = new Map<string, StructureChange>();
    if (extra.structure) {
      const now = this.target.structure();
      for (const kind of STRUCTURE_KINDS) {
        for (const id of extra.structure.ids[kind]) {
          const before = extra.structure.previous[kind][id] ?? null;
          const after = now[kind][id] ?? null;
          if (!sameStructureObject(kind, before, after))
            structure.set(`${kind}:${id}`, { kind, id, before, after });
        }
      }
    }
    const settingsAfter = this.target.settings();
    const settings =
      extra.settingsPrevious &&
      settingsAfter &&
      !sameSettings(extra.settingsPrevious, settingsAfter)
        ? { before: extra.settingsPrevious, after: settingsAfter }
        : null;
    if (topics.size === 0 && structure.size === 0 && !settings) return;

    const selectionAfter = this.target.selection();
    this.redoStack.length = 0;
    this.undoStack.push({
      topics,
      structure,
      settings,
      selection: { before: extra.selectionPrevious ?? selectionAfter, after: selectionAfter },
    });
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
  }

  undo(): HistoryResult {
    return this.step(this.undoStack, this.redoStack, 'before');
  }

  redo(): HistoryResult {
    return this.step(this.redoStack, this.undoStack, 'after');
  }

  clear(): void {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }

  private step(from: HistoryEntry[], to: HistoryEntry[], goal: 'before' | 'after'): HistoryResult {
    const entry = from.at(-1);
    if (!entry) return 'empty';
    const expected = goal === 'before' ? 'after' : 'before';
    const current = this.target.topics();
    // Unsafe when someone else changed (or deleted) a topic or the settings since: leave the step in place.
    for (const [id, change] of entry.topics) {
      if (!sameTopic(current[id] ?? null, change[expected])) return 'blocked';
    }
    const structureNow = this.target.structure();
    for (const change of entry.structure.values()) {
      const now = structureNow[change.kind][change.id] ?? null;
      if (!sameStructureObject(change.kind, now, change[expected])) return 'blocked';
    }
    if (entry.settings && !sameSettings(this.target.settings(), entry.settings[expected])) {
      return 'blocked';
    }
    from.pop();
    const states = new Map<string, MindMapTopic | null>();
    for (const [id, change] of entry.topics) states.set(id, change[goal]);
    const structure = emptyStates();
    for (const change of entry.structure.values())
      setState(structure, change.kind, change.id, change[goal]);
    // Only the edited settings go back; the version stays the one the store knows.
    const settingsNow = this.target.settings();
    const settings =
      entry.settings && settingsNow
        ? { ...settingsNow, ...editedSettings(entry.settings[goal]) }
        : undefined;
    this.applying = true;
    try {
      this.target.restore(states, {
        ...(settings ? { settings } : {}),
        selection: entry.selection[goal],
        structure,
      });
    } finally {
      this.applying = false;
    }
    to.push(entry);
    return 'applied';
  }
}
