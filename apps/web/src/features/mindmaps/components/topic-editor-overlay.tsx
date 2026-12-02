import { TOPIC_TITLE_MAX_LENGTH } from '@board/contracts';
import type { Rect } from '@board/mindmap-engine';
import { useLayoutEffect, useRef, useState } from 'react';

import { keyInputOf, resolveMindMapShortcut } from '../hooks/mindmap-shortcuts';
import { layoutTopicTitle, TOPIC_PLACEHOLDER } from '../model/measure-topic';
import { TOPIC_FONT_FAMILY, type TopicLevel, TOPIC_STYLES } from '../model/topic-theme';

export type CommitFollowUp = 'stop' | 'addChild';
/** How editing ended: a key (focus goes back to the map) or leaving the field (focus stays where the user put it). */
export type EditEndSource = 'keyboard' | 'blur';

export interface TopicEditorOverlayProps {
  title: string;
  /** Replaces the title (editing was started by typing this character). */
  initialText?: string;
  level: TopicLevel;
  /** The topic box on screen (world → screen). */
  rect: Rect;
  zoom: number;
  onCommit: (title: string, then: CommitFollowUp, source: EditEndSource) => void;
  onCancel: () => void;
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
  const [value, setValue] = useState(initialText ?? title);
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);

  // Focus synchronously on mount, so a composition (dead key, IME) that started editing lands in the field.
  useLayoutEffect(() => {
    const textarea = ref.current;
    if (!textarea) return;
    textarea.focus();
    if (initialText === undefined) textarea.select();
    else textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    // Only on mount: the props describe how editing started.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = (then: CommitFollowUp, source: EditEndSource) => {
    if (done.current) return;
    done.current = true;
    onCommit(value, then, source);
  };
  const cancel = () => {
    if (done.current) return;
    done.current = true;
    onCancel();
  };

  const style = TOPIC_STYLES[level];
  const size = layoutTopicTitle(value, level);
  return (
    <textarea
      ref={ref}
      aria-label="Topic title"
      data-testid="topic-editor"
      value={value}
      placeholder={TOPIC_PLACEHOLDER}
      maxLength={TOPIC_TITLE_MAX_LENGTH}
      spellCheck
      rows={1}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => finish('stop', 'blur')}
      onKeyDown={(event) => {
        event.stopPropagation();
        const action = resolveMindMapShortcut(keyInputOf(event.nativeEvent, true));
        if (!action) return;
        event.preventDefault();
        if (action.type === 'commitEdit') finish('stop', 'keyboard');
        else if (action.type === 'commitAndAddChild') finish('addChild', 'keyboard');
        else if (action.type === 'cancelEdit') cancel();
      }}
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
