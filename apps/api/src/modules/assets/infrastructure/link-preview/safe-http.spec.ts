import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { gzipSync } from 'node:zlib';

import { UrlNotAllowedException } from '../../domain';
import { safeFetch } from './safe-http';

describe('safeFetch', () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    server = createServer((req, res) => {
      switch (req.url ?? '') {
        case '/page':
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
          return res.end('<title>Hi</title>');
        case '/redirect':
          res.writeHead(301, { location: '/page' });
          return res.end();
        case '/loop':
          res.writeHead(302, { location: '/loop' });
          return res.end();
        case '/big':
          res.writeHead(200, { 'content-type': 'image/png' });
          return res.end(Buffer.alloc(2048));
        case '/bomb':
          res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' });
          return res.end(gzipSync(Buffer.alloc(1024 * 1024, 'a')));
        default:
          res.writeHead(200, { 'content-type': 'application/octet-stream' });
          return res.end('x');
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  const allowed = {
    accept: ['text/html'],
    maxBytes: 1024,
    truncate: true,
    allowPrivateNetworks: true,
  };

  it('refuses loopback and private addresses unless explicitly allowed', async () => {
    await expect(
      safeFetch(`${base}/page`, { ...allowed, allowPrivateNetworks: false }),
    ).rejects.toBeInstanceOf(UrlNotAllowedException);
    await expect(
      safeFetch('http://169.254.169.254/latest/meta-data', {
        ...allowed,
        allowPrivateNetworks: false,
      }),
    ).rejects.toBeInstanceOf(UrlNotAllowedException);
    await expect(
      safeFetch('http://[::1]/', { ...allowed, allowPrivateNetworks: false }),
    ).rejects.toBeInstanceOf(UrlNotAllowedException);
  });

  it('refuses other schemes, credentials and unusual ports', async () => {
    await expect(safeFetch('file:///etc/passwd', allowed)).rejects.toBeInstanceOf(
      UrlNotAllowedException,
    );
    await expect(safeFetch('http://user:pass@example.com/', allowed)).rejects.toBeInstanceOf(
      UrlNotAllowedException,
    );
    await expect(
      safeFetch('http://example.com:6379/', { ...allowed, allowPrivateNetworks: false }),
    ).rejects.toBeInstanceOf(UrlNotAllowedException);
  });

  it('follows redirects and reports the final URL', async () => {
    const result = await safeFetch(`${base}/redirect`, allowed);
    expect(result.url).toBe(`${base}/page`);
    expect(result.body.toString()).toBe('<title>Hi</title>');
  });

  it('stops redirect loops, unexpected types and oversized bodies', async () => {
    await expect(safeFetch(`${base}/loop`, allowed)).rejects.toThrow('Too many redirects');
    await expect(safeFetch(`${base}/other`, allowed)).rejects.toThrow('Unexpected content type');
    await expect(
      safeFetch(`${base}/big`, { ...allowed, accept: ['image/'], truncate: false }),
    ).rejects.toThrow('Response too large');
  });

  it('truncates decompressed HTML at the limit', async () => {
    const result = await safeFetch(`${base}/bomb`, allowed);
    expect(result.body.length).toBe(1024);
  });
});
