# The Yes List — simplify build specs 02: Jobs 17–21 and 24 (as pasted by Forge in send-16)

The full `ux/simplify/build-specs-02.md` is not in this repository; this is the text Forge pasted for send-16,
kept for later briefs. The header rules are in `build-specs-02-jobs-10-14.md` (the same "Every job, no
exceptions" list). Migration numbers below are out of date: the next free number on main is used instead.

## Job 17 — “Venues you’d like to work at” — Launch

**Files:** Job 10 table `vendor_venue_interests`; `Directory.tsx` (Your listing); Job 12 finder grouping; venue `ListingPage`.

**Behaviour:** A second section on Your listing, **Venues you’d like to work at**, under the worked-at block — still not a menu item. Same public picker; **no photos, no consent tick**. Add / remove only. Empty: “Add venues you’d be happy to work at. Couples planning there will see you even if you’re further away.” If they later add that venue to worked-at, it leaves this list. On Plan → Vendors, these vendors appear in **Happy to work at your venue**, after worked-at and before the distance group, with that label on the card. The same 200 m / address match applies for a couple’s private pin. Distance chips never hide this group.

**Acceptance:** Jess nominates Larkwood without photos; Harriet & Theo see her under “Happy to work at your venue” with a 25 km chip on, even if she is 80 km away. She does not also appear in “Within 25 km.” Adding Larkwood to worked-at moves her up and off this list. 375/390: rows ≥ 44px, no horizontal scroll.

## Job 18 — Request a quote, call back, or consult — Launch

**Files:** `packages/shared/src/directory.ts` (`Enquiry`); `vendorListings.ts` `POST /v/:slug/enquire` (extend, do not add a third inbox); `Directory.tsx` (`EnquiryForm`, `ListingPage`); `apps/web/src/admin/planner/Vendors.tsx` (card and profile actions); vendor Enquiries UI in `VendorDesk.tsx` / Job 8 Requests place (now Enquiries); `apps/api/src/lib/email.ts`. Migration `0060_enquiry_requests.sql` (or fold into 0059): `vendor_enquiry` columns `kind` (`quote` | `callback` | `consult`, default `quote`), `venue`, `includes` (JSON text), `wedding_id` nullable; table `vendor_enquiry_messages` (`id`, `enquiry_id`, `from` `couple` | `vendor`, `body`, `created_at`).

**Behaviour:** From **any vendor card** (Plan → Vendors) or **profile**, a signed-in couple sends a request. **Phone:** one bottom sheet, fields ≥ 44px, no horizontal scroll. **Desktop:** the same form in a panel or compact dialog, not a new page. Type (required, three pills): **Quote**, **Call back**, **Initial consult booking**. Optional: date, guest count, venue (all **prefilled from the wedding** — event date, coming/invited count, set venue name; they can edit), what they’d like included (optional short checklist from the existing category lines in `planner.ts`, plus a free-text line), and a custom message. Submit creates the enquiry, opens it as an **in-app thread in the vendor’s Enquiries**, and emails the vendor’s **business email** with a short summary and a **button that opens that thread in the app** (reuse `sendEmail` / `buttonEmail`; it still lands in Enquiries if site email is not on yet). Replies (vendor and couple) **thread in-app** only at launch. Vendors pay nothing. Logged-out visitors on the public page keep a form: same three types, no wedding prefill, name and email as today (honeypot `company` stays).

**Spam guard:** reuse `allow()` (today `enquire:${ip}` is 12/hour); also cap **3 requests to the same listing per wedding per 24 hours**, and a modest per-wedding daily cap (e.g. 20). Duplicate taps do not double-send. Plain 429 message, no dark patterns.

**Acceptance:** Harriet can request a quote from Wildflower’s card; date, guests and Larkwood are prefilled; Jess sees it in Enquiries and (when email is on) in her business inbox with a link back to the thread; she can reply in-app and Harriet sees the reply. A fourth request to Jess the same day is refused. 375/390 sheet does not scroll sideways. Flag off: today’s simple enquiry remains.

**After launch (do not build now):** a reply to the email itself lands in the thread; consult time slots on the vendor’s calendar.

## Job 19 — Enquiries as a light CRM — Launch (drag-and-drop after)

**Files:** `packages/shared` + `apps/web/src/lib/api.ts` (`EnquiryStage`); `vendorListings.ts` (`STAGES`, `PUT /enquiries/:id`, account payload); `VendorDesk.tsx` (pipeline and the enquiries view); `VendorShell.tsx` (label **Enquiries**); Overview “Next 3 things” in `VendorDesk.tsx`; couple side `apps/web/src/admin/planner/Vendors.tsx` and `packages/shared/src/planner.ts` (`bookingTimeline` / “still need a …” prompts); notify via existing in-app + `sendEmail` when on. Columns on `vendor_enquiry`: `quote_amount`, `deposit_amount` (whole AUD, 0 = unset), `follow_up_on` (date, nullable). Map existing stages: `new` stays; `replied` → `followup`; `quoted` stays; add `deposit`, `balance`.

**Stages (labels, in order):** New enquiry, Quote sent, Follow up, Booked, Deposit paid, Balance paid, Lost. Each request is a **lead card**: type, couple name, date, venue, guest count, quote amount, deposit amount (vendor-typed, AUD), notes (existing `note`), follow-up due date, and the Job 18 message thread. **No payments are taken.** Amounts are a record only.

**Pipeline UI:** **Phone:** a list **grouped by stage**, each group heading with a count; tap a card to open it; change stage with a 44px dropdown. **Desktop, launch:** columns with counts, the same dropdown on the card or in the open lead. **Desktop drag-and-drop between columns is Post-launch** — do not build it in the launch pass.

**Follow-ups:** a due date on the lead. Overdue and due-today follow-ups appear in Overview **Next 3 things** (with new enquiries), e.g. “Follow up Harriet & Theo.” Tapping opens that lead.

**Booked ↔ the couple’s Plan:** when the enquiry has a `wedding_id` and the vendor marks **Booked**, that listing is added or updated on the couple’s Plan as **booked** (reuse the couple vendor `status = 'booked'`). The couple is notified (in-app; email if sending is on). Matching “still need a {category}” prompts from `bookingTimeline` clear for that category. **Lost**, or moving a booked lead back to an earlier stage or Lost, **reverses** this: the couple vendor is no longer booked (back to quoted / requested as fits), the prompt can return, and a short notice is sent. If the enquiry has no wedding (logged-out visitor), only the vendor’s pipeline changes; do not invent a couple Plan row.

**Acceptance:** A signed-in vendor sees five items, the third labelled Enquiries. A new quote request appears as New enquiry. Jess sets Quote sent, a $4,200 quote and $800 deposit, and a follow-up date of tomorrow: it shows in Next 3. Marking Booked puts Wildflower as booked on Harriet & Theo’s Plan, notifies them, and drops a “still need a florist” prompt; moving it to Lost reverses that. Desktop launch uses a dropdown, not drag. Amounts never charge a card. 375/390: groups and dropdown ≥ 44px, no horizontal scroll.

## Job 20 — Specials (free, ACCC-safe) — Launch

**Files:** migration `0061_vendor_specials.sql`; `packages/shared/src/directory.ts`; `vendorListings.ts` (vendor CRUD + public read); `Directory.tsx` (Your listing section); `Vendors.tsx` (card tag, Specials filter, “Request this offer”); `ListingPage`; Job 18 enquire (`special_id` nullable on `vendor_enquiry`); the existing 15-minute cron in `apps/api/src/index.ts`. Tests in `directory.test.ts`.

**Model:** `vendor_specials`: `id`, `listing_id`, `title`, `inclusions` (text), `valid_from`, `valid_to` (dates), `applies` JSON (optional: `midweek`, `off_peak`, and/or specific dates), `terms`, `status` (`scheduled` | `live` | `expired` | `ended`), `created_at`, `updated_at`. Max **3 live** specials per listing (scheduled/expired don’t count). `vendor_special_audit`: append-only, never updated or deleted — `id`, `special_id`, `action` (`created` | `edited` | `expired` | `ended`), `actor` (user id, or `system` for the cron), `at`, `content` (full snapshot JSON).

**Your listing (vendors and venues), not a new menu item:** a **Specials** section. Add / edit / end early. Fields: title, inclusions, valid from, valid to, optional applies-to (midweek, off-peak, or specific dates), terms. Specials are **free**. Empty: “Add a special if you have one — a midweek rate, an off-peak date, or something extra included. Couples will see a Special tag on your card.”

**ACCC-safe, no exceptions:** no was-price, no strikethrough, no “was $X now $Y,” no countdown timers, no “hurry / ending soon / only N left.” A plain “Until 31 March” date is fine. Do not add a price field; say what’s included, not a fake discount.

**Expiry:** couple-facing queries only return a special when, in Australia/Sydney, today is on or after `valid_from` and on or before `valid_to`, and status is not `ended`. The cron also marks `live` rows `expired` once `valid_to` has passed and writes an audit row, so a missed cron cannot leave a stale offer visible.

**Couples:** a quiet **Special** tag on the vendor card (only while a special is current). Profile shows the title, inclusions, dates, applies-to, and terms — no timer. The Job 12 filter sheet/panel gets a **Specials** toggle (same sheet, not a new one). **Request this offer** opens the Job 18 request sheet with `special_id` set and a read-only line naming the special. The vendor sees that offer on the lead card. Ending or expiring a special does not delete attached requests.

**Acceptance:** Jess posts “Midweek flowers at Larkwood,” valid 1–31 March, midweek only: no was-price or countdown. Harriet sees a Special tag, can filter to Specials, and “Request this offer” arrives in Enquiries with the special attached. On 1 April the tag and filter hide it (query and cron). Editing the title writes a new audit row; old rows stay. A fourth live special is refused. 375/390: add/save and Request this offer ≥ 44px, no horizontal scroll.

## Job 21 — Wedding expos — Launch

**Files:** migration `0062_vendor_expos.sql`; `packages/shared/src/directory.ts`; `vendorListings.ts`; `Directory.tsx` (Your listing); `ListingPage` (“Find us at”); couple Settings; couple Home `Overview.tsx` (Job 2 “Next 3 things”); cron in `apps/api/src/index.ts`; `apps/api/src/lib/email.ts`. Tests in `directory.test.ts`.

**Model:** `expos`: `id`, `name`, `date`, `venue`, `address`, `lat`, `lon`, `link` (optional `https://` only), `created_at`. De-dupe on `lower(trim(name)) + date + lower(trim(venue))`. Geocode `address` with the same OSM path as Job 10; else region centre and say the distance is approximate. `vendor_expos`: `listing_id`, `expo_id`, `stand` (optional), `created_at`. Unique `(listing_id, expo_id)`. Max **10 upcoming** per listing.

**Your listing, not a new menu item:** a section **Expos you’re attending**. Add / edit / remove: expo name (search existing first, or add name, date, venue, address, optional link), plus their stand number. Empty: “Add a wedding expo you’re attending. Couples nearby will see ‘Find us at’ on your page.”

**Profile:** upcoming expos only, under **Find us at** — name, date, venue, stand if set, optional link. After the expo date (Australia/Sydney), it hides. Query filter plus cron mark expired.

**Couple alerts:** when a **saved or matched** vendor (on their Plan, or a quote they sent, or worked-at / happy-to for their venue) lists an upcoming expo whose pin is within the couple’s radius of **either** their wedding venue **or** their home area. Alert radius defaults to 50 km and can be set in Settings. **Settings:** optional **home suburb** (geocoded; used only for this, never public); two separate opt-outs — **in-app** (default on) and **email** (default off — email is opt-in). If they have neither a venue nor a home suburb, no expo alerts; a muted line in Settings explains. In-app: one row in Home **Next 3 things** when it ranks in the top three, linking to the vendor profile’s Find us at — do not flood Next 3. Email: a plain weekly **digest**, no urgency; **at most one expo digest per wedding per 7 days**. Private venue pins are not exposed in alerts.

**Acceptance:** Jess lists “Hunter Valley Wedding Expo,” 14 March, Newcastle, stand 42. Harriet, venue at Larkwood, 50 km radius, in-app on, sees it in Next 3 and on Wildflower’s profile under Find us at. A second email the same week is not sent. After 14 March it leaves the profile and alerts. Email-off / in-app-off are honoured separately. No sixth menu item.

## Job 24 — Suggest a vendor; recommend a booked vendor — Launch

**Files:** migration `0063_vendor_recs.sql`; `packages/shared/src/directory.ts`; `vendorListings.ts` or a route beside it; `apps/web/src/admin/planner/Vendors.tsx`; `Directory.tsx` `ListingPage` (count only); company admin `company.ts` + `CompanyPortal.tsx` (Blake’s suggestions list). Rate-limit with `allow()` (e.g. 10 suggestions per wedding per day) and keep the honeypot.

**Suggest an unlisted vendor.** From the Plan → Vendors search empty state, the results footer (“Can’t find them?”), and a category row on Plan: a signed-in couple submits business name (required), category (required, `VENDOR_SEARCH` keys), website or email if known, and a short why you love them. If a live listing already matches that name or website, show it and do not file a suggestion. Otherwise save to `vendor_suggestions` (`id`, `wedding_id`, `name`, `category`, `website`, `email`, `note`, `created_at`). De-dupe on `lower(trim(name))` and on normalised website host: a second couple adds a sighting (count + note). **No automatic email, invite, or notification goes to the vendor.** Company portal: a **Suggestions** view for staff with name, category, contact if given, why, sighting count, and dates. A visible line: outreach needs **Nick’s OK** — no “email this vendor” or “invite to list” button.

**Recommend (booked couples only).** Only when that listing is **Booked** for their wedding via the Job 19 CRM. Optional short note (200 characters). One per couple per listing; withdrawable. Moved to Lost or off Booked: withdrawn automatically. `vendor_recommends` (`listing_id`, `wedding_id`, `note`, `created_at`); unique `(listing_id, wedding_id)`. Profile and cards: **“Recommended by X couples”** only when X ≥ 1. Notes staff-only until moderation exists. **ACCC-safe:** genuine booked-couple recommends only; does not change ranking; no paying to boost.

**Acceptance:** Harriet cannot recommend Wildflower until Jess marks the lead Booked; then Recommend is on the Plan card and the profile, the count becomes “Recommended by 1 couple,” and the note is not public. Withdraw, or Lost, returns the count to hidden. Suggesting “Bloom Co” saves one internal row; a second couple suggesting bloomco.com.au increments sightings, still no email to Bloom. A listing that already exists is offered instead. Staff see the list with the Nick’s-OK reminder and no invite button.
