# 龙游十一味 · Audio Engine

`src/audio/audio-engine.js` — dependency-free Web Audio sound engine. **v2 update (2026-12-15):**
adds a local original Chinese-food-documentary BGM file, three independent mix tracks
(BGM / Ambience / Food SFX), view-adaptive BGM levels (opening & finale boosted, single-dish view
ducked), and seven new signature textures (`sniff`, `slosh`, `squeeze`, `stirfry`, `pillow`, `snap`,
`land`). Everything except the local BGM file is synthesized at runtime. No network calls.

Sound direction: quiet, warm, intimate, documentary-style food ASMR — light Jiangnan winter rain with
occasional distant birds and a faraway kitchen, plus an original score built on warm strings, bamboo
flute/xiao, erhu, guzheng/pipa plucks, soft piano and sparse hand percussion. Each dish has its own
continuous ASMR bed and identity textures; visual events fire short, physically apt one-shots.

> Full sound-design mapping and mix calibration: `docs/audio-design.md`; BGM composition details:
> `docs/audio-notes.md`.

```js
import { AudioEngine } from './audio/audio-engine.js'; // default export also provided
const audio = new AudioEngine();
```

---

## 1. API (CONTRACT.md §2)

| Member | Behaviour |
|---|---|
| `new AudioEngine(options?)` | No audio resources are created. Optional `{ volume }` (0..1, default 0.72). Safe to construct in Node/SSR. |
| `await unlock()` | Call from the first user gesture. Lazily creates the `AudioContext`, resumes it synchronously inside the gesture, builds the graph + noise buffers, attaches listeners, and applies any state requested before unlock. Idempotent; resolves `true` when running. If it fails (no gesture), the engine stays locked and can be retried. |
| `get unlocked()` | `true` only while the context exists and is `running`. |
| `setMuted(bool)` / `get muted()` | Smooth master mute (`setTargetAtTime`, τ = 30 ms). Remembered pre-unlock. |
| `setVolume(0..1)` / `get volume()` | Clamped, smoothed master volume. Remembered pre-unlock. |
| `startAmbient()` | Start/ensure the ambient bed and local BGM (idempotent). |
| `enterHome()` | Home mix: ambient + BGM at base (100% of track volume); fades out dish/finale beds, view → home. |
| `enterDetail(dishId)` | Ambient + that dish's bed; **BGM ducks to 50%** (0.9 s). Crossfades from the previous dish (0.65 s out / 0.8 s in). Re-entering the same dish is a no-op; unknown ids fall back to ambient only. |
| `leaveDetail()` | Fades the dish bed out (0.65 s); BGM returns to base; ambient continues. |
| `enterFinale()` | Ambient + low warm finale bed; **BGM rises to 150%** (1.2 s); fades dish bed out. Idempotent. |
| `leaveFinale()` | Fades the finale bed out (0.8 s); BGM returns to base; ambient continues; view → home. |
| `openingSwell()` | Opening flourish: lift BGM to 150% for ~5.2 s, then glide to home base; cancelled automatically if the user enters a dish/finale first. |
| `setTrackVolume('bgm'\|'ambience'\|'sfx', 0..1)` | Independent track fader. Defaults: BGM 0.20, Ambience 0.10, SFX 0.72. Smoothly applied; remembered pre-unlock. |
| `getTrackVolume(track)` / `getTrackVolumes()` | Current track fader values. |
| `cue(dishId, event)` | Dish-sensitive one-shot. Events: `steam sizzle crackle crumb drip plop slurp spoon wobble squish chew bite bubble chime swell` + **v2:** `sniff slosh squeeze stirfry pillow snap land`. |
| `cueGlobal(event)` | `chime` (soft bowl), `swell` (~2.2 s warm ambient swell), `paper` (soft paper brush/rustle), `whoosh` (very soft airy transition). |
| `ui(kind)` | `hover` (almost inaudible brush tick), `select` (warm paper tap + tiny chime), `back` (soft paper brush), `toggle` (light tick), `tick` (ultra-soft). |
| `dispose()` | Stops every source, disconnects all nodes (including beds mid-crossfade), clears timers/ticker/listeners and closes the context. Idempotent; later calls are no-ops. |

### State & resilience rules

- **Nothing starts before `unlock()`.** Pre-unlock `enterHome / enterDetail / enterFinale / leaveFinale /
  startAmbient / setMuted / setVolume` are remembered and applied on unlock (or on resume).
- **Pre-unlock `cue`, `cueGlobal`, `ui` are dropped silently** (not queued); they are also dropped while
  muted or when the context is suspended.
- Calls never throw: cue voice creation is wrapped and warnings are de-duplicated (`[AudioEngine] …`).
- Unknown dish ids use neutral traits; unknown events/kinds are ignored.
- Throttles: same dish+event ≥ 40 ms apart, same global ≥ 50 ms, UI 40–70 ms. Global voice cap: 64.
- **Ambient is always on after unlock** (even if no view was requested), and remains through dish/finale
  changes. Only `dispose()` stops it.
- `dispose()` closes the context; create a new `AudioEngine` if audio is needed again.

---

## 2. Graph & gain structure

```
                    ┌─ ambientBus 0.28 ── send 0.24 ─┐
                    ├─ dishBus    0.55 ── send 0.10 ─┤
  voices/layers ───▶├─ finaleBus  0.36 ── send 0.24 ─┤   ┌──────────────┐   ┌───────────┐   ┌──────────┐
                    ├─ cueBus     0.90 ── send 0.17 ─┼──▶│ master (0.72)│──▶│ limiter   │──▶│ soft-clip│──▶ destination
                    └─ uiBus      0.38 ── send 0.06 ─┘   └──────────────┘   └───────────┘   └──────────┘
                                                                  ▲
        reverbSend → convolver (1.9 s stereo energy-normalized IR, normalize=false) → reverbOut 0.55 ─┘
```

- **Master**: default `0.72`; mute/volume automate `master.gain` (τ = 30 ms).
- **Limiter**: `DynamicsCompressorNode` — threshold −10 dBFS, knee 12 dB, ratio 12:1, attack 3 ms,
  release 220 ms. Its automatic makeup gain (per spec, ≈ +2.2 dB for these settings) is baked into
  the measured levels below.
- **Safety**: `WaveShaperNode` soft clip — linear below 0.72, tanh-limited above (0.93 at full scale,
  2× oversampling). No clipping is possible downstream.
- **Reverb**: 1.9 s decaying low-passed stereo noise IR, energy-normalized (Σh² = 1 per channel) and
  used with `convolver.normalize = false`, so wet/dry ratio ≈ `send × 0.55`:
  ambient/finale ≈ 13 %, cue ≈ 9 %, dish ≈ 5.5 %, UI ≈ 3 % — an intimate, short room.
- **Stereo**: ambient rain layers and bed layers are panned and partly decorrelated (independent
  loop offsets); cues/events receive random panning and some pan sweeps. `StereoPannerNode` fallback
  is mono.

### v2: BGM bus & three-track mapping

```
local BGM file (AAC/MP3, loops)
  └─ BGM source gain (trackBgm × viewFactor × 1.12) ─▶ bgmBus (1.0, send 0.15) ─▶ master
                                                                            ▲
Ambience track = (ambience / 0.10)^0.55  ─▶ ambientBus 0.28 × mult ──────────┤
Food SFX track = min(1.55, (sfx / 0.72)^1.05)                                │
  ├─ dishBus 0.55 × mult ────────────────────────────────────────────────────┤
  ├─ cueBus  0.90 × mult ────────────────────────────────────────────────────┤
  └─ finaleBus 0.36 × mult ──────────────────────────────────────────────────┤
uiBus 0.38 (unaffected by SFX track; still under master mute/volume) ────────┘
master 0.72 ─▶ limiter −10 dB ─▶ soft clip ─▶ destination
```

- BGM file master: 113.13 s, 64 BPM, D major pentatonic, -14.01 dBFS RMS, -11.1 LUFS, true peak -2.01 dBTP (WAV) / -1.5 dBTP (M4A) / -1.7 dBTP (MP3). Source starts at ≈11.2 s (main theme); `source.loop = true` loops the full file. M4A primary, MP3 fallback; both verified by `decodeAudioData` in Chrome.
- **Adaptive BGM factors** (× track volume 0.20, × trim 1.12): opening 1.50, home 1.00, detail 0.50, finale 1.50. Target gains: 0.336 / 0.224 / 0.112 / 0.336 before master. Opening/finale ≈ -26 to -27 dBFS in-mix; home ≈ -30 dBFS; detail ≈ -36 dBFS (roughly 12 dB under the food bed).
- Default mix: BGM 20%, Ambience 10%, Food SFX 72%. Ambient remains at the previously calibrated -35 dBFS; dish beds ≈ -24.5 dBFS; BGM home sits ~5 dB over ambience and ~5 dB under food.
- `openingSwell()` uses a token so leaving home cancels the settle timer. All view transitions glide BGM (0.9–2.0 s) without restarting the loop.
- BGM loads once on unlock via `fetch` + `decodeAudioData`; M4A primary, MP3 fallback. If neither decodes, the engine warns once and continues with ambient + SFX only. During normal use `_bgm.src` stays identical across opening/home/detail/finale (no restart); only gain changes.

### Measured output levels (real Chrome 48 kHz, analyser tapped after the limiter/soft-clip)

| Source | RMS | Peak |
|---|---|---|
| Ambient bed only | −35.0 dBFS | −21.3 dBFS |
| Dish beds (11) | −24.5 … −23.2 dBFS | −12.9 … −11.1 dBFS |
| Finale bed | −28.0 dBFS | −16.5 … −14.3 dBFS |
| Single cues (bed + one cue, 0.9 s window) | −24.9 … −23.2 dBFS | −10.3 … −13.8 dBFS |
| Full 15-cue sweep per dish (~1.7 s) | −24.0 … −22.2 dBFS | −11.0 … −9.2 dBFS |
| Global cues (`paper whoosh swell chime`) | −29.6 … −28.4 dBFS | −13.4 … −11.8 dBFS |
| UI only | −51.7 dBFS | −28.2 dBFS |
| Worst-case stress: 160 rapid cues + UI/globals in 1.7 s | −18.1 dBFS | −5.4 dBFS (limiter engaged, no clip) |

Result: **ambient sits 10.5–11.8 dB below even the quietest dish bed**, cues peak ~10 dB above the
bed peaks without any loud transients, and the master limiter/soft-clip stays in reserve.

---

## 3. Ambient bed

Continuous layers (all with slow LFO "tremor" drift so nothing loops audibly; noise loops are
2.8 s white / 3.4 s pink / 4.0 s brown, 80 ms crossfaded and DC-removed, brown high-passed ~35 Hz):

- room tone: brown noise LP 150 Hz; faint 56 Hz + 84 Hz warm hum (not musical);
- rain wash: pink noise HP 350 / LP 1500 Hz, two slow intensity LFOs (0.037 Hz + 0.013 Hz);
- fine rain: two white-noise bands (HP 1400 / BP 2800 / LP 6200 and HP 1700 / BP 3500 / LP 6800),
  panned ∓0.5 with independent offsets and drift;
- roof drizzle: brown noise HP 120 / LP 420 Hz;
- distant kitchen: very faint kettle/steam whisper (HP 2200 / BP 3400 / LP 6000, panned +0.42).

Sparse generative events (central 110 ms ticker, deferred when tab hidden):

| Event | Interval | Notes |
|---|---|---|
| roof drip | 1.5–4.2 s | soft pitch-dropping plip, random pan, 35 % chance of a quieter echo |
| distant bird | 4.6–9.6 s (82 % chance) | 1–3 soft up/down chirps, triangle/sine LP 4.5 kHz, random pan, reverb-heavy |
| distant kitchen clink | 6.0–13.5 s (85 % chance) | ceramic chime 780–1250 Hz, 40 % double clink |
| faint kettle breath | 9–18 s | 0.9–1.5 s airy swell with low body |

On `visibilitychange` hidden (or after a stall) all pending event times are pushed forward; on return
there is no burst. Loops keep running while hidden only if the browser keeps the context alive.

---

## 4. Dish beds

Each bed = looped filtered-noise/tone layers with per-layer gain tremors + sparse generative events
routed to `dishBus`. All beds are level-matched by offline RMS estimation and verified in-browser.

| Dish | Texture layers | Sparse bed events (interval) |
|---|---|---|
| **kaobing** 烤饼 | brown oven warmth LP 210, pink warm air LP 520, two sizzle bands (BP 3800 / BP 2700), 68/102 Hz low hum | oil tick (1.7–4.2 s) |
| **shuijinggao** 水晶糕 | cool air band BP 3100 + 4600, soft pink air, brown body, low jelly resonance 176 Hz, three very quiet crystalline sine tones (1640/2310/3180 Hz, slow tremolo) | faint glass clink (3.6–8 s), airy shimmer (2.4–5.6 s) |
| **yatou** 鸭头 | brown braise LP 170, pink band 380, simmer gurgle BP 240 Q 3, steam BP 3200, 92/138 Hz | braise bubbles 1–2 (1.15–2.6 s), wet steam puff (5–9 s) |
| **fagao** 发糕 | brown + pink sponge room, two steamer-hiss bands (BP 4200 / 3300), 118/177 Hz warm body | soft steamer puff (3.2–6.5 s) |
| **conghuarou** 葱花肉 | brown/pink warmth, crisp sizzle BP 3600 + 5600, crackle band BP 2300 Q 2.2 (fast tremolo) | crackle ticks 1–3 (0.9–2.6 s), sizzle breath (4–8 s) |
| **hu** 糊 | thick brown LP 150, viscous pink band 330, low glug BP 190 Q 4, wet texture BP 780, steam BP 2700, 84 Hz | thick bubbles 1–2 (1.05–2.35 s), wet puff (4.4–8 s), soft swirl/spoon scrape (5.8–10.5 s) |
| **duachang** dua肠 | brown LP 195, sticky body BP 520 Q 2.6, gentle sizzle BP 3200 + 5200, 104 Hz + glossy triangle 158 Hz | sticky tick (1.5–3.6 s), soft sizzle breath (5–9 s) |
| **huntun** 清朝馄饨 | brown body LP 180, delicate broth shimmer BP 1300 + 2700, light steam BP 3700, 146 Hz | delicate bubbles 1–2 (1.8–3.8 s), faint ceramic touch (6.5–12 s), wet puff (5.5–9.5 s) |
| **mantou** 葱花馒头 | brown + pink pillowy room, two soft steamer hisses (BP 3800 / 3000), pillowy air band 950, 112/168 Hz | soft steam puff (3–6.2 s), soft bamboo-basket thump (7–13 s) |
| **youdunzi** 油墩子 | brown/pink oil body, frying sizzle BP 3700 + 6000, fine-bubble band BP 2100 Q 2.4 (fast tremolo) | fine bubbles (0.6–1.5 s), crisp ticks 1–2 (2.2–4.8 s), sizzle breath (3.6–7 s) |
| **rouyuan** 肉圆 | brown LP 155, gentle simmer band 360, bamboo steamer hiss BP 3900 + 3100, woody band BP 560 Q 2, 86/129 Hz | soft thump (2.8–5.6 s), soft puff (4.2–7.6 s), braise bubble (2–4.4 s) |

Finale bed (`enterFinale`): low warm room — brown LP 170, slow pink air LP 720, faint airy band
BP 3000, low 96/145/193 Hz sines, plus an occasional soft warm air breath (6–11 s) on `finaleBus`.

Beds fade in over 0.8 s; switching dishes fades the old bed out over 0.65 s and retires its nodes
0.35 s after the fade; same-dish calls are no-ops. Scene-triggered `cue()` one-shots are separate
from the bed and remain accurate during crossfades.

---

## 5. Cue mapping

`cue(dishId, event)` is driven by the per-dish **traits** below, so the same event sounds materially
different for every food. `bite`/`chew`/`steam` colors are the most important; `sizzle`, `crackle`,
`crumb`, `plop`, `slurp`, `spoon`, `squish`, `bubble`, `chime` and `swell` all scale or re-voice from
the same traits.

| Dish | bite / chew | steam | sizzle | crackle | drip | plop | slurp | spoon / chime | squish tone | swell | steam wetness | bright |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| kaobing | crisp | dry | 0.92 | 0.90 | oil | 0.60 | 0.32 | ceramic / ceramic | bun | warm | 0.26 | 1.02 |
| shuijinggao | jelly | cool | 0.22 | 0.16 | water | 0.90 | 0.38 | glass / glass | cake | cool | 0.64 | 1.28 |
| yatou | meaty | wet | 0.55 | 0.22 | sauce | 0.78 | 0.55 | ceramic / ceramic | meat | warm | 0.86 | 0.72 |
| fagao | soft | soft | 0.16 | 0.13 | water | 0.50 | 0.30 | ceramic / ceramic | cake | warm | 0.46 | 0.80 |
| conghuarou | crisp | dry | 1.18 | 1.25 | oil | 0.55 | 0.32 | ceramic / ceramic | bun | warm | 0.32 | 1.10 |
| hu | soup | wet | 0.30 | 0.15 | thick | 1.15 | 1.05 | ceramic / ceramic | bowl | warm | 1.00 | 0.70 |
| duachang | sticky | wet | 0.68 | 0.38 | oil | 0.65 | 0.45 | ceramic / ceramic | sticky | warm | 0.65 | 0.85 |
| huntun | soup | wet | 0.20 | 0.13 | water | 0.85 | 1.00 | porcelain / porcelain | bowl | warm | 0.96 | 0.95 |
| mantou | soft | soft | 0.15 | 0.13 | water | 0.45 | 0.25 | ceramic / ceramic | bun | warm | 0.50 | 0.82 |
| youdunzi | crisp | dry | 1.28 | 1.12 | oil | 0.55 | 0.32 | ceramic / ceramic | bun | warm | 0.38 | 1.14 |
| rouyuan | soft | soft | 0.20 | 0.16 | sauce | 0.60 | 0.35 | ceramic / ceramic | meat | warm | 0.62 | 0.76 |

### Event implementations

| Event | Sound design | Dish sensitivity |
|---|---|---|
| `steam` | 0.5–1.2 s slow-attack shaped-noise puff: opening band-pass breath + warm low body (+ second wisp for dry/soft steam) | wetness moves the band 3.2 kHz→1.6 kHz and adds low body (hu/thick soups, yatou, huntun); dry/airy for bakes & crisps; cool glassy shimmer + reduced lows for shuijinggao |
| `sizzle` | 0.6–1.5 s swelling oil sizzle (BP 3–4.5 kHz + pink oil body) with 3–9 sputter grains | scales with `sizzle` trait: strongest for youdunzi/conghuarou/kaobing, medium duachang/yatou, barely-there for soups/jelly |
| `crackle` | 2–5 tiny band-passed fractures (+ optional double) with sine "snap" body, 20–110 ms apart | strong for conghuarou/youdunzi/kaobing, subtle elsewhere |
| `crumb` | 1–2 soft band-passed ticks + low sine thud | weight from `crumb` trait; crisp/bake heaviest, wet dishes barely there |
| `drip` | surface tick + downward-chirp plip + surface answer; oil/sauce add a low-passed body, thick adds 150→92 Hz drop | `drip` kind per dish (oil / water / sauce / thick) |
| `plop` | low thump + rising cavity tone + wet onset + splash tick + 1–2 tail bubbles | `plop` trait: thickest for hu (1.15), huntun/shuijinggao next, shallower for buns |
| `slurp` | 0.3–0.46 s warm rising suction band + throat body + second liquid flutter + sip tick + bubble tail, low-passed ≤ 2.8 kHz (never harsh) | strong for hu/huntun; gentle version for other dishes |
| `spoon` | inharmonic spoon-on-bowl partials + soft clay/wood touch + low tap | glass for shuijinggao, porcelain for huntun, deeper ceramic for hu and the rest |
| `wobble` | low-mid sine pitch bend with decaying vibrato + tremolo, sub-octave and gel noise | jelly: 215–265 Hz, 8.4–10.4 Hz wobble, 0.72–0.95 s, glassy overtone 2.37×; sticky: 118–150 Hz, 6–7.2 Hz, 0.5–0.66 s + sticky onset; others: 160–195 Hz |
| `squish` | 0.16–0.24 s press: low thud + pink sponge body + airy release (plus elastic bounce for cake/sticky) | squish tone bun / cake / meat / sticky / bowl and weight per dish (mantou/fagao softest & airiest, rouyuan meatier) |
| `chew` | 1–2 cycles, 0.38–0.48 s apart; crisp (wet crunch + grains), soft (pillowy thud + air), sticky (sticky body + smack), meaty (low thud + fibrous body + wet glint), jelly/soup (gel + bubble) | `chew` trait per dish |
| `bite` | **crisp**: 3–5 forward micro-fractures + crunch body + thump + airy tail + falling crumbs · **soft**: pink pillowy yield + low thud + airy tear (+ cake bounce) · **meaty**: down-swept fibrous tear + low thump + wet glint · **sticky**: snap + gooey down-swept tail + lip smack + low body · **jelly**: light wet break + wobble tail + bubbles · **soup**: soft spoon-in-liquid sweep + body + bubble | crisp: kaobing/conghuarou/youdunzi · soft: fagao/mantou/rouyuan · meaty: yatou · sticky: duachang · jelly: shuijinggao · soup: hu/huntun |
| `bubble` | 1–3 rising-pitch sine bubbles + pink liquid body | styles: thick (hu 110–170 Hz), delicate (huntun 300–480 Hz), braise (yatou/rouyuan 135–200 Hz), mid |
| `chime` | inharmonic chime partials (+ beating shimmer for glass) + friction tick | glass for shuijinggao (1.65–2.15 kHz, 0.8–1.25 s decay), porcelain for huntun, ceramic for others (0.76–1.12 kHz) |
| `swell` | 2.0–2.5 s opening airy noise + low 96/145 Hz swell | cool variant for shuijinggao (glassy 1640/2460 Hz partials, half lows) |

### Global & UI cues

| Call | Design |
|---|---|
| `cueGlobal('chime')` | soft singing-bowl: ~480–580 Hz base with bowl partials [1, 2.02, 2.76, 4.07, 5.4], 1.7–2.2 s decay, low 0.5× resonance |
| `cueGlobal('swell')` | 2.1–2.6 s warm airy swell (pink LP sweep 360→1500 Hz + airy band + low 96/145 Hz) |
| `cueGlobal('paper')` | 0.26–0.38 s soft paper brush (BP sweep 1.5–3.4 kHz) + 3–5 grain flutters + low paper weight |
| `cueGlobal('whoosh')` | 0.62–0.82 s very soft airy transition: low-passed pink sweep 480→1500 Hz + airy band, stereo drift, no resonant "sci-fi" sweep |
| `ui('hover')` | 28 ms band-pass brush tick + tiny sine, peak ≈ −45 dBFS in output — almost inaudible |
| `ui('select')` | warm paper tap + soft low thud + tiny ceramic chime (1.38–1.62 kHz) |
| `ui('back')` | descending soft paper brush + low body |
| `ui('toggle')` | light click + short sine blip |
| `ui('tick')` | ultra-soft 15 ms band-pass tick |

Random variation on every call: pan ±, pitch ±1.4–8 %, gain ±, cluster/phrase counts, bubble
counts, partial detune/decay, timings — repeated cues never sound identical.

---

## 6. Scheduling, cleanup & performance

- **One central ticker** (`setInterval` 110 ms) schedules ambient events, bed events and finale
  breaths. Cues are triggered synchronously at `currentTime + 12 ms` (no lookahead queue needed).
- **Hidden tab**: ticker checks `document.hidden`; while hidden nothing is spawned and pending times
  are pushed forward. On visible / after stalls, events are deferred again so nothing bursts.
- **Voice cleanup**: every one-shot registers a tracked timer that stops sources (`end + 0.09 s`)
  and disconnects all its nodes; a 64-voice cap bounds overlap under spam.
- **Bed cleanup**: faded-out beds/finale are tracked in a "retiring" set; nodes disconnect
  0.35 s after the fade. `dispose()` also cleans anything still retiring.
- **Suspend/resume**: a `statechange` listener re-applies desired view/dish/ambient on resume; cues
  no-op while suspended. `unlocked` reflects the live running state.
- **Buffers** are generated once at unlock (~15–60 ms one-time; 2.8 s white, 3.4 s pink, 4.0 s brown,
  mono, plus 1.9 s stereo IR, ≈ 2.7 MB at 48 kHz). Noise loops are peak-normalized to 0.92.
- **Node budget**: ambient ≈ 58 nodes; a dish bed ≈ 40–70 nodes; a cue ≈ 10–40 nodes (crisp bite
  ≈ 75–95); typical active voices < 10.
- **Fallbacks**: `webkitAudioContext`; missing `StereoPannerNode` → mono; missing
  `ConvolverNode` → dry; missing `DynamicsCompressorNode`/`WaveShaperNode` → skipped;
  `cancelAndHoldAtTime` → `cancelScheduledValues`; non-gesture `resume()` failure → retried on next
  `unlock()`/gesture. Node/SSR import is safe; `unlock()` without Web Audio resolves `false` with a
  one-time warning.

---

## 7. Integration notes

- **Entry** (`src/main.js`): call `audio.unlock()` synchronously in the click handler (already done);
  it is safe to fire the visual reveal without awaiting. `startAmbient()` + `enterHome()` afterwards
  are idempotent.
- **Home**: `enterHome()`; ring hover → `ui('hover')` (throttled 70 ms); click → `ui('select')` then
  `enterDetail(id)`; back → `ui('back')` then `enterHome()` (or `leaveDetail()` — both leave ambient
  running). Mute → `setMuted()`, volume → `setVolume()`; both can be called before unlock.
- **Detail scenes**: call `audio.cue(dish.id, event)` at the exact visual event time. `enterDetail`
  is idempotent for the active dish; call it on open. On close use `leaveDetail()` or `enterHome()`.
  All events in CONTRACT §4/§5 plus `bite`, `chew`, `squish`, `slurp` are implemented.
- **Finale**: `enterFinale()` on start; `leaveFinale()` or `enterHome()` on stop/exit (both safe and
  idempotent; keeping `enterFinale()` on replay is fine). Suggested cue timing: `bite` at t=0;
  crisp → `crackle` +40–90 ms, `crumb` +180–350 ms; soft/sticky → `chew` +280–340 ms; jelly `wobble`
  +80–150 ms; scoop → `spoon` at dip, `plop` +120–250 ms, `slurp` at lift, `wobble`/`chime` options;
  `cueGlobal('paper')` at mount, `cueGlobal('swell')` at copy reveal, `cueGlobal('chime')` +350–600 ms
  after swell starts. Chimes are best ≥ 250 ms apart.
- **Do not** call `unlock()` from scenes/finale; Lead owns the first gesture.
- `cue()` / `cueGlobal()` / `ui()` are safe no-ops before unlock and while muted; guard them anyway if
  convenient (`audio` can be constructed only after DOM ready).
- `window.__longyou.audio` exposes the live instance for QA.

---

## 8. Verification performed

- `node --check src/audio/audio-engine.js` (ESM) — clean.
- Headless Web Audio mock (Node): validated parameter automation (finite, non-negative times,
  exponential targets > 0, monotonic event times), every API state path (pre-unlock, failed unlock +
  retry, mute/volume, visibility throttling, suspend/resume, crossfade, finale, dispose), all 11 beds
  × all bed events, 165 dish cues, globals, UI, throttles, voice cap, and node/source lifecycle —
  **0 warnings, 0 errors, 0 leaked nodes** (including dispose during a bed crossfade).
- Offline RMS/peak calibration of the real bed/ambient layer recipes through RBJ biquads, then
  **real Chrome (48 kHz)** validation with an `AnalyserNode` tapped after the limiter: measured
  levels in §2, all cues/beds/globals/UI, mute/volume, 33 rapid dish switches, 160-call stress,
  dispose (`ctx.state === 'closed'`), no page errors/warnings, no AudioEngine warnings, no leaks.
- End-to-end app smoke test in Chrome via Playwright: entry click unlocks audio + ambient, ring
  click opens detail with the correct bed, mute button + volume slider update the engine, `Esc`
  returns home with ambient only, finale button starts the finale bed and `Esc` stops it cleanly.

The mock/calibration/browser harness scripts are development-only and live outside the repo
(`/tmp`); nothing in the project depends on them.


---

## 9. v2 addendum — signature textures, bed additions, finale montage

- New cue renderers (all synthesized; shared by cueBus one-shots and dishBus bed events):
  - `sniff` — soft close inhale (two-stage filtered breath, nasal low body); no voice, no cartoon.
  - `slosh` — gentle liquid wash in a small vessel with a low body and a tiny bubble.
  - `squeeze` — viscous sauce/chili-oil squelch with a small wet tail.
  - `stirfry` — lively wok sizzle + 4–7 light pan/crackle ticks.
  - `pillow` — soft bun/cake/meatball landing thump with airy release (optional second settle).
  - `snap` — sticky-rice-sausage casing snap with short gooey tail.
  - `land` — dish-contextual landing texture (crisp / soft / jelly / ceramic / sticky / meaty) used for ring arrivals and finale landings.
- Bed additions: `kaobing` gets red-oil `crackleTick`; `yatou` gets `slosh` + `sniff`; `mantou` gets `stirfry` + `pillow`; all other beds retain their existing layers/events.
- Detail scenes added synced beats: yatou sniff/slosh, hu & huntun slurp (spoon/sip visual), duachang snap+wobble, mantou pillow/stirfry, youdunzi squeeze, rouyuan squish→chew; kaobing drip crackle. Full mapping in `docs/audio-design.md`.
- Finale (`src/scenes/finale.js`): all 11 arrivals fire `land`; `BITE_AUDIO` enriched (`squeeze`, `pillow`, `snap`, `slosh`, `squish`); `scheduleSoundMontage()` adds a soft kitchen prelude, interleaved after-event accents (crumb/crackle/squish/pillow/slurp/wobble/chew/sniff) and a short rhythmic run before the ring return.
- Integration: `main.js` calls `openingSwell()` after unlock, uses `cue(dish.id,'land')` on ring arrival, and exposes the three-track mixer (`setTrackVolume`). UI defaults and ranges: BGM 20, Ambience 10, SFX 72.
