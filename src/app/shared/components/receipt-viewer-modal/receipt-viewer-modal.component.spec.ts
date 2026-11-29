import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReceiptViewerModalComponent } from './receipt-viewer-modal.component';

describe('ReceiptViewerModalComponent', () => {
  let fixture: ComponentFixture<ReceiptViewerModalComponent>;

  beforeEach(async () => {
    document.body.style.overflow = 'auto';

    await TestBed.configureTestingModule({
      imports: [ReceiptViewerModalComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(ReceiptViewerModalComponent);
    fixture.componentRef.setInput('title', 'YPF S.A.');
  });

  afterEach(() => {
    fixture.destroy();
    document.body.style.overflow = '';
  });

  it('renders header metadata and locks body scroll until destroyed', () => {
    fixture.componentRef.setInput('subtitle', '20/11/2026 · Combustible · Tarjeta');
    fixture.componentRef.setInput('amount', '$ 100.000,00');
    fixture.componentRef.setInput('imageUrl', 'https://example.supabase.co/signed.jpg');
    fixture.detectChanges();

    expect(document.body.style.overflow).toBe('hidden');

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.modal-title')?.textContent?.trim()).toBe('YPF S.A.');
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
