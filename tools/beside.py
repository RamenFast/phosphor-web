#!/usr/bin/python3
"""Lays the page's own frames beside the desktop program's, same song, same frame. Numbers first, then a sheet."""
import base64, io, os, sys
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from look import Look

S = os.path.expanduser("~/.hermes/cache/scratch/pw")
SONGS = os.path.expanduser("~/Dev/nexus/scope-songs")
PAGE = "file://" + os.path.abspath(os.path.dirname(os.path.abspath(__file__)) + "/../dist/index.html") + "#test"
SETS = [("45", f"{SONGS}/shchedryk.flac", 1.5, .06, "d45", (540, 1200, 1740, 3240, 3540)),
        ("3d", f"{SONGS}/silent-night-draws.flac", 1.85, .2, "d3d", (3360, 4080, 5040))]
from beside_drive import DRIVE
rows = []
with Look(1920, 1080, 1) as p:
    p.go(PAGE)
    p.js(DRIVE)
    for view, path, gain, glow, tag, frames in SETS:
        p.js("window.__got = null; openFiles = async f => { window.__got = f[0]; }; $('file').onchange = e => openFiles(e.target.files)")
        p.file("#file", path)
        print(tag, p.js("(async () => { const b = await window.__got.arrayBuffer(); window.song = await player.open(b, 'x'); return JSON.stringify({rate: song.rate, seconds: song.seconds, reach: song.reach, reach3: song.reach3, mono: song.mono}); })()"))
        for ss in (3, 2, 1):
            p.js(f"beam.resize(1920, 1080, {ss}, true)")
            for N in frames:
                back = 240 if view == "3d" else 60
                a = np.asarray(Image.open(io.BytesIO(base64.b64decode(p.js(f"window.__shot('{view}', {gain}, {glow}, {N}, {back})")))).convert("RGB")).astype(float)
                b = np.asarray(Image.open(f"{S}/{tag}-{N}.ppm").convert("RGB")).astype(float)
                lit = (a.max(2) > 12) | (b.max(2) > 12)
                mse = ((a - b) ** 2).mean()
                print(f"  ss{ss} frame {N}: PSNR {10 * np.log10(255 ** 2 / max(mse, 1e-9)):5.1f} dB   mean over the lit pixels: web {a[lit].mean():6.1f}  desktop {b[lit].mean():6.1f}   lit px {lit.sum()}")
                if ss in (2,):
                    rows.append(np.concatenate([b[:, 420:1500], a[:, 420:1500]], 0).astype(np.uint8))
    for l in p.log:
        print("log", l)
sheet = np.concatenate(rows, 1)
Image.fromarray(sheet).resize((sheet.shape[1] // 4, sheet.shape[0] // 4), Image.LANCZOS).save(f"{S}/beside.png")
Image.fromarray(rows[0]).save(f"{S}/beside-bird.png")
