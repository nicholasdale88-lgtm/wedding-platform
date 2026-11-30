# Fixes to the phone menu (send-15, Sentinel's retest of 2fca840): before and after at 375, 390 and 1280

Taken by the Screens workflow (`apps/e2e/screens/phoneFixes.mjs`; `screens/phonefix-before` on main at 8ee4c42 and
`screens/phonefix-after2`, renamed to `after-*`) on a local build. Design changes: F1 to F4 in `docs/DESIGN_DEVIATIONS.md`.

| Shot | What it shows |
|---|---|
| `*-sample-settings-*` | 1: Settings in the sample. Before: back on Home. After: the read-only Settings card |
| `*-sample-home-*` | 2: the sample's bar. Before: along the bottom, over Next 3 things. After: at the top of the page on a phone |
| `*-sales-top-*`, `*-sales-menu-*` | 3: the front page on a phone. After: no Menu or Get started in the header; one bar along the bottom (Menu, A$87, Start your wedding); the menu rises from the bottom |
| `*-try-top-*`, `*-try-menu-*` | 3: /try on a phone. After: the same bar (Menu, Book your free trial), stepping aside at the form |
| `*-sample-invitation-extras-*`, `*-sample-guests-*`, `*-vendor-coming-up-*` | 4: Extras, the guest filters and the vendor's Coming up scrolled into view, clear of the bars; the guest tabs and filters 44px |
