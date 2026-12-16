#!/usr/bin/env python3
"""Compose a QA contact sheet of all sprites over the paper texture; also produce
per-sprite 100% QA strips (on paper, on darker, on lighter bg)."""
import os, sys, json
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageChops

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FOOD = os.path.join(ROOT, 'public', 'assets', 'food')
TEX = os.path.join(ROOT, 'public', 'assets', 'textures')
PREV = os.path.join(ROOT, 'tools', '_preview')
os.makedirs(PREV, exist_ok=True)
IDS = ['kaobing','shuijinggao','yatou','fagao','conghuarou','hu','duachang','huntun','mantou','youdunzi','rouyuan']
CN = {'kaobing':'烤饼','shuijinggao':'水晶糕','yatou':'鸭头','fagao':'发糕','conghuarou':'葱花肉','hu':'糊','duachang':'dua肠','huntun':'清朝馄饨','mantou':'葱花馒头','youdunzi':'油墩子','rouyuan':'肉圆'}
T = (242, 232, 216)


def tile_grain(w, h, grain, origin=(0, 0)):
    gw, gh = grain.size
    ox, oy = origin
    out = Image.new('RGB', (w, h))
    for y in range(-(oy % gh), h, gh):
        for x in range(-(ox % gw), w, gw):
            out.paste(grain, (x, y))
    return out


def apply_grain(base, grain, opacity=0.62, origin=(0, 0)):
    """Same composite as the page CSS: blend(white, grain, opacity) multiplied over base."""
    w, h = base.size
    tiled = tile_grain(w, h, grain, origin)
    factor = Image.blend(Image.new('RGB', (w, h), (255, 255, 255)), tiled, opacity)
    return ImageChops.multiply(base, factor)


def paper_bg(w, h, grain=None, origin=(0, 0)):
    """Approximate the live page: #F2E8D8 base + grain multiply @0.62 (NOT raw paste)."""
    img = Image.new('RGB', (w, h), T)
    if grain is not None:
        img = apply_grain(img, grain, 0.62, origin)
    return img


CN_FONTS = ['/System/Library/Fonts/PingFang.ttc', '/System/Library/Fonts/STHeiti Medium.ttc', '/Library/Fonts/Arial Unicode.ttf']


def font(size, bold=False, cjk=False):
    cands = (CN_FONTS if cjk else []) + ['/System/Library/Fonts/Supplemental/Arial Bold.ttf' if bold else '/System/Library/Fonts/Supplemental/Arial.ttf',
             '/System/Library/Fonts/Supplemental/Arial.ttf']
    for c in cands:
        if os.path.exists(c):
            try: return ImageFont.truetype(c, size)
            except Exception: pass
    return ImageFont.load_default()


def main():
    grain = Image.open(os.path.join(TEX, 'paper-grain.png')).convert('RGB') if os.path.exists(os.path.join(TEX, 'paper-grain.png')) else None
    wash = Image.open(os.path.join(TEX, 'paper-wash.png')).convert('RGB') if os.path.exists(os.path.join(TEX, 'paper-wash.png')) else None
    cols, rows = 3, 4
    cw, ch = 560, 470
    W, H = cols * cw, rows * ch
    # sheet bg: wash resized + grain tiled (like page)
    if wash is not None:
        sheet = wash.resize((W, H), Image.LANCZOS).convert('RGB')
    else:
        sheet = Image.new('RGB', (W, H), T)
    if grain is not None:
        sheet = apply_grain(sheet, grain, 0.62, (0, 0))
    d = ImageDraw.Draw(sheet)
    f_id = font(17, bold=True); f_cn = font(17, cjk=True); f_small = font(12)
    for i, did in enumerate(IDS):
        r, c = divmod(i, cols)
        x0, y0 = c * cw, r * ch
        sp = Image.open(os.path.join(FOOD, f'{did}.webp')).convert('RGBA')
        maxw, maxh = cw - 56, ch - 92
        s = min(maxw / sp.width, maxh / sp.height)
        nw, nh = int(round(sp.width * s)), int(round(sp.height * s))
        sp_r = sp.resize((nw, nh), Image.LANCZOS)
        px = x0 + (cw - nw) // 2
        py = y0 + (ch - 66 - nh) // 2 + 6
        sheet.paste(sp_r, (px, py), sp_r)
        # subtle cell divider for QA only (not part of page)
        d.line([(x0 + 12, y0 + ch - 58), (x0 + cw - 12, y0 + ch - 58)], fill=(214, 200, 178), width=1)
        d.text((x0 + 18, y0 + ch - 50), did, fill=(23, 19, 15), font=f_id)
        tw = d.textlength(did, font=f_id)
        d.text((x0 + 18 + tw + 10, y0 + ch - 50), CN[did], fill=(80, 62, 46), font=f_cn)
        d.text((x0 + 18, y0 + ch - 26), f'{sp.width}×{sp.height}  alpha sprite on paper + grain', fill=(120, 104, 84), font=f_small)
    out = os.path.join(ROOT, 'tools', 'contact-sheet.jpg')
    sheet.save(out, 'JPEG', quality=93, subsampling=1)
    # also a rgb-page version (no labels) for final mood check
    print('wrote', out, sheet.size)

    # per-sprite QA: on paper, darker, lighter at native scale (crop to 1024 wide strips)
    dark = (214, 200, 178); light = (252, 247, 238)
    for did in IDS:
        sp = Image.open(os.path.join(FOOD, f'{did}.webp')).convert('RGBA')
        pad = 50
        w, h = sp.width + 2 * pad, sp.height + 2 * pad
        strip = Image.new('RGB', (w, h * 3), T)
        for k, bg in enumerate([T, dark, light]):
            bgim = paper_bg(w, h, grain, origin=(k * 97, k * 53)) if k == 0 else Image.new('RGB', (w, h), bg)
            bgim.paste(sp, (pad, pad), sp)
            strip.paste(bgim, (0, k * h))
        strip.save(os.path.join(PREV, f'qa-{did}.jpg'), 'JPEG', quality=90)
    print('wrote per-sprite QA strips')


if __name__ == '__main__':
    main()
