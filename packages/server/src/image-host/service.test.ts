import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import type { S3ClientLike } from './s3.ts';
import { createImageHostSecretStore, type ImageHostNativeStore } from './secret-store.ts';
import { createImageHostService, type ImageHostConfigValues } from './service.ts';

function createMemoryNative(): ImageHostNativeStore {
  const values = new Map<string, string>();
  return {
    async get(account) {
      return values.get(account) ?? null;
    },
    async set(account, secret) {
      values.set(account, secret);
    },
    async clear(account) {
      values.delete(account);
    },
  };
}

const enabledConfig: ImageHostConfigValues = {
  enabled: true,
  provider: 's3',
  endpoint: 'http://127.0.0.1:9000',
  bucket: 'ok-images',
  region: 'us-east-1',
  forcePathStyle: true,
  accessKeyId: 'minioadmin',
  publicBaseUrl: 'http://127.0.0.1:9000/ok-images',
  keyPrefix: 'images/',
  fallbackToLocal: true,
  presignExpirySeconds: 0,
};

function createClient() {
  const sent: string[] = [];
  const client: S3ClientLike = {
    async send(command) {
      sent.push(command.constructor.name);
      if (command.constructor.name === 'HeadObjectCommand') throw new Error('NotFound');
      return {};
    },
  };
  return { client, sent };
}

const bytes = Buffer.from('fake-png-bytes');

function createService(
  config: ImageHostConfigValues,
  options: { client?: S3ClientLike; secret?: string } = {},
) {
  const secretStore = createImageHostSecretStore({
    projectDir: 'C:/projects/demo',
    native: createMemoryNative(),
  });
  const service = createImageHostService({
    projectDir: 'C:/projects/demo',
    getConfig: () => config,
    secretStore,
    client: options.client,
    readUploadFile: async () => bytes,
  });
  return { service, secretStore };
}

describe('createImageHostService', () => {
  test('is inactive until enabled and both credentials are present', async () => {
    const disabled = createService({ ...enabledConfig, enabled: false });
    expect(await disabled.service.readSettings()).toBeNull();

    const missingSecret = createService(enabledConfig);
    expect(await missingSecret.service.readSettings()).toBeNull();
    await expect(
      missingSecret.service.upload({
        tempPath: 'unused',
        mimeType: 'image/png',
        filename: 'shot.png',
      }),
    ).rejects.toMatchObject({ code: 'not_configured' });
  });

  test('uploads once enabled and the secret is stored', async () => {
    const { client, sent } = createClient();
    const { service } = createService(enabledConfig, { client });
    await service.setSecret('minio-secret');

    expect(await service.readSettings()).not.toBeNull();
    const result = await service.upload({
      tempPath: 'unused',
      mimeType: 'image/png',
      filename: 'shot.png',
    });

    const md5 = createHash('md5').update(bytes).digest('hex');
    expect(result).toEqual({
      url: `http://127.0.0.1:9000/ok-images/images/${md5}.png`,
      key: `images/${md5}.png`,
      md5,
      deduped: false,
    });
    expect(sent).toEqual(['HeadObjectCommand', 'PutObjectCommand']);
  });

  test('rejects unsupported images before touching the object store', async () => {
    const { client, sent } = createClient();
    const { service } = createService(enabledConfig, { client });
    await service.setSecret('minio-secret');

    await expect(
      service.upload({ tempPath: 'unused', mimeType: 'image/svg+xml', filename: 'x.svg' }),
    ).rejects.toMatchObject({ code: 'unsupported_image' });
    expect(sent).toEqual([]);
  });

  test('tests the connection through the configured bucket', async () => {
    const { client, sent } = createClient();
    const { service } = createService(enabledConfig, { client });
    await service.setSecret('minio-secret');

    await service.testConnection();
    expect(sent).toEqual(['HeadBucketCommand']);
  });

  test('reports the secret backend and clears the secret', async () => {
    const { service } = createService(enabledConfig);

    expect(await service.secretStatus()).toEqual({ configured: false, backend: 'keyring' });
    await service.setSecret('minio-secret');
    expect(await service.secretStatus()).toEqual({ configured: true, backend: 'keyring' });
    await service.clearSecret();
    expect(await service.secretStatus()).toEqual({ configured: false, backend: 'keyring' });
  });
});
