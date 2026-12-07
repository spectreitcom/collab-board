import type { Comment, CommentThread } from '@board/contracts';
import { Button } from '@board/ui/components/button';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MoreHorizontal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { relativeTime } from '~/lib/relative-time';
import { commentsApi } from '~/services/api-client';

import { removeThread, upsertThread } from '../cache';
import { useCommentComposerStore } from '../composer-store';
import { renderMentions } from '../mention-text';
import { MentionInput } from './mention-input';

export interface CommentItemProps {
  boardId: string;
  comment: Comment;
  /** The current user wrote the comment and may still comment on the board. */
  canEdit: boolean;
  /** The author or a board manager, on a board that is not read-only. */
  canDelete: boolean;
  /** The server deleted the whole thread (its only comment was deleted). */
  onThreadDeleted: () => void;
}

/** One comment of a thread: author, time, body with highlighted mentions and a ⋯ menu for Edit / Delete. */
export function CommentItem({
  boardId,
  comment,
  canEdit,
  canDelete,
  onThreadDeleted,
}: CommentItemProps) {
  const qc = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mode, setMode] = useState<'view' | 'edit' | 'confirm-delete'>('view');
  const [draft, setDraft] = useState(comment.body);
  const editInput = useRef<HTMLTextAreaElement>(null);
  const trimmed = draft.trim();

  useEffect(() => {
    if (mode === 'edit') editInput.current?.focus({ preventScroll: true });
  }, [mode]);

  const notice = (text: string) => useCommentComposerStore.getState().showNotice(text);

  const update = useMutation({
    mutationFn: () => commentsApi.update(comment.id, { body: trimmed }),
    onSuccess: (thread: CommentThread) => {
      upsertThread(qc, thread);
      setMode('view');
    },
    onError: () => notice('The comment could not be saved.'),
  });

  const remove = useMutation({
    mutationFn: () => commentsApi.remove(comment.id),
    onSuccess: (thread: CommentThread | null) => {
      if (thread) {
        upsertThread(qc, thread);
        setMode('view');
      } else {
        removeThread(qc, boardId, comment.threadId);
        onThreadDeleted();
      }
    },
    onError: () => notice('The comment could not be deleted.'),
  });

  const save = () => {
    if (!trimmed || update.isPending) return;
    if (trimmed === comment.body) {
      setMode('view');
      return;
    }
    update.mutate();
  };

  const hasActions = !comment.deleted && (canEdit || canDelete);

  return (
    <li className="group grid gap-0.5 px-3 py-2">
      <div className="flex items-center gap-2 text-xs">
        <span className="truncate font-medium text-foreground">{comment.author.displayName}</span>
        <span className="shrink-0 text-muted-foreground">{relativeTime(comment.createdAt)}</span>
        {comment.editedAt && !comment.deleted ? (
          <span className="shrink-0 text-muted-foreground">(edited)</span>
        ) : null}
        {hasActions && mode === 'view' ? (
          <div className="relative ml-auto">
            <button
              type="button"
              aria-label="Comment actions"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
              className="grid size-6 place-items-center rounded text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <MoreHorizontal className="size-4" aria-hidden />
            </button>
            {menuOpen ? (
              <div
                role="menu"
                aria-label="Comment actions"
                className="absolute top-full right-0 z-10 mt-1 grid w-28 rounded-md border bg-popover p-1 text-sm shadow-md"
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') return;
                  event.stopPropagation();
                  setMenuOpen(false);
                }}
              >
                {canEdit ? (
                  <MenuItem
                    onSelect={() => {
                      setMenuOpen(false);
                      setDraft(comment.body);
                      setMode('edit');
                    }}
                  >
                    Edit
                  </MenuItem>
                ) : null}
                {canDelete ? (
                  <MenuItem
                    destructive
                    onSelect={() => {
                      setMenuOpen(false);
                      setMode('confirm-delete');
                    }}
                  >
                    Delete
                  </MenuItem>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      {comment.deleted ? (
        <p className="text-sm text-muted-foreground italic">Comment deleted</p>
      ) : mode === 'edit' ? (
        <div className="grid gap-2">
          <MentionInput
            ref={editInput}
            boardId={boardId}
            value={draft}
            onChange={setDraft}
            onSubmit={save}
            onCancel={() => setMode('view')}
            mentions={comment.mentions}
            aria-label="Edit comment"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setMode('view')}>
              Cancel
            </Button>
            <Button type="button" size="sm" disabled={!trimmed || update.isPending} onClick={save}>
              Save
            </Button>
          </div>
        </div>
      ) : (
        <CommentBody comment={comment} />
      )}
      {mode === 'confirm-delete' ? (
        <div className="mt-1 flex items-center gap-2 rounded-md bg-muted px-2 py-1.5 text-xs">
          <span className="flex-1">Delete this comment?</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => setMode('view')}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            Delete
          </Button>
        </div>
      ) : null}
    </li>
  );
}

function CommentBody({ comment }: { comment: Comment }) {
  return (
    <p className="text-sm break-words whitespace-pre-wrap">
      {renderMentions(comment.body, comment.mentions).map((part, index) =>
        'text' in part ? (
          <span key={index}>{part.text}</span>
        ) : (
          <span key={index} className="font-medium text-primary">
            @{part.displayName}
          </span>
        ),
      )}
    </p>
  );
}

function MenuItem({
  children,
  destructive = false,
  onSelect,
}: {
  children: string;
  destructive?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onSelect}
      className={
        destructive
          ? 'rounded px-2 py-1 text-left text-destructive outline-none hover:bg-accent focus-visible:bg-accent'
          : 'rounded px-2 py-1 text-left outline-none hover:bg-accent focus-visible:bg-accent'
      }
    >
      {children}
    </button>
  );
}
