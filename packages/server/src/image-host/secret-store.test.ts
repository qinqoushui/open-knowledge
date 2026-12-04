import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  createImageHostSecretStore,
  type ImageHostNativeStore,
  ImageHostSecretStoreError,
} from './secret-store.ts';

function createMemoryNative(): ImageHostNativeStore & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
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

describe('createImageHostSecretStore', () => {
  test('stores and clears the secret in the OS credential store', async () => {
    const native = createMemoryNative();
    const store = createImageHostSecretStore({ projectDir: 'C:/projects/alpha', native });

    expect(await store.status()).toEqual({ configured: false, backend: 'keyring' });
    expect(await store.set('minio-secret')).toBe('keyring');
    expect(await store.get()).toEqual({ secret: 'minio-secret', backend: 'keyring' });
    expect(await store.status()).toEqual({ configured: true, backend: 'keyring' });

    await store.clear();
    expect(await store.get()).toBeNull();
  });

  test('falls back to .ok/local/image-host.secret when no keyring is available', async () => {
    const projectDir = mkdtempSync(join(tmpdir(), 'ok-image-host-secret-'));
    const store = createImageHostSecretStore({ projectDir, native: null });
    const filePath = join(projectDir, '.ok', 'local', 'image-host.secret');

    expect(await store.status()).toEqual({ configured: false, backend: 'file' });
    expect(await store.set('file-secret')).toBe('file');
    expect(existsSync(filePath)).toBe(true);
    expect(readFileSync(filePath, 'utf-8').trim()).toBe('file-secret');
    expect(await store.get()).toEqual({ secret: 'file-secret', backend: 'file' });

    await store.clear();
    expect(existsSync(filePath)).toBe(false);
    expect(await store.get()).toBeNull();
  });

  test('wraps credential-store failures', async () => {
    const native: ImageHostNativeStore = {
      async get() {
        throw new Error('denied');
      },
      async set() {
        throw new Error('denied');
      },
      async clear() {},
    };
    const store = createImageHostSecretStore({ projectDir: 'C:/projects/beta', native });

    await expect(store.get()).rejects.toBeInstanceOf(ImageHostSecretStoreError);
    await expect(store.set('x')).rejects.toBeInstanceOf(ImageHostSecretStoreError);
  });
});
