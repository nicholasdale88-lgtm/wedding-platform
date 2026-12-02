/**
 * Each design's cover still: its closed envelope, photographed from the real sample invitation (Harriet & Theo,
 * their H&T seal) by apps/e2e/covers/capture.mjs, at /covers/<slug>.jpg (each under 30 KB).
 */
export const coverSlug = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
/**
 * Designs whose new portrait cover (the artwork brief's, apps/web/public/themes/covers/<slug>.webp, 780x1040) has
 * landed: the painted scenes (tools/themes/paint_themes.py). The painting carries no type: the tile sets the sample
 * couple's names over it, in `ink` (light paintings) or cream (dark ones). Every other design keeps its still in /covers.
 */
export const NEW_COVERS: ReadonlyMap<string, { ink: string }> = new Map([
  ['hunter-valley-vineyard-sunset', { ink: '#fbf6ea' }],
  ['botanical-ivory-arch', { ink: '#3e4a3a' }],
  ['coastal-garden', { ink: '#24474f' }],
  ['native-florals', { ink: '#3a4634' }],
  ['outback-red-earth', { ink: '#fbf6ea' }],
]);
/** Bumped whenever the painted covers are repainted (they are cached for a year). */
const COVER_V = '2';
export const paintedCover = (name: string) => NEW_COVERS.get(coverSlug(name));
export const coverOf = (name: string) => {
  const slug = coverSlug(name);
  return NEW_COVERS.has(slug) ? `/themes/covers/${slug}.webp?v=${COVER_V}` : `/covers/${slug}.jpg`;
};
