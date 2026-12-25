// SPDX-License-Identifier: GPL-3.0-or-later
// The beam: Phosphor's own light, drawn by a browser.
// Ported from Phosphor 4.13.1 (github.com/RamenFast/phosphor):
//   crates/phosphor-render-gpu/src/shaders.wgsl   decay, deposit, composite
//   crates/phosphor-dsp/src/modes/{xy,helix}.rs   sound -> line
//   crates/phosphor-dsp/src/{oversample,camera}.rs
//   docs/dev/DECAY-DT-SPEC.md                     the same trail at any refresh rate

const REF_DT = 1 / 60;        // one step of the light's fading
const FLASH_KEEP = 0.5;       // the quick white flash
const FLOOR = 0.0004;         // so a faint trail truly reaches black
const AGE_KEEP = 0.82;        // the oldest sound in a frame lands a little dimmer (the desktop's own constant)
const HELIX_SECONDS = 8192 / 48000;   // how much of the past the coil holds (the desktop's own reach at 48 kHz)
const REF_SIDE = 1080;        // brightness is tuned on a picture this tall
const TAU = Math.PI * 2;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const glowKeep = p => 1 - Math.max(0.02, (1 - p) * 0.6);

function decayStep(dt, persistence) {
  dt = clamp(dt, 0, 0.25);
  const n = dt / REF_DT, g = glowKeep(persistence);
  const flash = Math.pow(FLASH_KEEP, n), glow = Math.pow(g, n);
  return { flash, glow, flashFloor: FLOOR * (1 - flash) / (1 - FLASH_KEEP), glowFloor: FLOOR * (1 - glow) / (1 - g) };
}

// ------------------------------------------------------------------ shaders

const FULL_VS = `#version 300 es
void main(){ vec2 c = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(c * 2.0 - 1.0, 0.0, 1.0); }`;

const DECAY_FS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D u_energy; uniform vec2 u_keep, u_floor; out vec4 o;
void main(){ vec2 e = texelFetch(u_energy, ivec2(gl_FragCoord.xy), 0).rg * u_keep; o = vec4(max(e - u_floor, vec2(0.0)), 0.0, 1.0); }`;

const BEAM_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 a_segment; layout(location=1) in float a_intensity;
uniform vec2 u_viewport; uniform float u_radius, u_scale;
flat out vec2 v_p0; flat out vec2 v_p1; flat out float v_intensity;
const vec2 corners[6] = vec2[6](vec2(0.,-1.),vec2(1.,-1.),vec2(1.,1.),vec2(0.,-1.),vec2(1.,1.),vec2(0.,1.));
void main(){
  vec2 p0 = a_segment.xy * u_scale, p1 = a_segment.zw * u_scale;
  p0.y = u_viewport.y - p0.y; p1.y = u_viewport.y - p1.y;
  vec2 d = p1 - p0; float len = length(d);
  vec2 t = len > 1e-4 ? d / len : vec2(1.0, 0.0);
  vec2 n = vec2(-t.y, t.x), c = corners[gl_VertexID];
  vec2 p = mix(p0 - t * u_radius, p1 + t * u_radius, c.x) + n * u_radius * c.y;
  gl_Position = vec4(p / u_viewport * 2.0 - 1.0, 0.0, 1.0);
  v_p0 = p0; v_p1 = p1; v_intensity = a_intensity;
}`;

// the line integral of a round, soft beam swept along the segment:
// joints never count twice, so dense drawings keep their detail
const BEAM_FS = `#version 300 es
precision highp float;
flat in vec2 v_p0; flat in vec2 v_p1; flat in float v_intensity;
uniform float u_sigma, u_norm; out vec4 o;
float erf(float x){ float s = sign(x), a = abs(x); float d = 1.0 + (0.278393 + (0.230389 + 0.078108 * a * a) * a) * a; d *= d; return s - s / (d * d); }
void main(){
  vec2 q = gl_FragCoord.xy - v_p0, d = v_p1 - v_p0; float len = length(d);
  vec2 t = len > 1e-4 ? d / len : vec2(1.0, 0.0);
  float along = dot(q, t), across = dot(q, vec2(-t.y, t.x)), k = 0.70710678 / u_sigma;
  float line = 0.5 * (erf(along * k) - erf((along - len) * k));
  float e = v_intensity * exp(-across * across / (2.0 * u_sigma * u_sigma)) * line * u_norm;
  o = vec4(e, e * 0.85, 0.0, 1.0);
}`;

const SHOW_FS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D u_energy; uniform int u_ss; uniform vec3 u_beam, u_flash, u_ground; out vec4 o;
void main(){
  ivec2 base = ivec2(gl_FragCoord.xy) * u_ss; vec2 e = vec2(0.0);
  for (int y = 0; y < u_ss; y++) for (int x = 0; x < u_ss; x++) e += texelFetch(u_energy, base + ivec2(x, y), 0).rg;
  e /= float(u_ss * u_ss);
  float flash = 1.0 - exp(-0.7 * e.r), glow = 1.0 - exp(-0.7 * e.g);
  vec3 c = pow(u_ground, vec3(2.2)) + pow(u_beam, vec3(2.2)) * glow + pow(u_flash, vec3(2.2)) * flash * 0.6;
  c = pow(c, vec3(1.0 / 2.2));
  float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  c += (noise - 0.5) / 255.0 * smoothstep(0.0, 0.004, max(c.r, max(c.g, c.b)));
  o = vec4(c, 1.0);
}`;

// ------------------------------------------------------------------ the light

class Beam {
  constructor(canvas) {
    this.canvas = canvas;
    this.focus = 0.4;
    this.supersample = 1;
    this.capacity = 0;
    this.lost = false;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.start(); this.resize(this.width, this.height, this.supersample, true); });
    this.start();
  }

  start() {
    const gl = this.gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!this.keepPixels });
    if (!gl) throw new Error('no-webgl2');
    gl.getExtension('EXT_color_buffer_float'); gl.getExtension('EXT_color_buffer_half_float'); gl.getExtension('EXT_float_blend');
    this.format = null;
    for (const [inside, outside] of [[gl.RG16F, gl.RG], [gl.RGBA16F, gl.RGBA]]) {
      const t = this.texture(inside, outside, 4, 4), f = this.frame(t);
      const good = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.deleteFramebuffer(f); gl.deleteTexture(t);
      if (good) { this.format = [inside, outside]; break; }
    }
    if (!this.format) throw new Error('no-float-light');
    this.decay = this.program(FULL_VS, DECAY_FS, ['u_energy', 'u_keep', 'u_floor']);
    this.beam = this.program(BEAM_VS, BEAM_FS, ['u_viewport', 'u_radius', 'u_scale', 'u_sigma', 'u_norm']);
    this.show = this.program(FULL_VS, SHOW_FS, ['u_energy', 'u_ss', 'u_beam', 'u_flash', 'u_ground']);
    this.blank = gl.createVertexArray();
    this.lines = gl.createVertexArray();
    this.buffer = gl.createBuffer(); this.capacity = 0;
    gl.bindVertexArray(this.lines); gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 20, 0); gl.vertexAttribDivisor(0, 1);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 20, 16); gl.vertexAttribDivisor(1, 1);
    this.energy = null;
  }

  program(vs, fs, names) {
    const gl = this.gl, p = gl.createProgram();
    for (const [kind, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(kind); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('shader: ' + gl.getShaderInfoLog(s));
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('link: ' + gl.getProgramInfoLog(p));
    const u = { p }; for (const n of names) u[n] = gl.getUniformLocation(p, n); return u;
  }

  texture(inside, outside, w, h) {
    const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, inside, w, h, 0, outside, gl.HALF_FLOAT, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }

  frame(t) {
    const gl = this.gl, f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return f;
  }

  resize(width, height, supersample, force) {
    width = Math.max(2, Math.round(width)); height = Math.max(2, Math.round(height));
    if (!force && this.energy && width === this.width && height === this.height && supersample === this.supersample) return;
    const gl = this.gl, most = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    while (supersample > 1 && Math.max(width, height) * supersample > most) supersample--;
    this.width = this.canvas.width = width; this.height = this.canvas.height = height; this.supersample = supersample;
    if (this.energy) for (const e of this.energy) { gl.deleteFramebuffer(e.f); gl.deleteTexture(e.t); }
    this.energy = [0, 1].map(() => {
      const t = this.texture(...this.format, width * supersample, height * supersample), f = this.frame(t);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return { t, f };
    });
    this.now = 0;
  }

  clear() { const gl = this.gl; for (const e of this.energy) { gl.bindFramebuffer(gl.FRAMEBUFFER, e.f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); } }

  // one frame: the old light fades, the new line lands, the screen shows it
  draw(dt, line, count, persistence, look) {
    if (this.lost) return;
    const gl = this.gl, ss = this.supersample, w = this.width * ss, h = this.height * ss, step = decayStep(dt, persistence);
    const from = this.energy[this.now], to = this.energy[1 - this.now];
    gl.viewport(0, 0, w, h); gl.disable(gl.BLEND); gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.f); gl.bindTexture(gl.TEXTURE_2D, from.t);
    gl.useProgram(this.decay.p); gl.uniform1i(this.decay.u_energy, 0);
    gl.uniform2f(this.decay.u_keep, step.flash, step.glow); gl.uniform2f(this.decay.u_floor, step.flashFloor, step.glowFloor);
    gl.bindVertexArray(this.blank); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (count > 0) {
      const u = this.beam, sigma = this.sigma() * ss;
      gl.bindVertexArray(this.lines); gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      if (count > this.capacity) { this.capacity = Math.max(4096, count * 2); gl.bufferData(gl.ARRAY_BUFFER, this.capacity * 20, gl.DYNAMIC_DRAW); }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, line, 0, count * 5);
      gl.useProgram(u.p); gl.uniform2f(u.u_viewport, w, h); gl.uniform1f(u.u_scale, ss);
      gl.uniform1f(u.u_sigma, sigma); gl.uniform1f(u.u_radius, sigma * 3.5); gl.uniform1f(u.u_norm, 1.6 / this.focus);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count); gl.disable(gl.BLEND);
    }
    this.now = 1 - this.now;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.width, this.height); gl.bindTexture(gl.TEXTURE_2D, to.t);
    const s = this.show; gl.useProgram(s.p); gl.uniform1i(s.u_energy, 0); gl.uniform1i(s.u_ss, ss);
    gl.uniform3fv(s.u_beam, look.beam); gl.uniform3fv(s.u_flash, look.flash); gl.uniform3fv(s.u_ground, look.ground);
    gl.bindVertexArray(this.blank); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // the beam's half-width in screen pixels: a hair at 1080, never thinner than the pixels can hold
  sigma() {
    const side = Math.min(this.width, this.height) / REF_SIDE;
    return Math.max(this.focus * clamp(side, 1, 2.5), 0.6 / this.supersample);
  }
}

// ------------------------------------------------------------------ sound -> line

// 2x windowed sinc, 16 taps: puts back the curve between two samples
const HALF = 8;
const TAPS = [0, 1].map(phase => {
  const row = new Float64Array(2 * HALF); let sum = 0;
  for (let k = 0; k < 2 * HALF; k++) {
    const u = k - (HALF - 1) - phase / 2, a = Math.PI * 0.9 * u, n = u / HALF;
    const window = Math.abs(n) >= 1 ? 0 : 0.42 + 0.5 * Math.cos(Math.PI * n) + 0.08 * Math.cos(TAU * n);
    row[k] = (u === 0 ? 1 : Math.sin(a) / a) * window; sum += row[k];
  }
  return row.map(x => x / sum);
});

function fft(re, im, back) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (back ? TAU : -TAU) / len, cr = Math.cos(a), ci = Math.sin(a), half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let wr = 1, wi = 0;
      for (let k = i; k < i + half; k++) {
        const m = k + half, xr = re[m] * wr - im[m] * wi, xi = re[m] * wi + im[m] * wr;
        re[m] = re[k] - xr; im[m] = im[k] - xi; re[k] += xr; im[k] += xi;
        const t = wr * cr - wi * ci; wi = wr * ci + wi * cr; wr = t;
      }
    }
  }
}

class Tracer {
  constructor() {
    this.view = '45'; this.gain = 1.5; this.energy = 12;
    this.yaw = 0.55; this.pitch = 0.35; this.dolly = 3; this.lean = 1; this.coil = 16384;
    this.line = new Float32Array(5 * 8192); this.count = 0;
    this.inL = new Float32Array(8192); this.inR = new Float32Array(8192);
    this.outL = new Float32Array(16384); this.outR = new Float32Array(16384);
    this.reset();
  }

  reset() { this.last = null; this.tau = null; this.sinceTau = 1; }
  lift() { this.last = null; }

  push(x0, y0, x1, y1, i) {
    let n = this.count * 5;
    if (n + 5 > this.line.length) { const more = new Float32Array(this.line.length * 2); more.set(this.line); this.line = more; }
    const s = this.line; s[n++] = x0; s[n++] = y0; s[n++] = x1; s[n++] = y1; s[n] = i; this.count++;
  }

  // frames [a, b) of the source, at twice its rate (or as they are when it is already fine)
  fetch(source, a, b, mono) {
    const twice = source.rate < 88000 ? 2 : 1, n = b - a;
    if (n * twice > this.outL.length) { this.outL = new Float32Array(n * twice * 2); this.outR = new Float32Array(n * twice * 2); }
    if (twice === 1) { source.read(a, n, this.outL, this.outR); }
    else {
      const need = n + 2 * HALF;
      if (need > this.inL.length) { this.inL = new Float32Array(need * 2); this.inR = new Float32Array(need * 2); }
      source.read(a - (HALF - 1), need, this.inL, this.inR);
      const { inL, inR, outL, outR } = this;
      for (let i = 0, o = 0; i < n; i++) for (let phase = 0; phase < 2; phase++, o++) {
        const taps = TAPS[phase]; let l = 0, r = 0;
        for (let k = 0; k < 2 * HALF; k++) { l += inL[i + k] * taps[k]; r += inR[i + k] * taps[k]; }
        outL[o] = l; outR[o] = r;
      }
    }
    if (mono) for (let o = 0; o < n * twice; o++) this.outL[o] = (this.outL[o] + this.outR[o]) * 0.5;
    return twice;
  }

  // dt: the time this frame covers
  trace(source, a, b, dt, width, height, cx, cy) {
    this.count = 0;
    const most = Math.floor(4000 * source.rate / 48000);
    if (b - a > most) { a = b - most; this.last = null; }
    if (b <= a) return;
    const side = Math.min(width, height), keep = Math.pow(AGE_KEEP, dt / REF_DT);
    if (this.view === '3d') this.helix(source, b, dt, side, cx, cy, source.mono);
    else this.flat(source, a, b, keep, side, cx, cy, this.view === '45');
  }

  flat(source, a, b, keep, side, cx, cy, turned) {
    const twice = this.fetch(source, a, b), n = (b - a) * twice, L = this.outL, R = this.outR;
    const size = this.gain * side * 0.45, scale = REF_SIDE / side * twice * source.rate / 48000, H = Math.SQRT1_2;
    let first = 0, px, py;
    if (this.last) [px, py] = this.last; else { px = py = NaN; first = 1; }
    const segments = n - first, grow = Math.pow(keep, -1 / Math.max(1, segments));
    let weight = segments > 1 ? Math.pow(keep, (segments - 1) / segments) : 1;
    for (let i = 0; i < n; i++) {
      const l = L[i], r = R[i], x = cx + (turned ? (l - r) * H : l) * size, y = cy - (turned ? (l + r) * H : r) * size;
      if (i >= first) {
        const d = Math.hypot(x - px, y - py) * scale;
        this.push(px, py, x, y, Math.min(1, this.energy / (d + 0.7)) * weight);
        if (segments > 1) weight *= grow;
      }
      px = x; py = y;
    }
    this.last = [px, py];
  }

  // the time helix: left and right stay the two sides of the glass, and the last moment of sound recedes into the dark.
  // Drawn whole every frame, so turning it swings the entire coil. One channel is drawn against its own echo,
  // a quarter of its wave later: a whistle is a spring.
  helix(source, b, dt, side, cx, cy, mono) {
    const twice = source.rate < 88000 ? 2 : 1, rate = source.rate * twice, span = Math.min(b, Math.floor(HELIX_SECONDS * source.rate));
    if (span < 8) return;
    this.sinceTau += dt;
    if (mono && this.sinceTau >= 4 / 60 - 1e-4) this.listen(source, b, twice, rate);
    const tau = mono ? this.tau || Math.max(2, Math.floor(0.004 * rate)) : 0, back = Math.ceil(tau / twice);
    this.fetch(source, b - span - back, b, mono);
    const L = this.outL, R = this.outR, skip = back * twice, n = span * twice, leap = Math.max(1, Math.floor(n / this.coil));
    const lean = this.lean, size = side * 0.45 * this.gain, scale = REF_SIDE / side * rate / 48000 / leap, f = this.dolly, step = dt / REF_DT;
    const sy = Math.sin(this.yaw), cyw = Math.cos(this.yaw), sp = Math.sin(this.pitch), cp = Math.cos(this.pitch);
    const fresh = (1 - Math.pow(FLASH_KEEP, step)) / (1 - FLASH_KEEP);    // the same light at any refresh rate
    let px = 0, py = 0, first = true;
    for (let i = (leap - (b - span) * twice % leap) % leap; i < n; i += leap) {   // the same samples every frame, or a coarse coil shimmers
      const age = 1 - i / (n - 1), p = L[skip + i] * lean, q = (mono ? L[skip + i - tau] : R[skip + i]) * lean, s = age * 1.8 - 0.9;
      const x1 = p * cyw + s * sy, z1 = s * cyw - p * sy, y1 = q * cp - z1 * sp, z2 = q * sp + z1 * cp, k = f / Math.max(0.2, f + z2);
      const x = cx + x1 * k * size, y = cy - y1 * k * size;
      // a fast stroke lands dimmer, as in the flat views: a loud song keeps its threads instead of filling in
      if (!first) this.push(px, py, x, y, Math.min(1, this.energy / (Math.hypot(x - px, y - py) * scale + 0.7)) * (0.25 + 0.75 * (1 - age)) * clamp(0.9 - 0.3 * z2, 0.15, 1) * fresh);
      first = false; px = x; py = y;
    }
    this.last = null;
  }

  // which note is it? the echo follows a quarter of its wave
  listen(source, end, rate2, rate) {
    this.sinceTau = 0;
    let size = 4096; while (size < 4096 * rate / 48000 * 0.75) size *= 2;
    this.fetch(source, end - size / rate2, end, true);
    if (!this.re || this.re.length !== size) { this.re = new Float64Array(size); this.im = new Float64Array(size); }
    const { re, im } = this; let mean = 0, peak = 0;
    for (let i = 0; i < size; i++) mean += this.outL[i]; mean /= size;
    for (let i = 0; i < size; i++) { re[i] = this.outL[i] - mean; im[i] = 0; peak = Math.max(peak, Math.abs(re[i])); }
    if (peak < 1e-3) return;                               // silence keeps the last shape
    fft(re, im); for (let i = 0; i < size; i++) { re[i] = re[i] * re[i] + im[i] * im[i]; im[i] = 0; } fft(re, im, true);
    const low = Math.max(2, Math.floor(rate / 900)), high = Math.min(size >> 1, Math.floor(rate / 50));
    let lag = low, best = -Infinity;
    for (let i = low; i < high; i++) if (re[i] > best) { best = re[i]; lag = i; }
    if (re[lag] < 0.15 * re[0]) return;                    // no note in it: hold the shape
    const found = Math.max(2, lag >> 2);
    this.tau = this.tau ? Math.max(2, Math.round(0.8 * this.tau + 0.2 * found)) : found;
  }
}
