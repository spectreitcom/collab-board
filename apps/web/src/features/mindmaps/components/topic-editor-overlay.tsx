import type { Rect } from '@board/mindmap-engine';

import { type TitleFieldOptions, useTitleField } from '../hooks/use-title-field';
import { layoutTopicTitle } from '../model/measure-topic';
import { TOPIC_FONT_FAMILY, type TopicLevel, TOPIC_STYLES } from '../model/topic-theme';

export interface TopicEditorOverlayProps extends TitleFieldOptions {
  level: TopicLevel;
  /** The topic box on screen (world → screen). */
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
  level,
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

  const style = TOPIC_STYLES[level];
  const size = layoutTopicTitle(field.value, level);
  return (
    <textarea
      {...field.props}
      data-testid="topic-editor"
      rows={1}
      className="absolute m-0 resize-none overflow-hidden border-0 text-center outline-2 outline-blue-600"
      style={{
        left: rect.x,
        top: rect.y,
        width: Math.max(rect.width, size.width * zoom),
        height: Math.max(rect.height, size.height * zoom),
        padding: `${style.paddingY * zoom}px ${style.paddingX * zoom}px`,
        borderRadius: style.cornerRadius * zoom,
        fontFamily: TOPIC_FONT_FAMILY,
        fontSize: style.fontSize * zoom,
        fontWeight: style.fontWeight,
        lineHeight: `${style.lineHeight * zoom}px`,
        color: style.textColor,
        background: style.fill,
      }}
    />
  );
}
