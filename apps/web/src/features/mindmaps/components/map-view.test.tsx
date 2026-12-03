import { taperedOutline } from '@board/mindmap-engine';
import { cleanup, render, screen } from '@testing-library/react';
import Konva from 'konva';
import { Layer, Stage } from 'react-konva';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { computeMapLayout, DEFAULT_APPEARANCE, type MapLayout } from '../model/use-layout';
import { BOARD, fakeCanvasContext, topic, uuid } from '../test-fixtures';
import { useMapViewportStore } from '../stores/map-viewport-store';
import { BranchLine, MapView } from './map-view';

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
