/**
 * The partners page's one preview frame (send-17, Job 22): every product shot in the same style, the same corner
 * radius, the same soft shadow, on the same ivory mat. A phone screen sits in a phone's chrome; the computer's
 * Enquiries columns sit in a matching window's chrome (not a second visual language). Images are WebP with their
 * width and height, lazy unless `priority` (the hero), and alt text that names the feature.
 */
const MAT = '#f6f0e2';
const SHADOW = '0 18px 40px rgba(51,64,47,.12)';

export function AppPreview({ kind, src, width, height, alt, priority = false }: { kind: 'phone' | 'desktop'; src: string; width: number; height: number; alt: string; priority?: boolean }) {
  const img = (
    <img
      src={src}
      width={width}
      height={height}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      {...(priority ? ({ fetchpriority: 'high' } as Record<string, string>) : {})}
      className="block w-full h-auto"
    />
  );
  return (
    <figure data-app-preview={kind} className="m-0 p-4 sm:p-6 rounded-[28px] flex justify-center" style={{ background: MAT, boxShadow: SHADOW }}>
      {kind === 'phone' ? (
        <div className="w-[min(260px,68vw)] md:w-[280px] p-[9px] rounded-[38px] bg-[#1c1719]">
          <div className="relative rounded-[30px] overflow-hidden bg-white">
            <span aria-hidden className="absolute top-[8px] left-1/2 -translate-x-1/2 w-[72px] h-[20px] rounded-full bg-[#1c1719] z-[1]" />
            {img}
          </div>
        </div>
      ) : (
        <div className="w-full max-w-[720px] rounded-[14px] overflow-hidden border border-[#e2d7bc] bg-white">
          <div aria-hidden className="flex items-center gap-[6px] h-[28px] px-3 bg-[#fbf8f0] border-b border-[#e2d7bc]">
            <span className="w-[10px] h-[10px] rounded-full bg-[#e2d7bc]" />
            <span className="w-[10px] h-[10px] rounded-full bg-[#e2d7bc]" />
            <span className="w-[10px] h-[10px] rounded-full bg-[#e2d7bc]" />
          </div>
          {img}
        </div>
      )}
    </figure>
  );
}
