import { extrasForGuests, INVITE_EXTRAS, withoutExtras } from '@wp/shared';
import type { Env } from '../env';

/**
 * Guest extras (Iris's Jobs 54-57) are never on the owner's own invitation, whose look is locked (DESIGN_LOCK.md).
 * It's found by its wedding id first (PROTECTED_INVITE_WEDDING_IDS, a Worker variable Nick sets: it's random, made
 * when the seed first ran), and by its slug as well (PROTECTED_INVITE_SLUGS, in wrangler.toml), both
 * comma-separated and kept in server configuration, never in guest-facing text. Another couple with the same names
 * is a different wedding, so it isn't affected.
 */
const listOf = (s: string | undefined) =>
  (s ?? '')
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);

export function extrasAllowed(env: Pick<Env, 'PROTECTED_INVITE_WEDDING_IDS' | 'PROTECTED_INVITE_SLUGS'>, w: { id: string; slug: string }): boolean {
  if (listOf(env.PROTECTED_INVITE_WEDDING_IDS).includes(w.id.toLowerCase())) return false;
  return !listOf(env.PROTECTED_INVITE_SLUGS).includes(w.slug.toLowerCase());
}

/** A save that would switch an extra on (enabled: true), for the 403 on a protected invitation. */
export const turnsOnExtra = (inv: Record<string, unknown> | undefined) =>
  !!inv && INVITE_EXTRAS.some((k) => (inv[k] as { enabled?: unknown } | undefined)?.enabled === true);

/** The invitation the couple's editor gets: everything, except none of the extras on a protected one. */
export const forEditor = <T extends object>(inv: T, allowed: boolean): T => (allowed ? inv : withoutExtras(inv));

/** The invitation a guest gets: only extras that are on, and none on a protected one. */
export const forGuests = <T extends object>(inv: T, allowed: boolean): T => (allowed ? extrasForGuests(inv) : withoutExtras(inv));
