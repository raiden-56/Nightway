"""Grades the sky renders and packs them for the web.  python blender/bake_sky.py <exr dir> <public/env> [preview.jpg]
Colour is stored as ((x / (x + 1)) ^ (1/2.2)) in 8 bits with dither; the shader reverses it to get HDR back."""
import json
import math
import os
import sys

import bpy
import numpy as np
from PIL import Image

GRADE = {
    # level: brightness of the horizon; clean: how much pink to take out; sat, tint: whole picture; hot: colour the brightest part leans to
    "sunset": dict(level=0.50, clean=0.62, sat=1.0, tint=(1.03, 0.965, 0.985), hot=(1.0, 0.70, 0.42), hotk=0.66, top=1.55),
    "night": dict(level=0.075, clean=0.0, sat=0.36, tint=(0.80, 0.98, 1.08), hot=(0.9, 0.95, 1.0), hotk=0.0, top=0.8),
    "dawn": dict(level=0.60, clean=0.95, sat=0.95, tint=(0.97, 0.99, 1.04), hot=(1.0, 0.86, 0.72), hotk=0.72, top=1.8),
}
LUM = np.array([0.2126, 0.7152, 0.0722], np.float32)


def load(p):
    im = bpy.data.images.load(p)
    a = np.empty(im.size[0] * im.size[1] * 4, np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(im.size[1], im.size[0], 4)[::-1, :, :3].copy()


def grade(a, g, ref, elev):
    x = a * (g["level"] / ref)
    x[..., 1] += np.maximum((x[..., 0] + x[..., 2]) / 2 - x[..., 1], 0) * g["clean"]
    l = (x @ LUM)[..., None]
    x = l + (x - l) * g["sat"]
    x = np.maximum(x, 0) * np.array(g["tint"], np.float32)
    # roll the glare toward one warm hue instead of clipping to yellow
    l = (x @ LUM)[..., None]
    hot = np.array(g["hot"], np.float32)
    hot = hot / (hot @ LUM)
    k = np.clip((l - 0.35) / 1.6, 0, 1) * g["hotk"]
    x = x * (1 - k) + hot * l * k
    lift = 1 + (g["top"] - 1) * np.clip(elev / 30, 0, 1)
    return x * lift[:, None, None]


def stars(a, elev, seed=4):
    h, w, _ = a.shape
    rng = np.random.default_rng(seed)
    n = 5200
    ys = rng.uniform(0, 1, n) ** 0.85 * h * 0.76
    xs = rng.uniform(0, w, n)
    mag = rng.pareto(2.1, n) * 0.030 + 0.012
    tint = np.stack([1 + rng.normal(0, 0.10, n), np.ones(n), 1 + rng.normal(0.05, 0.14, n)], -1)
    s = w / 8192
    for x, y, m, t in zip(xs, ys, np.minimum(mag, 0.9), tint):
        fade = np.clip((elev[int(y)] - 4) / 16, 0, 1)
        r = 2
        xi, yi = int(x), int(y)
        for j in range(-r, r + 1):
            for i in range(-r, r + 1):
                yy = yi + j
                if 0 <= yy < h:
                    d2 = ((xi + i + 0.5 - x) ** 2 + (yy + 0.5 - y) ** 2) / max(s, 0.5) ** 2
                    a[yy, (xi + i) % w] += m * fade * t * math.exp(-d2 / 0.75)
    return a


def pack(x, rng):
    c = (x / (x + 1.0)) ** (1 / 2.2)
    return np.clip(c * 255 + rng.uniform(-0.5, 0.5, c.shape) + 0.5, 0, 255).astype(np.uint8)


def show(x, ex=1.0):
    x = x * ex
    y = np.clip((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0, 1) ** (1 / 2.2)
    return (y * 255).astype(np.uint8)


def main():
    src, out = sys.argv[1], sys.argv[2]
    rng = np.random.default_rng(1)
    info, prev = {}, []
    for n, g in GRADE.items():
        v = load(os.path.join(src, n + "-view.exr"))
        h, w, _ = v.shape
        lo, hi = -14.0, 52.0
        elev = hi - (np.arange(h) + 0.5) / h * (hi - lo)
        hz = int(np.argmin(abs(elev - 0.5)))
        ref = float((v[int(np.argmin(abs(elev - 9))):hz, w // 2 - w // 8:w // 2 + w // 8] @ LUM).mean())
        v = grade(v, g, ref, elev)
        if n == "night":
            v = stars(v, elev)
        im = Image.fromarray(pack(v, rng))
        im.save(os.path.join(out, f"{n}.webp"), quality=95, method=4)
        im.resize((4096, round(h * 4096 / w)), Image.LANCZOS).save(os.path.join(out, f"{n}-sm.webp"), quality=94, method=6)
        e = load(os.path.join(src, n + "-env.exr"))
        eh, ew, _ = e.shape
        el2 = 90 - (np.arange(eh) + 0.5) / eh * 180
        e = grade(e, g, ref, el2)
        # the yard itself lies below: replace the hillside with asphalt lit by this sky
        ring = e[int(eh * 0.42):int(eh * 0.5)].mean((0, 1))
        k = np.clip((-el2 - 1.5) / 5, 0, 1)[:, None, None]
        e = e * (1 - k) + (ring * 0.16)[None, None] * k
        Image.fromarray(pack(e, rng)).save(os.path.join(out, f"{n}-env.webp"), quality=94, method=6)
        band = v[hz - max(2, h // 60):hz, :].mean((0, 1))
        info[n] = dict(lo=lo, hi=hi, haze=[round(float(c), 4) for c in band], zenith=[round(float(c), 4) for c in v[: h // 10].mean((0, 1))])
        c = show(v, {"sunset": 0.95, "night": 3.2, "dawn": 0.9}[n])[:, w // 2 - w * 3 // 10:w // 2 + w * 3 // 10]
        prev.append(Image.fromarray(c).resize((1500, int(1500 * c.shape[0] / c.shape[1])), Image.LANCZOS))
        print(n, "ref", round(ref, 4), "max", float(v.max()), info[n])
    json.dump(info, open(os.path.join(out, "sky.json"), "w"), indent=1)
    if len(sys.argv) > 3:
        S = Image.new("RGB", (1500, sum(p.height for p in prev)))
        y = 0
        for p in prev:
            S.paste(p, (0, y))
            y += p.height
        S.save(sys.argv[3], quality=92)


if __name__ == "__main__":
    main()
