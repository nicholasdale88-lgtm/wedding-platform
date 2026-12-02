"""
The Yes List's paint engine: deterministic watercolour and gouache, painted in code (no stock, no tracing).
Every painted file in apps/web/public/themes/ comes from here (see paint_themes.py for the pictures).

The paint model:
  1. Paper first: a warm ground, then fibres and tooth multiplied in (long soft streaks, not TV static).
  2. Washes, not flats: translucent pigment laid as many overlapping, wobbling dabs; a wet soft edge and a
     slightly darker tide line where the wash dried; value noise granulates the pigment.
  3. Gouache body: nearer forms in more opaque, chalky pigment with a visible stroke direction and dry-brush
     breaks on the edges.
  4. Light: a warm key (screened glow), a cool fill, contact shadows; no hard vignette is burnt in.
Layers are kept premultiplied while painting and written with straight alpha.

Run with numpy, scipy and Pillow (AVIF and WebP): python tools/themes/paint_themes.py
"""
from __future__ import annotations

import io
import math
import os
import random

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

# ----------------------------------------------------------------------------------------------- colour


def hexc(h: str) -> np.ndarray:
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], dtype=np.float32)


def mix(a, b, t):
    a = hexc(a) if isinstance(a, str) else a
    b = hexc(b) if isinstance(b, str) else b
    return a * (1 - t) + b * t


# ------------------------------------------------------------------------------------------------ noise


def value_noise(h: int, w: int, cell: float, seed: int) -> np.ndarray:
    """Smooth noise in 0..1 with features about `cell` pixels across (bicubic-upsampled random grid)."""
    r = np.random.default_rng(seed)
    gh, gw = max(2, int(h / cell) + 3), max(2, int(w / cell) + 3)
    g = r.random((gh, gw), dtype=np.float32)
    img = Image.fromarray(g, mode='F').resize((int(gw * cell), int(gh * cell)), Image.BICUBIC)
    a = np.asarray(img, dtype=np.float32)
    oy, ox = int(cell), int(cell)
    return np.clip(a[oy:oy + h, ox:ox + w], 0, 1)


def fbm(h: int, w: int, cell: float, seed: int, octaves: int = 4, gain: float = 0.5) -> np.ndarray:
    out = np.zeros((h, w), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        out += amp * value_noise(h, w, max(2.0, cell / (2 ** o)), seed + 101 * o)
        tot += amp
        amp *= gain
    return out / tot


def fibres(h: int, w: int, seed: int, length: float = 90, width: float = 2.2) -> np.ndarray:
    """Paper fibres: long, thin, soft streaks at many angles (0..1, mean ~0.5)."""
    acc = np.zeros((h, w), np.float32)
    r = random.Random(seed)
    for k in range(5):
        ang = r.uniform(0, 180)
        side = int(math.hypot(h, w)) + 4
        base = value_noise(int(side / width) + 2, int(side / length) + 2, 1.0, seed + k)
        img = Image.fromarray(base, mode='F').resize((side, side), Image.BILINEAR).rotate(ang, Image.BILINEAR)
        a = np.asarray(img, dtype=np.float32)
        y0, x0 = (side - h) // 2, (side - w) // 2
        acc += a[y0:y0 + h, x0:x0 + w]
    acc /= 5
    return (acc - acc.mean()) * 2.2 + 0.5


# ------------------------------------------------------------------------------------------------ layer


class Layer:
    """Premultiplied RGB + alpha, float32."""

    def __init__(self, w: int, h: int, ground: str | None = None):
        self.w, self.h = w, h
        self.p = np.zeros((h, w, 3), np.float32)
        self.a = np.zeros((h, w), np.float32)
        if ground:
            self.p[:] = hexc(ground)
            self.a[:] = 1

    # -- blending
    def over(self, colour, alpha: np.ndarray):
        """Paint `colour` (rgb or an (h,w,3) field) at per-pixel `alpha` over the layer (normal)."""
        alpha = np.clip(alpha, 0, 1)[..., None]
        col = colour if isinstance(colour, np.ndarray) and colour.ndim == 3 else np.asarray(colour, np.float32)
        self.p = col * alpha + self.p * (1 - alpha)
        self.a = alpha[..., 0] + self.a * (1 - alpha[..., 0])

    def multiply(self, colour, alpha: np.ndarray):
        """A transparent watercolour glaze: the paper and paint below darken towards `colour`."""
        alpha = np.clip(alpha, 0, 1)[..., None]
        col = colour if isinstance(colour, np.ndarray) and colour.ndim == 3 else np.asarray(colour, np.float32)
        self.p = self.p * (1 - alpha + alpha * col)

    def screen(self, colour, alpha: np.ndarray):
        alpha = np.clip(alpha, 0, 1)[..., None]
        col = np.asarray(colour, np.float32)
        lit = 1 - (1 - self.p) * (1 - col)
        self.p = self.p * (1 - alpha) + lit * alpha * self.a[..., None] + lit * alpha * (1 - self.a[..., None]) * 0

    def comp(self, other: 'Layer'):
        """`other` over this layer."""
        self.p = other.p + self.p * (1 - other.a[..., None])
        self.a = other.a + self.a * (1 - other.a)

    def copy(self) -> 'Layer':
        l = Layer(self.w, self.h)
        l.p, l.a = self.p.copy(), self.a.copy()
        return l

    def image(self, alpha: bool) -> Image.Image:
        if alpha:
            a = np.clip(self.a, 0, 1)
            rgb = np.where(a[..., None] > 1e-4, self.p / np.maximum(a[..., None], 1e-4), 0)
            arr = np.dstack([np.clip(rgb, 0, 1), a])
            return Image.fromarray((arr * 255 + 0.5).astype(np.uint8), 'RGBA')
        rgb = self.p + (1 - self.a[..., None]) * 1.0
        return Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGB')


# -------------------------------------------------------------------------------------------- the paper


def paper(w: int, h: int, colour: str, seed: int, tooth: float = 0.05) -> Layer:
    l = Layer(w, h, colour)
    f = fibres(h, w, seed, length=max(40, w / 14), width=2.0)
    t = fbm(h, w, 6, seed + 7, 3)
    shade = 1 - tooth * (0.55 * (f - 0.5) * 2 + 0.45 * (t - 0.5) * 2)
    l.p *= np.clip(shade, 0.8, 1.06)[..., None]
    return l


# --------------------------------------------------------------------------------------------- masks


def poly_mask(w: int, h: int, pts, ss: int = 1) -> np.ndarray:
    img = Image.new('L', (w * ss, h * ss), 0)
    ImageDraw.Draw(img).polygon([(x * ss, y * ss) for x, y in pts], fill=255)
    if ss > 1:
        img = img.resize((w, h), Image.LANCZOS)
    return np.asarray(img, np.float32) / 255


def warp(mask: np.ndarray, amount: float, cell: float, seed: int) -> np.ndarray:
    """Push a mask's edges about with noise, so no edge is ruled or geometric."""
    h, w = mask.shape
    dx = (value_noise(h, w, cell, seed) - 0.5) * 2 * amount
    dy = (value_noise(h, w, cell, seed + 1) - 0.5) * 2 * amount
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    return ndimage.map_coordinates(mask, [yy + dy, xx + dx], order=1, mode='nearest')


def blur(a: np.ndarray, s: float) -> np.ndarray:
    return ndimage.gaussian_filter(a, s) if s > 0 else a


def below_curve(w: int, h: int, ys: np.ndarray) -> np.ndarray:
    """1 below the curve y = ys[x] (a hill, the sea's edge), 0 above."""
    yy = np.arange(h, dtype=np.float32)[:, None]
    return np.clip(yy - ys[None, :] + 0.5, 0, 1)


def ridge(w: int, base: float, amp: float, cell: float, seed: int, octaves=4) -> np.ndarray:
    n = fbm(1, w, cell, seed, octaves)[0]
    return base + (n - 0.5) * 2 * amp


# -------------------------------------------------------------------------------------------- the brush


def wash(layer: Layer, mask: np.ndarray, colour, strength: float, seed: int, *, wet: float = 6, gran: float = 0.35,
         tide: float = 0.5, cell: float = 30, mode: str = 'multiply', dabs: bool = True):
    """A watercolour wash over `mask`: built from overlapping wobbling dabs, soft wet edge, granulated, with a
    darker tide line where it dried."""
    h, w = mask.shape
    m = warp(mask, wet * 1.5, cell * 1.6, seed) if wet else mask
    m = blur(m, wet * 0.6)
    if dabs:
        # Overlapping dabs: the wash is uneven, as if laid with a loaded brush in passes.
        d = fbm(h, w, cell, seed + 3, 3)
        m = m * (0.72 + 0.5 * d)
    g = fbm(h, w, max(3, cell / 6), seed + 9, 3)
    a = m * strength * (1 + gran * (g - 0.5) * 2)
    if tide:
        edge = np.clip(m - blur(m, 3.5), 0, 1)
        a = a + edge * tide * strength * 1.6
    col = colour if isinstance(colour, np.ndarray) else hexc(colour)
    (layer.multiply if mode == 'multiply' else layer.over)(col, np.clip(a, 0, 1))


def body(layer: Layer, mask: np.ndarray, colour, seed: int, *, opacity: float = 0.92, chalk: float = 0.08,
         stroke: float = 0.0, dry: float = 0.25, cell: float = 18, colour2=None):
    """Gouache: opaque, chalky pigment with a stroke direction (degrees) and dry-brush breaks at the edges."""
    h, w = mask.shape
    col = hexc(colour) if isinstance(colour, str) else colour
    # Stroke texture: noise stretched along the stroke direction.
    side = int(math.hypot(h, w)) + 4
    base = value_noise(int(side / 3) + 2, int(side / 9) + 2, 1.0, seed)
    img = Image.fromarray(base, mode='F').resize((side, side), Image.BICUBIC).rotate(stroke, Image.BILINEAR)
    y0, x0 = (side - h) // 2, (side - w) // 2
    st = np.asarray(img, np.float32)[y0:y0 + h, x0:x0 + w]
    # Brush marks plus a softer mottle, so the paint has body without reading as wood grain.
    tex = (st - 0.5) * 1.2 + (fbm(h, w, max(4.0, cell), seed + 2, 3) - 0.5) * 1.4
    if colour2 is not None:
        c2 = hexc(colour2) if isinstance(colour2, str) else colour2
        t = np.clip(fbm(h, w, cell * 3, seed + 5, 3), 0, 1)[..., None]
        field = col * (1 - t) + c2 * t
    else:
        field = np.broadcast_to(col, (h, w, 3)).copy()
    field = field * (1 + chalk * tex[..., None])
    # Dry brush: near the edge, the pigment breaks up.
    soft = blur(mask, 1.2)
    edge = np.clip(1 - np.abs(soft - 0.5) * 2, 0, 1)
    breaks = np.clip((st - (0.5 - dry)) * 6, 0, 1)
    a = soft * opacity * (1 - edge * (1 - breaks) * dry * 2)
    layer.over(np.clip(field, 0, 1), np.clip(a, 0, 1))


def glow(layer: Layer, cx: float, cy: float, rx: float, ry: float, colour, strength: float):
    """Warm light, screened in (no hard disk)."""
    h, w = layer.h, layer.w
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2
    a = np.exp(-d * 1.6) * strength
    col = hexc(colour) if isinstance(colour, str) else colour
    layer.p = layer.p + (1 - layer.p) * col * a[..., None] * layer.a[..., None]


def shade(layer: Layer, mask: np.ndarray, colour, strength: float, s: float = 8):
    """A soft shadow or cool fill (multiply, blurred)."""
    layer.multiply(hexc(colour) if isinstance(colour, str) else colour, np.clip(blur(mask, s) * strength, 0, 1))


# ------------------------------------------------------------------------------------------- stamping


class Stamp:
    """Many small marks drawn into one alpha mask at 2x, then laid with one colour (fast)."""

    def __init__(self, w: int, h: int, ss: int = 2):
        self.w, self.h, self.ss = w, h, ss
        self.img = Image.new('L', (w * ss, h * ss), 0)
        self.d = ImageDraw.Draw(self.img)

    def blob(self, x, y, rx, ry, rot=0.0, a=1.0, wobble=0.25, n=10, rnd: random.Random | None = None):
        r = rnd or random
        s = self.ss
        pts = []
        for i in range(n):
            t = 2 * math.pi * i / n
            k = 1 + r.uniform(-wobble, wobble)
            px, py = math.cos(t) * rx * k, math.sin(t) * ry * k
            c, si = math.cos(rot), math.sin(rot)
            pts.append(((x + px * c - py * si) * s, (y + px * si + py * c) * s))
        self.d.polygon(pts, fill=int(255 * a))

    def poly(self, pts, a=1.0):
        s = self.ss
        self.d.polygon([(x * s, y * s) for x, y in pts], fill=int(255 * a))

    def line(self, pts, width, a=1.0):
        s = self.ss
        self.d.line([(x * s, y * s) for x, y in pts], fill=int(255 * a), width=max(1, int(width * s)), joint='curve')

    def ellipse(self, x, y, rx, ry, a=1.0):
        s = self.ss
        self.d.ellipse([(x - rx) * s, (y - ry) * s, (x + rx) * s, (y + ry) * s], fill=int(255 * a))

    def mask(self) -> np.ndarray:
        img = self.img.resize((self.w, self.h), Image.LANCZOS) if self.ss > 1 else self.img
        return np.asarray(img, np.float32) / 255


def leaf_pts(x, y, length, width, ang, bend=0.0, n=14):
    """A pointed leaf outline from its base (x, y), pointing at `ang` (radians), bending to one side."""
    pts_l, pts_r = [], []
    for i in range(n + 1):
        t = i / n
        wdt = width * math.sin(math.pi * t) ** 0.9 * (1 - 0.25 * t)
        cx = t * length
        cy = bend * length * t * t
        pts_l.append((cx, cy - wdt / 2))
        pts_r.append((cx, cy + wdt / 2))
    pts = pts_l + pts_r[::-1]
    c, s = math.cos(ang), math.sin(ang)
    return [(x + px * c - py * s, y + px * s + py * c) for px, py in pts]


def bezier(p0, p1, p2, n=24):
    return [((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0], (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]) for t in (i / n for i in range(n + 1))]


# -------------------------------------------------------------------------------------------- export


def save_fit(img: Image.Image, path: str, fmt: str, budget_kb: float, q0: int = 82, qmin: int = 30) -> tuple[int, int]:
    """Save at the best quality that fits the budget. Returns (bytes, quality)."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    q = q0
    while True:
        buf = io.BytesIO()
        if fmt == 'webp':
            img.save(buf, 'WEBP', quality=q, method=6, exact=img.mode == 'RGBA')
        else:
            img.save(buf, 'AVIF', quality=q, speed=4)
        n = buf.tell()
        if n <= budget_kb * 1024 or q <= qmin:
            with open(path, 'wb') as fh:
                fh.write(buf.getvalue())
            return n, q
        q -= 4
