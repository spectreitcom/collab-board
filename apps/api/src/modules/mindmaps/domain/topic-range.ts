import { AggregateRoot } from '../../../shared/domain';
import { RangeVersionConflictException } from './mindmap.exceptions';

export type TopicRangeKind = 'BOUNDARY' | 'SUMMARY';

export interface TopicRangeProps {
  id: string;
  boardId: string;
  kind: TopicRangeKind;
  parentTopicId: string;
  /** Contiguous live ordinary children of the parent, in sibling order (kept as they were when the range emptied). */
  memberIds: string[];
  /** Summaries only: the summary topic. */
  topicId: string | null;
  /** Boundaries only (always `''` for summaries). */
  title: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export type NewTopicRangeInput = Omit<
  TopicRangeProps,
  'version' | 'createdAt' | 'updatedAt' | 'deletedAt'
> & { now: Date };

/**
 * A boundary or a summary: a contiguous run of sibling topics under `parentTopicId`. The application keeps
 * `memberIds` normalised (see `normalizeRange`); deletion is soft and every committed change increments `version`.
 */
export class TopicRange extends AggregateRoot<string> {
  private constructor(private props: TopicRangeProps) {
    super(props.id);
  }

  static create(input: NewTopicRangeInput): TopicRange {
    const { now, ...fields } = input;
    return new TopicRange({
      ...fields,
      memberIds: [...fields.memberIds],
      version: 1,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
  }

  static restore(props: TopicRangeProps): TopicRange {
    return new TopicRange({ ...props, memberIds: [...props.memberIds] });
  }

  get kind(): TopicRangeKind {
    return this.props.kind;
  }
  get parentTopicId(): string {
    return this.props.parentTopicId;
  }
  get memberIds(): readonly string[] {
    return this.props.memberIds;
  }
  get topicId(): string | null {
    return this.props.topicId;
  }
  get title(): string {
    return this.props.title;
  }
  get version(): number {
    return this.props.version;
  }
  get deletedAt(): Date | null {
    return this.props.deletedAt;
  }

  requireVersion(expected: number): void {
    if (expected !== this.props.version) throw new RangeVersionConflictException(this.id);
  }

  setMembers(memberIds: readonly string[], now: Date): void {
    this.props.memberIds = [...memberIds];
    this.touch(now);
  }

  /** Applies a title and/or members as one change. */
  update(changes: { title?: string; memberIds?: readonly string[] }, now: Date): void {
    if (changes.title !== undefined) this.props.title = changes.title;
    if (changes.memberIds !== undefined) this.props.memberIds = [...changes.memberIds];
    this.touch(now);
  }

  delete(now: Date): void {
    this.props.deletedAt = now;
    this.touch(now);
  }

  undelete(now: Date): void {
    this.props.deletedAt = null;
    this.touch(now);
  }

  toSnapshot(): TopicRangeProps {
    return { ...this.props, memberIds: [...this.props.memberIds] };
  }

  private touch(now: Date): void {
    this.props.version += 1;
    this.props.updatedAt = now;
  }
}
