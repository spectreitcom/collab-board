/*
 * W0 benchmarks (docs/superpowers/plans/2026-12-07-canvas-engine-wasm.md): the canvas-engine calls made per pointer,
 * wheel or drag event, at board sizes of 1k / 5k / 20k elements. Run with `pnpm --filter @board/canvas-engine bench`.
 */
import { describe, test } from 'vitest';

import {
  boundingRect,
  connectorRoute,
  cullRegion,
  cullTargets,
  idsInRect,
  rectsIntersect,
  resolveConnector,
  SceneIndex,
  snapToElements,
  topmostHit,
  type Box,
  type ConnectorEnd,
  type HitTarget,
  type Rect,
} from '../dist/index.js';

import { board, SCREEN, type StoredElement } from './fixtures.js';

const SIZES = [1_000, 5_000, 20_000] as const;

const toBox = (e: StoredElement): Box => ({
  x: e.x,
  y: e.y,
  width: e.width,
  height: e.height,
  rotation: e.rotation,
});

for (const n of SIZES) {
  const elements = board(n);
  const targets: HitTarget[] = elements.map((e) => ({ id: e.id, box: toBox(e), shape: e.shape }));
  const viewports = Array.from({ length: 64 }, (_, i) => ({
    x: Math.cos(i / 10) * 2_000,
    y: Math.sin(i / 10) * 2_000,
    zoom: 0.25 + (i % 8) * 0.25,
  }));
  let frame = 0;
  const nextViewport = () => viewports[frame++ % viewports.length]!;

  const index = SceneIndex.from(targets);

  // element-drag.ts: candidates are the elements in the visible region; snap runs per drag move.
  const region: Rect = { x: -2_400, y: -1_600, width: 4_800, height: 3_200 };
  const others = targets.map((t) => boundingRect(t.box)).filter((r) => rectsIntersect(r, region));

  // connectors.ts: every connector re-routed when the scene changes (≈ one connector per two elements).
  const ends: [ConnectorEnd, ConnectorEnd][] = [];
  for (let i = 0; i + 1 < targets.length; i += 2) {
    ends.push([
      { box: targets[i]!.box, anchor: 'auto', point: { x: 0, y: 0 } },
      { box: targets[i + 1]!.box, anchor: 'auto', point: { x: 0, y: 0 } },
    ]);
  }

  describe(`${n} elements`, () => {
    test('hot paths', async ({ bench }) => {
      await bench.compare(
        // elements-layer.tsx: on every viewport change — build targets from the store, then cull.
        bench('viewport change: build targets + cullTargets', () => {
          const built = elements.map((e) => ({ id: e.id, box: toBox(e) }));
          cullTargets(built, cullRegion(nextViewport(), SCREEN));
        }),
        bench('cullTargets only (prebuilt targets)', () => {
          cullTargets(targets, cullRegion(nextViewport(), SCREEN));
        }),
        // select-tool.ts: marquee over roughly one screen.
        // elements-layer.tsx after the TS optimisation: index built once per scene change, culled per viewport event.
        bench('SceneIndex.cull (prebuilt index)', () => {
          index.cull(cullRegion(nextViewport(), SCREEN));
        }),
        bench('SceneIndex.from (per scene change)', () => {
          SceneIndex.from(elements.map((e) => ({ id: e.id, box: toBox(e) })));
        }),
        bench('idsInRect (marquee)', () => {
          const viewport = nextViewport();
          idsInRect({ x: -viewport.x, y: -viewport.y, width: 1600, height: 900 }, targets);
        }),
        bench('topmostHit (pointer)', () => {
          const viewport = nextViewport();
          topmostHit({ x: viewport.x, y: viewport.y }, targets, 4);
        }),
        bench(`snapToElements (drag, ${others.length} candidates)`, () => {
          const i = frame++ % 64;
          snapToElements({ x: i * 7 - 200, y: i * 5 - 150, width: 180, height: 90 }, others, 6);
        }),
        bench(`route all connectors (orthogonal, ${ends.length})`, () => {
          for (const [source, target] of ends) {
            connectorRoute(resolveConnector(source, target), 'orthogonal');
          }
        }),
      );
    });
  });
}
