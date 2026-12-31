/**
 * Photos as phones make them, at every upload point (QA on a8e7ce3c, 31 Dec). An iPhone photo is a HEIC: its type
 * is image/heic, image/heif, or (copied to a computer, or from some pickers) empty, with only its name or its first
 * bytes to say what it is. It's read by the browser itself, the right way up (createImageBitmap keeps the photo's
 * own orientation), and redrawn as JPEG or WebP: Safari (iPhone, iPad, Mac) reads HEIC; Chrome and Edge
 * on a computer don't, and no HEIC decoder is bundled (the HEVC codec it needs is licensed and its libraries are
 * LGPL), so then it says so in plain words. An iPhone's own picker hands over a JPEG anyway.
 * A problem with a photo shows next to its field until it's dismissed, never as a short toast.
 */
import type { ReactNode } from 'react';

/** For a file picker: every image the phone or computer offers, HEIC and HEIF by name too. */
export const PHOTO_ACCEPT = 'image/*,.heic,.heif';
/** For a picker that also takes these exact types (a logo), HEIC and HEIF added. */
export const withHeic = (accept: string) => `${accept},image/heic,image/heif,.heic,.heif`;

const HEIC_NAME = /\.(heic|heif|hif)$/i;
const HEIC_BRANDS = /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/;

/** A file's first bytes (FileReader: every browser, and the tests' jsdom). */
const firstBytes = (file: Blob, n: number) =>
  new Promise<Uint8Array>((ok) => {
    const r = new FileReader();
    r.onload = () => ok(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => ok(new Uint8Array());
    r.readAsArrayBuffer(file.slice(0, n));
  });

/** A HEIC or HEIF: by its type, its name, or its first bytes ("ftyp" and a HEIF brand). */
export async function isHeic(file: Blob & { name?: string }): Promise<boolean> {
  if (/^image\/hei[cf]/i.test(file.type)) return true;
  if (file.name && HEIC_NAME.test(file.name)) return true;
  if (file.type && file.type !== 'application/octet-stream') return false;
  const head = await firstBytes(file, 12);
  return String.fromCharCode(...head.slice(4, 8)) === 'ftyp' && HEIC_BRANDS.test(String.fromCharCode(...head.slice(8, 12)));
}

/** A photo at all: an image type, or a HEIC by name or bytes (an empty type from an iPhone). */
export async function isPhoto(file: Blob & { name?: string }): Promise<boolean> {
  return file.type.startsWith('image/') || (await isHeic(file));
}

export const HEIC_UNREADABLE =
  'This browser can’t open iPhone (HEIC) photos. Choose it again from your iPhone or iPad (it’s turned into a JPEG), use Safari, or save it as a JPEG first.';
export const NOT_A_PHOTO = 'That file isn’t a photo. Choose a JPEG, PNG or HEIC.';
export const UNREADABLE = 'That photo couldn’t be opened. Try a JPEG or PNG.';

/** The photo, read by the browser the right way up; or an Error in plain words. */
export async function decodePhoto(file: Blob & { name?: string }): Promise<ImageBitmap> {
  const heic = await isHeic(file);
  if (!heic && !file.type.startsWith('image/')) throw new Error(NOT_A_PHOTO);
  // An empty type: the browser's decoder is told what it is.
  const blob = heic && !/^image\/hei[cf]/i.test(file.type) ? new Blob([file], { type: 'image/heic' }) : file;
  try {
    return await createImageBitmap(blob); // the photo's own orientation is the default
  } catch {
    throw new Error(heic ? HEIC_UNREADABLE : UNREADABLE);
  }
}

/** Redrawn at most `edge` px on its longest side, as `type` at `quality`. */
export async function redraw(bmp: ImageBitmap, edge: number, type: 'image/jpeg' | 'image/webp' | 'image/png', quality = 0.86): Promise<Blob | null> {
  const k = Math.min(1, edge / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d')?.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise<Blob | null>((ok) => c.toBlob(ok, type, quality));
}

/** A problem with a photo, beside its field, until it's dismissed. */
export function PhotoProblem({ children, onDismiss, tone = 'problem' }: { children: ReactNode; onDismiss: () => void; tone?: 'problem' | 'note' }) {
  return (
    <div role={tone === 'problem' ? 'alert' : 'status'} data-photo-problem className={`flex items-start gap-2 py-2 pl-3 pr-1 rounded-[10px] border text-[14px] leading-[1.45] ${tone === 'problem' ? 'border-[#e3c2b4] bg-[#fbefe9] text-[#7a3a24]' : 'border-[#d8cfb6] bg-[#f7f2e6] text-[#4a4a3a]'}`}>
      <span className="flex-1 pt-[3px]">{children}</span>
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="flex-none w-11 h-11 -my-1 inline-flex items-center justify-center rounded-full border-0 bg-transparent cursor-pointer text-[18px] text-inherit">
        ×
      </button>
    </div>
  );
}
