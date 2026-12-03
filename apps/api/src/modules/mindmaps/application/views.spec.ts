import type { JournalTopic } from '../domain';
import { journalSettingsToView, journalTopicsToViews } from './views';

describe('journal views', () => {
  it('fills MM2 defaults for journal rows written before MM2', () => {
    const at = '2026-12-02T10:00:00.000Z';
    const old = {
      id: '00000000-0000-4000-8000-000000000001',
      boardId: '00000000-0000-4000-8000-000000000009',
      parentId: '00000000-0000-4000-8000-000000000009',
      orderKey: 'a0',
      side: null,
      title: 'Old',
      version: 1,
      createdBy: '00000000-0000-4000-8000-000000000003',
      updatedBy: '00000000-0000-4000-8000-000000000003',
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
    } as JournalTopic;

    expect(journalTopicsToViews([old])[0]).toMatchObject({
      title: 'Old',
      note: '',
      markers: [],
      labels: [],
      hyperlink: null,
      image: null,
      style: {},
    });
    expect(journalSettingsToView({ layout: 'MAP', version: 1 })).toEqual({
      layout: 'MAP',
      theme: 'default',
      branchColoring: 'NONE',
      lineStyle: 'CURVED',
      spacing: 'NORMAL',
      lineWidth: 'NORMAL',
      taperedBranches: false,
      fontFamily: 'SANS',
      backgroundPattern: 'NONE',
      version: 1,
    });
    expect(journalSettingsToView(null)).toBeNull();
  });
});
