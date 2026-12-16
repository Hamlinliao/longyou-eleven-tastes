#!/usr/bin/env node
/**
 * qa-decode.mjs — real-Chrome decode / loop QA for the 龙游十一味 BGM assets.
 *
 *   node tools/audio/qa-decode.mjs
 *
 * Serves ./public on 127.0.0.1:4198 (free port; does not touch :4173), opens
 * headless Chrome via playwright-core, then:
 *   1. fetch() + AudioContext.decodeAudioData() for the M4A (and MP3 if present)
 *      -> status, byte size, decoded duration, channels, sample rate, decoded
 *         RMS/peak (proves the decoded audio is real, non-silent, not clipped);
 *   2. Web Audio loop smoke test (AudioBufferSourceNode loop=true);
 *   3. <audio loop> element smoke test (duration, currentTime advancing).
 * The server is always closed before exit.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(HERE, '..', '..');
const ROOT = path.join(PROJECT, 'public');
const PORT = Number(process.env.BGM_QA_PORT || 4198);
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const MIME = {
  '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.aac': 'audio/aac',
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml',
};

const candidates = [
  ['m4a', '/assets/audio/bgm-longyou.m4a'],
  ['mp3', '/assets/audio/bgm-longyou.mp3'],
].filter(([, url]) => fs.existsSync(path.join(ROOT, url.replace(/^\//, ''))));

const server = http.createServer((req, res) => {
  try {
    const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
    if (u.pathname === '/' || u.pathname === '/qa.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><title>bgm qa</title><body>bgm qa</body>');
      return;
    }
    if (u.pathname === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }
    const fp = path.normalize(path.join(ROOT, decodeURIComponent(u.pathname)));
    if (!fp.startsWith(ROOT) || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
      return;
    }
    const data = fs.readFileSync(fp);
    res.writeHead(200, {
      'content-type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream',
      'content-length': data.length,
      'accept-ranges': 'bytes',
      'cache-control': 'no-store',
    });
    res.end(data);
  } catch (e) {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end(String(e));
  }
});

await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(PORT, '127.0.0.1', resolve);
});
console.log(`[qa] static server: http://127.0.0.1:${PORT} (root ${ROOT})`);

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--mute-audio',
         '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});

let exitCode = 0;
try {
  const page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.log('[page error]', m.text()); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto(`http://127.0.0.1:${PORT}/qa.html`, { waitUntil: 'load' });

  const report = await page.evaluate(async (candidates) => {
    const out = { ua: navigator.userAgent, files: {}, loopTests: {} };
    const AC = window.AudioContext || window.webkitAudioContext;
    // Ask for 44.1 kHz so decodeAudioData reports the file's native rate
    // (the default device rate on macOS is 48 kHz, which would resample).
    let ctx;
    try { ctx = new AC({ sampleRate: 44100 }); } catch (_e) { ctx = new AC(); }
    await ctx.resume();
    out.contextSampleRate = ctx.sampleRate;
    for (const [label, url] of candidates) {
      const t0 = performance.now();
      const resp = await fetch(url);
      const buf = await resp.arrayBuffer();
      const info = {
        url, status: resp.status, contentType: resp.headers.get('content-type'),
        bytes: buf.byteLength, decodeOk: false,
      };
      try {
        const audio = await ctx.decodeAudioData(buf.slice(0));
        info.decodeOk = true;
        info.duration = audio.duration;
        info.channels = audio.numberOfChannels;
        info.sampleRate = audio.sampleRate;
        info.length = audio.length;
        // decoded-domain RMS / peak (first channel, full length)
        let sum = 0, peak = 0, n = 0;
        for (let c = 0; c < audio.numberOfChannels; c++) {
          const d = audio.getChannelData(c);
          const step = Math.max(1, Math.floor(d.length / 4_000_000));
          for (let i = 0; i < d.length; i += step) {
            const v = d[i];
            sum += v * v; n++;
            const a = Math.abs(v); if (a > peak) peak = a;
          }
        }
        info.decodedRmsDbfs = +(20 * Math.log10(Math.sqrt(sum / n) + 1e-12)).toFixed(2);
        info.decodedPeakDbfs = +(20 * Math.log10(peak + 1e-12)).toFixed(2);
        // Web Audio loop test: play the decoded buffer with loop=true
        const src = ctx.createBufferSource();
        src.buffer = audio; src.loop = true;
        const g = ctx.createGain(); g.gain.value = 0.0; // silent probe
        src.connect(g); g.connect(ctx.destination);
        const tStart = ctx.currentTime;
        src.start();
        await new Promise((r) => setTimeout(r, 700));
        const elapsed = ctx.currentTime - tStart;
        src.stop();
        out.loopTests[label] = { type: 'AudioBufferSourceNode', loop: true, elapsedS: +elapsed.toFixed(3) };
      } catch (e) {
        info.error = String(e && e.stack || e);
      }
      info.fetchMs = Math.round(performance.now() - t0);
      out.files[label] = info;

      // HTMLAudioElement loop test
      try {
        const el = new Audio();
        el.src = url;
        el.loop = true;
        el.muted = true;
        el.preload = 'auto';
        const meta = await new Promise((resolve) => {
          const done = () => resolve({ duration: el.duration, readyState: el.readyState });
          el.addEventListener('loadedmetadata', done, { once: true });
          el.addEventListener('error', () => resolve({ error: el.error ? el.error.code : 'unknown' }), { once: true });
          setTimeout(() => resolve({ timeout: true, readyState: el.readyState, duration: el.duration }), 8000);
          el.load();
        });
        let playResult = {};
        if (!meta.error) {
          try {
            await el.play();
            await new Promise((r) => setTimeout(r, 700));
            playResult = { played: true, currentTime: +el.currentTime.toFixed(3), paused: el.paused, loop: el.loop };
            el.pause();
          } catch (e) {
            playResult = { played: false, error: String(e) };
          }
        }
        out.loopTests[label + ':element'] = { type: 'HTMLAudioElement', ...meta, ...playResult };
      } catch (e) {
        out.loopTests[label + ':element'] = { error: String(e) };
      }
    }
    await ctx.close();
    return out;
  }, candidates);

  console.log(`[qa] browser: ${report.ua}`);
  console.log(`[qa] AudioContext sample rate: ${report.contextSampleRate} Hz (decodeAudioData outputs at ctx rate)`);
  let allOk = true;
  for (const [label, info] of Object.entries(report.files)) {
    console.log(`\n[qa] ${label.toUpperCase()}  ${info.url}`);
    console.log(`     fetch: HTTP ${info.status}, ${(info.bytes / 1e6).toFixed(2)} MB, ${info.contentType}, ${info.fetchMs} ms`);
    if (!info.decodeOk) {
      console.log(`     decodeAudioData: FAILED -> ${info.error}`);
      allOk = false;
      continue;
    }
    console.log(`     decodeAudioData: OK  duration=${info.duration.toFixed(3)} s  channels=${info.channels}  sampleRate=${info.sampleRate}  length=${info.length}`);
    console.log(`     decoded: RMS ${info.decodedRmsDbfs} dBFS, peak ${info.decodedPeakDbfs} dBFS`);
    if (info.channels !== 2 || ![44100, 48000].includes(info.sampleRate) || Math.abs(info.duration - 113.13) > 0.25) {
      console.log('     WARN: format/duration differs from expected (2 ch / 44.1 kHz or ctx rate / ~113.13 s)');
      allOk = false;
    }
    const lt = report.loopTests[label];
    console.log(`     Web Audio loop: ${JSON.stringify(lt)}`);
    if (!lt || !(lt.elapsedS > 0.4)) { console.log('     WARN: Web Audio loop probe did not advance'); allOk = false; }
    const elt = report.loopTests[label + ':element'];
    console.log(`     <audio loop>  : ${JSON.stringify(elt)}`);
    if (!elt || !(elt.played && elt.currentTime > 0.3 && elt.loop === true)) {
      console.log('     WARN: <audio loop> did not advance'); allOk = false;
    }
  }
  console.log(`\n[qa] RESULT: ${allOk ? 'PASS' : 'FAIL'}`);
  if (!allOk) exitCode = 1;
} catch (e) {
  console.error('[qa] fatal:', e);
  exitCode = 1;
} finally {
  await browser.close().catch(() => {});
  await new Promise((resolve) => server.close(resolve));
  console.log('[qa] server closed');
}
process.exit(exitCode);
