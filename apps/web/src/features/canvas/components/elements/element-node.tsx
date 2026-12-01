import { memo } from 'react';
import { Group } from 'react-konva';

import { startTextEditing } from '../../model/editor-commands';
import { useCanvasStore, useToolStore } from '../../stores';
import { onElementDragEnd, onElementDragMove, onElementDragStart } from '../../utils/element-drag';
import { ElementBody } from './element-body';

/** One canvas element. Subscribes only to its own record, so other elements' changes do not re-render it. */
export const ElementNode = memo(function ElementNode({ id }: { id: string }) {
  const element = useCanvasStore((s) => s.elements[id]);
  const canEdit = useCanvasStore((s) => s.session?.canEdit ?? false);
  const selectToolActive = useToolStore((s) => s.activeTool === 'select' && !s.spacePressed);
  const editing = useToolStore(
    (s) => s.interaction.mode === 'EDITING_TEXT' && s.interaction.elementId === id,
  );
  if (!element) return null;

  return (
    <Group
      id={id}
      name="element"
      x={element.x}
      y={element.y}
      rotation={element.rotation}
      opacity={element.opacity}
      visible={element.visible}
      draggable={canEdit && selectToolActive && !element.locked && !editing}
      onDragStart={(e) => onElementDragStart(e, id)}
      onDragMove={(e) => onElementDragMove(e, id)}
      onDragEnd={onElementDragEnd}
      onDblClick={() => startTextEditing(id)}
      onDblTap={() => startTextEditing(id)}
    >
      <ElementBody element={element} hideText={editing} />
    </Group>
  );
});
