import { type Rect, unionRects } from '@board/canvas-engine';
import type { MarkerId } from '@board/contracts';
import { serializeBranches } from '@board/mindmap-engine';
import { markerImage } from '@board/ui/lib/marker-image';
import type Konva from 'konva';
import { createRoot } from 'react-dom/client';

import { assetImageSize, preloadAssetImages } from '~/lib/assets/asset-image';
import { MAX_EXPORT_SIDE } from '~/lib/download';

import { branchLineBounds, pointsBounds } from '../model/branch-line';
import { MARKER_SIZE } from '../model/measure-topic';
import { structureTextRect } from '../model/structure-text';
import { computeMapLayout, type MapLayout, mapAppearanceOf } from '../model/use-layout';
import { useMindMapStore } from '../stores/mindmap-store';
import type { MindMapExportScope } from './export-markdown';
import { MindMapExportScene } from './mindmap-export-scene';

export { MAX_EXPORT_SIDE };

/** Longest wait for topic (and marker) images before the export draws the missing-image placeholder instead. */
export const IMAGE_WAIT_MS = 10_000;
/** Longest wait for the off-screen scene to render (after the images); then the export fails instead of hanging. */
export const EXPORT_READY_MS = 10_000;
/** Margin around the content; also covers what sticks out of the layout boxes (tapered lines, arrowheads). */
const PADDING = 32;

export interface MindMapPngOptions {
  /** `branch`: the primary selection's subtree with its summaries, inner relationships and ranges. */
  scope: MindMapExportScope;
  /** Resolution multiplier (1× = one pixel per map unit). */
  scale: 1 | 2 | 3;
  /** No theme background. */
  transparent: boolean;
  /** Draw folded branches unfolded (otherwise as the user sees the map, with the hidden-count badges). */
  expandAll: boolean;
}

export interface MindMapPngExport {
  blob: Blob;
  width: number;
  height: number;
  /** The requested resolution was reduced to keep both sides within `MAX_EXPORT_SIDE`. */
  downscaled: boolean;
}

const settled = (image: HTMLImageElement) =>
  new Promise<void>((resolve) => {
    image.addEventListener('load', () => resolve(), { once: true });
    image.addEventListener('error', () => resolve(), { once: true });
  });

/** Waits until the asset and marker images loaded or failed, at most `IMAGE_WAIT_MS`. */
async function waitForImages(assetIds: readonly string[], markerIds: ReadonlySet<MarkerId>) {
  const markers = [...markerIds]
    .map((id) => markerImage(id, MARKER_SIZE))
    .filter((image) => !image.complete);
  if (assetIds.length === 0 && markers.length === 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, IMAGE_WAIT_MS);
  });
  try {
    await Promise.race([
      Promise.all([preloadAssetImages(assetIds), ...markers.map(settled)]),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The primary selection's branch of `map`: its subtree and summary topics, the relationships with both ends inside and
 * the ranges whose members are all inside (the branch clipboard's rule, `serializeBranches`).
 */
function branchOf(map: MapLayout, primary: string): MapLayout | null {
  if (!map.layout.boxes.has(primary)) return null;
  const { topics, relationships, boundaries, summaries } = useMindMapStore.getState();
  const branch = serializeBranches({ topics, relationships, boundaries, summaries }, [primary]);
  const inside = new Set(branch.topics.map((topic) => topic.id));
  const ids = (list: readonly { id: string }[]) => new Set(list.map((item) => item.id));
  const relationshipIds = ids(branch.relationships);
  const boundaryIds = ids(branch.boundaries);
  const summaryIds = ids(branch.summaries);
  const { layout } = map;
  return {
    ...map,
    layout: {
      ...layout,
      boxes: new Map([...layout.boxes].filter(([id]) => inside.has(id))),
      connectors: layout.connectors.filter((c) => inside.has(c.from) && inside.has(c.to)),
      boundaries: layout.boundaries.filter((b) => boundaryIds.has(b.id)),
      summaries: layout.summaries.filter((s) => summaryIds.has(s.id)),
      relationships: layout.relationships.filter((r) => relationshipIds.has(r.id)),
    },
  };
}

/** Everything drawn (boxes, lines, brackets, curves, labels and titles) plus the padding, in whole map units. */
function exportBounds(map: MapLayout): Rect | null {
  if (map.layout.boxes.size === 0) return null;
  const { boundaries, relationships } = useMindMapStore.getState();
  const { layout } = map;
  const chips = [
    ...layout.boundaries.map((b) =>
      structureTextRect(boundaries[b.id]?.title ?? '', b.titleAnchor, map.fontStack),
    ),
    ...layout.relationships.map((r) =>
      structureTextRect(relationships[r.id]?.label ?? '', r.labelAt, map.fontStack),
    ),
  ].filter((rect) => rect !== null);
  const content = unionRects([
    ...layout.boxes.values(),
    ...layout.boundaries.map((b) => b.rect),
    ...layout.summaries.map((s) => pointsBounds(s.bracket)),
    ...layout.relationships.map((r) => pointsBounds(r.points)),
    ...layout.connectors.map((c) => branchLineBounds(map, c)),
    ...chips,
  ]);
  if (!content) return null;
  const x = Math.floor(content.x - PADDING);
  const y = Math.floor(content.y - PADDING);
  return {
    x,
    y,
    width: Math.ceil(content.x + content.width + PADDING) - x,
    height: Math.ceil(content.y + content.height + PADDING) - y,
  };
}

/**
 * Renders the map (or the selected branch) off screen with the editor's components — every topic, unlike the viewport
 * which culls — and encodes it as PNG, fully on the client. Topic and marker images are awaited first (at most
 * `IMAGE_WAIT_MS`); those still missing are drawn as the missing-image placeholder. Null: nothing to export (no map, or
 * no selection for a branch). Browser only.
 */
export async function exportMindMapPng(
  options: MindMapPngOptions,
): Promise<MindMapPngExport | null> {
  const before = useMindMapStore.getState();
  if (!before.session || (options.scope === 'branch' && !before.primary)) return null;
  const topicList = Object.values(before.topics);
  const assetIds = [
    ...new Set(topicList.flatMap((topic) => (topic.image ? [topic.image.assetId] : []))),
  ];
  await waitForImages(assetIds, new Set(topicList.flatMap((topic) => topic.markers)));

  // The map as it is now (it may have changed while waiting).
  const state = useMindMapStore.getState();
  const rootId = state.session?.boardId;
  if (!rootId) return null;
  const missing = new Set(assetIds.filter((id) => !assetImageSize(id)));
  const full = computeMapLayout(
    state.topics,
    rootId,
    options.expandAll ? new Set() : state.collapsed,
    mapAppearanceOf(state.settings),
    (assetId) => (missing.has(assetId) ? null : assetImageSize(assetId)),
    {
      relationships: state.relationships,
      boundaries: state.boundaries,
      summaries: state.summaries,
    },
  );
  if (!full) return null;
  let map: MapLayout | null = full;
  if (options.scope === 'branch') map = state.primary ? branchOf(full, state.primary) : null;
  const bounds = map ? exportBounds(map) : null;
  if (!map || !bounds) return null;

  const scale = Math.min(options.scale, MAX_EXPORT_SIDE / Math.max(bounds.width, bounds.height));
  const container = document.createElement('div');
  container.setAttribute('aria-hidden', 'true');
  container.style.cssText = 'position:fixed;left:-100000px;top:0;pointer-events:none;';
  document.body.appendChild(container);
  // A render error of the scene (no error boundary off screen) rejects the export instead of leaving it waiting.
  let failed: (error: unknown) => void = () => undefined;
  const root = createRoot(container, { onUncaughtError: (error) => failed(error) });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const scene = map;
    const stage = await new Promise<Konva.Stage>((resolve, reject) => {
      failed = reject;
      timer = setTimeout(
        () => reject(new Error('The export scene did not render in time')),
        EXPORT_READY_MS,
      );
      root.render(
        <MindMapExportScene
          map={scene}
          topics={state.topics}
          bounds={bounds}
          transparent={options.transparent}
          missingImages={missing}
          onReady={resolve}
        />,
      );
    });
    // Rejects when the browser cannot encode the canvas.
    const blob = await stage.toBlob({
      x: 0,
      y: 0,
      width: bounds.width,
      height: bounds.height,
      pixelRatio: scale,
      mimeType: 'image/png',
    });
    return {
      blob,
      width: Math.floor(bounds.width * scale),
      height: Math.floor(bounds.height * scale),
      downscaled: scale < options.scale,
    };
  } finally {
    clearTimeout(timer);
    root.unmount();
    container.remove();
  }
}
