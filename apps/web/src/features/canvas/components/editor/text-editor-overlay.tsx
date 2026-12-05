import {
  type CanvasElement,
  CONNECTOR_LABEL_MAX_LENGTH,
  type ConnectorElement,
  type ConnectorLabelSlot,
  connectorLabel,
  FRAME_TITLE_MAX_LENGTH,
  type FrameElement,
} from '@board/contracts';
import { flattenRoute, labelPosition, type Viewport, worldToScreen } from '@board/canvas-engine';
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { connectorGeometry } from '../../model/connectors';
import { commitConnectorLabel, commitText } from '../../model/editor-commands';
import { FRAME_TITLE_OFFSET } from '../elements/render-zoom';
import {
  FONT_STACKS,
  isTextElementType,
  textInsets,
  type TextElementType,
} from '../../model/element-model';
import {
  editingElementId,
  editingLabel,
  useCanvasStore,
  useToolStore,
  useViewportStore,
} from '../../stores';

/** Accessible HTML textarea positioned over the element being edited (spec section 24). */
export function TextEditorOverlay() {
  const editingId = useToolStore((s) => editingElementId(s.interaction));
  const element = useCanvasStore((s) => (editingId ? s.elements[editingId] : undefined));
  const viewport = useViewportStore((s) => s.viewport);
  const label = useToolStore((s) => editingLabel(s.interaction));
  const connector = useCanvasStore((s) => (label ? s.elements[label.elementId] : undefined));
  if (label && connector?.type === 'CONNECTOR') {
    return (
      <ConnectorLabelEditor
        key={`${connector.id}-${label.slot}`}
        connector={connector}
        slot={label.slot}
        viewport={viewport}
      />
    );
  }
  if (element?.type === 'FRAME') {
    return <FrameTitleEditor key={element.id} element={element} viewport={viewport} />;
  }
  if (!element || !isTextElement(element)) return null;
  return <TextEditor key={element.id} element={element} viewport={viewport} />;
}

const SLOT_NAMES: Record<ConnectorLabelSlot, string> = {
  start: 'Start',
  middle: 'Middle',
  end: 'End',
};
const LABEL_EDITOR_WIDTH = 160;
const LABEL_EDITOR_HEIGHT = 26;

/** Single-line input centred on a connector label (double click on a connector). */
function ConnectorLabelEditor({
  connector,
  slot,
  viewport,
}: {
  connector: ConnectorElement;
  slot: ConnectorLabelSlot;
  viewport: Viewport;
}) {
  const elements = useCanvasStore((s) => s.elements);
  const [value, setValue] = useState(connectorLabel(connector.properties, slot));
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    // preventScroll: the container is overflow-hidden, and a scrolled-away canvas would show blank space.
    ref.current?.focus({ preventScroll: true });
    ref.current?.select();
  }, []);
  const finish = () => {
    if (done.current) return;
    done.current = true;
    commitConnectorLabel(connector.id, slot, value);
  };
  const { route } = connectorGeometry(connector, elements);
  const centre = worldToScreen(labelPosition(flattenRoute(route), slot), viewport);
  return (
    <input
      ref={ref}
      aria-label={`${SLOT_NAMES[slot]} label`}
      value={value}
      maxLength={CONNECTOR_LABEL_MAX_LENGTH}
      onChange={(event) => setValue(event.target.value)}
      onBlur={finish}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault();
          ref.current?.blur();
        }
      }}
      className="absolute m-0 rounded-sm border-0 bg-background px-1 text-center text-[13px] text-slate-700 outline-2 outline-blue-600"
      style={{
        left: centre.x - LABEL_EDITOR_WIDTH / 2,
        top: centre.y - LABEL_EDITOR_HEIGHT / 2,
        width: LABEL_EDITOR_WIDTH,
        height: LABEL_EDITOR_HEIGHT,
      }}
    />
  );
}

/** Single-line input over a frame's title (spec 23 "Frame titles"). */
function FrameTitleEditor({ element, viewport }: { element: FrameElement; viewport: Viewport }) {
  const [value, setValue] = useState(element.properties.title);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    ref.current?.select();
  }, []);
  const finish = () => {
    if (done.current) return;
    done.current = true;
    commitText(element.id, value);
  };
  const origin = worldToScreen({ x: element.x, y: element.y }, viewport);
  return (
    <input
      ref={ref}
      aria-label="Frame title"
      value={value}
      maxLength={FRAME_TITLE_MAX_LENGTH}
      onChange={(event) => setValue(event.target.value)}
      onBlur={finish}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault();
          ref.current?.blur();
        }
      }}
      className="absolute m-0 rounded-sm border-0 bg-background px-1 text-[13px] font-medium text-slate-700 outline-2 outline-blue-600"
      style={{
        left: origin.x - 4,
        top: origin.y - FRAME_TITLE_OFFSET - 2,
        width: Math.max(160, Math.min(element.width * viewport.zoom, 480)),
        height: FRAME_TITLE_OFFSET,
      }}
    />
  );
}

type TextElement = Extract<CanvasElement, { type: TextElementType }>;

function isTextElement(element: CanvasElement): element is TextElement {
  return isTextElementType(element.type);
}

function textStyle(element: TextElement): {
  color: string;
  background: string;
  fontSize: number;
  fontFamily: string;
  fontWeight: CSSProperties['fontWeight'];
  fontStyle: CSSProperties['fontStyle'];
  textAlign: CSSProperties['textAlign'];
} {
  switch (element.type) {
    case 'STICKY_NOTE': {
      const p = element.properties;
      return {
        color: p.textColor,
        background: p.backgroundColor,
        fontSize: p.fontSize,
        fontFamily: FONT_STACKS[p.fontFamily],
        fontWeight: 'normal',
        fontStyle: 'normal',
        textAlign: p.textAlign,
      };
    }
    case 'TEXT': {
      const p = element.properties;
      return {
        color: p.color,
        background: 'transparent',
        fontSize: p.fontSize,
        fontFamily: FONT_STACKS[p.fontFamily],
        fontWeight: p.fontWeight ?? 'normal',
        fontStyle: p.fontStyle ?? 'normal',
        textAlign: p.textAlign,
      };
    }
    case 'RECTANGLE':
    case 'ELLIPSE':
    case 'DIAMOND':
    case 'TRIANGLE':
    case 'TERMINATOR':
    case 'PARALLELOGRAM':
    case 'SUBPROCESS':
    case 'PREPARATION':
    case 'INTERMEDIATE_EVENT':
    case 'GATEWAY_EXCLUSIVE':
    case 'GATEWAY_PARALLEL':
    case 'GATEWAY_INCLUSIVE':
    case 'FINAL_STATE': {
      const p = element.properties;
      return {
        color: p.textColor,
        background: 'transparent',
        fontSize: p.fontSize,
        fontFamily: FONT_STACKS.SANS,
        fontWeight: 'normal',
        fontStyle: 'normal',
        textAlign: p.textAlign,
      };
    }
  }
}

function TextEditor({ element, viewport }: { element: TextElement; viewport: Viewport }) {
  const [value, setValue] = useState(element.properties.text);
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);

  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    ref.current?.select();
  }, []);

  const zoom = viewport.zoom;
  const insets = textInsets(element.type, element.width, element.height);
  const padding = insets.y * zoom;
  const paddingX = insets.x * zoom;
  const autoHeight = element.type === 'TEXT';
  const verticalAlign = element.type === 'STICKY_NOTE' ? element.properties.verticalAlign : 'top';

  // Match the canvas layout while typing: text boxes grow with their content, sticky notes keep their vertical
  // alignment (a textarea always starts at the top, so the top padding is computed).
  useLayoutEffect(() => {
    const textarea = ref.current;
    if (!textarea) return;
    textarea.style.paddingTop = `${padding}px`;
    if (autoHeight) {
      textarea.style.height = 'auto';
      textarea.style.height = `${Math.max(textarea.scrollHeight, element.height * zoom)}px`;
      return;
    }
    if (verticalAlign === 'top') return;
    // scrollHeight never drops below the box height, so measure the content with the height collapsed.
    const boxHeight = textarea.style.height;
    textarea.style.height = '0px';
    const content = textarea.scrollHeight - padding * 2;
    textarea.style.height = boxHeight;
    const free = element.height * zoom - padding * 2 - content;
    const offset = verticalAlign === 'middle' ? free / 2 : free;
    textarea.style.paddingTop = `${padding + Math.max(0, offset)}px`;
  }, [value, zoom, padding, autoHeight, verticalAlign, element.height]);

  const finish = () => {
    if (done.current) return;
    done.current = true;
    // Text boxes take the height of their content (measured at the current zoom).
    const height = autoHeight && ref.current ? ref.current.scrollHeight / zoom : undefined;
    commitText(element.id, value, height);
  };

  const origin = worldToScreen({ x: element.x, y: element.y }, viewport);
  const style = textStyle(element);

  return (
    <textarea
      ref={ref}
      aria-label="Edit text"
      value={value}
      spellCheck
      onChange={(event) => setValue(event.target.value)}
      onBlur={finish}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape' || (event.key === 'Enter' && (event.metaKey || event.ctrlKey))) {
          event.preventDefault();
          ref.current?.blur();
        }
      }}
      className="absolute m-0 resize-none overflow-hidden border-0 outline-2 outline-blue-600"
      style={{
        left: origin.x,
        top: origin.y,
        width: element.width * zoom,
        height: element.height * zoom,
        transform: `rotate(${element.rotation}deg)`,
        transformOrigin: '0 0',
        paddingTop: padding,
        paddingBottom: padding,
        paddingLeft: paddingX,
        paddingRight: paddingX,
        fontSize: style.fontSize * zoom,
        fontFamily: style.fontFamily,
        fontWeight: style.fontWeight,
        fontStyle: style.fontStyle,
        lineHeight: 1,
        color: style.color,
        background: style.background,
        textAlign: style.textAlign,
      }}
    />
  );
}
