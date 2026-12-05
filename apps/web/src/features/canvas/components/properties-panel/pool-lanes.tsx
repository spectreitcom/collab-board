import {
  type FrameElement,
  type Lane,
  LANE_NAME_MAX_LENGTH,
  POOL_MAX_LANES,
} from '@board/contracts';
import { Button } from '@board/ui/components/button';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';

import {
  addLane,
  deleteLane,
  moveLane,
  renameLane,
  setLaneHeight,
} from '../../model/pool-commands';
import { bandsOf } from '../../model/pool-layout';

const ICON_BUTTON =
  'grid size-6 place-items-center rounded-md border outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3.5';

const FIELD =
  'h-7 w-full rounded-md border bg-transparent px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50';

/** A field that commits on blur or Enter (one undo step) and reverts on Escape. */
function DraftInput({
  label,
  value,
  onCommit,
  numeric = false,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
  numeric?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    onCommit(draft);
  };
  return (
    <input
      aria-label={label}
      value={draft ?? value}
      type={numeric ? 'number' : 'text'}
      inputMode={numeric ? 'decimal' : undefined}
      maxLength={numeric ? undefined : LANE_NAME_MAX_LENGTH}
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
        if (event.key === 'Escape') setDraft(null);
      }}
      className={`${FIELD} ${numeric ? 'tabular-nums' : ''}`}
    />
  );
}

/** Lanes of the selected pool: name, height, reorder, delete (never the last lane) and add. */
export function PoolLanes({
  element,
}: {
  element: FrameElement & { properties: { lanes: Lane[] } };
}) {
  const lanes = element.properties.lanes;
  const heights = new Map(bandsOf(element).map((band) => [band.id, band.height]));
  return (
    <div className="grid gap-1.5">
      <ul className="grid gap-1">
        {lanes.map((lane, index) => {
          const label = lane.name || `lane ${index + 1}`;
          return (
            <li key={lane.id} className="grid gap-1 rounded-md border p-1.5">
              <DraftInput
                label={`Name of ${label}`}
                value={lane.name}
                onCommit={(name) => renameLane(element.id, lane.id, name)}
              />
              <div className="flex items-center gap-1">
                <div className="w-20">
                  <DraftInput
                    label={`Height of ${label}`}
                    value={String(Math.round(heights.get(lane.id) ?? 0))}
                    numeric
                    onCommit={(height) => setLaneHeight(element.id, lane.id, Number(height))}
                  />
                </div>
                <span className="flex-1" />
                <button
                  type="button"
                  aria-label={`Move ${label} up`}
                  title="Move up"
                  disabled={index === 0}
                  onClick={() => moveLane(element.id, lane.id, -1)}
                  className={ICON_BUTTON}
                >
                  <ArrowUp />
                </button>
                <button
                  type="button"
                  aria-label={`Move ${label} down`}
                  title="Move down"
                  disabled={index === lanes.length - 1}
                  onClick={() => moveLane(element.id, lane.id, 1)}
                  className={ICON_BUTTON}
                >
                  <ArrowDown />
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${label}`}
                  title="Delete lane"
                  disabled={lanes.length <= 1}
                  onClick={() => deleteLane(element.id, lane.id)}
                  className={ICON_BUTTON}
                >
                  <Trash2 />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <Button
        variant="outline"
        size="sm"
        disabled={lanes.length >= POOL_MAX_LANES}
        onClick={() => addLane(element.id)}
      >
        <Plus /> Add lane
      </Button>
    </div>
  );
}
