import type { CommentThread } from '@board/contracts';
import { Button } from '@board/ui/components/button';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { notificationKeys } from '~/features/notifications/queries';
import { commentsApi } from '~/services/api-client';

import { upsertThread } from '../cache';
import { useCommentComposerStore } from '../composer-store';
import { CommentItem } from './comment-item';
import { MentionInput } from './mention-input';

export interface ThreadPopoverProps {
  thread: CommentThread;
  /** Top-left corner of the popover in screen pixels relative to the overlay. */
  position: { x: number; y: number };
  userId: string;
  /** May reply, resolve, reopen, edit own and delete (the board is not archived). */
  canComment: boolean;
  /** Board manager: may delete anyone's comment (still needs `canComment`). */
  canManage: boolean;
  /** Keep it stable: the outside-press listener is re-registered when it changes. */
  onClose: () => void;
}

/**
 * A thread's comments with Resolve/Reopen and a reply box (spec 8.3). Opening it marks the thread as seen (the
 * user's notifications about it become read). Escape or a press outside closes it; an unsent reply stays as the
 * thread's draft. Keys pressed inside never reach the canvas shortcuts.
 */
export function ThreadPopover({
  thread,
  position,
  userId,
  canComment,
  canManage,
  onClose,
}: ThreadPopoverProps) {
  const qc = useQueryClient();
  const root = useRef<HTMLDivElement>(null);
  // Kept in the store: Escape or a press outside closes the popover without losing an unsent reply.
  const reply = useCommentComposerStore((s) => s.replyDrafts[thread.id] ?? '');
  const setReply = (body: string) =>
    useCommentComposerStore.getState().setReplyDraft(thread.id, body);
  const trimmed = reply.trim();
  const resolved = thread.status === 'RESOLVED';
  const notice = (text: string) => useCommentComposerStore.getState().showNotice(text);

  useEffect(() => {
    commentsApi
      .seen(thread.id)
      .then(() => qc.invalidateQueries({ queryKey: notificationKeys.all }))
      .catch(() => {
        // Not critical: the notifications stay unread.
      });
  }, [qc, thread.id]);

  useEffect(() => {
    // Deferred: the popover opens on a click, and the browser's focus handling for that press runs after it.
    const timer = setTimeout(() => {
      if (!root.current?.contains(document.activeElement))
        root.current?.focus({ preventScroll: true });
    });
    return () => clearTimeout(timer);
  }, [thread.id]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target)) return;
      onClose();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [onClose]);

  const status = useMutation({
    mutationFn: () => (resolved ? commentsApi.reopen(thread.id) : commentsApi.resolve(thread.id)),
    onSuccess: (updated) => upsertThread(qc, updated),
    onError: () =>
      notice(resolved ? 'The thread could not be reopened.' : 'The thread could not be resolved.'),
  });

  const post = useMutation({
    mutationFn: (body: string) => commentsApi.reply(thread.id, { body }),
    onSuccess: (updated) => {
      upsertThread(qc, updated);
      setReply('');
    },
    onError: () => notice('The reply could not be posted.'),
  });

  const submit = () => {
    if (trimmed && !post.isPending) post.mutate(trimmed);
  };

  return (
    <div
      ref={root}
      role="dialog"
      aria-label="Comment thread"
      tabIndex={-1}
      data-testid="thread-popover"
      className="pointer-events-auto absolute flex max-h-[420px] w-80 flex-col rounded-lg border bg-background shadow-lg outline-none"
      style={{ left: position.x, top: position.y }}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        // Canvas shortcuts (Delete, tool keys…) must not act while the popover has the focus.
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div className="flex items-center gap-1 border-b px-3 py-2">
        <div className="min-w-0 flex-1 text-xs text-muted-foreground">
          {resolved ? (
            <span>Resolved{thread.resolvedBy ? ` by ${thread.resolvedBy.displayName}` : ''}</span>
          ) : (
            <span>
              {thread.comments.length === 1 ? '1 comment' : `${thread.comments.length} comments`}
            </span>
          )}
        </div>
        {canComment ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={status.isPending}
            onClick={() => status.mutate()}
          >
            {resolved ? <RotateCcw aria-hidden /> : <Check aria-hidden />}
            {resolved ? 'Reopen' : 'Resolve'}
          </Button>
        ) : null}
        <button
          type="button"
          aria-label="Close thread"
          onClick={onClose}
          className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <ul className="min-h-0 flex-1 divide-y overflow-y-auto">
        {thread.comments.map((comment) => {
          const own = comment.author.id === userId;
          return (
            <CommentItem
              key={comment.id}
              boardId={thread.boardId}
              comment={comment}
              canEdit={canComment && own}
              canDelete={canComment && (own || canManage)}
              onThreadDeleted={onClose}
            />
          );
        })}
      </ul>
      {canComment ? (
        <div className="grid gap-2 border-t p-2">
          <MentionInput
            boardId={thread.boardId}
            value={reply}
            onChange={setReply}
            onSubmit={submit}
            onCancel={onClose}
            placeholder="Reply… Use @ to mention"
            aria-label="Reply"
          />
          <div className="flex justify-end">
            <Button type="button" size="sm" disabled={!trimmed || post.isPending} onClick={submit}>
              Reply
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
