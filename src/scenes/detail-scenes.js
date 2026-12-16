/**
 * 龙游十一味 · per-dish detail scenes
 * ---------------------------------------------------------------------------
 * createDetailScene(dish, ctx) -> { play(), stop() }
 *   ctx = { stage, overlay, foodEl, fx, audio }
 *
 * Each of the 11 dishes gets its own fixed-camera, local ASMR scene:
 *   - soft DOM overlays inside `overlay` (sheen sweeps, beads, masked image
 *     clones for local movement, contact shadows) that are positioned from the
 *     live image box of `foodEl` (dish.anchors are normalized 0..1 to it),
 *   - watercolor particles from the shared FXEngine (`fx`) in viewport px,
 *   - sound cues via `audio.cue(dish.id, event)` scheduled at the exact visual
 *     moments (only events from the CONTRACT list).
 *
 * Choreography is per-dish: fixed camera, no global float/zoom, loops 3-6 s
 * for major events, quiet gaps in between. play() is idempotent and may be
 * called again after stop(). stop() kills every tween/timer, removes every DOM
 * node it added, restores any inline transform it touched on foodEl, removes
 * listeners/observers and calls fx.clear() (the scene is the only fx producer
 * while a detail view is open). Resize / food load / reduced-motion changes
 * trigger a clean rebuild from the new live geometry.
 */

import gsap from 'gsap';

const TAU = Math.PI * 2;

/* ========================================================================== */
/* Utilities                                                                  */
/* ========================================================================== */

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function rand(a, b) {
  return a + Math.random() * (b - a);
}

function randInt(a, b) {
  return Math.floor(rand(a, b + 0.9999));
}

function pick(arr) {
  return arr[(Math.random() * arr.length) | 0];
}

function num(v, d) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function prefersReduced() {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (err) {
    return false;
  }
}

function jitter(p, dx, dy) {
  return { x: p.x + rand(-dx, dx), y: p.y + rand(-dy, dy) };
}

/** Accept anchors as {x, y} objects or [x, y] arrays (art.json may use either). */
function readPoint(p) {
  if (!p) return null;
  if (Array.isArray(p) && p.length >= 2) {
    const x = Number(p[0]);
    const y = Number(p[1]);
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  }
  if (typeof p === 'object') {
    const x = Number(p.x);
    const y = Number(p.y);
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  }
  return null;
}

/**
 * The rendered image box of an <img> in viewport coordinates. Handles the
 * common case (element box == image box, e.g. width/height auto) and
 * object-fit: contain/cover/scale-down with object-position, plus padding and
 * border, so anchors are always relative to the visible picture.
 */
function getContentRect(img) {
  if (!img || typeof img.getBoundingClientRect !== 'function') return null;
  const r = img.getBoundingClientRect();
  if (!r || r.width <= 0 || r.height <= 0) return null;
  const nw = img.naturalWidth || 0;
  const nh = img.naturalHeight || 0;
  let fit = 'fill';
  let posX = 0.5;
  let posY = 0.5;
  let padL = 0;
  let padT = 0;
  let padR = 0;
  let padB = 0;
  try {
    const cs = window.getComputedStyle(img);
    fit = cs.objectFit || 'fill';
    const parts = String(cs.objectPosition || '50% 50%').trim().split(/\s+/);
    const parsePos = (tok, axis) => {
      if (!tok) return 0.5;
      if (tok === 'center') return 0.5;
      if (tok === 'left' || tok === 'top') return 0;
      if (tok === 'right' || tok === 'bottom') return 1;
      if (tok.endsWith('%')) return clamp(parseFloat(tok) / 100, 0, 1);
      if (tok.endsWith('px')) return clamp(parseFloat(tok) / (axis === 'x' ? r.width : r.height), 0, 1);
      return 0.5;
    };
    posX = parsePos(parts[0], 'x');
    posY = parsePos(parts[1] != null ? parts[1] : parts[0], 'y');
    padL = parseFloat(cs.paddingLeft) || 0;
    padT = parseFloat(cs.paddingTop) || 0;
    padR = parseFloat(cs.paddingRight) || 0;
    padB = parseFloat(cs.paddingBottom) || 0;
    padL += parseFloat(cs.borderLeftWidth) || 0;
    padT += parseFloat(cs.borderTopWidth) || 0;
    padR += parseFloat(cs.borderRightWidth) || 0;
    padB += parseFloat(cs.borderBottomWidth) || 0;
  } catch (err) {
    /* computed style unavailable — assume full box */
  }
  const cw = Math.max(1, r.width - padL - padR);
  const ch = Math.max(1, r.height - padT - padB);
  const left = r.left + padL;
  const top = r.top + padT;
  if (!nw || !nh || fit === 'fill' || fit === 'none') {
    return { left, top, width: cw, height: ch };
  }
  const contain = Math.min(cw / nw, ch / nh);
  let scale = contain;
  if (fit === 'cover') scale = Math.max(cw / nw, ch / nh);
  else if (fit === 'scale-down') scale = Math.min(1, contain);
  const dw = nw * scale;
  const dh = nh * scale;
  return {
    left: left + (cw - dw) * posX,
    top: top + (ch - dh) * posY,
    width: dw,
    height: dh,
  };
}

/* ========================================================================== */
/* Scoped styles (injected once)                                              */
/* ========================================================================== */

const STYLE_ID = 'ds-scene-styles';

const CSS_TEXT = `
.ds-root { position: absolute; inset: 0; pointer-events: none; overflow: visible; }
.ds-root * { pointer-events: none; box-sizing: border-box; }
.ds-clone {
  position: absolute; display: block; max-width: none; max-height: none;
  filter: none !important; object-fit: fill; -webkit-user-drag: none; user-select: none;
  will-change: transform;
}
.ds-shadow {
  position: absolute; border-radius: 50%;
  background: radial-gradient(ellipse at 50% 50%, rgba(64,44,22,0.46) 0%, rgba(64,44,22,0.26) 36%, rgba(64,44,22,0.09) 62%, rgba(64,44,22,0) 78%);
  mix-blend-mode: multiply; will-change: transform, opacity;
}
.ds-sheen { position: absolute; overflow: hidden; pointer-events: none; will-change: opacity; }
.ds-sheen--screen { mix-blend-mode: screen; }
.ds-sheen--soft { mix-blend-mode: soft-light; }
.ds-sheen--overlay { mix-blend-mode: overlay; }
.ds-sheen-bar {
  position: absolute; display: block; top: -12%; left: 0; width: 48%; height: 124%;
  background: linear-gradient(100deg,
    rgba(255,250,238,0) 0%,
    rgba(255,249,234,0.08) 20%,
    rgba(255,250,236,0.46) 38%,
    rgba(255,252,242,0.92) 50%,
    rgba(255,246,222,0.46) 61%,
    rgba(255,248,230,0.06) 80%,
    rgba(255,248,230,0) 100%);
  transform: skewX(-16deg); will-change: transform;
}
.ds-bead {
  position: absolute; border-radius: 50%; transform-origin: 50% 50%;
  will-change: transform, opacity;
}
.ds-bead::after {
  content: ''; position: absolute; left: 23%; top: 13%; width: 27%; height: 20%;
  border-radius: 50%; background: rgba(255,252,244,0.92); transform: rotate(-24deg);
}
.ds-bead--chili {
  background: radial-gradient(circle at 36% 30%, #ffe9cd 0%, #f6b078 12%, #d65a28 42%, #a7351a 74%, #6d200e 100%);
  box-shadow: 0 1px 4px rgba(110,40,15,0.42);
}
.ds-bead--amber {
  background: radial-gradient(circle at 36% 30%, #fff3dd 0%, #f4c88e 14%, #d68f42 44%, #a35e22 76%, #6f3a12 100%);
  box-shadow: 0 1px 4px rgba(105,60,20,0.42);
}
.ds-bead--oil {
  background: radial-gradient(circle at 36% 30%, #fff7e2 0%, #f7d896 16%, #e0a84e 46%, #b3772a 78%, #7e4d16 100%);
  box-shadow: 0 1px 4px rgba(110,70,20,0.38);
}
.ds-bead--cream {
  background: radial-gradient(circle at 36% 30%, #fffdf7 0%, #f9ead0 18%, #e9cfa4 52%, #c9a878 84%, #93744a 100%);
  box-shadow: 0 1px 4px rgba(100,75,45,0.36);
}
.ds-glow {
  position: absolute; border-radius: 50%; will-change: transform, opacity;
  background: radial-gradient(ellipse at 50% 50%, rgba(255,251,240,0.85) 0%, rgba(255,246,226,0.34) 42%, rgba(255,244,220,0) 74%);
  mix-blend-mode: screen;
}
@media (prefers-reduced-motion: reduce) {
  .ds-root * { transition: none !important; animation: none !important; }
}
`;

function ensureStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.setAttribute('data-ds', 'styles');
  style.textContent = CSS_TEXT;
  (document.head || document.documentElement).appendChild(style);
}

/* ========================================================================== */
/* Scene runtime                                                              */
/* ========================================================================== */

class SceneRuntime {
  constructor(dish, ctx) {
    this.dish = dish || {};
    this.id = this.dish.id || 'kaobing';
    this.ctx = ctx || {};
    this.stage = this.ctx.stage || (this.ctx.overlay && this.ctx.overlay.parentElement) || null;
    this.overlay = this.ctx.overlay || this.stage || null;
    this.foodEl = this.ctx.foodEl || null;
    this.fx = this.ctx.fx || null;
    this.audio = this.ctx.audio || null;
    this.def = DEFS[this.id] || DEFS._default;

    this.playing = false;
    this._gen = 0;
    this._anims = new Set();
    this._root = null;
    this._fr = null;
    this._or = null;
    this._geo = null;
    this._k = 1;
    this._mounted = false;
    this._envBound = false;
    this._ro = null;
    this._mq = null;
    this._resizeTimer = 0;
    this._retryRaf = 0;
    this._foodTouched = false;
    this._foodSaved = null;

    this.reduced = prefersReduced();
    this.amp = this.reduced ? 0.38 : 1;

    this._onResize = this._onResize.bind(this);
    this._onFoodLoad = this._onFoodLoad.bind(this);
    this._onMq = this._onMq.bind(this);
  }

  /* -------------------------------------------------------------- geometry */

  get k() {
    return this._k;
  }

  get fr() {
    return this._fr;
  }

  get or() {
    return this._or;
  }

  get gen() {
    return this._gen;
  }

  /** Viewport CSS px for a normalized anchor + pixel offset (scaled by k). */
  vx(ax, dx = 0) {
    return this._fr.left + ax * this._fr.width + dx * this._k;
  }

  vy(ay, dy = 0) {
    return this._fr.top + ay * this._fr.height + dy * this._k;
  }

  /** Overlay-local CSS px for a normalized anchor + pixel offset (scaled by k). */
  px(ax, dx = 0) {
    return this._fr.left - this._or.left + ax * this._fr.width + dx * this._k;
  }

  py(ay, dy = 0) {
    return this._fr.top - this._or.top + ay * this._fr.height + dy * this._k;
  }

  /**
   * Merge dish.anchors (already remapped to the sprite by art.json) over
   * per-dish fallbacks. Extra keys on dish.anchors are preserved.
   */
  anchors(defaults = {}) {
    const src = (this.dish && this.dish.anchors) || {};
    const out = {};
    for (const key of Object.keys(defaults)) {
      const d = defaults[key];
      const v = src[key];
      if (Array.isArray(d)) {
        let pts = [];
        if (Array.isArray(v)) {
          pts = v.map(readPoint).filter(Boolean);
        }
        out[key] = pts.length ? pts : d.map((p) => ({ x: p.x, y: p.y }));
      } else {
        out[key] = readPoint(v) || { x: d.x, y: d.y };
      }
    }
    for (const key of Object.keys(src)) {
      if (!(key in out)) out[key] = src[key];
    }
    return out;
  }

  /* ---------------------------------------------------------- lifecycle API */

  play() {
    if (this.playing) return;
    if (!this.overlay || !this.foodEl) return;
    this.playing = true;
    this._teardownMount();
    this._gen++;
    this._attempt(this._gen);
  }

  stop() {
    const wasActive = this.playing || this._mounted;
    this.playing = false;
    this._gen++;
    if (this._retryRaf) {
      cancelAnimationFrame(this._retryRaf);
      this._retryRaf = 0;
    }
    this._teardownMount();
    if (wasActive && this.fx && typeof this.fx.clear === 'function') {
      try {
        this.fx.clear();
      } catch (err) {
        /* ignore */
      }
    }
  }

  _attempt(gen) {
    if (gen !== this._gen || !this.playing) return;
    if (this._mount(gen)) return;
    this._retryRaf = requestAnimationFrame(() => {
      this._retryRaf = 0;
      this._attempt(gen);
    });
  }

  _mount(gen) {
    if (gen !== this._gen || !this.playing) return false;
    const geo = this._measure();
    if (!geo) return false;
    this._fr = geo.fr;
    this._or = geo.or;
    this._geo = geo;
    this._k = geo.k;

    ensureStyles();
    this._syncMotion();

    const root = document.createElement('div');
    root.className = 'ds-root ds-root--' + this.id;
    root.setAttribute('data-ds', 'root');
    root.setAttribute('data-scene', this.id);
    root.setAttribute('aria-hidden', 'true');
    root.style.opacity = '0';
    this.overlay.appendChild(root);
    this._root = root;
    this._mounted = true;

    this._bindEnv();
    try {
      this.def.setup(this);
    } catch (err) {
      if (typeof console !== 'undefined' && console.error) console.error('[detail-scene ' + this.id + '] setup failed:', err);
    }
    if (gen !== this._gen || !this.playing) return true;

    // Soft entrance of the overlay layer (food itself is already in place).
    const t = gsap.to(root, {
      opacity: 1,
      duration: 0.55,
      ease: 'power2.out',
      onComplete: () => {
        this._anims.delete(t);
      },
    });
    this._anims.add(t);
    return true;
  }

  _teardownMount() {
    if (this._envBound) this._unbindEnv();
    if (this._resizeTimer) {
      clearTimeout(this._resizeTimer);
      this._resizeTimer = 0;
    }
    for (const anim of this._anims) {
      try {
        anim.kill();
      } catch (err) {
        /* ignore */
      }
    }
    this._anims.clear();
    this._restoreFood();
    if (this._root && this._root.parentNode) this._root.parentNode.removeChild(this._root);
    this._root = null;
    this._mounted = false;
    this._fr = null;
    this._or = null;
    this._geo = null;
  }

  _measure() {
    if (!this.foodEl || !this.overlay) return null;
    const fr = getContentRect(this.foodEl);
    if (!fr || fr.width < 8 || fr.height < 8) return null;
    const or = this.overlay.getBoundingClientRect();
    if (!or || or.width < 8 || or.height < 8) return null;
    const sr = this.stage ? this.stage.getBoundingClientRect() : or;
    const k = clamp(fr.width / 700, 0.5, 1.45);
    return { fr, or, sr, k };
  }

  _geoChanged() {
    const g = this._measure();
    if (!g) return false;
    const o = this._geo;
    if (!o) return true;
    const near = (a, b) => Math.abs(a - b) < 1.5;
    return !(
      near(g.fr.left, o.fr.left) &&
      near(g.fr.top, o.fr.top) &&
      near(g.fr.width, o.fr.width) &&
      near(g.fr.height, o.fr.height) &&
      near(g.or.left, o.or.left) &&
      near(g.or.top, o.or.top) &&
      near(g.or.width, o.or.width) &&
      near(g.or.height, o.or.height)
    );
  }

  /* -------------------------------------------------------------- env hooks */

  _bindEnv() {
    if (this._envBound) return;
    this._envBound = true;
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this._onResize, { passive: true });
      window.addEventListener('orientationchange', this._onResize, { passive: true });
      try {
        this._mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        if (this._mq) {
          if (this._mq.addEventListener) this._mq.addEventListener('change', this._onMq);
          else if (this._mq.addListener) this._mq.addListener(this._onMq);
        }
      } catch (err) {
        this._mq = null;
      }
    }
    if (typeof ResizeObserver !== 'undefined') {
      try {
        this._ro = new ResizeObserver(() => this._onResize());
        if (this.foodEl) this._ro.observe(this.foodEl);
        if (this.stage) this._ro.observe(this.stage);
      } catch (err) {
        this._ro = null;
      }
    }
    if (this.foodEl) this.foodEl.addEventListener('load', this._onFoodLoad);
  }

  _unbindEnv() {
    if (!this._envBound) return;
    this._envBound = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this._onResize);
      window.removeEventListener('orientationchange', this._onResize);
    }
    if (this._mq) {
      try {
        if (this._mq.removeEventListener) this._mq.removeEventListener('change', this._onMq);
        else if (this._mq.removeListener) this._mq.removeListener(this._onMq);
      } catch (err) {
        /* ignore */
      }
      this._mq = null;
    }
    if (this._ro) {
      try {
        this._ro.disconnect();
      } catch (err) {
        /* ignore */
      }
      this._ro = null;
    }
    if (this.foodEl) this.foodEl.removeEventListener('load', this._onFoodLoad);
  }

  _onResize() {
    if (!this.playing || !this._mounted) return;
    if (this._resizeTimer) clearTimeout(this._resizeTimer);
    this._resizeTimer = setTimeout(() => {
      this._resizeTimer = 0;
      if (!this.playing || !this._mounted) return;
      if (!this._geoChanged()) return;
      this._remount(true);
    }, 170);
  }

  _onFoodLoad() {
    this._onResize();
  }

  _onMq() {
    if (!this.playing || !this._mounted) {
      this._syncMotion();
      return;
    }
    if (this._resizeTimer) clearTimeout(this._resizeTimer);
    this._resizeTimer = setTimeout(() => {
      this._resizeTimer = 0;
      if (this.playing && this._mounted) this._remount(false);
    }, 140);
  }

  _syncMotion() {
    const rm = prefersReduced();
    this.reduced = rm;
    this.amp = rm ? 0.38 : 1;
  }

  _remount(clearFx) {
    if (!this.playing) return;
    this._teardownMount();
    if (clearFx && this.fx && typeof this.fx.clear === 'function') {
      try {
        this.fx.clear();
      } catch (err) {
        /* ignore */
      }
    }
    this._gen++;
    this._attempt(this._gen);
  }

  /* -------------------------------------------------------------- foodEl ops */

  _ensureFoodSaved() {
    if (this._foodTouched || !this.foodEl) return;
    const st = this.foodEl.style;
    this._foodSaved = {
      transform: st.transform,
      transformOrigin: st.transformOrigin,
      scale: st.scale,
      translate: st.translate,
      rotate: st.rotate,
    };
    this._foodTouched = true;
  }

  _restoreFood() {
    if (!this._foodTouched || !this.foodEl) return;
    const st = this.foodEl.style;
    const saved = this._foodSaved || {};
    const setOrRemove = (prop, cssName, val) => {
      if (val != null && val !== '') st[prop] = val;
      else st.removeProperty(cssName);
    };
    setOrRemove('transform', 'transform', saved.transform);
    setOrRemove('transformOrigin', 'transform-origin', saved.transformOrigin);
    setOrRemove('scale', 'scale', saved.scale);
    setOrRemove('translate', 'translate', saved.translate);
    setOrRemove('rotate', 'rotate', saved.rotate);
    this._foodTouched = false;
    this._foodSaved = null;
  }

  /** Returns foodEl with its inline transform saved for later restoration. */
  food() {
    this._ensureFoodSaved();
    return this.foodEl;
  }

  /** Set foodEl transform-origin (saved/restored with the rest of its transform). */
  foodOrigin(value) {
    this._ensureFoodSaved();
    if (this.foodEl) this.foodEl.style.transformOrigin = value;
    return this;
  }

  /** Tracked tween shortcut (auto-removed from the cleanup set on complete). */
  tween(target, vars = {}) {
    const gen = this._gen;
    const userOnComplete = vars.onComplete;
    const t = gsap.to(target, {
      ...vars,
      onComplete: () => {
        this._anims.delete(t);
        if (gen === this._gen && this.playing && userOnComplete) this._safe(userOnComplete);
      },
    });
    this._anims.add(t);
    return t;
  }

  /** Tracked timeline shortcut. Repeating timelines stay tracked until teardown. */
  timeline(vars = {}) {
    const gen = this._gen;
    const opts = { ...vars };
    const userOnComplete = opts.onComplete;
    const repeating = opts.repeat === -1 || (typeof opts.repeat === 'number' && opts.repeat > 0);
    const tl = gsap.timeline({
      ...opts,
      onComplete: () => {
        if (!repeating) this._anims.delete(tl);
        if (gen === this._gen && this.playing && userOnComplete) this._safe(userOnComplete);
      },
    });
    this._anims.add(tl);
    return tl;
  }

  /** Tracked one-shot delayed call. */
  delay(sec, fn) {
    const gen = this._gen;
    const call = gsap.delayedCall(Math.max(0, sec), () => {
      this._anims.delete(call);
      if (gen !== this._gen || !this.playing) return;
      this._safe(fn);
    });
    this._anims.add(call);
    return call;
  }

  /**
   * Repeating loop: waits minMs..maxMs, runs fn, reschedules. The first call
   * is scheduled (not immediate) unless `immediate` is true.
   */
  every(minMs, maxMs, fn, immediate = false) {
    const gen = this._gen;
    const schedule = () => {
      const wait = Math.max(30, rand(minMs, maxMs));
      const call = gsap.delayedCall(wait / 1000, () => {
        this._anims.delete(call);
        if (gen !== this._gen || !this.playing) return;
        this._safe(fn);
        if (gen === this._gen && this.playing) schedule();
      });
      this._anims.add(call);
    };
    if (immediate) {
      this._safe(fn);
      if (gen === this._gen && this.playing) schedule();
    } else {
      schedule();
    }
  }

  /** Guard a callback so it never runs after stop/remount. */
  guard(fn) {
    const gen = this._gen;
    return (...args) => {
      if (gen !== this._gen || !this.playing) return;
      this._safe(() => fn(...args));
    };
  }

  _safe(fn) {
    try {
      fn();
    } catch (err) {
      if (typeof console !== 'undefined' && console.error) console.error('[detail-scene ' + this.id + ']', err);
    }
  }

  set(target, vars) {
    gsap.set(target, vars);
    return target;
  }

  /** Fire a supported one-shot audio cue for this dish. Never throws. */
  cue(ev) {
    if (!this.playing || !ev) return;
    const audio = this.audio;
    if (!audio || typeof audio.cue !== 'function') return;
    try {
      audio.cue(this.id, ev);
    } catch (err) {
      /* audio must never break the visuals */
    }
  }

  /* --------------------------------------------------------------- DOM util */

  el(tag, cls, styles) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (styles) {
      for (const key of Object.keys(styles)) {
        if (styles[key] != null) node.style[key] = styles[key];
      }
    }
    if (this._root) this._root.appendChild(node);
    return node;
  }

  /** Place a node (px size) with its anchor point at normalized food coords. */
  place(node, ax, ay, w, h, ox = 0.5, oy = 0.5) {
    node.style.width = Math.max(0, w) + 'px';
    node.style.height = Math.max(0, h) + 'px';
    node.style.left = this.px(ax) - w * ox + 'px';
    node.style.top = this.py(ay) - h * oy + 'px';
    return node;
  }

  /**
   * An image clone of the food, masked to a feathered ellipse in normalized
   * image coordinates — used for local physical movement (mint leaf, cut
   * face, wonton bob, bun press, meatball squish). The clone is pixel-aligned
   * to the food's rendered content box, so the mask edge is invisible.
   */
  mkClone(ax, ay, rx, ry, opts = {}) {
    if (!this._root || !this.foodEl) return null;
    const src = this.foodEl.currentSrc || this.foodEl.getAttribute('src') || this.foodEl.src;
    if (!src) return null;
    const img = document.createElement('img');
    img.className = 'ds-clone';
    img.setAttribute('data-ds', 'clone');
    img.alt = '';
    img.setAttribute('aria-hidden', 'true');
    img.draggable = false;
    img.decoding = 'async';
    img.src = src;
    img.style.left = this._fr.left - this._or.left + 'px';
    img.style.top = this._fr.top - this._or.top + 'px';
    img.style.width = this._fr.width + 'px';
    img.style.height = this._fr.height + 'px';
    const solid = opts.solid != null ? opts.solid : 52;
    const feather = opts.feather != null ? opts.feather : 84;
    const mid = (solid + feather) / 2;
    const mask =
      'radial-gradient(ellipse ' +
      (rx * 100).toFixed(2) +
      '% ' +
      (ry * 100).toFixed(2) +
      '% at ' +
      (ax * 100).toFixed(2) +
      '% ' +
      (ay * 100).toFixed(2) +
      '%, #000 ' +
      solid +
      '%, rgba(0,0,0,0.52) ' +
      mid.toFixed(1) +
      '%, rgba(0,0,0,0) ' +
      feather +
      '%)';
    img.style.webkitMaskImage = mask;
    img.style.maskImage = mask;
    const origin = opts.origin || [ax, ay];
    img.style.transformOrigin = (origin[0] * 100).toFixed(2) + '% ' + (origin[1] * 100).toFixed(2) + '%';
    this._root.appendChild(img);
    return img;
  }

  /* ---------------------------------------------------------------- sheen */

  /**
   * Soft highlight sweep region over the food. w/h are fractions of the
   * rendered image box; mask feathers the edges so no rectangle is ever seen.
   */
  sheen(opts = {}) {
    if (!this._root) return null;
    const w = (opts.w != null ? opts.w : 0.66) * this._fr.width;
    const h = (opts.h != null ? opts.h : 0.48) * this._fr.height;
    const ax = opts.ax != null ? opts.ax : 0.5;
    const ay = opts.ay != null ? opts.ay : 0.5;
    const angle = opts.angle != null ? opts.angle : -10;
    const blend = opts.blend || 'screen';
    const opacity = opts.opacity != null ? opts.opacity : 0.9;
    const feather = opts.feather != null ? opts.feather : 84;
    const node = this.el('div', 'ds-sheen ds-sheen--' + blend);
    node.setAttribute('data-ds', 'sheen');
    node.style.width = w + 'px';
    node.style.height = h + 'px';
    node.style.left = this.px(ax) - w / 2 + 'px';
    node.style.top = this.py(ay) - h / 2 + 'px';
    node.style.transform = 'rotate(' + angle + 'deg)';
    node.style.opacity = '0';
    const mask =
      'radial-gradient(ellipse 68% 64% at 50% 50%, #000 28%, rgba(0,0,0,0.68) 54%, rgba(0,0,0,0) ' + feather + '%)';
    node.style.webkitMaskImage = mask;
    node.style.maskImage = mask;
    const bar = document.createElement('i');
    bar.className = 'ds-sheen-bar';
    node.appendChild(bar);
    return { el: node, bar, opacity, tl: null, baseOpacity: opacity };
  }

  /**
   * Run one highlight sweep across a sheen region.
   * opts: { delay, duration, from, to, ease, onStart, onMid, onDone }
   */
  sweepSheen(sh, opts = {}) {
    if (!sh || !sh.el || !sh.bar) return null;
    if (sh.tl) {
      try {
        sh.tl.kill();
      } catch (err) {
        /* ignore */
      }
      sh.tl = null;
    }
    const duration = Math.max(0.4, opts.duration != null ? opts.duration : 2.6);
    const delay = Math.max(0, opts.delay != null ? opts.delay : 0);
    const peak = sh.baseOpacity != null ? sh.baseOpacity : 0.9;
    const from = opts.from != null ? opts.from : -150;
    const to = opts.to != null ? opts.to : 260;
    const tl = this.timeline({
      delay,
      onComplete: () => {
        if (sh.tl === tl) sh.tl = null;
      },
    });
    tl.set(sh.bar, { xPercent: from }, 0);
    tl.set(sh.el, { opacity: 0 }, 0);
    tl.to(sh.bar, { xPercent: to, duration, ease: opts.ease || 'sine.inOut' }, 0);
    tl.to(sh.el, { opacity: peak, duration: Math.min(0.7, duration * 0.32), ease: 'sine.out' }, 0);
    tl.to(sh.el, { opacity: 0, duration: Math.min(0.85, duration * 0.36), ease: 'sine.in' }, Math.max(0.12, duration * 0.64));
    if (opts.onStart) tl.call(this.guard(opts.onStart), null, 0.02);
    if (opts.onMid) tl.call(this.guard(opts.onMid), null, duration * 0.48);
    if (opts.onDone) tl.call(this.guard(opts.onDone), null, duration);
    sh.tl = tl;
    return tl;
  }

  /* ---------------------------------------------------------- particle sugar */

  steamAt(ax, ay, opts = {}) {
    if (!this.fx) return 0;
    const k = this._k;
    const o = opts || {};
    return this.fx.steam(this.vx(ax), this.vy(ay), {
      count: o.count,
      size: (o.size != null ? o.size : 16) * k,
      rise: (o.rise != null ? o.rise : 120) * k,
      drift: (o.drift != null ? o.drift : 18) * k,
      curl: (o.curl != null ? o.curl : 22) * k,
      spread: (o.spread != null ? o.spread : 13) * k,
      life: o.life,
      alpha: o.alpha,
      stagger: o.stagger,
      curlFreq: o.curlFreq,
      color: o.color,
      blend: o.blend,
      delay: o.delay,
    });
  }

  steamFrom(points, opts = {}) {
    const arr = Array.isArray(points) && points.length ? points : [{ x: 0.5, y: 0.12 }];
    const p = pick(arr);
    return this.steamAt(p.x, p.y, opts);
  }

  rippleAt(ax, ay, opts = {}) {
    if (!this.fx) return 0;
    const k = this._k;
    const o = opts || {};
    return this.fx.ripple(this.vx(ax), this.vy(ay), {
      ...o,
      rx: (o.rx != null ? o.rx : 44) * k,
      ratio: o.ratio != null ? o.ratio : 0.36,
      lineWidth: (o.lineWidth != null ? o.lineWidth : 1.7) * k,
    });
  }

  oilAt(ax, ay, opts = {}) {
    if (!this.fx) return 0;
    const k = this._k;
    const o = opts || {};
    return this.fx.oil(this.vx(ax), this.vy(ay), {
      ...o,
      rx: (o.rx != null ? o.rx : 18) * k,
      ry: (o.ry != null ? o.ry : 6.5) * k,
      spread: (o.spread || 0) * k,
      drift: (o.drift || 0) * k,
      rise: (o.rise || 0) * k,
    });
  }

  sparkleAt(ax, ay, opts = {}) {
    if (!this.fx) return 0;
    const k = this._k;
    const o = opts || {};
    return this.fx.sparkle(this.vx(ax), this.vy(ay), {
      ...o,
      size: (o.size != null ? o.size : 8) * k,
      spread: (o.spread != null ? o.spread : 12) * k,
      rise: (o.rise != null ? o.rise : 4) * k,
      drift: (o.drift != null ? o.drift : 6) * k,
    });
  }

  aromaAt(ax, ay, opts = {}) {
    if (!this.fx) return 0;
    const k = this._k;
    const o = opts || {};
    return this.fx.aroma(this.vx(ax), this.vy(ay), {
      ...o,
      size: (o.size != null ? o.size : 2.5) * k,
      spread: (o.spread != null ? o.spread : 14) * k,
      rise: (o.rise != null ? o.rise : 36) * k,
      drift: (o.drift != null ? o.drift : 12) * k,
      curl: (o.curl != null ? o.curl : 8) * k,
    });
  }

  crumbsAt(ax, ay, opts = {}) {
    if (!this.fx) return 0;
    const k = this._k;
    const o = opts || {};
    const out = { ...o };
    if (Array.isArray(o.size)) out.size = [o.size[0] * k, o.size[1] * k];
    else if (o.size != null) out.size = o.size * k;
    else out.size = [2.4 * k, 5.2 * k];
    if (o.floorAt != null) out.floorY = this.vy(o.floorAt);
    delete out.floorAt;
    out.spread = (o.spread != null ? o.spread : 16) * k;
    out.power = (o.power != null ? o.power : 60) * k;
    out.lift = (o.lift != null ? o.lift : 45) * k;
    out.vx = (o.vx || 0) * k;
    out.vy = (o.vy || 0) * k;
    return this.fx.crumbs(this.vx(ax), this.vy(ay), out);
  }

  bubbleAt(ax, ay, opts = {}, popCue = null) {
    if (!this.fx) return 0;
    const k = this._k;
    const o = opts || {};
    const onPop = popCue ? this.guard(() => this.cue(popCue)) : o.onPop ? this.guard(o.onPop) : null;
    return this.fx.bubble(this.vx(ax), this.vy(ay), {
      count: o.count,
      size: (o.size != null ? o.size : 8) * k,
      color: o.color || 'warm',
      ratio: o.ratio != null ? o.ratio : 0.42,
      life: o.life,
      spread: (o.spread != null ? o.spread : 5) * k,
      rise: (o.rise != null ? o.rise : 4) * k,
      alpha: o.alpha,
      stagger: o.stagger,
      delay: o.delay,
      onPop,
    });
  }

  burstAt(ax, ay, opts = {}) {
    if (!this.fx) return 0;
    const k = this._k;
    const o = opts || {};
    return this.fx.burst(this.vx(ax), this.vy(ay), {
      ...o,
      radius: (o.radius != null ? o.radius : 46) * k,
      size: (o.size != null ? o.size : 22) * k,
      spread: (o.spread != null ? o.spread : 10) * k,
      rise: (o.rise != null ? o.rise : 8) * k,
    });
  }

  /**
   * The recurring "bead swells on a tip, detaches, falls, splashes" cycle used
   * by 烤饼 (chili oil), 糊 (amber soup) and 油墩子 (hot oil).
   */
  dripSequence(opts = {}) {
    if (!this.playing || !this._root || !this.fx) return null;
    const k = this._k;
    const from = opts.from || { x: 0.5, y: 0.5 };
    const to = opts.to || { x: from.x, y: clamp(from.y + 0.16, 0.1, 0.98) };
    const d = Math.max(5, (opts.size != null ? opts.size : 13) * k);
    const bead = this.el('div', 'ds-bead ' + (opts.beadClass || 'ds-bead--amber'));
    bead.setAttribute('data-ds', 'bead');
    this.place(bead, from.x, from.y, d, d, 0.5, 0.5);
    this.set(bead, { scale: 0.16, opacity: 0, transformOrigin: '50% 50%' });
    const grow = Math.max(0.35, opts.swell != null ? opts.swell : 1.12);
    const releaseAt = grow + 0.12;
    const dropColor = opts.color || 'amber';
    const cueDrip = opts.cueDrip || null;
    const cuePlop = opts.cuePlop || null;
    const onLand = opts.onLand || null;
    const onRelease = opts.onRelease || null;
    const gen = this._gen;
    const tl = this.timeline();
    tl.to(bead, { scale: 1, opacity: 1, duration: grow * 0.86, ease: 'power2.out' }, 0);
    tl.to(bead, { scaleX: 1.07, scaleY: 0.93, duration: 0.11, ease: 'sine.inOut', yoyo: true, repeat: 1 }, grow * 0.86);
    tl.call(
      this.guard(() => {
        const x = this.vx(from.x);
        const y = this.vy(from.y);
        const tx = this.vx(to.x);
        const ty = this.vy(to.y);
        if (onRelease) this._safe(onRelease);
        this.fx.droplet(x, y, {
          toX: tx,
          toY: ty,
          size: d * 0.58,
          color: dropColor,
          trail: opts.trail != null ? opts.trail : 1,
          stretch: opts.stretch != null ? opts.stretch : 1.1,
          splash: opts.splash != null ? opts.splash : { count: 5, speed: 120 * k, size: Math.max(1.6, 2.2 * k) },
          ripple: opts.ripple != null ? opts.ripple : false,
          onLand: (lx, ly) => {
            if (gen !== this._gen || !this.playing) return;
            if (cuePlop) this.cue(cuePlop);
            if (onLand) this._safe(() => onLand(lx, ly));
          },
        });
        if (cueDrip) this.cue(cueDrip);
      }),
      null,
      releaseAt
    );
    tl.to(bead, { opacity: 0, scale: 0.82, duration: 0.09, ease: 'power1.in' }, releaseAt);
    tl.set(bead, { opacity: 0 }, releaseAt + 0.4);
    return tl;
  }
}

/* ========================================================================== */
/* Per-dish scenes                                                            */
/* ========================================================================== */

const DEFS = {
  /* ------------------------------------------------------------------------
   * 1 · 烤饼 kaobing — warm oven sizzle; chili oil swells at the cut, falls
   * with a thin trail and lands in a tiny splash; sesame crumbs tumble;
   * soft steam curls; slow golden glaze shimmer sweeps the crust.
   * Cues: sizzle, drip, crumb, steam.
   * ---------------------------------------------------------------------- */
  kaobing: {
    setup(s) {
      const a = s.anchors({
        steam: [{ x: 0.42, y: 0.14 }, { x: 0.62, y: 0.11 }, { x: 0.76, y: 0.22 }],
        hero: { x: 0.58, y: 0.48 },
        drip: { x: 0.68, y: 0.62 },
        crumb: { x: 0.74, y: 0.82 },
      });
      const k = s.k;
      const crumbColors = [...(s.dish.ingredients || []), '#e2b877', '#5d7a36'];
      // chili-oil stream: bead swells at the cut face, falls into the painted puddle
      const dripFrom = { x: clamp(a.hero.x + 0.045, 0.5, 0.92), y: clamp(a.hero.y, 0.3, 0.9) };
      const dripTo = { x: clamp(a.drip.x, 0.1, 0.95), y: clamp(a.drip.y, 0.2, 0.97) };
      const crumbEmit = { x: clamp(a.crumb.x - 0.045, 0.5, 0.94), y: clamp(a.crumb.y - 0.075, 0.5, 0.94) };
      const crumbFloor = clamp(a.crumb.y + 0.062, 0.5, 1.04);

      const sheen = s.sheen({ ax: 0.58, ay: 0.4, w: 0.64, h: 0.5, angle: -10, blend: 'soft', opacity: 0.95 });

      let steamToggle = 0;
      const steamBeat = (first = false) => {
        const p = jitter(pick(a.steam), 0.02, 0.015);
        s.steamAt(p.x, p.y, {
          count: 6,
          size: 16,
          rise: 128,
          drift: 18,
          curl: 24,
          alpha: 0.56,
          life: 3.0,
          stagger: 0.13,
        });
        if (first || steamToggle % 2 === 0) s.cue('steam');
        steamToggle++;
      };

      const sizzleBeat = () => {
        s.sweepSheen(sheen, {
          duration: 2.7,
          onStart: () => {
            s.cue('sizzle');
            s.oilAt(0.47, 0.42, { rx: 20, ry: 7, angle: -0.5, life: 1.6, alpha: 0.82 });
            s.oilAt(0.63, 0.36, { rx: 14, ry: 5, angle: -0.35, life: 1.5, alpha: 0.72, delay: 0.5 });
            s.sparkleAt(0.57, 0.31, { count: 2, size: 6.5, color: 'warm', life: 0.85, alpha: 0.78, delay: 0.25 });
            s.sparkleAt(0.43, 0.52, { count: 1, size: 5, color: 'gold', life: 0.75, alpha: 0.62, delay: 0.85 });
          },
        });
      };

      const dripBeat = () => {
        s.cue('crackle');
        s.dripSequence({
          from: dripFrom,
          to: dripTo,
          beadClass: 'ds-bead--chili',
          size: 13,
          swell: 1.1,
          color: 'chili',
          trail: 1.1,
          stretch: 1.15,
          splash: { count: 5, speed: 120 * k, size: 2.3 * k },
          ripple: {
            rx: 22 * k,
            ratio: 0.42,
            rings: 2,
            alpha: 0.55,
            life: 1.05,
            lineWidth: 1.6 * k,
            color: '#d86a36',
            color2: '#ffe3bd',
          },
          cueDrip: 'drip',
          onLand: (x, y) => {
            s.fx.sparkle(x, y - 2 * k, { count: 2, size: 4.5 * k, color: 'gold', life: 0.55, alpha: 0.7, spread: 6 * k });
          },
        });
      };

      const crumbBeat = () => {
        s.crumbsAt(crumbEmit.x, crumbEmit.y, {
          count: randInt(4, 7),
          colors: crumbColors,
          size: [2.2, 5.0],
          spread: 13,
          power: 55,
          lift: 48,
          gravity: 1250,
          floorAt: crumbFloor,
          bounce: 0.45,
          life: 2.0,
          spin: 1.1,
          alpha: 0.95,
        });
        s.crumbsAt(crumbEmit.x - 0.07, crumbEmit.y - 0.11, {
          count: randInt(1, 2),
          colors: ['#3b2b22', '#5d4632', '#e8d3a4'],
          size: [1.6, 2.8],
          spread: 8,
          power: 30,
          lift: 28,
          gravity: 1150,
          floorAt: crumbFloor,
          bounce: 0.4,
          life: 1.9,
          spin: 0.8,
          alpha: 0.9,
          delay: 0.14,
        });
        s.cue('crumb');
      };

      // entrance
      const ent = s.timeline();
      ent.call(s.guard(() => steamBeat(true)), null, 0.1);
      ent.call(s.guard(() => sizzleBeat()), null, 0.55);
      ent.call(s.guard(() => dripBeat()), null, 1.1);
      ent.call(s.guard(() => crumbBeat()), null, 2.85);

      // loops
      s.every(2300, 3100, () => steamBeat());
      s.every(5400, 7200, () => sizzleBeat());
      s.every(4200, 5600, () => dripBeat());
      s.every(4900, 6500, () => crumbBeat());
    },
  },

  /* ------------------------------------------------------------------------
   * 2 · 水晶糕 shuijinggao — weighty elastic jelly wobble, mint-leaf sway via
   * a feathered masked clone, cool glints, ice mist, crystal chime, breathing
   * contact shadow.
   * Cues: chime, wobble, plop.
   * ---------------------------------------------------------------------- */
  shuijinggao: {
    setup(s) {
      const a = s.anchors({
        steam: [{ x: 0.42, y: 0.16 }, { x: 0.58, y: 0.12 }],
        hero: { x: 0.52, y: 0.52 },
        crumb: { x: 0.74, y: 0.82 },
      });
      const k = s.k;

      // breathing contact shadow under the jelly
      const shadow = s.el('div', 'ds-shadow');
      shadow.setAttribute('data-ds', 'shadow');
      s.place(shadow, 0.5, 0.895, 0.6 * s.fr.width, 0.14 * s.fr.height, 0.5, 0.5);
      s.set(shadow, { opacity: 0 });
      s.timeline({ repeat: -1, defaults: { ease: 'sine.inOut' } })
        .to(shadow, { opacity: 0.72, scaleX: 1.035, scaleY: 1.04, duration: 2.9 }, 0)
        .to(shadow, { opacity: 0.5, scaleX: 0.965, scaleY: 0.96, duration: 2.6 }, 2.9)
        .to(shadow, { opacity: 0.64, scaleX: 1.015, scaleY: 1.02, duration: 2.4 }, 5.5)
        .to(shadow, { opacity: 0.56, scaleX: 0.985, scaleY: 0.985, duration: 2.2 }, 7.9);

      // mint leaf: masked clone swaying around the stem
      const mint = s.mkClone(0.175, 0.26, 0.175, 0.205, { origin: [0.3, 0.31], solid: 44, feather: 86 });
      if (mint) {
        s.set(mint, { rotate: 0 });
        s.timeline({ repeat: -1, defaults: { ease: 'sine.inOut' }, delay: 0.5 })
          .to(mint, { rotate: 1.6 * s.amp, duration: 2.5 }, 0)
          .to(mint, { rotate: -1.15 * s.amp, duration: 2.8 }, 2.5)
          .to(mint, { rotate: 0.7 * s.amp, duration: 2.4 }, 5.3)
          .to(mint, { rotate: 0, duration: 2.3 }, 7.7);
      }

      // jelly wobble (damped 3-beat elastic; weighty, not cartoon)
      const wobble = (strength = 1) => {
        const A = strength * s.amp;
        const food = s.food();
        s.foodOrigin('50% 84%');
        const tl = s.timeline();
        tl.to(food, { scaleX: 1 + 0.032 * A, scaleY: 1 - 0.042 * A, skewX: -1.55 * A, skewY: 0.7 * A, duration: 0.16, ease: 'power2.out' }, 0)
          .to(food, { scaleX: 1 - 0.024 * A, scaleY: 1 + 0.03 * A, skewX: 1.25 * A, skewY: -0.52 * A, duration: 0.21, ease: 'power2.inOut' }, 0.16)
          .to(food, { scaleX: 1 + 0.011 * A, scaleY: 1 - 0.013 * A, skewX: -0.52 * A, skewY: 0.22 * A, duration: 0.25, ease: 'power2.inOut' }, 0.37)
          .to(food, { scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, duration: 0.44, ease: 'power2.out' }, 0.62);
        return tl;
      };

      const glints = (strong = false) => {
        const spots = strong
          ? [
              { x: 0.36, y: 0.42, s: 12 },
              { x: 0.58, y: 0.34, s: 10 },
              { x: 0.5, y: 0.56, s: 11 },
              { x: 0.68, y: 0.5, s: 8 },
              { x: 0.4, y: 0.64, s: 7 },
            ]
          : [
              { x: 0.36, y: 0.42, s: 8 },
              { x: 0.58, y: 0.34, s: 7 },
              { x: 0.5, y: 0.56, s: 7 },
              { x: 0.68, y: 0.5, s: 6 },
            ];
        spots.forEach((p, i) => {
          const q = jitter(p, 0.02, 0.02);
          s.sparkleAt(q.x, q.y, {
            count: strong ? 2 : 1,
            size: p.s,
            color: i % 3 === 1 ? 'warm' : 'cool',
            life: strong ? 1.15 : 0.95,
            alpha: strong ? 0.95 : 0.8,
            spread: 7,
            delay: 0.06 * i,
          });
        });
        s.oilAt(0.53, 0.46, {
          rx: strong ? 22 : 15,
          ry: strong ? 7.5 : 5.5,
          angle: -0.55,
          color: '#f4fbf3',
          color2: '#cfe3d6',
          life: strong ? 1.5 : 1.2,
          alpha: strong ? 0.8 : 0.62,
        });
      };

      const mist = () => {
        const p = jitter(pick(a.steam), 0.03, 0.01);
        s.steamAt(p.x, p.y + 0.08, {
          count: 4,
          size: 20,
          rise: 72,
          drift: 22,
          curl: 26,
          alpha: 0.3,
          life: 3.4,
          stagger: 0.18,
          color: 'cool',
        });
        s.aromaAt(p.x, p.y + 0.1, {
          count: 4,
          colors: ['#e9f2ea', '#d6e2d8', '#c9d9d2', '#f7f3e8'],
          size: 2.2,
          rise: 34,
          drift: 18,
          life: 3.6,
          alpha: 0.5,
        });
      };

      let wobbleToggle = 0;
      const wobbleBeat = (strong = false) => {
        wobble(strong ? 1.05 : 0.78);
        s.cue('wobble');
        if (strong || wobbleToggle % 2 === 0) s.delay(0.46, () => s.cue('plop'));
        wobbleToggle++;
      };

      const chimeBeat = () => {
        glints(true);
        s.cue('chime');
      };

      // entrance
      const ent = s.timeline();
      ent.call(s.guard(() => { wobbleBeat(true); }), null, 0.35);
      ent.call(s.guard(() => { mist(); }), null, 0.5);
      ent.call(s.guard(() => { glints(true); }), null, 0.75);
      ent.call(s.guard(() => { s.cue('chime'); }), null, 1.55);
      ent.call(s.guard(() => { glints(false); }), null, 1.9);

      // loops
      s.every(3700, 5200, () => wobbleBeat(false));
      s.every(2000, 2900, () => glints(false));
      s.every(2700, 3600, () => mist());
      s.every(4700, 6400, () => chimeBeat());
    },
  },

  /* ------------------------------------------------------------------------
   * 3 · 鸭头 yatou — dark braise: slow glossy highlight sweep across the meat,
   * rising steam, star-anise/pepper aroma motes, occasional simmer bubble.
   * Cues: steam, bubble, sizzle (very soft).
   * ---------------------------------------------------------------------- */
  yatou: {
    setup(s) {
      const a = s.anchors({
        steam: [{ x: 0.44, y: 0.08 }, { x: 0.6, y: 0.13 }, { x: 0.33, y: 0.2 }],
        hero: { x: 0.58, y: 0.32 },
        crumb: { x: 0.78, y: 0.78 },
      });
      const k = s.k;
      const sheen = s.sheen({ ax: 0.56, ay: 0.36, w: 0.62, h: 0.5, angle: -14, blend: 'screen', opacity: 0.78 });
      const sheenLow = s.sheen({ ax: 0.44, ay: 0.58, w: 0.46, h: 0.36, angle: -10, blend: 'screen', opacity: 0.5 });
      const aromaColors = (s.dish.ingredients || []).concat(['#e2b877', '#b56a3a', '#5c3a22']);

      let steamToggle = 0;
      const steamBeat = (first = false) => {
        const p = jitter(pick(a.steam), 0.025, 0.015);
        s.steamAt(p.x, p.y + 0.02, {
          count: 7,
          size: 18,
          rise: 140,
          drift: 20,
          curl: 28,
          alpha: 0.52,
          life: 3.3,
          stagger: 0.15,
        });
        if (first || steamToggle % 2 === 0) s.cue('steam');
        steamToggle++;
      };

      const glossBeat = () => {
        s.sweepSheen(sheen, {
          duration: 2.9,
          ease: 'sine.inOut',
          onStart: () => {
            s.cue('sizzle');
            s.oilAt(a.hero.x - 0.02, a.hero.y + 0.02, { rx: 30, ry: 9, angle: -0.52, color: '#fff1cf', color2: '#dfa45c', life: 1.9, alpha: 0.86 });
            s.oilAt(0.46, 0.55, { rx: 18, ry: 6, angle: -0.4, color: '#ffedc8', color2: '#c98a48', life: 1.7, alpha: 0.7, delay: 0.5 });
            s.sparkleAt(a.hero.x + 0.02, a.hero.y - 0.03, { count: 2, size: 6, color: 'warm', life: 0.9, alpha: 0.72, delay: 0.3 });
          },
          onMid: () => {
            s.sweepSheen(sheenLow, { duration: 1.7, delay: 0.05 });
          },
        });
      };

      const aromaBeat = () => {
        const p = jitter({ x: a.hero.x - 0.06, y: a.hero.y + 0.0 }, 0.2, 0.1);
        s.aromaAt(p.x, p.y, {
          count: randInt(4, 7),
          colors: aromaColors,
          size: 2.5,
          rise: 58,
          drift: 16,
          curl: 10,
          life: 3.8,
          alpha: 0.58,
          stagger: 0.2,
          spread: 20,
        });
      };

      const bubbleBeat = () => {
        const points = [
          { x: 0.46, y: 0.68 },
          { x: 0.6, y: 0.66 },
          { x: 0.5, y: 0.74 },
          { x: 0.36, y: 0.72 },
        ];
        const p = jitter(pick(points), 0.03, 0.02);
        s.bubbleAt(p.x, p.y, { count: randInt(1, 2), size: 7.5, color: 'warm', ratio: 0.46, life: 1.15, stagger: 0.24, alpha: 0.9 }, 'bubble');
      };

      const sloshBeat = () => {
        s.cue('slosh');
        s.oilAt(a.hero.x + 0.02, a.hero.y + 0.16, { rx: 26, ry: 8, angle: -0.45, color: '#fff0d0', color2: '#d99a52', life: 1.7, alpha: 0.7 });
        s.steamAt(a.hero.x, a.hero.y - 0.08, { count: 3, size: 13, rise: 58, drift: 10, curl: 16, alpha: 0.34, life: 2.4, stagger: 0.12, spread: 12 });
      };
      const sniffBeat = () => {
        s.cue('sniff');
        s.aromaAt(a.hero.x - 0.02, a.hero.y + 0.02, { count: 5, colors: aromaColors, size: 2.8, rise: 34, drift: 9, curl: 8, life: 2.6, alpha: 0.64, stagger: 0.16, spread: 16 });
        s.sparkleAt(a.hero.x + 0.01, a.hero.y - 0.02, { count: 1, size: 5.5, color: 'warm', life: 0.9, alpha: 0.62, delay: 0.2 });
      };

      // entrance
      const ent = s.timeline();
      ent.call(s.guard(() => { steamBeat(true); }), null, 0.12);
      ent.call(s.guard(() => { glossBeat(); }), null, 0.6);
      ent.call(s.guard(() => { aromaBeat(); }), null, 1.2);
      ent.call(s.guard(() => { bubbleBeat(); }), null, 1.9);
      ent.call(s.guard(() => { sloshBeat(); }), null, 2.6);
      ent.call(s.guard(() => { sniffBeat(); }), null, 3.7);

      // loops
      s.every(2300, 3100, () => steamBeat());
      s.every(5400, 7200, () => glossBeat());
      s.every(2500, 3500, () => aromaBeat());
      s.every(4100, 5600, () => bubbleBeat());
      s.every(4800, 6600, () => sloshBeat());
      s.every(7000, 9600, () => sniffBeat());
    },
  },

  /* ------------------------------------------------------------------------
   * 4 · 发糕 fagao — airy sponge: soft pillowy steam, gentle breathing squish,
   * tiny pale crumbs, warm porous dust motes.
   * Cues: steam, squish, crumb.
   * ---------------------------------------------------------------------- */
  fagao: {
    setup(s) {
      const a = s.anchors({
        steam: [{ x: 0.46, y: 0.1 }, { x: 0.6, y: 0.16 }, { x: 0.34, y: 0.22 }],
        hero: { x: 0.5, y: 0.56 },
        crumb: { x: 0.72, y: 0.86 },
      });
      const k = s.k;
      const crumbColors = ['#fbf6ec', '#f4ead7', '#e6d3b2', '#c8a26e', '#ecd9ba'];
      const crumbEmit = { x: clamp(a.crumb.x - 0.085, 0.5, 0.92), y: clamp(a.crumb.y - 0.105, 0.55, 0.94) };
      const crumbFloor = clamp(a.crumb.y + 0.06, 0.5, 1.05);

      let steamToggle = 0;
      const steamBeat = (first = false) => {
        const p = jitter(pick(a.steam), 0.025, 0.015);
        s.steamAt(p.x, p.y, {
          count: 6,
          size: 20,
          rise: 152,
          drift: 18,
          curl: 28,
          alpha: 0.54,
          life: 3.2,
          stagger: 0.14,
        });
        if (first || steamToggle % 2 === 0) s.cue('steam');
        steamToggle++;
      };

      const press = (strength = 1) => {
        const A = strength * s.amp;
        const food = s.food();
        s.foodOrigin('50% 86%');
        const tl = s.timeline();
        tl.to(food, { scaleY: 1 - 0.015 * A, scaleX: 1 + 0.008 * A, duration: 0.5, ease: 'sine.inOut' }, 0)
          .to(food, { scaleY: 1 + 0.006 * A, scaleX: 1 - 0.003 * A, duration: 0.3, ease: 'sine.inOut' }, 0.5)
          .to(food, { scaleY: 1, scaleX: 1, duration: 0.55, ease: 'power2.out' }, 0.8);
        return tl;
      };

      const squishBeat = () => {
        press(1);
        s.cue('squish');
        const p = jitter(pick(a.steam), 0.03, 0.01);
        s.steamAt(p.x, p.y + 0.06, { count: 3, size: 15, rise: 80, alpha: 0.42, life: 2.4, stagger: 0.12 });
      };

      const crumbBeat = () => {
        const p = jitter(crumbEmit, 0.05, 0.02);
        s.crumbsAt(p.x, p.y, {
          count: randInt(3, 5),
          colors: crumbColors,
          size: [2.2, 4.6],
          spread: 12,
          power: 42,
          lift: 36,
          gravity: 1150,
          floorAt: crumbFloor,
          bounce: 0.42,
          life: 2.1,
          spin: 1,
          alpha: 0.92,
        });
        s.cue('crumb');
      };

      const dustBeat = () => {
        const p = jitter({ x: a.hero.x, y: a.hero.y - 0.12 }, 0.2, 0.12);
        s.aromaAt(p.x, p.y, {
          count: randInt(5, 8),
          colors: ['#f4ead7', '#ead9ba', '#e8d6b5', '#d8bd92', '#fbf6ec'],
          size: 2.5,
          rise: 46,
          drift: 16,
          curl: 10,
          life: 4.0,
          alpha: 0.52,
          stagger: 0.22,
          spread: 18,
        });
      };

      const glintBeat = () => {
        s.sparkleAt(0.42 + rand(-0.06, 0.06), 0.4 + rand(-0.05, 0.05), { count: 1, size: 6, color: 'warm', life: 0.9, alpha: 0.6 });
        s.oilAt(0.52, 0.42, { rx: 16, ry: 5, angle: -0.4, color: '#fff8ea', color2: '#ecd3a8', life: 1.4, alpha: 0.55 });
      };

      // entrance
      const ent = s.timeline();
      ent.call(s.guard(() => { steamBeat(true); }), null, 0.1);
      ent.call(s.guard(() => { press(1.2); s.cue('squish'); }), null, 0.85);
      ent.call(s.guard(() => { dustBeat(); }), null, 1.4);
      ent.call(s.guard(() => { crumbBeat(); }), null, 2.3);

      // loops
      s.every(2300, 3100, () => steamBeat());
      s.every(4400, 6200, () => squishBeat());
      s.every(5000, 6800, () => crumbBeat());
      s.every(2600, 3700, () => dustBeat());
      s.every(4700, 6300, () => glintBeat());
    },
  },

  /* ------------------------------------------------------------------------
   * 5 · 葱花肉 conghuarou — crisp: crumbs tumble and bounce from the edge,
   * scallion flecks, hot sizzle shimmer, steam curls, delicate crust ticks.
   * Cues: crackle, crumb, sizzle, steam.
   * ---------------------------------------------------------------------- */
  conghuarou: {
    setup(s) {
      const a = s.anchors({
        steam: [{ x: 0.38, y: 0.12 }, { x: 0.58, y: 0.1 }],
        hero: { x: 0.55, y: 0.62 },
        crumb: { x: 0.72, y: 0.82 },
      });
      const k = s.k;
      const crumbColors = ['#c58a46', '#8f5529', '#e2b877', '#7a4423', '#e9c083', '#5f7a36'];
      const crumbEmit = { x: clamp(a.crumb.x - 0.12, 0.5, 0.94), y: clamp(a.crumb.y - 0.08, 0.55, 0.94) };
      const crumbFloor = clamp(a.crumb.y + 0.05, 0.5, 1.04);
      const sheen = s.sheen({ ax: 0.52, ay: 0.46, w: 0.64, h: 0.46, angle: -9, blend: 'soft', opacity: 0.85 });

      let steamToggle = 0;
      const steamBeat = (first = false) => {
        const p = jitter(pick(a.steam), 0.025, 0.015);
        s.steamAt(p.x, p.y, {
          count: 6,
          size: 15,
          rise: 118,
          drift: 18,
          curl: 24,
          alpha: 0.5,
          life: 3.0,
          stagger: 0.14,
        });
        if (first || steamToggle % 2 === 0) s.cue('steam');
        steamToggle++;
      };

      const crumbBeat = () => {
        const p = jitter(crumbEmit, 0.045, 0.02);
        s.crumbsAt(p.x, p.y, {
          count: randInt(5, 8),
          colors: crumbColors,
          size: [2.2, 5.2],
          spread: 14,
          power: 66,
          lift: 55,
          gravity: 1300,
          floorAt: crumbFloor,
          bounce: 0.48,
          life: 2.1,
          spin: 1.25,
          alpha: 0.96,
        });
        s.crumbsAt(a.hero.x + rand(-0.04, 0.04), a.hero.y + rand(-0.02, 0.04), {
          count: randInt(1, 3),
          colors: ['#5f7a36', '#7d9a4a', '#e2b877', '#c58a46'],
          size: [1.8, 3.6],
          spread: 8,
          power: 30,
          lift: 26,
          gravity: 1050,
          floorAt: crumbFloor,
          bounce: 0.38,
          life: 1.9,
          spin: 0.9,
          alpha: 0.9,
          delay: 0.12,
        });
        s.cue('crumb');
      };

      const fleckBeat = () => {
        const p = jitter({ x: 0.44, y: 0.36 }, 0.1, 0.06);
        s.crumbsAt(p.x, p.y, {
          count: randInt(2, 3),
          colors: ['#5f7a36', '#7d9a4a', '#93ac5c'],
          size: [1.5, 3.0],
          spread: 10,
          power: 24,
          lift: 18,
          gravity: 720,
          floorAt: crumbFloor,
          bounce: 0.3,
          life: 2.6,
          spin: 0.7,
          alpha: 0.88,
          delay: 0.1,
        });
      };

      const sizzleBeat = () => {
        s.sweepSheen(sheen, {
          duration: 2.2,
          onStart: () => {
            s.cue('sizzle');
            s.oilAt(0.48, 0.4, { rx: 18, ry: 6, angle: -0.45, life: 1.5, alpha: 0.76 });
            s.oilAt(0.62, 0.52, { rx: 15, ry: 5, angle: -0.3, life: 1.4, alpha: 0.68, delay: 0.35 });
            s.sparkleAt(0.56, 0.34, { count: 2, size: 5.5, color: 'warm', life: 0.8, alpha: 0.68, delay: 0.2 });
          },
        });
      };

      const crackleBeat = () => {
        const p = jitter({ x: 0.58, y: 0.36 }, 0.12, 0.08);
        s.sparkleAt(p.x, p.y, { count: 2, size: 8.5, color: 'gold', life: 0.7, alpha: 0.92, spread: 8, delay: 0.02 });
        s.sparkleAt(p.x + 0.02, p.y + 0.01, { count: 1, size: 6, color: 'warm', life: 0.6, alpha: 0.8, delay: 0.14 });
        s.crumbsAt(p.x + 0.02, p.y + 0.06, {
          count: randInt(2, 4),
          colors: ['#c58a46', '#e2b877', '#8f5529', '#e9c083'],
          size: [1.8, 3.8],
          spread: 8,
          power: 46,
          lift: 40,
          gravity: 1250,
          floorAt: crumbFloor,
          bounce: 0.44,
          life: 1.9,
          spin: 1.3,
          alpha: 0.95,
        });
        s.cue('crackle');
      };

      // entrance
      const ent = s.timeline();
      ent.call(s.guard(() => { steamBeat(true); }), null, 0.1);
      ent.call(s.guard(() => { crackleBeat(); }), null, 0.55);
      ent.call(s.guard(() => { crumbBeat(); }), null, 1.35);
      ent.call(s.guard(() => { sizzleBeat(); }), null, 2.05);

      // loops
      s.every(2300, 3100, () => steamBeat());
      s.every(4300, 5500, () => crumbBeat());
      s.every(5400, 7200, () => sizzleBeat());
      s.every(6300, 8200, () => crackleBeat());
      s.every(3300, 4600, () => fleckBeat());
    },
  },

  /* ------------------------------------------------------------------------
   * 6 · 糊 hu — thick slow soup: strong slow steam, amber droplets swell at
   * the spoon tip and fall into the bowl with concentric ripples, grease and
   * scallion glints, occasional bubble. Drip cycle ~2.8-4 s.
   * Cues: drip, plop, bubble, steam.
   * ---------------------------------------------------------------------- */
  hu: {
    setup(s) {
      const a = s.anchors({
        steam: [{ x: 0.48, y: 0.12 }, { x: 0.64, y: 0.18 }, { x: 0.56, y: 0.06 }],
        hero: { x: 0.56, y: 0.39 },
        drip: { x: 0.565, y: 0.4 },
        crumb: { x: 0.68, y: 0.76 },
      });
      const k = s.k;
      // soup surface centre and the point under the spoon drip where the bead lands
      const soupC = { x: clamp(a.hero.x - 0.1, 0.35, 0.65), y: clamp(a.hero.y + 0.11, 0.44, 0.64) };
      const dripTo = { x: clamp(a.drip.x - 0.028, 0.35, 0.72), y: clamp(a.drip.y + 0.072, 0.44, 0.7) };
      const scallion = ['#5d7a36', '#7d9a4a', '#93ac5c', '#6f8a3f'];
      const grease = ['#f1dcae', '#e8c98c', '#fff1d0'];

      let steamToggle = 0;
      const steamBeat = (first = false) => {
        const p = jitter(pick(a.steam), 0.03, 0.015);
        s.steamAt(p.x, p.y, {
          count: 7,
          size: 21,
          rise: 158,
          drift: 20,
          curl: 30,
          alpha: 0.56,
          life: 3.5,
          stagger: 0.16,
        });
        if (first || steamToggle % 2 === 0) s.cue('steam');
        steamToggle++;
      };

      const dripBeat = () => {
        s.dripSequence({
          from: a.drip,
          to: dripTo,
          beadClass: 'ds-bead--amber',
          size: 13,
          swell: 1.12,
          color: 'amber',
          trail: 1.25,
          stretch: 1.25,
          splash: { count: 5, speed: 95 * k, size: 2.4 * k },
          ripple: {
            rx: 42 * k,
            ratio: 0.36,
            rings: 3,
            alpha: 0.82,
            life: 1.4,
            lineWidth: 1.9 * k,
            color: '#fff3d6',
            color2: '#fffdf4',
          },
          cueDrip: 'drip',
          cuePlop: 'plop',
          onLand: (x, y) => {
            s.fx && s.fx.oil(x, y, { rx: 16 * k, ry: 5 * k, angle: -0.4, life: 1.2, alpha: 0.72, color: '#fff3d6', color2: '#dc9f52', delay: 0.02 });
            s.delay(0.18, () => {
              s.fx && s.fx.ripple(x, y, { rx: 27 * k, ratio: 0.36, rings: 2, alpha: 0.5, life: 1.2, lineWidth: 1.5 * k, color: '#fff3d6', color2: '#fffdf4', stagger: 0.15 });
            });
          },
        });
      };

      const surfaceBeat = () => {
        const p = { x: soupC.x + rand(-0.14, 0.14), y: soupC.y + rand(-0.07, 0.07) };
        s.rippleAt(p.x, p.y, {
          rx: rand(22, 40),
          ratio: 0.36,
          rings: 2,
          alpha: 0.44,
          life: 1.5,
          lineWidth: 1.5,
          color: '#fff0d0',
          color2: '#fffbf0',
          stagger: 0.16,
        });
      };

      const glintBeat = () => {
        const p1 = { x: soupC.x + rand(-0.15, 0.15), y: soupC.y + rand(-0.06, 0.06) };
        const p2 = { x: soupC.x + rand(-0.16, 0.16), y: soupC.y + rand(-0.06, 0.06) };
        s.oilAt(p1.x, p1.y, { rx: rand(13, 22), ry: rand(4.5, 7), angle: rand(-0.7, -0.2), color: '#fff4d6', color2: '#dfa458', life: 1.4, alpha: 0.8 });
        s.oilAt(p2.x, p2.y, { rx: rand(9, 15), ry: rand(3.5, 5.5), angle: rand(-0.7, -0.2), color: '#fff8e4', color2: '#e8b56a', life: 1.3, alpha: 0.68, delay: 0.35 });
        if (Math.random() < 0.55) s.sparkleAt(p1.x, p1.y, { count: 1, size: 5.5, color: 'warm', life: 0.8, alpha: 0.66, delay: 0.15 });
      };

      const fleckBeat = () => {
        const p = { x: soupC.x + rand(-0.16, 0.16), y: soupC.y + rand(-0.08, 0.08) };
        s.aromaAt(p.x, p.y, {
          count: randInt(4, 6),
          colors: Math.random() < 0.4 ? grease : scallion,
          size: 2.8,
          rise: 8,
          drift: 18,
          curl: 9,
          life: 4.4,
          alpha: 0.58,
          stagger: 0.24,
          spread: 16,
        });
      };

      const bubbleBeat = () => {
        const p = { x: soupC.x + rand(-0.2, 0.2), y: soupC.y + rand(-0.1, 0.1) };
        s.bubbleAt(p.x, p.y, { count: randInt(1, 2), size: 8.5, color: 'warm', ratio: 0.38, life: 1.2, stagger: 0.26, alpha: 0.92, rise: 2 }, 'bubble');
      };

      const sipBeat = () => {
        s.steamAt(0.55, 0.16, { count: 6, size: 20, rise: 130, drift: -16, curl: 26, alpha: 0.5, life: 3.2, stagger: 0.14 });
        s.rippleAt(soupC.x, soupC.y, { rx: 30, ratio: 0.36, rings: 2, alpha: 0.5, life: 1.4, lineWidth: 1.6, color: '#fff1d2', color2: '#fffbf0', stagger: 0.16 });
        s.oilAt(0.58, 0.38, { rx: 17, ry: 6, angle: -0.45, color: '#fff4d6', color2: '#dfa458', life: 1.3, alpha: 0.72 });
        s.delay(0.16, () => s.cue('slurp'));
      };

      // entrance
      const ent = s.timeline();
      ent.call(s.guard(() => { steamBeat(true); }), null, 0.1);
      ent.call(s.guard(() => { surfaceBeat(); }), null, 0.65);
      ent.call(s.guard(() => { glintBeat(); }), null, 0.95);
      ent.call(s.guard(() => { dripBeat(); }), null, 1.1);
      ent.call(s.guard(() => { fleckBeat(); }), null, 1.5);
      ent.call(s.guard(() => { sipBeat(); }), null, 4.2);

      // loops
      s.every(1900, 2600, () => steamBeat());
      s.every(2900, 3900, () => dripBeat());
      s.every(2600, 3600, () => surfaceBeat());
      s.every(2200, 3000, () => glintBeat());
      s.every(2500, 3400, () => fleckBeat());
      s.every(4200, 5800, () => bubbleBeat());
      s.every(5600, 7400, () => sipBeat());
    },
  },

  /* ------------------------------------------------------------------------
   * 7 · dua肠 duachang — glossy sticky sausage: slow oil sheen sweep, steam,
   * local sticky press/wobble of the cut face (masked clone), sesame/rice
   * flecks. Cues: sizzle, wobble, steam, crumb.
   * ---------------------------------------------------------------------- */
  duachang: {
    setup(s) {
      const a = s.anchors({
        steam: [{ x: 0.54, y: 0.1 }, { x: 0.7, y: 0.16 }],
        hero: { x: 0.39, y: 0.74 },
        crumb: { x: 0.78, y: 0.85 },
        bite: { x: 0.38, y: 0.76 },
      });
      const k = s.k;
      // cut face centre (front-left sausage), paper line under it and the right-hand crumb pile
      const cut = { x: clamp(a.hero.x + 0.005, 0.12, 0.88), y: clamp(a.hero.y - 0.03, 0.2, 0.93) };
      const crumbFloor = clamp(a.crumb.y + 0.04, 0.5, 1.03);
      const cutFloor = clamp(cut.y + 0.13, 0.5, 1.02);
      const sheen = s.sheen({ ax: 0.62, ay: 0.38, w: 0.6, h: 0.46, angle: -12, blend: 'screen', opacity: 0.82 });
      const cutFace = s.mkClone(cut.x, cut.y, 0.135, 0.175, { origin: [cut.x, cut.y + 0.015], solid: 44, feather: 86 });

      let steamToggle = 0;
      const steamBeat = (first = false) => {
        const p = jitter(pick(a.steam), 0.025, 0.015);
        s.steamAt(p.x, p.y, {
          count: 6,
          size: 17,
          rise: 135,
          drift: 18,
          curl: 26,
          alpha: 0.52,
          life: 3.2,
          stagger: 0.15,
        });
        if (first || steamToggle % 2 === 0) s.cue('steam');
        steamToggle++;
      };

      const press = (strength = 1) => {
        if (!cutFace) return;
        const A = strength * s.amp;
        const tl = s.timeline();
        tl.to(cutFace, { scaleY: 1 - 0.058 * A, scaleX: 1 + 0.032 * A, skewX: 2.2 * A, y: 1.8 * k * A, duration: 0.17, ease: 'power2.out' }, 0)
          .to(cutFace, { scaleY: 1 + 0.022 * A, scaleX: 1 - 0.012 * A, skewX: -0.95 * A, y: -0.6 * k * A, duration: 0.22, ease: 'power2.inOut' }, 0.17)
          .to(cutFace, { scaleY: 1 - 0.008 * A, scaleX: 1 + 0.004 * A, skewX: 0.36 * A, y: 0.22 * k * A, duration: 0.22, ease: 'power2.inOut' }, 0.39)
          .to(cutFace, { scaleY: 1, scaleX: 1, skewX: 0, y: 0, duration: 0.42, ease: 'power2.out' }, 0.61);
      };

      const pressBeat = () => {
        press(1);
        s.cue('snap');
        s.delay(0.08, () => s.cue('wobble'));
        s.oilAt(cut.x, cut.y + 0.015, { rx: 22, ry: 8, angle: -0.5, color: '#fff0cc', color2: '#e3a45c', life: 1.5, alpha: 0.86 });
        s.sparkleAt(cut.x + 0.01, cut.y - 0.02, { count: 2, size: 6.5, color: 'warm', life: 0.8, alpha: 0.78, delay: 0.05 });
      };

      const glossBeat = () => {
        s.sweepSheen(sheen, {
          duration: 2.7,
          onStart: () => {
            s.cue('sizzle');
            s.oilAt(0.6, 0.24, { rx: 26, ry: 8, angle: -0.5, color: '#fff2d2', color2: '#dfa45c', life: 1.8, alpha: 0.86 });
            s.oilAt(0.74, 0.36, { rx: 17, ry: 6, angle: -0.35, color: '#fff0cc', color2: '#d99a52', life: 1.6, alpha: 0.72, delay: 0.45 });
            s.oilAt(0.55, 0.56, { rx: 14, ry: 5, angle: -0.4, color: '#ffefc8', color2: '#c98a44', life: 1.5, alpha: 0.62, delay: 0.8 });
            s.sparkleAt(0.64, 0.26, { count: 2, size: 6, color: 'warm', life: 0.85, alpha: 0.7, delay: 0.3 });
          },
        });
      };

      const fleckBeat = () => {
        s.crumbsAt(cut.x + 0.025, cut.y + 0.055, {
          count: randInt(3, 5),
          colors: ['#e0b07b', '#d9c19a', '#f0e0c0', '#b3562a', '#8e3d1d', '#d9b27c'],
          size: [1.8, 4.0],
          spread: 10,
          power: 40,
          lift: 34,
          gravity: 1200,
          floorAt: cutFloor,
          bounce: 0.42,
          life: 2.0,
          spin: 1.15,
          alpha: 0.92,
        });
        s.crumbsAt(a.crumb.x, a.crumb.y, {
          count: randInt(2, 4),
          colors: ['#d9c19a', '#e0b07b', '#f0e0c0', '#b3562a'],
          size: [1.8, 3.6],
          spread: 10,
          power: 42,
          lift: 32,
          gravity: 1180,
          floorAt: crumbFloor,
          bounce: 0.4,
          life: 1.9,
          spin: 1.0,
          alpha: 0.9,
          delay: 0.12,
        });
        s.cue('crumb');
      };

      // entrance
      const ent = s.timeline();
      ent.call(s.guard(() => { steamBeat(true); }), null, 0.1);
      ent.call(s.guard(() => { glossBeat(); }), null, 0.55);
      ent.call(s.guard(() => { pressBeat(); }), null, 1.35);
      ent.call(s.guard(() => { fleckBeat(); }), null, 2.25);

      // loops
      s.every(2300, 3100, () => steamBeat());
      s.every(5100, 6700, () => glossBeat());
      s.every(5600, 7400, () => pressBeat());
      s.every(4600, 6100, () => fleckBeat());
    },
  },

  /* ------------------------------------------------------------------------
   * 8 · 清朝馄饨 huntun — delicate broth: concentric ripples, gentle steam, a
   * wonton "bob" via a masked local clone, one spoon clink, scallion drift and
   * pale glints. Cues: spoon, bubble, steam, chime.
   * ---------------------------------------------------------------------- */
  huntun: {
    setup(s) {
      const a = s.anchors({
        steam: [{ x: 0.48, y: 0.06 }, { x: 0.64, y: 0.12 }, { x: 0.38, y: 0.1 }],
        hero: { x: 0.52, y: 0.55 },
        drip: { x: 0.54, y: 0.46 },
        crumb: { x: 0.68, y: 0.76 },
      });
      const k = s.k;
      // broth centre, ceramic spoon (handle/neck) and the wonton that gently bobs
      const soupC = { x: clamp(a.hero.x - 0.04, 0.4, 0.65), y: clamp(a.hero.y - 0.03, 0.42, 0.65) };
      const spoon = { x: clamp(a.hero.x - 0.18, 0.28, 0.52), y: clamp(a.hero.y - 0.385, 0.12, 0.32) };
      const bobC = { x: clamp(a.hero.x + 0.01, 0.42, 0.72), y: clamp(a.hero.y + 0.015, 0.42, 0.74) };
      const bob = s.mkClone(bobC.x, bobC.y, 0.095, 0.105, { origin: [bobC.x, bobC.y + 0.05], solid: 42, feather: 86 });
      const scallion = ['#5d7a36', '#7d9a4a', '#93ac5c', '#6f8a3f'];
      const pale = ['#fff4da', '#f6e7c4', '#e8d3a8'];

      let steamToggle = 0;
      const steamBeat = (first = false) => {
        const p = jitter(pick(a.steam), 0.03, 0.012);
        s.steamAt(p.x, p.y, {
          count: 6,
          size: 16,
          rise: 132,
          drift: 20,
          curl: 26,
          alpha: 0.46,
          life: 3.2,
          stagger: 0.16,
        });
        if (first || steamToggle % 2 === 0) s.cue('steam');
        steamToggle++;
      };

      const rippleBeat = () => {
        const p = { x: soupC.x + rand(-0.15, 0.15), y: soupC.y + rand(-0.1, 0.1) };
        s.rippleAt(p.x, p.y, {
          rx: rand(20, 38),
          ratio: 0.36,
          rings: randInt(2, 3),
          alpha: 0.62,
          life: 1.55,
          lineWidth: 1.7,
          color: '#fff6e2',
          color2: '#fffdf6',
          stagger: 0.17,
        });
      };

      const shimmerBeat = () => {
        const p1 = { x: soupC.x + rand(-0.16, 0.16), y: soupC.y + rand(-0.08, 0.08) };
        const p2 = { x: soupC.x + rand(-0.16, 0.16), y: soupC.y + rand(-0.08, 0.08) };
        s.oilAt(p1.x, p1.y, { rx: rand(13, 21), ry: rand(4.5, 6.5), angle: rand(-0.6, -0.2), color: '#fff7e4', color2: '#e6c48c', life: 1.5, alpha: 0.74 });
        s.oilAt(p2.x, p2.y, { rx: rand(9, 14), ry: rand(3.5, 5), angle: rand(-0.6, -0.2), color: '#fff9ea', color2: '#ecd2a0', life: 1.4, alpha: 0.62, delay: 0.4 });
        if (Math.random() < 0.6) s.sparkleAt(p1.x, p1.y, { count: 1, size: 5, color: Math.random() < 0.5 ? 'cool' : 'warm', life: 0.8, alpha: 0.6, delay: 0.18 });
      };

      const scallionBeat = () => {
        const p = { x: soupC.x + rand(-0.16, 0.16), y: soupC.y + rand(-0.1, 0.1) };
        s.aromaAt(p.x, p.y, {
          count: randInt(4, 6),
          colors: Math.random() < 0.3 ? pale : scallion,
          size: 2.7,
          rise: 8,
          drift: 16,
          curl: 10,
          life: 4.6,
          alpha: 0.56,
          stagger: 0.24,
          spread: 16,
        });
      };

      const bubbleBeat = () => {
        const p = { x: soupC.x + rand(-0.19, 0.19), y: soupC.y + rand(-0.13, 0.12) };
        s.bubbleAt(p.x, p.y, { count: randInt(1, 2), size: 7.5, color: 'warm', ratio: 0.38, life: 1.15, stagger: 0.24, alpha: 0.9, rise: 2 }, 'bubble');
      };

      const chimeBeat = () => {
        const p = { x: soupC.x + rand(-0.1, 0.1), y: soupC.y + rand(-0.08, 0.06) };
        s.sparkleAt(p.x, p.y, { count: 3, size: 9, color: 'cool', life: 1.1, alpha: 0.88, spread: 18, stagger: 0.12 });
        s.sparkleAt(p.x + 0.06, p.y - 0.04, { count: 2, size: 6.5, color: 'warm', life: 0.95, alpha: 0.8, spread: 12, delay: 0.25 });
        s.oilAt(spoon.x, spoon.y, { rx: 18, ry: 6, angle: -0.5, color: '#fff8e8', color2: '#e9c78e', life: 1.4, alpha: 0.7 });
        s.cue('chime');
      };

      const spoonClink = () => {
        s.cue('spoon');
        s.sparkleAt(spoon.x, spoon.y, { count: 3, size: 10, color: 'warm', life: 0.9, alpha: 0.92, spread: 8 });
        s.sparkleAt(spoon.x + 0.02, spoon.y + 0.01, { count: 2, size: 7, color: 'cool', life: 0.95, alpha: 0.8, spread: 6, delay: 0.12 });
        s.oilAt(spoon.x, spoon.y + 0.02, { rx: 20, ry: 7, angle: -0.55, color: '#fffaf0', color2: '#d9c9a8', life: 1.5, alpha: 0.8 });
        s.rippleAt(spoon.x + 0.03, spoon.y + 0.09, {
          rx: 34,
          ratio: 0.36,
          rings: 3,
          alpha: 0.62,
          life: 1.5,
          lineWidth: 1.8,
          color: '#fff6e2',
          color2: '#fffdf6',
          stagger: 0.18,
        });
      };

      const bobBeat = () => {
        if (bob) {
          const tl = s.timeline();
          tl.to(bob, { y: -2.6 * k * s.amp, rotate: 1.3 * s.amp, scale: 1 + 0.018 * s.amp, duration: 1.05, ease: 'sine.inOut' }, 0)
            .to(bob, { y: 0.9 * k * s.amp, rotate: -0.5 * s.amp, scale: 1, duration: 0.8, ease: 'sine.inOut' }, 1.05)
            .to(bob, { y: 0, rotate: 0, duration: 0.7, ease: 'sine.out' }, 1.85);
        }
        s.rippleAt(bobC.x, bobC.y + 0.085, {
          rx: 32,
          ratio: 0.36,
          rings: 3,
          alpha: 0.56,
          life: 1.6,
          lineWidth: 1.7,
          color: '#fff6e2',
          color2: '#fffdf6',
          stagger: 0.19,
        });
        s.sparkleAt(bobC.x - 0.02, bobC.y - 0.05, { count: 1, size: 5.5, color: 'warm', life: 0.9, alpha: 0.6, delay: 0.2 });
      };

      const sipBeat = () => {
        s.steamAt(soupC.x, 0.14, { count: 5, size: 17, rise: 118, drift: -12, curl: 22, alpha: 0.44, life: 3.0, stagger: 0.14 });
        s.rippleAt(soupC.x, soupC.y, { rx: 32, ratio: 0.36, rings: 3, alpha: 0.52, life: 1.6, lineWidth: 1.7, color: '#fff6e2', color2: '#fffdf6', stagger: 0.18 });
        s.sparkleAt(soupC.x - 0.01, soupC.y - 0.03, { count: 2, size: 7, color: 'warm', life: 1.0, alpha: 0.78, delay: 0.1 });
        s.delay(0.16, () => s.cue('slurp'));
      };

      // entrance
      const ent = s.timeline();
      ent.call(s.guard(() => { steamBeat(true); }), null, 0.1);
      ent.call(s.guard(() => { rippleBeat(); }), null, 0.55);
      ent.call(s.guard(() => { shimmerBeat(); }), null, 0.9);
      ent.call(s.guard(() => { spoonClink(); }), null, 1.6);
      ent.call(s.guard(() => { scallionBeat(); }), null, 2.1);
      ent.call(s.guard(() => { bobBeat(); }), null, 2.8);
      ent.call(s.guard(() => { sipBeat(); }), null, 4.3);

      // loops
      s.every(2200, 3000, () => steamBeat());
      s.every(2900, 4100, () => rippleBeat());
      s.every(2200, 3100, () => shimmerBeat());
      s.every(2400, 3400, () => scallionBeat());
      s.every(4200, 5800, () => bubbleBeat());
      s.every(4900, 6700, () => chimeBeat());
      s.every(5200, 7000, () => bobBeat());
      s.every(5800, 7600, () => sipBeat());
    },
  },

  /* ------------------------------------------------------------------------
   * 9 · 葱花馒头 mantou — pillowy steam from the top, one bun soft press
   * (feathered clone + contact shadow), scallion/flour motes, a few crumbs.
   * Cues: steam, squish, crumb.
   * ---------------------------------------------------------------------- */
  mantou: {
    setup(s) {
      const a = s.anchors({
        steam: [{ x: 0.36, y: 0.1 }, { x: 0.54, y: 0.06 }, { x: 0.68, y: 0.13 }],
        hero: { x: 0.47, y: 0.68 },
        crumb: { x: 0.7, y: 0.86 },
      });
      const k = s.k;
      // the front-right bun (stuffed, with the bite anchor) is the one that gets pressed
      const bunC = { x: 0.635, y: 0.665 };
      const crumbFloor = clamp(a.crumb.y + 0.055, 0.5, 1.03);
      const bun = s.mkClone(bunC.x, bunC.y, 0.135, 0.175, { origin: [bunC.x, bunC.y + 0.025], solid: 42, feather: 86 });
      const shadow = s.el('div', 'ds-shadow');
      shadow.setAttribute('data-ds', 'shadow');
      s.place(shadow, bunC.x + 0.005, 0.845, 0.3 * s.fr.width, 0.07 * s.fr.height, 0.5, 0.5);
      s.set(shadow, { opacity: 0.16, scaleX: 0.96 });

      let steamToggle = 0;
      const steamBeat = (first = false) => {
        const p = jitter(pick(a.steam), 0.025, 0.012);
        s.steamAt(p.x, p.y, {
          count: 7,
          size: 22,
          rise: 162,
          drift: 22,
          curl: 30,
          alpha: 0.56,
          life: 3.4,
          stagger: 0.15,
        });
        if (first || steamToggle % 2 === 0) s.cue('steam');
        steamToggle++;
      };

      const press = (strength = 1) => {
        const A = strength * s.amp;
        const tl = s.timeline();
        if (bun) {
          tl.to(bun, { scaleY: 1 - 0.052 * A, scaleX: 1 + 0.028 * A, y: 2.2 * k * A, duration: 0.2, ease: 'power2.out' }, 0)
            .to(bun, { scaleY: 1 + 0.018 * A, scaleX: 1 - 0.01 * A, y: -0.7 * k * A, duration: 0.24, ease: 'power2.inOut' }, 0.2)
            .to(bun, { scaleY: 1 - 0.006 * A, scaleX: 1 + 0.003 * A, y: 0.2 * k * A, duration: 0.22, ease: 'power2.inOut' }, 0.44)
            .to(bun, { scaleY: 1, scaleX: 1, y: 0, duration: 0.46, ease: 'power2.out' }, 0.66);
        }
        tl.to(shadow, { opacity: 0.34, scaleX: 1.06, duration: 0.2, ease: 'power2.out' }, 0)
          .to(shadow, { opacity: 0.16, scaleX: 0.96, duration: 0.55, ease: 'power2.inOut' }, 0.28);
        return tl;
      };

      const pressBeat = () => {
        press(1);
        s.cue('pillow');
        s.delay(0.04, () => s.cue('squish'));
        s.steamAt(bunC.x, bunC.y - 0.15, { count: 3, size: 13, rise: 74, drift: 12, curl: 18, alpha: 0.42, life: 2.3, stagger: 0.12, spread: 14 });
      };

      const stirfryBeat = () => {
        s.cue('stirfry');
        s.steamAt(bunC.x, bunC.y - 0.16, { count: 5, size: 15, rise: 92, drift: 16, curl: 20, alpha: 0.44, life: 2.6, stagger: 0.12, spread: 16 });
        s.aromaAt(bunC.x, bunC.y - 0.12, { count: 5, colors: ['#e4c99e', '#d9b27c', '#5f7a36', '#a8753f', '#fff1d2'], size: 2.5, rise: 48, drift: 14, curl: 10, life: 3.4, alpha: 0.58, stagger: 0.18, spread: 16 });
        s.sparkleAt(bunC.x - 0.06, bunC.y - 0.13, { count: 2, size: 6, color: 'gold', life: 0.8, alpha: 0.7, delay: 0.12 });
        s.crumbsAt(bunC.x + 0.02, bunC.y - 0.08, { count: randInt(2, 3), colors: ['#e4c99e', '#a8753f', '#5f7a36'], size: [1.6, 3.0], spread: 9, power: 28, lift: 32, gravity: 980, floorAt: bunC.y + 0.16, bounce: 0.32, life: 1.7, spin: 0.9, alpha: 0.82 });
      };

      const moteBeat = () => {
        const p = jitter({ x: bunC.x, y: bunC.y - 0.2 }, 0.18, 0.08);
        s.aromaAt(p.x, p.y, {
          count: randInt(5, 7),
          colors: ['#f4e7cd', '#e4c99e', '#d9b27c', '#5f7a36', '#7d9a4a', '#fbf6ec'],
          size: 2.5,
          rise: 46,
          drift: 14,
          curl: 9,
          life: 4.0,
          alpha: 0.54,
          stagger: 0.22,
          spread: 18,
        });
      };

      const crumbBeat = () => {
        const p = jitter(a.crumb, 0.045, 0.02);
        s.crumbsAt(p.x, p.y, {
          count: randInt(3, 5),
          colors: ['#f4e7cd', '#e4c99e', '#a8753f', '#5f7a36', '#d9b27c', '#fbf6ec'],
          size: [2.2, 4.6],
          spread: 12,
          power: 40,
          lift: 34,
          gravity: 1120,
          floorAt: crumbFloor,
          bounce: 0.42,
          life: 2.1,
          spin: 1.05,
          alpha: 0.92,
        });
        s.cue('crumb');
      };

      const glintBeat = () => {
        s.sparkleAt(bunC.x - 0.08, bunC.y - 0.14, { count: 1, size: 6.5, color: 'warm', life: 0.9, alpha: 0.62 });
        s.oilAt(bunC.x, bunC.y - 0.1, { rx: 18, ry: 6, angle: -0.4, color: '#fff8ea', color2: '#ecd3a8', life: 1.5, alpha: 0.58 });
      };

      // entrance
      const ent = s.timeline();
      ent.call(s.guard(() => { steamBeat(true); }), null, 0.1);
      ent.call(s.guard(() => { pressBeat(); }), null, 1.1);
      ent.call(s.guard(() => { moteBeat(); }), null, 1.65);
      ent.call(s.guard(() => { stirfryBeat(); }), null, 2.3);
      ent.call(s.guard(() => { crumbBeat(); }), null, 3.0);

      // loops
      s.every(2000, 2700, () => steamBeat());
      s.every(5200, 7000, () => pressBeat());
      s.every(5000, 6600, () => crumbBeat());
      s.every(2500, 3400, () => moteBeat());
      s.every(4200, 5600, () => glintBeat());
      s.every(5600, 7600, () => stirfryBeat());
    },
  },

  /* ------------------------------------------------------------------------
   * 10 · 油墩子 youdunzi — hot oil sizzle: golden crust shimmer, tiny oil
   * droplets/bubbles near the edges, radish/chili flecks from the cut face,
   * steam, and a small oil bead dripping onto the paper.
   * Cues: sizzle, crackle, steam, drip.
   * ---------------------------------------------------------------------- */
  youdunzi: {
    setup(s) {
      const a = s.anchors({
        steam: [{ x: 0.38, y: 0.1 }, { x: 0.63, y: 0.16 }],
        hero: { x: 0.32, y: 0.74 },
        crumb: { x: 0.62, y: 0.88 },
        bite: { x: 0.73, y: 0.46 },
      });
      const k = s.k;
      // cut face (radish + chili) sits left-of-centre; the oil bead drips from its lower rim
      const cut = { x: clamp(a.hero.x + 0.155, 0.2, 0.82), y: clamp(a.hero.y - 0.105, 0.3, 0.92) };
      const crumbFloor = clamp(a.crumb.y + 0.03, 0.5, 1.03);
      const cutFloor = clamp(cut.y + 0.28, 0.6, 1.02);
      const oilFrom = { x: cut.x + 0.03, y: clamp(cut.y + 0.18, 0.4, 0.92) };
      const oilTo = { x: oilFrom.x + 0.035, y: clamp(oilFrom.y + 0.105, 0.5, 0.99) };
      const sheen = s.sheen({ ax: 0.48, ay: 0.42, w: 0.74, h: 0.52, angle: -9, blend: 'screen', opacity: 0.84 });

      let steamToggle = 0;
      const steamBeat = (first = false) => {
        const p = jitter(pick(a.steam), 0.03, 0.015);
        s.steamAt(p.x, p.y, {
          count: 6,
          size: 16,
          rise: 128,
          drift: 18,
          curl: 25,
          alpha: 0.5,
          life: 3.0,
          stagger: 0.14,
        });
        if (first || steamToggle % 2 === 0) s.cue('steam');
        steamToggle++;
      };

      const sizzleBeat = () => {
        s.sweepSheen(sheen, {
          duration: 2.3,
          onStart: () => {
            s.cue('sizzle');
            s.oilAt(0.44, 0.42, { rx: 22, ry: 7.5, angle: -0.5, color: '#fff3d4', color2: '#e3aa5a', life: 1.6, alpha: 0.86 });
            s.oilAt(0.6, 0.5, { rx: 15, ry: 5.5, angle: -0.35, color: '#fff1ce', color2: '#d99a4e', life: 1.5, alpha: 0.74, delay: 0.45 });
            s.sparkleAt(0.52, 0.4, { count: 2, size: 6, color: 'warm', life: 0.85, alpha: 0.72, delay: 0.25 });
          },
        });
      };

      let fleckToggle = 0;
      const fleckBeat = () => {
        const tick = fleckToggle % 2 === 0;
        fleckToggle++;
        s.crumbsAt(cut.x + 0.02, cut.y + 0.045, {
          count: randInt(4, 6),
          colors: ['#f2e5c7', '#e9c98a', '#c33f22', '#d7a55b', '#b87a2d', '#e4c79c'],
          size: [2.0, 4.6],
          spread: 11,
          power: 52,
          lift: 42,
          gravity: 1250,
          floorAt: cutFloor,
          bounce: 0.44,
          life: 2.0,
          spin: 1.15,
          alpha: 0.95,
        });
        if (tick) {
          s.sparkleAt(cut.x - 0.01, cut.y - 0.05, { count: 2, size: 8.5, color: 'gold', life: 0.72, alpha: 0.92, spread: 7 });
          s.oilAt(cut.x, cut.y - 0.01, { rx: 18, ry: 6.5, angle: -0.45, color: '#fff4d8', color2: '#e0a250', life: 1.4, alpha: 0.8 });
          s.cue('crackle');
        }
      };

      const bubbleBeat = () => {
        const points = [
          { x: 0.13, y: 0.86 },
          { x: 0.5, y: 0.92 },
          { x: 0.7, y: 0.9 },
          { x: 0.86, y: 0.72 },
        ];
        const p = jitter(pick(points), 0.025, 0.02);
        s.bubbleAt(p.x, p.y, { count: randInt(2, 3), size: 6.5, color: 'gold', ratio: 0.55, life: 0.95, stagger: 0.22, alpha: 0.88, rise: 3 });
      };

      const dripBeat = () => {
        s.dripSequence({
          from: oilFrom,
          to: oilTo,
          beadClass: 'ds-bead--oil',
          size: 10,
          swell: 0.95,
          color: 'oil',
          trail: 0.9,
          stretch: 1.05,
          splash: { count: 4, speed: 82 * k, size: 1.9 * k },
          ripple: {
            rx: 18 * k,
            ratio: 0.42,
            rings: 2,
            alpha: 0.5,
            life: 1.0,
            lineWidth: 1.4 * k,
            color: '#f0c98a',
            color2: '#fff4dc',
          },
          cueDrip: 'drip',
          onLand: (x, y) => {
            s.fx.oil(x, y - 1 * k, { rx: 14 * k, ry: 4.5 * k, angle: -0.4, life: 1.5, alpha: 0.76, color: '#fff3d4', color2: '#dfa04a' });
            s.fx.sparkle(x, y - 2 * k, { count: 1, size: 4.5 * k, color: 'gold', life: 0.6, alpha: 0.7 });
          },
        });
      };

      const glintBeat = () => {
        const p = jitter({ x: 0.5, y: 0.45 }, 0.24, 0.16);
        s.oilAt(p.x, p.y, { rx: rand(14, 22), ry: rand(5, 7), angle: rand(-0.7, -0.2), color: '#fff3d2', color2: '#e0a654', life: 1.5, alpha: 0.76 });
        if (Math.random() < 0.5) s.sparkleAt(p.x, p.y, { count: 1, size: 5.5, color: 'warm', life: 0.8, alpha: 0.64, delay: 0.15 });
      };

      const squeezeBeat = () => {
        s.cue('squeeze');
        s.oilAt(cut.x + 0.01, cut.y - 0.01, { rx: 18, ry: 6, angle: -0.45, color: '#fff4d8', color2: '#d24a26', life: 1.5, alpha: 0.84 });
        s.sparkleAt(cut.x - 0.01, cut.y - 0.04, { count: 2, size: 6, color: 'gold', life: 0.8, alpha: 0.76 });
        s.crumbsAt(cut.x + 0.01, cut.y + 0.02, { count: 2, colors: ['#c33f22', '#e9c98a', '#f2e5c7'], size: [1.6, 3.2], spread: 8, power: 30, lift: 26, gravity: 1100, floorAt: cutFloor, bounce: 0.36, life: 1.7, spin: 0.9, alpha: 0.88 });
      };

      // entrance
      const ent = s.timeline();
      ent.call(s.guard(() => { steamBeat(true); }), null, 0.1);
      ent.call(s.guard(() => { sizzleBeat(); }), null, 0.55);
      ent.call(s.guard(() => { fleckBeat(); }), null, 1.2);
      ent.call(s.guard(() => { dripBeat(); }), null, 2.25);
      ent.call(s.guard(() => { bubbleBeat(); }), null, 2.8);
      ent.call(s.guard(() => { squeezeBeat(); }), null, 3.5);

      // loops
      s.every(2300, 3000, () => steamBeat());
      s.every(4500, 6000, () => sizzleBeat());
      s.every(3800, 5000, () => fleckBeat());
      s.every(2600, 3500, () => bubbleBeat());
      s.every(5200, 6800, () => dripBeat());
      s.every(2500, 3400, () => glintBeat());
      s.every(6400, 8400, () => squeezeBeat());
    },
  },

  /* ------------------------------------------------------------------------
   * 11 · 肉圆 rouyuan — bamboo steamer: rolling steam from top and sides,
   * glossy sheen on the meatballs, soft squish pulse, tiny meat crumbs and
   * gentle moisture bubbles. Cues: steam, squish, bubble.
   * ---------------------------------------------------------------------- */
  rouyuan: {
    setup(s) {
      const a = s.anchors({
        steam: [{ x: 0.4, y: 0.08 }, { x: 0.57, y: 0.13 }, { x: 0.68, y: 0.2 }],
        hero: { x: 0.42, y: 0.62 },
        crumb: { x: 0.65, y: 0.84 },
      });
      const k = s.k;
      // meatball glint centres (front-left, top, right, back-left) — tuned to sprite
      const balls = [
        { x: 0.29, y: 0.37 },
        { x: 0.53, y: 0.27 },
        { x: 0.66, y: 0.46 },
        { x: 0.36, y: 0.58 },
      ];
      const frontBall = balls[3];
      const sideSteam = [
        { x: 0.08, y: 0.42 },
        { x: 0.93, y: 0.44 },
        { x: 0.2, y: 0.72 },
        { x: 0.82, y: 0.72 },
      ];
      const crumbFloor = clamp(a.crumb.y + 0.045, 0.5, 1.03);
      const sheen = s.sheen({ ax: 0.49, ay: 0.42, w: 0.58, h: 0.46, angle: -12, blend: 'screen', opacity: 0.78 });
      const ball = s.mkClone(frontBall.x, frontBall.y, 0.11, 0.13, { origin: [frontBall.x, frontBall.y + 0.015], solid: 44, feather: 86 });

      let steamToggle = 0;
      const steamBeat = (first = false) => {
        const fromSide = Math.random() < 0.38;
        const p = fromSide ? jitter(pick(sideSteam), 0.02, 0.025) : jitter(pick(a.steam), 0.03, 0.015);
        s.steamAt(p.x, p.y, {
          count: fromSide ? 6 : 7,
          size: fromSide ? 20 : 19,
          rise: fromSide ? 120 : 150,
          drift: fromSide ? 34 : 22,
          curl: fromSide ? 30 : 28,
          alpha: 0.55,
          life: 3.5,
          stagger: 0.15,
        });
        if (first || steamToggle % 2 === 0) s.cue('steam');
        steamToggle++;
      };

      const press = (strength = 1) => {
        if (!ball) return;
        const A = strength * s.amp;
        const tl = s.timeline();
        tl.to(ball, { scaleY: 1 - 0.05 * A, scaleX: 1 + 0.055 * A, skewX: 1.7 * A, y: 1.4 * k * A, duration: 0.18, ease: 'power2.out' }, 0)
          .to(ball, { scaleY: 1 + 0.018 * A, scaleX: 1 - 0.012 * A, skewX: -0.8 * A, y: -0.5 * k * A, duration: 0.22, ease: 'power2.inOut' }, 0.18)
          .to(ball, { scaleY: 1 - 0.006 * A, scaleX: 1 + 0.003 * A, skewX: 0.3 * A, y: 0.2 * k * A, duration: 0.24, ease: 'power2.inOut' }, 0.4)
          .to(ball, { scaleY: 1, scaleX: 1, skewX: 0, y: 0, duration: 0.44, ease: 'power2.out' }, 0.64);
      };

      const pressBeat = () => {
        press(1);
        s.cue('squish');
        s.delay(0.18, () => s.cue('chew'));
        s.oilAt(frontBall.x, frontBall.y - 0.02, { rx: 20, ry: 7, angle: -0.5, color: '#fff1d0', color2: '#dea25a', life: 1.5, alpha: 0.82 });
        s.steamAt(frontBall.x, frontBall.y - 0.08, { count: 3, size: 13, rise: 70, drift: 12, curl: 16, alpha: 0.4, life: 2.2, stagger: 0.13, spread: 14 });
      };

      const canBeat = () => {
        s.sweepSheen(sheen, {
          duration: 2.8,
          onStart: () => {
            s.oilAt(balls[0].x, balls[0].y, { rx: 20, ry: 7, angle: -0.5, color: '#fff1d0', color2: '#dea25a', life: 1.7, alpha: 0.84, delay: 0.15 });
            s.oilAt(balls[1].x, balls[1].y, { rx: 22, ry: 7.5, angle: -0.45, color: '#fff3d6', color2: '#e2a862', life: 1.7, alpha: 0.86, delay: 0.4 });
            s.oilAt(balls[2].x, balls[2].y, { rx: 16, ry: 5.5, angle: -0.4, color: '#fff0cc', color2: '#d99a52', life: 1.6, alpha: 0.72, delay: 0.7 });
            s.sparkleAt(balls[1].x + 0.02, balls[1].y - 0.03, { count: 1, size: 6, color: 'warm', life: 0.85, alpha: 0.68, delay: 0.5 });
          },
        });
      };

      const glintBeat = () => {
        const p = jitter(pick(balls), 0.02, 0.02);
        s.oilAt(p.x, p.y, { rx: rand(14, 22), ry: rand(5, 7.5), angle: rand(-0.65, -0.3), color: '#fff2d2', color2: '#e0a65a', life: 1.5, alpha: 0.74 });
        if (Math.random() < 0.55) s.sparkleAt(p.x, p.y - 0.02, { count: 1, size: 5.5, color: 'warm', life: 0.85, alpha: 0.62, delay: 0.12 });
      };

      const crumbBeat = () => {
        s.crumbsAt(frontBall.x + 0.04, frontBall.y + 0.08, {
          count: randInt(2, 4),
          colors: ['#a66e3f', '#c9955f', '#e4c79c', '#6f4426', '#b9834f'],
          size: [1.8, 3.8],
          spread: 9,
          power: 34,
          lift: 28,
          gravity: 1150,
          floorAt: crumbFloor,
          bounce: 0.38,
          life: 2.0,
          spin: 1.0,
          alpha: 0.9,
        });
      };

      const bubbleBeat = () => {
        const p = jitter({ x: a.hero.x + 0.03, y: a.hero.y - 0.02 }, 0.07, 0.04);
        s.bubbleAt(p.x, p.y, { count: randInt(1, 2), size: 6.5, color: 'amber', ratio: 0.5, life: 1.05, stagger: 0.24, alpha: 0.82, rise: 2.5 }, 'bubble');
      };

      // entrance
      const ent = s.timeline();
      ent.call(s.guard(() => { steamBeat(true); }), null, 0.1);
      ent.call(s.guard(() => {
        s.steamFrom(a.steam, { count: 6, size: 21, rise: 150, drift: 24, curl: 28, alpha: 0.52, life: 3.4, stagger: 0.15, delay: 0.12 });
      }), null, 0.34);
      ent.call(s.guard(() => { canBeat(); }), null, 0.65);
      ent.call(s.guard(() => { pressBeat(); }), null, 1.45);
      ent.call(s.guard(() => { glintBeat(); }), null, 2.1);
      ent.call(s.guard(() => { bubbleBeat(); }), null, 2.9);

      // loops
      s.every(1700, 2400, () => steamBeat());
      s.every(5200, 6800, () => canBeat());
      s.every(5300, 7000, () => pressBeat());
      s.every(2400, 3300, () => glintBeat());
      s.every(4800, 6400, () => crumbBeat());
      s.every(4200, 5800, () => bubbleBeat());
    },
  },

  /* Fallback for an unknown dish id: still a quiet, valid scene. */
  _default: {
    setup(s) {
      const a = s.anchors({ steam: [{ x: 0.45, y: 0.12 }, { x: 0.6, y: 0.15 }], hero: { x: 0.5, y: 0.5 } });
      let toggle = 0;
      const beat = () => {
        const p = jitter(pick(a.steam), 0.02, 0.02);
        s.steamAt(p.x, p.y, { count: 6, size: 18, rise: 130, alpha: 0.52, life: 3.0 });
        s.sparkleAt(a.hero.x, a.hero.y, { count: 2, size: 7, color: 'warm', life: 0.9, alpha: 0.72 });
        if (toggle++ % 2 === 0) s.cue('steam');
      };
      s.delay(0.12, beat);
      s.every(2800, 3800, beat);
    },
  },
};

export function createDetailScene(dish, ctx) {
  const runtime = new SceneRuntime(dish, ctx);
  return {
    play() {
      runtime.play();
    },
    stop() {
      runtime.stop();
    },
  };
}

export default createDetailScene;
