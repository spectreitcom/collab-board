import { AggregateRoot } from '../../../shared/domain';
import { MindMapVersionConflictException } from './mindmap.exceptions';

export type MindMapLayoutName = 'MAP' | 'LOGIC_RIGHT' | 'LOGIC_LEFT' | 'ORG_DOWN' | 'TREE';

export interface MindMapProps {
  boardId: string;
  layout: MindMapLayoutName;
  /** Optimistic-concurrency version of the settings. */
  version: number;
  /** Board-level mind map revision (advanced by every committed batch). */
  revision: bigint;
  updatedAt: Date;
}

/** Mind map settings (layout) and the revision counter; topics are separate aggregates. */
export class MindMap extends AggregateRoot<string> {
  private constructor(private props: MindMapProps) {
    super(props.boardId);
  }

  static initial(boardId: string, now: Date): MindMap {
    return new MindMap({ boardId, layout: 'MAP', version: 1, revision: 0n, updatedAt: now });
  }

  static restore(props: MindMapProps): MindMap {
    return new MindMap({ ...props });
  }

  get boardId(): string {
    return this.props.boardId;
  }
  get layout(): MindMapLayoutName {
    return this.props.layout;
  }
  get version(): number {
    return this.props.version;
  }
  get revision(): bigint {
    return this.props.revision;
  }

  changeLayout(layout: MindMapLayoutName, expectedVersion: number, now: Date): void {
    if (expectedVersion !== this.props.version) throw new MindMapVersionConflictException();
    this.props.layout = layout;
    this.props.version += 1;
    this.props.updatedAt = now;
  }

  /** Records a committed batch; returns the new revision. */
  advanceRevision(now: Date): bigint {
    this.props.revision += 1n;
    this.props.updatedAt = now;
    return this.props.revision;
  }

  toSnapshot(): MindMapProps {
    return { ...this.props };
  }
}
