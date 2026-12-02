"""
Paints every file of the five painted themes (apps/web/public/themes/<slug>/) and their gallery covers
(apps/web/public/themes/covers/<slug>.webp|avif), with gouache.py's paint model and scenes.py's pictures.
Deterministic (seeded): the same files every run. No type, no monogram: the app draws the names and the seal.

  python tools/themes/paint_themes.py                 # all five
  python tools/themes/paint_themes.py coastal-garden  # one

Needs numpy, scipy and Pillow 11.3+ (AVIF and WebP). Masters (lossless PNG) go to tools/themes/masters/ (git-ignored).
Every shipped file is saved at the best quality that fits its byte budget; the run fails if one cannot fit.

Per theme (the file contract, docs/specs gfx-01 section 3):
  cover-1080 / cover-750 (.avif + .webp)   the closed scene, first paint (preload only the active one)
  cover-landscape-1920 (.avif + .webp)     the same scene painted wide (desktop, link previews)
  poster.webp                              the closed scene for reduced motion (no implied motion)
  bg-1080 (.avif + .webp)                  the far world, opaque
  mid-1080 / fg-1080 (.avif + .webp)       the nearer layers, straight alpha, loaded on the tap
  particles.webp                           eight 128x256 cells: motes, petals or specks (hidden with less motion)
  thumb-640.webp                           640x800 gallery tile
  envelope-closed-1080 (.avif + .webp)     a painted closed envelope (1080x1350) with the theme's sprig and an empty seal
  envelope.svg / seal.svg                  layered flaps (viewBox 0 0 900 1600) and the wax seal (160), drawn as vectors
"""
from __future__ import annotations

import math
import os
import random
import sys

import numpy as np
from PIL import Image

from gouache import Layer, Stamp, blur, body, hexc, leaf_pts, paper, poly_mask, save_fit, shade, wash
from motifs import banksia, desert_pea, gum_leaves, rose, spinifex, waratah, wattle
from scenes import SCENES, grape_leaf

HERE = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.join(HERE, '..', '..', 'apps', 'web', 'public', 'themes')
MASTERS = os.path.join(HERE, 'masters')

# The paper, envelope, wax and liner of each theme (themeKit.ts SIGNATURE palettes; the painting extras from the brief).
THEMES = {
    'vineyard-sunset': dict(paper='#fbf5ea', envelope='#6a5638', env2='#4e3f28', liner='#8a3a3a', wax='#c9934e', motes=('#fff1cf', '#e8b862', '#c9934e')),
    'ivory-arch': dict(paper='#fbf7f0', envelope='#efe4d2', env2='#e2d3ba', liner='#e8b7b0', wax='#c9a27e', motes=('#f6d3cc', '#fbeee6', '#e8b7b0')),
    'coastal-garden': dict(paper='#f8f8f3', envelope='#e9dcc0', env2='#d8c8a4', liner='#9cc4bf', wax='#c7a35e', motes=('#ffffff', '#e8f2f0', '#d9c9a0')),
    'native-florals': dict(paper='#f8f5ee', envelope='#e6e0cf', env2='#d3cbb3', liner='#9aaa8a', wax='#a8323a', motes=('#e8b828', '#f3d65e', '#b3242c')),
    'outback-red-earth': dict(paper='#f7efe4', envelope='#c9825a', env2='#a8603e', liner='#5a3a5e', wax='#d9a441', motes=('#ffd29a', '#e8894a', '#fff1cf')),
}

# The gallery cover's name: the design's name as a slug (apps/web/src/guest/covers.ts coverSlug).
COVER_SLUG = {'vineyard-sunset': 'hunter-valley-vineyard-sunset', 'ivory-arch': 'botanical-ivory-arch', 'coastal-garden': 'coastal-garden',
              'native-florals': 'native-florals', 'outback-red-earth': 'outback-red-earth'}

BUDGET = {  # KB
    'cover-1080': (80, 120), 'cover-750': (50, 80), 'cover-landscape-1920': (120, 160), 'bg-1080': (100, 100),
    'mid-1080': (80, 80), 'fg-1080': (80, 80), 'envelope-closed-1080': (80, 120), 'cover-3x4': (60, 80),
}

failures: list[str] = []
report: list[tuple[str, int, int]] = []


def save(img: Image.Image, rel: str, avif_kb: float | None, webp_kb: float | None):
    for fmt, kb in (('avif', avif_kb), ('webp', webp_kb)):
        if kb is None:
            continue
        path = os.path.join(PUBLIC, f'{rel}.{fmt}')
        n, q = save_fit(img, path, fmt, kb, q0=80 if fmt == 'webp' else 70, qmin=24)
        report.append((f'{rel}.{fmt}', n, kb))
        if n > kb * 1024:
            failures.append(f'{rel}.{fmt} is {n / 1024:.0f} KB (budget {kb})')


def master(img: Image.Image, name: str):
    os.makedirs(MASTERS, exist_ok=True)
    img.save(os.path.join(MASTERS, f'{name}.png'))


def crop(img: Image.Image, w: int, h: int, cy: float = 0.5) -> Image.Image:
    """The largest w:h window of img, centred across and at `cy` down, resized to w x h."""
    W, H = img.size
    if W / H > w / h:
        cw, ch = round(H * w / h), H
    else:
        cw, ch = W, round(W * h / w)
    x0 = (W - cw) // 2
    y0 = int(max(0, min(H - ch, cy * H - ch / 2)))
    return img.crop((x0, y0, x0 + cw, y0 + ch)).resize((w, h), Image.LANCZOS)


# ------------------------------------------------------------------------------------------------ particles


def particles(slug: str, seed: int) -> Image.Image:
    """Eight 128x256 cells: soft gouache motes, petals or specks, each on a clear ground."""
    cols = THEMES[slug]['motes']
    sheet = Image.new('RGBA', (1024, 256), (0, 0, 0, 0))
    r = random.Random(seed)
    for i in range(8):
        l = Layer(128, 256)
        st = Stamp(128, 256, ss=3)
        cx, cy = 64 + r.uniform(-8, 8), 128 + r.uniform(-20, 20)
        if slug == 'ivory-arch' or (slug == 'native-florals' and i % 3 == 0):
            # A curled petal: a cupped oval, lighter at the lip.
            st.blob(cx, cy, r.uniform(16, 24), r.uniform(9, 13), r.uniform(0, 3.1), wobble=0.12, n=14, rnd=r)
            body(l, st.mask(), cols[i % 2], seed + i, opacity=0.95, chalk=0.12, dry=0.15, colour2=cols[2], cell=6)
            lip = Stamp(128, 256, ss=3)
            lip.blob(cx + 3, cy - 3, 10, 5, r.uniform(0, 3.1), wobble=0.2, rnd=r)
            l.over(hexc('#fff8f2'), blur(lip.mask(), 1.5) * 0.45)
        elif i in (3, 6) and slug in ('vineyard-sunset', 'native-florals', 'outback-red-earth'):
            # A small leaf flake.
            st.poly(leaf_pts(cx - 14, cy + 6, 30, 11, r.uniform(-1, 0), bend=0.2))
            body(l, st.mask(), cols[1], seed + i, opacity=0.95, chalk=0.12, dry=0.2, colour2=cols[2], cell=5)
        elif i in (2, 5) and slug == 'coastal-garden':
            # A grass seed.
            st.poly(leaf_pts(cx - 10, cy, 22, 5, r.uniform(-0.6, 0.6), bend=0.1))
            body(l, st.mask(), cols[2], seed + i, opacity=0.95, chalk=0.1, dry=0.2, cell=4)
        else:
            # A mote: a soft speck with a brighter heart (no bloom bigger than the speck).
            rad = r.uniform(5, 9)
            st.blob(cx, cy, rad, rad, wobble=0.15, rnd=r)
            m = blur(st.mask(), rad * 0.35)
            l.over(hexc(cols[i % 2]), m * 0.85)
            core = Stamp(128, 256, ss=3)
            core.ellipse(cx - rad * 0.2, cy - rad * 0.2, rad * 0.35, rad * 0.35)
            l.over(hexc('#ffffff'), blur(core.mask(), 1) * 0.7)
        sheet.paste(l.image(True), (i * 128, 0))
    return sheet


# --------------------------------------------------------------------------------------------- the envelope


def sprig(l: Layer, slug: str, x: float, y: float, s: float, seed: int):
    """The theme's own small spray on the flap (our drawing)."""
    r = random.Random(seed)
    if slug == 'vineyard-sunset':
        for k, (dx, dy, z, a) in enumerate([(-0.11, 0.0, 0.07, 2.2), (0.0, -0.02, 0.085, 0.6), (0.11, 0.01, 0.065, 4.0)]):
            grape_leaf(l, x + dx * s, y + dy * s, s * z, a, seed + k, rust=k == 2)
    elif slug == 'ivory-arch':
        st = Stamp(l.w, l.h)
        for k in range(14):
            a = r.uniform(-2.9, -0.2)
            st.poly(leaf_pts(x + r.uniform(-0.16, 0.16) * s, y + r.uniform(-0.03, 0.05) * s, s * r.uniform(0.07, 0.11), s * 0.03, a, bend=0.25))
        body(l, st.mask(), '#5d6b47', seed, opacity=0.9, chalk=0.12, dry=0.25, colour2='#7d8a5c', cell=8)
        rose(l, x - 0.05 * s, y + 0.01 * s, s * 0.06, seed + 1)
        rose(l, x + 0.06 * s, y - 0.005 * s, s * 0.05, seed + 2)
    elif slug == 'coastal-garden':
        st = Stamp(l.w, l.h)
        for k in range(16):
            bx = x + r.uniform(-0.12, 0.12) * s
            top = (bx + r.uniform(-0.06, 0.06) * s, y - r.uniform(0.08, 0.16) * s)
            st.line([(bx, y + 0.04 * s), ((bx + top[0]) / 2 + r.uniform(-4, 4), (y + top[1]) / 2), top], max(1.5, s * 0.004))
        body(l, st.mask(), '#7a8a4a', seed, opacity=0.9, chalk=0.12, dry=0.3, colour2='#a89a5a', cell=6)
    elif slug == 'native-florals':
        st = Stamp(l.w, l.h)
        gum_leaves(st, x - 0.02 * s, y + 0.03 * s, s * 0.24, -2.6, r, n=7)
        gum_leaves(st, x + 0.02 * s, y + 0.03 * s, s * 0.24, -0.5, r, n=7)
        body(l, st.mask(), '#8aa59a', seed, opacity=0.9, chalk=0.12, dry=0.25, colour2='#6f8a7e', cell=8)
        wattle(l, x - 0.09 * s, y + 0.02 * s, s * 0.12, -2.2, seed + 3)
        waratah(l, x + 0.02 * s, y - 0.01 * s, s * 0.07, seed + 4)
    else:
        spinifex(l, x, y + 0.03 * s, s * 0.18, seed)
        desert_pea(l, x, y, s * 0.12, seed + 1)


def seal_paint(l: Layer, x: float, y: float, rad: float, wax: str, seed: int):
    """A wax seal: a pooled, uneven rim, a pressed (empty) impress, one tight highlight and a contact shadow."""
    r = random.Random(seed)
    w, h = l.w, l.h
    sh = Stamp(w, h)
    sh.ellipse(x + rad * 0.08, y + rad * 0.14, rad * 1.04, rad * 0.98)
    shade(l, sh.mask(), '#3a2a1a', 0.55, s=rad * 0.12)
    pool = Stamp(w, h)
    pool.blob(x, y, rad * 1.06, rad * 1.04, wobble=0.07, n=26, rnd=r)
    m = pool.mask()
    body(l, m, wax, seed, opacity=1.0, chalk=0.06, dry=0.0, colour2=mix_hex(wax, '#000000', 0.18), cell=rad * 0.5)
    # The pressed impress: a ring in shadow and a lighter floor.
    ring = Stamp(w, h)
    ring.ellipse(x, y, rad * 0.72, rad * 0.72)
    inner = Stamp(w, h)
    inner.ellipse(x + rad * 0.03, y + rad * 0.04, rad * 0.66, rad * 0.66)
    rim = np.clip(ring.mask() - inner.mask(), 0, 1)
    l.multiply(hexc(mix_hex(wax, '#2a1a0a', 0.55)), blur(rim, rad * 0.03) * 0.55)
    floor = Stamp(w, h)
    floor.ellipse(x - rad * 0.05, y - rad * 0.06, rad * 0.6, rad * 0.6)
    l.over(hexc(mix_hex(wax, '#ffffff', 0.18)), blur(floor.mask(), rad * 0.15) * 0.25)
    # Pooled edge catching the light, and one tight specular tick.
    lip = np.clip(m - blur(m, rad * 0.06), 0, 1)
    l.over(hexc(mix_hex(wax, '#ffffff', 0.35)), lip * 0.35)
    tick = Stamp(w, h, ss=3)
    tick.blob(x - rad * 0.48, y - rad * 0.55, rad * 0.16, rad * 0.06, rot=-0.7, wobble=0.1, rnd=r)
    l.over(hexc('#fffaf0'), blur(tick.mask(), rad * 0.02) * 0.85)


def mix_hex(a: str, b: str, t: float) -> str:
    ca, cb = hexc(a), hexc(b)
    c = ca * (1 - t) + cb * t
    return '#' + ''.join(f'{int(round(v * 255)):02x}' for v in np.clip(c, 0, 1))


def envelope_closed(slug: str, w: int = 1080, h: int = 1350, seed: int = 7) -> Image.Image:
    t = THEMES[slug]
    l = paper(w, h, t['paper'], seed, tooth=0.06)
    # A soft key light from the top, a cool fill below (no burnt-in vignette).
    yy = np.linspace(0, 1, h, dtype=np.float32)[:, None] * np.ones((1, w), np.float32)
    l.multiply(hexc('#d9d2c4'), yy * 0.18)
    ew, eh = w * 0.8, w * 0.8 * 1.25
    if eh > h * 0.86:
        eh = h * 0.86
        ew = eh / 1.25
    x0, y0 = (w - ew) / 2, (h - eh) / 2
    x1, y1 = x0 + ew, y0 + eh
    body_m = poly_mask(w, h, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], ss=2)
    # Contact shadow on the table.
    sh = poly_mask(w, h, [(x0 + 10, y0 + 24), (x1 + 14, y0 + 24), (x1 + 18, y1 + 22), (x0 + 6, y1 + 22)], ss=1)
    shade(l, sh, '#5a4a3a', 0.35, s=w * 0.02)
    env = Layer(w, h)
    body(env, body_m, t['envelope'], seed + 1, opacity=1.0, chalk=0.05, dry=0.0, colour2=t['env2'], cell=w * 0.05)
    env_paper = paper(w, h, '#ffffff', seed + 2, tooth=0.08)
    env.p *= (env_paper.p / np.maximum(env_paper.p.max(), 1e-3))
    # Side and bottom flaps: soft folds in shadow.
    tipy = y0 + eh * 0.56
    left = poly_mask(w, h, [(x0, y0), (x0 + ew * 0.5, tipy + eh * 0.04), (x0, y1)], ss=2)
    right = poly_mask(w, h, [(x1, y0), (x1 - ew * 0.5, tipy + eh * 0.04), (x1, y1)], ss=2)
    bottom = poly_mask(w, h, [(x0, y1), (x0 + ew * 0.5, y0 + eh * 0.5), (x1, y1)], ss=2)
    wash(env, left * body_m, '#d8cdb8', 0.18, seed + 3, wet=2, gran=0.3, tide=0.4, cell=40)
    wash(env, right * body_m, '#d0c4ac', 0.24, seed + 4, wet=2, gran=0.3, tide=0.4, cell=40)
    wash(env, bottom * body_m, '#e0d6c2', 0.1, seed + 5, wet=2, gran=0.3, tide=0.4, cell=40)
    # The top flap, its liner peeking along the edge, and its shadow on the body.
    flap = poly_mask(w, h, [(x0, y0), (x1, y0), (x0 + ew * 0.5, tipy)], ss=2)
    fsh = poly_mask(w, h, [(x0, y0 + 6), (x1, y0 + 6), (x0 + ew * 0.5, tipy + 16)], ss=1)
    shade(env, fsh * body_m * (1 - flap), '#3a2a1a', 0.35, s=10)
    liner = poly_mask(w, h, [(x0 + 14, y0), (x1 - 14, y0), (x0 + ew * 0.5, tipy - 22)], ss=2)
    body(env, flap, t['env2'], seed + 6, opacity=1.0, chalk=0.05, dry=0.0, colour2=t['envelope'], cell=w * 0.05)
    wash(env, np.clip(flap - liner, 0, 1), t['liner'], 0.25, seed + 8, wet=1, gran=0.2, tide=0.2, cell=20)
    lit = np.clip(flap - np.roll(flap, 3, 0), 0, 1)
    env.over(hexc('#fffaf0'), blur(lit, 1.2) * 0.25)
    # The theme's sprig across the flap, then the seal at its tip.
    sprig(env, slug, x0 + ew * 0.5, tipy - eh * 0.13, ew * 1.5, seed + 9)
    seal_paint(env, x0 + ew * 0.5, tipy, ew * 0.105, t['wax'], seed + 10)
    l.comp(env)
    return l.image(False)


# -------------------------------------------------------------------------------------------- the vectors

ENV_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 1600"><defs><filter id="p" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="{seed}" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 .35 0 0 0 0 .3 0 0 0 0 .25 0 0 0 .09 0"/><feComposite in2="SourceGraphic" operator="in"/><feBlend in2="SourceGraphic" mode="multiply"/></filter><filter id="w" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".012" numOctaves="3" seed="{seed}"/><feDisplacementMap in="SourceGraphic" scale="10"/><feGaussianBlur stdDeviation="1.2"/></filter><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{env2}"/><stop offset="1" stop-color="{env}"/></linearGradient></defs>
<g id="flap-back"><rect width="900" height="1600" fill="{env}" filter="url(#p)"/></g>
<g id="liner"><path d="M40 0H860L450 820Z" fill="{liner}" opacity=".55" filter="url(#w)"/></g>
<g id="flap-left"><path d="M0 0L470 860L0 1600Z" fill="{env}" filter="url(#p)"/><path d="M0 0L470 860L0 1600" fill="none" stroke="#000" stroke-opacity=".08" stroke-width="3"/></g>
<g id="flap-right"><path d="M900 0L430 860L900 1600Z" fill="{env2}" filter="url(#p)"/><path d="M900 0L430 860L900 1600" fill="none" stroke="#000" stroke-opacity=".1" stroke-width="3"/></g>
<g id="flap-bottom"><path d="M0 1600L450 780L900 1600Z" fill="{env}" filter="url(#p)"/></g>
<g id="flap-top"><path d="M0 0H900L450 900Z" fill="url(#f)" filter="url(#p)"/><path d="M0 0L450 900L900 0" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2"/><g filter="url(#w)" fill="{leaf}" opacity=".85">{sprig}</g></g>
</svg>
"""

SEAL_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><defs><radialGradient id="g" cx=".38" cy=".34" r=".75"><stop offset="0" stop-color="{light}"/><stop offset=".55" stop-color="{wax}"/><stop offset="1" stop-color="{dark}"/></radialGradient><filter id="d" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".05" numOctaves="2" seed="{seed}"/><feDisplacementMap in="SourceGraphic" scale="5"/></filter></defs>
<ellipse cx="84" cy="88" rx="66" ry="64" fill="#2a1a0a" opacity=".28"/>
<path filter="url(#d)" fill="url(#g)" d="{rim}"/>
<circle cx="80" cy="80" r="47" fill="none" stroke="{dark}" stroke-width="4" opacity=".55"/>
<circle cx="78" cy="78" r="44" fill="{light}" opacity=".18"/>
<g id="initials" data-initials=""/>
<path d="M44 46q8-12 22-16" stroke="#fffaf0" stroke-width="4" stroke-linecap="round" fill="none" opacity=".8"/>
</svg>
"""


def leaf_path(x, y, L, wd, ang):
    a = math.radians(ang)
    tx, ty = x + math.cos(a) * L, y + math.sin(a) * L
    nx, ny = -math.sin(a) * wd, math.cos(a) * wd
    mx, my = x + math.cos(a) * L * 0.45, y + math.sin(a) * L * 0.45
    return f'<path d="M{x:.0f} {y:.0f}Q{mx + nx:.0f} {my + ny:.0f} {tx:.0f} {ty:.0f}Q{mx - nx:.0f} {my - ny:.0f} {x:.0f} {y:.0f}Z"/>'


def env_svg(slug: str, seed: int) -> str:
    t = THEMES[slug]
    r = random.Random(seed)
    leaves = ''.join(leaf_path(450 + r.uniform(-150, 150), 700 + r.uniform(-30, 30), r.uniform(60, 95), r.uniform(12, 18), r.uniform(-170, -10)) for _ in range(12))
    leaf = {'vineyard-sunset': '#3a4a2a', 'ivory-arch': '#5d6b47', 'coastal-garden': '#7a8a4a', 'native-florals': '#6f8a7e', 'outback-red-earth': '#8a7a3a'}[slug]
    return ENV_SVG.format(seed=seed, env=t['envelope'], env2=t['env2'], liner=t['liner'], leaf=leaf, sprig=leaves)


def seal_svg(slug: str, seed: int) -> str:
    t = THEMES[slug]
    r = random.Random(seed)
    pts = []
    for i in range(28):
        a = 2 * math.pi * i / 28
        rad = 66 + r.uniform(-3.5, 3.5)
        pts.append((80 + math.cos(a) * rad, 80 + math.sin(a) * rad))
    d = f'M{pts[0][0]:.1f} {pts[0][1]:.1f}' + ''.join(
        f'Q{p[0]:.1f} {p[1]:.1f} {(p[0] + q[0]) / 2:.1f} {(p[1] + q[1]) / 2:.1f}' for p, q in zip(pts, pts[1:] + pts[:1])) + 'Z'
    return SEAL_SVG.format(seed=seed, wax=t['wax'], light=mix_hex(t['wax'], '#ffffff', 0.35), dark=mix_hex(t['wax'], '#000000', 0.35), rim=d)


# ------------------------------------------------------------------------------------------------ the run


def paint(slug: str):
    seed = 100 + list(THEMES).index(slug) * 10
    print(f'{slug}: painting portrait', flush=True)
    bg, mid, fg = SCENES[slug](1080, 1920)
    cover = bg.copy()
    cover.comp(mid)
    cover.comp(fg)
    cov = cover.image(False)
    master(cov, f'{slug}-cover')
    save(cov, f'{slug}/cover-1080', *BUDGET['cover-1080'])
    save(cov.resize((750, 1334), Image.LANCZOS), f'{slug}/cover-750', *BUDGET['cover-750'])
    save(cov, f'{slug}/poster', None, 80)
    save(bg.image(False), f'{slug}/bg-1080', *BUDGET['bg-1080'])
    save(mid.image(True), f'{slug}/mid-1080', *BUDGET['mid-1080'])
    save(fg.image(True), f'{slug}/fg-1080', *BUDGET['fg-1080'])
    save(crop(cov, 640, 800, 0.5), f'{slug}/thumb-640', None, 30)
    save(crop(cov, 780, 1040, 0.5), f'covers/{COVER_SLUG[slug]}', *BUDGET['cover-3x4'])
    del bg, mid, fg, cover
    print(f'{slug}: painting landscape', flush=True)
    lb, lm, lf = SCENES[slug](1920, 1080)
    lb.comp(lm)
    lb.comp(lf)
    land = lb.image(False)
    master(land, f'{slug}-landscape')
    save(land, f'{slug}/cover-landscape-1920', *BUDGET['cover-landscape-1920'])
    del lb, lm, lf
    print(f'{slug}: envelope, particles, vectors', flush=True)
    env = envelope_closed(slug, seed=seed)
    master(env, f'{slug}-envelope')
    save(env, f'{slug}/envelope-closed-1080', *BUDGET['envelope-closed-1080'])
    save(particles(slug, seed), f'{slug}/particles', None, 30)
    for name, text, kb in (('envelope.svg', env_svg(slug, seed), 40), ('seal.svg', seal_svg(slug, seed), 12)):
        path = os.path.join(PUBLIC, slug, name)
        with open(path, 'w', encoding='utf-8', newline='\n') as fh:
            fh.write(text)
        n = len(text.encode())
        report.append((f'{slug}/{name}', n, kb))
        if n > kb * 1024:
            failures.append(f'{slug}/{name} is {n / 1024:.0f} KB (budget {kb})')
    # The old geometric layers are retired (this run's files replace them).
    for old in ('bg.svg', 'mid.svg', 'fg.svg'):
        p = os.path.join(PUBLIC, slug, old)
        if os.path.exists(p):
            os.remove(p)


if __name__ == '__main__':
    for slug in sys.argv[1:] or list(THEMES):
        paint(slug)
    for name, n, kb in report:
        print(f'{name:48s} {n / 1024:7.1f} KB  / {kb} KB  {"ok" if n <= kb * 1024 else "OVER"}')
    if failures:
        print('Over budget:\n  ' + '\n  '.join(failures))
        sys.exit(1)
