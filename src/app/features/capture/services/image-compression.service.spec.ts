import { TestBed } from '@angular/core/testing';
import {
  calculateTargetDimensions,
  ImageCompressionService,
  MAX_RECEIPT_IMAGE_WIDTH,
  RECEIPT_JPEG_QUALITY,
} from './image-compression.service';

describe('ImageCompressionService', () => {
  let service: ImageCompressionService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ImageCompressionService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('scales dimensions down proportionally when width exceeds 1200px', () => {
    expect(calculateTargetDimensions(2400, 3200)).toEqual({
      width: MAX_RECEIPT_IMAGE_WIDTH,
      height: 1600,
    });
  });

  it('does not upscale images narrower than or equal to 1200px', () => {
    expect(calculateTargetDimensions(800, 1000)).toEqual({
      width: 800,
      height: 1000,
    });
  });

  it('rejects non-positive image dimensions', () => {
    expect(() => calculateTargetDimensions(0, 500)).toThrow();
    expect(() => calculateTargetDimensions(500, -10)).toThrow();
  });

  it('rejects empty files and unsupported file types', async () => {
    const emptyFile = new File([], 'empty.jpg', { type: 'image/jpeg' });
    await expect(service.compressImage(emptyFile)).rejects.toThrow();

    const pdfFile = new File(['%PDF-1.4'], 'statement.pdf', { type: 'application/pdf' });
    await expect(service.compressImage(pdfFile)).rejects.toThrow();

    const svgFile = new File(['<svg></svg>'], 'vector.svg', { type: 'image/svg+xml' });
    await expect(service.compressImage(svgFile)).rejects.toThrow();
  });

  it('compresses valid images to JPEG with max width 1200 and quality 0.75', async () => {
    const mockContext = {
      fillStyle: '',
      fillRect: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    const mockBitmap = {
      width: 2400,
      height: 1800,
      close: vi.fn(),
    } as unknown as ImageBitmap;

    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(mockBitmap));

    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName.toLowerCase() === 'canvas') {
        const mockCanvas = {
          width: 0,
          height: 0,
          getContext: vi.fn().mockReturnValue(mockContext),
          toBlob: vi.fn((callback: BlobCallback, mimeType?: string, quality?: number) => {
            expect(mimeType).toBe('image/jpeg');
            expect(quality).toBe(RECEIPT_JPEG_QUALITY);
            callback(new Blob(['compressed-jpeg-bytes'], { type: 'image/jpeg' }));
          }),
        } as unknown as HTMLCanvasElement;
        return mockCanvas;
      }
      return originalCreateElement(tagName);
    });

    const inputFile = new File(['raw-image'], 'ticket.png', { type: 'image/png' });
    const result = await service.compressImage(inputFile);

    expect(result.mimeType).toBe('image/jpeg');
    expect(result.sizeBytes).toBe(result.blob.size);
    expect(result.base64).toBe(btoa('compressed-jpeg-bytes'));
    expect(mockBitmap.close).toHaveBeenCalledTimes(1);
    expect(mockContext.drawImage).toHaveBeenCalledWith(mockBitmap, 0, 0, 1200, 900);
  });
});
