import type { CommentThread } from '@board/contracts';
import { Button } from '@board/ui/components/button';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

import { commentsApi } from '~/services/api-client';

import { upsertThread } from '../cache';
import type { CommentAnchor } from '../composer-store';
import { MentionInput } from './mention-input';

export interface CommentComposerProps {
  boardId: string;
  anchor: CommentAnchor;
  /** The anchor in screen pixels relative to the overlay. */
  position: { x: number; y: number };
  onPosted: (thread: CommentThread) => void;
  onCancel: () => void;
}

/** Popover for the first comment of a new thread. Escape, or leaving it while empty, cancels. */
export function CommentComposer({
  boardId,
  anchor,
  position,
  onPosted,
  onCancel,
}: CommentComposerProps) {
  const qc = useQueryClient();
  const [body, setBody] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const trimmed = body.trim();

  useEffect(() => {
    // Deferred: the composer opens on pointerdown, and the browser's own focus handling for that press runs after it.
    const timer = setTimeout(() => input.current?.focus({ preventScroll: true }));
    return () => clearTimeout(timer);
  }, []);

  const create = useMutation({
    mutationFn: () =>
      commentsApi.create(boardId, {
        ...(anchor.elementId ? { elementId: anchor.elementId } : {}),
        x: anchor.x,
        y: anchor.y,
        body: trimmed,
      }),
    onSuccess: (thread) => {
      upsertThread(qc, thread);
      onPosted(thread);
    },
  });

  const submit = () => {
    if (trimmed && !create.isPending) create.mutate();
  };

  return (
    <div
      role="dialog"
      aria-label="New comment"
      className="pointer-events-auto absolute w-72 rounded-lg border bg-background p-2 shadow-lg"
      style={{ left: position.x + 12, top: position.y + 12 }}
      onPointerDown={(event) => event.stopPropagation()}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        if (!body.trim() && !create.isPending) onCancel();
      }}
    >
      <MentionInput
        ref={input}
        boardId={boardId}
        value={body}
        onChange={setBody}
        onSubmit={submit}
        onCancel={onCancel}
        placeholder="Add a comment… Use @ to mention"
        aria-label="Comment"
      />
      {create.isError ? (
        <p role="alert" className="mt-1 text-xs text-destructive">
          The comment could not be posted. Try again.
        </p>
      ) : null}
      <div className="mt-2 flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" size="sm" disabled={!trimmed || create.isPending} onClick={submit}>
          Post
        </Button>
      </div>
    </div>
  );
}
