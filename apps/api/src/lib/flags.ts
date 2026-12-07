import { SiteSettings } from '@wp/shared';
import type { Env } from '../env';
import { readSetting } from '../routes/company';
import { superAdmins } from '../routes/auth';

/**
 * A wedding's platform flags (build-specs-07): `oneBarNav` (Jobs 48 to 50, the new couple menu) and
 * `homeBannerPhoto` (Job 51). Each is off for everyone by default (the company portal switches it on for all),
 * and on for Nick's own wedding: one whose owner signs in with the company's address (SUPER_ADMINS). The sample
 * wedding (/admin/demo) turns them on in the browser.
 */
export interface WeddingFlags {
  oneBarNav: boolean;
  homeBannerPhoto: boolean;
  /** The tender board (send-20): the company portal's switch only (off). */
  tenderBoard: boolean;
}

export async function weddingFlags(env: Env, weddingId: string): Promise<WeddingFlags> {
  const site = await readSetting(env.DB, 'site', SiteSettings);
  let pilot = false;
  if (!site.oneBarNav || !site.homeBannerPhoto) {
    const admins = [...superAdmins(env)];
    if (admins.length) {
      pilot = !!(await env.DB.prepare(
        `SELECT 1 FROM membership m JOIN user u ON u.id = m.user_id WHERE m.wedding_id = ? AND m.role = 'owner' AND LOWER(u.email) IN (${admins.map(() => '?').join(', ')}) LIMIT 1`,
      )
        .bind(weddingId, ...admins)
        .first());
    }
  }
  return { oneBarNav: site.oneBarNav || pilot, homeBannerPhoto: site.homeBannerPhoto || pilot, tenderBoard: site.tenderBoard };
}
