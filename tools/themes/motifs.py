"""
Painted motifs for the theme scenes, all our own drawing: Australian landforms and plants (gum trees, vines,
banksia, waratah, wattle, pigface, Sturt's desert pea, spinifex), sky, sea and surf. Each paints into a Layer
with the gouache engine (gouache.py). Sizes are in pixels; callers scale by the canvas.
"""
from __future__ import annotations

import math
import random

import numpy as np

from gouache import (Layer, Stamp, below_curve, blur, body, fbm, hexc, leaf_pts, mix, poly_mask, ridge, value_noise,
                     warp, wash, bezier)


# ------------------------------------------------------------------------------------------------- sky


def sky(l: Layer, stops: list[tuple[float, str]], seed: int, top: float = 0, bottom: float = 1, streaks: float = 0.5):
    """A sky laid as graded washes, top to bottom, granulated, with soft cloud streaks."""
    h, w = l.h, l.w
    yy = np.linspace(0, 1, h, dtype=np.float32)
    # Each stop's colour as a smooth field.
    pos = np.array([s[0] for s in stops], np.float32)
    cols = np.array([hexc(s[1]) for s in stops], np.float32)
    t = np.clip((yy - top) / max(1e-3, bottom - top), 0, 1)
    col = np.stack([np.interp(t, pos, cols[:, k]) for k in range(3)], -1)
    n = fbm(h, w, w / 3, seed, 4)
    field = col[:, None, :] * (1 + (n[..., None] - 0.5) * 0.06)
    mask = np.zeros((h, w), np.float32)
    mask[int(top * h):int(bottom * h)] = 1
    mask = blur(mask, 4)
    l.over(np.clip(field, 0, 1), mask * 0.97)
    # Granulation and the passes of the brush.
    wash(l, mask, mix(stops[-1][1], '#ffffff', 0.4), 0.10, seed + 4, wet=0, gran=0.9, tide=0, cell=w / 5)
    if streaks:
        r = random.Random(seed)
        st = Stamp(w, h)
        for _ in range(int(14 * streaks)):
            y = r.uniform(top + 0.04, top + (bottom - top) * 0.75) * h
            x = r.uniform(-0.2, 1.0) * w
            st.blob(x, y, r.uniform(0.18, 0.45) * w, r.uniform(0.006, 0.02) * h, r.uniform(-0.04, 0.04), a=r.uniform(0.3, 0.7), wobble=0.3, n=18, rnd=r)
        m = blur(st.mask(), 10)
        wash(l, m, '#fff3dc', 0.0, seed + 5, wet=0, tide=0)
        l.over(hexc('#fff4de'), m * 0.35 * streaks)
        shade(l, np.roll(m, int(h * 0.006), 0), '#c98a70', 0.18 * streaks, 4)


def shade(l: Layer, mask, colour, strength, s=6):
    l.multiply(hexc(colour), np.clip(blur(mask, s) * strength, 0, 1))


# ----------------------------------------------------------------------------------------------- land


def hill(l: Layer, ys: np.ndarray, colour: str, seed: int, *, colour2: str | None = None, strength=0.9, lit: str | None = None, lit_side: float = 1.0, opaque=True):
    """A hill or range: a granulated gouache mass below the ridge line `ys`, its crest lit from one side."""
    h, w = l.h, l.w
    m = below_curve(w, h, ys)
    m = warp(m, 2.5, 18, seed)
    if opaque:
        body(l, m, colour, seed, opacity=strength, chalk=0.07, stroke=4, dry=0.12, colour2=colour2, cell=60)
    else:
        wash(l, m, colour, strength, seed, wet=3, cell=50, mode='over')
    if lit:
        # Rim light along the crest, stronger on the lit side.
        crest = np.clip(m - np.roll(m, int(h * 0.012), 0), 0, 1)
        crest = blur(crest, 3)
        side = np.linspace(1 - lit_side, lit_side, w, dtype=np.float32)[None, :] if lit_side != 0.5 else 1
        l.over(hexc(lit), np.clip(crest * 0.55 * (0.4 + side), 0, 1))
    # Soft fold shadows on the face.
    n = fbm(h, w, w / 6, seed + 13, 3)
    shade(l, m * np.clip((n - 0.55) * 3, 0, 1), '#6b4a52', 0.18, 12)
    return m


def gum_tree(st_trunk: Stamp, st_leaf: Stamp, x, y, height, r: random.Random, lean=0.0):
    """A eucalypt: a pale, leaning trunk forking into limbs, with open, drooping clumps of leaves."""
    trunk_w = height * 0.045
    top = (x + lean * height * 0.3, y - height * 0.55)
    pts = bezier((x, y), (x + lean * height * 0.1, y - height * 0.3), top, 12)
    for i in range(len(pts) - 1):
        wdt = trunk_w * (1 - i / len(pts) * 0.5)
        st_trunk.line([pts[i], pts[i + 1]], wdt)
    tips = []
    for k in range(r.randint(3, 5)):
        ang = -math.pi / 2 + r.uniform(-0.9, 0.9)
        ln = height * r.uniform(0.25, 0.45)
        end = (top[0] + math.cos(ang) * ln, top[1] + math.sin(ang) * ln * 0.9)
        mid = ((top[0] + end[0]) / 2 + r.uniform(-1, 1) * ln * 0.15, (top[1] + end[1]) / 2)
        seg = bezier(top, mid, end, 8)
        for i in range(len(seg) - 1):
            st_trunk.line([seg[i], seg[i + 1]], trunk_w * 0.55 * (1 - i / len(seg) * 0.7))
        tips.append(end)
        tips.append(mid)
    for tx, ty in tips:
        for _ in range(r.randint(5, 9)):
            cx, cy = tx + r.gauss(0, height * 0.08), ty + r.gauss(0, height * 0.05)
            st_leaf.blob(cx, cy, height * r.uniform(0.05, 0.11), height * r.uniform(0.025, 0.05), r.uniform(-0.3, 0.3), a=r.uniform(0.5, 0.9), wobble=0.45, n=12, rnd=r)


def vine_rows(l: Layer, vx, vy, y_top, seed, *, rows=15, spread=3.2, dark='#2f3d26', leaf='#55693a', rust='#a0602e', lit='#e3bf68', grass='#c9a463', soil='#9a7a52', fade=0.0):
    """Vine rows running away to a vanishing point (vx, vy): hedges of leaves on their trellis, lit from the right,
    with mown grass and turned soil between, each row casting its shadow to the left."""
    h, w = l.h, l.w
    r = random.Random(seed)
    ground = np.zeros((h, w), np.float32)
    ground[int(y_top):] = 1
    ground = blur(ground, 2)
    body(l, ground, grass, seed, opacity=0.96, chalk=0.12, stroke=90, dry=0.1, colour2=mix(grass, soil, 0.5), cell=30)
    order = sorted(range(rows), key=lambda i: abs((i + 0.5) / rows - 0.5))
    for i in order:
        t = (i + 0.5) / rows
        bx = vx + (t - 0.5) * w * spread
        def at(s):
            return (vx + (bx - vx) * s, vy + (h * 1.02 - vy) * s)
        # The strip of soil under the row.
        pts_l, pts_r = [], []
        for k in range(30):
            s = k / 29
            px, py = at(s)
            if py < y_top:
                continue
            half = 1 + s * w * 0.03
            pts_l.append((px - half, py))
            pts_r.append((px + half, py))
        if len(pts_l) > 2:
            sm = warp(poly_mask(w, h, pts_l + pts_r[::-1], 2), 2, 10, seed + i)
            body(l, sm, soil, seed + 200 + i, opacity=0.6, chalk=0.15, dry=0.4)
        # Shadow first (to the left of the hedge), then the hedge: dark underside, leaves, lit tops.
        sd, sl, sh, sr, sp = Stamp(w, h), Stamp(w, h), Stamp(w, h), Stamp(w, h), Stamp(w, h)
        n = int(1100 * (0.3 + abs(t - 0.5) * 1.6))
        for k in range(n):
            s = r.random() ** 0.55
            px, py = at(s)
            if py < y_top + 1:
                continue
            hgt = 2 + s * h * 0.13
            size = 1 + s * w * 0.03
            ox = r.gauss(0, 1) * (0.5 + s * w * 0.016)
            oy = -r.uniform(0.15, 1.0) * hgt
            sd.blob(px + ox - size * 0.6 - s * w * 0.02, py + size * 0.3, size * 1.3, size * 0.5, 0, a=0.6, wobble=0.4, n=8, rnd=r)
            sl.blob(px + ox, py + oy, size, size * 0.8, r.uniform(0, 3), a=0.9, wobble=0.55, n=9, rnd=r)
            if oy < -hgt * 0.55 and ox > -size * 0.3:
                sh.blob(px + ox + size * 0.35, py + oy - size * 0.25, size * 0.55, size * 0.4, r.uniform(0, 3), a=0.8, wobble=0.5, n=7, rnd=r)
            if r.random() < 0.04:
                sr.blob(px + ox, py + oy, size * 0.8, size * 0.6, 0, a=0.8, wobble=0.5, n=7, rnd=r)
        for k in range(14):
            s = (k + 0.5) / 14
            px, py = at(s)
            if py < y_top:
                continue
            hgt = 2 + s * h * 0.14
            sp.line([(px, py), (px, py - hgt)], max(1, s * w * 0.004))
        l.multiply(hexc('#5a3d2a'), blur(sd.mask(), 1.5) * 0.45)
        body(l, sp.mask(), '#6e5440', seed + 300 + i, opacity=0.85, chalk=0.1, dry=0.2)
        body(l, sl.mask(), leaf, seed + 50 + i, opacity=0.95, chalk=0.14, dry=0.25, colour2=dark, cell=10)
        l.multiply(hexc(dark), blur(sl.mask() * (1 - blur(sh.mask(), 2)), 3) * 0.35)
        body(l, sr.mask(), rust, seed + 80 + i, opacity=0.8, chalk=0.1, dry=0.2, colour2='#c98a3e')
        l.over(mix(lit, leaf, 0.45), blur(sh.mask(), 0.9) * 0.45)
    if fade:
        yy = np.arange(h, dtype=np.float32)[:, None]
        haze = np.clip(1 - (yy - y_top) / (h * 0.14), 0, 1) * (yy >= y_top) * np.ones((1, w), np.float32)
        l.over(hexc('#f2c58a'), haze * fade)


# --------------------------------------------------------------------------------------- plants (near)


def gum_leaves(st: Stamp, x, y, length, ang, r: random.Random, n=9, leaf=0.32, droop=0.6):
    """A eucalyptus sprig: a thin stem with long, sickle-shaped leaves hanging off it."""
    stem = bezier((x, y), (x + math.cos(ang) * length * 0.5, y + math.sin(ang) * length * 0.5 + length * 0.1 * droop), (x + math.cos(ang) * length, y + math.sin(ang) * length + length * 0.25 * droop), 16)
    st.line(stem, max(1.5, length * 0.012))
    for i in range(n):
        p = stem[int((i + 1) / (n + 1) * (len(stem) - 1))]
        side = 1 if i % 2 else -1
        a = ang + side * r.uniform(0.6, 1.1) + droop * 0.5
        st.poly(leaf_pts(p[0], p[1], length * leaf * r.uniform(0.8, 1.15), length * leaf * 0.22, a, bend=0.25 * side), a=r.uniform(0.75, 1))


def round_gum_leaves(st: Stamp, x, y, length, ang, r: random.Random, n=8):
    """Silver-dollar eucalyptus: round, paired leaves along a stem."""
    stem = bezier((x, y), (x + math.cos(ang) * length * 0.5 + length * 0.08, y + math.sin(ang) * length * 0.5), (x + math.cos(ang) * length, y + math.sin(ang) * length), 16)
    st.line(stem, max(1.5, length * 0.012))
    for i in range(n):
        p = stem[int((i + 0.6) / n * (len(stem) - 1))]
        rad = length * 0.085 * (1 - i / n * 0.45)
        for side in (-1, 1):
            a = ang + side * math.pi / 2
            st.blob(p[0] + math.cos(a) * rad * 0.9, p[1] + math.sin(a) * rad * 0.9, rad, rad * 0.92, a, a=r.uniform(0.75, 1), wobble=0.08, n=16, rnd=r)


def banksia(l: Layer, x, y, size, ang, seed, colour='#d9a441', tip='#8a4b22', leaf='#55663f'):
    """A banksia: an upright cylinder of fine bristles (gold to rust at the tips), saw-edged leaves below."""
    h, w = l.h, l.w
    r = random.Random(seed)
    # Saw-edged leaves fanning from the base.
    st = Stamp(w, h)
    for k in range(7):
        a = ang + math.pi + r.uniform(-1.1, 1.1)
        ln = size * r.uniform(1.0, 1.6)
        pts = leaf_pts(x, y, ln, size * 0.22, a, bend=r.uniform(-0.2, 0.2), n=22)
        # Serrations: notch the outline.
        sp = [(px + (r.uniform(-1, 1) * size * 0.03 if j % 2 else 0), py + (r.uniform(-1, 1) * size * 0.03 if j % 2 else 0)) for j, (px, py) in enumerate(pts)]
        st.poly(sp)
    body(l, st.mask(), leaf, seed, opacity=0.95, chalk=0.1, stroke=math.degrees(ang), dry=0.25, colour2='#7e8b5c')
    # The cone: bristles in rows, a cylinder seen side-on.
    st_b, st_t, st_d = Stamp(w, h), Stamp(w, h), Stamp(w, h)
    c, s = math.cos(ang), math.sin(ang)
    for k in range(int(size * 9)):
        u = r.uniform(0, 1)  # along the cone
        v = r.uniform(-1, 1)  # across it
        rad = size * 0.32 * (1 - 0.35 * u) * math.sqrt(max(0, 1 - (2 * u - 1) ** 8))
        px = x + c * u * size * 1.4 - s * v * rad
        py = y + s * u * size * 1.4 + c * v * rad
        bl = size * 0.09
        a2 = ang + math.pi / 2 * (1 if v > 0 else -1) * 0.6 + r.uniform(-0.3, 0.3)
        end = (px + math.cos(a2) * bl, py + math.sin(a2) * bl)
        (st_d if v < -0.4 else st_b).line([(px, py), end], max(1, size * 0.018))
        if r.random() < 0.6:
            st_t.ellipse(end[0], end[1], size * 0.014, size * 0.014)
    body(l, st_b.mask(), colour, seed + 1, opacity=0.95, chalk=0.12, dry=0.2)
    body(l, st_d.mask(), mix(colour, tip, 0.55), seed + 2, opacity=0.9, chalk=0.12, dry=0.2)
    body(l, st_t.mask(), tip, seed + 3, opacity=0.85, chalk=0.1, dry=0.1)


def waratah(l: Layer, x, y, size, seed, red='#b3242c', deep='#6e1420', leaf='#4d5f3a'):
    """A waratah: a dome of curved red florets on a ring of large red bracts, leathery leaves below."""
    h, w = l.h, l.w
    r = random.Random(seed)
    st = Stamp(w, h)
    for k in range(5):
        a = math.pi / 2 + r.uniform(-1.0, 1.0)
        st.poly(leaf_pts(x + r.uniform(-1, 1) * size * 0.2, y + size * 0.5, size * r.uniform(1.0, 1.4), size * 0.3, a, bend=r.uniform(-0.3, 0.3)))
    body(l, st.mask(), leaf, seed, opacity=0.95, chalk=0.1, stroke=80, dry=0.25, colour2='#6d7d4c')
    # Bracts: a ring of long red petals splaying out under the dome.
    sb = Stamp(w, h)
    for k in range(11):
        a = math.pi + k / 10 * math.pi + r.uniform(-0.1, 0.1)
        sb.poly(leaf_pts(x + math.cos(a) * size * 0.1, y + size * 0.25, size * r.uniform(0.55, 0.75), size * 0.2, a - math.pi * 0.0 + (0.3 if a > 1.5 * math.pi else -0.3) * 0, bend=0.15))
    body(l, sb.mask(), red, seed + 1, opacity=0.95, chalk=0.12, dry=0.2, colour2=deep)
    # The dome of florets: rows of small curved strokes.
    sd, sh = Stamp(w, h), Stamp(w, h)
    for k in range(int(size * 4)):
        u = r.uniform(-1, 1)
        v = r.uniform(0, 1)
        px = x + u * size * 0.42 * math.sqrt(1 - v * 0.7)
        py = y - v * size * 0.65 + abs(u) * size * 0.08
        cl = size * 0.07
        pts = bezier((px, py + cl), (px - cl * 0.6 * np.sign(u + 1e-3), py), (px, py - cl * 0.2), 6)
        sd.line(pts, max(1.4, size * 0.03))
        if u > 0.2 and v > 0.3:
            sh.ellipse(px, py - cl * 0.2, size * 0.012, size * 0.012)
    body(l, sd.mask(), mix(red, deep, 0.25), seed + 2, opacity=0.95, chalk=0.12, dry=0.2, colour2=red)
    l.over(hexc('#f0a28e'), blur(sh.mask(), 0.6) * 0.6)


def wattle(l: Layer, x, y, length, ang, seed, gold='#e8b828', leaf='#6f7d4a'):
    """A wattle sprig: a slender stem, narrow grey-green leaves, and clusters of golden pom-poms."""
    h, w = l.h, l.w
    r = random.Random(seed)
    st, sp, sl = Stamp(w, h), Stamp(w, h), Stamp(w, h)
    stem = bezier((x, y), (x + math.cos(ang) * length * 0.5, y + math.sin(ang) * length * 0.5 - length * 0.08), (x + math.cos(ang) * length, y + math.sin(ang) * length), 20)
    st.line(stem, max(1.2, length * 0.01))
    for i in range(10):
        p = stem[int((i + 0.5) / 10 * (len(stem) - 1))]
        side = 1 if i % 2 else -1
        st.poly(leaf_pts(p[0], p[1], length * 0.28, length * 0.035, ang + side * 0.7, bend=0.1 * side))
        for j in range(r.randint(3, 6)):
            bx = p[0] + math.cos(ang - side * 0.9) * length * r.uniform(0.04, 0.16) + r.gauss(0, length * 0.02)
            by = p[1] + math.sin(ang - side * 0.9) * length * r.uniform(0.04, 0.16) + r.gauss(0, length * 0.02)
            rad = length * r.uniform(0.018, 0.03)
            # A pom-pom: a fuzzy ball of tiny dots.
            for _ in range(14):
                a = r.uniform(0, 2 * math.pi)
                d = rad * math.sqrt(r.random())
                sp.ellipse(bx + math.cos(a) * d, by + math.sin(a) * d, rad * 0.35, rad * 0.35)
            sl.ellipse(bx - rad * 0.3, by - rad * 0.3, rad * 0.45, rad * 0.45)
    body(l, st.mask(), leaf, seed, opacity=0.92, chalk=0.1, stroke=math.degrees(ang), dry=0.25, colour2='#8c9668')
    body(l, sp.mask(), gold, seed + 1, opacity=0.95, chalk=0.15, dry=0.1, colour2='#c98f1c')
    l.over(hexc('#fff0a8'), blur(sl.mask(), 1) * 0.5)


def pigface(l: Layer, x, y, size, seed, petal='#d63c8c', leaf='#6c8a3a'):
    """Pigface: fleshy, finger-like three-sided leaves trailing over sand, with bright magenta daisies."""
    h, w = l.h, l.w
    r = random.Random(seed)
    st, sh = Stamp(w, h), Stamp(w, h)
    for k in range(int(9 + size / 12)):
        a = r.uniform(-math.pi, 0)
        ln = size * r.uniform(0.5, 1.0)
        bx, by = x + r.gauss(0, size * 0.35), y + r.gauss(0, size * 0.1)
        st.poly(leaf_pts(bx, by, ln, size * 0.09, a, bend=r.uniform(-0.25, 0.25), n=10))
        sh.poly(leaf_pts(bx, by + size * 0.02, ln, size * 0.04, a, bend=0, n=8))
    body(l, st.mask(), leaf, seed, opacity=0.95, chalk=0.12, dry=0.25, colour2='#9bb04a')
    l.multiply(hexc('#7a5a2a'), blur(sh.mask(), 1) * 0.25)
    for k in range(r.randint(2, 4)):
        fx, fy = x + r.gauss(0, size * 0.4), y - r.uniform(0.1, 0.5) * size
        rad = size * r.uniform(0.22, 0.3)
        sp = Stamp(w, h)
        for j in range(34):
            a = j / 34 * 2 * math.pi + r.uniform(-0.05, 0.05)
            sp.poly(leaf_pts(fx, fy, rad * r.uniform(0.85, 1.05), rad * 0.11, a, n=6))
        body(l, sp.mask(), petal, seed + 10 + k, opacity=0.95, chalk=0.1, dry=0.15, colour2='#f07ab4')
        sc = Stamp(w, h)
        sc.ellipse(fx, fy, rad * 0.22, rad * 0.22)
        body(l, sc.mask(), '#f2d24a', seed + 20 + k, opacity=0.95, chalk=0.2, dry=0.2)


def desert_pea(l: Layer, x, y, size, seed, red='#c8202c', boss='#1d1416', leaf='#8a9a78'):
    """Sturt's desert pea: a ring of red, claw-like flowers, each with a glossy black boss, over grey leaves."""
    h, w = l.h, l.w
    r = random.Random(seed)
    st = Stamp(w, h)
    for k in range(9):
        a = r.uniform(0, math.pi) + math.pi * 0.0
        bx = x + r.gauss(0, size * 0.5)
        st.blob(bx, y + size * 0.55 + r.gauss(0, size * 0.08), size * 0.16, size * 0.09, r.uniform(0, 3), wobble=0.3, n=12, rnd=r)
    body(l, st.mask(), leaf, seed, opacity=0.9, chalk=0.15, dry=0.25, colour2='#b6c2a0')
    for k in range(5):
        a = -math.pi / 2 + (k - 2) * 0.55
        fx, fy = x + math.cos(a) * size * 0.45, y + math.sin(a) * size * 0.35
        sr, sb, shl = Stamp(w, h), Stamp(w, h), Stamp(w, h)
        # The standard (big upper petal) and the keel, red.
        sr.poly(leaf_pts(fx, fy, size * 0.42, size * 0.24, a - 0.9, bend=0.25))
        sr.poly(leaf_pts(fx, fy, size * 0.38, size * 0.14, a + 1.6, bend=-0.3))
        body(l, sr.mask(), red, seed + 3 + k, opacity=0.96, chalk=0.1, dry=0.15, colour2='#e0443e')
        sb.blob(fx + math.cos(a - 0.9) * size * 0.08, fy + math.sin(a - 0.9) * size * 0.08, size * 0.08, size * 0.065, a, wobble=0.1, n=14, rnd=r)
        body(l, sb.mask(), boss, seed + 9 + k, opacity=0.97, chalk=0.05, dry=0.05)
        shl.ellipse(fx + math.cos(a - 0.9) * size * 0.06, fy + math.sin(a - 0.9) * size * 0.06 - size * 0.02, size * 0.018, size * 0.012)
        l.over(hexc('#ffffff'), blur(shl.mask(), 0.8) * 0.7)


def spinifex(l: Layer, x, y, size, seed, gold='#c9a24a', base='#8a7a3a'):
    """A spinifex hummock: a rounded mound of fine, spiky blades, gold on top, olive below."""
    h, w = l.h, l.w
    r = random.Random(seed)
    sb, st = Stamp(w, h), Stamp(w, h)
    for k in range(int(size * 3)):
        a = -math.pi / 2 + r.gauss(0, 0.75)
        bx = x + r.gauss(0, size * 0.35)
        by = y + abs(r.gauss(0, size * 0.04))
        ln = size * r.uniform(0.3, 0.7) * (1 - abs(bx - x) / (size * 1.2))
        end = (bx + math.cos(a) * ln, by + math.sin(a) * ln)
        (st if r.random() < 0.55 else sb).line([(bx, by), end], max(1, size * 0.012))
    body(l, sb.mask(), base, seed, opacity=0.9, chalk=0.12, dry=0.3)
    body(l, st.mask(), gold, seed + 1, opacity=0.9, chalk=0.15, dry=0.3, colour2='#e3c77a')


def grasses(l: Layer, y0, y1, seed, *, n=400, colours=('#7a8a4a', '#a89a5a', '#c8b47a'), height=(0.04, 0.12), lean=0.15, width=1.6, x0=0.0, x1=1.0, seeds=0.0):
    """Blades of grass along the bottom: thin curved strokes in a few colours, a few seed-heads."""
    h, w = l.h, l.w
    r = random.Random(seed)
    stamps = [Stamp(w, h) for _ in colours]
    ss = Stamp(w, h)
    for k in range(n):
        x = r.uniform(x0, x1) * w
        y = r.uniform(y0, y1) * h
        ln = r.uniform(*height) * h
        a = -math.pi / 2 + r.gauss(lean * (1 if x > w / 2 else -1) * 0.5, 0.25)
        end = (x + math.cos(a) * ln, y + math.sin(a) * ln)
        mid = ((x + end[0]) / 2 + r.gauss(0, ln * 0.1), (y + end[1]) / 2)
        stamps[k % len(colours)].line(bezier((x, y), mid, end, 8), width * r.uniform(0.7, 1.6))
        if seeds and r.random() < seeds:
            for j in range(6):
                ss.ellipse(end[0] + r.gauss(0, 2), end[1] + j * 3, 1.6, 2.6)
    for i, (st, c) in enumerate(zip(stamps, colours)):
        body(l, st.mask(), c, seed + i, opacity=0.9, chalk=0.12, dry=0.35)
    if seeds:
        body(l, ss.mask(), '#d9c48a', seed + 9, opacity=0.9, chalk=0.12, dry=0.2)


def rose(l: Layer, x, y, size, seed, colour='#e8b7b0', deep='#c98a86', light='#fbe4dc'):
    """An open garden rose: overlapping cupped petals spiralling to a deeper centre."""
    h, w = l.h, l.w
    r = random.Random(seed)
    for ring, (rad, col, n) in enumerate([(1.0, colour, 7), (0.72, mix(colour, deep, 0.3), 6), (0.48, mix(colour, deep, 0.6), 5), (0.26, deep, 4)]):
        st, sl = Stamp(w, h), Stamp(w, h)
        for k in range(n):
            a = k / n * 2 * math.pi + ring * 0.5 + r.uniform(-0.15, 0.15)
            px, py = x + math.cos(a) * size * rad * 0.35, y + math.sin(a) * size * rad * 0.3
            st.blob(px, py, size * rad * 0.42, size * rad * 0.3, a, wobble=0.18, n=14, rnd=r)
            sl.blob(px + math.cos(a) * size * rad * 0.15, py + math.sin(a) * size * rad * 0.12 - size * 0.03, size * rad * 0.22, size * rad * 0.08, a, wobble=0.3, n=10, rnd=r)
        body(l, st.mask(), col, seed + ring, opacity=0.95, chalk=0.08, dry=0.12, colour2=mix(col, '#ffffff', 0.25))
        l.over(hexc(light), blur(sl.mask(), 1.2) * 0.45)
        l.multiply(hexc(deep), blur(np.roll(st.mask(), int(size * 0.04), 0) * (1 - st.mask()), 2) * 0.25)


def jasmine(st: Stamp, x, y, size, r: random.Random):
    """A small white star-jasmine flower (five twisted petals)."""
    for k in range(5):
        a = k / 5 * 2 * math.pi + r.uniform(-0.1, 0.1)
        st.poly(leaf_pts(x, y, size, size * 0.38, a, bend=0.35, n=8))


# ------------------------------------------------------------------------------------------- sea & sand


def sea(l: Layer, y_h, y_shore, seed, deep='#2f6070', light='#7fa6ae', sky_tint='#cfe0e4'):
    """The sea from the horizon to the shore: graded teal-slate, broken horizontal strokes, light on the water."""
    h, w = l.h, l.w
    yy = np.arange(h, dtype=np.float32)[:, None]
    m = np.clip(yy - y_h, 0, 1) * np.ones((1, w), np.float32)
    t = np.clip((yy - y_h) / max(1, y_shore - y_h), 0, 1)
    col = (hexc(light) * (1 - t[..., None]) + hexc(deep) * t[..., None]) * np.ones((1, w, 1), np.float32)
    col = col * 0.55 + hexc(sky_tint) * 0.0 + col * 0.45
    l.over(np.clip(col, 0, 1), m * 0.97)
    r = random.Random(seed)
    st, sd = Stamp(w, h), Stamp(w, h)
    for k in range(320):
        y = r.uniform(y_h + 2, y_shore)
        s = (y - y_h) / max(1, y_shore - y_h)
        x = r.uniform(-0.1, 1.1) * w
        ln = w * r.uniform(0.02, 0.12) * (0.3 + s)
        (st if r.random() < 0.55 else sd).line([(x, y), (x + ln, y + r.uniform(-0.4, 0.4))], max(1, 1 + s * 3))
    l.over(mix(light, '#ffffff', 0.35), blur(st.mask(), 0.8) * 0.22)
    l.multiply(hexc(deep), blur(sd.mask(), 0.8) * 0.14)


def surf(l: Layer, y_line, seed, amp=0.012, foam='#f7f4ea', n_lines=3, strength=1.0):
    """Soft breaking surf: dry-brushed white lines along the shore, broken and uneven, not cartoon foam."""
    h, w = l.h, l.w
    r = random.Random(seed)
    for k in range(n_lines):
        ys = ridge(w, y_line - k * h * 0.025, h * amp, w / 3, seed + k)
        st = Stamp(w, h)
        x = 0
        while x < w:
            ln = r.uniform(0.04, 0.2) * w
            seg = [(xx, ys[min(w - 1, int(xx))] + r.uniform(-1.5, 1.5)) for xx in np.linspace(x, min(w, x + ln), 10)]
            st.line(seg, max(1.5, h * 0.004 * (1.6 - k * 0.4)))
            x += ln + r.uniform(0.0, 0.08) * w
        m = st.mask()
        brk = np.clip((fbm(h, w, 6, seed + 20 + k, 2) - 0.35) * 3, 0, 1)
        l.over(hexc(foam), blur(m, 1.0) * brk * (0.95 - k * 0.2) * strength)


def sand(l: Layer, ys, seed, colour='#e6d3a8', shadow='#b49a6a'):
    h, w = l.h, l.w
    m = below_curve(w, h, ys)
    body(l, m, colour, seed, opacity=0.97, chalk=0.08, stroke=2, dry=0.1, colour2=mix(colour, '#ffffff', 0.25), cell=80)
    n = fbm(h, w, w / 8, seed + 5, 3)
    l.multiply(hexc(shadow), np.clip(m * (n - 0.55) * 1.2, 0, 1) * 0.5)
    return m


def sandstone(l: Layer, outline, seed, *, base='#d9a066', light='#f1c995', dark='#8c5a34', strata=26):
    """A sandstone headland: a cliff mass in ochre and peach with horizontal strata and honeycomb weathering,
    lit from the upper right."""
    h, w = l.h, l.w
    m = poly_mask(w, h, outline, 2)
    m = warp(m, 4, 12, seed)
    body(l, m, base, seed, opacity=0.97, chalk=0.12, stroke=2, dry=0.2, colour2=light, cell=40)
    r = random.Random(seed)
    ys = [p[1] for p in outline]
    y0, y1 = min(ys), max(ys)
    st, sl = Stamp(w, h), Stamp(w, h)
    for k in range(strata):
        y = y0 + (y1 - y0) * (k + r.random() * 0.6) / strata
        x = min(p[0] for p in outline)
        x1 = max(p[0] for p in outline)
        pts = [(xx, y + math.sin(xx * 0.01 + k) * 2 + r.uniform(-1, 1)) for xx in np.linspace(x, x1, 40)]
        st.line(pts, r.uniform(1, 3))
        sl.line([(px, py - 3) for px, py in pts], r.uniform(1, 2))
    # Strata: soft, broken and warped, not ruled.
    sm = warp(st.mask(), 6, 30, seed + 3) * (fbm(h, w, 40, seed + 4, 2) > 0.42)
    l.multiply(hexc(dark), blur(sm * m, 1.6) * 0.22)
    l.over(hexc(light), blur(warp(sl.mask(), 6, 30, seed + 5) * m, 1.4) * 0.16)
    # Vertical weathering streaks down the cliff face.
    sv = Stamp(w, h)
    for k in range(int(w / 9)):
        x = r.uniform(min(p[0] for p in outline), w)
        y = r.uniform(y0, y1)
        sv.line([(x, y), (x + r.uniform(-3, 3), y + r.uniform(0.03, 0.12) * h)], r.uniform(1, 3))
    l.multiply(hexc(dark), blur(sv.mask() * m, 2) * 0.15)
    # Honeycomb weathering: small dark pocks.
    sp = Stamp(w, h)
    for k in range(int(w * h / 5000)):
        x, y = r.uniform(0, w), r.uniform(y0, y1)
        sp.blob(x, y, r.uniform(1.5, 4), r.uniform(1, 3), 0, wobble=0.3, n=8, rnd=r)
    l.multiply(hexc(dark), blur(sp.mask() * m, 0.6) * 0.35)
    # Light from the upper right: the right faces glow, the left falls into shade.
    xx = np.linspace(0, 1, w, dtype=np.float32)[None, :]
    l.over(hexc(light), np.clip(m * (xx - 0.5) * 0.5, 0, 1))
    l.multiply(hexc('#6a4a52'), np.clip(m * (0.5 - xx) * 0.6, 0, 1))
    return m


def dunes(l: Layer, seed, y0, *, ochre='#c8562a', light='#e8894a', dark='#7a2e1c', ripples=True, rows=4):
    """Red-earth dunes rolling back to the horizon: each crest lit gold on one side, shadowed on the other."""
    h, w = l.h, l.w
    r = random.Random(seed)
    for k in range(rows):
        s = k / max(1, rows - 1)
        base = y0 + (h - y0) * (0.04 + s * 0.55)
        ys = ridge(w, base, h * (0.035 + 0.05 * s), w / (0.8 + r.random() * 0.6), seed + k * 7, 2)
        col = mix(mix(ochre, '#d9a07a', 0.45 * (1 - s)), dark, 0.0)
        m = below_curve(w, h, ys)
        body(l, m, col, seed + k, opacity=0.97, chalk=0.1, stroke=3, dry=0.12, colour2=mix(col, light, 0.35), cell=70)
        crest = blur(np.clip(m - np.roll(m, int(h * 0.02), 0), 0, 1), 5)
        l.over(hexc('#f4b47a'), crest * (0.7 - 0.1 * s))
        # The shaded face below each crest.
        face = np.clip(m - np.roll(m, int(h * 0.06), 0), 0, 1)
        n = fbm(h, w, w / 4, seed + k + 30, 2)
        l.multiply(hexc(dark), blur(face * (n > 0.45), 10) * 0.45)
        if ripples and s > 0.3:
            st = Stamp(w, h)
            for j in range(int(40 * s)):
                y = r.uniform(base + h * 0.02, h)
                x = r.uniform(0, w)
                st.line(bezier((x, y), (x + w * 0.04, y - 3), (x + w * 0.1, y), 8), 1.2)
            l.multiply(hexc(dark), blur(st.mask() * m, 0.7) * 0.25)


def stars(l: Layer, y1, seed, n=60):
    h, w = l.h, l.w
    r = random.Random(seed)
    st = Stamp(w, h)
    for k in range(n):
        x, y = r.uniform(0, w), r.uniform(0, y1) * h * (r.random() ** 1.5)
        rr = r.uniform(0.6, 1.8)
        st.ellipse(x, y, rr, rr)
    l.over(hexc('#fff6e0'), blur(st.mask(), 0.6) * 0.8)
