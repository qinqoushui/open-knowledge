import { describe, expect, test } from 'vitest';
import { officePreviewKindForExtension } from './office-preview';

describe('officePreviewKindForExtension', () => {
  test('maps Word, spreadsheet, presentation and CHM assets to the file viewer', () => {
    for (const extension of [
      'docx',
      '.DOCM',
      'doc',
      'xlsx',
      'XLSM',
      'xls',
      'xlsb',
      'pptx',
      'PPTM',
      'ppt',
      'chm',
    ]) {
      expect(officePreviewKindForExtension(extension)).toBe('office');
    }
  });

  test('leaves other extensions on the generic asset preview', () => {
    for (const extension of ['pdf', 'png', 'txt', '']) {
      expect(officePreviewKindForExtension(extension)).toBeNull();
    }
  });
});
