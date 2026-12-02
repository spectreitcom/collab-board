import { memo } from 'react';
import { Group, Label, Layer, Path, Rect, Tag, Text } from 'react-konva';

import { useCanvasStore, useViewportStore } from '~/features/canvas/stores';

import { type Collaborator, usePresenceStore } from '../stores/presence-store';

/** Pointer arrow, 16 px tall at zoom 1. */
const CURSOR_PATH = 'M0 0 L0 16 L4.5 12 L7.5 18.5 L10 17.5 L7 11 L12.5 11 Z';

/**
 * Collaboration layer (spec 23): other users' cursors and selections. Drawn in world coordinates and scaled so that
 * cursors and outlines keep their screen size; never interactive.
 */
export const CollaboratorsLayer = memo(function CollaboratorsLayer() {
  const collaborators = usePresenceStore((s) => s.collaborators);
  const zoom = useViewportStore((s) => s.viewport.zoom);
  const list = Object.values(collaborators);
  return (
    <Layer listening={false}>
      {list.map((c) => (
        <RemoteSelection key={`selection-${c.connectionId}`} collaborator={c} zoom={zoom} />
      ))}
      {list.map((c) =>
        c.cursor ? (
          <RemoteCursor key={`cursor-${c.connectionId}`} collaborator={c} zoom={zoom} />
        ) : null,
      )}
    </Layer>
  );
});

function RemoteSelection({ collaborator, zoom }: { collaborator: Collaborator; zoom: number }) {
  const elements = useCanvasStore((s) => s.elements);
  return (
    <>
      {collaborator.selection.map((id) => {
        const element = elements[id];
        if (!element) return null;
        const pad = 3 / zoom;
        return (
          <Rect
            key={id}
            x={element.x}
            y={element.y}
            rotation={element.rotation}
            offsetX={pad}
            offsetY={pad}
            width={element.width + pad * 2}
            height={element.height + pad * 2}
            stroke={collaborator.color}
            strokeWidth={2 / zoom}
            dash={[6 / zoom, 4 / zoom]}
          />
        );
      })}
    </>
  );
}

function RemoteCursor({ collaborator, zoom }: { collaborator: Collaborator; zoom: number }) {
  const { x, y } = collaborator.cursor!;
  return (
    <Group x={x} y={y} scaleX={1 / zoom} scaleY={1 / zoom}>
      <Path data={CURSOR_PATH} fill={collaborator.color} stroke="#ffffff" strokeWidth={1} />
      <Label x={12} y={18}>
        <Tag fill={collaborator.color} cornerRadius={4} />
        <Text text={collaborator.displayName} fill="#ffffff" fontSize={12} padding={4} />
      </Label>
    </Group>
  );
}
