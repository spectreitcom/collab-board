import { currentColor, describeElement } from '../../model/element-model';
import { useCanvasStore, useSelectionStore } from '../../stores';

/**
 * Screen-reader view of the canvas: elements in layer order (bottom to top). The canvas bitmap itself is not
 * accessible, so this list mirrors it. The `data-*` geometry lets end-to-end tests check the model in any build.
 */
export function ElementList() {
  const order = useCanvasStore((s) => s.order);
  const elements = useCanvasStore((s) => s.elements);
  const selectedIds = useSelectionStore((s) => s.selectedIds);

  return (
    <ul aria-label="Board elements" className="sr-only">
      {order.map((id) => {
        const element = elements[id]!;
        return (
          <li
            key={id}
            data-type={element.type}
            data-x={Math.round(element.x)}
            data-y={Math.round(element.y)}
            data-width={Math.round(element.width)}
            data-height={Math.round(element.height)}
            data-color={currentColor(element)}
            data-routing={element.type === 'CONNECTOR' ? element.properties.routing : undefined}
          >
            {describeElement(element)}
            {element.parentId && elements[element.parentId]
              ? ` (in ${describeElement(elements[element.parentId]!)})`
              : ''}
            {element.locked ? ' (locked)' : ''}
            {selectedIds.includes(id) ? ' (selected)' : ''}
          </li>
        );
      })}
    </ul>
  );
}
