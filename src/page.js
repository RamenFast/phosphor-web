// SPDX-License-Identifier: GPL-3.0-or-later
// The page: doors, rail, look, and the loop that ties the clock to the light.

const $ = id => document.getElementById(id), root = document.documentElement;
const keep = { get: k => { try { return localStorage.getItem('phosphor.' + k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('phosphor.' + k, v); } catch {} } };
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// ------------------------------------------------------------------ colours: Phosphor's own, on true black
const LOOKS = [
  ['Honey', [[1, .7, .26], [1, .5, .7]], 16], ['Three lights', [[0, 1, .049], [1, 0, .543], [.0066, 0, 1]], 7.7],
  ['P7 green', [[.42, 1, .55]], 0, [.72, .85, 1]], ['Amber', [[1, .62, .12]], 0, [1, .93, .65]], ['Ice blue', [[.35, .75, 1]], 0, [.85, .94, 1]], ['White', [[.92, .95, 1]], 0, [1, 1, 1]],
  ['Vaporwave', [[1, .3, .88]], 0, [.65, .95, 1]], ['Red phosphor', [[1, .22, .16]], 0, [1, .82, .7]], ['Ultraviolet', [[.62, .4, 1]], 0, [.86, .8, 1]],
  ['Solar gold', [[1, .84, .3]], 0, [1, 1, .86]], ['Cyan tube', [[.2, 1, .92]], 0, [.85, 1, 1]], ['Rose', [[1, .45, .62]], 0],
];
const css = c => '#' + c.map(v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
let look = Math.max(0, LOOKS.findIndex(l => l[0] === keep.get('look')));
const paint = { beam: new Float32Array(3), flash: new Float32Array(3), ground: new Float32Array(3) };
function mix(t) {
  const [, colours, leg, flash] = LOOKS[look], n = colours.length; let c = colours[0];
  if (n > 1) { const p = (t / leg) % n, i = Math.floor(p), f = p - i, e = f * f * (3 - 2 * f), to = colours[(i + 1) % n]; c = colours[i].map((v, k) => v + (to[k] - v) * e); }
  paint.beam.set(c); paint.flash.set(flash || c.map(v => Math.min(1, v * .4 + .6))); return c;
}

// ------------------------------------------------------------------ what is on
let beam, tracer = new Tracer(), player = new Player(), bird;
let view = keep.get('view') || '45', chosen = !!keep.get('view'), size = +(keep.get('size') || 0), glow = +(keep.get('glow') || .2);
let on = false, queue = [], here = 0, birdAt = 0, clockT = 0, lastFrame = 0, hushed = 0, handled = false;
const place = { x: .5, y: .5, g: 1 };                      // where the figure stands, eased

function note(text, seconds = 5) { const n = $('note'); n.textContent = text; n.classList.add('on'); clearTimeout(note.t); note.t = setTimeout(() => n.classList.remove('on'), seconds * 1000); }
const minutes = s => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };

function setView(v, byHand) {
  view = v; tracer.view = v; tracer.lift(); if (byHand) { chosen = true; keep.set('view', v); }
  for (const b of document.querySelectorAll('#views button')) b.setAttribute('aria-pressed', b.dataset.view === v);
}
function setLook(i) {
  look = (i + LOOKS.length) % LOOKS.length; keep.set('look', LOOKS[look][0]); const c = LOOKS[look][1];
  root.style.setProperty('--one', css(c[0])); root.style.setProperty('--two', css(c[1] || c[0].map(v => v * .55)));
  for (const b of document.querySelectorAll('.dye')) b.setAttribute('aria-pressed', +b.dataset.i === look);
}
function setPlayIcon() {
  const go = player.playing; $('play').setAttribute('aria-label', go ? 'Pause' : 'Play');
  $('play').querySelector('path').setAttribute('d', go ? 'M7 4h4v16H7zM14 4h4v16h-4z' : 'M7 3.5v17l13-8.5z');
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = go ? 'playing' : 'paused';
  awake(go);
}
let lock = null;
async function awake(want) { try { if (want && !lock && navigator.wakeLock && !document.hidden) { lock = await navigator.wakeLock.request('screen'); lock.onrelease = () => { lock = null; }; } else if (!want && lock) { await lock.release(); lock = null; } } catch {} }

// ------------------------------------------------------------------ in through a door, and out again
function enter(title, by, live) {
  on = true; document.body.classList.add('playing'); tracer.reset(); hushed = 0;
  $('name').textContent = title; if (by) { const s = document.createElement('small'); s.textContent = by; $('name').append(s); }
  $('time').hidden = $('play').hidden = live; $('hear').hidden = !live; root.style.setProperty('--rail', $('rail').offsetHeight + 'px'); $('door').inert = true; stir();
}
function leave() {
  player.stop(); on = false; queue = []; document.body.classList.remove('playing', 'watching'); $('door').inert = false; $('look').hidden = true; $('open-look').setAttribute('aria-expanded', 'false');
  tracer.reset(); setPlayIcon(); if (document.fullscreenElement) document.exitFullscreen();
}
player.onend = () => { if (here + 1 < queue.length) playNext(here + 1); else { setPlayIcon(); stir(); } };
player.onlost = () => { leave(); note('That sound stopped.'); };

async function fromTab() {
  if (!Can.tab) return;
  player.wake().catch(() => {});
  let media;
  try { media = await askForTab(); }
  catch (e) {
    if (e.name === 'NoSound') note(Can.system === 'linux' ? 'That came without its sound. Pick a tab, and switch on “Also share tab audio”.' : 'That came without its sound. Pick it again, and switch on “Also share audio”.', 9);
    else if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') note('The browser would not share that one.');
    return;
  }
  const kind = media.getVideoTracks()[0]?.getSettings().displaySurface; queue = [];
  for (const t of media.getVideoTracks()) t.stop();          // the picture was never wanted: keep only the sound
  await player.listen(media, 'tab'); if (!chosen) setView('45');
  enter(kind === 'monitor' ? 'This computer' : kind === 'window' ? 'That window' : 'That tab', '', true); $('hear').textContent = 'Drawing it as it plays'; setPlayIcon();
}
async function fromMic() {
  if (!Can.mic) return;
  try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch {}
  player.wake().catch(() => {});
  let media;
  try { media = await askForMic(); } catch (e) {
    note(!Can.address ? 'A saved copy of this page can’t use the microphone here. Open it from its web address.' : e.name === 'NotAllowedError' ? 'The microphone is switched off for this page. The browser’s site settings can switch it on.'
      : e.name === 'NotReadableError' ? 'Another app is holding the microphone.' : 'No microphone found.', 8); return;
  }
  queue = []; await player.listen(media, 'mic'); if (!chosen) setView('3d');
  enter('The room', '', true); $('hear').textContent = 'Listening'; setPlayIcon();
}

async function openFiles(files) {
  files = [...files].filter(f => /^(audio|video)\//.test(f.type) || /\.(mp3|m4a|aac|flac|wav|ogg|opus|aiff?|mp4|webm)$/i.test(f.name));
  if (!files.length) return note('That isn’t a song I can read. mp3, m4a, flac and wav work.');
  player.wake().catch(() => {}); queue = files.map(f => ({ file: f, name: f.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ') })); await playNext(0);
}
let opening = 0;
async function playNext(i) {
  const item = queue[i], mine = ++opening; here = i; if (!item) return;
  if (item.file && item.file.size > 900e6) return note('That one is too big to hold in a page.');
  note('Reading it…', 60);
  try {
    const bytes = item.bytes ? await item.bytes() : await item.file.arrayBuffer(), tags = item.by !== undefined ? { title: item.name, artist: item.by } : readTags(new Uint8Array(bytes));
    const song = await player.open(bytes, item.name); if (mine !== opening) return;
    $('note').classList.remove('on'); player.load(song); drawOutline(); if (!chosen) setView(song.mono ? '3d' : '45');
    enter(tags.title || item.name, tags.artist || '', false); player.play(0); setPlayIcon(); $('all').textContent = minutes(song.seconds); $('seek').setAttribute('aria-valuemax', Math.round(song.seconds));
    if ('mediaSession' in navigator && window.MediaMetadata) navigator.mediaSession.metadata = new MediaMetadata({ title: tags.title || item.name, artist: tags.artist || '' });
  } catch (e) { if (mine !== opening) return; console.warn(e); note('This browser can’t read that one. mp3, m4a, flac and wav work.', 7); if (i + 1 < queue.length) playNext(i + 1); }
}
const SWALLOW = { name: 'Shchedryk', by: 'the New Year’s swallow', bytes: async () => {
  const held = $('song'); if (held) { const raw = atob(held.textContent.trim()), b = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i); return b.buffer; }
  const r = await fetch('songs/shchedryk.flac'); if (!r.ok) throw new Error('no swallow here'); return r.arrayBuffer();
} };

// title and artist, when the file carries them (ID3v2 and FLAC)
function readTags(b) {
  const out = {}, view = new DataView(b.buffer), word = (at, n) => String.fromCharCode(...b.subarray(at, at + n));
  try {
    if (word(0, 3) === 'ID3') {
      const major = b[3], safe = at => (b[at] << 21) | (b[at + 1] << 14) | (b[at + 2] << 7) | b[at + 3], end = 10 + safe(6); let at = 10;
      while (at + 10 < end && major >= 3) {
        const id = word(at, 4), n = major === 4 ? safe(at + 4) : view.getUint32(at + 4); if (!/^[A-Z0-9]{4}$/.test(id) || n <= 0) break;
        if (id === 'TIT2' || id === 'TPE1') { const code = ['latin1', 'utf-16', 'utf-16be', 'utf-8'][b[at + 10]] || 'utf-8'; out[id === 'TIT2' ? 'title' : 'artist'] = new TextDecoder(code).decode(b.subarray(at + 11, at + 10 + n)).replace(/\0+$/, '').replace(/\0/g, ', '); }
        at += 10 + n;
      }
    } else if (word(0, 4) === 'fLaC') {
      let at = 4;
      for (;;) {
        const last = b[at] & 128, kind = b[at] & 127, n = (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]; at += 4;
        if (kind === 4) { let p = at + 4 + view.getUint32(at, true); const many = view.getUint32(p, true); p += 4;
          for (let i = 0; i < many; i++) { const len = view.getUint32(p, true), s = new TextDecoder().decode(b.subarray(p + 4, p + 4 + len)); p += 4 + len; const m = /^(title|artist)=(.*)$/is.exec(s); if (m && !out[m[1].toLowerCase()]) out[m[1].toLowerCase()] = m[2]; } }
        at += n; if (last || at > b.length) break;
      }
    }
  } catch {}
  return out;
}

// ------------------------------------------------------------------ the seek bar is the song's own outline
function drawOutline() {
  const c = $('seek').firstElementChild, s = player.source, w = c.clientWidth, h = c.clientHeight, d = Math.min(3, devicePixelRatio || 1);
  if (!s || s.live || !w) return; if (c.width !== Math.round(w * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
  const g = c.getContext('2d'), bars = Math.floor(w / 3), at = player.at / s.length; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
  const lit = getComputedStyle(root).getPropertyValue('--lit') || '#ffb342';
  for (let i = 0; i < bars; i++) { let top = 0; for (let k = Math.floor(i / bars * 480); k <= Math.floor((i + 1) / bars * 480 - 1e-6) && k < 480; k++) top = Math.max(top, s.outline[k]); const tall = Math.max(1, top * (h - 18)); g.fillStyle = i / bars < at ? lit : 'rgba(243,232,218,.34)'; g.fillRect(i * 3, (h - tall) / 2, 2, tall); }
}
function seekTo(e) { const r = $('seek').getBoundingClientRect(), s = player.source; if (s && !s.live) { player.seek(clamp((e.clientX - r.left) / r.width, 0, 1) * s.length); tracer.lift(); } }

// ------------------------------------------------------------------ hands
let quietTimer;
function stir() { document.body.classList.remove('watching'); clearTimeout(quietTimer); quietTimer = setTimeout(() => { if (on && (player.playing) && $('look').hidden && !$('rail').matches(':focus-within')) document.body.classList.add('watching'); }, 2600); }
function toggle() { if (!on || player.source?.live) return; player.playing ? player.pause() : player.play(); setPlayIcon(); stir(); }

function hands() {
  $('way-tab').onclick = fromTab; $('way-mic').onclick = fromMic; $('way-file').onclick = () => $('file').click();
  $('file').onchange = e => { openFiles(e.target.files); e.target.value = ''; };
  $('way-swallow').onclick = () => { player.wake().catch(() => {}); queue = [SWALLOW]; playNext(0); };
  $('play').onclick = toggle; $('back').onclick = leave;
  for (const b of document.querySelectorAll('#views button')) b.onclick = () => setView(b.dataset.view, true);
  $('open-look').onclick = () => { const o = $('look').hidden; $('look').hidden = !o; $('open-look').setAttribute('aria-expanded', o); stir(); };
  LOOKS.forEach(([name, c], i) => { const b = document.createElement('button'); b.className = 'dye'; b.dataset.i = i; b.title = name; b.setAttribute('aria-label', name); b.style.background = c.length > 1 ? `linear-gradient(135deg, ${c.map(css).join(', ')})` : css(c[0]); b.onclick = () => setLook(i); $('dyes').append(b); });
  $('size').value = size; $('glow').value = glow;
  $('size').oninput = e => { size = +e.target.value; keep.set('size', size); }; $('glow').oninput = e => { glow = +e.target.value; keep.set('glow', glow); };
  if (root.requestFullscreen) $('full').onclick = () => document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); else $('full').hidden = true;

  const seek = $('seek'); let sliding = false;
  seek.onpointerdown = e => { sliding = true; seek.setPointerCapture(e.pointerId); seekTo(e); }; seek.onpointermove = e => { if (sliding) seekTo(e); }; seek.onpointerup = seek.onpointercancel = () => { sliding = false; };

  // drag turns the 3D view, two fingers or the wheel change the size, a tap shows or hides the controls
  const c = $('light'), touches = new Map(); let moved = 0, wide = 0;
  c.onpointerdown = e => { c.setPointerCapture(e.pointerId); touches.set(e.pointerId, [e.clientX, e.clientY]); if (touches.size === 1) moved = 0; wide = 0; if (!$('look').hidden) { $('look').hidden = true; $('open-look').setAttribute('aria-expanded', 'false'); moved = 99; } };
  c.onpointermove = e => {
    if (e.pointerType === 'mouse') stir(); const was = touches.get(e.pointerId); if (!was) return; const dx = e.clientX - was[0], dy = e.clientY - was[1]; touches.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy);
    if (touches.size === 2) { const [a, b] = [...touches.values()], now = Math.hypot(a[0] - b[0], a[1] - b[1]); if (wide) setSize(size + Math.log2(now / wide) / 1.6); wide = now; }
    else if (on && view === '3d') { handled = true; tracer.yaw += dx * .008; tracer.pitch = clamp(tracer.pitch + dy * .008, -1.45, 1.45); }
  };
  c.onpointerup = c.onpointercancel = e => { touches.delete(e.pointerId); wide = 0; if (on && moved < 8 && e.pointerType !== 'mouse' && e.type === 'pointerup') { if (document.body.classList.contains('watching')) stir(); else { clearTimeout(quietTimer); document.body.classList.add('watching'); } } };
  c.ondblclick = e => { if (on && e.pointerType !== 'touch' && !$('full').hidden) $('full').onclick(); };
  const setSize = v => { size = clamp(v, -1, 1); $('size').value = size; keep.set('size', size); };
  addEventListener('wheel', e => { if (on) setSize(size - Math.sign(e.deltaY) * .05); }, { passive: true });
  $('rail').addEventListener('pointermove', stir); $('look').addEventListener('pointermove', stir);

  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return; const s = player.source, range = e.target.matches?.('input[type=range]');
    if (e.key === 'Escape' && !$('look').hidden) { $('look').hidden = true; $('open-look').focus(); return; }
    if (!on) return;
    if (e.key === ' ' && !e.target.closest('button')) { e.preventDefault(); toggle(); }
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !range && s && !s.live) { e.preventDefault(); player.seek(player.at + (e.key === 'ArrowLeft' ? -5 : 5) * s.rate); tracer.lift(); stir(); }
    else if ('123'.includes(e.key)) setView(['45', 'xy', '3d'][e.key - 1], true);
    else if (e.key === 'c') setLook(look + 1); else if (e.key === 'f' && !$('full').hidden) $('full').onclick(); else if (e.key === '+' || e.key === '=') setSize(size + .06); else if (e.key === '-') setSize(size - .06);
  });

  let over = 0; const drop = $('drop'), files = e => [...(e.dataTransfer?.types || [])].includes('Files');
  addEventListener('dragenter', e => { if (files(e)) { e.preventDefault(); over++; drop.hidden = false; } }); addEventListener('dragover', e => { if (files(e)) e.preventDefault(); });
  addEventListener('dragleave', () => { if (--over <= 0) { over = 0; drop.hidden = true; } }); addEventListener('drop', e => { if (!files(e)) return; e.preventDefault(); over = 0; drop.hidden = true; openFiles(e.dataTransfer.files); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && player.playing) awake(true); });
  if ('mediaSession' in navigator) for (const [k, f] of [['play', () => !player.playing && toggle()], ['pause', () => player.playing && toggle()], ['seekto', d => { player.seek(d.seekTime * player.source.rate); tracer.lift(); }], ['nexttrack', () => here + 1 < queue.length && playNext(here + 1)], ['previoustrack', () => here > 0 && playNext(here - 1)]]) try { navigator.mediaSession.setActionHandler(k, f); } catch {}
}

// the doors, in the order that helps most on this machine
function doors() {
  const box = $('ways'), tab = $('way-tab'), file = $('way-file'), mic = $('way-mic');
  tab.hidden = !Can.tab; mic.hidden = !Can.mic;
  if (Can.tab && Can.system !== 'linux') $('tab-hint').textContent = 'Spotify, Apple Music, Pandora, YouTube. Pick the tab it’s playing in, or your whole screen for an app.';
  if (Can.phone) { file.querySelector('span').textContent = 'mp3, m4a, flac or wav.'; $('mic-hint').textContent = 'Spotify, the radio, anything playing out loud. Phones don’t let a page hear another app.'; if (Can.mic) box.prepend(mic); }
  if (Can.couldTab) $('mic-hint').textContent += ' Chrome and Edge can also draw another tab.';
  const first = [...box.children].find(b => !b.hidden); first.classList.add('stone');
}

// ------------------------------------------------------------------ the loop
const pace = { sum: 0, n: 0, step: 0 };
function fit() {
  const d = Math.min(devicePixelRatio || 1, 3), w = innerWidth, h = innerHeight;
  // steps down when a machine can't keep up: softer first, then coarser
  const plans = d >= 1.75 ? [[d, 1], [d * .72, 1], [d * .5, 1]] : [[d, 2], [d, 1], [d * .66, 1]], [scale, ss] = plans[Math.min(pace.step, plans.length - 1)];
  tracer.coil = (Can.phone ? 8192 : 16384) >> pace.step; beam.resize(w * scale, h * scale, ss); root.style.setProperty('--rail', $('rail').offsetHeight + 'px'); drawOutline();
}
function watchPace(dt) {
  if (document.hidden || dt > .2) { pace.sum = pace.n = 0; return; } pace.sum += dt; pace.n++;
  if (pace.sum > 2.5) { if (pace.n / pace.sum < 42 && pace.step < 2) { pace.step++; fit(); } pace.sum = pace.n = 0; }
}

// where the figure belongs right now: across, down, and how far it reaches (in page pixels)
function standing() {
  const w = innerWidth, h = innerHeight;
  if (on) return $('look').hidden || w > 1100 ? [.5, .5, 0] : w > h ? [.34, .5, 0] : [.5, .29, 0];   // step aside while the colours are open
  if (w <= 760 || w <= h) return [.5, clamp(.205, .15, .3), Math.min(w * .35, h * .185)];
  const left = Math.max(w * .07, 20) + Math.min(430, w), room = w - left; return [(left + room / 2) / w, .5, Math.min(h * .387, room * .42)];
}
let tock = 0;
function step(now) {
  requestAnimationFrame(step); const dt = lastFrame ? Math.min(.25, (now - lastFrame) / 1000) : 1 / 60; lastFrame = now; if (!dt) return;
  frame(dt); watchPace(dt);
}
function frame(dt) {
  clockT += dt; const c = mix(clockT), W = beam.width, H = beam.height, [tx, ty, wing] = standing(), ease = 1 - Math.exp(-dt / .16);
  place.x += (tx - place.x) * ease; place.y += (ty - place.y) * ease; const cx = place.x * W, cy = place.y * H, s = player.source;
  if (on && s) {
    const [a, b, again] = player.frame(dt), coil = view === '3d'; if (again) tracer.lift();
    // flat, the size sets how far the sound swings; the coil keeps its length and its width apart
    tracer.gain = (coil ? (W < H ? .78 : .92) : clamp(.94 / s.reach, .3, 40)) * Math.pow(2, size * 1.6); tracer.lean = .8 / Math.max(.02, s.mono ? s.reach3 : s.reach);
    if (view === '3d' && !handled && !calm.matches && player.playing) tracer.yaw += dt * .11;
    if (s.live && !chosen && s.heard > 3 && s.mono && view === '45') setView('3d');
    tracer.trace(s, a, coil && !player.playing ? Math.floor(player.at) : b, dt, W, H, cx, cy); rest(dt, b > a, cx, cy);
  } else {
    const b = birdAt + Math.round(dt * bird.rate);
    tracer.view = '45'; tracer.gain = wing / (.45 * Math.min(innerWidth, innerHeight));
    tracer.trace(bird, birdAt, b, dt, W, H, cx, cy); birdAt = b; tracer.view = view;
  }
  beam.draw(dt, tracer.line, tracer.count, on ? glow : .12, paint);
  if ((tock += dt) > .1) {
    tock = 0; root.style.setProperty('--lit', css(c.map(v => .25 + .75 * v)));
    if (on && s && !s.live && !document.body.classList.contains('watching')) { $('now').textContent = minutes(player.at / s.rate); $('seek').setAttribute('aria-valuenow', Math.round(player.at / s.rate)); $('seek').setAttribute('aria-valuetext', minutes(player.at / s.rate)); drawOutline(); }
  }
}
// silence: the beam doesn't go out, it rests as one small dot
function rest(dt, fed, cx, cy) {
  let far = 0; const l = tracer.line; for (let i = 0; i < tracer.count * 5 && far < 3; i += 35) far = Math.max(far, Math.abs(l[i] - cx), Math.abs(l[i + 1] - cy));
  hushed = fed && far >= 3 ? 0 : hushed + dt; if (hushed > .25) tracer.push(cx - 1, cy, cx + 1, cy, Math.min(1, .5 * dt * 60));
}

function begin() {
  try { beam = new Beam($('light')); }
  catch (e) { console.warn(e); $('door').querySelector('.say').textContent = 'This browser can’t draw the light. A newer Chrome, Edge, Firefox or Safari can.'; $('ways').hidden = $('way-swallow').parentElement.hidden = true; return; }
  bird = new Swallow(BIRD); bird.still = calm.matches; hands(); doors(); setLook(look); setView(view); fit(); addEventListener('resize', fit);
  [place.x, place.y] = standing(); if (!TEST) requestAnimationFrame(step);
}
const TEST = location.hash === '#test';
begin();
