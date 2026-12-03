import {
  type MindMapConflict,
  type MindMapSettings,
  MindMapSettingsSchema,
  type MindMapTopic,
  MindMapTopicSchema,
} from '@board/contracts';

import { DomainException } from '../../../shared/domain';
import type { JournalTopic, MindMap, MindMapJournalResult, Topic, TopicProps } from '../domain';

/** Maps a topic state to the journal / contract shape (ISO dates). */
export function toJournalTopic(props: TopicProps): JournalTopic {
  return {
    ...props,
    createdAt: props.createdAt.toISOString(),
    updatedAt: props.updatedAt.toISOString(),
    deletedAt: props.deletedAt?.toISOString() ?? null,
  };
}

export function toTopicView(topic: Topic): MindMapTopic {
  return MindMapTopicSchema.parse(toJournalTopic(topic.toSnapshot()));
}

export function toSettingsView(map: MindMap): MindMapSettings {
  return MindMapSettingsSchema.parse({
    layout: map.layout,
    theme: map.theme,
    branchColoring: map.branchColoring,
    lineStyle: map.lineStyle,
    spacing: map.spacing,
    lineWidth: map.lineWidth,
    taperedBranches: map.taperedBranches,
    fontFamily: map.fontFamily,
    backgroundPattern: map.backgroundPattern,
    version: map.version,
  });
}

/** Journal entries written before MM2 lack the content fields; parsing fills the defaults. */
export function journalTopicsToViews(topics: JournalTopic[]): MindMapTopic[] {
  return topics.map((topic) => MindMapTopicSchema.parse(topic));
}

export function journalSettingsToView(
  settings: MindMapJournalResult['settings'],
): MindMapSettings | null {
  return settings ? MindMapSettingsSchema.parse(settings) : null;
}

/**
 * A batch was rejected because topics or map settings changed since the client saw them. Nothing from the batch was
 * applied; `conflicts` carries the authoritative states (`current: null` when the topic does not exist).
 */
export class MindMapConflictException extends DomainException {
  readonly reason = 'MIND_MAP_VERSION_CONFLICT';
  readonly category = 'VERSION_CONFLICT' as const;
  override readonly extensions: { conflicts: MindMapConflict[] };

  constructor(conflicts: MindMapConflict[]) {
    super('Some topics were changed by someone else; nothing was saved');
    this.extensions = { conflicts };
  }

  get conflicts(): MindMapConflict[] {
    return this.extensions.conflicts;
  }
}
