import type { Point } from '@board/canvas-engine';
import type Konva from 'konva';
import { memo } from 'react';
import { Group } from 'react-konva';

import { activateElement } from '../../model/editor-commands';
import { isEffectivelyLocked } from '../../model/hierarchy';
import { useCanvasStore, useToolStore } from '../../stores';
import { onElementDragEnd, onElementDragMove, onElementDragStart } from '../../utils/element-drag';
import { ElementBody } from './element-body';

/** The pointer in world coordinates: the stage carries the viewport transform. */
function worldPointer(node: Konva.Node): Point | undefined {
  return node.getStage()?.getRelativePointerPosition() ?? undefined;
}

/** One canvas element. Subscribes only to its own record, so other elements' changes do not re-render it. */
export const ElementNode = memo(function ElementNode({ id }: { id: string }) {
  const element = useCanvasStore((s) => s.elements[id]);
  // Members of a locked group stay where they are.
  const locked = useCanvasStore((s) => isEffectivelyLocked(s.elements, id));
  const canEdit = useCanvasStore((s) => s.session?.canEdit ?? false);
  const selectToolActive = useToolStore((s) => s.activeTool === 'select' && !s.spacePressed);
  const editing = useToolStore(
    (s) =>
      (s.interaction.mode === 'EDITING_TEXT' || s.interaction.mode === 'EDITING_ENTITY') &&
      s.interaction.elementId === id,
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
      draggable={canEdit && selectToolActive && !locked && !editing && element.type !== 'GROUP'}
      onDragStart={(e) => onElementDragStart(e, id)}
      onDragMove={(e) => onElementDragMove(e, id)}
      onDragEnd={(e) => onElementDragEnd(e, id)}
      onDblClick={(event) => activateElement(id, worldPointer(event.target))}
      onDblTap={(event) => activateElement(id, worldPointer(event.target))}
    >
      <ElementBody element={element} hideText={editing} />
    </Group>
  );
});
