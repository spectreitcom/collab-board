import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';

import { useMindMapStore } from '../stores/mindmap-store';
import { seedStructureTestMap } from '../structure-test-map';
import { fakeCanvasContext } from '../test-fixtures';
import { EXPORT_READY_MS, exportMindMapPng, type MindMapPngOptions } from './export-mindmap-png';

/** How the mocked export scene behaves: throw while rendering, or render and never report ready. */
const scene = vi.hoisted((): { mode: 'throw' | 'never-ready' } => ({ mode: 'throw' }));

vi.mock('./mindmap-export-scene', () => ({
  MindMapExportScene: () => {
    if (scene.mode === 'throw') throw new Error('scene failed');
    return null;
  },
}));

const OPTIONS: MindMapPngOptions = { scope: 'map', scale: 1, transparent: false, expandAll: true };

/** Off-screen export containers still in the document. */
let consoleError: MockInstance<typeof console.error>;

const containers = () => document.body.querySelectorAll('div[aria-hidden="true"]').length;

beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(fakeCanvasContext);
});

beforeEach(() => {
  useMindMapStore.getState().reset();
  seedStructureTestMap();
  // React reports an uncaught render error on the console as well.
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  consoleError.mockRestore();
});

describe('exportMindMapPng failures', () => {
  it('rejects when the scene throws while rendering and removes its container', async () => {
    scene.mode = 'throw';
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let outcome: 'pending' | 'resolved' | 'rejected' = 'pending';
    const pending = exportMindMapPng(OPTIONS).then(
      () => {
        outcome = 'resolved';
      },
      () => {
        outcome = 'rejected';
      },
    );
    // Well before the ready timeout: the render error itself ends the export.
    await vi.advanceTimersByTimeAsync(100);
    vi.useRealTimers();
    await vi.waitFor(() => expect(outcome).toBe('rejected'), { timeout: 2_000 });
    await pending;
    expect(containers()).toBe(0);
  });

  it('rejects when the scene never gets ready within EXPORT_READY_MS and removes its container', async () => {
    scene.mode = 'never-ready';
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let outcome: 'pending' | 'resolved' | 'rejected' = 'pending';
    const pending = exportMindMapPng(OPTIONS).then(
      () => {
        outcome = 'resolved';
      },
      () => {
        outcome = 'rejected';
      },
    );
    await vi.advanceTimersByTimeAsync(EXPORT_READY_MS - 1);
    expect(outcome).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(outcome).toBe('rejected');
    expect(containers()).toBe(0);
  });
});
