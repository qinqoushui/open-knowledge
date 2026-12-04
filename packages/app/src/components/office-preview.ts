export type OfficePreviewKind = 'office';

const OFFICE_EXTENSIONS = new Set([
  'docx',
  'docm',
  'doc',
  'xlsx',
  'xlsm',
  'xls',
  'xlsb',
  'pptx',
  'pptm',
  'ppt',
  'chm',
]);

export function officePreviewKindForExtension(extension: string): OfficePreviewKind | null {
  const normalized = extension.toLowerCase().replace(/^\./, '');
  if (OFFICE_EXTENSIONS.has(normalized)) return 'office';
  return null;
}
