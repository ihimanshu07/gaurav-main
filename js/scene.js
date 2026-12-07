/* =========================================================================
   scene.js — 1-bit stippled space scene (sky + ground), sound, theme.
   Art is dithered once in sprite space, so moving art never shimmers.
   Buffers hold 0 = empty, 1 = page ink-hole, 2 = ink.
   ========================================================================= */
(function () {
  'use strict';
  const { PI, cos, sin, abs, min, max, pow, log, hypot, floor, ceil, round, sqrt } = Math;
  const TAU = PI * 2;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, k) => a + (b - a) * k;
  const rand = (a, b) => a + Math.random() * (b - a);
  const $ = s => document.querySelector(s);
  const store = {
    get(k) { try { return localStorage.getItem(k) } catch (e) { return null } },
    set(k, v) { try { localStorage.setItem(k, v) } catch (e) {} }
  };
  /* Motion preference. The OS setting is the default and is always honoured on a first
     visit, but it is a decorative scene, so a visitor can switch the motion back on and
     that choice sticks. RM is read live: everything below branches on it per call. */
  const RMQ = matchMedia('(prefers-reduced-motion: reduce)');
  let RM = store.get('motion') ? store.get('motion') === 'off' : RMQ.matches;

  /* ---------- deterministic noise ---------- */
  function rng(seed) {                       // mulberry32: the scene survives a resize
    let a = seed >>> 0;
    return function () {
      a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function hash(x, y) {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0;
    h = Math.imul(h ^ h >>> 13, 1274126177);
    return ((h ^ h >>> 16) >>> 0) / 4294967296;
  }
  function vnoise(x, y) {
    const xi = floor(x), yi = floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return lerp(lerp(hash(xi, yi), hash(xi + 1, yi), u), lerp(hash(xi, yi + 1), hash(xi + 1, yi + 1), u), v);
  }
  function fbm(x, y, oct) {
    let a = .5, s = 0, n = 0;
    for (let i = 0; i < (oct || 4); i++) { s += a * vnoise(x, y); n += a; a *= .5; x *= 2; y *= 2 }
    return s / n;
  }

  /* ---------- 8x8 ordered dither: 64 tone steps ---------- */
  const BAYER = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38,
    60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25,
    15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];
  const bayer = (x, y) => (BAYER[(y & 7) << 3 | x & 7] + .5) / 64;

  /* ---------- sprite builders ---------- */
  const gray = v => { const n = round(clamp(v, 0, 1) * 255); return 'rgb(' + n + ',' + n + ',' + n + ')' };
  /* Sprite tones are read as DARK-THEME brightness: INK is the lit body (white on the dark
     page), HOLE reads as the page itself, MID dithers. sprite()'s `inv` flips this for the
     light theme and outlines the silhouette, so one drawing serves both themes. */
  const INK = .95, MID = .5, HOLE = .06;
  const paint2 = (g, fill, stroke, lw) => {
    if (fill !== null && fill !== undefined) { g.fillStyle = typeof fill === 'number' ? gray(fill) : fill; g.fill() }
    if (stroke !== null && stroke !== undefined) { g.strokeStyle = gray(stroke); g.lineWidth = lw || 1; g.stroke() }
  };
  const ell = (g, x, y, rx, ry, fill, stroke, lw, rot) => { g.beginPath(); g.ellipse(x, y, rx, ry, rot || 0, 0, TAU); paint2(g, fill, stroke, lw) };
  const poly = (g, pts, fill, stroke, lw) => {
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.closePath(); paint2(g, fill, stroke, lw);
  };
  const rrect = (g, x, y, w, h, r, fill, stroke, lw) => { g.beginPath(); g.roundRect(x, y, w, h, r); paint2(g, fill, stroke, lw) };

  /* supersampled vector sprite -> dithered index buffer */
  function sprite(w, h, draw, inv) {
    const SS = 3, c = document.createElement('canvas');
    c.width = w * SS; c.height = h * SS;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.scale(SS, SS); g.lineCap = g.lineJoin = 'round';
    draw(g);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const px = new Uint8Array(w * h), cov = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let a = 0, v = 0;
      for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
        const n = ((y * SS + j) * c.width + x * SS + i) * 4, al = d[n + 3];
        a += al; v += d[n] * al;
      }
      if (a < 127.5 * SS * SS) continue;
      cov[y * w + x] = 1;
      const tone = inv ? 1 - v / a / 255 : v / a / 255;
      px[y * w + x] = tone > .9 || (tone > .1 && tone > bayer(x, y)) ? 2 : 1;
    }
    /* Light theme: a bright body turns into bare paper, so outline the silhouette or the
       shape vanishes. raster() does the same thing for its tone fields. */
    if (inv) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const n = y * w + x;
      if (!cov[n]) continue;
      if (!x || !y || x === w - 1 || y === h - 1 || !cov[n - 1] || !cov[n + 1] || !cov[n - w] || !cov[n + w]) px[n] = 2;
    }
    return { w, h, px };
  }
  /* per-pixel tone field -> dithered index buffer; fn returns 0..1, or -1 for empty */
  function raster(w, h, fn, inv) {
    const px = new Uint8Array(w * h), t = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) t[y * w + x] = fn(x, y);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const n = y * w + x, v = t[n];
      if (v < 0) continue;
      const edge = inv && (!x || !y || x === w - 1 || y === h - 1 || t[n - 1] < 0 || t[n + 1] < 0 || t[n - w] < 0 || t[n + w] < 0);
      px[n] = edge || (inv ? 1 - v : v) > bayer(x, y) ? 2 : 1;
    }
    return { w, h, px };
  }
  function flipped(s) {
    if (s.flip) return s.flip;
    const px = new Uint8Array(s.px.length);
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) px[y * s.w + x] = s.px[y * s.w + s.w - 1 - x];
    return s.flip = { w: s.w, h: s.h, px, flip: s };
  }
  function blit(buf, W, H, s, x, y) {
    x = round(x); y = round(y);
    for (let j = 0; j < s.h; j++) {
      const yy = y + j; if (yy < 0 || yy >= H) continue;
      const row = yy * W, sr = j * s.w;
      for (let i = 0; i < s.w; i++) {
        const v = s.px[sr + i], xx = x + i;
        if (v && xx >= 0 && xx < W) buf[row + xx] = v;
      }
    }
  }
  function rotBlit(buf, W, H, s, x, y, ang) {
    const c = cos(ang), sn = sin(ang), cx = s.w / 2, cy = s.h / 2, r = ceil(hypot(cx, cy));
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      const sx = round(cx + i * c + j * sn), sy = round(cy - i * sn + j * c);
      if (sx < 0 || sy < 0 || sx >= s.w || sy >= s.h) continue;
      const v = s.px[sy * s.w + sx], xx = round(x + cx + i), yy = round(y + cy + j);
      if (v && xx >= 0 && yy >= 0 && xx < W && yy < H) buf[yy * W + xx] = v;
    }
  }
  const plot = (buf, W, H, x, y, v) => { x = round(x); y = round(y); if (x >= 0 && y >= 0 && x < W && y < H) buf[y * W + x] = v };
  function inSprite(s, ix, iy, pad) {
    for (let j = iy - pad; j <= iy + pad; j++) for (let i = ix - pad; i <= ix + pad; i++)
      if (i >= 0 && j >= 0 && i < s.w && j < s.h && s.px[j * s.w + i]) return true;
    return false;
  }

  /* ======================= sound: synthesised, on by default ======================= */
  const sound = (function () {
    let ctx, master, on = store.get('snd') !== 'off';
    function init() {
      if (ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = .55; master.connect(ctx.destination);
    }
    function run(fn) {
      if (!on) return;
      init(); if (!ctx) return;
      if (ctx.state === 'running') fn();
      else ctx.resume().then(() => { if (on) fn() }).catch(() => {});
    }
    const G = .25;
    /* short helpers */
    function tone(type, f0, f1, dur, vol, curve) {
      const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t);
      if (f1 && f1 !== f0) (curve === 'lin' ? o.frequency.linearRampToValueAtTime : o.frequency.exponentialRampToValueAtTime).call(o.frequency, max(1, f1), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(G * (vol || 1), t + min(.012, dur * .25));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + .02);
      return { o, g, t };
    }
    let nb = null;
    function noise(dur, type, f, q, vol, sweepTo) {
      const t = ctx.currentTime;
      if (!nb || nb.duration < dur) {
        nb = ctx.createBuffer(1, ctx.sampleRate * max(.4, dur), ctx.sampleRate);
        const d = nb.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      const s = ctx.createBufferSource(); s.buffer = nb;
      const bp = ctx.createBiquadFilter(); bp.type = type || 'bandpass';
      bp.frequency.setValueAtTime(f, t);
      if (sweepTo) bp.frequency.exponentialRampToValueAtTime(max(1, sweepTo), t + dur);
      bp.Q.value = q || 1;
      const g = ctx.createGain();
      g.gain.setValueAtTime(G * (vol || 1), t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(bp); bp.connect(g); g.connect(master); s.start(t); s.stop(t + dur + .02);
      return { g, bp, t };
    }
    const fx = {
      /* the default click every button and link gets */
      btn() { noise(.035, 'bandpass', 2400, 1.4, .5); tone('triangle', 420, 190, .055, .5) },
      /* light switch — two distinct voices so the direction is audible */
      flip(light) {
        if (light) { tone('sine', 520, 1180, .18, .9); tone('triangle', 1040, 1560, .14, .35); noise(.07, 'highpass', 1800, .7, .35) }
        else { tone('sine', 620, 190, .26, .9); tone('triangle', 310, 95, .2, .35); noise(.09, 'lowpass', 900, .7, .4) }
      },
      twinkle() { const f = rand(1700, 2900); tone('sine', f, f * 1.9, .12, .5); tone('sine', f * 2.01, f * 2.6, .09, .22) },
      sparkle(n) { const b = 900 * pow(1.06, n || 0); for (let i = 0; i < 3; i++) { const o = tone('sine', b * (1 + i * .55), b * (1.5 + i * .7), .13 + i * .03, .42 - i * .1); o.g.gain.setValueAtTime(0.0001, o.t + i * .035) } },
      whoosh() { noise(.3, 'bandpass', 420, 1.1, 1, 2600) },
      beam() { const o = tone('sawtooth', 160, 760, .42, .5, 'lin'); const lf = ctx.createOscillator(), lg = ctx.createGain(); lf.frequency.value = 22; lg.gain.value = 60; lf.connect(lg); lg.connect(o.o.frequency); lf.start(o.t); lf.stop(o.t + .44); noise(.42, 'bandpass', 1500, 3, .3, 400) },
      boom() { tone('sine', 150, 34, .5, 1.5); noise(.4, 'lowpass', 700, .8, 1.1, 120) },
      chord() { [392, 523.25, 659.25, 783.99].forEach((f, i) => { const o = tone('sine', f, f, .55 - i * .05, .3 - i * .04); o.g.gain.setValueAtTime(0.0001, o.t + i * .045) }) },
      thud() { tone('sine', 115, 48, .17, 1.2); noise(.09, 'lowpass', 420, .8, .7) },
      puff() { noise(.2, 'bandpass', 1100, .55, .5, 300) },
      pop() { tone('sine', 300, 820, .07, .9); noise(.04, 'bandpass', 1700, 2, .4) },
      blipUp() { tone('square', 420, 1250, .16, .32); tone('sine', 840, 2100, .14, .2) },
      /* no cat in a synth, so: sawtooth through two sliding vowel formants, with vibrato */
      meow() {
        const t = ctx.currentTime, end = t + .55, b = rand(520, 620);
        const o = ctx.createOscillator(), lfo = ctx.createOscillator(), vib = ctx.createGain(), mix = ctx.createGain(), out = ctx.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(b * .85, t);
        o.frequency.exponentialRampToValueAtTime(b * 1.5, t + .16);
        o.frequency.exponentialRampToValueAtTime(b * 1.2, t + .3);
        o.frequency.exponentialRampToValueAtTime(b * .7, end);
        lfo.frequency.value = 6; vib.gain.value = b * .025; lfo.connect(vib); vib.connect(o.frequency);
        [[350, 800, 1], [2300, 1100, .6]].forEach(([from, to, vol]) => {   // "ee" sliding to "ow"
          const f = ctx.createBiquadFilter(), g = ctx.createGain();
          f.type = 'bandpass'; f.Q.value = 7; g.gain.value = vol;
          f.frequency.setValueAtTime(from, t);
          f.frequency.linearRampToValueAtTime(from, t + .12);
          f.frequency.linearRampToValueAtTime(to, t + .4);
          o.connect(f); f.connect(g); g.connect(mix);
        });
        out.gain.setValueAtTime(.0001, t);
        out.gain.exponentialRampToValueAtTime(.5 * G * 2, t + .05);
        out.gain.setValueAtTime(.5 * G * 2, t + .3);
        out.gain.exponentialRampToValueAtTime(.0001, end);
        mix.connect(out); out.connect(master);
        o.start(t); lfo.start(t); o.stop(end + .02); lfo.stop(end + .02);
      }
    };
    const api = {};
    Object.keys(fx).forEach(k => { api[k] = (...a) => run(() => { try { fx[k](...a) } catch (e) {} }) });
    api.isOn = () => on;
    const btn = $('#sound');
    const label = () => {
      if (!btn) return;
      btn.setAttribute('aria-label', 'Sound ' + (on ? 'on' : 'off'));
      btn.setAttribute('aria-pressed', String(on));
      btn.classList.toggle('off', !on);
      const a = $('#snon'), b = $('#snoff');
      if (a && b) { a.style.display = on ? '' : 'none'; b.style.display = on ? 'none' : '' }
    };
    if (btn) btn.addEventListener('click', () => {
      if (on) api.btn();                       // clicks out with the old state
      on = !on; store.set('snd', on ? 'on' : 'off'); label();
      if (on) api.btn();
    });
    /* every other button and link gets the default click; the theme button has its own */
    document.addEventListener('click', e => {
      const el = e.target.closest('button, a[href]');
      if (!el || el.id === 'sound' || el.id === 'theme') return;
      api.btn();
    });
    label();
    return api;
  })();

  /* ======================= theme ======================= */
  const rgba = (r, g, b) => (255 << 24 | b << 16 | g << 8 | r) >>> 0;
  const FALLBACK = { dark: { bg: rgba(0x12, 0x12, 0x12), fg: rgba(255, 255, 255) }, light: { bg: rgba(0xee, 0xee, 0xee), fg: rgba(0, 0, 0) } };
  /* Returns null for a missing or see-through colour. `rgba(0,0,0,0)` is what the browser
     reports when `background: var(--x)` cannot resolve — reading it as black painted the
     canvas black over a light page, which is exactly the seam this whole mechanism exists
     to avoid. Alpha must be respected, not dropped. */
  const parseCss = s => {
    const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.%]+))?/.exec(s || '');
    if (!m) return null;
    let a = 1;
    if (m[4] !== undefined) a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    if (!(a > .5)) return null;
    return rgba(+m[1] | 0, +m[2] | 0, +m[3] | 0);
  };
  /* The canvas paints index 0 as the page background — that is the whole trick behind the
     seamless edge. Read it off the live page so the canvas and the CSS cannot drift apart,
     walking html -> body -> the built-in palette so there is always an opaque answer. */
  const lutFor = t => {
    const fb = FALLBACK[t] || FALLBACK.dark;
    let bg = null, fg = null;
    try {
      for (const node of [document.documentElement, document.body]) {
        if (!node) continue;
        const cs = getComputedStyle(node);
        if (bg === null) bg = parseCss(cs.backgroundColor);
        if (fg === null) fg = parseCss(cs.color);
      }
    } catch (e) {}
    if (bg === null) bg = fb.bg;
    if (fg === null) fg = fb.fg;
    return Uint32Array.of(bg, bg, fg, fg);
  };
  let theme, lut, oldLut = null, fadeAt = 0, onThemeChange = null;
  const FADE_MS = 420;
  function setTheme(t, instant) {
    /* The palette cross-fade needs frames to finish. Under reduced motion the loop paints
       once and stops, so a fade would freeze part-way and leave the canvas a dark grey
       slab under a light page. No frames to animate with means no fade. */
    if (theme && !instant && !RM) { oldLut = lut; fadeAt = performance.now() } else oldLut = null;
    theme = t;
    document.documentElement.setAttribute('data-theme', t);
    lut = lutFor(t);                      // after the attribute, so it reads the new palette
    const tb = $('#theme');
    if (tb) {
      tb.setAttribute('aria-label', 'Theme: ' + t);
      /* show the icon for the action, as the Magic UI toggler does: sun while dark */
      const s = $('#sun'), m = $('#moon');
      if (s && m) { s.style.display = t === 'dark' ? '' : 'none'; m.style.display = t === 'dark' ? 'none' : '' }
    }
    store.set('theme', t);
    if (onThemeChange) onThemeChange();
  }
  setTheme(store.get('theme') === 'light' ? 'light' : 'dark', true);   // dark unless they chose light before

  let switching = false;
  function switchTheme(x, y) {
    if (switching) return;
    const next = theme === 'dark' ? 'light' : 'dark', root = document.documentElement;
    sound.flip(next === 'light');
    if (!document.startViewTransition || RM) {
      setTheme(next); if (window.__repaintScene) window.__repaintScene();
      return;
    }
    switching = true;
    const vt = document.startViewTransition(() => { setTheme(next, true); if (window.__repaintScene) window.__repaintScene() });
    vt.ready.then(() => {
      /* Magic UI's AnimatedThemeToggler: the new theme wipes in as a hard-edged circle
         growing from the click, sized so it still reaches the farthest corner. */
      const maxRad = hypot(max(x, innerWidth - x), max(y, innerHeight - y));
      root.animate(
        { clipPath: ['circle(0px at ' + x + 'px ' + y + 'px)', 'circle(' + maxRad + 'px at ' + x + 'px ' + y + 'px)'] },
        { duration: 700, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)' }
      );
    }).catch(() => {});
    vt.finished.finally(() => { switching = false });
  }
  const themeBtn = $('#theme');
  if (themeBtn) themeBtn.addEventListener('click', e => {
    const b = e.currentTarget.getBoundingClientRect();
    switchTheme(b.left + b.width / 2, b.top + b.height / 2);
  });

  /* ======================= canvases ======================= */
  const skyEl = $('#sky'), groundEl = $('#ground');
  if (!skyEl || !groundEl) return;
  const skyCtx = skyEl.getContext('2d'), groundCtx = groundEl.getContext('2d');
  let A = 2;                                   // art scale; the dot stays 1 css px

  function frameFor(el, ctx, W, H) {
    el.width = W; el.height = H;
    el.style.width = W + 'px'; el.style.height = H + 'px';
    const img = ctx.createImageData(W, H);
    img.px32 = new Uint32Array(img.data.buffer);
    return img;
  }
  const mixc = (a, b, k) => {
    const ar = a & 255, ag = a >> 8 & 255, ab = a >> 16 & 255;
    const br = b & 255, bg = b >> 8 & 255, bb = b >> 16 & 255;
    return (255 << 24 | round(lerp(ab, bb, k)) << 16 | round(lerp(ag, bg, k)) << 8 | round(lerp(ar, br, k))) >>> 0;
  };
  function paint(ctx, img, buf) {
    let L = lut;
    if (oldLut) {
      const k = clamp((performance.now() - fadeAt) / FADE_MS, 0, 1);
      if (k < 1) { L = new Uint32Array(4); for (let i = 0; i < 4; i++) L[i] = mixc(oldLut[i], lut[i], k) }
    }
    const p = img.px32;
    for (let i = 0; i < buf.length; i++) p[i] = L[buf[i]];
    ctx.putImageData(img, 0, 0);
  }

  /* ======================= sky art ======================= */
  const sphereLight = (nx, ny, nz) => max(0, nx * -.62 + ny * -.5 + nz * .6);
  const rasterA = (w, h, fn) => raster(round(w * A), round(h * A), (x, y) => fn(x / A, y / A), theme === 'light');

  function makeMoon(r, seed) {
    const R = rng(seed), craters = [], d = r * 2 + 1;
    /* One oversized basin on some moons: the big single crater is what makes a dithered
       circle read as a moon rather than as a speckled ball. */
    if (R() < .55) { const a = -.6 + R() * 1.2; craters.push({ x: cos(a) * .42, y: sin(a) * .42, r: .34 + R() * .1 }) }
    for (let i = 0; i < 6 + floor(R() * 5); i++) {
      const a = R() * TAU, rad = sqrt(R()) * .82;
      craters.push({ x: cos(a) * rad, y: sin(a) * rad, r: .1 + R() * .17 });
    }
    return rasterA(d, d, (x, y) => {
      const nx = (x - r) / r, ny = (y - r) / r, q = nx * nx + ny * ny;
      if (q > 1) return -1;
      const nz = sqrt(1 - q);
      /* stretch the ramp so there is a readable terminator rather than an even grey ball */
      let v = pow(sphereLight(nx, ny, nz), .72);
      v = clamp(.04 + v * 1.08, 0, 1);
      for (const c of craters) {                               // lit rim, shadowed floor
        const dd = hypot(nx - c.x, ny - c.y);
        if (dd > c.r) continue;
        const k = dd / c.r;
        v *= k > .74 ? 1.3 - (k - .74) * .7 : .52 + k * .3;
        if (ny < c.y) v *= 1.12;
      }
      if (q > .88) v *= .45 + .55 * (1 - (q - .88) / .12);      // limb darkening
      return clamp(v, 0, 1);
    });
  }
  function makeRinged(r, spin) {
    const d = r * 2 + 1, W = round(d * 3.1), H = round(d * 1.6), cx = W / 2, cy = H / 2;
    const tilt = .3, rin = r * 1.28, rout = r * 1.95;
    /* Seven fine concentric bands with gaps between them, not two fat hoops: the ring
       system only reads as rings when you can count them. */
    const ringTone = rr => {
      if (rr < rin || rr > rout) return -1;
      const k = (rr - rin) / (rout - rin);
      const band = sin(k * PI * 7.4);
      if (band < .2) return -1;                                   // the Cassini-style gaps
      return clamp(.44 + band * .52 - k * .12, 0, 1);
    };
    return rasterA(W, H, (x, y) => {
      const nx = (x - cx) / r, ny = (y - cy) / r, q = nx * nx + ny * ny;
      const rr = hypot(x - cx, (y - cy) / tilt);
      const rt = ringTone(rr), inRing = rt >= 0;
      if (inRing && ny > 0) return rt * .8;                       // the near arc passes in front
      if (q <= 1) {
        const nz = sqrt(1 - q);
        let v = sphereLight(nx, ny, nz) * .95 + .05;
        v *= .72 + .28 * (.5 + .5 * sin((ny + spin) * 7.5));      // banded gas giant
        if (q > .86) v *= .5 + .5 * (1 - (q - .86) / .14);        // limb darkening
        return clamp(v, 0, 1);
      }
      if (inRing) return rt;                                      // the far arc, behind
      return -1;
    });
  }
  function makeShip(kind, frame, sz) {
    const w = round(26 * sz), h = round(13 * sz);
    return sprite(w * A, h * A, g => {
      g.scale(w * A / 26, h * A / 13);   // design space is a fixed 26x13 (relative: keeps sprite()'s 3x supersample)
      g.lineCap = g.lineJoin = 'round';
      if (kind === 'ufo') {
        ell(g, 13, 8.1, 11, 3.2, INK, HOLE, .8);                 // saucer hull
        ell(g, 13, 8.1, 7.4, 1.6, HOLE, null);                   // hull seam
        ell(g, 13, 5.3, 5.2, 3.6, INK, HOLE, .8);                // dome
        ell(g, 11.3, 4.2, 1.8, 1.2, HOLE, null);                 // dome reflection
        for (let i = -2; i <= 2; i++)                             // running lights, blinking
          ell(g, 13 + i * 3.7, 9.6, .8, .8, (i + (frame % 2)) % 2 ? INK : HOLE, null);
      } else if (kind === 'satellite') {
        rrect(g, 10.3, 4.4, 5.4, 5.4, 1.2, INK, HOLE, .8);       // bus
        rrect(g, 11.4, 5.5, 3.2, 3.2, .6, HOLE, null);           // instrument face
        for (const s of [-1, 1]) {
          const px = s < 0 ? 13 - 11.2 : 13 + 5.8;
          g.fillStyle = gray(INK); g.fillRect(px, 5.2, 5.4, 4);  // solar wing
          g.strokeStyle = gray(HOLE); g.lineWidth = .55;          // cell grid
          for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(px + i * 1.35, 5.2); g.lineTo(px + i * 1.35, 9.2); g.stroke() }
          g.beginPath(); g.moveTo(px, 7.2); g.lineTo(px + 5.4, 7.2); g.stroke();
          g.strokeStyle = gray(INK); g.lineWidth = 1;              // boom to the bus
          g.beginPath(); g.moveTo(13 + s * 2.7, 7.2); g.lineTo(13 + s * 5.8, 7.2); g.stroke();
        }
        ell(g, 13, 2.6, 2.8, 1.6, INK, HOLE, .7);                // dish
        g.strokeStyle = gray(INK); g.lineWidth = .8;
        g.beginPath(); g.moveTo(13, 4.2); g.lineTo(13, 2.6); g.stroke();
      } else if (kind === 'rocket') {
        /* classic rocket: cone nose, barrel body, three fins, porthole, exhaust */
        poly(g, [[5.5, 2.6], [5.5, 10.4], [1.2, 6.5]], INK, HOLE, .7);        // tail fin, lower
        poly(g, [[8, 4.2], [8, 1], [12, 4.2]], INK, HOLE, .7);                // dorsal fin
        poly(g, [[8, 8.8], [8, 12], [12, 8.8]], INK, HOLE, .7);               // ventral fin
        g.beginPath();                                                         // barrel + nose
        g.moveTo(6, 4.3); g.lineTo(17.5, 3.5);
        g.quadraticCurveTo(23.8, 4.4, 25.2, 6.5);
        g.quadraticCurveTo(23.8, 8.6, 17.5, 9.5);
        g.lineTo(6, 8.7); g.closePath(); paint2(g, INK, HOLE, .8);
        g.strokeStyle = gray(HOLE); g.lineWidth = .7;                          // nose-to-body band
        g.beginPath(); g.moveTo(17.3, 3.6); g.lineTo(17.3, 9.4); g.stroke();
        g.beginPath(); g.moveTo(14.2, 3.8); g.lineTo(14.2, 9.2); g.stroke();
        ell(g, 20.1, 6.5, 1.5, 1.5, HOLE, null);                              // porthole
        ell(g, 19.7, 6.1, .6, .55, INK, null);
        const fl = frame % 2 ? 4.4 : 2.6;                                      // flame flicker
        poly(g, [[6, 5], [6 - fl, 6.5], [6, 8]], frame % 2 ? INK : MID, null);
        poly(g, [[6, 5.9], [6 - fl * .5, 6.5], [6, 7.1]], frame % 2 ? HOLE : INK, null);
      } else {
        /* shuttle: nose, body, delta wings, tail fin, engine plume */
        poly(g, [[8, 7.2], [4.2, 12.6], [14, 8.5]], INK, HOLE, .7);           // lower wing
        poly(g, [[8, 5.8], [4.2, .6], [14, 4.5]], INK, HOLE, .7);             // upper wing
        poly(g, [[16.6, 4.2], [20.4, 1], [21.6, 4.1]], INK, HOLE, .7);        // tail fin
        g.beginPath();                                                         // fuselage
        g.moveTo(2.4, 6.5); g.lineTo(7, 4.2); g.lineTo(19, 3.9);
        g.quadraticCurveTo(23.9, 5.1, 23.9, 6.5);
        g.quadraticCurveTo(23.9, 7.9, 19, 9.1);
        g.lineTo(7, 8.8); g.closePath(); paint2(g, INK, HOLE, .8);
        g.strokeStyle = gray(HOLE); g.lineWidth = .6;                          // heat-tile line
        g.beginPath(); g.moveTo(8, 8.3); g.lineTo(19, 8.6); g.stroke();
        /* The cargo bay used to be a filled rectangle, which punched the fuselage hollow
           and left the shuttle reading as a bar. Two short hatch lines say the same thing. */
        for (const bx of [15.5, 18]) { g.beginPath(); g.moveTo(bx, 4.4); g.lineTo(bx, 8.4); g.stroke() }
        ell(g, 5.4, 6.5, 1.7, 1.6, HOLE, null);                               // cockpit glass
        ell(g, 5.1, 6.1, .7, .6, INK, null);
        const fl = frame % 2 ? 3.6 : 2.2;
        poly(g, [[2.4, 5.5], [2.4 - fl, 6.5], [2.4, 7.5]], frame % 2 ? INK : MID, null);
      }
    }, theme === 'light');
  }

  /* ======================= sky scene ======================= */
  let SW, SH, SDW, SOX, ink, skyImg, stars, galaxy, bodies, ships, trail, sparks, meteor, nextMeteor, nextShip;
  const SKY_H = 380;

  function buildGalaxy() {
    const R = rng(42), N = floor(clamp(SDW * SH * .055, 16000, 70000)), Rg = SDW * .2;
    const xs = new Float32Array(N), ys = new Float32Array(N);
    const gauss = () => (R() + R() + R() + R() - 2) * 1.05, b = .42, r0 = Rg * .1;
    for (let i = 0; i < N; i++) {
      const k = R(); let r, th;
      if (k < .3) { r = pow(R(), 2) * Rg * .17 + abs(gauss()) * Rg * .03; th = R() * TAU }           // bulge
      else if (k < .4) { r = R() < .5 ? pow(R(), .6) * Rg * .9 : 0; th = R() * TAU }                  // faint disk
      else if (k < .44) { const q = Rg * 1.15; r = q + gauss() * Rg * .05; th = log(q / r0) / b + gauss() * .05 } // companion
      else {
        const q = pow(R(), 1.5);
        r = Rg * (.1 + 2.5 * q);
        th = floor(R() * 2) * PI + log(r / r0) / b + gauss() * (.2 + q * .3 + (R() < .15 ? .5 : 0)); // strays make spurs
        r *= 1 + gauss() * .03;
      }
      xs[i] = cos(th) * r; ys[i] = sin(th) * r;
    }
    return { xs, ys, N, cx: SOX + SDW * .46, cy: SH * .36, tilt: .36, ca: cos(-.36), sa: sin(-.36), a: 0, boost: 0, Rg };
  }
  function drawGalaxy(G, dt) {
    G.boost *= .97;
    G.a += dt * (.035 + G.boost);
    const c = cos(G.a), s = sin(G.a);
    for (let i = 0; i < G.N; i++) {
      const px = G.xs[i], py = G.ys[i], x = px * c - py * s, y = (px * s + py * c) * G.tilt;
      const sx = G.cx + x * G.ca - y * G.sa | 0, sy = G.cy + x * G.sa + y * G.ca | 0;
      if (sx >= 0 && sy >= 0 && sx < SW && sy < SH && hash(i, 3) > (sy / SH - .68) * 3.3) {
        ink[sy * SW + sx] = 2;
        if (theme === 'light' && hash(i, 9) < .4 && sx + 1 < SW) ink[sy * SW + sx + 1] = 2;  // dark dots read thin on paper
      }
    }
  }
  const onGalaxy = (G, x, y) => {
    const dx = x - G.cx, dy = y - G.cy;
    const u = dx * G.ca + dy * G.sa, v = (-dx * G.sa + dy * G.ca) / G.tilt;
    return hypot(u, v) < G.Rg;
  };
  function buildStars() {
    const R = rng(5), list = [], area = SW * SH;
    const add = (n, kind) => {
      for (let i = 0; i < n; i++) {
        const y = R() * SH;
        if (y / SH > .55 && R() < (y / SH - .55) * 2.2) continue;     // thin out towards the page
        list.push({ x: floor(R() * SW), y: floor(y), kind, dim: R() < .35, arm: 2 + A * 2 + floor(R() * 4) + kind * 2, next: R() * 10, start: -9, dur: 0, flare: 0 });
      }
    };
    add(area / 700, 0); add(area / 7000, 1); add(area / 42000, 2); add(area / 110000, 3);
    return list;
  }
  function skyArt() {
    const u = SW < 500 ? .7 : 1;
    const planet = makeRinged(round(26 * u), .6);
    const moon = makeMoon(round(15 * u), 3), moon2 = makeMoon(round(7 * u), 8);
    for (const b of bodies) b.spr = b.key === 'planet' ? planet : b.key === 'moon' ? moon : moon2;
    shipCache.clear();
  }
  const shipCache = new Map();
  function shipFrame(kind, frame, sz) {
    const k = kind + '|' + frame + '|' + sz + '|' + theme;
    let s = shipCache.get(k);
    if (!s) { s = makeShip(kind, frame, sz); shipCache.set(k, s) }
    return s;
  }
  function spawnShip(t) {
    const kinds = ['shuttle', 'rocket', 'rocket', 'ufo', 'satellite'];
    const kind = kinds[floor(rand(0, kinds.length))];
    const dir = Math.random() < .5 ? 1 : -1, sz = rand(.8, 1.25);
    const s = shipFrame(kind, 0, sz);
    ships.push({
      kind, sz, w: s.w, vx: dir * rand(16, 34) * A, vy: rand(-3, 3), boost: 0, beam: 0,
      x: dir > 0 ? -s.w - 2 : SW + 2, y: rand(SH * .08, SH * .62), ph: rand(0, 10),
      bob: rand(1, 3) * A, emit: 0, spr: s
    });
    nextShip = t + rand(5, 13);
  }
  function burst(arr, x, y, n, sp, life) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU), v = sp * rand(.25, 1);
      arr.push({ x, y, vx: cos(a) * v, vy: sin(a) * v, life: life * rand(.5, 1) });
    }
  }

  function setupSky() {
    SH = SKY_H;
    SW = max(320, document.documentElement.clientWidth);
    SDW = min(SW, 1400); SOX = floor((SW - SDW) / 2);
    skyImg = frameFor(skyEl, skyCtx, SW, SH);
    ink = new Uint8Array(SW * SH);
    stars = buildStars(); galaxy = buildGalaxy();
    bodies = [
      { key: 'moon', x: SOX + SDW * .085, y: SH * .14, shimmer: 0 },
      { key: 'planet', x: SOX + SDW * .80, y: SH * .05, shimmer: 0 },
      { key: 'moon2', x: SOX + SDW * .93, y: SH * .30, shimmer: 0 }
    ];
    ships = []; trail = []; sparks = []; meteor = null;
    nextMeteor = performance.now() / 1000 + rand(4, 10);
    nextShip = performance.now() / 1000 + rand(1, 4);
    skyArt();
  }

  let hoverSky = null, canHover = false;
  function hitSky(x, y) {
    for (const sh of ships) {
      const s = sh.spr;
      if (x >= sh.x - 4 && x <= sh.x + s.w + 4 && y >= sh.yy - 4 && y <= sh.yy + s.h + 4
        && inSprite(s, floor(x - sh.x), floor(y - sh.yy), 3)) return { type: sh.kind === 'ufo' ? 'ufo' : sh.kind === 'satellite' ? 'satellite' : 'ship', r: sh };
    }
    if (meteor && hypot(x - meteor.x, y - meteor.y) < 16 * A) return { type: 'meteor', r: meteor };
    for (const b of bodies) {
      const s = b.spr; if (!s) continue;
      if (x >= b.x && x <= b.x + s.w && y >= b.y && y <= b.y + s.h && inSprite(s, floor(x - b.x), floor(y - b.y), 2))
        return { type: b.key === 'planet' ? 'planet' : 'moon', r: b };
    }
    for (const st of stars) if (st.kind >= 1 && hypot(x - st.x, y - st.y) < st.arm + 4) return { type: 'star', r: st };
    if (onGalaxy(galaxy, x, y)) return { type: 'galaxy', r: galaxy };
    return null;
  }
  function clickSky(x, y, cx, cy) {
    const h = hitSky(x, y); if (!h) return;
    const r = h.r;
    if (h.type === 'galaxy') { galaxy.boost = .9; switchTheme(cx, cy); return }
    if (h.type === 'satellite') { if (r.tw === undefined) { r.tw = 0; r.dir = Math.random() < .5 ? -1 : 1; sound.whoosh() } }
    else if (h.type === 'ship') { r.boost = 1; sound.whoosh() }
    else if (h.type === 'ufo') { r.beam = 1.8; sound.beam() }
    else if (h.type === 'moon') { burst(sparks, r.x + r.spr.w / 2, r.y + r.spr.h / 2, 26, 48 * A, 1.1); sound.boom() }
    else if (h.type === 'planet') { r.shimmer = 1.6; sound.chord() }
    else if (h.type === 'meteor') { burst(sparks, meteor.x, meteor.y, 30, 70 * A, .8); meteor = null; sound.boom() }
    else if (h.type === 'star') { r.flare = 1; burst(sparks, r.x, r.y, 10, 30 * A, .6); sound.sparkle(floor(rand(0, 8))) }
  }

  function drawSky(t, dt) {
    ink.fill(0);
    drawGalaxy(galaxy, dt);

    /* stars: steady dots, with the bigger kinds twinkling into a cross */
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      if (t > s.next) { s.start = t; s.dur = rand(.5, 1.4); s.next = t + rand(4, 16); if (s.kind >= 2 && hoverSky) {} }
      const k = s.dur ? clamp((t - s.start) / s.dur, 0, 1) : 1;
      const pulse = s.start < 0 ? 0 : sin(k * PI);
      const fl = s.flare; if (s.flare > 0) s.flare = max(0, s.flare - dt * 2.2);
      const life = max(pulse, fl);
      plot(ink, SW, SH, s.x, s.y, 2);
      if (s.kind === 0) { if (!s.dim && life > .4) { plot(ink, SW, SH, s.x + 1, s.y, 2) } continue }
      const arm = round(s.arm * (.35 + .65 * life) * (1 + fl));
      if (life > .05) {
        for (let a = 1; a <= arm; a++) {
          const fade = 1 - a / (arm + 1);
          if (fade < .18 && hash(a, i) > fade * 4) continue;
          plot(ink, SW, SH, s.x + a, s.y, 2); plot(ink, SW, SH, s.x - a, s.y, 2);
          plot(ink, SW, SH, s.x, s.y + a, 2); plot(ink, SW, SH, s.x, s.y - a, 2);
        }
        if (s.kind >= 2 && life > .5) {
          const d = round(arm * .45);
          for (let a = 1; a <= d; a++) {
            plot(ink, SW, SH, s.x + a, s.y + a, 2); plot(ink, SW, SH, s.x - a, s.y - a, 2);
            plot(ink, SW, SH, s.x + a, s.y - a, 2); plot(ink, SW, SH, s.x - a, s.y + a, 2);
          }
        }
      }
    }

    /* bodies */
    for (const b of bodies) {
      if (!b.spr) continue;
      if (b.shimmer > 0) b.shimmer = max(0, b.shimmer - dt * 1.4);
      const bob = sin(t * .35 + b.x) * 1.2 * A;
      blit(ink, SW, SH, b.spr, b.x, b.y + bob);
      if (b.shimmer > 0) {                                     // a ring of sparks rides out from the rim
        const s = b.spr, cx = b.x + s.w / 2, cy = b.y + bob + s.h / 2, rr = s.w * .5 + (1.6 - b.shimmer) * 26 * A;
        for (let a = 0; a < 46; a++) {
          const an = a / 46 * TAU + t * .6;
          if (hash(a, floor(t * 14)) > b.shimmer * .7) continue;
          plot(ink, SW, SH, cx + cos(an) * rr, cy + sin(an) * rr * .55, 2);
        }
      }
    }

    /* ships */
    if (t > nextShip && ships.length < 4) spawnShip(t);
    for (let i = ships.length - 1; i >= 0; i--) {
      const sh = ships[i];
      sh.boost *= .94;
      if (sh.beam > 0) sh.beam = max(0, sh.beam - dt);
      let ang = 0, drift = 1;
      if (sh.tw !== undefined) {                                // knocked off balance: tilt, drop, steady, carry on
        sh.tw += dt; const p = sh.tw;
        ang = sh.dir * sin(min(p, 2.4) * 2.6) * max(0, 1 - p / 2.6) * .9;
        sh.y += sin(min(p, 1.2) * 2.4) * 26 * dt;
        drift = min(1, p / 2.5);
        if (p > 3.5) sh.tw = undefined;
      }
      sh.x += sh.vx * drift * (1 + sh.boost * 7) * (sh.beam > 0 ? .1 : 1) * dt;
      sh.y += sh.vy * dt;
      sh.yy = sh.y + sin(t * .7 + sh.ph) * sh.bob;
      const base = shipFrame(sh.kind, floor(t * 7 + sh.ph) % 2, sh.sz);
      sh.spr = sh.vx > 0 ? base : flipped(base);
      if (ang) rotBlit(ink, SW, SH, sh.spr, sh.x, sh.yy, ang); else blit(ink, SW, SH, sh.spr, sh.x, sh.yy);
      if (sh.beam > 0) {                                        // dithered tractor beam
        const cx = sh.x + sh.spr.w / 2, top = sh.yy + sh.spr.h - 2, len = 46 * A;
        for (let y = 0; y < len; y++) for (let x = -5 * A - y * .35; x <= 5 * A + y * .35; x++)
          if ((1 - y / len) * .55 > bayer(x + 99 | 0, y + floor(t * 20))) plot(ink, SW, SH, cx + x, top + y, 2);
      }
      if ((sh.kind === 'shuttle' || sh.kind === 'rocket') && (sh.emit += dt) > (sh.boost > .1 ? .02 : .09)) {
        sh.emit = 0;
        trail.push({ x: sh.vx > 0 ? sh.x + 2 : sh.x + sh.spr.w - 2, y: sh.yy + sh.spr.h / 2 + rand(-1.5, 1.5) * A, life: rand(.7, 1.6) });
      }
      if (sh.x < -sh.spr.w - 6 || sh.x > SW + 6) ships.splice(i, 1);
    }
    for (let i = trail.length - 1; i >= 0; i--) {
      const p = trail[i];
      if ((p.life -= dt) <= 0) trail.splice(i, 1);
      else if (p.life > .3 || hash(i, floor(t * 12)) < .5) plot(ink, SW, SH, p.x, p.y, 2);
    }

    /* meteor */
    if (t > nextMeteor) { meteor = { x: SW * rand(.45, .95), y: rand(4, SH * .3), life: 0 }; nextMeteor = t + rand(6, 18) }
    if (meteor) {
      meteor.life += dt; meteor.x -= 170 * A * dt; meteor.y += 42 * A * dt;
      const fade = min(1, meteor.life * 8) * (1 - meteor.life);
      for (let k = 0; k < 64 * A; k++) {
        if (k > 12 && hash(k, 3) > (1 - k / 64 / A) * 1.1 * fade) continue;
        plot(ink, SW, SH, meteor.x + k, meteor.y - k * .25, 2);
      }
      for (let k = -2; k <= 2; k++) { plot(ink, SW, SH, meteor.x + k, meteor.y, 2); plot(ink, SW, SH, meteor.x, meteor.y + k, 2) }
      if (meteor.life >= 1) meteor = null;
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      if ((p.life -= dt) <= 0) { sparks.splice(i, 1); continue }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 14 * dt;
      plot(ink, SW, SH, p.x, p.y, 2);
    }
    skyEl.style.cursor = canHover && hoverSky ? 'pointer' : '';
    paint(skyCtx, skyImg, ink);
  }

  /* ======================= ground art ======================= */
  let PW, PH, gbuf, groundBase, groundImg, ents, cats, dusts, motes, rings2, HY, horizon;
  const GROUND_H = 300;

  function makeCat(frame, sz) {
    const w = round(26 * sz), h = round(20 * sz);
    return sprite(round(w * A), round(h * A), g => {
      g.scale(w * A / 26, h * A / 20);   // relative, so sprite()'s 3x supersample survives
      g.lineCap = g.lineJoin = 'round';
      const step = frame % 2 ? 1 : -1;
      /* A cat renders at roughly 1.4 real pixels per design unit, so anything finer than
         about 1.5 units dithers into noise: no whiskers, no collar, two stripes only.
         The silhouette carries INK with no outline — a dark outline is invisible against
         the dark page and only eats into the shape, and the light theme gets its outline
         from sprite()'s inv edge pass for free. */
      g.strokeStyle = gray(INK);
      g.lineWidth = 2.1;                                          // tail, curling up behind
      g.beginPath(); g.moveTo(7, 11.4);
      g.quadraticCurveTo(2, 11 + step * 1.4, 3.6, 3.8 + step * 1); g.stroke();
      g.lineWidth = 2.4;                                          // four legs, alternating stride
      [[9.2, step], [12, -step], [15.6, -step], [18.4, step]].forEach(([x, sd]) => {
        g.beginPath(); g.moveTo(x, 12.8); g.lineTo(x + sd * 1.2, 18.6); g.stroke();
      });
      ell(g, 13, 10.4, 7.2, 4.4, INK, null);                      // body
      poly(g, [[16.4, 5.2], [16.6, .4], [20, 4.2]], INK, null);   // ears, well separated
      poly(g, [[22.2, 3.8], [25, .8], [25.2, 5.6]], INK, null);
      ell(g, 20.8, 7.6, 4.8, 4.4, INK, null);                     // head, large enough to read
      poly(g, [[17.5, 4.3], [17.6, 2.2], [19, 3.8]], HOLE, null); // inner ear
      poly(g, [[22.9, 3.7], [24.3, 2.3], [24.4, 4.7]], HOLE, null);
      ell(g, 19.1, 7, .8, .95, HOLE, null);                       // eyes
      ell(g, 22.5, 7, .8, .95, HOLE, null);
      poly(g, [[20.8, 8.8], [20, 10], [21.6, 10]], HOLE, null);   // muzzle
      g.strokeStyle = gray(HOLE); g.lineWidth = .95;              // two stripes, short of the belly
      for (const x of [10.6, 13.4]) {
        g.beginPath(); g.moveTo(x, 7.6); g.quadraticCurveTo(x + .8, 10.4, x, 13.2); g.stroke();
      }
    }, theme === 'light');
  }
  const catCache = new Map();
  function catFrame(frame, sz) {
    const k = frame + '|' + sz + '|' + theme;
    let s = catCache.get(k); if (!s) { s = makeCat(frame, sz); catCache.set(k, s) } return s;
  }
  function makePlant(seed, sz) {
    const R = rng(seed), w = round(30 * sz), h = round(38 * sz);
    const orbs = [];
    const s = sprite(round(w * A), round(h * A), g => {
      const S = w * A / 30, T = h * A / 38;
      g.scale(S, T);   // relative, so sprite()'s 3x supersample survives
      g.lineCap = g.lineJoin = 'round';
      /* A curved stalk that forks into arcs tipped with bulbs — the reference's plants
         bend; straight spokes from a single node read as an antenna, not a plant. */
      const lean = (R() - .5) * 7, node = 11 + R() * 3;
      g.strokeStyle = gray(INK); g.lineWidth = 1.8;
      g.beginPath(); g.moveTo(15, 38);
      g.quadraticCurveTo(15 + lean, 25, 15 + lean * .6, node); g.stroke();
      const hub = [15 + lean * .6, node];
      const n = 2 + floor(R() * 3);
      for (let i = 0; i < n; i++) {
        const a = -PI / 2 + (i - (n - 1) / 2) * (.52 + R() * .2), L = 7.5 + R() * 5;
        const ex = hub[0] + cos(a) * L, ey = hub[1] + sin(a) * L;
        const mx = hub[0] + cos(a) * L * .45 - sin(a) * L * .3;    // bow the branch outwards
        const my = hub[1] + sin(a) * L * .45 + cos(a) * L * .3;
        g.lineWidth = 1.2; g.beginPath(); g.moveTo(hub[0], hub[1]);
        g.quadraticCurveTo(mx, my, ex, ey); g.stroke();
        ell(g, ex, ey, 2.6, 2.6, INK, HOLE, .8);                   // bulb
        ell(g, ex + .3, ey + .3, 1.2, 1.2, HOLE, null);            // dark core (ink on paper)
        orbs.push({ x: ex * S, y: ey * T });
      }
      for (const sd of [-1, 1]) {                                  // a leaf either side of the stalk
        const ly = 26 + R() * 5;
        g.beginPath(); g.moveTo(15 + lean * .35, ly);
        g.quadraticCurveTo(15 + lean * .35 + sd * 5.5, ly - 3.2, 15 + lean * .35 + sd * 7.5, ly + .6);
        g.quadraticCurveTo(15 + lean * .35 + sd * 4.5, ly + 2.4, 15 + lean * .35, ly);
        g.closePath(); paint2(g, INK, HOLE, .6);
      }
      ell(g, 15, 37.2, 5.2, 1.7, INK, HOLE, .7);                   // root pad
    }, theme === 'light');
    s.orbs = orbs; return s;
  }
  function makeCrystal(seed, sz) {
    const R = rng(seed), w = round(28 * sz), h = round(30 * sz);
    return sprite(round(w * A), round(h * A), g => {
      g.scale(w * A / 28, h * A / 30);   // relative, so sprite()'s 3x supersample survives
      g.lineJoin = 'miter';
      /* A cluster of angular shards sharing a base, tallest in the middle — the reference's
         crystals come in groups, and each shard carries one shaded facet so the form reads. */
      const n = 3 + floor(R() * 2);
      const shards = [];
      for (let i = 0; i < n; i++) {
        const t = n === 1 ? .5 : i / (n - 1);
        shards.push({
          bx: 7 + t * 14 + (R() - .5) * 1.6,
          /* Stubby and broad. Tall narrow spikes dithered into something closer to
             feathers than to a mineral; a shard needs to be wider than it is slender. */
          hh: (8 + R() * 5) * (1 - abs(t - .5) * .55) + 7,
          ww: 4 + R() * 2.4,
          jit: (R() - .5) * 1.8
        });
      }
      shards.sort((a, b) => a.hh - b.hh);                          // short shards in front
      for (const sh of shards) {
        const { bx, hh, ww, jit } = sh;
        const apex = [bx + jit, 30 - hh], l = [bx - ww, 30 - hh * .42], r = [bx + ww, 30 - hh * .36];
        poly(g, [[bx - ww * .7, 30], l, apex, r, [bx + ww * .7, 30]], INK, HOLE, 1);
        /* One ridge line per shard. A 50%-grey side facet just dithered into noise at
           this size; a single seam gives the same read of a faceted solid. */
        g.strokeStyle = gray(HOLE); g.lineWidth = .9;
        g.beginPath(); g.moveTo(apex[0], apex[1]);
        g.lineTo(bx + ww * .22, 30 - hh * .25); g.stroke();        // stops short of the base
      }
      /* MID, not HOLE: a solid shadow inverts to a black puddle under the cluster on the
         light theme. At mid tone it dithers to a soft smudge in both themes. */
      ell(g, 14, 29.6, 10, 1.3, MID, null);                        // contact shadow at the base
    }, theme === 'light');
  }
  function makeBeacon(sz) {
    const w = round(18 * sz), h = round(42 * sz);
    return sprite(round(w * A), round(h * A), g => {
      g.scale(w * A / 18, h * A / 42);   // relative, so sprite()'s 3x supersample survives
      g.lineCap = g.lineJoin = 'round';
      g.strokeStyle = gray(INK); g.lineWidth = 1.5;                // guyed mast
      g.beginPath(); g.moveTo(4, 42); g.lineTo(9, 12); g.lineTo(14, 42); g.stroke();
      g.lineWidth = 1;                                             // cross-bracing
      for (const [y, k] of [[34, .82], [27, .6], [20, .38]]) {
        g.beginPath(); g.moveTo(9 - 5 * k, y); g.lineTo(9 + 5 * k, y); g.stroke();
      }
      ell(g, 9, 9, 3.6, 3.6, INK, HOLE, 1);                        // lamp housing
      ell(g, 9, 9, 1.7, 1.7, HOLE, null);
      ell(g, 9, 41, 6, 1.6, INK, HOLE, .7);                        // base pad
    }, theme === 'light');
  }
  /* tone is perceived brightness everywhere: the dither turns it into ink density,
     and `inv` flips it for the light theme so a lit face stays light on paper. */
  function makeCrater(r, seed) {
    const R = rng(seed), d = r * 2 + 1, squash = .36 + R() * .12;
    const wob = R() * 6.2;
    return raster(round(d * A), round(d * A * squash), (x, y) => {
      const nx = (x / A - r) / r, ny = (y / A / squash - r) / r;
      const rr = hypot(nx, ny) * (1 + .055 * sin(Math.atan2(ny, nx) * 3 + wob));   // slightly irregular
      if (rr > 1) return -1;
      const lit = -nx * .64 - ny * .77;                      // light from the upper left
      if (rr > .76) {                                        // raised rim catches the light
        const k = (rr - .76) / .24;
        return clamp(.42 + lit * .34 - k * .28, 0, 1);          // softer rim: it was blowing out to solid white
      }
      /* Bowl kept near mid-tone so it dithers to a stippled dish. At .2 it inverted to
         almost solid ink on the light theme and every crater became a black blob. */
      const wall = clamp((rr / .76) * 1.15, 0, 1);           // far wall lit, near wall in shadow
      return clamp(.46 - lit * .3 * wall + (1 - wall) * .04, 0, 1);
    }, theme === 'light');
  }

  function buildGround() {
    PW = max(320, document.documentElement.clientWidth);
    PH = GROUND_H;
    groundImg = frameFor(groundEl, groundCtx, PW, PH);
    gbuf = new Uint8Array(PW * PH);
    const R = rng(91);
    HY = round(PH * .30);
    horizon = new Int16Array(PW);
    for (let x = 0; x < PW; x++) {
      horizon[x] = round(HY + sin(x * .0061 + 1.1) * PH * .055 + sin(x * .0143 + 3.4) * PH * .026 + sin(x * .0033 + .4) * PH * .04);
    }
    ents = [];
    /* Props are sized against the 300px plain: a plant is about a sixth of its height.
       At the old scale a single plant stood taller than the horizon and the plain read
       as two or three giant objects instead of a landscape. */
    const sz = PW < 700 ? .46 : .72;
    const csz = PW < 700 ? 1 : 1.5;                               // craters keep their own scale
    const n = max(7, round(PW / 115));
    for (let i = 0; i < n; i++) {
      const x = round((i + .5 + (R() - .5) * .55) * PW / n);
      const k = R();
      if (k < .45) { const z = sz * (.8 + R() * .5), s = makePlant(100 + i, z); ents.push({ type: 'plant', x, sz: z, seed: 100 + i, spr: s, orbs: s.orbs, flare: 0 }) }
      else if (k < .8) { const z = sz * (1.05 + R() * .5); ents.push({ type: 'crystal', x, sz: z, seed: 200 + i, spr: makeCrystal(200 + i, z), flare: 0 }) }
      else ents.push({ type: 'beacon', x, sz, seed: 0, spr: makeBeacon(sz), pulse: 0, flare: 0 });
    }
    for (const e of ents) e.y = horizon[clamp(e.x, 0, PW - 1)] + round((.08 + R() * .52) * (PH - HY));
    ents.sort((a, b) => a.y - b.y);                              // nearer props draw over farther ones
    /* craters scattered across the regolith */
    ents.craters = [];
    for (let i = 0; i < max(3, round(PW / 330)); i++) {        // sparse: craters are backdrop, not subject
      const r = round((9 + R() * 16) * csz * .8), x = round(R() * PW);
      ents.craters.push({ r, seed: 300 + i, spr: makeCrater(r, 300 + i), x, y: horizon[clamp(x, 0, PW - 1)] + round((.1 + R() * .7) * (PH - HY)) });
    }
    bakeGround();
    cats = []; dusts = []; motes = []; rings2 = [];
    const cn = PW < 700 ? 1 : 2;
    for (let i = 0; i < cn; i++) {
      const x = PW * (.22 + .56 * R());
      cats.push({
        x, y: horizon[clamp(round(x), 0, PW - 1)] + (PH - HY) * (.45 + R() * .35),
        tx: x, dir: 1, sz: sz * (1.15 + R() * .3), ph: R() * 9, idle: rand(1, 4), hop: 0
      });
    }
  }
  /* The regolith never moves, so its fbm is dithered once and memcpy'd each frame.
     Recomputing it per frame cost ~5M hash calls at 1920px. */
  function bakeGround() {
    groundBase = new Uint8Array(PW * PH);
    for (let y = HY - 14; y < PH; y++) {
      const row = y * PW;
      for (let x = 0; x < PW; x++) {
        if (y < horizon[x]) continue;
        const depth = (y - horizon[x]) / max(1, PH - horizon[x]);
        /* Rolling dunes carry the shape; a fine grain breaks up the dither pattern.
           Kept light on purpose — a monotonic depth ramp just reads as a grey wash. */
        const dune = fbm(x * .0042, y * .0085, 3);
        const grain = fbm(x * .055, y * .095, 2);
        /* Most of the contrast comes from the dunes, barely any from depth. A depth-led
           ramp made the whole surface one grey wash; the reference reads as a light,
           evenly stippled plain with the shadowed side of each dune picked out. */
        const tone = clamp(.105 + depth * .07 + (dune - .5) * .34 + (grain - .5) * .22, 0, 1);
        if (tone > bayer(x, y)) groundBase[row + x] = 2;
      }
    }
    /* loose rubble, thickening towards the foreground */
    for (let i = 0; i < PW * 1.1; i++) {
      const x = floor(hash(i, 17) * PW), f = hash(i, 31);
      const y = floor(HY + f * f * (PH - HY));
      if (y <= horizon[x] || y >= PH - 1) continue;
      groundBase[y * PW + x] = 2;
      if (hash(i, 53) < .3 && x + 1 < PW) groundBase[y * PW + x + 1] = 2;
    }
    for (let x = 0; x < PW; x++) {                                 // a crisp horizon line
      groundBase[horizon[x] * PW + x] = 2;
      if (hash(x, 1) < .5 && horizon[x] + 1 < PH) groundBase[(horizon[x] + 1) * PW + x] = 2;
    }
    for (const c of ents.craters) blit(groundBase, PW, PH, c.spr, c.x - c.spr.w / 2, c.y - c.spr.h / 2);
  }
  const groundY = x => horizon[clamp(round(x), 0, PW - 1)];
  const clampX = x => clamp(x, 12, PW - 12);
  const clampY = y => clamp(y, HY + 6, PH - 10);
  function dust(x, y, n) { for (let i = 0; i < n; i++) dusts.push({ x, y, vx: rand(-20, 20), vy: rand(-26, -6), life: rand(.3, .8) }) }
  function spores(x, y, n) { for (let i = 0; i < n; i++) motes.push({ x: x + rand(-5, 5), y, vx: rand(-9, 9), vy: rand(-22, -6), life: rand(.7, 1.6) }) }
  function sendCat(x, y) {
    let best = null, bd = 1e9;
    for (const c of cats) { const d = hypot(c.x - x, c.y - y); if (d < bd) { bd = d; best = c } }
    if (best) { best.tx = x; best.ty = y; best.idle = 0 }
  }
  function clickGround(x, y) {
    for (const c of cats) {
      const s = catFrame(0, c.sz);
      if (x >= c.x - s.w / 2 - 4 && x <= c.x + s.w / 2 + 4 && y >= c.y - s.h - 4 && y <= c.y + 4) { sound.meow(); c.hop = 1; return }
    }
    for (const e of ents) {
      const s = e.spr, top = e.y - s.h;
      if (x >= e.x - s.w / 2 - 4 && x <= e.x + s.w / 2 + 4 && y >= top - 4 && y <= e.y + 4) {
        if (e.type === 'plant' && e.orbs && e.orbs.length) {
          e.flare = 1.4; sound.sparkle(floor(rand(0, 8)));
          e.orbs.forEach(o => { for (let i = 0; i < 6; i++) motes.push({ x: e.x - s.w / 2 + o.x + rand(-3, 3), y: top + o.y, vx: rand(-10, 10), vy: rand(-24, -8), life: rand(.7, 1.5) }) });
        } else if (e.type === 'plant') { spores(e.x, top + 4, 7); sound.pop() }
        else if (e.type === 'crystal') {
          sound.sparkle(floor(rand(0, 8)));
          for (let i = 0; i < 14; i++) motes.push({ x: e.x + rand(-16, 16), y: e.y - rand(4, s.h * .9), vx: rand(-14, 14), vy: rand(-30, -6), life: rand(.4, .9) });
        } else { sound.blipUp(); e.pulse = 1.6; e.flare = 1.4; rings2.push({ x: e.x, y: top + 8, r: 2, v: 70, life: .8 }) }
        return;
      }
    }
    if (y > HY) { sound.thud(); dust(x, y, 9); sendCat(clampX(x), clampY(y)) }
  }

  function drawGround(t, dt) {
    gbuf.set(groundBase);                                         // the static regolith, baked once

    /* props */
    for (const e of ents) {
      const s = e.spr;
      if (e.flare > 0) e.flare = max(0, e.flare - dt * 1.6);
      if (e.type === 'beacon' && e.pulse > 0) e.pulse = max(0, e.pulse - dt * 1.1);
      const sway = e.type === 'plant' ? sin(t * .7 + e.x * .05) * 1.2 * A : 0;
      blit(gbuf, PW, PH, s, e.x - s.w / 2 + sway, e.y - s.h);
      if (e.flare > 0) {
        const n = round(14 * e.flare);
        for (let i = 0; i < n; i++) {
          const a = i / n * TAU + t;
          plot(gbuf, PW, PH, e.x + cos(a) * (s.w * .6 + (1.4 - e.flare) * 20), e.y - s.h * .7 + sin(a) * 10, 2);
        }
      }
      if (e.type === 'beacon' && e.pulse > 0) {
        const rr = (1.6 - e.pulse) * 46 * A;
        for (let a = 0; a < 40; a++) {
          const an = a / 40 * TAU;
          if (hash(a, floor(t * 12)) > e.pulse * .6) continue;
          plot(gbuf, PW, PH, e.x + cos(an) * rr, e.y - s.h + 8 + sin(an) * rr * .35, 2);
        }
      }
    }
    for (let i = rings2.length - 1; i >= 0; i--) {
      const r = rings2[i]; r.r += r.v * dt;
      if ((r.life -= dt) <= 0) { rings2.splice(i, 1); continue }
      for (let a = 0; a < 44; a++) {
        const an = a / 44 * TAU;
        if (hash(a, i) > r.life) continue;
        plot(gbuf, PW, PH, r.x + cos(an) * r.r, r.y + sin(an) * r.r * .35, 2);
      }
    }

    /* astronaut cats */
    for (const c of cats) {
      if (c.hop > 0) c.hop = max(0, c.hop - dt * 3);
      const tx = c.tx, ty = c.ty === undefined ? c.y : c.ty;
      const dx = tx - c.x, dy = ty - c.y, d = hypot(dx, dy);
      let walking = false;
      if (d > 3) {
        walking = true;
        const sp = 34 * A * dt;
        c.x += dx / d * min(sp, d); c.y += dy / d * min(sp, d);
        c.dir = dx > 0 ? 1 : -1;
        if (hash(round(c.x), round(t * 4)) < .08) dust(c.x, c.y + 2, 1);
      } else if ((c.idle -= dt) <= 0) {                           // wander on their own
        c.tx = clampX(c.x + rand(-120, 120)); c.ty = clampY(c.y + rand(-26, 26)); c.idle = rand(2, 7);
      }
      c.y = clamp(c.y, groundY(c.x) + 4, PH - 8);
      const frame = walking ? floor(t * 7) % 2 : 0;
      const base = catFrame(frame, c.sz);
      const s = c.dir > 0 ? base : flipped(base);
      const lift = c.hop > 0 ? sin(c.hop * PI) * 7 * A : 0;
      blit(gbuf, PW, PH, s, c.x - s.w / 2, c.y - s.h - lift);
      if (c.hop > 0) {                                            // a little exclamation of motes
        for (let i = 0; i < 5; i++) {
          const a = -PI / 2 + (i - 2) * .4;
          plot(gbuf, PW, PH, c.x + cos(a) * 14 * (1.2 - c.hop), c.y - s.h - 6 + sin(a) * 10 * (1.2 - c.hop), 2);
        }
      }
    }

    for (let i = dusts.length - 1; i >= 0; i--) {
      const p = dusts[i];
      if ((p.life -= dt) <= 0) { dusts.splice(i, 1); continue }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 30 * dt;
      if (hash(i, floor(t * 14)) < p.life * 2) plot(gbuf, PW, PH, p.x, p.y, 2);
    }
    for (let i = motes.length - 1; i >= 0; i--) {
      const p = motes[i];
      if ((p.life -= dt) <= 0) { motes.splice(i, 1); continue }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 6 * dt;
      if (p.life > .25 || hash(i, floor(t * 10)) < .5) plot(gbuf, PW, PH, p.x, p.y, 2);
    }
    paint(groundCtx, groundImg, gbuf);
  }

  /* ======================= wiring ======================= */
  addEventListener('pointermove', e => { if (e.pointerType === 'mouse') canHover = true }, { once: true });
  const pointIn = (el, e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] };
  skyEl.addEventListener('click', e => { const [x, y] = pointIn(skyEl, e); clickSky(x, y, e.clientX, e.clientY) });
  skyEl.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    const [x, y] = pointIn(skyEl, e);
    const h = hitSky(x, y);
    if (h && h.type === 'star' && (!hoverSky || hoverSky.r !== h.r)) sound.twinkle();
    hoverSky = h;
  });
  skyEl.addEventListener('pointerleave', () => { hoverSky = null });
  groundEl.addEventListener('click', e => { const [x, y] = pointIn(groundEl, e); clickGround(x, y) });

  onThemeChange = () => {
    if (bodies) skyArt();
    catCache.clear();
    if (ents) { buildGroundProps(); bakeGround() }   // crater sprites carry the theme, so re-bake
  };
  function buildGroundProps() {                                   // sprites carry the theme, so rebuild them in place
    for (const e of ents) {
      if (e.type === 'plant') { const s = makePlant(e.seed, e.sz); e.spr = s; e.orbs = s.orbs }
      else if (e.type === 'crystal') e.spr = makeCrystal(e.seed, e.sz);
      else e.spr = makeBeacon(e.sz);
    }
    for (const c of ents.craters) c.spr = makeCrater(c.r, c.seed);
  }
  window.__repaintScene = () => { const t = performance.now() / 1000; drawSky(t, 0); drawGround(t, 0) };

  function setup() {
    A = document.documentElement.clientWidth < 700 ? 1 : 2;
    setupSky(); buildGround();
    skyEl.setAttribute('data-ready', ''); groundEl.setAttribute('data-ready', '');
  }

  let last = 0, timer, width = 0, rafId = 0;
  const STEP = 33;                                                // ~30fps, like a hand-cranked projector
  function frame(ts) {
    rafId = requestAnimationFrame(frame);
    if (ts - last < STEP) return;
    const dt = min(.1, (ts - last) / 1000); last = ts;
    drawSky(ts / 1000, dt); drawGround(ts / 1000, dt);
    if (oldLut && performance.now() - fadeAt > FADE_MS) oldLut = null;
  }
  /* The loop is start/stoppable so the motion button can switch the scene to life or
     back to a single still frame without a reload. */
  function startLoop() { if (!rafId) { last = performance.now(); rafId = requestAnimationFrame(frame) } }
  function stopLoop() { if (rafId) cancelAnimationFrame(rafId); rafId = 0 }

  function setMotion(on, quiet) {
    RM = !on;
    store.set('motion', on ? 'on' : 'off');
    document.documentElement.dataset.motion = on ? 'on' : 'off';
    const b = $('#motion');
    if (b) {
      b.setAttribute('aria-label', 'Motion ' + (on ? 'on' : 'off'));
      b.setAttribute('aria-pressed', String(on));
      b.classList.toggle('off', !on);
      const x = $('#mon'), y = $('#moff');
      if (x && y) { x.style.display = on ? '' : 'none'; y.style.display = on ? 'none' : '' }
    }
    if (on) startLoop(); else { stopLoop(); if (window.__repaintScene) window.__repaintScene() }
    if (!quiet) window.dispatchEvent(new CustomEvent('motionchange', { detail: { on } }));
  }
  window.__setMotion = setMotion;

  setup(); width = document.documentElement.clientWidth;
  setMotion(!RM, true);
  const mb = $('#motion');
  if (mb) mb.addEventListener('click', () => setMotion(RM));
  /* Follow the OS if the visitor has never chosen for themselves. */
  RMQ.addEventListener('change', e => { if (!store.get('motion')) setMotion(!e.matches) });
  addEventListener('resize', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (document.documentElement.clientWidth === width) return;  // ignore mobile URL-bar resizes
      width = document.documentElement.clientWidth; setup();
    }, 180);
  });
})();
