import { createHash } from 'node:crypto';
import {
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  type ObjectCannedACL,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface S3ImageHostConfig {
  endpoint: string;
  bucket: string;
  region: string;
  forcePathStyle: boolean;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl?: string;
  keyPrefix: string;
  acl?: string;
  presignExpirySeconds: number;
}

export interface S3ClientLike {
  send(command: { constructor: { name: string }; input: unknown }): Promise<unknown>;
}

export interface UploadImageInput {
  bytes: Buffer;
  mimeType: string;
  extension: string;
  config: S3ImageHostConfig;
  client?: S3ClientLike;
}

export interface UploadImageResult {
  url: string;
  key: string;
  md5: string;
  deduped: boolean;
}

export class ImageHostError extends Error {
  readonly code: 'not_configured' | 'unsupported_image' | 'upload_failed' | 'connection_failed';

  constructor(code: ImageHostError['code'], message: string, cause?: unknown) {
    super(message, { cause });
    this.code = code;
    this.name = 'ImageHostError';
  }
}

const MIME_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
};

export const IMAGE_HOST_EXTENSIONS: ReadonlySet<string> = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'avif',
]);

const CONTENT_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
};

function extensionFromFilename(filename: string): string | null {
  const dot = filename.lastIndexOf('.');
  if (dot < 0) return null;
  const ext = filename.slice(dot + 1).toLowerCase();
  return IMAGE_HOST_EXTENSIONS.has(ext) ? ext : null;
}

export function resolveImageExtension(
  filename: string,
  mimeType: string,
  detectedExtension?: string,
): string | null {
  const detected = detectedExtension?.toLowerCase();
  if (detected && IMAGE_HOST_EXTENSIONS.has(detected)) return detected;
  const fromName = extensionFromFilename(filename);
  if (fromName) return fromName;
  return MIME_EXTENSIONS[mimeType.toLowerCase()] ?? null;
}

export function normalizeKeyPrefix(prefix: string): string {
  const trimmed = prefix.trim().replace(/^\/+/, '');
  if (trimmed === '') return '';
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

export function contentTypeForExtension(extension: string): string {
  return CONTENT_TYPES[extension.toLowerCase()] ?? 'application/octet-stream';
}

function encodeKey(key: string): string {
  return key.split('/').map(encodeURIComponent).join('/');
}

export function publicUrlForKey(config: S3ImageHostConfig, key: string): string {
  const baseUrl = config.publicBaseUrl?.trim();
  if (baseUrl) return `${baseUrl.replace(/\/+$/, '')}/${encodeKey(key)}`;
  return `${config.endpoint.replace(/\/+$/, '')}/${config.bucket}/${encodeKey(key)}`;
}

export function createS3Client(config: S3ImageHostConfig): S3Client {
  return new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
}

async function existsInBucket(
  client: S3ClientLike,
  config: S3ImageHostConfig,
  key: string,
): Promise<boolean> {
  try {
    await client.send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }));
    return true;
  } catch {
    return false;
  }
}

export async function uploadImage(input: UploadImageInput): Promise<UploadImageResult> {
  const { bytes, config } = input;
  const md5 = createHash('md5').update(bytes).digest('hex');
  const key = `${normalizeKeyPrefix(config.keyPrefix)}${md5}.${input.extension}`;
  const client = input.client ?? createS3Client(config);

  try {
    const deduped = await existsInBucket(client, config, key);
    if (!deduped) {
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: key,
          Body: bytes,
          ContentLength: bytes.byteLength,
          ContentType: input.mimeType || contentTypeForExtension(input.extension),
          ...(config.acl?.trim() ? { ACL: config.acl.trim() as ObjectCannedACL } : {}),
        }),
      );
    }

    let url = publicUrlForKey(config, key);
    if (!config.publicBaseUrl?.trim() && config.presignExpirySeconds > 0) {
      url = await getSignedUrl(
        client as S3Client,
        new GetObjectCommand({ Bucket: config.bucket, Key: key }),
        { expiresIn: config.presignExpirySeconds },
      );
    }

    return { url, key, md5, deduped };
  } catch (error) {
    if (error instanceof ImageHostError) throw error;
    throw new ImageHostError('upload_failed', 'Failed to upload the image to S3.', error);
  }
}

export async function testS3Connection(
  config: S3ImageHostConfig,
  client?: S3ClientLike,
): Promise<void> {
  const s3 = client ?? createS3Client(config);
  try {
    await s3.send(new HeadBucketCommand({ Bucket: config.bucket }));
  } catch (error) {
    throw new ImageHostError('connection_failed', 'Could not reach the bucket.', error);
  }
}
