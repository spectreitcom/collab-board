import { lookup } from 'node:dns/promises';
import http, { type IncomingMessage } from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import zlib from 'node:zlib';

import { UrlNotAllowedException } from '../../domain';
import { isPublicAddress } from './network-policy';

export interface SafeFetchOptions {
  /** Accepted content types (prefix match, e.g. `text/html`, `image/`). */
  accept: string[];
  /** Larger bodies are truncated (`truncate`) or rejected. */
  maxBytes: number;
  truncate: boolean;
  timeoutMs?: number;
  maxRedirects?: number;
  /** Integration tests only: allow private and loopback addresses. */
  allowPrivateNetworks?: boolean;
}

export interface SafeFetchResult {
  url: string;
  contentType: string;
  body: Buffer;
}

const USER_AGENT = 'BoardLinkPreview/1.0';

class FetchFailedError extends Error {}

/** Validates scheme, credentials and port; resolves the host and returns one vetted address to connect to. */
async function vet(url: URL, allowPrivate: boolean): Promise<{ address: string; family: number }> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new UrlNotAllowedException();
  if (url.username || url.password) throw new UrlNotAllowedException();
  if (url.port && !['80', '443'].includes(url.port) && !allowPrivate)
    throw new UrlNotAllowedException();
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host)
    ? [{ address: host, family: isIP(host) }]
    : await lookup(host, { all: true, verbatim: true }).catch(() => {
        throw new FetchFailedError(`DNS lookup failed for ${host}`);
      });
  if (addresses.length === 0) throw new FetchFailedError(`No address for ${host}`);
  // Every resolved address must be public, otherwise a later lookup could switch to the private one.
  if (!allowPrivate && addresses.some((a) => !isPublicAddress(a.address))) {
    throw new UrlNotAllowedException();
  }
  return addresses[0]!;
}

function decoded(response: IncomingMessage, maxOutputLength: number): NodeJS.ReadableStream {
  const encoding = (response.headers['content-encoding'] ?? 'identity').toLowerCase();
  // Decompressed output is limited too (zip bombs).
  if (encoding === 'gzip' || encoding === 'x-gzip')
    return response.pipe(zlib.createGunzip({ maxOutputLength }));
  if (encoding === 'deflate') return response.pipe(zlib.createInflate({ maxOutputLength }));
  if (encoding === 'br') return response.pipe(zlib.createBrotliDecompress({ maxOutputLength }));
  return response;
}

function request(
  url: URL,
  pinned: { address: string; family: number },
  accept: string,
  signal: AbortSignal,
): Promise<IncomingMessage> {
  // Connect to the vetted address only (no second DNS lookup → no DNS rebinding).
  const pinnedLookup: LookupFunction = (_hostname, options, callback) => {
    if (options.all) callback(null, [{ address: pinned.address, family: pinned.family }]);
    else callback(null, pinned.address, pinned.family);
  };
  const client = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = client.request(
      url,
      {
        method: 'GET',
        lookup: pinnedLookup,
        signal,
        headers: {
          'user-agent': USER_AGENT,
          accept,
          'accept-encoding': 'gzip, deflate, br',
          'accept-language': 'en',
        },
      },
      resolve,
    );
    req.on('error', reject);
    req.end();
  });
}

/** GET with SSRF protection, redirects (re-vetted), timeout and size limits. */
export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions,
): Promise<SafeFetchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 5_000);
  try {
    let url = new URL(rawUrl);
    for (let redirect = 0; ; redirect++) {
      const pinned = await vet(url, options.allowPrivateNetworks ?? false);
      const response = await request(url, pinned, options.accept.join(', '), controller.signal);
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume();
        if (redirect >= (options.maxRedirects ?? 3))
          throw new FetchFailedError('Too many redirects');
        url = new URL(response.headers.location, url);
        continue;
      }
      if (status < 200 || status >= 300) {
        response.resume();
        throw new FetchFailedError(`Unexpected status ${status}`);
      }
      const contentType = (response.headers['content-type'] ?? '')
        .split(';')[0]!
        .trim()
        .toLowerCase();
      if (!options.accept.some((type) => contentType.startsWith(type))) {
        response.resume();
        throw new FetchFailedError(`Unexpected content type ${contentType || 'none'}`);
      }
      const body = await readLimited(decoded(response, options.maxBytes * 4), options);
      return { url: url.toString(), contentType, body };
    }
  } finally {
    clearTimeout(timer);
  }
}

function readLimited(stream: NodeJS.ReadableStream, options: SafeFetchOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (error?: Error) => {
      if (done) return;
      done = true;
      if (error) reject(error);
      else resolve(Buffer.concat(chunks, Math.min(size, options.maxBytes)));
    };
    stream.on('data', (chunk: Buffer) => {
      size += chunk.length;
      chunks.push(chunk);
      if (size > options.maxBytes) {
        if (options.truncate) finish();
        else finish(new FetchFailedError('Response too large'));
        const destroyable = stream as NodeJS.ReadableStream & { destroy?: () => void };
        destroyable.destroy?.();
      }
    });
    stream.on('end', () => finish());
    stream.on('error', (error: Error) => finish(error));
  });
}

/** Character set from a Content-Type header (defaults to UTF-8). */
export function decodeText(body: Buffer, contentTypeHeader?: string): string {
  const charset = /charset=([^;]+)/i
    .exec(contentTypeHeader ?? '')?.[1]
    ?.trim()
    .toLowerCase();
  try {
    return new TextDecoder(charset ?? 'utf-8').decode(body);
  } catch {
    return new TextDecoder('utf-8').decode(body);
  }
}
