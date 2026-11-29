# The Yes List — simplify build specs 02 (Jobs 10 and 14, as pasted by Forge in send-12)

The full `ux/simplify/build-specs-02.md` is not in this repository; this is the text Forge pasted for send-12,
kept for later briefs. Notes from building it are at the end.

Venue portfolios, venue listings, “near my venue” filters, quote requests, a light vendor CRM, wedding expos, and couple recommendations (Nick, 26 Nov 2026, Australia/Sydney). Follows jobs 1–9 in `build-specs-01.md`. Confirm file names in the repo before editing. Next migration is `0059_…` (after `0058_vendor_brand.sql`).

**Every job, no exceptions**

1. Additive only. Log each design change in `docs/DESIGN_DEVIATIONS.md`. Respect `CLAUDE.md` / `DESIGN_LOCK.md`. The Sophie & Nicholas invitation stays exactly as it is.
2. Hidden behind a **`venuePortfolio` flag** (platform, default on once shipped; can be switched off). Data is kept if the flag is off. Sophie & Nicholas (tenant #1) has it on. This work is planner + directory only — do not touch the guest invite.
3. Push to `main` only after typecheck, tests and the **release gate** pass. No fake was-price, no countdown, no “most popular” urgency.
4. **Public plan price is A$87 once** (not A$80). If Job 6 or sales/Settings copy still says $80, correct the figure only; no new tiers.
5. Vendor menu stays five items: Overview, Couples, **Enquiries**, Calendar, Your listing. This **renames Job 8’s “Requests” to “Enquiries”** (quotes, enquiries and proposals still live here). No sixth item. Venue accounts use the same five. Vendors stay $0. No payments are taken through the site.
6. A **private venue** (a couple’s own backyard, farm or unlisted property) is visible only to that couple. Its name, address and pin never appear in the public directory, the vendor tag picker, or another couple’s search. That couple’s distance chips use their pin. “Worked at my venue” / “Happy to work at your venue” may match a vendor’s tagged pin or address within **~200 m** without exposing the private address. Existing test still holds: a booked vendor must not expose another wedding’s exact venue location (`launch.security.test.ts`).

**Acceptance on every visual job.** 375 and 390: no horizontal scroll, tap targets ≥ 44px. Desktop ~1280: no overflow. Existing admin colours (see specs 01). Pills 44px tall on a phone. Structure and labels change; do not restyle the product.

---

## Job 10 — Venues table + tag picker — Launch

**Files:** new `apps/api/migrations/0059_venues.sql`; `packages/shared/src/directory.ts`; `apps/api/src/routes/vendorListings.ts` (or a small `venues.ts` mounted beside it); `apps/api/src/lib/directory.ts`; `apps/web/src/lib/api.ts`. Tests: `apps/api/test/directory.test.ts`.

**Model (D1):**
- `venues`: `id`, `name`, `suburb`, `address`, `region` (existing `REGIONS` slug), `lat`, `lon`, `visibility` (`public` default, or `private`), `wedding_id` (required when private), `slug` unique and only for public rows, `listing_id` nullable (claimed by a venue listing later), `created_at`, `updated_at`. Public de-dupe on `lower(trim(name)) + lower(trim(suburb))`. Private rows have no public slug and are not searchable except by that wedding.
- `vendor_venues`: `listing_id`, `venue_id`, `note` (short, optional), `created_at`. Unique `(listing_id, venue_id)`. Max **20** venues per listing. Vendors may tag **public** venues only. This is the “worked at” list (photos allowed).
- `vendor_venue_photos`: `id`, `listing_id`, `venue_id`, `r2_key`, `width`, `height`, `sort`, `created_at`. Files in **R2** (not D1 blobs). Max **6** photos per venue tag. JPEG/PNG/WebP only (no SVG), **4 MB** each.
- `vendor_venue_interests`: `listing_id`, `venue_id`, `created_at`. Unique `(listing_id, venue_id)`. Max **40**. Public venues only. This is the “would like to work at” list (no photos). A venue cannot sit on both lists; adding it to worked-at removes it from interests.

**Public picker (vendors, and the couple’s “search listed venues”):** type to search **public** venues (name or suburb). Vendors who need a new public place: “Add this venue” with name + suburb (region inferred or chosen). De-dupe before insert; if a match exists, use it. Lat/lng at launch: geocode name+suburb with the same OSM path the directory already uses, else the region centre. Say the distance is approximate when it is. A couple’s private “Add my own venue” (name, address, map pin) is Job 12 — do not invent a public listing from it.

**Acceptance:** Adding “Larkwood Estate, Lovedale” twice yields one public row. Search is case-insensitive and never returns a private venue. Flag off: picker and APIs are hidden; existing rows remain.

---

## Job 14 — Venues join as vendors; “worked here” on their page — Launch

**Files:** `Directory.tsx` (`VendorJoinPage`, `ListingForm`, `ListingPage`); `VENDOR_SEARCH.venue` already exists (`packages/shared/src/planner.ts`) — use it, do not add a parallel category. `VendorShell.tsx` stays on the five keys from Job 8, with the Job 5 label **Enquiries**.

**Behaviour:** A venue signs up the same way, category **Venues**. Same menu: Overview, Couples, Enquiries, Calendar, Your listing. Listing fields for this category: name, address + suburb, region, capacity (ceremony / reception, optional), hire from (reuse `priceFrom`), about, property photos (existing up to six). Hide “regions they travel to” and travel radius. On join, match or create a `venues` row and set `listing_id`. The public venue page is still `/vendors/:slug`, with **Vendors who’ve worked here**, then a quieter **Happy to work here** (Job 17) if anyone has nominated it. Empty worked-here: “Vendors who work here can add photos from this venue.” Omit the happy-to section if it is empty. Venues stay $0 to list.

**Acceptance:** A venue account has exactly five menu items, labelled Enquiries not Requests. A florist who tagged them appears in “Vendors who’ve worked here.” Join as Venues does not show travel regions. 375/390: section and request ≥ 44px, no horizontal scroll.

---

## Built in send-12 (notes)

- Migrations: main's highest was `0059_idempotency.sql`, so the schema is `0060_venues.sql` and the seed `0061_venues_seed.sql`.
- Seed: `tools/venues/build_seed.py` from `vendors/venues-seed-au.csv` (1,603 rows → 1,599 venues; 4 listed twice). The CSV is never committed (public repository); the seed keeps each enquiry email only as its SHA-256, for claim matching.
- Basic claim: a Venues sign-up is matched to an unclaimed venue by email, ABN, phone, website, then name (same state; same suburb or none on file), else a new public venue is made; its listing is attached either way.
- `email_suppression` is the one remove-me table for the platform (build-specs-04 Job 30's tender-board suppression uses it with its own `scope`).
- Not yet built: the R2 photo upload for a venue tag (the table is there), a couple's private venue (Job 12), geocoding new venues (they use the region centre, marked approximate).
