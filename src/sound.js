// SPDX-License-Identifier: GPL-3.0-or-later
// Where the sound comes from. Three doors, one way of reading them:
//   source.rate                     samples per second
//   source.read(at, n, L, R)        n samples of each ear, starting at `at` (outside the sound: silence)

// ---- the swallow, silent: seventeen wing poses from "Shchedryk", drawn by one low tone --------------
class Swallow {
  constructor(packed) {
    const [top, text] = packed.trim().split(' '), raw = atob(text), bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const q = new Int16Array(bytes.buffer), H = 34, N = this.N = 1024, scale = +top / 32767;
    this.poses = Array.from({ length: 17 }, (_, pose) => {
      const x = new Float32Array(N + 1), y = new Float32Array(N + 1);
      for (let j = 0; j <= 2 * H; j++) {
        const k = j <= H ? j : j - 2 * H - 1, a = q[(pose * (2 * H + 1) + j) * 2] * scale, b = q[(pose * (2 * H + 1) + j) * 2 + 1] * scale;
        for (let i = 0; i <= N; i++) { const t = TAU * k * i / N, c = Math.cos(t), s = Math.sin(t); x[i] += a * c - b * s; y[i] += a * s + b * c; }
      }
      return [x, y];
    });
    this.rate = 96000; this.still = false;
  }
  read(at, n, L, R) {
    const { N, poses } = this, H = Math.SQRT1_2;
    for (let i = 0; i < n; i++) {
      const t = (at + i) / this.rate, th = t * 110, f = (th - Math.floor(th)) * N, j = Math.floor(f), g = f - j;
      const beat = this.still ? 0.5 : Math.cos(TAU * t / 1.18), w = (beat + 1) * 8, p = Math.min(15, Math.floor(w)), v = w - p;
      const A = poses[p], B = poses[p + 1];
      const x = (A[0][j] * (1 - g) + A[0][j + 1] * g) * (1 - v) + (B[0][j] * (1 - g) + B[0][j + 1] * g) * v;
      const y = (A[1][j] * (1 - g) + A[1][j + 1] * g) * (1 - v) + (B[1][j] * (1 - g) + B[1][j + 1] * g) * v;
      const turn = this.still ? -0.3 : -0.36 + 0.2 * Math.sin(TAU * t / 9.4), c = Math.cos(turn), s = Math.sin(turn);
      const X = x * c - y * s, Y = x * s + y * c + (this.still ? 0 : 0.035 * Math.sin(TAU * t / 1.18 + 1.1));
      L[i] = (Y + X) * H; R[i] = (Y - X) * H;
    }
  }
}

const SPIKE = 2.1;                             // how many times its usual swing a sound may reach before it's let off the glass

// ---- a song file, decoded whole ----------------------------------------------------------------------
class Song {
  constructor(buffer, name) {
    this.buffer = buffer; this.name = name; this.rate = buffer.sampleRate; this.length = buffer.length; this.seconds = buffer.duration;
    this.L = buffer.getChannelData(0); this.R = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : this.L;
    this.measure();
  }
  read(at, n, L, R) {
    const { length, L: l, R: r } = this;
    for (let i = 0, k = at; i < n; i++, k++) { if (k >= 0 && k < length) { L[i] = l[k]; R[i] = r[k]; } else { L[i] = 0; R[i] = 0; } }
  }
  // how far the light would swing, whether the two ears differ at all, and the song's outline for the seek bar
  measure() {
    const { L, R, length } = this, cells = 480, step = Math.max(1, Math.floor(length / 400000));
    const bins = new Uint32Array(2048), bins3 = new Uint32Array(2048); let mid = 0, side = 0, count = 0;
    this.outline = new Float32Array(cells);
    for (let i = 0; i < length; i += step) {
      const l = L[i], r = R[i], m = (l + r) / 2, s = (l - r) / 2, a = Math.hypot(l, r), c = Math.min(cells - 1, Math.floor(i / length * cells));
      bins[Math.min(2047, Math.floor(a * 1024))]++; bins3[Math.min(2047, Math.floor(Math.abs(m) * 1024))]++;
      mid += m * m; side += s * s; count++; if (a > this.outline[c]) this.outline[c] = a;
    }
    const reach = b => { let left = count * 0.002, k = 2047; while (k > 1 && (left -= b[k]) > 0) k--; return (k + 1) / 1024; };
    // a drawn figure swings evenly, a loud song mostly stays near the middle with rare spikes: let the spikes leave the glass
    let body = 0, body3 = 0, many = 0, many3 = 0;
    for (let k = 8; k < 2048; k++) { const r2 = ((k + .5) / 1024) ** 2; body += bins[k] * r2; many += bins[k]; body3 += bins3[k] * r2; many3 += bins3[k]; }
    const full = (r, e, c) => Math.max(0.02, Math.min(r, SPIKE * Math.sqrt(e / Math.max(1, c))));
    this.wide = [reach(bins), reach(bins3)].map(r => Math.max(0.02, r));      // the coil shows every spike, so it needs their room
    this.reach = full(reach(bins), body, many); this.reach3 = full(reach(bins3), body3, many3);
    this.mono = side < mid * 1e-4;
    const top = Math.max(...this.outline) || 1; for (let i = 0; i < cells; i++) this.outline[i] /= top;
  }
}

// ---- sound as it arrives: another tab, the whole computer, a microphone ------------------------------
class Stream {
  constructor(rate, name) {
    this.rate = rate; this.name = name; this.size = 1 << 17; this.L = new Float32Array(this.size); this.R = new Float32Array(this.size);
    this.head = 0; this.live = true; this.top = this.top3 = 0.25; this.body = this.body3 = 0.01; this.mid = 0; this.side = 0; this.heard = 0;
  }
  write(both) {
    const mask = this.size - 1, n = both.length >> 1; let top = 0, top3 = 0, mid = 0, side = 0;
    for (let i = 0; i < n; i++) {
      const l = both[2 * i], r = both[2 * i + 1], k = (this.head + i) & mask; this.L[k] = l; this.R[k] = r;
      const m = (l + r) / 2, s = (l - r) / 2; mid += m * m; side += s * s; top = Math.max(top, l * l + r * r); top3 = Math.max(top3, Math.abs(m));
    }
    this.head += n; top = Math.sqrt(top);
    // the picture's size follows the loudest it has been lately: quick to make room, slow to close in
    const dt = n / this.rate, soon = 1 - Math.exp(-dt / 0.06), late = 1 - Math.exp(-dt / 6), follow = (was, now) => was + (now - was) * (now > was ? soon : now > 0.004 ? late : 0);
    this.top = follow(this.top, top); this.top3 = follow(this.top3, top3);
    if (top > 0.004) { const k = 1 - Math.exp(-dt / (this.heard < 2 ? 0.25 : 4)); this.body += (2 * (mid + side) / n - this.body) * k; this.body3 += (mid / n - this.body3) * k; }
    if (top > 0.004) { this.heard += dt; const k = 1 - Math.exp(-dt / 2); this.mid += (mid / n - this.mid) * k; this.side += (side / n - this.side) * k; }
    this.loud = top;
  }
  get reach() { return Math.max(0.006, Math.min(this.top, SPIKE * Math.sqrt(this.body))); }
  get reach3() { return Math.max(0.006, Math.min(this.top3, SPIKE * Math.sqrt(this.body3))); }
  get wide() { return [Math.max(0.006, this.top), Math.max(0.006, this.top3)]; }
  get mono() { return this.side < this.mid * 1e-4; }
  read(at, n, L, R) {
    const mask = this.size - 1, oldest = this.head - this.size;
    for (let i = 0, k = at; i < n; i++, k++) { if (k >= 0 && k > oldest && k < this.head) { L[i] = this.L[k & mask]; R[i] = this.R[k & mask]; } else { L[i] = 0; R[i] = 0; } }
  }
}

const TAP = `registerProcessor('tap', class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(1024); this.n = 0; }
  process(inputs) {
    const [L, R] = inputs[0], n = L ? L.length : 128;
    for (let k = 0; k < n; k++) { this.b[this.n++] = L ? L[k] : 0; this.b[this.n++] = R ? R[k] : L ? L[k] : 0; if (this.n === 1024) { this.port.postMessage(this.b); this.n = 0; } }
    return true;
  }
});`;

// ---- the player: owns the clock, knows which sample is in the air right now --------------------------
class Player {
  constructor() { this.source = null; this.playing = false; this.at = 0; this.drawn = 0; this.onend = () => {}; this.onlost = () => {}; }

  wake() {                                     // must be called from a tap or a click
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
      this.out = this.ctx.createGain(); this.out.connect(this.ctx.destination);
    }
    return this.ctx.state === 'running' ? Promise.resolve() : this.ctx.resume();
  }

  latency() { const c = this.ctx; return c.outputLatency || c.baseLatency || 0; }

  // ---- files
  async open(bytes, name) {
    await Promise.race([this.wake(), new Promise(r => setTimeout(r, 400))]);
    const buffer = await new Promise((yes, no) => { const p = this.ctx.decodeAudioData(bytes, yes, no); if (p && p.then) p.then(yes, no); });
    return new Song(buffer, name);
  }
  load(song) { this.stop(); this.source = song; this.at = this.drawn = 0; }

  play(from = this.at) {
    const s = this.source; if (!s || s.live) return;
    if (from >= s.length - 1) from = 0;
    this.quiet(); this.wake();
    const n = this.node = this.ctx.createBufferSource(); n.buffer = s.buffer; n.connect(this.out);
    this.began = this.ctx.currentTime + 0.03; this.from = Math.max(0, Math.floor(from));
    n.onended = () => { if (this.node !== n) return; this.node = null; this.playing = false; this.at = s.length; this.onend(); };
    n.start(this.began, this.from / s.rate); this.playing = true; this.at = this.drawn = this.from;
  }
  quiet() { const n = this.node; this.node = null; if (n) { n.onended = null; try { n.stop(); } catch {} n.disconnect(); } }
  pause() { if (!this.playing || !this.source || this.source.live) return; this.at = this.where(); this.quiet(); this.playing = false; }
  seek(at) { const s = this.source; if (!s || s.live) return; at = clamp(Math.floor(at), 0, s.length - 1); if (this.playing) this.play(at); else this.at = this.drawn = at; }
  where() { const s = this.source; return clamp(this.from + (this.ctx.currentTime - this.began - this.latency()) * s.rate, 0, s.length); }

  // ---- sound as it arrives
  async listen(media, name) {
    this.stop(); await this.wake();
    const ctx = this.ctx, s = new Stream(ctx.sampleRate, name), track = media.getAudioTracks()[0];
    const from = ctx.createMediaStreamSource(new MediaStream([track])), hush = ctx.createGain(); hush.gain.value = 0; hush.connect(ctx.destination);
    let tap;
    if (ctx.audioWorklet) {
      if (!this.tapReady) { const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' })); this.tapReady = ctx.audioWorklet.addModule(url); }
      await this.tapReady;
      tap = new AudioWorkletNode(ctx, 'tap', { channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
      tap.port.onmessage = e => s.write(e.data);
    } else {
      tap = ctx.createScriptProcessor(1024, 2, 2); const both = new Float32Array(2048);
      tap.onaudioprocess = e => { const L = e.inputBuffer.getChannelData(0), R = e.inputBuffer.getChannelData(1); for (let i = 0; i < 1024; i++) { both[2 * i] = L[i]; both[2 * i + 1] = R[i]; } s.write(both); };
    }
    from.connect(tap); tap.connect(hush);
    this.wires = [from, tap, hush]; this.media = media; this.source = s; this.playing = true; this.at = this.drawn = 0;
    track.addEventListener('ended', () => { if (this.source === s) this.onlost(); });
    return s;
  }

  stop() {
    this.quiet(); this.playing = false;
    if (this.wires) { for (const w of this.wires) { if (w.port) w.port.onmessage = null; w.disconnect(); } this.wires = null; }
    if (this.media) { for (const t of this.media.getTracks()) t.stop(); this.media = null; }
    this.source = null;
  }

  // the samples this frame should draw: [from, to), following the clock smoothly
  frame(dt) {
    const s = this.source; if (!s) return [0, 0];
    if (s.live) {
      const aim = s.head - 0.026 * s.rate; let p = this.at + dt * s.rate; const off = aim - p;
      p = Math.abs(off) > 0.12 * s.rate ? aim : p + off * 0.04;
      this.at = Math.min(Math.max(p, this.at), s.head - HALF - 1);
    } else if (this.playing) {
      const aim = this.where(); let p = this.at + dt * s.rate; const off = aim - p;
      p = Math.abs(off) > 0.08 * s.rate ? aim : p + off * 0.08; this.at = Math.max(0, p);
    } else return this.held(dt);
    const a = this.drawn, b = Math.floor(this.at); this.drawn = Math.max(b, 0);
    return b < a ? [b, b] : [a, b];
  }
  // paused: the last twentieth of a second keeps going round, so the shape stands still instead of going dark
  held(dt) {
    const s = this.source, round = Math.floor(0.05 * s.rate), end = Math.floor(this.at), n = Math.min(round, Math.floor(dt * s.rate) + 1);
    this.loop = ((this.loop || 0) + n) % round; let a = end - round + this.loop; if (a + n > end) { this.loop = 0; a = end - round; }
    return [a, a + n, this.loop === 0];
  }
}

// ---- what the browser in front of us can do ----------------------------------------------------------
const Can = (() => {
  const ua = navigator.userAgent, phone = /Android|iPhone|iPad|iPod/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua));
  const chromium = !!(navigator.userAgentData && navigator.userAgentData.brands.some(b => /Chromium/.test(b.brand))) || /Chrome\//.test(ua);
  const media = navigator.mediaDevices, system = /Windows/.test(ua) ? 'windows' : /Mac/.test(ua) ? 'mac' : /CrOS/.test(ua) ? 'chromeos' : 'linux';
  return { phone, system, tab: !phone && chromium && !!(media && media.getDisplayMedia), mic: !!(media && media.getUserMedia), couldTab: !phone && !chromium, address: window.isSecureContext && /^https?:$/.test(location.protocol) };
})();

const RAW = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } };

async function askForTab() {
  const ask = {
    video: { displaySurface: 'browser' }, audio: { ...RAW, suppressLocalAudioPlayback: false },
    systemAudio: 'include', windowAudio: 'system', monitorTypeSurfaces: 'include', selfBrowserSurface: 'exclude', surfaceSwitching: 'include',
  };
  // stay on this page when the other tab is picked: the picture is here.
  // (never ask for a frame rate: Chromium 159 then forgets the focus and jumps to the other tab)
  if (window.CaptureController) try { const c = new CaptureController(); c.setFocusBehavior('focus-capturing-application'); ask.controller = c; }
  catch { try { const c = new CaptureController(); c.setFocusBehavior('no-focus-change'); ask.controller = c; } catch {} }
  const media = await navigator.mediaDevices.getDisplayMedia(ask);
  if (!media.getAudioTracks().length) { for (const t of media.getTracks()) t.stop(); const e = new Error('no sound came with it'); e.name = 'NoSound'; throw e; }
  return media;
}
const askForMic = () => navigator.mediaDevices.getUserMedia({ audio: RAW });
