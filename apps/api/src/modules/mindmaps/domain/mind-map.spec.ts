import { MindMap } from './mind-map';

describe('MindMap settings', () => {
  const now = new Date('2026-12-03T10:00:00.000Z');

  it('starts with default appearance', () => {
    expect(MindMap.initial('b', now).toSnapshot()).toMatchObject({
      spacing: 'NORMAL',
      lineWidth: 'NORMAL',
      taperedBranches: false,
      fontFamily: 'SANS',
      backgroundPattern: 'NONE',
    });
  });

  it('bumps the version on a changed style setting and treats an equal value as a no-op', () => {
    const map = MindMap.initial('b', now);
    expect(map.changes({ spacing: 'NORMAL' })).toBe(false);
    expect(map.changes({ spacing: 'COMPACT' })).toBe(true);
    expect(map.changes({ taperedBranches: false })).toBe(false);
    map.update({ spacing: 'COMPACT', taperedBranches: true, fontFamily: 'MONO' }, 1, now);
    expect(map.version).toBe(2);
    expect(map.spacing).toBe('COMPACT');
    expect(map.taperedBranches).toBe(true);
    expect(map.fontFamily).toBe('MONO');
    expect(map.changes({ spacing: 'COMPACT', taperedBranches: true })).toBe(false);
  });
});
