import { describe, expect, it } from 'vitest';

import {
  AddCommentRequestSchema,
  COMMENT_BODY_MAX_LENGTH,
  CommentSchema,
  CreateCommentThreadRequestSchema,
  MENTION_TOKEN,
} from './index.js';

const user = { id: '3f1c7a52-9a52-4d6b-8c0e-0a3a9a5b7c11', displayName: 'Ada' };

describe('comment contracts', () => {
  it('rejects a body over the limit and an empty body', () => {
    expect(
      AddCommentRequestSchema.safeParse({ body: 'a'.repeat(COMMENT_BODY_MAX_LENGTH) }).success,
    ).toBe(true);
    expect(
      AddCommentRequestSchema.safeParse({ body: 'a'.repeat(COMMENT_BODY_MAX_LENGTH + 1) }).success,
    ).toBe(false);
    expect(AddCommentRequestSchema.safeParse({ body: '' }).success).toBe(false);
    expect(
      CreateCommentThreadRequestSchema.safeParse({ x: 0, y: 0, body: 'a'.repeat(5001) }).success,
    ).toBe(false);
  });

  it('limits thread coordinates', () => {
    expect(
      CreateCommentThreadRequestSchema.safeParse({ x: 2_000_000, y: 0, body: 'hi' }).success,
    ).toBe(false);
    expect(CreateCommentThreadRequestSchema.safeParse({ x: -5, y: 7, body: 'hi' }).success).toBe(
      true,
    );
  });

  it('parses a deleted comment with an empty body', () => {
    const parsed = CommentSchema.safeParse({
      id: '3f1c7a52-9a52-4d6b-8c0e-0a3a9a5b7c12',
      threadId: '3f1c7a52-9a52-4d6b-8c0e-0a3a9a5b7c13',
      author: user,
      body: '',
      mentions: [],
      createdAt: '2026-12-07T10:00:00.000Z',
      editedAt: null,
      deleted: true,
    });
    expect(parsed.success).toBe(true);
  });

  it('matches mention tokens', () => {
    const text = `hi <@${user.id}> and <@nope>`;
    expect([...text.matchAll(MENTION_TOKEN)].map((m) => m[1])).toEqual([user.id]);
  });
});
