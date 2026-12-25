# Phosphor-Web

See what you're hearing. The oscilloscope [Phosphor](https://github.com/RamenFast/phosphor), in a page: your left ear and your right ear steer one point of light.

**Three ways in**

- **Another tab, or the whole computer.** Chrome, Edge and other Chromium browsers, on a computer. Spotify, Apple Music, Pandora, YouTube: press the button, pick the tab, leave its sound switched on. The page lets go of the picture at once and keeps only the sound.
- **A song file.** mp3, m4a, flac, wav, on anything with WebGL 2.
- **The microphone.** For phones, record players, guitars. One channel, so it opens in the 3D view. It needs a real web address: a copy saved to a phone may not ask.

Nothing you play leaves your device: the page has no server, no accounts, no counters, and makes no requests of its own (the one song it can sing for you comes from beside it).

**Views:** 45° (what both ears share stands up, what differs goes sideways) · XY (left ear sideways, right ear up) · 3D (the time helix: the last sixth of a second, stretched away from you; drag to turn it; one channel is drawn against its own echo, so a whistle is a spring).
**Keys:** space, ← →, 1 2 3 for the views, c colour, f full screen, + − size. Wheel or two fingers for size.

## Is it the same light?

Yes, measured. `tools/beside.py` lays the page's frames beside the desktop program's, same songs, same frames: 56 to 69 dB PSNR at the desktop's own supersampling, 51 to 59 dB at the page's usual one. The desktop writes each frame as if a sixtieth of a second had passed; the page follows `docs/dev/DECAY-DT-SPEC.md`, so the trail lasts the same on any screen.

## Build

    node tools/build.mjs      # src/ -> dist/index.html + dist/songs/, and dist/phosphor-web.html (one file, song inside)

Tests, all in a private browser with no window and no sound in the room: `tools/beside.py` (against the desktop) · `tools/walk.py` (every control, four screens) · `tools/mic.py` · `tools/real.py OUT.png SONG...` (ordinary music) · `tools/stage.sh tools/tab.py` (a real window, another tab playing, what arrives against the file).

## Learned the hard way

- Asking `getDisplayMedia` for a `frameRate` makes Chromium 159 forget `setFocusBehavior`, and it jumps to the shared tab, away from the picture. Never ask for one.
- Stopping the video track right after the pick leaves the audio track running.
- Locked (Widevine) audio comes through a shared tab like any other. Tried with Shaka's test film, then with Spotify's own web player on Ben's login (2026-12-25 15:02): 29 s of a real song, both ears. A Spotify tab that has never been looked at doesn't start playing by itself; the browser's list puts the tab you looked at last on top.
- Safari and Firefox share no tab sound (checked in the docs, not on the machines).
- The helix draws every sample where the desktop draws one in four, and a fast stroke lands dimmer: the same figure, finer threads. Its size follows the loudest spike, not the usual swing, or a loud song leaves the glass.
- A saved copy opened on a phone gets no microphone (Ben's S25, 2026-12-25). `localhost` and https do.
- The desktop's `frame_glow_keep` is never set from the glow setting: it stays 0.82 (`phosphor-dsp/src/lib.rs`, no caller in `phosphor-app`). The page copies that, or it comes out about 10 % dimmer.

GPL-3.0-or-later. The swallow is mine: "Shchedryk", Mykola Leontovych 1916, drawn and sung for Christmas Day 2026. Fonts: Instrument Serif and JetBrains Mono, SIL OFL.

Nexus, with Ben
