"""
The painted scenes, one function per theme, each returning its three layers at any size:
  bg  the far world (sky, hills, sea), opaque;
  mid the middle distance (vines, the arch, the dunes and headland), straight alpha, the centre kept clear;
  fg  near framing (leaves, grass, flowers) at the edges and corners, straight alpha.
The closed scene (the cover) is bg + mid + fg. No type, no monogram: the app draws the names and the seal.
Australian places and plants, all our own drawing.
"""
from __future__ import annotations

import math
import random

import numpy as np

from gouache import Layer, Stamp, blur, body, fbm, glow, hexc, mix, paper, poly_mask, ridge, wash, warp, below_curve, bezier, leaf_pts
from motifs import (banksia, desert_pea, dunes, grasses, gum_leaves, gum_tree, hill, jasmine, pigface, rose, round_gum_leaves,
                    sand, sandstone, sea, shade, sky, spinifex, stars, surf, vine_rows, waratah, wattle)


def _paper_alpha(w, h):
    return Layer(w, h)


def _clear_centre(l: Layer, w, h, cx=0.5, cy=0.45, rx=0.35, ry=0.25, soft=0.12):
    """Keep the names' space quiet: fade a layer out across the safe centre (~70% x 50%)."""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.sqrt(((xx / w - cx) / rx) ** 2 + ((yy / h - cy) / ry) ** 2)
    k = np.clip((d - 1) / soft + 1, 0, 1)
    l.p *= k[..., None]
    l.a *= k


# --------------------------------------------------------------------------------- Hunter Valley vineyard


def vineyard(w: int, h: int, seed: int = 11):
    s = min(w, h)
    portrait = h > w
    # bg: dusk sky, the broken-backed range, golden foothills.
    bg = paper(w, h, '#fbf5ea', seed)
    horizon = 0.50 if portrait else 0.56
    sky(bg, [(0.0, '#8e5a6a'), (0.12, '#c27a62'), (0.45, '#e8a060'), (0.8, '#f6d189'), (1.0, '#fbe3b0')], seed, 0, horizon + 0.04)
    glow(bg, 0.62 * w, (horizon - 0.06) * h, 0.38 * w, 0.16 * h, '#ffe2aa', 0.85)
    glow(bg, 0.62 * w, (horizon - 0.04) * h, 0.12 * w, 0.06 * h, '#fff4dc', 0.6)
    # The Brokenback Range: a long ridge with a broken back, blue-mauve with distance.
    xs = np.linspace(0, 1, w)
    brk = (np.exp(-((xs - 0.3) / 0.07) ** 2) * 0.035 - np.exp(-((xs - 0.45) / 0.05) ** 2) * 0.02 + np.exp(-((xs - 0.8) / 0.12) ** 2) * 0.02) * h
    far = ridge(w, (horizon - 0.035) * h, h * 0.012, w / 5, seed + 1) - brk
    hill(bg, far, '#9a7a8a', seed + 2, colour2='#b08a8a', strength=0.85, lit='#f3c48a', lit_side=0.8)
    mid_r = ridge(w, (horizon + 0.005) * h, h * 0.012, w / 3, seed + 3)
    hill(bg, mid_r, '#8a6a52', seed + 4, colour2='#a8845a', strength=0.95, lit='#f0c07a', lit_side=0.8)
    near_r = ridge(w, (horizon + 0.03) * h, h * 0.01, w / 2.5, seed + 5)
    hill(bg, near_r, '#a88a4e', seed + 6, colour2='#c4a462', strength=0.97, lit='#f6d189', lit_side=0.8)
    # A line of gums along the near ridge (silhouettes against the light, small with distance).
    r = random.Random(seed)
    stt, stl = Stamp(w, h), Stamp(w, h)
    for k in range(9):
        x = r.uniform(0.02, 0.98) * w
        if 0.5 * w < x < 0.72 * w:
            continue
        y = near_r[int(x)] + 2
        gum_tree(stt, stl, x, y, s * r.uniform(0.06, 0.11), r, lean=r.uniform(-0.3, 0.3))
    body(bg, stl.mask(), '#5e5a3e', seed + 7, opacity=0.85, chalk=0.12, dry=0.3, colour2='#7a6e48')
    body(bg, stt.mask(), '#6e5844', seed + 8, opacity=0.85, chalk=0.1, dry=0.2)
    # The valley floor: vines running to the light.
    vy = (horizon + 0.035) * h
    vine_rows(bg, 0.62 * w, vy, (horizon + 0.04) * h, seed + 9, rows=19 if portrait else 25, spread=4.6 if portrait else 3.0, fade=0.35)
    glow(bg, 0.62 * w, (horizon + 0.02) * h, 0.5 * w, 0.1 * h, '#ffd9a0', 0.35)

    # mid: a weathered trellis and leafy vines filling the lower sides, the centre aisle clear.
    mid = Layer(w, h)
    r = random.Random(seed + 20)
    posts = Stamp(w, h)
    wires = Stamp(w, h)
    for side in (-1, 1):
        for k in range(4):
            x = w * (0.5 + side * (0.2 + k * 0.1))
            top = h * (0.7 + k * 0.035)
            posts.poly([(x - s * 0.007, top), (x + s * 0.007, top), (x + s * 0.009, h * 1.01), (x - s * 0.009, h * 1.01)])
        wires.line([(w * (0.5 + side * 0.18), h * 0.74), (w * (0.5 + side * 0.6), h * 0.8)], 1.4)
        wires.line([(w * (0.5 + side * 0.18), h * 0.8), (w * (0.5 + side * 0.6), h * 0.88)], 1.4)
    body(mid, posts.mask(), '#7a5c40', seed + 21, opacity=0.95, chalk=0.15, stroke=90, dry=0.35, colour2='#a08060')
    mid.over(hexc('#4a3a2c'), wires.mask() * 0.6)
    for side in (-1, 1):
        for k in range(26):
            cx = w * (0.5 + side * r.uniform(0.2, 0.62))
            cy = h * r.uniform(0.7, 1.0)
            grape_leaf(mid, cx, cy, s * r.uniform(0.045, 0.085), r.uniform(0, 6.28), seed + 30 + k + (100 if side > 0 else 0), rust=r.random() < 0.25)
        for k in range(3):
            grapes(mid, w * (0.5 + side * r.uniform(0.25, 0.5)), h * r.uniform(0.78, 0.9), s * 0.03, seed + 70 + k + side)
    _clear_centre(mid, w, h, rx=0.28, ry=0.3)

    # fg: near, soft vine leaves and dry grass in the bottom corners.
    fg = Layer(w, h)
    grasses(fg, 0.93, 1.02, seed + 40, n=260, colours=('#b89a5a', '#d9be7e', '#8a7444'), height=(0.04, 0.12), width=2.4, x0=0, x1=0.35)
    grasses(fg, 0.93, 1.02, seed + 41, n=260, colours=('#b89a5a', '#d9be7e', '#8a7444'), height=(0.04, 0.12), width=2.4, x0=0.65, x1=1)
    r = random.Random(seed + 50)
    for (cx, cy) in [(0.02, 0.86), (0.96, 0.9), (0.1, 1.0), (0.88, 1.0)]:
        grape_leaf(fg, cx * w, cy * h, s * 0.13, r.uniform(0, 6.28), seed + int(cx * 100 + cy * 10), rust=r.random() < 0.4)
    fg.p, fg.a = _soften(fg, 1.6)
    return bg, mid, fg


def grape_leaf(l: Layer, x, y, size, ang, seed, rust=False):
    """A five-lobed vine leaf with veins, lit on one edge."""
    h, w = l.h, l.w
    r = random.Random(seed)
    st, sv = Stamp(w, h), Stamp(w, h)
    pts = []
    for i in range(60):
        t = i / 60 * 2 * math.pi
        # Five rounded lobes with deep sinuses, a toothed margin and a notch at the stalk.
        lobe = abs(math.cos(2.5 * t)) ** 0.6
        rad = size * (0.62 + 0.38 * lobe) * (1 + 0.035 * math.cos(22 * t)) * (0.55 + 0.45 * min(1, abs(math.sin(t / 2)) * 3))
        pts.append((x + math.cos(t + ang) * rad, y + math.sin(t + ang) * rad * 0.92))
    st.poly(pts)
    for k in range(5):
        a = ang + k / 5 * 2 * math.pi + math.pi / 2
        sv.line([(x, y), (x + math.cos(a) * size * 0.85, y + math.sin(a) * size * 0.85)], max(1, size * 0.03))
    col, col2 = ('#a8602e', '#c98a3e') if rust else ('#4f6236', '#6f7d44')
    body(l, st.mask(), col, seed, opacity=0.95, chalk=0.08, stroke=math.degrees(ang), dry=0.2, colour2=col2, cell=size * 0.4)
    l.multiply(hexc('#2e3a20'), blur(sv.mask() * st.mask(), 0.5) * 0.3)
    lit = np.clip(st.mask() - np.roll(np.roll(st.mask(), int(size * 0.06), 1), int(size * 0.06), 0), 0, 1)
    l.over(hexc('#e8c070'), blur(lit, 1) * 0.5)


def grapes(l: Layer, x, y, size, seed):
    h, w = l.h, l.w
    r = random.Random(seed)
    st, sl = Stamp(w, h), Stamp(w, h)
    for k in range(22):
        row = int(math.sqrt(k * 2))
        px = x + r.gauss(0, size * (1.4 - row * 0.12))
        py = y + row * size * 0.9
        st.ellipse(px, py, size * 0.55, size * 0.55)
        sl.ellipse(px + size * 0.18, py - size * 0.2, size * 0.12, size * 0.1)
    body(l, st.mask(), '#4a2a3a', seed, opacity=0.95, chalk=0.1, dry=0.1, colour2='#6a3a4a')
    l.over(hexc('#d8a8b8'), blur(sl.mask(), 0.6) * 0.6)


def _soften(l: Layer, s):
    return np.stack([blur(l.p[..., k], s) for k in range(3)], -1), blur(l.a, s)


# ------------------------------------------------------------------------------------- Botanical Ivory Arch


def arch(w: int, h: int, seed: int = 21):
    s = min(w, h)
    bg = paper(w, h, '#fbf7f0', seed)
    sky(bg, [(0.0, '#dfe6e2'), (0.5, '#eef0ea'), (1.0, '#f7f2e8')], seed, 0, 0.62, streaks=0.3)
    # A hush of garden trees behind (soft, cool, out of focus).
    r = random.Random(seed)
    st = Stamp(w, h)
    for k in range(60):
        x, y = r.uniform(-0.1, 1.1) * w, r.uniform(0.3, 0.62) * h
        st.blob(x, y, s * r.uniform(0.06, 0.16), s * r.uniform(0.05, 0.12), r.uniform(0, 3), a=r.uniform(0.4, 0.8), wobble=0.4, n=14, rnd=r)
    m = blur(st.mask(), 6)
    wash(bg, m, '#a9b89a', 0.5, seed + 1, wet=6, cell=40)
    wash(bg, blur(m, 10) * (fbm(h, w, 40, seed + 2, 2) > 0.55), '#7f9070', 0.3, seed + 3, wet=4)
    # Lawn and a gravel path to the arch.
    lawn = below_curve(w, h, ridge(w, 0.64 * h, h * 0.006, w / 2, seed + 4))
    body(bg, lawn, '#9aa77a', seed + 5, opacity=0.95, chalk=0.08, stroke=1, dry=0.1, colour2='#b6be92', cell=60)
    path = poly_mask(w, h, [(0.44 * w, 0.64 * h), (0.56 * w, 0.64 * h), (0.85 * w, 1.01 * h), (0.15 * w, 1.01 * h)], 2)
    body(bg, warp(path, 4, 20, seed + 6), '#ddd0b8', seed + 6, opacity=0.92, chalk=0.1, stroke=90, dry=0.2, colour2='#c9b99c')
    bg.multiply(hexc('#8a8a6a'), blur(path, 14) * 0.15)
    glow(bg, 0.5 * w, 0.42 * h, 0.4 * w, 0.3 * h, '#fff8ec', 0.5)

    # mid: the ivory arch and its clothing of foliage, roses and jasmine; the opening kept light.
    mid = Layer(w, h)
    ax0, ax1, top, foot = 0.14 * w, 0.86 * w, 0.16 * h, 0.8 * h
    thick = 0.1 * w
    outer, inner = [], []
    for i in range(41):
        t = math.pi * i / 40
        cx, rx = (ax0 + ax1) / 2, (ax1 - ax0) / 2
        ry = (ax1 - ax0) / 2 * 0.9
        outer.append((cx - math.cos(t) * rx, top + ry - math.sin(t) * ry))
        inner.append((cx - math.cos(t) * (rx - thick), top + ry - math.sin(t) * (ry - thick)))
    outline = [(ax0, foot)] + outer + [(ax1, foot), (ax1 - thick, foot)] + inner[::-1] + [(ax0 + thick, foot)]
    am = warp(poly_mask(w, h, outline, 2), 1.5, 30, seed + 7)
    body(mid, am, '#f3ead8', seed + 8, opacity=0.98, chalk=0.08, stroke=90, dry=0.05, colour2='#e9dcc4', cell=30)
    # Stone courses and the rim light from above.
    sc = Stamp(w, h)
    for k in range(14):
        y = top + (foot - top) * k / 14
        sc.line([(ax0, y), (ax0 + thick, y)], 1.2)
        sc.line([(ax1 - thick, y), (ax1, y)], 1.2)
    mid.multiply(hexc('#b8ab92'), blur(sc.mask() * am, 0.8) * 0.22)
    # Volume: a cool shade over the stone, the top edges catching the light from above.
    mid.multiply(hexc('#c9c2b4'), blur(am, 3) * 0.35)
    mid.over(hexc('#fffaf0'), blur(np.clip(am - np.roll(am, int(thick * 0.25), 0), 0, 1), 4) * 0.6)
    xx = np.linspace(0, 1, w, dtype=np.float32)[None, :]
    yy = np.linspace(0, 1, h, dtype=np.float32)[:, None]
    mid.multiply(hexc('#c9c2b4'), np.clip(am * (1 - yy * 0.4) * 0.0 + am * np.abs(xx - 0.5) * 0.5 * (xx < 0.5), 0, 1))
    # Foliage climbing both legs and over the top, roses at the shoulders.
    r = random.Random(seed + 9)
    sf = Stamp(w, h)
    for k in range(520):
        t = r.random()
        side = -1 if r.random() < 0.5 else 1
        if t < 0.55:
            x = (ax0 + thick / 2) if side < 0 else (ax1 - thick / 2)
            y = foot - (foot - top - (ax1 - ax0) / 2 * 0.9) * (t / 0.55)
        else:
            a = math.pi * ((t - 0.55) / 0.45 * 0.5 if side < 0 else 1 - (t - 0.55) / 0.45 * 0.5)
            x = (ax0 + ax1) / 2 - math.cos(a) * ((ax1 - ax0) / 2 - thick / 2)
            y = top + (ax1 - ax0) / 2 * 0.9 - math.sin(a) * ((ax1 - ax0) / 2 * 0.9 - thick / 2)
        x += r.gauss(0, thick * 0.6)
        y += r.gauss(0, thick * 0.5)
        sf.poly(leaf_pts(x, y, s * r.uniform(0.035, 0.07), s * 0.02, r.uniform(0, 6.28), bend=r.uniform(-0.3, 0.3)), a=r.uniform(0.7, 1))
    body(mid, sf.mask(), '#5d6b47', seed + 10, opacity=0.95, chalk=0.12, dry=0.25, colour2='#8a9a6a')
    mid.multiply(hexc('#3e4a3a'), blur(sf.mask(), 2) * 0.2)
    for (fx, fy, fs) in [(0.2, 0.62, 0.09), (0.17, 0.66, 0.07), (0.8, 0.58, 0.1), (0.84, 0.62, 0.07), (0.22, 0.3, 0.08), (0.78, 0.27, 0.085), (0.16, 0.78, 0.085), (0.84, 0.76, 0.09), (0.5, 0.155, 0.075), (0.37, 0.17, 0.065), (0.64, 0.17, 0.065), (0.28, 0.21, 0.055), (0.72, 0.2, 0.06)]:
        rose(mid, fx * w, fy * h, s * fs, seed + int(fx * 100 + fy * 1000))
    sj = Stamp(w, h)
    for k in range(70):
        t = r.random()
        x = r.choice([ax0 + thick * 0.5, ax1 - thick * 0.5]) + r.gauss(0, thick * 0.8)
        y = r.uniform(top + 0.1 * h, foot)
        jasmine(sj, x, y, s * 0.012, r)
    body(mid, sj.mask(), '#fffdf6', seed + 11, opacity=0.95, chalk=0.05, dry=0.1)
    # Contact shadow at the foot of the arch.
    shade(mid, poly_mask(w, h, [(ax0 - 20, foot - 6), (ax0 + thick + 30, foot - 6), (ax0 + thick + 30, foot + 14), (ax0 - 20, foot + 14)]), '#6a6a58', 0.4, 6)
    shade(mid, poly_mask(w, h, [(ax1 - thick - 30, foot - 6), (ax1 + 20, foot - 6), (ax1 + 20, foot + 14), (ax1 - thick - 30, foot + 14)]), '#6a6a58', 0.4, 6)
    mid.a = np.maximum(mid.a, 0)

    # fg: trailing florals from the top corners and along the bottom edge.
    fg = Layer(w, h)
    r = random.Random(seed + 30)
    sf = Stamp(w, h)
    for (x, y, a) in [(-0.02, 0.0, 0.7), (1.02, 0.0, 2.4), (0.0, 0.98, -0.6), (1.0, 0.98, -2.5)]:
        for k in range(4):
            gum_leaves(sf, x * w, y * h, s * r.uniform(0.25, 0.4), a + r.uniform(-0.4, 0.4), r, n=8, leaf=0.3)
    body(fg, sf.mask(), '#5d6b47', seed + 31, opacity=0.95, chalk=0.12, dry=0.25, colour2='#8fa07a')
    for (fx, fy, fs) in [(0.06, 0.06, 0.1), (0.95, 0.07, 0.09), (0.08, 0.96, 0.11), (0.93, 0.95, 0.1)]:
        rose(fg, fx * w, fy * h, s * fs, seed + 40 + int(fx * 10))
    fg.p, fg.a = _soften(fg, 1.4)
    return bg, mid, fg


# ------------------------------------------------------------------------------------- Coastal Garden (beach)


def coastal(w: int, h: int, seed: int = 31):
    """An Australian beach: a sandstone headland on the right, soft surf, banksia and pigface on the dune."""
    s = min(w, h)
    portrait = h > w
    bg = paper(w, h, '#f8f8f3', seed)
    horizon = 0.42 if portrait else 0.48
    sky(bg, [(0.0, '#bcd2dc'), (0.5, '#dfe9ec'), (1.0, '#f7f1e2')], seed, 0, horizon + 0.01, streaks=0.6)
    glow(bg, 0.7 * w, 0.36 * h, 0.35 * w, 0.18 * h, '#fffae8', 0.7)
    shore = (horizon + (0.2 if portrait else 0.18)) * h
    sea(bg, horizon * h, shore, seed + 1)
    # Light on the water under the sun.
    glow(bg, 0.72 * w, (horizon + 0.03) * h, 0.2 * w, 0.05 * h, '#fff6dc', 0.5)
    # The headland on the right: sandstone cliffs stepping down into the sea, scrub on top.
    hx0 = 0.48 if portrait else 0.6
    prof = fbm(1, 200, 14, seed + 30, 3)[0]
    outline = [(hx0 * w, shore + 0.01 * h)]
    for k in range(60):
        u = k / 59
        x = (hx0 + (1.06 - hx0) * u) * w
        # A sloping shoulder stepping up in ledges from the sea to a long, low scrubby top.
        x01 = min(1.0, u / 0.6)
        rise = x01 * x01 * (3 - 2 * x01)
        step = (math.floor(x01 * 5) / 5 - x01) * 0.012 * h if x01 < 1 else 0
        y = shore - rise * (shore - (horizon - 0.045) * h) + step - (prof[int(u * 199)] - 0.5) * 0.02 * h
        outline.append((x, y))
    outline += [(1.06 * w, shore + 0.05 * h)]
    hm = sandstone(bg, outline, seed + 2, strata=12)
    r = random.Random(seed)
    scrub = Stamp(w, h)
    for k in range(220):
        x = r.uniform(hx0 + 0.08, 1.02) * w
        y = np.interp(x, [p[0] for p in outline[1:-1]], [p[1] for p in outline[1:-1]]) + r.uniform(-3, 5)
        scrub.blob(x, y, s * r.uniform(0.012, 0.03), s * r.uniform(0.008, 0.016), 0, a=0.9, wobble=0.4, n=10, rnd=r)
    body(bg, scrub.mask(), '#5f6f48', seed + 3, opacity=0.92, chalk=0.12, dry=0.3, colour2='#7f8a5a')
    # Rocks at the cliff foot, surf breaking round them, and wave lines rolling in.
    sr = Stamp(w, h)
    for k in range(30):
        x = r.uniform(hx0 - 0.04, 1.0) * w
        sr.blob(x, shore + r.uniform(-0.01, 0.008) * h, s * r.uniform(0.015, 0.045), s * r.uniform(0.008, 0.02), 0, wobble=0.35, n=10, rnd=r)
    body(bg, sr.mask(), '#6e5a4a', seed + 31, opacity=0.95, chalk=0.12, dry=0.2, colour2='#a07a5a')
    for k in range(2):
        yk = horizon * h + (shore - horizon * h) * (0.55 + k * 0.2)
        surf(bg, yk, seed + 40 + k, amp=0.006, n_lines=1, foam='#eef3ef', strength=0.45)
    surf(bg, shore - 0.005 * h, seed + 4, amp=0.006, n_lines=3)
    sea_sand = ridge(w, shore + 0.01 * h, h * 0.006, w / 2, seed + 5)
    sand(bg, sea_sand, seed + 6)
    # Wet sand sheen and the wash's lace edge.
    wet = np.clip(below_curve(w, h, sea_sand) - below_curve(w, h, sea_sand + 0.03 * h), 0, 1)
    bg.multiply(hexc('#b8a888'), blur(wet, 4) * 0.35)
    surf(bg, sea_sand[0] * 0 + shore + 0.012 * h, seed + 7, amp=0.004, n_lines=1)
    glow(bg, 0.7 * w, 0.4 * h, 0.5 * w, 0.4 * h, '#fffaf0', 0.15)

    # mid: the dune in the lower third with spinifex-like grass, pigface trailing to the sand, a path through.
    mid = Layer(w, h)
    dune_top = ridge(w, (0.78 if portrait else 0.74) * h, h * 0.02, w / 2, seed + 10)
    # A pale path cut through the dune toward the light.
    m = below_curve(w, h, dune_top)
    path = poly_mask(w, h, [(0.52 * w, dune_top[int(0.55 * w)] - 2), (0.6 * w, dune_top[int(0.6 * w)] - 2), (0.74 * w, 1.01 * h), (0.4 * w, 1.01 * h)], 2)
    body(mid, m, '#e2cf9e', seed + 11, opacity=0.97, chalk=0.1, stroke=3, dry=0.15, colour2='#d9c9a0', cell=60)
    mid.multiply(hexc('#b49a6a'), blur(m * (1 - path), 20) * 0.25)
    grasses(mid, 0.77, 1.0, seed + 12, n=420, colours=('#7a8a4a', '#9a9a5a', '#c8b47a', '#5f6f3a'), height=(0.03, 0.09), width=1.8, x0=0, x1=0.48, seeds=0.05)
    grasses(mid, 0.77, 1.0, seed + 13, n=380, colours=('#7a8a4a', '#9a9a5a', '#c8b47a', '#5f6f3a'), height=(0.03, 0.09), width=1.8, x0=0.76, x1=1.0, seeds=0.05)
    for (x, y, z) in [(0.12, 0.86, 0.1), (0.3, 0.92, 0.08), (0.85, 0.88, 0.09)]:
        pigface(mid, x * w, y * h, s * z, seed + int(x * 100))
    _clear_centre(mid, w, h, cy=0.42, rx=0.36, ry=0.3)

    # fg: banksia and coastal grass near the bottom corners; salt spray as broken dry-brush.
    fg = Layer(w, h)
    grasses(fg, 0.95, 1.03, seed + 20, n=300, colours=('#6f7d44', '#a8a060', '#d0be86'), height=(0.06, 0.16), width=2.6, x0=0, x1=0.3, seeds=0.08)
    grasses(fg, 0.95, 1.03, seed + 21, n=300, colours=('#6f7d44', '#a8a060', '#d0be86'), height=(0.06, 0.16), width=2.6, x0=0.72, x1=1, seeds=0.08)
    banksia(fg, 0.08 * w, 0.93 * h, s * 0.12, -math.pi / 2 - 0.25, seed + 22)
    banksia(fg, 0.93 * w, 0.95 * h, s * 0.1, -math.pi / 2 + 0.3, seed + 23, colour='#e0b050')
    pigface(fg, 0.22 * w, 1.0 * h, s * 0.13, seed + 24)
    fg.p, fg.a = _soften(fg, 1.2)
    return bg, mid, fg


# ------------------------------------------------------------------------------------------ Native florals


def native_florals(w: int, h: int, seed: int = 41):
    """An Australian native bouquet: waratah, banksia, wattle and eucalyptus framing a quiet ivory centre."""
    s = min(w, h)
    bg = paper(w, h, '#f7f1e6', seed)
    # A soft wash of eucalyptus grey-green and wattle gold behind, like a blotted watercolour ground.
    n = fbm(h, w, s / 3, seed, 4)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.sqrt(((xx / w - 0.5) / 0.6) ** 2 + ((yy / h - 0.46) / 0.45) ** 2)
    ring = np.clip((d - 0.55) * 2.2, 0, 1)
    wash(bg, ring * (n > 0.4), '#b7c2a6', 0.35, seed + 1, wet=10, cell=60)
    wash(bg, ring * (n < 0.38), '#efd9a0', 0.3, seed + 2, wet=10, cell=60)
    glow(bg, 0.5 * w, 0.45 * h, 0.45 * w, 0.3 * h, '#fffbf0', 0.4)

    mid = Layer(w, h)
    r = random.Random(seed + 5)
    # Eucalyptus sprigs, silver-dollar and sickle-leafed, reaching in from every edge.
    sl, sr = Stamp(w, h), Stamp(w, h)
    for (x, y, a) in [(0.0, 0.12, 0.25), (1.0, 0.18, 2.8), (0.0, 0.62, -0.3), (1.0, 0.7, 3.5), (0.3, 1.0, -1.3), (0.72, 1.0, -1.9), (0.25, 0.0, 1.2), (0.78, 0.0, 1.9)]:
        if r.random() < 0.5:
            round_gum_leaves(sr, x * w, y * h, s * r.uniform(0.42, 0.55), a + r.uniform(-0.2, 0.2), r)
        else:
            gum_leaves(sl, x * w, y * h, s * r.uniform(0.44, 0.58), a + r.uniform(-0.2, 0.2), r, n=11)
    body(mid, sl.mask(), '#6f8470', seed + 6, opacity=0.95, chalk=0.12, dry=0.25, colour2='#9db0a0')
    body(mid, sr.mask(), '#8fa39a', seed + 7, opacity=0.95, chalk=0.12, dry=0.2, colour2='#b9c8be')
    for (x, y, l, a) in [(0.0, 0.3, 0.4, -0.2), (1.0, 0.42, 0.42, 3.4), (0.15, 1.0, 0.35, -1.0), (0.9, 0.0, 0.36, 2.2)]:
        wattle(mid, x * w, y * h, s * l, a, seed + int(x * 10 + y * 100))
    banksia(mid, 0.14 * w, 0.84 * h, s * 0.16, -math.pi / 2 + 0.35, seed + 8)
    banksia(mid, 0.86 * w, 0.19 * h, s * 0.13, math.pi / 2 + 0.5, seed + 9, colour='#c97a3a', tip='#6a3420')
    waratah(mid, 0.8 * w, 0.84 * h, s * 0.24, seed + 10)
    waratah(mid, 0.15 * w, 0.15 * h, s * 0.2, seed + 11)
    waratah(mid, 0.92 * w, 0.62 * h, s * 0.13, seed + 12)
    _clear_centre(mid, w, h, cy=0.47, rx=0.36, ry=0.26)

    fg = Layer(w, h)
    sg = Stamp(w, h)
    r = random.Random(seed + 20)
    for (x, y, a) in [(-0.02, 1.0, -0.8), (1.02, 1.0, -2.3), (-0.02, -0.02, 0.8), (1.02, -0.02, 2.3)]:
        gum_leaves(sg, x * w, y * h, s * 0.36, a, r, n=9, leaf=0.36)
    body(fg, sg.mask(), '#4f6a55', seed + 21, opacity=0.9, chalk=0.12, dry=0.25, colour2='#7d9480')
    waratah(fg, 0.5 * w, 1.04 * h, s * 0.13, seed + 22)
    fg.p, fg.a = _soften(fg, 1.6)
    return bg, mid, fg


# ----------------------------------------------------------------------------------------- Outback red earth


def outback(w: int, h: int, seed: int = 51):
    """Red earth at dusk: a huge sky, ochre dunes, spinifex hummocks and Sturt's desert pea in front."""
    s = min(w, h)
    portrait = h > w
    bg = paper(w, h, '#f6eee2', seed)
    horizon = 0.56 if portrait else 0.6
    sky(bg, [(0.0, '#3e3a5e'), (0.25, '#6e5478'), (0.5, '#c27a6e'), (0.78, '#eba070'), (1.0, '#f7cf8e')], seed, 0, horizon + 0.02, streaks=0.7)
    stars(bg, 0.25, seed + 1, n=70)
    glow(bg, 0.42 * w, (horizon - 0.02) * h, 0.5 * w, 0.14 * h, '#ffd29a', 0.7)
    # Far mesa on the horizon.
    xs = np.linspace(0, 1, w)
    mesa = (horizon - 0.005) * h - (np.clip(1 - np.abs((xs - 0.75) / 0.12) ** 6, 0, 1) * 0.035 * h) - (np.clip(1 - np.abs((xs - 0.2) / 0.06) ** 6, 0, 1) * 0.015 * h)
    hill(bg, mesa + (fbm(1, w, w / 20, seed + 2, 2)[0] - 0.5) * 3, '#7a4a5a', seed + 3, colour2='#94586a', strength=0.9, lit='#e8906a', lit_side=0.3)
    dunes(bg, seed + 4, horizon * h, rows=4)

    mid = Layer(w, h)
    r = random.Random(seed + 10)
    for (x, y, z) in [(0.08, 0.76, 0.2), (0.32, 0.8, 0.14), (0.75, 0.77, 0.2), (0.96, 0.84, 0.18), (0.55, 0.88, 0.12), (0.2, 0.92, 0.22), (0.66, 0.95, 0.16)]:
        spinifex(mid, x * w, y * h, s * z, seed + int(x * 100 + y * 10))
    # A lone desert oak / mulga silhouette.
    stt, stl = Stamp(w, h), Stamp(w, h)
    gum_tree(stt, stl, 0.86 * w, 0.72 * h, s * 0.3, r, lean=-0.2)
    body(mid, stl.mask(), '#4e4a36', seed + 11, opacity=0.9, chalk=0.12, dry=0.3, colour2='#6a6040')
    body(mid, stt.mask(), '#5a3a2c', seed + 12, opacity=0.92, chalk=0.1, dry=0.2)
    _clear_centre(mid, w, h, cy=0.42, rx=0.36, ry=0.3)

    fg = Layer(w, h)
    desert_pea(fg, 0.15 * w, 0.92 * h, s * 0.3, seed + 20)
    desert_pea(fg, 0.85 * w, 0.95 * h, s * 0.26, seed + 21)
    desert_pea(fg, 0.5 * w, 1.02 * h, s * 0.2, seed + 24)
    grasses(fg, 0.95, 1.03, seed + 22, n=240, colours=('#c9a24a', '#a8843a', '#e3c77a'), height=(0.04, 0.1), width=2.2, x0=0, x1=0.35)
    grasses(fg, 0.95, 1.03, seed + 23, n=240, colours=('#c9a24a', '#a8843a', '#e3c77a'), height=(0.04, 0.1), width=2.2, x0=0.65, x1=1)
    fg.p, fg.a = _soften(fg, 1.2)
    return bg, mid, fg


SCENES = {
    'vineyard-sunset': vineyard,
    'ivory-arch': arch,
    'coastal-garden': coastal,
    'native-florals': native_florals,
    'outback-red-earth': outback,
}
