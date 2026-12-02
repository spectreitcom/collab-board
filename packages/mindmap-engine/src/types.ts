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

/** A topic as the engine sees it. Sizes are measured by the web app; the engine never touches the DOM. */
export interface TopicNode {
  readonly id: string;
  readonly parentId: string | null;
  readonly orderKey: string;
  readonly side: TopicSide | null;
  readonly width: number;
  readonly height: number;
}

/** The attached topic tree: the root and every topic reachable from it, children sorted by `(orderKey, id)`. */
export interface MindMapTree {
  readonly rootId: string;
  readonly nodes: ReadonlyMap<string, TopicNode>;
  readonly children: ReadonlyMap<string, readonly string[]>;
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

export interface MindMapLayoutResult {
  readonly boxes: Map<string, TopicBox>;
  readonly connectors: BranchConnector[];
  /** Union of all boxes. */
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
