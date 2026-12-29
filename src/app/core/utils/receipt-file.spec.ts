import {
  formatReceiptFileSize,
  isPdfReceipt,
  isPdfReceiptPath,
  isSafePreviewUrl,
  MAX_RECEIPT_FILE_BYTES,
  validateReceiptFile,
} from './receipt-file';

describe('receipt-file', () => {
  it('detects PDF storage paths and signed URLs case-insensitively ignoring query params', () => {
    expect(isPdfReceiptPath('user-1/2026/12/exp-1.pdf')).toBe(true);
    expect(isPdfReceiptPath('user-1/2026/12/FACTURA.PDF')).toBe(true);
    expect(
      isPdfReceiptPath(
        'https://proj.supabase.co/storage/v1/object/sign/receipts/user-1/2026/12/exp-1.pdf?token=abc.def',
      ),
    ).toBe(true);
    expect(
      isPdfReceiptPath(
        'https://proj.supabase.co/storage/v1/object/sign/receipts/user-1/2026/12/exp-1.jpg?token=file.pdf',
      ),
    ).toBe(false);
    expect(isPdfReceiptPath(null)).toBe(false);
  });

  it('identifies PDF receipts from explicit mimeType, storagePath, or signed URL', () => {
    expect(isPdfReceipt({ mimeType: 'application/pdf', storagePath: 'a/b.jpg' })).toBe(true);
    expect(isPdfReceipt({ storagePath: 'user-1/2026/12/doc.PDF' })).toBe(true);
    expect(isPdfReceipt({ url: 'https://example.com/a.pdf?sig=1' })).toBe(true);
    expect(isPdfReceipt({ mimeType: 'image/jpeg', storagePath: 'a/b.jpg' })).toBe(false);
  });

  it('validates supported images and PDFs including empty mobile file.type fallback', () => {
    const validPdf = new File(['%PDF-1.7'], 'factura.pdf', { type: 'application/pdf' });
    expect(validateReceiptFile(validPdf)).toEqual({
      ok: true,
      kind: 'pdf',
      mimeType: 'application/pdf',
    });

    const mobileEmptyMimePdf = new File(['%PDF-1.7'], 'TICKET.PDF', { type: '' });
    expect(validateReceiptFile(mobileEmptyMimePdf)).toEqual({
      ok: true,
      kind: 'pdf',
      mimeType: 'application/pdf',
    });

    const validImage = new File(['img'], 'photo.png', { type: 'image/png' });
    expect(validateReceiptFile(validImage)).toEqual({
      ok: true,
      kind: 'image',
      mimeType: 'image/png',
    });

    const svgFile = new File(['<svg></svg>'], 'icon.svg', { type: 'image/svg+xml' });
    expect(validateReceiptFile(svgFile).ok).toBe(false);

    const textFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    expect(validateReceiptFile(textFile).ok).toBe(false);

    const emptyPdf = new File([], 'empty.pdf', { type: 'application/pdf' });
    expect(validateReceiptFile(emptyPdf).ok).toBe(false);

    const oversizedPdf = new File([new Uint8Array(MAX_RECEIPT_FILE_BYTES + 1)], 'huge.pdf', {
      type: 'application/pdf',
    });
    const oversizedResult = validateReceiptFile(oversizedPdf);
    expect(oversizedResult.ok).toBe(false);
    if (!oversizedResult.ok) {
      expect(oversizedResult.error).toContain('5 MB');
    }
  });

  it('validates safe preview URL protocols and formats file sizes', () => {
    expect(isSafePreviewUrl('https://example.supabase.co/doc.pdf')).toBe(true);
    expect(isSafePreviewUrl('http://localhost:54321/doc.pdf')).toBe(true);
    expect(isSafePreviewUrl('blob:https://example.com/123')).toBe(true);
    expect(isSafePreviewUrl('javascript:alert(1)')).toBe(false);
    expect(isSafePreviewUrl('data:text/html,<script>alert(1)</script>')).toBe(false);

    expect(formatReceiptFileSize(2048)).toBe('2 KB');
    expect(formatReceiptFileSize(1.5 * 1024 * 1024)).toBe('1,5 MB');
  });
});
