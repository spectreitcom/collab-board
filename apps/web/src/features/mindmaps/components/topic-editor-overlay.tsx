import type { Rect, TopicTextAlign } from '@board/mindmap-engine';

import { type TitleFieldOptions, useTitleField } from '../hooks/use-title-field';
import { layoutTitleText, type TopicFont } from '../model/measure-topic';

export interface TopicEditorOverlayProps extends TitleFieldOptions {
  /** The topic's title font (its `family` is the map's font stack). */
  font: TopicFont;
  textAlign: TopicTextAlign;
  underline: boolean;
  strikethrough: boolean;
  color: string;
  background: string;
  /** Margin around the text (world px). */
  padding: { x: number; y: number };
  /** Width the title wraps at (world px). */
  maxTextWidth: number;
  /** The title area on screen, padding included (world → screen). */
  rect: Rect;
  zoom: number;
}

/**
 * The `<textarea>` over the topic being edited (spec "a positioned `<textarea>` overlay"). Enter commits, Shift + Enter
 * inserts a line break, Escape cancels, Tab commits and adds a child; leaving the field commits. It grows with its
 * text the way the topic will once committed. Keys never reach the editor's window shortcuts.
 */
export function TopicEditorOverlay({
  title,
  initialText,
  font,
  textAlign,
  underline,
  strikethrough,
  color,
  background,
  padding,
  maxTextWidth,
  rect,
  zoom,
  onCommit,
  onCancel,
}: TopicEditorOverlayProps) {
  const field = useTitleField({
    title,
    ...(initialText === undefined ? {} : { initialText }),
    onCommit,
    onCancel,
  });

  const text = layoutTitleText(field.value, font, maxTextWidth);
  // Laid out at the map's own font size and scaled to the zoom: text set at `font.size * zoom` is not exactly
  // `zoom` times as wide (hinting), so a scaled field would wrap words the map fits on one line.
  return (
    <textarea
      {...field.props}
      data-testid="topic-editor"
      rows={1}
      className="absolute m-0 resize-none overflow-hidden border-0 outline-2 outline-blue-600"
      style={{
        left: rect.x,
        top: rect.y,
        width: Math.max(rect.width / zoom, text.width + padding.x * 2),
        height: Math.max(rect.height / zoom, text.height + padding.y * 2),
        padding: `${padding.y}px ${padding.x}px`,
        borderRadius: 4,
        outlineWidth: 2 / zoom,
        transform: `scale(${zoom})`,
        transformOrigin: '0 0',
        fontFamily: font.family,
        fontSize: font.size,
        fontWeight: font.bold ? 'bold' : 'normal',
        fontStyle: font.italic ? 'italic' : 'normal',
        lineHeight: `${font.lineHeight}px`,
        textAlign: textAlign === 'LEFT' ? 'left' : textAlign === 'RIGHT' ? 'right' : 'center',
        textDecoration:
          [underline ? 'underline' : '', strikethrough ? 'line-through' : '']
            .filter(Boolean)
            .join(' ') || 'none',
        color,
        background,
      }}
    />
  );
}
