import {
  type MARKER_GROUPS,
  type MarkerGroup,
  type MarkerId,
  markerGroupOf,
} from '@board/contracts';

type MarkerOf<G extends MarkerGroup> = (typeof MARKER_GROUPS)[G][number];

/** Original marker artwork on a 24x24 grid. Built from constants only, so the markup is trusted. */

const COLORS = {
  red: '#e5484d',
  orange: '#f76b15',
  yellow: '#f5c518',
  green: '#30a46c',
  blue: '#3e63dd',
  purple: '#8e4ec6',
} as const;
type ColorName = keyof typeof COLORS;

const PRIORITY_COLORS = [
  COLORS.red,
  COLORS.orange,
  COLORS.yellow,
  COLORS.green,
  COLORS.blue,
  COLORS.purple,
  '#12a594',
  '#6e56cf',
  '#697177',
];

const NEUTRAL = '#697177';
const STAR_POINTS =
  '12,2.5 14.8,8.7 21.5,9.4 16.5,13.9 17.9,20.5 12,17.1 6.1,20.5 7.5,13.9 2.5,9.4 9.2,8.7';

/** Pie wedge from 12 o'clock, clockwise, as a fraction of the full circle (r = 8). */
function pie(fraction: number): string {
  const angle = fraction * 2 * Math.PI;
  const x = (12 + 8 * Math.sin(angle)).toFixed(3);
  const y = (12 - 8 * Math.cos(angle)).toFixed(3);
  const large = fraction > 0.5 ? 1 : 0;
  return `<path d="M12 12V4A8 8 0 ${large} 1 ${x} ${y}Z" fill="${COLORS.green}"/>`;
}

function colorOf(id: string): string {
  return COLORS[id.slice(id.indexOf('-') + 1) as ColorName];
}

function arrow(rotation: number): string {
  return `<g transform="rotate(${rotation} 12 12)" fill="none" stroke="${COLORS.blue}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V5M6 11l6-6 6 6"/></g>`;
}

const SYMBOLS: Record<MarkerOf<'symbol'>, string> = {
  'symbol-question': `<circle cx="12" cy="12" r="9.5" fill="${COLORS.blue}"/><text x="12" y="16.5" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="700" fill="#fff">?</text>`,
  'symbol-idea': `<path d="M12 2.5a6.5 6.5 0 0 0-3.6 11.9c.6.4.9 1 .9 1.7v.9h5.4v-.9c0-.7.3-1.3.9-1.7A6.5 6.5 0 0 0 12 2.5Z" fill="${COLORS.yellow}"/><path d="M9.5 19.5h5M10.5 22h3" stroke="${NEUTRAL}" stroke-width="1.8" stroke-linecap="round"/>`,
  'symbol-warning': `<path d="M12 3 22 20.5H2Z" fill="${COLORS.yellow}" stroke="${COLORS.orange}" stroke-width="1.5" stroke-linejoin="round"/><path d="M12 9.5v5" stroke="#3b2f00" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="17.6" r="1.1" fill="#3b2f00"/>`,
  'symbol-check': `<circle cx="12" cy="12" r="9.5" fill="${COLORS.green}"/><path d="m7.5 12.3 3 3 6-6.3" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  'symbol-cross': `<circle cx="12" cy="12" r="9.5" fill="${COLORS.red}"/><path d="m8.5 8.5 7 7m0-7-7 7" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>`,
  'symbol-heart': `<path d="M12 20.5S3 15 3 8.8A4.8 4.8 0 0 1 12 6.6a4.8 4.8 0 0 1 9 2.2C21 15 12 20.5 12 20.5Z" fill="${COLORS.red}"/>`,
};

const RING = `<circle cx="12" cy="12" r="8" fill="#fff" stroke="${COLORS.green}" stroke-width="2"/>`;

const TASKS: Record<MarkerOf<'task'>, string> = {
  'task-0': RING,
  'task-25': RING + pie(0.25),
  'task-50': RING + pie(0.5),
  'task-75': RING + pie(0.75),
  'task-100': `<circle cx="12" cy="12" r="9.5" fill="${COLORS.green}"/><path d="m7.5 12.3 3 3 6-6.3" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  'task-cancelled': `<circle cx="12" cy="12" r="9.5" fill="${NEUTRAL}"/><path d="m8.5 8.5 7 7m0-7-7 7" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>`,
};

const ARROWS: Record<MarkerOf<'arrow'>, string> = {
  'arrow-up': arrow(0),
  'arrow-right': arrow(90),
  'arrow-down': arrow(180),
  'arrow-left': arrow(270),
};

/** One renderer per group; a new group (or id within a fixed-art group) fails to typecheck until drawn. */
const RENDERERS: { [G in MarkerGroup]: (id: MarkerOf<G>) => string } = {
  priority: (id) => {
    const n = Number(id.slice('priority-'.length));
    const fill = PRIORITY_COLORS[n - 1] ?? NEUTRAL;
    return `<circle cx="12" cy="12" r="9.5" fill="${fill}"/><text x="12" y="16.6" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="700" fill="#fff">${n}</text>`;
  },
  task: (id) => TASKS[id],
  flag: (id) =>
    `<path d="M6 21V3" stroke="${NEUTRAL}" stroke-width="2" stroke-linecap="round"/><path d="M6 4h13l-3.5 4.5L19 13H6Z" fill="${colorOf(id)}"/>`,
  star: (id) => `<polygon points="${STAR_POINTS}" fill="${colorOf(id)}" stroke-linejoin="round"/>`,
  person: (id) =>
    `<circle cx="12" cy="7.5" r="4.2" fill="${colorOf(id)}"/><path d="M3.5 21.5a8.5 8.5 0 0 1 17 0Z" fill="${colorOf(id)}"/>`,
  arrow: (id) => ARROWS[id],
  symbol: (id) => SYMBOLS[id],
};

export function markerInner(id: MarkerId): string {
  const render = RENDERERS[markerGroupOf(id)] as (id: MarkerId) => string;
  return render(id);
}

/** The complete standalone SVG document for a marker, `size` px square. */
export function markerSvg(id: MarkerId, size = 16): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24">${markerInner(id)}</svg>`;
}

/** The marker as a data URL (usable as an `<img>` source or a Konva image). */
export function markerDataUrl(id: MarkerId, size = 16): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markerSvg(id, size))}`;
}
