import type { CommentThread } from '@board/contracts';

import type { ThreadFilter } from './composer-store';
import { renderMentions } from './mention-text';

/** The latest moment something happened in a thread: created, commented, edited or resolved. */
export function lastActivity(thread: CommentThread): number {
  let latest = Date.parse(thread.createdAt);
  for (const comment of thread.comments) {
    latest = Math.max(latest, Date.parse(comment.createdAt));
    if (comment.editedAt) latest = Math.max(latest, Date.parse(comment.editedAt));
  }
  if (thread.resolvedAt) latest = Math.max(latest, Date.parse(thread.resolvedAt));
  return latest;
}

/** Threads matching the panel filter, the most recently active first. */
export function filterThreads(
  threads: readonly CommentThread[],
  filter: ThreadFilter,
): CommentThread[] {
  return threads
    .filter((thread) => filter === 'ALL' || thread.status === filter)
    .map((thread) => ({ thread, at: lastActivity(thread) }))
    .sort((a, b) => b.at - a.at)
    .map(({ thread }) => thread);
}

/** A comment body as plain text with mentions shown as `@Name`. */
export function plainText(body: string, mentions: Parameters<typeof renderMentions>[1]): string {
  return renderMentions(body, mentions)
    .map((part) => ('text' in part ? part.text : `@${part.displayName}`))
    .join('');
}
