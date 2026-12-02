import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Length,
  MaxLength,
} from 'class-validator';

const SELECTABLE = ['PRIVATE', 'WORKSPACE'] as const;

export class CreateBoardDto {
  @ApiProperty({ example: 'Q3 roadmap', maxLength: 120 })
  @IsString()
  @Length(1, 120)
  name!: string;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional({ enum: SELECTABLE, default: 'WORKSPACE' })
  @IsOptional()
  @IsIn(SELECTABLE)
  visibility?: (typeof SELECTABLE)[number];
}

export class UpdateBoardDto {
  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @IsString()
  @Length(1, 120)
  name?: string;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiPropertyOptional({ enum: SELECTABLE })
  @IsOptional()
  @IsIn(SELECTABLE)
  visibility?: (typeof SELECTABLE)[number];

  @ApiProperty({ description: 'Metadata version the change is based on (409 if stale).' })
  @IsInt()
  @IsPositive()
  expectedVersion!: number;
}

export class DuplicateBoardDto {
  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @IsString()
  @Length(1, 120)
  name?: string;
}

export class BoardListQueryDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  query?: string;

  @ApiPropertyOptional({ enum: ['ACTIVE', 'ARCHIVED'], default: 'ACTIVE' })
  @IsOptional()
  @IsIn(['ACTIVE', 'ARCHIVED'])
  status?: 'ACTIVE' | 'ARCHIVED';
}

export class BoardSearchQueryDto extends BoardListQueryDto {
  @ApiPropertyOptional({ enum: ['all', 'favorites', 'recent'], default: 'all' })
  @IsOptional()
  @IsIn(['all', 'favorites', 'recent'])
  scope?: 'all' | 'favorites' | 'recent';
}

class BoardPermissionsResponse {
  @ApiProperty() canEdit!: boolean;
  @ApiProperty() canComment!: boolean;
  @ApiProperty() canManage!: boolean;
  @ApiProperty() canDelete!: boolean;
}

export class BoardResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) workspaceId!: string;
  @ApiProperty() workspaceName!: string;
  @ApiProperty({ format: 'uuid' }) ownerId!: string;
  @ApiProperty() name!: string;
  @ApiProperty() description!: string;
  @ApiProperty({ nullable: true, type: String }) thumbnailUrl!: string | null;
  @ApiProperty({ enum: ['PRIVATE', 'WORKSPACE', 'SHARED_LINK'] }) visibility!: string;
  @ApiProperty({ enum: ['ACTIVE', 'ARCHIVED', 'DELETED'] }) status!: string;
  @ApiProperty() version!: number;
  @ApiProperty({ enum: ['OWNER', 'EDITOR', 'COMMENTER', 'VIEWER'] }) role!: string;
  @ApiProperty({ type: BoardPermissionsResponse }) permissions!: BoardPermissionsResponse;
  @ApiProperty() isFavorite!: boolean;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time' }) updatedAt!: string;
  @ApiProperty({ format: 'date-time', nullable: true, type: String }) archivedAt!: string | null;
}

export class BoardListResponseDto {
  @ApiProperty({ type: [BoardResponse] }) items!: BoardResponse[];
}

const GRANTABLE = ['EDITOR', 'COMMENTER', 'VIEWER'] as const;

export class GrantBoardPermissionDto {
  @ApiProperty({ format: 'uuid', description: "A member or guest of the board's workspace." })
  @IsUUID()
  userId!: string;

  @ApiProperty({ enum: GRANTABLE })
  @IsIn(GRANTABLE)
  role!: (typeof GRANTABLE)[number];
}

export class UpdateBoardPermissionDto {
  @ApiProperty({ enum: GRANTABLE })
  @IsIn(GRANTABLE)
  role!: (typeof GRANTABLE)[number];
}

class BoardAccessEntryDto {
  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty() displayName!: string;
  @ApiProperty() email!: string;
  @ApiProperty({ enum: ['OWNER', ...GRANTABLE] }) role!: string;
  @ApiProperty({ enum: ['OWNER', 'EXPLICIT'] }) source!: string;
  @ApiProperty({ nullable: true, type: String, format: 'date-time' }) grantedAt!: string | null;
}

export class BoardAccessListDto {
  @ApiProperty({ type: [BoardAccessEntryDto] }) items!: BoardAccessEntryDto[];
}
