/* site.js — page chrome: tagline, reveals, avatar, film strips, command palette. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  /* scene.js owns the motion preference and mirrors it onto <html data-motion>, so the
     page chrome follows the same switch rather than reading the OS a second time. */
  const RM = () => document.documentElement.dataset.motion === 'off';

  /* ---------- rotating tagline ---------- */
  const WORDS = ['Build Things That Actually Ship', 'Clean APIs, Useful Dashboards',
    'Backend Systems, End to End', 'Python · FastAPI · PostgreSQL'];
  const mw = $('#mw');
  let wi = 0;
  /* Each character animates on its own, but a bare run of character spans lets the
     browser break a line anywhere — "Build Things That Act / ually Ship". Grouping the
     characters into a word wrapper keeps breaks between words. */
  const draw = w => {
    mw.innerHTML = '';
    let i = 0;
    w.split(' ').forEach((word, wi) => {
      if (wi) {
        const sp = document.createElement('span');
        sp.className = 'ch'; sp.textContent = ' '; sp.style.setProperty('--i', i++);
        mw.appendChild(sp);
      }
      const holder = document.createElement('span');
      holder.className = 'wd';
      [...word].forEach(c => {
        const sp = document.createElement('span');
        sp.className = 'ch'; sp.textContent = c; sp.style.setProperty('--i', i++);
        holder.appendChild(sp);
      });
      mw.appendChild(holder);
    });
  };
  draw(WORDS[0]);
  setInterval(() => {
    if (document.hidden || RM()) return;        // checked per tick, so the toggle takes effect at once
    wi = (wi + 1) % WORDS.length;
    mw.classList.remove('in'); mw.classList.add('out');
    setTimeout(() => { draw(WORDS[wi]); mw.classList.remove('out'); mw.classList.add('in') },
      mw.children.length * 13 + 320);
  }, 3400);

  /* ---------- reveal on scroll ---------- */
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target) }
  }), { threshold: .06 });
  $$('.rv').forEach((el, i) => { el.style.transitionDelay = (i % 5) * 70 + 'ms'; io.observe(el) });

  /* ---------- floating contact ---------- */
  const fab = $('#fab');
  const onScroll = () => fab.classList.toggle('up', scrollY > 260);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- avatar: pixel dissolve + status ---------- */
  const pop = $('#pop'), av = $('#av'), avimg = $('#avimg'), cv = av.querySelector('canvas');
  const SRC = ['assets/profile.jpg', 'assets/profile-real.jpg'];
  let alt = false, busy = false;
  const pre = new Image(); pre.src = SRC[1];
  const off = document.createElement('canvas'), octx = off.getContext('2d'), ctx = cv.getContext('2d');
  const cover = (iw, ih, cw, ch) => { const s = Math.max(cw / iw, ch / ih), sw = cw / s, sh = ch / s; return [(iw - sw) / 2, (ih - sh) / 2, sw, sh] };
  const pix = (img, block) => {
    const w = cv.width, h = cv.height, [sx, sy, sw, sh] = cover(img.naturalWidth, img.naturalHeight, w, h);
    ctx.imageSmoothingEnabled = false;
    if (block <= 1) { ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h); return }
    const tw = Math.max(1, Math.round(w / block)), th = Math.max(1, Math.round(h / block));
    off.width = tw; off.height = th; octx.drawImage(img, sx, sy, sw, sh, 0, 0, tw, th);
    ctx.clearRect(0, 0, w, h); ctx.drawImage(off, 0, 0, tw, th, 0, 0, w, h);
  };
  const swap = () => {
    if (busy) return;
    if (RM()) { alt = !alt; avimg.src = SRC[alt ? 1 : 0]; return }
    busy = true;
    const dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = 46 * dpr; cv.height = 46 * dpr; cv.style.opacity = 1;
    const to = new Image(); to.src = SRC[alt ? 0 : 1];
    const D = 560, MAX = 14, t0 = performance.now();
    const step = now => {
      const t = Math.min(1, (now - t0) / D), half = t < .5;
      const block = Math.max(1, Math.round(1 + (half ? t * 2 : (1 - t) * 2) * (MAX - 1)));
      pix(half || !to.complete || !to.naturalWidth ? avimg : to, block);
      if (t < 1) requestAnimationFrame(step);
      else { alt = !alt; avimg.src = SRC[alt ? 1 : 0]; cv.style.opacity = 0; busy = false }
    };
    requestAnimationFrame(step);
  };
  const go = () => { pop.classList.toggle('open'); swap() };
  av.addEventListener('click', go);
  av.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go() } });
  document.addEventListener('click', e => { if (!pop.contains(e.target) && !av.contains(e.target)) pop.classList.remove('open') });
  const clock = () => {
    const t = new Date(Date.now() + (330 + new Date().getTimezoneOffset()) * 60000);
    $('#ist').textContent = String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0');
  };
  clock(); setInterval(clock, 30000);

  /* ---------- film strips + modal ---------- */
  $$('.sprockets').forEach(s => { for (let i = 0; i < 8; i++) s.appendChild(document.createElement('i')) });
  const modal = $('#modal');
  const open = b => {
    $('#modalimg').src = b.querySelector('img').src;
    $('#modalimg').alt = b.dataset.t;
    $('#modalt').textContent = b.dataset.t;
    $('#modaltag').textContent = b.dataset.tag;
    $('#modald').textContent = b.dataset.d;
    modal.classList.add('open');
  };
  $$('.frame').forEach(b => b.addEventListener('click', () => open(b)));
  const close = () => modal.classList.remove('open');
  $('#modalx').addEventListener('click', close);
  modal.addEventListener('click', e => { if (e.target === modal) close() });

  /* ---------- contact composer ---------- */
  const ADDR = 'gauravsingx@gmail.com';
  const cmp = $('#compose'), cmpForm = $('#cmpform'), cmpStatus = $('#cmpstatus');

  /* Dial codes as "<region><code>", so the country names come from the browser's own
     locale data instead of a hand-written English list. */
  const DIAL = ('AF93 AL355 DZ213 AD376 AO244 AR54 AM374 AU61 AT43 AZ994 BH973 BD880 BY375 BE32 BZ501 BJ229 BT975 '
    + 'BO591 BA387 BW267 BR55 BN673 BG359 BF226 BI257 KH855 CM237 CA1 CV238 CF236 TD235 CL56 CN86 CO57 CG242 CD243 '
    + 'CR506 CI225 HR385 CU53 CY357 CZ420 DK45 DJ253 DO1809 EC593 EG20 SV503 GQ240 ER291 EE372 SZ268 ET251 FJ679 '
    + 'FI358 FR33 GA241 GM220 GE995 DE49 GH233 GR30 GT502 GN224 GW245 GY592 HT509 HN504 HK852 HU36 IS354 IN91 ID62 '
    + 'IR98 IQ964 IE353 IL972 IT39 JM1876 JP81 JO962 KZ7 KE254 KW965 KG996 LA856 LV371 LB961 LS266 LR231 LY218 LI423 '
    + 'LT370 LU352 MO853 MG261 MW265 MY60 MV960 ML223 MT356 MR222 MU230 MX52 MD373 MC377 MN976 ME382 MA212 MZ258 '
    + 'MM95 NA264 NP977 NL31 NZ64 NI505 NE227 NG234 KP850 MK389 NO47 OM968 PK92 PS970 PA507 PG675 PY595 PE51 PH63 '
    + 'PL48 PT351 QA974 RO40 RU7 RW250 SA966 SN221 RS381 SC248 SL232 SG65 SK421 SI386 SO252 ZA27 KR82 SS211 ES34 '
    + 'LK94 SD249 SR597 SE46 CH41 SY963 TW886 TJ992 TZ255 TH66 TG228 TO676 TT1868 TN216 TR90 TM993 UG256 UA380 '
    + 'AE971 GB44 US1 UY598 UZ998 VE58 VN84 YE967 ZM260 ZW263').split(' ');

  if (cmp && cmpForm) {
    const ccSel = $('#cmpcc');
    let names; try { names = new Intl.DisplayNames([navigator.language || 'en'], { type: 'region' }) } catch (e) {}
    /* No flag emoji: Windows ships no country-flag glyphs, so they degrade to a second
       copy of the region letters ("CA CA +1"). The country name reads better anyway. */
    const list = DIAL.map(c => ({ r: c.slice(0, 2), d: '+' + c.slice(2) }))
      .map(c => ({ ...c, n: (names && names.of(c.r)) || c.r }))
      .sort((a, b) => a.n.localeCompare(b.n));
    const esc = x => x.replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
    ccSel.innerHTML = list.map(c =>
      '<option value="' + esc(c.d) + '" data-r="' + c.r + '">' + esc(c.n) + ' ' + esc(c.d) + '</option>').join('');
    let home = 'IN';
    try { const r = new Intl.Locale(navigator.language).maximize().region; if (list.some(c => c.r === r)) home = r } catch (e) {}
    const hit = [...ccSel.options].find(o => o.dataset.r === home);
    if (hit) ccSel.value = hit.value;

    const NL = String.fromCharCode(10);
    const val = id => ($(id).value || '').trim();
    /* There is no server behind this form, so the message is handed to the visitor's own
       mail client fully composed. Nothing is silently dropped and nothing is faked. */
    const buildMailto = () => {
      const body = [
        val('#cmpmsg'),
        '',
        '--',
        val('#cmpname') && 'Name: ' + val('#cmpname'),
        val('#cmpemail') && 'Email: ' + val('#cmpemail'),
        val('#cmpphone') && 'Phone: ' + ccSel.value + ' ' + val('#cmpphone'),
      ].filter(Boolean).join(NL);
      return 'mailto:' + ADDR
        + '?subject=' + encodeURIComponent(val('#cmpsubject') || 'Hello Gaurav')
        + '&body=' + encodeURIComponent(body);
    };
    const say = (msg, kind) => { cmpStatus.textContent = msg; cmpStatus.className = 'cmp-status' + (kind ? ' ' + kind : '') };

    const openCmp = () => {
      say('');
      cmp.showModal();
      if (!matchMedia('(pointer: coarse), (max-width: 560px)').matches) setTimeout(() => $('#cmpemail').focus(), 30);
    };
    $('#fab').addEventListener('click', e => { e.preventDefault(); openCmp() });
    $('#cmpx').addEventListener('click', () => cmp.close());
    /* native <dialog> gives Esc and a focus trap; this adds click-outside. Comparing the
       target beats hit-testing the pointer: a keyboard-activated click reports 0,0, which
       reads as "outside" and closed the dialog whenever a button was used from the keyboard.
       Backdrop clicks target the dialog itself; clicks on the form target a descendant. */
    cmp.addEventListener('click', e => { if (e.target === cmp) cmp.close() });
    $('#cmpclient').addEventListener('click', () => { $('#cmpclient').href = buildMailto() });
    /* clear a validation message as soon as they start fixing it */
    cmpForm.addEventListener('input', () => { if (cmpStatus.textContent) say('') });
    $('#cmpcopy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(ADDR); say('Address copied.', 'ok') }
      catch (e) { say('Copy failed — the address is ' + ADDR, 'bad') }
    });
    cmpForm.addEventListener('submit', e => {
      e.preventDefault();
      if (!val('#cmpemail') || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(val('#cmpemail'))) { say('Enter an email I can reply to.', 'bad'); $('#cmpemail').focus(); return }
      if (!val('#cmpmsg')) { say('Add a message first.', 'bad'); $('#cmpmsg').focus(); return }
      say('Opening your mail app with this message ready to send…', 'ok');
      location.href = buildMailto();
    });
  }

  /* ---------- command palette ---------- */
  const pal = $('#pal'), pin = $('#palinput'), plist = $('#pallist');
  const jump = h => document.querySelector(h)?.scrollIntoView({ behavior: 'smooth' });
  const items = [
    { t: 'Go to Projects', s: 'section', f: () => jump('#projects') },
    { t: 'Go to Stack', s: 'section', f: () => jump('#stack') },
    { t: 'Go to Certificates', s: 'section', f: () => jump('#certificates') },
    { t: 'Go to Beyond the terminal', s: 'section', f: () => jump('#beyond') },
    { t: 'Toggle theme', s: 'action', f: () => $('#theme').click() },
    { t: 'Toggle sound', s: 'action', f: () => $('#sound').click() },
    { t: 'Toggle motion', s: 'action', f: () => $('#motion').click() },
    { t: 'Send a message', s: 'action', f: () => $('#fab').click() },
    { t: 'Copy email', s: 'action', f: () => navigator.clipboard && navigator.clipboard.writeText('gauravsingx@gmail.com') },
    { t: 'Resume / CV', s: 'link', f: () => open2('https://drive.google.com/file/d/11M4tnCVLJjTnIyUyC3JCpsISVdPc4fsm/view?usp=drivesdk') },
    { t: 'Visit the pond', s: 'fun', f: () => location.href = 'pond.html' },
    { t: 'GitHub profile', s: 'link', f: () => open2('https://github.com/ihimanshu07') },
    { t: 'LinkedIn profile', s: 'link', f: () => open2('https://www.linkedin.com/in/gauravsingh31/') }
  ];
  const open2 = u => window.open(u, '_blank', 'noopener');
  const arrow = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';
  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let sel = 0, vis = [];
  const render = () => {
    const q = pin.value.toLowerCase();
    vis = items.filter(i => i.t.toLowerCase().includes(q));
    sel = Math.min(sel, Math.max(0, vis.length - 1));
    plist.innerHTML = vis.length
      ? vis.map((i, n) => '<button class="pal-item' + (n === sel ? ' on' : '') + '" data-n="' + n + '">' + arrow + esc(i.t) + '<span class="tg">' + esc(i.s) + '</span></button>').join('')
      : '<div class="pal-empty">No results</div>';
    plist.querySelectorAll('.pal-item').forEach(b => b.addEventListener('click', () => { vis[+b.dataset.n].f(); closePal() }));
  };
  const openPal = () => { pal.classList.add('open'); pin.value = ''; sel = 0; render(); setTimeout(() => pin.focus(), 10) };
  const closePal = () => pal.classList.remove('open');
  document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault(); pal.classList.contains('open') ? closePal() : openPal(); return;
    }
    if (e.key === 'Escape') { close(); closePal() }
    if (!pal.classList.contains('open')) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, vis.length - 1); render() }
    if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); render() }
    if (e.key === 'Enter' && vis[sel]) { vis[sel].f(); closePal() }
  });
  pal.addEventListener('click', e => { if (e.target === pal) closePal() });
  pin.addEventListener('input', () => { sel = 0; render() });
})();
