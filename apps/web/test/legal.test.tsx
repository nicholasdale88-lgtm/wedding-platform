import { render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import business from '../../../seed/business.json';
import { ContactPage, PrivacyPage, TermsPage } from '../src/sales/Legal';
import { StartPage } from '../src/sales/StartPage';

const show = (el: ReactElement) => render(<MemoryRouter>{el}</MemoryRouter>);

/** send-22: the Australian Privacy Policy, the Terms' access period and NSW law, and signing up on its own page. */
describe('the Privacy Policy', () => {
  it('names who runs it (from seed/business.json, kept out of the app’s code), with the trading-name note while it’s pending', () => {
    const { container } = show(<PrivacyPage />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Privacy Policy');
    const text = container.textContent ?? '';
    expect(text).toContain(`${business.owner}, a sole trader trading as The Yes List`);
    expect(business.businessNameRegistered).toBe(false);
    expect(text).toMatch(/registration of “The Yes List” as a business name with ASIC is pending/);
  });

  it('keeps the placeholders flagged and never links the planned email (its domain isn’t live)', () => {
    const { container } = show(<PrivacyPage />);
    const marks = [...container.querySelectorAll('mark[data-placeholder]')].map((m) => m.textContent?.trim());
    expect(marks).toContain('[AU_POSTAL_ADDRESS]');
    expect(marks).toContain('[PRIVACY_CONTACT_EMAIL]');
    expect(container.querySelector('a[href^="mailto:"]')).toBeNull();
    expect(container.textContent).not.toContain('hello@theyeslist.com.au');
    expect(screen.getByRole('note')).toHaveTextContent('Draft: to be reviewed before launch.');
  });

  it('covers the laws, everyone it’s about, sensitive information, software decisions, overseas providers, cookies, retention, rights and complaints', () => {
    const { container } = show(<PrivacyPage />);
    const text = container.textContent ?? '';
    for (const law of ['Privacy Act 1988 (Cth)', 'Australian Privacy Principles', 'Health Records and Information Privacy Act 2002 (NSW)', 'Spam Act 2003 (Cth)', 'Australian Consumer Law']) expect(text).toContain(law);
    for (const who of ['Couples', 'Wedding guests', 'Vendors', 'Everyone who visits']) expect(screen.getByRole('heading', { name: new RegExp(who) })).toBeInTheDocument();
    expect(text).toMatch(/dietary needs and allergies can be health information/i);
    expect(screen.getByRole('heading', { name: /Decisions made by software/ })).toBeInTheDocument();
    expect(text).toMatch(/Cloudflare, Inc\. \(United States\)/);
    expect(text).toMatch(/Stripe/);
    expect(text).toMatch(/SMS providers/);
    expect(text).toMatch(/We don’t use advertising or tracking cookies/);
    expect(text).toMatch(/until 12 months after the wedding/);
    expect(text).toMatch(/Payment and tax records: 5 years/);
    expect(text).toMatch(/reply STOP/);
    expect(text).toMatch(/within 5 working days/);
    expect(text).toMatch(/Joining the vendor waitlist sends you nothing automatically/);
    expect(text).toMatch(/reply within 30 days/);
    expect(text).toMatch(/oaic\.gov\.au, phone 1300 363 992/);
    expect(text).toMatch(/ipc\.nsw\.gov\.au/);
    expect(text).toMatch(/We don’t sell personal information/);
  });

  it('says what the front page’s summary says: private vows, never sold or shared for marketing, kept until 12 months after, then 90 days', () => {
    const { container } = show(<PrivacyPage />);
    const text = container.textContent ?? '';
    expect(text).toContain('Vows a partner marks private are seen only by the partner who wrote them');
    expect(text).toContain('we don’t share it for anyone’s marketing or advertising');
    expect(text).toContain('in Cloudflare’s data centres in Australia and overseas, including the United States');
    expect(text).toContain('lasts until 12 months after the wedding. After that we delete or de-identify it within 90 days');
  });
});

describe('no ABN anywhere on the site (Nick, 7 Dec 2026: keep it off until he says otherwise)', () => {
  // An ABN: 11 digits, often written 2-3-3-3.
  const ABN = /\b\d{2}\s?\d{3}\s?\d{3}\s?\d{3}\b/;
  it('the business details bundled into the website hold no ABN', () => {
    expect(Object.keys(business)).not.toContain('abn');
    expect(JSON.stringify(business)).not.toMatch(ABN);
  });
  it('the Privacy Policy, the Terms, the Contact page and their footer show no ABN', () => {
    for (const page of [<PrivacyPage key="p" />, <TermsPage key="t" />, <ContactPage key="c" />]) {
      const { container, unmount } = show(page);
      const text = container.textContent ?? '';
      expect(text).not.toMatch(ABN);
      expect(text).not.toMatch(/\bABN \d/);
      unmount();
    }
  });
});

describe('the Terms', () => {
  it('give access for 12 months after the wedding, explain discount and partner codes, and are under NSW law', () => {
    const { container } = show(<TermsPage />);
    const text = container.textContent ?? '';
    expect(text).toContain('Access for 12 months after your wedding');
    expect(text).toMatch(/partner code \(10% off the plan, for that vendor’s couples\)/);
    expect(text).toMatch(/Vendors never pay for a partner code/);
    expect(text).toMatch(/governed by the law of New South Wales, Australia/);
    expect(text).not.toMatch(/\[your state or territory\]|\[business name/);
    expect(screen.getAllByRole('link', { name: 'Privacy Policy' })[0]).toHaveAttribute('href', '/privacy');
  });
});

describe('/start', () => {
  it('is the sign-up form on its own page, with the privacy clause beside the button', () => {
    show(<StartPage />);
    expect(screen.getByRole('heading', { name: 'Start your wedding' })).toBeInTheDocument();
    const form = screen.getByRole('button', { name: 'Create our wedding' }).closest('form')!;
    expect(within(form).getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
    expect(within(form).getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
    expect(form.textContent).toMatch(/never sold, never used for advertising/);
    // The planning tips stay off unless they tick the box (Spam Act consent).
    expect(within(form).getByRole('checkbox')).not.toBeChecked();
  });
});
