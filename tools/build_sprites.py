#!/usr/bin/env python3
"""Build all 11 龙游十一味 food sprites from the hand-painted raw sources.

Pure numpy + PIL.  For each dish:
  1. estimate local paper tone, normalize paper toward #F2E8D8 (food untouched)
  2. extract content support (food, shadows, crumbs, splashes, steam) with text boxes excluded
  3. build a soft organic alpha matte (content-aware feather + text guard + edge fade)
  4. crop tightly around content, resample premultiplied to max long side 1100
  5. write RGBA WebP (public/assets/food) + PNG master (tools/masters) + metadata
Also writes tools/art_meta.json with crop + remapped anchor data for art.json.
"""
import os, sys, json, time, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
import artlib as A

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'tools')
OUT_FOOD = os.path.join(ROOT, 'public', 'assets', 'food')
OUT_MASTER = os.path.join(ROOT, 'tools', 'masters')
PREVIEW = os.path.join(ROOT, 'tools', '_preview')
for d in (OUT_FOOD, OUT_MASTER, PREVIEW):
    os.makedirs(d, exist_ok=True)

LONG_SIDE = 1100

# text exclusion boxes in raw normalized coords (measured from ink pixels, generous margin)
TEXT_BOXES = {
    'kaobing':     [(0.390, 0.836, 0.610, 0.945)],
    'shuijinggao': [(0.430, 0.845, 0.570, 0.925)],
    'yatou':       [(0.390, 0.816, 0.610, 0.932)],
    'fagao':       [(0.400, 0.795, 0.600, 0.885)],
    'conghuarou':  [(0.320, 0.836, 0.680, 0.915)],
    'hu':          [(0.400, 0.883, 0.600, 0.950)],
    'duachang':    [],
    'huntun':      [(0.350, 0.868, 0.650, 0.950)],
    'mantou':      [(0.385, 0.840, 0.615, 0.940)],
    'youdunzi':    [(0.390, 0.862, 0.610, 0.948)],
    'rouyuan':     [(0.380, 0.888, 0.620, 0.955)],
}

# extra non-content background marks to ignore for support (not for alpha guarding)
DROP_BOXES = {
    # rouyuan: warm background wash above the steamer (not steam, no painted food)
    'rouyuan': [(0.42, 0.000, 0.70, 0.062)],
}

# per-dish tweaks
CFG = {
    'kaobing':     dict(pad=26, notes='Two baked flatbreads, cut face + chili-oil drip, crumbs and painted steam kept.'),
    'shuijinggao': dict(pad=26, notes='Crystal jelly with mint leaf; soft gel shadow kept, heavy paper grain removed by component filter.'),
    'yatou':       dict(pad=26, notes='Braised duck heads; painted steam wisps at top/left kept, bottom title removed with a bottom-centre notch.'),
    'fagao':       dict(pad=26, notes='Steamed rice cakes; pale cake faces fully preserved (hole-filled), painted shadow right kept; faint steam dropped.'),
    'conghuarou':  dict(pad=26, notes='Crispy scallion pork fritters; crumbs and watercolour shadow kept.'),
    'hu':          dict(pad=26, notes='Rice-paste bowl with full left spoon handle; wide watercolour shadow kept, bottom title notched out.'),
    'duachang':    dict(pad=28, notes='Sticky rice sausage; source was already textless, only paper tone normalized and edges feathered.'),
    'huntun':      dict(pad=26, notes='Wonton bowl with spoon handle; soft shadow kept, bottom title notched out.'),
    'mantou':      dict(pad=28, notes='Eight scallion buns; watercolour splashes/dots and top steam kept, title+subtitle notched out at bottom centre.'),
    'youdunzi':    dict(pad=26, notes='Three fried radish fritters with cut face and chili; shadow kept, bottom text excluded.'),
    'rouyuan':     dict(pad=26, notes='Bamboo steamer with four meatballs; shadow kept, faint background wash above steamer dropped, bottom text notched out.'),
}

# anchors from src/data/dishes.js (raw 3:2 normalized), remapped to sprite coords
RAW_ANCHORS = {
    'kaobing':     dict(steam=[(0.42,0.14),(0.62,0.11),(0.76,0.22)], hero=(0.58,0.48), drip=(0.68,0.62), crumb=(0.74,0.82), bite=(0.69,0.34)),
    'shuijinggao': dict(steam=[(0.42,0.16),(0.58,0.12)], hero=(0.52,0.52), crumb=(0.74,0.82), bite=(0.62,0.42)),
    'yatou':       dict(steam=[(0.44,0.08),(0.60,0.13),(0.33,0.20)], hero=(0.58,0.32), crumb=(0.78,0.78), bite=(0.71,0.46)),
    'fagao':       dict(steam=[(0.46,0.10),(0.60,0.16),(0.34,0.22)], hero=(0.50,0.56), crumb=(0.72,0.86), bite=(0.44,0.70)),
    'conghuarou':  dict(steam=[(0.38,0.12),(0.58,0.10)], hero=(0.55,0.62), crumb=(0.72,0.82), bite=(0.72,0.40)),
    'hu':          dict(steam=[(0.48,0.12),(0.64,0.18),(0.56,0.06)], hero=(0.56,0.39), drip=(0.565,0.40), crumb=(0.68,0.76), bite=(0.56,0.60)),
    'duachang':    dict(steam=[(0.54,0.10),(0.70,0.16)], hero=(0.39,0.74), crumb=(0.78,0.85), bite=(0.38,0.76)),
    'huntun':      dict(steam=[(0.48,0.06),(0.64,0.12),(0.38,0.10)], hero=(0.52,0.55), drip=(0.54,0.46), crumb=(0.68,0.76), bite=(0.56,0.56)),
    'mantou':      dict(steam=[(0.36,0.10),(0.54,0.06),(0.68,0.13)], hero=(0.47,0.68), crumb=(0.70,0.86), bite=(0.52,0.76)),
    'youdunzi':    dict(steam=[(0.38,0.10),(0.63,0.16)], hero=(0.32,0.74), crumb=(0.62,0.88), bite=(0.73,0.46)),
    'rouyuan':     dict(steam=[(0.40,0.08),(0.57,0.13),(0.68,0.20)], hero=(0.42,0.62), crumb=(0.65,0.84), bite=(0.36,0.65)),
}

IDS = ['kaobing','shuijinggao','yatou','fagao','conghuarou','hu','duachang','huntun','mantou','youdunzi','rouyuan']


def keep_components(support, d, log=None):
    labels = A.label_components(support)
    comps = A.component_stats(labels, d)
    if not comps:
        return support
    scale = (support.shape[1] / 1344.0) ** 2
    main = comps[0]['label']
    keep_ids = []
    for c in comps:
        a, md, mn = c['area'], c['max_d'], c['mean_d']
        ok = False
        if c['label'] == main:
            ok = True
        elif md >= 36 and a >= 10:                       # crumbs, paint flecks, strong splashes
            ok = True
        elif a >= 140 * scale and mn >= 16.8:            # steam, splashes, soft shadow islands
            ok = True
        elif a >= 600 * scale and mn >= 14.5 and md >= 20:  # big faint steam wisps
            ok = True
        elif a >= 40 * scale and md >= 24 and mn >= 19:  # small paint specks
            ok = True
        if ok:
            keep_ids.append(c['label'])
        elif log is not None and a >= 20:
            log.append((c['label'], a, round(md,1), round(mn,1), c['bbox']))
    return np.isin(labels, keep_ids)


def remap_anchors(did, crop, alpha_box):
    """Map raw 3:2 anchors into sprite-normalized coords; clamp onto visible content."""
    x0, y0, x1, y1 = crop
    a = RAW_ANCHORS[did]
    sw = (x1 - x0)
    sh = (y1 - y0)
    # build alpha occupancy grid from alpha_box for validation (normalized 0..1)
    out = {}
    def map_pt(p, clamp=True):
        nx = (p[0] - x0) / sw
        ny = (p[1] - y0) / sh
        return [round(float(np.clip(nx, 0.02, 0.98)), 4), round(float(np.clip(ny, 0.02, 0.98)), 4)]
    out['steam'] = [map_pt(p) for p in a.get('steam', [])]
    if 'hero' in a: out['hero'] = map_pt(a['hero'])
    if 'drip' in a: out['drip'] = map_pt(a['drip'])
    if 'crumb' in a: out['crumb'] = map_pt(a['crumb'])
    if 'bite' in a: out['bite'] = map_pt(a['bite'])
    return out


def process(did):
    t0 = time.time()
    cfg = CFG[did]
    im = Image.open(os.path.join(RAW, f'raw-{did}.png')).convert('RGB')
    a = np.asarray(im).astype(np.float32)
    h, w = a.shape[:2]
    scale = w / 1344.0
    P_local, P0, paper = A.estimate_paper(a)
    corr, dcorr, wgt = A.paper_normalize(a, P_local, lo=9.0, hi=32.0)

    text_boxes = TEXT_BOXES[did]
    drop_boxes = DROP_BOXES.get(did, [])
    support, d, strong, midm = A.content_support(
        a, P_local, text_boxes + drop_boxes,
        mid=13.0, strong=28.0,
        broad_sigma=3.0 * scale, broad_thr=0.5, conn_r=int(round(6 * scale)))
    log = []
    support = keep_components(support, d, log)
    support = A.fill_holes(support)
    # light closing to seal pale-food slivers between items
    support = A.fill_holes(A.erode(A.dilate(support, int(round(2 * scale))), int(round(2 * scale))))

    ys, xs = np.where(support)
    sx0, sy0, sx1, sy1 = int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1
    pad = int(round(cfg['pad'] * scale))
    cx0 = max(0, sx0 - pad); cy0 = max(0, sy0 - pad)
    cx1 = min(w, sx1 + pad); cy1 = min(h, sy1 + pad)
    crop = (cx0 / w, cy0 / h, cx1 / w, cy1 / h)

    # hybrid alpha matte (computed on full image so blur is not clipped at crop edge)
    # (a) tight core: food / shadow / crumbs stay fully opaque, soft 4-6px organic edge
    r_dil = max(2, int(round(3 * scale)))
    core = A.gauss_blur(A.dilate(support, r_dil).astype(np.float32), 3.5 * scale)
    alpha_core = A.smoothstep(core, 0.24, 0.86)
    # (b) soft content-aware tail: shadow edges, faint steam and anti-aliased paint fade naturally
    d_s = A.gauss_blur(d, 2.0)
    soft = A.smoothstep(d_s, 9.5, 19.0)
    env = A.gauss_blur(A.dilate(support, int(round(10 * scale))).astype(np.float32), 6.0 * scale)
    alpha = np.maximum(alpha_core, soft * env)
    # text guard: guarantee zero alpha over any baked-text region
    texmask = A.text_exclusion_mask((h, w), TEXT_BOXES[did])
    if texmask.any():
        g = A.gauss_blur(texmask.astype(np.float32), 3.0 * scale)
        guard = np.clip((g - 0.30) / 0.50, 0.0, 1.0)
        alpha *= (1.0 - guard)

    # crop
    alpha_c = alpha[cy0:cy1, cx0:cx1].copy()
    rgb_c = corr[cy0:cy1, cx0:cx1].copy()
    ch, cw = alpha_c.shape
    # edge fade to exactly 0 at crop boundary
    yy, xx = np.mgrid[0:ch, 0:cw]
    dist = np.minimum(np.minimum(xx, cw - 1 - xx), np.minimum(yy, ch - 1 - yy)).astype(np.float32)
    border_fade = 16.0 * scale
    alpha_c *= A.smoothstep(dist, 0.0, border_fade)
    alpha_c[alpha_c < 0.004] = 0.0

    # resize (premultiplied, LANCZOS) to max long side
    long_side = max(cw, ch)
    ratio = min(1.0, LONG_SIDE / float(long_side))
    nw = int(round(cw * ratio)); nh = int(round(ch * ratio))
    if ratio < 1.0:
        def resize_f(arr, size, resample=Image.LANCZOS):
            return np.asarray(Image.fromarray(arr.astype(np.float32), mode='F').resize(size, resample)).astype(np.float32)
        pm = rgb_c * alpha_c[:, :, None]
        pm_r = np.stack([resize_f(pm[:, :, c], (nw, nh)) for c in range(3)], axis=2)
        al_r = resize_f(alpha_c, (nw, nh))
        al_r = np.clip(al_r, 0.0, 1.0)
        rgb_r = np.where(al_r[:, :, None] > 1e-4, pm_r / np.maximum(al_r[:, :, None], 1e-4), A.TARGET[None, None, :])
        rgb_r = np.clip(rgb_r, 0, 255)
    else:
        al_r = alpha_c; rgb_r = rgb_c
    # clean RGB under fully transparent pixels to paper colour (encoder friendly)
    low = al_r < (0.5 / 255.0)
    al_r = np.where(low, 0.0, al_r)
    rgb_r = np.where(low[:, :, None], A.TARGET[None, None, :], rgb_r)

    rgba = np.dstack([np.clip(np.round(rgb_r), 0, 255), np.clip(np.round(al_r * 255.0), 0, 255)]).astype(np.uint8)
    m = Image.fromarray(rgba, 'RGBA')
    out_webp = os.path.join(OUT_FOOD, f'{did}.webp')
    m.save(out_webp, 'WEBP', quality=94, method=6, alpha_quality=100)
    out_png = os.path.join(OUT_MASTER, f'{did}.png')
    m.save(out_png, 'PNG', optimize=True)

    # diagnostics: fill = content bbox (food+extras) relative to sprite box
    fill_w = float((sx1 - sx0) / (cx1 - cx0))
    fill_h = float((sy1 - sy0) / (cy1 - cy0))
    solid = (al_r > 0.5)
    fill_area = float(solid.mean())
    meta = dict(
        id=did, width=nw, height=nh, aspect=round(nw / nh, 4),
        cropSource=[round(v, 4) for v in crop],
        cropSourcePx=[int(cx0), int(cy0), int(cx1), int(cy1)],
        textRemoved=True,
        notes=cfg['notes'],
        anchors=remap_anchors(did, crop, alpha_c),
        anchorsRaw=RAW_ANCHORS[did],
        _debug=dict(src=(w, h), support_bbox_norm=[round(sx0/w,4), round(sy0/h,4), round(sx1/w,4), round(sy1/h,4)],
                    fill_w=round(fill_w,3), fill_h=round(fill_h,3), fill_area=round(fill_area,3),
                    dropped=[(a_, md_, mn_, [round(v/w,3),round(v/h,3),round(v2/w,3),round(v2/h,3)] if False else b_) for (_,a_,md_,mn_,b_) in log[:6]],
                    webp_bytes=os.path.getsize(out_webp), png_bytes=os.path.getsize(out_png)),
    )
    print(f'{did:11s} {w}x{h} -> {nw}x{nh} aspect {nw/nh:.3f} | crop {crop} | fill w={fill_w:.2f} h={fill_h:.2f} area={fill_area:.2f} | webp {os.path.getsize(out_webp)//1024}KB png {os.path.getsize(out_png)//1024}KB | {time.time()-t0:.1f}s')
    return meta, m


def main():
    only = sys.argv[1:] if len(sys.argv) > 1 else IDS
    all_meta = {}
    for did in IDS:
        if did not in only:
            continue
        meta, img = process(did)
        all_meta[did] = meta
    # merge into existing meta file if partial build
    mpath = os.path.join(ROOT, 'tools', 'art_meta.json')
    if os.path.exists(mpath):
        old = json.load(open(mpath))
        old.update(all_meta)
        all_meta = {k: old[k] for k in IDS if k in old}
    json.dump(all_meta, open(mpath, 'w'), ensure_ascii=False, indent=2)
    print('wrote', mpath)


if __name__ == '__main__':
    main()
