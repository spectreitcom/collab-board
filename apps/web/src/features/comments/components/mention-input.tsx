import type { CommentUser, MentionableUser } from '@board/contracts';
import { cn } from '@board/ui/lib/utils';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  type KeyboardEvent,
  type Ref,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { insertMention } from '../mention-text';
import {
  applyDisplayEdit,
  bodyCaret,
  displayCaret,
  mentionQuery,
  toDisplay,
} from '../mention-editing';
import { mentionableQuery } from '../queries';

export interface MentionInputProps {
  boardId: string;
  /** The body with mention tokens `<@userId>`. */
  value: string;
  onChange: (value: string) => void;
  /** Enter (without Shift) while the suggestion list is closed. */
  onSubmit: () => void;
  /** Escape while the suggestion list is closed. */
  onCancel?: () => void;
  /** Names of users already mentioned in `value` (e.g. when editing a comment). */
  mentions?: readonly CommentUser[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  'aria-label': string;
  ref?: Ref<HTMLTextAreaElement | null>;
}

/**
 * Comment textarea with `@` autocompletion (spec 8.3). Shows mentions as `@Name` and stores them as tokens; a
 * displayed mention is edited as a whole. Enter submits, Shift+Enter adds a new line.
 */
export function MentionInput({
  boardId,
  value,
  onChange,
  onSubmit,
  onCancel,
  mentions = [],
  placeholder,
  disabled,
  className,
  'aria-label': ariaLabel,
  ref,
}: MentionInputProps) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle<HTMLTextAreaElement | null, HTMLTextAreaElement | null>(
    ref,
    () => textarea.current,
    [],
  );
  const listId = useId();
  const [picked, setPicked] = useState<ReadonlyMap<string, string>>(() => new Map());
  const names = useMemo(
    () => new Map([...mentions.map((user) => [user.id, user.displayName] as const), ...picked]),
    [mentions, picked],
  );
  const display = useMemo(() => toDisplay(value, names), [value, names]);
  const [caret, setCaret] = useState(display.text.length);
  /** Caret to restore after a controlled update (mention inserted or removed). */
  const pendingCaret = useRef<number | null>(null);
  const [active, setActive] = useState(0);
  /** The query whose list Escape dismissed; the list reopens once the query changes. */
  const [dismissed, setDismissed] = useState<string | null>(null);

  const query = disabled ? null : mentionQuery(display.text, caret, display.spans);
  const open = query !== null && query !== dismissed;
  const suggestions = useQuery({
    ...mentionableQuery(boardId, query ?? ''),
    enabled: open,
    placeholderData: keepPreviousData,
  });
  const users: MentionableUser[] = open ? (suggestions.data?.items ?? []) : [];
  const listOpen = users.length > 0;
  const activeIndex = Math.min(active, Math.max(users.length - 1, 0));

  useLayoutEffect(() => {
    const element = textarea.current;
    if (pendingCaret.current === null || !element) return;
    element.setSelectionRange(pendingCaret.current, pendingCaret.current);
    setCaret(pendingCaret.current);
    pendingCaret.current = null;
  }, [display.text]);

  const pick = (user: MentionableUser) => {
    const nextNames = new Map(names).set(user.id, user.displayName);
    const inserted = insertMention(value, bodyCaret(value, names, caret), user);
    setPicked((current) => new Map(current).set(user.id, user.displayName));
    pendingCaret.current = displayCaret(inserted.body, nextNames, inserted.caret);
    setActive(0);
    onChange(inserted.body);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (listOpen) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setActive((activeIndex + step + users.length) % users.length);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        pick(users[activeIndex]!);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setDismissed(query);
        return;
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      onSubmit();
    } else if (event.key === 'Escape' && onCancel) {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  };

  return (
    <div className="relative">
      <textarea
        ref={textarea}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={listOpen}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={listOpen ? `${listId}-${activeIndex}` : undefined}
        value={display.text}
        placeholder={placeholder}
        disabled={disabled}
        rows={3}
        onChange={(event) => {
          const element = event.currentTarget;
          const next = applyDisplayEdit(value, names, element.value, element.selectionEnd);
          const nextCaret = displayCaret(next, names, bodyCaret(next, names, element.selectionEnd));
          if (toDisplay(next, names).text !== element.value) pendingCaret.current = nextCaret;
          setCaret(nextCaret);
          setActive(0);
          setDismissed(null);
          onChange(next);
        }}
        onSelect={(event) => setCaret(event.currentTarget.selectionEnd)}
        onKeyDown={onKeyDown}
        className={cn(
          'w-full resize-none rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
          className,
        )}
      />
      {listOpen ? (
        <ul
          id={listId}
          role="listbox"
          aria-label="Mention someone"
          className="absolute top-full left-0 z-10 mt-1 max-h-48 w-full overflow-y-auto rounded-md border bg-popover p-1 text-sm shadow-md"
        >
          {users.map((user, index) => (
            <li
              key={user.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              // Keeps the focus in the textarea.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(user)}
              className={cn(
                'cursor-pointer rounded px-2 py-1',
                index === activeIndex && 'bg-accent text-accent-foreground',
              )}
            >
              <span className="font-medium">{user.displayName}</span>{' '}
              <span className="text-xs text-muted-foreground">{user.email}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
