import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { isPdfReceipt, isSafePreviewUrl, PDF_MIME_TYPE } from '../../../core/utils/receipt-file';

function detectMobileDeviceOrViewport(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }

  const narrowViewport =
    typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767px)').matches;

  if (narrowViewport) {
    return true;
  }

  if (typeof navigator === 'undefined') {
    return false;
  }

  const userAgent = navigator.userAgent;
  return (
    /Android|iPhone|iPad|iPod/i.test(userAgent) ||
    (/Macintosh/i.test(userAgent) && navigator.maxTouchPoints > 1)
  );
}

function buildPdfDownloadFileName(
  fileName: string | null,
  storagePath: string | null,
  title: string,
): string {
  const explicitName = fileName?.trim();
  if (explicitName) {
    return explicitName.toLowerCase().endsWith('.pdf') ? explicitName : `${explicitName}.pdf`;
  }

  const pathTail = storagePath?.trim().split('/').pop();
  if (pathTail && pathTail.toLowerCase().endsWith('.pdf')) {
    return pathTail;
  }

  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return `${slug || 'comprobante'}.pdf`;
}

/**
 * Reusable modal dialog for displaying receipt images (<img>) and PDFs
 * (embedded <iframe> on desktop, clean open/download card on mobile).
 */
@Component({
  selector: 'app-receipt-viewer-modal',
  templateUrl: './receipt-viewer-modal.component.html',
  styleUrl: './receipt-viewer-modal.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onClose()',
  },
})
export class ReceiptViewerModalComponent {
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly sanitizer = inject(DomSanitizer);

  readonly title = input.required<string>();
  readonly subtitle = input<string | null>(null);
  readonly amount = input<string | null>(null);
  readonly imageUrl = input<string | null>(null);
  readonly mimeType = input<string | null>(null);
  readonly storagePath = input<string | null>(null);
  readonly fileName = input<string | null>(null);
  readonly loading = input<boolean>(false);
  readonly error = input<string | null>(null);

  readonly closed = output<void>();
  readonly retry = output<void>();

  protected readonly isMobileViewport = signal<boolean>(detectMobileDeviceOrViewport());
  protected readonly isDownloading = signal<boolean>(false);
  protected readonly downloadError = signal<string | null>(null);

  protected readonly isPdf = computed<boolean>(() =>
    isPdfReceipt({
      mimeType: this.mimeType(),
      storagePath: this.storagePath(),
      url: this.imageUrl(),
    }),
  );

  protected readonly safePdfUrl = computed<SafeResourceUrl | null>(() => {
    const url = this.imageUrl();
    if (!this.isPdf() || !isSafePreviewUrl(url)) {
      return null;
    }

    return this.sanitizer.bypassSecurityTrustResourceUrl((url as string).trim());
  });

  protected readonly imageLoadError = linkedSignal<string | null, string | null>({
    source: () => this.imageUrl(),
    computation: () => null,
  });

  protected readonly activeError = computed<string | null>(
    () => this.error() ?? this.imageLoadError(),
  );

  protected readonly hasValidPdfUrl = computed<boolean>(
    () =>
      this.isPdf() &&
      !this.loading() &&
      !this.activeError() &&
      isSafePreviewUrl(this.imageUrl()),
  );

  constructor() {
    const body = this.document.body;
    const previousOverflow = body.style.overflow;
    body.style.overflow = 'hidden';

    const mediaQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(max-width: 767px)')
        : null;

    const handleMediaChange = (): void => {
      this.isMobileViewport.set(detectMobileDeviceOrViewport());
    };

    if (mediaQuery && typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleMediaChange);
    }

    this.destroyRef.onDestroy(() => {
      body.style.overflow = previousOverflow;
      if (mediaQuery && typeof mediaQuery.removeEventListener === 'function') {
        mediaQuery.removeEventListener('change', handleMediaChange);
      }
    });
  }

  protected onClose(): void {
    this.closed.emit();
  }

  protected onRetry(): void {
    this.imageLoadError.set(null);
    this.downloadError.set(null);
    this.retry.emit();
  }

  protected onImageError(): void {
    this.imageLoadError.set('No se pudo cargar la imagen del comprobante.');
  }

  protected async onDownloadPdf(): Promise<void> {
    const url = this.imageUrl()?.trim();
    if (!url || !isSafePreviewUrl(url) || this.isDownloading()) {
      return;
    }

    this.isDownloading.set(true);
    this.downloadError.set(null);
    const targetFileName = buildPdfDownloadFileName(
      this.fileName(),
      this.storagePath(),
      this.title(),
    );

    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error('Download failed');
      }

      const buffer = await response.arrayBuffer();
      const blob = new Blob([buffer], { type: PDF_MIME_TYPE });
      const objectUrl = URL.createObjectURL(blob);

      const anchor = this.document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = targetFileName;
      anchor.style.display = 'none';
      this.document.body.appendChild(anchor);

      try {
        anchor.click();
      } finally {
        this.document.body.removeChild(anchor);
        URL.revokeObjectURL(objectUrl);
      }
    } catch {
      this.downloadError.set(
        'No se pudo descargar el PDF directamente. Podés usar «Abrir PDF».',
      );
    } finally {
      this.isDownloading.set(false);
    }
  }
}
