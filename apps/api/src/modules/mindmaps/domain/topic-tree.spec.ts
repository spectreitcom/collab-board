import { TopicTree } from './topic-tree';

const live = (id: string) => ({ id, deletedAt: null });
const dead = (id: string) => ({ id, deletedAt: new Date() });

describe('TopicTree', () => {
  it('reattaches to the nearest live ancestor', () => {
    expect(TopicTree.resolveParent('B', [dead('B'), dead('A'), live('root')])).toEqual({
      parentId: 'root',
      reattached: true,
    });
  });

  it('keeps a live requested parent', () => {
    expect(TopicTree.resolveParent('B', [live('B'), live('A'), live('root')])).toEqual({
      parentId: 'B',
      reattached: false,
    });
  });

  it('detects cycles', () => {
    expect(TopicTree.createsCycle('A', [live('C'), live('A'), live('root')])).toBe(true);
    expect(TopicTree.createsCycle('X', [live('C'), live('A'), live('root')])).toBe(false);
  });

  it('assigns sides only to root children', () => {
    expect(TopicTree.sideFor(true, null)).toBe('RIGHT');
    expect(TopicTree.sideFor(true, 'LEFT')).toBe('LEFT');
    expect(TopicTree.sideFor(false, 'LEFT')).toBeNull();
    expect(TopicTree.sideFor(false, null)).toBeNull();
  });
});
