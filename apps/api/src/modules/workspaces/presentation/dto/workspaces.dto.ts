import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsIn, IsString, IsUUID, Length, MaxLength } from 'class-validator';

const ASSIGNABLE_ROLES = ['ADMIN', 'MEMBER', 'GUEST'] as const;
const ROLES = ['OWNER', 'ADMIN', 'MEMBER', 'GUEST'] as const;

export class CreateWorkspaceDto {
  @ApiProperty({ example: 'Product design', maxLength: 80 })
  @IsString()
  @Length(1, 80)
  name!: string;
}

export class RenameWorkspaceDto extends CreateWorkspaceDto {}

export class InviteMemberDto {
  @ApiProperty({ example: 'grace@example.com' })
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ enum: ASSIGNABLE_ROLES })
  @IsIn(ASSIGNABLE_ROLES)
  role!: (typeof ASSIGNABLE_ROLES)[number];
}

export class ChangeMemberRoleDto {
  @ApiProperty({ enum: ASSIGNABLE_ROLES })
  @IsIn(ASSIGNABLE_ROLES)
  role!: (typeof ASSIGNABLE_ROLES)[number];
}

export class TransferOwnershipDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  userId!: string;
}

export class WorkspaceResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ROLES }) role!: string;
  @ApiProperty() memberCount!: number;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class WorkspaceListResponseDto {
  @ApiProperty({ type: [WorkspaceResponse] }) items!: WorkspaceResponse[];
}

export class WorkspaceMemberResponse {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty() email!: string;
  @ApiProperty() displayName!: string;
  @ApiProperty({ enum: ROLES }) role!: string;
  @ApiProperty({ format: 'date-time' }) joinedAt!: string;
}

export class WorkspaceMemberListResponseDto {
  @ApiProperty({ type: [WorkspaceMemberResponse] }) items!: WorkspaceMemberResponse[];
}

export class WorkspaceInvitationResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() email!: string;
  @ApiProperty({ enum: ASSIGNABLE_ROLES }) role!: string;
  @ApiProperty({ format: 'uuid' }) invitedBy!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class WorkspaceInvitationListResponseDto {
  @ApiProperty({ type: [WorkspaceInvitationResponse] }) items!: WorkspaceInvitationResponse[];
}

export class CreatedInvitationResponseDto {
  @ApiProperty({ type: WorkspaceInvitationResponse }) invitation!: WorkspaceInvitationResponse;
  @ApiProperty({ description: 'Shown once. Share it as /invitations/<token>.' }) token!: string;
}

export class AcceptedInvitationResponseDto {
  @ApiProperty({ format: 'uuid' }) workspaceId!: string;
}
