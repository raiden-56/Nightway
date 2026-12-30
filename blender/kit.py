"""Cabin kit, wheels and name letters.  python blender/kit.py <out dir> [--fonts dir] [--shots dir] [--blend dir]"""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402
from lib import *  # noqa: E402,F403
from coaches import lin, round_open, smooth_path, wheel_objects  # noqa: E402


def path(pts, n):
    """Resample a smoothed (x, z) path to n+1 even points with normals on its left side."""
    P = [Vector((p[0], p[1])) for p in round_open(pts, 8)]
    L = [0]
    for a, b in zip(P, P[1:]):
        L.append(L[-1] + (b - a).length)
    out = []
    for k in range(n + 1):
        d = L[-1] * k / n
        i = max(0, min(len(P) - 2, next((j for j in range(len(L) - 1) if L[j + 1] >= d - 1e-9), len(P) - 2)))
        t = (d - L[i]) / max(L[i + 1] - L[i], 1e-9)
        out.append(P[i].lerp(P[i + 1], t))
    N = []
    for k in range(n + 1):
        a, b = out[max(k - 1, 0)], out[min(k + 1, n)]
        t = (b - a).normalized()
        N.append(Vector((-t.y, t.x)))
    return out, N, L[-1]


def pad(S, group, mat, spine, width, thick, nu=18, nw=28, ch=0, ch_d=0.006, bolster=0.0, ex=9, ez=9, back=1.0, cy=0.0, cols=0, noise=None, M=None, uv=False):
    """An upholstered slab bent along a side-view spine. Channels, side bolsters and soft edges built in."""
    P, Nn, L = path(spine, nw)
    wf = width if callable(width) else (lambda w: width)
    tf = thick if callable(thick) else (lambda w: thick)
    us = [math.copysign(1 - (1 - abs(u)) ** 1.6, u) for u in lin(-1, 1, nu + 1)]

    def surf(i, k, sgn):
        u = us[k]
        w = i / nw
        ww = 2 * w - 1
        eu = max(0.0, 1 - abs(u) ** ex) ** (1 / 2.6)
        ew = max(0.0, 1 - abs(ww) ** ez) ** (1 / 2.6)
        t = tf(w) / 2 * eu * ew
        if sgn > 0:
            if ch:
                t += ch_d * (abs(math.sin(math.pi * w * ch)) ** 0.45 - 1) * eu * ew
            if cols:
                t += ch_d * (abs(math.sin(math.pi * k / nu * cols)) ** 0.45 - 1) * eu * ew
            t += bolster * smooth(0.55, 0.95, abs(u)) * eu * ew
            if noise:
                t += noise(u, ww) * eu * ew
        else:
            t *= back
        d = Nn[i] * (t * sgn)
        # pull the outline in where the slab thins, for rounded corners
        cr = 1 - 0.10 * (abs(ww) ** 14)
        q = Vector((P[i].x + d.x, cy + u * wf(w) / 2 * cr, P[i].y + d.y))
        return M @ q if M else q

    V, F = [], []
    m = nu + 1
    for sgn in (1, -1):
        o = len(V)
        for i in range(nw + 1):
            V += [surf(i, k, sgn) for k in range(m)]
        for i in range(nw):
            for k in range(nu):
                f = (o + i * m + k, o + (i + 1) * m + k, o + (i + 1) * m + k + 1, o + i * m + k + 1)
                F.append(f if sgn > 0 else tuple(reversed(f)))
    # area weighted normals, welded by position so the seam between faces stays soft
    key = lambda v: (round(v.x, 5), round(v.y, 5), round(v.z, 5))
    acc = {}
    G = []
    for f in F:
        g = (V[f[2]] - V[f[0]]).cross(V[f[3]] - V[f[1]])
        if g.length < 1e-11:
            continue
        G.append(f)
        for i in f:
            acc[key(V[i])] = acc.get(key(V[i]), Vector()) + g
    c = sum(V, Vector()) / len(V)
    f = G[len(G) // 4]
    g = (V[f[2]] - V[f[0]]).cross(V[f[3]] - V[f[1]])
    front = Vector((Nn[nw // 4].x, 0, Nn[nw // 4].y))
    if M:
        front = M.to_3x3() @ front
    if g.dot(front) < 0:
        G = [tuple(reversed(f)) for f in G]
        acc = {k: -v for k, v in acc.items()}
    N = [acc.get(key(v), Vector((0, 0, 1))).normalized() for v in V]
    S.add(group, mat, V, G, N)


def recliner(S, g="recliner"):
    back = [(0.155, 0.40), (0.205, 0.62), (0.285, 0.88), (0.375, 1.10), (0.400, 1.19)]
    pad(S, g, "fabric", [(0.215, 0.425), (0.0, 0.405), (-0.24, 0.435), (-0.325, 0.40)][::-1], 0.47, 0.135, ch=4, ch_d=0.012, bolster=0.020, nu=14, nw=24)
    pad(S, g, "fabric", back, lambda w: 0.475 - 0.07 * smooth(0.45, 1.0, w), lambda w: 0.10 + 0.045 * smooth(0.8, 0.1, w), ch=7, ch_d=0.012, bolster=0.030, nu=16, nw=42, back=0.7)
    pad(S, g, "fabric", [(-0.335, 0.375), (-0.40, 0.29), (-0.475, 0.165)][::-1], 0.42, 0.060, ch=3, ch_d=0.008, nu=10, nw=15)
    # wings and a head pillow in the accent cloth
    pad(S, g, "accent", [(0.262, 0.955), (0.315, 1.055), (0.345, 1.130)][::-1], 0.285, 0.075, nu=10, nw=10, ex=5, ez=5)
    # hard back shell with a screen for the passenger behind
    shell = [(x + 0.062, z - 0.004) for x, z in back]
    pad(S, g, "black", shell[::-1], lambda w: 0.485 - 0.07 * smooth(0.55, 0.0, w), 0.030, nu=10, nw=12)
    T = Matrix.Translation((0.402, 0, 0.93)) @ Matrix.Rotation(math.radians(20.5), 4, "Y")
    rbox(S, g, "black", (0.022, 0.270, 0.170), (0, 0, 0), 0.008, 2, M=T)
    rbox(S, g, "screen", (0.004, 0.245, 0.142), (0.0112, 0, 0), 0.0, 1, M=T)
    rbox(S, g, "trim", (0.016, 0.20, 0.010), (0.345, 0, 0.700), 0.004, 2)
    for sg in (-1, 1):
        y = sg * 0.248
        rbox(S, g, "leather", (0.40, 0.048, 0.040), (-0.02, y, 0.635), 0.018, 4, rot=(0, math.radians(-2), 0))
        rbox(S, g, "black", (0.34, 0.030, 0.26), (0.02, y, 0.49), 0.013, 3, taper=(0.86, 1))
        rbox(S, g, "trim", (0.30, 0.033, 0.006), (0.01, y, 0.600), 0.002, 1)
    rbox(S, g, "black", (0.40, 0.36, 0.05), (0.0, 0, 0.32), 0.015, 2)
    for x in (-0.12, 0.15):
        for y in (-0.15, 0.15):
            rbox(S, g, "alloy", (0.045, 0.030, 0.30), (x, y, 0.155), 0.008, 2)
        rbox(S, g, "alloy", (0.06, 0.36, 0.018), (x, 0, 0.012), 0.005, 1)
    # status light: a slim bar over each shoulder, seen from the aisle
    tube(S, "reclinerStatus", "status", [(0.432, y, 1.186 - 0.02 * abs(y / 0.19) ** 4) for y in lin(-0.17, 0.17, 12)], 0.0075, 8)


def tile(S, g, w, d, z, r=0.07):
    P = rrect(-w / 2, w / 2, -d / 2, d / 2, r, 8)
    P2, F = triangulate(ccw(P), [], 0.2, 0.2)
    S.add(g, "tile", [Vector((x, y, z)) for x, y in P2], F, [Vector((0, 0, 1))] * len(P2))


def bedding(S):
    q = lambda u, w: 0.006 * math.cos(u * 9) * math.cos(w * 23)
    pad(S, "mattress", "linen", [(0.93, 0.075), (0.0, 0.075), (-0.93, 0.075)][::-1], 1.0, 0.13, cols=5, ch=11, ch_d=0.008, nu=30, nw=66, ex=22, ez=60)

    def crease(u, w):
        r = math.hypot(u, w)
        return 0.014 * math.sin(5 * u + 3 * w * w) * (r ** 2) * 0.6 - 0.018 * math.exp(-((u * 0.9) ** 2 + (w + 0.1) ** 2) * 5)
    pad(S, "pillow", "linen", [(0.17, 0), (0, 0), (-0.17, 0)][::-1], 0.52, 0.135, nu=22, nw=18, ex=2.6, ez=2.8, noise=crease)
    # a blanket folded in five, edges showing
    for i in range(5):
        k = 0.004 * math.sin(i * 2.1)
        prof = [(0.155 + k, 0.030 + i * 0.026), (0.0, 0.032 + i * 0.0265), (-0.155 + k, 0.030 + i * 0.026)]
        pad(S, "blanket", "fabric" if i < 4 else "fabric", prof[::-1], 0.50 - 0.006 * i, 0.032, nu=14, nw=12, ex=12, ez=7, noise=(lambda u, w: 0.004 * math.sin(4 * u + 2 * w)) if i == 4 else None)
    pad(S, "blanket", "accent", [(0.045, 0.1525), (0.0, 0.1535), (-0.045, 0.1525)][::-1], 0.505, 0.012, nu=14, nw=5, ex=16, ez=6)


def curtain(S, g="curtain", span=0.50, height=1.0, folds=7):
    """Gathered cloth hanging from the origin, soft at the hem, pinched at the hooks."""
    nx, nz = folds * 10, 18
    V, F = [], []
    for j in range(nz + 1):
        t = j / nz
        for i in range(nx + 1):
            s = i / nx
            a = 2 * math.pi * folds * s
            amp = 0.024 + 0.020 * smooth(0.0, 0.7, t)
            x = (s - 0.5) * span * (1 - 0.05 * math.sin(math.pi * t)) + 0.010 * math.sin(2 * a + 0.7) * t
            y = amp * math.sin(a) + 0.010 * math.sin(a * 0.5 + 1.3) * t
            V.append(Vector((x, y, -t * height)))
    m = nx + 1
    N = [Vector() for _ in V]
    for j in range(nz):
        for i in range(nx):
            f = (j * m + i, (j + 1) * m + i, (j + 1) * m + i + 1, j * m + i + 1)
            g_ = (V[f[2]] - V[f[0]]).cross(V[f[3]] - V[f[1]])
            F.append(f)
            for k in f:
                N[k] += g_
    S.add(g, "fabric", V, F, [n.normalized() for n in N])
    for i in range(folds + 1):
        x = (i / folds - 0.5) * span
        ring = [(x, 0.017 * math.cos(t), 0.012 + 0.017 * math.sin(t)) for t in lin(0, 2 * math.pi, 13)]
        tube(S, g, "trim", ring, 0.0028, 5, cap=False)


def suite_door(S, w=0.92, h=1.96):
    g = "suiteDoor"
    rbox(S, g, "wood", (w, 0.030, h), (0, 0, h / 2), 0.007, 2)
    for z in (0.62, 1.30):
        rbox(S, g, "trim", (w - 0.10, 0.034, 0.008), (0, 0, z), 0.002, 1)
    for s in (-1, 1):
        rbox(S, g, "trim", (0.022, 0.012, 0.30), (-w / 2 + 0.07, s * 0.022, 0.98), 0.005, 2)


def letters(S, font):
    info = {}
    for ch in "DUSKMINGHTAW":
        text_mesh(S, "letter_" + ch, "letter", ch, font, 1.0, Matrix.Rotation(math.pi / 2, 4, "X"), extrude=0.085, bevel=0.012)
        xs = [v[0] for v in S.parts[("letter_" + ch, "letter")]["V"]]
        zs = [v[2] for v in S.parts[("letter_" + ch, "letter")]["V"]]
        info[ch] = (min(xs), max(xs), min(zs), max(zs))
    base = info["H"][2]
    cap = info["H"][3] - base
    for ch in info:      # stand on the ground, cap height 1
        a, b, c, d = info[ch]
        p = S.parts[("letter_" + ch, "letter")]
        p["V"] = [((v[0] - (a + b) / 2) / cap, v[1] / cap, (v[2] - base) / cap) for v in p["V"]]
        info[ch] = (b - a) / cap
    return info


def main():
    out = sys.argv[1]
    arg = lambda k: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else None
    mats = reset()
    mats["letter"] = mats["paint"].copy()
    mats["letter"].name = "letter"
    S = Store()
    recliner(S)
    tile(S, "reclinerTile", 0.60, 0.46, 1.32)
    bedding(S)
    tile(S, "berthTile", 1.0, 1.0, 0.0, 0.06)
    tube(S, "berthStatus", "status", [(-0.30, 0, 0), (0.30, 0, 0)], 0.008, 8)
    curtain(S)
    suite_door(S)
    font = bpy.data.fonts.load(os.path.join(os.path.abspath(arg("--fonts") or os.path.join(HERE, "fonts")), "figtree-display.ttf"))
    info = letters(S, font)
    obs = S.build(mats)
    obs["wheelFront"], obs["wheelRear"] = wheel_objects(mats, False), wheel_objects(mats, True)
    roots = []
    for g, lst in obs.items():
        e = bpy.data.objects.new(g, None)
        bpy.context.scene.collection.objects.link(e)
        if g.startswith("letter_"):
            e["w"] = info[g[-1]]
        for o in lst:
            o.parent = e
            if g == "wheelFront" or g == "wheelRear":
                o.name = f"{g}.{o.data.materials[0].name}"
        roots.append(e)
        print(g, "triangles", sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in lst))
    export(os.path.join(out, "kit.glb"), roots)
    if arg("--shots") or arg("--blend"):
        pos = {"recliner": (0, 0, 0), "reclinerStatus": (0, 0, 0), "mattress": (-2.4, 0.3, 0.0), "pillow": (-1.72, 0.3, 0.21), "blanket": (-3.05, 0.3, 0.14),
               "curtain": (-2.4, 1.2, 1.3), "suiteDoor": (1.5, 1.2, 0), "wheelFront": (1.7, -0.5, 0.51), "wheelRear": (2.9, -0.5, 0.51)}
        for e in roots:
            if e.name in pos:
                e.location = pos[e.name]
            elif e.name.startswith("letter_"):
                e.location = (-4.4 + 0.86 * "DUSKMINGHTAW".index(e.name[-1]), 2.4, 0)
            else:
                e.location = (0, 0, -5)
    if arg("--blend"):
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.abspath(arg("--blend")), "kit.blend"), compress=True)
    if arg("--shots"):
        sc = bpy.context.scene
        studio(sc, samples=24, res=(1200, 680))
        b = next(n for n in mats["letter"].node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        b.inputs["Base Color"].default_value = (0.02, 0.12, 0.085, 1)
        shoot(sc, os.path.join(arg("--shots"), "kit-all.png"), (0.4, -6.5, 2.0), (-0.2, 0.4, 0.75), 38)
        shoot(sc, os.path.join(arg("--shots"), "kit-seat.png"), (-1.55, -1.45, 1.45), (0.02, 0, 0.62), 52)


if __name__ == "__main__":
    main()
