import { ASSET_MAX_BYTES, ASSET_MIME_TYPES } from '@board/contracts';
import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsInt, IsString, IsUrl, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';

export class RequestAssetUploadDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  boardId!: string;

  @ApiProperty({ example: 'photo.png', maxLength: 255 })
  @IsString()
  @Length(1, 255)
  fileName!: string;

  @ApiProperty({ enum: ASSET_MIME_TYPES })
  @IsIn(ASSET_MIME_TYPES)
  mimeType!: (typeof ASSET_MIME_TYPES)[number];

  @ApiProperty({ description: 'Bytes', maximum: ASSET_MAX_BYTES })
  @IsInt()
  @Min(1)
  @Max(ASSET_MAX_BYTES)
  size!: number;
}

export class LinkPreviewRequestDto {
  @ApiProperty({ example: 'https://example.com/article' })
  @IsString()
  @MaxLength(2048)
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true, require_tld: false })
  url!: string;
}

class PresignedPostDto {
  @ApiProperty() url!: string;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  fields!: Record<string, string>;
}

export class AssetUploadTicketDto {
  @ApiProperty({ format: 'uuid' }) assetId!: string;
  @ApiProperty({ type: PresignedPostDto }) upload!: PresignedPostDto;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
}

export class AssetResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) boardId!: string;
  @ApiProperty({ format: 'uuid' }) workspaceId!: string;
  @ApiProperty() originalFileName!: string;
  @ApiProperty({ enum: ASSET_MIME_TYPES }) mimeType!: string;
  @ApiProperty() size!: number;
  @ApiProperty() width!: number;
  @ApiProperty() height!: number;
  @ApiProperty({ enum: ['PENDING', 'READY'] }) status!: string;
  @ApiProperty({ example: '/api/v1/assets/…/content' }) contentUrl!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

class VideoEmbedDto {
  @ApiProperty({ enum: ['youtube', 'vimeo', 'loom'] }) provider!: string;
  @ApiProperty() videoId!: string;
}

export class LinkPreviewResponseDto {
  @ApiProperty() url!: string;
  @ApiProperty() title!: string;
  @ApiProperty() description!: string;
  @ApiProperty() siteName!: string;
  @ApiProperty({ format: 'uuid', nullable: true, type: String }) imageAssetId!: string | null;
  @ApiProperty({ type: VideoEmbedDto, nullable: true }) embed!: VideoEmbedDto | null;
}
