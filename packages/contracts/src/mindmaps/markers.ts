import { z } from 'zod';

/** Marker ids per group. A topic holds at most one marker of each group. */
export const MARKER_GROUPS = {
  priority: [
    'priority-1',
    'priority-2',
    'priority-3',
    'priority-4',
    'priority-5',
    'priority-6',
    'priority-7',
    'priority-8',
    'priority-9',
  ],
  task: ['task-0', 'task-25', 'task-50', 'task-75', 'task-100', 'task-cancelled'],
  flag: ['flag-red', 'flag-orange', 'flag-yellow', 'flag-green', 'flag-blue', 'flag-purple'],
  star: ['star-red', 'star-orange', 'star-yellow', 'star-green', 'star-blue', 'star-purple'],
  person: [
    'person-red',
    'person-orange',
    'person-yellow',
    'person-green',
    'person-blue',
    'person-purple',
  ],
  arrow: ['arrow-up', 'arrow-down', 'arrow-left', 'arrow-right'],
  symbol: [
    'symbol-question',
    'symbol-idea',
    'symbol-warning',
    'symbol-check',
    'symbol-cross',
    'symbol-heart',
  ],
} as const;

export type MarkerGroup = keyof typeof MARKER_GROUPS;
export type MarkerId = (typeof MARKER_GROUPS)[MarkerGroup][number];

const ALL_MARKER_IDS = Object.values(MARKER_GROUPS).flat() as [MarkerId, ...MarkerId[]];

export const MarkerIdSchema = z.enum(ALL_MARKER_IDS);

const GROUP_OF = Object.fromEntries(
  (Object.keys(MARKER_GROUPS) as MarkerGroup[]).flatMap((group) =>
    MARKER_GROUPS[group].map((id): [string, MarkerGroup] => [id, group]),
  ),
) as Record<MarkerId, MarkerGroup>;

export function markerGroupOf(id: MarkerId): MarkerGroup {
  return GROUP_OF[id];
}

/** A topic's markers: at most one per group (which also rules out duplicates). */
export const TopicMarkersSchema = z.array(MarkerIdSchema).refine(
  (markers) => {
    const groups = markers.map(markerGroupOf);
    return new Set(groups).size === groups.length;
  },
  { message: 'At most one marker per group' },
);
