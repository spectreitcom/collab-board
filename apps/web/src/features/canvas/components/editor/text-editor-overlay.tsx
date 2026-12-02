import type { CanvasElement } from '@board/contracts';
import { type Viewport, worldToScreen } from '@board/canvas-engine';
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { commitText } from '../../model/editor-commands';
import { FONT_STACKS, TEXT_PADDING, type TextElementType } from '../../model/element-model';
import { editingElementId, useCanvasStore, useToolStore, useViewportStore } from '../../stores';

/** Accessible HTML textarea positioned over the element being edited (spec section 24). */
export function TextEditorOverlay() {
  const editingId = useToolStore((s) => editingElementId(s.interaction));
  const element = useCanvasStore((s) => (editingId ? s.elements[editingId] : undefined));
  const viewport = useViewportStore((s) => s.viewport);
  if (!element || !isTextElement(element)) return null;
  return <TextEditor key={element.id} element={element} viewport={viewport} />;
}

type TextElement = Extract<CanvasElement, { type: TextElementType }>;

function isTextElement(element: CanvasElement): element is TextElement {
  return element.type in TEXT_PADDING;
}

function textStyle(element: TextElement): {
  color: string;
  background: string;
  fontSize: number;
  fontFamily: string;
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
        textAlign: p.textAlign,
      };
    }
    case 'RECTANGLE':
    case 'ELLIPSE':
    case 'DIAMOND':
    case 'TRIANGLE': {
      const p = element.properties;
      return {
        color: p.textColor,
        background: 'transparent',
        fontSize: p.fontSize,
        fontFamily: FONT_STACKS.SANS,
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
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const zoom = viewport.zoom;
  const padding = TEXT_PADDING[element.type] * zoom;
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
        padding,
        fontSize: style.fontSize * zoom,
        fontFamily: style.fontFamily,
        lineHeight: 1,
        color: style.color,
        background: style.background,
        textAlign: style.textAlign,
      }}
    />
  );
}
