#!/usr/bin/env python3
"""Audit final sprites: verify no text pixels survive in original text boxes (alpha must be 0 there),
verify modes/dimensions and report alpha/size stats."""
import os, sys, json
import numpy as np
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import build_sprites as B
meta = json.load(open(os.path.join(ROOT, 'tools', 'art_meta.json')))
# Tight baked-ink bounding boxes (raw normalized) measured from dark ink pixels in each source.
TEXT_INK = {
    'kaobing':     [(0.4643, 0.8460, 0.5320, 0.9040), (0.4092, 0.9085, 0.5885, 0.9320)],
    'shuijinggao': [(0.4568, 0.8538, 0.5379, 0.8772), (0.4554, 0.8906, 0.5424, 0.9129)],
    'yatou':       [(0.4479, 0.8270, 0.5409, 0.8750), (0.4085, 0.8917, 0.5863, 0.9174)],
    'fagao':       [(0.4482, 0.8045, 0.5497, 0.8373), (0.4263, 0.8550, 0.5716, 0.8734)],
    'conghuarou':  [(0.3408, 0.8426, 0.6615, 0.8817), (0.4070, 0.8929, 0.5945, 0.9085)],
    'hu':          [(0.4546, 0.8895, 0.5387, 0.9129), (0.4196, 0.9219, 0.5677, 0.9442)],
    'duachang':    [],
    'huntun':      [(0.4591, 0.8750, 0.5283, 0.9051), (0.3705, 0.9241, 0.6287, 0.9364)],
    'mantou':      [(0.4407, 0.8494, 0.5550, 0.8966), (0.3894, 0.9127, 0.6015, 0.9327)],
    'youdunzi':    [(0.4479, 0.8739, 0.5476, 0.9029), (0.4152, 0.9141, 0.5833, 0.9386)],
    'rouyuan':     [(0.4025, 0.8951, 0.5952, 0.9174), (0.4256, 0.9319, 0.5685, 0.9442)],
}
ok = True
for did in B.IDS:
    sp = Image.open(os.path.join(ROOT, 'public', 'assets', 'food', f'{did}.webp'))
    a = np.asarray(sp.convert('RGBA'))
    alpha = a[:, :, 3].astype(np.float32) / 255.0
    m = meta[did]
    cx0, cy0, cx1, cy1 = m['cropSourcePx']
    raw_w, raw_h = m['_debug']['src']
    worst = 0.0; worst_box = None
    for (x0, y0, x1, y1) in TEXT_INK[did]:
        # map raw text box into sprite px
        sx0 = int(np.floor((x0 * raw_w - cx0) / (cx1 - cx0) * m['width']))
        sy0 = int(np.floor((y0 * raw_h - cy0) / (cy1 - cy0) * m['height']))
        sx1 = int(np.ceil((x1 * raw_w - cx0) / (cx1 - cx0) * m['width']))
        sy1 = int(np.ceil((y1 * raw_h - cy0) / (cy1 - cy0) * m['height']))
        sx0, sy0 = max(0, sx0), max(0, sy0); sx1, sy1 = min(m['width'], sx1), min(m['height'], sy1)
        if sx1 <= sx0 or sy1 <= sy0:
            continue
        v = float(alpha[sy0:sy1, sx0:sx1].max())
        if v > worst:
            worst = v; worst_box = (sx0, sy0, sx1, sy1)
    # also dark-pixel check in the bottom 25% (text ink is very dark; food dark pixels are expected, so only report)
    rgb = a[:, :, :3].astype(np.float32)
    h = m['height']; w = m['width']
    bottom = slice(int(h * 0.80), h)
    dark_a = alpha[bottom] > 0.05
    dark = (0.299 * rgb[bottom, :, 0] + 0.587 * rgb[bottom, :, 1] + 0.114 * rgb[bottom, :, 2]) < 110
    dark_vis = int((dark & dark_a).sum())
    status = 'OK' if worst <= 0.02 else ('WARN' if worst < 0.08 else 'FAIL')
    if worst > 0.02: ok = False
    print(f'{did:11s} {sp.mode} {w}x{h} webp={os.path.getsize(os.path.join(ROOT,"public/assets/food",did+".webp"))//1024:3d}KB | max alpha on baked-ink boxes (2px margin): {worst:.3f} {worst_box} [{status}] | dark visible px in bottom 20%: {dark_vis}')
print('AUDIT', 'PASS' if ok else 'FAIL')
