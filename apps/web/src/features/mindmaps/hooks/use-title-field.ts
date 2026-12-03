import { TOPIC_TITLE_MAX_LENGTH } from '@board/contracts';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { TOPIC_PLACEHOLDER } from '../model/measure-topic';
import { keyInputOf, resolveMindMapShortcut } from './mindmap-shortcuts';

export type CommitFollowUp = 'stop' | 'addChild';
/** How editing ended: a key (focus goes back to the view) or leaving the field (focus stays where the user put it). */
export type EditEndSource = 'keyboard' | 'blur';

export interface TitleFieldOptions {
  title: string;
  /** Replaces the title (editing was started by typing this character). */
  initialText?: string;
  onCommit: (title: string, then: CommitFollowUp, source: EditEndSource) => void;
  onCancel: () => void;
  /** Accessible name, placeholder and length limit of the field (defaults: a topic title). */
  label?: string;
  placeholder?: string;
  maxLength?: number;
}

export interface TitleField {
  value: string;
  /** Spread onto the `<textarea>`. */
  props: {
    ref: RefObject<HTMLTextAreaElement | null>;
    'aria-label': string;
    value: string;
    placeholder: string;
    maxLength: number;
    spellCheck: boolean;
    onChange: (event: { target: { value: string } }) => void;
    onBlur: () => void;
    onKeyDown: (event: ReactKeyboardEvent<HTMLTextAreaElement>) => void;
  };
}

/**
 * The title textarea shared by the map overlay and the outline (spec "Keyboard"): Enter commits, Shift + Enter inserts
 * a line break, Escape cancels, Tab commits and adds a child, leaving the field commits; keys of an IME composition
 * stay in the field. It is focused on mount, so a composition that started editing lands in it. Keys never reach the
 * editor's window shortcuts. Commits and cancels happen once.
 */
export function useTitleField({
  title,
  initialText,
  onCommit,
  onCancel,
  label = 'Topic title',
  placeholder = TOPIC_PLACEHOLDER,
  maxLength = TOPIC_TITLE_MAX_LENGTH,
}: TitleFieldOptions): TitleField {
  const [value, setValue] = useState(initialText ?? title);
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);

  useLayoutEffect(() => {
    const textarea = ref.current;
    if (!textarea) return;
    textarea.focus();
    if (initialText === undefined) textarea.select();
    else textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    // Only on mount: the options describe how editing started.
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

  return {
    value,
    props: {
      ref,
      'aria-label': label,
      value,
      placeholder,
      maxLength,
      spellCheck: true,
      onChange: (event) => setValue(event.target.value),
      onBlur: () => finish('stop', 'blur'),
      onKeyDown: (event) => {
        event.stopPropagation();
        const action = resolveMindMapShortcut(keyInputOf(event.nativeEvent, true));
        if (!action) return;
        event.preventDefault();
        if (action.type === 'commitEdit') finish('stop', 'keyboard');
        else if (action.type === 'commitAndAddChild') finish('addChild', 'keyboard');
        else if (action.type === 'cancelEdit') cancel();
      },
    },
  };
}
