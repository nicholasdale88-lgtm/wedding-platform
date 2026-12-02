# The Yes List — simplify build specs 07

One couple menu on the phone, a slim sidebar on the laptop, and a Home photo banner (Nick, 30 Nov 2026, Australia/Sydney). Approved at 6:31pm: “Yes, build the new navigation and photo banner as shown” (`/workspace/yeslist/ux/nav-onebar-v6.pdf`, including the two earlier proposals: the event switch lives only in More, and Seating shows Auto-seat plus a Plan options menu). Four new launch jobs (48–51) for Forge. Do not repeat Jobs 1–47 in `build-specs-01.md` through `build-specs-06.md`.

Confirm every file name on current `main` before editing. The box copy of the repo lags (the nav spec noted a 20 Nov tree; this checkout may still predate later migrations and some live shell work). Live chrome was measured on https://wedding-platform-nd.pages.dev (Harriet & Theo sample) on 30 Nov 2026. Marked paths below are from that measurement and from the lagged tree — **confirm on main**.

**Drawings and art (sources of truth).**

- Approved PDF: `/workspace/yeslist/ux/nav-onebar-v6.pdf` (keep v5). Pages 1–2 are the phone and laptop chrome; page 3 is the Home banner.
- Written nav spec: `nav-onebar-content-v3.md` in this folder (phone and laptop chrome). The two questions at the end of that file are **approved**, not proposals.
- Home banner art: `/workspace/yeslist/gfx/hero-banner-final/` — `art-spec-for-claude-code.md`, `reference-1280.png`, `reference-390.png`. This art spec is the source of truth for **gradients, the ivory texture and SVG tile, the pencil icon, the name lockup sizes, and the meta/bar sizes**. Use those exact values, not the looser figures in the v6 brief. Mockups in the PDF and the reference PNGs are layout only; final overlay tuning may still be swapped later by Juniper via Claude, but **build to the art-spec values now**.

**Every job, no exceptions**

1. Additive only. Log each design change in `docs/DESIGN_DEVIATIONS.md` (draft entries are at the end of this file). Respect `CLAUDE.md` / `DESIGN_LOCK.md`. The Sophie & Nicholas invitation stays exactly as it is.
2. Hidden behind platform flags, **default off**. `oneBarNav` covers Jobs 48–50 (phone chrome, laptop chrome, and the Seating first screen) and switches them together. `homeBannerPhoto` covers Job 51. Turn both **on** for the Harriet & Theo sample and for Nick’s wedding (Sophie & Nicholas, tenant #1). Switching a flag off hides the new UI only; data is kept, and today’s chrome / today’s Home cover return.
3. Nothing is deleted. Features that move (Ask, the event switch, Settings, Help, Sign out, Messages, days-to-go, seating stage / Versions / Saved / Publish) stay reachable in More or in Plan options.
4. Push to `main` only after typecheck, tests and the **release gate** pass. No fake was-price, no strikethrough, no “most popular” or “hurry.” The wedding’s own “N days” line on Home is a real date, not a sales countdown — keep it.
5. Phone first: 375 and 390. Nothing under 44px. No horizontal scroll at **375, 390, 760, 1280 or 1440** (`scrollWidth <= clientWidth`). No layout shift when chrome hides, a photo loads, or the keyboard opens. Do not restyle vendor or sales screens, and do not share this couple sidebar with them.

**Acceptance on every visual job.** 375 and 390: no horizontal scroll, tap targets ≥ 44px. 760, 1280 and 1440: no overflow. Couple admin colours follow the wedding’s look (`--adm-*`), as today. Default / House tokens include ink `#3a2532`, accent `#7a3b4f`, card `#fbf8f0`, gold `#a8834a`. Do not hard-code the typography green `#33402f` over a plum wedding (Nick rejected that in the v3 sidebar). Vendor, sales, public guest invitation pages, and the Sophie & Nicholas invitation are unchanged.

**Breakpoint (unchanged).** Existing couple split: phone below 760px (`max-width: 759px`); laptop from 760px up. Do not add a new split. Vendor stays 276px sidebar from 1024px up, with its own bottom bar below that (Job 28). Sales stays header links from 640px up, no sidebar.

**Ship order.** 48 and 49 together (one flag, both sizes). 50 in the same change or immediately after (same flag; the Seating first screen is part of the approved nav). 51 can ship in the same pull request or straight after, behind `homeBannerPhoto`. Nothing goes out until typecheck, tests and the release gate pass.

---

## Job 48 — Couple navigation, phone (below 760px) — Launch

**Why launch.** On the live sample (390 × 844, 30 Nov) the phone has a menu at the top and a menu at the bottom. The top bar is 65px (wax seal and names). The bottom bar is 56px, five tabs: Home, Guests, Invitation, Plan, More — the right place to move around. Together they are 121px, 14% of the screen. A 78 × 44 floating Ask chip covers page actions (Seating PDF, the first guest name, “Next 3 things”, the dessert field). A ← Home control (91 × 40, short of 44) sits under the top bar on every page except Home, even though Home is already in the bottom bar. Guest list / Meals & allergies / Seating is a second row of tabs only 35px tall. On Seating the floor plan starts 883px down — below the first screen (Job 50).

**Files (confirm on main):** `apps/web/src/admin/Shell.tsx` (phone branch only in this job: today’s sticky names header, `HeaderSeal` at 44px, `BackBar` — live label “← Home”, `MoreSheet`, `EventSwitcher` in the phone header when there are two or more events, `AskAnywhere` placement); the shipped Job 26 bar `apps/web/src/lib/BottomTabBar.tsx` (live: `<nav aria-label="Admin">`, `fixed bottom-0`, five 78 × 56 tabs — confirm the name; the nav spec first guessed `apps/web/src/ui/TabBar.tsx`); `apps/web/src/admin/GuestPlanning.tsx` (`GuestPlanningBar`, `aria-label="Guest planning"`); `apps/web/src/admin/ui.tsx` (`subNavCls`, `tabCls` — live tabs are 35px); `apps/web/src/admin/AskAnywhere.tsx`; `apps/web/src/try/DemoBar.tsx`; `apps/web/src/admin/Guests.tsx` (keep Add guest as the one sticky page action). Platform flag `oneBarNav` (same store as `tenderBoard` / `partnersPage` on main — confirm). Tests for the couple phone shell (e.g. admin shell / login tests). Do not change the laptop branch here (Job 49) except that both sizes must read the same flag.

**Where it lives.** Couple admin only, `max-width: 759px`. Public guest invite pages (`/demo`, guest routes) get no title-bar change and no new bar. Vendor and sales are unchanged.

**What to build.** When `oneBarNav` is on:

1. **The five-tab bottom bar is the only app menu.** Keep the shipped Job 26 bar: Home, Guests, Invitation, Plan, More; each 78 × 56 at 390 (full width ÷ 5 at 375); icon plus label; bar height 56px plus `padding-bottom: env(safe-area-inset-bottom)`; hairline `#e2d7bc` (or `--adm-line`) on top; background `--adm-card` / `#fbf8f0` or `--adm-bg` / `#f6f0e2`; labels `--adm-muted` / `#5b6a52`; active uses more than colour (today’s 3px accent on top plus heavier weight, `--adm-ink`); `aria-current="page"` on the active tab. If you touch this file, the suggested label is `aria-label="Your wedding"` (live is `"Admin"`); do not change the five tabs or the vendor bar. The bar stays put as you scroll. **It already hides when the keyboard is open** (`visualViewport` shrink or focus on `input, textarea, select`) — keep that. Sheets still rise from the bottom, above the tab bar (and above the sample banner when it is there).

2. **Replace the sticky names header with a slim title bar, 52px plus `env(safe-area-inset-top)`.** It names the page; it is not a second menu. Background is today’s header treatment: `--adm-ink` plus the existing `SIDE` wash (light from the top, deepening down) — plum on Harriet & Theo / House (`#3a2532`), not a hard-coded green. Cream text `#f3ecd6`. At 390, with a 0 safe-area in the drawings: bar y 0, height 52, width 390. Left: wax seal 44 × 44 at x 12, y 4 (reuse `HeaderSeal` at `px={44}`; it is a mark of whose wedding this is, not a new avatar; changing the seal still happens in Invitation). Centre: the page title, one line, cream. Right: Ask icon 44 × 44 at x 334, y 4, the same sparkle as today, no word on the icon, accessible name **Ask**. No couple names in this bar (they move into More). No event-switch label in this bar.

   **Titles:** **Home** on Home; **Guest list**, **Meals & allergies** or **Seating** on those three pages (the Guests tab stays lit for all three); **Invitation** on Invitation; **Plan** on Plan; the page name on anything opened from More (Settings, Help, Messages). Drop the “THE WEDDING · SEATING” label; the title already says Seating.

3. **Hide on scroll down, show on scroll up.** The 52px bar translates away when the couple scrolls down (after a small threshold, ~8–16px, and not at `scrollTop === 0`) and returns as soon as they scroll up. It **never hides completely under the camera notch**: a strip in the bar’s colour, height `env(safe-area-inset-top)`, stays at the top. It does **not** hide while a sheet is open or while the keyboard is out. Hiding must not cause a layout jump (the bar is overlay / sticky; content padding accounts for 52px + safe-area when the bar is shown, and the reserved space may collapse only with the same transform, not a height animation that shoves the page).

4. **Remove ← Home** (`BackBar` on couple phone pages). The bottom bar already has Home. Do not delete the component if other sizes or flows still use it; hide it on the couple phone shell when the flag is on.

5. **Ask moves into the title-bar icon.** Remove the floating Ask chip (`AskAnywhere` fixed 78 × 44) from couple phone pages when the flag is on. The title-bar icon opens the same Ask dialog. Ask is also a 44px (or taller) row in More, so it is still findable if the title has scrolled away. Both open the same panel.

6. **Guest list / Meals & allergies / Seating become one segmented row under the title**, and only on those three pages. Height of the row: 48px, with each segment **44px** tall (today’s `tabCls` is 35px — raise it). At 390: width 358 at x 16, tint `--adm-tint` / `#efe7d3` / `#f3ecd6`, rounded, as today. Active segment uses ink/plum fill and cream label, not colour alone. `aria-label="Guest planning"` stays. Home, Invitation, Plan, Settings, Help and Messages have **no** second row. Reuse `GuestPlanningBar`; do not add a sixth app tab.

7. **More** keeps what it has today and adds what the title no longer holds. Rows 44px or taller (today’s More rows are already 52px — keep that). Contents:

   - The couple’s names (script, as today).
   - **Ask** (opens the same dialog as the title icon).
   - **Event switch**, only when there are **two or more** events (approved). Remove the compact `EventSwitcher` from the phone title / header. If they have one event, show no switcher anywhere on the phone. Do not add a short event label in the title bar.
   - Settings & Account, Help, Sign out, Messages — do not drop these.
   - Keep today’s extra tool rows that already live in More (Texts, Photos, Wedding party when flagged; Feedback & ideas on a real wedding). Do not add a sixth bottom tab for any of them.

8. **Keyboard and forms.** When a field is focused, the bottom bar hides so the keyboard has room; the title bar stays (and does not hide-on-scroll while the keyboard is out). The focused field scrolls into view below the title and above the keyboard. Do not cover inputs.

9. **The sample banner is not a menu.** It stays on the sample only (`DemoBar`), 60px, above the bottom bar (live: y 728 at 390 × 844). It must not cover page actions (Add guest, Auto-seat). Keep Job 28’s bottom action slot above the banner and the tab bar. A real wedding has only the title bar and the bottom bar as fixed chrome: **52 + 56 = 108px, 13% of 844**, or **52 + 48 + 56 = 156px (18%)** on the three Guest pages when the tab row is showing. The sample’s extra 60px is sample-only.

**Flag off.** Today’s sticky names header, ← Home, floating Ask chip, 35px guest tabs, and header event switch (when there are two or more events) return. The five-tab bottom bar from Job 26 stays (it is already live). No data is lost.

**Acceptance.**

- At 375 and 390, flag on, signed-in couple: one bottom bar (five tabs, each ≥ 44 × 44, 56px + safe-area); no hamburger; no top menu sheet; no ← Home; no floating Ask chip; title bar 52px + safe-area with 44 × 44 seal, page title, and 44 × 44 Ask icon; `scrollWidth <= clientWidth`; no control under 44px.
- Title bar hides on scroll down and returns on scroll up; a safe-area strip in the bar colour remains; it does not hide with a sheet open or with the keyboard out; showing/hiding does not shove the page.
- Keyboard open: bottom bar hidden, title bar visible, focused field not covered.
- Guest segmented row only on Guest list, Meals & allergies and Seating; 48px row, 44px segments; Guests tab stays lit on all three. No second row on Home, Invitation, Plan, Settings, Help, Messages.
- More includes names, Ask, Settings & Account, Help, Sign out, Messages; event switch only if there are two or more events, and not in the title bar. Sample banner does not cover Add guest or Auto-seat.
- At 760px and above, this job does not remove or restyle the sidebar (Job 49). Public invites, vendor and sales layouts are unchanged. Sophie & Nicholas invitation unchanged.
- Flag off: today’s phone chrome returns. Tests cover flag on/off, keyboard hide, and the guest-row visibility rule.

**Risks / out of scope.** Do not rebuild Job 26’s tab set. Do not add a second bottom menu for seating tools (Job 50). Do not put the event switch in the title. Laptop sidebar is Job 49. Home banner is Job 51. Do not restyle the product beyond this chrome.

---

## Job 49 — Couple navigation, laptop (from 760px up) — Launch

**Why launch.** Today’s laptop already has a left sidebar and no top app bar, but the sidebar is packed and the page sits left of centre. Measured at 1280 × 800 (same sample, 30 Nov): sidebar **236px**, `--adm-ink` with the `SIDE` wash, wax seal **60 × 60**, names in `font-script` (Pinyon Script) at **30px**, then Home, Guests (with a badge), Messages nested at 36px (short of 44), Invitation, Plan, and Settings as a sixth item; footer “110 days to go”, Help (live hit area was 25px wide on the early measure; the tree now uses min-h 44), Sign out. Content starts at x 284 (236 + 48), inner column 948px (`max-width: 1180` never applies at 1280). ← Home (91 × 40) sits in the page. Guest tabs are 35px. Ask is a 78 × 44 chip fixed at (1186, 660), on the Rules card on Seating and near “Next 3 things” on Home.

**Files (confirm on main):** `apps/web/src/admin/Shell.tsx` (laptop branch: `grid-cols-[236px_minmax(0,1fr)]`, `HeaderSeal` at `px={60}`, names `font-script text-[30px]`, `SideNav`, sidebar footer, `EventSwitcher` in the sidebar header, `BackBar`, main `px-[clamp(20px,4vw,48px)]` and inner `max-w-[1180px] mx-auto`); `apps/web/src/admin/GuestPlanning.tsx` / `ui.tsx` (same tab-row raise as Job 48, both sizes); `apps/web/src/admin/AskAnywhere.tsx`; `apps/web/src/try/DemoBar.tsx` (`beside` on a computer — after, the banner starts at the content edge, x 168 at 1280, not over the sidebar); a More panel/flyout from the sidebar More item (new, or extend `MoreSheet` for this size). Same `oneBarNav` flag as Job 48. Tests for the laptop shell at 760, 1280 and 1440.

**Where it lives.** Couple admin only, `min-width: 760px`. Vendor computer sidebar (276px from 1024px) and the sales header are **not** this work and must not be redrawn or reused as a pattern. Public guest pages are unchanged.

**What to build.** When `oneBarNav` is on:

1. **Sidebar 168px** (not 88, and not 236). 168 frees 68px from today’s bar and is still wide enough for the seal and the script names. Sticky, full height. Background stays **today’s sidebar colour and wash**: `bg-[var(--adm-ink)]` plus the existing `SIDE` gradient (`radial-gradient(420px 260px at 20% -40px, rgba(255,240,225,.16), transparent 70%), linear-gradient(180deg, transparent, rgba(0,0,0,.22))` — confirm on main). On Harriet & Theo and on the House look that ink is plum (`#3a2532` and the darker downward wash). **Do not replace it with `#33402f`.** Cream text `#f3ecd6`. A quiet gold hairline on the right may stay (`rgba(214,183,128,.4)` as today, or `#a8834a` at low opacity).

2. **At the top: the larger wax seal and the couple’s names, in the same size and script as today** (approved v4/v6 fix; do not use the 44px seal from the earlier v3 laptop drawing). Seal: `HeaderSeal` at **`px={60}`**, 60 × 60, with 16px padding on the top and sides (inner width 136px). Under the seal: the names in the same `font-script` / Pinyon Script as today, **30px**, cream, line-height ~1.15, one line if they fit (“Harriet & Theo”; on Nick’s wedding, “Sophie & Nicholas”), two short lines if needed. The seal and the names **stay in the sidebar** on the laptop; they do not move into More. Changing the seal still happens in Invitation (today’s seal link).

3. **Then the same five items as the phone**, icon plus label, in this order: **Home, Guests, Invitation, Plan, More**. Each item is full width (168px) and **at least 44px** tall. Items start about 120–140px down (under the 60px seal and the names). Reuse the phone tab icons. A small count may sit on Guests. **No nested Messages** under Guests (36px today — that row moves into More). **No sixth Settings item** in the sidebar. **No “110 days to go”, Help, or Sign out** in the sidebar footer — those move into More.

   **Active:** a 3px cream/gold accent on the left, a slightly heavier weight, and a soft tint `rgba(243,236,214,.1)` — not colour alone. (Do not keep today’s inverted “cream pill / ink text” as the only active treatment if it fights the slim bar; the approved after-drawings use the left accent.) Quiet labels use cream at lower contrast (`#cfd8bb`). `aria-current="page"`; `<nav aria-label="Your wedding">` (or keep `"Admin"` if you must, but be consistent with Job 48).

4. **No top bar** across the window. No ← Home in the page. No “THE WEDDING · …” label.

5. **Content sits in a centred 960px column** in the space beside the sidebar, with equal gutters. Replace `grid-cols-[236px_minmax(0,1fr)]` with `grid-cols-[168px_minmax(0,1fr)]` and replace `max-w-[1180px]` with `max-w-[960px] mx-auto`.

   | Viewport | Remaining | Gutters | Column |
   | --- | --- | --- | --- |
   | 1280 | 1112 (1280 − 168) | 76 | 960 |
   | 1440 | 1272 | 156 | 960 |
   | 760 (narrowest laptop) | 592 | 24 | 544 (the max-width does not force a wider page) |

6. **A 48px in-column title row** (not a window-wide top bar): page name on the left, Ask icon 44 × 44 on the right (sparkle only, accessible name **Ask**). Titles use the same words as the phone. On Home, the art spec sets the title in Cormorant Garamond 500, 26px — use that for this row. The row stays as you scroll (sticky at the top of the content column; there is no notch on a laptop). No floating Ask chip; the icon opens the same Ask dialog, and Ask is also a row in More.

7. **Guest list / Meals & allergies / Seating** sit directly under the title row, only on those three pages, 48px row with 44px segments, same look as the phone. Guests stays lit in the sidebar for all three. No second row on other pages.

8. **More** opens a panel (about 320px) from the More item — a flyout or popover anchored to More, not a second sidebar. Rows 44px or taller. Contents: Settings & Account, Help, Sign out, Messages, Ask, days-to-go, and the **event switch only when there are two or more events** (approved). It does **not** hold the names or the seal on the laptop. Remove `EventSwitcher` from the sidebar header; if they have one event, show no switcher on the laptop either. Do not drop Messages, Settings & Account, Help, or Sign out. Keep Feedback & ideas on a real wedding if it is there today.

9. **Sample banner** stays on the sample only, 60px, at the bottom of the content area (y 740 at 1280 × 800). It starts at **x 168** so it does not cover the sidebar, and it must not cover Auto-seat. Keep padding so Auto-seat and Add guest sit above it.

**Flag off.** Today’s 236px sidebar (seal, names, six items, nested Messages, days-to-go, Help, Sign out), 1180px left-aligned column, ← Home, floating Ask, and 35px guest tabs return. No data is lost. Phone and laptop switch together.

**Acceptance.**

- At 760, 1280 and 1440, flag on: sidebar is 168px (measured), with the 60 × 60 seal and script names (30px Pinyon / `font-script`, cream) at the top, then five icon-plus-label items each ≥ 44px; no top bar; no ← Home; no floating Ask chip; no Settings / Help / Sign out / days-to-go / Messages in the slim sidebar; `scrollWidth <= clientWidth`; no control under 44px.
- Sidebar colour matches today’s `--adm-ink` + `SIDE` wash on the same wedding (plum on Harriet & Theo, not `#33402f`).
- Content column is `max-width: 960px`, centred with equal gutters (76px at 1280, 156px at 1440, 24px at 760 with a 544px column). Title row 48px in that column, Ask 44 × 44 on the right, sticky as the page scrolls.
- Guest segmented row under the title on those three pages only, 44px segments; Guests remains the active sidebar item.
- More opens a ~320px panel with Settings & Account, Help, Sign out, Messages, Ask, days-to-go, and the event switch only when there are two or more events. Seal and names are not in this panel.
- Sample banner starts at x 168 at 1280 and does not cover Auto-seat or the sidebar.
- Vendor sidebar, sales header, public invites, and the Sophie & Nicholas invitation are unchanged.
- Flag off: today’s laptop chrome returns. Tests cover 760 / 1280 / 1440, flag on/off, and the column widths in the table above.

**Risks / out of scope.** Do not build an 88px icon-only bar. Do not share this 168px sidebar with vendor or sales. Do not restyle page content except to centre it and to host the title row. Seating first-screen tools are Job 50. Home banner is Job 51.

---

## Job 50 — Seating: Auto-seat and a Plan options menu — Launch

**Why launch.** On the live phone (390 × 844, 30 Nov) Versions, Saved, Publish, the stage stepper, Auto-seat and the room tools stack under the header and the guest tabs, so the floor plan only starts **883px down** — below the first screen. At 375, Publish wraps and Ask covers “Change seat allocation.” On a laptop the plan is already mid-page, but that same tool stack still fills the top. Nick approved (30 Nov, 6:31pm): Auto-seat is the one main button, and Stage, Versions, Saved and Publish live in a Plan options menu, so the floor plan shows on the first screen at 390 × 844.

**Files (confirm on main):** `apps/web/src/admin/seating/Seating.tsx` (Versions / Save / Publish row, Auto-seat, first-screen stack); `apps/web/src/admin/seating/SeatStage.tsx` (`StageBar`); Job 29’s seating More / tools if that work has already landed on main (tables, room, share, rules — do not undo it). Same `oneBarNav` flag as Jobs 48–49: this first-screen change ships with the new chrome. Tests for the seating page at 375 / 390 / 1280.

**Where it lives.** Couple Seating only (Guest planning). Guest-facing seating views are unchanged.

**What to build.** When `oneBarNav` is on:

1. **The first screen** (under the Job 48/49 title and, on these pages, the 48px guest segmented row) is a short status, the floor plan, Auto-seat, and Plan options. No Versions, Saved, Publish, stage stepper, or mode buttons on the first screen.

2. **Status** (keep it visible, quiet): a heading like “33 of 48 guests seated”, then “7 tables · 10 coming without a seat” and “Not published yet.” (Use the live counts and the existing published / draft wording.) On the phone drawing, this block starts at y 108 and the **floor plan starts by y 170**, remaining visible above the Auto-seat row (about y 672 at 390 × 844, just above the sample banner). At 390 × 844 the plan must be on the first screen. At 375 the same is true; Publish must not wrap across the first screen because it is no longer on it.

3. **Auto-seat is the one main button**, 44px tall, wine/plum (`--adm-ink` / accent as today’s primary seating button), label **Auto-seat** (keep today’s more specific labels — “Auto-seat everyone invited”, “Fill gaps with auto-seat”, “Auto-seat the rest” — inside the flow or as the button label if there is only one action; do not add a second primary). On the phone it sits just above the sample banner / bottom action slot and must not cover the last tables. On the laptop it sits in the first screen with the plan, not under a stack of toolbars.

4. **Plan options** is a single 44 × 44 control beside Auto-seat, quieter (not a second primary, not a second bottom bar). **Do not call it More** — the app bar already has More. **Do not add a five-button seating bar at the bottom.** On a phone it opens a **sheet**; on a laptop, a **dropdown**. Inside: **Stage** (About this stage, and the manual stage select: Concept plan / Draft → Replies coming in → Final → Published — today’s `StageBar` contents), **Versions** (save as a version, view, rename, delete, make current), **Saved** / manual Save seating (autosave stays; the first screen does not need a persistent “Saved ✓” button), and **Publish** (today’s publish / publish-again copy). If Job 29 already filed some of these under a seating More group, wire Plan options to those same actions rather than inventing a second, differently named pile. Do not delete the engines (`SeatChecks`, `useSeatRules`, `@wp/shared` seat rules, version and publish APIs).

5. **Add table** is not a second main button on the first screen (Nick approved Auto-seat + Plan options only). It stays in the existing seating tools / Job 29 More / the add-table sheet, not beside Auto-seat.

6. Jobs 48–49 already remove ← Home, the floating Ask chip, and the “THE WEDDING · …” label from this page. Do not put them back.

**Flag off.** Today’s first-screen tool stack returns (stage bar, Versions, Saved, Publish on the page). Plans, versions and publish state are kept.

**Acceptance.**

- Flag on, Seating at 390 × 844 and at 375 × 844: after the title (52px) and the guest row (48px) and the short status, the floor plan is visible in the first screen (it must not start at 883px or otherwise below the fold). Auto-seat is the one main 44px button. A 44 × 44 Plan options control sits beside it. No stage stepper, Versions, Saved or Publish on the first screen. Plan options opens a sheet; those four areas are all reachable from it and still work (stage change, save version, manual save, publish). `scrollWidth <= clientWidth`. No control under 44px. Sample banner / Ask do not cover Auto-seat.
- Flag on, 1280 × 800: the same first-screen rule (status, plan, Auto-seat, Plan options as a dropdown). No tool stack above the plan. No second menu of tools along the bottom.
- Guest-facing seating, vendor and sales are unchanged. Sophie & Nicholas invitation unchanged.
- Flag off: today’s Seating chrome returns; saved plans are intact. Tests cover first-screen visibility at 375/390, Plan options contents, and flag off.

**Risks / out of scope.** Do not rebuild the seating engine, the floor-plan canvas, or Job 29’s table / room / share / rules tools. Do not add thumb-zone work already covered by Job 28 except to keep Auto-seat clear of the sample banner and the tab bar.

---

## Job 51 — Home photo banner — Launch

**Why launch.** Nick picked banner Concept 1 (the couple’s own photo) on 30 Nov at 6:19pm, then asked that this photo be separate from the invitation photo, with a Change / Edit control on the banner and a Settings row. He approved the build at 6:31pm as shown on page 3 of `nav-onebar-v6.pdf`. Today’s Home cover is a generated envelope still (`envelopeClose` in `Overview.tsx`) with the names and a replies bar in the text column — it is not a couple-uploaded photo, and it is not this banner.

**Files (confirm on main):**

- New migration after the latest on main (box tree still ends at `0061_venues_seed.sql`; Jobs 30–37 may already have added `0064`–`0068` or later on main). Confirm the next number. Add a nullable `home_banner_key` (TEXT) on `wedding`. **Do not reuse `hero_key`** (already on `wedding` from `0001_init.sql` — invitation / existing hero). Optional: a small R2 key convention, e.g. `w/{wid}/home-banner/{id}.jpg`.
- `apps/api/src/db/schema.ts`; couple upload / delete / authenticated-get routes (new, or a tight sibling of `apps/api/src/routes/photos.ts`); `apps/api/src/lib/security.ts` (`bodyLimitFor` must include the new path; add e.g. `MAX_HOME_BANNER = 10 * 1024 * 1024`); `apps/api/src/lib/images.ts` (`imageType` already detects JPEG, PNG, HEIC); `apps/api/src/photos/store.ts` (reuse `env.MEDIA.put` / `get` / `delete` — bucket `media`, `wrangler.toml`).
- `apps/web/src/admin/Overview.tsx` (replace the envelope still with this banner when the flag is on; do not delete `envelopeClose`); `apps/web/src/admin/settings/Settings.tsx` / `Account.tsx` (new 56px row); `apps/web/src/lib/api.ts`; `apps/web/src/lib/shrinkFile.ts` (reuse or add a banner-sized shrink; do not route this file through the 1.5 MB quote cap).
- Art files from `/workspace/yeslist/gfx/hero-banner-final/art-spec-for-claude-code.md`: `themes/_shared/paper-fibre.svg` (240 × 240, under 6 KB) and `icons/edit-pencil.svg` (`viewBox="0 0 24 24"`). Confirm the folder on main (likely under `apps/web`).
- Platform flag `homeBannerPhoto`, default off; on for the sample and for Nick’s wedding. Tests in `apps/api/test/` (upload types, 10 MB reject, auth, delete) and a Home / Settings UI test. Playwright shots as in Acceptance.

**Where it lives.** Couple Home only, plus one Settings row. Guests never see this photo. The invitation photo, envelope, and seal are unchanged.

**Source of truth for the art.** Use the exact values in `/workspace/yeslist/gfx/hero-banner-final/art-spec-for-claude-code.md`. Layout (Change photo, ivory default, Settings row, laptop hover vs phone always-visible pencil) follows page 3 of `nav-onebar-v6.pdf` and the notes below. Final overlay tuning may be swapped later by Juniper via Claude; build to these values now.

**Tokens (art spec).** Plum `#3a2532` (ink and scrim), plum-mid `#7a3b4f` (accents, bar fill on ivory), ivory `#fbf8f0`, gold `#a8834a` (hairline only). Fonts: Pinyon Script (names), Cormorant Garamond 500 (meta), DM Sans (UI).

**What to build.** When `homeBannerPhoto` is on:

1. **A couple-only Home banner photo, separate from the invitation photo.** Stored in `home_banner_key` (or the confirmed column) and in R2 under the existing `MEDIA` binding. One photo per wedding (replace in place on a new upload). It is not `hero_key`, not invitation cover media, and not the generated envelope still.

2. **Upload endpoint.** Couple-auth only (signed-in member of that wedding). `POST` (and `DELETE` or a reset) under `/api/a/w/:wid/…` — confirm the exact path on main and add it to `bodyLimitFor`. Accept **JPEG, PNG or HEIC**, **max 10 MB** (declared and actual). Refuse any other type from the first bytes (`imageType`), with a plain error. Never a public, unauthenticated URL; do not serve this object on guest or vendor routes. A `GET` for the bytes or a short-lived authenticated URL must require the same couple session (or a signed same-origin route that checks the session). `Cache-Control: private`. Resize for fast loading, server-side and/or client-side (reuse `shrinkFile` / a banner variant, and/or a Worker resize): longest edge about **2400px**, JPEG (or WebP) after a HEIC convert, sharp enough at 1440. If the browser cannot read a HEIC, the server still must. Duplicate taps do not double-store. Overwrite or delete the previous R2 object on replace or reset.

3. **Delete / reset.** From the same picker or from the Settings row: a plain **Remove photo** (or “Use the plain banner”) that clears `home_banner_key`, deletes the R2 object, and returns the ivory default. Confirm before deleting.

4. **Banner layout.** Full-bleed photo inside the banner, `object-fit: cover`. Default `object-position`: **laptop `58% 42%`, phone `50% 35%`** (art spec; tuned for the sample lookout crop — use these values, not a generic centre). Reserve the banner’s height so the page does not jump while the image loads.

   - **Laptop:** the banner is **960 × 220** with **22px** radius, under the 48px “Home” title row (Cormorant 500, 26px). It fills the 960px column, not the window.
   - **Phone (390):** the banner is **350 wide inside 20px margins**, **at most 300 tall**, with **18px** radius. At 375: 20px margins, width 335, same max height and radius. No horizontal overflow.

5. **Plum overlay gradient (CSS, no image)** — exact art-spec values:

   - Laptop, from the left: `linear-gradient(90deg, #3a2532 0%, rgba(58,37,50,.92) 36%, rgba(58,37,50,.70) 52%, rgba(58,37,50,.28) 70%, rgba(58,37,50,0) 82%)`.
   - Phone, from the bottom: `linear-gradient(0deg, #3a2532 0%, rgba(58,37,50,.92) 30%, rgba(58,37,50,.70) 48%, rgba(58,37,50,.28) 68%, rgba(58,37,50,0) 82%)`.

   Text sits on the scrim (left on laptop, bottom on phone), never on the bright, un-scrubbed part of the photo. Ivory text on the scrim must reach **at least 4.5:1** contrast; check the lightest photo in seed media.

6. **Script name lockup** — exact art-spec values. Live text, no baked image, so any couple’s names work. “Harriet & Theo” (or the couple’s first names) in **Pinyon Script**, **laptop 52px** and **phone 40px**, line-height **1.05**, ivory on the photo and plum `#3a2532` on the no-photo default. The ampersand is the same script at **0.8** size with a small optical lift. If the names are longer than **22 characters**, step down to **44px** on laptop and **34px** on phone.

   **Meta line:** “N days · date · venue” (e.g. “110 days · 18 Nov 2027 · Glenworth Valley”) in **Cormorant Garamond 500**, **16px** on laptop and **14px** on phone, letter-spacing **.02em**. Date in Australian form (`en-AU`, e.g. `18 Nov 2027`). Venue is the event’s venue name. If days-to-go or venue is missing, omit that segment and the extra `·`.

   **Replies bar:** **6px** tall and **220px** wide (phone **100% up to 220**), radius **99**. On the photo: track `rgba(251,248,240,.22)`, fill `#fbf8f0`. It sits under the meta line and never over the bright part of the photo. On the ivory default, use the `.on-ivory` treatment: track at a low plum opacity, fill **plum-mid `#7a3b4f`**. Fill width is replies / guests, same count as today’s Home bar.

7. **Ivory no-photo default** — exact art-spec values. Background `#fbf8f0` with an inset 1px border `rgba(58,37,50,.10)`. Soft tonal texture: `radial-gradient(120% 80% at 0% 100%, rgba(122,59,79,.10), transparent 55%), radial-gradient(90% 70% at 100% 0%, rgba(58,37,50,.07), transparent 50%)`. Add a seamless paper-fibre SVG tile at `themes/_shared/paper-fibre.svg` (**240 × 240**, under **6 KB**) at **35% opacity** with `mix-blend-mode: multiply`. Names, meta and bar as above, plum on ivory. One **Add a photo** control, at least **44px** tall, as on v6 page 3 (plum / plum-mid pill on the ivory field). Label in **DM Sans 600, 15px**. This is the only primary action on the empty banner.

8. **Pencil edit button** — exact art-spec values. An ivory circle (`#fbf8f0`) **44 × 44** with shadow `0 2px 8px rgba(58,37,50,.18)`. The pencil glyph is **20px** on a **24px** grid, **1.5px** round-cap stroke in `#3a2532` (`currentColor`). File: `icons/edit-pencil.svg`, `viewBox="0 0 24 24"`. Position: **top right, 16px in**. Accessible name and tooltip: **Change photo**. Keyboard accessible (focus-visible ring).

   - **Laptop:** the button appears on **hover or focus only**. `prefers-reduced-motion: reduce` turns the hover fade off (it may show and hide without a fade, or stay visible on focus only — do not leave a fading animation on).
   - **Phone:** there is no hover, so the icon is **always visible**, still a 44 × 44 tap area.

   Both the pencil and Add a photo open the **same picker**. On a laptop: a file picker (and a drop target, “Drag a photo here, or Choose a file”, is fine). On a phone: the normal library / camera sheet (Photo library, Take a photo, Cancel). After a choice, the photo fills the banner with the crop above, and the pencil remains available to change it.

9. **Settings row.** Settings (the main / Your wedding view — confirm placement on main) gets a **Home banner photo** row, **56px** tall: thumbnail (or a plain ivory swatch if there is no photo), label **Home banner photo**, supporting line **Shown on your Home page**, and a **Change** control. The row is 56px; Change (and the row) opens the **same picker**. When a photo is set, Remove photo is available from this row or from the picker. Do not invent a second upload flow. The “Your details” row in the v6 drawing is only context; do not redesign Settings to match the drawing beyond this row.

10. **Today’s envelope still.** When the flag is on, Home uses this banner instead of the `envelopeClose` cover. Do not delete the helper. When the flag is off, today’s cover returns, even if `home_banner_key` is set.

**Flag off.** Today’s Home cover returns. The stored photo and the Settings row hide; the column and R2 object are kept. Invitation photos are untouched.

**Acceptance.**

- Flag on: Home shows this banner, not the envelope still. The photo is independent of the invitation photo (changing one does not change the other). Guests and signed-out requests cannot fetch the banner bytes (403/401). Vendors cannot fetch them.
- Upload: JPEG, PNG and HEIC up to 10 MB succeed (HEIC is converted); 10 MB + 1 and a non-image are refused with a plain error; unauthenticated and wrong-wedding requests are refused; replace overwrites; Remove photo returns the ivory default and deletes the object.
- **With a photo, 1280:** banner 960 × 220, 22px radius, left-to-right gradient as specified, lockup 52px Pinyon (44px if names > 22 characters), meta 16px Cormorant 500, 6 × 220px replies bar on the scrim, pencil 44 × 44 ivory circle 16px in, visible on hover or focus only, tooltip / `aria-label` “Change photo.” Ivory text contrast ≥ 4.5:1 against the scrim (check the lightest seed photo).
- **With a photo, 390 and 375:** banner 350 wide (335 at 375) inside 20px margins, at most 300 tall, 18px radius, bottom-up gradient as specified, lockup 40px Pinyon (34px if names > 22 characters), meta 14px, bar 6px and 100% up to 220, pencil always visible with a 44 × 44 target. No overflow.
- **No photo, all three widths:** ivory `#fbf8f0` default with the specified inset border, radial texture, and paper-fibre tile at 35% multiply; plum lockup / meta / `.on-ivory` bar; one Add a photo control ≥ 44px. Playwright screenshots at **1280, 390 and 375**, with a photo and with no photo, must match the art-spec / reference layout (not the rejected A/B envelope banners).
- Settings: 56px “Home banner photo” row; Change opens the same picker; thumbnail updates after upload or remove.
- `prefers-reduced-motion: reduce`: the hover fade on the laptop pencil is off.
- Nothing overflows at 375, 390, 760, 1280 or 1440; no layout shift on image load; no control under 44px.
- Flag off: today’s envelope cover is back; Settings row hidden; stored key kept. Sophie & Nicholas invitation, vendor and sales unchanged.

**Risks / out of scope.** Do not change the invitation photo, envelope, or seal. Do not make the banner public. Do not bake names into an image. A user-adjustable focal-point picker is out of scope; use the art-spec `object-position` values. Do not wait on later Juniper polish to ship these values. Do not reuse the 15 MB `MAX_PHOTO` guest-upload cap for this endpoint — this one is 10 MB.

---

## Already specced (do not rebuild here)

- Couple menu reduced to five places, Next 3 things, Coming up, feature toggles, plain words, invitation-first — Jobs 1–7 and 9.
- Couple phone bottom tab bar, double menu, thumb-zone, Ask / DemoBar covering actions — Jobs 26–28. Job 48 keeps that five-tab bar and removes the remaining top menu, ← Home, and the floating Ask chip.
- Seating editor tools (tables, room, share, rules, Done) — Job 29. Job 50 only clears the first screen and files Stage / Versions / Saved / Publish behind Plan options.
- Tender board, vendor board, availability, holistic launch fixes — Jobs 30–47.
- Guest-invite overlays, music pill, horizontal overflow, cream contrast, `prefers-reduced-motion` on invitations, `/admin` 401, footer wrap — `fix-specs-01.md`.

---

## Draft `docs/DESIGN_DEVIATIONS.md` entries

Log these as you ship (confirm the next # / send id on main). Status: approved by Nick, 30 Nov 2026, 6:31pm Australia/Sydney.

| # | Screen | What differs | Why | Status |
|---|---|---|---|---|
| (next) | Couple admin, phone (<760px) | The sticky names header, ← Home, and the floating Ask chip are replaced by a 52px page title bar (44px seal + page name + 44px Ask icon, hides on scroll down, safe-area strip stays) and the existing five-tab bottom bar as the only app menu. Guest planning tabs sit under the title on those three pages only and become 44px. More holds the names, Ask, and the event switch (only when there are two or more events), plus Settings & Account, Help, Sign out and Messages. | Jobs 48–50, `oneBarNav`. Nick, 30 Nov 6:31pm. | Approved |
| (next) | Couple admin, laptop (≥760px) | The 236px sidebar (seal, names, six items, nested Messages, days-to-go, Help, Sign out) becomes a 168px sidebar that keeps the 60px seal and the script names at the top, then the same five items (Home, Guests, Invitation, Plan, More) as icon plus label. More opens a panel for Settings, Help, Sign out, Messages, Ask, days-to-go and the event switch (not the names or the seal). There is no top bar. A 48px in-column title row holds the page name and Ask. Content is a centred 960px column. Guest planning tabs sit under the title and become 44px. | Jobs 48–50, `oneBarNav`. Nick, 30 Nov 6:31pm. | Approved |
| (next) | Couple Seating | Stage, Versions, Saved and Publish move into a Plan options menu (sheet on a phone, dropdown on a laptop). Auto-seat is the one main button, so the floor plan is on the first screen at 390 × 844. | Job 50, `oneBarNav`. Nick, 30 Nov 6:31pm. | Approved |
| (next) | Couple Home, and Settings | Today’s envelope still on Home is replaced (when flagged) by a couple-only Home banner photo, separate from the invitation photo: full-bleed image with the specified plum scrim, or a plain ivory default with Add a photo. A 44px pencil edits it (hover/focus on a laptop, always on a phone). Settings gains a 56px Home banner photo row. | Job 51, `homeBannerPhoto`. Nick, 30 Nov 6:31pm. Art: `hero-banner-final/art-spec-for-claude-code.md`. | Approved |

Vendor, sales, and the Sophie & Nicholas invitation are unchanged.

---

Ship 48 and 49 first (same flag, both sizes), then 50 if it is not in that change, then 51. Log deviations as you go.
