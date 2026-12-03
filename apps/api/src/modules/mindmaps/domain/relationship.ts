import type { RelationshipArrow, RelationshipControls } from '@board/contracts';

import { AggregateRoot } from '../../../shared/domain';
import { RelationshipVersionConflictException } from './mindmap.exceptions';

/** The fields `UPDATE_RELATIONSHIP` can change. */
export interface RelationshipChanges {
  label?: string;
  controls?: RelationshipControls;
  startArrow?: RelationshipArrow;
  endArrow?: RelationshipArrow;
}

export interface RelationshipProps {
  id: string;
  boardId: string;
  fromTopicId: string;
  toTopicId: string;
  label: string;
  controls: RelationshipControls;
  startArrow: RelationshipArrow;
  endArrow: RelationshipArrow;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export type NewRelationshipInput = Omit<
  RelationshipProps,
  'version' | 'createdAt' | 'updatedAt' | 'deletedAt'
> & { now: Date };

/**
 * A free link between two different topics of one map (not part of the tree). Endpoints never change; deletion is
 * soft, and every committed change increments `version`.
 */
export class Relationship extends AggregateRoot<string> {
  private constructor(private props: RelationshipProps) {
    super(props.id);
  }

  static create(input: NewRelationshipInput): Relationship {
    const { now, ...fields } = input;
    return new Relationship({
      ...fields,
      version: 1,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
  }

  static restore(props: RelationshipProps): Relationship {
    return new Relationship({ ...props });
  }

  get fromTopicId(): string {
    return this.props.fromTopicId;
  }
  get toTopicId(): string {
    return this.props.toTopicId;
  }
  get version(): number {
    return this.props.version;
  }
  get deletedAt(): Date | null {
    return this.props.deletedAt;
  }

  touches(topicIds: ReadonlySet<string>): boolean {
    return topicIds.has(this.props.fromTopicId) || topicIds.has(this.props.toTopicId);
  }

  requireVersion(expected: number): void {
    if (expected !== this.props.version) throw new RelationshipVersionConflictException(this.id);
  }

  /** Whether applying `changes` would alter the relationship. */
  changes(changes: RelationshipChanges): boolean {
    return (Object.keys(changes) as (keyof RelationshipChanges)[]).some(
      (key) =>
        changes[key] !== undefined &&
        JSON.stringify(changes[key]) !== JSON.stringify(this.props[key]),
    );
  }

  update(changes: RelationshipChanges, now: Date): void {
    this.props = {
      ...this.props,
      ...Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)),
    };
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

  toSnapshot(): RelationshipProps {
    return { ...this.props };
  }

  private touch(now: Date): void {
    this.props.version += 1;
    this.props.updatedAt = now;
  }
}
