import { describe, expect, it } from 'vitest';

import { buildTree, visibleTree } from '../tree.js';
import type { TopicNode } from '../types.js';
import { layoutMindMap } from './index.js';

function node(id: string, parentId: string | null, width = 80, height = 20): TopicNode {
  return { id, parentId, orderKey: id, side: null, width, height };
}

const nodes = [node('r', null, 100, 40), node('a', 'r'), node('b', 'r'), node('a1', 'a')];

describe('relationships', () => {
  it('runs between the nearest edge midpoints with the control offsets added', () => {
    const tree = buildTree(nodes.slice(0, 3), 'r', {
      relationships: [
        {
          id: 'rel',
          fromTopicId: 'a',
          toTopicId: 'b',
          controls: [
            { dx: 10, dy: 0 },
            { dx: 10, dy: 0 },
          ],
        },
      ],
    });
    // a: (106, -26) 80×20, b: (106, 6) 80×20 — a's bottom edge faces b's top edge.
    expect(layoutMindMap(tree, 'LOGIC_RIGHT').relationships).toEqual([
      {
        id: 'rel',
        points: [146, -6, 156, -6, 156, 6, 146, 6],
        labelAt: { x: 153.5, y: 0 },
        dashed: false,
      },
    ]);
  });

  it('is dashed and starts at the nearest visible ancestor of a folded-away endpoint', () => {
    const tree = buildTree(nodes, 'r', {
      relationships: [
        {
          id: 'rel',
          fromTopicId: 'a1',
          toTopicId: 'b',
          controls: [
            { dx: 0, dy: 0 },
            { dx: 0, dy: 0 },
          ],
        },
      ],
    });
    const result = layoutMindMap(visibleTree(tree, new Set(['a'])), 'LOGIC_RIGHT');
    const a = result.boxes.get('a')!;
    const [relationship] = result.relationships;
    expect(relationship!.dashed).toBe(true);
    // From a's bottom edge midpoint (b is below a).
    expect(relationship!.points.slice(0, 2)).toEqual([a.x + a.width / 2, a.y + a.height]);
  });
});
