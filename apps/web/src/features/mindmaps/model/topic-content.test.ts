import { DEFAULT_MAP_APPEARANCE, type MindMapTopic } from '@board/contracts';
import { describe, expect, it } from 'vitest';

import { BOARD, topic, uuid } from '../test-fixtures';
import { contentChanges, setPriorityMarker, settingsChanges, toggleMarker } from './topic-content';

describe('toggleMarker', () => {
  it('adds a marker and removes it when toggled again', () => {
    expect(toggleMarker([], 'flag-red')).toEqual(['flag-red']);
    expect(toggleMarker(['flag-red'], 'flag-red')).toEqual([]);
  });

  it('replaces the marker of the same group', () => {
    expect(toggleMarker(['priority-1', 'flag-red'], 'priority-3')).toEqual([
      'flag-red',
      'priority-3',
    ]);
  });

  it('keeps markers of other groups', () => {
    expect(toggleMarker(['priority-1'], 'star-blue')).toEqual(['priority-1', 'star-blue']);
  });
});

describe('setPriorityMarker', () => {
  it('sets, replaces and clears the priority', () => {
    expect(setPriorityMarker(['flag-red'], 2)).toEqual(['flag-red', 'priority-2']);
    expect(setPriorityMarker(['priority-2', 'flag-red'], 5)).toEqual(['flag-red', 'priority-5']);
    expect(setPriorityMarker(['priority-2', 'flag-red'], 0)).toEqual(['flag-red']);
  });
});

describe('contentChanges', () => {
  it('ignores content fields missing from the current state (saved by an older editor)', () => {
    const base = topic(uuid(1), BOARD, 'a0', { note: 'Kept' });
    const { note, markers, ...legacy } = { ...base, title: 'New' };
    void [note, markers];
    expect(Object.keys(contentChanges(base, legacy as MindMapTopic))).toEqual(['title']);
  });
});

describe('settingsChanges', () => {
  it('reports the map style settings that differ', () => {
    const base = { layout: 'MAP' as const, ...DEFAULT_MAP_APPEARANCE, version: 1 };
    expect(
      settingsChanges(base, {
        ...base,
        spacing: 'SPACIOUS',
        lineWidth: 'THIN',
        taperedBranches: true,
        fontFamily: 'HANDWRITTEN',
        backgroundPattern: 'GRID',
      }),
    ).toEqual({
      spacing: 'SPACIOUS',
      lineWidth: 'THIN',
      taperedBranches: true,
      fontFamily: 'HANDWRITTEN',
      backgroundPattern: 'GRID',
    });
  });
});
