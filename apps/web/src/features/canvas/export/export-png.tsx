import type { CanvasElement } from '@board/contracts';
import { boundingRect, type Rect, rectsIntersect, unionRects } from '@board/canvas-engine';
import type Konva from 'konva';
import { createRoot } from 'react-dom/client';

import { preloadAssetImages } from '~/lib/assets/asset-image';

import { connectorLabelRects } from '../components/elements/connector-drawing';
import { toBox } from '../model/element-model';
import { withDescendants } from '../model/hierarchy';
import { useCanvasStore, useSelectionStore } from '../stores';
import { ExportScene } from './export-scene';

/** Spec 18 export options (MVP: PNG rendered by the frontend canvas engine). */
export interface PngExportOptions {
  /** `frame`: the area of the selected frame (spec 23 "Frame-based exports"). */
  scope: 'board' | 'selection' | 'frame';
  /** Resolution multiplier (1× = one pixel per board unit). */
  scale: number;
  transparent: boolean;
}

export interface PngExport {
  blob: Blob;
  width: number;
  height: number;
  /** The requested resolution was reduced to stay within browser canvas limits. */
  downscaled: boolean;
}

/** Longest side of the exported image (browsers fail on larger canvases). */
export const MAX_EXPORT_SIDE = 8_192;
const PADDING = 24;

/** The single selected frame, if any. */
export function selectedFrame(): CanvasElement | null {
  const { elements } = useCanvasStore.getState();
  const ids = useSelectionStore.getState().selectedIds;
  const element = ids.length === 1 ? elements[ids[0]!] : undefined;
  return element?.type === 'FRAME' ? element : null;
}

/**
 * Elements to export, bottom to top (invisible elements are skipped). A selection includes the members of selected
 * groups and frames; a frame export takes everything that overlaps the frame (it is cropped to the frame).
 */
export function exportElements(scope: PngExportOptions['scope']): CanvasElement[] {
  const { elements, order } = useCanvasStore.getState();
  const frame = scope === 'frame' ? selectedFrame() : null;
  if (frame) {
    const area = boundingRect(toBox(frame));
    return order
      .map((id) => elements[id]!)
      .filter(
        (e) => e.visible && e.type !== 'GROUP' && rectsIntersect(area, boundingRect(toBox(e))),
      );
  }
  const selected = withDescendants(elements, useSelectionStore.getState().selectedIds);
  return order
    .map((id) => elements[id]!)
    .filter((e) => e.visible && e.type !== 'GROUP' && (scope === 'board' || selected.has(e.id)));
}

export function exportBounds(
  elements: readonly CanvasElement[],
  frame: CanvasElement | null = null,
): Rect | null {
  if (frame) return boundingRect(toBox(frame));
  const all = useCanvasStore.getState().elements;
  // Connector labels may stick out of the route's box.
  const bounds = unionRects(
    elements.flatMap((e) => [
      boundingRect(toBox(e)),
      ...(e.type === 'CONNECTOR' ? connectorLabelRects(e, all) : []),
    ]),
  );
  if (!bounds) return null;
  return {
    x: bounds.x - PADDING,
    y: bounds.y - PADDING,
    width: bounds.width + PADDING * 2,
    height: bounds.height + PADDING * 2,
  };
}

/**
 * Renders the board (or the selection) off screen — every element, unlike the viewport which only mounts visible ones —
 * and encodes it as PNG. Images are loaded first so they appear in the export.
 */
export async function exportPng(options: PngExportOptions): Promise<PngExport | null> {
  const elements = exportElements(options.scope);
  const bounds = exportBounds(elements, options.scope === 'frame' ? selectedFrame() : null);
  if (!bounds) return null;

  await preloadAssetImages(
    elements.flatMap((e) => {
      if (e.type === 'IMAGE') return [e.properties.assetId];
      if (e.type === 'LINK' && e.properties.imageAssetId) return [e.properties.imageAssetId];
      return [];
    }),
  );

  const maxScale = MAX_EXPORT_SIDE / Math.max(bounds.width, bounds.height);
  const scale = Math.min(options.scale, maxScale);
  const container = document.createElement('div');
  container.setAttribute('aria-hidden', 'true');
  container.style.cssText = 'position:fixed;left:-100000px;top:0;pointer-events:none;';
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    const stage = await new Promise<Konva.Stage>((resolve) => {
      root.render(
        <ExportScene
          ids={elements.map((e) => e.id)}
          bounds={bounds}
          transparent={options.transparent}
          onReady={resolve}
        />,
      );
    });
    stage.draw();
    const blob = await new Promise<Blob>((resolve, reject) => {
      void stage.toBlob({
        pixelRatio: scale,
        mimeType: 'image/png',
        callback: (result) => (result ? resolve(result) : reject(new Error('Export failed'))),
      });
    });
    return {
      blob,
      width: Math.round(bounds.width * scale),
      height: Math.round(bounds.height * scale),
      downscaled: scale < options.scale,
    };
  } finally {
    root.unmount();
    container.remove();
  }
}

/** Starts a browser download of the blob. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** File name from the board name (characters not allowed in file names removed). */
export function exportFileName(boardName: string): string {
  // Characters not allowed in file names, and control characters (U+0000–U+001F).
  const base =
    boardName
      // eslint-disable-next-line no-control-regex
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'board';
  return `${base.slice(0, 100)}.png`;
}
