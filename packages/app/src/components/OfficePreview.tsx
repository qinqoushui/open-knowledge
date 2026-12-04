import { Trans } from '@lingui/react/macro';
import { lazy, Suspense } from 'react';
import { Button } from '@/components/ui/button';
import { dispatchAssetClick } from '@/editor/asset-dispatch';
import type { OfficePreviewKind } from './office-preview';

const FileViewerPreview = lazy(() => import('./FileViewerPreview'));

interface OfficePreviewProps {
  assetPath: string;
  src: string;
  extension: string;
  officeKind: OfficePreviewKind;
}

export function OfficePreview({ assetPath, src, extension }: OfficePreviewProps) {
  const fileName = assetPath.split('/').pop() ?? assetPath;

  const openFile = () => {
    void dispatchAssetClick({
      url: src,
      projectRelPath: assetPath,
      ext: extension,
      title: fileName,
      forceOsDelegation: false,
    });
  };

  return (
    <section
      className="flex h-full min-h-0 flex-col bg-background"
      aria-label={fileName}
      data-testid="office-preview"
    >
      <header className="flex items-center justify-between gap-3 border-b px-3 py-1.5">
        <span className="truncate text-sm font-medium">{fileName}</span>
        <Button type="button" variant="outline" size="sm" onClick={openFile}>
          <Trans>Open file</Trans>
        </Button>
      </header>

      <div className="relative min-h-0 flex-1">
        <Suspense
          fallback={
            <div className="flex h-full items-center justify-center p-6 text-center">
              <p className="max-w-sm text-sm text-muted-foreground">
                <Trans>Loading preview</Trans>
              </p>
            </div>
          }
        >
          <FileViewerPreview src={src} extension={extension} fileName={fileName} />
        </Suspense>
      </div>
    </section>
  );
}
