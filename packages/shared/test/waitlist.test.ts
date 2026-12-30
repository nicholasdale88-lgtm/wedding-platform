import { describe, expect, it } from 'vitest';
import { VENDOR_SEARCH } from '../src/planner';
import { WaitlistIn } from '../src/waitlist';
import { WAITLIST_CATEGORIES } from '../src/waitlistCategories';

describe('the vendor waitlist (send-22)', () => {
  it('offers the directory’s categories, in its order, and “Something else”', () => {
    expect(WAITLIST_CATEGORIES.map((c) => c.key)).toEqual([...Object.keys(VENDOR_SEARCH), 'other']);
    for (const c of WAITLIST_CATEGORIES.slice(0, -1)) expect(c.label).toBe(VENDOR_SEARCH[c.key]!.label);
  });
  it('needs a business name, a real email and a category; tidies the email', () => {
    expect(WaitlistIn.parse({ business: ' Wildflower Studio ', email: ' Hi@Wildflower.Example ', category: 'florist' })).toEqual({ business: 'Wildflower Studio', email: 'hi@wildflower.example', category: 'florist', website: '' });
    expect(WaitlistIn.safeParse({ business: 'W', email: 'a@b.co', category: 'florist' }).success).toBe(false);
    expect(WaitlistIn.safeParse({ business: 'Wild', email: 'nope', category: 'florist' }).success).toBe(false);
    expect(WaitlistIn.safeParse({ business: 'Wild', email: 'a@b.co', category: 'astronaut' }).success).toBe(false);
    expect(WaitlistIn.safeParse({ business: 'Wild', email: 'a@b.co', category: 'florist', phone: '0400' }).success).toBe(false);
  });
});
