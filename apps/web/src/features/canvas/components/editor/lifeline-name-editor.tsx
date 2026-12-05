import { LIFELINE_NAME_MAX_LENGTH, type LifelineElement } from '@board/contracts';
import { type Viewport, worldToScreen } from '@board/canvas-engine';
import { useEffect, useRef, useState } from 'react';

import { FONT_STACKS } from '../../model/element-model';
import { renameLifeline } from '../../model/lifeline-commands';
import { lifelineNameRect } from '../../model/lifeline-layout';
import {
  editingLifeline,
  IDLE,
  useCanvasStore,
  useToolStore,
  useViewportStore,
} from '../../stores';

/** In-place editor for a lifeline's name: Enter, Escape and clicking outside commit (one undo step) and close. */
export function LifelineNameEditor() {
  const editing = useToolStore((s) => editingLifeline(s.interaction));
  const element = useCanvasStore((s) => (editing ? s.elements[editing.elementId] : undefined));
  const viewport = useViewportStore((s) => s.viewport);
  const lifeline = element?.type === 'LIFELINE' ? element : null;

  // The lifeline was removed (by a collaborator, or undo): stop editing.
  useEffect(() => {
    if (editing && !lifeline) {
      const tools = useToolStore.getState();
      if (tools.interaction === editing) tools.setInteraction(IDLE);
    }
  }, [editing, lifeline]);

  if (!editing || !lifeline) return null;
  return <NameInput key={lifeline.id} element={lifeline} viewport={viewport} />;
}

function NameInput({ element, viewport }: { element: LifelineElement; viewport: Viewport }) {
  const [value, setValue] = useState(element.properties.name);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    ref.current?.select();
  }, []);

  const close = () => {
    if (done.current) return;
    done.current = true;
    renameLifeline(element.id, value);
    const tools = useToolStore.getState();
    const editing = editingLifeline(tools.interaction);
    if (editing?.elementId === element.id) tools.setInteraction(IDLE);
  };

  const rect = lifelineNameRect(element);
  const zoom = viewport.zoom;
  const origin = worldToScreen({ x: rect.x, y: rect.y }, viewport);
  const p = element.properties;
  return (
    <input
      ref={ref}
      aria-label="Lifeline name"
      value={value}
      maxLength={LIFELINE_NAME_MAX_LENGTH}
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
      className="absolute m-0 rounded-[1px] border-0 p-0 outline-2 outline-blue-600"
      style={{
        left: origin.x,
        top: origin.y,
        width: rect.width * zoom,
        height: rect.height * zoom,
        fontSize: p.fontSize * zoom,
        fontFamily: FONT_STACKS.SANS,
        fontWeight: p.kind === 'actor' ? 'normal' : 'bold',
        textAlign: 'center',
        color: p.textColor,
        background: p.kind === 'actor' ? '#ffffff' : p.headerColor,
      }}
    />
  );
}
