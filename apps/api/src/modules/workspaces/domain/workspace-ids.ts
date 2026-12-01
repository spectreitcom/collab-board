import { type Brand, idType } from '../../../shared/domain';

export type WorkspaceId = Brand<string, 'WorkspaceId'>;
export const WorkspaceId = idType<'WorkspaceId'>();

export type InvitationId = Brand<string, 'InvitationId'>;
export const InvitationId = idType<'InvitationId'>();
