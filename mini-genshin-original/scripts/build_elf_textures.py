"""Paints Elowen's textures (public/assets/elf/*.webp) from the CC0 Vita avatar.

Needs numpy and pillow. Run from the project folder: python scripts/build_elf_textures.py
Every texel's position on the body is worked out first, so clothes are painted by where they sit.
"""
import io
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public/assets/elf'
raw = (ROOT / 'public/assets/vita-hero.vrm').read_bytes()
size = struct.unpack('<I', raw[12:16])[0]
doc, blob = json.loads(raw[20:20 + size]), raw[28 + size:]


def accessor(i):
    a = doc['accessors'][i]
    kind = {5126: '<f4', 5123: '<u2', 5125: '<u4'}[a['componentType']]
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
    start = doc['bufferViews'][a['bufferView']].get('byteOffset', 0) + a.get('byteOffset', 0)
    return np.frombuffer(blob, kind, a['count'] * n, start).reshape(-1, n)


def image(i, mode='RGB'):
    view = doc['bufferViews'][doc['images'][i]['bufferView']]
    start = view.get('byteOffset', 0)
    return Image.open(io.BytesIO(blob[start:start + view['byteLength']])).convert(mode)


def bake_positions(mesh, primitives, res):
    """Where each texel lies on the avatar: left is +x, up +y, front +z."""
    out = np.full((res, res, 3), np.nan, np.float32)
    for p in primitives:
        prim = doc['meshes'][mesh]['primitives'][p]
        pos = accessor(prim['attributes']['POSITION']) * [-1, 1, -1]
        uv = accessor(prim['attributes']['TEXCOORD_0']) * res
        for tri in accessor(prim['indices']).reshape(-1, 3):
            a, b, c = uv[tri]
            lo = np.maximum(np.floor(np.min([a, b, c], 0)) - 1, 0).astype(int)
            hi = np.minimum(np.ceil(np.max([a, b, c], 0)) + 2, res).astype(int)
            area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
            if abs(area) < 1e-9 or (hi <= lo).any():
                continue
            x, y = np.meshgrid(np.arange(lo[0], hi[0]) + 0.5, np.arange(lo[1], hi[1]) + 0.5)
            w1 = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / area
            w2 = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / area
            # A little overlap keeps texture filtering from pulling in colour across seams.
            inside = (w1 > -0.02) & (w2 > -0.02) & (w1 + w2 < 1.02)
            value = (1 - w1 - w2)[..., None] * pos[tri[0]] + w1[..., None] * pos[tri[1]] + w2[..., None] * pos[tri[2]]
            block = out[lo[1]:hi[1], lo[0]:hi[0]]
            block[inside] = value[inside]
    return out


def grow(mask, px):
    return np.asarray(Image.fromarray(mask.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(px * 2 + 1))) > 0


def fill(img, hole):
    """Smoothly continue the surrounding colour across `hole`."""
    h = img.shape[0]
    if h <= 4 or not hole.any():
        return np.where(hole[..., None], img[~hole].mean(0) if (~hole).any() else 200, img)
    w = (~hole).astype(np.float32)
    fold = lambda a: a.reshape(h // 2, 2, h // 2, 2, *a.shape[2:]).sum((1, 3))
    weight = fold(w)
    small = fold(img * w[..., None]) / np.maximum(weight, 1e-6)[..., None]
    small = fill(small, weight == 0)
    big = np.stack([np.asarray(Image.fromarray(small[..., k].astype(np.float32)).resize((h, h), Image.BILINEAR)) for k in range(3)], -1)
    return np.where(hole[..., None], big, img)


def painted(img):
    """Texels that are not skin-coloured."""
    r, g, b = img[..., 0], img[..., 1], img[..., 2]
    return ~((r > g + 8) & (g >= b - 2) & (r > 170))


def ramp(value, lo, hi):
    return np.clip((value - lo) / (hi - lo), 0, 1)


def cover(img, color, amount):
    return img * (1 - amount[..., None]) + np.asarray(color, np.float32) * amount[..., None]


def fair(img):
    return np.clip(img * [0.995, 0.985, 0.97] + [2, 2, 2], 0, 255)


def save(img, name, source):
    """Keeps the transparency of the original image number `source`."""
    OUT.mkdir(parents=True, exist_ok=True)
    out = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))
    out.putalpha(image(source, 'RGBA').getchannel('A'))
    out.save(OUT / f'{name}.webp', quality=90, method=6)


GOLD, IVORY, SHADE, SAGE = (214, 170, 92), (250, 244, 228), (206, 186, 146), (124, 156, 104)

# Body: bare skin, then a strapless gown.
body = np.asarray(image(15), np.float32)
body = fair(fill(body, grow(painted(body), 7)))
p = bake_positions(1, [0, 1, 2], 2048)
x, y, z = np.nan_to_num(p, nan=-9).transpose(2, 0, 1)
torso = (np.abs(x) < 0.16) & (y > 0.8) & (y < 1.4)
angle = np.arctan2(x, z)
front = z > 0.005
# Sweetheart neckline, lower at the back.
low = 1.292 - 0.026 * np.exp(-(x / 0.02) ** 2) + 0.012 * np.exp(-((np.abs(x) - 0.055) / 0.03) ** 2)
side = ramp(z, -0.07, 0.04)
neck = 1.235 + (low - 1.235) * side * side * (3 - 2 * side)
edge = 0.0012
gown = torso * ramp(neck - y, -edge, edge)
body = cover(body, IVORY, gown)
# Soft folds and a sage panel down the front.
folds = 0.5 + 0.5 * np.sin(angle * 26 + np.sin(y * 24) * 0.8)
body = cover(body, SHADE, gown * folds ** 3 * 0.42 * ramp(1.2 - y, 0, 0.12))
panel = gown * front * ramp(0.018 + (y - 1.02) * 0.2 - np.abs(x), -edge, edge)
body = cover(body, SAGE, panel * 0.8)
for line, half in ((np.abs(np.abs(x) - 0.018 - (y - 1.02) * 0.2) + (~front) * 9, 0.0014), (np.abs(neck - 0.006 - y), 0.0032)):
    body = cover(body, GOLD, gown * ramp(half - line, -edge * 0.6, edge * 0.6))
# A leafy vine under the neckline.
wave = neck - 0.024 + 0.005 * np.sin(angle * 16)
body = cover(body, GOLD, gown * ramp(0.001 - np.abs(y - wave), -edge * 0.6, edge * 0.6))
phase = (angle * 16 / np.pi) % 1 - 0.5
leaf = ((phase / 0.36) ** 2 + ((y - wave - 0.006 * np.sign(np.sin(angle * 16 + 1.2))) / 0.0042) ** 2) < 1
body = cover(body, GOLD, gown * leaf * 1.0)
# Faint golden vine markings on the arms.
arm = np.abs(x) > 0.2
turn = np.arctan2(z - 0.003, y - 1.34)
for k in (0, np.pi):
    off = np.abs(np.angle(np.exp(1j * (turn - np.abs(x) * 34 - k)))) * 0.03
    body = cover(body, (232, 190, 130), arm * (np.abs(x) < 0.3) * ramp(0.0016 - off, -edge, edge) * 0.8)
body[np.isnan(p[..., 0])] = fill(body, np.isnan(p[..., 0]))[np.isnan(p[..., 0])]
save(body, 'body', 15)

# Face: remove the circuitry, add a blush. The old ears' corners become swatches for the long ones.
face = np.asarray(image(11), np.float32)
marks = painted(face)
face = fair(fill(face, grow(marks, 9)))
q = bake_positions(0, [7], 1024)
fx, fy, fz = np.nan_to_num(q, nan=-9).transpose(2, 0, 1)
cheek = np.exp(-((np.abs(fx) - 0.052) / 0.017) ** 2 - ((fy - 1.497) / 0.009) ** 2) * (fz > 0)
face = cover(face, (246, 158, 140), cheek * 0.34)
lips = np.exp(-(fx / 0.011) ** 2 - ((fy - 1.4655) / 0.0035) ** 2) * (fz > 0)
face = cover(face, (226, 116, 110), lips * 0.4)
used = ~np.isnan(q[..., 0])
assert not used[:64, :64].any(), 'ear swatch overlaps the face'
skin = np.median(face[used], 0)
t = np.linspace(0, 1, 64)[None, :, None]
face[:64, :64] = skin * (1 - t) + np.array([240, 160, 142]) * t
save(face, 'face', 11)

# Eyes: honey gold with round pupils.
res = 2
iris = np.asarray(image(9).resize((1024 * res, 512 * res), Image.LANCZOS), np.float32)
yy, xx = np.mgrid[0:512 * res, 0:1024 * res] / res
for cx in (258, 766):
    u, v = (xx - cx) / 114, (yy - 260) / 129
    r = np.hypot(u, v)
    disc = ramp(1.04 - r, 0, 0.03)
    col = cover(np.zeros_like(iris) + (176, 112, 38), (250, 206, 96), ramp(v, -0.5, 0.85))
    col = cover(col, (255, 240, 176), np.exp(-(u / 0.5) ** 2 - ((v - 0.62) / 0.2) ** 2) * 0.9)
    col = cover(col, (120, 66, 26), ramp(-v, 0.1, 0.9) * 0.55)
    streak = 0.5 + 0.5 * np.sin(np.arctan2(v, u) * 30)
    col = cover(col, (255, 226, 140), streak * ramp(r, 0.4, 0.6) * ramp(0.9 - r, 0, 0.2) * 0.25)
    col = cover(col, (92, 48, 22), ramp(r, 0.87, 0.95))
    col = cover(col, (72, 36, 20), ramp(0.4 - np.hypot(u, v * 0.88), 0, 0.05))
    iris = iris * (1 - disc[..., None]) + col * disc[..., None]
save(np.asarray(Image.fromarray(np.clip(iris, 0, 255).astype(np.uint8)).resize((1024, 512), Image.LANCZOS)), 'iris', 9)

# Boots: the same leather, ivory with gold lines.
shoe = np.asarray(image(18), np.float32)
light = shoe.max(-1) / 255
base = cover(np.zeros_like(shoe) + (206, 188, 152), (246, 236, 212), ramp(light, 0.2, 0.5))
save(cover(base, GOLD, ramp(shoe[..., 1] / 255, 0.35, 0.7)), 'boots', 18)
for f in OUT.iterdir():
    print(f.name, f.stat().st_size // 1024, 'KB')
