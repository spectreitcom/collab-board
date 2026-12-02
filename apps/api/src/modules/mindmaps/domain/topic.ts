import type { MarkerId, TopicChanges, TopicImage, TopicStyle } from '@board/contracts';

import { AggregateRoot, type UserId } from '../../../shared/domain';
import { RootTopicImmutableException, TopicVersionConflictException } from './mindmap.exceptions';

export type TopicSide = 'LEFT' | 'RIGHT';

/** Content and appearance of a topic (the fields `UPDATE_TOPIC` can change besides the title). */
export interface TopicContent {
  note: string;
  markers: MarkerId[];
  labels: string[];
  hyperlink: string | null;
  image: TopicImage | null;
  style: TopicStyle;
}

export type { TopicChanges };

export interface TopicProps extends TopicContent {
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
      note: '',
      markers: [],
      labels: [],
      hyperlink: null,
      image: null,
      style: {},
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
  get image(): TopicImage | null {
    return this.props.image;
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

  /** Whether applying `changes` would alter the topic (an update to equal values is a no-op for the caller). */
  changes(changes: TopicChanges): boolean {
    return (Object.keys(changes) as (keyof TopicChanges)[]).some(
      (key) => stable(changes[key]) !== stable(this.props[key]),
    );
  }

  /** Applies the given fields (`style` replaces the whole object) and counts one change. */
  update(changes: TopicChanges, actorId: UserId, now: Date): void {
    this.props = { ...this.props, ...definedOnly(changes) };
    this.touch(actorId, now);
  }

  rename(title: string, actorId: UserId, now: Date): void {
    this.update({ title }, actorId, now);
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

function definedOnly(changes: TopicChanges): Partial<TopicChanges> {
  return Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined));
}

/** JSON with sorted object keys: equal values give equal strings whatever the key order. */
function stable(value: unknown): string {
  return JSON.stringify(value ?? null, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}
