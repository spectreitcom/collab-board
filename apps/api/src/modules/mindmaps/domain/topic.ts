import { AggregateRoot, type UserId } from '../../../shared/domain';
import { RootTopicImmutableException, TopicVersionConflictException } from './mindmap.exceptions';

export type TopicSide = 'LEFT' | 'RIGHT';

export interface TopicProps {
  id: string;
  boardId: string;
  parentId: string | null;
  orderKey: string;
  side: TopicSide | null;
  title: string;
  version: number;
  createdBy: UserId;
  updatedBy: UserId;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface NewTopicInput {
  id: string;
  boardId: string;
  parentId: string | null;
  orderKey: string;
  side: TopicSide | null;
  title: string;
  actorId: UserId;
  now: Date;
}

export interface TopicPlacement {
  parentId: string;
  orderKey: string;
  side: TopicSide | null;
}

/**
 * A node of a mind map. The root topic has `id === boardId`: it can be renamed, never moved or deleted. Every
 * committed change increments `version` (optimistic concurrency); deletion is soft (`deletedAt`).
 */
export class Topic extends AggregateRoot<string> {
  private constructor(private props: TopicProps) {
    super(props.id);
  }

  static create(input: NewTopicInput): Topic {
    return new Topic({
      id: input.id,
      boardId: input.boardId,
      parentId: input.parentId,
      orderKey: input.orderKey,
      side: input.side,
      title: input.title,
      version: 1,
      createdBy: input.actorId,
      updatedBy: input.actorId,
      createdAt: input.now,
      updatedAt: input.now,
      deletedAt: null,
    });
  }

  static restore(props: TopicProps): Topic {
    return new Topic({ ...props });
  }

  get boardId(): string {
    return this.props.boardId;
  }
  get parentId(): string | null {
    return this.props.parentId;
  }
  get orderKey(): string {
    return this.props.orderKey;
  }
  get side(): TopicSide | null {
    return this.props.side;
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
  get isRoot(): boolean {
    return this.props.id === this.props.boardId;
  }

  /** Throws `TopicVersionConflictException` unless the topic is at `expected`. */
  requireVersion(expected: number): void {
    if (expected !== this.props.version) throw new TopicVersionConflictException(this.props.id);
  }

  rename(title: string, actorId: UserId, now: Date): void {
    this.props.title = title;
    this.touch(actorId, now);
  }

  move(placement: TopicPlacement, actorId: UserId, now: Date): void {
    this.assertNotRoot();
    this.props.parentId = placement.parentId;
    this.props.orderKey = placement.orderKey;
    this.props.side = placement.side;
    this.touch(actorId, now);
  }

  delete(actorId: UserId, now: Date): void {
    this.assertNotRoot();
    this.props.deletedAt = now;
    this.touch(actorId, now);
  }

  undelete(actorId: UserId, now: Date): void {
    this.props.deletedAt = null;
    this.touch(actorId, now);
  }

  toSnapshot(): TopicProps {
    return { ...this.props };
  }

  private assertNotRoot(): void {
    if (this.isRoot) throw new RootTopicImmutableException();
  }

  private touch(actorId: UserId, now: Date): void {
    this.props.version += 1;
    this.props.updatedBy = actorId;
    this.props.updatedAt = now;
  }
}
