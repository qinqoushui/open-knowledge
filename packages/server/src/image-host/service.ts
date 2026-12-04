import { readFile } from 'node:fs/promises';
import type { Config } from '@inkeep/open-knowledge-core/config/schema';
import {
  ImageHostError,
  resolveImageExtension,
  type S3ClientLike,
  type S3ImageHostConfig,
  testS3Connection,
  type UploadImageResult,
  uploadImage,
} from './s3.ts';
import {
  createImageHostSecretStore,
  type ImageHostSecretBackend,
  type ImageHostSecretStatus,
  type ImageHostSecretStore,
} from './secret-store.ts';

export type ImageHostConfigValues = Config['imageHost'];

export interface ResolvedImageHost {
  config: S3ImageHostConfig;
  fallbackToLocal: boolean;
}

export interface ImageHostServiceOptions {
  projectDir: string;
  getConfig: () => ImageHostConfigValues;
  secretStore?: ImageHostSecretStore;
  client?: S3ClientLike;
  clientFactory?: (config: S3ImageHostConfig) => S3ClientLike;
  readUploadFile?: (path: string) => Promise<Buffer>;
}

export interface ImageHostUploadInput {
  tempPath: string;
  mimeType: string;
  filename: string;
  extension?: string;
}

export interface ImageHostService {
  readSettings(): Promise<ResolvedImageHost | null>;
  upload(input: ImageHostUploadInput): Promise<UploadImageResult>;
  testConnection(): Promise<void>;
  secretStatus(): Promise<ImageHostSecretStatus>;
  setSecret(secret: string): Promise<ImageHostSecretBackend>;
  clearSecret(): Promise<void>;
}

function toS3Config(values: ImageHostConfigValues, secret: string): S3ImageHostConfig | null {
  if (values.enabled !== true || values.provider !== 's3') return null;
  const endpoint = values.endpoint?.trim();
  const bucket = values.bucket?.trim();
  const accessKeyId = values.accessKeyId?.trim();
  if (!endpoint || !bucket || !accessKeyId || secret.trim() === '') return null;
  return {
    endpoint,
    bucket,
    region: values.region?.trim() || 'us-east-1',
    forcePathStyle: values.forcePathStyle !== false,
    accessKeyId,
    secretAccessKey: secret,
    publicBaseUrl: values.publicBaseUrl?.trim() || undefined,
    keyPrefix: values.keyPrefix ?? 'images/',
    acl: values.acl?.trim() || undefined,
    presignExpirySeconds: values.presignExpirySeconds ?? 0,
  };
}

export function createImageHostService(options: ImageHostServiceOptions): ImageHostService {
  const secretStore =
    options.secretStore ?? createImageHostSecretStore({ projectDir: options.projectDir });
  const readUploadFile = options.readUploadFile ?? ((path: string) => readFile(path));
  const clientFor = (config: S3ImageHostConfig): S3ClientLike | undefined =>
    options.client ?? options.clientFactory?.(config);

  async function readSettings(): Promise<ResolvedImageHost | null> {
    let values: ImageHostConfigValues;
    try {
      values = options.getConfig();
    } catch {
      return null;
    }
    if (values.enabled !== true) return null;
    const stored = await secretStore.get();
    if (!stored) return null;
    const config = toS3Config(values, stored.secret);
    if (!config) return null;
    return { config, fallbackToLocal: values.fallbackToLocal !== false };
  }

  return {
    readSettings,

    async upload(input) {
      const extension = resolveImageExtension(input.filename, input.mimeType, input.extension);
      if (!extension) {
        throw new ImageHostError(
          'unsupported_image',
          'Only PNG, JPEG, GIF, WebP, and AVIF images can be uploaded.',
        );
      }
      const settings = await readSettings();
      if (!settings) {
        throw new ImageHostError('not_configured', 'Image hosting is not configured.');
      }
      const bytes = await readUploadFile(input.tempPath);
      const result = await uploadImage({
        bytes,
        mimeType: input.mimeType,
        extension,
        config: settings.config,
        client: clientFor(settings.config),
      });
      return result;
    },

    async testConnection() {
      const settings = await readSettings();
      if (!settings) {
        throw new ImageHostError('not_configured', 'Image hosting is not configured.');
      }
      await testS3Connection(settings.config, clientFor(settings.config));
    },

    secretStatus() {
      return secretStore.status();
    },

    setSecret(secret) {
      return secretStore.set(secret);
    },

    clearSecret() {
      return secretStore.clear();
    },
  };
}
