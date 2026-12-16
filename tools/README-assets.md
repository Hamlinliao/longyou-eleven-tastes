# 龙游十一味 · Art Assets (artisan)

Hand-painted food sprites and paper textures. **No food pixels are regenerated or restyled** — every
sprite is cut from `tools/raw-<id>.png`; only the paper tone behind/around the food is normalised to
the page target `#F2E8D8` (`rgb(242,232,216)`), baked text is removed, and edges get an organic
feathered alpha so the art floats directly on the paper field.

## Outputs

| path | what | notes |
|---|---|---|
| `public/assets/food/{id}.webp` | 11 RGBA sprites, max long side 1100px | transparent, feathered alpha, WebP q94 / alpha q100 |
| `tools/masters/{id}.png` | PNG masters of the same sprites | lossless reference / for mask experiments |
| `public/assets/textures/paper-grain.png` | 1024×1024 seamless paper tile | warm near-white (mean ≈ 253,252,250, std ≈ 2.2) designed as a **multiply** overlay |
| `public/assets/textures/paper-wash.png` | 1600×1200 optional soft page wash | centred on #F2E8D8 (mean exactly 242,232,216); current CSS builds the wash with gradients, so optional |
| `src/data/art.json` | per-dish metadata | dims, aspect, `cropSource`, remapped `anchors`, notes, texture metadata |
| `tools/contact-sheet.jpg` | QA sheet, all 11 on paper+grain | 1680×1880 |
| `tools/_preview/qa-{id}.jpg` | per-sprite QA strip on paper / darker / lighter bg | 100% native scale |
| `tools/_preview/app/*.png` | live-app screenshots (Vite :4173) | home, detail-hu, detail-yatou, intro, finale |

Sprite dimensions / sizes (WebP total ≈ 1.9 MB; textures total ≈ 1.05 MB):

| id | W×H | aspect | WebP | PNG master | cropSource (raw norm) |
|---|---|---|---|---|---|
| kaobing | 1070×762 | 1.404 | 233 KB | 1115 KB | 0.0551, 0.0045, 0.8512, 0.8549 |
| shuijinggao | 820×614 | 1.335 | 127 KB | 684 KB | 0.1838, 0.1551, 0.7939, 0.8404 |
| yatou | 941×823 | 1.143 | 175 KB | 841 KB | 0.1562, 0.0, 0.8564, 0.9185 |
| fagao | 1100×620 | 1.774 | 141 KB | 805 KB | 0.1928, 0.2067, 0.8627, 0.7732 |
| conghuarou | 769×564 | 1.363 | 119 KB | 566 KB | 0.1875, 0.1507, 0.7597, 0.7801 |
| hu | 1100×805 | 1.367 | 195 KB | 1034 KB | 0.0, 0.0045, 0.8371, 0.9230 |
| duachang | 998×623 | 1.602 | 151 KB | 763 KB | 0.1310, 0.1674, 0.8735, 0.8627 |
| huntun | 875×761 | 1.150 | 157 KB | 844 KB | 0.1362, 0.0446, 0.7872, 0.8940 |
| mantou | 1100×804 | 1.368 | 230 KB | 1074 KB | 0.0347, 0.0, 0.9145, 0.9647 |
| youdunzi | 899×606 | 1.484 | 158 KB | 754 KB | 0.2039, 0.2009, 0.8728, 0.8772 |
| rouyuan | 888×781 | 1.137 | 241 KB | 1174 KB | 0.1622, 0.0435, 0.8229, 0.9152 |

Content (food + painted shadow/crumbs/splashes/spoon/steam) fills **90–97 %** of each sprite's
width and height, so ring items and finale bites read clearly.

## Pipeline (pure numpy + PIL — no cv2/scipy)

`tools/build_sprites.py`:
1. **Local paper model**: coarse grid of medians from paper pixels (`d < 11` from border median),
   diffused/bilinear-upsampled to a smooth `P(x,y)` (handles paper texture gradients/vignette).
2. **Paper normalisation**: `d = |img − P|`, `w = 1 − smoothstep(d, 9, 32)`,
   `out = img + (T − P)·w`. Paper (and shadows partially) shifts to `#F2E8D8`; food (`d > 32`)
   is byte-identical to the source. Paper grain/texture residual is preserved.
3. **Content support**: on `gauss(img, 2)`, hysteresis mask `d>28` strong, `d>13` mid; keep strong,
   broad/connected mid (shadows, steam, splashes, crumbs), clean small components by area/contrast,
   fill holes + light closing so pale food (fagao faces, mantou buns, porcelain bowls) stays solid.
4. **Text removal**: measured ink boxes per dish (see `TEXT_BOXES` + tight `TEXT_INK` audit in
   `check_text_remnants.py`) are excluded from support and force-masked to alpha 0. `hu`, `huntun`,
   `kaobing`, `mantou`, `yatou`, `rouyuan`, `youdunzi` get a bottom-centre notch only where text
   sits close under a shadow; side shadows/splashes are kept. `duachang` raw was already textless.
5. **Alpha matte** (hybrid): tight core (`dilate 3px → blur σ3.5 → smoothstep`) keeps food/shadows
   opaque with a soft 4–6px organic edge; a content-aware soft tail (`smoothstep(d_s, 9.5, 19)`)
   lets faint steam / shadow edges fade naturally; edge fade to exactly 0 before crop boundary
   (so `hu`'s raw spoon handle fades softly instead of a hard cut).
6. **Crop** = support bbox + 26–28px (scaled) margin, clipped to source; **premultiplied LANCZOS**
   resample to max long side 1100; RGB under alpha 0 set to `T`; WebP q94 / alpha q100 + PNG master.

`tools/make_textures.py`:
* `paper-grain.png` — all noise is FFT-synthesised (periodic) or wrap-stamped ⇒ mathematically
  seamless (edge/mean-diff ratio 0.96–1.05). Layers: multi-scale mottling (90–420 px), cold-press
  tooth, fine grain clumped by mid noise, 90 faint curved fibres. Mean ≈ `(253.1, 252.4, 250.2)`,
  std ≈ 2.0–2.5 RGB. Designed for the CSS `.paper-grain { mix-blend-mode: multiply; opacity: .62 }`
  overlay so the page tone stays at the paper target; used with normal blending it would lighten
  the page (keep opacity ≈ 0.1 if you switch modes).
* `paper-wash.png` — 1600×1200 smooth warm washes + gentle vignette centred on `#F2E8D8`
  (mean exactly 242,232,216); optional (current CSS wash uses radial gradients).

`tools/write_art_json.py` — remaps `src/data/dishes.js` anchors from raw 3:2 coords into each
sprite's own normalised box using `cropSource`, then snaps `hero` / `drip` / `bite` onto solid
alpha (≥ 0.9) and `crumb` near visible specks/shadow. `anchorsAlpha` records the sampled alpha;
`steam` points are emitters and may legitimately be in transparent air. **Sprites are tight-cropped,
not 3:2** — use `art.json.dishes[id].anchors`, or map: `x=(xRaw−x0)/(x1−x0)`.

## QA / verification

* `tools/check_text_remnants.py` — audits every baked-ink box (2px margin): max alpha = **0.000**
  on all 10 texted dishes (duachang textless) → `AUDIT PASS`.
* `tools/contact-sheet.jpg` + `tools/_preview/qa-*.jpg` — no baked text, no rectangles, no clipped
  food, no alpha speckle; original shadows/steam/crumbs/splashes/spoon handles preserved.
* Live-app check (`tools/shot-artisan.mjs`, Vite :4173): home/detail/finale screenshots in
  `tools/_preview/app/`. Measured page centre ≈ `rgb(238,228,212)` (vs `#F2E8D8` `rgb(242,232,216)`)
  after the grain was switched to near-white; sprites blend with no visible halo/seam. (With the
  earlier `#F2E8D8`-toned grain the CSS multiply darkened the page to ≈ `rgb(232,217,194)` and
  sprites showed light halos — hence the near-white grain.)
* `paper-wash`/grain previews: `tools/_preview/grain-tiled-2x2.jpg`,
  `tools/_preview/paper-wash-composite.jpg` (regenerate previews if textures change).

## Regenerate

```bash
PY=${PY:-python3}   # needs Pillow + numpy
$PY tools/build_sprites.py          # all 11 sprites + tools/masters + tools/art_meta.json
$PY tools/make_textures.py          # paper-grain.png + paper-wash.png + previews
$PY tools/write_art_json.py         # src/data/art.json (anchor remap + validation)
$PY tools/contact_sheet.py          # tools/contact-sheet.jpg + qa-*.jpg
$PY tools/check_text_remnants.py    # baked-ink alpha audit
```
Individual sprite: `$PY tools/build_sprites.py kaobing hu` (merges metadata).

## Caveats / notes

* Sprites are tight-cropped with natural aspect (1.14–1.77), **not** 3:2. `art.json` carries
  `cropSource`, `anchors`, `alphaBBox`.
* Original painted shadows are baked into partial alpha; on a dark test background they appear as
  soft beige washes (by design — the page is paper). No extra heavy shadow was invented.
* `hu` left spoon handle ends at the raw frame edge; alpha fades it over ~16px for a natural brush
  fade. `hu`/`huntun` handles are preserved; finale scoop spoons should enter from the right.
* `mantou` keeps the watercolour splashes/dots and top steam; the title + subtitle region is a
  bottom-centre alpha notch (`x 0.385–0.615, y 0.84–0.94` raw) — its bottom margin is transparent.
* `yatou` painted steam above the heads reaches the top source edge and fades softly there;
  title/English occupy a notch at `x 0.39–0.61, y 0.816–0.932` raw.
* `pageIntegration` in `art.json` records the measured page tone; keep the CSS wash/vignette near
  `#F2E8D8` behind the food if it is retuned. Sprites' feather is `#F2E8D8`.
* `tools/raw-*.png` are untouched inputs. Everything outside `tools/**`,
  `public/assets/food/**`, `public/assets/textures/**`, `src/data/art.json` was left alone.
