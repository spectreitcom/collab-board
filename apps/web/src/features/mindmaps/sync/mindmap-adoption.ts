import type { MindMapOperation, MindMapSettings, MindMapTopic } from '@board/contracts';

import type { QueueEntry } from './offline-queue';

export function adoptionMessage(count: number): string {
  return count === 1
    ? '1 unsaved change from your last session is being saved'
    : `${count} unsaved changes from your last session are being saved`;
}

export const topicIdsOf = (operations: readonly MindMapOperation[]): string[] => [
  ...new Set(operations.flatMap((op) => (op.type === 'UPDATE_MAP' ? [] : [op.topicId]))),
];

export interface MindMapAdoptionDeps {
  confirmed(id: string): MindMapTopic | undefined;
  confirmedSettings(): MindMapSettings;
  /** Puts unsaved states into the editor as a local change (the sync then sends them). */
  restoreLocal(
    states: ReadonlyMap<string, MindMapTopic | null>,
    settings: MindMapSettings | undefined,
  ): void;
  /** Writes this tab's queue (it takes over the adopted states) before the adopted entry is removed. */
  persist(): Promise<void>;
  remove(entry: QueueEntry): Promise<void>;
}

/**
 * Queues of earlier sessions taken over by a sync (spec "Unsaved edits survive offline and tab close"): each entry's
 * in-flight batch is sent first (by the sync), then its unsaved states are put back into the editor and the entry
 * is removed. Adopted states keep the version the user edited as expected version, so changes others made since are
 * reported as conflicts instead of being overwritten.
 */
export class MindMapAdoption {
  private readonly waiting: QueueEntry[] = [];
  /** Entries taken by the sync whose batches are not done yet. */
  private readonly open = new Set<QueueEntry>();
  private readonly editedVersions = new Map<string, number>();
  private editedSettings: number | null = null;
  notice: string | null = null;

  constructor(private readonly deps: MindMapAdoptionDeps) {}

  /** Whether adopted work is still waiting or being sent. */
  get active(): boolean {
    return this.waiting.length > 0 || this.open.size > 0;
  }

  add(entries: readonly QueueEntry[]): void {
    let count = 0;
    for (const entry of entries) {
      this.waiting.push(entry);
      count +=
        (entry.inFlight?.operations.length ?? 0) +
        Object.keys(entry.dirty).length +
        (entry.settings ? 1 : 0);
    }
    if (count > 0) this.notice = adoptionMessage(count);
  }

  /** The next entry to send; the sync calls `finish` (or `discardAll`) once its batches are done. */
  next(): QueueEntry | undefined {
    const entry = this.waiting.shift();
    if (entry) this.open.add(entry);
    return entry;
  }

  isOpen(entry: QueueEntry): boolean {
    return this.open.has(entry);
  }

  /** Expected version of a topic: the edited one for adopted states that others changed since. */
  expectedVersion(id: string, confirmed: number): number {
    return this.editedVersions.get(id) ?? confirmed;
  }

  expectedSettingsVersion(confirmed: number): number {
    return this.editedSettings ?? confirmed;
  }

  forget(id: string): void {
    this.editedVersions.delete(id);
  }

  forgetSettings(): void {
    this.editedSettings = null;
  }

  /** Puts the unsaved states of an entry into the editor, then drops the entry (now part of this tab's queue). */
  async finish(entry: QueueEntry, frozen: boolean): Promise<void> {
    if (!this.open.delete(entry)) return;
    const sent = new Set(entry.inFlight ? topicIdsOf(entry.inFlight.operations) : []);
    const states = new Map<string, MindMapTopic | null>();
    for (const [id, topic] of Object.entries(entry.dirty)) {
      states.set(id, topic);
      const confirmed = this.deps.confirmed(id);
      if (topic && confirmed && !sent.has(id) && confirmed.version > topic.version)
        this.editedVersions.set(id, topic.version);
    }
    if (entry.settings && entry.settings.version < this.deps.confirmedSettings().version)
      this.editedSettings = entry.settings.version;
    if (!frozen && (states.size > 0 || entry.settings))
      this.deps.restoreLocal(states, entry.settings);
    await this.deps.persist();
    await this.deps.remove(entry);
  }

  /** Drops every adopted entry without saving it (access lost). */
  async discardAll(): Promise<void> {
    const entries = [...this.open, ...this.waiting.splice(0)];
    this.open.clear();
    for (const entry of entries) await this.deps.remove(entry);
  }

  /** Clears the notice once nothing adopted is left. */
  settle(): void {
    if (!this.active) this.notice = null;
  }
}
