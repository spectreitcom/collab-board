import type { TopicStyleOverride } from './themes.js';

/** Side of a root child in the `MAP` layout (fixed at creation, so the map never flips). */
export type TopicSide = 'LEFT' | 'RIGHT';

/** Automatic layouts (structurally equal to `MindMapLayout` of `@board/contracts`). */
export type MindMapLayoutKind = 'MAP' | 'LOGIC_RIGHT' | 'LOGIC_LEFT' | 'ORG_DOWN' | 'TREE';

/** Branch line style (structurally equal to `LineStyle` of `@board/contracts`). */
export type LineStyle = 'CURVED' | 'STRAIGHT' | 'ELBOW';

/**
 * Direction in which a box grows away from its parent. `INDENT` (the `TREE` layout): below the parent, shifted right
 * by the indent.
 */
export type BoxDirection = 'LEFT' | 'RIGHT' | 'DOWN' | 'INDENT';

/** A point in map coordinates (structurally equal to `MapPoint` of `@board/contracts`). */
export interface MapPoint {
  readonly x: number;
  readonly y: number;
}

/** Offset of a relationship control point from its end point (`ControlOffset` of `@board/contracts`). */
export interface ControlOffset {
  readonly dx: number;
  readonly dy: number;
}

/** A topic as the engine sees it. Sizes are measured by the web app; the engine never touches the DOM. */
export interface TopicNode {
  readonly id: string;
  /** `null` for the root and floating topics. */
  readonly parentId: string | null;
  readonly orderKey: string;
  readonly side: TopicSide | null;
  readonly width: number;
  readonly height: number;
  /**
   * Set on a summary topic: the summary it belongs to. Summary topics are not ordinary children of their parent. A
   * summary topic whose range has no known member among the parent's children is in `tree.nodes` but is not laid
   * out (no box).
   */
  readonly summaryId?: string | null;
  /** Set on a floating topic (`parentId: null`, not the root): its centre, relative to the root's centre. */
  readonly floatingPosition?: MapPoint | null;
}

export type RangeKind = 'BOUNDARY' | 'SUMMARY';

/** A boundary or summary as stored: sibling topics of one parent (normalised to a contiguous run by the server). */
export interface RangeInput {
  readonly id: string;
  readonly kind: RangeKind;
  readonly parentTopicId: string;
  readonly memberIds: readonly string[];
  /** Summaries: the summary topic. */
  readonly topicId?: string | null;
}

/** A relationship as stored (geometry only; label and arrows are drawn by the web app). */
export interface RelationshipInput {
  readonly id: string;
  readonly fromTopicId: string;
  readonly toTopicId: string;
  readonly controls: readonly [ControlOffset, ControlOffset];
}

/** Structure besides the topics that `buildTree` takes in. */
export interface TreeExtras {
  readonly ranges?: readonly RangeInput[];
  readonly relationships?: readonly RelationshipInput[];
}

/** A range whose parent is in the tree. */
export interface TreeRange {
  readonly id: string;
  readonly kind: RangeKind;
  readonly parentTopicId: string;
  readonly memberIds: readonly string[];
  /** The summary topic, when it is in the tree (always `null` for boundaries). */
  readonly topicId: string | null;
}

/** A relationship between two topics of the tree, with its ends resolved to displayed topics. */
export interface TreeRelationship {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly controls: readonly [ControlOffset, ControlOffset];
  /** An end is hidden by folding and was replaced by its nearest visible ancestor. */
  readonly dashed: boolean;
}

/**
 * The topic tree: the root, the floating topics and every topic reachable from them. `children` holds the ordinary
 * children sorted by `(orderKey, id)`; summary topics are reached through their range (`TreeRange.topicId`).
 */
export interface MindMapTree {
  readonly rootId: string;
  readonly nodes: ReadonlyMap<string, TopicNode>;
  readonly children: ReadonlyMap<string, readonly string[]>;
  /** Floating topics (roots of their own subtrees), sorted by `(orderKey, id)`. */
  readonly floating: readonly string[];
  readonly ranges: ReadonlyMap<string, TreeRange>;
  /** Range ids per parent topic, sorted by id. */
  readonly rangesByParent: ReadonlyMap<string, readonly string[]>;
  readonly relationships: readonly TreeRelationship[];
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface TopicBox extends Rect {
  /** Direction the topic grows away from its parent (the root reports its layout's main direction). */
  readonly side: BoxDirection;
}

export interface BranchConnector {
  readonly from: string;
  readonly to: string;
  /**
   * Flat `[x, y, …]` list. `CURVED`: a cubic Bézier `[x0, y0, c1x, c1y, c2x, c2y, x1, y1]`; `STRAIGHT`: the two end
   * points; `ELBOW`: an orthogonal polyline.
   */
  readonly points: number[];
  readonly lineStyle: LineStyle;
}

export interface BoundaryGeometry {
  readonly id: string;
  /** Union of the member subtrees' boxes plus a padding of 8 (drawn with rounded corners). */
  readonly rect: Rect;
  /** Where the title goes: the middle of the rect's top edge. */
  readonly titleAnchor: MapPoint;
}

export interface SummaryGeometry {
  readonly id: string;
  /** Bracket polyline `[x, y, …]` along the summarised span, its tip pointing at the summary topic. */
  readonly bracket: number[];
}

export interface RelationshipGeometry {
  readonly id: string;
  /** Cubic Bézier `[x1, y1, c1x, c1y, c2x, c2y, x2, y2]`. */
  readonly points: number[];
  /** Midpoint of the curve. */
  readonly labelAt: MapPoint;
  /** An end is hidden by folding and drawn at its nearest visible ancestor. */
  readonly dashed: boolean;
}

export interface MindMapLayoutResult {
  readonly boxes: Map<string, TopicBox>;
  readonly connectors: BranchConnector[];
  readonly boundaries: BoundaryGeometry[];
  readonly summaries: SummaryGeometry[];
  readonly relationships: RelationshipGeometry[];
  /** Union of all boxes and boundaries. */
  readonly bounds: Rect;
}

export interface LayoutOptions {
  /** Gap between siblings stacked horizontally (`ORG_DOWN`). Default 40. */
  readonly hGap?: number;
  /**
   * Gap between siblings stacked vertically (`MAP`, `LOGIC_RIGHT`, `LOGIC_LEFT`; in `TREE` also between a parent and
   * its first child). Default 12.
   */
  readonly vGap?: number;
  /**
   * Gap between a parent and its children, per layout; in `TREE` the indent of children. Defaults: `MAP`,
   * `LOGIC_RIGHT`, `LOGIC_LEFT` 56, `ORG_DOWN` 48, `TREE` 24.
   */
  readonly levelGap?: Partial<Record<MindMapLayoutKind, number>>;
  /** Branch line style. Default `CURVED`. */
  readonly lineStyle?: LineStyle;
}

/** Arrowhead at a relationship end (structurally equal to `RelationshipArrow` of `@board/contracts`). */
export type RelationshipArrow = 'NONE' | 'ARROW';

/** A topic image (structurally equal to `TopicImage` of `@board/contracts`). */
export interface TopicImageRef {
  readonly assetId: string;
  readonly width: number;
}

/**
 * Content of a topic besides its title and place in the tree (the matching fields of `MindMapTopic` of
 * `@board/contracts`). Markers are plain ids here; the web app validates them.
 */
export interface TopicContent {
  readonly note: string;
  readonly markers: readonly string[];
  readonly labels: readonly string[];
  readonly hyperlink: string | null;
  readonly image: TopicImageRef | null;
  readonly style: TopicStyleOverride;
}

/** A live topic of the editor model (a structural subset of `MindMapTopic` of `@board/contracts`). */
export interface SourceTopic extends TopicContent {
  readonly id: string;
  readonly parentId: string | null;
  readonly orderKey: string;
  readonly side: TopicSide | null;
  readonly title: string;
  readonly summaryId: string | null;
  readonly floatingPosition: MapPoint | null;
}

/** A live relationship (a structural subset of `MindMapRelationship` of `@board/contracts`). */
export interface SourceRelationship {
  readonly id: string;
  readonly fromTopicId: string;
  readonly toTopicId: string;
  readonly label: string;
  readonly controls: readonly [ControlOffset, ControlOffset];
  readonly startArrow: RelationshipArrow;
  readonly endArrow: RelationshipArrow;
}

/** A live boundary (a structural subset of `MindMapBoundary` of `@board/contracts`). */
export interface SourceBoundary {
  readonly id: string;
  readonly parentTopicId: string;
  readonly memberIds: readonly string[];
  readonly title: string;
}

/** A live summary (a structural subset of `MindMapSummary` of `@board/contracts`). */
export interface SourceSummary {
  readonly id: string;
  readonly parentTopicId: string;
  readonly memberIds: readonly string[];
  readonly topicId: string;
}

/** The editor model's live objects by id, as the web store keeps them. */
export interface MindMapSource {
  readonly topics: Readonly<Record<string, SourceTopic>>;
  readonly relationships: Readonly<Record<string, SourceRelationship>>;
  readonly boundaries: Readonly<Record<string, SourceBoundary>>;
  readonly summaries: Readonly<Record<string, SourceSummary>>;
}
