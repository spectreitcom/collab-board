import type { MindMapSettings, MindMapTopic } from '@board/contracts';

/** Server states to put into the editor. */
export interface EditorUpdate {
  topics: MindMapTopic[];
  settings: MindMapSettings | undefined;
}

/**
 * What the sync knows of the server: the last confirmed state of live topics and of the settings (the base of every
 * diff and its expected versions), the last state of deleted topics (so undo can restore them), and newer remote
 * states of topics with local changes in progress (applied once those settle).
 */
export class ConfirmedState {
  private readonly live = new Map<string, MindMapTopic>();
  private readonly tombstones = new Map<string, MindMapTopic>();
  private readonly stash = new Map<string, MindMapTopic>();
  private stashedSettings: MindMapSettings | null = null;
  settings: MindMapSettings;

  constructor(topics: readonly MindMapTopic[], settings: MindMapSettings) {
    for (const topic of topics) this.live.set(topic.id, topic);
    this.settings = settings;
  }

  get(id: string): MindMapTopic | undefined {
    return this.live.get(id);
  }

  tombstone(id: string): MindMapTopic | undefined {
    return this.tombstones.get(id);
  }

  /** The last known server state, live or deleted. */
  known(id: string): MindMapTopic | undefined {
    return this.live.get(id) ?? this.tombstones.get(id);
  }

  /** Takes a server state as confirmed (a soft-deleted one becomes a tombstone). */
  remember(topic: MindMapTopic): void {
    if (topic.deletedAt) {
      this.live.delete(topic.id);
      this.tombstones.set(topic.id, topic);
    } else {
      this.live.set(topic.id, topic);
      this.tombstones.delete(topic.id);
    }
  }

  /** The topic does not exist on the server. */
  forget(id: string): void {
    this.live.delete(id);
    this.stash.delete(id);
  }

  unstash(id: string): void {
    this.stash.delete(id);
  }

  /** Server settings that replace the local ones (drops a stashed older state). */
  takeSettings(settings: MindMapSettings): void {
    this.settings = settings;
    this.stashedSettings = null;
  }

  /**
   * Remote states (others' commits): newer states of `busy` topics are stashed, the rest is confirmed and returned
   * for the editor. Older states are ignored.
   */
  receive(
    changes: readonly { topics: readonly MindMapTopic[]; settings: MindMapSettings | null }[],
    busy: ReadonlySet<string>,
    settingsBusy: boolean,
  ): EditorUpdate {
    const update: EditorUpdate = { topics: [], settings: undefined };
    for (const change of changes) {
      for (const topic of change.topics) {
        const known = this.stash.get(topic.id) ?? this.known(topic.id);
        if (known && topic.version <= known.version) continue;
        if (busy.has(topic.id)) this.stash.set(topic.id, topic);
        else this.accept(topic, update);
      }
      const remote = change.settings;
      if (!remote || remote.version <= (this.stashedSettings ?? this.settings).version) continue;
      if (settingsBusy) {
        this.stashedSettings = remote;
      } else {
        this.settings = remote;
        update.settings = remote;
      }
    }
    return update;
  }

  /** Stashed states of topics (and settings) that are no longer busy. */
  release(busy: ReadonlySet<string>, settingsBusy: boolean): EditorUpdate {
    const update: EditorUpdate = { topics: [], settings: undefined };
    for (const [id, topic] of [...this.stash]) {
      if (busy.has(id)) continue;
      const confirmed = this.live.get(id);
      if (confirmed && topic.version <= confirmed.version) this.stash.delete(id);
      else this.accept(topic, update);
    }
    if (this.stashedSettings && !settingsBusy) {
      if (this.stashedSettings.version > this.settings.version) {
        this.settings = this.stashedSettings;
        update.settings = this.stashedSettings;
      }
      this.stashedSettings = null;
    }
    return update;
  }

  private accept(topic: MindMapTopic, update: EditorUpdate): void {
    this.stash.delete(topic.id);
    this.remember(topic);
    update.topics.push(topic);
  }
}
