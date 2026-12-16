/**
 * 龙游十一味 · AudioEngine
 * ---------------------------------------------------------------------------
 * Web Audio sound engine with three independent mix tracks plus two adaptive
 * layers, all local:
 *   - BGM: an original Chinese-food-documentary-style cue loaded from
 *     `/assets/audio/bgm-longyou.m4a` (local file, looped; louder at opening
 *     and finale, ducked while viewing one dish).
 *   - Ambience: a light Jiangnan winter rain, distant birds and a faraway
 *     kitchen, synthesized at runtime (no external files).
 *   - Food SFX: eleven per-dish ASMR beds + one-shot cues, all synthesized at
 *     runtime (layered filtered noise, resonant filters, sine/triangle bodies,
 *     soft envelopes, gentle stereo placement and a short convolution reverb).
 *
 * Sound direction: intimate, warm, documentary-like food ASMR. No cartoon
 * effects, no voice-over. Nothing starts before the first user gesture.
 *
 * Public API (see CONTRACT.md §2):
 *   new AudioEngine()
 *   await unlock(); get unlocked()
 *   setMuted(bool); setVolume(0..1); get muted(); get volume()
 *   startAmbient(); enterHome(); enterDetail(dishId); leaveDetail();
 *   enterFinale(); leaveFinale(); openingSwell();
 *   setTrackVolume('bgm'|'ambience'|'sfx', 0..1); getTrackVolume(track);
 *   getTrackVolumes();
 *   cue(dishId, event); cueGlobal(event); ui(kind); dispose()
 *
 * Design rules:
 *   - Nothing starts until unlock() (called from a user gesture).
 *   - Every call is safe before unlock (state is remembered; one-shots drop).
 *   - All nodes auto-stop and disconnect; timers are tracked and cleared.
 *   - Master chain: master volume → gentle limiter → soft-clip → destination.
 */

/* ------------------------------------------------------------------------- */
/* Constants                                                                  */
/* ------------------------------------------------------------------------- */

/** Valid `cue(dishId, event)` events. */
const CUE_EVENTS = new Set([
  'steam', 'sizzle', 'crackle', 'crumb', 'drip', 'plop', 'slurp', 'spoon',
  'wobble', 'squish', 'chew', 'bite', 'bubble', 'chime', 'swell',
  'sniff', 'slosh', 'squeeze', 'stirfry', 'pillow', 'snap', 'land',
]);

/** Valid `cueGlobal(event)` events. */
const GLOBAL_EVENTS = new Set(['chime', 'swell', 'paper', 'whoosh']);

/** Valid `ui(kind)` kinds. */
const UI_KINDS = new Set(['hover', 'select', 'back', 'toggle', 'tick']);

/** Cue event → engine method. */
const CUE_METHODS = {
  steam: '_cueSteam',
  sizzle: '_cueSizzle',
  crackle: '_cueCrackle',
  crumb: '_cueCrumb',
  drip: '_cueDrip',
  plop: '_cuePlop',
  slurp: '_cueSlurp',
  spoon: '_cueSpoon',
  wobble: '_cueWobble',
  squish: '_cueSquish',
  chew: '_cueChew',
  bite: '_cueBite',
  bubble: '_cueBubble',
  chime: '_cueChime',
  swell: '_cueSwell',
  sniff: '_cueSniff',
  slosh: '_cueSlosh',
  squeeze: '_cueSqueeze',
  stirfry: '_cueStirfry',
  pillow: '_cuePillow',
  snap: '_cueSnap',
  land: '_cueLand',
};

/** Local BGM source (original composition; loops continuously). */
const BGM_URLS = ['/assets/audio/bgm-longyou.m4a', '/assets/audio/bgm-longyou.mp3'];

/**
 * Input gain trim for the BGM file. File master is normalised around
 * -14 dBFS RMS, so at the default 20% track level the music sits a few dB
 * above the ambience and clearly below food ASMR (see docs/audio-notes.md).
 */
const BGM_TRIM = 1.12;

/**
 * Start playback at the main theme (bar 4, ~11.25 s) instead of the quiet
 * three-bar intro, so the opening swell is genuinely warm and present. Once
 * the loop wraps it plays the full 0→end loop (after the outro it returns
 * through the intro and into the theme again).
 */
const BGM_START_OFFSET = 11.2;

/** Adaptive BGM levels by view (multiplier on the track volume). */
const BGM_FACTORS = {
  opening: 1.5,
  home: 1.0,
  detail: 0.5,
  finale: 1.5,
};

/** Default mix (UI exposes these as 0..100%). */
const TRACK_DEFAULTS = {
  bgm: 0.2,       // 20% — continuous documentary-style score
  ambience: 0.1,  // 10% — winter rain, distant birds, far kitchen
  sfx: 0.72,      // 72% — food beds and one-shot ASMR
};

/** Mix structure. Buses are relative to the master gain. */
const BUS = {
  ambient: 0.28,   // ~ -11 dB relative to master — clearly below dish ASMR
  dish: 0.55,      // dish bed ceiling
  finale: 0.36,    // low warm finale bed
  cue: 0.9,        // one-shot cues
  ui: 0.38,        // interface ticks
};

/** Per-bus convolution reverb send (relative to the bus level). */
const SENDS = {
  ambient: 0.24,
  dish: 0.10,
  finale: 0.24,
  cue: 0.17,
  ui: 0.06,
  bgm: 0.15,
};

const LIMITER = {
  threshold: -10,
  knee: 12,
  ratio: 12,
  attack: 0.003,
  release: 0.22,
};

const DEFAULT_VOLUME = 0.72;
const VOICE_CAP = 64;
const TICK_MS = 110;

/* ------------------------------------------------------------------------- */
/* Per-dish sound traits                                                      */
/* ------------------------------------------------------------------------- */
/**
 * Each dish has a small "color" used by every cue so the same event sounds
 * materially different across foods:
 *   bite/chew  : crisp | soft | meaty | sticky | jelly | soup
 *   steam      : dry | soft | wet | cool
 *   sizzle     : relative sizzle strength (0..1.3)
 *   crackle    : relative crisp-fracture strength
 *   crumb      : crumb tick weight
 *   drip       : oil | water | thick | sauce
 *   plop       : thick-drop weight
 *   slurp      : soup-intake weight
 *   spoon      : ceramic-spoon weight (chime kind gives the pitch family)
 *   squish     : spongy-press weight; squishTone: bun | cake | meat | sticky | bowl
 *   bubble     : base simmer-bubble frequency (Hz)
 *   chime      : glass | porcelain | ceramic
 *   swell      : warm | cool
 *   wet        : 0..1 steam wetness / liquid character
 *   bright     : 0.7..1.3 overall spectral tilt
 */
const TRAITS = {
  kaobing: {
    bite: 'crisp', chew: 'crisp', steam: 'dry', sizzle: 0.92, crackle: 0.9, crumb: 0.95,
    drip: 'oil', plop: 0.6, slurp: 0.32, spoon: 0.72, squish: 0.55, squishTone: 'bun',
    bubble: 210, chime: 'ceramic', swell: 'warm', wet: 0.26, bright: 1.02,
  },
  shuijinggao: {
    bite: 'jelly', chew: 'jelly', steam: 'cool', sizzle: 0.22, crackle: 0.16, crumb: 0.28,
    drip: 'water', plop: 0.9, slurp: 0.38, spoon: 0.95, squish: 0.68, squishTone: 'cake',
    bubble: 340, chime: 'glass', swell: 'cool', wet: 0.64, bright: 1.28,
  },
  yatou: {
    bite: 'meaty', chew: 'meaty', steam: 'wet', sizzle: 0.55, crackle: 0.22, crumb: 0.35,
    drip: 'sauce', plop: 0.78, slurp: 0.55, spoon: 0.68, squish: 0.5, squishTone: 'meat',
    bubble: 165, chime: 'ceramic', swell: 'warm', wet: 0.86, bright: 0.72,
  },
  fagao: {
    bite: 'soft', chew: 'soft', steam: 'soft', sizzle: 0.16, crackle: 0.13, crumb: 0.55,
    drip: 'water', plop: 0.5, slurp: 0.3, spoon: 0.68, squish: 1.05, squishTone: 'cake',
    bubble: 190, chime: 'ceramic', swell: 'warm', wet: 0.46, bright: 0.8,
  },
  conghuarou: {
    bite: 'crisp', chew: 'crisp', steam: 'dry', sizzle: 1.18, crackle: 1.25, crumb: 1.05,
    drip: 'oil', plop: 0.55, slurp: 0.32, spoon: 0.7, squish: 0.45, squishTone: 'bun',
    bubble: 200, chime: 'ceramic', swell: 'warm', wet: 0.32, bright: 1.1,
  },
  hu: {
    bite: 'soup', chew: 'soup', steam: 'wet', sizzle: 0.3, crackle: 0.15, crumb: 0.2,
    drip: 'thick', plop: 1.15, slurp: 1.05, spoon: 0.86, squish: 0.4, squishTone: 'bowl',
    bubble: 135, chime: 'ceramic', swell: 'warm', wet: 1.0, bright: 0.7,
  },
  duachang: {
    bite: 'sticky', chew: 'sticky', steam: 'wet', sizzle: 0.68, crackle: 0.38, crumb: 0.32,
    drip: 'oil', plop: 0.65, slurp: 0.45, spoon: 0.68, squish: 0.62, squishTone: 'sticky',
    bubble: 185, chime: 'ceramic', swell: 'warm', wet: 0.65, bright: 0.85,
  },
  huntun: {
    bite: 'soup', chew: 'soup', steam: 'wet', sizzle: 0.2, crackle: 0.13, crumb: 0.2,
    drip: 'water', plop: 0.85, slurp: 1.0, spoon: 1.0, squish: 0.4, squishTone: 'bowl',
    bubble: 360, chime: 'porcelain', swell: 'warm', wet: 0.96, bright: 0.95,
  },
  mantou: {
    bite: 'soft', chew: 'soft', steam: 'soft', sizzle: 0.15, crackle: 0.13, crumb: 0.5,
    drip: 'water', plop: 0.45, slurp: 0.25, spoon: 0.7, squish: 1.1, squishTone: 'bun',
    bubble: 180, chime: 'ceramic', swell: 'warm', wet: 0.5, bright: 0.82,
  },
  youdunzi: {
    bite: 'crisp', chew: 'crisp', steam: 'dry', sizzle: 1.28, crackle: 1.12, crumb: 0.98,
    drip: 'oil', plop: 0.55, slurp: 0.32, spoon: 0.7, squish: 0.42, squishTone: 'bun',
    bubble: 235, chime: 'ceramic', swell: 'warm', wet: 0.38, bright: 1.14,
  },
  rouyuan: {
    bite: 'soft', chew: 'soft', steam: 'soft', sizzle: 0.2, crackle: 0.16, crumb: 0.42,
    drip: 'sauce', plop: 0.6, slurp: 0.35, spoon: 0.7, squish: 0.95, squishTone: 'meat',
    bubble: 150, chime: 'ceramic', swell: 'warm', wet: 0.62, bright: 0.76,
  },
};

const DEFAULT_TRAITS = {
  bite: 'soft', chew: 'soft', steam: 'soft', sizzle: 0.4, crackle: 0.4, crumb: 0.5,
  drip: 'water', plop: 0.6, slurp: 0.4, spoon: 0.75, squish: 0.7, squishTone: 'bun',
  bubble: 200, chime: 'ceramic', swell: 'warm', wet: 0.5, bright: 0.9,
};

/* ------------------------------------------------------------------------- */
/* Dish bed recipes                                                           */
/* ------------------------------------------------------------------------- */
/**
 * Continuous ASMR texture per dish.
 *   layers: noise/tone layers created once and looped; `tremor` LFOs slowly
 *           modulate gain so the bed breathes organically and never loops
 *           audibly. `tremor.depth` is relative to the layer gain.
 *   events: sparse generative one-shots dispatched by the central ticker.
 *           `min`/`max` are seconds between events; `first` scales the first
 *           wait so beds settle before the first event.
 */
const BEDS = {
  // 烤饼 — low oven warmth + faint sizzle + occasional oil tick.
  kaobing: {
    layers: [
      { buf: 'brown', gain: 0.42, filters: [{ type: 'lowpass', freq: 210, q: 0.6 }], tremor: { rate: 0.07, depth: 0.18 } },
      { buf: 'pink', gain: 0.22, filters: [{ type: 'lowpass', freq: 520, q: 0.7 }], pan: -0.15, tremor: { rate: 0.11, depth: 0.2 } },
      { buf: 'white', gain: 0.16, filters: [{ type: 'highpass', freq: 1700, q: 0.7 }, { type: 'bandpass', freq: 3800, q: 0.8 }, { type: 'lowpass', freq: 7800, q: 0.6 }], pan: 0.22, tremor: [{ rate: 0.17, depth: 0.26 }, { rate: 0.41, depth: 0.11 }] },
      { buf: 'white', gain: 0.09, filters: [{ type: 'bandpass', freq: 2700, q: 1.6 }, { type: 'lowpass', freq: 6500, q: 0.6 }], pan: -0.32, tremor: { rate: 0.23, depth: 0.35 } },
      { kind: 'tone', wave: 'sine', freq: 68, gain: 0.05, tremor: { rate: 0.05, depth: 0.4 } },
      { kind: 'tone', wave: 'sine', freq: 102, gain: 0.028, tremor: { rate: 0.09, depth: 0.35 } },
    ],
    events: [
      { name: 'oilTick', min: 1.7, max: 4.2 },
      { name: 'crackleTick', min: 2.8, max: 5.6, cluster: [1, 2] },
    ],
  },

  // 水晶糕 — cool airy shimmer, very soft crystalline tones, faint ice/glass clink, subtle jelly resonance.
  shuijinggao: {
    layers: [
      { buf: 'brown', gain: 0.26, filters: [{ type: 'lowpass', freq: 160, q: 0.6 }], tremor: { rate: 0.06, depth: 0.2 } },
      { buf: 'pink', gain: 0.26, filters: [{ type: 'highpass', freq: 300, q: 0.5 }, { type: 'lowpass', freq: 1600, q: 0.6 }], pan: 0.1, tremor: { rate: 0.08, depth: 0.3 } },
      { buf: 'white', gain: 0.15, filters: [{ type: 'highpass', freq: 1300, q: 0.6 }, { type: 'bandpass', freq: 3100, q: 0.7 }, { type: 'lowpass', freq: 7500, q: 0.6 }], pan: -0.35, tremor: [{ rate: 0.09, depth: 0.32 }, { rate: 0.27, depth: 0.14 }] },
      { buf: 'white', gain: 0.11, filters: [{ type: 'bandpass', freq: 4600, q: 1.1 }, { type: 'lowpass', freq: 8500, q: 0.6 }], pan: 0.4, tremor: { rate: 0.13, depth: 0.38 } },
      { kind: 'tone', wave: 'sine', freq: 176, gain: 0.065, lowpass: 320, q: 0.8, tremor: { rate: 0.19, depth: 0.55 } },
      { kind: 'tone', wave: 'sine', freq: 1640, gain: 0.016, tremor: { rate: 0.07, depth: 0.7 } },
      { kind: 'tone', wave: 'sine', freq: 2310, gain: 0.011, tremor: { rate: 0.11, depth: 0.75 } },
      { kind: 'tone', wave: 'sine', freq: 3180, gain: 0.008, tremor: { rate: 0.05, depth: 0.7 } },
    ],
    events: [{ name: 'glassClink', min: 3.6, max: 8.0 }, { name: 'shimmer', min: 2.4, max: 5.6 }],
  },

  // 鸭头 — low braise simmer, soft bubbling, gentle steam.
  yatou: {
    layers: [
      { buf: 'brown', gain: 0.45, filters: [{ type: 'lowpass', freq: 170, q: 0.6 }], tremor: { rate: 0.06, depth: 0.2 } },
      { buf: 'pink', gain: 0.22, filters: [{ type: 'bandpass', freq: 380, q: 0.9 }, { type: 'lowpass', freq: 1400, q: 0.6 }], tremor: { rate: 0.21, depth: 0.3 } },
      { buf: 'white', gain: 0.12, filters: [{ type: 'bandpass', freq: 240, q: 3.0 }, { type: 'lowpass', freq: 900, q: 0.6 }], tremor: [{ rate: 0.31, depth: 0.45 }, { rate: 0.12, depth: 0.2 }] },
      { buf: 'white', gain: 0.085, filters: [{ type: 'highpass', freq: 1800, q: 0.6 }, { type: 'bandpass', freq: 3200, q: 0.7 }, { type: 'lowpass', freq: 6800, q: 0.6 }], pan: 0.2, tremor: { rate: 0.09, depth: 0.45 } },
      { kind: 'tone', wave: 'sine', freq: 92, gain: 0.06, tremor: { rate: 0.05, depth: 0.35 } },
      { kind: 'tone', wave: 'sine', freq: 138, gain: 0.032, tremor: { rate: 0.08, depth: 0.4 } },
    ],
    events: [
      { name: 'bubble', min: 1.15, max: 2.6, cluster: [1, 2], style: 'braise' },
      { name: 'puff', min: 5.0, max: 9.0, style: 'wet' },
      { name: 'slosh', min: 5.0, max: 8.4 },
      { name: 'sniff', min: 9.5, max: 15.0 },
    ],
  },

  // 发糕 — soft steamer hiss + airy sponge room tone, sparse tiny steam puffs.
  fagao: {
    layers: [
      { buf: 'brown', gain: 0.34, filters: [{ type: 'lowpass', freq: 190, q: 0.6 }], tremor: { rate: 0.06, depth: 0.18 } },
      { buf: 'pink', gain: 0.24, filters: [{ type: 'lowpass', freq: 780, q: 0.6 }], pan: 0.12, tremor: { rate: 0.12, depth: 0.25 } },
      { buf: 'white', gain: 0.13, filters: [{ type: 'highpass', freq: 2400, q: 0.6 }, { type: 'bandpass', freq: 4200, q: 0.7 }, { type: 'lowpass', freq: 7500, q: 0.6 }], pan: 0.28, tremor: [{ rate: 0.08, depth: 0.35 }, { rate: 0.37, depth: 0.12 }] },
      { buf: 'white', gain: 0.1, filters: [{ type: 'highpass', freq: 1800, q: 0.6 }, { type: 'bandpass', freq: 3300, q: 0.8 }, { type: 'lowpass', freq: 7000, q: 0.6 }], pan: -0.34, tremor: { rate: 0.15, depth: 0.4 } },
      { kind: 'tone', wave: 'sine', freq: 118, gain: 0.045, tremor: { rate: 0.07, depth: 0.35 } },
      { kind: 'tone', wave: 'sine', freq: 177, gain: 0.022, tremor: { rate: 0.1, depth: 0.4 } },
    ],
    events: [{ name: 'puff', min: 3.2, max: 6.5, style: 'soft' }],
  },

  // 葱花肉 — light crisp sizzle + occasional short crackle ticks.
  conghuarou: {
    layers: [
      { buf: 'brown', gain: 0.34, filters: [{ type: 'lowpass', freq: 230, q: 0.6 }], tremor: { rate: 0.08, depth: 0.2 } },
      { buf: 'pink', gain: 0.17, filters: [{ type: 'bandpass', freq: 680, q: 0.8 }, { type: 'lowpass', freq: 2000, q: 0.6 }], pan: -0.1 },
      { buf: 'white', gain: 0.24, filters: [{ type: 'highpass', freq: 1500, q: 0.7 }, { type: 'bandpass', freq: 3600, q: 0.85 }, { type: 'lowpass', freq: 8000, q: 0.6 }], pan: -0.18, tremor: [{ rate: 0.19, depth: 0.3 }, { rate: 0.53, depth: 0.12 }] },
      { buf: 'white', gain: 0.15, filters: [{ type: 'highpass', freq: 2600, q: 0.7 }, { type: 'bandpass', freq: 5600, q: 1.0 }, { type: 'lowpass', freq: 9000, q: 0.6 }], pan: 0.36, tremor: { rate: 0.27, depth: 0.35 } },
      { buf: 'white', gain: 0.09, filters: [{ type: 'bandpass', freq: 2300, q: 2.2 }, { type: 'lowpass', freq: 7000, q: 0.6 }], pan: 0.1, tremor: { rate: 0.44, depth: 0.5 } },
    ],
    events: [
      { name: 'crackleTick', min: 0.9, max: 2.6, cluster: [1, 3] },
      { name: 'sizzleBreath', min: 4.0, max: 8.0 },
    ],
  },

  // 糊 — thick porridge bubbling, low viscous simmer, occasional soft spoon/swirl texture.
  hu: {
    layers: [
      { buf: 'brown', gain: 0.46, filters: [{ type: 'lowpass', freq: 150, q: 0.6 }], tremor: { rate: 0.05, depth: 0.18 } },
      { buf: 'pink', gain: 0.26, filters: [{ type: 'bandpass', freq: 330, q: 1.2 }, { type: 'lowpass', freq: 1300, q: 0.6 }], tremor: { rate: 0.22, depth: 0.32 } },
      { buf: 'white', gain: 0.14, filters: [{ type: 'bandpass', freq: 190, q: 4.0 }, { type: 'lowpass', freq: 800, q: 0.6 }], tremor: [{ rate: 0.29, depth: 0.5 }, { rate: 0.11, depth: 0.25 }] },
      { buf: 'white', gain: 0.095, filters: [{ type: 'bandpass', freq: 780, q: 1.8 }, { type: 'lowpass', freq: 2400, q: 0.6 }], pan: 0.22, tremor: { rate: 0.16, depth: 0.5 } },
      { buf: 'white', gain: 0.1, filters: [{ type: 'highpass', freq: 1600, q: 0.6 }, { type: 'bandpass', freq: 2700, q: 0.8 }, { type: 'lowpass', freq: 6500, q: 0.6 }], pan: -0.2, tremor: { rate: 0.08, depth: 0.45 } },
      { kind: 'tone', wave: 'sine', freq: 84, gain: 0.045, tremor: { rate: 0.06, depth: 0.35 } },
    ],
    events: [
      { name: 'bubble', min: 1.05, max: 2.35, cluster: [1, 2], style: 'thick' },
      { name: 'puff', min: 4.4, max: 8.0, style: 'wet' },
      { name: 'swirl', min: 5.8, max: 10.5 },
    ],
  },

  // dua肠 — sticky gentle sizzle, low glossy resonance, occasional sticky tick.
  duachang: {
    layers: [
      { buf: 'brown', gain: 0.4, filters: [{ type: 'lowpass', freq: 195, q: 0.6 }], tremor: { rate: 0.07, depth: 0.18 } },
      { buf: 'pink', gain: 0.18, filters: [{ type: 'bandpass', freq: 520, q: 2.6 }, { type: 'lowpass', freq: 1600, q: 0.6 }], tremor: { rate: 0.24, depth: 0.4 } },
      { buf: 'white', gain: 0.16, filters: [{ type: 'highpass', freq: 1400, q: 0.7 }, { type: 'bandpass', freq: 3200, q: 0.9 }, { type: 'lowpass', freq: 7600, q: 0.6 }], pan: 0.22, tremor: [{ rate: 0.16, depth: 0.32 }, { rate: 0.47, depth: 0.14 }] },
      { buf: 'white', gain: 0.1, filters: [{ type: 'highpass', freq: 2400, q: 0.7 }, { type: 'bandpass', freq: 5200, q: 1.1 }, { type: 'lowpass', freq: 8600, q: 0.6 }], pan: -0.3, tremor: { rate: 0.31, depth: 0.4 } },
      { kind: 'tone', wave: 'sine', freq: 104, gain: 0.05, tremor: { rate: 0.06, depth: 0.4 } },
      { kind: 'tone', wave: 'triangle', freq: 158, gain: 0.024, lowpass: 420, q: 0.8, tremor: { rate: 0.13, depth: 0.5 } },
    ],
    events: [
      { name: 'stickyTick', min: 1.5, max: 3.6 },
      { name: 'sizzleBreath', min: 5.0, max: 9.0, soft: true },
    ],
  },

  // 清朝馄饨 — delicate broth shimmer, gentle bubble, faint ceramic.
  huntun: {
    layers: [
      { buf: 'brown', gain: 0.36, filters: [{ type: 'lowpass', freq: 180, q: 0.6 }], tremor: { rate: 0.06, depth: 0.2 } },
      { buf: 'pink', gain: 0.25, filters: [{ type: 'bandpass', freq: 1300, q: 0.7 }, { type: 'lowpass', freq: 4000, q: 0.6 }], pan: -0.18, tremor: { rate: 0.11, depth: 0.35 } },
      { buf: 'white', gain: 0.175, filters: [{ type: 'highpass', freq: 1200, q: 0.6 }, { type: 'bandpass', freq: 2700, q: 0.85 }, { type: 'lowpass', freq: 7200, q: 0.6 }], pan: 0.26, tremor: [{ rate: 0.09, depth: 0.4 }, { rate: 0.33, depth: 0.15 }] },
      { buf: 'white', gain: 0.125, filters: [{ type: 'bandpass', freq: 3700, q: 1.1 }, { type: 'lowpass', freq: 8000, q: 0.6 }], pan: -0.32, tremor: { rate: 0.14, depth: 0.45 } },
      { kind: 'tone', wave: 'sine', freq: 146, gain: 0.05, tremor: { rate: 0.07, depth: 0.4 } },
    ],
    events: [
      { name: 'bubble', min: 1.8, max: 3.8, cluster: [1, 2], style: 'delicate' },
      { name: 'ceramicTouch', min: 6.5, max: 12.0 },
      { name: 'puff', min: 5.5, max: 9.5, style: 'wet' },
    ],
  },

  // 葱花馒头 — soft steamer hiss + warm pillowy room tone.
  mantou: {
    layers: [
      { buf: 'brown', gain: 0.4, filters: [{ type: 'lowpass', freq: 175, q: 0.6 }], tremor: { rate: 0.05, depth: 0.18 } },
      { buf: 'pink', gain: 0.26, filters: [{ type: 'lowpass', freq: 650, q: 0.6 }], pan: 0.1, tremor: { rate: 0.1, depth: 0.25 } },
      { buf: 'white', gain: 0.13, filters: [{ type: 'highpass', freq: 2300, q: 0.6 }, { type: 'bandpass', freq: 3800, q: 0.7 }, { type: 'lowpass', freq: 7400, q: 0.6 }], pan: -0.22, tremor: [{ rate: 0.08, depth: 0.38 }, { rate: 0.35, depth: 0.12 }] },
      { buf: 'white', gain: 0.095, filters: [{ type: 'highpass', freq: 1600, q: 0.6 }, { type: 'bandpass', freq: 3000, q: 0.85 }, { type: 'lowpass', freq: 6800, q: 0.6 }], pan: 0.34, tremor: { rate: 0.14, depth: 0.42 } },
      { buf: 'pink', gain: 0.12, filters: [{ type: 'bandpass', freq: 950, q: 0.6 }, { type: 'lowpass', freq: 2400, q: 0.6 }], pan: -0.1, tremor: { rate: 0.12, depth: 0.35 } },
      { kind: 'tone', wave: 'sine', freq: 112, gain: 0.05, tremor: { rate: 0.06, depth: 0.35 } },
      { kind: 'tone', wave: 'sine', freq: 168, gain: 0.025, tremor: { rate: 0.09, depth: 0.4 } },
    ],
    events: [
      { name: 'puff', min: 3.0, max: 6.2, style: 'soft' },
      { name: 'basketThump', min: 7.0, max: 13.0 },
      { name: 'stirfry', min: 5.6, max: 9.8 },
      { name: 'pillow', min: 4.4, max: 7.6 },
    ],
  },

  // 油墩子 — frying oil sizzle, fine bubbles, sparse crisp ticks.
  youdunzi: {
    layers: [
      { buf: 'brown', gain: 0.32, filters: [{ type: 'lowpass', freq: 250, q: 0.6 }], tremor: { rate: 0.08, depth: 0.2 } },
      { buf: 'pink', gain: 0.16, filters: [{ type: 'bandpass', freq: 760, q: 0.8 }, { type: 'lowpass', freq: 2200, q: 0.6 }], pan: 0.08 },
      { buf: 'white', gain: 0.26, filters: [{ type: 'highpass', freq: 1500, q: 0.7 }, { type: 'bandpass', freq: 3700, q: 0.75 }, { type: 'lowpass', freq: 8200, q: 0.6 }], pan: 0.12, tremor: [{ rate: 0.21, depth: 0.3 }, { rate: 0.61, depth: 0.13 }] },
      { buf: 'white', gain: 0.16, filters: [{ type: 'highpass', freq: 2700, q: 0.7 }, { type: 'bandpass', freq: 6000, q: 1.15 }, { type: 'lowpass', freq: 9200, q: 0.6 }], pan: -0.36, tremor: { rate: 0.29, depth: 0.38 } },
      { buf: 'white', gain: 0.095, filters: [{ type: 'bandpass', freq: 2100, q: 2.4 }, { type: 'lowpass', freq: 7000, q: 0.6 }], pan: -0.05, tremor: { rate: 0.47, depth: 0.55 } },
    ],
    events: [
      { name: 'fineBubble', min: 0.6, max: 1.5 },
      { name: 'crackleTick', min: 2.2, max: 4.8, cluster: [1, 2] },
      { name: 'sizzleBreath', min: 3.6, max: 7.0 },
    ],
  },

  // 肉圆 — bamboo steamer steam hiss, gentle low simmer, soft thumps.
  rouyuan: {
    layers: [
      { buf: 'brown', gain: 0.43, filters: [{ type: 'lowpass', freq: 155, q: 0.6 }], tremor: { rate: 0.06, depth: 0.2 } },
      { buf: 'pink', gain: 0.22, filters: [{ type: 'bandpass', freq: 360, q: 1.3 }, { type: 'lowpass', freq: 1300, q: 0.6 }], tremor: { rate: 0.19, depth: 0.32 } },
      { buf: 'white', gain: 0.13, filters: [{ type: 'highpass', freq: 2400, q: 0.6 }, { type: 'bandpass', freq: 3900, q: 0.65 }, { type: 'lowpass', freq: 7400, q: 0.6 }], pan: 0.24, tremor: [{ rate: 0.09, depth: 0.38 }, { rate: 0.36, depth: 0.12 }] },
      { buf: 'white', gain: 0.095, filters: [{ type: 'highpass', freq: 1700, q: 0.6 }, { type: 'bandpass', freq: 3100, q: 0.8 }, { type: 'lowpass', freq: 6800, q: 0.6 }], pan: -0.3, tremor: { rate: 0.13, depth: 0.4 } },
      { buf: 'pink', gain: 0.11, filters: [{ type: 'bandpass', freq: 560, q: 2.0 }, { type: 'lowpass', freq: 1800, q: 0.6 }], pan: 0.05, tremor: { rate: 0.16, depth: 0.35 } },
      { kind: 'tone', wave: 'sine', freq: 86, gain: 0.052, tremor: { rate: 0.05, depth: 0.35 } },
      { kind: 'tone', wave: 'sine', freq: 129, gain: 0.027, tremor: { rate: 0.08, depth: 0.4 } },
    ],
    events: [
      { name: 'softThump', min: 2.8, max: 5.6 },
      { name: 'puff', min: 4.2, max: 7.6, style: 'soft' },
      { name: 'bubble', min: 2.0, max: 4.4, cluster: [1, 1], style: 'braise' },
    ],
  },
};

/** Low warm bed for the finale (rides on the finale bus, under the ambient). */
const FINALE_LAYERS = [
  { buf: 'brown', gain: 0.36, filters: [{ type: 'lowpass', freq: 170, q: 0.6 }], tremor: { rate: 0.05, depth: 0.22 } },
  { buf: 'pink', gain: 0.18, filters: [{ type: 'lowpass', freq: 720, q: 0.6 }], pan: 0.08, tremor: [{ rate: 0.07, depth: 0.35 }, { rate: 0.17, depth: 0.15 }] },
  { buf: 'white', gain: 0.07, filters: [{ type: 'highpass', freq: 1700, q: 0.6 }, { type: 'bandpass', freq: 3000, q: 0.7 }, { type: 'lowpass', freq: 7000, q: 0.6 }], pan: -0.3, tremor: { rate: 0.09, depth: 0.45 } },
  { kind: 'tone', wave: 'sine', freq: 96, gain: 0.055, tremor: { rate: 0.06, depth: 0.4 } },
  { kind: 'tone', wave: 'sine', freq: 145, gain: 0.03, tremor: { rate: 0.08, depth: 0.45 } },
  { kind: 'tone', wave: 'sine', freq: 193, gain: 0.015, tremor: { rate: 0.11, depth: 0.5 } },
];

/* ------------------------------------------------------------------------- */
/* Small utilities                                                            */
/* ------------------------------------------------------------------------- */

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const rand = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const jitter = (v, amt) => v * (1 + (Math.random() * 2 - 1) * amt);

/** Soft-clip curve: transparent below 0.72, tanh-limited above (anti-clipping safety). */
function makeSoftClipCurve() {
  const n = 2049;
  const curve = new Float32Array(n);
  const knee = 0.72;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    curve[i] = a <= knee ? x : Math.sign(x) * (knee + (1 - knee) * Math.tanh((a - knee) / (1 - knee)));
  }
  return curve;
}

/**
 * Generate a short warm stereo impulse response, energy-normalized per channel
 * (Σh² = 1). Used with `ConvolverNode.normalize = false`, so that for noise-like
 * input the wet RMS is roughly equal to the dry RMS before the send gain: wet
 * level ≈ send × reverbOut. Low-passed decaying noise with a gentle attack and
 * a tail that darkens over time.
 */
function makeImpulseResponse(ctx, seconds = 1.9, decay = 3.1) {
  const rate = ctx.sampleRate || 44100;
  const len = Math.max(64, Math.floor(rate * seconds));
  const buf = ctx.createBuffer(2, len, rate);
  const pre = Math.floor(rate * 0.008);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    let energy = 0;
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / (len - pre);
      const env = Math.pow(1 - t, decay) * (1 - Math.exp(-(i - pre) / (rate * 0.006)));
      const white = Math.random() * 2 - 1;
      const coef = 0.32 - 0.22 * t;
      lp += coef * (white - lp);
      const s = lp * env;
      data[i] = s;
      energy += s * s;
    }
    const norm = energy > 1e-9 ? 1 / Math.sqrt(energy) : 1;
    for (let i = 0; i < len; i++) data[i] *= norm;
  }
  return buf;
}

/**
 * Generate a seamlessly loopable mono noise buffer.
 *   white : flat hiss (rain, sizzle, air)
 *   pink  : 1/f noise (rain wash, room air, steam body)
 *   brown : 1/f² noise, high-passed ~35 Hz to drop subsonic drift (warmth, hum)
 * The loop point is crossfaded over 80 ms so there is no audible click.
 */
function makeNoiseData(kind, rate) {
  const secs = kind === 'brown' ? 4.0 : kind === 'pink' ? 3.4 : 2.8;
  const N = Math.floor(rate * secs);
  const F = Math.floor(rate * 0.08);
  const raw = new Float32Array(N + F);

  if (kind === 'pink') {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < raw.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.12;
      b6 = w * 0.115926;
    }
  } else if (kind === 'brown') {
    // Leaky integrator + one-pole high-pass (~35 Hz) to remove subsonic/DC drift.
    let lp = 0;
    const rc = 1 / (2 * Math.PI * 35 / rate);
    const alpha = rc / (rc + 1 / rate);
    let hpIn = 0;
    let hpOut = 0;
    for (let i = 0; i < raw.length; i++) {
      const w = Math.random() * 2 - 1;
      lp = (lp + 0.02 * w) / 1.02;
      const x = lp * 3.5;
      const y = alpha * (hpOut + x - hpIn);
      hpIn = x;
      hpOut = y;
      raw[i] = y;
    }
  } else {
    for (let i = 0; i < raw.length; i++) raw[i] = Math.random() * 2 - 1;
  }

  // Seamless loop: output[0..F) blends raw[N..N+F) → raw[0..F) so that
  // out[N-1] (= raw[N-1]) flows into out[0] (= raw[N]).
  const data = new Float32Array(N);
  for (let i = 0; i < F; i++) {
    const a = i / F;
    data[i] = raw[i] * a + raw[N + i] * (1 - a);
  }
  for (let i = F; i < N; i++) data[i] = raw[i];

  // Remove DC and peak-normalize to 0.92.
  let sum = 0;
  for (let i = 0; i < N; i++) sum += data[i];
  const mean = sum / N;
  let peak = 0;
  for (let i = 0; i < N; i++) {
    data[i] -= mean;
    const a = Math.abs(data[i]);
    if (a > peak) peak = a;
  }
  const norm = peak > 1e-6 ? 0.92 / peak : 1;
  for (let i = 0; i < N; i++) data[i] = clamp(data[i] * norm, -1, 1);
  return { data, rate };
}

/* ------------------------------------------------------------------------- */
/* AudioEngine                                                                */
/* ------------------------------------------------------------------------- */

export class AudioEngine {
  /**
   * @param {{ volume?: number }} [options] optional initial master volume (0..1)
   */
  constructor(options = {}) {
    // Public state
    this._volume = clamp(Number.isFinite(options && options.volume) ? options.volume : DEFAULT_VOLUME, 0, 1);
    this._muted = false;
    this._unlocked = false;

    // Audio graph (created lazily on unlock)
    this._ctx = null;
    this._g = null;
    this._buffers = null;
    this._unlocking = null;
    this._disposed = false;

    // Sound objects
    this._ambient = null;
    this._bed = null;
    this._finale = null;
    this._nextAmbient = null;

    // Local BGM (original cue loaded once, loops continuously)
    this._bgm = null;
    this._bgmBuffer = null;
    this._bgmLoading = null;
    this._bgmUrl = null;
    this._bgmMode = 'home';
    this._bgmSwellToken = 0;

    // Three independent mix tracks (0..1) + master volume
    this._trackVolumes = { bgm: TRACK_DEFAULTS.bgm, ambience: TRACK_DEFAULTS.ambience, sfx: TRACK_DEFAULTS.sfx };

    // Desired state (applied on unlock / resume)
    this._view = 'home';
    this._desiredDish = null;
    this._ambientWanted = true;
    this._wantFinale = false;

    // Scheduling / lifecycle
    this._ticker = null;
    this._hidden = false;
    this._visHandler = null;
    this._stateHandler = null;
    this._timers = new Set();
    this._voices = new Set();
    this._retiring = new Set();
    this._warned = null;
    this._cueLast = Object.create(null);
    this._uiLast = Object.create(null);
  }

  /* ----------------------------------------------------------------------- */
  /* Public API                                                              */
  /* ----------------------------------------------------------------------- */

  /** True once the AudioContext has been created and is running. */
  get unlocked() {
    return !!(this._unlocked && this._ctx && this._ctx.state === 'running' && !this._disposed);
  }

  /** @returns {boolean} current mute state */
  get muted() {
    return this._muted;
  }

  /** @returns {number} current master volume 0..1 */
  get volume() {
    return this._volume;
  }

  /**
   * First user gesture: lazily create and resume the AudioContext, build the
   * graph, and apply any state requested before unlock. Safe to call again.
   * @returns {Promise<boolean>} resolves true when audio is running
   */
  async unlock() {
    if (this._disposed) return false;
    if (this._ctx) {
      if (this._ctx.state !== 'running') {
        try { await this._ctx.resume(); } catch (err) { /* ignore */ }
      }
      this._unlocked = this._ctx.state === 'running';
      if (this._unlocked) this._applyDesiredState();
      return this._unlocked;
    }
    if (!this._unlocking) {
      this._unlocking = this._createAndResume()
        .catch((err) => { this._warn(err); return false; })
        .finally(() => { this._unlocking = null; });
    }
    return this._unlocking;
  }

  /** Mute/unmute smoothly (applied immediately, also remembered pre-unlock). */
  setMuted(muted) {
    const m = !!muted;
    if (m === this._muted) return;
    this._muted = m;
    this._applyMasterGain(true);
  }

  /** Set master volume 0..1 (applied smoothly, also remembered pre-unlock). */
  setVolume(volume) {
    const v = Number.isFinite(volume) ? clamp(volume, 0, 1) : this._volume;
    this._volume = v;
    this._applyMasterGain(true);
  }

  /** @returns {number} independent track volume 0..1 */
  getTrackVolume(track) {
    return this._trackVolumes[track] != null ? this._trackVolumes[track] : 0;
  }

  /** @returns {{bgm:number, ambience:number, sfx:number}} current track volumes 0..1 */
  getTrackVolumes() {
    return { ...this._trackVolumes };
  }

  /**
   * Adjust one of the three independent tracks: `bgm`, `ambience` or `sfx`.
   * 0..1; applied smoothly and remembered pre-unlock. `sfx` governs both dish
   * beds and food one-shots.
   */
  setTrackVolume(track, value) {
    if (!Object.prototype.hasOwnProperty.call(TRACK_DEFAULTS, track)) return;
    const v = Number.isFinite(Number(value)) ? clamp(Number(value), 0, 1) : this._trackVolumes[track];
    this._trackVolumes[track] = v;
    if (!this._canPlay()) return;
    if (track === 'bgm') {
      this._applyBgmGain(this._bgmMode, 0.12);
    } else {
      this._applyTrackGains(0.12);
    }
  }

  /** Start (or ensure) the ambient bed and the local BGM. Remembered if called before unlock. */
  startAmbient() {
    if (this._disposed) return;
    this._ambientWanted = true;
    if (this._canPlay()) {
      this._ensureAmbient();
      this._ensureBgm();
    }
  }

  /**
   * Opening flourish: lift the BGM for the first few seconds, then settle into
   * the home mix. Ignored if the user has already left home.
   */
  openingSwell() {
    if (this._disposed) return;
    this._bgmMode = 'opening';
    this._bgmSwellToken++;
    const token = this._bgmSwellToken;
    if (this._canPlay()) {
      this._ensureBgm();
      this._applyBgmGain('opening', 1.8);
    }
    this._later(5200, () => {
      if (this._disposed || token !== this._bgmSwellToken) return;
      if (this._bgmMode !== 'opening') return;
      this._bgmMode = 'home';
      if (this._canPlay()) this._applyBgmGain('home', 2.6);
    });
  }

  /** Home mix: ambient + BGM at base level; stop dish/finale beds. */
  enterHome() {
    if (this._disposed) return;
    this._view = 'home';
    this._desiredDish = null;
    this._wantFinale = false;
    this._setBgmMode('home', 1.0);
    if (!this._canPlay()) return;
    this._ensureAmbient();
    this._ensureBgm();
    this._stopBed(0.65);
    this._stopFinale(0.7);
  }

  /**
   * Ambient + dish-specific ASMR bed, crossfading from the previous dish.
   * Re-entering the same dish is a safe no-op; unknown ids fall back to ambient.
   */
  enterDetail(dishId) {
    if (this._disposed) return;
    this._view = 'detail';
    this._desiredDish = dishId || null;
    this._wantFinale = false;
    this._ambientWanted = true;
    // Duck the BGM while the user is tasting one dish.
    this._setBgmMode('detail', 0.9);
    if (!this._canPlay()) return;
    this._ensureBgm();
    this._applyDetail(this._desiredDish);
  }

  /** Fade the dish bed out; ambient keeps playing. */
  leaveDetail() {
    if (this._disposed) return;
    this._view = 'home';
    this._desiredDish = null;
    this._setBgmMode('home', 0.9);
    if (!this._canPlay()) return;
    this._stopBed(0.65);
    this._ensureAmbient();
    this._ensureBgm();
  }

  /** Ambient + low warm bed for the finale; fades the dish bed out. */
  enterFinale() {
    if (this._disposed) return;
    this._view = 'finale';
    this._desiredDish = null;
    this._wantFinale = true;
    this._ambientWanted = true;
    // Finale is the emotional crest: bring the BGM back up.
    this._setBgmMode('finale', 1.2);
    if (!this._canPlay()) return;
    this._ensureAmbient();
    this._ensureBgm();
    this._stopBed(0.65);
    this._startFinale();
  }

  /** Fade the finale bed back out; ambient keeps playing. */
  leaveFinale() {
    if (this._disposed) return;
    this._wantFinale = false;
    if (this._view === 'finale') this._view = 'home';
    this._setBgmMode('home', 0.9);
    if (!this._canPlay()) return;
    this._stopFinale(0.8);
    this._ensureAmbient();
    this._ensureBgm();
  }

  /**
   * Fire a dish-sensitive one-shot cue at the current moment.
   * Unknown dish ids use neutral traits; unknown events and pre-unlock calls
   * are ignored silently. Never throws.
   */
  cue(dishId, event) {
    if (!this._canPlay() || this._muted || this._voices.size >= VOICE_CAP) return;
    if (!CUE_EVENTS.has(event)) return;
    const method = CUE_METHODS[event];
    if (!method) return;
    const now = this._ctx.currentTime;
    const key = `${dishId}:${event}`;
    if (this._cueLast[key] !== undefined && now - this._cueLast[key] < 0.04) return;
    this._cueLast[key] = now;
    const traits = TRAITS[dishId] || DEFAULT_TRAITS;
    try {
      this[method](dishId, traits, now + 0.012);
    } catch (err) {
      this._warn(err);
    }
  }

  /** Fire a global one-shot: chime | swell | paper | whoosh. Never throws. */
  cueGlobal(event) {
    if (!this._canPlay() || this._muted || this._voices.size >= VOICE_CAP) return;
    if (!GLOBAL_EVENTS.has(event)) return;
    const now = this._ctx.currentTime;
    const key = `global:${event}`;
    if (this._cueLast[key] !== undefined && now - this._cueLast[key] < 0.05) return;
    this._cueLast[key] = now;
    try {
      const t0 = now + 0.012;
      if (event === 'chime') this._globalChime(t0);
      else if (event === 'swell') this._globalSwell(t0);
      else if (event === 'paper') this._globalPaper(t0);
      else if (event === 'whoosh') this._globalWhoosh(t0);
    } catch (err) {
      this._warn(err);
    }
  }

  /** Fire a quiet interface sound: hover | select | back | toggle | tick. */
  ui(kind) {
    if (!this._canPlay() || this._muted || this._voices.size >= VOICE_CAP) return;
    if (!UI_KINDS.has(kind)) return;
    const now = this._ctx.currentTime;
    const minGap = kind === 'hover' ? 0.07 : kind === 'tick' ? 0.04 : 0.05;
    if (this._uiLast[kind] !== undefined && now - this._uiLast[kind] < minGap) return;
    this._uiLast[kind] = now;
    try {
      const t0 = now + 0.008;
      if (kind === 'hover') this._uiHover(t0);
      else if (kind === 'select') this._uiSelect(t0);
      else if (kind === 'back') this._uiBack(t0);
      else if (kind === 'toggle') this._uiToggle(t0);
      else if (kind === 'tick') this._uiTick(t0);
    } catch (err) {
      this._warn(err);
    }
  }

  /** Stop everything, clear timers/listeners, close the AudioContext. */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._clearTicker();
    this._detachListeners();
    for (const id of this._timers) {
      try { clearTimeout(id); } catch (err) { /* ignore */ }
    }
    this._timers.clear();

    const stopList = (sources, nodes) => {
      for (const s of sources || []) { try { s.stop(0); } catch (err) { /* ignore */ } }
      for (const n of nodes || []) { try { n.disconnect(); } catch (err) { /* ignore */ } }
    };
    for (const entry of this._voices) stopList(entry.sources, entry.nodes);
    this._voices.clear();
    for (const entry of this._retiring) stopList(entry.sources, entry.nodes);
    this._retiring.clear();
    if (this._ambient) { stopList(this._ambient.sources, this._ambient.nodes); this._ambient = null; }
    if (this._bed) { stopList(this._bed.sources, this._bed.nodes); this._bed = null; }
    if (this._finale) { stopList(this._finale.sources, this._finale.nodes); this._finale = null; }
    if (this._bgm) {
      try { this._bgm.src.stop(0); } catch (err) { /* ignore */ }
      try { this._bgm.gain.disconnect(); } catch (err) { /* ignore */ }
      try { this._bgm.src.disconnect(); } catch (err) { /* ignore */ }
      this._bgm = null;
    }
    this._bgmBuffer = null;
    this._bgmLoading = null;
    this._nextAmbient = null;

    const ctx = this._ctx;
    const g = this._g;
    this._ctx = null;
    this._g = null;
    this._buffers = null;
    this._unlocked = false;
    if (g && g.allNodes) {
      for (const n of g.allNodes) { try { n.disconnect(); } catch (err) { /* ignore */ } }
    }
    if (ctx) {
      try {
        const p = ctx.close();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (err) { /* ignore */ }
    }
  }

  /* ----------------------------------------------------------------------- */
  /* Context, graph & lifecycle                                              */
  /* ----------------------------------------------------------------------- */

  _canPlay() {
    return !this._disposed && !!this._ctx && !!this._g && this._ctx.state === 'running';
  }

  _canSpawn() {
    return this._canPlay() && !this._muted && this._voices.size < VOICE_CAP;
  }

  async _createAndResume() {
    const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
    if (typeof AC !== 'function') {
      this._warn(new Error('Web Audio API is not available in this environment'));
      return false;
    }
    let ctx;
    try {
      ctx = new AC({ latencyHint: 'interactive' });
    } catch (err) {
      ctx = new AC();
    }
    this._ctx = ctx;
    // Call resume() synchronously inside the gesture before any other work.
    let resumePromise = null;
    try {
      if (ctx.state !== 'running') resumePromise = ctx.resume();
    } catch (err) { /* ignore */ }
    this._buildGraph();
    this._attachVisibility();
    this._attachState();
    // Start loading the local BGM immediately; it joins as soon as decoded.
    this._loadBgm();
    if (resumePromise) {
      try { await resumePromise; } catch (err) { /* ignore */ }
    }
    if (ctx.state !== 'running') {
      try { await ctx.resume(); } catch (err) { /* ignore */ }
    }
    this._unlocked = ctx.state === 'running';
    if (this._unlocked) this._applyDesiredState();
    return this._unlocked;
  }

  _buildGraph() {
    const ctx = this._ctx;
    const g = { allNodes: [] };
    const track = (n) => { g.allNodes.push(n); return n; };

    const master = ctx.createGain();
    master.gain.value = this._muted ? 0 : this._volume;
    g.master = track(master);
    let tail = master;

    if (typeof ctx.createDynamicsCompressor === 'function') {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = LIMITER.threshold;
      comp.knee.value = LIMITER.knee;
      comp.ratio.value = LIMITER.ratio;
      comp.attack.value = LIMITER.attack;
      comp.release.value = LIMITER.release;
      tail.connect(comp);
      tail = comp;
      g.limiter = track(comp);
    }
    if (typeof ctx.createWaveShaper === 'function') {
      const shaper = ctx.createWaveShaper();
      shaper.curve = makeSoftClipCurve();
      shaper.oversample = '2x';
      tail.connect(shaper);
      tail = shaper;
      g.shaper = track(shaper);
    }
    tail.connect(ctx.destination);

    // Tiny generated convolution reverb (warm, short).
    if (typeof ctx.createConvolver === 'function') {
      try {
        const conv = ctx.createConvolver();
        // The IR is already energy-normalized per channel, so disable the
        // convolver's own RMS normalization for predictable wet levels.
        // (Per spec, normalize only takes effect when the buffer is assigned.)
        conv.normalize = false;
        conv.buffer = makeImpulseResponse(ctx, 1.9, 3.1);
        const rIn = ctx.createGain();
        rIn.gain.value = 1;
        const rOut = ctx.createGain();
        // Wet/dry ratio ≈ send × rOut: ambient 0.13, finale 0.13, cue 0.09,
        // dish 0.055, ui 0.03 — an intimate, short room.
        rOut.gain.value = 0.55;
        rIn.connect(conv);
        conv.connect(rOut);
        rOut.connect(master);
        g.reverbIn = track(rIn);
        g.convolver = track(conv);
        g.reverbOut = track(rOut);
      } catch (err) {
        g.reverbIn = null;
        this._warn(err);
      }
    }

    const makeBus = (name, level, send) => {
      const n = ctx.createGain();
      n.gain.value = level;
      n.connect(master);
      track(n);
      g[name] = n;
      if (g.reverbIn && send > 0) {
        const s = ctx.createGain();
        s.gain.value = send;
        n.connect(s);
        s.connect(g.reverbIn);
        track(s);
      }
      return n;
    };
    makeBus('ambientBus', BUS.ambient, SENDS.ambient);
    makeBus('dishBus', BUS.dish, SENDS.dish);
    makeBus('finaleBus', BUS.finale, SENDS.finale);
    makeBus('cueBus', BUS.cue, SENDS.cue);
    makeBus('uiBus', BUS.ui, SENDS.ui);
    makeBus('bgmBus', 1.0, SENDS.bgm);

    this._g = g;

    // Pre-generate loopable noise buffers so first sounds have no hitching.
    this._noise('white');
    this._noise('pink');
    this._noise('brown');
  }

  _attachVisibility() {
    if (typeof document === 'undefined' || !document.addEventListener) return;
    this._hidden = !!document.hidden;
    this._visHandler = () => {
      this._hidden = typeof document !== 'undefined' && !!document.hidden;
      if (this._ctx && this._ctx.state === 'running') {
        this._deferEvents(this._ctx.currentTime);
      }
    };
    document.addEventListener('visibilitychange', this._visHandler);
  }

  _attachState() {
    if (!this._ctx || typeof this._ctx.addEventListener !== 'function') return;
    this._stateHandler = () => {
      if (!this._ctx || this._disposed) return;
      const running = this._ctx.state === 'running';
      this._unlocked = running;
      if (running) this._applyDesiredState();
    };
    try {
      this._ctx.addEventListener('statechange', this._stateHandler);
    } catch (err) { /* ignore */ }
  }

  _detachListeners() {
    if (this._visHandler && typeof document !== 'undefined' && document.removeEventListener) {
      try { document.removeEventListener('visibilitychange', this._visHandler); } catch (err) { /* ignore */ }
    }
    this._visHandler = null;
    if (this._stateHandler && this._ctx && typeof this._ctx.removeEventListener === 'function') {
      try { this._ctx.removeEventListener('statechange', this._stateHandler); } catch (err) { /* ignore */ }
    }
    this._stateHandler = null;
  }

  /** Apply remembered view/dish/ambient state after unlock or resume. */
  _applyDesiredState() {
    if (!this._canPlay()) return;
    this._startTicker();
    if (this._ambientWanted) this._ensureAmbient();
    if (this._bgmMode !== 'opening') {
      this._bgmMode = this._view === 'finale' ? 'finale' : this._view === 'detail' ? 'detail' : 'home';
    }
    this._ensureBgm();
    this._applyTrackGains(0);
    if (this._bgm) this._applyBgmGain(this._bgmMode, 1.2);
    if (this._view === 'detail' && this._desiredDish) this._applyDetail(this._desiredDish);
    else if (this._wantFinale) this._startFinale();
  }

  _applyMasterGain(smooth) {
    if (!this._g || !this._ctx) return;
    const p = this._g.master.gain;
    const now = this._ctx.currentTime;
    const target = this._muted ? 0 : this._volume;
    try {
      if (smooth) {
        if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(now);
        else p.cancelScheduledValues(now);
        p.setTargetAtTime(target, now, 0.03);
      } else {
        p.cancelScheduledValues(now);
        p.setValueAtTime(target, now);
      }
    } catch (err) {
      try { p.value = target; } catch (err2) { /* ignore */ }
    }
  }

  /* ----------------------------------------------------------------------- */
  /* Local BGM + three-track mix                                              */
  /* ----------------------------------------------------------------------- */

  async _loadBgm() {
    if (this._bgmLoading || this._bgmBuffer || !this._ctx || this._disposed) return;
    const ctx = this._ctx;
    this._bgmLoading = (async () => {
      for (const url of BGM_URLS) {
        try {
          if (typeof fetch !== 'function') break;
          const res = await fetch(url, { cache: 'force-cache' });
          if (!res || !res.ok) continue;
          const data = await res.arrayBuffer();
          const decoded = await new Promise((resolve, reject) => {
            let settled = false;
            const ok = (b) => { if (!settled) { settled = true; resolve(b); } };
            const bad = (e) => { if (!settled) { settled = true; reject(e || new Error('decode failed')); } };
            try {
              const p = ctx.decodeAudioData(data, ok, bad);
              if (p && typeof p.then === 'function') p.then(ok, bad);
            } catch (err) { bad(err); }
          });
          if (this._disposed || this._ctx !== ctx) return;
          if (decoded && decoded.duration > 1) {
            this._bgmBuffer = decoded;
            this._bgmUrl = url;
            if (this._canPlay()) this._ensureBgm();
            return;
          }
        } catch (err) {
          /* try next source */
        }
      }
      if (!this._disposed) this._warn(new Error('BGM audio could not be loaded (local file missing or unsupported)'));
    })().finally(() => { this._bgmLoading = null; });
    return this._bgmLoading;
  }

  _ensureBgm() {
    if (this._disposed || this._bgm || !this._bgmBuffer || !this._canPlay() || !this._g.bgmBus) return;
    const ctx = this._ctx;
    try {
      const src = ctx.createBufferSource();
      src.buffer = this._bgmBuffer;
      src.loop = true;
      src.loopStart = 0;
      src.loopEnd = this._bgmBuffer.duration;
      const gain = ctx.createGain();
      gain.gain.value = 0.0001;
      src.connect(gain);
      gain.connect(this._g.bgmBus);
      const now = ctx.currentTime + 0.05;
      const offset = this._bgmBuffer.duration > BGM_START_OFFSET + 8 ? BGM_START_OFFSET : 0;
      src.start(now, offset);
      this._bgm = { src, gain, offset };
      const target = this._bgmGainFor(this._bgmMode);
      this._rampGain(gain.gain, target, 2.0, ctx.currentTime);
    } catch (err) {
      this._warn(err);
    }
  }

  _bgmGainFor(mode) {
    const factor = BGM_FACTORS[mode] != null ? BGM_FACTORS[mode] : 1;
    return clamp(this._trackVolumes.bgm * factor * BGM_TRIM, 0, 2.5);
  }

  _setBgmMode(mode, fade = 1.0) {
    if (!Object.prototype.hasOwnProperty.call(BGM_FACTORS, mode)) return;
    if (mode !== 'opening') this._bgmSwellToken++;
    this._bgmMode = mode;
    if (!this._canPlay()) return;
    this._ensureBgm();
    this._applyBgmGain(mode, fade);
  }

  _applyBgmGain(mode = this._bgmMode, fade = 0.9) {
    if (!this._bgm || !this._canPlay()) return;
    const target = this._bgmGainFor(mode);
    this._rampGain(this._bgm.gain.gain, target, fade, this._ctx.currentTime);
  }

  _applyTrackGains(fade = 0.12) {
    if (!this._g || !this._ctx) return;
    const g = this._g;
    const now = this._ctx.currentTime;
    const a = this._trackVolumes.ambience;
    const s = this._trackVolumes.sfx;
    const aMult = a <= 0 ? 0 : Math.pow(a / TRACK_DEFAULTS.ambience, 0.55);
    const sMult = s <= 0 ? 0 : Math.min(1.55, Math.pow(s / TRACK_DEFAULTS.sfx, 1.05));
    const targets = [
      [g.ambientBus, BUS.ambient * aMult],
      [g.dishBus, BUS.dish * sMult],
      [g.cueBus, BUS.cue * sMult],
      [g.finaleBus, BUS.finale * sMult],
    ];
    for (const [node, target] of targets) {
      if (!node) continue;
      try { this._rampGain(node.gain, target, fade, now); } catch (err) { /* ignore */ }
    }
  }

  _startTicker() {
    if (this._ticker !== null || this._disposed || !this._ctx) return;
    this._ticker = setInterval(() => this._tick(), TICK_MS);
  }

  _clearTicker() {
    if (this._ticker !== null) {
      try { clearInterval(this._ticker); } catch (err) { /* ignore */ }
      this._ticker = null;
    }
  }

  _tick() {
    if (this._disposed || !this._ctx || this._ctx.state !== 'running') return;
    const now = this._ctx.currentTime;
    if (this._hidden) {
      this._deferEvents(now);
      return;
    }
    try { this._tickAmbient(now); } catch (err) { this._warn(err); }
    try { this._tickBed(now); } catch (err) { this._warn(err); }
    try { this._tickFinale(now); } catch (err) { this._warn(err); }
  }

  /** When the tab is hidden or after a stall, push pending events forward so nothing bursts. */
  _deferEvents(now) {
    const na = this._nextAmbient;
    if (na) {
      for (const k of Object.keys(na)) {
        if (na[k] < now + 1.2) na[k] = now + rand(1.4, 4.2);
      }
    }
    if (this._bed) {
      for (const ev of this._bed.events) {
        if (ev.next < now + 0.9) ev.next = now + rand(0.9, Math.max(1.4, ev.max * 1.4));
      }
    }
    if (this._finale && this._finale.nextBreath < now + 2.0) {
      this._finale.nextBreath = now + rand(4.5, 8.5);
    }
  }

  _tickAmbient(now) {
    if (!this._ambient || !this._nextAmbient) return;
    const na = this._nextAmbient;
    const spawn = this._canSpawn();
    if (now >= na.bird) {
      const late = now - na.bird;
      na.bird = now + rand(4.6, 9.6);
      if (spawn && late < 1.3 && Math.random() < 0.82) this._ambBird(now + rand(0.02, 0.06));
    }
    if (now >= na.drip) {
      const late = now - na.drip;
      na.drip = now + rand(1.5, 4.2);
      if (spawn && late < 1.3) this._ambDrip(now + rand(0.01, 0.05));
    }
    if (now >= na.clink) {
      const late = now - na.clink;
      na.clink = now + rand(6.0, 13.5);
      if (spawn && late < 1.3 && Math.random() < 0.85) this._ambClink(now + rand(0.02, 0.06));
    }
    if (now >= na.kettle) {
      const late = now - na.kettle;
      na.kettle = now + rand(9.0, 18.0);
      if (spawn && late < 1.5) this._ambKettle(now + rand(0.02, 0.06));
    }
  }

  _tickBed(now) {
    const bed = this._bed;
    if (!bed) return;
    const spawn = this._canSpawn();
    for (const ev of bed.events) {
      if (now < ev.next) continue;
      const late = now - ev.next;
      ev.next = now + rand(ev.min, ev.max);
      if (!spawn || late > 1.3) continue;
      try {
        this._bedEvent(bed, ev, now + rand(0.01, 0.05));
      } catch (err) {
        this._warn(err);
      }
    }
  }

  _tickFinale(now) {
    const f = this._finale;
    if (!f) return;
    if (now >= f.nextBreath) {
      const late = now - f.nextBreath;
      f.nextBreath = now + rand(6.0, 11.0);
      if (this._canSpawn() && late < 1.6) this._evFinaleBreath(now + 0.03);
    }
  }

  /* ----------------------------------------------------------------------- */
  /* Noise buffers, filters, panners                                         */
  /* ----------------------------------------------------------------------- */

  _noise(kind) {
    const k = kind === 'pink' || kind === 'brown' ? kind : 'white';
    if (!this._buffers) this._buffers = {};
    if (!this._buffers[k]) {
      const rate = this._ctx.sampleRate || 44100;
      const { data } = makeNoiseData(k, rate);
      const buf = this._ctx.createBuffer(1, data.length, rate);
      buf.getChannelData(0).set(data);
      this._buffers[k] = buf;
    }
    return this._buffers[k];
  }

  _panner(pan) {
    const p = this._ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    return p;
  }

  _makeFilter(f, t0, total) {
    const ctx = this._ctx;
    const bq = ctx.createBiquadFilter();
    bq.type = f.type || 'lowpass';
    bq.Q.value = f.q != null ? f.q : 0.7;
    if (f.gain != null) bq.gain.value = f.gain;
    const freq = Math.max(20, f.freq || 1000);
    if (t0 != null && f.freqTo != null) {
      bq.frequency.setValueAtTime(freq, t0);
      const sweep = f.sweepTime != null ? f.sweepTime : (total || 0.3);
      bq.frequency.exponentialRampToValueAtTime(Math.max(20, f.freqTo), t0 + Math.max(0.01, sweep));
    } else {
      bq.frequency.value = freq;
    }
    if (t0 != null && f.qTo != null) {
      const sweep = f.sweepTime != null ? f.sweepTime : (total || 0.3);
      bq.Q.setValueAtTime(bq.Q.value, t0);
      bq.Q.linearRampToValueAtTime(f.qTo, t0 + Math.max(0.01, sweep));
    }
    return bq;
  }

  /* ----------------------------------------------------------------------- */
  /* Continuous layer builders (beds, ambient, finale)                       */
  /* ----------------------------------------------------------------------- */

  _makeTremors(gainNode, target, attack, t0, tremors, sources, nodes) {
    for (const tr of tremors) {
      const osc = this._ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = Math.max(0.005, tr.rate || 0.1);
      const tg = this._ctx.createGain();
      const depth = tr.depth != null ? tr.depth : 0.25;
      tg.gain.setValueAtTime(0, t0);
      tg.gain.linearRampToValueAtTime(target * depth, t0 + Math.min(2.4, attack + 0.9));
      osc.connect(tg);
      tg.connect(gainNode.gain);
      osc.start(t0);
      sources.push(osc);
      nodes.push(osc, tg);
    }
  }

  _createNoiseLayer(dest, spec, t0) {
    const ctx = this._ctx;
    const target = spec.gain != null ? spec.gain : 0.05;
    const attack = spec.attack != null ? spec.attack : 0.6;
    const src = ctx.createBufferSource();
    const buf = this._noise(spec.buf || 'white');
    src.buffer = buf;
    src.loop = true;
    if (spec.rate) src.playbackRate.value = spec.rate;
    const sources = [src];
    const nodes = [src];
    let node = src;
    for (const f of spec.filters || []) {
      const bq = this._makeFilter(f, null);
      node.connect(bq);
      node = bq;
      nodes.push(bq);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, target), t0 + attack);
    node.connect(g);
    nodes.push(g);
    let tail = g;
    if (spec.pan != null && Math.abs(spec.pan) > 0.002 && typeof ctx.createStereoPanner === 'function') {
      const p = this._panner(spec.pan);
      g.connect(p);
      tail = p;
      nodes.push(p);
    }
    tail.connect(dest);
    const tremors = Array.isArray(spec.tremor) ? spec.tremor : spec.tremor ? [spec.tremor] : [];
    this._makeTremors(g, target, attack, t0, tremors, sources, nodes);
    src.start(t0, Math.random() * Math.max(0.01, buf.duration - 0.1));
    return { sources, nodes };
  }

  _createToneLayer(dest, spec, t0) {
    const ctx = this._ctx;
    const target = spec.gain != null ? spec.gain : 0.02;
    const attack = spec.attack != null ? spec.attack : 1.0;
    const osc = ctx.createOscillator();
    osc.type = spec.wave || 'sine';
    osc.frequency.value = Math.max(20, jitter(spec.freq || 100, 0.004));
    if (spec.detune) osc.detune.value = spec.detune;
    const sources = [osc];
    const nodes = [osc];
    let node = osc;
    if (spec.lowpass) {
      const bq = ctx.createBiquadFilter();
      bq.type = 'lowpass';
      bq.frequency.value = spec.lowpass;
      bq.Q.value = spec.q != null ? spec.q : 0.6;
      node.connect(bq);
      node = bq;
      nodes.push(bq);
    }
    for (const f of spec.filters || []) {
      const bq = this._makeFilter(f, null);
      node.connect(bq);
      node = bq;
      nodes.push(bq);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, target), t0 + attack);
    node.connect(g);
    nodes.push(g);
    let tail = g;
    if (spec.pan != null && Math.abs(spec.pan) > 0.002 && typeof ctx.createStereoPanner === 'function') {
      const p = this._panner(spec.pan);
      g.connect(p);
      tail = p;
      nodes.push(p);
    }
    tail.connect(dest);
    const tremors = Array.isArray(spec.tremor) ? spec.tremor : spec.tremor ? [spec.tremor] : [];
    this._makeTremors(g, target, attack, t0, tremors, sources, nodes);
    osc.start(t0);
    return { sources, nodes };
  }

  /* ----------------------------------------------------------------------- */
  /* Ambient bed                                                             */
  /* ----------------------------------------------------------------------- */

  _ensureAmbient() {
    if (!this._canPlay() || this._ambient) return;
    const ctx = this._ctx;
    const t0 = ctx.currentTime + 0.03;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t0);
    out.gain.linearRampToValueAtTime(1, t0 + 3.2); // slow, gentle arrival
    out.connect(this._g.ambientBus);
    const sources = [];
    const nodes = [out];
    const add = (spec) => {
      const built = spec.kind === 'tone' ? this._createToneLayer(out, spec, t0) : this._createNoiseLayer(out, spec, t0);
      for (const s of built.sources) sources.push(s);
      for (const n of built.nodes) nodes.push(n);
    };

    // Low room tone + very faint mains-ish warmth (not a melody).
    add({ buf: 'brown', gain: 0.2, filters: [{ type: 'lowpass', freq: 150, q: 0.6 }], tremor: { rate: 0.04, depth: 0.25 } });
    add({ kind: 'tone', wave: 'sine', freq: 56, gain: 0.028, tremor: { rate: 0.03, depth: 0.4 } });
    add({ kind: 'tone', wave: 'sine', freq: 84, gain: 0.016, tremor: { rate: 0.05, depth: 0.5 } });

    // Rain wash (mid) with very slow intensity drift.
    add({
      buf: 'pink', gain: 0.185, pan: 0.05,
      filters: [{ type: 'highpass', freq: 350, q: 0.5 }, { type: 'lowpass', freq: 1500, q: 0.6 }],
      tremor: [{ rate: 0.037, depth: 0.35 }, { rate: 0.013, depth: 0.22 }],
    });
    // Fine rain, left / right (decorrelated by random start offsets).
    add({
      buf: 'white', gain: 0.11, pan: -0.5,
      filters: [{ type: 'highpass', freq: 1400, q: 0.6 }, { type: 'bandpass', freq: 2800, q: 0.55 }, { type: 'lowpass', freq: 6200, q: 0.6 }],
      tremor: [{ rate: 0.043, depth: 0.35 }, { rate: 0.11, depth: 0.12 }],
    });
    add({
      buf: 'white', gain: 0.096, pan: 0.55,
      filters: [{ type: 'highpass', freq: 1700, q: 0.6 }, { type: 'bandpass', freq: 3500, q: 0.6 }, { type: 'lowpass', freq: 6800, q: 0.6 }],
      tremor: [{ rate: 0.031, depth: 0.35 }, { rate: 0.13, depth: 0.12 }],
    });
    // Low roof drizzle / patter.
    add({
      buf: 'brown', gain: 0.12, pan: -0.12,
      filters: [{ type: 'highpass', freq: 120, q: 0.5 }, { type: 'lowpass', freq: 420, q: 0.6 }],
      tremor: { rate: 0.027, depth: 0.35 },
    });
    // Distant kitchen: faint kettle / steam whisper off to one side.
    add({
      buf: 'white', gain: 0.033, pan: 0.42,
      filters: [{ type: 'highpass', freq: 2200, q: 0.6 }, { type: 'bandpass', freq: 3400, q: 1.2 }, { type: 'lowpass', freq: 6000, q: 0.6 }],
      tremor: { rate: 0.057, depth: 0.6 },
    });

    this._ambient = { out, sources, nodes };
    this._nextAmbient = {
      bird: t0 + rand(2.2, 4.8),
      drip: t0 + rand(1.2, 3.4),
      clink: t0 + rand(5.5, 10.0),
      kettle: t0 + rand(8.0, 15.0),
    };
  }

  /* ----------------------------------------------------------------------- */
  /* Dish beds                                                               */
  /* ----------------------------------------------------------------------- */

  _applyDetail(dishId) {
    if (!this._canPlay()) return;
    this._ensureAmbient();
    this._stopFinale(0.55);
    if (!dishId || !BEDS[dishId]) {
      this._stopBed(0.65);
      return;
    }
    if (this._bed && this._bed.dishId === dishId) return;
    const t0 = this._ctx.currentTime + 0.03;
    this._stopBed(0.65);
    this._bed = this._buildBed(dishId, t0);
  }

  _buildBed(dishId, t0) {
    const ctx = this._ctx;
    const recipe = BEDS[dishId];
    const level = recipe.level != null ? recipe.level : 1;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t0);
    out.gain.linearRampToValueAtTime(level, t0 + 0.8);
    out.connect(this._g.dishBus);
    const bed = { dishId, out, sources: [], nodes: [out], events: [] };
    for (const layer of recipe.layers) {
      const built = layer.kind === 'tone' ? this._createToneLayer(out, layer, t0) : this._createNoiseLayer(out, layer, t0);
      for (const s of built.sources) bed.sources.push(s);
      for (const n of built.nodes) bed.nodes.push(n);
    }
    for (const ev of recipe.events) {
      const firstWait = Math.max(0.55, rand(ev.min, ev.max) * (ev.first != null ? ev.first : 0.55));
      bed.events.push({ ...ev, next: t0 + firstWait });
    }
    return bed;
  }

  _stopBed(fade = 0.65) {
    const bed = this._bed;
    this._bed = null;
    if (bed) this._releaseBed(bed, fade);
  }

  _releaseBed(bed, fade) {
    if (!this._ctx) return;
    const now = this._ctx.currentTime;
    try {
      this._rampGain(bed.out.gain, 0, fade, now);
      for (const s of bed.sources) {
        try { s.stop(now + fade + 0.08); } catch (err) { /* ignore */ }
      }
    } catch (err) { /* ignore */ }
    this._retire(bed.sources, bed.nodes, (fade + 0.35) * 1000);
  }

  /** Track a fading-out object so its nodes are disconnected after the fade (or on dispose). */
  _retire(sources, nodes, delayMs) {
    const entry = { sources, nodes, timer: null };
    this._retiring.add(entry);
    entry.timer = this._later(delayMs, () => {
      this._retiring.delete(entry);
      for (const n of nodes) {
        try { n.disconnect(); } catch (err) { /* ignore */ }
      }
    });
    return entry;
  }

  _rampGain(param, target, time, now) {
    const t = Math.max(0.01, time);
    try {
      if (typeof param.cancelAndHoldAtTime === 'function') {
        param.cancelAndHoldAtTime(now);
      } else {
        param.cancelScheduledValues(now);
        param.setValueAtTime(param.value, now);
      }
      param.linearRampToValueAtTime(target, now + t);
    } catch (err) {
      try { param.value = target; } catch (err2) { /* ignore */ }
    }
  }

  /* ----------------------------------------------------------------------- */
  /* Finale bed                                                              */
  /* ----------------------------------------------------------------------- */

  _startFinale() {
    if (!this._canPlay() || !this._wantFinale || this._finale) return;
    const ctx = this._ctx;
    const t0 = ctx.currentTime + 0.03;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t0);
    out.gain.linearRampToValueAtTime(1, t0 + 1.3);
    out.connect(this._g.finaleBus);
    const sources = [];
    const nodes = [out];
    for (const layer of FINALE_LAYERS) {
      const built = layer.kind === 'tone' ? this._createToneLayer(out, layer, t0) : this._createNoiseLayer(out, layer, t0);
      for (const s of built.sources) sources.push(s);
      for (const n of built.nodes) nodes.push(n);
    }
    this._finale = { out, sources, nodes, nextBreath: t0 + rand(4.5, 8.5) };
  }

  _stopFinale(fade = 0.8) {
    const f = this._finale;
    this._finale = null;
    if (!f || !this._ctx) return;
    const now = this._ctx.currentTime;
    try {
      this._rampGain(f.out.gain, 0, fade, now);
      for (const s of f.sources) {
        try { s.stop(now + fade + 0.08); } catch (err) { /* ignore */ }
      }
    } catch (err) { /* ignore */ }
    this._retire(f.sources, f.nodes, (fade + 0.35) * 1000);
  }

  /* ----------------------------------------------------------------------- */
  /* Voice infrastructure                                                    */
  /* ----------------------------------------------------------------------- */

  _later(ms, fn) {
    const delay = Math.max(0, Number.isFinite(ms) ? ms : 0);
    const id = setTimeout(() => {
      this._timers.delete(id);
      try { fn(); } catch (err) { this._warn(err); }
    }, delay);
    this._timers.add(id);
    return id;
  }

  _warn(err) {
    const msg = err && err.message ? err.message : String(err);
    if (!this._warned) this._warned = new Set();
    if (this._warned.has(msg)) return;
    this._warned.add(msg);
    if (typeof console !== 'undefined' && console.warn) console.warn('[AudioEngine]', err);
  }

  /**
   * Create a one-shot voice context. Primitives attach nodes/sources to it and
   * extend its end time; `done()` schedules auto-stop and node cleanup.
   */
  _voice(busName, t0) {
    const self = this;
    const ctx = this._ctx;
    const g = this._g || {};
    const bus = g[busName] || g.cueBus || g.master;
    const v = {
      ctx,
      bus,
      t0,
      nodes: [],
      sources: [],
      end: t0,
      ext(t) { if (t > v.end) v.end = t; return v; },
      add(...ns) { for (const n of ns) v.nodes.push(n); return ns[0]; },
      connectOut(node, pan, panTo) {
        let tail = node;
        if (pan != null && Math.abs(pan) > 0.002 && typeof ctx.createStereoPanner === 'function') {
          const p = ctx.createStereoPanner();
          p.pan.setValueAtTime(clamp(pan, -1, 1), t0);
          if (panTo != null) p.pan.linearRampToValueAtTime(clamp(panTo, -1, 1), t0 + 0.42);
          node.connect(p);
          v.nodes.push(p);
          tail = p;
        }
        tail.connect(bus);
        return node;
      },
      done() { self._commitVoice(v); },
    };
    return v;
  }

  _commitVoice(v) {
    if (!this._ctx) return null;
    const now = this._ctx.currentTime;
    const end = Math.max(v.end, now + 0.1);
    const stopAt = end + 0.09;
    for (const s of v.sources) {
      try { s.stop(stopAt); } catch (err) { /* ignore */ }
    }
    const entry = { nodes: v.nodes, sources: v.sources, timer: null };
    this._voices.add(entry);
    const ms = Math.max(40, (stopAt - now + 0.12) * 1000);
    entry.timer = this._later(ms, () => {
      this._voices.delete(entry);
      for (const s of entry.sources) {
        try { s.disconnect(); } catch (err) { /* ignore */ }
      }
      for (const n of entry.nodes) {
        try { n.disconnect(); } catch (err) { /* ignore */ }
      }
    });
    return entry;
  }

  /** Percussive envelope: 0 → peak (linear attack) → hold → 0.0001 (exp decay) → 0. */
  _applyPerc(param, t0, attack, hold, decay, peak) {
    const a = Math.max(0.001, attack);
    const h = Math.max(0, hold);
    const d = Math.max(0.005, decay);
    const pk = Math.max(0.0002, peak);
    const total = a + h + d;
    param.setValueAtTime(0.0001, t0);
    param.linearRampToValueAtTime(pk, t0 + a);
    if (h > 0) param.setValueAtTime(pk, t0 + a + h);
    param.exponentialRampToValueAtTime(0.0001, t0 + total);
    param.setValueAtTime(0, t0 + total + 0.005);
    return total;
  }

  /* ----------------------------------------------------------------------- */
  /* Synthesis primitives                                                    */
  /* ----------------------------------------------------------------------- */

  /**
   * Filtered noise burst with a percussive envelope.
   * specs: buf, rate, filters[{type,freq,q,gain,freqTo,sweepTime,qTo}],
   *        attack, hold, decay, peak, pan, panTo, offset, loop
   */
  _pNoise(v, t0, spec = {}) {
    const ctx = v.ctx;
    const attack = spec.attack != null ? spec.attack : 0.006;
    const hold = spec.hold != null ? spec.hold : 0;
    const decay = spec.decay != null ? spec.decay : 0.15;
    const peak = spec.peak != null ? spec.peak : 0.12;
    const total = Math.max(0.001, attack) + Math.max(0, hold) + Math.max(0.005, decay);
    const buf = this._noise(spec.buf || 'white');
    const src = ctx.createBufferSource();
    src.buffer = buf;
    if (spec.rate) src.playbackRate.value = spec.rate;
    if (spec.loop) src.loop = true;
    let node = src;
    v.sources.push(src);
    v.nodes.push(src);
    for (const f of spec.filters || []) {
      const bq = this._makeFilter(f, t0, total);
      node.connect(bq);
      node = bq;
      v.nodes.push(bq);
    }
    const g = ctx.createGain();
    this._applyPerc(g.gain, t0, attack, hold, decay, peak);
    node.connect(g);
    v.nodes.push(g);
    v.connectOut(g, spec.pan, spec.panTo);

    let offset;
    if (spec.loop) {
      offset = spec.offset != null ? spec.offset : Math.random() * Math.max(0, buf.duration - 0.1);
    } else if (spec.offset != null) {
      offset = Math.max(0, Math.min(spec.offset, Math.max(0, buf.duration - total - 0.1)));
    } else {
      offset = total > 0.45 ? 0 : Math.random() * Math.max(0, buf.duration - 0.6);
    }
    src.start(t0, offset);
    v.ext(t0 + total + 0.02);
    return { src, gain: g, total };
  }

  /**
   * Oscillator body with optional pitch glide and percussive envelope.
   * specs: wave, freq, freqEnd, glide, attack, hold, decay, peak, pan, panTo,
   *        detune, filters
   */
  _pTone(v, t0, spec = {}) {
    const ctx = v.ctx;
    const attack = spec.attack != null ? spec.attack : 0.006;
    const hold = spec.hold != null ? spec.hold : 0;
    const decay = spec.decay != null ? spec.decay : 0.15;
    const peak = spec.peak != null ? spec.peak : 0.1;
    const total = Math.max(0.001, attack) + Math.max(0, hold) + Math.max(0.005, decay);
    const osc = ctx.createOscillator();
    osc.type = spec.wave || 'sine';
    const f0 = Math.max(20, spec.freq || 220);
    osc.frequency.setValueAtTime(f0, t0);
    if (spec.freqEnd != null) {
      const gl = spec.glide != null ? Math.max(0.005, spec.glide) : total * 0.6;
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, spec.freqEnd), t0 + gl);
    }
    if (spec.detune) osc.detune.value = spec.detune;
    let node = osc;
    v.sources.push(osc);
    v.nodes.push(osc);
    for (const f of spec.filters || []) {
      const bq = this._makeFilter(f, t0, total);
      node.connect(bq);
      node = bq;
      v.nodes.push(bq);
    }
    const g = ctx.createGain();
    this._applyPerc(g.gain, t0, attack, hold, decay, peak);
    node.connect(g);
    v.nodes.push(g);
    v.connectOut(g, spec.pan, spec.panTo);
    osc.start(t0);
    v.ext(t0 + total + 0.02);
    return { osc, gain: g, total };
  }

  /** Soft simmer/boil bubble: low sine with rising pitch + faint liquid body. */
  _pBubble(v, t0, spec = {}) {
    const freq = spec.freq != null ? spec.freq : 220;
    const rise = spec.rise != null ? spec.rise : 1.8;
    const dur = spec.dur != null ? spec.dur : 0.09;
    const peak = spec.peak != null ? spec.peak : 0.1;
    const pan = spec.pan != null ? spec.pan : 0;
    const body = spec.body != null ? spec.body : 0.4;
    this._pTone(v, t0, {
      wave: 'sine', freq, freqEnd: freq * rise, glide: dur * 0.72,
      attack: 0.008, hold: 0.008, decay: dur, peak, pan,
      filters: [{ type: 'lowpass', freq: Math.max(900, freq * rise * 2.2), q: 0.6 }],
    });
    if (body > 0) {
      this._pNoise(v, t0, {
        buf: 'pink',
        filters: [{ type: 'bandpass', freq: Math.max(90, freq * 2.4), q: 1.8 }, { type: 'lowpass', freq: Math.max(1200, freq * 5), q: 0.6 }],
        attack: 0.006, hold: 0.006, decay: dur * 0.9, peak: peak * body, pan: pan * 0.8,
      });
    }
  }

  /** Tiny crisp fracture (used by crackle, sizzle grains, crisp bites/chews). */
  _pCrack(v, t0, spec = {}) {
    const freq = spec.freq != null ? spec.freq : rand(2000, 5000);
    const dur = spec.dur != null ? spec.dur : 0.016;
    const peak = spec.peak != null ? spec.peak : 0.08;
    const pan = spec.pan != null ? spec.pan : 0;
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [
        { type: 'highpass', freq: Math.max(600, freq * 0.55), q: 0.8 },
        { type: 'bandpass', freq, q: 1.5 },
        { type: 'lowpass', freq: Math.min(11000, freq * 2.2 + 2000), q: 0.6 },
      ],
      attack: 0.0015, hold: 0.001, decay: dur * 2.2, peak, pan,
    });
    if (spec.body) {
      this._pTone(v, t0, {
        wave: 'sine', freq: freq * 0.32, freqEnd: freq * 0.22, glide: dur * 2.5,
        attack: 0.0015, hold: 0.001, decay: dur * 2.2, peak: peak * spec.body * 0.7, pan,
      });
    }
  }

  /**
   * Inharmonic chime partials.
   * kind: glass | porcelain | ceramic | bowl; base in Hz; decay in seconds.
   */
  _pChime(v, t0, spec = {}) {
    const kind = spec.kind || 'ceramic';
    const base = spec.base || 1000;
    const peak = spec.peak != null ? spec.peak : 0.1;
    const decay = spec.decay != null ? spec.decay : 0.4;
    const pan = spec.pan != null ? spec.pan : 0;
    const defaults = {
      glass: { ratios: [1, 1.48, 2.07, 2.74], amps: [1, 0.5, 0.3, 0.14] },
      porcelain: { ratios: [1, 1.47, 2.31, 3.15], amps: [1, 0.42, 0.22, 0.1] },
      ceramic: { ratios: [1, 1.62, 2.43, 3.21], amps: [1, 0.42, 0.22, 0.1] },
      bowl: { ratios: [1, 2.02, 2.76, 4.07, 5.4], amps: [1, 0.36, 0.22, 0.1, 0.05] },
    };
    const conf = defaults[kind] || defaults.ceramic;
    const ratios = spec.ratios || conf.ratios;
    const amps = spec.amps || conf.amps;
    for (let i = 0; i < ratios.length; i++) {
      const f = base * ratios[i] * jitter(1, 0.014);
      if (f > 14000) continue;
      const amp = amps[i] != null ? amps[i] : 0.05;
      const p = peak * amp;
      const d = decay * (1 / (1 + i * 0.55)) * jitter(1, 0.08);
      this._pTone(v, t0 + i * 0.002, {
        wave: 'sine', freq: f, attack: 0.006, hold: 0.004, decay: d, peak: p,
        pan: pan + rand(-0.12, 0.12),
        filters: [{ type: 'lowpass', freq: Math.min(12000, f * 3.2), q: 0.6 }],
      });
      if (kind === 'glass' || kind === 'bowl') {
        // Slightly detuned twin → slow shimmering beat.
        this._pTone(v, t0 + i * 0.002, {
          wave: 'sine', freq: f * (1 + rand(0.003, 0.007)), attack: 0.01, hold: 0.004,
          decay: d * 0.85, peak: p * 0.55, pan: pan - rand(-0.2, 0.2),
        });
      }
    }
    // tiny friction transient
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [{ type: 'highpass', freq: Math.min(5000, Math.max(600, base * 2)), q: 0.7 }, { type: 'lowpass', freq: 10000, q: 0.6 }],
      attack: 0.003, hold: 0.002, decay: 0.018, peak: peak * 0.22, pan,
    });
  }

  /**
   * Elastic jelly / sticky wobble: low-mid sine with pitch bend, a decaying
   * vibrato + tremolo wobble, sub-octave body, a little gel noise and an
   * optional glassy overtone. Used by `wobble` and the jelly `bite`.
   */
  _pWobbleTail(v, t0, spec = {}) {
    const ctx = v.ctx;
    const f0 = spec.f0 != null ? spec.f0 : 210;
    const rate = spec.rate != null ? spec.rate : 9;
    const dur = spec.dur != null ? spec.dur : 0.7;
    const peak = spec.peak != null ? spec.peak : 0.16;
    const pan = spec.pan != null ? spec.pan : 0;
    const vib = spec.vib != null ? spec.vib : 0.1;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0 * 1.4, t0);
    osc.frequency.exponentialRampToValueAtTime(f0, t0 + 0.12);
    osc.frequency.exponentialRampToValueAtTime(f0 * 0.94, t0 + dur);

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = rate;

    const lfoFreq = ctx.createGain();
    lfoFreq.gain.setValueAtTime(Math.max(0.001, f0 * vib), t0);
    lfoFreq.gain.exponentialRampToValueAtTime(Math.max(0.0005, f0 * vib * 0.05), t0 + dur);
    lfo.connect(lfoFreq);
    lfoFreq.connect(osc.frequency);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), t0 + 0.016);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    g.gain.setValueAtTime(0, t0 + dur + 0.01);

    const lfoAmp = ctx.createGain();
    lfoAmp.gain.setValueAtTime(peak * 0.32, t0);
    lfoAmp.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * 0.015), t0 + dur);
    lfo.connect(lfoAmp);
    lfoAmp.connect(g.gain);

    const mix = ctx.createGain();
    mix.gain.value = 1;
    osc.connect(g);
    g.connect(mix);

    // Sub-octave body.
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(f0 * 0.5 * 1.35, t0);
    sub.frequency.exponentialRampToValueAtTime(f0 * 0.5, t0 + 0.14);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, t0);
    sg.gain.linearRampToValueAtTime(Math.max(0.0002, peak * 0.34), t0 + 0.022);
    sg.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * 0.82);
    sub.connect(sg);
    sg.connect(mix);

    // Gel noise body.
    if (spec.noise !== false) {
      const src = ctx.createBufferSource();
      src.buffer = this._noise('pink');
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f0 * 2.6;
      bp.Q.value = 1.4;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400;
      lp.Q.value = 0.6;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t0);
      ng.gain.linearRampToValueAtTime(Math.max(0.0002, peak * 0.42), t0 + 0.03);
      ng.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * 0.7);
      src.connect(bp);
      bp.connect(lp);
      lp.connect(ng);
      ng.connect(mix);
      v.sources.push(src);
      v.add(src, bp, lp, ng);
      src.start(t0, Math.random() * 1.5);
    }

    if (spec.over) {
      this._pTone(v, t0 + 0.01, {
        wave: 'sine', freq: f0 * spec.over, freqEnd: f0 * spec.over * 0.94, glide: dur,
        attack: 0.018, hold: 0.01, decay: dur * 0.7, peak: peak * 0.16, pan: pan * 0.8,
      });
    }

    v.sources.push(osc, lfo, sub);
    v.add(osc, lfo, sub, lfoFreq, lfoAmp, g, sg, mix);
    v.connectOut(mix, pan);
    osc.start(t0);
    lfo.start(t0);
    sub.start(t0);
    v.ext(t0 + dur + 0.05);
    return { end: t0 + dur + 0.05 };
  }

  /* ----------------------------------------------------------------------- */
  /* Ambient events                                                          */
  /* ----------------------------------------------------------------------- */

  _ambBird(t0) {
    const v = this._voice('ambientBus', t0);
    const pan = rand(-0.75, 0.75);
    const base = rand(2500, 3400);
    const phrases = Math.random() < 0.55 ? randInt(2, 3) : 1;
    let when = t0;
    for (let i = 0; i < phrases; i++) {
      const f = base * rand(0.92, 1.1);
      const peak = rand(0.06, 0.095);
      // soft up-chirp
      this._pTone(v, when, {
        wave: 'triangle', freq: f, freqEnd: f * rand(1.12, 1.22), glide: rand(0.035, 0.055),
        attack: 0.012, hold: 0.008, decay: rand(0.05, 0.08), peak, pan,
        filters: [{ type: 'lowpass', freq: 4800, q: 0.6 }, { type: 'highpass', freq: 1500, q: 0.5 }],
      });
      // gentle falling tail
      this._pTone(v, when + 0.055, {
        wave: 'sine', freq: f * 1.18, freqEnd: f * 0.86, glide: rand(0.05, 0.075),
        attack: 0.012, hold: 0.008, decay: rand(0.06, 0.09), peak: peak * 0.7, pan,
        filters: [{ type: 'lowpass', freq: 4500, q: 0.6 }],
      });
      when += rand(0.1, 0.24);
    }
    v.done();
  }

  _ambDrip(t0) {
    const v = this._voice('ambientBus', t0);
    const pan = rand(-0.7, 0.7);
    const base = rand(820, 1400);
    const peak = rand(0.075, 0.105);
    this._pTone(v, t0, {
      wave: 'sine', freq: base, freqEnd: base * rand(0.5, 0.62), glide: 0.05,
      attack: 0.004, hold: 0.004, decay: rand(0.07, 0.11), peak, pan,
      filters: [{ type: 'lowpass', freq: 3200, q: 0.6 }],
    });
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: base * 2.1, q: 2.4 }, { type: 'lowpass', freq: 6000, q: 0.6 }],
      attack: 0.002, hold: 0.001, decay: 0.014, peak: peak * 0.3, pan,
    });
    if (Math.random() < 0.35) {
      this._pTone(v, t0 + rand(0.11, 0.18), {
        wave: 'sine', freq: base * rand(1.05, 1.25), freqEnd: base * 0.55, glide: 0.05,
        attack: 0.004, hold: 0.004, decay: 0.08, peak: peak * 0.5, pan: pan + rand(-0.15, 0.15),
        filters: [{ type: 'lowpass', freq: 3000, q: 0.6 }],
      });
    }
    v.done();
  }

  _ambClink(t0) {
    const v = this._voice('ambientBus', t0);
    const pan = rand(-0.55, 0.55);
    const base = rand(780, 1250);
    const peak = rand(0.06, 0.095);
    this._pChime(v, t0, { base, kind: 'ceramic', peak, pan, decay: rand(0.25, 0.42), ratios: [1, 1.59, 2.42, 3.3] });
    if (Math.random() < 0.4) {
      this._pChime(v, t0 + rand(0.08, 0.16), {
        base: base * rand(0.9, 1.15), kind: 'ceramic', peak: peak * 0.55,
        pan: pan + rand(-0.2, 0.2), decay: 0.22, ratios: [1, 1.59, 2.42],
      });
    }
    v.done();
  }

  _ambKettle(t0) {
    const v = this._voice('ambientBus', t0);
    const pan = rand(0.25, 0.6);
    const dur = rand(0.9, 1.5);
    const peak = rand(0.04, 0.06);
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [{ type: 'highpass', freq: 2100, q: 0.6 }, { type: 'bandpass', freq: rand(3000, 3800), q: 1.3 }, { type: 'lowpass', freq: 6400, q: 0.6 }],
      attack: dur * 0.42, hold: 0.08, decay: dur * 0.5, peak, pan, panTo: pan + 0.1,
    });
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [{ type: 'bandpass', freq: 380, q: 1.2 }, { type: 'lowpass', freq: 1200, q: 0.6 }],
      attack: dur * 0.4, hold: 0.08, decay: dur * 0.5, peak: peak * 0.7, pan: pan * 0.7,
    });
    v.done();
  }

  /* ----------------------------------------------------------------------- */
  /* Bed events (sparse generative one-shots routed to the dish bus)         */
  /* ----------------------------------------------------------------------- */

  _bedEvent(bed, ev, t0) {
    switch (ev.name) {
      case 'oilTick': this._evOilTick(t0); break;
      case 'bubble': this._evBedBubble(ev, t0); break;
      case 'puff': this._evPuff(ev, t0); break;
      case 'glassClink': this._evGlassClink(t0); break;
      case 'shimmer': this._evShimmer(t0); break;
      case 'crackleTick': this._evCrackleTick(ev, t0); break;
      case 'sizzleBreath': this._evSizzleBreath(ev, t0); break;
      case 'stickyTick': this._evStickyTick(t0); break;
      case 'swirl': this._evSwirl(t0); break;
      case 'ceramicTouch': this._evCeramicTouch(t0); break;
      case 'basketThump': this._evBasketThump(t0); break;
      case 'softThump': this._evSoftThump(t0); break;
      case 'fineBubble': this._evFineBubble(t0); break;
      case 'sniff': this._evSign('sniff', t0, 0.58); break;
      case 'slosh': this._evSign('slosh', t0, 0.62); break;
      case 'stirfry': this._evSign('stirfry', t0, 0.62); break;
      case 'pillow': this._evSign('pillow', t0, 0.62); break;
      case 'squeeze': this._evSign('squeeze', t0, 0.58); break;
      case 'snap': this._evSign('snap', t0, 0.52); break;
      case 'land': this._evSign('land', t0, 0.55); break;
      default: break;
    }
  }

  /** Shared dispatch for new signature textures in beds (dish bus). */
  _evSign(name, t0, scale) {
    const v = this._voice('dishBus', t0);
    if (name === 'sniff') this._renderSniff(v, t0, scale);
    else if (name === 'slosh') this._renderSlosh(v, t0, scale);
    else if (name === 'stirfry') this._renderStirfry(v, t0, scale);
    else if (name === 'pillow') this._renderPillow(v, t0, scale);
    else if (name === 'squeeze') this._renderSqueeze(v, t0, scale);
    else if (name === 'snap') this._renderSnap(v, t0, scale);
    else if (name === 'land') this._renderLand(v, t0, scale);
    v.done();
  }

  _evOilTick(t0) {
    const v = this._voice('dishBus', t0);
    const pan = rand(-0.45, 0.45);
    const peak = rand(0.045, 0.08);
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: rand(1600, 3200), q: 2.2 }, { type: 'lowpass', freq: 7200, q: 0.6 }],
      attack: 0.002, hold: 0.001, decay: rand(0.014, 0.035), peak, pan,
    });
    this._pNoise(v, t0 + 0.006, {
      buf: 'white',
      filters: [{ type: 'highpass', freq: 1900, q: 0.6 }, { type: 'bandpass', freq: rand(3600, 5200), q: 1.0 }, { type: 'lowpass', freq: 8200, q: 0.6 }],
      attack: 0.025, hold: 0.01, decay: rand(0.1, 0.18), peak: peak * 0.7, pan: pan + rand(-0.15, 0.15),
    });
    v.done();
  }

  _evBedBubble(ev, t0) {
    const v = this._voice('dishBus', t0);
    const cluster = ev.cluster || [1, 2];
    const n = randInt(cluster[0], cluster[1]);
    const pan0 = rand(-0.35, 0.35);
    let when = t0;
    for (let i = 0; i < n; i++) {
      let freq;
      let rise;
      let dur;
      let peak;
      let body;
      if (ev.style === 'delicate') {
        freq = rand(320, 520); rise = rand(1.5, 1.9); dur = rand(0.055, 0.09); peak = rand(0.048, 0.075); body = 0.25;
      } else if (ev.style === 'thick') {
        freq = rand(112, 170); rise = rand(1.5, 1.9); dur = rand(0.09, 0.14); peak = rand(0.07, 0.105); body = 0.5;
      } else {
        freq = rand(140, 215); rise = rand(1.55, 1.9); dur = rand(0.075, 0.12); peak = rand(0.06, 0.09); body = 0.45;
      }
      this._pBubble(v, when, { freq, rise, dur, peak, pan: pan0 + rand(-0.25, 0.25), body });
      when += rand(0.08, 0.2);
    }
    v.done();
  }

  _evPuff(ev, t0) {
    const v = this._voice('dishBus', t0);
    const style = ev.style || 'soft';
    const pan = rand(-0.45, 0.45);
    const dur = rand(0.6, 1.0) * (style === 'wet' ? 1.15 : 1);
    const peak = rand(0.045, 0.075);
    const center = style === 'wet' ? rand(1500, 2100) : rand(2900, 3900);
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [
        { type: 'highpass', freq: style === 'wet' ? 700 : 1700, q: 0.6 },
        { type: 'bandpass', freq: center, q: 0.75, freqTo: center * rand(1.08, 1.22), sweepTime: dur * 0.7 },
        { type: 'lowpass', freq: 6800, q: 0.6 },
      ],
      attack: dur * 0.42, hold: 0.06, decay: dur * 0.5, peak, pan, panTo: pan + rand(-0.2, 0.2),
    });
    this._pNoise(v, t0 + 0.04, {
      buf: 'pink',
      filters: [{ type: 'lowpass', freq: style === 'wet' ? 620 : 460, q: 0.6 }, { type: 'highpass', freq: 120, q: 0.5 }],
      attack: dur * 0.45, hold: 0.05, decay: dur * 0.5, peak: peak * 0.6, pan: pan * -0.5,
    });
    v.done();
  }

  _evGlassClink(t0) {
    const v = this._voice('dishBus', t0);
    const pan = rand(-0.5, 0.5);
    const base = rand(1500, 2300);
    const peak = rand(0.042, 0.072);
    this._pChime(v, t0, { base, kind: 'glass', peak, pan, decay: rand(0.4, 0.7), ratios: [1, 1.48, 2.12, 2.8] });
    v.done();
  }

  _evShimmer(t0) {
    const v = this._voice('dishBus', t0);
    const pan = rand(-0.6, 0.6);
    const peak = rand(0.035, 0.06);
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [{ type: 'highpass', freq: 3200, q: 0.6 }, { type: 'bandpass', freq: rand(4800, 6800), q: 1.4 }, { type: 'lowpass', freq: 9000, q: 0.6 }],
      attack: 0.16, hold: 0.04, decay: 0.45, peak, pan,
    });
    this._pTone(v, t0 + 0.05, {
      wave: 'sine', freq: rand(1900, 2800), freqEnd: rand(2200, 3200), glide: 0.4,
      attack: 0.1, hold: 0.03, decay: 0.4, peak: peak * 0.45, pan,
    });
    v.done();
  }

  _evCrackleTick(ev, t0) {
    const v = this._voice('dishBus', t0);
    const cluster = ev.cluster || [1, 3];
    const n = randInt(cluster[0], cluster[1]);
    let when = t0;
    for (let i = 0; i < n; i++) {
      this._pCrack(v, when, {
        peak: rand(0.045, 0.085), pan: rand(-0.5, 0.5),
        freq: rand(1900, 4800), dur: rand(0.008, 0.022), body: rand(0.2, 0.4),
      });
      when += rand(0.03, 0.12);
    }
    v.done();
  }

  _evSizzleBreath(ev, t0) {
    const v = this._voice('dishBus', t0);
    const soft = !!ev.soft;
    const dur = rand(0.7, 1.15);
    const peak = soft ? rand(0.038, 0.058) : rand(0.052, 0.082);
    const pan = rand(-0.35, 0.35);
    const center = rand(3200, 4200);
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [
        { type: 'highpass', freq: 1500, q: 0.7 },
        { type: 'bandpass', freq: center, q: 0.85, freqTo: center * rand(1.06, 1.18), sweepTime: dur * 0.75 },
        { type: 'lowpass', freq: 8200, q: 0.6 },
      ],
      attack: dur * 0.36, hold: 0.08, decay: dur * 0.55, peak, pan,
    });
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [{ type: 'lowpass', freq: 650, q: 0.6 }],
      attack: dur * 0.4, hold: 0.06, decay: dur * 0.5, peak: peak * 0.45, pan: pan * -0.5,
    });
    const grains = randInt(2, 5);
    for (let i = 0; i < grains; i++) {
      this._pCrack(v, t0 + rand(0.08, dur * 0.8), {
        peak: peak * rand(0.25, 0.5), pan: rand(-0.45, 0.45),
        freq: rand(2400, 5600), dur: rand(0.006, 0.018),
      });
    }
    v.done();
  }

  _evStickyTick(t0) {
    const v = this._voice('dishBus', t0);
    const pan = rand(-0.4, 0.4);
    const peak = rand(0.05, 0.082);
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: rand(900, 1700), q: 2.0 }, { type: 'lowpass', freq: 4200, q: 0.6 }],
      attack: 0.004, hold: 0.004, decay: rand(0.02, 0.04), peak, pan,
    });
    this._pTone(v, t0, {
      wave: 'sine', freq: rand(240, 340), freqEnd: rand(140, 190), glide: 0.05,
      attack: 0.005, hold: 0.006, decay: rand(0.05, 0.08), peak: peak * 0.6, pan: pan * 0.7,
    });
    this._pNoise(v, t0 + 0.02, {
      buf: 'pink',
      filters: [{ type: 'bandpass', freq: rand(480, 700), q: 1.8 }, { type: 'lowpass', freq: 1500, q: 0.6 }],
      attack: 0.02, hold: 0.03, decay: rand(0.12, 0.18), peak: peak * 0.55, pan,
    });
    v.done();
  }

  _evSwirl(t0) {
    const v = this._voice('dishBus', t0);
    const pan = rand(-0.3, 0.3);
    const dur = rand(0.55, 0.85);
    const peak = rand(0.04, 0.06);
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [
        { type: 'bandpass', freq: rand(480, 620), q: 1.8, freqTo: rand(880, 1100), sweepTime: dur * 0.55 },
        { type: 'lowpass', freq: 2200, q: 0.6 },
      ],
      attack: dur * 0.32, hold: dur * 0.12, decay: dur * 0.5, peak, pan, panTo: pan + rand(-0.25, 0.25),
    });
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [{ type: 'lowpass', freq: 420, q: 0.6 }],
      attack: dur * 0.35, hold: 0.08, decay: dur * 0.5, peak: peak * 0.9, pan: pan * 0.6,
    });
    v.done();
  }

  _evCeramicTouch(t0) {
    const v = this._voice('dishBus', t0);
    const pan = rand(-0.5, 0.5);
    const base = rand(1150, 1650);
    const peak = rand(0.042, 0.065);
    this._pChime(v, t0, { base, kind: 'porcelain', peak, pan, decay: rand(0.28, 0.44), ratios: [1, 1.47, 2.31, 3.15] });
    v.done();
  }

  _evBasketThump(t0) {
    const v = this._voice('dishBus', t0);
    const pan = rand(-0.35, 0.35);
    const peak = rand(0.045, 0.068);
    this._pTone(v, t0, {
      wave: 'sine', freq: rand(108, 128), freqEnd: rand(70, 84), glide: 0.08,
      attack: 0.01, hold: 0.014, decay: 0.1, peak, pan,
    });
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [{ type: 'bandpass', freq: rand(300, 420), q: 2.0 }, { type: 'lowpass', freq: 1000, q: 0.6 }],
      attack: 0.01, hold: 0.015, decay: 0.08, peak: peak * 0.8, pan,
    });
    v.done();
  }

  _evSoftThump(t0) {
    const v = this._voice('dishBus', t0);
    const pan = rand(-0.35, 0.35);
    const peak = rand(0.06, 0.085);
    this._pTone(v, t0, {
      wave: 'sine', freq: rand(82, 100), freqEnd: rand(50, 62), glide: 0.12,
      attack: 0.012, hold: 0.02, decay: rand(0.14, 0.2), peak, pan,
    });
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [{ type: 'lowpass', freq: rand(170, 230), q: 0.6 }],
      attack: 0.012, hold: 0.02, decay: 0.14, peak: peak * 0.8, pan: pan * 0.7,
    });
    v.done();
  }

  _evFineBubble(t0) {
    const v = this._voice('dishBus', t0);
    const pan = rand(-0.45, 0.45);
    const peak = rand(0.028, 0.05);
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: rand(1100, 2200), q: 2.4 }, { type: 'lowpass', freq: 6000, q: 0.6 }],
      attack: 0.004, hold: 0.006, decay: rand(0.025, 0.05), peak, pan,
    });
    this._pTone(v, t0 + 0.004, {
      wave: 'sine', freq: rand(320, 480), freqEnd: rand(520, 760), glide: 0.04,
      attack: 0.006, hold: 0.004, decay: 0.05, peak: peak * 0.7, pan,
    });
    v.done();
  }

  _evFinaleBreath(t0) {
    const v = this._voice('finaleBus', t0);
    const pan = rand(-0.3, 0.3);
    const dur = rand(1.5, 2.0);
    const peak = rand(0.06, 0.085);
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [
        { type: 'highpass', freq: 200, q: 0.5 },
        { type: 'lowpass', freq: 560, q: 0.6, freqTo: 1400, sweepTime: dur * 0.5 },
        { type: 'lowpass', freq: 3600, q: 0.6 },
      ],
      attack: dur * 0.42, hold: 0.06, decay: dur * 0.52, peak, pan,
    });
    this._pTone(v, t0, {
      wave: 'sine', freq: 96, attack: dur * 0.42, hold: 0.05, decay: dur * 0.52,
      peak: peak * 0.35, pan: pan * 0.5,
    });
    v.done();
  }

  /* ----------------------------------------------------------------------- */
  /* Dish cues                                                               */
  /* ----------------------------------------------------------------------- */

  /* ----------------------------------------------------------------------- */
  /* Signature textures: sniff, slosh, squeeze, stir-fry, pillow, snap, land  */
  /* ----------------------------------------------------------------------- */

  // Soft, close inhale through the nose — quiet and real, never cartoonish.
  _renderSniff(v, t0, scale = 1) {
    const pan = rand(-0.14, 0.14);
    const dur = rand(0.7, 0.96);
    const p = rand(0.11, 0.16) * scale;
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [
        { type: 'highpass', freq: 420, q: 0.6 },
        { type: 'bandpass', freq: rand(820, 1040), q: 0.75, freqTo: rand(1220, 1500), sweepTime: dur * 0.68 },
        { type: 'lowpass', freq: 3200, q: 0.6 },
      ],
      attack: dur * 0.34, hold: 0.06, decay: dur * 0.54, peak: p, pan, panTo: pan + rand(-0.07, 0.07),
    });
    this._pNoise(v, t0 + 0.03, {
      buf: 'pink',
      filters: [{ type: 'bandpass', freq: rand(260, 360), q: 1.0 }, { type: 'lowpass', freq: 900, q: 0.6 }],
      attack: dur * 0.36, hold: 0.07, decay: dur * 0.54, peak: p * 0.72, pan: pan * 0.6,
    });
    if (Math.random() < 0.62) {
      this._pNoise(v, t0 + dur * 0.76, {
        buf: 'white',
        filters: [
          { type: 'highpass', freq: 500, q: 0.6 },
          { type: 'bandpass', freq: rand(950, 1250), q: 0.9 },
          { type: 'lowpass', freq: 3000, q: 0.6 },
        ],
        attack: 0.16, hold: 0.04, decay: 0.26, peak: p * 0.46, pan: pan + rand(-0.1, 0.1),
      });
    }
  }

  // Gentle braise/liquid slosh in a small vessel.
  _renderSlosh(v, t0, scale = 1) {
    const pan = rand(-0.24, 0.24);
    const dur = rand(0.86, 1.24);
    const p = rand(0.12, 0.17) * scale;
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [
        { type: 'bandpass', freq: rand(240, 320), q: 1.4, freqTo: rand(480, 620), sweepTime: dur * 0.5 },
        { type: 'lowpass', freq: 1600, q: 0.6 },
      ],
      attack: dur * 0.28, hold: dur * 0.14, decay: dur * 0.56, peak: p, pan, panTo: pan + rand(-0.15, 0.15),
    });
    this._pTone(v, t0 + 0.05, {
      wave: 'sine', freq: rand(95, 125), freqEnd: rand(70, 90), glide: 0.34,
      attack: 0.12, hold: 0.08, decay: 0.45, peak: p * 0.45, pan: pan * 0.5,
    });
    this._pNoise(v, t0 + 0.1, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: rand(900, 1400), q: 1.5, freqTo: rand(500, 750), sweepTime: dur * 0.5 }, { type: 'lowpass', freq: 3000, q: 0.6 }],
      attack: dur * 0.3, hold: dur * 0.1, decay: dur * 0.5, peak: p * 0.42, pan: pan + rand(-0.2, 0.2),
    });
    this._pBubble(v, t0 + dur * 0.56, { freq: rand(150, 220), rise: 1.5, dur: 0.08, peak: p * 0.32, pan });
  }

  // Viscous sauce / chili-oil squeeze: soft squelch, then a tiny wet plop.
  _renderSqueeze(v, t0, scale = 1) {
    const pan = rand(-0.22, 0.22);
    const dur = rand(0.42, 0.64);
    const p = rand(0.12, 0.18) * scale;
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [
        { type: 'bandpass', freq: rand(420, 560), q: 1.8, freqTo: rand(820, 1050), sweepTime: dur * 0.55 },
        { type: 'lowpass', freq: 2100, q: 0.6 },
      ],
      attack: dur * 0.25, hold: dur * 0.18, decay: dur * 0.58, peak: p, pan,
    });
    this._pNoise(v, t0 + dur * 0.55, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: rand(1300, 1900), q: 2.0 }, { type: 'lowpass', freq: 4200, q: 0.6 }],
      attack: 0.012, hold: 0.02, decay: 0.1, peak: p * 0.42, pan: pan + 0.08,
    });
    this._pTone(v, t0 + dur * 0.68, {
      wave: 'sine', freq: rand(180, 240), freqEnd: rand(110, 140), glide: 0.09,
      attack: 0.008, hold: 0.012, decay: 0.12, peak: p * 0.33, pan,
    });
  }

  // Scallion-pork-bamboo stir-fry: lively wok sizzle with light pan/crackle ticks.
  _renderStirfry(v, t0, scale = 1) {
    const pan = rand(-0.3, 0.3);
    const dur = rand(0.95, 1.35);
    const p = rand(0.14, 0.2) * scale;
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [
        { type: 'highpass', freq: 1600, q: 0.7 },
        { type: 'bandpass', freq: rand(3000, 3900), q: 0.8, freqTo: rand(3600, 4600), sweepTime: dur * 0.8 },
        { type: 'lowpass', freq: 8200, q: 0.6 },
      ],
      attack: dur * 0.22, hold: 0.08, decay: dur * 0.62, peak: p, pan, panTo: pan + rand(-0.2, 0.2),
    });
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [{ type: 'bandpass', freq: rand(540, 760), q: 1.0 }, { type: 'lowpass', freq: 2200, q: 0.6 }],
      attack: dur * 0.2, hold: 0.06, decay: dur * 0.55, peak: p * 0.55, pan: pan * 0.7,
    });
    const n = randInt(4, 7);
    for (let i = 0; i < n; i++) {
      const at = t0 + rand(0.08, dur * 0.86);
      if (i % 3 === 0) {
        this._pCrack(v, at, { peak: p * rand(0.28, 0.5), pan: rand(-0.42, 0.42), freq: rand(1700, 3600), dur: rand(0.01, 0.025), body: rand(0.25, 0.45) });
      } else {
        this._pCrack(v, at, { peak: p * rand(0.2, 0.38), pan: rand(-0.45, 0.45), freq: rand(2400, 5200), dur: rand(0.006, 0.016) });
      }
    }
  }

  // Pillowy thump of a soft bun / cake / meatball touching down.
  _renderPillow(v, t0, scale = 1) {
    const pan = rand(-0.22, 0.22);
    const p = rand(0.14, 0.2) * scale;
    this._pTone(v, t0, {
      wave: 'sine', freq: rand(105, 125), freqEnd: rand(64, 80), glide: 0.11,
      attack: 0.015, hold: 0.03, decay: rand(0.18, 0.26), peak: p, pan,
    });
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [{ type: 'lowpass', freq: rand(300, 420), q: 0.7 }, { type: 'highpass', freq: 90, q: 0.5 }],
      attack: 0.018, hold: 0.035, decay: rand(0.18, 0.25), peak: p * 0.8, pan: pan * 0.7,
    });
    this._pNoise(v, t0 + 0.07, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: rand(1700, 2400), q: 0.9 }, { type: 'lowpass', freq: 4200, q: 0.6 }],
      attack: 0.07, hold: 0.03, decay: 0.17, peak: p * 0.22, pan: pan + rand(-0.15, 0.15),
    });
    if (Math.random() < 0.55) {
      this._pTone(v, t0 + rand(0.16, 0.2), {
        wave: 'sine', freq: rand(90, 110), freqEnd: rand(58, 72), glide: 0.1,
        attack: 0.02, hold: 0.02, decay: 0.14, peak: p * 0.42, pan: pan * 0.8,
      });
    }
  }

  // Casing snap of sticky rice sausage, with a short gooey tail.
  _renderSnap(v, t0, scale = 1) {
    const pan = rand(-0.18, 0.18);
    const p = rand(0.18, 0.26) * scale;
    this._pCrack(v, t0, { peak: p, pan, freq: rand(1700, 3000), dur: rand(0.012, 0.024), body: rand(0.35, 0.6) });
    this._pNoise(v, t0 + 0.004, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: rand(1800, 2800), q: 1.8 }, { type: 'lowpass', freq: 5600, q: 0.6 }],
      attack: 0.003, hold: 0.006, decay: 0.045, peak: p * 0.6, pan,
    });
    this._pTone(v, t0 + 0.008, {
      wave: 'sine', freq: rand(160, 220), freqEnd: rand(85, 110), glide: 0.07,
      attack: 0.006, hold: 0.015, decay: 0.11, peak: p * 0.7, pan: pan * 0.6,
    });
    this._pNoise(v, t0 + 0.04, {
      buf: 'pink',
      filters: [{ type: 'bandpass', freq: rand(560, 780), q: 1.5 }, { type: 'lowpass', freq: 1800, q: 0.6 }],
      attack: 0.025, hold: 0.05, decay: 0.16, peak: p * 0.45, pan,
    });
  }

  // Dish-contextual landing texture — soft, quiet; used for ring arrivals & finale.
  _renderLand(v, t0, scale = 1, style = null) {
    this._renderPillow(v, t0, scale * 0.62);
    if (style === 'crisp') {
      this._pCrack(v, t0 + 0.005, { peak: rand(0.05, 0.09) * scale, pan: rand(-0.3, 0.3), freq: rand(1900, 3600), dur: rand(0.008, 0.018), body: rand(0.2, 0.35) });
      this._pNoise(v, t0 + 0.02, { buf: 'pink', filters: [{ type: 'bandpass', freq: rand(700, 1100), q: 1.1 }, { type: 'lowpass', freq: 2800, q: 0.6 }], attack: 0.01, hold: 0.02, decay: 0.09, peak: rand(0.04, 0.07) * scale, pan: rand(-0.3, 0.3) });
    } else if (style === 'jelly') {
      this._pBubble(v, t0 + 0.04, { freq: rand(260, 340), rise: 1.5, dur: 0.08, peak: 0.06 * scale, pan: rand(-0.2, 0.2) });
      this._pTone(v, t0 + 0.06, { wave: 'sine', freq: rand(210, 270), freqEnd: rand(160, 200), glide: 0.1, attack: 0.02, hold: 0.02, decay: 0.16, peak: 0.055 * scale, pan: rand(-0.2, 0.2) });
    } else if (style === 'ceramic') {
      this._pChime(v, t0 + 0.02, { base: rand(1150, 1550), kind: 'porcelain', peak: rand(0.04, 0.065) * scale, pan: rand(-0.3, 0.3), decay: rand(0.22, 0.34), ratios: [1, 1.47, 2.31, 3.15] });
      this._renderSlosh(v, t0 + 0.02, scale * 0.35);
    } else if (style === 'sticky') {
      this._renderSnap(v, t0 + 0.01, scale * 0.48);
      this._renderSlosh(v, t0 + 0.04, scale * 0.28);
    } else if (style === 'meaty') {
      this._renderSlosh(v, t0 + 0.02, scale * 0.34);
    }
  }

  // Public cue wrappers (cueBus).
  _cueSniff(dishId, t, t0) {
    const v = this._voice('cueBus', t0);
    this._renderSniff(v, t0, 1.05);
    v.done();
  }

  _cueSlosh(dishId, t, t0) {
    const v = this._voice('cueBus', t0);
    this._renderSlosh(v, t0, 1.05);
    v.done();
  }

  _cueSqueeze(dishId, t, t0) {
    const v = this._voice('cueBus', t0);
    this._renderSqueeze(v, t0, 1.05);
    v.done();
  }

  _cueStirfry(dishId, t, t0) {
    const v = this._voice('cueBus', t0);
    this._renderStirfry(v, t0, 0.95);
    v.done();
  }

  _cuePillow(dishId, t, t0) {
    const v = this._voice('cueBus', t0);
    this._renderPillow(v, t0, 1.0);
    v.done();
  }

  _cueSnap(dishId, t, t0) {
    const v = this._voice('cueBus', t0);
    this._renderSnap(v, t0, 0.95);
    v.done();
  }

  _cueLand(dishId, t, t0) {
    const v = this._voice('cueBus', t0);
    let style = 'soft';
    if (dishId === 'kaobing' || dishId === 'conghuarou' || dishId === 'youdunzi') style = 'crisp';
    else if (dishId === 'shuijinggao') style = 'jelly';
    else if (dishId === 'hu' || dishId === 'huntun') style = 'ceramic';
    else if (dishId === 'duachang') style = 'sticky';
    else if (dishId === 'yatou') style = 'meaty';
    this._renderLand(v, t0, 0.72, style);
    v.done();
  }

  /* ----------------------------------------------------------------------- */
  /* Core dish cues                                                          */
  /* ----------------------------------------------------------------------- */

  // steam — soft dish-colored puff: wet for soups/braises, dry/airy for buns & bakes.
  _cueSteam(dishId, t, t0) {
    const v = this._voice('cueBus', t0);
    const wet = t.wet != null ? t.wet : 0.5;
    const cool = t.steam === 'cool';
    const dry = t.steam === 'dry';
    const pan = rand(-0.3, 0.3);
    const dur = rand(0.58, 0.95) * (0.85 + wet * 0.35);
    const peak = rand(0.16, 0.22) * (0.85 + wet * 0.22);
    const center = 3200 - wet * 1600 + rand(-250, 250);
    const hp = 1500 - wet * 950;

    // Main breath: slowly opening band of airy noise.
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [
        { type: 'highpass', freq: Math.max(320, hp), q: 0.6 },
        { type: 'bandpass', freq: center, q: 0.72, freqTo: center * rand(1.06, 1.22), sweepTime: dur * 0.72 },
        { type: 'lowpass', freq: 7200 - (1 - wet) * 900, q: 0.6 },
      ],
      attack: rand(0.14, 0.24), hold: 0.04, decay: dur * 0.72, peak: peak * 0.82,
      pan, panTo: pan + rand(-0.24, 0.24),
    });
    // Warm wet body (reduced for cool sherbet-like steam).
    this._pNoise(v, t0 + rand(0, 0.06), {
      buf: 'pink',
      filters: [{ type: 'lowpass', freq: 420 + wet * 380, q: 0.6 }, { type: 'highpass', freq: 120, q: 0.5 }],
      attack: rand(0.16, 0.3), hold: 0.05, decay: dur * 0.75,
      peak: peak * (0.38 + wet * 0.32) * (cool ? 0.45 : 1),
      pan: pan * -0.6,
    });
    // Second airy wisp for dry/soft steam (buns, bakes, crisps).
    if (!dry && wet < 0.72) {
      this._pNoise(v, t0 + rand(0.12, 0.28), {
        buf: 'white',
        filters: [
          { type: 'highpass', freq: 2000, q: 0.6 },
          { type: 'bandpass', freq: center * 1.12, q: 1.05 },
          { type: 'lowpass', freq: 7600, q: 0.6 },
        ],
        attack: rand(0.16, 0.26), hold: 0.02, decay: dur * 0.55, peak: peak * 0.42,
        pan: pan + rand(0.2, 0.4) * (Math.random() < 0.5 ? -1 : 1),
      });
    }
    if (cool) {
      // Faint cool crystalline shimmer riding the mist.
      this._pTone(v, t0 + 0.1, {
        wave: 'sine', freq: rand(1700, 2300), freqEnd: rand(1900, 2500), glide: rand(0.4, 0.6),
        attack: 0.18, hold: 0.06, decay: rand(0.4, 0.6), peak: peak * 0.14,
        pan: pan + rand(-0.2, 0.2), filters: [{ type: 'lowpass', freq: 5200, q: 0.6 }],
      });
    }
    v.done();
  }

  // sizzle — short swell of oil sizzle, strongest for fry/crisp/bake.
  _cueSizzle(dishId, t, t0) {
    const strength = clamp(t.sizzle != null ? t.sizzle : 0.5, 0.15, 1.35);
    const v = this._voice('cueBus', t0);
    const bright = t.bright != null ? t.bright : 0.9;
    const dur = rand(0.65, 1.25) * (0.8 + strength * 0.28);
    const peak = rand(0.13, 0.18) * (0.5 + strength * 0.62);
    const pan = rand(-0.28, 0.28);
    const center = 3000 + bright * 700 + rand(-300, 300);
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [
        { type: 'highpass', freq: 1300, q: 0.7 },
        { type: 'bandpass', freq: center, q: 0.82, freqTo: center * rand(1.05, 1.2), sweepTime: dur * 0.75 },
        { type: 'lowpass', freq: 8200, q: 0.6 },
      ],
      attack: rand(0.09, 0.18), hold: rand(0.05, 0.16), decay: dur * 0.62, peak: peak * 0.9, pan,
    });
    // Lower oil body.
    this._pNoise(v, t0 + rand(0, 0.04), {
      buf: 'pink',
      filters: [{ type: 'lowpass', freq: 650 + strength * 250, q: 0.6 }],
      attack: 0.12, hold: 0.1, decay: dur * 0.6, peak: peak * (0.3 + strength * 0.28), pan: pan * -0.5,
    });
    // Sputtering grains.
    const grains = 3 + Math.round(strength * 5);
    for (let i = 0; i < grains; i++) {
      this._pCrack(v, t0 + rand(0.05, dur * 0.85), {
        peak: peak * rand(0.2, 0.52), pan: pan + rand(-0.35, 0.35),
        freq: rand(2400, 5600), dur: rand(0.006, 0.02),
      });
    }
    v.done();
  }

  // crackle — 2–5 tiny crisp fractures (strong for crisps/fry/bake, subtle elsewhere).
  _cueCrackle(dishId, t, t0) {
    const strength = clamp(t.crackle != null ? t.crackle : 0.4, 0.12, 1.3);
    const v = this._voice('cueBus', t0);
    const count = strength > 0.6 ? randInt(2, 5) : randInt(2, 3);
    let when = t0;
    for (let i = 0; i < count; i++) {
      const peak = rand(0.055, 0.12) * (0.42 + strength * 0.62);
      const pan = rand(-0.4, 0.4);
      this._pCrack(v, when, {
        peak, pan, freq: rand(1900, 5200), dur: rand(0.008, 0.026),
        body: rand(0.15, 0.4),
      });
      if (i === 0 && Math.random() < 0.45) {
        this._pCrack(v, when + rand(0.008, 0.02), {
          peak: peak * 0.6, pan: rand(-0.4, 0.4), freq: rand(2400, 5600), dur: rand(0.006, 0.016),
        });
      }
      when += rand(0.024, 0.11) * (1.15 - strength * 0.35);
    }
    v.done();
  }

  // crumb — tiny soft tick / brush tap.
  _cueCrumb(dishId, t, t0) {
    const strength = t.crumb != null ? t.crumb : 0.5;
    const v = this._voice('cueBus', t0);
    const n = randInt(1, 2);
    for (let i = 0; i < n; i++) {
      const tt = t0 + i * rand(0.05, 0.09);
      const pan = rand(-0.35, 0.35);
      const peak = rand(0.05, 0.09) * (0.6 + strength * 0.5);
      this._pNoise(v, tt, {
        buf: 'white',
        filters: [{ type: 'bandpass', freq: rand(900, 2100), q: 1.2 }, { type: 'lowpass', freq: 4200, q: 0.6 }],
        attack: 0.002, hold: 0.004, decay: rand(0.02, 0.045), peak, pan,
      });
      this._pTone(v, tt, {
        wave: 'sine', freq: rand(170, 290), freqEnd: rand(110, 160), glide: 0.03,
        attack: 0.003, hold: 0.002, decay: rand(0.035, 0.06), peak: peak * 0.7, pan: pan * 0.6,
      });
    }
    v.done();
  }

  // drip — single liquid drip: oil/sauce/water/thick variants.
  _cueDrip(dishId, t, t0) {
    const v = this._voice('cueBus', t0);
    const kind = t.drip || 'water';
    const pan = rand(-0.3, 0.3);
    const base = kind === 'oil' ? rand(1050, 1500)
      : kind === 'thick' ? rand(620, 860)
        : kind === 'sauce' ? rand(780, 1080)
          : rand(1200, 1700);
    const peak = rand(0.14, 0.2) * (kind === 'thick' ? 0.9 : 1);
    // Surface tick.
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: base * 2.2, q: 2.2 }, { type: 'lowpass', freq: 8000, q: 0.6 }],
      attack: 0.0015, hold: 0.001, decay: 0.012, peak: peak * 0.35, pan,
    });
    // Falling plip: quick downward chirp.
    this._pTone(v, t0 + 0.004, {
      wave: 'sine', freq: base, freqEnd: base * 0.52, glide: 0.055,
      attack: 0.004, hold: 0.004, decay: rand(0.07, 0.11), peak, pan,
      filters: [{ type: 'lowpass', freq: 6000, q: 0.6 }],
    });
    // Surface ring answer.
    this._pTone(v, t0 + 0.028, {
      wave: 'sine', freq: base * 0.42, freqEnd: base * 0.78, glide: 0.06,
      attack: 0.008, hold: 0.006, decay: rand(0.09, 0.14), peak: peak * 0.42, pan: pan * 0.8,
    });
    if (kind === 'oil' || kind === 'sauce') {
      this._pNoise(v, t0 + 0.01, {
        buf: 'pink',
        filters: [{ type: 'lowpass', freq: kind === 'oil' ? 520 : 420, q: 0.6 }],
        attack: 0.008, hold: 0.01, decay: 0.1, peak: peak * 0.35, pan: pan * 0.5,
      });
    }
    if (kind === 'thick') {
      this._pTone(v, t0 + 0.02, {
        wave: 'sine', freq: 150, freqEnd: 92, glide: 0.07,
        attack: 0.008, hold: 0.01, decay: 0.1, peak: peak * 0.5, pan,
      });
    }
    v.done();
  }

  // plop — thicker liquid drop into soup/jelly: low thump + rising cavity bubble + splash.
  _cuePlop(dishId, t, t0) {
    const v = this._voice('cueBus', t0);
    const strength = clamp(t.plop != null ? t.plop : 0.6, 0.3, 1.3);
    const pan = rand(-0.25, 0.25);
    const base = rand(150, 230) * (1.15 - 0.25 * strength);
    const peak = rand(0.18, 0.25) * (0.7 + 0.4 * strength);
    // Low thump.
    this._pTone(v, t0, {
      wave: 'sine', freq: base * 0.72, freqEnd: base * 0.48, glide: 0.08,
      attack: 0.006, hold: 0.01, decay: rand(0.11, 0.16), peak: peak * 0.75, pan,
    });
    // Rising cavity tone.
    this._pTone(v, t0 + 0.012, {
      wave: 'sine', freq: base, freqEnd: base * rand(2.0, 2.7), glide: rand(0.07, 0.11),
      attack: 0.008, hold: 0.012, decay: rand(0.12, 0.18), peak: peak * 0.85, pan: pan * 0.8,
      filters: [{ type: 'lowpass', freq: 1600, q: 0.6 }],
    });
    // Wet onset.
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [{ type: 'bandpass', freq: 420, q: 1.4 }, { type: 'lowpass', freq: 2200, q: 0.6 }],
      attack: 0.004, hold: 0.012, decay: rand(0.06, 0.1), peak: peak * 0.5, pan,
    });
    // Tiny splash tick.
    this._pNoise(v, t0 + 0.005, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: rand(1700, 2600), q: 2.0 }],
      attack: 0.002, hold: 0.001, decay: 0.02, peak: peak * 0.22, pan,
    });
    // Secondary bubbles.
    const bcount = strength > 0.8 ? 2 : 1;
    for (let i = 0; i < bcount; i++) {
      this._pBubble(v, t0 + rand(0.09, 0.16) + i * rand(0.04, 0.08), {
        freq: base * rand(1.8, 2.4), rise: rand(1.5, 2.0), dur: rand(0.06, 0.1),
        peak: peak * rand(0.2, 0.35), pan: rand(-0.25, 0.25), body: 0.25,
      });
    }
    v.done();
  }

  // slurp — soft short soup intake (gentle, warm, never harsh/gross).
  _cueSlurp(dishId, t, t0) {
    const strength = clamp(t.slurp != null ? t.slurp : 0.5, 0.2, 1.2);
    const v = this._voice('cueBus', t0);
    const dur = rand(0.3, 0.46) * (0.85 + strength * 0.25);
    const peak = rand(0.13, 0.19) * (0.55 + strength * 0.6);
    const pan = rand(-0.22, 0.22);
    // Rising suction band, low-passed to keep it warm.
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [
        { type: 'bandpass', freq: 420, q: 1.6, freqTo: 1500, sweepTime: dur * 0.7 },
        { type: 'lowpass', freq: 2800, q: 0.6 },
      ],
      attack: dur * 0.45, hold: 0.02, decay: dur * 0.55, peak, pan,
    });
    // Throat/body warmth.
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [{ type: 'bandpass', freq: 260, q: 1.2 }, { type: 'lowpass', freq: 900, q: 0.6 }],
      attack: dur * 0.4, hold: 0.03, decay: dur * 0.55, peak: peak * 0.55, pan: pan * 0.6,
    });
    // Second liquid flutter layer.
    this._pNoise(v, t0 + 0.05, {
      buf: 'white',
      filters: [
        { type: 'bandpass', freq: 900, q: 2.2, freqTo: 2100, sweepTime: dur * 0.5 },
        { type: 'lowpass', freq: 3400, q: 0.6 },
      ],
      attack: dur * 0.35, hold: 0.02, decay: dur * 0.5, peak: peak * 0.45,
      pan: pan + rand(-0.15, 0.15),
    });
    // Tiny sip tick + bubble tail.
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: 1500, q: 2.0 }],
      attack: 0.004, hold: 0.002, decay: 0.03, peak: peak * 0.25, pan,
    });
    this._pBubble(v, t0 + dur * 0.85, {
      freq: rand(260, 420), rise: 1.7, dur: rand(0.05, 0.08),
      peak: peak * 0.22 * strength, pan,
    });
    v.done();
  }

  // spoon — delicate ceramic/porcelain/glass spoon-on-bowl touch.
  _cueSpoon(dishId, t, t0) {
    const v = this._voice('cueBus', t0);
    const kind = t.chime || 'ceramic';
    const base = kind === 'porcelain' ? rand(1450, 1850) : kind === 'glass' ? rand(1700, 2150) : rand(760, 1120);
    const weight = t.spoon != null ? t.spoon : 0.75;
    const peak = rand(0.09, 0.14) * (0.65 + weight * 0.45);
    const pan = rand(-0.3, 0.3);
    this._pChime(v, t0, {
      base, kind, peak, pan,
      decay: kind === 'glass' ? 0.55 : kind === 'porcelain' ? 0.32 : 0.24,
    });
    // Soft clay/wood touch underneath.
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: 950, q: 1.6 }, { type: 'lowpass', freq: 4200, q: 0.6 }],
      attack: 0.003, hold: 0.004, decay: 0.04, peak: peak * 0.5, pan,
    });
    this._pTone(v, t0, {
      wave: 'sine', freq: 170, freqEnd: 120, glide: 0.04,
      attack: 0.004, hold: 0.004, decay: 0.06, peak: peak * 0.35, pan: pan * 0.5,
    });
    v.done();
  }

  // wobble — elastic jelly / sticky boing: low-mid sine pitch bend + decaying wobble.
  _cueWobble(dishId, t, t0) {
    const v = this._voice('cueBus', t0);
    const pan = rand(-0.25, 0.25);
    if (t.bite === 'jelly') {
      this._pWobbleTail(v, t0, {
        f0: rand(215, 265), rate: rand(8.4, 10.4), dur: rand(0.72, 0.95),
        peak: rand(0.15, 0.2), pan, vib: 0.11, over: 2.37,
      });
      this._pBubble(v, t0 + 0.06, { freq: rand(300, 380), rise: 1.6, dur: 0.07, peak: 0.05, pan: pan * 0.6, body: 0.2 });
    } else if (t.bite === 'sticky') {
      this._pWobbleTail(v, t0, {
        f0: rand(118, 150), rate: rand(6.0, 7.2), dur: rand(0.5, 0.66),
        peak: rand(0.14, 0.18), pan, vib: 0.09, over: 1.52,
      });
      // sticky press onset
      this._pNoise(v, t0, {
        buf: 'pink',
        filters: [{ type: 'bandpass', freq: rand(620, 900), q: 1.8 }, { type: 'lowpass', freq: 1800, q: 0.6 }],
        attack: 0.015, hold: 0.03, decay: 0.12, peak: 0.07, pan,
      });
    } else {
      this._pWobbleTail(v, t0, {
        f0: rand(160, 195), rate: rand(7.2, 8.6), dur: rand(0.5, 0.68),
        peak: rand(0.12, 0.16), pan, vib: 0.08, over: 2.0,
      });
    }
    v.done();
  }

  // squish — soft spongy press: airy/thuddy, tailored to bun/cake/meat/sticky.
  _cueSquish(dishId, t, t0) {
    const v = this._voice('cueBus', t0);
    const strength = clamp(t.squish != null ? t.squish : 0.7, 0.3, 1.2);
    const tone = t.squishTone || (t.bite === 'sticky' ? 'sticky' : t.bite === 'meaty' ? 'meat' : 'bun');
    const pan = rand(-0.2, 0.2);
    const peak = rand(0.13, 0.18) * (0.65 + strength * 0.45);
    const press = rand(0.16, 0.24);
    const f0 = tone === 'bun' ? rand(105, 135) : tone === 'meat' ? rand(90, 115) : rand(120, 155);
    // Low body thud.
    this._pTone(v, t0, {
      wave: 'sine', freq: f0, freqEnd: f0 * 0.62, glide: press,
      attack: 0.02, hold: 0.02, decay: press * 1.3, peak: peak * 0.75, pan,
    });
    // Spongy pressure.
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [
        { type: 'lowpass', freq: tone === 'bun' ? 520 : tone === 'meat' ? 700 : 900, q: 0.8 },
        { type: 'highpass', freq: 120, q: 0.5 },
      ],
      attack: 0.028, hold: 0.035, decay: press * 1.5, peak: peak * 0.85, pan: pan * 0.8,
    });
    // Airy release.
    const airF = tone === 'bun' ? rand(1900, 2500) : tone === 'meat' ? rand(1100, 1600) : rand(2200, 3000);
    this._pNoise(v, t0 + press * 0.65, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: airF, q: 0.9 }, { type: 'lowpass', freq: 4200, q: 0.6 }],
      attack: 0.04, hold: 0.02, decay: press * 0.9, peak: peak * 0.38,
      pan: pan + rand(-0.15, 0.15),
    });
    if (tone === 'sticky' || tone === 'cake') {
      // Slight elastic release bounce.
      this._pTone(v, t0 + press * 0.55, {
        wave: 'sine', freq: f0 * 1.4, freqEnd: f0 * 1.05, glide: 0.07,
        attack: 0.02, hold: 0.01, decay: 0.1, peak: peak * 0.25, pan: pan * 0.6,
      });
    }
    v.done();
  }

  // chew — 1–2 soft chew cycles, tailored softness per food.
  _cueChew(dishId, t, t0) {
    const v = this._voice('cueBus', t0);
    const style = t.chew || 'soft';
    const pan = rand(-0.15, 0.15);
    const cycles = Math.random() < 0.5 ? 1 : 2;
    let when = t0;
    for (let c = 0; c < cycles; c++) {
      const p = rand(0.11, 0.16);
      const cp = pan + rand(-0.12, 0.12);
      if (style === 'crisp') {
        // Softer, wetter crunch than `bite`.
        this._pNoise(v, when, {
          buf: 'pink',
          filters: [{ type: 'bandpass', freq: rand(700, 1100), q: 1.1 }, { type: 'lowpass', freq: 3200, q: 0.6 }],
          attack: 0.02, hold: 0.03, decay: rand(0.1, 0.16), peak: p, pan: cp,
        });
        const n = randInt(3, 5);
        for (let i = 0; i < n; i++) {
          this._pCrack(v, when + rand(0.02, 0.14), {
            peak: p * rand(0.25, 0.5), pan: cp + rand(-0.2, 0.2), freq: rand(2000, 4200), dur: rand(0.008, 0.02),
          });
        }
        this._pTone(v, when + 0.02, {
          wave: 'sine', freq: rand(130, 170), freqEnd: rand(80, 100), glide: 0.1,
          attack: 0.02, hold: 0.02, decay: 0.13, peak: p * 0.55, pan: cp,
        });
      } else if (style === 'sticky') {
        this._pTone(v, when, {
          wave: 'sine', freq: rand(85, 110), freqEnd: rand(60, 75), glide: 0.14,
          attack: 0.03, hold: 0.05, decay: rand(0.16, 0.22), peak: p * 0.7, pan: cp,
        });
        this._pNoise(v, when, {
          buf: 'pink',
          filters: [{ type: 'bandpass', freq: rand(520, 760), q: 1.6 }, { type: 'lowpass', freq: 1600, q: 0.6 }],
          attack: 0.04, hold: 0.09, decay: rand(0.16, 0.24), peak: p * 0.9, pan: cp,
        });
        // soft sticky smack tail
        this._pNoise(v, when + 0.16, {
          buf: 'white',
          filters: [{ type: 'bandpass', freq: rand(900, 1400), q: 2.2 }, { type: 'lowpass', freq: 3000, q: 0.6 }],
          attack: 0.01, hold: 0.015, decay: 0.07, peak: p * 0.35, pan: cp,
        });
      } else if (style === 'meaty') {
        this._pTone(v, when, {
          wave: 'sine', freq: rand(78, 98), freqEnd: rand(52, 64), glide: 0.14,
          attack: 0.035, hold: 0.05, decay: rand(0.16, 0.22), peak: p * 0.85, pan: cp,
        });
        this._pNoise(v, when, {
          buf: 'pink',
          filters: [{ type: 'bandpass', freq: rand(320, 520), q: 1.3 }, { type: 'lowpass', freq: 1400, q: 0.6 }],
          attack: 0.045, hold: 0.07, decay: rand(0.16, 0.24), peak: p, pan: cp,
        });
        this._pNoise(v, when + 0.1, {
          buf: 'white',
          filters: [{ type: 'bandpass', freq: rand(1100, 1700), q: 1.8 }, { type: 'lowpass', freq: 3200, q: 0.6 }],
          attack: 0.03, hold: 0.03, decay: 0.09, peak: p * 0.3, pan: cp,
        });
      } else if (style === 'jelly' || style === 'soup') {
        this._pTone(v, when, {
          wave: 'sine', freq: rand(150, 200), freqEnd: rand(100, 130), glide: 0.14,
          attack: 0.03, hold: 0.03, decay: rand(0.14, 0.2), peak: p * 0.6, pan: cp,
        });
        this._pNoise(v, when, {
          buf: 'pink',
          filters: [{ type: 'bandpass', freq: rand(650, 1000), q: 1.2 }, { type: 'lowpass', freq: 2600, q: 0.6 }],
          attack: 0.035, hold: 0.05, decay: rand(0.14, 0.2), peak: p * 0.85, pan: cp,
        });
        this._pBubble(v, when + 0.1, { freq: rand(220, 320), rise: 1.5, dur: 0.07, peak: p * 0.25, pan: cp });
      } else {
        // soft: pillowy, airy, warm
        this._pTone(v, when, {
          wave: 'sine', freq: rand(95, 125), freqEnd: rand(62, 78), glide: 0.12,
          attack: 0.035, hold: 0.04, decay: rand(0.14, 0.2), peak: p * 0.8, pan: cp,
        });
        this._pNoise(v, when, {
          buf: 'pink',
          filters: [{ type: 'lowpass', freq: rand(430, 620), q: 0.7 }, { type: 'highpass', freq: 110, q: 0.5 }],
          attack: 0.04, hold: 0.05, decay: rand(0.16, 0.22), peak: p * 0.95, pan: cp,
        });
        this._pNoise(v, when + 0.08, {
          buf: 'white',
          filters: [{ type: 'bandpass', freq: rand(1600, 2300), q: 1.0 }, { type: 'lowpass', freq: 4000, q: 0.6 }],
          attack: 0.05, hold: 0.03, decay: 0.12, peak: p * 0.28, pan: cp + rand(-0.15, 0.15),
        });
      }
      when += rand(0.38, 0.48);
    }
    v.done();
  }

  // bite — dish-contextual: crisp / soft / meaty / sticky / jelly / soup.
  _cueBite(dishId, t, t0) {
    switch (t.bite) {
      case 'crisp': return this._biteCrisp(t, t0, dishId);
      case 'soft': return this._biteSoft(t, t0, dishId);
      case 'meaty': return this._biteMeaty(t, t0, dishId);
      case 'sticky': return this._biteSticky(t, t0, dishId);
      case 'jelly': return this._biteJelly(t, t0, dishId);
      default: return this._biteSoup(t, t0, dishId);
    }
  }

  _biteCrisp(t, t0, dishId) {
    const v = this._voice('cueBus', t0);
    const strength = clamp(t.crackle != null ? t.crackle : 0.8, 0.5, 1.3);
    const pan = rand(-0.2, 0.2);
    const peak = rand(0.24, 0.32) * (0.7 + strength * 0.35);
    const hard = dishId === 'conghuarou' || dishId === 'youdunzi';
    // Cluster of micro-fractures, travelling forward in time.
    const cracks = randInt(3, 5);
    let crackAt = t0;
    for (let i = 0; i < cracks; i++) {
      this._pCrack(v, crackAt, {
        peak: peak * rand(0.45, 0.85), pan: pan + rand(-0.25, 0.25),
        freq: rand(1500, 4200) * (hard ? 1.08 : 0.92),
        dur: rand(0.012, 0.032), body: rand(0.2, 0.45),
      });
      crackAt += rand(0.014, 0.04);
    }
    // Crunch body.
    this._pNoise(v, t0 + 0.008, {
      buf: 'pink',
      filters: [{ type: 'bandpass', freq: rand(650, 1000), q: 0.9 }, { type: 'lowpass', freq: 3600, q: 0.6 }],
      attack: 0.012, hold: 0.035, decay: rand(0.11, 0.17), peak: peak * 0.75, pan,
    });
    // Low bite thump.
    this._pTone(v, t0 + 0.004, {
      wave: 'sine', freq: rand(112, 138), freqEnd: rand(68, 84), glide: 0.09,
      attack: 0.01, hold: 0.02, decay: 0.14, peak: peak * 0.6, pan: pan * 0.6,
    });
    // Airy crisp tail.
    this._pNoise(v, t0 + 0.04, {
      buf: 'white',
      filters: [{ type: 'highpass', freq: 2200, q: 0.7 }, { type: 'bandpass', freq: 4200, q: 0.9 }, { type: 'lowpass', freq: 8200, q: 0.6 }],
      attack: 0.02, hold: 0.02, decay: rand(0.14, 0.22), peak: peak * 0.28,
      pan: pan + rand(-0.2, 0.2),
    });
    // Crumbs falling.
    const tails = randInt(2, 4);
    for (let i = 0; i < tails; i++) {
      this._pCrack(v, t0 + rand(0.16, 0.42), {
        peak: peak * rand(0.1, 0.22), pan: rand(-0.45, 0.45),
        freq: rand(2000, 4800), dur: rand(0.006, 0.014),
      });
    }
    v.done();
  }

  _biteSoft(t, t0, dishId) {
    const v = this._voice('cueBus', t0);
    const pan = rand(-0.2, 0.2);
    const peak = rand(0.18, 0.24);
    const tone = t.squishTone || 'bun';
    const f0 = tone === 'meat' ? rand(82, 100) : tone === 'cake' ? rand(108, 128) : rand(92, 112);
    // Pillowy yield.
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [{ type: 'lowpass', freq: rand(480, 660), q: 0.7 }, { type: 'highpass', freq: 100, q: 0.5 }],
      attack: 0.03, hold: 0.07, decay: rand(0.2, 0.28), peak, pan,
    });
    this._pTone(v, t0, {
      wave: 'sine', freq: f0, freqEnd: f0 * 0.6, glide: 0.13,
      attack: 0.02, hold: 0.03, decay: rand(0.16, 0.22), peak: peak * 0.85, pan: pan * 0.7,
    });
    // Soft tear / air.
    this._pNoise(v, t0 + 0.05, {
      buf: 'white',
      filters: [
        { type: 'bandpass', freq: tone === 'cake' ? rand(1800, 2400) : rand(1300, 1800), q: 0.9 },
        { type: 'lowpass', freq: 4200, q: 0.6 },
      ],
      attack: 0.06, hold: 0.04, decay: rand(0.16, 0.24), peak: peak * 0.38,
      pan: pan + rand(-0.18, 0.18),
    });
    if (tone === 'cake') {
      // Airy porous bounce.
      this._pNoise(v, t0 + 0.1, {
        buf: 'white',
        filters: [{ type: 'highpass', freq: 2600, q: 0.6 }, { type: 'lowpass', freq: 6500, q: 0.6 }],
        attack: 0.05, hold: 0.02, decay: 0.13, peak: peak * 0.16, pan,
      });
    }
    v.done();
  }

  _biteMeaty(t, t0, dishId) {
    const v = this._voice('cueBus', t0);
    const pan = rand(-0.2, 0.2);
    const peak = rand(0.2, 0.26);
    // Fibrous tear, downward-sweeping formant.
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [
        { type: 'bandpass', freq: rand(330, 460), q: 1.2, freqTo: rand(240, 320), sweepTime: 0.22 },
        { type: 'lowpass', freq: 1600, q: 0.6 },
      ],
      attack: 0.055, hold: 0.07, decay: rand(0.18, 0.26), peak, pan,
    });
    this._pNoise(v, t0 + 0.04, {
      buf: 'white',
      filters: [
        { type: 'bandpass', freq: rand(850, 1250), q: 1.8, freqTo: rand(560, 760), sweepTime: 0.2 },
        { type: 'lowpass', freq: 3200, q: 0.6 },
      ],
      attack: 0.05, hold: 0.06, decay: rand(0.16, 0.22), peak: peak * 0.42,
      pan: pan + rand(-0.15, 0.15),
    });
    // Low meat thump.
    this._pTone(v, t0 + 0.02, {
      wave: 'sine', freq: rand(78, 96), freqEnd: rand(50, 62), glide: 0.14,
      attack: 0.03, hold: 0.04, decay: rand(0.18, 0.24), peak: peak * 0.75, pan: pan * 0.6,
    });
    // Tiny gelatinous wetness (braise glaze / 胶质).
    this._pNoise(v, t0 + 0.08, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: rand(1100, 1600), q: 2.4 }],
      attack: 0.025, hold: 0.03, decay: 0.09, peak: peak * 0.22, pan,
    });
    v.done();
  }

  _biteSticky(t, t0, dishId) {
    const v = this._voice('cueBus', t0);
    const pan = rand(-0.2, 0.2);
    const peak = rand(0.2, 0.26);
    // Snap onset.
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: rand(1100, 1600), q: 2.0 }, { type: 'lowpass', freq: 4500, q: 0.6 }],
      attack: 0.004, hold: 0.008, decay: 0.04, peak: peak * 0.7, pan,
    });
    this._pTone(v, t0, {
      wave: 'sine', freq: rand(150, 190), freqEnd: rand(95, 120), glide: 0.08,
      attack: 0.008, hold: 0.015, decay: 0.12, peak: peak * 0.6, pan,
    });
    // Sticky stretch / gooey tail.
    this._pNoise(v, t0 + 0.025, {
      buf: 'pink',
      filters: [
        { type: 'bandpass', freq: rand(480, 700), q: 1.8, freqTo: rand(280, 380), sweepTime: 0.24 },
        { type: 'lowpass', freq: 1600, q: 0.6 },
      ],
      attack: 0.035, hold: 0.07, decay: rand(0.18, 0.26), peak: peak * 0.9,
      pan: pan + rand(-0.12, 0.12),
    });
    // Very soft sticky lip smack.
    this._pNoise(v, t0 + 0.13, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: rand(1300, 1800), q: 2.6 }],
      attack: 0.012, hold: 0.015, decay: 0.06, peak: peak * 0.3, pan,
    });
    // Low body.
    this._pTone(v, t0 + 0.03, {
      wave: 'sine', freq: rand(88, 105), freqEnd: rand(62, 76), glide: 0.12,
      attack: 0.03, hold: 0.04, decay: 0.16, peak: peak * 0.55, pan: pan * 0.6,
    });
    v.done();
  }

  _biteJelly(t, t0, dishId) {
    const v = this._voice('cueBus', t0);
    const pan = rand(-0.2, 0.2);
    const peak = rand(0.16, 0.21);
    // Light wet break.
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: rand(1400, 2000), q: 1.6 }, { type: 'lowpass', freq: 5200, q: 0.6 }],
      attack: 0.004, hold: 0.01, decay: rand(0.05, 0.08), peak: peak * 0.75, pan,
    });
    this._pNoise(v, t0 + 0.01, {
      buf: 'pink',
      filters: [{ type: 'lowpass', freq: rand(600, 900), q: 0.8 }],
      attack: 0.012, hold: 0.025, decay: rand(0.1, 0.15), peak: peak * 0.7, pan: pan * 0.7,
    });
    this._pTone(v, t0 + 0.008, {
      wave: 'sine', freq: rand(230, 285), freqEnd: rand(170, 205), glide: 0.07,
      attack: 0.006, hold: 0.012, decay: 0.09, peak: peak * 0.55, pan,
    });
    // Jelly wobble tail + tiny wet plip.
    this._pWobbleTail(v, t0 + 0.05, {
      f0: rand(205, 250), rate: rand(8.4, 10.2), dur: rand(0.45, 0.6),
      peak: peak * 0.6, pan: pan + rand(-0.12, 0.12), vib: 0.1, over: 2.37,
    });
    this._pBubble(v, t0 + 0.12, { freq: rand(260, 360), rise: 1.6, dur: 0.07, peak: peak * 0.25, pan, body: 0.2 });
    v.done();
  }

  _biteSoup(t, t0, dishId) {
    const v = this._voice('cueBus', t0);
    const pan = rand(-0.2, 0.2);
    const peak = rand(0.17, 0.23);
    // Soft spoon-in-liquid.
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [
        { type: 'bandpass', freq: rand(420, 620), q: 1.2, freqTo: rand(700, 950), sweepTime: 0.2 },
        { type: 'lowpass', freq: 2000, q: 0.6 },
      ],
      attack: 0.05, hold: 0.06, decay: rand(0.16, 0.22), peak, pan,
    });
    this._pNoise(v, t0 + 0.03, {
      buf: 'white',
      filters: [
        { type: 'bandpass', freq: rand(1400, 1900), q: 1.4, freqTo: rand(900, 1200), sweepTime: 0.22 },
        { type: 'lowpass', freq: 3600, q: 0.6 },
      ],
      attack: 0.045, hold: 0.05, decay: rand(0.14, 0.2), peak: peak * 0.45,
      pan: pan + rand(-0.15, 0.15),
    });
    this._pTone(v, t0 + 0.02, {
      wave: 'sine', freq: rand(150, 190), freqEnd: rand(100, 125), glide: 0.1,
      attack: 0.02, hold: 0.03, decay: rand(0.12, 0.16), peak: peak * 0.45, pan,
    });
    this._pBubble(v, t0 + 0.19, { freq: rand(240, 340), rise: 1.6, dur: 0.07, peak: peak * 0.22, pan });
    v.done();
  }

  // bubble — 1–3 soft simmer bubbles, styled per dish (thick, braise, delicate).
  _cueBubble(dishId, t, t0) {
    const v = this._voice('cueBus', t0);
    const style = dishId === 'hu' ? 'thick'
      : dishId === 'huntun' ? 'delicate'
        : dishId === 'yatou' || dishId === 'rouyuan' ? 'braise'
          : 'mid';
    const pan = rand(-0.32, 0.32);
    const count = randInt(1, 3);
    let when = t0;
    for (let i = 0; i < count; i++) {
      let freq;
      let rise;
      let dur;
      let peak;
      let body;
      if (style === 'delicate') {
        freq = rand(300, 480); rise = rand(1.5, 1.9); dur = rand(0.05, 0.085); peak = rand(0.06, 0.1); body = 0.2;
      } else if (style === 'thick') {
        freq = rand(110, 170); rise = rand(1.5, 1.95); dur = rand(0.09, 0.14); peak = rand(0.11, 0.16); body = 0.5;
      } else if (style === 'braise') {
        freq = rand(135, 200); rise = rand(1.55, 1.9); dur = rand(0.08, 0.13); peak = rand(0.1, 0.15); body = 0.45;
      } else {
        freq = rand(150, 260); rise = rand(1.6, 2.0); dur = rand(0.07, 0.11); peak = rand(0.09, 0.13); body = 0.4;
      }
      this._pBubble(v, when, { freq, rise, dur, peak, pan: pan + rand(-0.25, 0.25), body });
      when += rand(0.07, 0.2);
    }
    v.done();
  }

  // chime — tiny glass/crystal/ceramic chime, dish-colored, very soft.
  _cueChime(dishId, t, t0) {
    const v = this._voice('cueBus', t0);
    const kind = t.chime || 'ceramic';
    const base = kind === 'glass' ? rand(1650, 2150) : kind === 'porcelain' ? rand(1350, 1750) : rand(760, 1120);
    const peak = rand(0.075, 0.11) * (kind === 'glass' ? 0.95 : 1);
    const pan = rand(-0.35, 0.35);
    this._pChime(v, t0, {
      base, kind, peak, pan,
      decay: kind === 'glass' ? rand(0.8, 1.25) : kind === 'porcelain' ? rand(0.5, 0.8) : rand(0.35, 0.55),
    });
    v.done();
  }

  // swell — gentle warm air/ambient swell for text reveals.
  _swell(v, t0, spec = {}) {
    const d = Math.max(1.2, spec.dur != null ? spec.dur : 2.2);
    const peak = spec.peak != null ? spec.peak : 0.2;
    const cool = !!spec.cool;
    const lowMul = spec.lowMul != null ? spec.lowMul : 1;
    const pan = rand(-0.18, 0.18);
    // Opening warm air.
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [
        { type: 'highpass', freq: 140, q: 0.5 },
        { type: 'lowpass', freq: 360, q: 0.7, freqTo: 1500 + (cool ? 500 : 0), sweepTime: d * 0.48 },
        { type: 'lowpass', freq: 5200, q: 0.6 },
      ],
      attack: d * 0.46, hold: 0.06, decay: d * 0.54, peak: peak * 0.85, pan,
    });
    // Airy shimmer.
    this._pNoise(v, t0 + 0.04, {
      buf: 'white',
      filters: [
        { type: 'highpass', freq: 1300, q: 0.6 },
        { type: 'bandpass', freq: cool ? 3400 : 2500, q: 0.75 },
        { type: 'lowpass', freq: 7200, q: 0.6 },
      ],
      attack: d * 0.38, hold: 0.05, decay: d * 0.56, peak: peak * (cool ? 0.42 : 0.3), pan: -pan,
    });
    if (cool) {
      this._pTone(v, t0 + 0.05, { wave: 'sine', freq: 1640, attack: d * 0.4, hold: 0.05, decay: d * 0.55, peak: peak * 0.14, pan: pan * 0.6 });
      this._pTone(v, t0 + 0.05, { wave: 'sine', freq: 2460, attack: d * 0.45, hold: 0.04, decay: d * 0.5, peak: peak * 0.08, pan: -pan * 0.6 });
    }
    // Low warm room swell (no melody).
    this._pTone(v, t0, { wave: 'sine', freq: 96, attack: d * 0.42, hold: 0.06, decay: d * 0.54, peak: peak * 0.34 * lowMul, pan: pan * 0.4 });
    this._pTone(v, t0, { wave: 'sine', freq: 145, attack: d * 0.46, hold: 0.05, decay: d * 0.52, peak: peak * 0.16 * lowMul, pan: -pan * 0.4 });
  }

  _cueSwell(dishId, t, t0) {
    const v = this._voice('cueBus', t0);
    const cool = t.swell === 'cool';
    this._swell(v, t0, {
      dur: rand(2.0, 2.5), peak: rand(0.17, 0.23),
      cool, lowMul: cool ? 0.5 : 1,
    });
    v.done();
  }

  /* ----------------------------------------------------------------------- */
  /* Global cues                                                             */
  /* ----------------------------------------------------------------------- */

  _globalChime(t0) {
    const v = this._voice('cueBus', t0);
    const pan = rand(-0.22, 0.22);
    const base = rand(480, 580);
    const peak = rand(0.12, 0.16);
    this._pChime(v, t0, { base, kind: 'bowl', peak, pan, decay: rand(1.7, 2.2) });
    this._pTone(v, t0, {
      wave: 'sine', freq: base * 0.5, attack: 0.02, hold: 0.05, decay: rand(1.2, 1.6),
      peak: peak * 0.2, pan: pan * 0.5,
    });
    v.done();
  }

  _globalSwell(t0) {
    const v = this._voice('cueBus', t0);
    this._swell(v, t0, { dur: rand(2.1, 2.6), peak: rand(0.19, 0.24), cool: false, lowMul: 1 });
    v.done();
  }

  _globalPaper(t0) {
    const v = this._voice('cueBus', t0);
    const pan = rand(-0.3, 0.3);
    const dur = rand(0.26, 0.38);
    const peak = rand(0.085, 0.12);
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [
        { type: 'highpass', freq: 800, q: 0.6 },
        { type: 'bandpass', freq: rand(1500, 2300), q: 0.9, freqTo: rand(2400, 3400), sweepTime: dur * 0.7 },
        { type: 'lowpass', freq: 6800, q: 0.6 },
      ],
      attack: 0.05, hold: 0.05, decay: dur * 0.7, peak, pan, panTo: pan + rand(-0.25, 0.25),
    });
    // Grain flutter.
    const grains = randInt(3, 5);
    for (let i = 0; i < grains; i++) {
      this._pNoise(v, t0 + rand(0.02, dur * 0.7), {
        buf: 'white',
        filters: [{ type: 'bandpass', freq: rand(2600, 4600), q: 1.8 }, { type: 'lowpass', freq: 8000, q: 0.6 }],
        attack: 0.008, hold: 0.006, decay: rand(0.02, 0.05), peak: rand(0.028, 0.05),
        pan: pan + rand(-0.35, 0.35),
      });
    }
    // Paper weight.
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [{ type: 'lowpass', freq: 700, q: 0.6 }],
      attack: 0.04, hold: 0.04, decay: dur * 0.7, peak: 0.055, pan: pan * 0.6,
    });
    v.done();
  }

  _globalWhoosh(t0) {
    const v = this._voice('cueBus', t0);
    const dur = rand(0.62, 0.82);
    const pan = Math.random() < 0.5 ? -0.35 : 0.35;
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [
        { type: 'highpass', freq: 180, q: 0.5 },
        { type: 'lowpass', freq: 480, q: 0.7, freqTo: 1500, sweepTime: dur * 0.52 },
        { type: 'lowpass', freq: 3000, q: 0.6 },
      ],
      attack: dur * 0.46, hold: 0.04, decay: dur * 0.5, peak: rand(0.13, 0.17),
      pan, panTo: -pan,
    });
    this._pNoise(v, t0 + dur * 0.1, {
      buf: 'white',
      filters: [
        { type: 'highpass', freq: 900, q: 0.6 },
        { type: 'bandpass', freq: 2300, q: 0.8, freqTo: 1300, sweepTime: dur * 0.5 },
        { type: 'lowpass', freq: 5200, q: 0.6 },
      ],
      attack: dur * 0.4, hold: 0.03, decay: dur * 0.5, peak: rand(0.04, 0.065),
      pan: -pan, panTo: pan,
    });
    v.done();
  }

  /* ----------------------------------------------------------------------- */
  /* UI sounds                                                               */
  /* ----------------------------------------------------------------------- */

  // hover — almost inaudible soft brush tick.
  _uiHover(t0) {
    const v = this._voice('uiBus', t0);
    const pan = rand(-0.35, 0.35);
    const peak = rand(0.02, 0.032);
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: rand(1900, 3000), q: 1.4 }, { type: 'lowpass', freq: 5200, q: 0.6 }],
      attack: 0.006, hold: 0.004, decay: 0.028, peak, pan,
    });
    this._pTone(v, t0, { wave: 'sine', freq: rand(760, 980), attack: 0.004, hold: 0.002, decay: 0.03, peak: peak * 0.5, pan });
    v.done();
  }

  // select — quiet warm paper tap + tiny chime.
  _uiSelect(t0) {
    const v = this._voice('uiBus', t0);
    const pan = rand(-0.18, 0.18);
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [{ type: 'lowpass', freq: rand(700, 1000), q: 0.7 }, { type: 'highpass', freq: 140, q: 0.5 }],
      attack: 0.006, hold: 0.012, decay: 0.075, peak: rand(0.075, 0.1), pan,
    });
    this._pTone(v, t0, {
      wave: 'sine', freq: rand(98, 120), freqEnd: rand(70, 82), glide: 0.06,
      attack: 0.006, hold: 0.01, decay: 0.08, peak: 0.06, pan: pan * 0.5,
    });
    this._pChime(v, t0 + 0.012, {
      base: rand(1380, 1620), kind: 'ceramic', peak: rand(0.05, 0.07),
      pan: pan + rand(-0.15, 0.15), decay: rand(0.28, 0.42), ratios: [1, 1.58, 2.36],
    });
    v.done();
  }

  // back — soft paper brush, descending.
  _uiBack(t0) {
    const v = this._voice('uiBus', t0);
    const pan = rand(-0.3, 0.3);
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [
        { type: 'highpass', freq: 600, q: 0.6 },
        { type: 'bandpass', freq: rand(1700, 2400), q: 1.0, freqTo: rand(900, 1200), sweepTime: 0.16 },
        { type: 'lowpass', freq: 5600, q: 0.6 },
      ],
      attack: 0.022, hold: 0.03, decay: 0.14, peak: rand(0.06, 0.085),
      pan, panTo: pan + rand(-0.2, 0.2),
    });
    this._pNoise(v, t0, {
      buf: 'pink',
      filters: [{ type: 'lowpass', freq: 800, q: 0.6 }],
      attack: 0.02, hold: 0.02, decay: 0.1, peak: 0.035, pan: pan * 0.6,
    });
    v.done();
  }

  // toggle — light tick.
  _uiToggle(t0) {
    const v = this._voice('uiBus', t0);
    const pan = rand(-0.2, 0.2);
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: rand(1300, 1800), q: 2.0 }, { type: 'lowpass', freq: 5000, q: 0.6 }],
      attack: 0.003, hold: 0.003, decay: 0.022, peak: rand(0.045, 0.06), pan,
    });
    this._pTone(v, t0, {
      wave: 'sine', freq: rand(560, 720), freqEnd: rand(420, 520), glide: 0.03,
      attack: 0.004, hold: 0.004, decay: 0.045, peak: 0.035, pan,
    });
    v.done();
  }

  // tick — ultra-soft.
  _uiTick(t0) {
    const v = this._voice('uiBus', t0);
    this._pNoise(v, t0, {
      buf: 'white',
      filters: [{ type: 'bandpass', freq: rand(2100, 2800), q: 2.2 }, { type: 'lowpass', freq: 6000, q: 0.6 }],
      attack: 0.002, hold: 0.002, decay: 0.015, peak: rand(0.018, 0.028),
      pan: rand(-0.2, 0.2),
    });
    v.done();
  }
}

export default AudioEngine;
