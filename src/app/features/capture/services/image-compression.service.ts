import { Injectable } from '@angular/core';

export const MAX_RECEIPT_IMAGE_WIDTH = 1200;
export const RECEIPT_JPEG_QUALITY = 0.75;

export interface ImageDimensions {
  readonly width: number;
  readonly height: number;
}

export interface CompressedReceiptImage {
  readonly blob: Blob;
  readonly base64: string;
  readonly mimeType: 'image/jpeg';
  readonly sizeBytes: number;
}

const SUPPORTED_IMAGE_EXTENSION_PATTERN = /\.(jpe?g|png|webp|heic|heif|avif|bmp|gif)$/i;

/**
 * Computes target canvas dimensions bounded by maxWidth while preserving aspect ratio
 * and avoiding upscaling images smaller than maxWidth.
 */
export function calculateTargetDimensions(
  width: number,
  height: number,
  maxWidth = MAX_RECEIPT_IMAGE_WIDTH,
): ImageDimensions {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('La imagen tiene dimensiones inválidas.');
  }

  if (width <= maxWidth) {
    return {
      width: Math.round(width),
      height: Math.round(height),
    };
  }

  const scale = maxWidth / width;
  return {
    width: maxWidth,
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Compresses receipt photos client-side into JPEG format suitable for OCR and Excel embedding.
 */
@Injectable({
  providedIn: 'root',
})
export class ImageCompressionService {
  /**
   * Validates, resizes, and compresses an image File into a JPEG Blob and base64 payload.
   */
  async compressImage(file: File): Promise<CompressedReceiptImage> {
    this.validateImageFile(file);

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('No se pudo inicializar el lienzo de compresión en este navegador.');
    }

    await this.drawResizedImage(file, canvas, context);

    const blob = await this.exportCanvasToJpeg(canvas);
    const base64 = await this.blobToBase64(blob);

    return {
      blob,
      base64,
      mimeType: 'image/jpeg',
      sizeBytes: blob.size,
    };
  }

  private validateImageFile(file: File): void {
    if (file.size <= 0) {
      throw new Error('El archivo seleccionado está vacío.');
    }

    const mime = file.type.trim().toLowerCase();
    const isRasterMime = mime.startsWith('image/') && mime !== 'image/svg+xml';
    const hasImageExtension = mime === '' && SUPPORTED_IMAGE_EXTENSION_PATTERN.test(file.name);

    if (!isRasterMime && !hasImageExtension) {
      throw new Error('El archivo seleccionado no es una imagen válida.');
    }
  }

  private async drawResizedImage(
    file: File,
    canvas: HTMLCanvasElement,
    context: CanvasRenderingContext2D,
  ): Promise<void> {
    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(file);
      try {
        const target = calculateTargetDimensions(bitmap.width, bitmap.height);
        canvas.width = target.width;
        canvas.height = target.height;
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, target.width, target.height);
        context.drawImage(bitmap, 0, 0, target.width, target.height);
        return;
      } finally {
        bitmap.close();
      }
    }

    const image = await this.loadHtmlImage(file);
    const target = calculateTargetDimensions(image.naturalWidth, image.naturalHeight);
    canvas.width = target.width;
    canvas.height = target.height;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, target.width, target.height);
    context.drawImage(image, 0, 0, target.width, target.height);
  }

  private loadHtmlImage(file: File): Promise<HTMLImageElement> {
    return new Promise<HTMLImageElement>((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const image = new Image();

      image.onload = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(image);
      };

      image.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('No se pudo leer la imagen seleccionada.'));
      };

      image.src = objectUrl;
    });
  }

  private exportCanvasToJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('No se pudo generar el archivo JPEG comprimido.'));
            return;
          }
          resolve(blob);
        },
        'image/jpeg',
        RECEIPT_JPEG_QUALITY,
      );
    });
  }

  private blobToBase64(blob: Blob): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = () => {
        if (typeof reader.result !== 'string') {
          reject(new Error('No se pudo codificar la imagen comprimida.'));
          return;
        }

        const commaIndex = reader.result.indexOf(',');
        const base64 = commaIndex >= 0 ? reader.result.slice(commaIndex + 1) : reader.result;
        if (!base64) {
          reject(new Error('La imagen codificada está vacía.'));
          return;
        }

        resolve(base64);
      };

      reader.onerror = () => {
        reject(new Error('No se pudo leer el archivo JPEG comprimido.'));
      };

      reader.readAsDataURL(blob);
    });
  }
}
