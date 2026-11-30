# The Yes List — simplify build specs 03: Jobs 22 and 23 (as pasted by Forge in send-17)

The full `ux/simplify/build-specs-03.md` is not in this repository; this is the text Forge pasted for send-17.
Send-17 overrides rule 2's "default off": Nick approved the page, so `partnersPage` is turned on once the gate is
green. Job 25 (pause listing) is not part of send-17.

A public “For venues & vendors” sales page (Nick, 26 Nov 2026, Australia/Sydney), plus Job 25 (pause listing). Follows jobs 1–21 and 24 in `build-specs-01.md` and `build-specs-02.md`.

**Every job, no exceptions**

1. Additive only. Log each design change in `docs/DESIGN_DEVIATIONS.md`. Respect `CLAUDE.md` / `DESIGN_LOCK.md`. The Sophie & Nicholas invitation stays exactly as it is.
2. Hidden behind a **`partnersPage` flag** (platform, **default off** until Nick OKs). When off: `/for-vendors` 404s (same unknown-route page as other public misses), and the couple sales page, legal footers and phone menu look as they do today.
3. Push to `main` only after typecheck, tests and the **release gate** pass. No fake was-price, no strikethrough, no countdown, no “most popular” or “hurry.” Vendors and venues stay $0. No lead fees, no paid ranking, no payments taken through the site.
4. All marketing words on this page are **placeholder copy for Echo**. Keep them short, put them in one copy object, and mark the file or each string (`// Echo: placeholder`).
5. This page must **never show a vendor directory or list** (no `/vendors` grid, no sample directory, no stacked vendor cards). One framed shot of a single profile, portfolio, request sheet, pipeline or special is fine.

**Acceptance on every visual job.** 375 and 390: no horizontal scroll, tap targets ≥ 44px. Desktop ~1280: no overflow. Pills 44px tall on a phone. Do not restyle the couple sales page (`/`), the directory, or the guest invite.

## Job 22 — `/for-vendors` page + preview frame — Launch

**Files:** new `apps/web/src/sales/PartnersPage.tsx` and `apps/web/src/sales/AppPreview.tsx`; lazy route in `apps/web/src/App.tsx`; images in `apps/web/public/sales/partners/`; tests in `apps/web/test/partners.test.tsx`. Flag: `partnersPage?: boolean` on the public site payload (`/api/site` / `useSite()`). Default **false**.

**Route:** `/for-vendors`. Primary CTA **Join free** → `/vendors/join`. Secondary **Claim your venue** → `/vendors/join?intent=claim`: pre-select Venues and say they can be matched to an existing unclaimed page after they join (the Job 14 basic claim). Do not build Job 15.

**Look.** Same typography and chrome as `/`: Cormorant Garamond headings, DM Sans body, `Wordmark`, `MobileMenu`. Colours: ivory `#f6f0e2`, cards `#fbf8f0` / tint `#f3ecd6`, ink `#33402f`, muted `#5b6a52`, lines `#e2d7bc`, accent `#5d6b47`, gold `#b9a07a`. Header: wordmark (home), a small “For couples” link to `/`, Sign in, and a 44px **Join free** pill. Footer like `SalesPage` (Privacy, Terms, Contact, Sign in, For couples). No Pricing table, no directory link as a primary action.

**Sections, in this order:** 1 Hero (free forever, no lead fees, no paid ranking; Join free, Claim your venue; one hero preview). 2 Venue portfolios (Has worked at, Happy to work at; one framed shot). 3 Request a quote (in-app plus email to the business address; replies thread in the app; framed request sheet). 4 Enquiries CRM (stages New enquiry → … → Booked / Lost, reminders and notes; vendors pay nothing; framed Enquiries view, list on a phone, columns on desktop). 5 Specials (free, under Your listing; auto-expire; no was-prices or countdowns; framed special). 6 How it works (three steps). 7 FAQ (four to six `<details>`). 8 Final CTA (Join free + Claim your venue).

**`AppPreview`.** One component, one style: same radius, soft shadow, ivory mat. Phone UI in a phone chrome; desktop Enquiries columns in a matching desktop-window chrome. `<img>` with width and height, WebP, `loading="lazy"` except the hero, descriptive alt. Files under `public/sales/partners/` (`portfolio.webp`, `request.webp`, `enquiries.webp`, `enquiries-desktop.webp`, `specials.webp`, …). Sample names only (Harriet & Theo, Wildflower Studio, Larkwood Estate); replace a file in place when the feature changes.

**SEO (Echo placeholders).** Title `For venues & vendors · The Yes List`. Description `List your wedding business free on The Yes List. No lead fees, no paid ranking. Venue portfolios, quote requests, a simple enquiry pipeline, and specials.` Title, description and og tags for this route only (restored on leaving). `og:url` `/for-vendors`.

**Acceptance:** Flag off → `/for-vendors` 404s; no partners links on `/`. Flag on → all eight sections at 375, 390 and 1280; no horizontal scroll; CTAs ≥ 44px; Join free → `/vendors/join`; Claim → `/vendors/join?intent=claim`; images lazy (except hero), sized, WebP; no directory; no was-price or countdown; tests cover the flag, the route, and both CTAs.

## Job 23 — Couple-page nav and footer links — Launch

**Files:** `SalesPage.tsx` (header, `MobileMenu` links, footer); `sales.test.tsx`, `publicFixes.test.tsx`; `Legal.tsx` footer. Not on the guest invite or admin; no second banner/hero mention on `/`.

**When `partnersPage` is on only.** Desktop nav on `/`: one small text link, **“For venues & vendors”**, with Pricing / Sign in — not a pill. Phone: the same label inside the menu sheet only (≥ 44px), not in the compact header bar. Footer: the same label to `/for-vendors`, replacing any “Wedding vendor? List your business free” line, so the footer has one venues/vendors sales entry.

**When the flag is off:** `/` is unchanged.

**Acceptance:** Flag on, 1280: text link in the header, not a button. 375 and 390: not in the header bar; present in the menu sheet; no horizontal scroll. Footer has exactly one link to the partners page. Flag off: no `/for-vendors` hrefs on `/`.

## Built in send-17 (notes)

- The `/` footer's "Wedding vendor? List your business free" was already removed in send-10 (M5), so with the flag on the footer has just the one "For venues & vendors" link.
- `/` has no "Vendor directory" link (removed in send-09/send-10), so the header link sits with Pricing and Sign in.
- On a phone `/`'s menu is in the bar along the bottom (send-15), and the link is in that menu sheet.
