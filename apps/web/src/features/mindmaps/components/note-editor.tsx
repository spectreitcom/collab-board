import { TOPIC_NOTE_MAX_LENGTH } from '@board/contracts';
import { useEffect, useRef, useState } from 'react';

import { NoteView } from './note-view';

export interface NoteEditorProps {
  value: string;
  /**
   * Called with the new text when it changed: on blur, on Mod+Enter and when the field goes away with an uncommitted
   * draft (e.g. another topic was selected before the blur). One call is one undo step.
   */
  onCommit: (value: string) => void;
  readOnly?: boolean;
  /** Focuses the field when it mounts (the note was opened by its icon or shortcut). */
  autoFocus?: boolean;
}

/** A Markdown note field with Edit / Preview tabs. */
export function NoteEditor({
  value,
  onCommit,
  readOnly = false,
  autoFocus = false,
}: NoteEditorProps) {
  const [tab, setTab] = useState<'edit' | 'preview'>('edit');
  const [draft, setDraft] = useState(value);
  const [synced, setSynced] = useState(value);
  /** The note changed elsewhere while the field held an unsaved draft (kept; committing it overwrites the change). */
  const [changedElsewhere, setChangedElsewhere] = useState(false);
  if (value !== synced) {
    setSynced(value);
    if (draft === synced || draft === value) {
      // The note changed from outside (remote edit, undo) or our commit landed: show it.
      setDraft(value);
      setChangedElsewhere(false);
    } else {
      setChangedElsewhere(true);
    }
  }

  const commit = () => {
    if (readOnly || draft === value) return;
    onCommit(draft);
  };

  // An uncommitted draft is committed when the editor unmounts (the blur may never reach it).
  const pending = useRef({ draft, value, readOnly, onCommit });
  useEffect(() => {
    pending.current = { draft, value, readOnly, onCommit };
  });
  useEffect(
    () => () => {
      const last = pending.current;
      if (!last.readOnly && last.draft !== last.value) last.onCommit(last.draft);
    },
    [],
  );

  const tabClass = (active: boolean) =>
    `rounded px-2 py-1 text-xs font-medium ${active ? 'bg-accent text-accent-foreground' : 'text-muted-foreground'}`;

  return (
    <div className="flex flex-col gap-2">
      <div role="tablist" className="flex gap-1">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'edit'}
          className={tabClass(tab === 'edit')}
          onClick={() => setTab('edit')}
        >
          Edit
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'preview'}
          className={tabClass(tab === 'preview')}
          onClick={() => {
            commit();
            setTab('preview');
          }}
        >
          Preview
        </button>
      </div>
      {tab === 'edit' ? (
        <textarea
          aria-label="Note"
          className="min-h-32 w-full resize-y rounded border bg-background p-2 font-mono text-sm"
          value={draft}
          maxLength={TOPIC_NOTE_MAX_LENGTH}
          readOnly={readOnly}
          autoFocus={autoFocus}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              commit();
            }
          }}
        />
      ) : (
        <NoteView markdown={draft} />
      )}
      {changedElsewhere ? (
        <p role="status" className="text-xs text-muted-foreground">
          This note was changed elsewhere.
        </p>
      ) : null}
    </div>
  );
}
