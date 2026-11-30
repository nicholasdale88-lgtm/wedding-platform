# Adding guests (send-18): 375, 390 and 1280

Taken by the Screens workflow (`apps/e2e/screens/addGuest.mjs`, branch `screens/addguest-after`) on a local build,
with a throwaway couple. Design changes: G1 to G3 in `docs/DESIGN_DEVIATIONS.md`.

| Shot | What it shows |
|---|---|
| `after-new-guest-*` | A new guest's sheet: on a phone, names, mobile, seats and email first; the rest under "More details" (closed) |
| `after-saved-*` | Once saved: "Add another guest" and "Done" along the bottom; the header kept its place (no jump) |
| `after-another-*` | Add another guest: a clean sheet for the next one, the first name focused (the group carried over) |
| `after-list-*` | Done: back to the guest list, both guests there |
| `after-existing-*` | A guest already on the list: More details open, as before |
