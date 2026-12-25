#!/usr/bin/python3
"""Ordinary songs through the page: one row per song and view, six moments each.   tools/real.py OUT.png SONG..."""
import base64, io, os, sys
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from look import Look
import beside_drive
out, songs = sys.argv[1], sys.argv[2:]
page = "file://" + os.path.abspath(os.path.dirname(os.path.abspath(__file__)) + "/../dist/index.html") + "#test"
rows = []
with Look(1440, 900, 1) as p:
    p.go(page); p.js(beside_drive.DRIVE); p.js("window.__got = null; $('file').onchange = e => { window.__got = e.target.files[0]; }")
    for path in songs:
        p.js("window.__got = null"); p.file("#file", path)
        print(os.path.basename(path), p.js("(async () => { while (!window.__got) await new Promise(r => setTimeout(r, 50)); const t = performance.now(), b = await window.__got.arrayBuffer(), tags = readTags(new Uint8Array(b)); window.song = await player.open(b, 'x'); return JSON.stringify({rate: song.rate, seconds: Math.round(song.seconds), reach: +song.reach.toFixed(3), reach3: +song.reach3.toFixed(3), mono: song.mono, tags, read_ms: Math.round(performance.now() - t)}); })()"))
        for view in ("45", "xy", "3d"):
            strip = Image.new("RGB", (6 * 330, 330))
            for i, f in enumerate((.12, .27, .42, .58, .73, .88)):
                png = p.js(f"window.__shot('{view}', .94 / (('{view}' === '3d' ? song.reach3 * 1.45 : song.reach)), .2, Math.round(song.seconds * {f} * 60), 90)")
                im = Image.open(io.BytesIO(base64.b64decode(png))).convert("RGB").crop((270, 0, 1170, 900)).resize((326, 326), Image.LANCZOS); strip.paste(im, (i * 330 + 2, 2))
            ImageDraw.Draw(strip).text((8, 8), f"{os.path.basename(path)[:40]}  {view}", fill="#aaa"); rows.append(strip)
    for l in p.log: print("log", l)
sheet = Image.new("RGB", (6 * 330, 330 * len(rows)), "#333")
for i, r in enumerate(rows): sheet.paste(r, (0, 330 * i))
sheet.save(out)
