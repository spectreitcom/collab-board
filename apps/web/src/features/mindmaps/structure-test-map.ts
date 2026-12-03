import type { MindMapTopic } from '@board/contracts';

import type { MindMapStructure } from './model/structure';
import {
  computeMapLayout,
  DEFAULT_APPEARANCE,
  type MapAppearance,
  type MapLayout,
} from './model/use-layout';
import { useMindMapStore } from './stores/mindmap-store';
import { BOARD, boundary, relationship, SESSION, summary, topic } from './test-fixtures';

/**
 * Test map for the structure layers: Central → Alpha (A1, A2, summary topic Sum over A1..A2), Beta (B1); a floating
 * topic Loose; a relationship A1 → Loose labelled "depends on", a boundary "Group" over A1..A2.
 *
 * Side effect: seeds the global mind map store with these topics and structure objects (selection cleared), so layer
 * components reading the store match the returned layout.
 */
export function seedStructureTestMap(
  options: {
    collapsed?: readonly string[];
    structure?: Partial<MindMapStructure>;
    appearance?: Partial<MapAppearance>;
  } = {},
): MapLayout {
  const list: MindMapTopic[] = [
    topic(BOARD, null, 'a0', { title: 'Central' }),
    topic('a', BOARD, 'a0', { side: 'RIGHT', title: 'Alpha' }),
    topic('a1', 'a', 'a0', { title: 'A1' }),
    topic('a2', 'a', 'a1', { title: 'A2' }),
    topic('s', 'a', 'a2', { title: 'Sum', summaryId: 'sum' }),
    topic('b', BOARD, 'a1', { side: 'LEFT', title: 'Beta' }),
    topic('b1', 'b', 'a0', { title: 'B1' }),
    topic('f', null, 'a0', { title: 'Loose', floatingPosition: { x: 0, y: 300 } }),
  ];
  const topics = Object.fromEntries(list.map((t) => [t.id, t]));
  const structure: MindMapStructure = {
    relationships: { r: relationship('r', 'a1', 'f', { label: 'depends on' }) },
    boundaries: { g: boundary('g', 'a', ['a1', 'a2'], { title: 'Group' }) },
    summaries: { sum: summary('sum', 'a', ['a1', 'a2'], 's') },
    ...options.structure,
  };
  useMindMapStore.setState({
    session: SESSION,
    topics,
    ...structure,
    selection: [],
    primary: null,
    structureSelection: null,
    editing: null,
  });
  return computeMapLayout(
    topics,
    BOARD,
    new Set(options.collapsed ?? []),
    { ...DEFAULT_APPEARANCE, ...options.appearance },
    () => undefined,
    structure,
  )!;
}

/** A view rect covering the whole test map. */
export const WHOLE_MAP = { x: -10_000, y: -10_000, width: 20_000, height: 20_000 };
