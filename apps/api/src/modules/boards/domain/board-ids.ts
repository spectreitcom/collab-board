import { type Brand, idType } from '../../../shared/domain';

export type BoardId = Brand<string, 'BoardId'>;
export const BoardId = idType<'BoardId'>();
