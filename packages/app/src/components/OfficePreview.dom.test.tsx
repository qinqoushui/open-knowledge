import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const dispatchAssetClick = vi.fn();

vi.doMock('./FileViewerPreview', () => ({
  default: ({
    src,
    extension,
    fileName,
  }: {
    src: string;
    extension: string;
    fileName: string;
  }) => (
    <div
      data-testid="file-viewer-preview"
      data-src={src}
      data-extension={extension}
      data-name={fileName}
    />
  ),
}));

vi.doMock('@/editor/asset-dispatch', () => ({ dispatchAssetClick }));

const { OfficePreview } = await import('./OfficePreview');

beforeEach(() => {
  dispatchAssetClick.mockClear();
});

afterEach(() => {
  cleanup();
});

describe('OfficePreview', () => {
  test('renders the file viewer with the asset source', async () => {
    render(
      <OfficePreview
        assetPath="docs/report.docx"
        src="/api/asset?path=docs%2Freport.docx"
        extension="docx"
        officeKind="office"
      />,
    );

    await waitFor(() => expect(screen.getByTestId('file-viewer-preview')).toBeTruthy());
    const viewer = screen.getByTestId('file-viewer-preview');
    expect(viewer.getAttribute('data-src')).toBe('/api/asset?path=docs%2Freport.docx');
    expect(viewer.getAttribute('data-extension')).toBe('docx');
    expect(viewer.getAttribute('data-name')).toBe('report.docx');
    expect(screen.getByTestId('office-preview').textContent).toContain('report.docx');
  });

  test('Open file delegates to the asset dispatcher', async () => {
    render(
      <OfficePreview
        assetPath="docs/report.docx"
        src="/api/asset?path=docs%2Freport.docx"
        extension="docx"
        officeKind="office"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open file' }));

    expect(dispatchAssetClick).toHaveBeenCalledWith({
      url: '/api/asset?path=docs%2Freport.docx',
      projectRelPath: 'docs/report.docx',
      ext: 'docx',
      title: 'report.docx',
      forceOsDelegation: false,
    });
  });
});
