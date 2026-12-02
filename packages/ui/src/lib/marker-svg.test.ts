import { MARKER_GROUPS } from '@board/contracts';
import { describe, expect, it } from 'vitest';

import { markerImage } from './marker-image.js';
import { markerDataUrl, markerSvg } from './marker-svg.js';

const ALL = Object.values(MARKER_GROUPS).flat();

describe('marker artwork', () => {
  it('has artwork for every marker id', () => {
    for (const id of ALL) {
      const svg = markerSvg(id, 20);
      expect(svg, id).toMatch(/^<svg [^>]*width="20"[^>]*>.+<\/svg>$/);
      expect(svg, id).not.toContain('undefined');
    }
  });

  it('builds a data URL and a cached image', () => {
    expect(markerDataUrl('flag-red')).toMatch(/^data:image\/svg\+xml/);
    const a = markerImage('star-blue', 16);
    expect(markerImage('star-blue', 16)).toBe(a);
    expect(markerImage('star-blue', 32)).not.toBe(a);
  });
});
