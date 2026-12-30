"""Tileable surface textures, made from filtered noise.  python blender/textures.py <public/tex>"""
import sys
import numpy as np
from PIL import Image

out = sys.argv[1]
rng = np.random.default_rng(7)


def field(n, lo, hi, slope=1.0, stretch=(1, 1), seed=None):
    """Periodic noise with energy between two frequencies (cycles per tile)."""
    r = np.random.default_rng(seed) if seed is not None else rng
    f = np.fft.fft2(r.normal(size=(n, n)))
    k = np.hypot(np.fft.fftfreq(n, 1 / n)[:, None] * stretch[1], np.fft.fftfreq(n, 1 / n)[None] * stretch[0])
    k[0, 0] = 1e9
    f *= ((k >= lo) & (k <= hi)) * k ** -slope
    x = np.real(np.fft.ifft2(f))
    return (x - x.mean()) / x.std()


def normal(h, s):
    dx, dy = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * s, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * s
    n = np.stack([-dx, dy, np.ones_like(h)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


u8 = lambda x: (np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8)
save = lambda a, n, q=90: Image.fromarray(a).save(f"{out}/{n}.webp", quality=q, method=6)

# asphalt: packed stone chips. R tone, G roughness, B height
N = 1024
pts = rng.uniform(0, 1, (5200, 2))
size = rng.uniform(0.35, 1.0, 5200)
G = 72
cells = [[[] for _ in range(G)] for _ in range(G)]
for i, (x, y) in enumerate(pts):
    cells[int(y * G)][int(x * G)].append(i)
yy, xx = np.mgrid[0:N, 0:N] / N
d1, d2, idx = np.full((N, N), 9.0), np.full((N, N), 9.0), np.zeros((N, N), int)
cy, cx = (yy * G).astype(int), (xx * G).astype(int)
pad = max(len(c) for r in cells for c in r)
grid = np.full((G, G, pad), -1)
for j in range(G):
    for i in range(G):
        grid[j, i, : len(cells[j][i])] = cells[j][i]
for dj in (-1, 0, 1):
    for di in (-1, 0, 1):
        g = grid[(cy + dj) % G, (cx + di) % G]
        for k in range(pad):
            q = g[..., k]
            ok = q >= 0
            ax, ay = np.abs(pts[q, 0] - xx), np.abs(pts[q, 1] - yy)
            d = np.where(ok, np.hypot(np.minimum(ax, 1 - ax), np.minimum(ay, 1 - ay)) / (0.7 + 0.5 * size[q]), 9)
            near = d < d1
            d2 = np.where(near, d1, np.minimum(d2, d))
            idx = np.where(near, q, idx)
            d1 = np.where(near, d, d1)
edge = np.clip((d2 - d1) * G * 1.5, 0, 1)
tone = rng.uniform(0, 1, 5200)[idx]
fine = field(N, 40, 400, 0.4)
h = edge ** 0.6 * (0.55 + 0.45 * tone) + 0.05 * fine
cr = np.abs(field(N, 1, 60, 1.35, seed=21))
crack = np.clip(1 - cr / 0.030, 0, 1) * (field(N, 1, 6, 1, seed=5) > 0.35)
h = h - crack * 1.2
alb = 0.42 + 0.26 * tone * edge + 0.05 * fine + 0.10 * field(N, 1, 8, 1.2) * 0.5 - 0.30 * crack
rough = 0.62 + 0.20 * (1 - edge) - 0.14 * tone * edge
save(np.stack([u8(alb), u8(rough), u8(h * 0.8 + 0.1)], -1), "asphalt", 88)
save(u8(normal(h, 1.6) * 0.5 + 0.5), "asphalt-n", 90)

# large scale: R puddles, G wear, B streaks
p = field(512, 1, 26, 1.75, seed=3)
save(np.stack([u8(p * 0.22 + 0.5), u8(field(512, 2, 90, 1.1, seed=9) * 0.2 + 0.5), u8(field(512, 1, 120, 1.2, (0.18, 1.6), seed=12) * 0.2 + 0.5)], -1), "macro", 90)

# smoked oak: rings seen along the grain, plus pores
W = 1024
yy, xx = np.mgrid[0:W, 0:W] / W
warp = field(W, 1, 7, 1.6, (3.2, 1), seed=31) * 0.060 + field(W, 3, 40, 1.4, (9, 1), seed=32) * 0.010
rings = 0.5 + 0.5 * np.sin(2 * np.pi * (yy * 13 + warp * 13))
grain = field(W, 20, 420, 0.5, (30, 1), seed=33)
pores = np.clip(field(W, 60, 500, 0.2, (22, 1), seed=34) - 1.5, 0, 1)
t = 0.46 + 0.15 * (rings ** 1.8 - 0.42) + 0.085 * grain + 0.10 * field(W, 1, 5, 1.2, (3, 1), seed=35)
t = np.clip(t, 0, 1)[..., None]
dark, mid, light = np.array([0.235, 0.200, 0.170]), np.array([0.345, 0.300, 0.258]), np.array([0.450, 0.400, 0.350])
c = np.where(t < 0.5, dark + (mid - dark) * t * 2, mid + (light - mid) * (t * 2 - 1)) * (1 - 0.45 * pores[..., None])
save(u8(c ** (1 / 1.35)), "oak", 86)

# moon: maria, highlands, a few rayed craters
M = 512
yy, xx = (np.mgrid[0:M, 0:M] + 0.5) / M * 2 - 1
m = 0.80 + 0.05 * field(M, 6, 120, 0.9, seed=44) - 0.27 * np.clip(field(M, 1, 7, 1.0, seed=48) * 0.8 + 0.25, 0, 1)
for _ in range(90):
    a, b, r = rng.uniform(-0.9, 0.9), rng.uniform(-0.9, 0.9), rng.pareto(2.4) * 0.018 + 0.010
    d = np.hypot(xx - a, yy - b) / min(r, 0.10)
    m += 0.10 * np.exp(-((d - 1) / 0.28) ** 2) - 0.07 * (d < 0.8)
r = np.hypot(xx, yy)
limb = np.sqrt(np.clip(1 - r * r, 0, 1)) ** 0.35
save(np.stack([u8(m * limb)] * 3, -1), "moon", 88)
print("textures done")
