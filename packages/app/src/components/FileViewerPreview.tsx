import FileViewer, { type ViewerOptions } from '@file-viewer/react';
import { chmRenderer } from '@file-viewer/renderer-chm';
import { presentationRenderer } from '@file-viewer/renderer-presentation';
import { spreadsheetRenderer } from '@file-viewer/renderer-spreadsheet';
import { wordRenderer } from '@file-viewer/renderer-word';

const OFFICE_RENDERERS = [
  wordRenderer,
  spreadsheetRenderer,
  presentationRenderer,
  chmRenderer,
];

const VIEWER_OPTIONS: ViewerOptions = {
  rendererMode: 'replace',
  renderers: OFFICE_RENDERERS as unknown as NonNullable<ViewerOptions['renderers']>,
  theme: 'system',
  styleIsolation: 'shadow',
  toolbar: true,
};

interface FileViewerPreviewProps {
  src: string;
  extension: string;
  fileName: string;
}

export default function FileViewerPreview({ src, extension, fileName }: FileViewerPreviewProps) {
  return (
    <FileViewer
      url={src}
      name={fileName}
      type={extension}
      className="h-full w-full"
      options={VIEWER_OPTIONS}
    />
  );
}
