# The Yes List — simplify build specs 04

Couple “tender board”: one request, sent to several directory vendors, claimed or not (Nick, 27 Nov 2026, Australia/Sydney). Follows jobs 1–25 in `build-specs-01.md`, `build-specs-02.md` and `build-specs-03.md`. Jobs 26–29 are reserved (phone bottom bar, thumb-zone, seating editor) — do not reuse those numbers. Confirm file names and the next migration number before editing (after Job 25’s `0063_listing_paused.sql`, e.g. `0064_tender_board.sql`).

This is an extension of **Job 18** (Request a quote) and **Job 19** (Enquiries CRM), plus **Job 14** basic claim for unclaimed listings. Reuse those tables, field names and stages. Do not add a second inbox, a second pipeline, or a sixth menu item. Do not rebuild or merge the existing planner “Get quotes” RFQ (`QuoteRequests` / `planner_doc` rfqs). Juno’s call (28 Nov): one way only. When `tenderBoard` is on, the “Get quotes” entry point opens the tender board and the old tool is hidden, not deleted (see Job 31). When the flag is off, the old tool is unchanged.

**Every job, no exceptions**

1. Additive only. Log each design change in `docs/DESIGN_DEVIATIONS.md`. Respect `CLAUDE.md` / `DESIGN_LOCK.md`. The Sophie & Nicholas invitation stays exactly as it is.
2. Hidden behind a platform **`tenderBoard` flag, default off**. Do not turn it on in these jobs. Data is kept if the flag is later switched off. When off: no board, no multi-send, no emails to unclaimed vendors; Job 18’s single-listing request and today’s enquiry form remain.
3. A separate staff **kill switch** (`tenderEmailKill`, default off meaning “emails allowed”) stops all Yes List-sent tender emails immediately, without turning the couple board off. In-app threads for claimed vendors still work. Unclaimed vendors cannot be emailed while the switch is on; existing reply tokens still work. Flag off or kill switch on: no new outbound mail.
4. Push to `main` only after typecheck, tests and the **release gate** pass. No fake was-price, no countdown, no “most popular,” no “hurry / ending soon.” Vendors and venues stay $0. No lead fees, no paid ranking, no payments taken through the site.
5. Vendors pay nothing, ever — including unclaimed vendors who reply or quote through a tokenised link, and including claim / sign-up.
6. A **private venue** stays private (specs 02, rule 6). Emails, the token page and vendor lead cards may use the name the couple entered, or “Private venue, {suburb or region}.” Never the street address or map pin.
7. Phone-first, thumb zone (Jobs 26–28 if present in specs 03; apply anyway): on 375/390, primary actions sit in a **bottom action bar**, pickers and forms are **bottom sheets**, every control ≥ 44px, no horizontal scroll. Desktop (~1280) is a simpler arrangement of the same flows, not a different product. Do not add a sixth couple or vendor menu item. Couple entry lives under **Plan → Vendors**. Vendor entry stays in **Enquiries**.
8. Australian Spam Act, no exceptions, on every email this work sends: identify **The Yes List**; include the published contact email and Australian business address (from site / legal settings — do not invent, and do not ship unclaimed-vendor mail while those are still the Legal.tsx placeholders); one-click unsubscribe in the header and the footer, honoured at once; send only on behalf of a real, signed-in couple request; send only to a **publicly listed business email** on that listing, with the **source and date** of that address recorded.

**Rate limits (Jobs 30, 31, 34). Plain 429, no dark patterns. Duplicate taps do not double-send.**

| Limit | Number | Notes |
| --- | --- | --- |
| Vendors per request | **8** | Claimed + unclaimed together. |
| Unclaimed vendors per request | **5** | Counts toward the 8. |
| Tender sends per wedding per day | **3** | Australia/Sydney day. |
| New `vendor_enquiry` rows per wedding per day | **20** | Same cap as Job 18. A third send is refused if it would go over. |
| Requests to the same listing per wedding per 24 hours | **3** | Same cap as Job 18. Already-selected listings that would exceed it are blocked with a plain line. |
| Per-IP enquire | **12 / hour** | Reuse `allow()` `enquire:${ip}`. |
| Emails to the same unclaimed address per week | **2** | Per normalised email, all weddings, Australia/Sydney week. |
| Cooldown to the same unclaimed address | **48 hours** | Even from a different wedding. |
| Staff kill switch | on/off | Stops all tender email immediately. |

If an unclaimed vendor cannot be emailed (cap, cooldown, suppression, pause, missing or unsourced email, kill switch, or site email off), they cannot be included in that send. Show that only when it applies, in one plain sentence on the picker (“We can’t email this business this week”) — do not queue a silent email and do not let the couple bypass the cap. Do not show running cap counts (for example “2 of 8”) until a cap is hit (Job 31).

**Couple simplicity (Nick, 30 Nov).** Everything the couple sees for quoting and comparing must be very simple: one clear screen, plain words, few buttons, no jargon or extra options. They see each vendor’s price, what’s included, and one obvious **Accept** / **Ask a question**. Details are in Jobs 31 and 33. The caps in the table above stay as backend rules and appear in the couple UI only when hit, as one plain sentence.

**Acceptance on every visual job.** 375 and 390: no horizontal scroll, tap targets ≥ 44px. Desktop ~1280: no overflow. Existing admin colours (see specs 01): page `#f6f0e2`, ink `#33402f`, muted `#5b6a52`, line `#e2d7bc`, card `#fbf8f0`, tint `#f3ecd6`, accent `#5d6b47`, gold `#b9a07a`. Pills 44px tall on a phone. Structure and labels change; do not restyle the product.

---

## Job 30 — Model, flag, rate limits, suppression, kill switch — Launch

**Files:** new migration after `0063_listing_paused.sql` (confirm the number); `packages/shared/src/directory.ts` (extend `Enquiry`, add the request + board types — do not invent a parallel stage enum for the vendor CRM); `apps/api/src/lib/` (rate-limit helpers on top of `allow()`); platform settings for `tenderBoard` (default **false**) and `tenderEmailKill` (default **false** = emails allowed); staff UI to flip the flag and the kill switch (existing company / site settings, not a new vendor menu). Tests in `apps/api/test/` (directory or a small `tender.test.ts`).

**Parent request.** New table `tender_request`: `id`, `wedding_id`, `category` (existing directory / `VENDOR_SEARCH` key), `kind` (`quote` | `callback` | `consult`, same as Job 18), `date`, `guests`, `venue_id` (nullable, a Job 10 `venues.id` — listed or the couple’s private row), `venue_label` (name or “Private venue, {suburb or region}”), `budget_cents` (nullable integer, whole AUD; null = not shared), `notes`, `inclusion_ids` (JSON text, an array of checklist ids the couple ticked from `TENDER_INCLUSIONS` for that category; `[]` if none), `created_by`, `created_at`. One row is one couple request. The inclusion list itself is a shared constant, not a table (Job 31 / 36).

**Child leads reuse `vendor_enquiry`.** Add `request_id` (nullable FK to `tender_request`; Job 18 single-listing requests may also write a one-vendor parent so they appear on the board), `viewed_at` (nullable), `declined_at` (nullable). Do not add a second stage list. Job 19 stages stay: `new`, `quoted`, `followup`, `booked`, `deposit`, `balance`, `lost` (labels: New enquiry, Quote sent, Follow up, Booked, Deposit paid, Balance paid, Lost). Map existing live values as Job 19 already specified (`replied` → `followup`).

**Couple-board status** is derived, not a second stored pipeline:

| Couple board | Stored on `vendor_enquiry` |
| --- | --- |
| Sent | `request_id` set, `viewed_at` null, not declined, stage `new` |
| Viewed | `viewed_at` set, no quote yet, not declined |
| Quoted | stage `quoted` or `followup` (and not later booked / deposit / declined) |
| Declined | `declined_at` set, or stage `lost` with no booked / deposit history |
| Booked | stage `booked` (Job 19 still syncs this to the couple’s Plan) |
| Deposit paid | stage `deposit` or `balance` |

A Decline action (vendor Enquiries, or the unclaimed token page) sets `declined_at` and stage `lost`. Booked / deposit / balance win over a stale quote. A quote already received stays readable on the compare view, muted if declined.

**Reply tokens.** Table `tender_reply_token`: `id`, `enquiry_id`, `token_hash` (store only a hash), `expires_at` (suggest 90 days), `created_at`. One active token per enquiry at send. Tokens work without an account and without payment.

**Email source record (Spam Act).** Only send to `vendor_listing.email` when it is a **publicly listed business email** with a recorded **source** and **date**. New table `listing_email_source` (append-only): `id`, `listing_id`, `email` (normalised), `source` (`vendor_join` | `claim` | `staff_import` | `directory_seed` | `vendor_edit`), `at`, `actor` (user id, or `system`). A listing with no source row is not emailable until staff or a claim / join records one. Never send to a couple, guest, or other personal address.

**Suppression list.** New table `email_suppression`: `email` (normalised, unique), `listing_id` nullable, `reason` (`unsubscribe_link` | `list_unsubscribe` | `staff`), `at`, `actor` nullable. Honour **immediately** (before the next send, no delay, no “are you sure” email). Claim / join does **not** silently re-subscribe; they can opt back in under vendor Settings > Account. In-app Enquiries for a claimed vendor still work after an email opt-out.

**Kill switch and flag.** Staff can flip `tenderBoard` and `tenderEmailKill` without a deploy. Tests: flag off hides APIs that send or list the board (404 or the same “not on” behaviour as other flags, not a raw 500); kill switch blocks sends even when the flag is on; a suppressed or unsourced address is never passed to `sendEmail`.

**Acceptance:** A request with 9 vendors is refused; 6 unclaimed in one request is refused; a fourth send the same Sydney day is refused; a 21st enquiry row the same day is refused; a third enquiry to the same listing in 24 hours is refused; a second email to an unclaimed address inside 48 hours is refused; a third email the same Sydney week is refused; a suppressed address is skipped; a listing with no `listing_email_source` row is not emailed; kill switch on sends nothing. Flag defaults off. No sixth menu item. Sophie & Nicholas invitation files are untouched.

---

## Job 31 — Write one request, pick vendors, send — Launch

**Files:** `apps/web/src/admin/planner/Vendors.tsx`; reuse / extend Job 18’s request sheet (`EnquiryForm` in `apps/web/src/sales/Directory.tsx` and the Plan card / profile **Request** action) — one form, not a second compose path; directory / Job 12 filter APIs; `vendorListings.ts` enquire (extend; do not add a third inbox); `apps/web/src/lib/api.ts`. Tests for the caps in Job 30 and for prefills.

**Where it lives.** Plan → Vendors only. Phone: a 44px **New request** (or **Request quotes**) control in the **bottom action bar**, opening a bottom sheet. Desktop: the same action in the page header or a compact panel, not a new route in the five-item menu. A Job 18 Request on one card pre-selects that vendor; the couple may add others before send.

**One way only (Juno, 28 Nov).** When `tenderBoard` is on, the existing planner **Get quotes** entry point (same label, same place) opens this request sheet / the tender board. The old `QuoteRequests` RFQ UI is hidden behind the flag, not deleted; its saved data stays. Flag off: old Get quotes works exactly as today. Acceptance: flag on, tapping Get quotes opens the tender board and the old RFQ screen is unreachable from the UI; flag off, the old RFQ opens as before.

**Simplification (Nick, 30 Nov).** The couple-facing request is one short sheet: plain words, few controls, no jargon and no extra options on the first screen. Log this in `docs/DESIGN_DEVIATIONS.md`.

**The one request** (same fields for every vendor on that send):

- **Type**, required, three short pills as Job 18: **Quote**, **Call back**, **Consult** (same `kind` values: `quote` | `callback` | `consult`; the third pill’s label is “Consult”, not “Initial consult booking”). Quote is selected by default. Call back or consult is the `kind` pill, not a separate form.
- **Wedding details**, one prefilled summary line, not three separate fields: date, guest count and venue (from the wedding’s event date, coming/invited count, and set venue). Example: “Saturday 20 March 2027 · 50 guests · Larkwood Estate.” A 44px **Edit** link opens those fields in the same sheet or a nested sheet. Venue can be a listed public venue or a **manual private venue** (Job 12: name, address, map pin). The address and pin are not copied into the outgoing email or the vendor’s lead card.
- **Budget**, optional, whole AUD (no cents in the UI, no was-price, no “typical spend” nudge). Leave blank to not share it.
- **Notes**, one box.
- **What do you want included?** One collapsed row, same idea as the wedding-details **Edit** pattern: the row shows the ticked count (e.g. “3 selected”) or “None selected.” A 44px tap expands, in the same sheet, a short tick list **only for this request’s category**. The list is `TENDER_INCLUSIONS` in `packages/shared/src/planner.ts`, next to the existing **`RFQ_LINES`** (the Job 18 “category lines” — “What usually gets priced for each kind of supplier”). Reuse those lines; do not invent a second checklist system. Trim each category to **3–6** plain items with stable ids (`{category}.{slug}`), easy to edit later in that one constant. For a multi-vendor send in one category, the same ticks go to every vendor on that `tender_request` (`inclusion_ids`). If the request has no category, **hide** the row. **No custom line at launch** — the Notes box already covers anything else. Job 18’s free-text `includes` on a single-listing enquiry stays as it is when `tenderBoard` is off.

**Inclusions — Launch.** Small, and it reuses `RFQ_LINES`. Proposed items (plain labels; ids in the constant):

- **Venues:** Ceremony hire; Reception hire; Tables and chairs; Cleanup; Alcohol licence; Staff and security
- **Celebrants:** Ceremony; Rehearsal; Microphone and speaker; Travel
- **Florists:** Bridal bouquet; Bridesmaids’ posies; Ceremony arch; Table centrepieces; Buttonholes and corsages; Delivery and set-up
- **Photographers:** Hours of coverage; Second shooter; Album; Raw files; Online gallery; Engagement shoot
- **Videographers:** Hours of coverage; Highlights film; Full ceremony and speeches; Raw footage; Drone footage; Travel
- **Caterers:** Canapés; Entrée; Main; Dessert; Staff; Equipment hire
- **Cakes and bakeries:** Wedding cake; Tasting; Delivery and set-up; Stand hire
- **Hairdressers:** Bride: trial; Bride: on the day; Bridal party; Travel
- **Makeup and beauty:** Bride: trial; Bride: on the day; Bridal party; Lashes; Travel
- **Bridal wear:** Gown; Alterations; Veil and accessories; Steaming and pressing
- **Suits and tailors:** Suit hire or purchase; Alterations; Shirts and ties; Shoes
- **Jewellers and rings:** Engagement ring; Wedding bands; Engraving; Resizing
- **Accommodation:** Room block; Bridal suite; Getting-ready room; Late checkout
- **Cars, buses and taxis:** Bridal car; Guest shuttle; Waiting time; Decorations
- **Party hire and styling:** Marquee; Tables and chairs; Linen; Lighting; Styling and set-up; Delivery and pack-down
- **Printing and stationery:** Invitations; Save the dates; Menus; Place cards; Signage
- **Bands, DJs and music:** Ceremony music; Reception band or DJ; Speakers and lighting; MC; Extra hour; Travel

**Pick vendors** from the directory, with Job 12 filters (worked at my venue, happy to, 10/25/50/100 km, category) kept short. Claimed and unclaimed listings are both eligible. Quiet status on an unclaimed row: “Not yet on The Yes List — we’ll email their business address.” Exclude staff-hidden and Job 25 **paused** listings (“Not taking enquiries right now”). Exclude anyone already at the Job 18 same-listing cap, on the suppression list, over the unclaimed email cap / cooldown, or without a sourced business email.

**Caps are backend rules, not chrome.** Do not show a running “2 of 8 selected” count, a limits summary, or similar clutter on the picker. Show a cap only when it is hit, in one plain sentence, and disable further ticks:

- 8 vendors: “You can pick up to 8 vendors on one request.”
- 5 unclaimed: “You can include up to 5 vendors who aren’t on The Yes List yet.”
- Cannot email (cap, cooldown, suppression, pause, missing or unsourced email, kill switch, or site email off): “We can’t email this business this week” (or the matching plain reason). They cannot be included in that send. Do not queue a silent email and do not let the couple bypass the cap.
- Daily send / enquiry caps: a plain 429 in one sentence, no dark patterns. Duplicate taps do not double-send.

**Send.** One clear 44px **Send** button in the bottom bar of the picker. Cancel is a quiet dismiss, not a second primary. Send creates one `tender_request` and one `vendor_enquiry` per selected vendor, opens the category board (Job 32), and triggers mail (Job 34) only where allowed. Claimed vendors also get the request in Enquiries (Job 19 / 32) even if email is off or they have unsubscribed from mail. Logged-out visitors stay on today’s / Job 18 public form (one listing, no board, no unclaimed blast).

**Acceptance:** Harriet can write one florist request and send it to several picked florists, including an unclaimed one, in one tap on **Send**. The first screen shows type pills (Quote selected), one summary line for date, guests and Larkwood with Edit, optional budget, one notes box, and a collapsed **What do you want included?** row (e.g. “4 selected” after Harriet ticks bridal bouquet, bridesmaids’ posies, ceremony arch and table centrepieces) — not a fully expanded list until that row is opened, and not separate date / guests / venue fields. Expanding shows only florist items. A photographer request shows the photographer list, not florists. A request with no category hides the row. Those four ids are stored on the `tender_request` and copied to every vendor on that send. Notes can still hold a custom ask; there is no free-text inclusion line. Fields are prefilled; Edit can change them; a private backyard venue does not leak its address. A ninth tick is refused with the one plain sentence above; a paused listing is not pickable; a fourth send that day is refused with a plain 429. The picker does not show a running 8-vendor count until the cap is hit. 375/390: sheet and bar ≥ 44px, no horizontal scroll. Flag off: today’s single enquiry remains. No new top-level menu item.

---

## Job 32 — Category board and Enquiries mapping — Launch

**Files:** new couple view under Plan → Vendors (same `Vendors.tsx` tree or a small sibling; confirm names); vendor Enquiries UI already in `VendorDesk.tsx` / Job 19 — extend, do not fork; `packages/shared` stage helpers; notify via existing in-app + `sendEmail` when on. Tests for the mapping table in Job 30 and for Job 19 Booked ↔ Plan (do not reimplement the sync; call the same path).

**Couple board.** One board **per category** (Florists, Venues, Photographers, …). The six derived stages in Job 30 stay as stored / derived, in this order, with these couple-facing words: **Sent, Viewed, Quoted, Declined, Booked, Deposit paid**. Do not show Follow up or Balance paid on the couple board (those stay vendor-side). Do not show stage labels such as Deposit paid on the Job 33 compare screen.

**Phone (Nick, 30 Nov — small change).** Only show stage groups that have at least one card; do not draw empty headings or a six-stage filter strip. Each card: vendor name, and the **price** if a quote is present. Keep a quiet unclaimed hint if they have not claimed yet. Date, venue and kind sit once in a short request summary at the top of the board, not repeated on every card. Empty category: “Send a request to start this board.” Tap a card to open the thread (Job 33). A 44px **Compare** in the bottom bar is enabled once two or more leads in that category are Quoted (declined quotes can be included, muted). A compact category switcher is fine; no sideways scroll. Log this in `docs/DESIGN_DEVIATIONS.md`.

**Desktop:** the same groups as columns with counts, still hiding empty groups. No drag-and-drop in this pass (Job 19 already left desktop drag for later).

**Viewed.** Opening the token link, or a claimed vendor opening the lead in Enquiries, sets `viewed_at` once. Do not invent a vendor stage for it; their pipeline still says New enquiry until they quote, decline, or move it.

**Vendor Enquiries.** The same `vendor_enquiry` rows appear in the Job 19 CRM with Job 19 labels and behaviour. No sixth menu item. A tender lead is visually the same as a Job 18 lead, with a quiet line that it was part of a multi-vendor request (category + couple names only — not the names of the other vendors). Reminders, notes, quote amount and deposit amount stay as Job 19. **Booked** and **Deposit paid** use Job 19’s Plan sync unchanged. Decline is a 44px action on the lead (and on the token page).

**Acceptance:** A florist send to Jess (claimed) and Bloom Co (unclaimed) appears on Harriet’s Florists board as two Sent cards; when Jess opens it, that card moves to Viewed; when she sends a quote, Quoted; Booked still lands Wildflower on the Plan and notifies the couple; Lost / Decline shows Declined on the couple board and reverses a Booked Plan row as Job 19 already specifies. On a phone, only Sent and Quoted are drawn in that sample (the empty stages stay hidden), and quoted cards show the name and price, not a repeated date / venue line. Jess’s Enquiries menu is unchanged (five items). 375/390: no horizontal scroll, groups and Compare ≥ 44px. Flag off: no board.

---

## Job 33 — Compare quotes and message thread — Launch

**Files:** compare view in the Plan → Vendors tree; thread UI reuses Job 18 `vendor_enquiry_messages` (`from` `couple` | `vendor`, `body`, `created_at`) — do not start a second thread table; claimed vendors keep threading in Enquiries; unclaimed vendors thread on the token page (Job 34) into the same table. Vendor quote files and paste-a-link are Job 36 — one file **or** one https link on the existing quote, never both. Files are stored in R2 `MEDIA`, not the old planner RFQ 1.5 MB D1 path. The compare card shows a **View quote** link when a file or a link is attached (below), and an inclusions line when the couple ticked items (Job 31 / 36).

**Simplification (Nick, 30 Nov).** Everything the couple sees for quoting and comparing is one clear screen: plain words, few buttons, no jargon and no extra options. A couple sees each vendor’s **price**, **what’s included**, and one obvious **Accept** / **Ask a question**. Log this in `docs/DESIGN_DEVIATIONS.md`.

**Compare.** One screen, only after two or more quotes in that category. Each quote is one card, in this order: **vendor name**, **price** (whole AUD, the vendor’s `quote_amount` — same field as Job 36’s quote form), a tidy **N of M included** line when the couple ticked inclusions on the request (Job 31), a **View quote** link next to the price when Job 36 attached a **file or a link** (omit the link if there is neither; if it is a paste-link, also show the host, e.g. “drive.google.com,” before they open it), and **two buttons only**: **Accept** and **Ask a question**. **View quote** is a link, not a third button. No other new buttons. No ratings invented to fill space, no “best value,” no fake urgency. A short privacy line, once on the card or on the file / link view: **“Only you and this vendor can see this quote.”** Other vendors on the same request never see this file, this link, or this vendor’s inclusion answers (Job 36).

**N of M included.** Count **Yes** only. **Extra cost** is not included, but in the expanded list it shows as **Extra $X** (whole AUD) or **Extra cost** if no amount was entered. **No** is Not included. An item the vendor left blank is **Not answered** — sending is not blocked. The line itself is the 44px tap target and expands or collapses the full list; no new button. If the couple ticked nothing, **hide** the line. Expanded list: each requested item, in the constant’s order, with Included / Not included / Extra $X / Extra cost / Not answered, in plain words with a plain icon **plus** text (not colour alone). A free-text `quote_includes` / `quote_note` is not a second list on this card when N of M is shown; if they ticked nothing and wrote a short includes line, that line may still appear as before.

**View quote for a pasted link.** Do not open the URL immediately. A small notice sheet first, exact idea: **“This link is from the vendor. The Yes List hasn’t checked it. It will open drive.google.com in a new tab.”** (use the real host). One 44px **Continue** and **Cancel**. Continue opens a new tab with `rel="noopener noreferrer"`, https only. An uploaded file still opens directly through the authenticated Job 36 download route. A staff-disabled link shows “This link is no longer available,” not the vendor URL.

Do **not** put on the compare card: stage labels (Quoted, Declined, Booked, Deposit paid), quote date, venue, budget, kind, deposit amounts, “valid until,” or a running options list. If a declined quote is shown, mute the card; do not add a Declined badge as a third action. An unclaimed hint, if needed, is a quiet line under the name, not a badge.

**More.** Any extra action sits under a single 44px **More** on the screen (not a third button on every card): decline this vendor or the others, notes, mute, and similar. Do not put these on the card itself.

**Phone:** swipeable full-width cards (one quote per card), 44px prev/next or dots, no horizontal page scroll (`scrollWidth <= clientWidth`). Accept and Ask a question are 44px in the card’s bottom action area (thumb zone). View quote is a 44px text link next to the price, not a third pill. The N of M line is 44px and expands in place. **Desktop:** the same cards as columns, still those two buttons, the inclusions line, and the View quote link when a file or link exists, not a wider options table.

**Accept** maps to the existing Job 19 / Job 32 Booked path. It does **not** take payment, open a checkout, or start a new booking flow. If the couple taps Accept, notify the vendor and leave a clear pending state until the vendor confirms, unless Job 19 already lets the couple set `status = 'booked'` — do not create a third booking path. Prefer notifying the vendor and using the existing Job 19 Booked → Plan path. After Accept, the card may show a quiet “Accepted” (plain word, not “Deposit paid” or “Booked”) until Plan sync completes; still no extra buttons.

**Ask a question** opens that vendor’s thread (below).

**Thread.** One thread per vendor / enquiry, not one thread for the whole request. It is one simple conversation view: a short request summary (for example “Quote · Saturday 20 March · Larkwood Estate”), then the messages, then the composer. Do not replay the request as a labelled form (Type / Date / Venue / Budget / Notes fields). Phone: thread in a bottom sheet, composer stuck in the thumb zone, send ≥ 44px. Desktop: side panel. Replies are in-app (and on the token page for unclaimed) at launch; inbound email-to-thread stays post-launch (Job 18 already deferred it, Job 35 here).

**Acceptance:** Harriet, with quotes from Jess ($4,200) and Bloom Co ($3,800), swipes between two cards at 375/390 without the page scrolling sideways, and sees the same two as columns at 1280. Each card shows only the name, the price, **3 of 4 included** when Harriet ticked four florist items and Jess marked three as Yes (an Extra $150 ceremony arch does not add to N), a View quote link when a file or a link is attached (with the host visible if it is a link), Accept and Ask a question, and the privacy line “Only you and this vendor can see this quote.” Tapping 3 of 4 included expands the four items with Included / Not included / Extra $150 / Not answered, icons plus text. If Harriet ticked nothing, that line is hidden. View quote on a file opens the Job 36 download; on a link, the notice sheet appears first, then drive.google.com (for example) in a new tab with rel=noopener noreferrer. Jess cannot see Bloom Co’s answers or file; Bloom Co cannot see Jess’s. A `javascript:` or `http://` link is never accepted (Job 36). Opening Ask a question shows only that vendor’s thread as a simple conversation, including a short request summary (not a form). Accept notifies the vendor and uses Job 19’s Plan sync; it does not take payment. Flag off: no compare view.

---

## Job 34 — Unclaimed email, token reply / claim, unsubscribe — Launch

**Files:** `apps/api/src/lib/email.ts` (`sendEmail` already accepts `headers`; `buttonEmail` will need a two-button / footer variant — extend, don’t fork a new mailer); new public token route (e.g. `/vendors/request/:token` plus `GET`/`POST` API; confirm names) and page in `apps/web/src/sales/` or `apps/web/src/guest/`; Job 14 join / basic claim (`/vendors/join?intent=claim`, match or attach the listing, set ownership / `listing_id` for venues); one-click unsubscribe route (do not overload the prospect-only `/api/site/unsubscribe?p=` used for staff vendor invites — add a dedicated tender suppression endpoint that writes `email_suppression`); staff kill switch from Job 30. Tests: send order, headers, suppression, caps, “no send without a real couple request,” “no send without a sourced business email,” claim does not re-subscribe.

**Who gets which email.**

- **Claimed vendors:** keep Job 18’s short summary plus a button that opens the thread in Enquiries. No sign-up pitch. Honour suppression (in-app remains). Include the same sender identity, contact address, and one-click unsubscribe.
- **Unclaimed vendors:** only if Job 30’s source/date record, caps, cooldown, suppression, pause, kill switch, flag, and site email are all clear. The mail **is** the couple’s request, and it may also invite them to claim (Nick, 27 Nov). Vendors pay nothing.

**Unclaimed email — content order, fixed:**

1. **The couple’s real request first.** Identify The Yes List as the sender, then the couple’s first names, the wedding date, the area or venue label (never a private street address), the category, and the budget **only if they shared one**. Primary 44px-equivalent button: **Reply / quote free** (token link). No countdown, no “spots left,” no “other couples are waiting.”
2. **Claim CTA, second.** A clear second button, 44px, second-most prominent (outline or quieter fill, not bigger than Reply / quote free): **Claim your free listing.** Links to the token page’s claim step, which uses **Job 14 basic claim** (join; match or attach this listing; for Venues, match or create the `venues` row and set `listing_id`). Do not build Job 15 merge / map pins here.
3. **A short pitch, at most three lines,** marked in code as Echo placeholders (`// Echo: placeholder` / “Placeholder — Echo to finalise copy”). Suggested placeholders, not final copy:
   - “Listing is free, forever. No lead fees and no paid ranking.”
   - “Couples on The Yes List can send you enquiries like this one.”
   - “Claim your listing to manage them in Enquiries — a simple pipeline, on us.”

Subject line stays factual, e.g. “Harriet & Theo would like a florist quote.” No “Don’t miss out,” “Act now,” or similar.

**Compliance on every send:**

- Sender identity: **The Yes List** (From name / body header).
- Footer: published contact email and Australian business address. If either is missing, **do not send** (fail closed; the couple sees that site email isn’t ready, same pattern as today).
- One-click unsubscribe: `List-Unsubscribe` header (HTTPS; plus `mailto:` if straightforward) and `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058). The same link, visibly, in the footer. GET or POST of that link writes `email_suppression` immediately and shows a short confirmation page (“Done: we won’t email you again.”). No login, no extra form. Staff can add an address by hand.
- Send only on behalf of a stored `tender_request` created by a signed-in couple. No marketing blasts, no “we thought you might like to join” mail without a request.
- Send only to the listing’s recorded business email, with source and date already stored (Job 30). Log each send (address, listing, request, time) in the existing email-out / audit path.

**Token page** (public, no account, no payment): the request, a reply / quote form (amount optional, message required, Decline), the thread, and **Claim your free listing**. Phone: thumb-zone composer and 44px actions, claim in a bottom sheet. Desktop: the same, in a simple column. After they claim, later requests land in Enquiries; this thread is attached to the listing. After they unsubscribe, the page can still be used to reply to **this** request, but they get no further emails.

**Acceptance:** Bloom Co receives one email whose first screen is Harriet & Theo’s request and a Reply / quote free button, then Claim your free listing, then at most three pitch lines; the footer has The Yes List, a contact address, and unsubscribe. `List-Unsubscribe` and `List-Unsubscribe-Post` are present. One-click adds the suppression row before any later send. A second email inside 48 hours is not sent. A private venue’s street address is absent. Claim uses Job 14 and does not re-subscribe. Vendors pay $0. Flag off, kill switch on, missing contact address, or unsourced email: no mail. 375/390 token page: no horizontal scroll, actions ≥ 44px.

---

## Job 35 — Inbound email, richer compare, staff suppression — Post-launch

Do not build in the launch pass.

- A reply to the Yes List email lands in the same `vendor_enquiry_messages` thread (already deferred in Job 18).
- Quote PDF / photo attach on the token page and in compare, if not already reused from the planner RFQ file path.
- Staff UI to browse and edit the suppression list and email-source records; an audit export.
- Consult time slots on the vendor calendar (already deferred in Job 18).
- Deleting the old planner “Get quotes” RFQ code or data (hiding it when the flag is on is in Job 31).

---

Ship 30 first; 31 and 32 can follow together (32 needs 30); 33 needs 32; 34 can run in parallel with 31–33 once 30 is in, but no unclaimed mail leaves the box until 30’s caps, source records, suppression and the contact-address check are in place. Leave `tenderBoard` off until Nick OKs. Log deviations as you go.
