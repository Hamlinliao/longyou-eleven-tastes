/* ==========================================================================
   龙游十一味 · FINALE — "A Taste of Love"
   --------------------------------------------------------------------------
   A self-contained finale scene for the Longyou Eleven Tastes experience.

   Contract (CONTRACT.md §5):
     export function createFinale({ layer, dishes, fx, audio,
                                    getRingPosition, onExit, onReplay })
       -> { start(), stop(), replay() }

   Structure:
     1. MOUNT     — faint ink ring + paper grain settle over the app background
     2. APPEAR    — 11 sprites arc in from the edges, land with weight & bounce
     3. TASTING   — 4–5 curated dishes get a real bite (masked gap + filling,
                    crumbs, recoil) or a porcelain-spoon scoop (ripples, drops,
                    steam); the rest dim slightly
     4. RETURN    — all 11 glide home to the bagua ring, intact again
     5. FINAL COPY— "A Taste of Love" / "LONGYOU · ZHEJIANG" + cinnabar seal
     6. ACTIONS   — 再看一遍 / 回到食图 ; 跳过 in the top right

   Everything (DOM, CSS, SVG masks) is created by this module and removed on
   stop(). This file is the only file the finale owns.

   Timing (see `buildTimeline`):
     mount/copy      0.0 – 3.4s
     tasting         3.4s – ~12s   (4–5 events, 1.42–1.92s apart; each event
                                    lasts 2.72s bite / 3.08s scoop and overlaps
                                    the next so the table feels alive)
     return          ~13s – ~16.5s (staggered arcs home)
     final copy      ~15.8–16.9s, actions ~2s later; timeline ends ~18.6–19.7s

   QA hooks (harmless, read-only): `window.__lyfTimeline` (phase times),
   `window.__lyfMaster` (GSAP master timeline), `window.__lyfFoods` (records),
   and `window.__LYF_SEED` (deterministic randomness before start()).
   ========================================================================== */

import gsap from 'gsap';

/* --------------------------------------------------------------------------
   Constants & tiny utilities
   -------------------------------------------------------------------------- */

const STYLE_ID = 'lyf-finale-styles';
const TAU = Math.PI * 2;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const f1 = (v) => (Math.round(v * 10) / 10).toString();

function mulberry32(seed) {
  let a = seed >>> 0 || 1;
  return function rng() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function freshSeed() {
  try {
    if (typeof window !== 'undefined' && Number.isFinite(window.__LYF_SEED)) return window.__LYF_SEED >>> 0;
  } catch (_e) { /* ignore */ }
  let s = (Date.now() & 0xffffffff) ^ 0x9e3779b9;
  try {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const u = new Uint32Array(1);
      crypto.getRandomValues(u);
      s ^= u[0];
    }
  } catch (_e) { /* ignore */ }
  s ^= Math.floor(Math.random() * 0xffffffff);
  return s >>> 0;
}

const makeRng = mulberry32;

function pick(arr, rng) {
  return arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))];
}

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

/* --------------------------------------------------------------------------
   Injected styles — all scoped under .lyf-
   -------------------------------------------------------------------------- */

const CSS = `
.lyf-layer { pointer-events: none; }
.lyf-stage { position: fixed; inset: 0; overflow: hidden; pointer-events: none; color: #17130f;
  font-family: 'Noto Serif SC', 'Songti SC', 'STSong', 'SimSun', serif;
  -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; }
.lyf-stage * { box-sizing: border-box; }

.lyf-vignette { position: absolute; inset: 0; pointer-events: none; opacity: 0; background:
  radial-gradient(ellipse 82% 78% at 50% 47%, rgba(255,250,240,0) 52%, rgba(96,66,38,0.05) 82%, rgba(70,45,22,0.125) 100%),
  linear-gradient(180deg, rgba(255,249,238,0.22) 0%, rgba(255,249,238,0) 26%, rgba(80,52,26,0) 74%, rgba(80,52,26,0.07) 100%); }
.lyf-grain { position: absolute; inset: 0; pointer-events: none; opacity: 0; mix-blend-mode: multiply;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.5'/%3E%3C/svg%3E");
  background-size: 240px 240px; }

.lyf-glow { position: absolute; left: 0; top: 0; width: 800px; height: 620px; pointer-events: none; opacity: 0;
  background: radial-gradient(ellipse at center, rgba(255,251,243,0.92) 0%, rgba(255,247,233,0.62) 32%, rgba(253,245,230,0.3) 54%, rgba(242,232,216,0) 74%);
  will-change: opacity; }

.lyf-ring { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; opacity: 0; overflow: visible; }
.lyf-ring-line { fill: none; stroke: #17130f; stroke-linecap: round; stroke-linejoin: round; }
.lyf-ring-dot { fill: #17130f; }

.lyf-foods { position: absolute; inset: 0; pointer-events: none; }
.lyf-food { position: absolute; left: 0; top: 0; pointer-events: none; transform-origin: 50% 50%; will-change: transform, opacity; }
.lyf-halo { position: absolute; inset: -32%; border-radius: 50%; pointer-events: none; opacity: 0;
  background: radial-gradient(ellipse at 50% 48%, rgba(255,251,242,0.98) 0%, rgba(255,246,230,0.72) 30%, rgba(255,240,216,0.34) 52%, rgba(255,238,210,0) 72%);
  will-change: transform, opacity; }
.lyf-shadow { position: absolute; left: 16%; top: 82%; width: 68%; height: 24%; pointer-events: none; opacity: 0;
  background: radial-gradient(ellipse at 50% 50%, rgba(66,42,22,0.54) 0%, rgba(66,42,22,0.34) 34%, rgba(66,42,22,0.15) 60%, rgba(66,42,22,0) 78%);
  will-change: transform, opacity; }
.lyf-tilt { position: absolute; inset: 0; transform-origin: 50% 50%; will-change: transform, opacity; }
.lyf-lift { position: absolute; inset: 0; transform-origin: 50% 50%; will-change: transform; }
.lyf-art { position: absolute; inset: 0; }
.lyf-img { position: absolute; inset: 0; display: block; width: 100%; height: 100%; object-fit: contain;
  user-select: none; -webkit-user-select: none; -webkit-user-drag: none; pointer-events: none; }
.lyf-intact { z-index: 3; }
.lyf-fill { position: absolute; inset: 0; opacity: 0; pointer-events: none; z-index: 2;
  -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat;
  -webkit-mask-size: 100% 100%; mask-size: 100% 100%;
  -webkit-mask-position: center; mask-position: center; }
.lyf-fill > svg { position: absolute; left: 0; top: 0; width: 100%; height: 100%; display: block; overflow: visible; pointer-events: none; }

.lyf-patch { position: absolute; pointer-events: none; opacity: 0; border-radius: 50%; z-index: 1;
  background: radial-gradient(ellipse at 50% 50%, rgba(255,251,240,0.72) 0%, rgba(255,247,230,0.4) 42%, rgba(255,244,222,0) 74%);
  will-change: opacity; }
.lyf-spoon { position: absolute; left: 0; top: 0; pointer-events: none; opacity: 0; z-index: 5; will-change: transform, opacity; }
.lyf-spoon > svg { display: block; width: 100%; height: 100%; overflow: visible; }
.lyf-strand { position: absolute; left: 0; top: 0; pointer-events: none; opacity: 0; z-index: 4;
  transform-origin: 50% 100%; border-radius: 999px; will-change: transform, opacity; }

.lyf-veil { position: absolute; left: 0; top: 0; pointer-events: none; opacity: 0; z-index: 55;
  background: radial-gradient(ellipse at center, rgba(244,235,220,0.96) 0%, rgba(244,235,220,0.9) 34%, rgba(243,234,218,0.55) 58%, rgba(243,234,218,0.16) 78%, rgba(243,234,218,0) 92%);
  will-change: opacity; }

.lyf-copy { position: absolute; left: 50%; top: 50%; z-index: 60; display: flex; flex-direction: column; align-items: center;
  justify-content: center; text-align: center; pointer-events: none; width: max-content; max-width: 94vw; will-change: transform, opacity; }
.lyf-seal { display: inline-flex; align-items: center; justify-content: center; gap: 0.06em;
  width: clamp(30px, 2.7vw, 38px); height: clamp(30px, 2.7vw, 38px); margin-bottom: clamp(10px, 1.35vw, 17px);
  background: linear-gradient(145deg, #b53b22 0%, #9d2c18 52%, #8a2413 100%); color: #f8efdd;
  font-family: 'Noto Serif SC', 'Songti SC', 'STSong', serif; font-weight: 600; font-size: clamp(10px, 0.95vw, 13px);
  line-height: 1; letter-spacing: 0.02em; border-radius: 3px 4px 3px 3px; position: relative; opacity: 0;
  box-shadow: inset 0 0 0 1px rgba(255,236,210,0.34), inset 0 0 8px rgba(58,14,4,0.38), 0 2px 7px rgba(90,40,20,0.22);
  will-change: transform, opacity; }
.lyf-seal::after { content: ''; position: absolute; inset: 3px; border: 1px solid rgba(255,236,210,0.36); border-radius: 2px; pointer-events: none; }
.lyf-title { margin: 0; padding: 0; font-family: 'Cormorant Garamond', 'Noto Serif SC', 'Songti SC', Georgia, 'Times New Roman', serif;
  font-style: italic; font-weight: 500; font-size: clamp(34px, 5vw, 76px); line-height: 1.02; letter-spacing: 0.005em;
  color: #17130f; white-space: nowrap; opacity: 0; will-change: transform, opacity; }
.lyf-rule { display: block; width: clamp(36px, 3.6vw, 54px); height: 1px; margin: clamp(11px, 1.45vw, 20px) 0 clamp(10px, 1.3vw, 15px);
  background: linear-gradient(90deg, rgba(23,19,15,0), rgba(23,19,15,0.46) 16%, rgba(23,19,15,0.46) 84%, rgba(23,19,15,0));
  opacity: 0; transform-origin: 50% 50%; }
.lyf-sub { margin: 0; padding: 0 0 0 0.34em; font-family: 'Cormorant Garamond', 'Noto Serif SC', Georgia, 'Times New Roman', serif;
  font-weight: 500; font-size: clamp(10px, 1.05vw, 14px); letter-spacing: 0.34em; line-height: 1.4;
  color: rgba(23,19,15,0.8); text-transform: uppercase; white-space: nowrap; opacity: 0; will-change: transform, opacity; }

.lyf-actions { position: absolute; left: 0; right: 0; bottom: max(20px, 5.4vh); z-index: 70; display: flex; align-items: center;
  justify-content: center; gap: clamp(18px, 2.6vw, 34px); opacity: 0; visibility: hidden; pointer-events: none; will-change: transform, opacity; }
.lyf-actions.is-on { visibility: visible; }
.lyf-action { appearance: none; -webkit-appearance: none; background: none; border: 0; margin: 0; padding: 10px 2px;
  color: rgba(23,19,15,0.82); font-family: 'Noto Serif SC', 'Songti SC', 'STSong', serif; font-weight: 500;
  font-size: clamp(12px, 1.12vw, 14px); line-height: 1.2; letter-spacing: 0.24em; text-indent: 0.24em; cursor: pointer;
  pointer-events: auto; position: relative; transition: color 0.35s ease; -webkit-tap-highlight-color: transparent; }
.lyf-action::after { content: ''; position: absolute; left: 0.14em; right: 0.14em; bottom: 4px; height: 1px;
  background: rgba(23,19,15,0.52); transform: scaleX(0.4); transform-origin: 50% 50%; opacity: 0.55;
  transition: transform 0.45s cubic-bezier(0.22,0.7,0.2,1), opacity 0.35s ease, background 0.3s ease; }
.lyf-action:hover, .lyf-action:focus-visible { color: #17130f; }
.lyf-action:hover::after, .lyf-action:focus-visible::after { transform: scaleX(1); opacity: 0.9; background: #17130f; }
.lyf-action:focus-visible { outline: 1px solid rgba(23,19,15,0.55); outline-offset: 5px; border-radius: 2px; }
.lyf-action:active { transform: translateY(1px); }
.lyf-action-sep { width: 1px; height: 11px; background: rgba(23,19,15,0.26); pointer-events: none; }

.lyf-skip { position: absolute; top: 24px; right: clamp(210px, 16vw, 240px); z-index: 70; appearance: none; -webkit-appearance: none;
  background: none; border: 0; margin: 0; padding: 9px 8px; color: rgba(23,19,15,0.56);
  font-family: 'Noto Serif SC', 'Songti SC', 'STSong', serif; font-weight: 500; font-size: 12px; line-height: 1;
  letter-spacing: 0.3em; text-indent: 0.3em; cursor: pointer; pointer-events: auto;
  transition: color 0.3s ease, opacity 0.4s ease; -webkit-tap-highlight-color: transparent; }
.lyf-skip::after { content: ''; position: absolute; left: 8px; right: 8px; bottom: 5px; height: 1px;
  background: rgba(23,19,15,0.36); transform: scaleX(0.55); transform-origin: 50% 50%; transition: transform 0.4s ease, background 0.3s ease; }
.lyf-skip:hover, .lyf-skip:focus-visible { color: rgba(23,19,15,0.95); }
.lyf-skip:hover::after, .lyf-skip:focus-visible::after { transform: scaleX(1); background: rgba(23,19,15,0.72); }
.lyf-skip:focus-visible { outline: 1px solid rgba(23,19,15,0.5); outline-offset: 4px; border-radius: 2px; }
.lyf-skip.is-off { opacity: 0; visibility: hidden; pointer-events: none; }

@media (max-width: 640px) {
  .lyf-skip { top: 72px; right: 22px; }
  .lyf-actions { bottom: max(16px, 4.6vh); gap: 22px; }
  .lyf-copy { max-width: 96vw; }
}
@media (prefers-reduced-motion: reduce) {
  .lyf-action, .lyf-skip, .lyf-action::after, .lyf-skip::after { transition-duration: 0.01ms; }
}
`;

/* --------------------------------------------------------------------------
   Dish categories (per brief)
   -------------------------------------------------------------------------- */

const CRISPY_IDS = ['conghuarou', 'youdunzi', 'kaobing'];
const SOFT_IDS = ['mantou', 'fagao', 'rouyuan', 'duachang'];
const SPOON_IDS = ['hu', 'huntun', 'shuijinggao'];
const WARM_IDS = ['kaobing', 'yatou', 'fagao', 'conghuarou', 'hu', 'duachang', 'huntun', 'mantou', 'youdunzi', 'rouyuan'];

/* --------------------------------------------------------------------------
   Bite art direction — filling palette, crust rim, speck recipe & crumbs.
   Sizes are authored for a ~180px-wide sprite and scaled by width.
   -------------------------------------------------------------------------- */

const BITE_PROFILES = {
  kaobing: {
    style: 'crisp',
    rim: ['#f2d294', '#bd7a3a', '#6f3d1c'],
    fill: { base: '#e2bd85', light: '#f6e0b8', dark: '#b67a45', deep: '#85502a' },
    specks: [
      { color: '#8e5128', count: 5, size: [3.0, 5.6], shape: 'blob' },
      { color: '#5d7a36', count: 5, size: [2.4, 4.4], shape: 'shred' },
      { color: '#b33a1c', count: 3, size: [2.2, 3.8], shape: 'gloss' },
      { color: '#f4e6c8', count: 4, size: [1.8, 2.8], shape: 'dot' },
      { color: '#6b4526', count: 4, size: [2.2, 4.0], shape: 'hole' },
    ],
    crumbs: ['#c98b48', '#8e5128', '#e2b877', '#5d7a36', '#b33a1c', '#f0d9ac'],
  },
  conghuarou: {
    style: 'crisp',
    rim: ['#f6d090', '#b6772d', '#774120'],
    fill: { base: '#d8a462', light: '#f4d9a8', dark: '#9a602f', deep: '#6f4426' },
    specks: [
      { color: '#8f5529', count: 6, size: [3.2, 6.2], shape: 'blob' },
      { color: '#e9c083', count: 5, size: [2.6, 4.6], shape: 'crunch' },
      { color: '#5f7a36', count: 6, size: [2.6, 4.8], shape: 'shred' },
      { color: '#f6ead2', count: 3, size: [2.0, 3.2], shape: 'dot' },
      { color: '#7a4423', count: 4, size: [2.0, 3.6], shape: 'hole' },
    ],
    crumbs: ['#e2b877', '#c58a46', '#8f5529', '#5f7a36', '#f0d9ac', '#a96a30'],
  },
  youdunzi: {
    style: 'crisp',
    rim: ['#f8dd9c', '#c68a38', '#875524'],
    fill: { base: '#ecd3a2', light: '#faf0d6', dark: '#cfa15e', deep: '#9a6b36' },
    specks: [
      { color: '#faf1dc', count: 8, size: [3.0, 6.2], shape: 'shred' },
      { color: '#c33f22', count: 4, size: [2.2, 3.8], shape: 'blob' },
      { color: '#5d7a36', count: 5, size: [2.2, 4.2], shape: 'shred' },
      { color: '#d7a55b', count: 5, size: [2.2, 4.2], shape: 'crunch' },
      { color: '#a8753f', count: 3, size: [2.0, 3.4], shape: 'dot' },
    ],
    crumbs: ['#f2e5c7', '#d7a55b', '#c33f22', '#b87a2d', '#e9c98a', '#f8efd9'],
  },
  mantou: {
    style: 'soft',
    rim: ['#fdf8ec', '#e4c99e', '#b0844c'],
    fill: { base: '#f2e3c8', light: '#fdf8ee', dark: '#dcc099', deep: '#b58a55' },
    specks: [
      { color: '#fdf8ef', count: 6, size: [3.2, 6.2], shape: 'blob' },
      { color: '#5f7a36', count: 6, size: [2.8, 5.2], shape: 'shred' },
      { color: '#a8753f', count: 5, size: [3.0, 5.6], shape: 'blob' },
      { color: '#e0c49a', count: 5, size: [2.2, 4.2], shape: 'hole' },
      { color: '#d9b27c', count: 3, size: [1.8, 3.2], shape: 'dot' },
    ],
    crumbs: ['#f4e7cd', '#e4c99e', '#5f7a36', '#a8753f', '#fbf6ec', '#d9b27c'],
  },
  fagao: {
    style: 'soft',
    rim: ['#fdf8ee', '#ead9ba', '#c8a26e'],
    fill: { base: '#f6eddb', light: '#fefaf2', dark: '#e2cfae', deep: '#b58a55' },
    specks: [
      { color: '#dcc5a0', count: 9, size: [2.6, 5.8], shape: 'hole' },
      { color: '#fefaf2', count: 5, size: [3.0, 5.2], shape: 'blob' },
      { color: '#c8a26e', count: 4, size: [2.2, 3.8], shape: 'dot' },
      { color: '#b28c5c', count: 3, size: [2.2, 3.6], shape: 'grain' },
      { color: '#ead9ba', count: 4, size: [2.4, 4.4], shape: 'hole' },
    ],
    crumbs: ['#f4ead7', '#e6d3b2', '#c8a26e', '#fbf6ec', '#b28c5c', '#fdf8ef'],
  },
  rouyuan: {
    style: 'meaty',
    rim: ['#efd8b2', '#a66e3f', '#6f4426'],
    fill: { base: '#cc9964', light: '#f2d8b2', dark: '#9a663d', deep: '#6f4426' },
    specks: [
      { color: '#b07a48', count: 5, size: [3.2, 6.2], shape: 'blob' },
      { color: '#f3dcba', count: 6, size: [2.4, 4.4], shape: 'fiber' },
      { color: '#8a5630', count: 4, size: [2.6, 4.8], shape: 'blob' },
      { color: '#5d7a36', count: 4, size: [2.2, 4.0], shape: 'shred' },
      { color: '#f6ead2', count: 4, size: [1.8, 3.2], shape: 'dot' },
    ],
    crumbs: ['#a66e3f', '#c9955f', '#e4c79c', '#6f4426', '#5d7a36', '#e9d1ac'],
  },
  duachang: {
    style: 'sticky',
    rim: ['#f2c896', '#8e3d1d', '#5b2812'],
    fill: { base: '#e2c091', light: '#fbf0d8', dark: '#c39a65', deep: '#8a5a30' },
    specks: [
      { color: '#fcf4e0', count: 9, size: [3.4, 6.0], shape: 'grain' },
      { color: '#edd0a0', count: 6, size: [2.8, 4.8], shape: 'grain' },
      { color: '#b3562a', count: 5, size: [2.8, 5.2], shape: 'blob' },
      { color: '#8e3d1d', count: 3, size: [2.2, 4.0], shape: 'gloss' },
      { color: '#6d3117', count: 2, size: [2.0, 3.2], shape: 'hole' },
    ],
    crumbs: ['#f1e3c4', '#e0b07b', '#b3562a', '#8e3d1d', '#d9c19a', '#f6ebd0'],
  },
  yatou: {
    style: 'meaty',
    rim: ['#f5cfa0', '#a8613a', '#4b2a1a'],
    fill: { base: '#c07c4a', light: '#f8dab2', dark: '#8a4a2c', deep: '#4b2a1a' },
    specks: [
      { color: '#8a4a2a', count: 3, size: [3.2, 6.2], shape: 'blob' },
      { color: '#f8e0bc', count: 9, size: [2.6, 4.8], shape: 'fiber' },
      { color: '#fdf0da', count: 4, size: [1.8, 3.2], shape: 'dot' },
      { color: '#d99a62', count: 5, size: [2.6, 4.6], shape: 'blob' },
      { color: '#4b2a1a', count: 2, size: [2.0, 3.2], shape: 'gloss' },
    ],
    crumbs: ['#6b341c', '#964e2c', '#d9a26f', '#4b2a1a', '#e9d6b6', '#b06a3e'],
  },
};

/* Scoop art direction — surface points are normalized to each sprite's own
   rendered box (tuned against the tight-cropped sprites). Side +1 = spoon
   enters from the right; hu/huntun keep their painted spoon handles on the
   left, so we always come from the right. */
const SCOOP_PROFILES = {
  hu: {
    surface: { x: 0.6, y: 0.545 },
    side: 1,
    spoonScale: 0.8,
    portion: 'soup',
    strand: true,
    strandRgb: '217,164,93',
    dropColor: '#d9a45d',
    rippleColor: '#fbeed6',
    patchAlpha: 0.72,
    steam: 'warm',
  },
  huntun: {
    surface: { x: 0.59, y: 0.58 },
    side: 1,
    spoonScale: 0.68,
    portion: 'wonton',
    strand: true,
    strandRgb: '236,226,204',
    dropColor: '#e6dcc2',
    rippleColor: '#fdf6e8',
    patchAlpha: 0.6,
    steam: 'warm',
  },
  shuijinggao: {
    surface: { x: 0.54, y: 0.52 },
    side: 1,
    spoonScale: 0.72,
    portion: 'jelly',
    strand: false,
    strandRgb: '233,239,232',
    dropColor: '#e4eee8',
    rippleColor: '#fbfdf9',
    patchAlpha: 0.52,
    steam: 'cool',
  },
};

/* Audio choreography per dish (relative to the bite/scoop "moment") */
/* Curated bite edges for the final tight-cropped sprites (sprite-normalized):
   each marks a clean outer edge of a piece of food where a bite reads best.
   (The sprites carry an opaque paper-toned painted wash around the dish, so
   the visual food edge is curated here rather than traced from alpha; a
   runtime alpha trace remains as fallback for any dish without an entry.) */
const BITE_EDGE = {
  kaobing: { x: 0.16, y: 0.6 },
  yatou: { x: 0.755, y: 0.42 },
  fagao: { x: 0.87, y: 0.48 },
  conghuarou: { x: 0.875, y: 0.42 },
  duachang: { x: 0.15, y: 0.72 },
  mantou: { x: 0.145, y: 0.62 },
  youdunzi: { x: 0.84, y: 0.33 },
  rouyuan: { x: 0.335, y: 0.705 },
};

const BITE_AUDIO = {
  kaobing: [['bite', 0], ['crackle', 0.07], ['crumb', 0.24]],
  conghuarou: [['bite', 0], ['crackle', 0.07], ['crumb', 0.22]],
  youdunzi: [['bite', 0], ['crackle', 0.07], ['crumb', 0.24], ['squeeze', 0.26]],
  mantou: [['bite', 0], ['pillow', 0.07], ['squish', 0.11], ['chew', 0.34]],
  fagao: [['bite', 0], ['pillow', 0.07], ['squish', 0.11], ['chew', 0.34]],
  duachang: [['bite', 0], ['snap', 0.05], ['wobble', 0.09], ['chew', 0.34]],
  yatou: [['bite', 0], ['slosh', 0.22], ['chew', 0.32]],
  rouyuan: [['bite', 0], ['squish', 0.07], ['chew', 0.3]],
};

/** Extra interleaved accents after each tasting event — the food-sound montage. */
const MONTAGE_AFTER = {
  kaobing: [['crumb', 0.26], ['crackle', 0.16]],
  conghuarou: [['crumb', 0.24], ['crackle', 0.15]],
  youdunzi: [['squeeze', 0.2], ['crumb', 0.14]],
  mantou: [['pillow', 0.18], ['squish', 0.12]],
  fagao: [['squish', 0.18], ['pillow', 0.12]],
  rouyuan: [['squish', 0.16], ['chew', 0.12]],
  duachang: [['snap', 0.18], ['wobble', 0.14]],
  yatou: [['slosh', 0.2], ['sniff', 0.14]],
  hu: [['slurp', 0.18], ['bubble', 0.12]],
  huntun: [['slurp', 0.18], ['bubble', 0.12]],
  shuijinggao: [['wobble', 0.16], ['chime', 0.12]],
};

const SCOOP_AUDIO = {
  hu: [['spoon', 0.64], ['steam', 0.96], ['plop', 0.88], ['slurp', 1.26], ['plop', 1.5]],
  huntun: [['spoon', 0.64], ['steam', 0.96], ['plop', 0.88], ['slurp', 1.26], ['plop', 1.5]],
  shuijinggao: [['spoon', 0.64], ['steam', 0.96], ['plop', 0.88], ['wobble', 1.02], ['slurp', 1.26], ['plop', 1.5]],
};

/* --------------------------------------------------------------------------
   Ring reading, geometry & layout
   -------------------------------------------------------------------------- */

function fallbackRing(vw, vh, count) {
  const mobile = vw < 720;
  const cx = vw / 2;
  const cy = vh * (mobile ? 0.46 : 0.47);
  const radius = clamp(Math.min(vw * (mobile ? 0.36 : 0.31), vh * 0.34), 118, 340);
  const w = clamp(vw * 0.1, 88, 150);
  const pts = [];
  for (let i = 0; i < count; i++) {
    const a = -Math.PI / 2 + (i * TAU) / count;
    pts.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius, w });
  }
  return pts;
}

function summarizeRing(pts, vw, vh) {
  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p.x;
    cy += p.y;
  }
  cx /= pts.length;
  cy /= pts.length;
  let r = 0;
  for (const p of pts) r += Math.hypot(p.x - cx, p.y - cy);
  r /= pts.length;
  const rMin = Math.min(vw, vh);
  return {
    pts,
    center: { x: cx, y: cy },
    radius: r,
    vw,
    vh,
    nodeW: clamp(vw * 0.1, 88, 150),
    valid: Number.isFinite(r) && r > Math.max(70, rMin * 0.1),
  };
}

function readRing(dishes, getRingPosition) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const n = dishes.length;
  let pts = [];
  try {
    for (let i = 0; i < n; i++) {
      const p = getRingPosition ? getRingPosition(i) : null;
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x > -120 && p.x < vw + 120 && p.y > -120 && p.y < vh + 120) {
        pts.push({ x: p.x, y: p.y, w: Number.isFinite(p.w) && p.w > 20 ? p.w : null });
      } else {
        pts = null;
        break;
      }
    }
  } catch (_e) {
    pts = null;
  }
  if (!pts || pts.length !== n) pts = fallbackRing(vw, vh, n);
  let ring = summarizeRing(pts, vw, vh);
  if (!ring.valid) {
    pts = fallbackRing(vw, vh, n);
    ring = summarizeRing(pts, vw, vh);
  }
  ring.nodeW = clamp(vw * 0.1, 88, 150);
  for (const p of ring.pts) {
    if (!p.w) p.w = ring.nodeW;
    p.w = clamp(p.w, 40, Math.min(vw * 0.28, 180));
  }
  return ring;
}

function computeRingTargets(ring, foods) {
  const vw = ring.vw;
  const out = [];
  for (let i = 0; i < foods.length; i++) {
    const p = ring.pts[i];
    const f = foods[i];
    // Home ring nodes are 3:2 boxes (`w` × `w*0.68`) with object-fit: contain,
    // so match the displayed image width for each sprite's natural ratio —
    // this makes the hand-off to the home ring seamless on 回到食图.
    const artH = p.w * 0.68;
    let targetW = Math.min(p.w * 0.97, artH * f.aspect * 0.99);
    targetW = clamp(targetW, 46, Math.min(vw * 0.27, 172));
    const scale = targetW / f.W;
    out.push({
      x: p.x,
      y: p.y,
      targetW,
      targetH: targetW / f.aspect,
      scale,
      topLeftX: p.x - f.W / 2,
      topLeftY: p.y - f.H / 2,
    });
  }
  return out;
}

function computeCopyGeom(ring, targets) {
  const vw = ring.vw;
  const vh = ring.vh;
  const cx = clamp(ring.center.x, vw * 0.5 - 10, vw * 0.5 + 10);
  const cy = clamp(ring.center.y, vh * 0.34, vh * 0.61);
  const ringW = targets.length ? Math.max(...targets.map((t) => t.targetW)) : 120;
  const innerW = 2 * ring.radius - ringW * 1.12 - 12;
  const viewportW = Math.min(vw - 40, vw * 0.9);
  let avail;
  if (innerW > 150) avail = Math.min(innerW, 600);
  else avail = Math.min(viewportW, Math.max(innerW, Math.min(268, vw - 44)));
  avail = clamp(avail, 132, Math.min(600, vw - 32));
  return { cx, cy, avail, ringW, ringR: ring.radius };
}

/* ---- slot collision helpers ---- */

function boxesOverlap(ax, ay, aw, ah, bx, by, bw, bh, pad) {
  return (
    Math.abs(ax - bx) < (aw + bw) / 2 + pad &&
    Math.abs(ay - by) < (ah + bh) / 2 + pad
  );
}

function boxHitsRect(cx, cy, w, h, rect, pad) {
  return (
    cx + w / 2 + pad > rect.x0 &&
    cx - w / 2 - pad < rect.x1 &&
    cy + h / 2 + pad > rect.y0 &&
    cy - h / 2 - pad < rect.y1
  );
}

function makeCopyBox(ringCenter, copyGeom, vw, vh) {
  const mobile = vw < 720;
  const h = clamp(vh * (mobile ? 0.26 : 0.28), 108, mobile ? 230 : 252);
  const w = copyGeom.avail + 26;
  return {
    x0: ringCenter.x - w / 2,
    x1: ringCenter.x + w / 2,
    y0: ringCenter.y - h / 2,
    y1: ringCenter.y + h / 2,
  };
}

/* ---- scatter slot generation: desktop/tablet ellipse ---- */

function ellipseSlots(vw, vh, ring, copyBox, foods, rng) {
  const n = foods.length;
  const scx = clamp(ring.center.x, vw * 0.42, vw * 0.58);
  const scy = clamp(ring.center.y, vh * 0.42, vh * 0.55);
  const maxHalfW = Math.max(...foods.map((f) => f.W / 2));
  const maxHalfH = Math.max(...foods.map((f) => f.H / 2));
  const rxMax = Math.min(scx - maxHalfW - 14, vw - scx - maxHalfW - 14);
  const ryMax = Math.min(scy - maxHalfH - 16, vh - scy - maxHalfH - 20);
  const rx = Math.max(130, Math.min(vw * 0.33, rxMax * 0.94));
  const ry = Math.max(96, Math.min(vh * 0.335, ryMax * 0.94));
  const baseAngle = -Math.PI / 2 + (rng() - 0.5) * 0.34;
  const placed = [];
  const raw = [];
  const pad = 10;

  for (let k = 0; k < n; k++) {
    const f = foods[k];
    let chosen = null;
    for (let attempt = 0; attempt < 90; attempt++) {
      const a = baseAngle + (k * TAU) / n + (rng() - 0.5) * 0.17;
      const rr = attempt > 45 ? 0.88 + rng() * 0.2 : 0.93 + rng() * 0.11;
      let x = scx + Math.cos(a) * rx * rr;
      let y = scy + Math.sin(a) * ry * rr;
      x = clamp(x, 12 + f.W / 2, vw - 12 - f.W / 2);
      y = clamp(y, 14 + f.H / 2, vh - 18 - f.H / 2);
      if (boxHitsRect(x, y, f.W, f.H, copyBox, 12)) continue;
      let hit = false;
      for (const p of placed) {
        if (boxesOverlap(x, y, f.W, f.H, p.x, p.y, p.f.W, p.f.H, pad)) { hit = true; break; }
      }
      if (hit) continue;
      chosen = { x, y };
      break;
    }
    if (!chosen) {
      // graceful fallback: push away from the copy zone & other slots
      const a = baseAngle + (k * TAU) / n;
      let x = clamp(scx + Math.cos(a) * rx, 12 + f.W / 2, vw - 12 - f.W / 2);
      let y = clamp(scy + Math.sin(a) * ry, 14 + f.H / 2, vh - 18 - f.H / 2);
      for (let i = 0; i < 6; i++) {
        if (boxHitsRect(x, y, f.W, f.H, copyBox, 10)) {
          const dir = y < ring.center.y ? -1 : 1;
          y = clamp(y + dir * f.H * 0.55, 14 + f.H / 2, vh - 18 - f.H / 2);
        } else break;
      }
      chosen = { x, y };
    }
    raw.push({ x: chosen.x, y: chosen.y, food: f });
    placed.push({ x: chosen.x, y: chosen.y, f });
  }
  return finalizeSlots(raw, scx, scy);
}

/* ---- scatter slot generation: mobile / narrow constellation ---- */

function mobileSlots(vw, vh, ring, copyBox, foods, rng) {
  const n = foods.length;
  const scx = clamp(ring.center.x, vw * 0.42, vw * 0.58);
  const scy = clamp(ring.center.y, vh * 0.36, vh * 0.58);
  const maxH = Math.max(...foods.map((f) => f.H));
  const maxHalfH = maxH / 2;
  const marginTop = 14;
  const marginBot = 20;
  const vGap = maxH * 1.14;
  let copyH = copyBox.y1 - copyBox.y0;
  let rowsTop = 2;
  let rowsBot = 2;
  let topFrom = 0;
  let topTo = 0;
  let botFrom = 0;
  let botTo = 0;
  // Find the largest row count (4–6) that fits above/below a shrunken copy zone.
  for (let iter = 0; iter < 6; iter++) {
    const copyTop = Math.max(marginTop + maxH + 14, scy - copyH / 2);
    const copyBot = scy + copyH / 2;
    topFrom = marginTop + maxHalfH;
    topTo = Math.min(copyTop - maxHalfH, vh * 0.44);
    botFrom = Math.max(copyBot + maxHalfH, vh * 0.56);
    botTo = vh - marginBot - maxHalfH;
    rowsTop = topTo >= topFrom - 2 ? clamp(Math.floor((topTo - topFrom) / vGap) + 1, 1, 3) : 0;
    rowsBot = botTo >= botFrom - 2 ? clamp(Math.floor((botTo - botFrom) / vGap) + 1, 1, 3) : 0;
    const total = rowsTop + rowsBot;
    if (total >= 4 && total <= 6) break;
    if (total > 6) { rowsBot = Math.max(1, 6 - rowsTop); break; }
    if (copyH <= 96) {
      // short viewport: last resort, split evenly
      rowsTop = 2;
      rowsBot = 2;
      topFrom = marginTop + maxHalfH;
      topTo = Math.max(topFrom + vGap, vh * 0.36);
      botFrom = Math.min(vh - marginBot - maxHalfH - vGap, vh * 0.64);
      botTo = vh - marginBot - maxHalfH;
      break;
    }
    copyH = Math.max(96, copyH * 0.82);
  }
  const totalRows = rowsTop + rowsBot;

  const rowY = [];
  const topSpan = Math.max(0, topTo - topFrom);
  const botSpan = Math.max(0, botTo - botFrom);
  if (rowsTop === 1) rowY.push(topFrom + topSpan / 2);
  else for (let r = 0; r < rowsTop; r++) rowY.push(topFrom + (topSpan * r) / (rowsTop - 1));
  if (rowsBot === 1) rowY.push(botFrom + botSpan / 2);
  else for (let r = 0; r < rowsBot; r++) rowY.push(botFrom + (botSpan * r) / (rowsBot - 1));

  // distribute 11 foods across rows: 2–3 per row
  const counts = new Array(totalRows).fill(2);
  let remaining = n - totalRows * 2;
  const addOrder = [];
  // Rows closer to the copy zone take the extras; the top row stays at 2 so it
  // never crowds the `跳过` button in the top-right corner.
  for (let r = 1; r < totalRows; r++) addOrder.push(r);
  addOrder.push(0);
  const remOrder = [];
  if (rowsTop > 0) remOrder.push(rowsTop - 1);
  if (rowsBot > 0) remOrder.push(rowsTop);
  for (let r = rowsTop - 2; r >= 0; r--) remOrder.push(r);
  for (let r = rowsTop + 1; r < totalRows; r++) remOrder.push(r);
  let guard = 0;
  while (remaining > 0 && addOrder.length && guard < 40) {
    const r = addOrder[guard % addOrder.length];
    guard++;
    if (counts[r] < 3) { counts[r]++; remaining--; }
  }
  guard = 0;
  while (remaining < 0 && remOrder.length && guard < 40) {
    const r = remOrder[guard % remOrder.length];
    guard++;
    if (counts[r] > 1) { counts[r]--; remaining++; }
  }

  const raw = [];
  let fi = 0;
  const colSets = {
    3: [0.17, 0.5, 0.83],
    2: [0.27, 0.73],
    1: [0.5],
  };
  for (let r = 0; r < totalRows; r++) {
    let baseCols = colSets[counts[r]] || colSets[2];
    if (r === 0) {
      // keep the top row clear of the top-right audio pill + 跳过
      baseCols = counts[r] === 3 ? [0.15, 0.42, 0.68] : counts[r] === 1 ? [0.42] : [0.26, 0.66];
    }
    const cols = baseCols;
    const cluster = cols.slice();
    // small, readable jitter; keep the composition curated
    for (let c = 0; c < cluster.length; c++) cluster[c] = clamp(cluster[c] + (rng() - 0.5) * 0.045, 0.1, 0.9);
    cluster.sort((a, b) => a - b);
    for (let c = 0; c < cluster.length && fi < n; c++) {
      const f = foods[fi++];
      let x = cluster[c] * vw + (rng() - 0.5) * 0.02 * vw;
      let y = rowY[r] + (rng() - 0.5) * 0.01 * vh;
      x = clamp(x, 10 + f.W / 2, r === 0 ? vw - 80 - f.W / 2 : vw - 10 - f.W / 2);
      y = clamp(y, 12 + f.H / 2, vh - 22 - f.H / 2);
      // never intrude into the reserved copy box
      const boxTop = scy - copyH / 2;
      const boxBot = scy + copyH / 2;
      if (y + f.H / 2 + 8 > boxTop && y - f.H / 2 - 8 < boxBot) {
        if (y < scy) y = Math.min(y, boxTop - f.H / 2 - 9);
        else y = Math.max(y, boxBot + f.H / 2 + 9);
        y = clamp(y, 12 + f.H / 2, vh - 22 - f.H / 2);
      }
      raw.push({ x, y, food: f });
    }
  }
  while (fi < n) {
    // safety: should never happen, but keep every food placed
    const f = foods[fi++];
    raw.push({ x: 0.5 * vw, y: 0.5 * vh, food: f });
  }
  return finalizeSlots(raw, scx, scy);
}

function finalizeSlots(raw, scx, scy) {
  const sorted = raw
    .map((s) => ({ ...s, _a: Math.atan2(s.y - scy, s.x - scx) }))
    .sort((a, b) => a._a - b._a);
  sorted.forEach((s, i) => {
    s.cycle = i;
    s.side = s.x < scx ? 'L' : 'R';
    s.quad = (s.y < scy ? 'T' : 'B') + (s.x < scx ? 'L' : 'R');
    delete s._a;
  });
  return { slots: sorted, scx, scy };
}

function allIndependentSets(n, size) {
  // independent sets of the cycle C_n, returned as arrays of slot indices
  const out = [];
  const pickArr = [];
  const rec = (start, left) => {
    if (left === 0) {
      // ensure wrap-around adjacency is respected
      if (pickArr.length > 1) {
        if (pickArr[0] === 0 && pickArr[pickArr.length - 1] === n - 1) return;
      }
      out.push(pickArr.slice());
      return;
    }
    for (let i = start; i < n; i++) {
      if (pickArr.length && i === pickArr[pickArr.length - 1] + 1) continue;
      pickArr.push(i);
      rec(i + 1, left - 1);
      pickArr.pop();
    }
  };
  rec(0, size);
  return out;
}

const INDEPENDENT_CACHE = new Map();
function independentSets(n, k) {
  const key = `${n}:${k}`;
  if (!INDEPENDENT_CACHE.has(key)) INDEPENDENT_CACHE.set(key, allIndependentSets(n, k));
  return INDEPENDENT_CACHE.get(key);
}

/* --------------------------------------------------------------------------
   Tasting plan: 4–5 dishes, category coverage, non-adjacent slots, sides
   -------------------------------------------------------------------------- */

function countRingAdjacent(chosen, dishes) {
  const idx = new Set(chosen.map((d) => dishes.indexOf(d)));
  let pairs = 0;
  for (const i of idx) {
    if (idx.has((i + 1) % dishes.length)) pairs++;
  }
  return pairs;
}

function orderEventsForPacing(items, rng) {
  const out = [];
  const pool = items.slice();
  let cur = pool.splice(Math.floor(rng() * pool.length), 1)[0];
  out.push(cur);
  while (pool.length) {
    let best = -Infinity;
    let bestIdx = 0;
    for (let i = 0; i < pool.length; i++) {
      const it = pool[i];
      let sc = rng() * 1.0;
      if (it.side !== cur.side) sc += 3.4;
      if (it.quad !== cur.quad) sc += 1.7;
      if (it.food.dish.finale !== cur.food.dish.finale) sc += 0.9;
      // avoid the same spatial half twice in a row
      if (sc > best) { best = sc; bestIdx = i; }
    }
    cur = pool.splice(bestIdx, 1)[0];
    out.push(cur);
  }
  return out;
}

/* --------------------------------------------------------------------------
   Sprite alpha analysis (silhouette, threshold mask for filling overlay)
   -------------------------------------------------------------------------- */

function analyzeSprite(img) {
  const nw = img.naturalWidth || 0;
  const nh = img.naturalHeight || 0;
  if (!nw || !nh) return null;
  let aw = 168;
  let ah = Math.max(24, Math.round((aw * nh) / nw));
  if (ah > 168) {
    ah = 168;
    aw = Math.max(24, Math.round((ah * nw) / nh));
  }
  const c = document.createElement('canvas');
  c.width = aw;
  c.height = ah;
  let data;
  try {
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.clearRect(0, 0, aw, ah);
    ctx.drawImage(img, 0, 0, aw, ah);
    data = ctx.getImageData(0, 0, aw, ah).data;
  } catch (_e) {
    return null;
  }
  let transparent = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 40) transparent++;
  const hasAlpha = transparent > (aw * ah) * 0.03;
  const alpha = new Float32Array(aw * ah);
  let sx = 0;
  let sy = 0;
  let count = 0;
  for (let y = 0; y < ah; y++) {
    for (let x = 0; x < aw; x++) {
      const i = (y * aw + x) * 4;
      let a;
      if (hasAlpha) a = data[i + 3] / 255;
      else {
        const dr = data[i] - 242;
        const dg = data[i + 1] - 232;
        const db = data[i + 2] - 216;
        a = clamp((Math.sqrt(dr * dr + dg * dg + db * db) - 22) / 34, 0, 1);
      }
      alpha[y * aw + x] = a;
      if (a > 0.78) {
        sx += x;
        sy += y;
        count++;
      }
    }
  }
  if (count < 60) return null;
  const centroid = { x: sx / count / aw, y: sy / count / ah };

  // Thresholded alpha mask (white, smoothed) used to confine filling/rim
  // overlays to solid food — baked ground shadow + feather are excluded.
  let maskUrl = '';
  try {
    const mc = document.createElement('canvas');
    mc.width = aw;
    mc.height = ah;
    const mctx = mc.getContext('2d');
    const md = mctx.createImageData(aw, ah);
    for (let k = 0; k < aw * ah; k++) {
      const a = alpha[k];
      let t = clamp((a - 0.74) / 0.2, 0, 1);
      t = t * t * (3 - 2 * t);
      md.data[k * 4] = 255;
      md.data[k * 4 + 1] = 255;
      md.data[k * 4 + 2] = 255;
      md.data[k * 4 + 3] = Math.round(t * 255);
    }
    mctx.putImageData(md, 0, 0);
    maskUrl = mc.toDataURL('image/png');
  } catch (_e) {
    maskUrl = '';
  }

  const at = (u, v) => {
    const x = clamp(Math.round(u * (aw - 1)), 0, aw - 1);
    const y = clamp(Math.round(v * (ah - 1)), 0, ah - 1);
    return alpha[y * aw + x];
  };
  return { aw, ah, alpha, at, centroid, maskUrl, hasAlpha };
}

/* --------------------------------------------------------------------------
   SVG craft — organic blobs, cut mask, filling patch, spoon
   -------------------------------------------------------------------------- */

function closedSpline(pts) {
  const n = pts.length;
  let d = `M ${f1(pts[0].x)} ${f1(pts[0].y)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${f1(c1x)} ${f1(c1y)}, ${f1(c2x)} ${f1(c2y)}, ${f1(p2.x)} ${f1(p2.y)}`;
  }
  return `${d} Z`;
}

function organicBlob(cx, cy, R, rng, opts = {}) {
  const K = opts.k || 15;
  const amp1 = opts.amp1 != null ? opts.amp1 : 0.09;
  const amp2 = opts.amp2 != null ? opts.amp2 : 0.055;
  const jitter = opts.jitter != null ? opts.jitter : 0.05;
  const ph1 = rng() * TAU;
  const ph2 = rng() * TAU;
  const rot0 = rng() * TAU;
  const pts = [];
  for (let i = 0; i < K; i++) {
    const a = rot0 + (i / K) * TAU;
    const r = R * (1 + amp1 * Math.sin(2 * a + ph1) + amp2 * Math.sin(5 * a + ph2) + (rng() - 0.5) * 2 * jitter);
    pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return closedSpline(pts);
}

function buildCutMaskCss(W, H, blobD) {
  // white rect with an even-odd hole → alpha 0 inside the bite
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f1(W)} ${f1(H)}" preserveAspectRatio="none"><path d="M 0 0 H ${f1(W)} V ${f1(H)} H 0 Z ${blobD}" fill="#fff" fill-rule="evenodd"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function speckMarkup(shape, cx, cy, size, color, rng, u) {
  const op = (0.72 + rng() * 0.24).toFixed(2);
  const rot = (rng() * 360).toFixed(0);
  const s = size * u;
  switch (shape) {
    case 'blob': {
      const rx = s * (0.6 + rng() * 0.35);
      const ry = rx * (0.55 + rng() * 0.35);
      return `<ellipse cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(rx)}" ry="${f1(ry)}" fill="${color}" opacity="${op}" transform="rotate(${rot} ${f1(cx)} ${f1(cy)})"/>`;
    }
    case 'shred': {
      const l = s * (1.5 + rng() * 0.9);
      const w = s * (0.55 + rng() * 0.2);
      return `<rect x="${f1(-l / 2)}" y="${f1(-w / 2)}" width="${f1(l)}" height="${f1(w)}" rx="${f1(w / 2)}" fill="${color}" opacity="${op}" transform="translate(${f1(cx)} ${f1(cy)}) rotate(${rot})"/>`;
    }
    case 'grain': {
      const l = s * (1.35 + rng() * 0.7);
      const w = s * (0.55 + rng() * 0.22);
      return `<ellipse cx="0" cy="0" rx="${f1(l / 2)}" ry="${f1(w / 2)}" fill="${color}" opacity="${op}" transform="translate(${f1(cx)} ${f1(cy)}) rotate(${rot})"/>`;
    }
    case 'fiber': {
      const len = s * (1.6 + rng() * 1.0);
      const a = rng() * TAU;
      const x1 = cx - Math.cos(a) * len * 0.5;
      const y1 = cy - Math.sin(a) * len * 0.5;
      const x2 = cx + Math.cos(a) * len * 0.5;
      const y2 = cy + Math.sin(a) * len * 0.5;
      const qx = cx + (rng() - 0.5) * s * 1.2;
      const qy = cy + (rng() - 0.5) * s * 1.2;
      return `<path d="M ${f1(x1)} ${f1(y1)} Q ${f1(qx)} ${f1(qy)} ${f1(x2)} ${f1(y2)}" fill="none" stroke="${color}" stroke-width="${f1(s * (0.42 + rng() * 0.22))}" stroke-linecap="round" opacity="${op}"/>`;
    }
    case 'crunch': {
      // jagged little crust shard
      const k = 4 + Math.floor(rng() * 2);
      const R = s * (0.7 + rng() * 0.35);
      const pts = [];
      for (let i = 0; i < k; i++) {
        const a = (i / k) * TAU + rng() * 0.5;
        const rr = R * (0.6 + rng() * 0.55);
        pts.push(`${f1(cx + Math.cos(a) * rr)},${f1(cy + Math.sin(a) * rr)}`);
      }
      return `<polygon points="${pts.join(' ')}" fill="${color}" stroke="rgba(70,40,16,0.35)" stroke-width="${f1(0.7 * u)}" stroke-linejoin="round" opacity="${op}"/>`;
    }
    case 'hole': {
      const r = s * (0.5 + rng() * 0.35);
      return `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r)}" fill="${color}" opacity="${op}"/><circle cx="${f1(cx - r * 0.22)}" cy="${f1(cy - r * 0.24)}" r="${f1(r * 0.36)}" fill="rgba(255,250,238,0.34)" opacity="${op}"/>`;
    }
    case 'gloss': {
      const rx = s * (0.6 + rng() * 0.35);
      const ry = rx * (0.5 + rng() * 0.3);
      return `<ellipse cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(rx)}" ry="${f1(ry)}" fill="${color}" opacity="${op}" transform="rotate(${rot} ${f1(cx)} ${f1(cy)})"/><ellipse cx="${f1(cx - rx * 0.28)}" cy="${f1(cy - ry * 0.35)}" rx="${f1(rx * 0.34)}" ry="${f1(ry * 0.28)}" fill="rgba(255,250,238,0.55)" opacity="${op}"/>`;
    }
    case 'dot':
    default: {
      const r = s * (0.42 + rng() * 0.28);
      return `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r)}" fill="${color}" opacity="${op}"/>`;
    }
  }
}

function buildBiteFillSvg(food, bite, rng) {
  const W = food.W;
  const H = food.H;
  const id = food.dish.id;
  const profile = bite.profile;
  const fit = profile.fill;
  const rim = profile.rim;
  const style = profile.style;
  const crisp = style === 'crisp';
  const u = clamp(W / 180, 0.62, 1.32);
  const R = bite.R;
  const cx = bite.cx;
  const cy = bite.cy;
  const b2x = bite.b2cx;
  const b2y = bite.b2cy;
  const r2 = bite.r2;
  const dirX = bite.dirX;
  const dirY = bite.dirY;
  const blurA = `lyf-blA-${id}`;
  const blurB = `lyf-blB-${id}`;
  const grad = `lyf-fg-${id}`;
  const clipB = `lyf-cB-${id}`;
  const clipB2 = `lyf-cB2-${id}`;
  const clipHalf = `lyf-cH-${id}`;
  const sdA = Math.max(0.7, W * 0.016);
  const sdB = Math.max(1.2, W * 0.034);
  // Half-plane on the food side of the bite edge — keeps the crust rim and
  // filling from spilling onto the painted paper wash / shadow around the dish.
  const L = Math.hypot(W, H) * 2;
  const eX = bite.edgeX;
  const eY = bite.edgeY;
  const pX = -dirY;
  const pY = dirX;
  const halfD = `M ${f1(eX + pX * L)} ${f1(eY + pY * L)} L ${f1(eX - pX * L)} ${f1(eY - pY * L)} L ${f1(eX - pX * L - dirX * L)} ${f1(eY - pY * L - dirY * L)} L ${f1(eX + pX * L - dirX * L)} ${f1(eY + pY * L - dirY * L)} Z`;

  const defs = `
    <defs>
      <clipPath id="${clipB}"><path d="${bite.blobD}"/></clipPath>
      <clipPath id="${clipB2}"><path d="${bite.b2D}"/></clipPath>
      <clipPath id="${clipHalf}"><path d="${halfD}"/></clipPath>
      <radialGradient id="${grad}" gradientUnits="userSpaceOnUse" cx="${f1(b2x)}" cy="${f1(b2y)}" r="${f1(R * 1.5)}">
        <stop offset="0" stop-color="${fit.light}"/>
        <stop offset="0.48" stop-color="${fit.base}"/>
        <stop offset="0.82" stop-color="${fit.dark}"/>
        <stop offset="1" stop-color="${fit.deep}"/>
      </radialGradient>
      <filter id="${blurA}" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="${f1(sdA)}"/></filter>
      <filter id="${blurB}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${f1(sdB)}"/></filter>
    </defs>`;

  // --- mottled filling patches ---
  let mottle = '';
  const mottleColors = [fit.dark, fit.light, fit.deep, fit.base, fit.dark];
  for (let i = 0; i < 8; i++) {
    const a = rng() * TAU;
    const rad = rng() * r2 * 0.62;
    const px = b2x + Math.cos(a) * rad;
    const py = b2y + Math.sin(a) * rad;
    const rr = r2 * (0.22 + rng() * 0.3);
    mottle += `<ellipse cx="${f1(px)}" cy="${f1(py)}" rx="${f1(rr)}" ry="${f1(rr * (0.55 + rng() * 0.4))}" fill="${pick(mottleColors, rng)}" opacity="${(0.16 + rng() * 0.22).toFixed(2)}" transform="rotate(${(rng() * 180).toFixed(0)} ${f1(px)} ${f1(py)})"/>`;
  }

  // --- specks / filling bits ---
  let specks = '';
  const samCx = b2x + dirX * r2 * 0.16;
  const samCy = b2y + dirY * r2 * 0.16;
  for (const spec of profile.specks) {
    for (let i = 0; i < spec.count; i++) {
      const a = rng() * TAU;
      const rad = Math.sqrt(rng()) * r2 * 0.62;
      const px = samCx + Math.cos(a) * rad;
      const py = samCy + Math.sin(a) * rad;
      const sz = lerp(spec.size[0], spec.size[1], rng());
      specks += speckMarkup(spec.shape, px, py, sz, spec.color, rng, u);
    }
  }

  // --- highlight sheen on the exposed face ---
  const hx = b2x - dirX * r2 * 0.12 - dirY * r2 * 0.3;
  const hy = b2y - dirY * r2 * 0.12 + dirX * r2 * 0.3;
  const sheen = `<ellipse cx="${f1(hx)}" cy="${f1(hy)}" rx="${f1(r2 * 0.58)}" ry="${f1(r2 * 0.32)}" fill="rgba(255,250,238,${style === 'soft' ? '0.42' : '0.3'})" transform="rotate(-24 ${f1(hx)} ${f1(hy)})" filter="url(#${blurA})"/>`;

  const innerShadows = `
      <path d="${bite.blobD}" fill="none" stroke="rgba(34,18,8,0.4)" stroke-width="${f1(R * 0.44)}" filter="url(#${blurA})"/>
      <path d="${bite.b2D}" fill="none" stroke="rgba(34,18,8,0.26)" stroke-width="${f1(R * 0.32)}" filter="url(#${blurA})"/>`;

  // --- crust rim on the bite edge (masked to food by the overlay mask) ---
  const rimW = clamp(W * (crisp ? 0.026 : style === 'soft' ? 0.021 : 0.024), 2.2, 5.2);
  const dash = `${f1(W * 0.03)} ${f1(W * 0.02)} ${f1(W * 0.013)} ${f1(W * 0.024)}`;
  let rimMarks = '';
  rimMarks += `<path d="${bite.blobD}" fill="none" stroke="rgba(36,19,8,0.3)" stroke-width="${f1(rimW * 1.7)}" filter="url(#${blurA})" opacity="0.8"/>`;
  rimMarks += `<path d="${bite.blobD}" fill="none" stroke="${rim[2]}" stroke-width="${f1(rimW * 0.9)}" opacity="0.6"/>`;
  rimMarks += `<path d="${bite.blobD}" fill="none" stroke="${rim[1]}" stroke-width="${f1(rimW * 0.58)}" opacity="0.86"/>`;
  rimMarks += `<path d="${bite.blobD}" fill="none" stroke="${rim[0]}" stroke-width="${f1(rimW * 0.28)}" stroke-dasharray="${dash}" stroke-linecap="round" opacity="${crisp ? 0.84 : 0.68}"/>`;
  if (crisp) {
    // jagged golden crust teeth hugging the bite arc
    const teeth = 5;
    for (let i = 0; i < teeth; i++) {
      const a = rng() * TAU;
      const rr = R * (0.93 + rng() * 0.1);
      const tx = cx + Math.cos(a) * rr;
      const ty = cy + Math.sin(a) * rr;
      const sz = (1.3 + rng() * 1.7) * u;
      const a2 = a + (rng() - 0.5) * 1.2;
      const p1x = tx + Math.cos(a2) * sz * 1.5;
      const p1y = ty + Math.sin(a2) * sz * 1.5;
      const p2x = tx + Math.cos(a2 + 1.7) * sz;
      const p2y = ty + Math.sin(a2 + 1.7) * sz;
      const p3x = tx + Math.cos(a2 - 1.7) * sz;
      const p3y = ty + Math.sin(a2 - 1.7) * sz;
      rimMarks += `<polygon points="${f1(p1x)},${f1(p1y)} ${f1(p2x)},${f1(p2y)} ${f1(p3x)},${f1(p3y)}" fill="${i % 2 ? rim[0] : rim[1]}" stroke="rgba(74,42,18,0.35)" stroke-width="${f1(0.5 * u)}" stroke-linejoin="round" opacity="0.85"/>`;
    }
  } else if (style === 'sticky' || style === 'meaty') {
    // glossy wet highlight along the rim
    rimMarks += `<path d="${bite.blobD}" fill="none" stroke="rgba(255,246,224,0.55)" stroke-width="${f1(rimW * 0.2)}" stroke-dasharray="${f1(W * 0.035)} ${f1(W * 0.05)}" stroke-linecap="round" opacity="0.75"/>`;
  }

  return `<svg viewBox="0 0 ${f1(W)} ${f1(H)}" preserveAspectRatio="none" aria-hidden="true" focusable="false">
    ${defs}
    <g clip-path="url(#${clipB})">
      <g clip-path="url(#${clipB2})">
        <g clip-path="url(#${clipHalf})">
          <rect x="0" y="0" width="${f1(W)}" height="${f1(H)}" fill="url(#${grad})"/>
          <g filter="url(#${blurB})">${mottle}</g>
          ${specks}
          ${innerShadows}
          ${sheen}
        </g>
      </g>
    </g>
    <g clip-path="url(#${clipHalf})">${rimMarks}</g>
  </svg>`;
}

/* ---- porcelain spoon + lifted portion ---- */

function spoonPortionMarkup(id, kind) {
  if (kind === 'jelly') {
    return `
      <path d="M 22.6 29.6 L 31.2 22.4 L 42.8 24.4 L 45 34.4 L 36 42.4 L 24.6 39.8 Z" fill="url(#lyf-jelly-${id})" stroke="rgba(112,142,122,0.62)" stroke-width="0.95" stroke-linejoin="round" opacity="0.95"/>
      <path d="M 22.6 29.6 L 31.2 22.4 L 42.8 24.4 L 35.2 30.8 Z" fill="rgba(255,255,255,0.64)"/>
      <path d="M 35.2 30.8 L 42.8 24.4 L 45 34.4 L 36 42.4 Z" fill="rgba(170,196,181,0.5)"/>
      <path d="M 24.4 34.4 L 35.4 36.4 L 43.4 31.4" fill="none" stroke="rgba(255,255,255,0.58)" stroke-width="1.15" stroke-linecap="round"/>
      <path d="M 47.4 23.4 C 50.6 22, 53.4 23.8, 52.6 27.2 C 51.8 30.2, 48.4 31.8, 45.6 30.8 Z" fill="url(#lyf-jelly2-${id})" opacity="0.88" stroke="rgba(112,142,122,0.45)" stroke-width="0.8"/>
      <rect x="29" y="37.6" width="5.4" height="2.1" rx="1.05" fill="#7f9c8b" transform="rotate(-12 31.7 38.6)"/>
      <ellipse cx="30.6" cy="27.6" rx="4" ry="1.5" fill="rgba(255,255,255,0.88)" transform="rotate(-24 30.6 27.6)"/>
      <circle cx="44.2" cy="37.6" r="1.2" fill="rgba(255,255,255,0.8)"/>`;
  }
  if (kind === 'wonton') {
    return `
      <ellipse cx="35" cy="33" rx="19" ry="11.4" fill="url(#lyf-broth-${id})"/>
      <path d="M 19 32.4 C 18.6 25.4, 26.6 19.4, 36 19.8 C 45.6 20.2, 52.8 24.4, 52.8 30.8 C 52.8 37.4, 45 43.8, 35 44 C 25.4 44.2, 19.2 39.2, 19 32.4 Z" fill="url(#lyf-wonton-${id})" stroke="rgba(140,114,74,0.5)" stroke-width="0.95"/>
      <path d="M 24 29 C 27.4 24.4, 33 22, 39 22.6" fill="none" stroke="rgba(255,255,255,0.74)" stroke-width="1.5" stroke-linecap="round"/>
      <path d="M 27 34.6 C 30.6 30.6, 36 28.6, 43 29.6" fill="none" stroke="rgba(156,128,88,0.52)" stroke-width="1.15" stroke-linecap="round"/>
      <path d="M 34 37.6 C 38.4 34.8, 42.4 32.4, 47.6 31.8" fill="none" stroke="rgba(156,128,88,0.42)" stroke-width="1.1" stroke-linecap="round"/>
      <rect x="40" y="36.6" width="5.2" height="2" rx="1" fill="#5d7a36" transform="rotate(18 42.6 37.6)"/>
      <circle cx="27.4" cy="37.2" r="1.4" fill="#caa878" opacity="0.82"/>
      <ellipse cx="30" cy="27.4" rx="5" ry="1.8" fill="rgba(255,255,255,0.62)" transform="rotate(-18 30 27.4)"/>`;
  }
  return `
      <ellipse cx="35.4" cy="32.6" rx="19.6" ry="12.4" fill="url(#lyf-soup-${id})"/>
      <path d="M 17 32 C 17.6 24.4, 26.4 19.8, 36 20.2 C 45.6 20.6, 53.6 25.4, 53.4 32 C 53.2 38.6, 44.4 43.6, 34.4 43.8 C 25 44, 16.8 39.4, 17 32 Z" fill="url(#lyf-soup2-${id})"/>
      <ellipse cx="29.4" cy="26.2" rx="7" ry="2.6" fill="rgba(255,250,238,0.56)" transform="rotate(-14 29.4 26.2)"/>
      <rect x="38" y="27" width="5.8" height="2.2" rx="1.1" fill="#5d7a36" transform="rotate(24 41 28)"/>
      <rect x="26" y="34.6" width="5.4" height="2" rx="1" fill="#6d8a40" transform="rotate(-16 28.7 35.6)"/>
      <circle cx="44.6" cy="35.6" r="1.5" fill="#b33a1c" opacity="0.86"/>
      <path d="M 19.6 37 C 24 42, 42 44.2, 51 37.6" fill="none" stroke="rgba(110,62,22,0.4)" stroke-width="1.4" stroke-linecap="round"/>
      <path d="M 23 36.8 C 24 41.4, 23 44, 21.6 45.8" fill="none" stroke="rgba(180,116,48,0.74)" stroke-width="2.4" stroke-linecap="round"/>`;
}

function buildSpoonSvg(id, profile, sw, sh) {
  const portion = spoonPortionMarkup(id, profile.portion || 'soup');
  return `<svg viewBox="0 0 132 66" width="${f1(sw)}" height="${f1(sh)}" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="lyf-porc-${id}" x1="0" y1="0" x2="0.14" y2="1">
        <stop offset="0" stop-color="#fffcf5"/><stop offset="0.5" stop-color="#f5ecdb"/><stop offset="1" stop-color="#d6c4a6"/>
      </linearGradient>
      <linearGradient id="lyf-handle-${id}" x1="0" y1="0" x2="0.08" y2="1">
        <stop offset="0" stop-color="#fffbf3"/><stop offset="0.55" stop-color="#eee2cc"/><stop offset="1" stop-color="#c8b391"/>
      </linearGradient>
      <radialGradient id="lyf-bowl-in-${id}" cx="0.42" cy="0.34" r="0.8">
        <stop offset="0" stop-color="#fffdf8"/><stop offset="0.56" stop-color="#f1e6d2"/><stop offset="1" stop-color="#c9b28e"/>
      </radialGradient>
      <radialGradient id="lyf-soup-${id}" cx="0.42" cy="0.35" r="0.78">
        <stop offset="0" stop-color="#f6dfb2"/><stop offset="0.55" stop-color="#e0b170"/><stop offset="1" stop-color="#b97c38"/>
      </radialGradient>
      <radialGradient id="lyf-soup2-${id}" cx="0.4" cy="0.3" r="0.8">
        <stop offset="0" stop-color="#fbe9c8"/><stop offset="0.6" stop-color="#e8bd7c"/><stop offset="1" stop-color="#cf9448"/>
      </radialGradient>
      <radialGradient id="lyf-broth-${id}" cx="0.42" cy="0.35" r="0.8">
        <stop offset="0" stop-color="#fbf6ea"/><stop offset="0.6" stop-color="#efe6d0"/><stop offset="1" stop-color="#d3c5a4"/>
      </radialGradient>
      <radialGradient id="lyf-wonton-${id}" cx="0.38" cy="0.3" r="0.8">
        <stop offset="0" stop-color="#fffdf7"/><stop offset="0.55" stop-color="#f6f0e0"/><stop offset="1" stop-color="#e2d6ba"/>
      </radialGradient>
      <linearGradient id="lyf-jelly-${id}" x1="0.1" y1="0" x2="0.8" y2="1">
        <stop offset="0" stop-color="#fbfdf9"/><stop offset="0.5" stop-color="#e3ece5"/><stop offset="1" stop-color="#b9cfc3"/>
      </linearGradient>
      <linearGradient id="lyf-jelly2-${id}" x1="0" y1="0" x2="0.7" y2="1">
        <stop offset="0" stop-color="#f4faf5"/><stop offset="1" stop-color="#c4d8cc"/>
      </linearGradient>
    </defs>
    <ellipse cx="39" cy="50.5" rx="27" ry="7.2" fill="rgba(70,45,22,0.17)"/>
    <path d="M 55 31 C 71 31, 94 27, 114 16 C 121 12, 129 13, 130 19 C 130 22, 127 24, 123 25 C 100 34, 77 43, 57 45 Z" fill="url(#lyf-handle-${id})" stroke="rgba(86,60,34,0.52)" stroke-width="1.05" stroke-linejoin="round"/>
    <path d="M 60 33.2 C 76 33, 96 28.5, 115 18.6" fill="none" stroke="rgba(255,252,245,0.78)" stroke-width="1.3" stroke-linecap="round"/>
    <circle cx="126" cy="18" r="2.5" fill="#f8f0e0" stroke="rgba(86,60,34,0.46)" stroke-width="0.9"/>
    <path d="M 6 34 C 5.4 20, 19 9.6, 37 9.6 C 55 9.6, 65.5 19.4, 65.5 33 C 65.5 46.6, 52 56.6, 34 56.6 C 17.5 56.6, 6.6 47, 6 34 Z" fill="url(#lyf-porc-${id})" stroke="rgba(86,60,34,0.6)" stroke-width="1.15" stroke-linejoin="round"/>
    <path d="M 10.5 32 C 11.5 21, 22 13.6, 37 13.6 C 50.5 13.6, 59.5 21.5, 60.5 32 C 61 43.5, 50 52, 34 52 C 20.5 52, 11.4 44.6, 10.5 32 Z" fill="url(#lyf-bowl-in-${id})" opacity="0.95"/>
    <path d="M 11.5 28.4 C 14.4 19, 24.4 13.2, 37 13.2" fill="none" stroke="rgba(255,255,255,0.84)" stroke-width="1.5" stroke-linecap="round"/>
    <path d="M 58.6 36.4 C 57.2 43.6, 48.6 50.8, 36.6 51.6" fill="none" stroke="rgba(120,92,58,0.36)" stroke-width="1.2" stroke-linecap="round"/>
    <g class="lyf-portion" opacity="0">${portion}</g>
  </svg>`;
}

/* --------------------------------------------------------------------------
   Small helpers for narration targets (steam anchors etc.)
   -------------------------------------------------------------------------- */

function steamPoints(dish) {
  const a = dish && dish.anchors && Array.isArray(dish.anchors.steam) ? dish.anchors.steam : null;
  if (a && a.length) {
    const pts = a
      .filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x > -0.12 && p.x < 1.12 && p.y > -0.12 && p.y < 0.98)
      .map((p) => ({ x: clamp(p.x, 0.06, 0.94), y: clamp(p.y, 0.02, 0.76) }));
    if (pts.length) return pts;
  }
  return [{ x: 0.4, y: 0.16 }, { x: 0.62, y: 0.12 }];
}

/* ==========================================================================
   createFinale — the scene itself
   ========================================================================== */

export function createFinale(options = {}) {
  const {
    layer,
    dishes: rawDishes,
    fx,
    audio,
    getRingPosition,
    onExit,
    onReplay,
  } = options || {};

  const dishes = Array.isArray(rawDishes) && rawDishes.length ? rawDishes : [];
  const N = dishes.length;

  /* ---- state ---- */
  let state = 'idle'; // idle | loading | running | ended | stopped
  let runToken = 0;
  let master = null;
  let auxTl = null;
  let floats = [];
  let resizeTimer = null;
  let timers = new Set();
  let dom = {};
  let foods = [];
  let activeSet = new Set();
  let layout = null;
  let planRng = null;
  let ringInitial = null;
  let returnRing = null;
  let returnTargets = null;
  let copyGeom = null;
  let lastEntranceLand = 0;
  let tReturn = 0;
  let tCopy = 0;
  let tActions = 0;
  let pendingRelayout = false;
  let boundResize = false;
  let busy = false;
  let fxActive = false;
  let reduced = false;
  let audioEntered = false;
  let prevLayer = null;

  /* ---- tiny guarded bridges ---- */
  function aCue(id, ev) {
    if (state === 'stopped' || state === 'loading') return;
    try { if (audio && typeof audio.cue === 'function') audio.cue(id, ev); } catch (_e) { /* ignore */ }
  }
  function aGlobal(ev) {
    if (state === 'stopped') return;
    try { if (audio && typeof audio.cueGlobal === 'function') audio.cueGlobal(ev); } catch (_e) { /* ignore */ }
  }
  function aUi(kind) {
    try { if (audio && typeof audio.ui === 'function') audio.ui(kind); } catch (_e) { /* ignore */ }
  }
  function aEnterFinale() {
    try { if (audio && typeof audio.enterFinale === 'function') { audio.enterFinale(); audioEntered = true; } } catch (_e) { /* ignore */ }
  }
  function aLeaveFinale() {
    try { if (audio && typeof audio.leaveFinale === 'function') audio.leaveFinale(); } catch (_e) { /* ignore */ }
  }
  function aEnterHome() {
    try { if (audio && typeof audio.enterHome === 'function') audio.enterHome(); } catch (_e) { /* ignore */ }
  }
  function fxCall(name, ...args) {
    if (!fx || typeof fx[name] !== 'function') return 0;
    try { return fx[name](...args) || 0; } catch (_e) { return 0; }
  }
  function fxClear() {
    if (fx && typeof fx.clear === 'function') {
      try { fx.clear(); } catch (_e) { /* ignore */ }
    }
  }
  function delay(fn, ms) {
    const id = setTimeout(() => {
      timers.delete(id);
      try { fn(); } catch (_e) { /* ignore */ }
    }, ms);
    timers.add(id);
    return id;
  }

  /* ======================================================================
     Styles & layer
     ====================================================================== */

  function injectStyles() {
    let el = document.getElementById(STYLE_ID);
    if (!el) {
      el = document.createElement('style');
      el.id = STYLE_ID;
      el.textContent = CSS;
      (document.head || document.documentElement).appendChild(el);
    }
  }

  function removeStyles() {
    const el = document.getElementById(STYLE_ID);
    if (el && el.parentNode) {
      try { el.parentNode.removeChild(el); } catch (_e) { /* ignore */ }
    }
  }

  function mountLayer() {
    if (!layer || !layer.appendChild) return false;
    prevLayer = {
      hadClass: layer.classList.contains('lyf-layer'),
      ariaHidden: layer.getAttribute('aria-hidden'),
    };
    layer.classList.add('lyf-layer');
    try { layer.style.pointerEvents = 'none'; } catch (_e) { /* ignore */ }
    try { layer.removeAttribute('aria-hidden'); } catch (_e) { /* ignore */ }
    return true;
  }

  function restoreLayer() {
    if (!layer || !prevLayer) return;
    try {
      if (!prevLayer.hadClass) layer.classList.remove('lyf-layer');
      if (prevLayer.ariaHidden != null) layer.setAttribute('aria-hidden', prevLayer.ariaHidden);
      else layer.removeAttribute('aria-hidden');
      layer.style.pointerEvents = 'none';
    } catch (_e) { /* ignore */ }
    prevLayer = null;
  }

  /* ======================================================================
     Image loading + alpha analysis
     ====================================================================== */

  function fallbackAspect(dish) {
    if (dish && Number.isFinite(dish.aspect) && dish.aspect > 0.4) return dish.aspect;
    if (dish && Number.isFinite(dish.width) && Number.isFinite(dish.height) && dish.height > 0) return dish.width / dish.height;
    return 1.5;
  }

  function loadDishImage(dish, timeoutMs = 5500) {
    return new Promise((resolve) => {
      const sources = [];
      if (dish && dish.image) sources.push(dish.image);
      if (dish && dish.raw && dish.raw !== dish.image) sources.push(dish.raw);
      if (!sources.length) {
        resolve({ src: '', fallbackSrc: '', img: null, aspect: fallbackAspect(dish) });
        return;
      }
      let idx = 0;
      let settled = false;
      const timer = setTimeout(() => fin(null), timeoutMs);
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => fin(img);
      img.onerror = () => {
        idx++;
        if (idx < sources.length) img.src = sources[idx];
        else fin(null);
      };
      img.src = sources[0];
      function fin(ok) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (ok && ok.naturalWidth) {
          resolve({
            src: sources[idx],
            fallbackSrc: sources[idx + 1] || (idx > 0 ? '' : sources[0]),
            img: ok,
            aspect: ok.naturalWidth / ok.naturalHeight,
          });
        } else {
          resolve({ src: sources[0], fallbackSrc: sources[1] || '', img: null, aspect: fallbackAspect(dish) });
        }
      }
    });
  }

  async function loadAll() {
    const results = await Promise.all(dishes.map((d) => loadDishImage(d)));
    return results.map((r, i) => {
      const dish = dishes[i];
      let analysis = null;
      try {
        if (r.img && r.img.complete && r.img.naturalWidth) analysis = analyzeSprite(r.img);
      } catch (_e) { analysis = null; }
      return {
        dish,
        src: r.src || (dish && dish.image) || '',
        fallbackSrc: r.fallbackSrc || (dish && dish.raw) || '',
        img: r.img,
        aspect: clamp(r.aspect || fallbackAspect(dish), 0.7, 2.8),
        analysis,
      };
    });
  }

  /* ======================================================================
     DOM construction
     ====================================================================== */

  function buildStageDom() {
    const stage = document.createElement('div');
    stage.className = 'lyf-stage';
    stage.innerHTML = `
      <div class="lyf-vignette" aria-hidden="true"></div>
      <div class="lyf-grain" aria-hidden="true"></div>
      <div class="lyf-glow" aria-hidden="true"></div>
      <svg class="lyf-ring" aria-hidden="true" focusable="false"></svg>
      <div class="lyf-foods" aria-hidden="true"></div>
      <div class="lyf-veil" aria-hidden="true"></div>
      <div class="lyf-copy" role="group" aria-label="A Taste of Love — Longyou, Zhejiang">
        <span class="lyf-seal" aria-hidden="true">龙游</span>
        <h2 class="lyf-title">A Taste of Love</h2>
        <span class="lyf-rule" aria-hidden="true"></span>
        <p class="lyf-sub">LONGYOU · ZHEJIANG</p>
      </div>
      <div class="lyf-actions" role="group" aria-label="片尾操作">
        <button class="lyf-action" type="button" data-lyf="replay">再看一遍</button>
        <span class="lyf-action-sep" aria-hidden="true"></span>
        <button class="lyf-action" type="button" data-lyf="exit">回到食图</button>
      </div>
      <button class="lyf-skip" type="button" data-lyf="skip" aria-label="跳过片尾，直接查看结尾">跳过</button>
    `;
    layer.appendChild(stage);
    const q = (sel) => stage.querySelector(sel);
    return {
      stage,
      vignette: q('.lyf-vignette'),
      grain: q('.lyf-grain'),
      glow: q('.lyf-glow'),
      ringSvg: q('.lyf-ring'),
      foodsWrap: q('.lyf-foods'),
      veil: q('.lyf-veil'),
      copy: q('.lyf-copy'),
      seal: q('.lyf-seal'),
      title: q('.lyf-title'),
      rule: q('.lyf-rule'),
      sub: q('.lyf-sub'),
      actions: q('.lyf-actions'),
      replayBtn: q('[data-lyf="replay"]'),
      exitBtn: q('[data-lyf="exit"]'),
      skipBtn: q('[data-lyf="skip"]'),
      ringDots: [],
    };
  }

  function pickEntranceStart(food, vw, vh, rng) {
    const edge = Math.floor(rng() * 4);
    let cx;
    let cy;
    if (edge === 0) {
      cx = -food.W * 0.34 - 16 - rng() * 52;
      cy = vh * (0.1 + rng() * 0.8);
    } else if (edge === 1) {
      cx = vw + food.W * 0.34 + 16 + rng() * 52;
      cy = vh * (0.1 + rng() * 0.8);
    } else if (edge === 2) {
      cx = vw * (0.09 + rng() * 0.82);
      cy = -food.H * 0.4 - 14 - rng() * 48;
    } else {
      cx = vw * (0.09 + rng() * 0.82);
      cy = vh + food.H * 0.4 + 14 + rng() * 48;
    }
    return { cx, cy };
  }

  function buildFoodEl(food) {
    const el = document.createElement('div');
    el.className = 'lyf-food';
    el.dataset.id = food.dish.id;
    el.style.width = `${food.W}px`;
    el.style.height = `${food.H}px`;
    el.innerHTML = `
      <div class="lyf-halo" aria-hidden="true"></div>
      <div class="lyf-shadow" aria-hidden="true"></div>
      <div class="lyf-tilt">
        <div class="lyf-lift">
          <div class="lyf-art">
            <img class="lyf-img" alt="" draggable="false" decoding="async">
            <div class="lyf-fill" aria-hidden="true"></div>
          </div>
        </div>
      </div>`;
    const img = el.querySelector('.lyf-img');
    img.src = food.src;
    if (food.src) {
      img.addEventListener('error', () => {
        if (!img.dataset.lyfFb && food.fallbackSrc && food.fallbackSrc !== food.src) {
          img.dataset.lyfFb = '1';
          img.src = food.fallbackSrc;
        }
      });
    }
    food.el = el;
    food.tilt = el.querySelector('.lyf-tilt');
    food.lift = el.querySelector('.lyf-lift');
    food.art = el.querySelector('.lyf-art');
    food.img = img;
    food.fillEl = el.querySelector('.lyf-fill');
    food.halo = el.querySelector('.lyf-halo');
    food.shadow = el.querySelector('.lyf-shadow');
    if (food.mode === 'scoop') buildScoopDom(food);
    dom.foodsWrap.appendChild(el);
  }

  function buildScoopDom(food) {
    const profile = SCOOP_PROFILES[food.dish.id] || SCOOP_PROFILES.hu;
    const W = food.W;
    const surf = profile.surface || { x: 0.5, y: 0.5 };
    const sx = surf.x * W;
    const sy = surf.y * food.H;
    const side = profile.side || 1;
    const sw = clamp(W * (window.innerWidth < 720 ? 0.68 : profile.spoonScale || 0.78), 66, 150);
    const sh = sw * 0.5;
    const bowlX = (35 / 132) * sw;
    const bowlY = (33 / 66) * sh;

    const spoon = document.createElement('div');
    spoon.className = 'lyf-spoon';
    spoon.style.width = `${sw}px`;
    spoon.style.height = `${sh}px`;
    spoon.style.left = `${sx - bowlX}px`;
    spoon.style.top = `${sy - bowlY}px`;
    spoon.style.transformOrigin = `${bowlX.toFixed(2)}px ${bowlY.toFixed(2)}px`;
    spoon.innerHTML = buildSpoonSvg(food.dish.id, profile, sw, sh);

    const pw = W * 0.38;
    const ph = W * 0.13;
    const patch = document.createElement('div');
    patch.className = 'lyf-patch';
    patch.style.left = `${sx - pw / 2}px`;
    patch.style.top = `${sy - ph / 2}px`;
    patch.style.width = `${pw}px`;
    patch.style.height = `${ph}px`;

    const strand = document.createElement('div');
    strand.className = 'lyf-strand';
    if (profile.strand) {
      const swd = Math.max(2.2, W * 0.017);
      const shh = clamp(W * 0.1, 10, 22);
      strand.style.width = `${swd}px`;
      strand.style.height = `${shh}px`;
      strand.style.left = `${sx - swd / 2}px`;
      strand.style.top = `${sy - shh}px`;
      strand.style.background = `linear-gradient(to top, rgba(${profile.strandRgb},0) 0%, rgba(${profile.strandRgb},0.8) 52%, rgba(${profile.strandRgb},0.96) 100%)`;
    } else {
      strand.style.display = 'none';
    }

    food.lift.appendChild(patch);
    food.lift.appendChild(strand);
    food.lift.appendChild(spoon);
    const portion = spoon.querySelector('.lyf-portion');
    gsap.set(spoon, { x: side * 34, y: -18, rotation: -side * 20, opacity: 0, scaleX: side === -1 ? -1 : 1 });
    gsap.set(patch, { opacity: 0 });
    gsap.set(strand, { opacity: 0, scaleY: 0.15 });
    food.scoop = { spoon, patch, strand, portion, profile, sx, sy, side, sw, sh, bowlX, bowlY };
  }

  /* ======================================================================
     Ring drawing, copy fit, chrome placement
     ====================================================================== */

  function renderRing(ring, opts = {}) {
    const svg = dom.ringSvg;
    if (!svg || !ring || !ring.pts || !ring.pts.length) return;
    const vw = ring.vw;
    const vh = ring.vh;
    svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    const { pts, center, radius: R } = ring;
    const poly = pts.map((p) => `${f1(p.x)},${f1(p.y)}`).join(' ');
    let ticks = '';
    let dots = '';
    pts.forEach((p, i) => {
      const dx = p.x - center.x;
      const dy = p.y - center.y;
      const dl = Math.hypot(dx, dy) || 1;
      const ux = dx / dl;
      const uy = dy / dl;
      ticks += `<line class="lyf-ring-line" x1="${f1(center.x + ux * (dl + 9))}" y1="${f1(center.y + uy * (dl + 9))}" x2="${f1(center.x + ux * (dl + 16))}" y2="${f1(center.y + uy * (dl + 16))}" stroke-width="0.95" opacity="0.4"/>`;
      dots += `<circle class="lyf-ring-dot" data-lyf-dot="${i}" cx="${f1(p.x)}" cy="${f1(p.y)}" r="2.3" opacity="${opts.dotsVisible ? 0.85 : 0}"/>`;
    });
    svg.innerHTML = `
      <defs>
        <filter id="lyf-ring-soft" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="${f1(Math.max(6, R * 0.035))}"/>
        </filter>
      </defs>
      <circle cx="${f1(center.x)}" cy="${f1(center.y)}" r="${f1(R * 1.02)}" fill="none" stroke="#3b2a19" stroke-width="${f1(Math.max(16, R * 0.12))}" opacity="0.1" filter="url(#lyf-ring-soft)"/>
      <circle class="lyf-ring-line" cx="${f1(center.x)}" cy="${f1(center.y)}" r="${f1(R)}" stroke-width="1.15" opacity="0.82"/>
      <circle class="lyf-ring-line" cx="${f1(center.x + 0.8)}" cy="${f1(center.y - 0.7)}" r="${f1(R + 2.6)}" stroke-width="0.6" opacity="0.36" stroke-dasharray="1 5.2"/>
      <polygon class="lyf-ring-line" points="${poly}" stroke-width="0.95" opacity="0.52"/>
      ${ticks}
      <g class="lyf-ring-dots">${dots}</g>`;
    dom.ringDots = Array.from(svg.querySelectorAll('.lyf-ring-dot'));
  }

  function fitCopy(geom) {
    if (!dom.title || !dom.sub || !geom) return;
    const maxW = Math.max(136, Math.min(geom.avail, window.innerWidth - 36));
    let size = clamp(window.innerWidth * 0.05, 34, 76);
    dom.title.style.fontSize = `${size}px`;
    let guard = 0;
    while (dom.title.getBoundingClientRect().width > maxW && size > 21 && guard++ < 70) {
      size -= 1.2;
      dom.title.style.fontSize = `${size}px`;
    }
    let sub = clamp(window.innerWidth * 0.0105, 10, 14);
    let ls = 0.34;
    dom.sub.style.fontSize = `${sub}px`;
    dom.sub.style.letterSpacing = `${ls}em`;
    dom.sub.style.paddingLeft = `${ls}em`;
    guard = 0;
    while (dom.sub.getBoundingClientRect().width > maxW + 6 && guard++ < 44) {
      if (sub > 8.4) {
        sub -= 0.35;
        dom.sub.style.fontSize = `${sub}px`;
      } else if (ls > 0.16) {
        ls -= 0.02;
        dom.sub.style.letterSpacing = `${ls}em`;
        dom.sub.style.paddingLeft = `${ls}em`;
      } else break;
    }
  }

  function positionChrome(ring, targets) {
    if (!ring || !dom.copy) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const ringW = targets && targets.length ? Math.max(...targets.map((t) => t.targetW)) : 120;
    const innerW = 2 * ring.radius - ringW * 0.92 - 10;
    const viewportW = Math.min(vw - 40, vw * 0.9);
    let avail;
    if (innerW > 130) avail = Math.min(innerW, 600);
    else avail = Math.min(viewportW, Math.max(innerW, Math.min(262, vw - 44)));
    avail = clamp(avail, 126, Math.min(600, vw - 32));
    const cx = clamp(ring.center.x, vw * 0.5 - 10, vw * 0.5 + 10);
    const cy = clamp(ring.center.y, vh * 0.34, vh * 0.61);
    copyGeom = { cx, cy, avail, ringW, ringR: ring.radius };

    dom.copy.style.left = `${cx}px`;
    dom.copy.style.top = `${cy}px`;
    gsap.set(dom.copy, { xPercent: -50, yPercent: -50 });

    const veilW = clamp(avail * 1.6, 310, 780);
    const veilH = clamp(avail * 0.74, 170, 380);
    dom.veil.style.left = `${cx - veilW / 2}px`;
    dom.veil.style.top = `${cy - veilH / 2}px`;
    dom.veil.style.width = `${veilW}px`;
    dom.veil.style.height = `${veilH}px`;

    const glowW = Math.max(600, ring.radius * 4.8);
    const glowH = Math.max(460, ring.radius * 4.1);
    dom.glow.style.left = `${ring.center.x - glowW / 2}px`;
    dom.glow.style.top = `${ring.center.y - glowH / 2}px`;
    dom.glow.style.width = `${glowW}px`;
    dom.glow.style.height = `${glowH}px`;

    fitCopy(copyGeom);
  }

  /* ======================================================================
     Build foods + layout
     ====================================================================== */

  function buildFoods(infos) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const seed = freshSeed();
    const rng = makeRng(seed);
    const layoutRng = makeRng(seed ^ 0x51ed270b);
    planRng = rng;
    reduced = false;
    try { reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_e) { /* ignore */ }

    ringInitial = readRing(dishes, getRingPosition);
    const mobile = vw < 720;
    const baseW = mobile
      ? clamp(Math.min(vw * 0.262, vh * 0.118), 86, 124)
      : clamp(vw * 0.12, 126, 196);

    const rawFoods = infos.map((info, i) => {
      const dish = info.dish;
      const aspect = clamp(info.aspect || fallbackAspect(dish), 0.7, 2.8);
      const wf = 0.9 + rng() * 0.2;
      const W = Math.round(baseW * wf);
      const H = Math.max(40, Math.round(W / aspect));
      const fallback = info.fallbackSrc && info.fallbackSrc !== info.src ? info.fallbackSrc : '';
      return {
        dish,
        index: i,
        src: info.src,
        fallbackSrc: fallback,
        aspect,
        W,
        H,
        analysis: info.analysis,
        anchors: dish.anchors || null,
        mode: dish.finale === 'scoop' ? 'scoop' : 'bite',
        warm: WARM_IDS.includes(dish.id),
        el: null,
      };
    });

    // Shuffle dishes across slots for an organic scatter, then plan on the layout.
    const shuffled = shuffle(rawFoods, layoutRng);
    const tempTargets = computeRingTargets(ringInitial, rawFoods);
    const copyGeom0 = computeCopyGeom(ringInitial, tempTargets);
    const copyBox = makeCopyBox(ringInitial.center, copyGeom0, vw, vh);
    layout = mobile
      ? mobileSlots(vw, vh, ringInitial, copyBox, shuffled, layoutRng)
      : ellipseSlots(vw, vh, ringInitial, copyBox, shuffled, layoutRng);

    foods = rawFoods;
    const slotByFood = new Map();
    layout.slots.forEach((s) => slotByFood.set(s.food, s));

    // Entrance order follows dish order so the ring's rhythm reads naturally.
    let enterT = 0.28;
    foods.forEach((f) => {
      const slot = slotByFood.get(f) || { x: f.W, y: f.H };
      f.slot = slot;
      f.slotCx = slot.x;
      f.slotCy = slot.y;
      f.baseX = slot.x - f.W / 2;
      f.baseY = slot.y - f.H / 2;
      f.restRot = (rng() - 0.5) * 5.2;
      f.rotDir = rng() < 0.5 ? -1 : 1;
      const st = pickEntranceStart(f, vw, vh, rng);
      f.startCx = st.cx;
      f.startCy = st.cy;
      f.startRot = (rng() < 0.5 ? -1 : 1) * (7 + rng() * 7.5);
      f.flightDur = reduced ? 0.72 : 0.8 + rng() * 0.14;
      f.enterAt = enterT;
      enterT += 0.098 + rng() * 0.036;
      f.apex = 14 + rng() * 20;
      f.shadowOpacity = (f.mode === 'scoop' ? 0.42 : 0.34) + rng() * 0.05;
      f.floatAmp = 3.2 + rng() * 2.0;
      f.floatDur = 5.8 + rng() * 2.8;
      f.floatDelay = 0.2 + rng() * 1.5;
      f.zBase = 12 + Math.floor(rng() * 8);
    });
    lastEntranceLand = Math.max(...foods.map((f) => f.enterAt + f.flightDur));

    foods.forEach((f) => buildFoodEl(f));

    positionChrome(ringInitial, computeRingTargets(ringInitial, foods));
    renderRing(ringInitial, { dotsVisible: true });

    gsap.set(dom.vignette, { opacity: 0 });
    gsap.set(dom.grain, { opacity: 0 });
    gsap.set(dom.glow, { opacity: 0 });
    gsap.set(dom.ringSvg, { opacity: 0 });
    gsap.set(dom.veil, { opacity: 0 });
    gsap.set(dom.seal, { opacity: 0, scale: 0.72, rotation: -9 });
    gsap.set(dom.title, { opacity: 0, y: 18 });
    gsap.set(dom.rule, { opacity: 0, scaleX: 0.2 });
    gsap.set(dom.sub, { opacity: 0, y: 10 });
    gsap.set(dom.actions, { opacity: 0, y: 10 });
    dom.actions.classList.remove('is-on');
    dom.skipBtn.classList.remove('is-off');
    dom.skipBtn.style.opacity = '';
  }

  /* ======================================================================
     Tasting plan selection (curated randomness)
     ====================================================================== */

  function selectPlan(rng) {
    const n = rng() < 0.7 ? 5 : 4;
    const sets = independentSets(foods.length, n);
    const slotItems = layout.slots.map((s, i) => ({
      food: s.food,
      dish: s.food.dish,
      side: s.side,
      quad: s.quad,
      cycle: i,
    }));
    const consider = (set, strict) => {
      const items = set.map((i) => slotItems[i]);
      const crisp = items.filter((it) => CRISPY_IDS.includes(it.dish.id)).length;
      const soft = items.filter((it) => SOFT_IDS.includes(it.dish.id)).length;
      const spoon = items.filter((it) => SPOON_IDS.includes(it.dish.id)).length;
      if (crisp < 1 || soft < 1 || spoon < 1) return null;
      if (strict) {
        const L = items.filter((x) => x.side === 'L').length;
        const T = items.filter((x) => x.quad[0] === 'T').length;
        if (L < 1 || L > items.length - 1) return null;
        if (T < 1 || T > items.length - 1) return null;
      }
      const ordered = orderEventsForPacing(items, rng);
      let sideAlt = 0;
      let quadVar = 0;
      for (let i = 1; i < ordered.length; i++) {
        if (ordered[i].side !== ordered[i - 1].side) sideAlt++;
        if (ordered[i].quad !== ordered[i - 1].quad) quadVar++;
      }
      const ringAdj = countRingAdjacent(items.map((x) => x.dish), dishes);
      const modes = new Set(items.map((x) => x.dish.finale));
      let score = sideAlt * 9 + quadVar * 1.6 + (modes.size > 1 ? 3 : 0) + rng() * 2.4;
      score -= Math.max(0, ringAdj - 1) * 1.4;
      if (spoon > 2) score -= 6;
      if (soft > 3) score -= 2;
      return { score, ordered, ringAdj, sideAlt };
    };
    let best = null;
    for (const set of sets) {
      const r = consider(set, true);
      if (r && (!best || r.score > best.score)) best = r;
    }
    if (!best) {
      for (const set of sets) {
        const r = consider(set, false);
        if (r && (!best || r.score > best.score)) best = r;
      }
    }
    if (!best) {
      return foods.slice(0, n).map((f, i) => ({
        dish: f.dish,
        food: f,
        side: i % 2 ? 'R' : 'L',
        quad: i < n / 2 ? 'TL' : 'BR',
      }));
    }
    return best.ordered.map((o) => ({ dish: o.dish, food: o.food, side: o.side, quad: o.quad }));
  }

  /* ======================================================================
     Bite: plan, apply, restore
     ====================================================================== */

  function makeBitePlan(food, rng) {
    const W = food.W;
    const H = food.H;
    const A = food.analysis;
    const R = clamp(W * (0.114 + rng() * 0.018), 12, 27);
    const c0 = A ? A.centroid : { x: 0.5, y: 0.5 };
    const curated = BITE_EDGE[food.dish.id];
    let edge = null;
    let dir = null;
    if (curated && Number.isFinite(curated.x) && Number.isFinite(curated.y)) {
      edge = { x: curated.x * W, y: curated.y * H };
      const dx = edge.x - c0.x * W;
      const dy = edge.y - c0.y * H;
      const dl = Math.hypot(dx, dy) || 1;
      dir = { x: dx / dl, y: dy / dl };
    }
    if (!edge && A) {
      // Fallback for uncurated dishes: ray from the centroid to the opaque edge.
      const anc = food.anchors && food.anchors.bite;
      const cands = [];
      if (anc && Number.isFinite(anc.x) && Number.isFinite(anc.y)) {
        const dx = (anc.x - A.centroid.x) * W;
        const dy = (anc.y - A.centroid.y) * H;
        const dl = Math.hypot(dx, dy);
        if (dl > 6) cands.push({ x: dx / dl, y: dy / dl });
      }
      for (let k = 0; k < 18; k++) {
        const a = -Math.PI + rng() * TAU;
        cands.push({ x: Math.cos(a), y: Math.sin(a) });
      }
      for (const d of cands) {
        if (d.y > 0.86) continue;
        const c = A.centroid;
        const stepPx = Math.max(1.4, Math.min(W, H) / 110);
        const maxT = Math.hypot(W, H);
        let started = false;
        let miss = 0;
        let lastT = -1;
        const gapTol = Math.max(2.0, Math.min(4.5, R * 0.14));
        for (let t = 0; t <= maxT; t += stepPx) {
          const x = c.x + (d.x * t) / W;
          const y = c.y + (d.y * t) / H;
          if (x < 0 || x > 1 || y < 0 || y > 1) break;
          if (A.at(x, y) >= 0.8) {
            started = true;
            miss = 0;
            lastT = t;
          } else if (started) {
            miss += stepPx;
            if (miss > gapTol) break;
          }
        }
        if (!started || lastT < Math.min(W, H) * 0.24) continue;
        const ex = c.x + (d.x * lastT) / W;
        const ey = c.y + (d.y * lastT) / H;
        if (ex < 0.055 || ex > 0.945 || ey < 0.055 || ey > 0.945) continue;
        if ((ex < 0.15 || ex > 0.85) && (ey < 0.15 || ey > 0.85)) continue;
        edge = { x: ex * W, y: ey * H };
        dir = { x: d.x, y: d.y };
        break;
      }
    }
    if (!edge) {
      const a = -Math.PI + rng() * TAU;
      const d = { x: Math.cos(a), y: Math.sin(a) };
      edge = { x: W / 2 + d.x * W * 0.38, y: H / 2 + d.y * H * 0.38 };
    }
    if (!dir) {
      const dx = edge.x - c0.x * W;
      const dy = edge.y - c0.y * H;
      const dl = Math.hypot(dx, dy) || 1;
      dir = { x: dx / dl, y: dy / dl };
    }
    const bx = edge.x - dir.x * R * 0.16;
    const by = edge.y - dir.y * R * 0.16;
    const cx = clamp(bx, R * 0.3, W - R * 0.3);
    const cy = clamp(by, R * 0.3, H - R * 0.3);
    const profile = BITE_PROFILES[food.dish.id] || BITE_PROFILES.kaobing;
    const crisp = profile.style === 'crisp';
    const blobD = organicBlob(cx, cy, R, rng, {
      k: crisp ? 19 : profile.style === 'soft' ? 13 : 14,
      amp1: crisp ? 0.13 : profile.style === 'soft' ? 0.08 : 0.07,
      amp2: crisp ? 0.1 : profile.style === 'soft' ? 0.045 : 0.038,
      jitter: crisp ? 0.085 : 0.04,
    });
    const b2cx = edge.x - dir.x * R * 0.94;
    const b2cy = edge.y - dir.y * R * 0.94;
    const r2 = R * (crisp ? 0.72 : 0.74);
    const b2D = organicBlob(b2cx, b2cy, r2, rng, { k: 12, amp1: 0.09, amp2: 0.05, jitter: 0.055 });
    const bite = {
      cx,
      cy,
      R,
      edgeX: edge.x,
      edgeY: edge.y,
      dirX: dir.x,
      dirY: dir.y,
      b2cx,
      b2cy,
      r2,
      blobD,
      b2D,
      profile,
      style: profile.style,
      biteVx: null,
      biteVy: null,
      floorY: null,
    };
    bite.maskCss = buildCutMaskCss(W, H, blobD);
    bite.fillSvg = buildBiteFillSvg(food, bite, rng);
    return bite;
  }

  function applyBite(food) {
    const p = food.bitePlan;
    if (!p || !food.img || !food.fillEl) return;
    const img = food.img;
    const fill = food.fillEl;
    img.style.webkitMaskImage = p.maskCss;
    img.style.maskImage = p.maskCss;
    img.style.webkitMaskSize = '100% 100%';
    img.style.maskSize = '100% 100%';
    img.style.webkitMaskRepeat = 'no-repeat';
    img.style.maskRepeat = 'no-repeat';
    img.style.webkitMaskPosition = 'center';
    img.style.maskPosition = 'center';
    fill.innerHTML = p.fillSvg;
    fill.style.opacity = '0';
    try { gsap.to(fill, { opacity: 1, duration: 0.15, ease: 'power1.out', overwrite: 'auto' }); } catch (_e) { fill.style.opacity = '1'; }
    food.bitten = true;
  }

  function resetBiteVisual(food) {
    if (!food) return;
    try {
      if (food.img) {
        food.img.style.webkitMaskImage = '';
        food.img.style.maskImage = '';
        food.img.style.webkitMaskSize = '';
        food.img.style.maskSize = '';
        food.img.style.webkitMaskRepeat = '';
        food.img.style.maskRepeat = '';
        food.img.style.webkitMaskPosition = '';
        food.img.style.maskPosition = '';
      }
      if (food.fillEl) {
        food.fillEl.style.opacity = '0';
        food.fillEl.innerHTML = '';
        food.fillEl.style.webkitMaskImage = '';
        food.fillEl.style.maskImage = '';
      }
    } catch (_e) { /* ignore */ }
    food.bitten = false;
  }

  function emitBiteFx(food) {
    const p = food.bitePlan;
    if (!p) return;
    const rect = food.art.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const bx = rect.left + (p.cx / food.W) * rect.width;
    const by = rect.top + (p.cy / food.H) * rect.height;
    const srect = food.shadow.getBoundingClientRect();
    const floorY = srect.top + srect.height * 0.62;
    p.biteVx = bx;
    p.biteVy = by;
    p.floorY = floorY;
    const crisp = p.style === 'crisp';
    fxCall('crumbs', bx, by, {
      count: crisp ? 13 : 9,
      colors: p.profile.crumbs,
      size: crisp ? [2.2, 5.4] : [2.0, 4.6],
      spread: 19,
      power: crisp ? 52 : 38,
      lift: crisp ? 36 : 26,
      gravity: 1320,
      floorY,
      bounce: 0.36,
      life: 1.9,
      spin: 1.15,
      stagger: 0.035,
      alpha: 0.95,
    });
    if (crisp) {
      fxCall('burst', bx, by, { count: 4, radius: 26, size: 11, spread: 8, life: 0.7, color: '#e2b877', alpha: 0.34, rise: 6 });
    } else {
      fxCall('steam', bx, by - 4, { count: 2, size: 12, rise: 30, drift: 8, spread: 8, life: 1.8, alpha: 0.22, stagger: 0.12 });
    }
    if (food.warm) {
      fxCall('steam', bx, by - 8, { count: 2, size: 13, rise: 38, drift: 9, spread: 9, life: 2.0, alpha: 0.2, stagger: 0.15 });
    }
  }

  /* ======================================================================
     Focus / dimming
     ====================================================================== */

  function applyFocus() {
    for (const f of foods) {
      if (!f.el) continue;
      const on = activeSet.has(f);
      f.el.style.zIndex = on ? '40' : '20';
      try {
        gsap.killTweensOf(f.el, 'opacity');
        gsap.to(f.el, { opacity: on ? 1 : 0.82, duration: 0.5, ease: 'sine.inOut', overwrite: 'auto' });
      } catch (_e) { /* ignore */ }
    }
  }

  function clearFocusImmediate() {
    activeSet.clear();
    for (const f of foods) {
      if (!f.el) continue;
      try {
        gsap.killTweensOf(f.el, 'opacity');
        gsap.set(f.el, { opacity: 1, zIndex: 20 });
      } catch (_e) { /* ignore */ }
    }
  }

  /* ======================================================================
     Entrance
     ====================================================================== */

  function addEntrance(tl, food, t0) {
    const el = food.el;
    const tilt = food.tilt;
    const lift = food.lift;
    const shadow = food.shadow;
    const halo = food.halo;
    const sx = food.startCx - food.W / 2;
    const sy = food.startCy - food.H / 2;
    const tx = food.baseX;
    const ty = food.baseY;
    gsap.set(el, { x: sx, y: sy, scale: 1, opacity: 1, zIndex: food.zBase });
    gsap.set(tilt, { rotation: food.startRot, opacity: 0 });
    gsap.set(lift, { scale: 0.86, x: 0, y: 0, scaleX: 1, scaleY: 1 });
    gsap.set(shadow, { opacity: 0.06, scale: 0.6 });
    gsap.set(halo, { opacity: 0, scale: 0.85 });
    const T = food.flightDur;
    const apexY = Math.min(sy, ty) - 16 - food.apex;
    tl.to(el, { x: tx, duration: T, ease: 'power2.out', overwrite: 'auto' }, t0);
    tl.to(el, {
      keyframes: [
        { y: sy, duration: 0 },
        { y: apexY, duration: T * 0.58, ease: 'power1.out' },
        { y: ty, duration: T * 0.42, ease: 'power2.in' },
      ],
      overwrite: 'auto',
    }, t0);
    tl.to(tilt, { opacity: 1, duration: 0.24, ease: 'power1.out', overwrite: 'auto' }, t0);
    tl.to(tilt, { rotation: food.restRot, duration: T * 0.92, ease: 'power2.out', overwrite: 'auto' }, t0);
    tl.to(lift, { scale: 1, duration: T * 0.86, ease: 'power1.inOut', overwrite: 'auto' }, t0);
    tl.to(shadow, { opacity: food.shadowOpacity, scale: 1, duration: T * 0.8, ease: 'power1.in', overwrite: 'auto' }, t0);

    const land = t0 + T;
    // soft dish-specific landing texture (also forms the opening of the sound montage)
    tl.call(() => aCue(food.dish.id, 'land'), null, land + 0.015);
    // two-stage settle bounce: 14px then 5px
    tl.to(lift, { y: -14, duration: 0.16, ease: 'power2.out', overwrite: 'auto' }, land);
    tl.to(lift, { y: 0, duration: 0.2, ease: 'power2.in', overwrite: 'auto' }, land + 0.16);
    tl.to(lift, { y: -5, duration: 0.11, ease: 'power2.out', overwrite: 'auto' }, land + 0.36);
    tl.to(lift, { y: 0, duration: 0.14, ease: 'power2.in', overwrite: 'auto' }, land + 0.47);
    tl.to(lift, { scaleY: 0.955, scaleX: 1.045, duration: 0.08, ease: 'power2.out', overwrite: 'auto' }, land);
    tl.to(lift, { scaleY: 1, scaleX: 1, duration: 0.26, ease: 'power2.out', overwrite: 'auto' }, land + 0.08);
    tl.to(tilt, { rotation: food.restRot + 1.7 * food.rotDir, duration: 0.1, ease: 'power2.out', overwrite: 'auto' }, land);
    tl.to(tilt, { rotation: food.restRot, duration: 0.44, ease: 'power2.out', overwrite: 'auto' }, land + 0.1);
    tl.to(shadow, { scale: 1.1, opacity: Math.min(0.56, food.shadowOpacity + 0.12), duration: 0.14, ease: 'power2.out', overwrite: 'auto' }, land);
    tl.to(shadow, { scale: 1, opacity: food.shadowOpacity, duration: 0.42, ease: 'power2.out', overwrite: 'auto' }, land + 0.16);
    tl.call(() => {
      if (!fxActive) return;
      fxCall('burst', food.slotCx, food.slotCy + food.H * 0.34, {
        count: 4, radius: 36, size: 15, spread: 7, life: 0.9, color: 'paper', alpha: 0.34, rise: 5,
      });
      if (food.warm && !reduced) {
        const ar = food.art.getBoundingClientRect();
        if (ar.width) {
          const pts = steamPoints(food.dish);
          fxCall('steam', ar.left + pts[0].x * ar.width, ar.top + pts[0].y * ar.height, {
            count: 2, size: 13, rise: 40, drift: 8, spread: 8, life: 2.1, alpha: 0.2, stagger: 0.16,
          });
        }
      }
    }, null, land);
  }

  /* ======================================================================
     Bite event
     ====================================================================== */

  const BITE_DUR = 2.72;
  const SCOOP_DUR = 3.08;

  function scheduleBite(tl, food, t0) {
    const ev = gsap.timeline();
    const id = food.dish.id;
    const p = food.bitePlan;
    const style = p.style;
    const lift = food.lift;
    const tilt = food.tilt;
    const halo = food.halo;
    const shadow = food.shadow;
    const el = food.el;
    const baseRot = food.restRot;
    const T_BITE = 0.54;
    const T_CHEW = T_BITE + 0.36;
    const T_RET = T_BITE + 1.3;

    ev.call(() => {
      if (!fxActive) return;
      activeSet.add(food);
      applyFocus();
    }, null, 0);
    ev.to(lift, { scale: 1.06, y: -6, x: 0, duration: 0.46, ease: 'power3.out', overwrite: 'auto' }, 0);
    ev.to(halo, { opacity: 1, scale: 1, duration: 0.52, ease: 'power2.out', overwrite: 'auto' }, 0);
    ev.to(shadow, { scale: 1.1, opacity: Math.min(0.56, food.shadowOpacity + 0.1), duration: 0.5, ease: 'power2.out', overwrite: 'auto' }, 0);

    // the bite
    ev.call(() => {
      if (!fxActive) return;
      applyBite(food);
      emitBiteFx(food);
      // weighty damped recoil, away from the bite
      try {
        gsap.killTweensOf(lift, 'x,y');
        gsap.to(lift, { x: -p.dirX * 5.6, y: -6 - p.dirY * 5.6, duration: 0.15, ease: 'power2.out', overwrite: 'auto' });
        gsap.to(lift, { x: 0, y: -6, duration: 0.95, ease: 'elastic.out(1, 0.42)', delay: 0.15 });
      } catch (_e) { /* ignore */ }
    }, null, T_BITE);
    // audio choreography
    for (const [cue, dt] of BITE_AUDIO[id] || [['bite', 0]]) {
      ev.call(() => aCue(id, cue), null, T_BITE + dt);
    }
    // soft/sticky tactile follow-through
    if (style === 'soft' || style === 'sticky') {
      ev.to(lift, { scaleX: 1.085, scaleY: 1.032, duration: 0.13, yoyo: true, repeat: 1, ease: 'sine.inOut', overwrite: false }, T_BITE + 0.02);
    }
    if (style === 'soft' || style === 'meaty') {
      ev.to(lift, { y: -4.2, duration: 0.15, yoyo: true, repeat: 1, ease: 'sine.inOut', overwrite: false }, T_CHEW);
    }
    if (style === 'sticky') {
      ev.to(tilt, { rotation: baseRot + 1.5, duration: 0.14, yoyo: true, repeat: 3, ease: 'sine.inOut', overwrite: 'auto' }, T_BITE + 0.08);
      ev.to(tilt, { rotation: baseRot, duration: 0.26, ease: 'sine.out', overwrite: 'auto' }, T_BITE + 0.66);
    }
    // a stray crumb / warm wisp lingers
    ev.call(() => {
      if (!fxActive) return;
      if (p.biteVx != null) {
        fxCall('crumbs', p.biteVx, p.biteVy, {
          count: 2, colors: p.profile.crumbs, size: [1.8, 3.4], spread: 7, power: 15, lift: 12,
          gravity: 1180, floorY: p.floorY, bounce: 0.3, life: 1.5, stagger: 0.07, alpha: 0.85,
        });
        if (food.warm) {
          fxCall('steam', p.biteVx, p.biteVy - 6, { count: 2, size: 12, rise: 34, drift: 8, spread: 7, life: 1.9, alpha: 0.2, stagger: 0.14 });
        }
      }
    }, null, T_BITE + 0.86);

    // return to scatter slot
    ev.to(lift, { x: 0, y: 0, scale: 1, duration: 0.72, ease: 'power2.inOut', overwrite: 'auto' }, T_RET);
    ev.to(halo, { opacity: 0, scale: 0.9, duration: 0.5, ease: 'power1.in', overwrite: 'auto' }, T_RET);
    ev.to(shadow, { scale: 1, opacity: food.shadowOpacity, duration: 0.5, ease: 'power1.out', overwrite: 'auto' }, T_RET);
    ev.to(tilt, { rotation: baseRot, duration: 0.5, ease: 'power2.inOut', overwrite: 'auto' }, T_RET);
    ev.call(() => {
      if (!fxActive) return;
      activeSet.delete(food);
      applyFocus();
      try { gsap.to(lift, { y: 2.2, duration: 0.11, yoyo: true, repeat: 1, ease: 'sine.inOut', overwrite: false }); } catch (_e) { /* ignore */ }
    }, null, T_RET + 0.74);

    tl.add(ev, t0);
    return ev;
  }

  /* ======================================================================
     Scoop event
     ====================================================================== */

  function scheduleScoop(tl, food, t0) {
    const ev = gsap.timeline();
    const id = food.dish.id;
    const sc = food.scoop;
    if (!sc) return null;
    const { spoon, patch, strand, portion, profile, sx, sy, side } = sc;
    const lift = food.lift;
    const tilt = food.tilt;
    const halo = food.halo;
    const shadow = food.shadow;
    const baseRot = food.restRot;
    const rot = (a) => -side * a;
    const surfV = () => {
      const r = food.art.getBoundingClientRect();
      return { x: r.left + (sx / food.W) * r.width, y: r.top + (sy / food.H) * r.height };
    };
    const isJelly = id === 'shuijinggao';

    ev.call(() => {
      if (!fxActive) return;
      activeSet.add(food);
      applyFocus();
    }, null, 0);
    ev.to(lift, { scale: 1.06, y: -6, x: 0, duration: 0.46, ease: 'power3.out', overwrite: 'auto' }, 0);
    ev.to(halo, { opacity: 1, scale: 1, duration: 0.52, ease: 'power2.out', overwrite: 'auto' }, 0);
    ev.to(shadow, { scale: 1.1, opacity: Math.min(0.56, food.shadowOpacity + 0.1), duration: 0.5, ease: 'power2.out', overwrite: 'auto' }, 0);

    // spoon enters from the side
    ev.to(spoon, { opacity: 1, duration: 0.24, ease: 'power1.out', overwrite: 'auto' }, 0.1);
    ev.to(spoon, { x: 0, y: 0, rotation: rot(8), duration: 0.46, ease: 'power2.out', overwrite: 'auto' }, 0.1);
    // dip
    ev.to(spoon, { y: 4, rotation: rot(11), duration: 0.18, ease: 'power2.inOut', overwrite: 'auto' }, 0.58);
    ev.to(patch, { opacity: profile.patchAlpha, duration: 0.55, ease: 'power1.out', overwrite: 'auto' }, 0.62);
    ev.call(() => {
      if (!fxActive) return;
      const s = surfV();
      const c = profile.rippleColor || '#fbeed6';
      fxCall('ripple', s.x, s.y, {
        rx: Math.max(22, food.W * 0.2), ratio: 0.34, color: c, color2: '#fffaf0', alpha: 0.62, life: 1.35, lineWidth: 1.5, rings: 2, stagger: 0.18,
      });
      if (isJelly) {
        fxCall('sparkle', s.x, s.y - 2, { count: 4, size: 7.5, color: 'cool', spread: 18, life: 0.9, alpha: 0.85, rise: 4, drift: 7, stagger: 0.1 });
      } else if (id === 'hu') {
        fxCall('oil', s.x, s.y, { count: 1, mode: 'glint', rx: Math.max(14, food.W * 0.12), ry: Math.max(4, food.W * 0.04), angle: -0.45, life: 1.3, alpha: 0.7 });
      } else {
        fxCall('sparkle', s.x, s.y - 2, { count: 2, size: 6, color: 'warm', spread: 14, life: 0.8, alpha: 0.6, rise: 4, drift: 6, stagger: 0.1 });
      }
    }, null, 0.63);

    // portion appears on the spoon
    if (portion) ev.to(portion, { opacity: 1, duration: 0.28, ease: 'power1.out', overwrite: 'auto' }, 0.72);
    // lift the spoonful
    ev.to(spoon, { x: -2, y: -14, rotation: rot(20), duration: 0.42, ease: 'power2.out', overwrite: 'auto' }, 0.82);
    if (profile.strand && strand) {
      ev.fromTo(strand, { opacity: 0, scaleY: 0.12 }, { opacity: 0.88, scaleY: 1, duration: 0.22, ease: 'power1.out', overwrite: 'auto' }, 0.84);
      ev.to(strand, { scaleY: 0.04, opacity: 0, duration: 0.2, ease: 'power2.in', overwrite: 'auto' }, 1.08);
    }
    ev.call(() => {
      if (!fxActive) return;
      const s = surfV();
      fxCall('steam', s.x + 4, s.y - 10, {
        count: isJelly ? 2 : 4, size: isJelly ? 14 : 17, rise: isJelly ? 34 : 66, drift: 12, spread: 10,
        life: isJelly ? 2.0 : 2.6, alpha: isJelly ? 0.24 : 0.36, curl: 12, stagger: 0.14, color: isJelly ? 'cool' : 'warm',
      });
    }, null, 0.96);

    // a droplet falls back into the bowl
    ev.call(() => {
      if (!fxActive) return;
      const r = food.art.getBoundingClientRect();
      const ax = r.left + ((sx - 2) / food.W) * r.width;
      const ay = r.top + ((sy - 12) / food.H) * r.height;
      const s = surfV();
      fxCall('droplet', ax, ay, {
        toX: s.x + 2, toY: s.y + 1, duration: 0.44, gravity: 880,
        size: isJelly ? 4.6 : 4.2, color: profile.dropColor || '#d9a45d',
        trail: true, stretch: 1.25,
        splash: { count: 3, speed: 24, size: 2.0, color: profile.dropColor || '#d9a45d' },
        ripple: { rx: Math.max(18, food.W * 0.13), ratio: 0.34, color: profile.rippleColor || '#fbeed6', alpha: 0.5, rings: 1, life: 1.1 },
      });
    }, null, 1.08);

    // the taste: spoon lifts toward the viewer
    ev.to(spoon, { x: -8, y: -23, rotation: rot(28), duration: 0.42, ease: 'power2.inOut', overwrite: 'auto' }, 1.32);
    ev.to(spoon, { y: -25.5, duration: 0.26, yoyo: true, repeat: 1, ease: 'sine.inOut', overwrite: false }, 1.74);
    if (isJelly) {
      ev.to(tilt, { rotation: baseRot + 0.9, duration: 0.18, yoyo: true, repeat: 3, ease: 'sine.inOut', overwrite: 'auto' }, 1.28);
      ev.to(tilt, { rotation: baseRot, duration: 0.3, ease: 'sine.out', overwrite: 'auto' }, 1.98);
      ev.call(() => {
        if (!fxActive) return;
        const s = surfV();
        fxCall('sparkle', s.x, s.y - 16, { count: 4, size: 7, color: 'cool', spread: 16, life: 0.95, alpha: 0.9, rise: 8, drift: 8, stagger: 0.12 });
      }, null, 1.56);
    }
    ev.call(() => {
      if (!fxActive) return;
      const s = surfV();
      fxCall('steam', s.x - 2, s.y - 20, {
        count: 3, size: 15, rise: 42, drift: 10, spread: 8, life: 2.1, alpha: 0.28, stagger: 0.14, color: isJelly ? 'cool' : 'warm',
      });
    }, null, 1.56);

    // spoon exits upward
    ev.to(spoon, { x: -19, y: -43, rotation: rot(34), opacity: 0, duration: 0.5, ease: 'power2.in', overwrite: 'auto' }, 1.92);
    if (portion) ev.to(portion, { opacity: 0, duration: 0.3, ease: 'power1.in', overwrite: 'auto' }, 2.06);

    // return to slot
    const R = 2.24;
    ev.to(lift, { x: 0, y: 0, scale: 1, duration: 0.72, ease: 'power2.inOut', overwrite: 'auto' }, R);
    ev.to(halo, { opacity: 0, scale: 0.9, duration: 0.5, ease: 'power1.in', overwrite: 'auto' }, R);
    ev.to(shadow, { scale: 1, opacity: food.shadowOpacity, duration: 0.5, ease: 'power1.out', overwrite: 'auto' }, R);
    ev.to(tilt, { rotation: baseRot, duration: 0.5, ease: 'power2.inOut', overwrite: 'auto' }, R);
    ev.to(patch, { opacity: 0, duration: 0.55, ease: 'power1.inOut', overwrite: 'auto' }, 2.52);
    ev.call(() => {
      if (!fxActive) return;
      activeSet.delete(food);
      applyFocus();
      try { gsap.to(lift, { y: 2.2, duration: 0.11, yoyo: true, repeat: 1, ease: 'sine.inOut', overwrite: false }); } catch (_e) { /* ignore */ }
    }, null, R + 0.78);

    for (const [cue, dt] of SCOOP_AUDIO[id] || []) {
      ev.call(() => aCue(id, cue), null, dt);
    }

    tl.add(ev, t0);
    return ev;
  }

  /* ======================================================================
     Shared flourish (steam + aroma drift before the return)
     ====================================================================== */

  function scheduleFlourish(tl, at, rng) {
    tl.call(() => {
      if (!fxActive) return;
      for (const food of foods) {
        if (!food.warm || !food.art) continue;
        const ar = food.art.getBoundingClientRect();
        if (!ar.width) continue;
        const pts = steamPoints(food.dish);
        for (let k = 0; k < pts.length; k++) {
          if (k > 0 && rng() > 0.55) continue;
          fxCall('steam', ar.left + pts[k].x * ar.width, ar.top + pts[k].y * ar.height, {
            count: 3, size: 15, rise: 56 + rng() * 20, drift: 12, spread: 10, life: 2.6, alpha: 0.26,
            curl: 12, stagger: 0.16, delay: rng() * 0.5 + k * 0.24, color: 'warm',
          });
        }
      }
      const c = ringInitial ? ringInitial.center : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      fxCall('aroma', c.x, c.y + 10, {
        count: 8, colors: ['#b33a1c', '#c58a46', '#7a4423', '#b6772d'], size: 2.2,
        spread: Math.min(240, window.innerWidth * 0.2), rise: 42, drift: 26, curl: 14, life: 4.2, alpha: 0.34, stagger: 0.24,
      });
      fxCall('aroma', c.x - window.innerWidth * 0.12, c.y - 20, {
        count: 5, colors: ['#e2b877', '#c58a46'], size: 2.0, spread: 90, rise: 36, drift: 18, curl: 10, life: 3.8, alpha: 0.28, stagger: 0.28,
      });
    }, null, at);
  }

  /* ======================================================================
     Float / ring helpers
     ====================================================================== */

  function popRingDot(i) {
    const dot = dom.ringDots && dom.ringDots[i];
    if (!dot) return;
    try {
      gsap.killTweensOf(dot);
      gsap.fromTo(dot, { attr: { r: 0 }, opacity: 0.95 }, { attr: { r: 2.6 }, opacity: 0.88, duration: 0.5, ease: 'back.out(2.4)' });
    } catch (_e) { /* ignore */ }
  }

  function popAllDots(baseDelay) {
    if (!dom.ringDots) return;
    dom.ringDots.forEach((dot, i) => {
      try {
        gsap.killTweensOf(dot);
        gsap.fromTo(dot, { attr: { r: 0 }, opacity: 0.95 }, { attr: { r: 2.6 }, opacity: 0.88, duration: 0.5, ease: 'back.out(2.4)', delay: baseDelay + i * 0.035 });
      } catch (_e) { /* ignore */ }
    });
  }

  function floatFood(food, delaySec = 0) {
    if (!food || !food.lift || reduced) return;
    try {
      const amp = food.floatAmp;
      const dur = food.floatDur;
      const t1 = gsap.fromTo(food.lift, { y: -amp / 2 }, { y: amp / 2, duration: dur, ease: 'sine.inOut', repeat: -1, yoyo: true, delay: delaySec });
      const t2 = gsap.fromTo(food.tilt, { rotation: -0.5 }, { rotation: 0.5, duration: dur * 1.28, ease: 'sine.inOut', repeat: -1, yoyo: true, delay: delaySec + 0.35 });
      floats.push(t1, t2);
    } catch (_e) { /* ignore */ }
  }

  function startAllFloats(baseDelay = 0.35) {
    if (reduced) return;
    foods.forEach((f, i) => floatFood(f, baseDelay + f.floatDelay * 0.5 + i * 0.03));
  }

  function killAnimations() {
    if (master) {
      try { master.kill(); } catch (_e) { /* ignore */ }
      master = null;
    }
    if (auxTl) {
      try { auxTl.kill(); } catch (_e) { /* ignore */ }
      auxTl = null;
    }
    for (const t of floats) {
      try { t.kill(); } catch (_e) { /* ignore */ }
    }
    floats = [];
    if (dom.stage) {
      try {
        for (const n of dom.stage.querySelectorAll('*')) gsap.killTweensOf(n);
        gsap.killTweensOf(dom.stage);
      } catch (_e) { /* ignore */ }
    }
  }

  function clearFoodTransient(f) {
    if (!f) return;
    try {
      resetBiteVisual(f);
      if (f.intactClone && f.intactClone.parentNode) f.intactClone.remove();
      f.intactClone = null;
      if (f.scoop) {
        const { spoon, patch, strand, side } = f.scoop;
        gsap.killTweensOf(spoon);
        gsap.killTweensOf(patch);
        gsap.killTweensOf(strand);
        gsap.set(spoon, { opacity: 0, x: side * 34, y: -18, rotation: -side * 20, scaleX: side === -1 ? -1 : 1 });
        gsap.set(patch, { opacity: 0 });
        gsap.set(strand, { opacity: 0, scaleY: 0.15 });
      }
      if (f.el) gsap.set(f.el, { opacity: 1, zIndex: 20 });
      if (f.halo) gsap.set(f.halo, { opacity: 0, scale: 0.85 });
      if (f.shadow) gsap.set(f.shadow, { scale: 1, opacity: f.shadowOpacity });
      if (f.lift) gsap.set(f.lift, { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1 });
      if (f.tilt) gsap.set(f.tilt, { rotation: 0, opacity: 1 });
    } catch (_e) { /* ignore */ }
  }

  /* ======================================================================
     Return & ending timeline
     ====================================================================== */

  function scheduleReturn(tl, info, rng) {
    const { tReturn: tr, tCopy: tc, tActions: ta } = info;
    returnRing = readRing(dishes, getRingPosition);
    returnTargets = computeRingTargets(returnRing, foods);

    // restore-intact crossfade clones for bitten dishes
    foods.forEach((food) => {
      if (!food.chosenBite || !food.art) return;
      const clone = document.createElement('img');
      clone.className = 'lyf-img lyf-intact';
      clone.alt = '';
      clone.draggable = false;
      clone.decoding = 'async';
      clone.src = food.src;
      clone.style.opacity = '0';
      food.art.appendChild(clone);
      food.intactClone = clone;
    });

    // ring geometry & chrome settle at the start of the return
    tl.call(() => {
      if (!fxActive) return;
      renderRing(returnRing, { dotsVisible: false });
      positionChrome(returnRing, returnTargets);
      clearFocusImmediate();
    }, null, tr);

    foods.forEach((food, i) => {
      const tg = returnTargets[i];
      const t = tr + 0.08 + i * 0.062;
      const fromX = food.baseX;
      const fromY = food.baseY;
      const dx = tg.topLeftX - fromX;
      const dy = tg.topLeftY - fromY;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const bend = (i % 2 === 0 ? 1 : -1) * (22 + Math.min(46, len * 0.07)) * (0.7 + rng() * 0.6);
      const midX = (fromX + tg.topLeftX) / 2 + nx * bend;
      const midY = (fromY + tg.topLeftY) / 2 + ny * bend - 10;
      const dur = 2.28 + rng() * 0.2;
      const half = dur / 2;
      const landT = t + dur;
      food.ring = tg;

      tl.to(food.el, {
        keyframes: [
          { x: fromX, y: fromY, duration: 0 },
          { x: midX, y: midY, duration: half, ease: 'power2.in' },
          { x: tg.topLeftX, y: tg.topLeftY, duration: half, ease: 'power2.out' },
        ],
        overwrite: 'auto',
      }, t);
      tl.to(food.el, { scale: tg.scale, duration: dur, ease: 'power2.inOut', overwrite: 'auto' }, t);
      tl.to(food.tilt, { rotation: 0, duration: dur * 0.92, ease: 'power2.inOut', overwrite: 'auto' }, t);
      tl.to(food.lift, { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, duration: dur * 0.8, ease: 'power2.inOut', overwrite: 'auto' }, t);

      // bite marks fade back to the intact dish mid-flight
      if (food.intactClone) {
        const clone = food.intactClone;
        const fadeAt = t + dur * 0.26;
        tl.to(clone, { opacity: 1, duration: 0.42, ease: 'sine.inOut', overwrite: 'auto' }, fadeAt);
        tl.call(() => {
          resetBiteVisual(food);
          if (clone.parentNode) clone.remove();
          if (food.intactClone === clone) food.intactClone = null;
        }, null, fadeAt + 0.44);
      }

      // landing: tiny settle, dot pop, dust, then float
      tl.to(food.lift, { y: -food.floatAmp / 2, duration: 0.36, ease: 'power2.out', overwrite: 'auto' }, landT + 0.04);
      tl.to(food.lift, { scale: 0.985, duration: 0.11, ease: 'power2.out', overwrite: 'auto' }, landT);
      tl.to(food.lift, { scale: 1, duration: 0.3, ease: 'power2.out', overwrite: 'auto' }, landT + 0.11);
      tl.call(() => {
        if (!fxActive) return;
        popRingDot(i);
        fxCall('burst', tg.x, tg.y + tg.targetH * 0.34, { count: 3, radius: 24, size: 11, spread: 6, life: 0.8, color: 'paper', alpha: 0.22, rise: 4 });
      }, null, landT);
      tl.call(() => {
        if (fxActive) floatFood(food, 0);
      }, null, landT + 0.5);
    });

    // ring, glow, copy, actions
    tl.to(dom.ringSvg, { opacity: 0.74, duration: 1.7, ease: 'power2.out', overwrite: 'auto' }, tr + 0.1);
    tl.to(dom.glow, { opacity: 1, duration: 1.9, ease: 'power2.out', overwrite: 'auto' }, tr + 0.15);
    tl.to(dom.veil, { opacity: 1, duration: 1.5, ease: 'power2.out', overwrite: 'auto' }, tc - 0.25);
    tl.call(() => aGlobal('swell'), null, tc - 0.45);
    tl.call(() => {
      if (fxActive && copyGeom) fitCopy(copyGeom);
    }, null, tc - 0.05);
    tl.to(dom.seal, { opacity: 1, scale: 1, rotation: -3, duration: 0.72, ease: 'back.out(2.1)', overwrite: 'auto' }, tc + 0.12);
    tl.to(dom.title, { opacity: 1, y: 0, duration: 1.3, ease: 'power3.out', overwrite: 'auto' }, tc + 0.22);
    tl.to(dom.rule, { opacity: 1, scaleX: 1, duration: 0.95, ease: 'power3.out', overwrite: 'auto' }, tc + 0.68);
    tl.to(dom.sub, { opacity: 1, y: 0, duration: 1.1, ease: 'power3.out', overwrite: 'auto' }, tc + 0.78);
    tl.call(() => aGlobal('chime'), null, tc + 0.58);
    tl.to(dom.skipBtn, { opacity: 0, duration: 0.45, ease: 'power1.out', overwrite: 'auto' }, tc - 0.05);
    tl.call(() => {
      dom.skipBtn.classList.add('is-off');
    }, null, tc + 0.42);
    tl.call(() => {
      dom.actions.classList.add('is-on');
    }, null, ta - 0.05);
    tl.to(dom.actions, { opacity: 1, y: 0, duration: 0.95, ease: 'power2.out', overwrite: 'auto' }, ta);

    return { tReturn: tr, tCopy: tc, tActions: ta };
  }

  /* ======================================================================
     Build the master timeline
     ====================================================================== */

  function scheduleSoundMontage(tl, info) {
    // A soft prelude from the kitchen, then interleaved accents after every
    // tasting event: crunch / pop / squish / chew / slurp in a loose rhythm.
    const tPre = Math.max(1.7, info.start0 - 0.86);
    tl.call(() => aCue('mantou', 'stirfry'), null, tPre);
    tl.call(() => aCue('hu', 'bubble'), null, tPre + 0.34);
    tl.call(() => aCue('youdunzi', 'sizzle'), null, tPre + 0.66);
    for (const e of info.events) {
      const id = e.item.food.id;
      const cues = MONTAGE_AFTER[id] || [];
      cues.forEach(([ev, dt], i) => {
        const at = e.start + 1.18 + dt + i * 0.28;
        if (at < info.tReturn - 0.25) tl.call(() => aCue(id, ev), null, at);
      });
    }
    // final little run before the return
    const tail = [
      ['rouyuan', 'chew', 0.3],
      ['kaobing', 'crackle', 0.16],
      ['hu', 'slurp', 0.2],
      ['shuijinggao', 'wobble', 0.15],
      ['conghuarou', 'crumb', 0.15],
      ['mantou', 'pillow', 0.2],
    ];
    tail.forEach(([id, ev, dt], i) => {
      const at = info.tReturn - 2.0 + i * 0.33 + dt;
      if (at < info.tReturn - 0.2) tl.call(() => aCue(id, ev), null, at);
    });
  }

  function buildTimeline() {
    const rng = planRng;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const plan = selectPlan(rng);
    for (const it of plan) {
      const f = it.food;
      f.chosen = true;
      if (f.mode === 'bite') {
        f.chosenBite = true;
        f.bitePlan = makeBitePlan(f, rng);
      } else {
        f.chosenScoop = true;
      }
    }

    const start0 = Math.max(3.4, lastEntranceLand + 0.65);
    const events = [];
    let t = start0;
    for (let i = 0; i < plan.length; i++) {
      if (i > 0) t += 1.42 + rng() * 0.5;
      const dur = plan[i].food.mode === 'scoop' ? SCOOP_DUR : BITE_DUR;
      events.push({ item: plan[i], start: t, dur });
    }
    const lastEnd = Math.max(...events.map((e) => e.start + e.dur));
    const tr = lastEnd + 1.65;
    const tc = tr + 2.8;
    const ta = tc + 2.05;
    tReturn = tr;
    tCopy = tc;
    tActions = ta;
    const info = { start0, events, tReturn: tr, tCopy: tc, tActions: ta, plan };

    const tl = gsap.timeline({
      paused: true,
      onComplete: () => {
        if (state === 'running') {
          state = 'ended';
          if (pendingRelayout) {
            pendingRelayout = false;
            relayoutEnd();
          }
        }
      },
    });

    // mount: paper grain, vignette, faint ink ring
    tl.to(dom.grain, { opacity: 0.16, duration: 1.3, ease: 'power1.out', overwrite: 'auto' }, 0.05);
    tl.to(dom.vignette, { opacity: 1, duration: 1.7, ease: 'power1.out', overwrite: 'auto' }, 0.05);
    tl.to(dom.ringSvg, { opacity: 0.15, duration: 1.9, ease: 'power1.out', overwrite: 'auto' }, 0.12);
    tl.call(() => aGlobal('paper'), null, 0.12);

    // appear
    for (const food of foods) addEntrance(tl, food, food.enterAt);

    // tasting
    for (const e of events) {
      if (e.item.food.mode === 'scoop') scheduleScoop(tl, e.item.food, e.start);
      else scheduleBite(tl, e.item.food, e.start);
    }

    // shared steam + aroma drift + rhythmic food-sound montage before the return
    scheduleFlourish(tl, tr - 1.3, rng);
    scheduleSoundMontage(tl, info);
    // return, copy, actions
    scheduleReturn(tl, info, rng);

    if (typeof window !== 'undefined') {
      try { window.__lyfTimeline = info; } catch (_e) { /* ignore */ }
    }
    return tl;
  }

  /* ======================================================================
     Ending (skip / relayout)
     ====================================================================== */

  function enableActions() {
    if (dom.actions) dom.actions.classList.add('is-on');
  }

  function hideSkip() {
    if (dom.skipBtn) dom.skipBtn.classList.add('is-off');
  }

  function applyEnding(animate) {
    killAnimations();
    fxClear();
    const ring = readRing(dishes, getRingPosition);
    const targets = computeRingTargets(ring, foods);
    returnRing = ring;
    returnTargets = targets;

    foods.forEach((f) => clearFoodTransient(f));
    renderRing(ring, { dotsVisible: true });
    positionChrome(ring, targets);
    foods.forEach((f, i) => {
      const tg = targets[i];
      gsap.set(f.el, { x: tg.topLeftX, y: tg.topLeftY, scale: tg.scale, opacity: 1, zIndex: 20 });
      gsap.set(f.tilt, { rotation: 0, opacity: 1 });
      gsap.set(f.lift, { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1 });
    });

    gsap.set(dom.vignette, { opacity: 1 });
    gsap.set(dom.grain, { opacity: 0.16 });
    gsap.set(dom.ringSvg, { opacity: 0.74 });
    gsap.set(dom.glow, { opacity: 1 });
    gsap.set(dom.veil, { opacity: 1 });
    gsap.set(dom.seal, { opacity: 1, scale: 1, rotation: -3 });
    gsap.set(dom.title, { opacity: 1, y: 0 });
    gsap.set(dom.rule, { opacity: 1, scaleX: 1 });
    gsap.set(dom.sub, { opacity: 1, y: 0 });
    gsap.set(dom.actions, { opacity: 1, y: 0 });
    gsap.set(dom.copy, { opacity: 1, y: 0 });
    enableActions();
    hideSkip();

    state = 'ended';
    startAllFloats(animate ? 0.55 : 0.15);

    if (animate) {
      gsap.set(dom.ringSvg, { opacity: 0.28 });
      gsap.set(dom.glow, { opacity: 0.35 });
      gsap.set(dom.veil, { opacity: 0.2 });
      gsap.set(dom.copy, { opacity: 0, y: 10 });
      gsap.set(dom.actions, { opacity: 0, y: 8 });
      const tl = gsap.timeline();
      tl.to(dom.ringSvg, { opacity: 0.74, duration: 0.95, ease: 'power2.out' }, 0.05)
        .to(dom.glow, { opacity: 1, duration: 1.15, ease: 'power2.out' }, 0.05)
        .to(dom.veil, { opacity: 1, duration: 1.0, ease: 'power2.out' }, 0.08)
        .to(dom.copy, { opacity: 1, y: 0, duration: 1.15, ease: 'power3.out' }, 0.14)
        .to(dom.actions, { opacity: 1, y: 0, duration: 0.9, ease: 'power2.out' }, 0.78);
      tl.call(() => aGlobal('swell'), null, 0.08);
      tl.call(() => aGlobal('chime'), null, 0.7);
      auxTl = tl;
      popAllDots(0.18);
    }
  }

  function skipToEnd() {
    if (state !== 'running') return;
    aUi('tick');
    killAnimations();
    fxClear();
    applyEnding(true);
    if (dom.skipBtn) dom.skipBtn.classList.add('is-off');
  }

  function relayoutEnd() {
    if (!dom.stage || state !== 'ended') return;
    const ring = readRing(dishes, getRingPosition);
    const targets = computeRingTargets(ring, foods);
    returnRing = ring;
    returnTargets = targets;
    for (const t of floats) {
      try { t.kill(); } catch (_e) { /* ignore */ }
    }
    floats = [];
    renderRing(ring, { dotsVisible: true });
    positionChrome(ring, targets);
    foods.forEach((f, i) => {
      const tg = targets[i];
      if (!f.el) return;
      try {
        gsap.killTweensOf(f.lift);
        gsap.killTweensOf(f.tilt);
        gsap.killTweensOf(f.el);
        gsap.to(f.el, { x: tg.topLeftX, y: tg.topLeftY, scale: tg.scale, duration: 0.55, ease: 'power2.inOut', overwrite: 'auto' });
        gsap.to(f.tilt, { rotation: 0, duration: 0.5, ease: 'power2.inOut', overwrite: 'auto' });
        gsap.to(f.lift, { x: 0, y: 0, scale: 1, duration: 0.5, ease: 'power2.inOut', overwrite: 'auto' });
      } catch (_e) { /* ignore */ }
    });
    popAllDots(0.1);
    const t = gsap.delayedCall(0.62, () => {
      if (state === 'ended' && fxActive) startAllFloats(0.1);
    });
    floats.push(t);
  }

  /* ======================================================================
     Events / handlers
     ====================================================================== */

  function onStageClick(e) {
    const target = e.target;
    const btn = target && target.closest ? target.closest('[data-lyf]') : null;
    if (!btn || !dom.stage || !dom.stage.contains(btn)) return;
    const act = btn.getAttribute('data-lyf');
    if (act === 'skip') {
      e.preventDefault();
      skipToEnd();
    } else if (act === 'replay') {
      e.preventDefault();
      handleReplay();
    } else if (act === 'exit') {
      e.preventDefault();
      handleExit();
    }
  }

  function onResize() {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = null;
      if (state === 'ended') relayoutEnd();
      else if (state === 'running') pendingRelayout = true;
    }, 180);
  }

  function bindEvents() {
    if (!dom.stage) return;
    dom.stage.addEventListener('click', onStageClick);
    if (!boundResize) {
      window.addEventListener('resize', onResize, { passive: true });
      boundResize = true;
    }
  }

  function handleReplay() {
    if (busy) return;
    aUi('select');
    const cb = onReplay;
    replay();
    busy = true;
    try { cb && cb(); } catch (_e) { /* ignore */ }
    delay(() => { busy = false; }, 460);
  }

  function handleExit() {
    if (busy) return;
    busy = true;
    aUi('back');
    const cb = onExit;
    stop();
    busy = false;
    try { cb && cb(); } catch (_e) { /* ignore */ }
  }

  /* ======================================================================
     Lifecycle
     ====================================================================== */

  function teardown() {
    runToken++;
    if (resizeTimer) {
      clearTimeout(resizeTimer);
      resizeTimer = null;
    }
    for (const id of timers) clearTimeout(id);
    timers.clear();
    killAnimations();
    activeSet.clear();
    fxActive = false;
    try { fxClear(); } catch (_e) { /* ignore */ }
    if (dom.stage && dom.stage.parentNode) {
      try { dom.stage.parentNode.removeChild(dom.stage); } catch (_e) { /* ignore */ }
    }
    if (boundResize) {
      window.removeEventListener('resize', onResize);
      boundResize = false;
    }
    dom = {};
    foods = [];
    layout = null;
    planRng = null;
    ringInitial = null;
    returnRing = null;
    returnTargets = null;
    copyGeom = null;
    lastEntranceLand = 0;
    pendingRelayout = false;
    busy = false;
    removeStyles();
    restoreLayer();
    state = 'stopped';
  }

  function stop() {
    const wasActive = state === 'loading' || state === 'running' || state === 'ended';
    const hadAudio = audioEntered;
    teardown();
    if (wasActive || hadAudio) {
      audioEntered = false;
      aLeaveFinale();
      aEnterHome();
    }
  }

  function replay() {
    teardown();
    pendingRelayout = false;
    busy = false;
    start();
  }

  async function runStart(run) {
    injectStyles();
    if (!mountLayer()) throw new Error('finale layer unavailable');
    dom = buildStageDom();
    const infos = await loadAll();
    if (run !== runToken || state !== 'loading') return;
    buildFoods(infos);
    if (run !== runToken || state !== 'loading') return;
    bindEvents();
    aEnterFinale();
    if (run !== runToken || state !== 'loading') return;
    state = 'running';
    fxActive = true;
    try {
      if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
        document.fonts.ready.then(() => {
          if (run === runToken && (state === 'running' || state === 'ended') && copyGeom) fitCopy(copyGeom);
        }).catch(() => {});
      }
    } catch (_e) { /* ignore */ }
    master = buildTimeline();
    try { window.__lyfMaster = master; window.__lyfFoods = foods; } catch (_e) { /* QA hook */ }
    master.play(0);
  }

  function start() {
    if (state === 'loading' || state === 'running' || state === 'ended') return;
    state = 'loading';
    const run = ++runToken;
    runStart(run).catch((err) => {
      try { console.warn('[finale] start failed', err); } catch (_e) { /* ignore */ }
      if (run === runToken) teardown();
    });
  }

  return { start, stop, replay };
}

export default createFinale;
