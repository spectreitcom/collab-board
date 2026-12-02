import { z } from 'zod';

export const BoardRoleSchema = z.enum(['OWNER', 'EDITOR', 'COMMENTER', 'VIEWER']);
export type BoardRole = z.infer<typeof BoardRoleSchema>;
export const BoardRole = BoardRoleSchema.enum;

export const BoardKindSchema = z.enum(['WHITEBOARD', 'MIND_MAP']);
export type BoardKind = z.infer<typeof BoardKindSchema>;
export const BoardKind = BoardKindSchema.enum;

export const BoardVisibilitySchema = z.enum(['PRIVATE', 'WORKSPACE', 'SHARED_LINK']);
export type BoardVisibility = z.infer<typeof BoardVisibilitySchema>;
export const BoardVisibility = BoardVisibilitySchema.enum;

export const BoardStatusSchema = z.enum(['ACTIVE', 'ARCHIVED', 'DELETED']);
export type BoardStatus = z.infer<typeof BoardStatusSchema>;
export const BoardStatus = BoardStatusSchema.enum;
