# 龙游十一味 · BGM Notes — 《龙游拾味》 "Longyou, Eleven Tastes"

Original background-music cue for the 龙游十一味 web experience. Warm, unhurried,
Eastern documentary score in the spirit of a Chinese food-documentary theme
(xiao/dizi, erhu, guzheng/pipa, felt piano, warm string ensemble, restrained sub
bass, sparse hand percussion). **Original composition** — the melody, harmony and
arrangement were written for this project from scratch; no existing melody is
quoted or reproduced, and no samples, loops, vocals or lyrics are used. The file
is purely musical: no rain, birds or kitchen sounds (the app layers those as
Ambience) — only a faint air/room tone and a soft high shimmer.

Everything is synthesized from scratch by `tools/audio/compose_bgm.py`
(numpy + Python stdlib only; no scipy, no audio samples, no dependencies added
to `package.json`).

---

## 1. Deliverables

| File | Role | Format | Size | SHA-256 |
|---|---|---|---|---|
| `public/assets/audio/bgm-longyou.m4a` | **Primary** web asset | AAC-LC, stereo, 44.1 kHz, ~192 kbps (191.9 kbps), 113.132 s | 2.74 MB (2,740,373 B) | `b071643a…71e6` |
| `public/assets/audio/bgm-longyou.mp3` | Fallback web asset | MP3 CBR 192 kbps, stereo, 44.1 kHz, 113.13 s (gapless) | 2.72 MB (2,716,810 B) | `002f5867…293e` |
| `tools/audio/bgm-longyou.wav` | Lossless master | 16-bit PCM (TPDF-dithered), stereo, 44.1 kHz, 4,989,116 frames, 113.131882 s | 19.96 MB (19,956,508 B) | `f1a9fb0d…863a` |
| `tools/audio/compose_bgm.py` | Reproducible composer/synth (self-contained) | Python 3.12 + numpy 2.3 | — | — |
| `tools/audio/analyze_bgm.py` | QA: waveform/spectrogram PNGs, loop-seam + section/band analysis | numpy + Pillow | — | — |
| `tools/audio/qa-decode.mjs` | QA: real-Chrome `decodeAudioData` + loop tests on port 4198 | Node + playwright-core | — | — |
| `docs/audio-notes.md` | This document | — | — | — |

QA artifacts produced by the scripts (in `tools/audio/`):
`bgm-waveform.png`, `bgm-spectrogram.png`, `bgm-stats.json`, `bgm-analysis.json`.

Integration (already present in `src/audio/audio-engine.js`, owned by sound-designer / Lead):
`BGM_URLS = ['/assets/audio/bgm-longyou.m4a', '/assets/audio/bgm-longyou.mp3']`,
decoded once and looped with `AudioBufferSourceNode` (`loop = true`,
`loopStart = 0`, `loopEnd = duration`); playback starts at `BGM_START_OFFSET = 11.2 s`
— **bar 4 / the main theme**, 11.25 s — and loops back through the full 0→end
file (so the Intro plays from the first loop onward), with `BGM_TRIM = 1.12`
calibrated for a file master at **-14 dBFS RMS**; adaptive `BGM_FACTORS`
opening 1.5 / home 1.0 / detail 0.44 / finale 1.5. `vite build` copies
`public/assets/audio/` into `dist/assets/audio/`.

---

## 2. Musical specification

| Item | Value |
|---|---|
| Tempo | **64 BPM**, 4/4 (bars 1–27); outro ritardando: bar 28 = 63 BPM, bar 29 = 61 BPM, bar 30 = 58 BPM |
| Key / mode | **D major**, melody strictly **D major pentatonic** (D E F♯ A B) |
| Harmony | Dadd9 · Bm7 · Gadd9 · Asus4→A · Em7 (warm modal colour; A major adds a gentle C♯ in the strings, while all plucked/plucked-arpeggio voicings on A stay on A B E — no C♯ in the pluck layer) |
| Length | **30 bars = 113.132 s** (100–118 s target ✓) |
| Beat / bar | 0.9375 s / 3.75 s at 64 BPM |
| Form | Intro 3 bars → A 8 → B 8 → A′ 8 → Outro 3 |
| Loop | starts on Dadd9, ends on Dadd9; final bar rings out and fades to exact silence; click-free loop point (see §5) |
| Dynamic arc | Intro −18.6 dBFS → A −15.2 → B −13.5 → A′ −12.2 (gentle crest) → Outro −16.4 (fading to silence); overall −14.0 dBFS RMS |

### 2.1 Form / section timeline

Bar times are exact (tempo map includes the outro ritardando).

| Section | Bars | Time | Harmony (one chord per bar unless noted) | Lead / feature | Arrangement |
|---|---|---|---|---|---|
| **Intro** | 1–3 | 0.00–11.25 s | Dadd9 · Bm7 · Gadd9 | felt piano motif (D–A–F♯–A / B–F♯–D–A / G–D–B–A–B), xiao pickup A4→B4 on bar 3 | warm cello+viola pad (high violins enter softly bar 2), guzheng 8th-note arpeggios, soft sub bass, guzheng glissando G3→D6 (bar 3 beat 3.1→3.9), cymbal swell into A |
| **A** | 4–11 | 11.25–41.25 s | Dadd9 · Bm7 · Gadd9 · Asus4→A · Dadd9 · Gadd9 · Em7 · Asus4→A | **xiao/dizi main theme** (8 bars, 4 phrases) | strings pad + gentle high strings, guzheng 8th arpeggios (varying patterns P2–P6), sparse felt-piano broken chords, warm bass, soft brush shaker from bar 8, glissando G/A→D6 into B |
| **B** | 12–19 | 41.25–71.25 s | Bm7 · Gadd9 · Dadd9 · Asus4→A · Bm7 · Gadd9 · Em7 · Asus4→A | **erhu lead** (more lift, higher register, slides/vibrato) | fuller strings, string section doubles erhu bars 16–19; soft frame drum (beats 1 & 3), brush shaker off-beats, wood tick syncopations, pipa answers, sparser guzheng figures, syncopated piano broken chords, bass with mid-bar re-strikes, cymbal swells into bars 12 & 16, glissando into A′ |
| **A′** | 20–27 | 71.25–101.25 s | same harmony as A | **flute theme returns** (ornamented) **+ erhu counter-melody** (duet; mostly 4ths/5ths/6ths under the theme, long tones on the big notes) | full strings doubling the flute theme + high violins; guzheng full arpeggios with grace 16ths & double stops; light pipa answers; sparkling piano broken chords; frame drum, shaker, wood tick; cymbal swells into bars 20 & 24; descending guzheng glissando A5→D3 in bar 27 into the outro |
| **Outro** | 28–30 | 101.25–113.13 s | Dadd9 · Gadd9 · Dadd9 | xiao closing phrase (D′ E′ D′ B / A B A F♯ / D′~), erhu soft long tones (A4, F♯4 / D5, B4 / A4) | warm pad, felt-piano motif returning to the intro texture, sparse guzheng, soft frame drum on bars 28 & 30, final rolled Dadd9 piano + guzheng arpeggio in bar 30, high shimmer + cymbal bloom; rings out, 2.2 s fade to silence → loop point |

### 2.2 The main theme (original, D major pentatonic)

Eight-bar theme, written as four 2-bar phrases with breathing space and a
half-cadence on A before the return. (Solfège in D: 1=D 2=E 3=F♯ 5=A 6=B.)

```
A  (bars 4–11, xiao; returns in A′ bars 20–27 with ornaments + erhu counter-line)
  bar 4  (D)     D5(1.5) E5(.5) D5(1) B4(1)      "1' 2' 1' 6"
  bar 5  (Bm7)   A4(2) B4(.5) A4(.5) F#4(1)      "5 6 5 3"
  bar 6  (G)     E4(1) F#4(1) A4(1.5) B4(.5)     "2 3 5 6"
  bar 7  (Asus→A) A4(2.5) E4(1.25)               "5~ 2"
  bar 8  (D)     D5(1.5) E5(.5) D5(1) B4(1)      "1' 2' 1' 6"
  bar 9  (G)     A4(1.5) B4(.5) D5(1) B4(1)      "5 6 1' 6"
  bar 10 (Em7)   A4(1) F#4(1) E4(1.5) F#4(.5)    "5 3 2 3"
  bar 11 (Asus→A) A4(2.6)                        "5~"
```

B-section erhu theme (bars 12–19):

```
  bar 12 (Bm7)   B4(1.5) D5(.5) E5(1) D5(1)      "6 1' 2' 1'"
  bar 13 (G)     B4(2) A4(1) F#4(1)              "6 5 3"
  bar 14 (D)     A4(1.5) B4(.5) D5(1) E5(1)      "5 6 1' 2'"
  bar 15 (Asus→A) E5(1.5) D5(.5) B4(1) A4(1)     "2' 1' 6 5"
  bar 16 (Bm7)   F#4(1) A4(1) B4(1.5) D5(.5)     "3 5 6 1'"
  bar 17 (G)     E5(1.5) D5(.5) B4(1) A4(1)      "2' 1' 6 5"
  bar 18 (Em7)   B4(1.5) A4(.5) F#4(1) E4(1)     "6 5 3 2"
  bar 19 (Asus→A) A4(2.8)                        "5~"
```

Ornaments / humanisation: delayed vibrato on sustained notes, portamento
scoops and grace fall-ins (e.g. B→A, E→D, F♯→E) on selected notes, slight
onset jitter (≈ ±10 ms), velocity phrasing, and small random detune/timing per
pluck and piano note. No quantization "machine" feel; the outro is played with
an explicit ritardando.

---

## 3. Instrumentation & synthesis (all in `compose_bgm.py`)

| Part | Synthesis method | Role / placement |
|---|---|---|
| **String ensemble** (cello low / viola+violin mid / high violins) | 5 detuned saw+triangle+sub-sine voices per note (detune σ 6–8 cents, per-voice delayed vibrato + slow drift, stereo spread), zero-phase FFT low-pass (0.98–2.65 kHz), slow raised-cosine attack/release and gentle swell. Separate 4-voice legato string line doubles the leads (B bars 16–19, A′ bars 20–27, outro 28–29). | Warm bed across the whole cue; cello roots + fifths, viola/2nd-violin chord tones, high violins from bar 2 / A / B / A′ |
| **Xiao / dizi** | Additive harmonics (1, .34, .13, .055, .022, .009) + band-limited breath noise (0.9–5.2 kHz + 0.28–1.1 kHz) with onset "chiff", delayed vibrato ≈ ±16 cents, portamento/grace scoops, tied amplitude vibrato, LP ≈ 4.1–4.6 kHz, HP 210 Hz. | Main theme in A and A′, closing phrase in the outro, pickup in intro |
| **Erhu / zhonghu** | Additive saw with three formant resonances (≈680, ≈1450, ≈2750 Hz) per partial, rosiny bow noise 1.5–5 kHz, delayed vibrato ≈ ±25 cents, portamento scoops (up to 2–3 semitones), LP 4.7 kHz. | Lead in B, counter-melody in A′, soft long tones in outro |
| **Guzheng** | Modal additive pluck: up to 26 inharmonic partials, pluck-position comb, per-partial decay, pick-noise burst, low body resonance; LP 6.3 kHz. 8th-note arpeggio patterns (rotating P1–P6), grace 16ths, double stops, 7 glissandi/rolls. | "Chinese documentary" texture: intro, A, A′, outro; lighter in B |
| **Pipa** | Same pluck engine with shorter decay, brighter LP 7.8 kHz, stronger pick transient; off-grid answers (beats 0.75/1.25/2.75/3.25). | Light answering figures in B and A′ |
| **Felt piano / celesta** | Inharmonic additive partials (up to 14, two slightly detuned "strings", per-partial decay), felt-thump noise, soft LP 2.8–4.0 kHz, ~4 g envelope. | Intro & outro motif, sparse broken chords in A/B, fuller sparkling broken chords in A′, final rolled chord in bar 30 |
| **Sub bass** | Sine + 2nd/3rd/4th harmonics, gentle tanh saturation, LP 420 Hz, HP 30 Hz; whole-note roots, mid-bar re-strikes in B/A′. | Warm foundation from intro to final bar (D2/B1/G2/A1/E2) |
| **Hand percussion** | Frame drum: pitch-dropping sine (94→54 Hz) + band-limited skin noise, LP 380 Hz. Brush shaker: 3–9.8 kHz noise, slow attack/quick decay. Wood tick: damped 1.0/1.5/2.3 kHz partials + noise. Cymbal swell: 3–12 kHz noise with 2.4-power rise and exponential bloom. | Sparse, never a drum-machine: shaker from bar 8 (A), frame drum + shaker + tick in B/A′, swells into bars 4/12/16/20/24/30, soft frame drum in outro |
| **Shimmer / air** | Detuned high sine harmonics (E5/A5/D6/E6) with slow swell; very quiet band-limited room tone (350 Hz–4.2 kHz, slow LFO). | Subtle "hall air" and high harmonic glow in B/A′/outro; no sound effects |

**Space**: one synthesized stereo hall impulse response (3.1 s, band-split
decaying noise + 9 early reflections, 24 ms pre-delay, LP 7.2 kHz / HP 220 Hz,
unit energy) convolved by FFT; sends 0.10–0.60 per part, wet gain 0.62.
A soft ping-pong dotted-8th delay (0.703 s, feedback 0.34, 5 taps, LP 2.6 kHz)
sits at dly 0.10–0.20 on flute, erhu, plucks and piano.

---

## 4. Mix & master

- **Bus balance** (script's pre-master bus RMS, dBFS; master then applies the
  air shelf + fades + loudness normalisation): strings mid −11.1, flute −11.6,
  piano −11.6, strings low −11.9, erhu −12.2, bass −13.0, guzheng −13.1,
  strings high −16.3, strings line −16.8, frame drum −22.4, pipa −23.8,
  shimmer −25.1, shaker −32.7, swell −38.7, tick −47.6, air −47.4.
  (Percussion/plucks sit lower in bus-RMS because they are sparse transients;
  their peaks are set so they read clearly: e.g. shaker peaks ≈ −4.5 dBFS
  pre-master, guzheng ≈ −1.5, pipa ≈ −0.6, frame drum ≈ −1.3.)
- **Master chain**: zero-phase HPF 28 Hz → smooth high shelf **+8.0 dB** above
  3 kHz (`gain = 10^(8/20 · f²/(f²+3000²))`; this opens the 2–5 kHz presence and
  5–12 kHz air that the warm instrument low-passes leave dark — first pass
  measured only 2.2 % energy above 2 kHz, final master has 5.4 % and
  high-mid −13.2 dB) → 40 ms raised-cosine fade-in → 2.2 s raised-cosine
  fade-out (plus 64-sample end ramp to exact zero) → RMS normalisation to
  **−14.0 dBFS** → soft-knee limiter (ceiling −1.6 dBFS, knee 0.72; final crest
  11.8 dB so the limiter did not engage) → TPDF dither → 16-bit WAV.
- **No boomy mud / no harsh highs**: sub 20–80 Hz −14.0 dB (4 %), 80–250 Hz
  −7.6 dB (18 %), 250–500 Hz −5.2 dB (30 %), 500 Hz–2 kHz −3.7 dB (43 %),
  2–5 kHz −13.2 dB (5 %), 5–12 kHz −22.2 dB (1 %), >12 kHz −30.9 dB (0 %).
  Section spectral centroids: 735 / 688 / 825 / 778 / 681 Hz (Intro / A / B / A′ / Outro).
- **Dynamics**: Intro soft and inviting, A settled, B lifts, A′ is the gentle
  emotional crest, Outro resolves and rings out. 2 s-window RMS ranges:
  Intro −19.8…−16.1, A −16.6…−14.4, B −14.6…−12.6, A′ −14.0…−11.1,
  Outro −22.5…−14.4 dBFS.

---

## 5. Loop method

- The cue starts on **Dadd9** (bar 1) and resolves to **Dadd9** (bar 30); the
  melody's final note is D5 and the harmony resolves to the tonic, so the
  loop restarts on the tonic like a new verse.
- **Ends cleanly**: bar 30 is a slow (58 BPM) ringing resolution — a final
  rolled piano/guzheng Dadd9 chord, soft pad, D5 flute and A4 erhu — followed by
  a **2.2 s raised-cosine fade-out** to exact digital silence. Last 20 ms peak
  = −90.3 dBFS; last sample = 0.000000; last 2.2 s RMS = −22.3 dBFS.
- **Starts cleanly**: intro pad rises from silence; **40 ms raised-cosine
  fade-in**; first 40 ms RMS = −28.6 dBFS; first sample = 0.000000.
- **Result**: no click, no abrupt cutoff, and no crossfade is required. The
  engine loops the decoded buffer directly (`AudioBufferSourceNode.loop = true`,
  `loopStart = 0`, `loopEnd = duration`); the loop point is a soft breath from
  the fading D major chord into the intro pad, which starts on the same tonic.
- **Encoded formats**: M4A carries 2,112 priming frames + 772 remainder frames
  (afinfo); Chrome's `decodeAudioData` trims them and returns exactly 4,989,116
  frames = 113.132 s (identical to the WAV master; last/hand-off trims are
  silent because both file edges are silent). The `<audio>` element reports
  113.197 s for M4A (≈65 ms extra silent padding — harmless for a looping
  `<audio loop>`). MP3 is LAME CBR 192k with Xing/LAME gapless info; Chrome
  reports 113.132 s in both `decodeAudioData` and `<audio>`.
- A 0.3–0.8 s crossfade is **not** needed; the 2.2 s tail is safe if the engine
  is ever changed to a crossfade loop.
- **Engine start offset**: `BGM_START_OFFSET = 11.2 s` lands 50 ms before the
  bar-4 downbeat (11.25 s), right on the decaying tail of the flute pickup
  (B4, ends 11.175 s + release) and the guzheng glissando — so the first thing
  heard is the main theme's D5 arrival, and the engine's 2 s gain fade-in from
  `0.0001` prevents any mid-signal click. On the first loop wrap it rewinds to
  0 and plays the quiet Intro → A → B → A′ → Outro as written.

---

## 6. Measurements

### 6.1 Loudness & peaks

| Asset | Duration | RMS (dBFS) | Sample peak (dBFS) | True peak (dBTP) | Integrated (LUFS) | LRA (LU) | Notes |
|---|---|---|---|---|---|---|---|
| `tools/audio/bgm-longyou.wav` (master) | 113.132 s | **−14.01** | −2.20 | **−2.0** (ffmpeg ebur128; Python 4× FFT −2.01) | **−11.1** | 4.7 | 0 clipped samples, DC −0.00002 |
| `public/assets/audio/bgm-longyou.m4a` | 113.132 s | −14.02 (Chrome-decoded) | −1.58 (Chrome-decoded) | **−1.5** (ffmpeg ebur128) | **−11.1** | 4.7 | AAC-LC, 191.9 kbps, 44.1 kHz stereo |
| `public/assets/audio/bgm-longyou.mp3` | 113.132 s (gapless) | −14.27 (Chrome-decoded) | −1.71 (Chrome-decoded) | **−1.7** (ffmpeg ebur128) | **−11.3** | 4.7 | MP3 CBR 192 kbps, 44.1 kHz stereo |

All assets satisfy **true peak ≤ −1.0 dBFS** and **RMS ≈ −14 dBFS**. No
limiting/clipping occurred in the master (crest factor 11.8 dB; sample peak
−2.20 dBFS), and the encoded files stay below −1.0 dBTP.

### 6.2 Section RMS / spectral balance (WAV master)

| Section | Time | RMS (dBFS) | Peak (dBFS) | Centroid | low <250 | mid 250–2k | high 2–6k | air >6k |
|---|---|---|---|---|---|---|---|---|
| Intro | 0.00–11.25 s | −18.60 | −4.10 | 735 Hz | −5.3 | −1.9 | −12.2 | −26.8 |
| A | 11.25–41.25 s | −15.16 | −2.42 | 688 Hz | −6.4 | −1.4 | −13.8 | −27.1 |
| B | 41.25–71.25 s | −13.54 | −2.24 | 825 Hz | −6.9 | −1.4 | −12.4 | −22.8 |
| A′ | 71.25–101.25 s | −12.15 | −2.20 | 778 Hz | −6.9 | −1.3 | −13.0 | −23.1 |
| Outro | 101.25–113.13 s | −16.37 | −2.39 | 681 Hz | −6.0 | −1.5 | −14.4 | −27.1 |

Overall energy: low <250 Hz **21.5 %** (−6.7 dB), mid 250–2 kHz **72.9 %**
(−1.4 dB), high >2 kHz **5.4 %** (−12.6 dB). The 2–5 kHz band is ~10 dB below
the mid band, so there is no harsh presence peak; the 5–12 kHz air comes from
pluck transients, shakers, cymbals and breath noise, not from bright synths.

### 6.3 Real-Chrome decode & loop test

`node tools/audio/qa-decode.mjs` serves `public/` on **127.0.0.1:4198** (free
port; existing preview server on :4173 untouched; server closed after run),
opens **Headless Chrome 159** via `playwright-core`
(`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`), uses an
`AudioContext({ sampleRate: 44100 })`, fetches each asset, calls
`decodeAudioData`, and probes both a looping `AudioBufferSourceNode` and a
looping `<audio loop>` element:

```
[qa] browser: HeadlessChrome/159.0.0.0 (Macintosh; Intel Mac OS X 10_15_7)
[qa] AudioContext sample rate: 44100 Hz

[qa] M4A  /assets/audio/bgm-longyou.m4a
     fetch: HTTP 200, 2.74 MB, audio/mp4
     decodeAudioData: OK  duration=113.132 s  channels=2  sampleRate=44100  length=4989116
     decoded: RMS -14.02 dBFS, peak -1.58 dBFS
     Web Audio loop: {"type":"AudioBufferSourceNode","loop":true,"elapsedS":0.697}
     <audio loop>  : {"type":"HTMLAudioElement","duration":113.197279,"readyState":1,"played":true,"currentTime":0.661,"paused":false,"loop":true}

[qa] MP3  /assets/audio/bgm-longyou.mp3
     fetch: HTTP 200, 2.72 MB, audio/mpeg
     decodeAudioData: OK  duration=113.132 s  channels=2  sampleRate=44100  length=4989116
     decoded: RMS -14.27 dBFS, peak -1.71 dBFS
     Web Audio loop: {"type":"AudioBufferSourceNode","loop":true,"elapsedS":0.7}
     <audio loop>  : {"type":"HTMLAudioElement","duration":113.131882,"readyState":4,"played":true,"currentTime":0.66,"paused":false,"loop":true}

[qa] RESULT: PASS
[qa] server closed
```

Decoded duration matches the master (113.132 s, 4,989,116 frames), decoded
loudness matches the master (≈ −14 dBFS RMS), and both looping mechanisms
advance normally. On a 48 kHz `AudioContext` (default on macOS) Chrome
resamples during `decodeAudioData` to 48 kHz and still reports 113.132 s.

### 6.4 Listening-by-analysis

- `tools/audio/bgm-waveform.png`: clear arc — soft intro, steady A, step up into
  B, crest through A′, then a long smooth decay and 2.2 s fade to zero; no
  flat-topped (clipped) peaks; transients visibly present on every beat group.
- `tools/audio/bgm-spectrogram.png`: sustained string/pad harmonics and bass
  roots below 100 Hz; flute/erhu melodic lines around 500 Hz–2 kHz; pluck/pick
  transients and shaker/cymbal air visible as vertical striations up to
  8–12 kHz in B/A′/outro; intro and outro visibly sparser and softer. No
  broadband harsh resonance bands, no constant high-frequency hash.

---

## 7. Encoding commands (reproducible)

Run from the project root. The M4A uses
macOS `afconvert` (Apple AAC); the MP3 uses `ffmpeg` with `libmp3lame`
(installed transiently with `npm install ffmpeg-static`, not added to the project's
`package.json`). Any ffmpeg with `libmp3lame` works as a substitute.

```bash
# 1. Master WAV -> M4A (primary, Apple AAC-LC, ~192 kbps)
/usr/bin/afconvert -f m4af -d aac -b 192000 \
  tools/audio/bgm-longyou.wav public/assets/audio/bgm-longyou.m4a

# 2. Master WAV -> MP3 (fallback, LAME CBR 192 kbps, 44.1 kHz stereo, ID3 tags)
FFMPEG=${FFMPEG:-ffmpeg}
"$FFMPEG" -hide_banner -loglevel error -y -i tools/audio/bgm-longyou.wav \
  -c:a libmp3lame -b:a 192k -ar 44100 -ac 2 -id3v2_version 3 \
  -metadata title="龙游拾味 (Longyou, Eleven Tastes)" \
  -metadata artist="龙游十一味 · Original Score" \
  -metadata album="龙游十一味" \
  -metadata comment="Original composition, synthesized with tools/audio/compose_bgm.py" \
  public/assets/audio/bgm-longyou.mp3

# Verify
/usr/bin/afinfo public/assets/audio/bgm-longyou.m4a
"$FFMPEG" -hide_banner -i public/assets/audio/bgm-longyou.mp3
"$FFMPEG" -hide_banner -nostats -i tools/audio/bgm-longyou.wav \
  -filter_complex ebur128=peak=true -f null - 2>&1 | grep -A14 "Integrated loudness"
```

`afinfo` on the M4A: `m4af`, 2 ch, 44100 Hz, AAC, 113.131882 s, 191,933 bps
(audio 2,715,797 B; 4,989,116 valid frames + 2,112 priming + 772 remainder).

MP3: `Duration 00:01:53.16`, `Audio: mp3, 44100 Hz, stereo, fltp, 192 kb/s`,
title `龙游拾味 (Longyou, Eleven Tastes)`, artist `龙游十一味 · Original Score`.

---

## 8. How to regenerate

```bash
cd longyou-eleven-tastes
PY=${PY:-python3}   # needs numpy (Python 3.10+; tested on 3.12 / numpy 2.3)

# 1) Compose + synthesize + master -> tools/audio/bgm-longyou.wav (+ stats JSON)
#    Deterministic: default seed 20261215; ~2.4 min on this machine (synthesis ~125 s,
#    FFT reverb + master ~7 s).  Pure numpy + stdlib; numpy 2.3.5, Python 3.12.
$PY tools/audio/compose_bgm.py \
  --out tools/audio/bgm-longyou.wav \
  --stats-json tools/audio/bgm-stats.json

# 2) QA analysis: waveform + spectrogram PNGs, loop seam, section RMS, bands
$PY tools/audio/analyze_bgm.py            # -> bgm-waveform.png, bgm-spectrogram.png, bgm-analysis.json

# 3) Re-encode web assets (commands in §7), then real-Chrome decode/loop test:
node tools/audio/qa-decode.mjs            # -> PASS / FAIL, port 4198, server auto-closed
```

The WAV is deterministic for a given `--seed` (including the 16-bit TPDF
dither), so re-running on the same machine reproduces the same master; the
encoded files are deterministic for the same encoders.

Useful knobs in `compose_bgm.py`: `TARGET_RMS_DB` (−14.0), `PEAK_CEIL_DB`
(−1.6), `AIR_SHELF_DB`/`AIR_SHELF_FC` (+8.0 dB @ 3 kHz), `FADE_IN`/`FADE_OUT`
(0.040 / 2.20 s), `BAR_BPM` (outro ritardando), `BUS_GAIN` (mix balance),
`TIMELINE` (harmony), and the `FLUTE_*`, `ERHU_*`, `PIANO`, `GZ_BARS`,
`PIPA_EVENTS`, `GLISS`, `BASS`, `STR_DYN` tables (the score itself).

---

## 9. Loudness calibration note — RMS vs LUFS

The brief asked for both "overall RMS around −14 dBFS" and "integrated
loudness roughly −18 to −16 LUFS". For warm, mid-rich orchestral material these
are mathematically incompatible: ITU-R BS.1770 K-weighting (a +4 dB high shelf
above ≈2 kHz plus a 38 Hz high-pass) makes a −14 dBFS RMS master read about
**−11 to −12 LUFS** (measured: −11.1 LUFS at −14.01 dBFS RMS; LRA 4.7 LU). If
the cue were mastered to −16 LUFS, its RMS would be ≈ −18.5 to −19 dBFS.

`src/audio/audio-engine.js` is calibrated for the file at **−14 dBFS RMS**
(`BGM_TRIM = 1.12`, default BGM track level 0.20), so the delivered master is
**−14.0 dBFS RMS / −11.1 LUFS**, and this was confirmed with the Lead. Expected
in-app BGM levels with the current engine constants: home ≈ −27 dBFS RMS
effective (0.20 × 1.12 = −13.0 dB), opening/finale ≈ −23.5 dBFS (×1.5), dish
detail ≈ −34 dBFS (×0.44) — i.e. louder at the opening and finale, ducked under
single-dish viewing, before the engine's own limiter. If a −16 LUFS reference
is ever required, lower `BGM_TRIM` to ≈ 0.63 (≈ −4 dB) or reduce the default
`bgm` track level — no re-render is needed.

---

## 10. Caveats & limitations

- **Fully synthesized instruments** (no recorded samples): designed and mixed
  to sound like a produced warm documentary cue, with formant/vibrato/breath/
  pick/bow noise modelling, humanised timing and dynamics, hall reverb and a
  gentle high shelf; it is intentionally a stylised synth-orchestral cue, not a
  live ensemble recording.
- **No physical-speaker listening session** was possible in this environment.
  Verification is by analysis (waveform, spectrogram, section RMS, band
  energy, 2 s RMS profile, loop-seam metrics), objective loudness/true-peak
  measurement (`ffmpeg ebur128`), and real-Chrome `decodeAudioData` + loop
  probes. The mix has been reviewed for balance, dynamics, spectral tilt,
  absence of clipping and loop cleanliness.
- **M4A vs MP3**: M4A is primary (and first in `BGM_URLS`); MP3 is a fallback
  encoded with LAME via a transient `/tmp` ffmpeg-static install, so the MP3
  encoder is not guaranteed to be present on another machine — the M4A is
  fully reproducible with macOS `afconvert` alone. MP3 is ~0.2 dB quieter in
  RMS after encoding; both satisfy true peak ≤ −1.0 dBTP.
- **Loop point**: there is a soft 2.2 s fade-out at the end and a 40 ms fade-in
  at the start (musically, a breath between the resolved D chord and the
  restart on D). Encoder priming/padding is silent, so looping stays
  click-free; the buffer source in the engine loops sample-exactly.
- **Scope**: only `public/assets/audio/**`, `tools/audio/**` and
  `docs/audio-notes.md` were written by the BGM task. `src/**`, `index.html`,
  `README.md`, `package.json`, existing assets and the preview server on :4173
  were not modified.
- No ambience/rain/birds/kitchen sounds are in the file; the app's
  `audio-engine.js` layers those separately.
