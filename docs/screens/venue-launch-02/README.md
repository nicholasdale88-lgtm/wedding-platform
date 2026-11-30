# The venue launch (send-16: build-specs-02 Jobs 17 to 21 and 24): 375, 390 and 1280

Taken by the Screens workflow (`apps/e2e/screens/venueLaunch.mjs`, branch `screens/venues2-after`) on a local build:
the vendor's side from the sample vendor account, the couple's side from a throwaway couple. Design changes: L1 to
L12 in `docs/DESIGN_DEVIATIONS.md`.

| Shot | What it shows |
|---|---|
| `after-vendor-enquiries-*` | Job 19: Enquiries grouped by stage with counts (a list on a phone, columns on a computer), 44px stage dropdowns |
| `after-vendor-lead-*` | Jobs 18 and 19: a quote request opened (type, venue, what they'd like, quote, deposit, follow-up, note) and its thread |
| `after-vendor-venues-*` | Job 17: Venues you've worked at and Venues you'd like to work at |
| `after-vendor-specials-*` | Job 20: a special (showing, until when, midweek), Edit, End now, Add a special |
| `after-vendor-expos-*` | Job 21: Expos you're attending, with the stand |
| `after-couple-find-vendors-*` | Jobs 17, 18 and 20: Plan → Vendors → Find vendors (kind, distance chips, Specials). This throwaway couple has no venue pin, so it shows the "add your venue's map pin" line; the groups (worked at, happy to, within N km), the Special tag and Request a quote are covered by the API tests |
| `after-couple-suggest-*` | Job 24: Suggest a vendor (internal only) |
| `after-couple-expo-settings-*` | Job 21: Settings → Wedding expos (in-app on, email off, home area, how far) |
