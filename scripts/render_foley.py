"""Build the original, sample-free Cronic sound bank (NumPy, SciPy, FFmpeg).
Run from the project root. The game uses the committed MP3 and cue table.
"""
import json
from pathlib import Path
import subprocess
import numpy as np
from scipy import signal

rate = 32000
rng = np.random.default_rng(728)
u = rng.uniform
bank = []
cues = {}
cursor = 0


def noise(n, lo, hi):
    y = signal.sosfilt(signal.butter(2, [lo, hi], fs=rate, btype='bandpass', output='sos'),
                       rng.normal(size=n))
    return y / (y.std() + 1e-8)


def emit(key, duration, make, count=1, loop=False):
    """Peak-limit transients, match energy over the loudest 60 ms, and pad cuts."""
    global cursor
    cues[key] = []
    for _ in range(count):
        t = np.arange(round(duration * rate)) / rate
        y = make(t)
        if loop:
            # Fold the last half second over the beginning. No seam at the loop point.
            n = rate // 2
            alpha = np.linspace(0, np.pi/2, n)
            y[:n] = y[:n]*np.sin(alpha) + y[-n:]*np.cos(alpha)
            y = y[:-n]
        else:
            y *= np.minimum(1, t/.001) * np.minimum(1, (duration-t)/.028)
        block = int(rate*.06)
        energy = np.mean(y[:len(y)//block*block].reshape(-1, block)**2, axis=1)
        target = .10 if loop else .17
        y = .88 * np.tanh(y*target/np.sqrt(energy.max()))
        cues[key].append([round(cursor / rate, 5), round(len(y) / rate, 5)])
        bank.extend([y, np.zeros(2400)])
        cursor += len(y) + 2400


def env(t, at, decay, attack=.001):
    q = np.maximum(0, t-at)
    return (1-np.exp(-q/attack))*np.exp(-q/decay)


def grain(y, at, length, wave):
    start = round(at*rate)
    n = min(round(length*rate), len(y)-start)
    if n > 2:
        y[start:start+n] += wave(np.arange(n)/rate)


def resonances(t, freq, decay, at=0, bend=0):
    # Damped, slightly inharmonic modes, with a high-frequency contact transient.
    out = np.zeros_like(t)
    for i, ratio in enumerate([1, 1.59, 2.13, 2.91, 4.37]):
        f = freq*ratio*u(.98, 1.02)
        if f > 13500:
            continue
        q = t-at
        phase = q + .026*bend*(1-np.exp(-np.maximum(q, 0)/.026))
        out += np.sin(2*np.pi*f*phase + u(-3, 3))*env(t, at, decay/(1+.5*i))/(1+i*.65)
    return out


def thump(t, f, at=0, size=1):
    return (resonances(t, f*u(.92, 1.08), .073*size, at, 1.35)
            + .85*noise(len(t), 55, 270)*env(t, at, .062*size)
            + .41*noise(len(t), 250, 2600)*env(t, at, .018*size))


def grit(t, count, start, span, dark=1):
    y = np.zeros_like(t)
    for _ in range(count):
        decay, amp = u(.0006, .006), u(.1, 1)**2
        grain(y, start+u(0, span), decay*6,
              lambda q: rng.normal(size=len(q))*amp*env(q, 0, decay, .00015))
    return signal.sosfilt(signal.butter(2, [600, 9500*dark], fs=rate, btype='bandpass', output='sos'), y)


def foot(t, surface):
    tip = u(.048, .086)
    body = thump(t, u(76, 111)) + .55*thump(t, 146, tip, .68)
    if surface == 'stone':
        return body + .53*resonances(t, 680, .028) + .51*grit(t, 24, .014, .12)
    if surface == 'wood':
        return body + .59*resonances(t, 177, .106) + .32*resonances(t, 302, .064, tip)
    return .48*body + .69*grit(t, 140, 0, .15, .77) + .56*noise(len(t), 520, 3900)*env(t, .01, .077, .023)


def rush(t, scale=1, peak=.102):
    # Bands peak at slightly different times across the passing object.
    y = np.zeros_like(t)
    for lo, hi, gain, off in [(70, 250, .72, .025), (220, 650, 1, 0),
                              (540, 1550, .54, -.009), (1650, 6200, .28, -.021)]:
        at = (peak + off)*scale
        width = scale*np.where(t < at, .044, .078)
        y += gain*noise(len(t), lo/scale, hi/scale)*np.exp(-((t-at)/width)**2)
    return y


def drops(t, count, span, amp, at=0, small=1):
    """Bubbles of many sizes. Air pressure rises briefly before each dies away."""
    y = np.zeros_like(t)
    for _ in range(count):
        f = np.exp(u(np.log(240*small), np.log(6200)))
        k = u(.5, 1.2)
        life = k*(.002 + 3/f)
        level = u(.18, 1)**2*(510/f)**.32
        def bubble(q):
            return env(q, 0, life, .00024)*level*(np.sin(2*np.pi*f*q*(1+.061*q/life))
                                                 + .27*rng.normal(size=len(q)))
        grain(y, at+span*rng.random()**1.5, life*5, bubble)
    return y*amp


def splash(t, big):
    span = .86 if big else .47
    body = noise(len(t), 94, 550)*env(t, 0, span*.22, .012)
    spray = noise(len(t), 800, 7600)*env(t, .015, span*.29, .028)
    chop = np.interp(t, np.arange(0, 2, .014), u(.3, 1, 143))
    return (.87*body + .61*spray)*chop + drops(t, 730 if big else 385, span, .64) + .22*thump(t, 73)


def impact(t, big):
    size = 2.8 if big else 1
    return (thump(t, 48 if big else 78, 0, size)
            + noise(len(t), 86, 1380)*env(t, .016, .092*size, .009)*.64
            + .63*grit(t, 100, 0, .12*size)
            + .36*resonances(t, 397, .11*size, .004)
            + noise(len(t), 38, 124)*env(t, .04, .23*size, .03)*.5)


def wind(t, cave):
    mod = np.interp(t, np.arange(0, 16, .5), u(.38, 1, 32))
    y = noise(len(t), 60, 216)*.55 + noise(len(t), 188, 625)*mod
    if cave:
        for _ in range(12):
            at = u(.1, t[-1]-.2)
            f = u(650, 1520)
            for lag in [0, .094, .169, .28]:
                grain(y, at+lag, .16, lambda q: 3*np.exp(-lag*9)*env(q,0,.023)*np.sin(2*np.pi*f*q*(1+.6*q)))
        return y + .17*noise(len(t), 555, 2700)
    return y + .52*noise(len(t), 940, 5200)*mod**2 + .52*grit(t, 3500, 0, t[-1])


def stream(t):
    mod = np.interp(t, np.arange(0, 16, .12), u(.31, .91, 134))
    return (noise(len(t), 175, 740)*.58 + noise(len(t), 630, 6500)*mod
            + drops(t, 8800, t[-1], 1.7, small=1.4))


for surface in ['stone', 'grass', 'wood']:
    emit(surface, .36, lambda t: foot(t, surface), 4)
emit('land', .61, lambda t: thump(t, 69, 0, 1.8) + foot(t, 'grass'), 2)
emit('cloth', .48, lambda t: rush(t, 1.56)+grit(t, 34, .03, .19)*.45, 2)
emit('wade', .68, lambda t: splash(t, False)+.52*thump(t, 99), 4)
emit('stroke', .87, lambda t: splash(t, False)+.48*rush(t, 2.1)+drops(t, 195, .35, .6, .21), 4)
emit('plunge', 1.45, lambda t: splash(t, True)+.42*thump(t, 62, 0, 2), 2)
emit('slosh', .56, lambda t: drops(t, 270, .41, .45)+.42*noise(len(t),240,1600)*env(t,0,.17,.05), 3)
emit('steel', .54, lambda t: rush(t,u(.88,1.15))+.078*resonances(t,u(1270,1680),.13,.085), 4)
emit('cast', .43, lambda t: rush(t,.73)+.15*resonances(t,1350,.051,.05), 2)
emit('draw', .48, lambda t: grit(t, 48, .01,.29,.47)+.45*noise(len(t),250,800)*env(t,0,.13,.13), 2)
emit('loose', .53, lambda t: .48*rush(t,.8)+resonances(t,u(130,166),.066,0,.3)+.65*grit(t,40,0,.034), 3)
emit('arrow', .4, lambda t: thump(t,147)+.36*resonances(t,330,.074)+grit(t,23,0,.044), 2)
emit('hit', .65, lambda t: impact(t,False), 4)
emit('armour', .75, lambda t: impact(t,False)+.85*resonances(t,u(690,915),.206), 3)
emit('crackle', .58, lambda t: grit(t, 180,0,.24)+.4*thump(t,88)+.32*noise(len(t),520,2300)*env(t,.045,.09), 3)
emit('bloom', 1.45, lambda t: rush(t,1.8)+.19*resonances(t,990,.33,.19)+.22*grit(t,90,.21,.44),2)
emit('charge', 2.1, lambda t: ((noise(len(t),48,159)+noise(len(t),290,1200)*.45+grit(t,240,.36,1.5)*.58)
                             * np.interp(t,[0,1.38,1.85,2.1],[.01,.52,1,0])))
emit('burst', 1.43, lambda t: impact(t,True)+grit(t,230,0,.48)*.76,2)
emit('giant', .85, lambda t: thump(t,55,0,2.25)+.63*foot(t,'stone')+.29*resonances(t,660,.12,.09),3)
emit('rattle', .67, lambda t: sum(resonances(t,u(540,1300),.095,u(0,.22)) for _ in range(5))+1.5*grit(t,96,0,.25),3)
emit('slam', 1.98, lambda t: impact(t,True)+.8*thump(t,67,.053,2)+.6*grit(t,170,.05,.49),3)
emit('clear', 2.74, lambda t: sum(resonances(t,f,.63,i*.125) for i,f in enumerate([218,327,550]))+.38*rush(t,2.8))
emit('wind', 12.5, lambda t: wind(t,False),loop=True)
emit('cave', 13.5, lambda t: wind(t,True),loop=True)
emit('river', 10.5, stream,loop=True)

Path('public/audio').mkdir(exist_ok=True)
subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(rate),'-ac','1','-i','-',
                '-codec:a','libmp3lame','-b:a','112k','public/audio/foley.mp3'],
               input=np.concatenate(bank).astype('<f4').tobytes(),check=True)
Path('src/audioCues.json').write_text(json.dumps(cues,indent=2)+'\n')
print('Rendered', sum(map(len,cues.values())), 'cues in', cursor/rate, 'seconds')
