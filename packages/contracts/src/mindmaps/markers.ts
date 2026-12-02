import { z } from 'zod';

const COLOURS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'] as const;
const withColours = (prefix: string): string[] => COLOURS.map((colour) => `${prefix}-${colour}`);

/** Marker ids per group. A topic holds at most one marker of each group. */
export const MARKER_GROUPS = {
  priority: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `priority-${n}`),
  task: ['task-0', 'task-25', 'task-50', 'task-75', 'task-100', 'task-cancelled'],
  flag: withColours('flag'),
  star: withColours('star'),
  person: withColours('person'),
  arrow: ['arrow-up', 'arrow-down', 'arrow-left', 'arrow-right'],
  symbol: ['question', 'idea', 'warning', 'check', 'cross', 'heart'].map((s) => `symbol-${s}`),
} as const satisfies Record<string, readonly string[]>;

export type MarkerGroup = keyof typeof MARKER_GROUPS;

const ALL_MARKER_IDS = Object.values(MARKER_GROUPS).flat() as [string, ...string[]];

export const MarkerIdSchema = z.enum(ALL_MARKER_IDS);
export type MarkerId = z.infer<typeof MarkerIdSchema>;

export function markerGroupOf(id: MarkerId): MarkerGroup {
  for (const group of Object.keys(MARKER_GROUPS) as MarkerGroup[]) {
    if ((MARKER_GROUPS[group] as readonly string[]).includes(id)) return group;
  }
  throw new Error(`Unknown marker id: ${id}`);
}

/** A topic's markers: at most one per group (which also rules out duplicates). */
export const TopicMarkersSchema = z.array(MarkerIdSchema).refine(
  (markers) => {
    const groups = markers.map(markerGroupOf);
    return new Set(groups).size === groups.length;
  },
  { message: 'At most one marker per group' },
);
