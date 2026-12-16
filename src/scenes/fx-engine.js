/**
 * 龙游十一味 · FXEngine
 * ---------------------------------------------------------------------------
 * Full-viewport, transparent, pointer-events:none canvas particle engine for
 * watercolor-like food effects: steam, liquid ripples, droplets, crumbs,
 * glints, simmer bubbles, aroma motes, oil sheen and soft dust puffs.
 *
 * Design contract (CONTRACT.md §3):
 *   const fx = new FXEngine(canvas);          // canvas is fixed full-viewport
 *   fx.resize(); fx.clear(); fx.destroy();
 *   fx.steam(x, y, opts);   fx.ripple(x, y, opts);  fx.droplet(x, y, opts);
 *   fx.crumbs(x, y, opts);  fx.sparkle(x, y, opts); fx.bubble(x, y, opts);
 *   fx.aroma(x, y, opts);   fx.oil(x, y, opts);     fx.burst(x, y, opts);
 *
 * Coordinates are CSS pixels relative to the viewport (which is the canvas
 * when it is fixed at 0,0; if the canvas has an offset, client coordinates
 * are translated internally). The canvas is DPR-aware (capped at 2x).
 *
 * The rAF loop starts only when a particle is emitted and stops by itself
 * once the last particle has died. Live particles are hard-capped
 * (MAX_PARTICLES = 500); emissions beyond the cap are dropped quietly, never
 * throwing. All effects are warm/earthy and soft — no neon, no blue tech.
 *
 * Every emitter accepts: count, delay (s), stagger (s), alpha (0..1),
 * blend ('source-over' | 'screen' | 'lighter'). Unknown options are ignored
 * so callers can pass partial objects safely.
 *
 * Typical opts (see per-method JSDoc for details):
 *   steam(x, y, { count, size, rise, drift, spread, life, alpha, curl,
 *                 curlFreq, color, stagger, delay })
 *   ripple(x, y, { rx, ratio, color, color2, alpha, life, lineWidth,
 *                  rings, stagger, delay })
 *   droplet(x, y, { toX, toY, floorY, duration, gravity, vx, size, color,
 *                   trail, stretch, splash, ripple, onLand, delay })
 *   crumbs(x, y, { count, colors, size, spread, power, lift, vx, vy,
 *                  gravity, floorY, bounce, life, spin, stagger, delay, alpha })
 *   sparkle(x, y, { count, size, color, spread, life, alpha, rise, drift,
 *                   stagger, delay })
 *   bubble(x, y, { count, size, color, ratio, life, spread, rise, alpha,
 *                  stagger, delay, onPop })
 *   aroma(x, y, { count, colors, size, spread, rise, drift, curl, curlFreq,
 *                 life, alpha, stagger, delay })
 *   oil(x, y, { count, mode, rx, ry, angle, color, color2, life, alpha,
 *               drift, rise, spread, stagger, delay })
 *   burst(x, y, { count, radius, size, spread, life, color, alpha, rise,
 *                 stagger, delay })
 *
 * prefers-reduced-motion: particle counts are reduced (~60%), motion itself
 * is kept gentle. Nothing breaks if matchMedia is unavailable.
 */

const TAU = Math.PI * 2;
const MAX_PARTICLES = 500;
const DPR_CAP = 2;
const POOL_CAP = 620;

const BLEND_MODES = ['source-over', 'screen', 'lighter'];
const BLEND_INDEX = { 'source-over': 0, screen: 1, lighter: 2 };

/** Warm, earthy palette shared by all effects. Keys may be passed as `color`. */
const PALETTE = {
  warm: '#fff7ea',
  cool: '#eef3ec',
  paper: '#eadcc4',
  ink: '#4a3728',
  cream: '#f8efdf',
  white: '#fffdf7',
  amber: '#d18a3f',
  chili: '#c0471f',
  oil: '#e6b35c',
  gold: '#dca94e',
  clear: '#e9efe6',
  dark: '#6e3a1e',
  green: '#6f8a3f',
  red: '#b23a1e',
  mint: '#8fae9b',
  sesame: '#e8d3a4',
  crust: '#c98b48',
  braise: '#8a4a26',
  leaf: '#7d9a7f',
};

const STAR_TONES = {
  warm: ['#fffdf6', '#ffe6b0'],
  cool: ['#ffffff', '#d9ece2'],
  gold: ['#fff8e4', '#f3ca80'],
  paper: ['#fffaf0', '#e9d7bd'],
};

const BEAD_DEFAULT = '#d18a3f';

/* ------------------------------------------------------------------ utils */

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function num(v, d) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function rand(a, b) {
  return a + Math.random() * (b - a);
}

function pick(arr) {
  return arr[(Math.random() * arr.length) | 0];
}

function blink() {
  return Math.random() < 0.5 ? 0 : 1;
}

function seeded(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function resolveColor(input, fallback) {
  if (typeof input === 'string') {
    const s = input.trim().toLowerCase();
    if (PALETTE[s]) return PALETTE[s];
    if (/^#[0-9a-f]{3}$/.test(s)) return '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
    if (/^#[0-9a-f]{6}$/.test(s)) return s;
  }
  if (fallback && PALETTE[fallback]) return PALETTE[fallback];
  return fallback || PALETTE.warm;
}

function blendIndex(blend) {
  if (typeof blend === 'string') {
    const i = BLEND_INDEX[blend];
    if (i !== undefined) return i;
  }
  return 0;
}

function hexToRgb(hex) {
  let h = String(hex || '').replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  if (!Number.isFinite(n)) return [255, 247, 234];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbStr(hex) {
  const [r, g, b] = hexToRgb(hex);
  return r + ',' + g + ',' + b;
}

function rgba(hex, a) {
  return 'rgba(' + rgbStr(hex) + ',' + clamp(a, 0, 1) + ')';
}

function mixHex(a, b, t) {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  const m = (i) => Math.round(A[i] + (B[i] - A[i]) * t);
  const to2 = (v) => (v < 16 ? '0' : '') + v.toString(16);
  return '#' + to2(m(0)) + to2(m(1)) + to2(m(2));
}

/* Pre-computed irregular crumb silhouettes (unit radius). */
const CRUMB_SHAPES = (() => {
  const out = [];
  for (let k = 0; k < 8; k++) {
    const rnd = seeded(7919 + k * 131);
    const n = 5 + (k % 3);
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + (rnd() - 0.5) * 0.7;
      const r = 0.72 + rnd() * 0.44;
      pts.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    out.push(pts);
  }
  return out;
})();

/* Base particle shape. `_alloc()` copies every field, so no shape churn. */
const BASE_PARTICLE = {
  type: '',
  age: 0,
  life: 1,
  delay: 0,
  x: 0,
  y: 0,
  x0: 0,
  y0: 0,
  vx: 0,
  vy: 0,
  gravity: 0,
  toX: 0,
  toY: 0,
  landTime: 0,
  landed: false,
  size: 10,
  size1: 10,
  alpha: 1,
  color: '#fff7ea',
  color2: '#fffaf0',
  tex: null,
  tex2: null,
  rot: 0,
  rot0: 0,
  vrot: 0,
  phase: 0,
  drift: 0,
  curl: 0,
  curlFreq: 0.7,
  rise: 0,
  amp: 0,
  ratio: 0.42,
  lineWidth: 1.4,
  trail: 0,
  stretch: 1,
  splash: 0,
  splashSpeed: 0,
  splashSize: 0,
  splashColor: '',
  splashTex: null,
  rippleCfg: null,
  bounce: 0.42,
  floorY: 0,
  hasFloor: false,
  bounces: 0,
  resting: false,
  shape: 0,
  mode: 0,
  popped: false,
  onLand: null,
  onPop: null,
  blend: 0,
};

/* ------------------------------------------------------------------ class */

export class FXEngine {
  /**
   * @param {HTMLCanvasElement} [canvas] fixed full-viewport canvas. If omitted
   *   (or not an element), the engine creates and appends its own canvas.
   */
  constructor(canvas) {
    const hasCanvas = canvas && canvas.nodeType === 1 && typeof canvas.getContext === 'function';
    this._ownsCanvas = !hasCanvas;
    this.canvas = hasCanvas ? canvas : document.createElement('canvas');
    this.ctx = null;
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this._offX = 0;
    this._offY = 0;
    this._particles = [];
    this._spawnQueue = [];
    this._pool = [];
    this._texCache = new Map();
    this._raf = 0;
    this._running = false;
    this._last = 0;
    this._updating = false;
    this._destroyed = false;
    this.reduced = false;
    this._mq = null;
    this._ro = null;

    this._tick = this._tick.bind(this);
    this._onResize = () => this.resize();
    this._onMq = (e) => {
      this.reduced = !!(e && e.matches);
    };

    this._setupCanvas();
    try {
      this.ctx = this.canvas.getContext('2d', { alpha: true });
    } catch (err) {
      this.ctx = null;
    }
    this._bind();
    this.resize();
  }

  /* --------------------------------------------------------------- public */

  /** Number of live particles (includes delayed ones about to appear). */
  get count() {
    return this._particles.length;
  }

  /** True while the rAF loop is active. */
  get running() {
    return this._running;
  }

  get destroyed() {
    return this._destroyed;
  }

  /**
   * Recompute canvas backing store from its CSS box + DPR. Safe to call at
   * any time; existing particles are rescaled to the new viewport.
   */
  resize() {
    if (this._destroyed || !this.ctx) return;
    const c = this.canvas;
    let rect;
    try {
      rect = c.getBoundingClientRect();
    } catch (err) {
      rect = { left: 0, top: 0, width: 0, height: 0 };
    }
    const fallbackW = typeof window !== 'undefined' ? window.innerWidth || 1 : 1;
    const fallbackH = typeof window !== 'undefined' ? window.innerHeight || 1 : 1;
    const cssW = Math.max(1, Math.round(rect.width || c.clientWidth || fallbackW));
    const cssH = Math.max(1, Math.round(rect.height || c.clientHeight || fallbackH));
    const dpr = clamp((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 1, DPR_CAP);
    const offX = rect.left || 0;
    const offY = rect.top || 0;
    const bw = Math.max(1, Math.round(cssW * dpr));
    const bh = Math.max(1, Math.round(cssH * dpr));

    if (this.w === cssW && this.h === cssH && this.dpr === dpr && this._offX === offX && this._offY === offY && c.width === bw && c.height === bh) {
      return;
    }

    const oldW = this.w;
    const oldH = this.h;
    this.w = cssW;
    this.h = cssH;
    this.dpr = dpr;
    this._offX = offX;
    this._offY = offY;
    if (c.width !== bw) c.width = bw;
    if (c.height !== bh) c.height = bh;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (oldW > 0 && oldH > 0 && (oldW !== cssW || oldH !== cssH)) {
      this._rescale(cssW / oldW, cssH / oldH);
    }
    this._clearCanvas();
  }

  /** Kill every particle and stop the loop. Safe when already empty. */
  clear() {
    const ps = this._particles;
    for (let i = 0; i < ps.length; i++) this._release(ps[i]);
    ps.length = 0;
    const q = this._spawnQueue;
    for (let i = 0; i < q.length; i++) this._release(q[i]);
    q.length = 0;
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = 0;
    }
    this._running = false;
    this._clearCanvas();
  }

  /** Remove listeners/observers and release the canvas. Terminal. */
  destroy() {
    if (this._destroyed) return;
    this.clear();
    this._destroyed = true;
    this._unbind();
    if (this._mq) {
      try {
        if (this._mq.removeEventListener) this._mq.removeEventListener('change', this._onMq);
        else if (this._mq.removeListener) this._mq.removeListener(this._onMq);
      } catch (err) {
        /* ignore */
      }
      this._mq = null;
    }
    this._texCache.clear();
    this._pool.length = 0;
    this.ctx = null;
    if (this._ownsCanvas && this.canvas && this.canvas.parentNode) {
      this.canvas.parentNode.removeChild(this.canvas);
    }
  }

  /* ------------------------------------------------------------ emitters */

  /**
   * Rising, curling, hand-painted steam. One call emits one soft wisp.
   * @param {number} x viewport CSS px
   * @param {number} y viewport CSS px (usually near the top of the food)
   * @param {object} [opts] { count=6, size=17, rise=100, drift=18, spread=14,
   *   life=3.0, alpha=0.55, curl=22, curlFreq=0.55, color='warm', stagger=0.17,
   *   delay=0, blend }
   */
  steam(x, y, opts) {
    if (!this._ready()) return 0;
    const o = opts || {};
    const ox = this._lx(num(x, 0));
    const oy = this._ly(num(y, 0));
    const count = this._count(o.count, 6, 1, 10);
    const size = Math.max(2, num(o.size, 17));
    const rise = num(o.rise, 100);
    const drift = num(o.drift, 18);
    const spread = num(o.spread, 14);
    const life = Math.max(0.4, num(o.life, 3.0));
    const alpha = clamp(num(o.alpha, 0.55), 0, 1);
    const curl = num(o.curl, 22);
    const curlFreq = Math.max(0.05, num(o.curlFreq, 0.55));
    const stagger = Math.max(0, num(o.stagger, 0.17));
    const delay = Math.max(0, num(o.delay, 0));
    const hex = resolveColor(o.color, 'warm');
    const blend = blendIndex(o.blend);
    let n = 0;
    for (let i = 0; i < count; i++) {
      const p = this._alloc('steam');
      if (!p) break;
      p.x0 = ox + rand(-spread, spread) * 0.6;
      p.y0 = oy + rand(-spread * 0.35, spread * 0.35);
      p.rise = rise * rand(0.72, 1.3);
      p.drift = drift * rand(-0.85, 1.15);
      p.curl = curl * rand(0.55, 1.45);
      p.curlFreq = curlFreq * rand(0.75, 1.4);
      p.phase = rand(0, TAU);
      p.rot = rand(-0.85, 0.85);
      p.vrot = rand(-0.55, 0.55);
      p.size = size * rand(0.7, 1.32);
      p.life = life * rand(0.78, 1.22);
      p.alpha = clamp(alpha * rand(0.72, 1.08), 0, 1);
      p.delay = delay + i * stagger + rand(0, stagger * 0.45);
      p.tex = this._puffTex(hex, blink());
      p.blend = blend;
      this._commit(p);
      n++;
    }
    return n;
  }

  /**
   * Elliptical liquid ripple ring(s) on a soup/tea surface.
   * @param {object} [opts] { rx=48, ratio=0.36, color='#fff4dc',
   *   color2='#fffdf4', alpha=0.72, life=1.35, lineWidth=1.8, rings=1,
   *   stagger=0.16, delay=0, blend }
   */
  ripple(x, y, opts) {
    if (!this._ready()) return 0;
    return this._emitRippleLocal(this._lx(num(x, 0)), this._ly(num(y, 0)), opts);
  }

  /**
   * Falling liquid bead with gravity, optional target, stretch, thin trail
   * and landing splash/ripple. Fires opts.onLand(x, y) at impact.
   * @param {object} [opts] { toX, toY, floorY, duration, gravity=1250, vx,
   *   size=6, color='amber', trail=true, stretch=1,
   *   splash=true|false|{count,speed,size,color},
   *   ripple=false|true|{rx,ratio,color,alpha,rings,life},
   *   onLand(x,y), delay=0, alpha=1, blend }
   */
  droplet(x, y, opts) {
    if (!this._ready()) return 0;
    const o = opts || {};
    const ox = this._lx(num(x, 0));
    const oy = this._ly(num(y, 0));
    const gravity = Math.max(120, num(o.gravity, 1250));
    const size = Math.max(1, num(o.size, 6));
    const hex = resolveColor(o.color, 'amber');
    const targetY = o.toY !== undefined ? this._ly(num(o.toY, oy)) : o.floorY !== undefined ? this._ly(num(o.floorY, oy)) : this.h + 60;
    let T;
    if (o.duration != null) {
      T = clamp(num(o.duration, 0.5), 0.08, 3);
    } else {
      const dy = targetY - oy;
      T = dy > 6 ? clamp(Math.sqrt((2 * dy) / gravity), 0.26, 1.5) : 0.3;
    }
    const vx0 = o.toX !== undefined ? (this._lx(num(o.toX, ox)) - ox) / T : num(o.vx, 0);
    const vy0 = (targetY - oy - 0.5 * gravity * T * T) / T;

    let splashCount = 0;
    let splashCfg = null;
    if (o.splash !== false) {
      if (o.splash && typeof o.splash === 'object') {
        splashCfg = o.splash;
        splashCount = clamp(Math.round(num(splashCfg.count, 6)), 0, 14);
      } else {
        splashCount = 6;
      }
    }
    let rippleCfg = null;
    if (o.ripple) {
      rippleCfg = o.ripple === true ? { rx: Math.max(22, size * 7), ratio: 0.34, alpha: 0.68, rings: 2, life: 1.15 } : o.ripple;
    }
    const splashColor = splashCfg && splashCfg.color != null ? resolveColor(splashCfg.color, hex) : hex;

    const p = this._alloc('droplet');
    if (!p) return 0;
    p.x0 = ox;
    p.y0 = oy;
    p.toX = ox + vx0 * T;
    p.toY = targetY;
    p.landTime = T;
    p.vx = vx0;
    p.vy = vy0;
    p.gravity = gravity;
    p.size = size;
    p.color = hex;
    p.tex = this._beadTex(hex);
    p.trail = o.trail === false ? 0 : num(o.trail, 1);
    p.stretch = Math.max(0, num(o.stretch, 1));
    p.alpha = clamp(num(o.alpha, 1), 0, 1);
    p.delay = Math.max(0, num(o.delay, 0));
    p.blend = blendIndex(o.blend);
    p.splash = splashCount;
    p.splashSpeed = num(splashCfg && splashCfg.speed, 150);
    p.splashSize = Math.max(1, num(splashCfg && splashCfg.size, Math.max(1.6, size * 0.42)));
    p.splashColor = splashColor;
    p.splashTex = this._beadTex(splashColor);
    p.rippleCfg = rippleCfg;
    p.onLand = typeof o.onLand === 'function' ? o.onLand : null;
    this._commit(p);
    return 1;
  }

  /**
   * Small irregular crumb / filling particles with gravity, rotation and an
   * optional floor bounce.
   * @param {object} [opts] { count=8, colors=[...] | color, size=[2.5,5.5],
   *   spread=26, power=70, lift=40, vx=0, vy=0, gravity=1300,
   *   floorY (viewport y; optional), bounce=0.42, life=2.2, spin=1,
   *   stagger=0.03, delay=0, alpha=1, blend }
   */
  crumbs(x, y, opts) {
    if (!this._ready()) return 0;
    const o = opts || {};
    const ox = this._lx(num(x, 0));
    const oy = this._ly(num(y, 0));
    const count = this._count(o.count, 8, 1, 24);
    let colors;
    if (Array.isArray(o.colors) && o.colors.length) {
      colors = o.colors.map((c) => resolveColor(c, 'crust'));
    } else if (o.color != null) {
      colors = [resolveColor(o.color, 'crust')];
    } else {
      colors = ['#c98b48', '#8e5128', '#e2b877', '#5d7a36', '#b33a1c'];
    }
    const sizeMin = Array.isArray(o.size) ? Math.max(0.6, num(o.size[0], 2.4)) : Math.max(0.6, num(o.size, 2.4));
    const sizeMax = Array.isArray(o.size) ? Math.max(sizeMin, num(o.size[1], 5.4)) : Math.max(sizeMin, num(o.size, 5.4));
    const spread = Math.max(0, num(o.spread, 26));
    const power = Math.max(0, num(o.power, 70));
    const lift = Math.max(0, num(o.lift, 40));
    const vxAdd = num(o.vx, 0);
    const vyAdd = num(o.vy, 0);
    const gravity = Math.max(0, num(o.gravity, 1300));
    const hasFloor = o.floorY !== undefined && o.floorY !== null && Number.isFinite(Number(o.floorY));
    const floorY = hasFloor ? this._ly(num(o.floorY, 0)) : 0;
    const bounce = clamp(num(o.bounce, 0.42), 0, 0.92);
    const life = Math.max(0.3, num(o.life, 2.2));
    const stagger = Math.max(0, num(o.stagger, 0.03));
    const delay = Math.max(0, num(o.delay, 0));
    const alpha = clamp(num(o.alpha, 1), 0, 1);
    const spin = num(o.spin, 1);
    const blend = blendIndex(o.blend);
    let n = 0;
    for (let i = 0; i < count; i++) {
      const p = this._alloc('crumb');
      if (!p) break;
      p.x = p.x0 = ox + rand(-spread, spread);
      p.y = p.y0 = oy + rand(-spread * 0.45, spread * 0.45);
      p.vx = rand(-power, power) + vxAdd;
      p.vy = -rand(0, lift) + vyAdd;
      p.gravity = gravity;
      p.hasFloor = hasFloor;
      p.floorY = floorY - rand(0, 3);
      p.bounce = bounce;
      p.bounces = 2;
      p.size = rand(sizeMin, sizeMax);
      p.shape = (Math.random() * CRUMB_SHAPES.length) | 0;
      p.color = pick(colors);
      p.rot = rand(0, TAU);
      p.vrot = rand(-6.5, 6.5) * spin;
      p.life = life * rand(0.82, 1.2);
      p.alpha = alpha * rand(0.85, 1);
      p.delay = delay + i * stagger + rand(0, stagger * 0.5);
      p.blend = blend;
      this._commit(p);
      n++;
    }
    return n;
  }

  /**
   * Tiny soft glints / star points, quick twinkle. `color` may be
   * 'warm' | 'cool' | 'gold' | 'paper' | a hex string.
   * @param {object} [opts] { count=3, size=8, color='warm', spread=14,
   *   life=0.85, alpha=0.95, rise=4, drift=6, stagger=0.1, delay=0, blend }
   */
  sparkle(x, y, opts) {
    if (!this._ready()) return 0;
    const o = opts || {};
    const ox = this._lx(num(x, 0));
    const oy = this._ly(num(y, 0));
    const count = this._count(o.count, 3, 1, 12);
    const size = Math.max(1.5, num(o.size, 8));
    const spread = Math.max(0, num(o.spread, 14));
    const life = Math.max(0.2, num(o.life, 0.85));
    const alpha = clamp(num(o.alpha, 0.95), 0, 1);
    const rise = num(o.rise, 4);
    const drift = num(o.drift, 6);
    const stagger = Math.max(0, num(o.stagger, 0.1));
    const delay = Math.max(0, num(o.delay, 0));
    const tex = this._starTex(o.color);
    const blend = blendIndex(o.blend);
    let n = 0;
    for (let i = 0; i < count; i++) {
      const p = this._alloc('sparkle');
      if (!p) break;
      p.x0 = ox + rand(-spread, spread);
      p.y0 = oy + rand(-spread * 0.72, spread * 0.72);
      p.size = size * rand(0.55, 1.28);
      p.alpha = clamp(alpha * rand(0.68, 1), 0, 1);
      p.rot = rand(-0.45, 0.45);
      p.vrot = rand(-1.2, 1.2);
      p.phase = rand(0, TAU);
      p.rise = rise * rand(0.3, 1.2);
      p.drift = rand(-drift, drift);
      p.life = life * rand(0.72, 1.28);
      p.delay = delay + i * stagger + rand(0, 0.09);
      p.tex = tex;
      p.blend = blend;
      this._commit(p);
      n++;
    }
    return n;
  }

  /**
   * Simmer / oil bubble that swells, wobbles and pops on a liquid surface.
   * @param {object} [opts] { count=1, size=8, color='warm', ratio=0.42,
   *   life=1.0, spread=5, rise=4, alpha=0.95, stagger=0.22, delay=0,
   *   onPop(x,y), blend }
   */
  bubble(x, y, opts) {
    if (!this._ready()) return 0;
    const o = opts || {};
    const ox = this._lx(num(x, 0));
    const oy = this._ly(num(y, 0));
    const count = this._count(o.count, 1, 1, 6);
    const size = Math.max(1.5, num(o.size, 8));
    const hex = resolveColor(o.color, 'warm');
    const life = Math.max(0.3, num(o.life, 1.0));
    const spread = Math.max(0, num(o.spread, 5));
    const rise = num(o.rise, 4);
    const alpha = clamp(num(o.alpha, 0.95), 0, 1);
    const stagger = Math.max(0, num(o.stagger, 0.22));
    const delay = Math.max(0, num(o.delay, 0));
    const ratio = clamp(num(o.ratio, 0.42), 0.15, 1);
    const onPop = typeof o.onPop === 'function' ? o.onPop : null;
    const tex = this._bubbleTex(hex);
    const blend = blendIndex(o.blend);
    let n = 0;
    for (let i = 0; i < count; i++) {
      const p = this._alloc('bubble');
      if (!p) break;
      p.x0 = ox + rand(-spread, spread);
      p.y0 = oy + rand(-spread * 0.5, spread * 0.5);
      p.size = size * rand(0.7, 1.25);
      p.rise = rise * rand(0.4, 1.2);
      p.curl = rand(1.2, 3);
      p.phase = rand(0, TAU);
      p.ratio = ratio;
      p.life = life * rand(0.82, 1.24);
      p.alpha = clamp(alpha * rand(0.82, 1), 0, 1);
      p.color = hex;
      p.tex = tex;
      p.onPop = onPop;
      p.delay = delay + i * stagger + rand(0, 0.1);
      p.blend = blend;
      this._commit(p);
      n++;
    }
    return n;
  }

  /**
   * Very subtle drifting fragrant motes / spice dust / flour / scallion flecks.
   * @param {object} [opts] { count=6, colors=[...] | color, size=2.4,
   *   spread=16, rise=34, drift=14, curl=8, curlFreq=0.55, life=3.6,
   *   alpha=0.58, stagger=0.18, delay=0, blend }
   */
  aroma(x, y, opts) {
    if (!this._ready()) return 0;
    const o = opts || {};
    const ox = this._lx(num(x, 0));
    const oy = this._ly(num(y, 0));
    const count = this._count(o.count, 6, 1, 16);
    let colors;
    if (Array.isArray(o.colors) && o.colors.length) {
      colors = o.colors.map((c) => resolveColor(c, 'crust'));
    } else if (o.color != null) {
      colors = [resolveColor(o.color, 'crust')];
    } else {
      colors = ['#c98b48', '#e2b877', '#f2e5c7', '#8f5529'];
    }
    const size = Math.max(0.8, num(o.size, 2.4));
    const spread = Math.max(0, num(o.spread, 16));
    const rise = num(o.rise, 34);
    const drift = num(o.drift, 14);
    const curl = num(o.curl, 8);
    const curlFreq = Math.max(0.05, num(o.curlFreq, 0.55));
    const life = Math.max(0.5, num(o.life, 3.6));
    const alpha = clamp(num(o.alpha, 0.58), 0, 1);
    const stagger = Math.max(0, num(o.stagger, 0.18));
    const delay = Math.max(0, num(o.delay, 0));
    const blend = blendIndex(o.blend);
    let n = 0;
    for (let i = 0; i < count; i++) {
      const p = this._alloc('aroma');
      if (!p) break;
      p.x0 = ox + rand(-spread, spread);
      p.y0 = oy + rand(-spread * 0.65, spread * 0.65);
      const col = pick(colors);
      p.color = col;
      p.size = size * rand(0.55, 1.5);
      p.rise = rise * rand(0.55, 1.35);
      p.drift = rand(-drift, drift);
      p.curl = curl * rand(0.35, 1.25);
      p.curlFreq = curlFreq * rand(0.7, 1.4);
      p.amp = rand(1, 4);
      p.phase = rand(0, TAU);
      p.life = life * rand(0.72, 1.28);
      p.alpha = clamp(alpha * rand(0.55, 1), 0, 1);
      p.delay = delay + i * stagger + rand(0, stagger * 0.7);
      p.tex = this._glowTex(col);
      p.blend = blend;
      this._commit(p);
      n++;
    }
    return n;
  }

  /**
   * Warm glossy shimmer / oil glint (mode 'glint', default) or a tiny oil
   * bead (mode 'drop').
   * @param {object} [opts] { count=1, mode='glint'|'drop', rx=18, ry=6.5,
   *   angle=-0.5, color='#fff4d6', color2='#e6b35c', life=1.2, alpha=0.85,
   *   drift=0, rise=0, spread=0, stagger=0.12, delay=0, blend }
   */
  oil(x, y, opts) {
    if (!this._ready()) return 0;
    const o = opts || {};
    const ox = this._lx(num(x, 0));
    const oy = this._ly(num(y, 0));
    const count = this._count(o.count, 1, 1, 6);
    const isDrop = o.mode === 'drop';
    // `size` is accepted as a shorthand for the glint radius (home hover uses it).
    const sizeOpt = o.size != null ? Math.max(2, num(o.size, 18)) : null;
    const rx = Math.max(2, o.rx != null ? num(o.rx, sizeOpt || 18) : sizeOpt || 18);
    const ry = Math.max(1, o.ry != null ? num(o.ry, sizeOpt ? Math.max(1, sizeOpt * 0.36) : 6.5) : sizeOpt ? Math.max(1, sizeOpt * 0.36) : 6.5);
    const angle = num(o.angle, -0.5);
    const cream = resolveColor(o.color, '#fff4d6');
    const gold = resolveColor(o.color2, 'gold');
    const life = Math.max(0.2, num(o.life, 1.2));
    const alpha = clamp(num(o.alpha, 0.85), 0, 1);
    const drift = num(o.drift, 0);
    const rise = num(o.rise, 0);
    const spread = Math.max(0, num(o.spread, 0));
    const stagger = Math.max(0, num(o.stagger, 0.12));
    const delay = Math.max(0, num(o.delay, 0));
    const blend = blendIndex(o.blend);
    let n = 0;
    for (let i = 0; i < count; i++) {
      const p = this._alloc('oil');
      if (!p) break;
      p.mode = isDrop ? 1 : 0;
      p.x0 = ox + rand(-spread, spread);
      p.y0 = oy + rand(-spread * 0.5, spread * 0.5);
      if (isDrop) {
        p.size = Math.max(1.2, o.size != null ? num(o.size, rx * 0.28) : rx * 0.28);
        p.tex = this._beadTex(gold === PALETTE.gold ? resolveColor(o.color2, 'amber') : gold);
        p.color = gold;
      } else {
        p.size = rx * rand(0.75, 1.25);
        p.size1 = ry * rand(0.75, 1.2);
        p.rot = angle + rand(-0.28, 0.28);
        p.tex = this._glowTex(cream);
        p.tex2 = this._glowTex(gold);
        p.color = cream;
        p.color2 = gold;
      }
      p.drift = drift * rand(0.7, 1.2);
      p.rise = rise * rand(0.6, 1.2);
      p.alpha = clamp(alpha * rand(0.72, 1), 0, 1);
      p.life = life * rand(0.8, 1.18);
      p.phase = rand(0, TAU);
      p.delay = delay + i * stagger + rand(0, 0.08);
      p.blend = blend;
      this._commit(p);
      n++;
    }
    return n;
  }

  /**
   * Soft dust / ink / paper puff for transitions, landings or steam bursts.
   * @param {object} [opts] { count=7, radius=48, size=22, spread=10,
   *   life=1.1, color='paper', alpha=0.55, rise=8, stagger=0.04, delay=0,
   *   blend }
   */
  burst(x, y, opts) {
    if (!this._ready()) return 0;
    const o = opts || {};
    const ox = this._lx(num(x, 0));
    const oy = this._ly(num(y, 0));
    const count = this._count(o.count, 7, 1, 14);
    const radius = Math.max(0, num(o.radius, 48));
    const size = Math.max(3, num(o.size, 22));
    const spread = Math.max(0, num(o.spread, 10));
    const life = Math.max(0.3, num(o.life, 1.1));
    const hex = resolveColor(o.color, 'paper');
    const alpha = clamp(num(o.alpha, 0.55), 0, 1);
    const rise = num(o.rise, 8);
    const stagger = Math.max(0, num(o.stagger, 0.04));
    const delay = Math.max(0, num(o.delay, 0));
    const blend = blendIndex(o.blend);
    let n = 0;
    for (let i = 0; i < count; i++) {
      const p = this._alloc('burst');
      if (!p) break;
      p.x0 = ox + rand(-spread, spread);
      p.y0 = oy + rand(-spread * 0.6, spread * 0.6);
      p.rot0 = rand(0, TAU);
      p.size1 = radius * rand(0.42, 1.12);
      p.size = size * rand(0.62, 1.32);
      p.rise = rise * rand(0.35, 1.2);
      p.life = life * rand(0.75, 1.26);
      p.alpha = clamp(alpha * rand(0.68, 1.05), 0, 1);
      p.delay = delay + i * stagger + rand(0, stagger * 0.6);
      p.tex = this._puffTex(hex, blink());
      p.blend = blend;
      this._commit(p);
      n++;
    }
    return n;
  }

  /* ------------------------------------------------------------- internals */

  _setupCanvas() {
    const c = this.canvas;
    try {
      c.classList.add('fx-canvas');
      c.setAttribute('data-fx', 'canvas');
      c.setAttribute('aria-hidden', 'true');
      c.style.pointerEvents = 'none';
      if (this._ownsCanvas) {
        c.style.position = 'fixed';
        c.style.left = '0';
        c.style.top = '0';
        c.style.width = '100vw';
        c.style.height = '100vh';
        c.style.zIndex = '60';
        c.style.background = 'transparent';
        if (document.body) document.body.appendChild(c);
        else document.addEventListener('DOMContentLoaded', () => document.body && document.body.appendChild(c), { once: true });
      } else {
        const cs = getComputedStyle(c);
        if (cs.position === 'static') {
          c.style.position = 'fixed';
          c.style.left = '0';
          c.style.top = '0';
          c.style.width = '100vw';
          c.style.height = '100vh';
        }
      }
    } catch (err) {
      /* styling is best-effort */
    }
  }

  _bind() {
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this._onResize, { passive: true });
      window.addEventListener('orientationchange', this._onResize, { passive: true });
    }
    if (typeof ResizeObserver !== 'undefined') {
      try {
        this._ro = new ResizeObserver(() => this.resize());
        this._ro.observe(this.canvas);
      } catch (err) {
        this._ro = null;
      }
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      try {
        this._mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.reduced = !!this._mq.matches;
        if (this._mq.addEventListener) this._mq.addEventListener('change', this._onMq);
        else if (this._mq.addListener) this._mq.addListener(this._onMq);
      } catch (err) {
        this._mq = null;
      }
    }
  }

  _unbind() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this._onResize);
      window.removeEventListener('orientationchange', this._onResize);
    }
    if (this._ro) {
      try {
        this._ro.disconnect();
      } catch (err) {
        /* ignore */
      }
      this._ro = null;
    }
  }

  _ready() {
    return !this._destroyed && !!this.ctx && this.w > 0 && this.h > 0;
  }

  _lx(x) {
    return x - this._offX;
  }

  _ly(y) {
    return y - this._offY;
  }

  _count(raw, def, min, max) {
    let n = raw == null ? def : Number(raw);
    if (!Number.isFinite(n)) n = def;
    n = Math.round(n);
    if (this.reduced) n = Math.max(min, Math.round(n * 0.6));
    return clamp(n, min, max);
  }

  _alloc(type) {
    if (this._particles.length + this._spawnQueue.length >= MAX_PARTICLES) return null;
    let p = this._pool.pop();
    if (!p) p = {};
    Object.assign(p, BASE_PARTICLE);
    p.type = type;
    return p;
  }

  _commit(p) {
    if (this._updating) this._spawnQueue.push(p);
    else this._particles.push(p);
    this._ensureLoop();
  }

  _release(p) {
    p.onLand = null;
    p.onPop = null;
    p.tex = null;
    p.tex2 = null;
    p.splashTex = null;
    p.rippleCfg = null;
    if (this._pool.length < POOL_CAP) this._pool.push(p);
  }

  _ensureLoop() {
    if (this._destroyed || this._running) return;
    if (!this._particles.length && !this._spawnQueue.length) return;
    this._running = true;
    this._last = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this._raf = requestAnimationFrame(this._tick);
  }

  _safeCall(fn, args) {
    try {
      fn.apply(null, args);
    } catch (err) {
      // A caller's callback must never break the particle loop.
      if (typeof console !== 'undefined' && console.error) console.error('[FXEngine] callback error:', err);
    }
  }

  _tick(now) {
    this._raf = 0;
    if (!this._running || this._destroyed) return;
    const t = typeof now === 'number' ? now : performance.now();
    let dt = (t - this._last) / 1000;
    if (!Number.isFinite(dt) || dt < 0) dt = 0.016;
    dt = Math.min(0.05, Math.max(0.001, dt));
    this._last = t;
    this._update(dt);
    this._render();
    if (this._particles.length > 0 && !this._destroyed) {
      this._raf = requestAnimationFrame(this._tick);
    } else {
      this._running = false;
      this._clearCanvas();
    }
  }

  _update(dt) {
    const ps = this._particles;
    const q = this._spawnQueue;
    q.length = 0;
    this._updating = true;
    let w = 0;
    const n = ps.length;
    for (let i = 0; i < n; i++) {
      const p = ps[i];
      p.age += dt;
      if (p.age < 0) {
        ps[w++] = p;
        continue;
      }
      let alive = true;
      switch (p.type) {
        case 'crumb':
          alive = this._updateCrumb(p, dt);
          break;
        case 'splash':
          alive = this._updateSplash(p, dt);
          break;
        case 'droplet':
          if (!p.landed && p.age >= p.landTime) {
            this._landDroplet(p);
            alive = false;
          } else {
            alive = p.age < p.landTime + 0.3;
          }
          break;
        case 'bubble':
          if (!p.popped && p.age >= p.life * 0.74) {
            p.popped = true;
            if (p.onPop) this._safeCall(p.onPop, [this._offX + p.x0, this._offY + p.y0]);
          }
          alive = p.age < p.life;
          break;
        default:
          alive = p.age < p.life;
      }
      if (alive) ps[w++] = p;
      else this._release(p);
    }
    ps.length = w;
    for (let i = 0; i < q.length; i++) ps.push(q[i]);
    q.length = 0;
    this._updating = false;
  }

  _updateCrumb(p, dt) {
    if (p.age >= p.life) return false;
    if (p.resting) return true;
    p.vy += p.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += p.vrot * dt;
    if (p.hasFloor && p.y >= p.floorY) {
      p.y = p.floorY;
      if (p.vy > 55 && p.bounces > 0) {
        p.vy = -p.vy * p.bounce;
        p.vx *= 0.68;
        p.vrot *= 0.62;
        p.bounces--;
        if (Math.abs(p.vy) < 46) {
          p.vy = 0;
          p.vx = 0;
          p.vrot = 0;
          p.resting = true;
        }
      } else {
        p.vy = 0;
        p.vx = 0;
        p.vrot = 0;
        p.resting = true;
      }
    }
    return true;
  }

  _updateSplash(p, dt) {
    if (p.age >= p.life) return false;
    p.vy += p.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    return p.y < this.h + 40;
  }

  _landDroplet(p) {
    p.landed = true;
    const x = p.toX;
    const y = p.toY;
    if (p.splash > 0 && y < this.h + 24) {
      for (let k = 0; k < p.splash; k++) {
        const q = this._alloc('splash');
        if (!q) break;
        const ang = rand(-2.78, -0.38);
        const sp = p.splashSpeed * rand(0.42, 1.15);
        q.x = x + rand(-2, 2);
        q.y = y - rand(0, 2);
        q.vx = Math.cos(ang) * sp;
        q.vy = Math.sin(ang) * sp * rand(0.7, 1.15);
        q.gravity = 980;
        q.size = p.splashSize * rand(0.6, 1.28);
        q.life = rand(0.36, 0.68);
        q.alpha = 0.95;
        q.tex = p.splashTex;
        q.color = p.splashColor;
        q.blend = p.blend;
        this._commit(q);
      }
    }
    if (p.rippleCfg) this._emitRippleLocal(x, y, p.rippleCfg);
    if (p.onLand) this._safeCall(p.onLand, [this._offX + x, this._offY + y]);
  }

  _emitRippleLocal(ox, oy, opts) {
    const o = opts || {};
    const rx = Math.max(4, num(o.rx, 48));
    const ratio = clamp(num(o.ratio, 0.36), 0.08, 1.4);
    const rings = clamp(Math.round(num(o.rings, 1)), 1, 4);
    const color = resolveColor(o.color, '#fff4dc');
    const color2 = resolveColor(o.color2, '#fffdf4');
    const alpha = clamp(num(o.alpha, 0.72), 0, 1);
    const life = Math.max(0.25, num(o.life, 1.35));
    const lw = Math.max(0.5, num(o.lineWidth, 1.8));
    const stagger = Math.max(0, num(o.stagger, 0.16));
    const delay = Math.max(0, num(o.delay, 0));
    const blend = blendIndex(o.blend);
    let n = 0;
    for (let i = 0; i < rings; i++) {
      const p = this._alloc('ripple');
      if (!p) break;
      p.x0 = ox;
      p.y0 = oy;
      p.size = rx * 0.16;
      p.size1 = rx * (1 - i * 0.2);
      p.ratio = ratio;
      p.color = color;
      p.color2 = color2;
      p.alpha = clamp(alpha * (1 - i * 0.18), 0, 1);
      p.life = life * (1 - i * 0.07);
      p.lineWidth = lw;
      p.delay = delay + i * stagger;
      p.blend = blend;
      this._commit(p);
      n++;
    }
    return n;
  }

  _rescale(sx, sy) {
    const ps = this._particles;
    const s = (sx + sy) / 2;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      p.x *= sx;
      p.y *= sy;
      p.x0 *= sx;
      p.y0 *= sy;
      p.toX *= sx;
      p.toY *= sy;
      p.floorY *= sy;
      p.size *= s;
      p.size1 *= s;
      p.splashSize *= s;
      p.rise *= sy;
      p.drift *= sx;
    }
  }

  _clearCanvas() {
    const ctx = this.ctx;
    if (!ctx || !this.w || !this.h) return;
    try {
      ctx.setTransform(this.dpr || 1, 0, 0, this.dpr || 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, this.w, this.h);
    } catch (err) {
      /* ignore */
    }
  }

  /* -------------------------------------------------------------- render */

  _render() {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.setTransform(this.dpr || 1, 0, 0, this.dpr || 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, this.w, this.h);
    const ps = this._particles;
    let blend = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      if (p.age < 0) continue;
      if (p.blend !== blend) {
        blend = p.blend;
        ctx.globalCompositeOperation = BLEND_MODES[blend] || 'source-over';
      }
      switch (p.type) {
        case 'steam':
          this._drawSteam(ctx, p);
          break;
        case 'ripple':
          this._drawRipple(ctx, p);
          break;
        case 'droplet':
          this._drawDroplet(ctx, p);
          break;
        case 'splash':
          this._drawSplash(ctx, p);
          break;
        case 'crumb':
          this._drawCrumb(ctx, p);
          break;
        case 'sparkle':
          this._drawSparkle(ctx, p);
          break;
        case 'bubble':
          this._drawBubble(ctx, p);
          break;
        case 'aroma':
          this._drawAroma(ctx, p);
          break;
        case 'oil':
          this._drawOil(ctx, p);
          break;
        case 'burst':
          this._drawBurst(ctx, p);
          break;
        default:
          break;
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  _drawSteam(ctx, p) {
    const t = p.age / p.life;
    if (t < 0 || t >= 1) return;
    const fadeIn = Math.min(1, t / 0.12);
    const fadeOut = Math.pow(1 - t, 1.05);
    const a = p.alpha * fadeIn * fadeOut;
    if (a <= 0.004) return;
    const r = p.size * (0.62 + 2.0 * t);
    const x = p.x0 + p.drift * t + Math.sin(p.phase + t * p.curlFreq * TAU) * p.curl * (0.25 + 0.75 * t);
    const y = p.y0 - p.rise * (1 - Math.pow(1 - t, 1.65));
    const rot = p.rot + Math.sin(p.phase * 1.3 + t * p.curlFreq * TAU) * 0.5 + p.vrot * t;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.globalAlpha = Math.min(1, a);
    ctx.drawImage(p.tex, -r, -r, r * 2, r * 2);
    ctx.restore();
  }

  _drawRipple(ctx, p) {
    const t = p.age / p.life;
    if (t < 0 || t >= 1) return;
    const ease = 1 - Math.pow(1 - t, 2.2);
    const rx = p.size + (p.size1 - p.size) * ease;
    const ry = Math.max(0.4, rx * p.ratio);
    const fadeIn = Math.min(1, t / 0.07);
    const fadeOut = Math.pow(1 - t, 1.6);
    const a = p.alpha * fadeIn * fadeOut;
    if (a <= 0.004) return;
    // soft trough shadow just below the crest (gives the ring depth on paper)
    ctx.strokeStyle = '#7a5a36';
    ctx.globalAlpha = a * 0.24;
    ctx.lineWidth = Math.max(0.5, p.lineWidth * (1 - 0.45 * t) * 1.15);
    ctx.beginPath();
    ctx.ellipse(p.x0, p.y0 + 1.4, Math.max(0.6, rx * 0.99), ry, 0, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = p.color;
    ctx.globalAlpha = a;
    ctx.lineWidth = Math.max(0.4, p.lineWidth * (1 - 0.55 * t));
    ctx.beginPath();
    ctx.ellipse(p.x0, p.y0, Math.max(0.6, rx), ry, 0, 0, TAU);
    ctx.stroke();
    // Soft upper highlight arc — reads as light catching the crest.
    ctx.globalAlpha = a * 0.72;
    ctx.strokeStyle = p.color2;
    ctx.lineWidth = Math.max(0.4, p.lineWidth * 0.68 * (1 - 0.5 * t));
    ctx.beginPath();
    ctx.ellipse(p.x0, p.y0, Math.max(0.6, rx * 0.985), Math.max(0.4, ry * 0.985), 0, Math.PI * 1.06, Math.PI * 1.94);
    ctx.stroke();
  }

  _drawDroplet(ctx, p) {
    const age = p.age;
    if (age < 0 || age > p.landTime + 0.02) return;
    const fadeIn = Math.min(1, age / 0.035);
    const vx = p.vx;
    const vy = p.vy + p.gravity * age;
    const x = p.x0 + p.vx * age;
    const y = p.y0 + p.vy * age + 0.5 * p.gravity * age * age;
    const speed = Math.hypot(vx, vy) || 1;
    const dx = vx / speed;
    const dy = vy / speed;
    if (p.trail > 0) {
      const tail = clamp(speed * 0.048, 5, 30) * p.trail;
      const a0 = 0.34 * p.alpha * fadeIn * (1 - (age / p.landTime) * 0.55);
      ctx.strokeStyle = p.color;
      ctx.lineCap = 'round';
      ctx.globalAlpha = a0 * 0.55;
      ctx.lineWidth = Math.max(1, p.size * 1.05 * (1 - 0.3 * (age / p.landTime)));
      ctx.beginPath();
      ctx.moveTo(x - dx * tail, y - dy * tail);
      ctx.lineTo(x - dx * 1.5, y - dy * 1.5);
      ctx.stroke();
      ctx.globalAlpha = a0;
      ctx.lineWidth = Math.max(0.8, p.size * 0.42 * (1 - 0.3 * (age / p.landTime)));
      ctx.beginPath();
      ctx.moveTo(x - dx * tail * 0.72, y - dy * tail * 0.72);
      ctx.lineTo(x - dx * 1.5, y - dy * 1.5);
      ctx.stroke();
      ctx.lineCap = 'butt';
    }
    const st = 1 + Math.min(1.05, speed / 720) * p.stretch;
    const sx = 1 / Math.sqrt(st);
    const sy = st;
    const ang = Math.atan2(vy, vx) - Math.PI / 2;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.scale(sx, sy);
    ctx.globalAlpha = clamp(p.alpha * fadeIn, 0, 1);
    ctx.drawImage(p.tex, -p.size, -p.size, p.size * 2, p.size * 2);
    ctx.restore();
  }

  _drawSplash(ctx, p) {
    const t = p.age / p.life;
    if (t < 0 || t >= 1) return;
    const a = p.alpha * (t > 0.5 ? Math.max(0, (1 - t) / 0.5) : 1);
    if (a <= 0.004) return;
    const speed = Math.hypot(p.vx, p.vy);
    const st = 1 + Math.min(0.8, speed / 650);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(p.vy, p.vx) - Math.PI / 2);
    ctx.globalAlpha = a;
    ctx.drawImage(p.tex, -p.size / st, -p.size * st, (p.size * 2) / st, p.size * 2 * st);
    ctx.restore();
  }

  _drawCrumb(ctx, p) {
    const t = p.age / p.life;
    if (t < 0 || t >= 1) return;
    let a = p.alpha;
    if (t > 0.72) a *= Math.max(0, (1 - t) / 0.28);
    if (a <= 0.004) return;
    const shape = CRUMB_SHAPES[p.shape];
    const cos = Math.cos(p.rot);
    const sin = Math.sin(p.rot);
    const r = p.size;
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    for (let i = 0; i < shape.length; i++) {
      const vx = shape[i][0] * r;
      const vy = shape[i][1] * r;
      const X = p.x + vx * cos - vy * sin;
      const Y = p.y + vx * sin + vy * cos;
      if (i === 0) ctx.moveTo(X, Y);
      else ctx.lineTo(X, Y);
    }
    ctx.closePath();
    ctx.fill();
    // tiny pigment highlight, offset toward the light
    const hx = p.x - r * (0.2 * cos - 0.16 * sin);
    const hy = p.y - r * (0.2 * sin + 0.16 * cos);
    ctx.globalAlpha = a * 0.34;
    ctx.fillStyle = '#fff3dd';
    ctx.beginPath();
    ctx.ellipse(hx, hy, r * 0.34, r * 0.22, p.rot, 0, TAU);
    ctx.fill();
  }

  _drawSparkle(ctx, p) {
    const t = p.age / p.life;
    if (t < 0 || t >= 1) return;
    const env = Math.sin(Math.PI * Math.pow(t, 0.62));
    const flick = 0.72 + 0.28 * Math.sin(p.phase + t * 22);
    const a = p.alpha * env * flick;
    if (a <= 0.004) return;
    const s = p.size * (0.5 + 0.82 * Math.min(1, t / 0.2));
    const x = p.x0 + p.drift * t;
    const y = p.y0 - p.rise * t;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(p.rot + p.vrot * t);
    ctx.globalAlpha = clamp(a, 0, 1);
    ctx.drawImage(p.tex, -s, -s, s * 2, s * 2);
    ctx.restore();
  }

  _drawAroma(ctx, p) {
    const t = p.age / p.life;
    if (t < 0 || t >= 1) return;
    const fadeIn = Math.min(1, t / 0.14);
    const fadeOut = Math.pow(1 - t, 1.3);
    const a = p.alpha * fadeIn * fadeOut;
    if (a <= 0.004) return;
    const x = p.x0 + p.drift * t + Math.sin(p.phase + t * p.curlFreq * TAU) * p.curl * (0.25 + 0.75 * t);
    const y = p.y0 - p.rise * (1 - Math.pow(1 - t, 1.5)) + Math.sin(p.phase * 1.6 + t * 5.2) * p.amp * t;
    const s = p.size * (0.7 + 0.65 * t);
    ctx.globalAlpha = a;
    ctx.drawImage(p.tex, x - s * 2, y - s * 2, s * 4, s * 4);
  }

  _drawOil(ctx, p) {
    const t = p.age / p.life;
    if (t < 0 || t >= 1) return;
    const env = Math.sin(Math.PI * Math.pow(t, 0.75));
    const a = p.alpha * env;
    if (a <= 0.004) return;
    if (p.mode === 1) {
      const s = p.size * (0.62 + 0.52 * (1 - Math.pow(1 - t, 2)));
      ctx.globalAlpha = clamp(a, 0, 1);
      ctx.drawImage(p.tex, p.x0 - s, p.y0 - s, s * 2, s * 2);
      return;
    }
    const scale = 0.7 + 0.5 * (1 - Math.pow(1 - t, 2));
    const dx = p.x0 + Math.cos(p.rot) * p.drift * t;
    const dy = p.y0 + Math.sin(p.rot) * p.drift * t - p.rise * t;
    ctx.save();
    ctx.translate(dx, dy);
    ctx.rotate(p.rot);
    ctx.scale(p.size * scale, p.size1 * scale);
    ctx.globalAlpha = clamp(a * 0.55, 0, 1);
    ctx.drawImage(p.tex2, -1.95, -1.95, 3.9, 3.9);
    ctx.globalAlpha = clamp(a, 0, 1);
    ctx.drawImage(p.tex, -1.4, -1.4, 2.8, 2.8);
    ctx.globalAlpha = clamp(a * 0.9, 0, 1);
    ctx.drawImage(p.tex, -0.66, -0.66, 1.32, 1.32);
    ctx.restore();
  }

  _drawBubble(ctx, p) {
    const t = p.age / p.life;
    if (t < 0 || t >= 1) return;
    const popT = 0.74;
    const x = p.x0 + Math.sin(p.phase + t * 4.6) * p.curl + p.drift * t;
    const y = p.y0 - p.rise * t;
    if (t < popT) {
      const u = t / popT;
      const grow = Math.min(1, Math.pow(u, 0.55));
      const r = p.size * (0.35 + 0.65 * grow) * (u > 0.86 ? 1 + (u - 0.86) * 0.7 : 1);
      const a = p.alpha * Math.min(1, t / 0.1);
      if (a <= 0.004) return;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, p.ratio);
      ctx.globalAlpha = clamp(a, 0, 1);
      ctx.drawImage(p.tex, -r, -r, r * 2, r * 2);
      ctx.restore();
    } else {
      const u = (t - popT) / (1 - popT);
      const r = p.size * (1.15 + u * 1.35);
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, p.ratio);
      ctx.strokeStyle = p.color;
      ctx.globalAlpha = clamp(p.alpha * (1 - u), 0, 1);
      ctx.lineWidth = Math.max(0.7, p.size * 0.13 * (1 - u));
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = p.color;
      for (let k = 0; k < 3; k++) {
        const ang = p.phase + k * 2.1;
        const rr = r * 0.62;
        ctx.globalAlpha = clamp(p.alpha * (1 - u) * 0.85, 0, 1);
        ctx.beginPath();
        ctx.arc(Math.cos(ang) * rr, Math.sin(ang) * rr - u * 4, 1.15, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawBurst(ctx, p) {
    const t = p.age / p.life;
    if (t < 0 || t >= 1) return;
    const u = 1 - Math.pow(1 - t, 2.1);
    const dist = p.size1 * u;
    const x = p.x0 + Math.cos(p.rot0) * dist;
    const y = p.y0 + Math.sin(p.rot0) * dist * 0.72 - p.rise * t;
    const r = p.size * (0.55 + 1.1 * u);
    const a = p.alpha * Math.min(1, t / 0.14) * Math.pow(1 - t, 1.5);
    if (a <= 0.004) return;
    ctx.globalAlpha = clamp(a, 0, 1);
    ctx.drawImage(p.tex, x - r, y - r, r * 2, r * 2);
  }

  /* ------------------------------------------------------------ textures */

  _cacheTex(key, make) {
    let tex = this._texCache.get(key);
    if (!tex) {
      tex = make();
      this._texCache.set(key, tex);
    }
    return tex;
  }

  _puffTex(hex, variant) {
    const v = variant ? 1 : 0;
    return this._cacheTex('puff:' + hex + ':' + v, () => this._makePuff(hex, v));
  }

  _glowTex(hex) {
    return this._cacheTex('glow:' + hex, () => this._makeGlow(hex));
  }

  _beadTex(hex) {
    return this._cacheTex('bead:' + hex, () => this._makeBead(hex));
  }

  _bubbleTex(hex) {
    return this._cacheTex('bubble:' + hex, () => this._makeBubble(hex));
  }

  _starTex(color) {
    let key = 'warm';
    let tones = STAR_TONES.warm;
    if (typeof color === 'string') {
      const s = color.trim().toLowerCase();
      if (STAR_TONES[s]) {
        key = s;
        tones = STAR_TONES[s];
      } else if (/^#[0-9a-f]{3}$/.test(s) || /^#[0-9a-f]{6}$/.test(s)) {
        const hex = resolveColor(s, '#fff3d4');
        key = hex;
        tones = ['#fffdf6', hex];
      }
    }
    return this._cacheTex('star:' + key, () => this._makeStar(tones[0], tones[1]));
  }

  _makePuff(hex, variant) {
    const S = 128;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const rgb = rgbStr(hex);
    const layouts = variant === 0
      ? [
          [0.5, 0.4, 0.32, 0.58],
          [0.44, 0.52, 0.3, 0.56],
          [0.57, 0.5, 0.28, 0.52],
          [0.5, 0.65, 0.27, 0.46],
          [0.57, 0.3, 0.23, 0.38],
          [0.4, 0.34, 0.21, 0.32],
        ]
      : [
          [0.5, 0.48, 0.34, 0.58],
          [0.62, 0.4, 0.28, 0.54],
          [0.38, 0.56, 0.28, 0.52],
          [0.58, 0.63, 0.24, 0.42],
          [0.36, 0.36, 0.22, 0.36],
          [0.67, 0.58, 0.2, 0.3],
        ];
    for (let i = 0; i < layouts.length; i++) {
      const l = layouts[i];
      const grd = g.createRadialGradient(l[0] * S, l[1] * S, 0, l[0] * S, l[1] * S, l[2] * S);
      grd.addColorStop(0, 'rgba(' + rgb + ',' + l[3] + ')');
      grd.addColorStop(0.42, 'rgba(' + rgb + ',' + l[3] * 0.55 + ')');
      grd.addColorStop(0.72, 'rgba(' + rgb + ',' + l[3] * 0.16 + ')');
      grd.addColorStop(1, 'rgba(' + rgb + ',0)');
      g.fillStyle = grd;
      g.fillRect(0, 0, S, S);
    }
    return c;
  }

  _makeGlow(hex) {
    const S = 64;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const rgb = rgbStr(hex);
    const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    grd.addColorStop(0, 'rgba(' + rgb + ',1)');
    grd.addColorStop(0.22, 'rgba(' + rgb + ',0.9)');
    grd.addColorStop(0.5, 'rgba(' + rgb + ',0.42)');
    grd.addColorStop(0.78, 'rgba(' + rgb + ',0.1)');
    grd.addColorStop(1, 'rgba(' + rgb + ',0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, S, S);
    return c;
  }

  _makeStar(core, halo) {
    const S = 96;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const cx = S / 2;
    const cy = S / 2;
    const rgbH = rgbStr(halo);
    const rgbC = rgbStr(core);
    // restrained soft halo — the rays must stay crisp
    const glow = g.createRadialGradient(cx, cy, 0, cx, cy, S * 0.46);
    glow.addColorStop(0, 'rgba(' + rgbH + ',0.34)');
    glow.addColorStop(0.34, 'rgba(' + rgbH + ',0.16)');
    glow.addColorStop(0.7, 'rgba(' + rgbH + ',0.05)');
    glow.addColorStop(1, 'rgba(' + rgbH + ',0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, S, S);

    const star = (len, waist) => {
      g.beginPath();
      g.moveTo(cx, cy - len * S);
      g.quadraticCurveTo(cx + waist * S, cy - waist * S, cx + len * S, cy);
      g.quadraticCurveTo(cx + waist * S, cy + waist * S, cx, cy + len * S);
      g.quadraticCurveTo(cx - waist * S, cy + waist * S, cx - len * S, cy);
      g.quadraticCurveTo(cx - waist * S, cy - waist * S, cx, cy - len * S);
      g.closePath();
    };
    const paint = g.createRadialGradient(cx, cy, 0, cx, cy, S * 0.48);
    paint.addColorStop(0, 'rgba(' + rgbC + ',1)');
    paint.addColorStop(0.2, 'rgba(' + rgbC + ',1)');
    paint.addColorStop(0.5, 'rgba(' + rgbC + ',0.94)');
    paint.addColorStop(0.8, 'rgba(' + rgbH + ',0.82)');
    paint.addColorStop(1, 'rgba(' + rgbH + ',0.42)');

    // diagonal secondary rays
    g.save();
    g.translate(cx, cy);
    g.rotate(Math.PI / 4);
    g.translate(-cx, -cy);
    star(0.29, 0.058);
    g.fillStyle = paint;
    g.globalAlpha = 0.72;
    g.fill();
    g.restore();

    // main 4-point star
    star(0.47, 0.07);
    g.fillStyle = paint;
    g.globalAlpha = 1;
    g.fill();

    // bright core
    const coreG = g.createRadialGradient(cx, cy, 0, cx, cy, S * 0.13);
    coreG.addColorStop(0, 'rgba(' + rgbC + ',1)');
    coreG.addColorStop(0.45, 'rgba(' + rgbC + ',0.92)');
    coreG.addColorStop(1, 'rgba(' + rgbC + ',0)');
    g.fillStyle = coreG;
    g.beginPath();
    g.arc(cx, cy, S * 0.14, 0, TAU);
    g.fill();
    return c;
  }

  _makeBead(hex) {
    const S = 80;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const light = mixHex(hex, '#ffffff', 0.82);
    const mid = mixHex(hex, '#ffffff', 0.22);
    const dark = mixHex(hex, '#1c0e08', 0.42);
    g.save();
    g.beginPath();
    g.arc(S / 2, S / 2, S * 0.43, 0, TAU);
    g.clip();
    const grd = g.createRadialGradient(S * 0.37, S * 0.31, S * 0.02, S * 0.5, S * 0.5, S * 0.52);
    grd.addColorStop(0, light);
    grd.addColorStop(0.22, mid);
    grd.addColorStop(0.62, hex);
    grd.addColorStop(0.88, dark);
    grd.addColorStop(1, dark);
    g.fillStyle = grd;
    g.fillRect(0, 0, S, S);
    // specular highlights
    g.fillStyle = 'rgba(255,252,244,0.88)';
    g.beginPath();
    g.ellipse(S * 0.36, S * 0.3, S * 0.105, S * 0.066, -0.6, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,250,238,0.42)';
    g.beginPath();
    g.ellipse(S * 0.63, S * 0.67, S * 0.06, S * 0.038, -0.6, 0, TAU);
    g.fill();
    g.restore();
    return c;
  }

  _makeBubble(hex) {
    const S = 96;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const rgb = rgbStr(hex);
    const cx = S / 2;
    const cy = S / 2;
    const R = S * 0.42;
    // outer soft ring
    let grd = g.createRadialGradient(cx, cy, R * 0.55, cx, cy, R * 1.08);
    grd.addColorStop(0, 'rgba(' + rgb + ',0)');
    grd.addColorStop(0.82, 'rgba(' + rgb + ',0.32)');
    grd.addColorStop(1, 'rgba(' + rgb + ',0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, S, S);
    // glassy body
    grd = g.createRadialGradient(cx - R * 0.26, cy - R * 0.3, R * 0.08, cx, cy, R);
    grd.addColorStop(0, 'rgba(255,252,244,0.42)');
    grd.addColorStop(0.55, 'rgba(' + rgb + ',0.16)');
    grd.addColorStop(0.84, 'rgba(' + rgb + ',0.6)');
    grd.addColorStop(0.97, 'rgba(' + rgb + ',0.95)');
    grd.addColorStop(1, 'rgba(' + rgb + ',0)');
    g.beginPath();
    g.arc(cx, cy, R, 0, TAU);
    g.fillStyle = grd;
    g.fill();
    // rim
    g.beginPath();
    g.arc(cx, cy, R * 0.955, 0, TAU);
    g.strokeStyle = 'rgba(' + rgb + ',1)';
    g.lineWidth = S * 0.028;
    g.stroke();
    // warm trough on the lower rim for definition against pale paper
    g.strokeStyle = 'rgba(118,82,44,0.3)';
    g.lineWidth = S * 0.02;
    g.beginPath();
    g.arc(cx, cy, R * 0.93, 0.32, 1.32);
    g.stroke();
    // specular arc + dot
    g.fillStyle = 'rgba(255,253,246,0.9)';
    g.beginPath();
    g.ellipse(cx - R * 0.36, cy - R * 0.4, R * 0.23, R * 0.12, -0.65, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255,250,240,0.7)';
    g.beginPath();
    g.arc(cx - R * 0.5, cy - R * 0.14, R * 0.06, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(255,250,238,0.42)';
    g.lineWidth = S * 0.018;
    g.beginPath();
    g.arc(cx, cy, R * 0.72, 0.4, 1.28);
    g.stroke();
    return c;
  }
}

/**
 * Convenience factory: `createFXEngine(canvas?)` returns a ready FXEngine,
 * creating a full-viewport canvas when none is supplied.
 */
export function createFXEngine(canvas) {
  return new FXEngine(canvas);
}

export default FXEngine;
