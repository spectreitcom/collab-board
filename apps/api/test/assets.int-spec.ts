import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import {
  ASSET_MAX_BYTES,
  ASSET_MAX_DIMENSION,
  ASSET_MAX_PIXELS,
  ASSET_MIME_TYPES,
  type Asset,
  type AssetUploadTicket,
  type Board,
  type CreatedWorkspaceInvitation,
  type LinkPreview,
  type Workspace,
} from '@board/contracts';
import { CommandBus } from '@nestjs/cqrs';

import * as domain from '../src/modules/assets/domain';
import { CleanupAbandonedUploadsCommand } from '../src/modules/assets/application';
import { bodyOf, errorOf, signUp, type TestUser } from './support/http';
import { startTestApp, type TestApp } from './support/test-app';

/** 3×2 PNG. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEklEQVR4nGP4z8DAwMDAwMDAAAD/BwECN0aUAAAAAElFTkSuQmCC',
  'base64',
);

describe('Assets and link previews (HTTP + MinIO)', () => {
  let t: TestApp;
  let site: Server;
  let siteUrl: string;

  beforeAll(async () => {
    t = await startTestApp(
      // 1 MB quota to exercise the limit; previews may reach the local test site.
      { ASSET_WORKSPACE_QUOTA_MB: '1', LINK_PREVIEW_ALLOW_PRIVATE_NETWORKS: 'true' },
      { storage: true },
    );
    site = createServer((req, res) => {
      if (req.url === '/article') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(`<html><head><title>Ignored</title>
          <meta property="og:title" content="Release notes">
          <meta property="og:description" content="What changed">
          <meta property="og:site_name" content="Example">
          <meta property="og:image" content="/card.png"></head></html>`);
      } else if (req.url === '/moved') {
        res.writeHead(302, { location: '/article' });
        res.end();
      } else if (req.url === '/card.png') {
        res.writeHead(200, { 'content-type': 'image/png' });
        res.end(PNG);
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve));
    siteUrl = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => site?.close(resolve));
    await t?.stop();
  });

  async function setup() {
    const [owner, member, outsider] = await Promise.all([
      signUp(t.app, 'owner'),
      signUp(t.app, 'member'),
      signUp(t.app, 'outsider'),
    ]);
    const workspace = bodyOf<Workspace>(
      await owner.post('/workspaces', { name: 'Media' }).expect(201),
    );
    const { token } = bodyOf<CreatedWorkspaceInvitation>(
      await owner
        .post(`/workspaces/${workspace.id}/invitations`, { email: member.email, role: 'MEMBER' })
        .expect(201),
    );
    await member.post(`/invitations/${token}/accept`).expect(200);
    const board = bodyOf<Board>(
      await owner.post(`/workspaces/${workspace.id}/boards`, { name: 'Moodboard' }).expect(201),
    );
    return { owner, member, outsider, board };
  }

  function requestUpload(user: TestUser, boardId: string, size: number, mimeType = 'image/png') {
    return user.post('/assets/uploads', { boardId, fileName: 'shot.png', mimeType, size });
  }

  async function sendToStorage(ticket: AssetUploadTicket, content: Buffer, contentType: string) {
    const form = new FormData();
    for (const [key, value] of Object.entries(ticket.upload.fields)) form.append(key, value);
    form.append('file', new Blob([new Uint8Array(content)], { type: contentType }), 'shot.png');
    return fetch(ticket.upload.url, { method: 'POST', body: form });
  }

  async function upload(user: TestUser, boardId: string, content = PNG): Promise<Asset> {
    const ticket = bodyOf<AssetUploadTicket>(
      await requestUpload(user, boardId, content.length).expect(201),
    );
    expect((await sendToStorage(ticket, content, 'image/png')).status).toBe(204);
    return bodyOf<Asset>(await user.post(`/assets/${ticket.assetId}/complete`).expect(200));
  }

  it('keeps the domain rules equal to the published contract limits', () => {
    expect(domain.ASSET_MIME_TYPES).toEqual(ASSET_MIME_TYPES);
    expect(domain.ASSET_MAX_BYTES).toBe(ASSET_MAX_BYTES);
    expect(domain.ASSET_MAX_DIMENSION).toBe(ASSET_MAX_DIMENSION);
    expect(domain.ASSET_MAX_PIXELS).toBe(ASSET_MAX_PIXELS);
  });

  it('uploads with a presigned POST, verifies the file and serves it through a presigned URL', async () => {
    const { owner, member, outsider, board } = await setup();
    const asset = await upload(owner, board.id);
    expect(asset).toMatchObject({
      boardId: board.id,
      mimeType: 'image/png',
      size: PNG.length,
      width: 3,
      height: 2,
      status: 'READY',
      contentUrl: `/api/v1/assets/${asset.id}/content`,
    });
    const [checksum] = await t.sql(`SELECT checksum FROM assets WHERE id = '${asset.id}'`);
    expect(checksum).toMatch(/^[0-9a-f]{64}$/);

    // Board viewers get a redirect to a short-lived signed URL; the bucket itself stays private.
    const redirect = await member.get(`/assets/${asset.id}/content`).expect(302);
    const location = redirect.headers.location as string;
    expect(location).toContain('X-Amz-Signature=');
    const download = await fetch(location);
    expect(download.status).toBe(200);
    expect(download.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await download.arrayBuffer()).equals(PNG)).toBe(true);
    const anonymous = await fetch(location.split('?')[0]!);
    expect(anonymous.status).toBe(403);

    await outsider.get(`/assets/${asset.id}/content`).expect(404);
    await outsider.get(`/assets/${asset.id}`).expect(404);
  });

  it('lets only board editors upload', async () => {
    const { member, outsider, board } = await setup();
    expect(errorOf(await requestUpload(member, board.id, 100).expect(403)).reason).toBe(
      'ASSET_PERMISSION_DENIED',
    );
    await requestUpload(outsider, board.id, 100).expect(404);
    await requestUpload(member, board.id, 100, 'image/svg+xml').expect(400);
  });

  it('rejects content that does not match its type and removes it', async () => {
    const { owner, board } = await setup();
    const fake = Buffer.from('<html><script>alert(1)</script></html>');
    const ticket = bodyOf<AssetUploadTicket>(
      await requestUpload(owner, board.id, fake.length).expect(201),
    );
    expect((await sendToStorage(ticket, fake, 'image/png')).status).toBe(204);
    const res = await owner.post(`/assets/${ticket.assetId}/complete`).expect(422);
    expect(errorOf(res).reason).toBe('INVALID_FILE_CONTENT');
    await owner.get(`/assets/${ticket.assetId}`).expect(404);
  });

  it('enforces the declared type in the storage policy', async () => {
    const { owner, board } = await setup();
    const ticket = bodyOf<AssetUploadTicket>(
      await requestUpload(owner, board.id, PNG.length).expect(201),
    );
    // The policy pins the Content-Type form field; a client cannot store the file as another type.
    const tampered = {
      ...ticket,
      upload: {
        ...ticket.upload,
        fields: { ...ticket.upload.fields, 'Content-Type': 'text/html' },
      },
    };
    expect((await sendToStorage(tampered, PNG, 'text/html')).status).toBe(403);
    expect(errorOf(await owner.post(`/assets/${ticket.assetId}/complete`).expect(422)).reason).toBe(
      'UPLOAD_NOT_FOUND',
    );
  });

  it('enforces the workspace quota (pending uploads count)', async () => {
    const { owner, board } = await setup();
    await requestUpload(owner, board.id, 600_000).expect(201);
    expect(errorOf(await requestUpload(owner, board.id, 600_000).expect(422)).reason).toBe(
      'STORAGE_QUOTA_EXCEEDED',
    );
  });

  it('removes abandoned uploads', async () => {
    const { owner, board } = await setup();
    const ticket = bodyOf<AssetUploadTicket>(
      await requestUpload(owner, board.id, PNG.length).expect(201),
    );
    await t.sql(
      `UPDATE assets SET created_at = now() - interval '2 hours' WHERE id = '${ticket.assetId}'`,
    );
    const removed = await t.app
      .get(CommandBus)
      .execute<CleanupAbandonedUploadsCommand, number>(new CleanupAbandonedUploadsCommand());
    expect(removed).toBeGreaterThanOrEqual(1);
    expect(await t.sql(`SELECT id FROM assets WHERE id = '${ticket.assetId}'`)).toEqual([]);
  });

  it('builds link previews (following redirects) and stores the preview image as an asset', async () => {
    const { owner, member, board } = await setup();
    const preview = bodyOf<LinkPreview>(
      await owner
        .post(`/boards/${board.id}/link-previews`, { url: `${siteUrl}/moved` })
        .expect(200),
    );
    expect(preview).toMatchObject({
      url: `${siteUrl}/article`,
      title: 'Release notes',
      description: 'What changed',
      siteName: 'Example',
      embed: null,
    });
    expect(preview.imageAssetId).toBeTruthy();
    const image = bodyOf<Asset>(await member.get(`/assets/${preview.imageAssetId}`).expect(200));
    expect(image).toMatchObject({ status: 'READY', width: 3, height: 2 });

    // Unreachable pages still give a card with the address.
    const missing = bodyOf<LinkPreview>(
      await owner.post(`/boards/${board.id}/link-previews`, { url: `${siteUrl}/nope` }).expect(200),
    );
    expect(missing).toMatchObject({ title: '', siteName: '127.0.0.1', imageAssetId: null });

    // Only editors may create previews (they store assets on the board).
    await member
      .post(`/boards/${board.id}/link-previews`, { url: `${siteUrl}/article` })
      .expect(403);
    await owner
      .post(`/boards/${board.id}/link-previews`, { url: 'javascript:alert(1)' })
      .expect(400);
  });
});
