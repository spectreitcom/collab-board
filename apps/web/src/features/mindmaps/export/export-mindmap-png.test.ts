import { THEMES } from '@board/mindmap-engine';
import Konva from 'konva';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';

import type * as AssetImageModule from '~/lib/assets/asset-image';

import { preloadAssetImages } from '~/lib/assets/asset-image';

import { MAP_COLORS } from '../model/topic-theme';
import { useMindMapStore } from '../stores/mindmap-store';
import { seedStructureTestMap } from '../structure-test-map';
import { BOARD, fakeCanvasContext, topic, uuid } from '../test-fixtures';
import {
  exportMindMapPng,
  IMAGE_WAIT_MS,
  MAX_EXPORT_SIDE,
  type MindMapPngOptions,
} from './export-mindmap-png';

vi.mock('~/lib/assets/asset-image', async (importOriginal) => {
  const actual = await importOriginal<typeof AssetImageModule>();
  return { ...actual, preloadAssetImages: vi.fn(actual.preloadAssetImages) };
});

/** What the stage held when it was encoded (the stage is destroyed right after). */
interface Encoded {
  config: Parameters<Konva.Stage['toBlob']>[0];
  topics: string[];
  brokenImages: number;
  boundaries: number;
  relationships: string[];
  brackets: number;
  backgroundFill: string | null;
  selectionStrokes: number;
}

let encoded: Encoded[] = [];
let toBlob: MockInstance<Konva.Stage['toBlob']>;

const OPTIONS: MindMapPngOptions = { scope: 'map', scale: 1, transparent: false, expandAll: true };

beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(fakeCanvasContext);
});

beforeEach(() => {
  encoded = [];
  useMindMapStore.getState().reset();
  // jsdom cannot encode a canvas: record the scene and hand back a fake PNG.
  toBlob = vi.spyOn(Konva.Stage.prototype, 'toBlob').mockImplementation(function (
    this: Konva.Stage,
    config,
  ) {
    const background = this.findOne<Konva.Rect>('.export-background');
    encoded.push({
      config,
      topics: this.find('.topic').map((node) => node.id()),
      brokenImages: this.find('.broken-image').length,
      boundaries: this.find('.boundary').length,
      relationships: this.find<Konva.Arrow>('.relationship-line').map(
        (line) => line.stroke() as string,
      ),
      brackets: this.find('.summary-bracket').length,
      backgroundFill: background ? (background.fill() as string) : null,
      selectionStrokes: this.find((node: Konva.Node) => {
        return node instanceof Konva.Shape && node.stroke() === MAP_COLORS.selection;
      }).length,
    });
    const blob = new Blob(['png'], { type: 'image/png' });
    config?.callback?.(blob);
    return Promise.resolve(blob);
  });
});

afterEach(() => {
  vi.useRealTimers();
  toBlob.mockRestore();
});

describe('exportMindMapPng', () => {
  it('waits for topic images at most IMAGE_WAIT_MS, then draws the missing-image placeholder', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    seedStructureTestMap();
    const pictured = 'a1';
    useMindMapStore.setState((state) => ({
      topics: {
        ...state.topics,
        [pictured]: { ...state.topics[pictured]!, image: { assetId: uuid(99), width: 120 } },
      },
    }));
    // The image never loads (an asset of another board after a duplicate, a stalled request).
    vi.mocked(preloadAssetImages).mockReturnValueOnce(new Promise<void>(() => undefined));

    let settled = false;
    const pending = exportMindMapPng(OPTIONS).finally(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(IMAGE_WAIT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    vi.useRealTimers();
    const result = await pending;

    expect(result).not.toBeNull();
    expect(result!.blob.size).toBeGreaterThan(0);
    expect(encoded).toHaveLength(1);
    expect(encoded[0]!.topics).toContain(pictured);
    expect(encoded[0]!.brokenImages).toBe(1);
  });

  it('draws every topic, boundary, summary bracket and relationship on the theme background', async () => {
    seedStructureTestMap();
    const result = await exportMindMapPng(OPTIONS);
    expect(result).not.toBeNull();
    const scene = encoded[0]!;
    expect(new Set(scene.topics)).toEqual(new Set([BOARD, 'a', 'a1', 'a2', 's', 'b', 'b1', 'f']));
    expect(scene.boundaries).toBe(1);
    expect(scene.brackets).toBe(1);
    expect(scene.relationships).toHaveLength(1);
    expect(scene.backgroundFill).toBe(THEMES.default.background);
    // The whole picture, at the requested scale.
    expect(scene.config).toMatchObject({ x: 0, y: 0, pixelRatio: 1, mimeType: 'image/png' });
    expect(scene.config?.width).toBe(result!.width);
    expect(scene.config?.height).toBe(result!.height);
  });

  it('leaves the background out when transparent, and never draws selection highlights', async () => {
    seedStructureTestMap();
    useMindMapStore.setState({
      selection: ['a1', 'b'],
      primary: 'a1',
      structureSelection: { kind: 'relationships', id: 'r' },
    });
    await exportMindMapPng({ ...OPTIONS, transparent: true });
    useMindMapStore.setState({ structureSelection: { kind: 'boundaries', id: 'g' } });
    await exportMindMapPng(OPTIONS);
    expect(encoded[0]!.backgroundFill).toBeNull();
    expect(encoded[0]!.relationships).toEqual([THEMES.default.accent]);
    expect(encoded[0]!.selectionStrokes).toBe(0);
    expect(encoded[1]!.selectionStrokes).toBe(0);
  });

  it('shows folded branches as on the map, unless expandAll unfolds them', async () => {
    seedStructureTestMap();
    useMindMapStore.setState({ collapsed: new Set(['a']) });
    await exportMindMapPng({ ...OPTIONS, expandAll: false });
    await exportMindMapPng({ ...OPTIONS, expandAll: true });
    expect(encoded[0]!.topics).not.toContain('a1');
    expect(encoded[0]!.topics).toContain('a');
    expect(encoded[1]!.topics).toEqual(expect.arrayContaining(['a1', 'a2', 's']));
  });

  it('reduces the resolution when bounds × scale exceed MAX_EXPORT_SIDE', async () => {
    seedStructureTestMap();
    useMindMapStore.setState((state) => ({
      topics: {
        ...state.topics,
        far: topic('far', null, 'a1', { title: 'Far', floatingPosition: { x: 6_000, y: 0 } }),
      },
    }));
    const result = await exportMindMapPng({ ...OPTIONS, scale: 2 });
    expect(result!.downscaled).toBe(true);
    expect(Math.max(result!.width, result!.height)).toBeLessThanOrEqual(MAX_EXPORT_SIDE);
    expect(encoded[0]!.config?.pixelRatio).toBeLessThan(2);

    const fits = await exportMindMapPng({ ...OPTIONS, scale: 1 });
    expect(fits!.downscaled).toBe(false);
  });

  it('exports the selected branch with its summary and boundary, without relationships leaving it', async () => {
    seedStructureTestMap();
    const map = await exportMindMapPng(OPTIONS);
    useMindMapStore.setState({ selection: ['a'], primary: 'a' });
    const branch = await exportMindMapPng({ ...OPTIONS, scope: 'branch' });

    expect(branch).not.toBeNull();
    expect(branch!.width).toBeLessThan(map!.width);
    expect(branch!.height).toBeLessThan(map!.height);
    const scene = encoded[1]!;
    expect(new Set(scene.topics)).toEqual(new Set(['a', 'a1', 'a2', 's']));
    expect(scene.boundaries).toBe(1);
    expect(scene.brackets).toBe(1);
    // A1 → Loose leaves the branch.
    expect(scene.relationships).toHaveLength(0);
  });

  it('has nothing to export for a branch without a selection', async () => {
    seedStructureTestMap();
    await expect(exportMindMapPng({ ...OPTIONS, scope: 'branch' })).resolves.toBeNull();
    expect(encoded).toHaveLength(0);
  });
});
