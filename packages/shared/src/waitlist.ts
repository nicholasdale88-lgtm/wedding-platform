import { z } from 'zod';
import { WAITLIST_CATEGORIES } from './waitlistCategories';

/**
 * The sales page's vendor waitlist (send-22): vendor accounts are "Coming soon", so the vendor band's button opens a
 * small form (business name, email, what they do). It's kept (D1, vendor_waitlist) and nothing is sent to them
 * automatically. `website` is the hidden box a robot fills in (a person never sees it).
 */

export const WaitlistIn = z
  .object({
    business: z.string().trim().min(2, 'Add your business name.').max(120),
    email: z.string().trim().toLowerCase().max(200).email('That email doesn’t look right.'),
    category: z.string().refine((s) => WAITLIST_CATEGORIES.some((c) => c.key === s), 'Choose what you do.'),
    website: z.string().max(200).default(''),
  })
  .strict();
export type WaitlistIn = z.infer<typeof WaitlistIn>;
