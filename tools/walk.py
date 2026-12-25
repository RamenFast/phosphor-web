#!/usr/bin/python3
"""Walks the page by hand: opens a song through the real file door, pauses, seeks, changes view, opens the look, on a desk and on a phone."""
import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from look import Look

S = os.path.expanduser("~/.hermes/cache/scratch/pw")
HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = "file://" + os.path.abspath(HERE + "/../dist/phosphor-web.html")
SONG = os.path.abspath(HERE + "/../songs/shchedryk.flac")
STATE = "JSON.stringify({on, playing: player.playing, at: +(player.at / (player.source ? player.source.rate : 1)).toFixed(2), view, rail: getComputedStyle($('rail')).opacity, watching: document.body.classList.contains('watching'), play: $('play').getAttribute('aria-label'), now: $('now').textContent, all: $('all').textContent, name: $('name').textContent, note: $('note').className ? $('note').textContent : '', w: document.documentElement.scrollWidth, segs: tracer.count})"
sizes = {"desk": (1440, 900, 1, False), "phone": (384, 832, 3, True), "small": (320, 568, 2, True), "wide-phone": (832, 384, 3, True)}
for name in sys.argv[1:] or sizes:
    w, h, d, m = sizes[name]
    flags = ("--user-agent=Mozilla/5.0 (Linux; Android 16; SM-S931U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36",) if m else ()
    with Look(w, h, d, m, flags=flags) as p:
        p.go(PAGE, 1.5); p.shot(f"{S}/{name}-0-door.png")
        p.js("$('way-swallow').click()"); time.sleep(5.6)
        print(name, "swallow", p.js(STATE)); p.shot(f"{S}/{name}-1-watching.png")
        p.js("stir()"); time.sleep(.5); p.shot(f"{S}/{name}-2-rail.png")
        p.js("$('play').click()"); time.sleep(.6); a = p.js(STATE); time.sleep(.5); print(name, "paused", a); p.shot(f"{S}/{name}-3-paused.png")
        p.js("player.seek(54.2 * player.source.rate); tracer.lift(); $('play').click(); $('open-look').click()"); time.sleep(1.2)
        print(name, "sought", p.js(STATE)); p.shot(f"{S}/{name}-4-look.png")
        p.js("document.querySelector('[data-view=\"3d\"]').click(); setLook(1)"); time.sleep(.8); p.shot(f"{S}/{name}-5-3d.png")
        p.js("$('back').click()"); time.sleep(.6); print(name, "back", p.js(STATE))
        print(name, "pace", p.js("(async () => { let n = 0, t0 = performance.now(), work = 0; const old = frame; await new Promise(r => { const f = () => { n++; if (performance.now() - t0 > 2000) r(); else requestAnimationFrame(f); }; requestAnimationFrame(f); }); return JSON.stringify({fps: Math.round(n / (performance.now() - t0) * 1000), step: pace.step, buf: [beam.width, beam.height, beam.supersample]}); })()"))
        for l in p.log: print("  log", l)
