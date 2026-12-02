# Home banner, Concept 1 (photo): final art spec for Claude Code
Nick picked Concept 1 and approved the build on 30 Nov 2026. Claude Code makes the final art (Nick's rule: Claude does all visual work). The mockups beside this file (reference-1280.png, reference-390.png) are code-drawn references only. The layout is page 3 of /workspace/yeslist/ux/nav-onebar-v6.pdf. The Sophie & Nicholas invite and its locked themes stay untouched; log this work in docs/DESIGN_DEVIATIONS.md.

## Tokens
- Plum #3a2532 (ink and scrim), plum-mid #7a3b4f (accents, bar fill on ivory), ivory #fbf8f0, gold #a8834a (hairline only).
- Fonts: Pinyon Script (names), Cormorant Garamond 500 (meta), DM Sans (UI).

## Sizes
- Laptop: the banner is 960 x 220 with 22px radius, under a 48px "Home" title row (Cormorant 500, 26px).
- Phone (390): the banner is 350 wide inside 20px margins, at most 300 tall, with 18px radius.

## 1. Plum overlay gradient (CSS, no image)
- Laptop, from the left: `linear-gradient(90deg, #3a2532 0%, rgba(58,37,50,.92) 36%, rgba(58,37,50,.70) 52%, rgba(58,37,50,.28) 70%, rgba(58,37,50,0) 82%)`.
- Phone, from the bottom: `linear-gradient(0deg, #3a2532 0%, rgba(58,37,50,.92) 30%, rgba(58,37,50,.70) 48%, rgba(58,37,50,.28) 68%, rgba(58,37,50,0) 82%)`.
- Photo: `object-fit: cover`, laptop `object-position: 58% 42%`, phone `50% 35%`. Ivory text on the scrim must reach at least 4.5:1 contrast, so check the lightest photo in seed media.

## 2. Ivory no-photo default
- Background #fbf8f0 with an inset 1px border in rgba(58,37,50,.10).
- Soft tonal texture: `radial-gradient(120% 80% at 0% 100%, rgba(122,59,79,.10), transparent 55%), radial-gradient(90% 70% at 100% 0%, rgba(58,37,50,.07), transparent 50%)`. Claude adds a seamless paper-fibre SVG tile (`themes/_shared/paper-fibre.svg`, 240x240, under 6 KB) at 35% opacity with mix-blend multiply. The text goes plum on ivory, and the bar uses `.on-ivory`.
- An "Add a photo" link in DM Sans 600, 15px, plum-mid, with a 44px tap area.

## 3. Pencil edit icon (44 x 44)
- An ivory circle (#fbf8f0) 44 x 44 with a 0 2px 8px rgba(58,37,50,.18) shadow. The pencil glyph is 20px on a 24px grid, with a 1.5px round-cap stroke in #3a2532 (`currentColor`). File: `icons/edit-pencil.svg`, viewBox 0 0 24 24. On laptop it sits top-right at 16px inset and shows on hover or focus only; on phone it's always visible. It needs aria-label="Change photo".

## 4. Script name lockup
- "Harriet & Theo" in Pinyon Script, laptop 52px and phone 40px, line-height 1.05, ivory on the photo and plum on the no-photo default. The ampersand is the same script at 0.8 size with a small optical lift. The lockup stays live text (no baked image), so it works for any couple's names. If the names are longer than 22 characters, step down to 44px on laptop and 34px on phone.
- Meta line: "110 days · 18 Nov 2027 · Glenworth Valley" in Cormorant Garamond 500, 16px on laptop and 14px on phone, letter-spacing .02em.
- Replies bar: 6px tall and 220px wide (phone 100% up to 220), radius 99, track rgba(251,248,240,.22), fill #fbf8f0. It sits under the meta line and never over the bright part of the photo.

## Acceptance
- Playwright screenshots at 1280, 390 and 375, with a photo and with no photo. Nothing should overflow, the contrast must pass, and the 44px targets must hold.
- prefers-reduced-motion: the hover fade turns off.
