import { BOUNDARY_TITLE_MAX_LENGTH, RELATIONSHIP_LABEL_MAX_LENGTH } from '@board/contracts';
import { worldToScreen } from '@board/canvas-engine';

import { useTitleField } from '../hooks/use-title-field';
import { layoutTitleText, type TopicFont } from '../model/measure-topic';
import { cancelEditingStructure, commitStructureText } from '../model/structure-commands';
import {
  STRUCTURE_TEXT_MAX_WIDTH,
  STRUCTURE_TEXT_PADDING,
  structureTextFont,
} from '../model/structure-text';
import type { MapLayout } from '../model/use-layout';
import { useMapViewportStore } from '../stores/map-viewport-store';
import { type StructureSelection, useMindMapStore } from '../stores/mindmap-store';
import { useStructureToolStore } from '../stores/structure-tool-store';

/** Narrowest field (world px), so an empty label still has room to type. */
const MIN_TEXT_WIDTH = 80;

const FIELDS = {
  relationships: {
    label: 'Relationship label',
    placeholder: 'Label',
    maxLength: RELATIONSHIP_LABEL_MAX_LENGTH,
  },
  boundaries: {
    label: 'Boundary title',
    placeholder: 'Title',
    maxLength: BOUNDARY_TITLE_MAX_LENGTH,
  },
} as const;

/**
 * The label editor of a relationship or the title editor of a boundary (opened by a double click): a `<textarea>`
 * centred where the text is drawn, in the same font. Enter (or Tab, or leaving the field) saves, Escape cancels; focus
 * returns to the map after a key.
 */
export function StructureEditorOverlay({ map, onDone }: { map: MapLayout; onDone: () => void }) {
  const editing = useStructureToolStore((s) => s.editing);
  const text = useMindMapStore((s) => {
    if (!editing) return undefined;
    return editing.kind === 'relationships'
      ? s.relationships[editing.id]?.label
      : s.boundaries[editing.id]?.title;
  });
  const viewport = useMapViewportStore((s) => s.viewport);
  if (!editing || text === undefined) return null;
  const at =
    editing.kind === 'relationships'
      ? map.layout.relationships.find((r) => r.id === editing.id)?.labelAt
      : map.layout.boundaries.find((b) => b.id === editing.id)?.titleAnchor;
  if (!at) return null;
  return (
    <StructureField
      key={`${editing.kind}:${editing.id}`}
      picked={editing}
      text={text}
      centre={worldToScreen(at, viewport)}
      zoom={viewport.zoom}
      font={structureTextFont(map.fontStack)}
      colors={{ text: map.theme.levels.sub.textColor, background: map.theme.background }}
      onDone={onDone}
    />
  );
}

function StructureField({
  picked,
  text,
  centre,
  zoom,
  font,
  colors,
  onDone,
}: {
  picked: StructureSelection;
  text: string;
  centre: { x: number; y: number };
  zoom: number;
  font: TopicFont;
  colors: { text: string; background: string };
  onDone: () => void;
}) {
  const field = useTitleField({
    title: text,
    ...FIELDS[picked.kind],
    onCommit: (value, _then, source) => {
      commitStructureText(picked, value);
      if (source === 'keyboard') onDone();
    },
    onCancel: () => {
      cancelEditingStructure();
      onDone();
    },
  });
  const layout = layoutTitleText(field.value, font, STRUCTURE_TEXT_MAX_WIDTH);
  const padding = STRUCTURE_TEXT_PADDING;
  // World-size field scaled to the zoom (see `TopicEditorOverlay`): scaled font sizes do not wrap like the map.
  const width = Math.max(layout.width, MIN_TEXT_WIDTH) + padding.x * 2;
  const height = layout.height + padding.y * 2;
  return (
    <textarea
      {...field.props}
      data-testid="structure-editor"
      rows={1}
      className="absolute m-0 resize-none overflow-hidden border-0 outline-2 outline-blue-600"
      style={{
        left: centre.x - (width * zoom) / 2,
        top: centre.y - (height * zoom) / 2,
        width,
        height,
        padding: `${padding.y}px ${padding.x}px`,
        borderRadius: 4,
        outlineWidth: 2 / zoom,
        transform: `scale(${zoom})`,
        transformOrigin: '0 0',
        fontFamily: font.family,
        fontSize: font.size,
        lineHeight: `${font.lineHeight}px`,
        textAlign: 'center',
        color: colors.text,
        background: colors.background,
      }}
    />
  );
}
