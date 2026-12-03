import { taperedOutline } from '@board/mindmap-engine';
import { act, cleanup, render, screen } from '@testing-library/react';
import Konva from 'konva';
import { Layer, Stage } from 'react-konva';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { branchLineBounds } from '../model/branch-line';
import { computeMapLayout, DEFAULT_APPEARANCE, type MapLayout } from '../model/use-layout';
import { BOARD, fakeCanvasContext, SESSION, topic, uuid } from '../test-fixtures';
import { useMapViewportStore } from '../stores/map-viewport-store';
import { useMindMapStore } from '../stores/mindmap-store';
import { BranchLine, MapView } from './map-view';
import { seedStructureTestMap } from '../structure-test-map';

const MAIN = uuid(1);
const SUB = uuid(2);

function mapWith(
  taperedBranches: boolean,
  appearance: Partial<typeof DEFAULT_APPEARANCE> = {},
): MapLayout {
  const topics = {
    [BOARD]: topic(BOARD, null, 'a0', { title: 'Central' }),
    [MAIN]: topic(MAIN, BOARD, 'a0', { title: 'Main', side: 'RIGHT' }),
    [SUB]: topic(SUB, MAIN, 'a0', { title: 'Sub' }),
  };
  return computeMapLayout(topics, BOARD, new Set(), {
    ...DEFAULT_APPEARANCE,
    ...appearance,
    taperedBranches,
  })!;
}

function renderLine(map: MapLayout, to: string): Konva.Line {
  const connector = map.layout.connectors.find((c) => c.to === to)!;
  render(
    <Stage width={400} height={400}>
      <Layer>
        <BranchLine map={map} connector={connector} />
      </Layer>
    </Stage>,
  );
  return Konva.stages.at(-1)!.findOne<Konva.Line>('Line')!;
}

describe('BranchLine', () => {
  beforeAll(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(fakeCanvasContext);
  });
  afterAll(() => vi.restoreAllMocks());
  afterEach(cleanup);

  it('draws a root → main line as a filled shape tapering from 3× to 1× the line width', () => {
    const map = mapWith(true);
    const style = map.styles.get(MAIN)!;
    const line = renderLine(map, MAIN);
    const connector = map.layout.connectors.find((c) => c.to === MAIN)!;
    expect(line.closed()).toBe(true);
    expect(line.fill()).toBe(style.lineColor);
    expect(line.points()).toEqual(taperedOutline(connector, 3 * style.lineWidth, style.lineWidth));
  });

  it('keeps deeper lines and untapered maps stroked with the resolved line width', () => {
    const tapered = mapWith(true);
    const deeper = renderLine(tapered, SUB);
    expect(deeper.closed()).toBe(false);
    expect(deeper.strokeWidth()).toBe(tapered.styles.get(SUB)!.lineWidth);
    cleanup();

    const plain = mapWith(false);
    const root = renderLine(plain, MAIN);
    expect(root.closed()).toBe(false);
    expect(root.stroke()).toBe(plain.styles.get(MAIN)!.lineColor);
    expect(root.strokeWidth()).toBe(plain.styles.get(MAIN)!.lineWidth);
  });

  it('culls a tapered line by its outline, which reaches up to 1.5× the line width beyond its points', () => {
    const bounds = (points: readonly number[]) => {
      const xs = points.filter((_, i) => i % 2 === 0);
      const ys = points.filter((_, i) => i % 2 === 1);
      return {
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minY: Math.min(...ys),
        maxY: Math.max(...ys),
      };
    };
    const contains = (
      rect: { x: number; y: number; width: number; height: number },
      points: readonly number[],
    ) => {
      const b = bounds(points);
      return (
        rect.x <= b.minX + 1e-9 &&
        rect.y <= b.minY + 1e-9 &&
        rect.x + rect.width >= b.maxX - 1e-9 &&
        rect.y + rect.height >= b.maxY - 1e-9
      );
    };
    const map = mapWith(true, { lineStyle: 'STRAIGHT' });
    const connector = map.layout.connectors.find((c) => c.to === MAIN)!;
    const width = map.styles.get(MAIN)!.lineWidth;
    const rect = branchLineBounds(map, connector);
    expect(contains(rect, taperedOutline(connector, 3 * width, width))).toBe(true);
    expect(contains(rect, connector.points)).toBe(true);
    // A straight root → main line: the outline is 3× the width thick at the root.
    const points = bounds(connector.points);
    expect(rect.height).toBeGreaterThan(points.maxY - points.minY + 1.5 * width);

    // Stroked lines keep the bounds of their points.
    const sub = map.layout.connectors.find((c) => c.to === SUB)!;
    const subRect = branchLineBounds(map, sub);
    const subPoints = bounds(sub.points);
    expect(subRect).toEqual({
      x: subPoints.minX,
      y: subPoints.minY,
      width: subPoints.maxX - subPoints.minX,
      height: subPoints.maxY - subPoints.minY,
    });
  });
});

describe('MapView background', () => {
  beforeAll(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(fakeCanvasContext);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
  });
  afterAll(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  afterEach(cleanup);

  it('gives the container the theme colour and the pattern, also after a theme change at the same viewport', () => {
    useMapViewportStore.setState({ viewport: { x: 10, y: 20, zoom: 1 } });
    const light = mapWith(false, { theme: 'default', backgroundPattern: 'GRID' });
    const { rerender } = render(<MapView map={light} />);
    const container = screen.getByTestId('mindmap-canvas');
    expect(container.style.backgroundImage).toContain('linear-gradient');
    expect(container.style.backgroundSize).toBe('24px 24px');
    expect(container.style.backgroundPosition).toBe('10px 20px');

    const dark = mapWith(false, { theme: 'dark', backgroundPattern: 'GRID' });
    rerender(<MapView map={dark} />);
    expect(container.style.backgroundColor).not.toBe('');
    expect(container.style.backgroundImage).toContain('linear-gradient');
    expect(container.style.backgroundSize).toBe('24px 24px');
    expect(container.style.backgroundPosition).toBe('10px 20px');
  });
});

describe('MapView title editor', () => {
  beforeAll(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(fakeCanvasContext);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
  });
  afterAll(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    useMindMapStore.setState({ topics: {}, editing: null });
  });
  afterEach(cleanup);

  it.each(['LEFT', 'RIGHT'] as const)(
    'covers the whole content width of a %s-aligned topic wider than its title',
    (textAlign) => {
      useMapViewportStore.setState({ viewport: { x: 0, y: 0, zoom: 1 } });
      const topics = {
        [BOARD]: topic(BOARD, null, 'a0', { title: 'Central' }),
        [MAIN]: topic(MAIN, BOARD, 'a0', {
          title: 'Main',
          side: 'RIGHT',
          image: { assetId: BOARD, width: 200 },
          style: { textAlign },
        }),
      };
      const map = computeMapLayout(topics, BOARD, new Set(), DEFAULT_APPEARANCE)!;
      useMindMapStore.setState({ topics, editing: { id: MAIN } });
      render(<MapView map={map} />);
      const box = map.layout.boxes.get(MAIN)!;
      const image = map.contents.get(MAIN)!.image!;
      const padding = map.contents.get(MAIN)!.font.size * 0.75;
      const textarea = screen.getByTestId<HTMLTextAreaElement>('topic-editor');
      expect(textarea.style.textAlign).toBe(textAlign.toLowerCase());
      expect(parseFloat(textarea.style.left)).toBeCloseTo(box.x + image.x - Math.round(padding));
      expect(parseFloat(textarea.style.width)).toBeCloseTo(image.width + 2 * Math.round(padding));
    },
  );
});

describe('MapView structure', () => {
  beforeAll(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(fakeCanvasContext);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700);
  });
  afterAll(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    useMindMapStore.setState({ topics: {}, editing: null, structureSelection: null });
  });
  afterEach(cleanup);

  const press = (node: Konva.Node) =>
    act(() => {
      node.fire(
        'pointerdown',
        { evt: { button: 0, shiftKey: false, clientX: 5, clientY: 5 } },
        true,
      );
      window.dispatchEvent(new MouseEvent('pointerup'));
    });

  /** Index of the layer holding the first node matching `selector`. */
  const layerOf = (stage: Konva.Stage, selector: string) =>
    stage.getLayers().indexOf(stage.findOne(selector)!.getLayer()!);

  it('draws boundaries under the topics, relationships above the branch lines, floating and summary topics', () => {
    const map = seedStructureTestMap();
    useMapViewportStore.setState({ viewport: { x: 500, y: 350, zoom: 1 } });
    render(<MapView map={map} />);
    const stage = Konva.stages.at(-1)!;
    expect(layerOf(stage, '.boundary')).toBeLessThan(layerOf(stage, '.topic'));
    expect(layerOf(stage, '.summary-bracket')).toBeLessThan(layerOf(stage, '.relationship'));
    const relationship = stage.findOne('.relationship')!;
    const topicNode = stage.findOne('.topic')!;
    // In the topics layer, under every topic box.
    expect(relationship.getLayer()).toBe(topicNode.getLayer());
    expect(relationship.zIndex()).toBeLessThan(topicNode.zIndex());
    expect(stage.findOne('#f')?.hasName('topic')).toBe(true);
    expect(stage.findOne('#s')?.hasName('topic')).toBe(true);
  });

  it('selects a relationship or a boundary by click, also on a read-only map', () => {
    const map = seedStructureTestMap();
    useMindMapStore.setState({ session: { ...SESSION, canEdit: false } });
    render(<MapView map={map} />);
    const stage = Konva.stages.at(-1)!;

    press(stage.findOne('.relationship-line')!);
    expect(useMindMapStore.getState().structureSelection).toEqual({
      kind: 'relationships',
      id: 'r',
    });
    expect(useMindMapStore.getState().selection).toEqual([]);

    press(stage.findOne('.boundary-outline')!);
    expect(useMindMapStore.getState().structureSelection).toEqual({ kind: 'boundaries', id: 'g' });

    press(stage);
    expect(useMindMapStore.getState().structureSelection).toBeNull();
  });
});
