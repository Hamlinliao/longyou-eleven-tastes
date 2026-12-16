#!/usr/bin/env python3
"""Assemble src/data/art.json from tools/art_meta.json + texture info.
Also validates remapped anchors against each sprite's alpha and nudges any
food-anchor that lands on transparent paper/shadow onto solid food."""
import os, sys, json
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
META = os.path.join(ROOT, 'tools', 'art_meta.json')
OUT = os.path.join(ROOT, 'src', 'data', 'art.json')
FOOD = os.path.join(ROOT, 'public', 'assets', 'food')
IDS = ['kaobing','shuijinggao','yatou','fagao','conghuarou','hu','duachang','huntun','mantou','youdunzi','rouyuan']
CN = {'kaobing':'烤饼','shuijinggao':'水晶糕','yatou':'鸭头','fagao':'发糕','conghuarou':'葱花肉','hu':'糊','duachang':'dua肠','huntun':'清朝馄饨','mantou':'葱花馒头','youdunzi':'油墩子','rouyuan':'肉圆'}
EN = {'kaobing':'Longyou Baked Flatbread','shuijinggao':'Crystal Jelly','yatou':'Braised Duck Heads','fagao':'Longyou Steamed Rice Cake','conghuarou':'Crispy Scallion Pork Fritters','hu':'Savory Rice-Paste Soup','duachang':'Sticky Rice Sausage','huntun':'Qing Dynasty Wontons','mantou':'Scallion-Stuffed Steamed Buns','youdunzi':'Fried Radish Fritters','rouyuan':'Steamed Pork Meatballs'}


def nearest_solid(alpha, x, y, thresh=0.9, radius=0.18):
    """If (x,y) normalized is not on solid content, return nearest solid pixel within radius (normalized)."""
    h, w = alpha.shape
    ix, iy = int(round(x * (w - 1))), int(round(y * (h - 1)))
    ix = min(max(ix, 0), w - 1); iy = min(max(iy, 0), h - 1)
    if alpha[iy, ix] >= thresh:
        return [round(x, 4), round(y, 4)], bool(alpha[iy, ix] >= 0.5)
    r = max(4, int(radius * max(w, h)))
    x0, x1 = max(0, ix - r), min(w, ix + r + 1)
    y0, y1 = max(0, iy - r), min(h, iy + r + 1)
    sub = alpha[y0:y1, x0:x1]
    ys, xs = np.where(sub >= thresh)
    if len(ys) == 0:
        ys, xs = np.where(sub >= 0.6)
    if len(ys) == 0:
        return [round(x, 4), round(y, 4)], False
    d2 = (ys + y0 - iy) ** 2 + (xs + x0 - ix) ** 2
    k = int(np.argmin(d2))
    nx = (xs[k] + x0) / (w - 1); ny = (ys[k] + y0) / (h - 1)
    return [round(float(nx), 4), round(float(ny), 4)], True


def main():
    meta = json.load(open(META))
    dishes = {}
    for did in IDS:
        m = meta[did]
        sp = np.asarray(Image.open(os.path.join(FOOD, f'{did}.webp')).convert('RGBA'))
        alpha = sp[:, :, 3].astype(np.float32) / 255.0
        anchors = json.loads(json.dumps(m['anchors']))
        raw = m.get('anchorsRaw', {})
        # steam points: keep in upper part, clamp only to sprite box
        for k in ('hero', 'drip', 'bite'):
            if k in anchors:
                p, ok = nearest_solid(alpha, anchors[k][0], anchors[k][1], thresh=0.9)
                anchors[k] = p
        if 'crumb' in anchors:
            # crumbs/splashes can be semi-transparent; snap to alpha>0.35 near the mapped point
            x, y = anchors['crumb']
            h, w = alpha.shape
            ix, iy = int(round(x * (w - 1))), int(round(y * (h - 1)))
            if alpha[iy, ix] < 0.35:
                r = int(0.16 * max(w, h))
                x0, x1 = max(0, ix - r), min(w, ix + r + 1); y0, y1 = max(0, iy - r), min(h, iy + r + 1)
                sub = alpha[y0:y1, x0:x1]
                ys, xs = np.where(sub >= 0.4)
                if len(ys):
                    d2 = (ys + y0 - iy) ** 2 + (xs + x0 - ix) ** 2
                    k = int(np.argmin(d2))
                    anchors['crumb'] = [round(float((xs[k] + x0) / (w - 1)), 4), round(float((ys[k] + y0) / (h - 1)), 4)]
        # snap point checks
        report = {}
        for k, v in anchors.items():
            pts = v if isinstance(v, list) and isinstance(v[0], list) else [v]
            for p in pts:
                ix = min(max(int(round(p[0] * (alpha.shape[1] - 1))), 0), alpha.shape[1] - 1)
                iy = min(max(int(round(p[1] * (alpha.shape[0] - 1))), 0), alpha.shape[0] - 1)
                report.setdefault(k, []).append(round(float(alpha[iy, ix]), 2))
        alpha_bb = np.where((alpha > 0.5).any(axis=0))[0], np.where((alpha > 0.5).any(axis=1))[0]
        solid = alpha > 0.5
        ys, xs = np.where(solid)
        # bread-and-butter fill ratios: alpha bbox / sprite; main-solid coverage
        sp_h, sp_w = alpha.shape
        dishes[did] = {
            'id': did,
            'cn': CN[did],
            'en': EN[did],
            'src': f'/assets/food/{did}.webp',
            'width': m['width'],
            'height': m['height'],
            'aspect': m['aspect'],
            'cropSource': m['cropSource'],
            'cropSourcePx': m['cropSourcePx'],
            'textRemoved': True,
            'notes': m['notes'],
            'anchors': anchors,
            'anchorsRaw': raw,
            'anchorsAlpha': report,
            'alphaBBox': [round(float(xs.min() / (sp_w - 1)), 4), round(float(ys.min() / (sp_h - 1)), 4), round(float(xs.max() / (sp_w - 1)), 4), round(float(ys.max() / (sp_h - 1)), 4)],
        }
        print(f"{did:11s} anchors: " + ' '.join(f"{k}{v}@a={','.join(str(q) for q in report[k])}" for k, v in anchors.items()))
    out = {
        'paper': '#F2E8D8',
        'paperRgb': [242, 232, 216],
        'order': IDS,
        'generatedBy': 'tools/build_sprites.py + tools/write_art_json.py',
        'sources': 'tools/raw-<id>.png (hand-painted 3:2 sources; food pixels/brushwork/glaze untouched, paper tone normalized to #F2E8D8)',
        'alpha': {
            'format': 'RGBA WebP, straight (non-premultiplied) alpha, lossy q94 / alpha q100; PNG masters in tools/masters/',
            'matte': 'content-aware organic feather: opaque food/shadows/crumbs/splashes/steam, soft tail, zero-alpha crop boundary, baked text regions forced to alpha 0',
            'background': 'transparent (no paper rectangle). Edge pixels are tone-normalized to #F2E8D8 so they blend into the paper page.',
            'groundShadow': 'original painted shadows are preserved as part of the sprite (semi-transparent at edges); no invented heavy shadow',
        },
        'pageIntegration': {
            'targetPaper': '#F2E8D8',
            'measuredPage': 'centre ~rgb(238,228,212), top-left ~rgb(248,241,228), bottom-right corner ~rgb(222,208,189) with current CSS because paper-wash/vignette gradients darken edges; sprites are tone-normalised to #F2E8D8, matching the centre within ~3-4 RGB units',
            'note': 'Sprites carry a soft tone-normalised feather + original painted shadows; they are intended to sit directly on the paper field (no cards/borders). If the page CSS wash/vignette is changed, keep the area behind food near #F2E8D8.',
        },
        'textures': {
            'grain': {
                'src': '/assets/textures/paper-grain.png', 'width': 1024, 'height': 1024,
                'seamless': True, 'tile': 'repeat', 'meanRgb': [253, 252, 250],
                'notes': 'seamless cold-press watercolour paper tile in warm near-white: multi-scale mottling + tooth + faint fibres (mean ~253,252,250, std ~2.2). Designed as a multiply overlay on the #F2E8D8 page (CSS .paper-grain: opacity .62, mix-blend-mode: multiply) so the page stays ~rgb(239,230,214) at centre; if used with normal blending instead, keep opacity low (~0.1) or it lightens the page.',
            },
            'wash': {
                'src': '/assets/textures/paper-wash.png', 'width': 1600, 'height': 1200,
                'seamless': False, 'tile': 'cover', 'meanRgb': [242, 232, 216],
                'notes': 'optional: very soft warm mottling + gentle vignette centred on #F2E8D8 for a page background wash; layer the grain tile (multiply) on top. Not required by the current CSS (which builds the wash with radial gradients).',
            },
        },
        'dishes': dishes,
    }
    json.dump(out, open(OUT, 'w'), ensure_ascii=False, indent=2)
    print('wrote', OUT)


if __name__ == '__main__':
    main()
