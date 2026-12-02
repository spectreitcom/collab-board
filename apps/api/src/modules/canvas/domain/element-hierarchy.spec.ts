import { type HierarchyNode, hierarchyViolation, unknownAncestors } from './element-hierarchy';
import { MAX_NESTING_DEPTH } from './element-rules';

const node = (id: string, type: HierarchyNode['type'], parentId: string | null): HierarchyNode => ({
  id,
  type,
  parentId,
  deleted: false,
});

function lookupOf(nodes: HierarchyNode[]) {
  const map = new Map(nodes.map((n) => [n.id, n]));
  return (id: string) => map.get(id);
}

describe('element hierarchy rules', () => {
  it('accepts top-level elements and members of groups inside frames', () => {
    const frame = node('f', 'FRAME', null);
    const group = node('g', 'GROUP', 'f');
    const lookup = lookupOf([frame, group]);
    expect(hierarchyViolation(node('a', 'STICKY_NOTE', null), lookup)).toBeNull();
    expect(hierarchyViolation(node('a', 'STICKY_NOTE', 'g'), lookup)).toBeNull();
  });

  it('rejects nested frames, non-container parents, cycles and deep nesting', () => {
    const lookup = lookupOf([node('f', 'FRAME', null), node('s', 'RECTANGLE', null)]);
    expect(hierarchyViolation(node('f2', 'FRAME', 'f'), lookup)).toMatchObject({ kind: 'invalid' });
    expect(hierarchyViolation(node('a', 'TEXT', 's'), lookup)).toMatchObject({ kind: 'invalid' });
    const cycle = lookupOf([node('g1', 'GROUP', 'g2'), node('g2', 'GROUP', 'g1')]);
    expect(hierarchyViolation(node('g1', 'GROUP', 'g2'), cycle)).toMatchObject({
      kind: 'invalid',
      message: expect.stringContaining('Circular') as string,
    });
    const chain = Array.from({ length: MAX_NESTING_DEPTH + 1 }, (_, i) =>
      node(`g${i}`, 'GROUP', i === 0 ? null : `g${i - 1}`),
    );
    expect(
      hierarchyViolation(node('a', 'TEXT', `g${MAX_NESTING_DEPTH}`), lookupOf(chain)),
    ).toMatchObject({ kind: 'invalid' });
  });

  it('reports missing or deleted parents and lists ancestors still to load', () => {
    const deleted = { ...node('g', 'GROUP', null), deleted: true };
    expect(hierarchyViolation(node('a', 'TEXT', 'g'), lookupOf([deleted]))).toEqual({
      kind: 'missing-parent',
      parentId: 'g',
    });
    const lookup = lookupOf([node('g', 'GROUP', 'f')]);
    expect(unknownAncestors(node('a', 'TEXT', 'g'), lookup)).toEqual(['f']);
    expect(unknownAncestors(node('a', 'TEXT', null), lookup)).toEqual([]);
  });
});
