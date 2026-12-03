import {
  LABEL_MAX_LENGTH,
  type MapChanges,
  MARKER_GROUPS,
  type MarkerId,
  markerGroupOf,
  MAX_LABELS_PER_TOPIC,
  type MindMapSettings,
  type MindMapTopic,
  type TopicChanges,
} from '@board/contracts';

/*
 * Pure helpers for topic content: which fields changed (shared by the store, the sync and the history), markers (at
 * most one per group) and labels.
 */

/** Content fields of a topic sent with `UPDATE_TOPIC` (everything a user edits except the position). */
export const TOPIC_CONTENT_FIELDS = [
  'title',
  'note',
  'markers',
  'labels',
  'hyperlink',
  'image',
  'style',
] as const satisfies readonly (keyof TopicChanges & keyof MindMapTopic)[];

const isMissing = (value: unknown) => value === null || value === undefined;

/**
 * Value equality of topic fields: objects ignore key order and treat a `null` or missing key alike (a style key of
 * `null` means "use the theme", like an absent one); arrays are order-sensitive.
 *
 * Intentional, client-side only: `{ fill: null }` ≈ `{}`, so the editor sends no `UPDATE_TOPIC` for it and the undo
 * history records no step. Both draw the same; the server keeps whichever form it last stored.
 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b || (isMissing(a) && isMissing(b))) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, i) => sameValue(item, b[i]));
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) if (!sameValue(left[key], right[key])) return false;
  return true;
}

/** The content fields that differ between two states of a topic (empty when none). */
export function contentChanges(base: MindMapTopic, current: MindMapTopic): Partial<TopicChanges> {
  const changes: Partial<Record<keyof TopicChanges, unknown>> = {};
  for (const field of TOPIC_CONTENT_FIELDS) {
    // A field missing from a state (saved by an older editor) is not a change: sending it would send nothing.
    const value: unknown = current[field];
    if (value !== undefined && !sameValue(base[field], value)) changes[field] = value;
  }
  return changes as Partial<TopicChanges>;
}

/** Map settings a user edits (sent with `UPDATE_MAP`). */
export const MAP_SETTING_FIELDS = [
  'layout',
  'theme',
  'branchColoring',
  'lineStyle',
  'spacing',
  'lineWidth',
  'taperedBranches',
  'fontFamily',
  'backgroundPattern',
] as const satisfies readonly (keyof MapChanges & keyof MindMapSettings)[];

/** The map settings that differ between two states (empty when none). */
export function settingsChanges(
  base: MindMapSettings,
  current: MindMapSettings,
): Partial<MapChanges> {
  const changes: Partial<Record<keyof MapChanges, unknown>> = {};
  for (const field of MAP_SETTING_FIELDS) {
    if (base[field] !== current[field]) changes[field] = current[field];
  }
  return changes as Partial<MapChanges>;
}

/** Toggles a marker: removes it when present, otherwise adds it in place of the marker of the same group. */
export function toggleMarker(markers: readonly MarkerId[], id: MarkerId): MarkerId[] {
  if (markers.includes(id)) return markers.filter((marker) => marker !== id);
  const group = markerGroupOf(id);
  return [...markers.filter((marker) => markerGroupOf(marker) !== group), id];
}

/** Sets priority `n` (1–9), replacing the current one; 0 removes the priority. */
export function setPriorityMarker(markers: readonly MarkerId[], n: number): MarkerId[] {
  const others = markers.filter((marker) => markerGroupOf(marker) !== 'priority');
  const priority = MARKER_GROUPS.priority[n - 1];
  return priority ? [...others, priority] : others;
}

/** Why a label cannot be added to `labels` (null when it can): trimmed 1–50 characters, unique ignoring case, ≤ 10. */
export function labelError(labels: readonly string[], label: string): string | null {
  const text = label.trim();
  if (text === '') return 'Type a label.';
  if (text.length > LABEL_MAX_LENGTH) return `Labels have at most ${LABEL_MAX_LENGTH} characters.`;
  if (labels.some((existing) => existing.toLowerCase() === text.toLowerCase()))
    return 'This label is already on the topic.';
  if (labels.length >= MAX_LABELS_PER_TOPIC)
    return `A topic has at most ${MAX_LABELS_PER_TOPIC} labels.`;
  return null;
}
