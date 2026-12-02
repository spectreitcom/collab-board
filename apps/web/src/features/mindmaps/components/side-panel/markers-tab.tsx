import {
  MARKER_GROUPS,
  type MarkerGroup,
  type MarkerId,
  type MindMapTopic,
} from '@board/contracts';
import { MarkerIcon } from '@board/ui/components/marker-icon';
import { cn } from '@board/ui/lib/utils';

import { toggleTopicMarker } from '../../model/mindmap-commands';
import { PanelSection } from './format-tab';

const GROUP_TITLES: Readonly<Record<MarkerGroup, string>> = {
  priority: 'Priority',
  task: 'Task progress',
  flag: 'Flags',
  star: 'Stars',
  person: 'People',
  arrow: 'Arrows',
  symbol: 'Symbols',
};

/** Readable name of a marker id (`priority-3` → "priority 3", `task-cancelled` → "task cancelled"). */
function markerName(id: MarkerId): string {
  const name = id.replace('-', ' ');
  return id.startsWith('task-') && /\d$/.test(id) ? `${name} %` : name;
}

/**
 * Markers tab: a grid per marker group. Clicking toggles the marker on the selected topics; a marker of a group
 * replaces the topic's current marker of that group (at most one per group).
 */
export function MarkersTab({ topic, canEdit }: { topic: MindMapTopic | null; canEdit: boolean }) {
  if (!topic)
    return <p className="text-sm text-muted-foreground">Select a topic to add markers.</p>;
  return (
    <div className="flex flex-col gap-3">
      {(Object.keys(MARKER_GROUPS) as MarkerGroup[]).map((group) => (
        <PanelSection key={group} title={GROUP_TITLES[group]}>
          <div role="group" aria-label={GROUP_TITLES[group]} className="flex flex-wrap gap-1">
            {MARKER_GROUPS[group].map((id) => {
              const active = topic.markers.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  aria-label={markerName(id)}
                  title={markerName(id)}
                  aria-pressed={active}
                  disabled={!canEdit}
                  onClick={() => toggleTopicMarker(id)}
                  className={cn(
                    'grid size-8 place-items-center rounded-md border disabled:opacity-50',
                    active ? 'border-primary bg-accent' : 'border-transparent hover:bg-accent',
                  )}
                >
                  <MarkerIcon id={id} size={20} />
                </button>
              );
            })}
          </div>
        </PanelSection>
      ))}
    </div>
  );
}
