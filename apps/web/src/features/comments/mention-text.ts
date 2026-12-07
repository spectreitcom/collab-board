import { MENTION_TOKEN, type CommentUser } from '@board/contracts';

export type MentionPart = { text: string } | { userId: string; displayName: string };

/** Splits a comment body into plain text and mention parts; tokens of unknown users render as `unknown`. */
export function renderMentions(body: string, mentions: readonly CommentUser[]): MentionPart[] {
  const names = new Map(mentions.map((user) => [user.id, user.displayName]));
  const parts: MentionPart[] = [];
  let last = 0;
  for (const match of body.matchAll(MENTION_TOKEN)) {
    if (match.index > last) parts.push({ text: body.slice(last, match.index) });
    const userId = match[1]!;
    parts.push({ userId, displayName: names.get(userId) ?? 'unknown' });
    last = match.index + match[0].length;
  }
  if (last < body.length) parts.push({ text: body.slice(last) });
  return parts;
}

/** The `@query` right before the caret (the `@` starts the text or follows whitespace). */
const MENTION_QUERY = /(^|\s)@[^\s@<>]*$/;

/** Replaces the `@query` before the caret with the mention token and a space. */
export function insertMention(
  body: string,
  caret: number,
  user: Pick<CommentUser, 'id'>,
): { body: string; caret: number } {
  const before = body.slice(0, caret);
  const match = MENTION_QUERY.exec(before);
  if (!match) return { body, caret };
  const start = match.index + match[1]!.length;
  const token = `<@${user.id}> `;
  return { body: before.slice(0, start) + token + body.slice(caret), caret: start + token.length };
}
