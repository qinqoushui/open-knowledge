import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { currentDesktopProduct } from '@inkeep/open-knowledge-core';

export interface ImageHostNativeStore {
  get(account: string): Promise<string | null>;
  set(account: string, secret: string): Promise<void>;
  clear(account: string): Promise<void>;
}

export type ImageHostSecretBackend = 'keyring' | 'file';

export interface ImageHostSecretStatus {
  configured: boolean;
  backend: ImageHostSecretBackend;
}

export interface ImageHostSecretStore {
  get(): Promise<{ secret: string; backend: ImageHostSecretBackend } | null>;
  set(secret: string): Promise<ImageHostSecretBackend>;
  clear(): Promise<void>;
  status(): Promise<ImageHostSecretStatus>;
}

export interface ImageHostSecretStoreOptions {
  projectDir: string;
  keyringService?: string;
  filePath?: string;
  native?: ImageHostNativeStore | null;
}

export class ImageHostSecretStoreError extends Error {
  readonly code: 'native_access' | 'file_access';

  constructor(code: 'native_access' | 'file_access', cause?: unknown) {
    super(
      code === 'native_access'
        ? 'The OS credential store is unavailable.'
        : 'The local image-host secret file could not be read or written.',
      { cause },
    );
    this.code = code;
    this.name = 'ImageHostSecretStoreError';
  }
}

type ResolvedStore =
  | { kind: 'keyring'; native: ImageHostNativeStore; account: string }
  | { kind: 'file'; path: string };

export function createImageHostSecretStore(
  options: ImageHostSecretStoreOptions,
): ImageHostSecretStore {
  const filePath =
    options.filePath ?? join(resolve(options.projectDir), '.ok', 'local', 'image-host.secret');
  const account = resolve(options.projectDir).split('\\').join('/');
  const service = `${options.keyringService ?? currentDesktopProduct().keyringService}-image-host`;
  const nativeOverride = options.native;
  let loading: Promise<ResolvedStore> | undefined;

  async function loadNative(): Promise<ImageHostNativeStore | null> {
    if (nativeOverride !== undefined) return nativeOverride;
    try {
      const { AsyncEntry } = await import('@napi-rs/keyring');
      const entry = (name: string) =>
        new AsyncEntry(service, name, { linux: { store: 'secret-service' } });
      entry(account);
      return {
        get: async (name) => (await entry(name).getPassword()) ?? null,
        set: (name, secret) => entry(name).setPassword(secret),
        clear: async (name) => {
          await entry(name).deletePassword();
        },
      };
    } catch {
      return null;
    }
  }

  async function store(): Promise<ResolvedStore> {
    loading ??= (async () => {
      const native = await loadNative();
      return native ? { kind: 'keyring', native, account } : { kind: 'file', path: filePath };
    })();
    return loading;
  }

  async function readFileSecret(path: string): Promise<string | null> {
    if (!existsSync(path)) return null;
    try {
      const value = readFileSync(path, 'utf-8').trim();
      return value.length > 0 ? value : null;
    } catch (error) {
      throw new ImageHostSecretStoreError('file_access', error);
    }
  }

  return {
    async get() {
      const resolved = await store();
      if (resolved.kind === 'keyring') {
        let secret: string | null;
        try {
          secret = await resolved.native.get(resolved.account);
        } catch (error) {
          throw new ImageHostSecretStoreError('native_access', error);
        }
        return secret ? { secret, backend: 'keyring' } : null;
      }
      const secret = await readFileSecret(resolved.path);
      return secret ? { secret, backend: 'file' } : null;
    },

    async set(secret) {
      const resolved = await store();
      if (resolved.kind === 'keyring') {
        try {
          await resolved.native.set(resolved.account, secret);
        } catch (error) {
          throw new ImageHostSecretStoreError('native_access', error);
        }
        return 'keyring';
      }
      try {
        mkdirSync(dirname(resolved.path), { recursive: true });
        writeFileSync(resolved.path, `${secret}\n`, { encoding: 'utf-8', mode: 0o600 });
        try {
          chmodSync(resolved.path, 0o600);
        } catch {}
      } catch (error) {
        throw new ImageHostSecretStoreError('file_access', error);
      }
      return 'file';
    },

    async clear() {
      const resolved = await store();
      if (resolved.kind === 'keyring') {
        try {
          await resolved.native.clear(resolved.account);
        } catch (error) {
          throw new ImageHostSecretStoreError('native_access', error);
        }
        return;
      }
      try {
        rmSync(resolved.path, { force: true });
      } catch (error) {
        throw new ImageHostSecretStoreError('file_access', error);
      }
    },

    async status() {
      const resolved = await store();
      if (resolved.kind === 'keyring') {
        let secret: string | null;
        try {
          secret = await resolved.native.get(resolved.account);
        } catch (error) {
          throw new ImageHostSecretStoreError('native_access', error);
        }
        return { configured: Boolean(secret), backend: 'keyring' };
      }
      const secret = await readFileSecret(resolved.path);
      return { configured: secret !== null, backend: 'file' };
    },
  };
}
