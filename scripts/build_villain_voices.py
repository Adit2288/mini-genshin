"""Turn the plain recordings of the villains' lines into their voices (NumPy, SciPy, FFmpeg).
Run from the project root. The game uses the committed MP3 and the table of offsets.
"""
import json
from pathlib import Path
import subprocess
import sys
import numpy as np
from scipy import signal

RATE = 44100
rng = np.random.default_rng(66)
MAIN = 'scripts/villain_voices_raw.mp3'
# The Overlord's lines by two actresses, Lily and Sarah. (MAIN also has a man's takes of them, at 0 and 10.4.)
OVERLORD = 'scripts/villain_voices_overlord_raw.mp3'
LILY = [(0, 2.84), (5.8, 2.04)]
SARAH = [(2.84, 2.96), (7.84, 2.4)]
CHOSEN = SARAH if 'sarah' in sys.argv else LILY
# Who speaks, and where the line is in which recording, in seconds.
LINES = [('overlord', OVERLORD, *CHOSEN[0]), ('ember', MAIN, 2.64, 2.56), ('rime', MAIN, 5.2, 2.08), ('void', MAIN, 7.28, 3.12),
         ('overlord', OVERLORD, *CHOSEN[1]), ('ember', MAIN, 12.4, 2.4), ('rime', MAIN, 14.8, 2.24), ('void', MAIN, 17.04, 2.72)]


def band(y, lo, hi):
    return signal.sosfilt(signal.butter(2, [lo, hi], fs=RATE, btype='bandpass', output='sos'), y)


def slower(y, factor):
    """Played slower, so that it is deeper as well."""
    return np.interp(np.arange(0, len(y)-1, factor), np.arange(len(y)), y)


def quicker(y, factor):
    """Faster at the same pitch: overlapping pieces, each moved to where it fits the one before."""
    size, hop, search = 1764, 882, 420
    window = np.hanning(size)
    count = int((len(y)-size-2*search)/(hop*factor))
    out = np.zeros(count*hop+size)
    at = search
    for i in range(count):
        out[i*hop:i*hop+size] += y[at:at+size]*window
        follow = y[at+hop:at+hop+size]
        goal = round((i+1)*hop*factor)+search
        area = y[goal-search:goal+search+size]
        if len(area) < size+2*search or len(follow) < size:
            break
        at = goal-search+int(np.argmax(signal.fftconvolve(area, follow[::-1], 'valid')))
    return out


def trim(y):
    block = RATE//50
    loud = np.sqrt(np.mean(y[:len(y)//block*block].reshape(-1, block)**2, axis=1))
    on = np.flatnonzero(loud > loud.max()*.035)
    y = y[max(0, on[0]-2)*block:(on[-1]+5)*block].copy()
    ramp = np.linspace(0, 1, block)
    y[:block] *= ramp
    y[-block:] *= ramp[::-1]
    return y


def mix(*parts):
    out = np.zeros(max(len(y)+round(at*RATE) for y, at, _ in parts))
    for y, at, gain in parts:
        start = round(at*RATE)
        out[start:start+len(y)] += y*gain
    return out


def hall(y, seconds, wet, lo=150, hi=3500):
    n = round(seconds*RATE)
    tail = band(rng.normal(size=n)*np.exp(-np.arange(n)/n*6), lo, hi)
    echo = signal.fftconvolve(y, tail/np.sqrt(np.sum(tail**2)))
    return mix((y, 0, 1), (echo, .02, wet))


def growl(y, hz, depth):
    t = np.arange(len(y))/RATE
    return y*(1-depth+depth*np.abs(np.sin(np.pi*hz*t+.8*np.sin(17*t))))


def overlord(y):
    # A queen's voice: only a little lower than recorded, with a cold double of herself and a great hall.
    voice = slower(y, .95)
    return hall(mix((voice, 0, 1), (band(slower(y, .925), 250, 5000), .024, .4)), 1.6, .45, 220, 5500)


def ember(y):
    deep = slower(quicker(y, 1.22), .66)
    rough = growl(np.tanh(deep/np.abs(deep).max()*5), 58, .55)*np.abs(deep).max()
    return hall(mix((deep, 0, .75), (band(rough, 90, 3800), 0, .55)), .7, .3)


def rime(y):
    deep = slower(y, .88)
    # A short comb filter rings like ice.
    ring = deep
    for delay in [.0061, .0083, .0127]:
        k = round(delay*RATE)
        a = np.zeros(k+1)
        a[0], a[k] = 1, -.72
        ring = mix((ring, 0, .6), (signal.lfilter([1], a, deep), 0, .12))
    return hall(mix((deep, 0, .8), (ring, .004, .6)), 1.7, .38, 900, 8000)


def void(y):
    low = slower(y, .84)
    ghost = slower(y, 1.08)
    return hall(mix((low, 0, 1), (slower(y, .78), .03, .55), (band(ghost, 700, 7000), .11, .3)), 1.3, .42, 250, 5000)


def load(path):
    out = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(out, '<f4').astype(float)


recordings = {path: load(path) for path in [MAIN, OVERLORD]}
bank, table, cursor = [], {}, 0
for who, path, at, length in LINES:
    y = trim(recordings[path][round(at*RATE):round((at+length)*RATE)])
    y = trim(globals()[who](y))
    block = RATE//10
    level = np.sqrt(np.mean(y[:len(y)//block*block].reshape(-1, block)**2, axis=1).max())
    y = .9*np.tanh(y*.27/level)
    table.setdefault(who, []).append([round(cursor/RATE, 4), round(len(y)/RATE, 4)])
    gap = np.zeros(RATE//10)
    bank += [y, gap]
    cursor += len(y)+len(gap)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-codec:a', 'libmp3lame', '-b:a', '112k',
                'public/voice/villains.mp3'], input=np.concatenate(bank).astype('<f4').tobytes(), check=True)
Path('src/villainLines.json').write_text(json.dumps(table, indent=2)+'\n')
print(json.dumps(table))
