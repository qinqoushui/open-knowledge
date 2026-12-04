import type { Config, ConfigBinding } from '@inkeep/open-knowledge-core';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

type WindowGlobals = { NodeFilter?: typeof NodeFilter };
type GlobalWithDomShims = typeof globalThis &
  WindowGlobals & { window?: WindowGlobals; ResizeObserver?: unknown };
const globalWithDomShims = globalThis as GlobalWithDomShims;
if (
  globalWithDomShims.NodeFilter === undefined &&
  globalWithDomShims.window?.NodeFilter !== undefined
) {
  globalWithDomShims.NodeFilter = globalWithDomShims.window.NodeFilter;
}
if (globalWithDomShims.ResizeObserver === undefined) {
  class NoopResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalWithDomShims.ResizeObserver = NoopResizeObserver;
}

let mockProjectLocalConfig: Config | null = null;
let mockProjectLocalSynced = true;
let mockProjectLocalBinding: ConfigBinding | null = null;

vi.doMock('@/lib/config-provider', () => ({
  useConfigContext: () => ({
    userBinding: null,
    userSynced: false,
    projectBinding: null,
    projectLocalBinding: mockProjectLocalBinding,
    okignoreBinding: null,
    okignoreSynced: false,
    userConfig: null,
    projectConfig: null,
    projectLocalConfig: mockProjectLocalConfig,
    projectLocalSynced: mockProjectLocalSynced,
    merged: null,
  }),
}));

const { ImageHostSection } = await import('./ImageHostSection');

function configWithImageHost(enabled: boolean): Config {
  return {
    imageHost: {
      enabled,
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
    },
  } as unknown as Config;
}

function makeBinding(): { binding: ConfigBinding; calls: unknown[] } {
  const calls: unknown[] = [];
  const binding = {
    current: () => ({}),
    patch: (patch: unknown) => {
      calls.push(patch);
      return { ok: true, value: { applied: [], effective: {} } };
    },
    subscribe: () => () => {},
    hasSynced: () => true,
    subscribeSynced: () => () => {},
    dispose: () => {},
  } as unknown as ConfigBinding;
  return { binding, calls };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  mockProjectLocalConfig = null;
  mockProjectLocalSynced = true;
  mockProjectLocalBinding = null;
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

describe('ImageHostSection', () => {
  test('renders MinIO fields and commits the enable toggle', async () => {
    const user = userEvent.setup();
    const { binding, calls } = makeBinding();
    mockProjectLocalBinding = binding;
    mockProjectLocalConfig = configWithImageHost(false);
    fetchMock.mockResolvedValue(json({ configured: false, backend: 'keyring' }));

    render(<ImageHostSection />);

    expect(screen.getByTestId('settings-image-host')).toBeTruthy();
    expect((screen.getByLabelText('Endpoint') as HTMLInputElement).value).toBe(
      'http://127.0.0.1:9000',
    );
    expect((screen.getByLabelText('Bucket') as HTMLInputElement).value).toBe('ok-images');
    expect((screen.getByLabelText('SecretKey') as HTMLInputElement).type).toBe('password');

    await user.click(screen.getByTestId('settings-image-host-toggle'));

    expect(calls).toContainEqual({ imageHost: { enabled: true } });
  });

  test('shows where the SecretKey is stored and saves a replacement', async () => {
    const user = userEvent.setup();
    const { binding } = makeBinding();
    mockProjectLocalBinding = binding;
    mockProjectLocalConfig = configWithImageHost(true);
    fetchMock.mockImplementation(async (_input, init) => {
      if (init?.method === 'POST') return json({ configured: true, backend: 'keyring' });
      return json({ configured: true, backend: 'keyring' });
    });

    render(<ImageHostSection />);

    expect((await screen.findByTestId('settings-image-host-secret-status')).textContent).toContain(
      'Saved in the OS credential store.',
    );
    const input = screen.getByTestId('settings-image-host-secret') as HTMLInputElement;
    await user.type(input, 'new-secret');
    await user.click(screen.getByTestId('settings-image-host-secret-save'));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/image-host/secret', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret: 'new-secret' }),
      }),
    );
    expect(input.value).toBe('');
  });

  test('tests the connection against the saved settings', async () => {
    const user = userEvent.setup();
    const { binding } = makeBinding();
    mockProjectLocalBinding = binding;
    mockProjectLocalConfig = configWithImageHost(true);
    fetchMock.mockImplementation(async (input, init) => {
      if (input === '/api/image-host/test' && init?.method === 'POST') {
        return json({ ok: true, configured: true, backend: 'keyring' });
      }
      return json({ configured: true, backend: 'keyring' });
    });

    render(<ImageHostSection />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await user.click(screen.getByTestId('settings-image-host-test'));

    expect((await screen.findByTestId('settings-image-host-test-result')).textContent).toContain(
      'Connected.',
    );
  });
});
