#!/usr/bin/env python3
"""Pulls the swallow's 17 wing poses out of scope-songs/shchedryk.py as harmonics (-34..34), int16, base64.
   ~/.hermes/hermes-agent/venv/bin/python tools/bird.py > src/bird.b64"""
import base64, sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path.home() / "Dev/nexus/scope-songs"))
import shchedryk as s
H = 34
f = np.fft.fft(s.SWALLOW, axis=1) / s.P
k = np.r_[0:H + 1, -H:0]
c = f[:, k]                                       # 17 x 69
top = max(abs(c.real).max(), abs(c.imag).max())
q = np.stack([c.real, c.imag], -1) / top * 32767
back = np.zeros_like(f); back[:, k] = (np.round(q[..., 0]) + 1j * np.round(q[..., 1])) / 32767 * top
print("worst rounding error", abs(np.fft.ifft(back, axis=1) * s.P - s.SWALLOW).max(), "scale", top, file=sys.stderr)
print(f"{top:.8f} " + base64.b64encode(np.round(q).astype("<i2").tobytes()).decode(), end="")
