import { DEFAULT_MAP_APPEARANCE, type MindMapSettings, type MindMapTopic } from '@board/contracts';
import {
  branchIndexOf,
  buildTree,
  childrenOf,
  focusedTree,
  type InheritedLine,
  layoutMindMap,
  LINE_WIDTH_SCALE,
  NO_INHERITED_LINE,
  type MindMapLayoutKind,
  type MindMapLayoutResult,
  type MindMapTree,
  type ResolvedStyle,
  resolveTopicStyle,
  spacingLayoutOptions,
  type SpacingLayoutOptions,
  type Theme,
  type ThemeLevel,
  THEMES,
  type TopicNode,
  visibleTree,
} from '@board/mindmap-engine';
import { useEffect, useMemo } from 'react';

import { assetImageSize, loadAssetImages, useAssetImagesVersion } from '~/lib/assets/asset-image';

import { useMindMapStore } from '../stores/mindmap-store';
import { descendantCount } from './mindmap-commands';
import { type ImageSize, layoutTopic, type TopicContentLayout } from './measure-topic';
import { type MindMapStructure, treeExtrasOf } from './structure';
import { FONT_STACKS } from './topic-theme';

/** Map settings the drawing depends on. */
export type MapAppearance = Pick<
  MindMapSettings,
  | 'layout'
  | 'theme'
  | 'branchColoring'
  | 'lineStyle'
  | 'spacing'
  | 'lineWidth'
  | 'taperedBranches'
  | 'fontFamily'
  | 'backgroundPattern'
>;

export const DEFAULT_APPEARANCE: MapAppearance = { layout: 'MAP', ...DEFAULT_MAP_APPEARANCE };

/** The drawing settings of the map's settings (defaults while they are not loaded). */
export function mapAppearanceOf(settings: MindMapSettings | null): MapAppearance {
  if (!settings) return DEFAULT_APPEARANCE;
  return {
    layout: settings.layout,
    theme: settings.theme,
    branchColoring: settings.branchColoring,
    lineStyle: settings.lineStyle,
    spacing: settings.spacing,
    lineWidth: settings.lineWidth,
    taperedBranches: settings.taperedBranches,
    fontFamily: settings.fontFamily,
    backgroundPattern: settings.backgroundPattern,
  };
}

/** Natural size of a topic image by asset id (undefined: not known yet, null: missing). */
export type ImageSizeLookup = (assetId: string) => ImageSize;

/** Resolved styles are shared between layouts while their inputs are equal (keeps `TopicNode` memoized). */
const styleCache = new Map<string, ResolvedStyle>();
function resolveStyle(
  appearance: MapAppearance,
  level: ThemeLevel,
  depth: number,
  branchIndex: number | null,
  topic: MindMapTopic,
  inheritedLine: InheritedLine,
): ResolvedStyle {
  const key = JSON.stringify([
    appearance.theme,
    appearance.branchColoring,
    appearance.lineWidth,
    level,
    depth,
    branchIndex,
    topic.style,
    inheritedLine.color,
    inheritedLine.width,
  ]);
  let style = styleCache.get(key);
  if (!style) {
    if (styleCache.size >= 20_000) styleCache.clear();
    style = resolveTopicStyle({
      theme: THEMES[appearance.theme],
      level,
      depth,
      branchIndex,
      branchColoring: appearance.branchColoring,
      lineWidthScale: LINE_WIDTH_SCALE[appearance.lineWidth],
      override: topic.style,
      inheritedLine,
    });
    styleCache.set(key, style);
  }
  return style;
}

export interface MapLayout {
  /** The whole tree: the attached one, floating subtrees, summaries, relationships (folded branches included). */
  readonly tree: MindMapTree;
  /**
   * The tree in view before folding: `tree` within the focus (the focus topic as its root, see `focusedTree`), or
   * `tree` itself without a focus.
   */
  readonly scope: MindMapTree;
  /** What is drawn: `scope` with folded topics keeping their place and their descendants hidden. */
  readonly visible: MindMapTree;
  readonly layout: MindMapLayoutResult;
  readonly kind: MindMapLayoutKind;
  readonly theme: Theme;
  /** The settings the map was laid out and is drawn with. */
  readonly appearance: MapAppearance;
  /** Gaps the layout used (`spacing`); `levelGap.TREE` is the indent of `TREE` children. */
  readonly layoutOptions: SpacingLayoutOptions;
  /** CSS font stack of every topic (`FONT_STACKS[appearance.fontFamily]`, also in each content's `font.family`). */
  readonly fontStack: string;
  /** Theme level of each topic (floating topics: `floating`, their descendants `sub`). */
  readonly levels: ReadonlyMap<string, ThemeLevel>;
  /** Style each topic is drawn with (theme, branch colouring, the topic's overrides). */
  readonly styles: ReadonlyMap<string, ResolvedStyle>;
  /** Content layout inside each topic box (what `TopicNode` draws). */
  readonly contents: ReadonlyMap<string, TopicContentLayout>;
  /** Hidden descendants of each visible folded topic. */
  readonly hidden: ReadonlyMap<string, number>;
}

const isFloatingTopic = (topic: MindMapTopic, rootId: string) =>
  topic.parentId === null && topic.id !== rootId && topic.floatingPosition !== null;

/**
 * Depth of every topic reachable from the root (0) or from a floating topic (1, so its descendants are subtopics),
 * parents listed before their children. Summary topics count as children of their parent.
 */
function depths(
  topics: Readonly<Record<string, MindMapTopic>>,
  rootId: string,
): Map<string, number> {
  const children = new Map<string, string[]>();
  const floating: string[] = [];
  for (const topic of Object.values(topics)) {
    if (isFloatingTopic(topic, rootId)) floating.push(topic.id);
    if (topic.parentId === null || topic.id === rootId) continue;
    const list = children.get(topic.parentId);
    if (list) list.push(topic.id);
    else children.set(topic.parentId, [topic.id]);
  }
  const result = new Map<string, number>([[rootId, 0]]);
  for (const id of floating) result.set(id, 1);
  const stack = [rootId, ...floating];
  while (stack.length > 0) {
    const id = stack.pop()!;
    const depth = result.get(id)! + 1;
    for (const child of children.get(id) ?? []) {
      if (result.has(child)) continue;
      result.set(child, depth);
      stack.push(child);
    }
  }
  return result;
}

/**
 * Line override each topic inherits from its ancestors (spec "Topic style": the nearest ancestor's `lineColor` /
 * `lineWidth`, tracked separately). `reachable` lists parents before their children.
 */
function inheritedLines(
  topics: Readonly<Record<string, MindMapTopic>>,
  rootId: string,
  reachable: ReadonlyMap<string, number>,
): Map<string, InheritedLine> {
  const inherited = new Map<string, InheritedLine>();
  const passedDown = new Map<string, InheritedLine>();
  for (const id of reachable.keys()) {
    const topic = topics[id]!;
    const own =
      id === rootId || topic.parentId === null
        ? NO_INHERITED_LINE
        : (passedDown.get(topic.parentId) ?? NO_INHERITED_LINE);
    inherited.set(id, own);
    const color = topic.style.lineColor ?? own.color;
    const width = topic.style.lineWidth ?? own.width;
    passedDown.set(id, color === own.color && width === own.width ? own : { color, width });
  }
  return inherited;
}

/** Theme level of a topic at `depth` (see `depths`). */
function themeLevelOf(topic: MindMapTopic, rootId: string, depth: number): ThemeLevel {
  if (topic.id === rootId) return 'root';
  if (isFloatingTopic(topic, rootId)) return 'floating';
  return depth === 1 ? 'main' : 'sub';
}

/**
 * Measures every topic with its content and style and lays out the visible tree with its floating topics, boundaries,
 * summaries and relationships (pure; memoized by `useMapLayout`). With `focusId` (an existing topic other than the
 * root) only the focus topic and its subtree are laid out, the focus topic drawn unfolded; styles and theme levels
 * stay those of the whole map.
 */
export function computeMapLayout(
  topics: Readonly<Record<string, MindMapTopic>>,
  rootId: string,
  collapsed: ReadonlySet<string>,
  appearance: MapAppearance = DEFAULT_APPEARANCE,
  imageSize: ImageSizeLookup = () => undefined,
  structure: Partial<MindMapStructure> = {},
  focusId: string | null = null,
): MapLayout | null {
  if (!topics[rootId]) return null;
  const levels = new Map<string, ThemeLevel>();
  const nodes: TopicNode[] = [];
  const reachable = depths(topics, rootId);
  const lines = inheritedLines(topics, rootId, reachable);
  for (const [id, depth] of reachable) {
    const topic = topics[id]!;
    levels.set(id, themeLevelOf(topic, rootId, depth));
    nodes.push({
      id,
      parentId: topic.parentId,
      orderKey: topic.orderKey,
      side: topic.side,
      width: 0,
      height: 0,
      summaryId: topic.summaryId,
      floatingPosition: topic.floatingPosition,
    });
  }
  const extras = treeExtrasOf(structure);
  // Branch colours need the tree (the index of the root child a topic descends from), sizes need the colours' style.
  const unmeasured = buildTree(nodes, rootId, extras);
  const styles = new Map<string, ResolvedStyle>();
  const contents = new Map<string, TopicContentLayout>();
  const measured = nodes.map((node) => {
    const topic = topics[node.id]!;
    const style = resolveStyle(
      appearance,
      levels.get(node.id)!,
      reachable.get(node.id)!,
      branchIndexOf(unmeasured, node.id),
      topic,
      lines.get(node.id)!,
    );
    const content = layoutTopic(
      topic,
      style,
      topic.image ? imageSize(topic.image.assetId) : null,
      appearance.fontFamily,
    );
    styles.set(node.id, style);
    contents.set(node.id, content);
    return { ...node, width: content.width, height: content.height };
  });
  const tree = buildTree(measured, rootId, extras);
  const scope = focusId === null ? tree : focusedTree(tree, focusId);
  const folded =
    collapsed.has(scope.rootId) && scope !== tree
      ? new Set([...collapsed].filter((id) => id !== scope.rootId))
      : collapsed;
  const visible = visibleTree(scope, folded);
  const hidden = new Map<string, number>();
  for (const id of folded) {
    if (visible.nodes.has(id) && childrenOf(tree, id).length > 0) {
      hidden.set(id, descendantCount(tree, id));
    }
  }
  const layoutOptions = spacingLayoutOptions(appearance.spacing);
  return {
    tree,
    scope,
    visible,
    layout: layoutMindMap(visible, appearance.layout, {
      ...layoutOptions,
      lineStyle: appearance.lineStyle,
    }),
    kind: appearance.layout,
    theme: THEMES[appearance.theme],
    appearance,
    layoutOptions,
    fontStack: FONT_STACKS[appearance.fontFamily],
    levels,
    styles,
    contents,
    hidden,
  };
}

/**
 * The map as currently drawn, recomputed when topics, structure objects, folding, the settings or a loaded image
 * change.
 */
export function useMapLayout(): MapLayout | null {
  const topics = useMindMapStore((s) => s.topics);
  const relationships = useMindMapStore((s) => s.relationships);
  const boundaries = useMindMapStore((s) => s.boundaries);
  const summaries = useMindMapStore((s) => s.summaries);
  const rootId = useMindMapStore((s) => s.session?.boardId ?? null);
  const focusId = useMindMapStore((s) => s.focusId);
  const userCollapsed = useMindMapStore((s) => s.collapsed);
  const searchRevealed = useMindMapStore((s) => s.searchRevealed);
  // Branches the search unfolded are drawn open.
  const collapsed = useMemo(
    () =>
      searchRevealed.size === 0
        ? userCollapsed
        : new Set([...userCollapsed].filter((id) => !searchRevealed.has(id))),
    [userCollapsed, searchRevealed],
  );
  const layout = useMindMapStore((s) => s.settings?.layout ?? DEFAULT_APPEARANCE.layout);
  const theme = useMindMapStore((s) => s.settings?.theme ?? DEFAULT_APPEARANCE.theme);
  const branchColoring = useMindMapStore(
    (s) => s.settings?.branchColoring ?? DEFAULT_APPEARANCE.branchColoring,
  );
  const lineStyle = useMindMapStore((s) => s.settings?.lineStyle ?? DEFAULT_APPEARANCE.lineStyle);
  const spacing = useMindMapStore((s) => s.settings?.spacing ?? DEFAULT_APPEARANCE.spacing);
  const lineWidth = useMindMapStore((s) => s.settings?.lineWidth ?? DEFAULT_APPEARANCE.lineWidth);
  const taperedBranches = useMindMapStore(
    (s) => s.settings?.taperedBranches ?? DEFAULT_APPEARANCE.taperedBranches,
  );
  const fontFamily = useMindMapStore(
    (s) => s.settings?.fontFamily ?? DEFAULT_APPEARANCE.fontFamily,
  );
  const backgroundPattern = useMindMapStore(
    (s) => s.settings?.backgroundPattern ?? DEFAULT_APPEARANCE.backgroundPattern,
  );
  const images = useAssetImagesVersion();
  // Images are loaded outside rendering; the layout measures them again once they arrived.
  useEffect(() => {
    loadAssetImages(
      Object.values(topics).flatMap((topic) => (topic.image ? [topic.image.assetId] : [])),
    );
  }, [topics]);
  return useMemo(
    () =>
      rootId
        ? computeMapLayout(
            topics,
            rootId,
            collapsed,
            {
              layout,
              theme,
              branchColoring,
              lineStyle,
              spacing,
              lineWidth,
              taperedBranches,
              fontFamily,
              backgroundPattern,
            },
            assetImageSize,
            { relationships, boundaries, summaries },
            focusId,
          )
        : null,
    // `images` changes when an image finished loading: its topic is measured again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      topics,
      relationships,
      boundaries,
      summaries,
      rootId,
      focusId,
      collapsed,
      layout,
      theme,
      branchColoring,
      lineStyle,
      spacing,
      lineWidth,
      taperedBranches,
      fontFamily,
      backgroundPattern,
      images,
    ],
  );
}
