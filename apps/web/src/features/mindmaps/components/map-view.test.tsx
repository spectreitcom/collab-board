import { taperedOutline } from '@board/mindmap-engine';
import { cleanup, render } from '@testing-library/react';
import Konva from 'konva';
import { Layer, Stage } from 'react-konva';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { computeMapLayout, DEFAULT_APPEARANCE, type MapLayout } from '../model/use-layout';
import { BOARD, fakeCanvasContext, topic, uuid } from '../test-fixtures';
import { BranchLine } from './map-view';

const MAIN = uuid(1);
const SUB = uuid(2);

function mapWith(taperedBranches: boolean): MapLayout {
  const topics = {
    [BOARD]: topic(BOARD, null, 'a0', { title: 'Central' }),
    [MAIN]: topic(MAIN, BOARD, 'a0', { title: 'Main', side: 'RIGHT' }),
    [SUB]: topic(SUB, MAIN, 'a0', { title: 'Sub' }),
  };
  return computeMapLayout(topics, BOARD, new Set(), { ...DEFAULT_APPEARANCE, taperedBranches })!;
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
