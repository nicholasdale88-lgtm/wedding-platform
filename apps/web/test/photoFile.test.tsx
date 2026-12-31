import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { photoData } from '../src/guest/invitation/LiveEdit';
import { decodePhoto, HEIC_UNREADABLE, isHeic, NOT_A_PHOTO, PhotoProblem } from '../src/lib/photoFile';
import { bannerPhoto, logoImage } from '../src/lib/shrinkFile';
import { VendorLookPanel } from '../src/sales/VendorLookPanel';
import { DEFAULT_VENDOR_LOOK } from '@wp/shared';

/**
 * QA on a8e7ce3c (31 Dec): iPhone photos (HEIC, often with an empty type) at every upload point, a 10 MB phone
 * JPEG, and problems that stay beside the field until dismissed (they were 2.6-second toasts).
 */
const MB = 1024 * 1024;
const heicBytes = (brand = 'heic') => new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode(`ftyp${brand}`), 0, 0, 0, 0]);
const jpegBytes = (n: number) => {
  const b = new Uint8Array(n);
  b.set([0xff, 0xd8, 0xff, 0xe1]);
  return b;
};

describe('photos as phones make them', () => {
  const decoded: string[] = [];
  let canvases: { w: number; h: number }[] = [];
  beforeEach(() => {
    decoded.length = 0;
    canvases = [];
    // The browser's decoder: Safari's reads HEIC; here it reads whatever it's told is an image, a 4032 × 3024 photo.
    vi.stubGlobal('createImageBitmap', async (b: Blob) => {
      decoded.push(b.type);
      return { width: 4032, height: 3024, close: () => {} } as unknown as ImageBitmap;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      canvases.push({ w: this.width, h: this.height });
      return { drawImage: () => {} } as unknown as CanvasRenderingContext2D;
    } as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, cb: BlobCallback, type?: string) {
      cb(new Blob([new Uint8Array(2000)], { type: type ?? 'image/png' }));
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it('a HEIC is known by its type, its name (an empty type from an iPhone), or its first bytes', async () => {
    expect(await isHeic(new File([heicBytes()], 'IMG_0412.HEIC', { type: '' }))).toBe(true);
    expect(await isHeic(new File([heicBytes()], 'photo', { type: 'image/heif' }))).toBe(true);
    expect(await isHeic(new File([heicBytes('mif1')], 'photo', { type: '' }))).toBe(true);
    expect(await isHeic(new File([jpegBytes(100)], 'photo.jpg', { type: 'image/jpeg' }))).toBe(false);
  });

  it('a HEIC with an empty type is read as a HEIC (Safari decodes it), not refused', async () => {
    const bmp = await decodePhoto(new File([heicBytes()], 'IMG_0412.HEIC', { type: '' }));
    expect(bmp.width).toBe(4032);
    expect(decoded).toEqual(['image/heic']);
  });

  it('the invitation’s photos (the arch, Photo behind the words) take an empty-type HEIC: a small JPEG comes back', async () => {
    const data = await photoData(new File([heicBytes()], 'IMG_0412.HEIC', { type: '' }));
    expect(data.startsWith('data:image/jpeg')).toBe(true);
    expect(canvases[0]).toEqual({ w: 900, h: 675 });
  });

  it('a 10 MB phone JPEG for the Home banner: redrawn as a JPEG 2400 px across, the right way up (the browser’s own orientation)', async () => {
    const out = await bannerPhoto(new File([jpegBytes(10 * MB)], 'IMG_0413.JPG', { type: 'image/jpeg' }));
    expect(out.type).toBe('image/jpeg');
    expect(out.size).toBeLessThan(MB);
    expect(canvases[0]).toEqual({ w: 2400, h: 1800 });
  });

  it('the vendor logo takes an empty-type HEIC (as WebP)', async () => {
    const r = await logoImage(new File([heicBytes()], 'logo.heic', { type: '' }));
    expect(r.type).toBe('image/webp');
    expect(decoded).toEqual(['image/heic']);
  });

  it('where the browser can’t read a HEIC (Chrome or Edge on a computer), it says so in plain words; nothing is sent', async () => {
    vi.stubGlobal('createImageBitmap', async () => {
      throw new DOMException('The source image could not be decoded.', 'InvalidStateError');
    });
    const heic = new File([heicBytes()], 'IMG_0412.HEIC', { type: '' });
    await expect(photoData(heic)).rejects.toThrow(HEIC_UNREADABLE);
    await expect(bannerPhoto(heic)).rejects.toThrow(HEIC_UNREADABLE);
    await expect(logoImage(heic)).rejects.toThrow(HEIC_UNREADABLE);
    await expect(decodePhoto(new File(['hello'], 'notes.txt', { type: 'text/plain' }))).rejects.toThrow(NOT_A_PHOTO);
  });

  it('the vendor logo: a logo that can’t be added says why beside the field, with the same Dismiss as the other photo problems (Forge, 1 Jan)', async () => {
    // Chrome or Edge on a computer: no HEIC decoder.
    vi.stubGlobal('createImageBitmap', async () => {
      throw new Error('no decoder');
    });
    render(<VendorLookPanel name="Bloom Florals" saved={DEFAULT_VENDOR_LOOK} onPreview={() => {}} onSaved={() => {}} onLogo={() => {}} />);
    const input = document.getElementById('vendor-logo-file') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File([heicBytes()], 'logo.heic', { type: '' })] } });
    const problem = await screen.findByRole('alert');
    expect(problem).toHaveTextContent(HEIC_UNREADABLE);
    expect(problem).toHaveAttribute('data-photo-problem');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a problem stays beside the field until it’s dismissed', async () => {
    vi.useFakeTimers();
    const gone = vi.fn();
    render(<PhotoProblem onDismiss={gone}>{HEIC_UNREADABLE}</PhotoProblem>);
    vi.advanceTimersByTime(10_000);
    expect(screen.getByRole('alert')).toHaveTextContent('can’t open iPhone (HEIC) photos');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(gone).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
