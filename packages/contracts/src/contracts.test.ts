import { describe, expect, it } from 'vitest';

import {
  BoardRole,
  CursorPageQuerySchema,
  ErrorResponseSchema,
  MAX_PAGE_SIZE,
  RevisionSchema,
} from './index.js';

describe('RevisionSchema', () => {
  it.each(['0', '1', '9007199254740993'])('accepts %s', (value) => {
    expect(RevisionSchema.safeParse(value).success).toBe(true);
  });

  it.each(['', '-1', '01', '1.5', 'abc'])('rejects %j', (value) => {
    expect(RevisionSchema.safeParse(value).success).toBe(false);
  });
});

describe('CursorPageQuerySchema', () => {
  it('applies the default limit and coerces strings', () => {
    expect(CursorPageQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(CursorPageQuerySchema.parse({ limit: '5' }).limit).toBe(5);
  });

  it('rejects limits above the maximum', () => {
    expect(CursorPageQuerySchema.safeParse({ limit: MAX_PAGE_SIZE + 1 }).success).toBe(false);
  });
});

describe('ErrorResponseSchema', () => {
  it('requires a known error code', () => {
    expect(ErrorResponseSchema.safeParse({ code: 'NOPE', message: 'x' }).success).toBe(false);
    expect(ErrorResponseSchema.safeParse({ code: 'VERSION_CONFLICT', message: 'x' }).success).toBe(
      true,
    );
  });
});

describe('enum objects', () => {
  it('expose values usable as constants', () => {
    expect(BoardRole.OWNER).toBe('OWNER');
  });
});
