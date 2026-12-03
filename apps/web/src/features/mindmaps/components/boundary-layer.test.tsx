import { cleanup, render } from '@testing-library/react';
import Konva from 'konva';
import { Layer, Stage } from 'react-konva';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { MAP_COLORS } from '../model/topic-theme';
import type { MapLayout } from '../model/use-layout';
import { useMindMapStore } from '../stores/mindmap-store';
import { boundary, fakeCanvasContext } from '../test-fixtures';
import { BoundaryLayer } from './boundary-layer';
import { seedStructureTestMap, WHOLE_MAP } from '../structure-test-map';

function draw(map: MapLayout): Konva.Stage {
  render(
    <Stage width={400} height={400}>
      <Layer>
        <BoundaryLayer map={map} view={WHOLE_MAP} />
      </Layer>
    </Stage>,
  );
  return Konva.stages.at(-1)!;
}

describe('BoundaryLayer', () => {
  beforeAll(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(fakeCanvasContext);
  });
  afterAll(() => vi.restoreAllMocks());
  afterEach(cleanup);

  it('draws the boundary outline around its members with the title at the top edge', () => {
    const map = seedStructureTestMap();
    const stage = draw(map);
    const geometry = map.layout.boundaries[0]!;
    const outline = stage.findOne<Konva.Rect>('.boundary-outline')!;
    expect(outline.getAncestors()[0]?.id()).toBe('g');
    expect(outline.getClientRect({ skipStroke: true })).toMatchObject({
      x: geometry.rect.x,
      y: geometry.rect.y,
      width: geometry.rect.width,
      height: geometry.rect.height,
    });
    expect(outline.stroke()).toBe(map.theme.accent);
    const title = stage.findOne<Konva.Text>('.boundary-title')!;
    expect(title.text()).toBe('Group');
    const box = title.getClientRect();
    expect(box.x + box.width / 2).toBeCloseTo(geometry.titleAnchor.x, 0);
    expect(box.y + box.height / 2).toBeCloseTo(geometry.titleAnchor.y, 0);
  });

  it('draws no title for an untitled boundary and highlights the selected one', () => {
    const map = seedStructureTestMap({
      structure: { boundaries: { g: boundary('g', 'a', ['a1']) } },
    });
    useMindMapStore.setState({ structureSelection: { kind: 'boundaries', id: 'g' } });
    const stage = draw(map);
    expect(stage.findOne('.boundary-title')).toBeUndefined();
    expect(stage.findOne<Konva.Rect>('.boundary-outline')!.stroke()).toBe(MAP_COLORS.selection);
  });
});
