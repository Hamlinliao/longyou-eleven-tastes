#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
analyze_bgm.py — QA / listening-by-analysis for the 龙游十一味 BGM master.
Reads tools/audio/bgm-longyou.wav, prints loop-seam, per-section RMS/spectral
balance, and renders:
    tools/audio/bgm-waveform.png     (peak + RMS envelope with section timeline)
    tools/audio/bgm-spectrogram.png  (log-frequency spectrogram, 30 Hz–14 kHz)

No dependencies beyond numpy + Pillow.
"""
from __future__ import annotations
import json
import math
import sys
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
SR = 44100
SECTIONS = [('Intro', 0.0, 11.25), ('A', 11.25, 41.25), ('B', 41.25, 71.25),
            ("A'", 71.25, 101.25), ('Outro', 101.25, 113.132)]
# actual bar starts with outro ritardando (bars 28-30 at 63/61/58 BPM)
BAR_BPM = {b: 64.0 for b in range(1, 28)}
BAR_BPM.update({28: 63.0, 29: 61.0, 30: 58.0})
BAR_START = {1: 0.0}
for _b in range(1, 31):
    BAR_START[_b + 1] = BAR_START[_b] + 4.0 * 60.0 / BAR_BPM[_b]
TOTAL = BAR_START[31]
SECTIONS = [('Intro', BAR_START[1], BAR_START[4]), ('A', BAR_START[4], BAR_START[12]),
            ('B', BAR_START[12], BAR_START[20]), ("A'", BAR_START[20], BAR_START[28]),
            ('Outro', BAR_START[28], TOTAL)]


def read_wav(path: Path):
    with wave.open(str(path), 'rb') as w:
        ch = w.getnchannels()
        sw = w.getsampwidth()
        sr = w.getframerate()
        n = w.getnframes()
        raw = w.readframes(n)
    if sw == 2:
        x = np.frombuffer(raw, dtype='<i2').astype(np.float64) / 32768.0
    elif sw == 3:
        b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3).astype(np.int32)
        v = b[:, 0] | (b[:, 1] << 8) | (b[:, 2] << 16)
        v = np.where(v >= 0x800000, v - 0x1000000, v)
        x = v.astype(np.float64) / 8388608.0
    else:
        raise SystemExit(f'unsupported sample width {sw}')
    x = x.reshape(-1, ch).T
    return x, sr


def db(v):
    return 20.0 * math.log10(max(float(v), 1e-12))


def section_spectral(stereo, sr, t0, t1):
    i0, i1 = int(t0 * sr), min(stereo.shape[1], int(t1 * sr))
    seg = stereo[:, i0:i1]
    mono = 0.5 * (seg[0] + seg[1])
    X = np.abs(np.fft.rfft(mono)) ** 2
    f = np.fft.rfftfreq(len(mono), 1.0 / sr)
    tot = float(np.sum(X)) + 1e-20
    out = {}
    for name, lo, hi in [('low<250', 20, 250), ('mid250-2k', 250, 2000), ('high2k-6k', 2000, 6000),
                         ('air>6k', 6000, 20000)]:
        out[name] = round(10 * math.log10(float(np.sum(X[(f >= lo) & (f < hi)])) / tot + 1e-20), 1)
    # spectral centroid
    cent = float(np.sum(f * X) / tot)
    out['centroid_hz'] = round(cent, 0)
    out['rms_dbfs'] = round(db(np.sqrt(np.mean(seg ** 2))), 2)
    out['peak_dbfs'] = round(db(np.max(np.abs(seg))), 2)
    return out


def load_font(size=16, bold=False):
    for p in ['/System/Library/Fonts/Supplemental/Arial Bold.ttf' if bold else '/System/Library/Fonts/Supplemental/Arial.ttf',
              '/System/Library/Fonts/Helvetica.ttc', '/Library/Fonts/Arial.ttf']:
        try:
            return ImageFont.truetype(p, size)
        except Exception:
            continue
    return ImageFont.load_default()


def make_waveform(stereo, sr, out_path: Path, W=1600, H=420, pad_l=70, pad_r=24, pad_t=44, pad_b=54):
    mono = 0.5 * (stereo[0] + stereo[1])
    n = len(mono)
    x0, x1 = pad_l, W - pad_r
    y0, y1 = pad_t, H - pad_b
    mid = (y0 + y1) // 2
    half = (y1 - y0) // 2
    img = Image.new('RGB', (W, H), (16, 17, 22))
    d = ImageDraw.Draw(img)
    font = load_font(15)
    small = load_font(12)
    # section bands
    cols = [(34, 48, 66), (40, 56, 74), (46, 64, 82), (40, 56, 74), (30, 42, 58)]
    for (name, t0, t1), c in zip(SECTIONS, cols):
        xa = x0 + int((t0 / (n / sr)) * (x1 - x0))
        xb = x0 + int((t1 / (n / sr)) * (x1 - x0))
        d.rectangle([xa, y0, xb, y1], fill=c)
        d.line([xb, y0, xb, y1], fill=(90, 100, 120), width=1)
        d.text((xa + 8, 12), f'{name}  {t0:5.1f}-{t1:5.1f}s', fill=(214, 200, 170), font=font)
    # grid
    for gdb in (-6, -12, -18, -24, -30, -36):
        gy = mid - int((10 ** (gdb / 20.0)) * half)
        d.line([x0, gy, x1, gy], fill=(70, 78, 94), width=1)
        gy2 = mid + int((10 ** (gdb / 20.0)) * half)
        d.line([x0, gy2, x1, gy2], fill=(70, 78, 94), width=1)
        d.text((6, gy - 7), f'{gdb} dB', fill=(150, 158, 172), font=small)
    d.line([x0, mid, x1, mid], fill=(110, 118, 134), width=1)
    # time grid each 10 s
    for t in range(0, int(n / sr) + 1, 10):
        gx = x0 + int((t / (n / sr)) * (x1 - x0))
        d.line([gx, y0, gx, y1], fill=(84, 92, 108), width=1)
        d.text((gx - 8, H - 40), f'{t}s', fill=(160, 168, 182), font=small)
    # waveform peak envelope
    nb = x1 - x0
    bins = np.linspace(0, n, nb + 1).astype(int)
    loop = np.arange(nb * 2)
    lo = np.zeros(nb)
    hi = np.zeros(nb)
    rms = np.zeros(nb)
    for i in range(nb):
        a, b = bins[i], max(bins[i] + 1, bins[i + 1])
        seg = mono[a:b]
        lo[i] = float(np.min(seg))
        hi[i] = float(np.max(seg))
        rms[i] = float(np.sqrt(np.mean(seg ** 2)))
    for i in range(nb):
        x = x0 + i
        ya = mid - int(np.clip(hi[i], -1, 1) * half)
        yb = mid - int(np.clip(lo[i], -1, 1) * half)
        d.line([x, ya, x, yb], fill=(232, 183, 96))
        yra = mid - int(np.clip(rms[i], -1, 1) * half)
        yrb = mid + int(np.clip(rms[i], -1, 1) * half)
        d.line([x, yra, x, yrb], fill=(255, 232, 178))
    d.text((pad_l, H - 26), 'peak envelope (amber) · RMS envelope (cream) · 30 bars, 64 BPM, outro rit. → 58 BPM',
           fill=(170, 176, 188), font=small)
    img.save(out_path)


def make_spectrogram(stereo, sr, out_path: Path, W=1600, H=460, pad_l=70, pad_r=24, pad_t=44, pad_b=46):
    mono = 0.5 * (stereo[0] + stereo[1])
    n = len(mono)
    nfft = 4096
    win = np.hanning(nfft).astype(np.float32)
    # time axis of spectrogram
    times = np.linspace(0, (n - nfft) / sr, W)
    frames = np.zeros((W, nfft), dtype=np.float32)
    for i, tt in enumerate(times):
        s = int(tt * sr)
        frames[i] = mono[s:s + nfft]
    S = np.abs(np.fft.rfft(frames * win, axis=1)).astype(np.float32)  # (W, nfft/2+1)
    freqs = np.fft.rfftfreq(nfft, 1.0 / sr)
    # log-frequency rows 28 Hz .. 14 kHz
    fmin, fmax = 28.0, 14000.0
    y0, y1 = pad_t, H - pad_b
    rows = y1 - y0
    frow = fmin * (fmax / fmin) ** (np.linspace(0, 1, rows))
    idx = np.searchsorted(freqs, frow)
    idx = np.clip(idx, 1, len(freqs) - 1)
    # interpolate between bins
    f_lo = freqs[idx - 1]
    f_hi = freqs[idx]
    w = np.clip((frow - f_lo) / np.maximum(f_hi - f_lo, 1e-9), 0, 1)
    spec = S[:, idx - 1] * (1 - w) + S[:, idx] * w        # (W, rows)
    spec_db = 20.0 * np.log10(spec + 1e-9)
    # reference: 99.5th percentile
    ref = np.percentile(spec_db, 99.7)
    spec_db = np.clip((spec_db - (ref - 78.0)) / 78.0, 0.0, 1.0)
    # perceptual-ish emphasis: gentle tilt so highs remain visible
    tilt = ((np.log2(frow) - np.log2(fmin)) / (np.log2(fmax) - np.log2(fmin)))[None, :]
    spec_db = np.clip(spec_db + 0.10 * tilt, 0, 1)
    # custom colormap: deep navy → indigo → teal → amber → cream
    stops = np.array([[10, 12, 22], [22, 30, 58], [26, 60, 86], [30, 105, 110],
                      [120, 130, 70], [220, 165, 72], [255, 232, 178]], dtype=np.float32)
    pos = np.linspace(0, 1, len(stops))
    rgb = np.zeros((rows, W, 3), dtype=np.float32)
    val = spec_db.T  # (rows, W)
    for ch in range(3):
        rgb[:, :, ch] = np.interp(val, pos, stops[:, ch])
    img = Image.new('RGB', (W, H), (16, 17, 22))
    img.paste(Image.fromarray(rgb.astype(np.uint8)), (pad_l, y0))
    d = ImageDraw.Draw(img)
    font = load_font(15)
    small = load_font(12)
    # frequency labels
    for f in (50, 100, 250, 500, 1000, 2000, 4000, 8000, 12000):
        yy = y0 + int((math.log(f / fmin) / math.log(fmax / fmin)) * (rows - 1))
        d.line([pad_l, yy, W - pad_r, yy], fill=(70, 74, 86), width=1)
        d.text((6, yy - 7), f'{f if f < 1000 else str(f // 1000) + "k"} Hz', fill=(170, 176, 188), font=small)
    # section markers & labels
    for name, t0, t1 in SECTIONS:
        xa = pad_l + int((t0 / (n / sr)) * (W - pad_l - pad_r))
        d.line([xa, y0, xa, y1], fill=(255, 232, 178), width=1)
        d.text((xa + 6, 12), f'{name}  {t0:5.1f}s', fill=(214, 200, 170), font=font)
        xb = pad_l + int((t1 / (n / sr)) * (W - pad_l - pad_r))
        d.line([xb, y0, xb, y1], fill=(255, 232, 178), width=1)
    for t in range(0, int(n / sr) + 1, 10):
        gx = pad_l + int((t / (n / sr)) * (W - pad_l - pad_r))
        d.text((gx - 8, H - 36), f'{t}s', fill=(160, 168, 182), font=small)
    d.text((pad_l, H - 20), 'log-frequency spectrogram (28 Hz–14 kHz, 78 dB range) · 龙游十一味 BGM',
           fill=(170, 176, 188), font=small)
    img.save(out_path)


def main():
    wav_path = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / 'bgm-longyou.wav'
    stereo, sr = read_wav(wav_path)
    n = stereo.shape[1]
    dur = n / sr
    print(f'file       : {wav_path}  ({wav_path.stat().st_size / 1e6:.2f} MB)')
    print(f'format     : {stereo.shape[0]} ch, {sr} Hz, {dur:.3f} s, 16-bit PCM')
    rms = float(np.sqrt(np.mean(stereo ** 2)))
    peak = float(np.max(np.abs(stereo)))
    print(f'overall    : RMS {db(rms):.2f} dBFS, sample peak {db(peak):.2f} dBFS, crest {db(peak) - db(rms):.2f} dB')
    # loop seam
    n_in = int(0.040 * sr)
    n_out = int(2.20 * sr)
    first = stereo[:, :n_in]
    last = stereo[:, n - n_out:]
    tail = stereo[:, n - int(0.02 * sr):]
    print(f'loop seam  : first 40 ms RMS {db(np.sqrt(np.mean(first ** 2))):.1f} dBFS, '
          f'last 20 ms peak {db(np.max(np.abs(tail))):.1f} dBFS, '
          f'last 2.2 s RMS {db(np.sqrt(np.mean(last ** 2))):.1f} dBFS')
    print(f'             first sample |L|={abs(stereo[0,0]):.6f} |R|={abs(stereo[1,0]):.6f}; '
          f'last sample |L|={abs(stereo[0,-1]):.6f} |R|={abs(stereo[1,-1]):.6f}')
    # DC offset
    print(f'DC offset  : L {np.mean(stereo[0]):+.5f}, R {np.mean(stereo[1]):+.5f}')
    # clipping count
    nclip = int(np.sum(np.abs(stereo) >= 0.999))
    print(f'clipped    : {nclip} samples at |x|>=0.999')
    print('\nsection analysis:')
    secs = {}
    for name, t0, t1 in SECTIONS:
        s = section_spectral(stereo, sr, t0, t1)
        secs[name] = s
        print(f"  {name:5s} {t0:6.2f}-{t1:6.2f}s  RMS {s['rms_dbfs']:6.2f} dBFS  peak {s['peak_dbfs']:6.2f} dBFS  "
              f"centroid {s['centroid_hz']:6.0f} Hz | low {s['low<250']:+5.1f}  mid {s['mid250-2k']:+5.1f}  "
              f"high {s['high2k-6k']:+5.1f}  air {s['air>6k']:+5.1f} dB")
    # 2 s RMS profile: min/max/std within each section
    win, hop = int(2.0 * sr), int(0.5 * sr)
    prof = []
    for i in range(0, n - win + 1, hop):
        prof.append((i / sr + 1.0, db(np.sqrt(np.mean(stereo[:, i:i + win] ** 2)))))
    print('\n2 s RMS window range (dynamics):')
    for name, t0, t1 in SECTIONS:
        vals = [v for (t, v) in prof if t0 <= t <= t1]
        if vals:
            print(f'  {name:5s} min {min(vals):6.1f}  max {max(vals):6.1f}  mean {np.mean(vals):6.1f} dBFS')
    print('\n2 s RMS profile (dBFS):')
    print('  ' + ' '.join(f'{v:.0f}' for (_, v) in prof))
    make_waveform(stereo, sr, HERE / 'bgm-waveform.png')
    make_spectrogram(stereo, sr, HERE / 'bgm-spectrogram.png')
    print(f'\nwrote {HERE / "bgm-waveform.png"} and {HERE / "bgm-spectrogram.png"}')
    summary = dict(duration_s=round(dur, 3), rms_dbfs=round(db(rms), 2), peak_dbfs=round(db(peak), 2),
                   crest_db=round(db(peak) - db(rms), 2), sections=secs,
                   loop_seam=dict(first_40ms_rms_db=round(db(np.sqrt(np.mean(first ** 2))), 2),
                                  last_20ms_peak_db=round(db(np.max(np.abs(tail))), 2),
                                  last_2_2s_rms_db=round(db(np.sqrt(np.mean(last ** 2))), 2)))
    (HERE / 'bgm-analysis.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding='utf-8')


if __name__ == '__main__':
    main()
