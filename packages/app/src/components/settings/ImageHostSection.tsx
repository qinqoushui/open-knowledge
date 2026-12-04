import type { ConfigBinding } from '@inkeep/open-knowledge-core/config/bind-config-doc';
import { humanFormat } from '@inkeep/open-knowledge-core/config/errors';
import { Trans, useLingui } from '@lingui/react/macro';
import { type ReactNode, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useConfigContext } from '@/lib/config-provider';
import { SectionSkeleton } from './field-controls';
import { SettingsSectionHeader } from './SettingsSectionHeader';

interface ImageHostValues {
  enabled: boolean;
  provider: 's3';
  endpoint?: string;
  bucket?: string;
  region: string;
  forcePathStyle: boolean;
  accessKeyId?: string;
  publicBaseUrl?: string;
  keyPrefix: string;
  acl?: string;
  fallbackToLocal: boolean;
  presignExpirySeconds: number;
}

interface SecretStatus {
  configured: boolean;
  backend: 'keyring' | 'file';
}

const DEFAULT_IMAGE_HOST: ImageHostValues = {
  enabled: false,
  provider: 's3',
  region: 'us-east-1',
  forcePathStyle: true,
  keyPrefix: 'images/',
  fallbackToLocal: true,
  presignExpirySeconds: 0,
};

function resolveValues(raw: Partial<ImageHostValues> | undefined): ImageHostValues {
  return { ...DEFAULT_IMAGE_HOST, ...raw };
}

export function ImageHostSection() {
  const { projectLocalConfig, projectLocalSynced, projectLocalBinding } = useConfigContext();
  if (!projectLocalBinding || !projectLocalSynced) return <SectionSkeleton />;
  return (
    <ImageHostSectionBody
      binding={projectLocalBinding}
      values={resolveValues(projectLocalConfig?.imageHost)}
    />
  );
}

async function responseDetail(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { title?: string; detail?: string };
    return body.detail ?? body.title ?? res.statusText;
  } catch {
    return res.statusText;
  }
}

function ImageHostSectionBody({
  binding,
  values,
}: {
  binding: ConfigBinding;
  values: ImageHostValues;
}) {
  const { t } = useLingui();
  const [draft, setDraft] = useState(values);
  const [synced, setSynced] = useState(values);
  const [secretDraft, setSecretDraft] = useState('');
  const [secretStatus, setSecretStatus] = useState<SecretStatus | null>(null);
  const [busy, setBusy] = useState<'secret' | 'clear' | 'test' | null>(null);
  const [testResult, setTestResult] = useState<'ok' | 'failed' | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  if (synced !== values) {
    setSynced(values);
    setDraft(values);
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/image-host/secret');
        if (!res.ok || cancelled) return;
        const next = (await res.json()) as SecretStatus;
        if (!cancelled) setSecretStatus(next);
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function patchImageHost(patch: Partial<ImageHostValues>): boolean {
    const result = binding.patch({ imageHost: patch });
    if (!result.ok) {
      toast.error(t`Failed to update image host settings — ${humanFormat(result.error)}`);
      return false;
    }
    setTestResult(null);
    setTestError(null);
    return true;
  }

  function commitField<K extends keyof ImageHostValues>(key: K, value: ImageHostValues[K]): void {
    if (value === values[key]) return;
    patchImageHost({ [key]: value } as Partial<ImageHostValues>);
  }

  async function saveSecret() {
    const secret = secretDraft.trim();
    if (!secret || busy) return;
    setBusy('secret');
    try {
      const res = await fetch('/api/image-host/secret', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret }),
      });
      if (!res.ok) {
        toast.error(t`Failed to save the SecretKey — ${await responseDetail(res)}`);
        setBusy(null);
        return;
      }
      setSecretStatus((await res.json()) as SecretStatus);
      setSecretDraft('');
      setTestResult(null);
    } catch {
      toast.error(t`Couldn't save the key — please try again.`);
    }
    setBusy(null);
  }

  async function clearSecret() {
    if (busy) return;
    setBusy('clear');
    try {
      const res = await fetch('/api/image-host/secret', { method: 'DELETE' });
      if (!res.ok) {
        toast.error(t`Failed to clear the SecretKey — ${await responseDetail(res)}`);
        setBusy(null);
        return;
      }
      setSecretStatus((await res.json()) as SecretStatus);
      setTestResult(null);
    } catch {
      toast.error(t`Couldn't clear the key — please try again.`);
    }
    setBusy(null);
  }

  async function testConnection() {
    if (busy) return;
    setBusy('test');
    setTestResult(null);
    setTestError(null);
    try {
      const res = await fetch('/api/image-host/test', { method: 'POST' });
      if (!res.ok) {
        setTestResult('failed');
        setTestError(await responseDetail(res));
        setBusy(null);
        return;
      }
      setTestResult('ok');
    } catch (error) {
      setTestResult('failed');
      setTestError(error instanceof Error ? error.message : String(error));
    }
    setBusy(null);
  }

  const titleId = 'settings-image-host-title';
  const descriptionId = 'settings-image-host-description';
  const disabled = !draft.enabled;

  return (
    <section
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className="flex flex-col gap-3"
      data-testid="settings-image-host"
    >
      <SettingsSectionHeader
        titleId={titleId}
        title={<Trans>Image hosting</Trans>}
        scope="project-local"
        level="block"
        descriptionId={descriptionId}
      >
        <Trans>
          Upload pasted images to MinIO or another S3-compatible bucket and insert the public URL
          instead of saving the file into this project.
        </Trans>
      </SettingsSectionHeader>

      <div className="flex items-center justify-between gap-3 rounded-md border p-3">
        <div className="min-w-0">
          <label htmlFor="settings-image-host-toggle" className="text-sm font-medium">
            <Trans>Upload images to object storage</Trans>
          </label>
          <p className="text-1sm text-muted-foreground" id="settings-image-host-toggle-description">
            <Trans>
              When off, pasted images keep using the attachment folder. This setting applies to this
              project on this computer only.
            </Trans>
          </p>
        </div>
        <Switch
          id="settings-image-host-toggle"
          aria-describedby="settings-image-host-toggle-description"
          checked={draft.enabled}
          onCheckedChange={(next) => {
            setDraft((current) => ({ ...current, enabled: next }));
            patchImageHost({ enabled: next });
          }}
          data-testid="settings-image-host-toggle"
        />
      </div>

      <div className="grid max-w-md gap-3" data-testid="settings-image-host-fields">
        <SettingsTextField
          id="settings-image-host-endpoint"
          label={<Trans>Endpoint</Trans>}
          description={<Trans>For example http://127.0.0.1:9000 for a local MinIO.</Trans>}
          value={draft.endpoint ?? ''}
          disabled={disabled}
          placeholder="http://127.0.0.1:9000"
          onChange={(value) => setDraft((current) => ({ ...current, endpoint: value }))}
          onCommit={() => commitField('endpoint', draft.endpoint?.trim() || undefined)}
        />
        <SettingsTextField
          id="settings-image-host-bucket"
          label={<Trans>Bucket</Trans>}
          value={draft.bucket ?? ''}
          disabled={disabled}
          placeholder="ok-images"
          onChange={(value) => setDraft((current) => ({ ...current, bucket: value }))}
          onCommit={() => commitField('bucket', draft.bucket?.trim() || undefined)}
        />
        <SettingsTextField
          id="settings-image-host-region"
          label={<Trans>Region</Trans>}
          value={draft.region}
          disabled={disabled}
          placeholder="us-east-1"
          onChange={(value) => setDraft((current) => ({ ...current, region: value }))}
          onCommit={() => commitField('region', draft.region.trim() || 'us-east-1')}
        />
        <SettingsTextField
          id="settings-image-host-access-key"
          label={<Trans>AccessKey</Trans>}
          value={draft.accessKeyId ?? ''}
          disabled={disabled}
          placeholder="minioadmin"
          onChange={(value) => setDraft((current) => ({ ...current, accessKeyId: value }))}
          onCommit={() => commitField('accessKeyId', draft.accessKeyId?.trim() || undefined)}
        />

        <Field>
          <FieldLabel htmlFor="settings-image-host-secret">
            <Trans>SecretKey</Trans>
          </FieldLabel>
          <div className="flex gap-2">
            <Input
              id="settings-image-host-secret"
              type="password"
              autoComplete="off"
              value={secretDraft}
              disabled={disabled}
              placeholder={
                secretStatus?.configured
                  ? t`Saved — enter a new value to replace it`
                  : t`Enter the SecretKey`
              }
              onChange={(event) => setSecretDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                void saveSecret();
              }}
              data-testid="settings-image-host-secret"
            />
            <Button
              type="button"
              variant="secondary"
              disabled={disabled || busy !== null || secretDraft.trim() === ''}
              onClick={() => void saveSecret()}
              data-testid="settings-image-host-secret-save"
            >
              <Trans>Save</Trans>
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={disabled || busy !== null || secretStatus?.configured !== true}
              onClick={() => void clearSecret()}
              data-testid="settings-image-host-secret-clear"
            >
              <Trans>Clear</Trans>
            </Button>
          </div>
          <FieldDescription data-testid="settings-image-host-secret-status">
            {secretStatus === null ? (
              <Trans>SecretKey status unavailable.</Trans>
            ) : secretStatus.configured ? (
              secretStatus.backend === 'keyring' ? (
                <Trans>Saved in the OS credential store.</Trans>
              ) : (
                <Trans>Saved in .ok/local on this computer (credential store unavailable).</Trans>
              )
            ) : (
              <Trans>No SecretKey saved yet.</Trans>
            )}
          </FieldDescription>
        </Field>

        <SettingsTextField
          id="settings-image-host-public-base-url"
          label={<Trans>Public base URL</Trans>}
          description={
            <Trans>
              Prefix written into documents, for example http://127.0.0.1:9000/ok-images. Leave
              empty to use the endpoint and bucket URL, or presigned URLs when enabled below.
            </Trans>
          }
          value={draft.publicBaseUrl ?? ''}
          disabled={disabled}
          placeholder="http://127.0.0.1:9000/ok-images"
          onChange={(value) => setDraft((current) => ({ ...current, publicBaseUrl: value }))}
          onCommit={() => commitField('publicBaseUrl', draft.publicBaseUrl?.trim() || undefined)}
        />
        <SettingsTextField
          id="settings-image-host-key-prefix"
          label={<Trans>Key prefix</Trans>}
          description={<Trans>Objects are stored as {'<prefix><md5>.<ext>'}.</Trans>}
          value={draft.keyPrefix}
          disabled={disabled}
          placeholder="images/"
          onChange={(value) => setDraft((current) => ({ ...current, keyPrefix: value }))}
          onCommit={() => commitField('keyPrefix', draft.keyPrefix.trim() || 'images/')}
        />
        <SettingsTextField
          id="settings-image-host-acl"
          label={<Trans>ACL</Trans>}
          description={
            <Trans>
              Optional canned ACL such as public-read. Leave empty when the bucket policy already
              allows anonymous reads.
            </Trans>
          }
          value={draft.acl ?? ''}
          disabled={disabled}
          placeholder="public-read"
          onChange={(value) => setDraft((current) => ({ ...current, acl: value }))}
          onCommit={() => commitField('acl', draft.acl?.trim() || undefined)}
        />
        <SettingsTextField
          id="settings-image-host-presign-expiry"
          label={<Trans>Presigned URL lifetime (seconds)</Trans>}
          description={
            <Trans>
              Only used when Public base URL is empty and the bucket is private. 0 disables
              presigning.
            </Trans>
          }
          value={String(draft.presignExpirySeconds)}
          disabled={disabled}
          inputMode="numeric"
          onChange={(value) =>
            setDraft((current) => ({
              ...current,
              presignExpirySeconds: Number.parseInt(value, 10) || 0,
            }))
          }
          onCommit={() =>
            commitField(
              'presignExpirySeconds',
              Number.isFinite(draft.presignExpirySeconds) ? draft.presignExpirySeconds : 0,
            )
          }
        />

        <Field orientation="horizontal">
          <Switch
            id="settings-image-host-force-path-style"
            checked={draft.forcePathStyle}
            disabled={disabled}
            onCheckedChange={(next) => {
              setDraft((current) => ({ ...current, forcePathStyle: next }));
              patchImageHost({ forcePathStyle: next });
            }}
            data-testid="settings-image-host-force-path-style"
          />
          <FieldLabel htmlFor="settings-image-host-force-path-style">
            <Trans>Force path-style URLs (required by MinIO)</Trans>
          </FieldLabel>
        </Field>

        <Field orientation="horizontal">
          <Switch
            id="settings-image-host-fallback"
            checked={draft.fallbackToLocal}
            disabled={disabled}
            onCheckedChange={(next) => {
              setDraft((current) => ({ ...current, fallbackToLocal: next }));
              patchImageHost({ fallbackToLocal: next });
            }}
            data-testid="settings-image-host-fallback"
          />
          <FieldLabel htmlFor="settings-image-host-fallback">
            <Trans>Keep the image as a local attachment when the upload fails</Trans>
          </FieldLabel>
        </Field>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={busy !== null || !draft.enabled}
          onClick={() => void testConnection()}
          data-testid="settings-image-host-test"
        >
          <Trans>Test connection</Trans>
        </Button>
        <span
          role="status"
          data-testid="settings-image-host-test-result"
          className="text-1sm text-muted-foreground"
        >
          {testResult === 'ok' ? (
            <Trans>Connected.</Trans>
          ) : testResult === 'failed' ? (
            <Trans>Connection failed: {testError ?? ''}</Trans>
          ) : null}
        </span>
      </div>
    </section>
  );
}

function SettingsTextField({
  id,
  label,
  description,
  value,
  disabled,
  placeholder,
  inputMode,
  onChange,
  onCommit,
}: {
  id: string;
  label: ReactNode;
  description?: ReactNode;
  value: string;
  disabled: boolean;
  placeholder?: string;
  inputMode?: 'numeric';
  onChange: (value: string) => void;
  onCommit: () => void;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        inputMode={inputMode}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onCommit}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          onCommit();
        }}
      />
      {description ? <FieldDescription>{description}</FieldDescription> : null}
    </Field>
  );
}
