import { idType } from '../../../shared/domain';

/** Route ids are parsed with these; malformed input is answered like an unknown id (404), never a 500. */
export const CommentId = idType<'CommentId'>();
export const BoardId = idType<'CommentsBoardId'>();
