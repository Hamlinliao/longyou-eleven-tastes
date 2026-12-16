import './styles/main.css';
import gsap from 'gsap';
import { DISHES, PAPER } from './data/dishes.js';
import { FXEngine } from './scenes/fx-engine.js';
import { createDetailScene } from './scenes/detail-scenes.js';
import { AudioEngine } from './audio/audio-engine.js';
import { createFinale } from './scenes/finale.js';

/* ==========================================================================
   Constants & helpers
   ========================================================================== */
const TAU = Math.PI * 2;
const N = DISHES.length;
const START_ANGLE = -Math.PI / 2;
const AUTO_MS = 7600;
const TITLE = '龙游十一味 · A Taste of Longyou';
const CN_NUMS = ['壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖', '拾', '拾壹', '拾贰'];
const TRIGRAMS = [
  [1, 1, 1],
  [0, 1, 1],
  [1, 0, 1],
  [0, 0, 1],
  [1, 1, 0],
  [0, 1, 0],
  [1, 0, 0],
  [0, 0, 0],
];
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const params = new URLSearchParams(window.location.search);

const wait = (ms) => new Promise((res) => setTimeout(res, ms));
const nextFrame = () =>
  new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res())));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const pad2 = (n) => String(n).padStart(2, '0');
const rand = (a, b) => a + Math.random() * (b - a);

function formatCn(cn) {
  return String(cn).replace(/([A-Za-z]+)/g, '<span class="cn-latin">$1</span>');
}

function getDish(id) {
  return DISHES.find((d) => d.id === id);
}

/* ==========================================================================
   DOM
   ========================================================================== */
const els = {
  app: document.getElementById('app'),
  entry: document.getElementById('entry'),
  hudTop: document.getElementById('hud-top'),
  hudBottom: document.getElementById('hud-bottom'),
  brand: document.querySelector('.brand'),
  audioCtl: document.getElementById('audio-ctl'),
  soundBtn: document.getElementById('sound-btn'),
  volume: document.getElementById('volume'),
  mixerBtn: document.getElementById('mixer-btn'),
  mixerPanel: document.getElementById('mixer-panel'),
  mixInputs: [...document.querySelectorAll('.mix-range')],
  homeView: document.getElementById('home-view'),
  homeStage: document.getElementById('home-stage'),
  ringDeco: document.getElementById('ring-deco'),
  ringNodes: document.getElementById('ring-nodes'),
  homeCenter: document.getElementById('home-center'),
  centerHint: document.getElementById('center-hint'),
  detailView: document.getElementById('detail-view'),
  detailStage: document.getElementById('detail-stage'),
  detailOverlay: document.getElementById('detail-overlay'),
  detailFood: document.getElementById('detail-food'),
  detailFoodWrap: document.getElementById('detail-food-wrap'),
  detailCn: document.getElementById('detail-cn'),
  detailEn: document.getElementById('detail-en'),
  detailNotes: document.getElementById('detail-notes'),
  detailIndex: document.getElementById('detail-index'),
  detailHead: document.querySelector('.detail-head'),
  detailInfo: document.getElementById('detail-info'),
  stageIndex: document.getElementById('stage-index'),
  btnAuto: document.getElementById('btn-auto'),
  autoProgress: document.getElementById('auto-progress'),
  fxCanvas: document.getElementById('fx-canvas'),
  finaleLayer: document.getElementById('finale-layer'),
  dock: document.querySelector('.dock'),
};

/* ==========================================================================
   State
   ========================================================================== */
const state = {
  view: 'intro',
  dishId: null,
  lastIndex: 0,
  hasViewed: false,
  autoOn: false,
  autoElapsed: 0,
  autoStart: 0,
  autoTimer: null,
  autoRaf: null,
  muted: false,
  volume: 0.72,
  mixerOpen: false,
  trackVolumes: { bgm: 0.2, ambience: 0.1, sfx: 0.72 },
  entering: false,
  entered: false,
  entranceDone: false,
  entranceTl: null,
  transitioning: false,
  hideDetailTimer: null,
  scene: null,
  finale: null,
  finaleStopping: false,
  geo: null,
  floatTweens: [],
  hoverFxAt: 0,
  ready: false,
  autostart: params.get('autostart') === '1',
};

let fx = null;
let audio = null;
let preloadPromise = Promise.resolve();

/* ==========================================================================
   Geometry
   ========================================================================== */
function computeGeometry() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const mobile = w < 720;
  const headerH = mobile ? 64 : 82;
  const dockH = mobile ? 76 : 92;
  const centerX = w / 2;
  const centerY = mobile ? h * 0.445 : h * 0.47;
  const artW = mobile
    ? clamp(w * 0.155, 50, 68)
    : clamp(w * 0.088, 84, 128);
  const artH = artW * 0.68;
  const labelSpace = mobile ? 42 : 44;
  let R;
  if (mobile) {
    R = Math.min(w * 0.405, h * 0.34, centerY - headerH - 14 - artH / 2);
    R = Math.min(R, (h - dockH - 12 - centerY - artH / 2 - 8 - labelSpace) / 0.96);
  } else {
    R = Math.min(w * 0.31, h * 0.315, 320, centerY - headerH - 18 - artH / 2);
    R = Math.min(R, (h - dockH - 18 - centerY - artH / 2 - 8 - labelSpace) / 0.96);
  }
  R = Math.max(R, mobile ? 118 : 140);
  return {
    w,
    h,
    mobile,
    centerX,
    centerY,
    artW,
    artH,
    R,
    showBagua: w >= 1080 && h >= 720,
  };
}

function polar(cx, cy, r, deg) {
  const a = (deg * Math.PI) / 180;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}

function trigramMarkup(bits, x, y, rotDeg) {
  const w = 13;
  const barH = 1.7;
  const gap = 3.1;
  const totalH = 3 * barH + 2 * gap;
  let out = `<g transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${rotDeg.toFixed(1)})">`;
  for (let row = 0; row < 3; row++) {
    const yy = -totalH / 2 + row * (barH + gap) + barH / 2;
    if (bits[row]) {
      out += `<line class="bagua-bar" x1="${-w / 2}" y1="${yy.toFixed(2)}" x2="${w / 2}" y2="${yy.toFixed(2)}" />`;
    } else {
      out += `<line class="bagua-bar" x1="${-w / 2}" y1="${yy.toFixed(2)}" x2="${-w * 0.14}" y2="${yy.toFixed(2)}" />`;
      out += `<line class="bagua-bar" x1="${w * 0.14}" y1="${yy.toFixed(2)}" x2="${w / 2}" y2="${yy.toFixed(2)}" />`;
    }
  }
  out += '</g>';
  return out;
}

function buildRingDeco(geo) {
  const svg = els.ringDeco;
  const { w, h, centerX: cx, centerY: cy, R, showBagua } = geo;
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const parts = [];
  parts.push('<g class="deco-fade">');

  // fine compass ticks just outside the main orbit
  for (let k = 0; k < 36; k++) {
    const deg = -90 + k * 10;
    const major = k % 9 === 0 || k % 3 === 0;
    const p1 = polar(cx, cy, R + (major ? 5 : 6.5), deg);
    const p2 = polar(cx, cy, R + (major ? 10.5 : 9.5), deg);
    parts.push(
      `<line class="tick" x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" opacity="${major ? 0.85 : 0.55}" />`,
    );
  }
  // main orbit (drawn on entrance)
  parts.push(`<circle class="orbit-main draw-on" cx="${cx}" cy="${cy}" r="${R}" pathLength="100" style="stroke-dasharray:100;stroke-dashoffset:0" />`);
  parts.push(`<circle class="orbit-inner" cx="${cx}" cy="${cy}" r="${Math.max(R - 17, 10)}" />`);

  // broken ink enso arcs, avoiding the top label and center copy
  const rE = Math.min(R * 0.6, 182);
  const arcA1 = polar(cx, cy, rE, 26);
  const arcA2 = polar(cx, cy, rE, 64);
  const arcB1 = polar(cx, cy, rE, 206);
  const arcB2 = polar(cx, cy, rE, 244);
  parts.push(
    `<path class="enso-field" d="M ${arcA1.x.toFixed(1)} ${arcA1.y.toFixed(1)} A ${rE.toFixed(1)} ${rE.toFixed(1)} 0 0 1 ${arcA2.x.toFixed(1)} ${arcA2.y.toFixed(1)}" opacity="0.5" />`,
    `<path class="enso-field" d="M ${arcB1.x.toFixed(1)} ${arcB1.y.toFixed(1)} A ${rE.toFixed(1)} ${rE.toFixed(1)} 0 0 1 ${arcB2.x.toFixed(1)} ${arcB2.y.toFixed(1)}" opacity="0.42" />`,
    `<path class="enso-field" d="M ${(arcA1.x - 12).toFixed(1)} ${(arcA1.y + 4).toFixed(1)} A ${(rE - 4).toFixed(1)} ${(rE - 4).toFixed(1)} 0 0 1 ${(arcA2.x - 8).toFixed(1)} ${(arcA2.y + 10).toFixed(1)}" opacity="0.28" />`,
  );

  if (showBagua) {
    const rIn = Math.min(R * 0.5, 150);
    parts.push(`<circle class="orbit-inner" cx="${cx}" cy="${cy}" r="${rIn.toFixed(1)}" opacity="0.72" />`);
    for (let k = 0; k < 8; k++) {
      const deg = -112.5 + k * 45;
      const p = polar(cx, cy, rIn, deg);
      parts.push(trigramMarkup(TRIGRAMS[k], p.x, p.y, deg + 90));
    }
  }
  parts.push('</g>');
  svg.innerHTML = parts.join('');
}

function positionNodes(geo) {
  const nodes = els.ringNodes.querySelectorAll('.dish-node');
  nodes.forEach((node, i) => {
    const ang = START_ANGLE + (i * TAU) / N;
    const x = geo.centerX + geo.R * Math.cos(ang);
    const y = geo.centerY + geo.R * Math.sin(ang);
    node.style.left = `${(x - geo.artW / 2).toFixed(2)}px`;
    node.style.top = `${(y - geo.artH / 2).toFixed(2)}px`;
    node.style.width = `${geo.artW.toFixed(2)}px`;
    node.style.height = `${geo.artH.toFixed(2)}px`;
  });
}

function applyGeometry() {
  const geo = computeGeometry();
  state.geo = geo;
  document.documentElement.style.setProperty('--art-w', `${geo.artW}px`);
  document.documentElement.style.setProperty('--art-h', `${geo.artH}px`);
  els.homeCenter.style.setProperty('--cx', `${geo.centerX}px`);
  els.homeCenter.style.setProperty('--cy', `${geo.centerY}px`);
  buildRingDeco(geo);
  if (state.entered && state.entranceDone) {
    els.ringDeco.style.opacity = '1';
  }
  positionNodes(geo);
}

/* ==========================================================================
   Load art metadata (remapped anchors from artisan)
   ========================================================================== */
async function loadArt() {
  let art = {};
  try {
    const mod = await import('./data/art.json');
    art = mod.default || mod;
  } catch (e) {
    try {
      const res = await fetch('/assets/art.json');
      if (res.ok) art = await res.json();
    } catch (e2) {
      /* optional */
    }
  }
  const table = art && art.dishes
    ? art.dishes
    : Array.isArray(art)
      ? Object.fromEntries(art.map((a) => [a.id, a]))
      : art || {};
  const pt = (p) => {
    if (!p) return undefined;
    if (Array.isArray(p)) {
      const x = Number(p[0]);
      const y = Number(p[1]);
      return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined;
    }
    if (typeof p === 'object') {
      const x = Number(p.x);
      const y = Number(p.y);
      return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined;
    }
    return undefined;
  };
  DISHES.forEach((dish) => {
    const a = table[dish.id];
    if (!a) return;
    let anchors = a.anchors;
    if (!anchors && a.cropSource) {
      const [x0, y0, x1, y1] = a.cropSource;
      const map = (pt) =>
        pt
          ? {
              x: clamp((pt.x - x0) / Math.max(0.0001, x1 - x0), 0, 1),
              y: clamp((pt.y - y0) / Math.max(0.0001, y1 - y0), 0, 1),
            }
          : undefined;
      const raw = dish.anchors || {};
      anchors = {
        steam: Array.isArray(raw.steam) ? raw.steam.map(map).filter(Boolean) : [{ x: 0.5, y: 0.15 }],
        hero: map(raw.hero) || { x: 0.5, y: 0.5 },
        drip: map(raw.drip),
        crumb: map(raw.crumb),
        bite: map(raw.bite),
      };
    } else if (!anchors && (a.steam || a.hero || a.bite || a.drip)) {
      anchors = {
        steam: a.steam || [{ x: 0.5, y: 0.15 }],
        hero: a.hero || { x: 0.5, y: 0.5 },
        drip: a.drip,
        crumb: a.crumb,
        bite: a.bite,
      };
    }
    if (anchors) {
      anchors = {
        steam: (Array.isArray(anchors.steam) ? anchors.steam : []).map(pt).filter(Boolean),
        hero: pt(anchors.hero) || { x: 0.5, y: 0.5 },
        drip: pt(anchors.drip),
        crumb: pt(anchors.crumb),
        bite: pt(anchors.bite),
      };
      if (!anchors.steam.length) anchors.steam = [{ x: 0.5, y: 0.15 }];
    }
    Object.assign(dish, {
      width: a.width,
      height: a.height,
      aspect: a.aspect || (a.width && a.height ? a.width / a.height : undefined),
      cropSource: a.cropSource,
      anchors: anchors || dish.anchors,
      artNotes: a.notes,
    });
  });
}

function preloadAssets() {
  const srcs = [
    ...DISHES.map((d) => d.image),
    '/assets/textures/paper-grain.png',
  ];
  const imagePromise = Promise.all(
    srcs.map(
      (src) =>
        new Promise((resolve) => {
          const img = new Image();
          img.onload = () => resolve(true);
          img.onerror = () => resolve(false);
          img.src = src;
        }),
    ),
  );
  const fontPromise = (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).catch(
    () => {},
  );
  return Promise.race([Promise.all([imagePromise, fontPromise]), wait(4200)]);
}

/* ==========================================================================
   Home ring nodes
   ========================================================================== */
function nodeFxMarkup(dish) {
  const hot = ['bake', 'braise', 'steam', 'bun', 'cake', 'crisp', 'fry', 'thickSoup', 'broth'].includes(dish.kind);
  const crumbs = ['bake', 'crisp', 'fry', 'cake', 'bun'].includes(dish.kind);
  const sparks = ['jelly', 'bake', 'braise', 'sticky', 'thickSoup', 'fry'].includes(dish.kind);
  const ripple = ['thickSoup', 'broth', 'jelly'].includes(dish.kind);
  const sheen = ['bake', 'braise', 'crisp', 'fry', 'sticky'].includes(dish.kind);
  let html = '<span class="node-fx" aria-hidden="true">';
  if (hot) html += '<span class="fx-steam s1"></span><span class="fx-steam s2"></span><span class="fx-steam s3"></span>';
  if (ripple) html += '<span class="fx-ripple"></span>';
  if (crumbs) html += '<span class="fx-crumb c1"></span><span class="fx-crumb c2"></span><span class="fx-crumb c3"></span>';
  if (sparks) html += '<span class="fx-spark k1"></span><span class="fx-spark k2"></span><span class="fx-spark k3"></span>';
  if (sheen) html += '<span class="fx-sheen"></span>';
  html += '</span>';
  return html;
}

function buildNodes() {
  els.ringNodes.innerHTML = '';
  DISHES.forEach((dish, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dish-node';
    btn.dataset.id = dish.id;
    btn.dataset.kind = dish.kind;
    btn.setAttribute('aria-label', `${dish.cn}，${dish.en}`);
    btn.style.opacity = '0';
    btn.innerHTML = `
      <span class="dish-float">
        <span class="dish-art">
          <span class="dish-halo" aria-hidden="true"></span>
          <img src="${dish.image}" alt="${dish.cn} ${dish.en}" draggable="false" />
          ${nodeFxMarkup(dish)}
        </span>
      </span>
      <span class="dish-label">
        <span class="dish-cn">${formatCn(dish.cn)}</span>
        <span class="dish-en">${dish.en}</span>
      </span>
    `;
    btn.querySelector('.node-fx').style.setProperty('--crumb', dish.ingredients?.[0] || '#b98545');

    btn.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch') return;
      if (state.view === 'home') surfaceNode(btn, dish);
    });
    btn.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'touch') return;
      unsurfaceNode(btn);
    });
    btn.addEventListener('pointerdown', () => {
      if (state.view === 'home' && window.matchMedia('(hover: none)').matches) {
        surfaceNode(btn, dish);
      }
    });
    btn.addEventListener('focus', () => {
      if (state.view === 'home') surfaceNode(btn, dish);
    });
    btn.addEventListener('blur', () => unsurfaceNode(btn));
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      if (state.view !== 'home' || state.entering) return;
      if (!state.entranceDone && !btn.classList.contains('is-landed')) return;
      unsurfaceNode(btn);
      openDetail(dish.id, { originEl: btn });
    });
    els.ringNodes.appendChild(btn);
  });
}

function surfaceNode(btn, dish) {
  if (btn.classList.contains('is-surfaced')) return;
  btn.classList.add('is-surfaced');
  if (!state.entranceDone && !btn.classList.contains('is-landed')) return;
  const art = btn.querySelector('.dish-art');
  if (art) emitHoverFx(dish, art.getBoundingClientRect());
  if (audio) {
    const now = performance.now();
    if (now - state.hoverFxAt > 160) {
      state.hoverFxAt = now;
      audio.ui('hover');
    }
  }
}

function unsurfaceNode(btn) {
  btn.classList.remove('is-surfaced');
}

function emitHoverFx(dish, rect) {
  if (!fx || !rect || rect.width < 4) return;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const kind = dish.kind;
  try {
    if (['bake', 'braise', 'steam', 'bun', 'cake', 'crisp', 'fry', 'thickSoup', 'broth'].includes(kind)) {
      fx.steam(cx - rect.width * 0.1, rect.top + rect.height * 0.2, {
        count: 3,
        size: Math.max(10, rect.width * 0.13),
        rise: rect.height * 0.5,
        spread: rect.width * 0.16,
        life: 2.1,
        alpha: 0.34,
      });
    }
    if (['bake', 'crisp', 'fry', 'cake', 'bun'].includes(kind)) {
      fx.crumbs(cx + rect.width * 0.13, cy + rect.height * 0.24, {
        count: 5,
        colors: dish.ingredients || ['#c98b48', '#8e5128'],
        size: [1.6, 3.4],
        power: 22,
        lift: 24,
        life: 1.5,
        spread: rect.width * 0.12,
      });
    }
    if (['jelly', 'bake', 'braise', 'sticky', 'thickSoup', 'fry'].includes(kind)) {
      fx.sparkle(cx + rect.width * 0.14, cy - rect.height * 0.1, {
        count: 3,
        size: 5.5,
        color: kind === 'jelly' ? 'cool' : 'warm',
        spread: rect.width * 0.18,
        life: 1.25,
      });
    }
    if (['thickSoup', 'broth', 'jelly'].includes(kind)) {
      fx.ripple(cx, cy + rect.height * 0.16, {
        rx: rect.width * 0.22,
        ratio: 0.32,
        alpha: 0.32,
        life: 1.6,
        rings: 2,
      });
    }
    if (['bake', 'braise', 'sticky', 'crisp', 'fry'].includes(kind)) {
      fx.oil(cx + rect.width * 0.16, cy, { count: 2, size: 5.5, alpha: 0.32, life: 1.4 });
    }
  } catch (e) {
    /* decorative only */
  }
}

/* ==========================================================================
   Entrance
   ========================================================================== */
function runEntrance({ fast = false } = {}) {
  const nodes = [...els.ringNodes.querySelectorAll('.dish-node')];
  if (!nodes.length) return;
  state.entered = true;
  state.entranceDone = false;
  els.ringNodes.classList.remove('is-ready');
  els.ringNodes.classList.add('is-entering');

  if (state.entranceTl) {
    state.entranceTl.kill();
    state.entranceTl = null;
  }
  stopFloatLoops(true);

  const gap = reduceMotion || fast ? 0.06 : 0.36;
  const introDelay = reduceMotion || fast ? 0.08 : 0.32;
  const centerTime = introDelay + (nodes.length - 1) * gap + (reduceMotion || fast ? 0.3 : 0.95);

  gsap.set([els.homeCenter], { opacity: 0, y: reduceMotion ? 0 : 10 });
  gsap.set(els.ringDeco, { opacity: 1 });
  gsap.set(nodes, { opacity: 0 });
  nodes.forEach((node) => {
    const float = node.querySelector('.dish-float');
    const label = node.querySelector('.dish-label');
    node.classList.remove('is-landed');
    gsap.set(float, { clearProps: 'transform' });
    gsap.set(label, { opacity: 0, clearProps: 'transform' });
  });

  const orbit = els.ringDeco.querySelector('.draw-on');
  const tl = gsap.timeline({
    defaults: { overwrite: 'auto' },
    onComplete: () => {
      state.entranceDone = true;
      state.entranceTl = null;
      els.ringNodes.classList.remove('is-entering');
      els.ringNodes.classList.add('is-ready');
      nodes.forEach((n) => n.classList.add('is-landed'));
      startFloatLoops();
    },
  });
  state.entranceTl = tl;

  if (orbit) {
    if (reduceMotion || fast) {
      gsap.set(orbit, { strokeDashoffset: 0 });
    } else {
      gsap.set(orbit, { strokeDashoffset: 100 });
      tl.to(orbit, { strokeDashoffset: 0, duration: centerTime - 0.15, ease: 'power1.inOut' }, 0.12);
    }
  }

  nodes.forEach((node, i) => {
    const float = node.querySelector('.dish-float');
    const label = node.querySelector('.dish-label');
    const delay = introDelay + i * gap;
    const dir = i % 2 === 0 ? 1 : -1;
    const rot = (reduceMotion ? 0 : dir * rand(3.5, 8)) + (i === 0 ? 0 : 0);
    const startY = reduceMotion ? 0 : 30 + (i % 3) * 4;
    const scale = reduceMotion ? 1 : 0.72;

    tl.set(node, { opacity: 1 }, delay);
    tl.set(float, { y: startY, scale, rotation: rot, opacity: 0 }, delay);
    tl.to(float, { opacity: 1, duration: 0.2, ease: 'power1.out' }, delay);
    if (!(reduceMotion || fast)) {
      tl.to(
        float,
        {
          keyframes: [
            { y: -7, scale: 1.038, rotation: rot * 0.12, duration: 0.56, ease: 'power2.out' },
            { y: 0, scale: 1, rotation: 0, duration: 0.34, ease: 'sine.inOut' },
            { y: -2.2, scale: 1.005, duration: 0.18, ease: 'sine.out' },
            { y: 0, scale: 1, duration: 0.18, ease: 'sine.inOut' },
          ],
        },
        delay,
      );
      tl.call(
        () => {
          if (audio) audio.cue(node.dataset.id, 'land');
        },
        null,
        delay + 0.58,
      );
    } else {
      tl.to(float, { y: 0, scale: 1, rotation: 0, duration: 0.4, ease: 'power2.out' }, delay);
    }
    tl.call(() => node.classList.add('is-landed'), null, delay + (reduceMotion || fast ? 0.16 : 0.62));
    tl.to(label, { opacity: 1, duration: 0.55, ease: 'power2.out' }, delay + (reduceMotion || fast ? 0.14 : 0.4));
  });

  // center copy rises once the circle is whole
  tl.to(els.homeCenter, { opacity: 1, y: 0, duration: 1.35, ease: 'power2.out' }, centerTime);
  tl.fromTo(
    els.homeCenter.querySelector('.center-ornament'),
    { opacity: 0, scaleX: 0.55 },
    { opacity: 0.7, scaleX: 1, duration: 1.1, ease: 'power2.out' },
    centerTime + 0.05,
  );
  tl.fromTo(
    els.homeCenter.querySelectorAll('.center-cn .line'),
    { opacity: 0, y: 9 },
    { opacity: 1, y: 0, duration: 1.05, stagger: 0.13, ease: 'power3.out' },
    centerTime + 0.1,
  );
  tl.fromTo(
    els.homeCenter.querySelector('.center-en'),
    { opacity: 0, y: 8 },
    { opacity: 1, y: 0, duration: 1.0, ease: 'power2.out' },
    centerTime + 0.34,
  );
  tl.fromTo(
    els.centerHint,
    { opacity: 0 },
    { opacity: 0.72, duration: 1.1, ease: 'power2.out' },
    centerTime + 0.58,
  );
}

function stopFloatLoops(reset = false) {
  state.floatTweens.forEach((tw) => {
    try {
      tw.kill();
    } catch (e) {
      /* noop */
    }
  });
  state.floatTweens = [];
  if (reset) {
    els.ringNodes.querySelectorAll('.dish-float').forEach((f) => {
      gsap.set(f, { y: 0, rotation: 0 });
    });
  }
}

function startFloatLoops() {
  stopFloatLoops(false);
  if (reduceMotion || !state.entranceDone) return;
  els.ringNodes.querySelectorAll('.dish-float').forEach((float, i) => {
    gsap.set(float, { y: 0, rotation: 0 });
    const tw = gsap.to(float, {
      y: rand(2.2, 4.2),
      rotation: rand(-0.85, 0.85),
      duration: rand(3.7, 5.6),
      ease: 'sine.inOut',
      yoyo: true,
      repeat: -1,
      delay: rand(0.15, 2.1) + i * 0.03,
    });
    state.floatTweens.push(tw);
  });
}

/* ==========================================================================
   View switching
   ========================================================================== */
function setView(view) {
  state.view = view;
  els.app.dataset.view = view;
  if (view !== 'detail') {
    // detail element stays mounted for crossfade; hidden attribute is managed separately
  }
}

function syncMixerUI() {
  if (audio && typeof audio.getTrackVolumes === 'function') {
    try {
      state.trackVolumes = { ...state.trackVolumes, ...audio.getTrackVolumes() };
    } catch (e) {
      /* noop */
    }
  }
  els.mixInputs.forEach((inp) => {
    const track = inp.dataset.track;
    const v = Math.round((state.trackVolumes[track] != null ? state.trackVolumes[track] : 0) * 100);
    inp.value = String(v);
    const out = document.getElementById(`mix-${track}-val`);
    if (out) out.textContent = String(v);
  });
}

function setMixerOpen(open, opts = {}) {
  const next = !!open;
  if (state.mixerOpen === next && !opts.force) return;
  state.mixerOpen = next;
  if (els.mixerPanel) els.mixerPanel.hidden = !next;
  if (els.mixerBtn) els.mixerBtn.setAttribute('aria-expanded', String(next));
  if (next) syncMixerUI();
}

function onMixInput(e) {
  const inp = e.currentTarget;
  const track = inp.dataset.track;
  if (!track) return;
  const v = clamp(Number(inp.value) / 100, 0, 1);
  state.trackVolumes[track] = v;
  const out = document.getElementById(`mix-${track}-val`);
  if (out) out.textContent = String(Math.round(v * 100));
  if (audio && typeof audio.setTrackVolume === 'function') {
    try {
      audio.setTrackVolume(track, v);
    } catch (err) {
      /* noop */
    }
  }
}

function updateSoundUI() {
  els.audioCtl.classList.toggle('is-muted', state.muted);
  els.soundBtn.setAttribute('aria-pressed', String(state.muted));
  els.soundBtn.setAttribute('aria-label', state.muted ? '开启声音' : '静音');
  els.soundBtn.title = state.muted ? '开启声音' : '静音';
  els.volume.value = String(Math.round(state.volume * 100));
}

function updateAutoUI() {
  const isDetail = state.view === 'detail';
  const playing = state.autoOn;
  const paused = isDetail && !playing && state.autoElapsed > 0;
  els.btnAuto.classList.toggle('is-auto', playing);
  const lbl = els.btnAuto.querySelector('.dock-lbl');
  if (lbl) lbl.textContent = playing ? '暂停' : paused ? '继续播放' : '自动播放';
  els.btnAuto.setAttribute('aria-label', playing ? '暂停自动播放' : paused ? '继续自动播放' : '自动顺序播放');
  els.btnAuto.title = playing ? '暂停' : paused ? '继续播放' : '自动顺序播放';
  const showProg = isDetail && (playing || paused);
  els.autoProgress.classList.toggle('is-active', showProg);
  if (!showProg) {
    const bar = els.autoProgress.firstElementChild;
    if (bar) bar.style.transform = 'scaleX(0)';
  }
}

/* ==========================================================================
   Auto playback
   ========================================================================== */
function cancelAutoScheduling() {
  if (state.autoTimer) {
    clearTimeout(state.autoTimer);
    state.autoTimer = null;
  }
  if (state.autoRaf) {
    cancelAnimationFrame(state.autoRaf);
    state.autoRaf = null;
  }
}

function resetAutoProgress() {
  state.autoElapsed = 0;
  state.autoStart = 0;
  const bar = els.autoProgress.firstElementChild;
  if (bar) bar.style.transform = 'scaleX(0)';
}

function runAutoProgress() {
  if (state.autoRaf) cancelAnimationFrame(state.autoRaf);
  const bar = els.autoProgress.firstElementChild;
  const tick = (now) => {
    if (!state.autoOn) return;
    const elapsed = state.autoElapsed + (now - state.autoStart);
    const p = clamp(elapsed / AUTO_MS, 0, 1);
    if (bar) bar.style.transform = `scaleX(${p.toFixed(4)})`;
    if (p < 1) {
      state.autoRaf = requestAnimationFrame(tick);
    }
  };
  state.autoRaf = requestAnimationFrame(tick);
}

function scheduleAuto() {
  if (state.autoTimer) clearTimeout(state.autoTimer);
  const remaining = Math.max(240, AUTO_MS - state.autoElapsed);
  state.autoTimer = setTimeout(() => {
    state.autoTimer = null;
    advanceAuto();
  }, remaining);
}

function startAuto({ reset = true } = {}) {
  if (state.view !== 'detail') return;
  if (reset) {
    state.autoElapsed = 0;
    resetAutoProgress();
  }
  state.autoOn = true;
  state.autoStart = performance.now();
  runAutoProgress();
  scheduleAuto();
  updateAutoUI();
}

function pauseAuto() {
  if (!state.autoOn) return;
  state.autoElapsed = clamp(state.autoElapsed + (performance.now() - state.autoStart), 0, AUTO_MS);
  state.autoOn = false;
  cancelAutoScheduling();
  updateAutoUI();
}

function advanceAuto() {
  if (!state.autoOn || state.view !== 'detail') return;
  const cur = getDish(state.dishId);
  if (!cur) return;
  if (cur.index >= N - 1) {
    state.autoOn = false;
    state.autoElapsed = 0;
    cancelAutoScheduling();
    updateAutoUI();
    startFinale();
    return;
  }
  switchDetail(DISHES[cur.index + 1], { direction: 1, keepAuto: true });
}

function toggleAuto() {
  if (state.view === 'home') {
    if (state.transitioning) return;
    const idx = state.hasViewed ? state.lastIndex : 0;
    openDetail(DISHES[idx].id, { auto: true, fromHome: true });
    return;
  }
  if (state.view === 'detail') {
    if (state.autoOn) {
      pauseAuto();
    } else {
      if (state.autoElapsed >= AUTO_MS - 80) state.autoElapsed = 0;
      startAuto({ reset: state.autoElapsed <= 0 });
    }
  }
}

function finishEntranceNow() {
  if (state.entranceTl) {
    try {
      state.entranceTl.kill();
    } catch (e) {
      /* noop */
    }
    state.entranceTl = null;
  }
  state.entranceDone = true;
  els.ringNodes.classList.remove('is-entering');
  els.ringNodes.classList.add('is-ready');
  els.ringNodes.querySelectorAll('.dish-node').forEach((node) => {
    node.classList.add('is-landed');
    gsap.set(node, { opacity: 1 });
    gsap.set(node.querySelector('.dish-label'), { opacity: 1 });
    gsap.set(node.querySelector('.dish-float'), { y: 0, rotation: 0, scale: 1, opacity: 1 });
  });
  gsap.set(els.homeCenter, { opacity: 1, y: 0 });
  gsap.set(els.ringDeco, { opacity: 1 });
  gsap.set(els.homeCenter.querySelectorAll('.center-cn .line, .center-en'), { opacity: 1 });
  gsap.set(els.homeCenter.querySelector('.center-ornament'), { opacity: 0.7 });
  gsap.set(els.centerHint, { opacity: 0.72 });
  stopFloatLoops(true);
}

/* ==========================================================================
   Detail view
   ========================================================================== */
function populateDetail(dish) {
  els.detailFood.src = dish.image;
  els.detailFood.alt = `${dish.cn} ${dish.en}`;
  els.detailCn.innerHTML = formatCn(dish.cn);
  els.detailEn.textContent = dish.en;
  els.detailNotes.textContent = dish.notes || '';
  els.detailIndex.innerHTML = `${pad2(dish.index + 1)} <i>/</i> ${pad2(N)}`;
  els.stageIndex.textContent = CN_NUMS[dish.index] || '';
  els.detailOverlay.innerHTML = '';
  try {
    els.detailFood.style.opacity = '1';
    els.detailFood.style.transform = '';
  } catch (e) {
    /* noop */
  }
}

function stopScene() {
  if (state.scene) {
    try {
      state.scene.stop();
    } catch (e) {
      console.warn('scene stop', e);
    }
    state.scene = null;
  }
  if (fx) {
    try {
      fx.clear();
    } catch (e) {
      /* noop */
    }
  }
  if (els.detailOverlay) els.detailOverlay.innerHTML = '';
}

function startScene(dish) {
  stopScene();
  try {
    gsap.set(els.detailFood, { clearProps: 'transform' });
    els.detailFood.style.transform = '';
    els.detailFood.style.opacity = '1';
    state.scene = createDetailScene(dish, {
      stage: els.detailStage,
      overlay: els.detailOverlay,
      foodEl: els.detailFood,
      fx,
      audio,
    });
    if (state.scene && typeof state.scene.play === 'function') state.scene.play();
  } catch (e) {
    console.warn('detail scene failed', e);
  }
}

async function waitImage(img, timeout = 450) {
  if (!img) return;
  if (img.complete && img.naturalWidth > 0) return;
  await Promise.race([
    new Promise((res) => {
      img.addEventListener('load', res, { once: true });
      img.addEventListener('error', res, { once: true });
    }),
    wait(timeout),
  ]);
}

function clearPendingHide() {
  if (state.hideDetailTimer) {
    clearTimeout(state.hideDetailTimer);
    state.hideDetailTimer = null;
  }
}

async function openDetail(id, { originEl = null, auto = false, fromHome = true } = {}) {
  if (state.view === 'intro' || state.view === 'finale' || state.transitioning) return;
  const dish = getDish(id);
  if (!dish) return;
  if (state.view !== 'home') {
    switchDetail(dish, { targetIndex: dish.index, keepAuto: auto });
    return;
  }
  state.transitioning = true;
  setMixerOpen(false);
  if (state.entered && !state.entranceDone) finishEntranceNow();
  clearPendingHide();
  state.dishId = id;
  state.lastIndex = dish.index;
  state.hasViewed = true;
  state.autoOn = false;
  state.autoElapsed = 0;
  cancelAutoScheduling();
  updateAutoUI();
  stopFloatLoops(false);

  const originImg = originEl ? originEl.querySelector('img') : null;
  const originRect = originImg ? originImg.getBoundingClientRect() : null;

  if (audio) {
    audio.ui('select');
    audio.enterDetail(id);
  }
  stopScene();
  populateDetail(dish);
  document.title = `${dish.cn} · 龙游十一味`;
  els.detailView.hidden = false;
  els.detailHead.style.opacity = '0';
  els.detailStage.style.opacity = '0';
  els.detailInfo.style.opacity = '0';
  els.detailFood.style.opacity = '0';
  gsap.set(els.detailInfo, { y: 10 });
  setView('detail');

  await nextFrame();
  await waitImage(els.detailFood);
  await nextFrame();
  const targetRect = els.detailFood.getBoundingClientRect();
  const canMorph =
    !reduceMotion &&
    originRect &&
    originRect.width > 8 &&
    targetRect.width > 20 &&
    targetRect.height > 20;

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    state.transitioning = false;
    if (auto) startAuto({ reset: true });
    else updateAutoUI();
  };

  if (canMorph) {
    const clone = document.createElement('img');
    clone.alt = '';
    clone.src = dish.image;
    clone.draggable = false;
    clone.className = 'detail-morph-clone';
    Object.assign(clone.style, {
      position: 'fixed',
      left: `${originRect.left}px`,
      top: `${originRect.top}px`,
      width: `${originRect.width}px`,
      height: `${originRect.height}px`,
      objectFit: 'contain',
      objectPosition: 'center',
      zIndex: '68',
      pointerEvents: 'none',
      userSelect: 'none',
      filter: 'drop-shadow(0 18px 24px rgba(82,54,26,0.22))',
      willChange: 'left, top, width, height',
    });
    els.app.appendChild(clone);
    gsap.to(els.detailHead, { opacity: 1, duration: 0.5, delay: 0.26, ease: 'power2.out' });
    gsap.to(els.detailStage, { opacity: 1, duration: 0.55, delay: 0.28, ease: 'power2.out' });
    gsap.to(els.detailInfo, { opacity: 1, y: 0, duration: 0.65, delay: 0.38, ease: 'power3.out' });
    gsap.to(clone, {
      left: targetRect.left,
      top: targetRect.top,
      width: targetRect.width,
      height: targetRect.height,
      duration: 0.72,
      ease: 'power3.inOut',
      onComplete: () => {
        els.detailFood.style.opacity = '1';
        clone.remove();
        startScene(dish);
        finish();
      },
    });
    // safety net
    setTimeout(() => {
      if (!finished) {
        if (clone.isConnected) clone.remove();
        els.detailFood.style.opacity = '1';
        if (!state.scene) startScene(dish);
        finish();
      }
    }, 1400);
  } else {
    gsap.to(els.detailHead, { opacity: 1, duration: 0.5, ease: 'power2.out' });
    gsap.to(els.detailStage, { opacity: 1, duration: 0.62, ease: 'power2.out' });
    gsap.to(els.detailInfo, { opacity: 1, y: 0, duration: 0.68, delay: 0.12, ease: 'power3.out' });
    els.detailFood.style.opacity = '1';
    startScene(dish);
    setTimeout(finish, 180);
  }
}

async function switchDetail(dish, { direction = 0, keepAuto = false } = {}) {
  if (state.view !== 'detail' || state.transitioning) return;
  if (!dish) return;
  state.transitioning = true;
  const wasAuto = keepAuto || state.autoOn;
  cancelAutoScheduling();
  state.autoOn = false;
  state.autoElapsed = 0;
  resetAutoProgress();
  stopScene();
  if (audio) {
    audio.ui('select');
    audio.enterDetail(dish.id);
  }

  const targets = [els.detailHead, els.detailStage, els.detailInfo];
  try {
    await gsap.to(targets, { opacity: 0, duration: 0.16, ease: 'power1.in' });
  } catch (e) {
    /* noop */
  }
  if (state.view !== 'detail') {
    state.transitioning = false;
    return;
  }

  state.dishId = dish.id;
  state.lastIndex = dish.index;
  state.hasViewed = true;
  populateDetail(dish);
  document.title = `${dish.cn} · 龙游十一味`;
  gsap.set(els.detailFood, { clearProps: 'transform' });
  els.detailFood.style.transform = '';
  els.detailFood.style.opacity = '1';
  els.detailOverlay.innerHTML = '';
  if (fx) fx.clear();

  await nextFrame();
  gsap.fromTo(
    els.detailStage,
    { opacity: 0, scale: 0.992 },
    { opacity: 1, scale: 1, duration: 0.5, ease: 'power2.out' },
  );
  gsap.to(els.detailHead, { opacity: 1, duration: 0.45, ease: 'power2.out' });
  gsap.fromTo(els.detailInfo, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.55, ease: 'power3.out' });
  startScene(dish);
  await wait(140);
  state.transitioning = false;
  if (wasAuto) startAuto({ reset: true });
  else updateAutoUI();
}

function adjacent(step) {
  if (state.view === 'finale' || state.view === 'intro' || state.transitioning) return;
  if (state.view === 'home') {
    if (!state.entranceDone && state.entered && !els.ringNodes.querySelector('.dish-node.is-landed')) return;
    let idx;
    if (!state.hasViewed) idx = step > 0 ? 0 : N - 1;
    else idx = (state.lastIndex + step + N) % N;
    openDetail(DISHES[idx].id, { auto: false, fromHome: true });
    return;
  }
  if (state.view !== 'detail') return;
  const cur = getDish(state.dishId);
  if (!cur) return;
  const keepAuto = state.autoOn;
  if (keepAuto && step > 0 && cur.index >= N - 1) {
    state.autoOn = false;
    state.autoElapsed = 0;
    cancelAutoScheduling();
    updateAutoUI();
    startFinale();
    return;
  }
  const idx = (cur.index + step + N) % N;
  switchDetail(DISHES[idx], { direction: step, keepAuto });
}

function returnHome() {
  if (state.view === 'finale') {
    exitFinale();
    return;
  }
  if (state.view !== 'detail' || state.transitioning) return;
  const cur = getDish(state.dishId);
  if (cur) state.lastIndex = cur.index;
  cancelAutoScheduling();
  state.autoOn = false;
  state.autoElapsed = 0;
  resetAutoProgress();
  stopScene();
  if (audio) {
    audio.ui('back');
    audio.enterHome();
  }
  state.dishId = null;
  document.title = TITLE;
  setView('home');
  updateAutoUI();
  clearPendingHide();
  state.hideDetailTimer = setTimeout(() => {
    if (state.view !== 'detail') els.detailView.hidden = true;
    state.hideDetailTimer = null;
  }, 650);
  // ensure home visuals are present
  ensureHomeVisible();
  startFloatLoops();
}

function ensureHomeVisible() {
  gsap.set(els.homeCenter, { opacity: 1, y: 0 });
  gsap.set(els.ringDeco, { opacity: 1 });
  gsap.set(els.centerHint, { opacity: 0.72 });
  els.ringNodes.classList.add('is-ready');
  els.ringNodes.classList.remove('is-entering');
  els.ringNodes.querySelectorAll('.dish-node').forEach((node) => {
    node.classList.add('is-landed');
    gsap.set(node, { opacity: 1 });
    gsap.set(node.querySelector('.dish-label'), { opacity: 1 });
    gsap.set(node.querySelector('.dish-float'), { y: 0, rotation: 0, scale: 1 });
  });
}

/* ==========================================================================
   Finale
   ========================================================================== */
function getRingPosition(index) {
  const geo = computeGeometry();
  const ang = START_ANGLE + (index * TAU) / N;
  return {
    x: geo.centerX + geo.R * Math.cos(ang),
    y: geo.centerY + geo.R * Math.sin(ang),
    w: geo.artW,
  };
}

function startFinale() {
  if (state.view === 'finale' || state.transitioning) return;
  setMixerOpen(false);
  if (state.view === 'intro') return;
  cancelAutoScheduling();
  state.autoOn = false;
  state.autoElapsed = 0;
  resetAutoProgress();
  updateAutoUI();
  state.transitioning = true;
  stopScene();
  if (audio) {
    audio.ui('select');
  }
  if (state.dishId) {
    const cur = getDish(state.dishId);
    if (cur) state.lastIndex = cur.index;
  }
  state.dishId = null;
  document.title = 'A Taste of Love · 龙游十一味';
  els.detailView.hidden = true;
  setView('finale');
  els.finaleLayer.setAttribute('aria-hidden', 'false');
  els.finaleLayer.innerHTML = '';
  try {
    state.finale = createFinale({
      layer: els.finaleLayer,
      dishes: DISHES,
      fx,
      audio,
      getRingPosition,
      onExit: () => exitFinale(),
      onReplay: () => {
        document.title = 'A Taste of Love · 龙游十一味';
      },
    });
    state.finale.start();
  } catch (e) {
    console.warn('finale failed', e);
    exitFinale();
    return;
  }
  setTimeout(() => {
    state.transitioning = false;
  }, 500);
}

function exitFinale() {
  if (state.finaleStopping) return;
  state.finaleStopping = true;
  const f = state.finale;
  state.finale = null;
  if (f) {
    try {
      f.stop();
    } catch (e) {
      console.warn('finale stop', e);
    }
  }
  els.finaleLayer.innerHTML = '';
  els.finaleLayer.setAttribute('aria-hidden', 'true');
  if (audio) audio.enterHome();
  state.autoOn = false;
  state.autoElapsed = 0;
  cancelAutoScheduling();
  resetAutoProgress();
  state.dishId = null;
  state.hasViewed = false;
  state.lastIndex = 0;
  document.title = TITLE;
  els.detailView.hidden = true;
  setView('home');
  updateAutoUI();
  ensureHomeVisible();
  stopFloatLoops(true);
  startFloatLoops();
  clearPendingHide();
  setTimeout(() => {
    state.finaleStopping = false;
    state.transitioning = false;
  }, 900);
}

/* ==========================================================================
   Entry
   ========================================================================== */
async function handleEntry() {
  if (state.entering || state.entered) return;
  state.entering = true;
  // Start audio unlock synchronously inside the user gesture, then let the
  // paper reveal begin immediately without waiting for the audio graph.
  let unlockPromise = Promise.resolve(false);
  if (audio) {
    try {
      unlockPromise = audio.unlock();
    } catch (e) {
      console.warn('audio unlock', e);
    }
  }
  els.entry.classList.add('is-leaving');
  setView('home');
  const hide = () => {
    els.entry.classList.add('is-hidden');
  };
  setTimeout(hide, reduceMotion ? 350 : 1220);

  if (audio) {
    try {
      await unlockPromise;
      audio.setVolume(state.volume);
      audio.setMuted(state.muted);
      audio.startAmbient();
      audio.enterHome();
      if (typeof audio.openingSwell === 'function') audio.openingSwell();
    } catch (e) {
      /* noop */
    }
  }
  try {
    await preloadPromise;
  } catch (e) {
    /* noop */
  }
  await wait(reduceMotion ? 120 : 380);
  state.entering = false;
  runEntrance();
}

function autostart() {
  els.entry.classList.add('is-hidden');
  state.entered = true;
  state.hasViewed = false;
  setView('home');
  updateAutoUI();
  setTimeout(() => runEntrance({ fast: false }), 60);
}

/* ==========================================================================
   Sound controls
   ========================================================================== */
function toggleMute() {
  state.muted = !state.muted;
  if (audio) {
    try {
      if (!audio.unlocked && typeof audio.unlock === 'function') {
        audio.unlock().then(() => {
          audio.setVolume(state.volume);
          audio.setMuted(state.muted);
          audio.startAmbient();
          if (state.view === 'home') {
            audio.enterHome();
            if (typeof audio.openingSwell === 'function') audio.openingSwell();
          } else if (state.view === 'detail' && state.dishId) audio.enterDetail(state.dishId);
        });
      } else {
        audio.setMuted(state.muted);
        audio.setVolume(state.volume);
        if (!state.muted) audio.ui('toggle');
      }
    } catch (e) {
      /* noop */
    }
  }
  updateSoundUI();
}

function onVolumeInput() {
  const v = Number(els.volume.value);
  state.volume = clamp(v / 100, 0, 1);
  if (audio) {
    try {
      audio.setVolume(state.volume);
    } catch (e) {
      /* noop */
    }
  }
}

/* ==========================================================================
   Events
   ========================================================================== */
function bindEvents() {
  // Entry: first gesture unlocks audio & starts the rain
  els.entry.addEventListener('click', (e) => {
    e.preventDefault();
    handleEntry();
  });
  els.entry.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleEntry();
    }
  });

  // Sound
  els.soundBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleMute();
  });
  els.volume.addEventListener('input', onVolumeInput);

  // Three-track mixer
  if (els.mixerBtn && els.mixerPanel) {
    els.mixerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setMixerOpen(!state.mixerOpen);
    });
    els.mixerPanel.addEventListener('click', (e) => e.stopPropagation());
    els.mixInputs.forEach((inp) => inp.addEventListener('input', onMixInput));
    document.addEventListener('pointerdown', (e) => {
      if (!state.mixerOpen) return;
      if (els.mixerPanel.contains(e.target) || els.audioCtl.contains(e.target)) return;
      setMixerOpen(false);
    });
  }

  // Brand
  els.brand.addEventListener('click', (e) => {
    e.preventDefault();
    if (state.view === 'finale') exitFinale();
    else if (state.view === 'detail') returnHome();
  });

  // Dock controls
  els.hudBottom.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'prev') {
      adjacent(-1);
    } else if (action === 'next') {
      adjacent(1);
    } else if (action === 'auto') {
      toggleAuto();
    } else if (action === 'home') {
      returnHome();
    } else if (action === 'finale') {
      if (state.view === 'detail' || state.view === 'home') startFinale();
    }
  });

  // Keyboard
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.mixerOpen) {
        e.preventDefault();
        setMixerOpen(false);
        return;
      }
      if (state.view === 'finale') {
        e.preventDefault();
        exitFinale();
      } else if (state.view === 'detail') {
        e.preventDefault();
        returnHome();
      } else if (state.entering) {
        // allow
      }
      return;
    }
    if (state.view === 'intro') {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleEntry();
      }
      return;
    }
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      adjacent(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      adjacent(1);
    } else if (e.key === 'm' || e.key === 'M') {
      toggleMute();
    } else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      toggleAuto();
    }
  });

  // Resize
  let resizeRaf = null;
  window.addEventListener('resize', () => {
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = null;
      if (fx) {
        try {
          fx.resize();
        } catch (e) {
          /* noop */
        }
      }
      if (state.view === 'home' || state.view === 'intro') {
        applyGeometry();
      }
    });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      // keep audio gentle; no hard pause so return feels continuous
    }
  });

  window.addEventListener('pointerdown', () => {
    // if audio somehow wasn't unlocked after entering (rare), unlock on any gesture
    if (state.entered && audio && !audio.unlocked) {
      audio
        .unlock()
        .then(() => {
          audio.setVolume(state.volume);
          audio.setMuted(state.muted);
          audio.startAmbient();
          if (state.view === 'home') {
            audio.enterHome();
            if (typeof audio.openingSwell === 'function') audio.openingSwell();
          } else if (state.view === 'detail' && state.dishId) audio.enterDetail(state.dishId);
        })
        .catch(() => {});
    }
  });
}

/* ==========================================================================
   Init
   ========================================================================== */
async function init() {
  // FX canvas
  try {
    fx = new FXEngine(els.fxCanvas);
  } catch (e) {
    console.warn('fx init', e);
    fx = null;
  }
  // Audio engine
  try {
    audio = new AudioEngine();
    audio.setVolume(state.volume);
    audio.setMuted(state.muted);
  } catch (e) {
    console.warn('audio init', e);
    audio = null;
  }

  await loadArt();
  buildNodes();
  applyGeometry();
  updateSoundUI();
  syncMixerUI();
  updateAutoUI();
  bindEvents();

  preloadPromise = preloadAssets();
  try {
    await preloadPromise;
  } catch (e) {
    /* noop */
  }
  state.ready = true;
  document.body.classList.add('is-ready');

  if (state.autostart) {
    autostart();
  } else {
    setView('intro');
    els.entry.classList.remove('is-hidden');
  }
}

init().catch((e) => {
  console.error('init failed', e);
  document.body.classList.add('is-ready');
});

// Lightweight debug handle for QA (not used by UI)
window.__longyou = {
  get state() {
    return state;
  },
  openDetail,
  startFinale,
  exitFinale,
  adjacent,
  toggleAuto,
  get audio() {
    return audio;
  },
  get fx() {
    return fx;
  },
};
