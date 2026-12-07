import { MENTION_TOKEN } from '@board/contracts';

/** User ids mentioned in the body (`<@userId>` tokens): unique, in order of first appearance. */
export function extractMentions(body: string): string[] {
  const ids = new Set<string>();
  for (const match of body.matchAll(MENTION_TOKEN)) ids.add(match[1] as string);
  return [...ids];
}

/** Removes the tokens of users that are not allowed; text around them is kept as is. */
export function stripMentions(body: string, allowed: ReadonlySet<string>): string {
  return body.replace(MENTION_TOKEN, (token, id: string) => (allowed.has(id) ? token : ''));
}
