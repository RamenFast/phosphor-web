#!/usr/bin/python3
"""Another tab plays a known song; the page asks for that tab, and what arrives is laid against the file itself.
   Sound goes to a silent sink of its own, never to the room."""
import json, os, subprocess, sys, threading, time, http.server, functools
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import websocket
from look import Look

HERE = os.path.dirname(os.path.abspath(__file__))
S = os.path.expanduser("~/.hermes/cache/scratch/pw")
root = f"{S}/web"
subprocess.run(["rm", "-rf", root]); os.makedirs(root)
subprocess.run(["cp", "-r", f"{HERE}/../dist/.", root])
open(f"{root}/music.html", "w").write("<!doctype html><title>MUSIC HERE</title><h1>music</h1><audio id=a loop src=songs/shchedryk.flac></audio>")


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=root))
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = f"http://localhost:{srv.server_port}"
before = subprocess.check_output(["pactl", "get-default-sink"], text=True).strip()
mod = subprocess.check_output(["pactl", "load-module", "module-null-sink", "sink_name=pw_quiet", "sink_properties=device.description=pw_quiet"], text=True).strip()
os.environ["PULSE_SINK"] = "pw_quiet"
SONG = sys.argv[1] if len(sys.argv) > 1 else ""
try:
    assert subprocess.check_output(["pactl", "get-default-sink"], text=True).strip() == before, "the default sink moved"
    with Look(1280, 800, 1, mute=False, window=bool(os.environ.get("STAGE")), flags=() if os.environ.get("PICKER") else ("--auto-select-tab-capture-source-by-title=MUSIC HERE", "--auto-select-desktop-capture-source=MUSIC HERE", "--audio-output-channels=2")) as p:
        p.go(base + "/index.html")
        t = p.cdp("Target.createTarget", url=base + "/music.html")["targetId"]
        time.sleep(1)
        m = websocket.create_connection([x for x in p.tabs() if x["id"] == t][0]["webSocketDebuggerUrl"], suppress_origin=True, timeout=12)
        m.send(json.dumps({"id": 1, "method": "Runtime.evaluate", "params": {"expression": "a.play().then(()=>'playing').catch(e=>String(e))", "awaitPromise": True, "returnByValue": True, "userGesture": True}}))
        print("the other tab:", json.loads(m.recv())["result"]["result"]["value"])
        print("sink inputs on:", [l.split("\t")[1] for l in subprocess.check_output(["pactl", "list", "short", "sink-inputs"], text=True).splitlines()], "| pw_quiet is", [l.split("\t")[0] for l in subprocess.check_output(["pactl", "list", "short", "sinks"], text=True).splitlines() if "pw_quiet" in l])
        p.cdp("Page.bringToFront"); time.sleep(.5)
        r = p.cdp("Runtime.evaluate", expression="document.getElementById('way-tab').click()", userGesture=True)
        if os.environ.get("STAGE"):
            time.sleep(2.5); subprocess.run(["grim", f"{S}/stage-1.png"])
            if os.environ.get("PICKER"):
                input_ = os.environ["PICKER"]; time.sleep(1); subprocess.run(["bash", input_]); time.sleep(1); subprocess.run(["grim", f"{S}/stage-2.png"])
        time.sleep(6)
        if os.environ.get("STAGE"): subprocess.run(["grim", f"{S}/stage-3.png"])
        print("page:", p.js("JSON.stringify({on, name: $('name').textContent, note: $('note').textContent, noteOn: $('note').className, view, src: player.source && {rate: player.source.rate, head: player.source.head, reach: player.source.reach, mono: player.source.mono, heard: player.source.heard, side: player.source.side, mid: player.source.mid}, settings: player.media && player.media.getTracks().map(t => [t.kind, t.label, t.getSettings()]), focus: document.visibilityState})"))
        if p.js("!!player.source"):
            p.shot(f"{S}/tab.png")
            time.sleep(1.5)
            raw = p.js("(() => { const s = player.source, n = 96000, L = new Float32Array(n), R = new Float32Array(n); s.read(s.head - n, n, L, R); return JSON.stringify([[...L].map(x => Math.round(x * 32768)), [...R].map(x => Math.round(x * 32768))]); })()")
            got = np.array(json.loads(raw)) / 32768
            np.save(f'{S}/got.npy', got)
            pcm = subprocess.check_output(["ffmpeg", "-v", "error", "-i", f"{root}/songs/shchedryk.flac", "-f", "f32le", "-ac", "2", "-ar", "48000", "-"])
            ref = np.frombuffer(pcm, "<f4").reshape(-1, 2).T.astype(float)
            n = ref.shape[1]; g = got[0] + got[1]
            c = np.fft.irfft(np.fft.rfft(ref[0] + ref[1], n) * np.conj(np.fft.rfft(g, n)), n); at = int(np.argmax(c))
            r = np.take(ref, np.arange(at, at + got.shape[1]), axis=1, mode="wrap")
            for k, ear in enumerate("LR"):
                a = (got[k] * r[k]).sum() / (r[k] ** 2).sum(); e = got[k] - a * r[k]
                print(f"  {ear}: at {at / 48000:.2f} s of the song, level x{a:.4f}, what is not the song: {10 * np.log10((e ** 2).sum() / (got[k] ** 2).sum()):.1f} dB")
        for l in p.log: print("log", l)
finally:
    subprocess.run(["pactl", "unload-module", mod]); srv.shutdown()
    print("sinks after:", subprocess.check_output(["pactl", "list", "short", "sinks"], text=True).strip())
