import { type FrameElement, LANE_NAME_MAX_LENGTH } from '@board/contracts';
import { type Viewport, worldToScreen } from '@board/canvas-engine';
import { useEffect, useRef, useState } from 'react';

import { FONT_STACKS } from '../../model/element-model';
import { renameLane } from '../../model/pool-commands';
import { laneNameRect } from '../../model/pool-layout';
import { editingLane, IDLE, useCanvasStore, useToolStore, useViewportStore } from '../../stores';

/** In-place editor for a pool lane's name: Enter, Escape and clicking outside commit (one undo step) and close. */
export function LaneNameEditor() {
  const editing = useToolStore((s) => editingLane(s.interaction));
  const element = useCanvasStore((s) => (editing ? s.elements[editing.elementId] : undefined));
  const viewport = useViewportStore((s) => s.viewport);
  const pool = element?.type === 'FRAME' ? element : null;
  const lane = editing ? pool?.properties.lanes?.find((l) => l.id === editing.laneId) : undefined;

  // The pool or the lane was removed (by a collaborator, or undo): stop editing.
  useEffect(() => {
    if (editing && !lane) {
      const tools = useToolStore.getState();
      if (tools.interaction === editing) tools.setInteraction(IDLE);
    }
  }, [editing, lane]);

  if (!editing || !pool || !lane) return null;
  return (
    <NameInput
      key={`${pool.id}:${lane.id}`}
      element={pool}
      laneId={lane.id}
      initial={lane.name}
      viewport={viewport}
    />
  );
}

function NameInput({
  element,
  laneId,
  initial,
  viewport,
}: {
  element: FrameElement;
  laneId: string;
  initial: string;
  viewport: Viewport;
}) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    ref.current?.select();
  }, []);

  const close = () => {
    if (done.current) return;
    done.current = true;
    renameLane(element.id, laneId, value);
    const tools = useToolStore.getState();
    const editing = editingLane(tools.interaction);
    if (editing?.elementId === element.id && editing.laneId === laneId) tools.setInteraction(IDLE);
  };

  const rect = laneNameRect(element, laneId);
  if (!rect) return null;
  const zoom = viewport.zoom;
  const origin = worldToScreen({ x: rect.x, y: rect.y }, viewport);
  return (
    <input
      ref={ref}
      aria-label="Lane name"
      value={value}
      maxLength={LANE_NAME_MAX_LENGTH}
      spellCheck={false}
      autoComplete="off"
      onChange={(event) => setValue(event.target.value)}
      onBlur={close}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault();
          close();
        }
      }}
      className="absolute m-0 rounded-[2px] border bg-white px-1 shadow-sm outline-2 outline-blue-600"
      style={{
        left: origin.x,
        top: origin.y,
        width: rect.width * zoom,
        height: rect.height * zoom,
        fontSize: 14 * zoom,
        fontFamily: FONT_STACKS.SANS,
        color: '#1e293b',
      }}
    />
  );
}
