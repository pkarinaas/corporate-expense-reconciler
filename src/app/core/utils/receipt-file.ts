export const MAX_RECEIPT_FILE_BYTES = 5 * 1024 * 1024;
export const PDF_MIME_TYPE = 'application/pdf';

const PDF_EXTENSION_PATTERN = /\.pdf$/i;
const RASTER_IMAGE_EXTENSION_PATTERN = /\.(jpe?g|png|webp|heic|heif|avif|bmp|gif)$/i;

export type ValidatedReceiptFile =
  | {
      readonly ok: true;
      readonly kind: 'image' | 'pdf';
      readonly mimeType: string;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

/**
 * Checks whether a storage path or URL points to a PDF file (ignoring query strings such as ?token=...).
 */
export function isPdfReceiptPath(pathOrUrl: string | null | undefined): boolean {
  if (!pathOrUrl) {
    return false;
  }

  const trimmed = pathOrUrl.trim();
  if (!trimmed) {
    return false;
  }

  try {
    const parsed = new URL(trimmed, 'https://placeholder.local');
    return PDF_EXTENSION_PATTERN.test(parsed.pathname);
  } catch {
    const withoutQueryOrHash = trimmed.split(/[?#]/, 1)[0];
    return PDF_EXTENSION_PATTERN.test(withoutQueryOrHash);
  }
}

/**
 * Identifies whether a receipt represents a PDF from MIME type, storage path, or signed URL.
 */
export function isPdfReceipt(options: {
  readonly mimeType?: string | null;
  readonly storagePath?: string | null;
  readonly url?: string | null;
}): boolean {
  const normalizedMime = options.mimeType?.trim().toLowerCase() ?? '';
  if (normalizedMime === PDF_MIME_TYPE) {
    return true;
  }

  return isPdfReceiptPath(options.storagePath) || isPdfReceiptPath(options.url);
}

/**
 * Validates that a user-selected receipt file is a supported raster image or PDF within maxBytes.
 * Handles mobile browsers that leave file.type empty by falling back to the filename extension.
 */
export function validateReceiptFile(
  file: File,
  maxBytes = MAX_RECEIPT_FILE_BYTES,
): ValidatedReceiptFile {
  if (file.size <= 0) {
    return { ok: false, error: 'El archivo seleccionado está vacío.' };
  }

  const normalizedMime = file.type.trim().toLowerCase();
  const fileName = file.name.trim();

  const isPdf =
    normalizedMime === PDF_MIME_TYPE ||
    (normalizedMime === '' && PDF_EXTENSION_PATTERN.test(fileName));

  if (isPdf) {
    if (file.size > maxBytes) {
      const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
      return {
        ok: false,
        error: `El archivo PDF supera el tamaño máximo permitido de ${maxMb} MB.`,
      };
    }

    return { ok: true, kind: 'pdf', mimeType: PDF_MIME_TYPE };
  }

  const isRasterImage =
    (normalizedMime.startsWith('image/') && normalizedMime !== 'image/svg+xml') ||
    (normalizedMime === '' && RASTER_IMAGE_EXTENSION_PATTERN.test(fileName));

  if (isRasterImage) {
    return {
      ok: true,
      kind: 'image',
      mimeType: normalizedMime || 'image/jpeg',
    };
  }

  return {
    ok: false,
    error: 'Formato no admitido. Seleccioná una imagen (JPG, PNG o WebP) o un PDF.',
  };
}

/**
 * Formats byte size cleanly in KB or MB for receipt preview badges.
 */
export function formatReceiptFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 KB';
  }

  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  }

  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Returns true only for http:, https:, or blob: URLs safe to embed in resource contexts.
 */
export function isSafePreviewUrl(url: string | null | undefined): boolean {
  if (!url) {
    return false;
  }

  const trimmed = url.trim();
  if (!trimmed) {
    return false;
  }

  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'blob:'
    );
  } catch {
    return false;
  }
}

/**
 * Reads a File or Blob into a raw base64 string without the data URL prefix.
 */
export function readBlobAsRawBase64(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('No se pudo leer el archivo seleccionado.'));
        return;
      }

      const commaIndex = reader.result.indexOf(',');
      const base64 = commaIndex >= 0 ? reader.result.slice(commaIndex + 1) : reader.result;
      if (!base64) {
        reject(new Error('El archivo seleccionado está vacío.'));
        return;
      }

      resolve(base64);
    };

    reader.onerror = () => {
      reject(new Error('No se pudo codificar el archivo seleccionado.'));
    };

    reader.readAsDataURL(blob);
  });
}
