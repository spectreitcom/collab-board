import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable, type OnApplicationShutdown } from '@nestjs/common';

import { AppConfig } from '../../../config/app-config';
import type { ObjectStorage } from '../application/ports';

const HOUR_MS = 60 * 60 * 1000;

function isNotFound(error: unknown): boolean {
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return e.name === 'NotFound' || e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404;
}

/**
 * MinIO / S3 through the AWS SDK (ADR-013). URLs are signed for the internal endpoint and rewritten to the public
 * one; Nginx forwards them with the signed Host header, so signatures stay valid and the bucket stays private.
 */
@Injectable()
export class S3ObjectStorage implements ObjectStorage, OnApplicationShutdown {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly internal: string;
  private readonly public: string;

  constructor(config: AppConfig) {
    const storage = config.storage;
    this.bucket = storage.bucket;
    this.internal = storage.internalEndpoint.replace(/\/+$/, '');
    this.public = storage.publicEndpoint.replace(/\/+$/, '');
    this.client = new S3Client({
      endpoint: this.internal,
      region: storage.region,
      forcePathStyle: true,
      credentials: { accessKeyId: storage.accessKey, secretAccessKey: storage.secretKey },
    });
  }

  onApplicationShutdown(): void {
    this.client.destroy();
  }

  private toPublic(url: string): string {
    return url.startsWith(this.internal) ? this.public + url.slice(this.internal.length) : url;
  }

  async presignedPost(
    key: string,
    mimeType: string,
    maxBytes: number,
    expiresInSeconds: number,
  ): Promise<{ url: string; fields: Record<string, string> }> {
    const { url, fields } = await createPresignedPost(this.client, {
      Bucket: this.bucket,
      Key: key,
      Conditions: [
        ['content-length-range', 1, maxBytes],
        ['eq', '$Content-Type', mimeType],
      ],
      Fields: { 'Content-Type': mimeType },
      Expires: expiresInSeconds,
    });
    return { url: this.toPublic(url), fields };
  }

  async presignedGetUrl(
    key: string,
    options: { mimeType: string; fileName: string },
  ): Promise<string> {
    // Signed at the start of the hour and valid for two: the URL is identical for an hour (browser cache) and never
    // has less than an hour left.
    const signingDate = new Date(Math.floor(Date.now() / HOUR_MS) * HOUR_MS);
    const url = await getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentType: options.mimeType,
        ResponseCacheControl: 'private, max-age=3600',
        ResponseContentDisposition: `inline; filename="${encodeURIComponent(options.fileName)}"`,
      }),
      { expiresIn: 2 * 60 * 60, signingDate },
    );
    return this.toPublic(url);
  }

  async stat(key: string): Promise<{ size: number } | null> {
    try {
      const head = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return { size: head.ContentLength ?? 0 };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async read(key: string, maxBytes: number): Promise<Buffer> {
    const object = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    if ((object.ContentLength ?? 0) > maxBytes) throw new Error('Object exceeds the size limit');
    const bytes = await object.Body!.transformToByteArray();
    if (bytes.length > maxBytes) throw new Error('Object exceeds the size limit');
    return Buffer.from(bytes);
  }

  async put(key: string, body: Buffer, mimeType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: mimeType,
        ContentLength: body.length,
      }),
    );
  }

  async remove(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}
