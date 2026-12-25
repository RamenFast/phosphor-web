#!/usr/bin/python3
"""The microphone door, with a wav standing in for the room (one channel, like a phone)."""
import http.server, threading, functools, os, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from look import Look
S = os.path.expanduser("~/.hermes/cache/scratch/pw"); HERE = os.path.dirname(os.path.abspath(__file__))
subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "40", "-t", "20", "-i", sys.argv[1] if len(sys.argv) > 1 else f"{HERE}/../songs/shchedryk.flac", "-ac", "1", "-af", "volume=0.2", "-ar", "48000", f"{S}/room.wav"])
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Q, directory=f"{HERE}/../dist")); threading.Thread(target=s.serve_forever, daemon=True).start()
with Look(384, 832, 3, True, flags=("--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", f"--use-file-for-fake-audio-capture={S}/room.wav", "--user-agent=Mozilla/5.0 (Linux; Android 16; SM-S931U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36")) as p:
    p.go(f"http://localhost:{s.server_port}/index.html"); p.js("$('way-mic').click()"); time.sleep(5)
    print(p.js("JSON.stringify({on, view, name: $('name').textContent, hear: $('hear').textContent, reach3: player.source.reach3, top3: player.source.top3, mono: player.source.mono, heard: player.source.heard, tau: tracer.tau, set: player.media.getAudioTracks()[0].getSettings()})"))
    p.js("stir()"); time.sleep(.4); p.shot(f"{S}/mic.png"); p.js("$('open-look').click()"); time.sleep(1); p.shot(f"{S}/mic-look.png")
    p.js("$('back').click()"); time.sleep(.4); print("mic let go:", p.js("player.media === null"))
    for l in p.log: print("log", l)
