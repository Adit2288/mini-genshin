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

# Ultimates and the Infernal Abyss. New cues go last, so that the ones above keep their sound.
def curve(t, *points):
    return np.interp(t, [p[0] for p in points], [p[1] for p in points])


def glide(t, freq, vibrato=0):
    """A tone that follows a changing frequency."""
    return np.sin(2*np.pi*np.cumsum(freq*(1+vibrato*np.sin(2*np.pi*5.3*t)))/rate)


def flutter(t, rate_hz, depth):
    k = np.arange(0, t[-1]+2/rate_hz, 1/rate_hz)
    return np.interp(t, k, u(1-depth, 1, len(k)))


def roar(t, dark=1):
    """The body of a large fire."""
    return (noise(len(t), 42, 170)*.9*flutter(t, 11, .5) + noise(len(t), 160, 720*dark)*.75*flutter(t, 19, .7)
            + noise(len(t), 700, 3600*dark)*.26*flutter(t, 31, .9))


def embers(t, count, span):
    return grit(t, count, 0, span, .8)


def glop(t, count, span, low=52, high=190):
    """Thick bubbles: each swells slowly and bursts."""
    y = np.zeros_like(t)
    for _ in range(count):
        f, life, level = np.exp(u(np.log(low), np.log(high))), u(.05, .16), u(.25, 1)**2
        grain(y, u(0, span), life*5, lambda q: level*env(q, 0, life, .012)*np.sin(2*np.pi*f*q*(1+.9*q/life/5)))
        grain(y, u(0, span), .03, lambda q: .3*level*env(q, 0, .006)*rng.normal(size=len(q)))
    return y


def chimes(t, notes, gap, decay=.7, at=0):
    return sum(env(t, at+i*gap, decay, .004)*(np.sin(2*np.pi*f*t)+.35*np.sin(2*np.pi*f*2.76*t)*env(t, at+i*gap, decay*.3))
               for i, f in enumerate(notes))


def thunder(t):
    tail = noise(len(t), 34, 190)*env(t, .06, .62, .05)*flutter(t, 13, .75)
    crack = sum(env(t, at, .03)*u(.5, 1) for at in [0, .021, .05, .085, .16])*noise(len(t), 500, 9000)
    return 1.1*tail + .8*crack + 1.1*thump(t, 46, .012, 3) + .4*grit(t, 190, 0, .7)


def surge(t):
    # Electricity climbs a wire: a buzzing tone, sparks that come faster, then silence for the strike.
    rise = curve(t, (0, .06), (.95, 1), (1.12, .9), (1.2, 0))
    f = curve(t, (0, 88), (1.2, 310))
    buzz = np.tanh(3*glide(t, f, .01))*.34 + np.tanh(3*glide(t, f*1.507))*.2
    sparks = grit(t, 260, .1, 1)*1.1
    return rise*(buzz*flutter(t, 40, .8) + sparks + .5*noise(len(t), 900, 6000)*t/1.2 + .4*glide(t, f*6)*t/1.2)


def grove(t):
    wind_ = noise(len(t), 420, 4200)*curve(t, (0, 0), (.7, .5), (1.4, .3), (2.3, 0))*flutter(t, 9, .6)
    leaves = grit(t, 420, .05, 1.6, .7)*.5
    pad = sum(glide(t, np.full_like(t, f), .004) for f in [196, 293.7, 392])*.2*curve(t, (0, 0), (1.2, 1), (2.3, 0))
    return wind_*.55 + leaves + pad + .42*chimes(t, [587, 740, 880, 1175, 1480, 1760], .16, .55, .12)


def worldtree(t):
    creak = sum(resonances(t, u(120, 330), .05, .03+i*.034)*u(.3, 1) for i in range(13))
    rustle = noise(len(t), 700, 6200)*env(t, .12, .42, .12)*flutter(t, 23, .8)
    return (1.1*thump(t, 50, 0, 3) + .42*creak + .55*rustle + .5*chimes(t, [294, 440, 587, 880, 1175], .055, .8, .1)
            + .6*noise(len(t), 40, 150)*env(t, .03, .4, .03))


def ignite(t):
    body = curve(t, (0, 0), (.1, 1), (.4, .7), (t[-1], 0))
    return roar(t)*body + .5*thump(t, 58, 0, 2) + .6*embers(t, 130, t[-1]*.8)*body


def geyser(t):
    body = curve(t, (0, .3), (.06, 1), (.8, .75), (1.5, 0))
    return roar(t, 1.5)*body + .9*thump(t, 49, 0, 2.6) + .5*glop(t, 22, .9) + .55*noise(len(t), 1500, 7000)*body*.5


def hiss(t):
    swell = curve(t, (0, 0), (1.35, 1), (1.6, .2))**1.6
    return swell*(noise(len(t), 1800, 7600)*.5*flutter(t, 26, .6) + noise(len(t), 50, 180)*.9) + .5*glop(t, 26, 1.4)*swell


def sizzle(t):
    return (noise(len(t), 2200, 9500)*env(t, 0, .22, .004)*flutter(t, 55, .9) + .5*noise(len(t), 160, 800)*env(t, 0, .12, .01)
            + .7*grit(t, 190, 0, .6) + .45*thump(t, 84))


def meteor(t):
    return impact(t, True) + thump(t, 41, 0, 4) + .8*roar(t)*env(t, .03, .55, .03) + .6*embers(t, 260, 1.5) + .4*grit(t, 130, .2, 1, .5)


def freeze(t):
    grow = curve(t, (0, .1), (1.9, 1), (2.2, 0))
    ticks = sum(resonances(t, u(1700, 4300), .035, at)*u(.2, 1) for at in np.sort(2.1*np.sqrt(u(0, 1, 46))))
    return grow*(.6*ticks + .4*noise(len(t), 2600, 9000)*flutter(t, 15, .8) + .35*glide(t, curve(t, (0, 410), (2.2, 830)), .006)
                 + .5*noise(len(t), 60, 240))


def shatter(t):
    shards = sum(resonances(t, u(1500, 5200), u(.04, .15), .9*u(0, 1)**2.2)*u(.2, 1) for _ in range(44))
    return .5*shards + impact(t, True)*.75 + .7*noise(len(t), 1800, 10000)*env(t, 0, .07)


def maw(t):
    # A breath drawn in: everything swells towards the end.
    pull = curve(t, (0, .05), (2.45, 1), (2.6, 0))**1.5
    low = glide(t, curve(t, (0, 92), (2.6, 39)), .02) + .6*glide(t, curve(t, (0, 97), (2.6, 37)))
    voices = sum(glide(t, curve(t, (0, f), (2.6, f*.71)), .02) for f in [311, 330, 466])*.16
    return pull*(.75*low + voices + .5*noise(len(t), 200, 1500)*flutter(t, 8, .8))


def implode(t):
    return (glide(t, 30 + 190*np.exp(-t/.11))*env(t, 0, .5, .003)*1.5 + impact(t, True)*.6
            + .5*noise(len(t), 130, 900)*env(t, .05, .4, .05)*flutter(t, 14, .8))


def abyss(t):
    """The air of hell: a deep breath, far-off fire, chains now and then."""
    n = np.arange(len(t))/rate
    y = (noise(len(t), 34, 110)*.95*flutter(t, .7, .55) + noise(len(t), 130, 520)*.42*flutter(t, 1.3, .8)
         + noise(len(t), 600, 2300)*.07*flutter(t, 3, .9))
    y += .2*(np.sin(2*np.pi*55*n) + .7*np.sin(2*np.pi*58.2*n))*flutter(t, .5, .8)
    y += .42*embers(t, 420, t[-1])
    for _ in range(5):
        at = u(.6, t[-1]-1.6)
        for i in range(5):
            grain(y, at+i*u(.05, .13), .5, lambda q: .2*u(.3, 1)*resonances(q, u(700, 1500), .09))
    return y


def lava(t):
    return (noise(len(t), 38, 150)*.8*flutter(t, 2.4, .6) + noise(len(t), 150, 480)*.28*flutter(t, 6, .8)
            + 1.9*glop(t, 150, t[-1]-.9) + .4*embers(t, 520, t[-1]))


emit('thunder', 2.3, thunder, 2)
emit('surge', 1.25, surge)
emit('grove', 2.3, grove)
emit('worldtree', 2.3, worldtree)
emit('ignite', 1.4, ignite, 2)
emit('geyser', 1.55, geyser, 2)
emit('hiss', 1.62, hiss)
emit('sizzle', .9, sizzle, 2)
emit('meteor', 2.4, meteor)
emit('freeze', 2.2, freeze)
emit('shatter', 1.6, shatter, 2)
emit('maw', 2.6, maw)
emit('implode', 1.8, implode)
emit('abyss', 12.5, abyss, loop=True)
emit('lava', 10.5, lava, loop=True)

Path('public/audio').mkdir(exist_ok=True)
subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(rate),'-ac','1','-i','-',
                '-codec:a','libmp3lame','-b:a','112k','public/audio/foley.mp3'],
               input=np.concatenate(bank).astype('<f4').tobytes(),check=True)
Path('src/audioCues.json').write_text(json.dumps(cues,indent=2)+'\n')
print('Rendered', sum(map(len,cues.values())), 'cues in', cursor/rate, 'seconds')
