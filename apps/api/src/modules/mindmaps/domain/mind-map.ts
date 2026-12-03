import type {
  BackgroundPattern,
  BranchColoring,
  LineStyle,
  MapChanges,
  MapFontFamily,
  MapLineWidth,
  MapSpacing,
  ThemeId,
} from '@board/contracts';

import { AggregateRoot } from '../../../shared/domain';
import { MindMapVersionConflictException } from './mindmap.exceptions';

export type MindMapLayoutName = 'MAP' | 'LOGIC_RIGHT' | 'LOGIC_LEFT' | 'ORG_DOWN' | 'TREE';

export interface MindMapProps {
  boardId: string;
  layout: MindMapLayoutName;
  theme: ThemeId;
  branchColoring: BranchColoring;
  lineStyle: LineStyle;
  spacing: MapSpacing;
  lineWidth: MapLineWidth;
  taperedBranches: boolean;
  fontFamily: MapFontFamily;
  backgroundPattern: BackgroundPattern;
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
    return new MindMap({
      boardId,
      layout: 'MAP',
      theme: 'default',
      branchColoring: 'NONE',
      lineStyle: 'CURVED',
      spacing: 'NORMAL',
      lineWidth: 'NORMAL',
      taperedBranches: false,
      fontFamily: 'SANS',
      backgroundPattern: 'NONE',
      version: 1,
      revision: 0n,
      updatedAt: now,
    });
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
  get theme(): ThemeId {
    return this.props.theme;
  }
  get branchColoring(): BranchColoring {
    return this.props.branchColoring;
  }
  get lineStyle(): LineStyle {
    return this.props.lineStyle;
  }
  get spacing(): MapSpacing {
    return this.props.spacing;
  }
  get lineWidth(): MapLineWidth {
    return this.props.lineWidth;
  }
  get taperedBranches(): boolean {
    return this.props.taperedBranches;
  }
  get fontFamily(): MapFontFamily {
    return this.props.fontFamily;
  }
  get backgroundPattern(): BackgroundPattern {
    return this.props.backgroundPattern;
  }
  get version(): number {
    return this.props.version;
  }
  get revision(): bigint {
    return this.props.revision;
  }

  /** Whether applying `changes` would alter the settings. */
  changes(changes: MapChanges): boolean {
    return (Object.keys(changes) as (keyof MapChanges)[]).some(
      (key) => changes[key] !== undefined && changes[key] !== this.props[key],
    );
  }

  update(changes: MapChanges, expectedVersion: number, now: Date): void {
    if (expectedVersion !== this.props.version) throw new MindMapVersionConflictException();
    this.props = {
      ...this.props,
      ...Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)),
    };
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
