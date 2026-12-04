import type { CanvasElement } from '@board/contracts';

/*
 * User-specific undo and redo (spec 15 "Undo and Redo"): the local stack stores the element states before and after
 * each of this user's changes. Undoing applies the previous states as a new local change, which the canvas sync sends
 * as ordinary operations with the expected versions (so the server rejects it if someone else changed the element in
 * the meantime). Other users' changes are never recorded and never undone.
 */

/** Undo entries kept per editor session. */
export const HISTORY_LIMIT = 100;
/**
 * Consecutive edits of the same existing elements within this window form one step (e.g. dragging an opacity
 * slider). Creations and deletions always start their own step.
 */
export const MERGE_WINDOW_MS = 1_000;

interface ElementChange {
  before: CanvasElement | null;
  after: CanvasElement | null;
}

export interface HistoryEntry {
  changes: Map<string, ElementChange>;
  at: number;
}

export type HistoryResult = 'applied' | 'empty' | 'blocked';

const METADATA = new Set([
  'version',
  'createdAt',
  'createdBy',
  'updatedAt',
  'updatedBy',
  'deletedAt',
]);

/**
 * Content of an element for comparisons: server metadata is ignored, and so is derived geometry — connectors follow
 * attached elements, groups their members (it changes without being a user change).
 */
function content(element: CanvasElement | null): string {
  if (!element) return 'null';
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(element)) {
    if (!METADATA.has(key)) fields[key] = value;
  }
  if (element.type === 'GROUP') {
    delete fields.x;
    delete fields.y;
    delete fields.width;
    delete fields.height;
  }
  if (element.type === 'CONNECTOR') {
    delete fields.x;
    delete fields.y;
    delete fields.width;
    delete fields.height;
    const { source, target } = element.properties;
    fields.properties = {
      ...element.properties,
      source: source.elementId ? { ...source, x: 0, y: 0 } : source,
      target: target.elementId ? { ...target, x: 0, y: 0 } : target,
    };
  }
  return JSON.stringify(fields);
}

export function sameContent(a: CanvasElement | null, b: CanvasElement | null): boolean {
  return content(a) === content(b);
}

export interface HistoryTarget {
  elements(): Readonly<Record<string, CanvasElement>>;
  restore(states: ReadonlyMap<string, CanvasElement | null>): void;
}

export class UndoHistory {
  private readonly undoStack: HistoryEntry[] = [];
  private readonly redoStack: HistoryEntry[] = [];
  private applying = false;

  constructor(
    private readonly target: HistoryTarget,
    private readonly now: () => number = Date.now,
  ) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** Records a local change (ids changed; their states before). Changes made by undo/redo themselves are skipped. */
  record(ids: readonly string[], previous: Readonly<Record<string, CanvasElement>>): void {
    if (this.applying) return;
    const current = this.target.elements();
    const changes = new Map<string, ElementChange>();
    for (const id of ids) {
      const before = previous[id] ?? null;
      const after = current[id] ?? null;
      if (!sameContent(before, after)) changes.set(id, { before, after });
    }
    if (changes.size === 0) return;
    this.redoStack.length = 0;

    const now = this.now();
    const last = this.undoStack.at(-1);
    const isEdit = (change: ElementChange) => change.before !== null && change.after !== null;
    if (
      last &&
      now - last.at <= MERGE_WINDOW_MS &&
      [...last.changes.values()].every(isEdit) &&
      [...changes.values()].every(isEdit) &&
      last.changes.size === changes.size &&
      [...changes.keys()].every((id) => last.changes.has(id))
    ) {
      for (const [id, change] of changes) last.changes.get(id)!.after = change.after;
      last.at = now;
      return;
    }
    this.undoStack.push({ changes, at: now });
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
  }

  /** Closes the newest step: the next change starts a new step instead of merging into it. */
  breakMerge(): void {
    const last = this.undoStack.at(-1);
    if (last) last.at = Number.NEGATIVE_INFINITY;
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
    const current = this.target.elements();
    // Unsafe when someone else changed (or deleted) an element since: leave the step in place.
    for (const [id, change] of entry.changes) {
      if (!sameContent(current[id] ?? null, change[expected])) return 'blocked';
    }
    from.pop();
    const states = new Map<string, CanvasElement | null>();
    for (const [id, change] of entry.changes) states.set(id, change[goal]);
    this.applying = true;
    try {
      this.target.restore(states);
    } finally {
      this.applying = false;
    }
    entry.at = 0; // never merge into a step that moved between the stacks
    to.push(entry);
    return 'applied';
  }
}
