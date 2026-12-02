import type { Asset, AssetUploadTicket, LinkPreview } from '@board/contracts';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Redirect,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiFoundResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';

import { CurrentAuth, type RequestAuth } from '../../../shared/presentation/http/request-auth';
import {
  type AssetUploadTicketView,
  type AssetView,
  CompleteAssetUploadCommand,
  CreateLinkPreviewCommand,
  DeleteAssetCommand,
  GetAssetDownloadUrlQuery,
  GetAssetQuery,
  RequestAssetUploadCommand,
} from '../application';
import {
  AssetResponseDto,
  AssetUploadTicketDto,
  LinkPreviewRequestDto,
  LinkPreviewResponseDto,
  RequestAssetUploadDto,
} from './dto/assets.dto';

@ApiTags('assets')
@ApiCookieAuth()
@Controller()
export class AssetsController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  @Post('assets/uploads')
  @ApiCreatedResponse({
    type: AssetUploadTicketDto,
    description:
      'Presigned POST: send `fields` and then the file as multipart form data to `upload.url`.',
  })
  requestUpload(
    @CurrentAuth() auth: RequestAuth,
    @Body() body: RequestAssetUploadDto,
  ): Promise<AssetUploadTicket> {
    return this.commands.execute<RequestAssetUploadCommand, AssetUploadTicketView>(
      new RequestAssetUploadCommand(
        auth.userId,
        body.boardId,
        body.fileName,
        body.mimeType,
        body.size,
      ),
    );
  }

  @Post('assets/:assetId/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    type: AssetResponseDto,
    description: 'Verifies the uploaded file; invalid files are removed.',
  })
  complete(@CurrentAuth() auth: RequestAuth, @Param('assetId') assetId: string): Promise<Asset> {
    return this.commands.execute<CompleteAssetUploadCommand, AssetView>(
      new CompleteAssetUploadCommand(auth.userId, assetId),
    ) as Promise<Asset>;
  }

  @Get('assets/:assetId')
  @ApiOkResponse({ type: AssetResponseDto })
  get(@CurrentAuth() auth: RequestAuth, @Param('assetId') assetId: string): Promise<Asset> {
    return this.queries.execute<GetAssetQuery, AssetView>(
      new GetAssetQuery(auth.userId, assetId),
    ) as Promise<Asset>;
  }

  @Get('assets/:assetId/content')
  @Redirect()
  @Header('Cache-Control', 'private, max-age=300')
  @ApiFoundResponse({ description: 'Redirects to a short-lived presigned download URL.' })
  async content(
    @CurrentAuth() auth: RequestAuth,
    @Param('assetId') assetId: string,
  ): Promise<{ url: string; statusCode: number }> {
    const url = await this.queries.execute<GetAssetDownloadUrlQuery, string>(
      new GetAssetDownloadUrlQuery(auth.userId, assetId),
    );
    return { url, statusCode: HttpStatus.FOUND };
  }

  @Delete('assets/:assetId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async remove(@CurrentAuth() auth: RequestAuth, @Param('assetId') assetId: string): Promise<void> {
    await this.commands.execute(new DeleteAssetCommand(auth.userId, assetId));
  }

  @Post('boards/:boardId/link-previews')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    type: LinkPreviewResponseDto,
    description:
      'Title, description and image for a link card; video links (YouTube, Vimeo, Loom) include `embed`.',
  })
  linkPreview(
    @CurrentAuth() auth: RequestAuth,
    @Param('boardId') boardId: string,
    @Body() body: LinkPreviewRequestDto,
  ): Promise<LinkPreview> {
    return this.commands.execute<CreateLinkPreviewCommand, LinkPreview>(
      new CreateLinkPreviewCommand(auth.userId, boardId, body.url),
    );
  }
}
