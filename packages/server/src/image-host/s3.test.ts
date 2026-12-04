import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import {
  contentTypeForExtension,
  ImageHostError,
  normalizeKeyPrefix,
  resolveImageExtension,
  type S3ClientLike,
  type S3ImageHostConfig,
  testS3Connection,
  uploadImage,
} from './s3.ts';

interface SentCommand {
  name: string;
  input: Record<string, unknown>;
}

function createClient(
  options: { headExists?: boolean; failPut?: boolean; failHead?: boolean } = {},
) {
  const sent: SentCommand[] = [];
  const client: S3ClientLike = {
    async send(command) {
      const name = command.constructor.name;
      sent.push({ name, input: command.input as Record<string, unknown> });
      if (name === 'HeadObjectCommand') {
        if (options.headExists) return {};
        throw new Error('NotFound');
      }
      if (name === 'PutObjectCommand') {
        if (options.failPut) throw new Error('put denied');
        return {};
      }
      if (name === 'HeadBucketCommand') {
        if (options.failHead) throw new Error('bucket denied');
        return {};
      }
      return {};
    },
  };
  return { client, sent };
}

const config: S3ImageHostConfig = {
  endpoint: 'http://127.0.0.1:9000',
  bucket: 'ok-images',
  region: 'us-east-1',
  forcePathStyle: true,
  accessKeyId: 'minioadmin',
  secretAccessKey: 'minioadmin',
  publicBaseUrl: 'http://127.0.0.1:9000/ok-images/',
  keyPrefix: 'images',
  presignExpirySeconds: 0,
};

const bytes = Buffer.from('fake-png-bytes');
const md5 = createHash('md5').update(bytes).digest('hex');

describe('uploadImage', () => {
  test('uses the MD5 as the object key and returns the public URL', async () => {
    const { client, sent } = createClient();

    const result = await uploadImage({
      bytes,
      mimeType: 'image/png',
      extension: 'png',
      config,
      client,
    });

    expect(result).toEqual({
      url: `http://127.0.0.1:9000/ok-images/images/${md5}.png`,
      key: `images/${md5}.png`,
      md5,
      deduped: false,
    });
    expect(sent.map((command) => command.name)).toEqual(['HeadObjectCommand', 'PutObjectCommand']);
    expect(sent[1]?.input).toMatchObject({
      Bucket: 'ok-images',
      Key: `images/${md5}.png`,
      ContentType: 'image/png',
    });
  });

  test('skips the upload when the object already exists', async () => {
    const { client, sent } = createClient({ headExists: true });

    const result = await uploadImage({
      bytes,
      mimeType: 'image/png',
      extension: 'png',
      config,
      client,
    });

    expect(result.deduped).toBe(true);
    expect(sent.map((command) => command.name)).toEqual(['HeadObjectCommand']);
  });

  test('falls back to endpoint/bucket URL when publicBaseUrl is absent', async () => {
    const { client } = createClient();
    const result = await uploadImage({
      bytes,
      mimeType: 'image/png',
      extension: 'png',
      config: { ...config, publicBaseUrl: undefined },
      client,
    });

    expect(result.url).toBe(`http://127.0.0.1:9000/ok-images/images/${md5}.png`);
  });

  test('sends a canned ACL only when configured', async () => {
    const { client, sent } = createClient();
    await uploadImage({
      bytes,
      mimeType: 'image/png',
      extension: 'png',
      config: { ...config, acl: 'public-read' },
      client,
    });
    expect(sent[1]?.input.ACL).toBe('public-read');
  });

  test('wraps upload failures', async () => {
    const { client } = createClient({ failPut: true });
    await expect(
      uploadImage({ bytes, mimeType: 'image/png', extension: 'png', config, client }),
    ).rejects.toMatchObject({ name: 'ImageHostError', code: 'upload_failed' });
  });
});

describe('resolveImageExtension', () => {
  test('prefers the detected extension, then the filename, then the MIME type', () => {
    expect(resolveImageExtension('photo.unknown', 'image/jpeg', 'png')).toBe('png');
    expect(resolveImageExtension('photo.JPG', 'application/octet-stream')).toBe('jpg');
    expect(resolveImageExtension('photo', 'image/webp')).toBe('webp');
  });

  test('rejects formats that are not on the image allowlist', () => {
    expect(resolveImageExtension('vector.svg', 'image/svg+xml')).toBeNull();
    expect(resolveImageExtension('file.pdf', 'application/pdf')).toBeNull();
  });
});

describe('helpers', () => {
  test('normalizes key prefixes', () => {
    expect(normalizeKeyPrefix('images')).toBe('images/');
    expect(normalizeKeyPrefix('/images/')).toBe('images/');
    expect(normalizeKeyPrefix('')).toBe('');
  });

  test('maps extensions to content types', () => {
    expect(contentTypeForExtension('jpg')).toBe('image/jpeg');
    expect(contentTypeForExtension('avif')).toBe('image/avif');
  });
});

describe('testS3Connection', () => {
  test('probes the bucket', async () => {
    const { client, sent } = createClient();
    await testS3Connection(config, client);
    expect(sent).toEqual([{ name: 'HeadBucketCommand', input: { Bucket: 'ok-images' } }]);
  });

  test('wraps connection failures', async () => {
    const { client } = createClient({ failHead: true });
    await expect(testS3Connection(config, client)).rejects.toBeInstanceOf(ImageHostError);
  });
});
