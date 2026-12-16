#!/usr/bin/env python3
"""Generate seamless fine watercolor-paper tile + soft warm page wash for 龙游十一味.
Pure numpy + PIL.  All noise is synthesized in the frequency domain (periodic) or with
wrap-around stamping, so the 1024 tile is mathematically seamless.
"""
import os, sys, math
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'assets', 'textures')
PREV = os.path.join(ROOT, 'tools', '_preview')
os.makedirs(OUT, exist_ok=True); os.makedirs(PREV, exist_ok=True)
T = np.array([242.0, 232.0, 216.0], dtype=np.float32)


def fft_noise(ny, nx, rng, f_lo=0.0, f_hi=0.5, beta=1.0):
    """Periodic gaussian random field band-limited to [f_lo, f_hi] cycles/px with 1/f^beta falloff."""
    fy = np.fft.fftfreq(ny)[:, None]
    fx = np.fft.fftfreq(nx)[None, :]
    f = np.sqrt(fx * fx + fy * fy)
    amp = np.zeros_like(f)
    m = (f >= max(f_lo, 1e-4)) & (f <= f_hi)
    amp[m] = 1.0 / np.power(f[m], beta)
    # soft band edges
    if f_lo > 0:
        amp *= 1.0 / (1.0 + (f_lo / np.maximum(f, 1e-6)) ** 4)
    amp *= 1.0 / (1.0 + (f / max(f_hi, 1e-6)) ** 6)
    amp[0, 0] = 0.0
    phase = rng.standard_normal((ny, nx)) + 1j * rng.standard_normal((ny, nx))
    F = phase * amp
    out = np.fft.ifft2(F).real.astype(np.float32)
    out -= out.mean()
    s = out.std()
    if s > 0:
        out /= s
    return out


def wrap_stamp(arr, cx, cy, angle, length, width, strength, rng):
    """Stamp a soft short curved fibre with wrap-around."""
    n = 48
    t = np.linspace(-0.5, 0.5, n)
    bend = rng.uniform(-0.35, 0.35) * length
    # quadratic curve along local coordinates
    lx = t * length
    ly = bend * (t * t - 0.25)
    ca, sa = math.cos(angle), math.sin(angle)
    xs = cx + lx * ca - ly * sa
    ys = cy + lx * sa + ly * ca
    # interpolate along curve
    steps = int(length * 1.6) + 2
    tt = np.linspace(0, 1, steps)
    x = np.interp(tt, np.linspace(0, 1, n), xs)
    y = np.interp(tt, np.linspace(0, 1, n), ys)
    H, W = arr.shape
    rad = int(math.ceil(width * 2.2))
    for px, py in zip(x, y):
        ix, iy = int(round(px)), int(round(py))
        for dy in range(-rad, rad + 1):
            for dx in range(-rad, rad + 1):
                d2 = dx * dx + dy * dy
                w = math.exp(-d2 / (2.0 * (width * 0.55) ** 2))
                if w < 0.015:
                    continue
                # taper ends
                arr[(iy + dy) % H, (ix + dx) % W] += strength * w * 0.08


def make_grain(size=1024, seed=20261215):
    """Near-white cold-press watercolour paper tile, designed to be laid over the
    oatmeal page with `mix-blend-mode: multiply` (mean near white -> page tone is
    preserved; only mottling / tooth / fibres darken it subtly)."""
    rng = np.random.default_rng(seed)
    # ---- periodic multi-scale fields (cycles/px) ----
    low_shared = fft_noise(size, size, rng, f_lo=1/420, f_hi=1/85, beta=1.35)
    low_r = fft_noise(size, size, rng, f_lo=1/460, f_hi=1/110, beta=1.3)
    low_b = fft_noise(size, size, rng, f_lo=1/460, f_hi=1/110, beta=1.3)
    warm = fft_noise(size, size, rng, f_lo=1/700, f_hi=1/170, beta=1.2)
    mid = fft_noise(size, size, rng, f_lo=1/72, f_hi=1/15, beta=0.9)
    mid2 = fft_noise(size, size, rng, f_lo=1/54, f_hi=1/12, beta=0.8)
    fine = fft_noise(size, size, rng, f_lo=1/6, f_hi=0.5, beta=0.15)
    tooth = fft_noise(size, size, rng, f_lo=1/2.8, f_hi=0.5, beta=0.0)
    clump = 0.76 + 0.24 * np.clip(mid2, -1.7, 1.7) / 1.7
    # ---- faint fibres (short soft arcs, wrap-stamped); mostly slightly darker ----
    fib = np.zeros((size, size), dtype=np.float32)
    for i in range(90):
        cx = rng.uniform(0, size); cy = rng.uniform(0, size)
        ang = rng.uniform(0, math.pi * 2)
        ln = rng.uniform(10, 56)
        wd = rng.uniform(0.45, 1.05)
        st = rng.uniform(0.4, 1.0) * (1 if i % 4 else -1) * rng.choice([-1, 1])
        wrap_stamp(fib, cx, cy, ang, ln, wd, st, rng)
    fib = np.clip(fib, -1.2, 1.2)
    s = fib.std()
    if s > 0:
        fib = (fib - fib.mean()) / s
        fib = np.clip(fib, -2.2, 2.2)
    # ---- compose around warm white: slight luminance mottling + tooth + fibres ----
    lum = 1.55 * low_shared + 1.05 * mid + 1.55 * (fine * clump) + 0.85 * tooth
    R = 253.6 + lum + 1.0 * warm + 0.6 * low_r - 0.9 * fib
    G = 252.6 + lum + 0.2 * warm + 0.2 * low_r + 0.4 * low_b - 1.1 * fib
    B = 250.2 + lum - 0.7 * warm + 0.6 * low_b - 1.5 * fib
    rgb = np.clip(np.stack([R, G, B], axis=2), 0, 255)
    arr = np.round(rgb).astype(np.uint8)
    img = Image.fromarray(arr, 'RGB')
    return img, arr


def make_wash(w=1600, h=1200, seed=77):
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    nx = (xx / (w - 1)) * 2 - 1
    ny = (yy / (h - 1)) * 2 - 1
    r = np.sqrt((nx * 0.92) ** 2 + (ny * 0.92) ** 2)
    # soft warm vignette: centre slightly lighter & warmer, edges slightly deeper oatmeal
    vig = np.clip((r - 0.25) / 0.95, 0, 1)
    vig = vig * vig * (3 - 2 * vig)
    # very soft large-scale watercolour washes (sum of broad gaussians)
    wash = np.zeros((h, w), dtype=np.float32)
    spec = [
        # (cx, cy, sx, sy, amp, tilt) normalized coords
        (0.18, 0.22, 0.30, 0.28, 0.9, 0.15),
        (0.82, 0.16, 0.28, 0.24, -0.7, -0.2),
        (0.74, 0.80, 0.34, 0.30, 0.8, 0.1),
        (0.22, 0.82, 0.32, 0.26, -0.6, -0.1),
        (0.50, 0.48, 0.42, 0.30, 0.35, 0.0),
        (0.56, 0.10, 0.20, 0.14, -0.45, 0.2),
        (0.10, 0.56, 0.18, 0.24, 0.45, -0.25),
    ]
    for (cx, cy, sx, sy, amp, tilt) in spec:
        dx = nx - (cx * 2 - 1); dy = ny - (cy * 2 - 1)
        c, s = math.cos(tilt), math.sin(tilt)
        u = (dx * c + dy * s) / sx; v = (-dx * s + dy * c) / sy
        wash += amp * np.exp(-(u * u + v * v) * 0.5)
    wash = np.clip(wash, -1.6, 1.6)
    # gentle hue split: warm ochre vs pale rose / tea
    warmfield = fft_noise(h, w, rng, f_lo=1/900, f_hi=1/220, beta=1.3)
    R = T[0] - 5.6 * vig + 2.6 * wash + 1.3 * warmfield + 0.7 * fft_noise(h, w, rng, 1/500, 1/90, 1.6)
    G = T[1] - 6.0 * vig + 2.3 * wash + 0.8 * warmfield + 0.7 * fft_noise(h, w, rng, 1/500, 1/90, 1.6)
    B = T[2] - 7.0 * vig + 1.9 * wash - 0.9 * warmfield + 0.8 * fft_noise(h, w, rng, 1/500, 1/90, 1.6)
    rgb = np.clip(np.stack([R, G, B], axis=2), 0, 255)
    # recentre so the wash mean is exactly #F2E8D8 (centre slightly above T, corners gently below)
    means = rgb.reshape(-1, 3).mean(axis=0, dtype=np.float64)
    rgb = np.clip(rgb + (T[None, None, :] - means[None, None, :]).astype(np.float32), 0, 255)
    arr = np.round(rgb).astype(np.uint8)
    return Image.fromarray(arr, 'RGB'), arr


def edge_continuity(arr):
    """Ratio of wrap-around edge difference to mean interior neighbour difference (1.0 = seamless)."""
    a = arr.astype(np.float32)
    inner_h = np.abs(a[:, 1:] - a[:, :-1]).mean()
    inner_v = np.abs(a[1:, :] - a[:-1, :]).mean()
    wrap_h = np.abs(a[:, 0] - a[:, -1]).mean()
    wrap_v = np.abs(a[0, :] - a[-1, :]).mean()
    return wrap_h / inner_h, wrap_v / inner_v


def main():
    g_img, g_arr = make_grain(1024)
    p_grain = os.path.join(OUT, 'paper-grain.png')
    g_img.save(p_grain, 'PNG', optimize=True)
    eh, ev = edge_continuity(g_arr)
    print(f'paper-grain.png {g_img.size} {os.path.getsize(p_grain)//1024}KB | mean={g_arr.reshape(-1,3).mean(0, dtype=np.float64).round(2)} std={g_arr.reshape(-1,3).std(0, dtype=np.float64).round(2)} | seam ratio h={eh:.2f} v={ev:.2f}')

    w_img, w_arr = make_wash(1600, 1200)
    p_wash = os.path.join(OUT, 'paper-wash.png')
    w_img.save(p_wash, 'PNG', optimize=True)
    print(f'paper-wash.png {w_img.size} {os.path.getsize(p_wash)//1024}KB | mean={w_arr.reshape(-1,3).mean(0, dtype=np.float64).round(2)} std={w_arr.reshape(-1,3).std(0, dtype=np.float64).round(2)}')

    # previews: 2x2 tile of grain on T, and wash + grain composite
    Timg = Image.new('RGB', (1024, 1024), tuple(int(v) for v in T))
    tiled = Image.new('RGB', (2048, 2048))
    for j in range(2):
        for i in range(2):
            tiled.paste(g_img, (i * 1024, j * 1024))
    tiled.resize((1024, 1024), Image.LANCZOS).save(os.path.join(PREV, 'grain-tiled-2x2.jpg'), quality=92)
    # composite sample: wash 1600x1200 resized to 1280x960 + tiled grain at 1024 with 0.7 opacity? simple: wash base + grain centered repeat
    comp = w_img.resize((1280, 960), Image.LANCZOS).convert('RGB')
    tile = Image.new('RGB', (1280, 960))
    for j in range(2):
        for i in range(2):
            tile.paste(g_img, (i * 1024, j * 1024))
    tile = tile.crop((0, 0, 1280, 960))
    comp = Image.blend(comp, Image.blend(comp, tile, 0.55), 0.5)
    comp.save(os.path.join(PREV, 'paper-wash-composite.jpg'), quality=92)


if __name__ == '__main__':
    main()
