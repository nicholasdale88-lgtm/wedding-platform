/* global URL */
// The sample invitation's first paint (/demo on a phone): a still of the closed envelope, sent in the page's own
// HTML so it shows before any script has run. It is the page's largest paint (LCP); the live invitation then
// draws over it and React replaces it. Used by functions/_middleware.ts (the live site) and by the Screens
// workflow's measurement (apps/e2e/screens/capture.mjs), so both apply exactly the same thing.
export const DEMO_POSTER_SRC = '/marketing/demo-poster-390.webp';

/** Only the plain sample (not the front page's embedded phone, a design's cover still or another design). */
export function wantsDemoPoster(url) {
  const u = new URL(url);
  return u.pathname === '/demo' && !['embed', 'cover', 'theme', 'mine'].some((k) => u.searchParams.has(k));
}

/** Into <head>: fetch the still at once (phones only), and keep it off wider screens. */
export const DEMO_POSTER_HEAD =
  `<link rel="preload" as="image" href="${DEMO_POSTER_SRC}" fetchpriority="high" media="(max-width: 599px)">` +
  '<style>@media (min-width: 600px){[data-demo-poster]{display:none}}</style>';

/** Into #root, first: the still itself, full screen, under where the live envelope will draw. */
// Below the sample bar's slot, as the live invitation is: a picture filling the whole screen would be taken for a
// background and not count as the page's paint.
export const DEMO_POSTER_ROOT = `<img data-demo-poster alt="" aria-hidden="true" src="${DEMO_POSTER_SRC}" width="390" height="788" fetchpriority="high" style="position:fixed;left:0;right:0;bottom:0;top:calc(56px + env(safe-area-inset-top));width:100%;height:calc(100% - 56px - env(safe-area-inset-top));object-fit:cover;object-position:top center;z-index:0">`;

/**
 * The front page's hero photo (send-22), its largest paint: asked for with the page itself, before the app's
 * script has run. AVIF (browsers without it skip these by type), the phone's crop under 640px. Added to / by
 * functions/_middleware.ts and by the Screens workflow's measurement (apps/e2e/screens/sales.mjs).
 */
export const SALES_HERO_PRELOAD =
  '<link rel="preload" as="image" type="image/avif" fetchpriority="high" media="(max-width: 639px)" imagesrcset="/marketing/sales-hero-phone-390.avif 390w" imagesizes="100vw">' +
  '<link rel="preload" as="image" type="image/avif" fetchpriority="high" media="(min-width: 640px)" imagesrcset="/marketing/sales-hero-640.avif 640w, /marketing/sales-hero-960.avif 960w, /marketing/sales-hero-1280.avif 1280w" imagesizes="(max-width: 1280px) 100vw, 1280px">';

/**
 * The front page's hero (send-22) as a still in the HTML, before #root: the photo and the plum veil, exactly as the
 * page draws them (no words), so the largest paint happens before any script has run on a slow phone. It sits over
 * the app's loading screen and under the page's own header and words; the page takes it away once its own hero
 * photo has loaded (the same picture, from the cache), so nothing jumps.
 */
const HERO = '/marketing/sales-hero';
export const SALES_HERO_HEAD =
  '<style>' +
  '[data-sales-poster] .ylp-v{position:absolute;top:0;right:0;bottom:0;left:0}' +
  '[data-sales-poster] .ylp-d{display:none;background:linear-gradient(90deg,#2e1d28 0%,rgba(46,29,40,.9) 30%,rgba(46,29,40,.55) 48%,rgba(46,29,40,0) 66%),linear-gradient(180deg,rgba(46,29,40,.55) 0%,rgba(46,29,40,0) 16%)}' +
  '[data-sales-poster] .ylp-m{background:linear-gradient(0deg,#2e1d28 0%,rgba(46,29,40,.94) 30%,rgba(46,29,40,.6) 46%,rgba(46,29,40,0) 64%),linear-gradient(180deg,rgba(46,29,40,.6) 0%,rgba(46,29,40,0) 14%)}' +
  '[data-sales-poster] .ylp-e{display:none;position:absolute;top:0;bottom:0;right:0;width:80px;background:linear-gradient(90deg,rgba(46,29,40,0),#2e1d28)}' +
  '@media (min-width:640px){[data-sales-poster] img{object-position:right!important}[data-sales-poster] .ylp-d{display:block}[data-sales-poster] .ylp-m{display:none}}' +
  '@media (min-width:1281px){[data-sales-poster] .ylp-e{display:block}}' +
  '</style>';
export const SALES_HERO_ROOT =
  '<div data-sales-poster aria-hidden="true" style="position:absolute;top:0;left:0;right:0;height:720px;z-index:1;overflow:hidden;background:#2e1d28;pointer-events:none">' +
  '<div style="position:absolute;top:0;bottom:0;left:0;right:0;max-width:1280px;margin:0 auto">' +
  '<picture>' +
  `<source media="(max-width: 639px)" type="image/avif" srcset="${HERO}-phone-390.avif 390w" sizes="100vw">` +
  `<source media="(max-width: 639px)" type="image/webp" srcset="${HERO}-phone-390.webp 390w" sizes="100vw">` +
  `<source type="image/avif" srcset="${HERO}-640.avif 640w, ${HERO}-960.avif 960w, ${HERO}-1280.avif 1280w" sizes="(max-width: 1280px) 100vw, 1280px">` +
  `<img alt="" src="${HERO}-1280.webp" srcset="${HERO}-640.webp 640w, ${HERO}-960.webp 960w, ${HERO}-1280.webp 1280w" sizes="(max-width: 1280px) 100vw, 1280px" width="1280" height="720" fetchpriority="high" style="position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;object-position:center">` +
  '</picture><span class="ylp-v ylp-d"></span><span class="ylp-v ylp-m"></span><span class="ylp-e"></span></div></div>';
