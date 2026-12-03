import type {
  MindMapBoundary,
  MindMapRelationship,
  MindMapSettings,
  MindMapSummary,
  MindMapTopic,
} from '@board/contracts';

import {
  type AnyStructureObject,
  emptyLists,
  listOf,
  pushTo,
  STRUCTURE_KINDS,
  type StructureKind,
  type StructureLists,
  type StructureObject,
  type StructureUpdate,
} from '../model/structure';

/** Server states to put into the editor. */
export interface EditorUpdate {
  topics: MindMapTopic[];
  settings: MindMapSettings | undefined;
  structure?: StructureUpdate;
}

/** Ids per structure kind (busy: with local changes in progress). */
export type StructureSets = { [K in StructureKind]: ReadonlySet<string> };

interface Versioned {
  id: string;
  version: number;
  deletedAt: string | null;
}

/**
 * Confirmed server states of one kind of object: live ones, the last state of deleted ones (tombstones, so undo can
 * restore them), and newer remote states of objects with local changes in progress (stashed until those settle).
 */
export class ConfirmedRecords<T extends Versioned> {
  private readonly live = new Map<string, T>();
  private readonly tombstones = new Map<string, T>();
  private readonly stash = new Map<string, T>();

  constructor(items: readonly T[] = []) {
    for (const item of items) this.remember(item);
  }

  get(id: string): T | undefined {
    return this.live.get(id);
  }

  tombstone(id: string): T | undefined {
    return this.tombstones.get(id);
  }

  /** The last known server state, live or deleted. */
  known(id: string): T | undefined {
    return this.live.get(id) ?? this.tombstones.get(id);
  }

  /** Takes a server state as confirmed (a soft-deleted one becomes a tombstone). */
  remember(item: T): void {
    if (item.deletedAt) {
      this.live.delete(item.id);
      this.tombstones.set(item.id, item);
    } else {
      this.live.set(item.id, item);
      this.tombstones.delete(item.id);
    }
  }

  /** The object does not exist on the server. */
  forget(id: string): void {
    this.live.delete(id);
    this.stash.delete(id);
  }

  /** Ids of the confirmed live objects. */
  liveIds(): string[] {
    return [...this.live.keys()];
  }

  unstash(id: string): void {
    this.stash.delete(id);
  }

  /** Remote states: newer states of `busy` objects are stashed, the rest is confirmed and added to `out`. */
  receive(items: readonly T[], busy: ReadonlySet<string>, out: { push(item: T): void }): void {
    for (const item of items) {
      const known = this.stash.get(item.id) ?? this.known(item.id);
      if (known && item.version <= known.version) continue;
      if (busy.has(item.id)) this.stash.set(item.id, item);
      else this.accept(item, out);
    }
  }

  /** Stashed states of objects that are no longer busy, added to `out`. */
  release(busy: ReadonlySet<string>, out: { push(item: T): void }): void {
    for (const [id, item] of [...this.stash]) {
      if (busy.has(id)) continue;
      const confirmed = this.live.get(id);
      if (confirmed && item.version <= confirmed.version) this.stash.delete(id);
      else this.accept(item, out);
    }
  }

  private accept(item: T, out: { push(item: T): void }): void {
    this.stash.delete(item.id);
    this.remember(item);
    out.push(item);
  }
}

export type ConfirmedStructure = { [K in StructureKind]: ConfirmedRecords<StructureObject<K>> };

/** A remote change: resulting states of topics, structure objects and settings. */
export interface ConfirmedChange {
  topics: readonly MindMapTopic[];
  settings: MindMapSettings | null;
  relationships?: readonly MindMapRelationship[];
  boundaries?: readonly MindMapBoundary[];
  summaries?: readonly MindMapSummary[];
}

/**
 * What the sync knows of the server: confirmed states of topics and structure objects (the base of every diff and its
 * expected versions, `ConfirmedRecords`) and of the settings.
 */
export class ConfirmedState {
  private readonly topics: ConfirmedRecords<MindMapTopic>;
  readonly structure: ConfirmedStructure;
  private stashedSettings: MindMapSettings | null = null;
  settings: MindMapSettings;

  constructor(
    topics: readonly MindMapTopic[],
    settings: MindMapSettings,
    structure: {
      relationships?: readonly MindMapRelationship[];
      boundaries?: readonly MindMapBoundary[];
      summaries?: readonly MindMapSummary[];
    } = {},
  ) {
    this.topics = new ConfirmedRecords(topics);
    this.structure = {
      relationships: new ConfirmedRecords(structure.relationships),
      boundaries: new ConfirmedRecords(structure.boundaries),
      summaries: new ConfirmedRecords(structure.summaries),
    };
    this.settings = settings;
  }

  get(id: string): MindMapTopic | undefined {
    return this.topics.get(id);
  }

  tombstone(id: string): MindMapTopic | undefined {
    return this.topics.tombstone(id);
  }

  known(id: string): MindMapTopic | undefined {
    return this.topics.known(id);
  }

  remember(topic: MindMapTopic): void {
    this.topics.remember(topic);
  }

  forget(id: string): void {
    this.topics.forget(id);
  }

  unstash(id: string): void {
    this.topics.unstash(id);
  }

  /** Server settings that replace the local ones (drops a stashed older state). */
  takeSettings(settings: MindMapSettings): void {
    this.settings = settings;
    this.stashedSettings = null;
  }

  /**
   * Remote states (others' commits): newer states of busy objects are stashed, the rest is confirmed and returned for
   * the editor. Older states are ignored.
   */
  receive(
    changes: readonly ConfirmedChange[],
    busy: ReadonlySet<string>,
    settingsBusy: boolean,
    structureBusy: StructureSets,
  ): EditorUpdate {
    const update = emptyUpdate();
    for (const change of changes) {
      this.topics.receive(change.topics, busy, update.topics);
      for (const kind of STRUCTURE_KINDS) this.receiveKind(kind, change, structureBusy, update);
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

  /** Stashed states of objects (and settings) that are no longer busy. */
  release(
    busy: ReadonlySet<string>,
    settingsBusy: boolean,
    structureBusy: StructureSets,
  ): EditorUpdate {
    const update = emptyUpdate();
    this.topics.release(busy, update.topics);
    for (const kind of STRUCTURE_KINDS) {
      this.records(kind).release(structureBusy[kind], structureOut(update, kind));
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

  private receiveKind(
    kind: StructureKind,
    change: ConfirmedChange,
    busy: StructureSets,
    update: EditorUpdate & { structure: StructureLists },
  ): void {
    this.records(kind).receive(listOf(change, kind), busy[kind], structureOut(update, kind));
  }

  /** The confirmed records of `kind`, typed by the common object type. */
  records(kind: StructureKind): ConfirmedRecords<AnyStructureObject> {
    return this.structure[kind];
  }
}

function emptyUpdate(): EditorUpdate & { structure: StructureLists } {
  return { topics: [], settings: undefined, structure: emptyLists() };
}

/** A sink for objects of `kind` in an update made by `emptyUpdate`. */
function structureOut(
  update: EditorUpdate & { structure: StructureLists },
  kind: StructureKind,
): { push(item: AnyStructureObject): void } {
  return { push: (item) => pushTo(update.structure, kind, item) };
}

/** Whether an update holds anything for the editor. */
export function hasUpdate({ topics, settings, structure }: EditorUpdate): boolean {
  return (
    topics.length > 0 ||
    !!settings ||
    STRUCTURE_KINDS.some((kind) => (structure?.[kind]?.length ?? 0) > 0)
  );
}
