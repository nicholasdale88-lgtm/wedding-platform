import '@fontsource/cormorant-garamond/400.css';
import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { gstWords, PLAN_INFO, TEXT_CREDIT_ALL_IN } from '@wp/shared';
import business from '../../../../seed/business.json';
import { useSite } from '../lib/site';
import { Wordmark } from './Art';
import { BRAND } from './brand';

/** The one plan and its price, from the shared config: "The Yes List, $87". */
const PLANS = `${PLAN_INFO.complete.name}, ${PLAN_INFO.complete.price}`;

/**
 * /privacy, /terms and /contact. DRAFT: plain-English pages, not legal advice; the owner should have them
 * reviewed before launch. Who runs the business comes from seed/business.json (kept out of the app's code);
 * anything still in [BRACKETS] there is a placeholder, shown highlighted on the page until it's filled in.
 * The Privacy Policy (send-22) was written against the Privacy Act 1988 (Cth) and the APPs (including the
 * automated-decision transparency in APP 1.7 to 1.9, from 10 December 2026), the Health Records and Information
 * Privacy Act 2002 (NSW), the Spam Act 2003 (Cth) and the Australian Consumer Law. See docs/PRIVACY_NOTES.md.
 */

/** When these pages last changed. Update it with any change. */
const UPDATED = '30 December 2026';
/**
 * Who runs it, as it reads on the pages: "<owner>, a sole trader trading as The Yes List". No ABN on the site (Nick,
 * 7 Dec 2026: keep it off until he says otherwise); seed/business.json, bundled into the website, doesn't hold one.
 */
const BUSINESS = `${business.owner}, a ${business.structure} trading as ${business.tradingName}`;
const placeholder = (s: string) => /^\[.*\]$/.test(s);

const INK = '#33402f';
const SOFT = '#5b6a52';
const serif = "'Cormorant Garamond', Georgia, serif";
const sans = "'DM Sans Variable', 'DM Sans', system-ui, sans-serif";

function Shell({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} · ${BRAND}`;
    window.scrollTo(0, 0);
  }, [title]);
  return (
    <div className="min-h-screen bg-[#f6f0e2] flex flex-col" style={{ color: INK, fontFamily: sans }}>
      <header className="max-w-[1100px] w-full mx-auto px-4 py-4 flex justify-between items-center gap-3">
        <Link to="/" aria-label={`${BRAND} home`} className="no-underline inline-flex items-center min-h-[44px]">
          <Wordmark size={22} />
        </Link>
        <Link to="/admin" className="no-underline text-[15px] inline-flex items-center min-h-[44px]" style={{ color: INK }}>
          Sign in
        </Link>
      </header>
      <main className="flex-1 max-w-[760px] w-full mx-auto px-4 pt-6 pb-16 flex flex-col gap-5 text-[16px] leading-[1.65]">
        <p role="note" className="m-0 py-2 px-3 rounded-[10px] text-[14px] bg-[#fbeedd] border border-[#e8cfa4] text-[#7a4a37]">
          <strong className="font-semibold">Draft: to be reviewed before launch.</strong> This page is a plain-English starting point and hasn’t been checked by a lawyer yet. Anything
          highlighted is still to be filled in.
        </p>
        <h1 className="m-0 text-[clamp(36px,6vw,48px)] font-normal leading-[1.1]" style={{ fontFamily: serif }}>
          {title}
        </h1>
        {children}
      </main>
      <LegalFooter />
    </div>
  );
}

/** The footer shared by the legal pages (the front page has its own, with the same links). */
function LegalFooter() {
  const site = useSite();
  return (
    <footer className="border-t border-[#e2d7bc] py-6 px-4 flex flex-wrap justify-center gap-x-6 gap-y-0 items-center text-[13px]" style={{ color: SOFT }}>
      <span>
        © {new Date().getFullYear()} {BRAND}. All rights reserved. Australian owned and operated.
      </span>
      <Link to="/" className="inline-flex items-center justify-center min-h-[44px] min-w-[44px]" style={{ color: SOFT }}>
        Home
      </Link>
      <Link to="/demo" className="inline-flex items-center justify-center min-h-[44px] min-w-[44px]" style={{ color: SOFT }}>
        See the sample wedding
      </Link>
      <Link to="/privacy" className="inline-flex items-center justify-center min-h-[44px] min-w-[44px]" style={{ color: SOFT }}>
        Privacy Policy
      </Link>
      <Link to="/terms" className="inline-flex items-center justify-center min-h-[44px] min-w-[44px]" style={{ color: SOFT }}>
        Terms
      </Link>
      <Link to="/contact" className="inline-flex items-center justify-center min-h-[44px] min-w-[44px]" style={{ color: SOFT }}>
        Contact
      </Link>
      {site?.partnersPage && (
        <Link to="/for-vendors" className="inline-flex items-center justify-center min-h-[44px] min-w-[44px]" style={{ color: SOFT }}>
          For venues &amp; vendors
        </Link>
      )}
    </footer>
  );
}

const H2 = ({ children, id }: { children: ReactNode; id?: string }) => (
  <h2 id={id} className="m-0 mt-3 text-[26px] font-normal" style={{ fontFamily: serif }}>
    {children}
  </h2>
);
const H3 = ({ children }: { children: ReactNode }) => <h3 className="m-0 mt-1 text-[17px] font-semibold">{children}</h3>;
const P = ({ children }: { children: ReactNode }) => <p className="m-0">{children}</p>;
const List = ({ items }: { items: ReactNode[] }) => (
  <ul className="m-0 pl-5 flex flex-col gap-1">
    {items.map((x, i) => (
      <li key={i}>{x}</li>
    ))}
  </ul>
);
/** A value from seed/business.json, highlighted while it's still a placeholder. */
const Fill = ({ value, note }: { value: string; note: string }) =>
  placeholder(value) ? (
    <mark data-placeholder className="px-1 rounded bg-[#fbeedd]" title={`To be filled in: ${note}`}>
      {value}
    </mark>
  ) : (
    <>{value}</>
  );
/** The contact email (not a link while it's a placeholder: the planned address isn't live yet). */
const Email = () => <Fill value={business.privacyEmail} note={`the contact email (planned: ${business.privacyEmailPlanned}, not live yet)`} />;
const Address = () => <Fill value={business.postalAddress} note="an Australian postal address" />;
const Updated = () => (
  <p className="m-0 text-[14px]" style={{ color: SOFT }}>
    Last updated {UPDATED}.
  </p>
);
/** Who runs it, with the trading-name note while the business name isn't registered yet. */
const WhoRunsIt = () => (
  <>
    {BUSINESS}
    {!business.businessNameRegistered && (
      <mark data-placeholder className="px-1 rounded bg-[#fbeedd]" title="To be updated once the business name is registered with ASIC">
        {' '}
        (registration of “{business.tradingName}” as a business name with ASIC is pending)
      </mark>
    )}
  </>
);

export function PrivacyPage() {
  return (
    <Shell title="Privacy Policy">
      <Updated />
      <P>
        {BRAND} helps couples invite their guests, collect replies (RSVPs) and plan their wedding, and helps wedding vendors meet couples. This policy explains what
        personal information we collect, why, who else handles it, how long we keep it, and how you can see, correct or remove it. It covers couples, the people
        couples share their wedding with, wedding guests, the wedding party and helpers, vendors, and anyone visiting the site.
      </P>

      <H2>1. Who we are</H2>
      <P>
        {BRAND} is run by <WhoRunsIt />. In this policy “we”, “us” and “our” mean that business. You can reach us about privacy at <Email /> or by post at <Address />.
      </P>

      <H2>2. The laws we follow</H2>
      <List
        items={[
          'The Privacy Act 1988 (Cth) and its Australian Privacy Principles (APPs). We follow the APPs for everyone whose information we handle, whether or not a small-business exemption could apply to us.',
          'The Health Records and Information Privacy Act 2002 (NSW) and its Health Privacy Principles, for health information such as dietary needs and allergies.',
          'The Spam Act 2003 (Cth), for marketing emails and texts.',
          'The Australian Consumer Law, so that nothing we tell you about privacy is misleading.',
        ]}
      />

      <H2>3. What we collect</H2>
      <H3>Couples (and the people they share their wedding with)</H3>
      <List
        items={[
          'Your names, email address and a passcode (stored scrambled, never in plain text).',
          'Your wedding: the date, events, venues, wording, design, guest numbers, seating, budget, checklist, suppliers, notes and files you add.',
          'People you invite to help (a partner, planner or family member): their name, email and what they can see or change.',
          'Payments: what you bought, when and how much. Our card payment provider handles your card; we never see or keep your full card number.',
          'Whether you asked for the odd planning tip by email (it’s off unless you tick the box).',
        ]}
      />
      <H3>Wedding guests</H3>
      <List
        items={[
          'What the couple adds about you: your name and the names of people on your invitation (including children), your mobile number, email and postal address if they have them, and which side or circle you belong to.',
          'What you tell us on your invitation or by replying to a text or email: whether you’re coming, to which events, how many of you, meal choices, dietary needs and allergies, song requests, messages and notes to the couple, message-board posts, shuttle seats, and photos you upload.',
          'If you’re in the wedding party or helping on the day: your role, your tasks, and an email and password if the couple invites you to sign in.',
        ]}
      />
      <H3>Vendors</H3>
      <List
        items={[
          'Your business name, contact name, email, phone, website and social links, an ABN if you give one (never shown publicly), your listing, photos, prices, regions and categories.',
          'Enquiries and quote requests between you and couples, your quotes, and messages in the app.',
          'Whether couples used your partner code (a count, so you can see it worked).',
          'The vendor waitlist on our front page: your business name, email and what you do.',
        ]}
      />
      <H3>Everyone who visits</H3>
      <List
        items={[
          'A sign-in cookie while you’re signed in (see section 9).',
          'Your network (IP) address and browser type, used briefly to keep the site secure and stop floods of requests.',
          'Daily visit counts by kind of page. We count visitors with a code that changes every day, so nobody can be followed from one day to the next, and we don’t use cookies or third-party analytics for this.',
          'Error reports when something goes wrong in your browser or on our servers, kept for 90 days to fix problems.',
        ]}
      />

      <H2>4. Sensitive information: dietary needs, allergies and photos</H2>
      <P>
        Dietary needs and allergies can be health information, which the law treats as sensitive. We collect them only with consent: a guest enters their own, or the
        couple enters them with the guest’s agreement. We use them only so the couple, and their caterer if the couple chooses to share them, can feed each guest
        safely. We never use them for marketing or anything else. Photos and messages can also reveal sensitive things; guests choose what to upload or post, and
        the couple decides who can see them.
      </P>

      <H2>5. How we collect it</H2>
      <List
        items={[
          'From you, when you sign up, fill in a form, reply to your invitation or use the app.',
          'From the couple, about their guests, their wedding party and the people they share their wedding with. Couples should only add people they’re inviting or working with.',
          'From vendors, about their business, and from couples sending a vendor a quote request.',
          'Automatically, as described under “Everyone who visits” above.',
        ]}
      />
      <P>
        If a couple added you as a guest, they gave us your details. You can ask them, or us, to correct or remove them. You don’t have to give us your name to look at
        our website; you can use a nickname with a couple if they agree, though they may not recognise your reply.
      </P>

      <H2>6. Why we use it</H2>
      <List
        items={[
          'To run the service: each guest’s private invitation, their reply, the couple’s guest list, dietary list, seating and plans.',
          'To send invitations, reminders, the night-before guide and thank-yous for the couple, by text or email, in the couple’s name.',
          'To pass quote requests and messages between couples and the vendors they choose.',
          'To take payments, send receipts and check discount codes.',
          'To help when you contact us, and to keep the service secure and working.',
          'To improve the service, using counts and summaries, not individual guests’ details.',
          'To send planning tips by email, only if you asked for them.',
          'To meet our legal obligations, such as keeping tax records.',
        ]}
      />
      <P>We don’t sell personal information, and we don’t share it for anyone’s marketing or advertising, ours included; we don’t use guests’ details for advertising.</P>

      <H2>7. Texts and emails</H2>
      <List
        items={[
          'Invitations, reminders and guides are sent for the couple. A guest can reply STOP to any text to stop texts from that wedding.',
          'Planning tips go only to people who ticked the box. Every one says who it’s from, has an unsubscribe link, and we act on an unsubscribe within 5 working days.',
          'Joining the vendor waitlist sends you nothing automatically. When vendor accounts open we may email you once to tell you, with a way to opt out.',
          'Emails about your account, payments and security are sent whenever needed, as part of the service.',
        ]}
      />

      <H2>8. Decisions made by software</H2>
      <P>Some steps are done by our software rather than a person. None of them decide anything about you that you can’t change:</P>
      <List
        items={[
          'When a guest replies to a text or email with a clear yes or no, the app records it as their RSVP and tells the couple. A reply it can’t be sure of is left for the couple. A guest can change their reply on their invitation at any time.',
          'When someone types a discount code (including a vendor’s partner code), the app checks whether it applies and works out the price before anything is paid.',
          'If a couple asks, the app suggests seats for guests using the rules the couple sets. The couple decides the final plan.',
          'The planning assistant, if a couple uses it, answers the couple’s own questions with an AI model run by our hosting provider. It isn’t used to make decisions about guests or anyone else.',
        ]}
      />

      <H2>9. Cookies and storage in your browser</H2>
      <P>
        We use one cookie to keep you signed in (and one for wedding party sign-ins). Your browser also keeps a few small notes for the site, such as a vendor’s
        referral or partner code from the link you followed, or that you’ve looked at the sample wedding. We don’t use advertising or tracking cookies. Our hosting
        provider may set a cookie to protect the site from bots.
      </P>

      <H2>10. Who we share it with</H2>
      <List
        items={[
          'The couple sees their guests’ replies and details. People the couple shares the wedding with see what their role allows.',
          'Vows a partner marks private are seen only by the partner who wrote them: not the other partner, a helper or the celebrant.',
          'Vendors see only what a couple chooses to send them, such as a quote request (names, date, guest numbers, venue and a message), or the seating and dietary list for a caterer.',
          'Other guests see what the couple makes visible, such as message-board posts and shared photos.',
          'The service providers below, only to do their job for us.',
          'Professional advisers, and government or law enforcement when the law requires it.',
        ]}
      />

      <H2>11. Our service providers, and information sent overseas</H2>
      <List
        items={[
          'Cloudflare, Inc. (United States): hosting, the database, file storage, security and the planning assistant’s AI. Information may be stored or processed in Cloudflare’s data centres in Australia and overseas, including the United States.',
          'Stripe (Australia and the United States): card payments.',
          'An email delivery provider (Resend in the United States, or Amazon Web Services): sign-in links, receipts, invitations and replies.',
          'Australian SMS providers (Mobile Message or Texto): sending and receiving texts. They see the mobile number and the text.',
          'Google Drive, Google Photos or Dropbox (United States), only if a couple connects their own account: guests’ photos, documents and backups are then saved into the couple’s account, under that provider’s terms.',
        ]}
      />
      <P>
        We choose providers with strong privacy and security commitments, give them only what they need, and remain responsible under the APPs for how they handle
        your information. Weather for the night-before guide comes from MET Norway; we send it only the venue’s location, never anyone’s details. We advertise on
        Facebook and Instagram, but we don’t share your details with them or put their tracking code on our site.
      </P>

      <H2>12. Keeping it safe</H2>
      <P>
        Connections to the site are encrypted. Passcodes and passwords are stored scrambled. Each wedding is kept separate: only the couple and the people they invite
        can see its guest list, and each guest opens their own invitation by a private link. Access is limited by role. If there were ever a data breach likely to
        cause serious harm, we would tell the people affected and the Office of the Australian Information Commissioner (OAIC).
      </P>

      <H2>13. How long we keep it</H2>
      <List
        items={[
          'A wedding: while the couple has access, which lasts until 12 months after the wedding. After that we delete or de-identify it within 90 days, unless the couple asks us to delete it sooner.',
          'If a couple asks us to delete their wedding, we remove it within 90 days, backups included.',
          'Payment and tax records: 5 years, as Australian tax law requires.',
          'A vendor listing: while it’s listed, or until you ask us to remove it.',
          'The vendor waitlist: until we’ve told you vendor accounts are open, or you ask us to remove you, and no longer than 2 years.',
          'Security records and error reports: up to 90 days. The list of people who unsubscribed: kept, so we don’t email them again.',
        ]}
      />

      <H2>14. Seeing, correcting or removing your information</H2>
      <P>
        You can ask to see the information we hold about you, have it corrected, or have it removed. It’s free. Email <Email /> and we’ll reply within 30 days. We may need
        to check who you are first. If we can’t do what you ask (for example, a tax record we must keep), we’ll tell you why. Guests can also ask the couple, who can
        change or remove their details in the app.
      </P>

      <H2>15. Questions and complaints</H2>
      <P>
        Contact us first at <Email /> or by post at <Address />. We’ll acknowledge your complaint within 7 days and give you an answer within 30 days. If you’re not
        happy with our answer:
      </P>
      <List
        items={[
          'the Office of the Australian Information Commissioner (OAIC): oaic.gov.au, phone 1300 363 992;',
          'for health information (such as allergies), the NSW Information and Privacy Commission: ipc.nsw.gov.au, phone 1800 472 679;',
          'for unwanted marketing emails or texts, the Australian Communications and Media Authority: acma.gov.au.',
        ]}
      />

      <H2>16. Changes to this policy</H2>
      <P>We’ll update this page when things change, with the date at the top. If a change matters to you, we’ll email you before it takes effect.</P>
    </Shell>
  );
}

export function TermsPage() {
  // Prices name GST only once the business is registered for it (company portal → Money).
  const gst = !!useSite()?.gst;
  return (
    <Shell title="Terms">
      <Updated />
      <P>
        These terms are between you and <WhoRunsIt />, which runs {BRAND}. By making an account you agree to them. We’ve kept them short and plain.
      </P>

      <H2>The service</H2>
      <P>
        {BRAND} helps you invite guests, collect replies and plan your wedding. We work hard to keep it running, but like any website it may sometimes be unavailable
        for a short time, for example during an update.
      </P>

      <H2>Paying</H2>
      <List
        items={[
          `The plan (${PLANS}) is a one-off payment per wedding, in Australian dollars, ${gstWords(gst)}. You can set everything up before you pay, and pay once when you’re ready to send your invitations. There is no free plan, no subscription and nothing renews.`,
          `Text messages (SMS) are not included in any plan. If you choose to send texts, you buy text credits separately. The price is ${TEXT_CREDIT_ALL_IN}c a credit, all-in (${gstWords(gst)}), with no other fees (no card surcharge). The total you will pay is shown before you pay. Each text of up to 160 characters uses one credit; a longer one uses more. Credits don’t expire, and when they run out nothing more is texted until you buy more. Sending from your own phone or by email is free.`,
          'Access for 12 months after your wedding: you can use everything until 12 months after your wedding date, so there’s time for thank-yous, photos and memories. Download anything you want to keep before then.',
          'Discount codes, including a vendor’s partner code (10% off the plan, for that vendor’s couples), are checked when you pay. One code per payment. A code that isn’t valid, has finished or isn’t for that purchase is refused, and the full price applies. Vendors never pay for a partner code.',
          'Prices can change for new purchases, but never for a plan you’ve already paid for.',
        ]}
      />

      <H2>Refunds</H2>
      <P>
        If something isn’t right, tell us and we’ll try to fix it. If you change your mind before sending any invitations, ask within 14 days of paying for a full refund.
        Texts already sent can’t be refunded. Nothing here limits your rights under the Australian Consumer Law, including a refund or remedy if the service has a major
        problem.
      </P>

      <H2>Your guest list and your content</H2>
      <List
        items={[
          'What you put in (names, numbers, photos, wording) stays yours. You give us permission to store and use it only to run the service for you.',
          'Only add people you’re inviting, and only text people who would expect to hear from you about your wedding.',
          'Keep your passcode to yourselves, and only invite helpers you trust with your guest list.',
          'Only upload photos, videos, music and wording you made yourselves or have permission to use. You’re responsible for what you add, and we may take down anything that seems to break someone else’s copyright or trade mark.',
        ]}
      />

      <H2>Copyright complaints</H2>
      <P>
        If you think something on {BRAND} uses your work without permission, email <Email /> with a link to it and what it copies. We’ll look at it quickly and take it
        down if it shouldn’t be there.
      </P>

      <H2>Fair use</H2>
      <P>
        Please don’t use {BRAND} to send spam or anything unlawful or abusive, or try to get into other people’s weddings. We may close an account that does, and if it
        isn’t serious we’ll talk to you first.
      </P>

      <H2>Our work</H2>
      <P>
        {BRAND}’s name, logo, designs, invitation templates, wording, help guides, videos and software are ours and protected by Australian law, including the Copyright Act 1968 (Cth) and the Trade Marks Act 1995 (Cth), and by copyright law in other countries. You
        may use them for your own events through the service. Please don’t copy, resell, scrape, frame or reverse-engineer them, or use them to build a competing
        product. What you make with them (your words, photos and guest list) stays yours. Copying our designs, templates, wording or software, in whole or in part, breaches these terms and copyright law, and we will enforce our rights, including asking for the copy to be taken down and seeking damages. You may not collect, scrape or copy any part of the site (including with bots or AI tools), or use it to train, prompt or build an AI system, model or product.
      </P>

      <H2>Your own storage</H2>
      <P>
        If you connect Google Drive or Dropbox, files are saved into your account there. That provider’s terms apply to those files, and keeping enough
        space is up to you.
      </P>

      <H2>Credits</H2>
      <P>
        Weather forecasts: data from MET Norway (the Norwegian Meteorological Institute), used under CC BY 4.0. Vendor and place data © OpenStreetMap contributors, available under the Open Database Licence. Fonts are open-licence
        fonts used under the SIL Open Font License. Other product names mentioned (such as Google Drive, Dropbox, YouTube and WhatsApp) belong to their owners and
        are used only to say what {BRAND} works with; we aren’t affiliated with or endorsed by them.
      </P>

      <H2>Our responsibility</H2>
      <P>
        We provide the service with care and skill. To the extent the law allows, we aren’t responsible for indirect losses, or for problems caused by things outside our
        control, such as a phone network or a storage provider being down. The Australian Consumer Law guarantees still apply in full.
      </P>

      <H2>Closing your account</H2>
      <P>
        You can ask us to delete your wedding at any time. We may close an account that breaks these terms. If we ever stop running {BRAND}, we’ll give you at least 60 days’
        notice so you can download everything.
      </P>

      <H2>Your privacy</H2>
      <P>
        How we handle your details and your guests’ is in our <Link to="/privacy" style={{ color: INK }}>Privacy Policy</Link>. By adding guests, you confirm you’re
        inviting them and that they’d expect to hear from you about your wedding, and that you have a guest’s agreement before adding their dietary needs or allergies.
      </P>

      <H2>Changes and questions</H2>
      <P>
        If we change these terms in a way that matters, we’ll email you first. These terms are governed by the law of New South Wales, Australia, and you and we
        agree to the courts of New South Wales. Questions? Email <Email />, or write to us at <Address />.
      </P>
    </Shell>
  );
}

export function ContactPage() {
  return (
    <Shell title="Contact">
      <P>The quickest way to reach us is by email. A real person reads every message, usually within one working day.</P>
      <p className="m-0 text-[22px]" style={{ fontFamily: serif }}>
        <Email />
      </p>
      <P>It helps if you include:</P>
      <List
        items={[
          'the email address you signed up with',
          'your wedding’s names (for example, Alex & Sam)',
          'what you were doing when something went wrong, and a screenshot if you can',
        ]}
      />
      <P>
        Are you a guest? The quickest answer is usually from the couple: reply to the text that brought you here, or use the message button on your invitation.
      </P>
      <P>
        Wedding vendor? You can <Link to="/vendors/join" style={{ color: INK }}>list your business free</Link>.
      </P>
    </Shell>
  );
}
