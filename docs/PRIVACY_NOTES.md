# Privacy Policy: research notes and Nick's checklist (send-22, 30 Dec 2026)

The Privacy Policy (/privacy, apps/web/src/sales/Legal.tsx) is a plain-English draft, **not legal advice**. Have it reviewed before launch. Business details are in seed/business.json (kept out of the app's code: the CI guard refuses real names in apps/*/src).

## What applies to The Yes List, and what the policy does about it

| Law or rule | What it means here | In the policy |
|---|---|---|
| Privacy Act 1988 (Cth) and the 13 APPs | The small-business exemption (under $3M turnover) is still law. The tranche 2 exposure draft (31 Aug 2026) leaves it in place, with no start date. We commit to the APPs anyway: couples, guests and vendors expect it, and we hold health information. | §2, and throughout |
| APP 1.7 to 1.9: automated decisions (from 10 Dec 2026) | The policy must say when software makes or informs decisions that significantly affect people, and what information it uses. | §8: auto-RSVP from clear yes/no replies, discount-code checks, suggested seats, the planning assistant |
| APP 3 and APP 6: sensitive information | Dietary needs and allergies are health information: collected only with consent, used only for catering. | §4 |
| APP 5: notice at collection | Guests should be told about the policy when they give their details. | See checklist item 5 |
| APP 7 and the Spam Act 2003 (Cth) | Marketing needs consent (the tips box is unticked by default). Every message must identify us and have a working unsubscribe, acted on within 5 working days. Keep consent records. | §7 |
| APP 8: overseas disclosure | Cloudflare (US and global), Stripe, Resend or AWS (US), Google Drive, Google Photos or Dropbox (US) if the couple connects. We stay accountable for them (s16C). | §11 |
| APP 11: security and retention | Keep it safe; delete or de-identify when no longer needed. | §12, §13 |
| APP 12 and 13: access and correction | Free, within 30 days. | §14 |
| Notifiable Data Breaches (Part IIIC) | We commit to notify the OAIC and the people affected. | §12 |
| Health Records and Information Privacy Act 2002 (NSW) | Applies to private businesses that collect, hold or use health information, whatever their size. It has 15 Health Privacy Principles; complaints go to the NSW Information and Privacy Commission. | §2, §4, §15 |
| Children's Online Privacy Code (registered 10 Dec 2026, in force 10 Dec 2027) | It may apply to services likely to be accessed by children. Couples add children as guests, but children don't sign up. | Not yet in the policy: see checklist item 7 |
| Australian Consumer Law | The privacy claims must not mislead. Sales-page claims are only of live features. | §2 |
| Business Names Registration Act 2011 (Cth) | Trading as "The Yes List" before ASIC registration: flagged on the page. | §1 |

Sources (checked 30 Dec 2026): OAIC APP guidelines and its APP 1.7 to 1.9 fact sheets; OAIC on the Children's Online Privacy Code; ACMA's "Avoid sending spam" guidance; NSW IPC on the HRIP Act and private health information; law-firm summaries of the tranche 2 exposure draft (Gadens, Allens).

## Nick's checklist: fill in, decide or have reviewed

1. **[AU_POSTAL_ADDRESS]**: an Australian postal address for privacy requests (a PO Box is fine). Set `postalAddress` in seed/business.json.
2. **[PRIVACY_CONTACT_EMAIL]**: the address that will receive privacy requests. Planned: hello@theyeslist.com.au, but **not wired**, because the domain is parked. Once mail works, set `privacyEmail` in seed/business.json.
3. **ASIC business name**: register "The Yes List", then set `businessNameRegistered` to true (the pending note disappears).
4. **Retention promise**: the policy says a wedding is deleted or de-identified within 90 days after access ends (12 months after the wedding). There's no automatic deletion yet, so either set up the deletion (a job), or do it by hand and keep a log. Also confirm the 2-year cap on the vendor waitlist.
5. **Guests' notice (APP 5)**: add a small "Privacy" link to the guest RSVP form. It's in the locked invitation design, so it needs your OK (DESIGN_LOCK).
6. **Deleting a wedding**: couples can't delete a wedding themselves yet, so the policy says "ask us". Decide whether to add a Delete button.
7. **Children's Online Privacy Code**: in force from 10 Dec 2027. Get advice on whether it applies (children appear as guests, but don't sign up).
8. **Providers named in §11** (Cloudflare, Stripe, Resend or AWS, Mobile Message or Texto, Google, Dropbox): confirm these are the ones live, and that each has a data processing agreement.
9. **Legal review**: the Privacy Policy and the Terms (NSW law, the 12-month access line, partner codes, refunds), by an Australian privacy or consumer lawyer before launch.
