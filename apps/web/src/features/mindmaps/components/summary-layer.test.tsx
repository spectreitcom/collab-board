import { cleanup, render } from '@testing-library/react';
import Konva from 'konva';
import { Layer, Stage } from 'react-konva';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { fakeCanvasContext } from '../test-fixtures';
import { seedStructureTestMap, WHOLE_MAP } from '../structure-test-map';
import { SummaryLayer } from './summary-layer';

describe('SummaryLayer', () => {
  beforeAll(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(fakeCanvasContext);
  });
  afterAll(() => vi.restoreAllMocks());
  afterEach(cleanup);

  it('draws each summary bracket in the line style of its summary topic', () => {
    const map = seedStructureTestMap();
    render(
      <Stage width={400} height={400}>
        <Layer>
          <SummaryLayer map={map} view={WHOLE_MAP} />
        </Layer>
      </Stage>,
    );
    const bracket = Konva.stages.at(-1)!.findOne<Konva.Line>('.summary-bracket')!;
    expect(bracket.points()).toEqual(map.layout.summaries[0]!.bracket);
    const style = map.styles.get('s')!;
    expect(bracket.stroke()).toBe(style.lineColor);
    expect(bracket.strokeWidth()).toBe(style.lineWidth);
  });
});
