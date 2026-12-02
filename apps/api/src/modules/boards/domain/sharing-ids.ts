import { type Brand, idType } from '../../../shared/domain';

export type BoardInvitationId = Brand<string, 'BoardInvitationId'>;
export const BoardInvitationId = idType<'BoardInvitationId'>();

export type ShareLinkId = Brand<string, 'ShareLinkId'>;
export const ShareLinkId = idType<'ShareLinkId'>();
