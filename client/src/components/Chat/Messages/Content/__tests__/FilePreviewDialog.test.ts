import { FileSources } from 'librechat-data-provider';
import {
  getPreviewKind,
  isExtractedTextPreviewLoading,
  isXmlMime,
  shouldUseExtractedTextPreview,
  shouldUseSharedFileDownload,
} from '../preview';
import { getDownloadFilename } from '~/utils/downloadFile';

describe('FilePreviewDialog text-source behavior', () => {
  it('previews extracted PDF content as text', () => {
    expect(getPreviewKind('report.pdf', 'application/pdf', FileSources.text)).toBe('text');
  });

  it('downloads extracted content with a text extension', () => {
    expect(getDownloadFilename('report.pdf', 'file-1', FileSources.text)).toBe('report.pdf.txt');
    expect(getDownloadFilename('notes.txt', 'file-2', FileSources.text)).toBe('notes.txt');
  });

  it('preserves the original behavior for stored files', () => {
    expect(getPreviewKind('report.pdf', 'application/pdf', FileSources.local)).toBe('pdf');
    expect(getDownloadFilename('report.pdf', 'file-3', FileSources.local)).toBe('report.pdf');
  });

  it('uses stored extracted text when the delivery path is text', () => {
    expect(shouldUseExtractedTextPreview('text')).toBe(true);
    expect(shouldUseExtractedTextPreview('provider')).toBe(false);
    expect(shouldUseExtractedTextPreview(undefined)).toBe(false);
  });

  it('stops showing a pending preview as loading when polling fails', () => {
    expect(isExtractedTextPreviewLoading('pending', false, true)).toBe(false);
    expect(isExtractedTextPreviewLoading('pending', false, false)).toBe(true);
  });

  it('routes any identified file through the share boundary in a shared view', () => {
    expect(shouldUseSharedFileDownload('share-1', 'file-1')).toBe(true);
    expect(shouldUseSharedFileDownload('share-1', undefined)).toBe(false);
    expect(shouldUseSharedFileDownload(undefined, 'file-1')).toBe(false);
  });

  it('does not preview OOXML office files as text', () => {
    const ooxml = 'application/vnd.openxmlformats-officedocument';
    expect(getPreviewKind('deck.pptx', `${ooxml}.presentationml.presentation`)).toBe(false);
    expect(getPreviewKind('report.docx', `${ooxml}.wordprocessingml.document`)).toBe(false);
    expect(getPreviewKind('book.xlsx', `${ooxml}.spreadsheetml.sheet`)).toBe(false);
    expect(
      getPreviewKind('report.docx', `${ooxml}.wordprocessingml.document`, FileSources.text),
    ).toBe('text');
  });

  it.each([
    'application/xml',
    'application/xml; charset=utf-8',
    'Application/XML',
    'application/atom+xml',
    'application/xml-dtd',
    'image/svg+xml',
    'text/xml',
  ])('recognizes true XML media types (%s)', (mime) => {
    expect(isXmlMime(mime)).toBe(true);
    expect(getPreviewKind('feed', mime)).toBe('text');
  });

  it.each([
    'application/vnd.sun.xml.writer',
    'application/+xml',
    'application/foo+xml-bar',
    'application/xml-',
    'application/xml/extra',
    '/xml',
    'xml',
  ])('does not treat other XML-looking values as XML (%s)', (mime) => {
    expect(isXmlMime(mime)).toBe(false);
    expect(getPreviewKind('opaque', mime)).toBe(false);
  });

  it('preserves ordinary HTML, JSON and PDF preview kinds', () => {
    expect(getPreviewKind('web', 'text/html')).toBe('text');
    expect(getPreviewKind('record', 'application/json')).toBe('text');
    expect(getPreviewKind('paper', 'application/pdf')).toBe('pdf');
    expect(getPreviewKind('notes.xml')).toBe('text');
  });
});
