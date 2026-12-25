"""Draws one exact frame inside the page (open it with #test) and hands back a PNG."""
DRIVE = """
window.__shot = async (view, gain, glow, N, back) => {
  const sr = song.rate, step = sr / 60; beam.keepPixels = true; beam.clear(); tracer.reset(); tracer.view = view; tracer.gain = gain;
  tracer.yaw = .55; tracer.pitch = .35; setLook(0);
  for (let i = Math.max(0, N - back); i <= N; i++) { mix(i / 60); tracer.trace(song, Math.round(i * step), Math.round((i + 1) * step), 1 / 60, beam.width, beam.height, beam.width / 2, beam.height / 2);
    beam.draw(1 / 60, tracer.line, tracer.count, glow, paint); }
  const g = beam.gl, w = beam.width, h = beam.height, px = new Uint8Array(w * h * 4); g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, px);
  const c = new OffscreenCanvas(w, h), d = c.getContext('2d'), im = d.createImageData(w, h);
  for (let y = 0; y < h; y++) im.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); d.putImageData(im, 0, 0);
  const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
"""
