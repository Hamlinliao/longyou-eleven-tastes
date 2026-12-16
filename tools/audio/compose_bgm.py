#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
compose_bgm.py — 龙游十一味 · 原创主题音乐《龙游拾味》 / "Longyou, Eleven Tastes"
================================================================================
A self-contained, pure-Python (numpy + wave + stdlib) synthesiser and composer
for the site's looping background music.  An ORIGINAL composition: no existing
melody is quoted or reproduced.  Mood: warm, unhurried Eastern documentary
score — xiao/dizi, erhu, guzheng/pipa, felt piano, warm string ensemble,
restrained sub bass, sparse hand percussion.

  Key / mode : D major (D E F# A B pentatonic melody; Dadd9 / Bm7 / Gadd9 /
               Asus4→A / Em7 harmony)
  Tempo      : 64 BPM, 4/4 (outro ritardando 63 → 61 → 58 BPM)
  Form       : Intro 3 bars | A 8 | B 8 | A' 8 | Outro 3  = 30 bars ≈ 113.13 s
  Loop       : starts and ends on D; final bar rings out and fades to silence
               over the last 2.2 s (click-free loop point), 40 ms fade-in.

Usage:
    python3 tools/audio/compose_bgm.py \
        --out tools/audio/bgm-longyou.wav \
        --stats-json tools/audio/bgm-stats.json

Only numpy + Python stdlib are required.  The WAV is a 16-bit stereo 44.1 kHz
master; M4A/MP3 are encoded from it with afconvert / ffmpeg (see docs).
"""

from __future__ import annotations

import argparse
import json
import math
import time
import wave
from collections import defaultdict
from pathlib import Path

import numpy as np

# ----------------------------------------------------------------------------
# Global constants
# ----------------------------------------------------------------------------
SR = 44100
SEED = 20261215
BARS = 30
FADE_IN = 0.040          # s, click guard
FADE_OUT = 2.20          # s, final ring-out to exact silence (loop safety)
TARGET_RMS_DB = -14.0    # overall RMS target (dBFS)
PEAK_CEIL_DB = -1.60     # soft-limiter ceiling (sample domain); true peak stays <= -1.0 dBTP
AIR_SHELF_DB = 8.0       # master high-shelf: warms the mix, then opens the 3 kHz+ air band
AIR_SHELF_FC = 3000.0    # shelf half-gain frequency (Hz)

BAR_BPM = {b: 64.0 for b in range(1, 28)}
BAR_BPM.update({28: 63.0, 29: 61.0, 30: 58.0})   # gentle outro ritardando

# bar start times (1-indexed bars 1..BARS; BAR_START[BARS+1] = total length)
BAR_START = {1: 0.0}
for _b in range(1, BARS + 1):
    BAR_START[_b + 1] = BAR_START[_b] + 4.0 * 60.0 / BAR_BPM[_b]
TOTAL = BAR_START[BARS + 1]
N_TOTAL = int(round(TOTAL * SR))


def beat_sec(bar: int) -> float:
    return 60.0 / BAR_BPM[bar]


def t_of(bar: int, beat: float) -> float:
    """Absolute time (s) of (bar, beat) where bar is 1-indexed, beat 0..4."""
    return BAR_START[bar] + beat * beat_sec(bar)


PITCH_CLASS = {'C': 0, 'C#': 1, 'D': 2, 'D#': 3, 'E': 4, 'F': 5, 'F#': 6,
               'G': 7, 'G#': 8, 'A': 9, 'A#': 10, 'B': 11}


def n(name: str) -> int:
    """Note name -> MIDI number (e.g. 'D5' -> 74, 'F#4' -> 66)."""
    name = name.strip()
    if len(name) >= 2 and name[1] in '#b':
        pc, octv = PITCH_CLASS[name[:2]], int(name[2:])
    else:
        pc, octv = PITCH_CLASS[name[0]], int(name[1:])
    return 12 * (octv + 1) + pc


def hz(midi: float) -> float:
    return 440.0 * 2.0 ** ((midi - 69.0) / 12.0)


# ----------------------------------------------------------------------------
# Small DSP helpers
# ----------------------------------------------------------------------------
def asr_env(n: int, attack: float, release: float, sr: int = SR) -> np.ndarray:
    """Raised-cosine attack / flat sustain / raised-cosine release."""
    env = np.ones(n, dtype=np.float64)
    na = int(round(attack * sr))
    nr = int(round(release * sr))
    if na + nr > n:
        na = nr = max(1, n // 2)
    na = min(na, n)
    nr = min(nr, n)
    if na > 1:
        env[:na] = 0.5 - 0.5 * np.cos(np.pi * np.arange(na) / na)
    if nr > 1:
        env[n - nr:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(nr) / nr)
    return env


def smoothstep(x: np.ndarray) -> np.ndarray:
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3.0 - 2.0 * x)


def fft_filter(x: np.ndarray, lpf: float | None = None, lpf_order: int = 2,
               hpf: float | None = None, hpf_order: int = 2,
               peaks=None, shelf=None, sr: int = SR) -> np.ndarray:
    """Zero-phase FFT domain filter (magnitude only).  Fast and vectorised."""
    n = len(x)
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(n, 1.0 / sr)
    fs = np.maximum(f, 1e-3)
    H = np.ones(len(f), dtype=np.float64)
    if lpf is not None:
        H /= np.sqrt(1.0 + (fs / lpf) ** (2 * lpf_order))
    if hpf is not None:
        H *= 1.0 - 1.0 / np.sqrt(1.0 + (fs / hpf) ** (2 * hpf_order))
    if peaks:
        for fc, bw, g in peaks:
            H *= 1.0 + g * np.exp(-0.5 * ((f - fc) / bw) ** 2)
    if shelf:
        # smooth high shelf: 0 dB at DC, +gdb at high frequencies, half gain at fc
        fc, gdb = shelf
        H *= 10.0 ** ((gdb / 20.0) * (f * f) / (f * f + fc * fc))
    return np.fft.irfft(X * H, n)


def bandnoise(n: int, lo: float, hi: float, rng: np.random.Generator,
              order: int = 2, sr: int = SR) -> np.ndarray:
    """Unit-RMS band-limited noise."""
    x = rng.standard_normal(n)
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(n, 1.0 / sr)
    fs = np.maximum(f, 1e-3)
    H = np.ones(len(f), dtype=np.float64)
    if lo:
        H *= 1.0 / np.sqrt(1.0 + (lo / fs) ** (2 * order))
    if hi:
        H /= np.sqrt(1.0 + (fs / hi) ** (2 * order))
    y = np.fft.irfft(X * H, n)
    s = float(np.std(y))
    return y / (s + 1e-12)


def pan_gains(pan: float):
    pan = float(np.clip(pan, -1.0, 1.0))
    a = (pan + 1.0) * math.pi * 0.25
    return math.cos(a), math.sin(a)


# Bus balance table (linear gain applied at mix-down, on top of the instrument
# velocities written in the arrangement).  Tuned against the measured bus RMS
# of a first render so that: strings bed ~ -16.5 dBFS, leads ~ -17, bass ~ -18.5,
# piano/guzheng ~ -17/-19, percussion well below but clearly present.
BUS_GAIN = {
    'strings_low': 1.78, 'strings_mid': 1.60, 'strings_high': 2.54,
    'strings_line': 3.20, 'flute': 0.81, 'erhu': 0.95, 'bass': 1.82,
    'piano': 3.40, 'guzheng': 4.80, 'pipa': 8.00,
    'drum': 4.80, 'shaker': 8.00, 'tick': 5.60, 'swell': 4.20,
    'shimmer': 2.00, 'air': 1.30,
}


def norm_rms(x: np.ndarray, target: float = 1.0) -> np.ndarray:
    r = float(np.sqrt(np.mean(np.square(x)))) + 1e-12
    return x * (target / r)


def norm_peak(x: np.ndarray, target: float = 1.0) -> np.ndarray:
    p = float(np.max(np.abs(x))) + 1e-12
    return x * (target / p)


def midi_curve_to_phase(f0: float, semis_offset: np.ndarray, n: int) -> np.ndarray:
    f = f0 * np.power(2.0, semis_offset / 12.0)
    return 2.0 * np.pi * np.cumsum(f) / SR


# ----------------------------------------------------------------------------
# Mix bus
# ----------------------------------------------------------------------------
class Mix:
    def __init__(self, n: int):
        self.n = n
        self.dry = np.zeros((2, n), dtype=np.float64)
        self.rev = np.zeros((2, n), dtype=np.float64)
        self.dly = np.zeros((2, n), dtype=np.float64)
        self.bus_energy = defaultdict(float)
        self.bus_peak = defaultdict(float)

    def add(self, sig: np.ndarray, t: float, pan: float = 0.0, gain: float = 1.0,
            rev: float = 0.0, dly: float = 0.0, bus: str = 'misc') -> None:
        gain = gain * BUS_GAIN.get(bus, 1.0)
        if sig.ndim == 1:
            gl, gr = pan_gains(pan)
            L = sig * gl
            R = sig * gr
        else:
            L, R = sig[0], sig[1]
        i0 = int(round(t * SR))
        if i0 < 0:
            cut = -i0
            L = L[cut:]
            R = R[cut:]
            i0 = 0
        n = min(len(L), self.n - i0)
        if n <= 0:
            return
        L = L[:n] * gain
        R = R[:n] * gain
        self.dry[0, i0:i0 + n] += L
        self.dry[1, i0:i0 + n] += R
        if rev:
            self.rev[0, i0:i0 + n] += L * rev
            self.rev[1, i0:i0 + n] += R * rev
        if dly:
            self.dly[0, i0:i0 + n] += L * dly
            self.dly[1, i0:i0 + n] += R * dly
        e = 0.5 * float(np.dot(L, L) + np.dot(R, R))
        p = float(max(np.max(np.abs(L)), np.max(np.abs(R))))
        self.bus_energy[bus] += e
        if p > self.bus_peak[bus]:
            self.bus_peak[bus] = p


# ----------------------------------------------------------------------------
# Instruments
# ----------------------------------------------------------------------------
def synth_string_note(midi: float, dur: float, amp: float, rng: np.random.Generator,
                      attack: float = 0.6, release: float = 1.0,
                      cutoff: float = 1900.0, hpf: float = 120.0,
                      voices: int = 5, detune_cents: float = 7.0,
                      vib_semitones: float = 0.16, pan_center: float = 0.0,
                      pan_width: float = 0.55, swell: float = 0.15) -> np.ndarray:
    """Warm bowed-string ensemble note (detuned saw+triangle voices, slow env)."""
    n = int(dur * SR)
    if n < 64:
        return np.zeros((2, 0))
    t = np.arange(n, dtype=np.float64) / SR
    f0 = hz(midi)
    outL = np.zeros(n)
    outR = np.zeros(n)
    for _v in range(voices):
        det = rng.normal(0.0, detune_cents)            # cents
        rate = rng.uniform(4.1, 5.2)
        vd = vib_semitones * rng.uniform(0.55, 1.25)   # semitones (peak)
        p0 = rng.uniform(0.0, 2.0 * np.pi)
        ramp = np.clip((t - 0.22) / 0.75, 0.0, 1.0)
        vib = vd * (0.30 + 0.70 * ramp) * np.sin(2.0 * np.pi * rate * t + p0)
        drift = 0.035 * np.sin(2.0 * np.pi * rng.uniform(0.10, 0.30) * t + rng.uniform(0.0, 6.283))
        semis = det / 100.0 + vib + drift
        f = f0 * np.power(2.0, semis / 12.0)
        ph = 2.0 * np.pi * np.cumsum(f) / SR + rng.uniform(0.0, 6.283)
        cyc = ph / (2.0 * np.pi)
        frac = cyc - np.floor(cyc)
        saw = 2.0 * frac - 1.0
        tri = 4.0 * np.abs(frac - 0.5) - 1.0
        w = 0.78 * saw + 0.30 * tri + 0.12 * np.sin(ph)
        pan = float(np.clip(pan_center + rng.uniform(-1.0, 1.0) * pan_width, -1.0, 1.0))
        gl, gr = pan_gains(pan)
        outL += w * gl
        outR += w * gr
    inv = 1.0 / math.sqrt(voices)
    outL = fft_filter(outL * inv, lpf=cutoff, lpf_order=2, hpf=hpf, hpf_order=2)
    outR = fft_filter(outR * inv, lpf=cutoff, lpf_order=2, hpf=hpf, hpf_order=2)
    env = asr_env(n, attack, release)
    if swell:
        u = np.clip(t / dur, 0.0, 1.0)
        env *= (1.0 - swell) + swell * np.sin(np.pi * u) ** 1.5
    mono_mix = 0.5 * (outL + outR)
    r = float(np.sqrt(np.mean(np.square(mono_mix[::4])))) + 1e-12
    g = amp / r
    return np.stack([outL, outR]) * (env * g)


def synth_string_line(midi: float, dur: float, amp: float, rng: np.random.Generator,
                      attack: float = 0.14, release: float = 0.36,
                      cutoff: float = 2150.0, pan_center: float = 0.10,
                      pan_width: float = 0.34, voices: int = 4,
                      vib_semitones: float = 0.21) -> np.ndarray:
    """Small string section playing a legato melodic line (violin/viola)."""
    return synth_string_note(midi, dur, amp, rng, attack=attack, release=release,
                             cutoff=cutoff, hpf=180.0, voices=voices,
                             detune_cents=5.0, vib_semitones=vib_semitones,
                             pan_center=pan_center, pan_width=pan_width,
                             swell=0.06)


def synth_flute(midi: float, dur: float, amp: float, rng: np.random.Generator,
                from_off: float | None = None, vel: float = 0.85,
                vib: float = 0.16, breath: float = 1.0, attack: float = 0.080,
                release: float = 0.22, bright: float = 1.0) -> np.ndarray:
    """Warm xiao / dizi-like bamboo flute: sine+harmonics, breath noise, vibrato."""
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f0 = hz(midi)
    semis = np.zeros(n)
    if from_off:
        semis += float(from_off) * np.exp(-t / 0.045)
    rate = rng.uniform(4.8, 5.5)
    vd = vib * rng.uniform(0.82, 1.18)
    ramp = np.clip((t - 0.30) / 0.55, 0.0, 1.0)
    if dur < 0.95:
        ramp = ramp * 0.55
    vph = 2.0 * np.pi * rate * t + rng.uniform(0.0, 6.283)
    semis += vd * ramp * np.sin(vph)
    semis += 0.022 * np.sin(2.0 * np.pi * rng.uniform(0.18, 0.42) * t + rng.uniform(0.0, 6.283))
    f = f0 * np.power(2.0, semis / 12.0)
    ph = 2.0 * np.pi * np.cumsum(f) / SR
    harm = (1.00, 0.34, 0.13, 0.055, 0.022, 0.009)
    sig = np.zeros(n)
    for k, a in enumerate(harm, start=1):
        if k * f0 > 6500.0:
            break
        sig += a * np.sin(k * ph + 0.25 * k + 0.15 * rng.uniform(-1, 1))
    env = asr_env(n, attack, release)
    u = np.clip(t / dur, 0.0, 1.0)
    env *= 0.90 + 0.10 * np.sin(np.pi * u)
    env *= 1.0 + 0.07 * ramp * np.sin(vph + 0.5)             # tied amplitude vibrato
    sig = sig * env
    # breath: steady air + soft chiff at the onset
    nz = bandnoise(n, 900.0, 5200.0, rng)
    nz_low = bandnoise(n, 280.0, 1100.0, rng)
    chiff = 0.10 + 0.34 * np.exp(-t / 0.038)
    sig += (nz * chiff * 0.15 + nz_low * 0.05) * env * breath
    sig = fft_filter(sig, lpf=4100.0 + 500.0 * bright, lpf_order=2,
                     hpf=210.0, hpf_order=2)
    g = 0.56 + 0.44 * vel
    return norm_rms(sig) * (amp * g)


def synth_erhu(midi: float, dur: float, amp: float, rng: np.random.Generator,
               from_off: float | None = None, vel: float = 0.85,
               vib: float = 0.26, attack: float = 0.11, release: float = 0.24) -> np.ndarray:
    """Erhu / zhonghu-like expressive bowed lead: formant-coloured additive saw,
    delayed vibrato, portamento scoops, rosiny bow noise."""
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f0 = hz(midi)
    semis = np.zeros(n)
    if from_off:
        semis += float(from_off) * np.exp(-t / 0.075)
    rate = rng.uniform(5.3, 6.1)
    vd = vib * rng.uniform(0.82, 1.18)
    ramp = np.clip((t - 0.16) / 0.45, 0.0, 1.0)
    if dur < 0.85:
        ramp = ramp * 0.6
    vph = 2.0 * np.pi * rate * t + rng.uniform(0.0, 6.283)
    semis += vd * ramp * np.sin(vph)
    semis += 0.028 * np.sin(2.0 * np.pi * rng.uniform(0.18, 0.5) * t + rng.uniform(0.0, 6.283))
    f = f0 * np.power(2.0, semis / 12.0)
    ph = 2.0 * np.pi * np.cumsum(f) / SR
    K = int(min(26, 4600.0 / f0))
    sig = np.zeros(n)
    for k in range(1, K + 1):
        fk = k * f0
        g = (1.0
             + 1.25 * math.exp(-0.5 * ((fk - 680.0) / 380.0) ** 2)
             + 0.90 * math.exp(-0.5 * ((fk - 1450.0) / 480.0) ** 2)
             + 0.45 * math.exp(-0.5 * ((fk - 2750.0) / 700.0) ** 2))
        a = g / (k ** 0.95)
        sig += a * np.sin(k * ph + 0.35 * k + 0.10 * rng.uniform(-1, 1))
    env = asr_env(n, attack, release)
    u = np.clip(t / dur, 0.0, 1.0)
    env *= 0.88 + 0.12 * np.sin(np.pi * u)
    env *= 1.0 + 0.09 * ramp * np.sin(vph + 0.6)
    sig = sig * env
    # bow noise + slight rosin roughness
    nz = bandnoise(n, 1500.0, 5000.0, rng)
    sig += nz * env * 0.055
    sig = fft_filter(sig, lpf=4700.0, lpf_order=2, hpf=190.0, hpf_order=2)
    g = 0.56 + 0.44 * vel
    return norm_rms(sig) * (amp * g)


def synth_bass(midi: float, dur: float, amp: float, rng: np.random.Generator,
               attack: float = 0.045, release: float = 0.40) -> np.ndarray:
    """Warm restrained sub bass: fundamental + a little 2nd/3rd harmonic, soft saturation."""
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f0 = hz(midi)
    ph = 2.0 * np.pi * f0 * t
    sig = (np.sin(ph) + 0.34 * np.sin(2.0 * ph + 0.3) + 0.11 * np.sin(3.0 * ph + 0.8)
           + 0.045 * np.sin(4.0 * ph + 1.1))
    sig = np.tanh(1.15 * sig) / 1.15
    sig = fft_filter(sig, lpf=420.0, lpf_order=2, hpf=30.0, hpf_order=2)
    env = asr_env(n, attack, release)
    env *= 0.88 + 0.12 * np.exp(-t / 0.6)
    return norm_rms(sig) * env * amp


def synth_piano(midi: float, dur: float, amp: float, rng: np.random.Generator,
                vel: float = 0.75, bright: float = 0.6) -> np.ndarray:
    """Soft felt piano / celesta-like note: inharmonic additive partials, soft hammer."""
    f0 = hz(midi)
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    tau1 = float(np.clip(2.5 * (261.6 / f0) ** 0.42, 0.9, 4.2))
    B = 0.0009 * (f0 / 261.6) ** 0.6
    K = int(min(14, 5200.0 / f0))
    sig = np.zeros(n)
    for k in range(1, K + 1):
        fk = k * f0 * math.sqrt(1.0 + B * k * k)
        if fk > 6200.0:
            break
        roll = math.exp(-0.13 * (k - 1) * (1.35 - bright))
        ak = (1.0 / (k ** (1.55 + 0.55 * (1.0 - vel)))) * roll
        ak *= rng.uniform(0.85, 1.15)
        tau = tau1 / (1.0 + 0.52 * (k - 1))
        env_k = np.exp(-t / tau)
        ph1 = 2.0 * np.pi * fk * t + rng.uniform(0.0, 6.283)
        ph2 = 2.0 * np.pi * fk * 1.0007 * t + rng.uniform(0.0, 6.283)
        partial = 0.62 * np.sin(ph1) + 0.38 * np.sin(ph2)
        sig += ak * env_k * partial
    # felt hammer thump + key noise
    thump = bandnoise(n, 120.0, 900.0, rng) * np.exp(-t / 0.022) * 0.09
    sig = sig + thump
    # soft attack (3-6 ms), tiny fade at the very end
    env = np.ones(n)
    na = max(2, int(0.0045 * SR))
    env[:na] = 0.5 - 0.5 * np.cos(np.pi * np.arange(na) / na)
    nr = max(2, int(0.14 * SR))
    if nr < n:
        env[n - nr:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(nr) / nr)
    sig = fft_filter(sig, lpf=2800.0 + 1800.0 * vel * bright, lpf_order=2,
                     hpf=52.0, hpf_order=2)
    sig = norm_peak(sig) * env
    return sig * amp * (0.55 + 0.45 * vel)


def synth_pluck(midi: float, dur: float, amp: float, rng: np.random.Generator,
                kind: str = 'guzheng', vel: float = 0.8) -> np.ndarray:
    """Guzheng / pipa-like plucked string: modal additive partials with per-partial
    decay, pluck-position comb, inharmonicity, pick noise and a hint of body."""
    f0 = hz(midi) * 2.0 ** (rng.uniform(-5.0, 5.0) / 1200.0)
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    if kind == 'pipa':
        tau1 = float(np.clip(0.95 * (261.6 / f0) ** 0.36, 0.38, 1.55))
        cutoff = 7800.0
        pos = 0.22
        decay_slope = 0.30
        h_exp = 0.82
        pick_gain = 0.34
    else:  # guzheng
        tau1 = float(np.clip(2.05 * (261.6 / f0) ** 0.38, 0.85, 3.4))
        cutoff = 6300.0
        pos = 0.17
        decay_slope = 0.22
        h_exp = 0.90
        pick_gain = 0.26
    B = 1.6e-4
    K = int(min(26, cutoff / f0))
    sig = np.zeros(n)
    for k in range(1, K + 1):
        fk = k * f0 * math.sqrt(1.0 + B * k * k)
        if fk > cutoff * 1.15:
            break
        comb = abs(math.sin(math.pi * k * pos)) + 0.10
        ak = comb / (k ** h_exp) * rng.uniform(0.86, 1.14)
        tau = tau1 / (1.0 + decay_slope * (k - 1))
        sig += ak * np.exp(-t / tau) * np.sin(2.0 * np.pi * fk * t + rng.uniform(0.0, 6.283))
    # pick transient + body resonance
    pick = bandnoise(n, 1400.0, 6500.0, rng) * np.exp(-t / 0.011) * pick_gain
    body = np.sin(2.0 * np.pi * (f0 * 0.5) * t) * np.exp(-t / 0.10) * 0.07
    sig = sig + pick + body
    env = np.ones(n)
    na = max(2, int(0.0022 * SR))
    env[:na] = 0.5 - 0.5 * np.cos(np.pi * np.arange(na) / na)
    nr = max(2, int(0.16 * SR))
    if nr < n:
        env[n - nr:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(nr) / nr)
    sig = fft_filter(sig, lpf=cutoff, lpf_order=2, hpf=130.0, hpf_order=2)
    sig = norm_peak(sig) * env
    return sig * amp * (0.55 + 0.45 * vel)


def synth_frame_drum(rng: np.random.Generator, amp: float = 0.25, pitch: float = 1.0) -> np.ndarray:
    """Soft hand-played frame drum / low thump (no click, gentle pitch drop)."""
    n = int(1.05 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    f_hi = 94.0 * pitch
    f_lo = 54.0 * pitch
    f = f_lo + (f_hi - f_lo) * np.exp(-t / 0.050)
    ph = 2.0 * np.pi * np.cumsum(f) / SR
    body = np.sin(ph) * np.exp(-t / 0.30) + 0.32 * np.sin(2.0 * ph + 0.4) * np.exp(-t / 0.16)
    skin = bandnoise(n, 110.0, 950.0, rng) * np.exp(-t / 0.035) * 0.30
    atk = 1.0 - np.exp(-t / 0.007)
    sig = (body + skin) * atk
    nr = int(0.22 * SR)
    sig[n - nr:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(nr) / nr)
    sig = fft_filter(sig, lpf=380.0, lpf_order=2, hpf=40.0, hpf_order=2)
    return norm_peak(sig) * amp


def synth_wood_tick(rng: np.random.Generator, amp: float = 0.08, pitch: float = 1.0) -> np.ndarray:
    """Soft wooden tick / clapper: very short resonant damped partials."""
    n = int(0.22 * SR)
    t = np.arange(n, dtype=np.float64) / SR
    sig = (0.60 * np.sin(2.0 * np.pi * 1010.0 * pitch * t) * np.exp(-t / 0.012)
           + 0.40 * np.sin(2.0 * np.pi * 1530.0 * pitch * t + 0.4) * np.exp(-t / 0.008)
           + 0.26 * np.sin(2.0 * np.pi * 2280.0 * pitch * t + 1.0) * np.exp(-t / 0.0055))
    sig += bandnoise(n, 1500.0, 6500.0, rng) * np.exp(-t / 0.0042) * 0.45
    atk = 1.0 - np.exp(-t / 0.0013)
    sig *= atk
    nr = int(0.05 * SR)
    sig[n - nr:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(nr) / nr)
    return norm_peak(sig) * amp


def synth_shaker(rng: np.random.Generator, amp: float = 0.07, dur: float = 0.20,
                 bright: float = 1.0) -> np.ndarray:
    """Soft brush shaker: band-limited noise, slow-ish attack, quick decay."""
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    env = (1.0 - np.exp(-t / 0.016)) * np.exp(-t / (0.058 + 0.012 * bright))
    nz = bandnoise(n, 3000.0, 8000.0 + 1800.0 * bright, rng)
    nz2 = bandnoise(n, 1100.0, 3000.0, rng) * 0.35
    sig = (nz + nz2) * env
    nr = int(0.05 * SR)
    sig[n - nr:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(nr) / nr)
    return norm_peak(sig) * amp


def synth_cymbal_swell(rng: np.random.Generator, dur: float = 3.2,
                       amp: float = 0.08, peak_frac: float = 0.68) -> np.ndarray:
    """Very soft cymbal/air swell: noise pad that rises to a peak then blooms away."""
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    tp = dur * peak_frac
    env = np.where(t < tp, (t / tp) ** 2.4, np.exp(-(t - tp) / 0.85))
    env[:int(0.05 * SR)] *= np.linspace(0.0, 1.0, int(0.05 * SR))
    nr = int(0.4 * SR)
    env[n - nr:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(nr) / nr)
    nz = bandnoise(n, 3000.0, 9500.0, rng) + 0.45 * bandnoise(n, 4800.0, 12000.0, rng)
    nz *= 0.75 + 0.25 * np.sin(2.0 * np.pi * 0.7 * t + 1.0)
    sig = nz * env
    sig = fft_filter(sig, lpf=11000.0, lpf_order=2, hpf=2400.0, hpf_order=2)
    return norm_peak(sig) * amp


def synth_shimmer(notes, dur: float, amp: float, rng: np.random.Generator,
                  attack: float = 1.3, release: float = 1.7) -> np.ndarray:
    """Very gentle high string-harmonic / airy pad (stereo)."""
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float64) / SR
    outL = np.zeros(n)
    outR = np.zeros(n)
    for midi in notes:
        f = hz(midi)
        for det in (-5.0, 0.0, 6.0):
            fd = f * 2.0 ** (det / 1200.0)
            ph = 2.0 * np.pi * fd * t + rng.uniform(0.0, 6.283)
            w = np.sin(ph) + 0.22 * np.sin(2.0 * ph + 0.7) + 0.07 * np.sin(3.0 * ph + 1.2)
            w *= 0.8 + 0.2 * np.sin(2.0 * np.pi * rng.uniform(0.08, 0.2) * t + rng.uniform(0.0, 6.283))
            pan = rng.uniform(-0.7, 0.7)
            gl, gr = pan_gains(pan)
            outL += w * gl
            outR += w * gr
    env = asr_env(n, attack, release)
    env *= 0.75 + 0.25 * np.sin(np.pi * np.clip(t / dur, 0.0, 1.0))
    out = np.stack([outL, outR]) * env
    r = float(np.sqrt(np.mean(0.5 * (out[0] ** 2 + out[1] ** 2)))) + 1e-12
    return out * (amp / r)


# ----------------------------------------------------------------------------
# Reverb / delay / master
# ----------------------------------------------------------------------------
def make_ir(rng: np.random.Generator, dur: float = 3.1, decay: float = 0.62,
            predelay: float = 0.024, sr: int = SR) -> np.ndarray:
    """Stereo hall impulse response: decaying band-split noise + sparse early reflections."""
    n = int(dur * sr)
    t = np.arange(n, dtype=np.float64) / sr
    pd = int(predelay * sr)
    ir = np.zeros((2, n))
    for ch in range(2):
        low = bandnoise(n, 140.0, 2400.0, rng, order=2)
        high = bandnoise(n, 2400.0, 8500.0, rng, order=2)
        body = low * np.exp(-t / decay) + 0.62 * high * np.exp(-t / (decay * 0.42))
        # diffuse build-up over the first 30 ms
        body *= 1.0 - np.exp(-t / 0.022)
        # early reflections
        for k in range(9):
            d = int((0.009 + 0.0115 * k + rng.uniform(0.0, 0.007)) * sr)
            if d < n - 8:
                body[d:d + 8] += rng.uniform(0.25, 0.65) * ((-1) ** k) * np.hanning(8)
        body = fft_filter(body, lpf=7200.0, lpf_order=1, hpf=220.0, hpf_order=2)
        body = np.concatenate([np.zeros(pd), body[:n - pd]])
        # fade the very end
        nr = int(0.35 * sr)
        body[n - nr:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(nr) / nr)
        e = float(np.sqrt(np.sum(body ** 2))) + 1e-12
        ir[ch] = body / e          # unit energy
    return ir


def convolve_reverb(send: np.ndarray, ir: np.ndarray) -> np.ndarray:
    n_out = send.shape[1]
    n_ir = ir.shape[1]
    n_fft = 1 << int(math.ceil(math.log2(n_out + n_ir - 1)))
    out = np.zeros((2, n_out))
    for ch in range(2):
        S = np.fft.rfft(send[ch], n_fft)
        I = np.fft.rfft(ir[ch], n_fft)
        y = np.fft.irfft(S * I, n_fft)
        out[ch] = y[:n_out]
    return out


def pingpong_delay(send: np.ndarray, delay_s: float, fb: float = 0.34,
                   taps: int = 5) -> np.ndarray:
    n = send.shape[1]
    d = int(round(delay_s * SR))
    mono = 0.5 * (send[0] + send[1])
    out = np.zeros((2, n))
    for i in range(1, taps + 1):
        g = fb ** (i - 1)
        shift = i * d
        if shift >= n:
            break
        seg = np.zeros(n)
        seg[shift:] = mono[:n - shift]
        out[i % 2] += g * seg
        out[1 - i % 2] += 0.16 * g * seg
    for ch in range(2):
        out[ch] = fft_filter(out[ch], lpf=2600.0, lpf_order=2, hpf=260.0, hpf_order=2)
    return out


def true_peak_db(stereo: np.ndarray, oversample: int = 4) -> float:
    """Inter-sample peak estimate via FFT oversampling."""
    tp = 0.0
    for ch in range(stereo.shape[0]):
        x = stereo[ch]
        n = len(x)
        X = np.fft.rfft(x)
        Y = np.zeros(n * oversample // 2 + 1, dtype=np.complex128)
        Y[:len(X)] = X
        y = np.fft.irfft(Y, n * oversample) * oversample
        tp = max(tp, float(np.max(np.abs(y))))
    return 20.0 * math.log10(max(tp, 1e-12))


def soft_limit(x: np.ndarray, ceiling: float, knee: float = 0.72) -> np.ndarray:
    """Transparent soft-knee limiter: untouched below knee*ceiling, tanh above."""
    thr = knee * ceiling
    a = np.abs(x)
    over = a > thr
    if not np.any(over):
        return x
    y = x.copy()
    span = ceiling - thr
    y[over] = np.sign(x[over]) * (thr + span * np.tanh((a[over] - thr) / span))
    return y


def master(dry: np.ndarray, rev: np.ndarray, dly: np.ndarray,
           ir: np.ndarray, wet_gain: float = 0.62, dly_gain: float = 0.55,
           target_rms_db: float = TARGET_RMS_DB,
           ceiling_db: float = PEAK_CEIL_DB) -> np.ndarray:
    """Reverb / delay returns, high-pass, fades, loudness normalisation, limiter."""
    t0 = time.time()
    wet = convolve_reverb(rev, ir) * wet_gain
    echo = pingpong_delay(dly, 0.75 * 60.0 / 64.0) * dly_gain
    x = dry + wet + echo
    for ch in range(2):
        x[ch] = fft_filter(x[ch], hpf=28.0, hpf_order=2,
                           shelf=(AIR_SHELF_FC, AIR_SHELF_DB))
    # fades (click-free loop point)
    n = x.shape[1]
    n_in = int(FADE_IN * SR)
    x[:, :n_in] *= (0.5 - 0.5 * np.cos(np.pi * np.arange(n_in) / n_in))
    n_out = int(FADE_OUT * SR)
    fo = 0.5 + 0.5 * np.cos(np.pi * np.arange(n_out) / n_out)
    fo = fo ** 1.25
    x[:, n - n_out:] *= fo
    x[:, n - 64:] *= np.linspace(1.0, 0.0, 64)
    print(f'  [master] reverb+delay+mix {time.time() - t0:.1f}s')
    # loudness normalisation with gentle peak limiting
    target = 10.0 ** (target_rms_db / 20.0)
    ceiling = 10.0 ** (ceiling_db / 20.0)
    for it in range(6):
        rms = float(np.sqrt(np.mean(x ** 2))) + 1e-12
        x *= target / rms
        before = float(np.max(np.abs(x)))
        x = soft_limit(x, ceiling)
        after = float(np.max(np.abs(x)))
        if after < ceiling * 0.995 and before <= ceiling * 1.001:
            break
    return x


# ----------------------------------------------------------------------------
# Musical material — original composition
# ============================================================================
# Harmony: 30 bars, D major.  'Asus' = Asus4 (A D E), 'A' = A major (A C# E).
# Chord split bars: [(start_beat, end_beat, chord), ...]
TIMELINE = {
    1: 'Dadd9', 2: 'Bm7', 3: 'Gadd9',
    4: 'Dadd9', 5: 'Bm7', 6: 'Gadd9', 7: [(0.0, 2.0, 'Asus'), (2.0, 4.0, 'A')],
    8: 'Dadd9', 9: 'Gadd9', 10: 'Em7', 11: [(0.0, 2.0, 'Asus'), (2.0, 4.0, 'A')],
    12: 'Bm7', 13: 'Gadd9', 14: 'Dadd9', 15: [(0.0, 2.0, 'Asus'), (2.0, 4.0, 'A')],
    16: 'Bm7', 17: 'Gadd9', 18: 'Em7', 19: [(0.0, 2.0, 'Asus'), (2.0, 4.0, 'A')],
    20: 'Dadd9', 21: 'Bm7', 22: 'Gadd9', 23: [(0.0, 2.0, 'Asus'), (2.0, 4.0, 'A')],
    24: 'Dadd9', 25: 'Gadd9', 26: 'Em7', 27: [(0.0, 2.0, 'Asus'), (2.0, 4.0, 'A')],
    28: 'Dadd9', 29: 'Gadd9', 30: 'Dadd9',
}

# String-ensemble voicings  (low = cello, mid = viola, high = violin)
CHORD = {
    'Dadd9': dict(bass=38, low=[38, 45], mid=[50, 57, 64, 66], high=[69, 74],
                  pluck=['D4', 'A4', 'D5', 'E5', 'F#5', 'A5', 'D6']),
    'Bm7':   dict(bass=35, low=[35, 42], mid=[54, 59, 62, 69], high=[71, 74],
                  pluck=['B3', 'F#4', 'B4', 'D5', 'F#5', 'A5', 'B5']),
    'Gadd9': dict(bass=43, low=[43, 50], mid=[55, 59, 62, 69], high=[71, 74],
                  pluck=['G3', 'D4', 'G4', 'A4', 'B4', 'D5', 'G5']),
    'Asus':  dict(bass=33, low=[33, 45], mid=[52, 57, 62, 64], high=[69, 74],
                  pluck=['A3', 'E4', 'A4', 'B4', 'D5', 'E5', 'A5']),
    'A':     dict(bass=33, low=[33, 45], mid=[52, 57, 61, 64], high=[69, 76],
                  pluck=['A3', 'E4', 'A4', 'B4', 'E5', 'A5', 'B5']),
    'Em7':   dict(bass=40, low=[40, 47], mid=[52, 55, 59, 62], high=[71, 74],
                  pluck=['E3', 'B3', 'E4', 'G4', 'B4', 'D5', 'E5']),
}

# section per bar
def section_of(bar: int) -> str:
    if bar <= 3:
        return 'intro'
    if bar <= 11:
        return 'A'
    if bar <= 19:
        return 'B'
    if bar <= 27:
        return 'A2'
    return 'outro'


# ---- Lead melodies ---------------------------------------------------------
# (bar, beat, dur_beats, note, velocity, optional {'from': semitone_offset})
# Main theme (D major pentatonic):  D' E' D' B | A B A F# | E F# A B | A~ E | ...
FLUTE_A = [
    # pickup from the intro
    (3, 3.05, 0.42, 'A4', 0.70), (3, 3.52, 0.40, 'B4', 0.76),
    # phrase 1
    (4, 0.00, 1.50, 'D5', 0.92), (4, 1.50, 0.50, 'E5', 0.80), (4, 2.00, 1.00, 'D5', 0.86), (4, 3.00, 1.00, 'B4', 0.78),
    (5, 0.00, 2.00, 'A4', 0.85), (5, 2.00, 0.50, 'B4', 0.78), (5, 2.50, 0.50, 'A4', 0.74), (5, 3.00, 1.00, 'F#4', 0.70),
    (6, 0.00, 1.00, 'E4', 0.74), (6, 1.00, 1.00, 'F#4', 0.78), (6, 2.00, 1.50, 'A4', 0.88), (6, 3.50, 0.50, 'B4', 0.84),
    (7, 0.00, 2.50, 'A4', 0.82, {'from': 2.0}), (7, 2.50, 1.25, 'E4', 0.68),
    # phrase 2 (a touch higher, then settles on the dominant)
    (8, 0.00, 1.50, 'D5', 0.94), (8, 1.50, 0.50, 'E5', 0.82), (8, 2.00, 1.00, 'D5', 0.88), (8, 3.00, 1.00, 'B4', 0.80),
    (9, 0.00, 1.50, 'A4', 0.86), (9, 1.50, 0.50, 'B4', 0.80), (9, 2.00, 1.00, 'D5', 0.92, {'from': 2.0}), (9, 3.00, 1.00, 'B4', 0.80),
    (10, 0.00, 1.00, 'A4', 0.78), (10, 1.00, 1.00, 'F#4', 0.74), (10, 2.00, 1.50, 'E4', 0.82, {'from': 2.0}), (10, 3.50, 0.50, 'F#4', 0.76),
    (11, 0.00, 2.60, 'A4', 0.84, {'from': 2.0}),
]

# A' — theme returns, fuller, with a small ornament on the second phrase
FLUTE_A2 = [
    (20, 0.00, 1.50, 'D5', 0.96, {'from': 2.0}), (20, 1.50, 0.50, 'E5', 0.84), (20, 2.00, 1.00, 'D5', 0.90), (20, 3.00, 1.00, 'B4', 0.82),
    (21, 0.00, 2.00, 'A4', 0.88), (21, 2.00, 0.50, 'B4', 0.82), (21, 2.50, 0.50, 'A4', 0.78), (21, 3.00, 1.00, 'F#4', 0.74),
    (22, 0.00, 1.00, 'E4', 0.80), (22, 1.00, 1.00, 'F#4', 0.84), (22, 2.00, 1.50, 'A4', 0.92), (22, 3.50, 0.50, 'B4', 0.86),
    (23, 0.00, 2.50, 'A4', 0.88, {'from': 2.0}), (23, 2.50, 1.25, 'E4', 0.74),
    (24, 0.00, 1.50, 'D5', 0.98, {'from': 2.0}), (24, 1.50, 0.50, 'E5', 0.88), (24, 2.00, 1.00, 'D5', 0.94), (24, 3.00, 1.00, 'B4', 0.86),
    (25, 0.00, 1.50, 'A4', 0.90), (25, 1.50, 0.50, 'B4', 0.84), (25, 2.00, 1.00, 'D5', 0.96, {'from': 2.0}), (25, 3.00, 1.00, 'B4', 0.84),
    (26, 0.00, 1.00, 'A4', 0.84), (26, 1.00, 1.00, 'F#4', 0.78), (26, 2.00, 1.50, 'E4', 0.86, {'from': 2.0}), (26, 3.50, 0.50, 'F#4', 0.80),
    (27, 0.00, 2.50, 'A4', 0.88, {'from': 2.0}),
]

FLUTE_OUT = [
    (28, 0.00, 1.50, 'D5', 0.80), (28, 1.50, 0.50, 'E5', 0.72), (28, 2.00, 1.00, 'D5', 0.76), (28, 3.00, 1.00, 'B4', 0.70),
    (29, 0.00, 1.50, 'A4', 0.72), (29, 1.50, 0.50, 'B4', 0.68), (29, 2.00, 1.00, 'A4', 0.70), (29, 3.00, 1.00, 'F#4', 0.66),
    (30, 0.15, 1.90, 'D5', 0.78, {'from': 2.0}),
]

# B — erhu lead, more lift:  B D' E' D' | B A F# | A B D' E' | E' D' B A | ...
ERHU_B = [
    (12, 0.00, 1.50, 'B4', 0.82, {'from': -2.0}), (12, 1.50, 0.50, 'D5', 0.80), (12, 2.00, 1.00, 'E5', 0.90, {'from': 2.0}), (12, 3.00, 1.00, 'D5', 0.84),
    (13, 0.00, 2.00, 'B4', 0.86), (13, 2.00, 1.00, 'A4', 0.78), (13, 3.00, 1.00, 'F#4', 0.74),
    (14, 0.00, 1.50, 'A4', 0.82, {'from': 2.0}), (14, 1.50, 0.50, 'B4', 0.80), (14, 2.00, 1.00, 'D5', 0.88), (14, 3.00, 1.00, 'E5', 0.92, {'from': 2.0}),
    (15, 0.00, 1.50, 'E5', 0.95), (15, 1.50, 0.50, 'D5', 0.85), (15, 2.00, 1.00, 'B4', 0.84), (15, 3.00, 1.00, 'A4', 0.80),
    (16, 0.00, 1.00, 'F#4', 0.80, {'from': 3.0}), (16, 1.00, 1.00, 'A4', 0.82), (16, 2.00, 1.50, 'B4', 0.90), (16, 3.50, 0.50, 'D5', 0.86),
    (17, 0.00, 1.50, 'E5', 0.95, {'from': -2.0}), (17, 1.50, 0.50, 'D5', 0.86), (17, 2.00, 1.00, 'B4', 0.84), (17, 3.00, 1.00, 'A4', 0.80),
    (18, 0.00, 1.50, 'B4', 0.84), (18, 1.50, 0.50, 'A4', 0.78), (18, 2.00, 1.00, 'F#4', 0.78), (18, 3.00, 1.00, 'E4', 0.74),
    (19, 0.00, 2.80, 'A4', 0.86, {'from': 2.0}),
]

# A' — erhu counter-melody (mostly 4ths/5ths/6ths under the flute theme)
ERHU_A2 = [
    (20, 0.00, 2.00, 'A4', 0.72), (20, 2.00, 1.00, 'F#4', 0.68), (20, 3.00, 1.00, 'A4', 0.70),
    (21, 0.00, 2.00, 'F#4', 0.70, {'from': 2.0}), (21, 2.00, 1.00, 'A4', 0.68), (21, 3.00, 1.00, 'B4', 0.72),
    (22, 0.00, 2.00, 'B4', 0.74), (22, 2.00, 2.00, 'D5', 0.76),
    (23, 0.00, 2.00, 'E5', 0.82, {'from': -2.0}), (23, 2.00, 1.00, 'D5', 0.76), (23, 3.00, 1.00, 'A4', 0.70),
    (24, 0.00, 2.00, 'F#4', 0.74), (24, 2.00, 1.00, 'A4', 0.72), (24, 3.00, 1.00, 'B4', 0.76),
    (25, 0.00, 2.00, 'E5', 0.84, {'from': -2.0}), (25, 2.00, 2.00, 'D5', 0.78),
    (26, 0.00, 1.50, 'D5', 0.78, {'from': 2.0}), (26, 1.50, 0.50, 'B4', 0.72), (26, 2.00, 2.00, 'A4', 0.74),
    (27, 0.00, 3.00, 'E5', 0.84, {'from': -2.0}),
]

ERHU_OUT = [
    (28, 0.00, 2.00, 'A4', 0.62), (28, 2.00, 1.80, 'F#4', 0.60),
    (29, 0.00, 2.00, 'D5', 0.64, {'from': -2.0}), (29, 2.00, 1.80, 'B4', 0.60),
    (30, 0.20, 2.00, 'A4', 0.58),
]

# ---- Guzheng / pipa pluck figures ------------------------------------------
GZ_VOICE_BEATS = [0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5]
GZ_PAT = {
    'P1': [0, 2, 4, 2, 3, 4, 5, 2],
    'P2': [0, 1, 3, 4, 2, 3, 5, 1],
    'P3': [0, 2, 3, 5, 4, 2, 3, 1],
    'P4': [0, 3, 4, 2, 1, 2, 4, 3],
    'P5': [0, 2, 5, 4, 3, 2, 1, 2],
    'P6': [0, 2, 4, 3, 5, 4, 2, 1],
}
# bar -> (pattern, amp, mode)   mode: 'full' | 'cut' (stops before gliss)
GZ_BARS = {
    1: ('P1', 0.150, 'full'), 2: ('P2', 0.160, 'full'), 3: ('P3', 0.170, 'cut'),
    4: ('P2', 0.185, 'full'), 5: ('P3', 0.185, 'full'), 6: ('P4', 0.190, 'full'), 7: ('P5', 0.180, 'full'),
    8: ('P6', 0.195, 'full'), 9: ('P2', 0.190, 'full'), 10: ('P3', 0.185, 'full'), 11: ('P4', 0.180, 'cut'),
    12: ('P1', 0.150, 'b1'), 13: ('P2', 0.150, 'b2'), 14: ('P3', 0.155, 'b1'), 15: ('P4', 0.150, 'b2'),
    16: ('P5', 0.160, 'b1'), 17: ('P6', 0.155, 'b2'), 18: ('P1', 0.150, 'b1'), 19: ('P2', 0.150, 'b3'),
    20: ('P1', 0.205, 'full'), 21: ('P2', 0.205, 'full'), 22: ('P3', 0.210, 'full'), 23: ('P4', 0.205, 'full'),
    24: ('P5', 0.215, 'full'), 25: ('P6', 0.210, 'full'), 26: ('P1', 0.205, 'full'), 27: ('P2', 0.195, 'cut'),
    28: ('P3', 0.150, 'out1'), 29: ('P4', 0.145, 'out2'),
}
B_SPARSE_BEATS = {'b1': [0.0, 1.5, 2.0, 3.5], 'b2': [0.0, 1.5, 2.0, 3.25], 'b3': [0.0, 1.5, 2.0]}
OUT_BEATS = {'out1': [0.0, 0.5, 1.5, 2.0, 2.5, 3.5], 'out2': [0.0, 0.5, 1.5, 2.0, 2.5, 3.25]}

# Pipa slightly off the guzheng grid (bar, [(beat, pluck index, vel)])
PIPA_EVENTS = {
    12: [(0.75, 4, 0.72), (2.75, 3, 0.66)],
    13: [(0.75, 4, 0.72), (2.75, 2, 0.66)],
    14: [(0.75, 4, 0.70), (2.75, 3, 0.64)],
    15: [(0.75, 5, 0.72), (2.75, 4, 0.66)],
    16: [(0.75, 4, 0.72), (2.75, 3, 0.66)],
    17: [(0.75, 5, 0.72), (2.75, 2, 0.66)],
    18: [(0.75, 4, 0.70), (2.75, 3, 0.64)],
    19: [(0.75, 4, 0.72), (2.75, 3, 0.68)],
    21: [(1.25, 5, 0.66), (3.25, 3, 0.60)],
    23: [(1.25, 5, 0.68), (3.25, 4, 0.62)],
    25: [(1.25, 5, 0.68), (3.25, 3, 0.62)],
    27: [(1.25, 5, 0.66), (3.25, 3, 0.62)],
}

# Guzheng glissandi: (start_bar, start_beat, end_beat, notes, amp, shape)
# shape: 'up' crescendo, 'down' decrescendo, 'roll' gentle
GLISS = [
    (3, 3.12, 3.94, ['G3', 'A3', 'B3', 'D4', 'E4', 'G4', 'A4', 'B4', 'D5', 'E5', 'G5', 'A5', 'B5', 'D6'], 0.115, 'up'),
    (11, 3.18, 3.96, ['A3', 'B3', 'D4', 'E4', 'A4', 'B4', 'D5', 'E5', 'A5', 'B5', 'D6'], 0.120, 'up'),
    (15, 3.55, 3.98, ['E4', 'A4', 'B4', 'D5'], 0.080, 'up'),
    (19, 3.18, 3.96, ['A3', 'B3', 'D4', 'E4', 'A4', 'B4', 'D5', 'E5', 'A5', 'B5', 'D6'], 0.135, 'up'),
    (23, 3.42, 3.96, ['A4', 'B4', 'D5', 'E5', 'A5'], 0.090, 'up'),
    (27, 3.05, 3.96, ['A5', 'F#5', 'E5', 'D5', 'B4', 'A4', 'F#4', 'E4', 'D4', 'B3', 'A3', 'D3'], 0.120, 'down'),
    (30, 0.22, 0.86, ['D3', 'A3', 'D4', 'F#4', 'A4', 'D5', 'F#5', 'A5'], 0.125, 'roll'),
]

# ---- Felt piano -------------------------------------------------------------
# (bar, beat, note, vel, dur_beats)
PIANO = [
    # Intro motif
    (1, 0.00, 'D3', 0.62, 2.2), (1, 0.75, 'A3', 0.48, 1.6), (1, 1.50, 'F#4', 0.64, 2.2), (1, 2.50, 'A4', 0.58, 1.6),
    (2, 0.00, 'B2', 0.62, 2.2), (2, 0.75, 'F#3', 0.48, 1.6), (2, 1.50, 'D4', 0.62, 2.2), (2, 2.50, 'A4', 0.58, 1.6),
    (3, 0.00, 'G2', 0.62, 2.2), (3, 0.75, 'D3', 0.48, 1.6), (3, 1.50, 'B3', 0.62, 2.2), (3, 2.50, 'A4', 0.56, 1.0), (3, 3.35, 'B4', 0.54, 0.9),
    # A — sparse broken chords
    (4, 0.00, 'D3', 0.62, 2.0), (4, 1.00, 'A3', 0.50, 1.6), (4, 2.00, 'F#4', 0.60, 1.8), (4, 3.00, 'A4', 0.56, 1.6),
    (5, 0.00, 'B2', 0.62, 2.0), (5, 1.00, 'F#3', 0.50, 1.6), (5, 2.00, 'D4', 0.60, 1.8), (5, 3.00, 'F#4', 0.56, 1.6),
    (6, 0.00, 'G2', 0.62, 2.0), (6, 1.00, 'D3', 0.50, 1.6), (6, 2.00, 'B3', 0.60, 1.8), (6, 3.00, 'D4', 0.56, 1.6), (6, 3.50, 'A4', 0.50, 1.0),
    (7, 0.00, 'A2', 0.62, 2.0), (7, 1.00, 'E3', 0.50, 1.6), (7, 2.00, 'A3', 0.56, 1.6), (7, 2.00, 'E4', 0.56, 1.8), (7, 3.00, 'A4', 0.58, 1.6),
    (8, 0.00, 'D3', 0.64, 2.0), (8, 1.00, 'A3', 0.52, 1.6), (8, 2.00, 'F#4', 0.62, 1.8), (8, 3.00, 'A4', 0.58, 1.6), (8, 3.50, 'D5', 0.52, 1.2),
    (9, 0.00, 'G2', 0.62, 2.0), (9, 1.00, 'D3', 0.50, 1.6), (9, 2.00, 'B3', 0.60, 1.8), (9, 3.00, 'D4', 0.56, 1.6),
    (10, 0.00, 'E3', 0.62, 2.0), (10, 1.00, 'B3', 0.52, 1.6), (10, 2.00, 'G4', 0.60, 1.8), (10, 3.00, 'B4', 0.55, 1.6),
    (11, 0.00, 'A2', 0.62, 2.0), (11, 1.00, 'E3', 0.50, 1.6), (11, 2.00, 'E4', 0.56, 1.8), (11, 3.00, 'A4', 0.58, 1.6),
    # B — a little more motion
    (12, 0.00, 'B2', 0.66, 2.0), (12, 1.50, 'F#3', 0.54, 1.6), (12, 2.00, 'B3', 0.60, 1.6), (12, 2.50, 'D4', 0.62, 1.8), (12, 3.50, 'F#4', 0.58, 1.6),
    (13, 0.00, 'G2', 0.66, 2.0), (13, 1.50, 'D3', 0.54, 1.6), (13, 2.00, 'G3', 0.58, 1.6), (13, 2.50, 'B3', 0.62, 1.8), (13, 3.50, 'D4', 0.58, 1.6),
    (14, 0.00, 'D3', 0.68, 2.0), (14, 1.50, 'A3', 0.56, 1.6), (14, 2.00, 'D4', 0.60, 1.6), (14, 2.50, 'F#4', 0.64, 1.8), (14, 3.50, 'A4', 0.60, 1.6),
    (15, 0.00, 'A2', 0.66, 2.0), (15, 1.50, 'E3', 0.54, 1.6), (15, 2.00, 'E4', 0.60, 1.8), (15, 2.50, 'A4', 0.60, 1.6), (15, 3.50, 'E4', 0.52, 1.2),
    (16, 0.00, 'B2', 0.68, 2.0), (16, 1.50, 'F#3', 0.54, 1.6), (16, 2.00, 'B3', 0.62, 1.6), (16, 2.50, 'D4', 0.62, 1.8), (16, 3.50, 'F#4', 0.60, 1.6),
    (17, 0.00, 'G2', 0.68, 2.0), (17, 1.50, 'D3', 0.54, 1.6), (17, 2.00, 'G3', 0.60, 1.6), (17, 2.50, 'B3', 0.62, 1.8), (17, 3.50, 'D4', 0.60, 1.6),
    (18, 0.00, 'E3', 0.66, 2.0), (18, 1.50, 'B3', 0.54, 1.6), (18, 2.00, 'E4', 0.60, 1.8), (18, 2.50, 'G4', 0.60, 1.8), (18, 3.50, 'B4', 0.58, 1.6),
    (19, 0.00, 'A2', 0.66, 2.4), (19, 1.50, 'E3', 0.54, 1.8), (19, 2.00, 'A3', 0.58, 1.6), (19, 2.50, 'E4', 0.60, 1.8), (19, 3.50, 'A4', 0.60, 1.8),
    # A' — fuller, gently sparkling
    (20, 0.00, 'D3', 0.72, 2.0), (20, 0.50, 'A3', 0.56, 1.6), (20, 1.00, 'F#4', 0.62, 1.8), (20, 1.50, 'A4', 0.62, 1.8), (20, 2.00, 'D4', 0.60, 1.6), (20, 2.50, 'F#4', 0.62, 1.8), (20, 3.00, 'A4', 0.64, 1.8), (20, 3.50, 'D5', 0.60, 1.8),
    (21, 0.00, 'B2', 0.72, 2.0), (21, 0.50, 'F#3', 0.56, 1.6), (21, 1.00, 'D4', 0.62, 1.8), (21, 1.50, 'F#4', 0.62, 1.8), (21, 2.00, 'B3', 0.60, 1.6), (21, 2.50, 'D4', 0.62, 1.8), (21, 3.00, 'F#4', 0.64, 1.8), (21, 3.50, 'A4', 0.60, 1.8),
    (22, 0.00, 'G2', 0.72, 2.0), (22, 0.50, 'D3', 0.56, 1.6), (22, 1.00, 'B3', 0.62, 1.8), (22, 1.50, 'D4', 0.62, 1.8), (22, 2.00, 'G3', 0.60, 1.6), (22, 2.50, 'B3', 0.62, 1.8), (22, 3.00, 'D4', 0.64, 1.8), (22, 3.50, 'A4', 0.60, 1.8),
    (23, 0.00, 'A2', 0.72, 2.0), (23, 0.50, 'E3', 0.56, 1.6), (23, 1.00, 'A3', 0.62, 1.8), (23, 1.50, 'D4', 0.62, 1.8), (23, 2.00, 'E4', 0.64, 1.8), (23, 2.50, 'A4', 0.64, 1.8), (23, 3.00, 'A4', 0.62, 1.8), (23, 3.50, 'E4', 0.56, 1.6),
    (24, 0.00, 'D3', 0.74, 2.0), (24, 0.50, 'A3', 0.58, 1.6), (24, 1.00, 'F#4', 0.64, 1.8), (24, 1.50, 'A4', 0.64, 1.8), (24, 2.00, 'D4', 0.62, 1.6), (24, 2.50, 'F#4', 0.64, 1.8), (24, 3.00, 'A4', 0.66, 1.8), (24, 3.50, 'D5', 0.64, 1.8),
    (25, 0.00, 'G2', 0.74, 2.0), (25, 0.50, 'D3', 0.58, 1.6), (25, 1.00, 'B3', 0.64, 1.8), (25, 1.50, 'D4', 0.64, 1.8), (25, 2.00, 'G3', 0.62, 1.6), (25, 2.50, 'B3', 0.64, 1.8), (25, 3.00, 'D4', 0.66, 1.8), (25, 3.50, 'A4', 0.62, 1.8),
    (26, 0.00, 'E3', 0.70, 2.0), (26, 0.50, 'B3', 0.56, 1.6), (26, 1.00, 'E4', 0.62, 1.8), (26, 1.50, 'G4', 0.62, 1.8), (26, 2.00, 'B3', 0.60, 1.6), (26, 2.50, 'E4', 0.62, 1.8), (26, 3.00, 'G4', 0.64, 1.8), (26, 3.50, 'B4', 0.60, 1.8),
    (27, 0.00, 'A2', 0.72, 2.2), (27, 0.50, 'E3', 0.56, 1.8), (27, 1.00, 'A3', 0.62, 1.8), (27, 1.50, 'D4', 0.62, 1.8), (27, 2.00, 'E4', 0.64, 1.8), (27, 2.50, 'A4', 0.64, 1.8), (27, 3.00, 'E4', 0.60, 1.8), (27, 3.50, 'A4', 0.62, 2.0),
    # Outro
    (28, 0.00, 'D3', 0.68, 2.2), (28, 0.75, 'A3', 0.52, 1.8), (28, 1.50, 'F#4', 0.62, 2.2), (28, 2.50, 'A4', 0.60, 2.0), (28, 3.25, 'D5', 0.56, 1.8),
    (29, 0.00, 'G2', 0.66, 2.2), (29, 0.75, 'D3', 0.52, 1.8), (29, 1.50, 'B3', 0.60, 2.2), (29, 2.50, 'D4', 0.58, 2.0), (29, 3.25, 'A4', 0.58, 1.8),
    (30, 0.05, 'D3', 0.66, 3.0), (30, 0.14, 'A3', 0.55, 3.0), (30, 0.23, 'D4', 0.58, 3.0), (30, 0.32, 'F#4', 0.62, 3.0), (30, 0.42, 'A4', 0.62, 3.0), (30, 0.55, 'D5', 0.64, 3.0),
]

# ---- Bass -------------------------------------------------------------------
BASS = {
    1: [(0.0, 3.4, 0.62)], 2: [(0.0, 3.4, 0.62)], 3: [(0.0, 3.4, 0.68)],
    4: [(0.0, 3.7, 0.80)], 5: [(0.0, 3.7, 0.80)], 6: [(0.0, 3.7, 0.82)], 7: [(0.0, 3.7, 0.80)],
    8: [(0.0, 3.7, 0.84)], 9: [(0.0, 3.7, 0.82)], 10: [(0.0, 3.7, 0.82)], 11: [(0.0, 3.7, 0.80)],
    12: [(0.0, 2.25, 0.95), (2.5, 1.35, 0.74)], 13: [(0.0, 3.7, 0.90)],
    14: [(0.0, 2.25, 0.96), (2.5, 1.35, 0.76)], 15: [(0.0, 3.7, 0.90)],
    16: [(0.0, 2.25, 0.96), (2.5, 1.35, 0.76)], 17: [(0.0, 3.7, 0.90)],
    18: [(0.0, 2.25, 0.94), (2.5, 1.35, 0.74)], 19: [(0.0, 3.7, 0.88)],
    20: [(0.0, 2.25, 1.00), (2.5, 1.35, 0.78)], 21: [(0.0, 3.7, 0.94)],
    22: [(0.0, 2.25, 1.00), (2.5, 1.35, 0.80)], 23: [(0.0, 3.7, 0.94)],
    24: [(0.0, 2.25, 1.02), (2.5, 1.35, 0.82)], 25: [(0.0, 3.7, 0.96)],
    26: [(0.0, 2.25, 1.00), (2.5, 1.35, 0.80)], 27: [(0.0, 3.7, 0.94)],
    28: [(0.0, 3.5, 0.66)], 29: [(0.0, 3.5, 0.62)], 30: [(0.0, 3.0, 0.64)],
}


# ----------------------------------------------------------------------------
# Rendering passes
# ----------------------------------------------------------------------------
def chord_segments(bar: int):
    entry = TIMELINE[bar]
    if isinstance(entry, str):
        return [(0.0, 4.0, entry)]
    return entry


STR_DYN = {
    'intro': dict(low=0.74, mid=0.70, high=0.26, cl=980,  cm=1620, ch=2150, attack=0.85, release=1.25, swell=0.20),
    'A':     dict(low=0.90, mid=0.86, high=0.44, cl=1080, cm=1900, ch=2350, attack=0.62, release=1.10, swell=0.16),
    'B':     dict(low=1.04, mid=1.00, high=0.64, cl=1180, cm=2100, ch=2550, attack=0.52, release=1.00, swell=0.20),
    'A2':    dict(low=1.10, mid=1.08, high=0.74, cl=1220, cm=2200, ch=2650, attack=0.48, release=0.98, swell=0.22),
    'outro': dict(low=0.64, mid=0.62, high=0.30, cl=1050, cm=1700, ch=2100, attack=0.80, release=1.60, swell=0.18),
}


def render_strings_pad(mix: Mix, rng: np.random.Generator) -> None:
    print('  [strings] pad')
    for bar in range(1, BARS + 1):
        sec = section_of(bar)
        dyn = STR_DYN[sec]
        segs = chord_segments(bar)
        for si, (b0, b1, cname) in enumerate(segs):
            t0 = t_of(bar, b0)
            t1 = t_of(bar, b1)
            last_seg = (si == len(segs) - 1)
            first_seg = (si == 0)
            lead = 0.12 if first_seg else 0.06
            tail = 0.10 if last_seg else 0.02
            attack = dyn['attack'] if first_seg else min(dyn['attack'], 0.42)
            release = dyn['release'] if last_seg else min(dyn['release'], 0.72)
            if bar == BARS:
                tail = 0.42
                release = 1.8
            start = t0 - lead
            dur = (t1 + tail) - start + release
            chord = CHORD[cname]
            # cello
            for m in chord['low']:
                sig = synth_string_note(m, dur, 0.105 * dyn['low'], rng, attack=attack,
                                        release=release, cutoff=dyn['cl'], hpf=55.0,
                                        voices=5, detune_cents=6.0, vib_semitones=0.13,
                                        pan_center=-0.20, pan_width=0.34, swell=dyn['swell'])
                mix.add(sig, start, rev=0.30, bus='strings_low')
            # viola / violins mid
            for m in chord['mid']:
                sig = synth_string_note(m, dur, 0.093 * dyn['mid'], rng, attack=attack,
                                        release=release, cutoff=dyn['cm'], hpf=120.0,
                                        voices=5, detune_cents=7.0, vib_semitones=0.16,
                                        pan_center=-0.04, pan_width=0.62, swell=dyn['swell'])
                mix.add(sig, start, rev=0.36, bus='strings_mid')
            # high violins
            if dyn['high'] > 0 and not (bar == 1):
                for m in chord['high']:
                    sig = synth_string_note(m, dur, 0.074 * dyn['high'], rng, attack=attack * 1.08,
                                            release=release * 1.05, cutoff=dyn['ch'], hpf=190.0,
                                            voices=5, detune_cents=8.0, vib_semitones=0.20,
                                            pan_center=0.18, pan_width=0.62, swell=dyn['swell'])
                    mix.add(sig, start, rev=0.42, bus='strings_high')


def _line_events_to_strings(events, amp_per_note, cutoff, rng, mix, bus,
                            attack=0.14, release=0.36, pan_center=0.10,
                            gain_scale=1.0):
    keys = sorted(events, key=lambda e: (e[0], e[1]))
    prev_end = -1e9
    for ev in keys:
        bar, beat, dur_b, name, vel = ev[0], ev[1], ev[2], ev[3], ev[4]
        t = t_of(bar, beat)
        bs = beat_sec(bar)
        dur = dur_b * bs + 0.10
        legato = abs((t - prev_end)) < 0.30
        a = attack if not legato else attack * 0.8
        sig = synth_string_line(n(name), dur + release, amp_per_note * (vel * gain_scale), rng,
                                attack=a, release=release, cutoff=cutoff,
                                pan_center=pan_center)
        mix.add(sig, t - 0.025, rev=0.40, bus=bus)
        prev_end = t + dur_b * bs


def render_strings_lines(mix: Mix, rng: np.random.Generator) -> None:
    print('  [strings] melodic lines / doubling')
    # B second half: violin/viola section doubles the erhu melody softly
    b16_19 = [e for e in ERHU_B if 16 <= e[0] <= 19]
    _line_events_to_strings(b16_19, 0.082, cutoff=2150.0, rng=rng, mix=mix,
                            bus='strings_line')
    # A' : strings double the flute theme (fuller ensemble)
    a2 = [e for e in FLUTE_A2 if 20 <= e[0] <= 27]
    _line_events_to_strings(a2, 0.074, cutoff=2180.0, rng=rng, mix=mix,
                            bus='strings_line')
    # Outro: soft doubling of the closing flute phrase
    out = [e for e in FLUTE_OUT if 28 <= e[0] <= 29]
    _line_events_to_strings(out, 0.060, cutoff=1750.0, rng=rng, mix=mix,
                            bus='strings_line')


def render_leads(mix: Mix, rng: np.random.Generator) -> None:
    print('  [leads] flute + erhu')
    # --- Flute: A + A' + outro ---
    for events, amp, dly in ((FLUTE_A, 0.62, 0.20), (FLUTE_A2, 0.66, 0.20), (FLUTE_OUT, 0.44, 0.16)):
        prev_midi = None
        prev_end = -1e9
        for ev in events:
            bar, beat, dur_b, name, vel = ev[0], ev[1], ev[2], ev[3], ev[4]
            extra = ev[5] if len(ev) > 5 else {}
            midi = n(name)
            t = t_of(bar, beat)
            bs = beat_sec(bar)
            dur_s = dur_b * bs
            from_off = extra.get('from', None)
            if from_off is None and prev_midi is not None and (t - prev_end) < 0.22 and abs(prev_midi - midi) <= 12:
                from_off = float(prev_midi - midi)      # soft legato porta between close notes
            jitter = rng.uniform(-0.008, 0.014)          # humanised onset
            sig = synth_flute(midi, dur_s + 0.10, amp, rng, from_off=from_off,
                              vel=vel, release=0.24, attack=0.075 + rng.uniform(-0.01, 0.015))
            mix.add(sig, t + jitter, pan=rng.uniform(-0.10, 0.08), rev=0.52, dly=dly, bus='flute')
            prev_midi = midi
            prev_end = t + dur_s
    # --- Erhu: B, A' counter-melody, outro ---
    for events, amp, dly in ((ERHU_B, 0.60, 0.14), (ERHU_A2, 0.42, 0.14), (ERHU_OUT, 0.32, 0.12)):
        prev_midi = None
        prev_end = -1e9
        for ev in events:
            bar, beat, dur_b, name, vel = ev[0], ev[1], ev[2], ev[3], ev[4]
            extra = ev[5] if len(ev) > 5 else {}
            midi = n(name)
            t = t_of(bar, beat)
            bs = beat_sec(bar)
            dur_s = dur_b * bs
            from_off = extra.get('from', None)
            if from_off is None and prev_midi is not None and (t - prev_end) < 0.24 and abs(prev_midi - midi) <= 10:
                from_off = float(prev_midi - midi) * 0.85
            jitter = rng.uniform(-0.006, 0.016)
            sig = synth_erhu(midi, dur_s + 0.10, amp, rng, from_off=from_off,
                             vel=vel, release=0.26, vib=0.25 + rng.uniform(-0.03, 0.05))
            mix.add(sig, t + jitter, pan=rng.uniform(-0.17, -0.05), rev=0.50, dly=dly, bus='erhu')
            prev_midi = midi
            prev_end = t + dur_s


def render_bass(mix: Mix, rng: np.random.Generator) -> None:
    print('  [bass]')
    for bar in range(1, BARS + 1):
        segs = chord_segments(bar)
        root = CHORD[segs[0][2]]['bass']   # Asus and A share the same root
        for (beat, dur_b, amp) in BASS.get(bar, []):
            t = t_of(bar, beat)
            bs = beat_sec(bar)
            dur_s = dur_b * bs
            rel = 1.2 if bar == BARS else 0.42
            sig = synth_bass(root, dur_s + rel, 0.235 * amp, rng, attack=0.05, release=rel)
            mix.add(sig, t - 0.01, pan=0.0, rev=0.10, bus='bass')


def render_piano(mix: Mix, rng: np.random.Generator) -> None:
    print('  [piano]')
    for (bar, beat, name, vel, dur_b) in PIANO:
        sec = section_of(bar)
        amp = {'intro': 0.185, 'A': 0.170, 'B': 0.180, 'A2': 0.195, 'outro': 0.190}[sec]
        midi = n(name)
        t = t_of(bar, beat)
        bs = beat_sec(bar)
        dur_s = min(5.2, max(1.9, dur_b * bs * 1.15 + 1.35))
        if bar == BARS:
            dur_s = 3.4
        pan = float(np.clip((midi - 62) / 40.0, -0.34, 0.34) * 0.85 + rng.uniform(-0.05, 0.05))
        sig = synth_piano(midi, dur_s, amp, rng, vel=vel, bright=0.62)
        # gentle velocity/humanisation
        t += rng.uniform(-0.006, 0.010)
        mix.add(sig, t, pan=pan, rev=0.42, dly=0.10, bus='piano')


def _render_pluck(midi, t, amp, rng, mix, kind='guzheng', vel=0.85, pan=None, rev=0.36, dly=0.16):
    if pan is None:
        pan = rng.uniform(-0.42, 0.38) if kind == 'guzheng' else rng.uniform(0.10, 0.42)
    dur = 2.6 if kind == 'guzheng' else 1.6
    sig = synth_pluck(midi, dur, amp, rng, kind=kind, vel=vel)
    t += rng.uniform(-0.007, 0.012)
    mix.add(sig, t, pan=pan, rev=rev, dly=dly, bus=('guzheng' if kind == 'guzheng' else 'pipa'))


def render_plucks(mix: Mix, rng: np.random.Generator) -> None:
    print('  [plucks] guzheng / pipa / glissandi')
    for bar in range(1, BARS + 1):
        if bar not in GZ_BARS:
            continue
        pat_name, amp, mode = GZ_BARS[bar]
        pat = GZ_PAT[pat_name]
        if mode == 'full':
            beats = GZ_VOICE_BEATS
        elif mode == 'cut':
            beats = [0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 2.75]
        else:
            beats = B_SPARSE_BEATS[mode] if mode in B_SPARSE_BEATS else OUT_BEATS[mode]
        segs = chord_segments(bar)
        for i, beat in enumerate(beats):
            # chord at this beat
            cname = segs[-1][2]
            for (b0, b1, cn) in segs:
                if b0 - 1e-6 <= beat < b1 - 1e-6:
                    cname = cn
                    break
            voice = [n(x) for x in CHORD[cname]['pluck']]
            idx = pat[i % len(pat)] % len(voice)
            midi = voice[idx]
            vel = 0.95 if i == 0 else (0.80 if i % 2 == 0 else 0.68)
            if mode == 'cut' and i == len(beats) - 1:
                vel = 0.6
            if mode.startswith('out'):
                vel *= 0.86
            t = t_of(bar, beat)
            _render_pluck(midi, t, amp * (0.85 + 0.15 * vel), rng, mix, kind='guzheng', vel=vel)
        # grace 16ths / double stops for A' sparkle
        if section_of(bar) == 'A2':
            voice = [n(x) for x in CHORD[segs[-1][2]]['pluck']]
            if bar in (20, 24):
                _render_pluck(voice[4], t_of(bar, 0.0) + 0.018, amp * 0.72, rng, mix, kind='guzheng', vel=0.8)
            if bar in (21, 23, 25, 27):
                _render_pluck(voice[5], t_of(bar, 1.72), amp * 0.52, rng, mix, kind='guzheng', vel=0.62)
                _render_pluck(voice[4], t_of(bar, 3.74), amp * 0.50, rng, mix, kind='guzheng', vel=0.60)
    # pipa answers
    for bar, evs in PIPA_EVENTS.items():
        cname = chord_segments(bar)[-1][2]
        voice = [n(x) for x in CHORD[cname]['pluck']]
        base_amp = 0.150 if section_of(bar) == 'B' else 0.140
        for (beat, idx, vel) in evs:
            _render_pluck(voice[idx % len(voice)], t_of(bar, beat), base_amp, rng, mix,
                          kind='pipa', vel=vel)
    # glissandi
    for (bar, b0, b1, notes, amp, shape) in GLISS:
        nn = len(notes)
        for i, name in enumerate(notes):
            u = i / max(1, nn - 1)
            if shape == 'up':
                beat = b0 + (b1 - b0) * (u ** 1.08)
                vel = 0.42 + 0.42 * u
                a = amp * (0.62 + 0.5 * u)
            elif shape == 'down':
                beat = b0 + (b1 - b0) * (1.0 - (1.0 - u) ** 1.15)
                vel = 0.82 - 0.34 * u
                a = amp * (1.0 - 0.42 * u)
            else:  # roll
                beat = b0 + (b1 - b0) * u
                vel = 0.78 - 0.12 * u
                a = amp * (1.0 - 0.25 * u)
            t = t_of(bar, beat) + rng.uniform(-0.004, 0.006)
            _render_pluck(n(name), t, a, rng, mix, kind='guzheng', vel=vel,
                          rev=0.44, dly=0.18)


def render_percussion(mix: Mix, rng: np.random.Generator) -> None:
    print('  [percussion] frame drum / shaker / wood tick / cymbal swells')
    # --- shaker (soft brush, off-beats) ---
    for bar in range(8, 12):  # A second half, barely there
        for b, a in [(0.5, 0.036), (1.5, 0.026), (2.5, 0.038), (3.5, 0.028)]:
            mix.add(synth_shaker(rng, a, dur=0.20, bright=0.6), t_of(bar, b) + rng.uniform(-0.008, 0.008),
                    pan=0.34 + rng.uniform(-0.08, 0.08), rev=0.22, bus='shaker')
    for bar in range(12, 20):  # B
        for b, a in [(0.5, 0.072), (1.5, 0.052), (2.5, 0.076), (3.5, 0.056)]:
            mix.add(synth_shaker(rng, a, dur=0.20, bright=0.9), t_of(bar, b) + rng.uniform(-0.009, 0.009),
                    pan=0.32 + rng.uniform(-0.10, 0.10), rev=0.24, bus='shaker')
        if bar % 2 == 0:
            mix.add(synth_shaker(rng, 0.034, dur=0.15, bright=1.0), t_of(bar, 3.76) + rng.uniform(-0.006, 0.006),
                    pan=0.26, rev=0.20, bus='shaker')
    for bar in range(20, 28):  # A'
        for b, a in [(0.5, 0.080), (1.5, 0.058), (2.5, 0.084), (3.5, 0.062)]:
            mix.add(synth_shaker(rng, a, dur=0.20, bright=1.0), t_of(bar, b) + rng.uniform(-0.009, 0.009),
                    pan=0.32 + rng.uniform(-0.10, 0.10), rev=0.24, bus='shaker')
        if bar % 2 == 0:
            mix.add(synth_shaker(rng, 0.038, dur=0.15, bright=1.0), t_of(bar, 3.76) + rng.uniform(-0.006, 0.006),
                    pan=0.26, rev=0.20, bus='shaker')
        if bar >= 24:
            for b, a in [(0.25, 0.038), (2.25, 0.042)]:
                mix.add(synth_shaker(rng, a, dur=0.16, bright=0.9), t_of(bar, b) + rng.uniform(-0.007, 0.007),
                        pan=0.38, rev=0.22, bus='shaker')
    # --- frame drum (soft hand thump) ---
    for bar in range(12, 20):
        mix.add(synth_frame_drum(rng, 0.235, pitch=1.0), t_of(bar, 0.0) + rng.uniform(-0.004, 0.008), pan=0.0, rev=0.16, bus='drum')
        mix.add(synth_frame_drum(rng, 0.170, pitch=1.04), t_of(bar, 2.0) + rng.uniform(-0.005, 0.010), pan=0.02, rev=0.16, bus='drum')
        if bar in (15, 19):
            mix.add(synth_frame_drum(rng, 0.105, pitch=1.10), t_of(bar, 3.5), pan=-0.02, rev=0.16, bus='drum')
    for bar in range(20, 28):
        mix.add(synth_frame_drum(rng, 0.255, pitch=1.0), t_of(bar, 0.0) + rng.uniform(-0.004, 0.008), pan=0.0, rev=0.16, bus='drum')
        mix.add(synth_frame_drum(rng, 0.185, pitch=1.04), t_of(bar, 2.0) + rng.uniform(-0.005, 0.010), pan=0.02, rev=0.16, bus='drum')
        if bar in (23, 27):
            mix.add(synth_frame_drum(rng, 0.110, pitch=1.10), t_of(bar, 3.5), pan=-0.02, rev=0.16, bus='drum')
    mix.add(synth_frame_drum(rng, 0.190, pitch=1.0), t_of(28, 0.0), pan=0.0, rev=0.18, bus='drum')
    mix.add(synth_frame_drum(rng, 0.175, pitch=0.98), t_of(30, 0.0), pan=0.0, rev=0.22, bus='drum')
    # --- wood tick ---
    tick_bars_a = [12, 14, 16, 18]
    tick_bars_b = [13, 15, 17, 19]
    for bar in tick_bars_a + [20, 22, 24, 26]:
        strong = 0.072 if bar >= 20 else 0.064
        mix.add(synth_wood_tick(rng, strong, pitch=1.0), t_of(bar, 1.5) + rng.uniform(-0.006, 0.006), pan=-0.30, rev=0.22, bus='tick')
        mix.add(synth_wood_tick(rng, strong * 0.78, pitch=1.07), t_of(bar, 3.25) + rng.uniform(-0.006, 0.006), pan=-0.24, rev=0.22, bus='tick')
    for bar in tick_bars_b + [21, 23, 25, 27]:
        strong = 0.070 if bar >= 20 else 0.062
        mix.add(synth_wood_tick(rng, strong, pitch=1.03), t_of(bar, 2.5) + rng.uniform(-0.006, 0.006), pan=-0.28, rev=0.22, bus='tick')
        if bar >= 24:
            mix.add(synth_wood_tick(rng, strong * 0.62, pitch=1.10), t_of(bar, 3.75), pan=-0.22, rev=0.22, bus='tick')
    # --- cymbal swells into section arrivals ---
    for bar, amp, dur in [(4, 0.052, 2.8), (12, 0.075, 3.2), (16, 0.050, 2.8),
                          (20, 0.082, 3.3), (24, 0.066, 3.0), (30, 0.070, 4.2)]:
        pf = 0.68
        start = t_of(bar, 0.0) - dur * pf
        sig = synth_cymbal_swell(rng, dur=dur, amp=amp, peak_frac=pf)
        if bar == 30:
            start = t_of(30, 0.35) - dur * pf
        mix.add(sig, start, pan=rng.uniform(-0.15, 0.15), rev=0.45, bus='swell')


def render_atmosphere(mix: Mix, rng: np.random.Generator) -> None:
    print('  [atmosphere] shimmer + air')
    # very gentle high string-harmonic / air shimmer
    for (bar0, bar1, notes, amp) in [
        (12, 20, [n('E5'), n('A5'), n('D6')], 0.030),
        (20, 28, [n('A5'), n('D6'), n('E6')], 0.036),
        (28, 31, [n('A5'), n('D6')], 0.034),
    ]:
        t0 = t_of(bar0, 0.0) - 0.6
        t1 = t_of(bar1, 0.0) if bar1 <= BARS else TOTAL
        dur = (t1 - t0) + 1.6
        sig = synth_shimmer(notes, dur, amp, rng, attack=1.6, release=2.0)
        mix.add(sig, t0, rev=0.60, bus='shimmer')
    # airy room tone (stereo, very quiet) — a hint of space, no sound effects
    nsamp = N_TOTAL
    t = np.arange(nsamp, dtype=np.float64) / SR
    airL = bandnoise(nsamp, 350.0, 4200.0, rng, order=1)
    airR = bandnoise(nsamp, 350.0, 4200.0, rng, order=1)
    lfo = 0.65 + 0.35 * np.sin(2.0 * np.pi * 0.07 * t + 0.4)
    env = asr_env(nsamp, 1.8, 2.6)
    air = np.stack([airL, airR]) * (lfo * env) * (0.0048 * BUS_GAIN['air'])
    mix.dry += air
    mix.bus_energy['air'] += 0.5 * float(np.dot(air[0], air[0]) + np.dot(air[1], air[1]))


# ----------------------------------------------------------------------------
# Analysis helpers
# ----------------------------------------------------------------------------
def analyze(stereo: np.ndarray) -> dict:
    n = stereo.shape[1]
    rms = float(np.sqrt(np.mean(stereo ** 2)))
    peak = float(np.max(np.abs(stereo)))
    tp_db = true_peak_db(stereo)
    mono = 0.5 * (stereo[0] + stereo[1])
    # section RMS
    secs = []
    for name, b0, b1 in [('intro', 1, 4), ('A', 4, 12), ('B', 12, 20), ('A2', 20, 28), ('outro', 28, 31)]:
        i0 = int(BAR_START[b0] * SR)
        i1 = min(n, int((BAR_START[b1] if b1 <= BARS + 1 else TOTAL) * SR))
        seg = stereo[:, i0:i1]
        secs.append(dict(name=name, bars=f'{b0}-{min(b1 - 1, BARS)}',
                         t0=round(BAR_START[b0], 2),
                         t1=round(BAR_START[b1] if b1 <= BARS + 1 else TOTAL, 2),
                         rms_db=round(20 * math.log10(float(np.sqrt(np.mean(seg ** 2))) + 1e-12), 2),
                         peak_db=round(20 * math.log10(float(np.max(np.abs(seg))) + 1e-12), 2)))
    # band energy (mono, FFT magnitudes on the whole track)
    X = np.abs(np.fft.rfft(mono)) ** 2
    f = np.fft.rfftfreq(n, 1.0 / SR)
    bands = [('sub_20_80', 20, 80), ('low_80_250', 80, 250), ('lowmid_250_500', 250, 500),
             ('mid_500_2k', 500, 2000), ('highmid_2k_5k', 2000, 5000),
             ('air_5k_12k', 5000, 12000), ('top_12k+', 12000, 20000)]
    tot = float(np.sum(X)) + 1e-20
    band_db = {}
    for name, lo, hi in bands:
        e = float(np.sum(X[(f >= lo) & (f < hi)]))
        band_db[name] = round(10 * math.log10(e / tot + 1e-20), 2)
    # 3-band summary
    low = sum(float(np.sum(X[(f >= lo) & (f < hi)])) for lo, hi in [(20, 250)])
    mid = sum(float(np.sum(X[(f >= lo) & (f < hi)])) for lo, hi in [(250, 2000)])
    high = sum(float(np.sum(X[(f >= lo) & (f < hi)])) for lo, hi in [(2000, 20000)])
    summary = {'low_lt250': round(10 * math.log10(low / tot + 1e-20), 2),
               'mid_250_2k': round(10 * math.log10(mid / tot + 1e-20), 2),
               'high_gt2k': round(10 * math.log10(high / tot + 1e-20), 2)}
    # short-term RMS profile (2 s windows, hop 1 s) to check dynamics / loudness
    win = int(2.0 * SR)
    hop = int(1.0 * SR)
    prof = []
    for i in range(0, n - win + 1, hop):
        seg = stereo[:, i:i + win]
        prof.append(round(20 * math.log10(float(np.sqrt(np.mean(seg ** 2))) + 1e-12), 1))
    return dict(duration_s=round(n / SR, 3), sample_rate=SR, channels=2,
                rms_dbfs=round(20 * math.log10(rms + 1e-12), 2),
                sample_peak_dbfs=round(20 * math.log10(peak + 1e-12), 2),
                true_peak_dbtp=round(tp_db, 2),
                crest_db=round(20 * math.log10(peak / (rms + 1e-12)), 2),
                sections=secs, band_db=band_db, band_summary_db=summary,
                rms_profile_2s_db=prof)


# ----------------------------------------------------------------------------
# Main
# ----------------------------------------------------------------------------
def write_wav(path: Path, stereo: np.ndarray, bits: int = 16, rng=None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    x = np.clip(stereo, -1.0, 1.0).T  # (n, 2)
    if bits == 16:
        if rng is not None:
            d = (rng.random(x.shape) - rng.random(x.shape)) / 32768.0   # TPDF dither (-96 dB)
            x = np.clip(x + d, -1.0, 1.0)
        data = np.round(x * 32767.0).astype('<i2')
        sampwidth = 2
    else:
        data = np.round(x * 8388607.0).astype('<i4')
        sampwidth = 3
    with wave.open(str(path), 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(sampwidth)
        w.setframerate(SR)
        if bits == 16:
            w.writeframes(data.tobytes())
        else:
            raw = data.astype('<i4').tobytes()
            b = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 4)[:, :3]
            w.writeframes(b.tobytes())


def main() -> int:
    ap = argparse.ArgumentParser(description='Compose/synthesize 龙游十一味 BGM (original)')
    ap.add_argument('--out', default=str(Path(__file__).resolve().parent / 'bgm-longyou.wav'))
    ap.add_argument('--stats-json', default=str(Path(__file__).resolve().parent / 'bgm-stats.json'))
    ap.add_argument('--seed', type=int, default=SEED)
    args = ap.parse_args()

    t_start = time.time()
    print(f'龙游十一味 BGM — original score | {BARS} bars, 64 BPM (outro rit.), total {TOTAL:.2f}s')
    rng = np.random.default_rng(args.seed)
    mix = Mix(N_TOTAL)

    render_strings_pad(mix, rng)
    render_strings_lines(mix, rng)
    render_leads(mix, rng)
    render_bass(mix, rng)
    render_piano(mix, rng)
    render_plucks(mix, rng)
    render_percussion(mix, rng)
    render_atmosphere(mix, rng)

    print(f'  [render] synthesis done in {time.time() - t_start:.1f}s; applying reverb/master')
    ir = make_ir(np.random.default_rng(args.seed + 101))
    final = master(mix.dry, mix.rev, mix.dly, ir)

    # write 16-bit WAV master
    out_path = Path(args.out)
    write_wav(out_path, final, bits=16, rng=np.random.default_rng(args.seed + 7))
    print(f'  [write] {out_path} ({out_path.stat().st_size / 1e6:.2f} MB)')

    stats = analyze(final)
    # bus balance relative to overall dry+wet estimate
    bus_rms = {}
    for k, e in mix.bus_energy.items():
        bus_rms[k] = round(10 * math.log10(e / N_TOTAL + 1e-20), 2)
    stats['bus_rms_db_premaster'] = dict(sorted(bus_rms.items(), key=lambda kv: -kv[1]))
    stats['bus_peak_premaster'] = {k: round(20 * math.log10(v + 1e-12), 2)
                                   for k, v in sorted(mix.bus_peak.items(), key=lambda kv: -kv[1])}
    stats['seed'] = args.seed
    stats['bpm'] = 64.0
    stats['bars'] = BARS
    stats['key'] = 'D major (pentatonic melody D E F# A B)'
    stats['master'] = dict(target_rms_db=TARGET_RMS_DB, peak_ceiling_db=PEAK_CEIL_DB,
                           air_shelf_db=AIR_SHELF_DB, air_shelf_fc_hz=AIR_SHELF_FC,
                           fade_in_s=FADE_IN, fade_out_s=FADE_OUT)
    stats['render_seconds'] = round(time.time() - t_start, 1)
    stats['file_size_bytes'] = out_path.stat().st_size
    stats_path = Path(args.stats_json)
    stats_path.parent.mkdir(parents=True, exist_ok=True)
    stats_path.write_text(json.dumps(stats, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({k: stats[k] for k in ('duration_s', 'rms_dbfs', 'sample_peak_dbfs',
                                            'true_peak_dbtp', 'crest_db', 'band_summary_db',
                                            'render_seconds')}, ensure_ascii=False, indent=2))
    print('  sections:')
    for s in stats['sections']:
        print(f"    {s['name']:5s} bars {s['bars']:>5s}  {s['t0']:6.2f}-{s['t1']:6.2f}s  "
              f"RMS {s['rms_db']:6.2f} dBFS  peak {s['peak_db']:6.2f}")
    print('  bus RMS (pre-master, dB):')
    for k, v in stats['bus_rms_db_premaster'].items():
        print(f'    {k:14s} {v:7.2f}')
    print(f'  total {time.time() - t_start:.1f}s')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
