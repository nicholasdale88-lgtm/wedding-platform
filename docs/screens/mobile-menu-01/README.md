# The phone menu (send-11, Jobs 26 to 28): before and after at 375, 390 and 1280

Taken by the Screens workflow (`apps/e2e/screens/mobileMenu.mjs`, branches `screens/mobmenu-before` on main at
b4524fd and `screens/mobmenu-after`) on a local build. The couple is a throwaway account with two events on it
(the wedding and an engagement party), signed up on the local API. Design changes: P1 to P5 in
`docs/DESIGN_DEVIATIONS.md`.

| Shot | What it shows |
|---|---|
| `*-admin-home-*` | Home. After: the tab bar along the bottom (Home, Guests, Invitation, Plan, More); no ☰ or ? at the top (Job 26) |
| `*-admin-more-*` | After: More, up from the bottom: the event switcher, Settings & Account, Help, Feedback & ideas, Sign out. Before: the menu sheet from the top |
| `*-admin-events-*` | The event switcher open: both events on the account, the current one ticked (Job 27) |
| `*-admin-second-event-*`, `*-admin-second-event-more-*` | After switching to the engagement party: still one menu, and More's switcher names the event you're in (Job 27) |
| `*-admin-guests-*` | Guests. After: Add guest in the bar just above the tab bar (Job 28) |
| `*-admin-invitation-*`, `*-admin-invitation-bottom-*` | The Invitation page. After: Preview in the bar above the tab bar; the bottom of the page ends clear of both bars |
| `*-admin-settings-*`, `*-admin-settings-bottom-*` | Settings, and the bottom of a long page (nothing under the bar) |
| `*-vendor-overview-*`, `*-vendor-more-*` | The sample vendor. After: Overview, Couples, Requests, Calendar, More along the bottom, no menu button at the top; More holds Your listing, Your look, Recommend us, See your page, Sign out (Job 28) |
| `*-sales-home-*`, `*-sales-scrolled-*`, `*-sales-menu-*` | The front page. After: once the hero has scrolled away, the Start bar (A$87 paid once, Start your wedding) along the bottom; the Menu sheet rises from the bottom (Job 28) |

At 1280 the after shots match the before shots pixel for pixel, except two things that change on every run:
the Invitation page's QR code (each run signs up a new wedding) and the front page's live sample.

## send-12: the vendor's and front page's menus switch at 760px (was 1024px and 640px)

Re-shot on branch `screens/mobmenu2-after` (`WIDTHS=375,390,760,1024 PARTS=vendor,sales`): `after-vendor-overview-*`
and `after-sales-home-*`, `after-sales-scrolled-*` at 375, 390, 760 and 1024. Under 760: the tab bar (vendor) and the
Menu sheet and Start bar (front page). At 760 and 1024: the vendor's sidebar and the front page's header links, so
no width is left without a menu (also checked by the smoke test at 759, 760, 1023 and 1024).
