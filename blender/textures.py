"""Tileable data maps for the water, foam and clouds.
sea.png: RG = ripple slope, B = foam lace. sky.png: R = cloud billows, G = fine noise."""
import os

import bpy
import numpy as np

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
N = 512
rng = np.random.default_rng(4)
f = np.fft.fftfreq(N) * N
fx, fy = np.meshgrid(f, f)
k = np.hypot(fx, fy)


def field(spectrum):
    h = np.fft.ifft2(np.fft.fft2(rng.standard_normal((N, N))) * spectrum).real
    return h / h.std()


def unit(h):
    a, b = np.percentile(h, 1), np.percentile(h, 99)
    return np.clip((h - a) / (b - a), 0, 1)


def fbm(p, lo=1.5):
    return unit(field(np.where(k > lo, np.maximum(k, 1e-6) ** -p, 0)))


def worley(n):
    pts = rng.random((n, 2)) * N
    yy, xx = np.mgrid[:N, :N]
    best = np.full((2, N, N), 1e9)
    for px, py in pts:
        dx, dy = np.abs(xx - px), np.abs(yy - py)
        d = np.hypot(np.minimum(dx, N - dx), np.minimum(dy, N - dy))
        best = np.sort(np.concatenate([best, d[None]]), axis=0)[:2]
    return best[1] - best[0]


def save(name, *ch):
    img = bpy.data.images.new(name, N, N, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    px = np.ones((N, N, 4), np.float32)
    for i, c in enumerate(ch):
        px[..., i] = c
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = os.path.join(OUT, name + ".png")
    img.file_format = "PNG"
    img.save()


crest = np.abs(field(np.where((k > 3) & (k < 90), np.maximum(k, 1) ** -1.7, 0)))      # folded noise gives sharp wind crests
h = -crest + .35 * field(np.where((k > 14) & (k < 160), np.maximum(k, 1) ** -1.5, 0))
gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / 2
gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / 2
s = np.percentile(np.abs(gx), 99.5)
lace = np.maximum(1 - unit(worley(70)) * 2.2, (1 - unit(worley(420)) * 2.0) * .75)
save("sea", np.clip(gx / s * .5 + .5, 0, 1), np.clip(gy / s * .5 + .5, 0, 1), np.clip(lace * .75 + fbm(1.1, 6) * .35, 0, 1))
save("sky", fbm(1.75), fbm(1.0, 4), fbm(1.4, 2))
