import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReceiptViewerModalComponent } from './receipt-viewer-modal.component';

describe('ReceiptViewerModalComponent', () => {
  const originalMatchMedia = window.matchMedia;
  let fixture: ComponentFixture<ReceiptViewerModalComponent>;

  function mockViewport(isMobile: boolean): void {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockReturnValue({
        matches: isMobile,
        media: '(max-width: 767px)',
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }),
    });

    vi.spyOn(Navigator.prototype, 'userAgent', 'get').mockReturnValue(
      isMobile
        ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1'
        : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36',
    );
  }

  beforeEach(async () => {
    document.body.style.overflow = 'auto';
    mockViewport(false);

    await TestBed.configureTestingModule({
      imports: [ReceiptViewerModalComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(ReceiptViewerModalComponent);
    fixture.componentRef.setInput('title', 'YPF S.A.');
  });

  afterEach(() => {
    fixture.destroy();
    document.body.style.overflow = '';
    vi.restoreAllMocks();
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: originalMatchMedia,
    });
  });

  it('renders header metadata and locks body scroll until destroyed for image receipts', () => {
    fixture.componentRef.setInput('subtitle', '20/11/2026 · Combustible · Tarjeta');
    fixture.componentRef.setInput('amount', '$ 100.000,00');
    fixture.componentRef.setInput('imageUrl', 'https://example.supabase.co/signed.jpg');
    fixture.detectChanges();

    expect(document.body.style.overflow).toBe('hidden');

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.modal-title')?.textContent?.trim()).toBe('YPF S.A.');
    expect(host.querySelector('.pdf-badge')).toBeNull();
    expect(host.querySelector('.header-details')?.textContent).toContain(
      '20/11/2026 · Combustible · Tarjeta',
    );
    expect(host.querySelector('.header-amount')?.textContent?.trim()).toBe('$ 100.000,00');

    const img = host.querySelector('.receipt-image') as HTMLImageElement | null;
    expect(img?.src).toContain('signed.jpg');
    expect(img?.alt).toBe('Comprobante de YPF S.A.');

    const openLink = host.querySelector('.btn-link') as HTMLAnchorElement | null;
    expect(openLink?.getAttribute('href')).toBe('https://example.supabase.co/signed.jpg');
    expect(openLink?.getAttribute('target')).toBe('_blank');
    expect(openLink?.getAttribute('rel')).toBe('noopener noreferrer');

    fixture.destroy();
    expect(document.body.style.overflow).toBe('auto');
  });

  it('renders embedded iframe with desktop actions for PDF receipts on desktop', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]).buffer, {
        status: 200,
        headers: { 'Content-Type': 'application/pdf' },
      }),
    );
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:pdf-download');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    fixture.componentRef.setInput(
      'imageUrl',
      'https://example.supabase.co/storage/v1/object/sign/receipts/user-1/2026/12/inv.pdf?token=abc',
    );
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.pdf-badge')?.textContent?.trim()).toBe('PDF');
    expect(host.querySelector('.receipt-image')).toBeNull();
    expect(host.querySelector('iframe.pdf-frame')).toBeTruthy();
    expect(host.querySelector('.pdf-mobile-card')).toBeNull();

    const openLink = host.querySelector('.header-actions a') as HTMLAnchorElement;
    expect(openLink.textContent?.trim()).toBe('Abrir en pestaña nueva');
    expect(openLink.getAttribute('target')).toBe('_blank');
    expect(openLink.getAttribute('rel')).toBe('noopener noreferrer');

    const downloadBtn = host.querySelector('.header-actions .btn-primary') as HTMLButtonElement;
    expect(downloadBtn.textContent?.trim()).toBe('Descargar PDF');
    downloadBtn.click();
    await fixture.whenStable();

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('renders mobile PDF card with Abrir PDF and Descargar PDF on mobile viewports', async () => {
    fixture.destroy();
    TestBed.resetTestingModule();
    mockViewport(true);

    await TestBed.configureTestingModule({
      imports: [ReceiptViewerModalComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(ReceiptViewerModalComponent);
    fixture.componentRef.setInput('title', 'Edesur S.A.');
    fixture.componentRef.setInput('subtitle', '10/12/2026 · Electricidad · Tarjeta');
    fixture.componentRef.setInput('amount', '$ 25.000,00');
    fixture.componentRef.setInput('storagePath', 'user-1/2026/12/inv.pdf');
    fixture.componentRef.setInput('imageUrl', 'https://example.supabase.co/signed-pdf?token=xyz');
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('iframe.pdf-frame')).toBeNull();
    expect(host.querySelector('.pdf-mobile-card')?.textContent).toContain('Comprobante en PDF');

    const openLink = host.querySelector('.pdf-mobile-actions a') as HTMLAnchorElement;
    expect(openLink.textContent?.trim()).toBe('Abrir PDF');
    expect(openLink.getAttribute('target')).toBe('_blank');
    expect(openLink.getAttribute('rel')).toBe('noopener noreferrer');
    expect(host.querySelector('.pdf-mobile-actions button')?.textContent?.trim()).toBe(
      'Descargar PDF',
    );
  });

  it('shows loading spinner and hides open image link while loading', () => {
    fixture.componentRef.setInput('loading', true);
    fixture.componentRef.setInput('imageUrl', 'https://example.supabase.co/signed.jpg');
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.loading-state')?.textContent).toContain('Cargando comprobante...');
    expect(host.querySelector('.spinner')).toBeTruthy();
    expect(host.querySelector('.receipt-image')).toBeNull();
    expect(host.querySelector('.btn-link')).toBeNull();
  });

  it('renders error alert and emits retry when clicking Reintentar', () => {
    const retrySpy = vi.fn();
    fixture.componentInstance.retry.subscribe(retrySpy);
    fixture.componentRef.setInput('error', 'No se pudo obtener la imagen del comprobante.');
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.error-text')?.textContent?.trim()).toBe(
      'No se pudo obtener la imagen del comprobante.',
    );
    expect(host.querySelector('.btn-link')).toBeNull();

    const retryBtn = host.querySelector('.error-state .btn-primary') as HTMLButtonElement | null;
    retryBtn?.click();

    expect(retrySpy).toHaveBeenCalledTimes(1);
  });

  it('falls back to error message when image load fails and emits retry', () => {
    const retrySpy = vi.fn();
    fixture.componentInstance.retry.subscribe(retrySpy);
    fixture.componentRef.setInput('imageUrl', 'https://example.supabase.co/broken.jpg');
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const img = host.querySelector('.receipt-image') as HTMLImageElement;
    img.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(host.querySelector('.error-text')?.textContent?.trim()).toBe(
      'No se pudo cargar la imagen del comprobante.',
    );
    expect(host.querySelector('.btn-link')).toBeNull();

    const retryBtn = host.querySelector('.error-state .btn-primary') as HTMLButtonElement | null;
    retryBtn?.click();

    expect(retrySpy).toHaveBeenCalledTimes(1);
  });

  it('emits closed on header close button, footer Cerrar button, backdrop click, and Escape key', () => {
    const closedSpy = vi.fn();
    fixture.componentInstance.closed.subscribe(closedSpy);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    (host.querySelector('.close-btn') as HTMLButtonElement).click();
    (host.querySelector('.modal-footer .btn-secondary') as HTMLButtonElement).click();
    (host.querySelector('.modal-backdrop-btn') as HTMLButtonElement).click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(closedSpy).toHaveBeenCalledTimes(4);
  });
});
