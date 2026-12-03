import {
  type MindMapBoundary,
  MindMapBoundarySchema,
  type MindMapConflict,
  type MindMapRelationship,
  MindMapRelationshipSchema,
  type MindMapSettings,
  MindMapSettingsSchema,
  type MindMapSummary,
  MindMapSummarySchema,
  type MindMapTopic,
  MindMapTopicSchema,
} from '@board/contracts';

import { DomainException } from '../../../shared/domain';
import type {
  JournalTopic,
  MindMap,
  MindMapJournalResult,
  Relationship,
  Topic,
  TopicProps,
  TopicRange,
} from '../domain';

/** The lifecycle dates of a stored row or domain state as contract ISO strings. */
export function isoDates(props: { createdAt: Date; updatedAt: Date; deletedAt: Date | null }): {
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
} {
  return {
    createdAt: props.createdAt.toISOString(),
    updatedAt: props.updatedAt.toISOString(),
    deletedAt: props.deletedAt?.toISOString() ?? null,
  };
}

/** Maps a topic state to the journal / contract shape (ISO dates). */
export function toJournalTopic(props: TopicProps): JournalTopic {
  return { ...props, ...isoDates(props) };
}

export function toTopicView(topic: Topic): MindMapTopic {
  return MindMapTopicSchema.parse(toJournalTopic(topic.toSnapshot()));
}

export function toRelationshipView(relationship: Relationship): MindMapRelationship {
  const props = relationship.toSnapshot();
  return MindMapRelationshipSchema.parse({ ...props, ...isoDates(props) });
}

export function toBoundaryView(range: TopicRange): MindMapBoundary {
  const { kind: _kind, topicId: _topicId, ...props } = range.toSnapshot();
  return MindMapBoundarySchema.parse({ ...props, ...isoDates(props) });
}

export function toSummaryView(range: TopicRange): MindMapSummary {
  const { kind: _kind, title: _title, ...props } = range.toSnapshot();
  return MindMapSummarySchema.parse({ ...props, ...isoDates(props) });
}

/** Journal entries written before MM3 have no structure arrays. */
export function journalStructureToViews(result: MindMapJournalResult): {
  relationships: MindMapRelationship[];
  boundaries: MindMapBoundary[];
  summaries: MindMapSummary[];
} {
  return {
    relationships: (result.relationships ?? []).map((r) => MindMapRelationshipSchema.parse(r)),
    boundaries: (result.boundaries ?? []).map((b) => MindMapBoundarySchema.parse(b)),
    summaries: (result.summaries ?? []).map((s) => MindMapSummarySchema.parse(s)),
  };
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

/** Journal entries written before MM2/MM3 lack the content and structure fields; parsing fills the defaults. */
export function journalTopicsToViews(topics: JournalTopic[]): MindMapTopic[] {
  return topics.map((topic) => MindMapTopicSchema.parse(topic));
}

export function journalSettingsToView(
  settings: MindMapJournalResult['settings'],
): MindMapSettings | null {
  return settings ? MindMapSettingsSchema.parse(settings) : null;
}

/**
 * A batch was rejected because topics, relationships, boundaries, summaries or map settings changed since the client
 * saw them. Nothing from the batch was applied; `conflicts` carries the authoritative states (`current: null` when the
 * target does not exist).
 */
export class MindMapConflictException extends DomainException {
  readonly reason = 'MIND_MAP_VERSION_CONFLICT';
  readonly category = 'VERSION_CONFLICT' as const;
  override readonly extensions: { conflicts: MindMapConflict[] };

  constructor(conflicts: MindMapConflict[]) {
    super('Some items were changed by someone else; nothing was saved');
    this.extensions = { conflicts };
  }

  get conflicts(): MindMapConflict[] {
    return this.extensions.conflicts;
  }
}
