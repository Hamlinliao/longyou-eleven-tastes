# 龙游十一味 · Build Contract (v1)

An immersive, quiet, hand-painted web experience for 11 Longyou dishes.
Stack: Vite + vanilla JS + GSAP + Web Audio. No external runtime network calls.
Final title: **龙游十一味** (user confirmed 11 dishes; 卤猪蹄 removed, 肉圆 added).
Root: repository root (`longyou-eleven-tastes/`).

## Art direction (non-negotiable)

- Palette: warm oatmeal paper `#F2E8D8` (sampled from 烤饼母图, actual target `rgb(242,232,216)`), ink `#17130f`, muted warm accents only. No blue tech, no neon, no glass cards, no heavy borders, no glossy commercial UI.
- Use ONLY the 11 provided hand-painted food images. Never regenerate/replace food art. No filters that change the watercolor texture or food color identity.
- Seamless paper: foods blend into one continuous fine watercolor-paper field. No visible rectangles, cards, image edges, or color seams. The page background never flashes white/black between views.
- Typography: Chinese dish names in ink-black Chinese cursive/草书; English names in small classical serif (Cormorant Garamond). Every dish label uses identical font, size, line-height, baseline, centered alignment. Names are live HTML text layers, never baked into images.
- Single-dish stage: 3:2 landscape, subject centered, ~50% visual area, generous quiet space.
- Mood: minimalist, warm, quiet, refined, subtly alive.

## Dish data (final ring order is set in `src/data/dishes.js`; adjusted once for label spacing: kaobing, rouyuan, yatou, fagao, conghuarou, hu, duachang, huntun, mantou, youdunzi, shuijinggao)

| # | id | 中文 | English | finale mode | source crop hint (normalized x0,y0,x1,y1) |
|---|----|------|---------|-------------|------------------------------------------|
| 0 | kaobing | 烤饼 | Longyou Baked Flatbread | bite | 0.11, 0.04, 0.89, 0.845 |
| 1 | shuijinggao | 水晶糕 | Crystal Jelly | scoop | 0.12, 0.10, 0.87, 0.76 |
| 2 | yatou | 鸭头 | Braised Duck Heads | bite | 0.10, 0.02, 0.91, 0.80 |
| 3 | fagao | 发糕 | Longyou Steamed Rice Cake | bite | 0.13, 0.10, 0.88, 0.83 |
| 4 | conghuarou | 葱花肉 | Crispy Scallion Pork Fritters | bite | 0.16, 0.07, 0.86, 0.81 |
| 5 | hu | 糊 | Savory Rice-Paste Soup | scoop | 0.005, 0.005, 0.88, 0.80 |
| 6 | duachang | dua肠 | Sticky Rice Sausage | bite | 0.10, 0.13, 0.91, 0.84 |
| 7 | huntun | 清朝馄饨 | Qing Dynasty Wontons | scoop | 0.13, 0.03, 0.90, 0.81 |
| 8 | mantou | 葱花馒头 | Scallion-Stuffed Steamed Buns | bite | 0.07, 0.04, 0.94, 0.858 |
| 9 | youdunzi | 油墩子 | Fried Radish Fritters | bite | 0.14, 0.10, 0.86, 0.82 |
| 10 | rouyuan | 肉圆 | Steamed Pork Meatballs | bite | 0.12, 0.04, 0.86, 0.82 |

Raw files are copied to `tools/raw-<id>.png` (note: `raw-yatou.png`, `raw-shuijinggao.png`, `raw-huntun.png`, `raw-kaobing.png`, `raw-mantou.png`, `raw-hu.png`, `raw-conghuarou.png`, `raw-youdunzi.png`, `raw-fagao.png`, `raw-duachang.png`, `raw-rouyuan.png`).
All sources are 3:2. Most have baked text at the bottom (or tiny tagline); `duachang` raw is already textless. **No baked text may remain in any output sprite.**

## Center copy

- Home center: `人生一味，龙游很美味` / `A Taste of Longyou`
- Finale: `A Taste of Love` / `LONGYOU · ZHEJIANG`
- Brand: `龙游十一味` (seal: 龙游)
- Entry prompt: `轻触纸面` / `听一场江南冬雨` (quiet; page initially blank oatmeal paper)

## Files & ownership (disjoint write scopes)

- **Lead**: `index.html`, `src/main.js`, `src/styles/**`, `src/data/**`, `src/audio/index.js` integration, `package.json`, `vite.config.js`, `README.md`, final QA. Owns home ring, view transitions, controls, typography, finale integration.
- **Artisan** (`asset-artisan`): `tools/**` (excluding raw copies), `public/assets/food/**`, `public/assets/textures/**`, `src/data/art.json`. Must not touch `src/main.js` or styles.
- **Sound** (`sound-designer`): `src/audio/audio-engine.js` only.
- **Scenes** (`scene-director`): `src/scenes/fx-engine.js`, `src/scenes/detail-scenes.js` only.
- **Finale** (`finale-director`): `src/scenes/finale.js` only (may add `src/styles/finale.css`? NO — keep all finale styles injected by JS inside finale.js or scoped in `src/styles/finale.css`; if CSS file, own only `src/styles/finale.css`). Simpler: inject a `<style>` tag from finale.js so it is self-contained.
- Shared files changed by Lead only. Teammates: read this contract first; never edit another owner's files. Test your module locally (import / run node syntax check / build if available).

## APIs

### 1. `src/data/dishes.js` (Lead provides; read-only for teammates)

Exports:
```js
export const PAPER = '#F2E8D8';
export const RING_ORDER = ['kaobing','rouyuan','yatou','fagao','conghuarou','hu','duachang','huntun','mantou','youdunzi','shuijinggao'];
export const DISHES = [{ id, index, cn, en, image, kind, finale, accent, ink, notes, anchors }...];
export const DISH_BY_ID = { ... };
```
`anchors` are normalized (0..1) coordinates **relative to the food image element's rendered box**; scenes/finale may read them:
- `steam`: array of `{x,y}` points near top/surface emitting steam
- `hero`: `{x,y}` main focus (e.g. cut face / spoon tip)
- `drip`: optional `{x,y}` for sauce/soup drop source
- `crumb`: optional `{x,y}` for crumbs/spill source
- `bite`: optional `{x,y}` preferred bite/scoop point (else finale picks random visible edge)
Scene/finale agents may tune visually in their own config; Lead will refine anchors later if needed.

### 2. `src/audio/audio-engine.js` (Sound owns)

```js
export class AudioEngine {
  constructor();
  async unlock();                  // first user gesture; create/resume AudioContext
  get unlocked();                  // boolean
  setMuted(bool); setVolume(0..1); get muted(); get volume();
  startAmbient();                  // very soft winter rain + distant birds + distant kitchen; below dish level
  enterHome();                     // ambient bed only (no dish loop)
  enterDetail(dishId);             // ambient + dish-specific ASMR bed (crossfade from previous)
  leaveDetail();                   // fade dish bed out
  enterFinale();                   // ambient + low warm bed for finale
  leaveFinale();                   // fade back
  cue(dishId, event);              // one-shot synchronized cue. event ∈ steam|sizzle|crackle|crumb|drip|plop|slurp|spoon|wobble|squish|chew|bite|bubble|chime|swell
  cueGlobal(event);                // chime|swell|paper|whoosh
  ui(kind);                        // hover|select|back|toggle|tick
  dispose();
}
```
- Audio starts ONLY after explicit first interaction (`unlock()`), never autoplay. Global mute + volume; ambient stays clearly below dish ASMR. No loud music, no cartoon SFX.
- All sounds synthesized (Web Audio); no external audio files. Rain/birds/kitchen loop gently with organic randomness. Each dish has a genuinely distinct ASMR texture and cue mapping. `bite` is crisp/crunchy for crispy foods and soft for buns/cakes.
- Must be resilient: no errors if cue called before unlock; mute/volume immediate; stop loops cleanly. No leaks when switching dishes.

### 3. `src/scenes/fx-engine.js` (Scenes owns)

```js
export class FXEngine {
  constructor(canvas);   // full-viewport fixed canvas, pointer-events none, transparent
  resize(); destroy(); clear();
  steam(x, y, opts);    // rising curling warm steam
  ripple(x, y, opts);   // elliptical ripple on liquid surface
  droplet(x, y, opts);  // falling drop/bead (with optional target)
  crumbs(x, y, opts);   // crumb/filling speck physics
  sparkle(x, y, opts);  // glints / ice shimmer
  bubble(x, y, opts);   // simmer bubbles / oil bubbles
  aroma(x, y, opts);    // soft fragrant motes / spice dust
  oil(x, y, opts);      // glossy oil sheen/drops
  burst(x, y, opts);    // tiny dust/ink puff
}
```
Coordinates are **CSS pixels relative to the canvas / viewport** (canvas is fixed full-viewport). Use devicePixelRatio scaling; clamp particle counts; rAF loop only when active; passive, pointer-events none. Colors/opacity should be warm, soft, watercolor-like — never neon. Scenes/finale use this engine.

### 4. `src/scenes/detail-scenes.js` (Scenes owns)

```js
export function createDetailScene(dish, ctx);
// ctx: { stage, overlay, foodEl, fx, audio }
//   stage   : HTMLElement, 3:2 fixed-camera stage (position:relative)
//   overlay : HTMLElement inside stage for local DOM overlays (position:absolute inset:0; pointer-events:none)
//   foodEl  : HTMLImageElement (already mounted, centered subject, sprite)
//   fx      : FXEngine instance (fixed full-viewport canvas)
//   audio   : AudioEngine instance
// returns { play(), stop() }
```
Requirements:
- Fixed camera: the stage/viewport never moves; background constant. No global float/zoom template. Use food-specific local physics.
- Per-dish unique dynamic scene (see brief below) with visual events and `audio.cue(dish.id, event)` called at exact event times. Scenes run in a loop; entrance intro ~0.5–0.9s, then looping.
- Use GSAP from `gsap` and/or rAF; DOM overlays must be cleaned up on `stop()`. Handle resize by computing coordinates from live rects.
- Must not navigate/advance views; Lead handles controls/state. Do not alter dish names or stage background.
- Do not apply one shared animation to all foods. Avoid whole-image bobbing/scaling unless physically apt (jelly wobble); prefer steam, drops, ripples, crumbs, glints, squeezes, masked local movement.
- Unique scene intent per dish:
  - 烤饼 kaobing: oven warmth, sesame/chili oil drip slowly swelling and falling, crumbs tumbling, steam curls, golden glint; cues sizzle/drip/crumb/steam.
  - 水晶糕 shuijinggao: translucent jelly wobble/squish (elastic, weighty), mint leaf subtle sway, cool glints/sparkles, tiny ice mist; cues chime/wobble/plop.
  - 鸭头 yatou: dark glossy braise, slow glaze sheen sweep, rising steam, tiny pepper/star-anise aroma motes, simmer bubbles; cues steam/bubble/glaze? (use steam/bubble/bite only; no unsupported events).
  - 发糕 fagao: airy sponge slow rise/settle, steam, tiny crumbs, soft porous bounce; cues steam/squish/crumb.
  - 葱花肉 conghuarou: crisp crust shimmer, crumbs falling and bouncing, tiny scallion flecks, sizzle particles, steam; cues crackle/crumb/sizzle/steam.
  - 糊 hu: thick soup surface ripples, spoon-tip amber droplets falling and plopping into bowl, strong slow steam curls, scallion/grease glints; cues drip/plop/bubble/steam.
  - dua肠 duachang: glossy sticky sausage, oil glints, viscous sheen, slow steam, sticky press/bounce of cut face? (small local mask movement or highlight); cues sizzle/wobble/steam.
  - 清朝馄饨 huntun: delicate broth shimmer, concentric ripples, wonton bob (local masked layer if feasible or ripple under), gentle steam, spoon rest clink, scallion drift; cues spoon/bubble/steam/chime.
  - 葱花馒头 mantou: pillowy steam, one bun soft press/squish, scallion bits settle, flour dust motes; cues steam/squish/crumb.
  - 油墩子 youdunzi: hot oil sizzle, shimmering golden crust, tiny oil droplets, radish/chili fleck, steam; cues sizzle/crackle/steam/drip.
  - 肉圆 rouyuan: bamboo steamer steam rolling, glossy meatball sheen, gentle steam puffs, tiny crumb/meat fleck; cues steam/bubble/squish.
- Keep visual FX light/subtle enough that food remains clearly readable and centered; subject stays ~50% visual stage.
- Return `{play, stop}`; `play()` must be idempotent; `stop()` clears everything. Scenes should guard against ctx elements detached.

### 5. `src/scenes/finale.js` (Finale owns)

```js
export function createFinale({ layer, dishes, fx, audio, getRingPosition, onExit, onReplay });
// layer: full-viewport overlay HTMLElement above the app background, below nothing (self-contained)
// dishes: DISHES in ring order; getRingPosition(index) -> {x, y} viewport CSS px of ring centers for current viewport
// fx: FXEngine; audio: AudioEngine
// returns { start(), stop(), replay() }
```
- Self-contained layer using the 11 sprites (no replacement/morph/merge). Inject its own scoped styles via a `<style>` tag or inline styles.
- Sequence (~22s): 
  1. Start from paper; foods appear one by one at random positions across the viewport, dropping/bouncing in with natural weight and slight rotation (not cheap cartoon); soft ground shadows; 1.8–2.8s.
  2. Randomly choose 4–5 foods (at least one crisp, one soft/filled, one soup/jelly) and perform a bite or scoop event at random times. **Real visible change**: a bite gap cut from the sprite (SVG mask/clip/Canvas) with inner filling texture visible; crumbs/filling specks fall; crisp foods crack/crumb; soft foods show soft bite + gentle squish; soup/jelly foods get a spoon scoop, ripples, droplets, steam and slurp; then swallow/chew cues. `audio.cue(id, 'bite'|'crackle'|'chew'|'spoon'|'slurp'|'wobble')` synchronized (±60ms).
  3. All foods gently arc/drift back to the 11-gon ring positions (`getRingPosition`), settling ~3s.
  4. Center copy fades up: `A Taste of Love` (large classical italic/serif) and `LONGYOU · ZHEJIANG` (small tracked caps), with tiny cinnabar seal. Foods float gently. 
  5. End actions: subtle line buttons `再看一遍` (replay) and `回到食图` (return home). Call `onExit()` / `onReplay()` accordingly. Also a discreet `跳过` at top-right to skip straight to ending copy/ring; Esc handled by Lead (calls stop + onExit).
- `start()` mounts and runs timeline; `replay()` resets and runs; `stop()` cleans everything (timers, GSAP, DOM, FX) and returns layer empty. Must handle viewport resize gracefully (compute on start; no mid-flight resize requirement).
- Audio: call `audio.enterFinale()` at start; `audio.enterHome()` on exit/stop; use `audio.cue` for events; `audio.cueGlobal('swell')` when copy appears. Do not call `unlock()` (Lead already did).
- Keep the same warm paper mood; no flash, no black, no glass cards; minimal controls; all copy exact.

## Fonts (Lead handles)
- Cursive: `Zhi Mang Xing` (tested for legibility), fallback `Liu Jian Mao Cao`/`Kaiti SC`.
- Classical serif: `Cormorant Garamond`; body serif: `Noto Serif SC` or Songti fallback.
- `dua肠`: render `dua` in a subtle brush/italic Latin style matching Chinese cursive, `肠` in the cursive font; keep as one live label.

## QA bar
- Desktop 1440×900 primary; mobile 390×844 usable; no horizontal scroll; labels never clip; controls accessible with keyboard.
- Audio only starts on first click/tap; ambient never dominates; mute & volume work; dish switching crossfades cleanly.
- No visible image boundaries; baked text fully gone; no duplicated names.
- Final scene includes all 11 dishes and returns them to the ring; text exact.
- Build must succeed (`npm run build`), preview served and screenshots verified.

## Quick start
Once Lead writes package.json: `npm install`, `npm run dev -- --host 127.0.0.1 --port 4173` or `npm run preview`.
