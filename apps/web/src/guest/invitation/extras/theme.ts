import { contrastRatio } from '@wp/shared';
import { lookOf, themeOf, type ThemeCustom } from '../../themeKit';

/**
 * The guest extras' own colours and fonts (Iris's spec, "Theme tokens"), read from the active theme and never
 * written back to it: set only on the new elements, as --ie-* variables.
 */
const HEX = /^#[0-9a-f]{6}$/i;
const hex = (s: string | undefined, fallback: string) => (s && HEX.test(s.trim()) ? s.trim() : fallback);

/** Nudge a colour toward black or white until it reads at `min` on `bg` (only on our own elements). */
function readable(ink: string, bg: string, min: number): string {
  if (contrastRatio(ink, bg) >= min) return ink;
  const n = parseInt(ink.slice(1), 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const toward = contrastRatio('#000000', bg) >= contrastRatio('#ffffff', bg) ? 0 : 255;
  for (let t = 0.1; t <= 1.0001; t += 0.1) {
    const c = `#${rgb.map((v) => Math.round(v + (toward - v) * t).toString(16).padStart(2, '0')).join('')}`;
    if (contrastRatio(c, bg) >= min) return c;
  }
  return toward ? '#ffffff' : '#000000';
}

export interface ExtrasTheme {
  bg: string;
  ink: string;
  line: string;
  label: string;
  heading: string;
  body: string;
}

const DM = "'DM Sans', system-ui, sans-serif";
const SERIF = "'Cormorant Garamond', Georgia, serif";

export function extrasTheme(theme: string | undefined, custom?: ThemeCustom): ExtrasTheme {
  const t = themeOf(theme, custom, true);
  const bg = hex(t.b1, '#fbf8f2');
  const ink = readable(hex(t.dg, '#33402f'), bg, 4.5);
  const acc = hex(t.acc, '');
  const look = lookOf(theme, custom);
  return {
    bg,
    ink,
    line: hex(t.fgo, acc || ink),
    label: acc && contrastRatio(acc, bg) >= 4.5 ? acc : ink,
    heading: look === 'modern' || look === 'coastal' ? DM : SERIF,
    body: DM,
  };
}

export const extrasVars = (x: ExtrasTheme): Record<string, string> => ({
  '--ie-bg': x.bg,
  '--ie-ink': x.ink,
  '--ie-line': x.line,
  '--ie-label': x.label,
  '--ie-heading': x.heading,
  '--ie-body': x.body,
});
