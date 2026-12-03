import { cleanup, render } from '@testing-library/react';
import Konva from 'konva';
import { Layer, Stage } from 'react-konva';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { MAP_COLORS } from '../model/topic-theme';
import type { MapLayout } from '../model/use-layout';
import { useMindMapStore } from '../stores/mindmap-store';
import { fakeCanvasContext, relationship } from '../test-fixtures';
import { RelationshipLayer } from './relationship-layer';
import { seedStructureTestMap, WHOLE_MAP } from '../structure-test-map';

function draw(map: MapLayout): Konva.Stage {
  render(
    <Stage width={400} height={400}>
      <Layer>
        <RelationshipLayer map={map} view={WHOLE_MAP} />
      </Layer>
    </Stage>,
  );
  return Konva.stages.at(-1)!;
}

describe('RelationshipLayer', () => {
  beforeAll(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(fakeCanvasContext);
  });
  afterAll(() => vi.restoreAllMocks());
  afterEach(cleanup);

  it('draws each relationship as a curved arrow in the theme accent, with its label at the middle', () => {
    const map = seedStructureTestMap();
    const stage = draw(map);
    const curve = map.layout.relationships[0]!;
    const line = stage.findOne<Konva.Arrow>('.relationship-line')!;
    expect(line.getAncestors()[0]?.id()).toBe('r');
    expect(line.points()).toEqual(curve.points);
    expect(line.bezier()).toBe(true);
    expect(line.stroke()).toBe(map.theme.accent);
    expect(line.dash() ?? []).toEqual([]);
    expect(line.pointerAtEnding()).toBe(true);
    expect(line.pointerAtBeginning()).toBe(false);
    const label = stage.findOne<Konva.Text>('.relationship-label')!;
    expect(label.text()).toBe('depends on');
    const box = label.getClientRect();
    expect(box.x + box.width / 2).toBeCloseTo(curve.labelAt.x, 0);
    expect(box.y + box.height / 2).toBeCloseTo(curve.labelAt.y, 0);
  });

  it('draws arrowheads as configured and no label when it is empty', () => {
    const map = seedStructureTestMap({
      structure: {
        relationships: {
          r: relationship('r', 'a1', 'f', { startArrow: 'ARROW', endArrow: 'NONE' }),
        },
      },
    });
    const stage = draw(map);
    const line = stage.findOne<Konva.Arrow>('.relationship-line')!;
    expect(line.pointerAtBeginning()).toBe(true);
    expect(line.pointerAtEnding()).toBe(false);
    expect(stage.findOne('.relationship-label')).toBeUndefined();
  });

  it('draws a relationship to a topic hidden by folding dashed', () => {
    const map = seedStructureTestMap({ collapsed: ['a'] });
    const line = draw(map).findOne<Konva.Arrow>('.relationship-line')!;
    expect(line.dash().length).toBeGreaterThan(0);
  });

  it('scales the curve width with the map line width setting', () => {
    const normal = draw(seedStructureTestMap()).findOne<Konva.Arrow>('.relationship-line')!;
    expect(normal.strokeWidth()).toBe(2);
    cleanup();
    const thick = draw(seedStructureTestMap({ appearance: { lineWidth: 'THICK' } }));
    expect(thick.findOne<Konva.Arrow>('.relationship-line')!.strokeWidth()).toBeCloseTo(3.2);
  });

  it('highlights the selected relationship', () => {
    const map = seedStructureTestMap();
    useMindMapStore.setState({ structureSelection: { kind: 'relationships', id: 'r' } });
    const line = draw(map).findOne<Konva.Arrow>('.relationship-line')!;
    expect(line.stroke()).toBe(MAP_COLORS.selection);
  });

  it('culls relationships outside the view', () => {
    const map = seedStructureTestMap();
    render(
      <Stage width={400} height={400}>
        <Layer>
          <RelationshipLayer map={map} view={{ x: 50_000, y: 50_000, width: 10, height: 10 }} />
        </Layer>
      </Stage>,
    );
    expect(Konva.stages.at(-1)!.findOne('.relationship')).toBeUndefined();
  });
});
