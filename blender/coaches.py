"""Models the three Nightway coaches.  python blender/coaches.py <coach id|all> <out dir> [--fonts dir] [--shots dir] [--quick]"""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402
from lib import *  # noqa: E402,F403

FLEET = json.load(open(os.path.join(HERE, "..", "shared", "fleet.json"), encoding="utf8"))

STYLE = {
    # Dusk: low, raked and glassy. One unbroken window band.
    "dusk": dict(
        front=1.70, rear=0.55, nf=2.75, nr=4.2, zs=3.20, shoulder=0.34, brow=2.0, m=2.3,
        nose=[(0.28, 0.12), (0.5, 0.03), (0.78, 0.0), (1.1, 0.035), (1.6, 0.15), (2.4, 0.42), (3.2, 0.78)],
        tail=[(0.28, 0.14), (0.6, 0.02), (1.1, 0.0), (1.9, 0.05), (2.6, 0.13), (3.2, 0.26)],
        side=[(0.28, 1.195), (0.5, 1.25), (0.95, 1.275), (1.8, 1.272), (2.6, 1.245), (3.2, 1.20)],
        bands=[(1.80, 3.02)], frit="band", lean=-0.10, n_win=5, zfb=1.10, ftop=3.22, mid=1.22, lamp="blade"),
    # Midnight: tall, two window bands, three axles.
    "midnight": dict(
        front=1.45, rear=0.50, nf=3.1, nr=4.6, zs=3.52, shoulder=0.30, brow=1.7, m=2.4,
        nose=[(0.28, 0.12), (0.5, 0.03), (0.8, 0.0), (1.2, 0.03), (1.9, 0.12), (2.8, 0.33), (3.52, 0.58)],
        tail=[(0.28, 0.14), (0.6, 0.02), (1.1, 0.0), (2.2, 0.03), (3.0, 0.09), (3.52, 0.17)],
        side=[(0.28, 1.21), (0.5, 1.265), (1.0, 1.29), (2.0, 1.288), (2.9, 1.268), (3.52, 1.235)],
        bands=[(1.42, 2.16), (2.56, 3.40)], frit="double", lean=0.0, n_win=6, zfb=1.02, ftop=3.48, mid=1.20, lamp="stack"),
    # Dawn: rounder, painted flanks, framed picture windows, one for each suite.
    "dawn": dict(
        front=1.60, rear=0.80, nf=2.45, nr=3.0, zs=3.18, shoulder=0.44, brow=1.75, m=2.15,
        nose=[(0.28, 0.16), (0.5, 0.05), (0.85, 0.0), (1.25, 0.04), (1.8, 0.17), (2.5, 0.40), (3.18, 0.70)],
        tail=[(0.28, 0.20), (0.6, 0.05), (1.1, 0.0), (1.9, 0.07), (2.6, 0.20), (3.18, 0.38)],
        side=[(0.28, 1.20), (0.5, 1.262), (1.0, 1.29), (1.9, 1.288), (2.6, 1.262), (3.18, 1.215)],
        bands=[(1.86, 2.86)], frit="mask", lean=0.0, n_win=5, zfb=1.12, ftop=3.16, mid=1.24, lamp="round"),
}


def lin(a, b, n):
    return [a + (b - a) * i / (n - 1) for i in range(n)]


class Coach:
    def __init__(self, cid, mats, fonts, quick=False):
        self.id = cid
        self.c = next(c for c in FLEET["coaches"] if c["id"] == cid)
        self.d = self.c["dims"]
        self.s = STYLE[cid]
        s, d = self.s, self.d
        self.B = Body(d["L"], d["W"], d["H"], s["zs"], s["front"], s["rear"], s["nose"], s["tail"], s["side"],
                      s["nf"], s["nr"], s["shoulder"], s["brow"], s["m"])
        self.S = Store()
        self.mats, self.fonts = mats, fonts
        B = self.B
        self.pc, self.pt = B.pf, B.pr
        self.top = B.zs + B.Lsh
        self.pd0, self.pd1 = B.p_at(d["door"][0]), B.p_at(d["door"][1])
        self.x0 = -d["L"] / 2
        self.ax = [self.x0 + a for a in d["axles"]]
        self.R = d["wheelR"] + 0.095
        self.zw = d["wheelR"]
        self.z0 = 0.30
        self.dtop = min(self.vtop(self.pd1) - 0.05, d["floor"] + 1.98)
        self.meta = {}

    # ---- feature lines

    def belt(self, p):
        s = self.s
        a, b = self.pd1 + 0.02, self.pd1 + 1.35
        return s["zfb"] + (s["bands"][0][0] - s["zfb"]) * smooth(a, b, p)

    def vtop(self, p):
        s = self.s
        a, b = self.pc + 0.9, self.pd1 + 1.0
        return s["ftop"] + (s["bands"][-1][1] + 0.05 - s["ftop"]) * smooth(a, b, p)

    def line(self, fn, a, b, n=24):
        return [(p, fn(p)) for p in lin(a, b, n)]

    def sill(self, a, b):
        """The lower edge from a to b, stepping round any wheel arch."""
        out = [(a, self.z0)]
        for x in self.ax:
            if a < x < b:
                t0 = math.asin((self.z0 - self.zw) / self.R)
                out += [(x - self.R * math.cos(t), self.zw + self.R * math.sin(t)) for t in lin(t0, math.pi - t0, 30)]
        return out + [(b, self.z0)]

    # ---- exterior

    def front(self):
        B, S, s, c = self.B, self.S, self.s, self.pc
        h = self.pd0 - c
        zfb, ftop = s["zfb"], s["ftop"]
        # windscreen and its black mask
        ws = 0.13
        dip = lambda u: 0.05 * (1 - u * u)
        low = [(c + h * u * 0.86, zfb + 0.10 - dip(u) + 0.10 * abs(u) ** 5) for u in lin(-1, 1, 25)]
        high = [(c + h * u * 0.86, ftop - 0.09 - 0.05 * abs(u) ** 3) for u in lin(1, -1, 25)]
        hole = round_poly(low + high, [0.0] * 24 + [ws] + [ws] + [0.0] * 23 + [ws] if False else 0.0)
        hole = low + high
        outline = [(c - h, zfb), (c + h, zfb), (c + h, ftop), (c - h, ftop)]
        outline = self.line(lambda p: zfb - 0.02, c - h, c + h, 20) + [(c + h, ftop)] + [(c - h, ftop)]
        B.panel(S, "body", "gloss", outline, [hole], res=(0.09, 0.14), edge=0.06, thick=0.05, gap=0.003)
        B.panel(S, "glass", "glass", offset(ccw(hole), 0.012), out=0.001, res=(0.10, 0.10), edge=0.06, thick=0, bevel=0)
        self.lamps(c, h, zfb)
        # wipers
        for sgn in (-1, 1):
            a = [B.at(c + sgn * 0.10 + 0.08 * sgn, zfb + 0.03, 0.03), B.at(c + sgn * 0.45, zfb + 0.30, 0.035), B.at(c + sgn * 0.78, zfb + 0.55, 0.03)]
            tube(S, "body", "black", a, 0.009, 6)
            blade = [B.at(c + sgn * (0.30 + 0.62 * t), zfb + 0.32 + 0.40 * t, 0.014) for t in lin(0, 1, 9)]
            tube(S, "body", "black", blade, 0.010, 6)
        # brass brow line over the screen
        tube(S, "body", "trim", [B.at(p, ftop + 0.012, 0.004) for p in lin(c - h, c + h, 60)], 0.009, 6)
        # mirrors hang forward from the top corners
        for sgn in (-1, 1):
            p = c + sgn * (h * 0.90)
            root = B.at(p, ftop + 0.05, -0.01)
            y = root.y / abs(root.y)
            k1, k2 = root + Vector((-0.28, y * 0.10, 0.02)), root + Vector((-0.42, y * 0.16, -0.16))
            pts = [root * (1 - t) ** 2 + k1 * 2 * t * (1 - t) + k2 * t * t for t in lin(0, 1, 14)]
            tube(S, "body", "gloss", pts, lambda t: 0.045 - 0.018 * t, 12)
            m = k2 + Vector((0.0, 0, -0.24))
            rbox(S, "body", "gloss", (0.13, 0.23, 0.46), m, 0.055, 5, taper=(0.9, 0.9))
            rbox(S, "body", "chrome", (0.004, 0.18, 0.40), m + Vector((0.066, 0, 0)), 0.002, 1)
            rbox(S, "body", "amber", (0.02, 0.012, 0.18), m + Vector((-0.02, y * 0.112, -0.02)), 0.005, 2)
        P = B.at(c, ftop - 0.26)
        self.meta["boardFront"] = dict(pos=[P.x + 0.10, 0, P.z], size=[1.70, 0.24], tilt=math.degrees(math.atan2(0.3, 0.9)))
        rbox(S, "interior", "black", (0.10, 1.86, 0.30), (P.x + 0.19, 0, P.z + 0.01), 0.02, 2)

    def lamps(self, c, h, zfb):
        B, S, s = self.B, self.S, self.s
        kind = s["lamp"]
        # grille opening and lamp openings, cut in the painted nose
        g0, g1 = 0.40, 0.62
        grille = round_poly([(c - 0.70, g0), (c + 0.70, g0), (c + 0.84, g1), (c - 0.84, g1)], 0.05)
        holes, lamps = [grille], []
        for sgn in (-1, 1):
            q = lambda a, z: (c + sgn * a, z)
            if kind == "blade":
                poly = [q(0.62, 0.80), q(1.02, 0.80), q(1.52, 0.93), q(1.60, 1.01), q(1.02, 0.955), q(0.60, 0.885)]
            elif kind == "stack":
                poly = [q(0.72, 0.74), q(1.24, 0.74), q(1.36, 0.94), q(0.66, 0.94)]
            else:
                poly = rrect(-0.27, 0.27, -0.12, 0.12, 0.119, 10)
                poly = [q(1.06 + x, 0.86 + y) for x, y in poly]
            lamps.append((sgn, round_poly(ccw(poly), 0.035) if kind != "round" else ccw(poly)))
            fog = ccw([q(1.02 + x, 0.47 + y) for x, y in rrect(-0.16, 0.16, -0.05, 0.05, 0.03)])
            holes.append(fog)
            B.panel(S, "body", "black", offset(fog, 0.01), out=-0.05, thick=0, bevel=0, res=(0.08, 0.05), edge=0.04)
            B.panel(S, "body", "head", ccw([q(1.02 + x, 0.47 + y) for x, y in rrect(-0.12, 0.12, -0.014, 0.014, 0.013)]), out=-0.035, thick=0.01, bevel=0.002, res=(0.06, 0.03), edge=0.04)
        holes += [l[1] for l in lamps]
        base = [(c - h, self.z0), (c + h, self.z0)] + [(p, zfb - 0.025) for p in lin(c + h, c - h, 22)]
        B.panel(S, "body", "paint", base, holes, res=(0.08, 0.08), edge=0.05, thick=0.05, gap=0.004, bevel=0.006)
        # grille slats over a dark throat
        B.panel(S, "body", "black", offset(ccw(grille), 0.012), out=-0.055, thick=0, bevel=0, res=(0.12, 0.06), edge=0.05)
        for i in range(5):
            z = g0 + 0.028 + i * (g1 - g0 - 0.03) / 4.4
            w = 0.70 + 0.14 * (z - g0) / (g1 - g0) - 0.02
            tube(S, "body", "gloss", [B.at(c + w * u, z, -0.018) for u in lin(-1, 1, 30)], 0.009, 6, flat=0.6)
        # a splitter lip that visually lowers the nose
        tube(S, "body", "black", [B.at(c + h * u, self.z0 + 0.015, 0.006) for u in lin(-1, 1, 44)], 0.016, 8)
        for sgn, poly in lamps:
            xs = [p[0] for p in poly]
            m = sum(xs) / len(xs)
            B.panel(S, "body", "black", offset(poly, 0.012), out=-0.060, thick=0, bevel=0, res=(0.06, 0.05), edge=0.04)
            ts = {"blade": [(0.80, 0.868), (1.00, 0.880), (1.20, 0.908)], "stack": [(0.84, 0.84), (1.02, 0.84), (1.18, 0.84)], "round": [(0.93, 0.86), (1.17, 0.86)]}[kind]
            rad = {"blade": 0.034, "stack": 0.052, "round": 0.082}[kind]
            for a, z in ts:
                pos, n = B.at(c + sgn * a, z, -0.045), B.normal(c + sgn * a, z)
                n = (n + Vector((-1.6, 0, 0))).normalized()
                M = Matrix.Translation(pos) @ Vector((0, 1, 0)).rotation_difference(n).to_matrix().to_4x4()
                lathe(S, "body", "chrome", [(rad * 1.12, -0.02), (rad * 1.12, 0.022), (rad * 1.0, 0.024), (rad * 0.80, 0.0)], 28, M)
                lathe(S, "body", "head", [(rad * 0.80, 0.002), (rad * 0.62, 0.016), (rad * 0.34, 0.024), (0.0005, 0.027)], 24, M, sharp=80)
            if kind == "blade":
                drl = [B.at(c + sgn * a, z, -0.012) for a, z in zip(lin(0.63, 1.565, 26), [0.872 + 0.03 * 0 + 0.119 * smooth(0.95, 1.6, a) for a in lin(0.63, 1.565, 26)])]
                drl = [B.at(c + sgn * a, 0.9 - 0.010 + 0.105 * ((a - 0.62) / 0.95) ** 1.35 - 0.018, -0.012) for a in lin(0.64, 1.54, 26)]
            elif kind == "stack":
                drl = [B.at(c + sgn * a, z, -0.012) for a, z in [(0.70, 0.915)] + [(a, 0.915) for a in lin(0.78, 1.31, 12)] + [(1.315, 0.88), (1.285, 0.82), (1.25, 0.77)]]
            else:
                drl = [B.at(c + sgn * (1.06 + 0.245 * math.copysign(abs(math.cos(t)) ** 0.8, math.cos(t))), 0.86 + 0.098 * math.sin(t), -0.012) for t in lin(math.pi, 0, 24)]
            tube(S, "body", "drl", drl, 0.0085, 8)
            B.panel(S, "glass", "glass", offset(poly, 0.004), out=0.0015, thick=0, bevel=0, res=(0.07, 0.05), edge=0.04)
            tube(S, "body", "trim", [B.at(*q, 0.002) for q in densify(offset(poly, 0.008), 0.04)] + [B.at(*offset(poly, 0.008)[0], 0.002)], 0.0045, 6, cap=False)
        # the company's moon
        z = (0.62 + zfb) / 2 - 0.005
        n, P = B.normal(c, z), B.at(c, z, 0.006)
        M = Matrix.Translation(P) @ Vector((0, 0, 1)).rotation_difference(n).to_matrix().to_4x4()
        self.badge("body", M, 0.085)
        # number plate, yellow as commercial vehicles carry
        zp = 0.345
        PP = B.at(c, 0.50, 0.02)
        rbox(S, "body", "plate", (0.012, 0.50, 0.115), PP, 0.004, 2)
        Mt = Matrix.Translation(PP + Vector((-0.0065, 0, 0))) @ Matrix(((0, 0, -1, 0), (-1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
        text_mesh(S, "body", "black", self.c["plate"], self.fonts["sans"], 0.072, Mt, 0.0012)

    def badge(self, group, M, r, mat="trim"):
        """The moon of the logo, two raised pieces with the road between them. Local x is up and -y is right."""
        ends = [(-16.470, 17.456), (9.562, -22.013)], [(13.601, -19.774), (-6.076, 23.218)]
        up = (M.to_3x3() @ Vector((0, 0, 1))).normalized()
        for a, b in ends:
            t0, t1 = math.atan2(a[1], a[0]), math.atan2(b[1], b[0])
            t1 += 2 * math.pi if t1 < t0 else 0
            P = [(24 * math.cos(t), 24 * math.sin(t)) for t in lin(t0, t1, 25)]
            at = lambda p, z: M @ Vector((-p[1] / 24 * r, -p[0] / 24 * r, z))
            top, foot = [at(p, 0.010) for p in P], [at(p, 0.0) for p in P]
            face = tuple(range(len(P)))
            flat = (top[8] - top[0]).cross(top[16] - top[0]).dot(up) > 0
            self.S.add(group, mat, top, [face if flat else face[::-1]], [up] * len(P))
            mid = sum(top, Vector()) / len(top)
            for i in range(len(P)):
                u = (i + 1) % len(P)
                n = (top[u] - top[i]).cross(up).normalized()
                if n.dot((top[i] + top[u]) / 2 - mid) < 0:
                    n = -n
                V = [foot[i], foot[u], top[u], top[i]]
                if (V[2] - V[0]).cross(V[3] - V[1]).dot(n) < 0:
                    V = V[::-1]
                self.S.add(group, mat, V, [(0, 1, 2, 3)], [n] * 4)

    def flanks(self):
        B, S, s, d = self.B, self.S, self.s, self.d
        a, b = self.pd1, B.xr
        mid = s["mid"]
        ends = [self.ax[0] - self.R - 0.09, self.ax[0] + self.R + 0.09, self.ax[1] - self.R - 0.09, self.ax[-1] + self.R + 0.09]
        for mirror in (False, True):
            start = self.pd0 if mirror else a
            # skirt: wheel panels and luggage doors
            cuts = [start, ends[0], ends[1]] if ends[0] - start > 0.12 else [start, ends[1]]
            n = max(2, round((ends[2] - ends[1]) / 1.55))
            cuts += lin(ends[1], ends[2], n + 1)[1:]
            cuts += [ends[3], b]
            for i, (p, q) in enumerate(zip(cuts, cuts[1:])):
                if q - p < 0.03:
                    continue
                B.panel(S, "body", "paint", self.sill(p, q) + [(q, mid), (p, mid)], gap=0.005, res=(0.35, 0.10), edge=0.09, mirror=mirror, thick=0.03, bevel=0.005)
                door = ends[1] - 0.01 <= p and q <= ends[2] + 0.01
                if door:
                    pm = (p + q) / 2
                    B.panel(S, "body", "black", rrect(pm - 0.07, pm + 0.07, mid - 0.13, mid - 0.075, 0.02), out=0.003, thick=0.006, bevel=0.002, res=(0.07, 0.05), mirror=mirror)
                    B.panel(S, "body", "amber", rrect(q - 0.20, q - 0.10, 0.50, 0.535, 0.012), out=0.006, thick=0.008, bevel=0.003, res=(0.05, 0.03), mirror=mirror)
            tube(S, "body", "black", [self._m(B.at(p, self.z0 + 0.012, 0.004), mirror) for p in lin(start, self.ax[0] - self.R - 0.01, 8)], 0.012, 6)
            tube(S, "body", "black", [self._m(B.at(p, self.z0 + 0.012, 0.004), mirror) for p in lin(self.ax[0] + self.R + 0.01, self.ax[1] - self.R - 0.01, 24)], 0.012, 6)
            tube(S, "body", "black", [self._m(B.at(p, self.z0 + 0.012, 0.004), mirror) for p in lin(self.ax[-1] + self.R + 0.01, b, 8)], 0.012, 6)
            for x in self.ax:
                self.arch(x, mirror)
            self.side_upper(start, a, b, mirror)

    @staticmethod
    def _m(v, mirror):
        return Vector((v.x, -v.y, v.z)) if mirror else v

    def arch(self, x, mirror):
        B, S = self.B, self.S
        t0 = math.asin((self.z0 - self.zw) / self.R)
        ts = lin(t0, math.pi - t0, 34)
        tube(S, "body", "black", [self._m(B.at(x - (self.R + 0.004) * math.cos(t), self.zw + (self.R + 0.004) * math.sin(t), 0.006), mirror) for t in ts], 0.020, 8)
        # wheel well
        V, F, N = [], [], []
        for t in ts:
            for y in (-1.20, -0.62):
                V.append(self._m(Vector((x - (self.R + 0.01) * math.cos(t), y, self.zw + (self.R + 0.01) * math.sin(t))), mirror))
                N.append(Vector((math.cos(t), 0, -math.sin(t))))
        F = [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(ts) - 1)]
        G = []
        for f in F:
            g = (V[f[1]] - V[f[0]]).cross(V[f[2]] - V[f[0]])
            G.append(f if g.dot(N[f[0]]) > 0 else tuple(reversed(f)))
        S.add("body", "under", V, G, N)
        ring = [V[2 * i + 1] for i in range(len(ts))]
        nn = self._m(Vector((0, -1, 0)), mirror)
        c = len(ring)
        ring.append(self._m(Vector((x, -0.62, self.z0)), mirror))
        G = []
        for i in range(c - 1):
            f = (c, i, i + 1)
            g = (ring[i] - ring[c]).cross(ring[i + 1] - ring[c])
            G.append(f if g.dot(nn) > 0 else (c, i + 1, i))
        S.add("body", "under", ring, G, [nn] * len(ring))

    def windows(self, band, start, b):
        """Polygons of the side windows in one band, front to back."""
        s = self.s
        z0, z1 = band
        n = s["n_win"]
        k = s["lean"]
        if s["frit"] == "mask":
            dk = self.c["decks"][0]
            out = []
            for i in range(dk["rows"]):
                m = self.x0 + dk["start"] + i * dk["pitch"] - 0.05
                out.append(ccw(rrect(m - 0.78, m + 0.78, z0, z1, 0.20, 8)))
            return out
        p0, p1 = self.pd1 + 0.16, b - 0.05
        xs = lin(p0, p1, n + 1)
        out = []
        for i in range(n):
            l, r = xs[i] + 0.035, xs[i + 1] - 0.035
            lo = [(p + (0 if False else 0), self.belt(p) + 0.075 if band == s["bands"][0] else z0 + 0.06) for p in lin(l, r, 10)]
            hi = [(p, (self.vtop(p) - 0.075) if band == s["bands"][-1] else z1 - 0.06) for p in lin(r, l, 10)]
            sh = lambda q: (q[0] + k * (q[1] - z0) * 0.0 + (k * (q[1] - (z0 + z1) / 2) if 0 < i or q[0] > (l + r) / 2 else 0), q[1])
            poly = [sh(q) for q in lo + hi]
            out.append(ccw(round_poly(poly, 0.05, 4)))
        return out

    def side_upper(self, start, a, b, mirror):
        B, S, s = self.B, self.S, self.s
        mid, bands = s["mid"], s["bands"]
        door_gap = not mirror
        holes = []
        # the driver's own window sits where the passenger door is on the other side
        dw = None
        if mirror:
            dw = ccw(round_poly([(self.pd0 + 0.10, s["zfb"] + 0.30), (self.pd1 - 0.02, s["zfb"] + 0.24), (self.pd1 - 0.02, self.dtop - 0.18), (self.pd0 + 0.10, self.dtop - 0.18)], 0.07))
        tail = [(b, self.vtop(b))]
        if s["frit"] == "mask":
            e = self.pd1 + 0.62
            edge = [(e - 0.46 + 0.50 * u ** 1.7, s["zfb"] + (self.vtop(e) - s["zfb"]) * u) for u in lin(0, 1, 16)]
            frit = [(start, s["zfb"])] + edge + [(p, self.vtop(p)) for p in lin(edge[-1][0], start, 8)][1:]
            paint = [(start, mid), (b, mid), (b, self.vtop(b))] + [(p, self.vtop(p)) for p in lin(b, edge[-1][0], 14)][1:] + edge[::-1][1:] + [(start, s["zfb"])]
            wins = self.windows(bands[0], start, b)
            if mid > s["zfb"]:
                paint = [(edge[0][0] + 0.02 + 0.06, mid), (b, mid)] + [(p, self.vtop(p)) for p in lin(b, edge[-1][0], 14)] + [q for q in edge[::-1][1:] if q[1] > mid]
                low = [(start, s["zfb"])]
            B.panel(S, "body", "paint", paint, wins, res=(0.40, 0.12), edge=0.09, gap=0.004, mirror=mirror, thick=0.05, bevel=0.005)
            B.panel(S, "body", "gloss", frit, [dw] if dw else [], res=(0.16, 0.14), edge=0.08, gap=0.004, mirror=mirror, thick=0.04)
            for w in wins:
                B.panel(S, "glass", "glass", offset(w, 0.004), out=-0.012, thick=0, bevel=0, res=(0.4, 0.12), edge=0.09, mirror=mirror)
                ring = offset(w, 0.026)
                B.panel(S, "body", "trim", ring, [offset(w, -0.004)], out=0.007, thick=0.02, bevel=0.005, res=(0.5, 0.3), edge=0.05, mirror=mirror)
            if start < edge[0][0]:
                B.panel(S, "body", "paint", [(start, mid), (edge[0][0] + 0.075, mid), (edge[0][0], s["zfb"]), (start, s["zfb"])] if mid < s["zfb"] else [(start, s["zfb"] - 0.001), (edge[0][0], s["zfb"] - 0.001), (edge[0][0] + 0.075, mid), (start, mid)], gap=0.0, thick=0, bevel=0, res=(0.2, 0.1), mirror=mirror, out=-0.004)
        else:
            strip = [(start, mid), (b, mid)] + [(p, max(self.belt(p), mid + 0.004)) for p in lin(b, start, 60)]
            js = next((p for p in lin(start, b, 400) if self.belt(p) > mid + 0.012), start)
            strip = [(js, mid), (b, mid)] + [(p, self.belt(p)) for p in lin(b, js, 60)]
            B.panel(S, "body", "paint", strip, res=(0.35, 0.12), edge=0.09, gap=0.004, mirror=mirror, thick=0.03, bevel=0.005)
            low = [(p, min(self.belt(p), max(self.belt(p), mid)) if self.belt(p) > mid else (mid if p > start + 1e-6 or True else mid)) for p in lin(start, b, 70)]
            low = [(p, max(self.belt(p), mid)) for p in lin(start, b, 70)]
            if s["frit"] == "band":
                frit = low + [(p, self.vtop(p)) for p in lin(b, start, 40)]
            else:
                u0, u1 = bands[0][1], bands[1][0]
                n0 = self.pd1 + 0.55
                r = (u1 - u0) / 2
                nose = [(n0 + r * 2.6 * (1 - math.cos(t)), (u0 + u1) / 2 + r * math.sin(t)) for t in lin(math.pi / 2, -math.pi / 2, 14)]
                frit = low + [(b, u0)] + nose[::-1] + [(b, u1)] + [(p, self.vtop(p)) for p in lin(b, start, 40)]
                B.panel(S, "body", "paint", [(b, u0)] + [(b, u1)] + nose, res=(0.35, 0.12), edge=0.08, gap=0.003, mirror=mirror, thick=0.03, bevel=0.004)
                for z in (u0, u1):
                    pts = [q for q in nose if (q[1] >= (u0 + u1) / 2) == (z == u1)]
                    pts = sorted(pts) + [(p, z) for p in lin(n0 + r * 2.6, b, 30)][1:]
                    tube(S, "body", "trim", [self._m(B.at(*q, 0.003), mirror) for q in pts], 0.0065, 6)
            wins = [w for bd in bands for w in self.windows(bd, start, b)]
            hs = wins + ([dw] if dw else [])
            B.panel(S, "body", "gloss", frit, hs, res=(0.35, 0.14), edge=0.08, gap=0.003, mirror=mirror, thick=0.04)
            xs = lin(self.pd1 + 0.16, b - 0.05, s["n_win"] + 1)
            for w in wins:
                B.panel(S, "glass", "glass", offset(w, 0.027), out=0.0025, thick=0, bevel=0, res=(0.4, 0.12), edge=0.09, mirror=mirror)
            tube(S, "body", "trim", [self._m(B.at(p, max(self.belt(p), mid + 0.001) - 0.004, 0.004), mirror) for p in lin(js + 0.02, b, 70)], 0.0085, 6)
        if dw:
            B.panel(S, "glass", "glass", offset(dw, 0.006), out=0.0015, thick=0, bevel=0, res=(0.2, 0.14), edge=0.08, mirror=True)
        # above the passenger door
        if not mirror:
            B.panel(S, "body", "gloss", [(self.pd0, self.dtop), (self.pd1, self.dtop)] + [(p, self.vtop(p)) for p in lin(self.pd1, self.pd0, 8)], res=(0.15, 0.1), gap=0.003, thick=0.04)
        # roof shoulder, down to the glass
        ps = lin(self.pc, B.xf, 34)[:-1] + lin(B.xf, B.xr, 60)[:-1] + lin(B.xr, self.pt, 22)
        B.grid(S, "body", "paint", ps, self.vt, lambda p: self.top, 16, mirror)

    def vt(self, p):
        """Upper edge of all glass, right round the coach."""
        B, s = self.B, self.s
        if p < self.pd0:
            return s["ftop"] if p < self.pc + 0.9 else self.vtop(p)
        if p > B.xr:
            return self.vtop(B.xr)
        return self.vtop(p)

    def rear(self):
        B, S, s, c = self.B, self.S, self.s, self.pt
        h = c - B.xr
        mid, bands = s["mid"], s["bands"]
        zt = self.vtop(B.xr)
        zb = bands[0][0] if s["frit"] != "double" else bands[1][0]
        X = lambda u, z: (c + u, z)
        lamps = []
        for sgn in (-1, 1):
            if s["lamp"] == "round":
                polys = [[(c + sgn * 0.98 + x, z0 + y) for x, y in rrect(-0.075, 0.075, -0.075, 0.075, 0.0745, 9)] for z0 in (0.92, 1.14, 1.36)]
            else:
                polys = [round_poly([X(sgn * 0.90, 0.86), X(sgn * 1.07, 0.86), X(sgn * 1.07, 1.62), X(sgn * 0.96, 1.62)], 0.03)]
            lamps += [ccw(p) for p in polys]
        louvre = rrect(c - 0.62, c + 0.62, 0.56, 0.88, 0.04)
        split = 1.0
        base = [(c - h, self.z0), (c + h, self.z0), (c + h, zb), (c - h, zb)]
        plate_z = 1.18
        B.panel(S, "body", "paint", base, lamps + [louvre], res=(0.10, 0.12), edge=0.06, gap=0.004, thick=0.05, bevel=0.005)
        for p in lamps:
            B.panel(S, "body", "tail", offset(p, 0.004), out=-0.014, thick=0, bevel=0, res=(0.05, 0.08), edge=0.04)
            B.panel(S, "glass", "glass", offset(p, 0.004), out=0.001, thick=0, bevel=0, res=(0.05, 0.08), edge=0.04)
        B.panel(S, "body", "black", offset(ccw(louvre), 0.01), out=-0.05, thick=0, bevel=0, res=(0.12, 0.08))
        for i in range(6):
            z = 0.585 + i * 0.054
            tube(S, "body", "gloss", [B.at(c + 0.61 * u, z, -0.012) for u in lin(-1, 1, 14)], 0.013, 6, flat=0.5)
        win = ccw(rrect(c - 0.92, c + 0.92, zb + 0.12, zt - 0.10, 0.10, 6))
        B.panel(S, "body", "gloss", [(c - h, zb), (c + h, zb), (c + h, zt), (c - h, zt)], [win], res=(0.10, 0.12), edge=0.06, gap=0.003, thick=0.04)
        B.panel(S, "glass", "glass", offset(win, 0.012), out=0.001, thick=0, bevel=0, res=(0.10, 0.12), edge=0.06)
        tube(S, "body", "trim", [B.at(c + h * u, zb, 0.004) for u in lin(-1, 1, 50)], 0.0085, 6)
        P = B.at(c, plate_z, 0.012)
        rbox(S, "body", "plate", (0.012, 0.50, 0.115), P, 0.004, 2)
        Mt = Matrix.Translation(P + Vector((0.0065, 0, 0))) @ Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
        text_mesh(S, "body", "black", self.c["plate"], self.fonts["sans"], 0.072, Mt, 0.0012)
        Q = B.at(c, 1.48, 0.004)
        Mn = Matrix.Translation(Q) @ Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
        text_mesh(S, "body", "trim", "Nightway", self.fonts["display"], 0.26, Mn, 0.006, 0.0015)
        tube(S, "body", "black", [B.at(c + h * u, self.z0 + 0.012, 0.004) for u in lin(-1, 1, 30)], 0.014, 8)

    def roof(self):
        B, S, d = self.B, self.S, self.d
        B.roof(S, "body", "paint")
        H = d["H"]
        x = self.x0
        podx = x + d["L"] * 0.56
        rbox(S, "body", "paint", (2.7, 1.55, 0.22), (podx, 0, H + 0.115), 0.09, 6, taper=(0.93, 0.86))
        for i in range(2):
            lathe(S, "body", "black", [(0.27, 0.0), (0.27, 0.018), (0.25, 0.022), (0.0005, 0.022)], 36, Matrix.Translation((podx - 0.62 + 1.24 * i, 0, H + 0.222)) @ Matrix.Rotation(math.pi / 2, 4, "X"))
            for r in (0.09, 0.15, 0.21):
                pts = [(podx - 0.62 + 1.24 * i + r * math.cos(t), r * math.sin(t), H + 0.248) for t in lin(0, 2 * math.pi, 28)]
                tube(S, "body", "alloy", pts, 0.004, 5, cap=False)
        for px in (0.30, 0.84):
            rbox(S, "body", "black", (0.75, 0.75, 0.055), (x + d["L"] * px, 0, H + 0.045), 0.02, 3)
        # shallow swages along the roof keep it from reading as a slab
        for y in (-0.62, 0.62):
            z = H + B.crown * (1 - (y / 1.0) ** 2) + 0.002
            tube(S, "body", "paint", [(px, y, z) for px in lin(x + 2.3, x + d["L"] - 0.9, 12)], 0.012, 6, flat=0.8)

    def door(self):
        B, S, s = self.B, self.S, self.s
        a, b, t = self.pd0, self.pd1, self.dtop
        up = ccw(round_poly([(a + 0.10, 1.30), (b - 0.10, 1.30), (b - 0.10, t - 0.11), (a + 0.10, t - 0.11)], 0.06))
        lo = ccw(round_poly([(a + 0.10, 0.52), (b - 0.10, 0.52), (b - 0.10, 1.20), (a + 0.10, 1.20)], 0.06))
        out = [(a, 0.33), (b, 0.33), (b, t), (a, t)]
        B.panel(S, "door", "gloss", out, [up, lo], gap=0.007, thick=0.045, bevel=0.005, res=(0.12, 0.14), edge=0.08)
        for w in (up, lo):
            B.panel(S, "doorglass", "glass", offset(w, 0.006), out=0.001, thick=0, bevel=0, res=(0.12, 0.14), edge=0.08)
        rail = [B.at(b - 0.17, z, -0.085) for z in lin(0.95, 1.95, 12)]
        rail = [B.at(b - 0.17, 0.92, -0.045)] + rail + [B.at(b - 0.17, 1.98, -0.045)]
        tube(S, "door", "trim", rail, 0.014, 10)
        self.meta["door"] = dict(p=[self.x0 + self.d["door"][0], self.x0 + self.d["door"][1]], top=t)

    # ---- interior shell

    def interior(self):
        B, S, s, d = self.B, self.S, self.s, self.d
        fl, ce, x0 = d["floor"], d["ceil"], self.x0
        a, b = self.pd1 + 0.06, B.xr
        inner = -0.075
        hw = B.w(1.6) + inner
        xr = x0 + d["L"] - s["rear"] - 0.03
        for mirror in (False, True):
            st = self.pd0 + 0.02 if mirror else a
            wins = [w for bd in s["bands"] for w in self.windows(bd, st, b)]
            if mirror:
                wins.append(ccw(round_poly([(self.pd0 + 0.10, s["zfb"] + 0.30), (self.pd1 - 0.02, s["zfb"] + 0.24), (self.pd1 - 0.02, self.dtop - 0.18), (self.pd0 + 0.10, self.dtop - 0.18)], 0.07)))
            wins = [offset(w, 0.006) for w in wins]
            z_hi = B.zs + 0.02
            B.panel(S, "interior", "liner", [(st, fl - 0.35 if mirror else fl - 0.02), (b + 0.12, fl - 0.02), (b + 0.12, z_hi), (st, z_hi)], wins, out=inner, inward=True, thick=0, bevel=0, res=(0.5, 0.2), edge=0.12, mirror=mirror)
            for w in wins:      # window reveals reach out to the glass
                pts = [self._m(B.at(p, v, inner), mirror) for p, v in densify(w, 0.09)]
                pto = [self._m(B.at(p, v, -0.03), mirror) for p, v in densify(w, 0.09)]
                n = len(pts)
                c = sum(pts, Vector()) / n
                V, N, F = pts + pto, [], []
                nn = [((c - q) - Vector((0, 1, 0)) * (c - q).y).normalized() for q in pts]
                for i in range(n):
                    j = (i + 1) % n
                    f = (i, j, j + n, i + n)
                    g = (V[f[1]] - V[f[0]]).cross(V[f[2]] - V[f[0]])
                    F.append(f if g.dot(nn[i]) > 0 else tuple(reversed(f)))
                S.add("interior", "black" if s["frit"] != "mask" else "wood", V, F, nn + nn)
        # ceiling: a cove from the walls to a flat centre, lit along both edges
        ys, zs = [], []
        prof = [(hw - 0.005, B.zs - 0.10), (hw - 0.03, ce - 0.13), (hw - 0.13, ce - 0.035), (hw - 0.30, ce), (0, ce + 0.012)]
        prof = round_open(prof, 5)
        self.extrude(prof, list(np.arange(x0 + 1.98, xr - 0.3, 0.8)) + [xr], "liner")
        self.extrude([(0.86, ce - 0.16), (0.80, ce - 0.02), (0.74, ce + 0.004), (0, ce + 0.012)], [x0 + 1.30, x0 + 1.98], "liner")
        for sg in (-1, 1):
            rbox(S, "interior", "ambient", (xr - x0 - 2.3, 0.022, 0.012), ((xr + x0 + 2.1) / 2, sg * (hw - 0.33), ce - 0.008), 0.003, 1)
        # floor
        ai = -d["aisle"]
        self.slab("floor", x0 + 1.98, xr, -hw, hw, fl)
        self.ceil_prof = sorted(prof)
        self.bulkhead(xr + 0.02, -hw, hw, fl, 0.04, "liner")
        # aisle runner lights
        for sg in (-1, 1):
            rbox(S, "interior", "ambient", (xr - x0 - 2.6, 0.012, 0.008), ((xr + x0 + 2.2) / 2, ai + sg * 0.27, fl + 0.004), 0.002, 1)
        self.cockpit(fl, hw)
        # under-body tray so no daylight leaks below the floor
        spans = [self.ax[0] + self.R, self.ax[1] - self.R]
        rbox(S, "body", "under", (spans[1] - spans[0], 2.2, 0.5), (sum(spans) / 2, 0, 0.62), 0, 1)
        rbox(S, "body", "under", (x0 + d["L"] - 0.35 - self.ax[-1] - self.R, 2.1, 0.5), ((x0 + d["L"] - 0.35 + self.ax[-1] + self.R) / 2, 0, 0.62), 0, 1)
        rbox(S, "body", "under", (d["L"] - 2.0, 1.2, 0.3), (0.5, 0, fl - 0.24), 0, 1)
        getattr(self, "cabin_" + self.id)(fl, ce, hw, xr, ai)

    def bulkhead(self, x, ya, yb, z0, t, mat, trim=0.0):
        """A wall across the coach that follows the ceiling cove."""
        ys = [p[0] for p in self.ceil_prof]
        zs = [p[1] for p in self.ceil_prof]
        lim = ys[-1]
        ya, yb = max(ya, -lim), min(yb, lim)
        pts = [ya] + sorted(y for q in ys for y in (q, -q) if ya < y < yb) + [yb]
        top = [(y, float(np.interp(abs(y), ys, zs)) - 0.004 - trim) for y in pts]
        prism(self.S, "interior", mat, [(yb, z0), (ya, z0)] + top, 0, x - t / 2, x + t / 2)

    def slab(self, mat, xa, xb, ya, yb, z, group="interior"):
        V = [Vector((xa, ya, z)), Vector((xb, ya, z)), Vector((xb, yb, z)), Vector((xa, yb, z))]
        self.S.add(group, mat, V, [(0, 1, 2, 3)], [Vector((0, 0, 1))] * 4)

    def extrude(self, prof, xs, mat):
        """Run a half ceiling profile (y, z) along x, both sides."""
        n = len(prof)
        for sg in (-1, 1):
            V, F, N = [], [], []
            for x in xs:
                for i, (y, z) in enumerate(prof):
                    a, b = prof[max(i - 1, 0)], prof[min(i + 1, n - 1)]
                    t = Vector((0, b[0] - a[0], b[1] - a[1])).normalized()
                    m = Vector((0, t.z, -t.y))
                    if m.z > 0:
                        m = -m
                    V.append(Vector((x, sg * y, z)))
                    N.append(Vector((0, sg * m.y, m.z)))
            for k in range(len(xs) - 1):
                for i in range(n - 1):
                    f = (k * n + i, (k + 1) * n + i, (k + 1) * n + i + 1, k * n + i + 1)
                    g = (V[f[1]] - V[f[0]]).cross(V[f[2]] - V[f[0]])
                    F.append(f if g.dot(N[f[0]]) > 0 else tuple(reversed(f)))
            self.S.add("interior", mat, V, F, N)

    def cockpit(self, fl, hw):
        S, d, x0 = self.S, self.d, self.x0
        ai = -d["aisle"]
        x1 = x0 + 2.0
        dx0, dx1 = x0 + d["door"][0] + 0.02, x0 + d["door"][1] - 0.02
        # steps climb inward from the door
        inn = ai - 0.10
        n = 4 if fl > 1.1 else 3
        y0 = -1.16
        run = (inn - y0) / n
        for i in range(n):
            z = 0.40 + (fl - 0.40) * i / n
            ya = y0 + i * run
            rbox(S, "interior", "floor", (dx1 - dx0 + 0.1, inn - ya + 0.6, 0.10), ((dx0 + dx1) / 2, (ya + inn + 0.6) / 2, z - 0.05), 0.012, 2)
            rbox(S, "interior", "ambient", (dx1 - dx0 - 0.10, 0.010, 0.014), ((dx0 + dx1) / 2, ya + 0.006, z - 0.028), 0.003, 1)
            rbox(S, "interior", "trim", (dx1 - dx0, 0.018, 0.008), ((dx0 + dx1) / 2, ya + 0.02, z + 0.003), 0.003, 1)
        self.slab("floor", dx0 - 0.02, x1, inn - 0.02, ai + 0.42, fl)
        rbox(S, "interior", "black", (dx1 - dx0 + 0.06, 0.03, fl - 0.42), ((dx0 + dx1) / 2, inn + 0.62, (fl + 0.40) / 2), 0, 1)
        rbox(S, "interior", "liner", (0.03, 1.1, fl - 0.30), (dx1 + 0.05, -0.62, (fl + 0.32) / 2), 0, 1)
        rbox(S, "interior", "black", (0.03, 1.1, 1.25), (dx0 - 0.05, -0.62, 0.94), 0, 1)
        # handrail beside the steps
        hr = [(dx1 + 0.02, -1.02, fl + 0.05), (dx1 + 0.02, -1.02, fl + 0.72), (dx1 + 0.02, -0.92, fl + 0.84), (dx1 + 0.02, inn + 0.02, fl + 0.90), (dx1 + 0.02, inn + 0.08, fl + 0.80), (dx1 + 0.02, inn + 0.08, fl + 0.02)]
        tube(S, "interior", "trim", smooth_path(hr, 40), 0.016, 10)
        # modesty panel in front of the first door-side seat
        rbox(S, "interior", "wood", (0.03, hw - 0.12 + ai - 0.02 - 0.24, 0.80), (x1 + 0.06, -(hw + (-ai) + 0.30) / 2 - 0.04, fl + 0.42), 0.012, 3)
        # driver's side
        fz = fl - 0.34
        self.slab("black", x0 + 0.5, x1, ai + 0.36, hw + 0.02, fz)
        rbox(S, "interior", "black", (x1 - x0 - 0.9, 0.03, 0.36), ((x0 + 0.9 + x1) / 2, ai + 0.40, fl - 0.17), 0.0, 1)
        ytop = fz + 0.80
        dash = [(x0 + 0.62, ytop - 0.02), (x0 + 0.86, ytop + 0.03), (x0 + 1.02, ytop + 0.015), (x0 + 1.10, ytop - 0.06), (x0 + 1.12, ytop - 0.22), (x0 + 1.02, ytop - 0.42), (x0 + 0.98, 0.72)]
        dash = round_open(dash, 6)
        V, F, N = [], [], []
        ys = lin(-0.98, 1.10, 25)
        w = len(dash)
        for y in ys:
            bow = 0.10 * smooth(0.55, 1.1, abs(y))
            hood = 0.07 * math.exp(-((y - 0.62) / 0.26) ** 4)
            for i, (x, z) in enumerate(dash):
                k = math.exp(-((i / w - 0.40) / 0.22) ** 2)
                V.append(Vector((x + bow, y, z + hood * k)))
        N = [Vector() for _ in V]
        for i in range(len(ys) - 1):
            for j in range(w - 1):
                f = (i * w + j, i * w + j + 1, (i + 1) * w + j + 1, (i + 1) * w + j)
                g = (V[f[2]] - V[f[0]]).cross(V[f[3]] - V[f[1]])
                if g.z + g.x < 0:
                    f, g = tuple(reversed(f)), -g
                F.append(f)
                for q in f:
                    N[q] += g
        S.add("interior", "leather", V, F, [n.normalized() for n in N])
        rbox(S, "interior", "screen", (0.012, 0.40, 0.13), (x0 + 1.085, 0.62, ytop - 0.02), 0.004, 2, rot=(0, math.radians(-28), 0))
        rbox(S, "interior", "screen", (0.012, 0.28, 0.17), (x0 + 1.10, 0.14, ytop - 0.02), 0.004, 2, rot=(0, math.radians(-22), 0))
        # steering wheel
        tilt = Matrix.Translation((x0 + 1.30, 0.62, ytop + 0.06)) @ Matrix.Rotation(math.radians(-62), 4, "Y")
        ring = [(0.235 * math.cos(t), 0.235 * math.sin(t), 0) for t in lin(0, 2 * math.pi, 49)]
        tube(S, "interior", "leather", ring, 0.0165, 10, cap=False, M=tilt)
        for k in range(3):
            t = math.pi / 2 + 2 * math.pi * k / 3
            tube(S, "interior", "alloy", [(0.05 * math.cos(t), 0.05 * math.sin(t), -0.02), (0.23 * math.cos(t), 0.23 * math.sin(t), 0)], 0.012, 8, M=tilt)
        lathe(S, "interior", "leather", [(0.0005, 0.012), (0.055, 0.008), (0.062, -0.02), (0.03, -0.25)], 24, tilt @ Matrix.Translation((0, 0, -0.022)) @ Matrix.Rotation(math.pi / 2, 4, "X"))
        self.meta["driver"] = [x0 + 1.72, 0.62, fz]
        self.meta["cockpitScreens"] = [[x0 + 1.092, 0.62, ytop - 0.02, 0.38, 0.11, -28], [x0 + 1.107, 0.14, ytop - 0.02, 0.26, 0.15, -22]]
        # partition behind the driver, glass above
        yb = ai + 0.40
        rbox(S, "interior", "wood", (0.035, hw - yb, 0.92), (x1 + 0.10, (hw + yb) / 2, fl + 0.46), 0.012, 3)
        rbox(S, "interior", "trim", (0.045, hw - yb, 0.02), (x1 + 0.10, (hw + yb) / 2, fl + 0.93), 0.006, 2)
        tube(S, "interior", "trim", [(x1 + 0.10, yb + 0.02, fl), (x1 + 0.10, yb + 0.02, self.d["ceil"] + 0.0)], 0.017, 12)
        rbox(S, "glass", "glass", (0.008, hw - yb - 0.06, 0.62), (x1 + 0.10, (hw + yb) / 2 + 0.02, fl + 1.26), 0.002, 1)

    def rack(self, y, x_a, x_b, z, sg):
        """Overhead parcel rack with reading-light strip."""
        S = self.S
        L, m = x_b - x_a, (x_a + x_b) / 2
        prof = round_open([(1.17, z + 0.10), (1.17, z - 0.02), (1.05, z - 0.06), (0.80, z - 0.035), (0.745, z + 0.01), (0.745, z + 0.055), (0.78, z + 0.075), (0.80, z + 0.03), (1.17, z + 0.02)], 3)
        V, F, N = [], [], []
        n = len(prof)
        for x in (x_a, m, x_b):
            for i, (yy, zz) in enumerate(prof):
                a, b = prof[max(i - 1, 0)], prof[min(i + 1, n - 1)]
                t = Vector((0, b[0] - a[0], b[1] - a[1])).normalized()
                nn = Vector((0, t.z, -t.y))
                V.append(Vector((x, sg * yy, zz)))
                N.append(Vector((0, sg * nn.y, nn.z)))
        c = Vector((0, sg * 0.97, z + 0.0))
        for k in range(2):
            for i in range(n - 1):
                f = (k * n + i, (k + 1) * n + i, (k + 1) * n + i + 1, k * n + i + 1)
                g = (V[f[1]] - V[f[0]]).cross(V[f[2]] - V[f[0]])
                F.append(f if g.dot(N[f[0]]) > 0 else tuple(reversed(f)))
        if (Vector((0, sg * 0.97, z - 0.05)) - c).dot(N[len(prof) // 4]) < 0:
            N = [-q for q in N]
            F = [tuple(reversed(f)) for f in F]
        S.add("interior", "liner", V, F, N)
        rbox(S, "interior", "trim", (L, 0.012, 0.012), (m, sg * 0.742, z + 0.032), 0.004, 2)
        rbox(S, "interior", "ambient", (L - 0.1, 0.012, 0.008), (m, sg * 0.79, z - 0.043), 0.002, 1)

    def cabin_dusk(self, fl, ce, hw, xr, ai):
        S, x0 = self.S, self.x0
        for sg in (-1, 1):
            self.rack(0.96, x0 + 2.15, xr, fl + 1.66, sg)
        rbox(S, "interior", "wood", (0.03, 2 * hw - 0.02, 1.0), (xr - 0.01, 0, fl + 0.5), 0.01, 2)
        self.meta["screens"] = [[x0 + 2.16, 0.70, fl + 1.42, 0.52, 0.30, 0]]
        rbox(S, "interior", "black", (0.03, 0.56, 0.34), (x0 + 2.14, 0.70, fl + 1.42), 0.012, 2)

    def cabin_midnight(self, fl, ce, hw, xr, ai):
        S, x0 = self.S, self.x0
        up = self.c["decks"][1]
        p = up["pitch"]
        xa = x0 + up["start"] - p / 2
        xb = xa + p * up["rows"]
        zb = up["bed"]
        L, m = xb - xa, (xa + xb) / 2
        # berth shelves: single on the door side, double on the driver's side
        for ya, yb in ((-hw, -0.47), (0.13, hw)):
            rbox(S, "interior", "liner", (L, yb - ya, 0.10), (m, (ya + yb) / 2, zb - 0.06), 0.03, 4)
            edge = yb if ya < 0 and yb < 0 else ya
            sg = 1 if ya > 0 else -1
            rbox(S, "interior", "wood", (L, 0.028, 0.22), (m, edge, zb + 0.015), 0.010, 3)
            rbox(S, "interior", "trim", (L, 0.034, 0.012), (m, edge, zb + 0.128), 0.004, 2)
            rbox(S, "interior", "ambient", (L - 0.1, 0.010, 0.008), (m, edge + sg * 0.03, zb - 0.113), 0.002, 1)
            tube(S, "interior", "trim", [(xa, edge, ce - 0.12), (xb, edge, ce - 0.12)], 0.010, 8)
        for i in range(up["rows"] + 1):
            x = xa + i * p
            for ya, yb in ((-hw + 0.02, -0.46), (0.12, hw - 0.02)):
                h = ce - 0.10 - zb
                self.bulkhead(x, ya, yb, zb - 0.02, 0.028, "liner")
                e = yb if yb < 0 else ya
                tube(S, "interior", "trim", [(x, e, fl), (x, e, ce - 0.02)], 0.0155, 10)
                if i in (1, 3, 5) and i <= up["rows"]:
                    s = 1 if e > 0 else -1
                    for k in range(4):
                        z = fl + 0.42 + k * 0.33
                        tube(S, "interior", "trim", [(x - 0.17, e - s * 0.012, z), (x - 0.01, e - s * 0.012, z)], 0.011, 8)
                    tube(S, "interior", "trim", [(x - 0.17, e - s * 0.012, fl + 0.30), (x - 0.17, e - s * 0.012, zb + 0.42)], 0.0125, 8)
        # washroom behind the last bay
        self.bulkhead(xb + 0.06, 0.12, hw, fl, 0.04, "wood")
        self.bulkhead(xb + 0.06, -hw, -0.47, fl, 0.04, "wood")
        rbox(S, "interior", "wood", (xr - xb - 0.08, 0.04, ce - fl), ((xr + xb) / 2 + 0.04, 0.14, (fl + ce) / 2), 0.0, 1)
        rbox(S, "interior", "liner", (0.72, 0.03, 1.95), (xb + 0.62, 0.112, fl + 1.0), 0.008, 2)
        rbox(S, "interior", "trim", (0.03, 0.03, 0.16), (xb + 0.34, 0.09, fl + 1.02), 0.010, 3)
        self.meta["bays"] = [xa, xb]
        scr = []
        for i in range(up["rows"]):
            for z, w in ((-0.83, 0.40), (0.65, 0.52)):
                scr.append([xa + i * p + 0.024, z, zb + 0.86, w, w * 0.56, 0])
                rbox(S, "interior", "black", (0.022, w + 0.03, w * 0.56 + 0.03), (xa + i * p + 0.012 + 0.004, z, zb + 0.86), 0.008, 2)
        self.meta["screens"] = scr

    def cabin_dawn(self, fl, ce, hw, xr, ai):
        S, x0 = self.S, self.x0
        dk = self.c["decks"][0]
        p, n = dk["pitch"], dk["rows"]
        xa = x0 + dk["start"] - p / 2
        xb = xa + n * p
        wall = 0.32
        scr = []
        for sg in (-1, 1):
            for i in range(n + 1):
                x = xa + i * p
                self.bulkhead(x, *sorted((sg * hw, sg * wall)), fl, 0.045, "wood")
            for i in range(n):
                x = xa + i * p
                # fixed half of the aisle wall, the door slides behind it
                fx = x + 0.92
                rbox(S, "interior", "wood", (p - 0.92, 0.035, ce - fl - 0.03), (fx + (p - 0.92) / 2, sg * wall, (fl + ce) / 2 - 0.01), 0.008, 2)
                rbox(S, "interior", "wood", (0.92, 0.035, 0.24), (x + 0.46, sg * wall, ce - 0.14), 0.008, 2)
                rbox(S, "interior", "trim", (0.012, 0.045, ce - fl - 0.26), (fx, sg * wall, (fl + ce - 0.26) / 2), 0.004, 2)
                rbox(S, "interior", "ambient", (0.70, 0.010, 0.010), (fx + 0.62, sg * (wall - 0.022), ce - 0.10), 0.003, 1)
                # suite number plaque
                rbox(S, "interior", "trim", (0.10, 0.006, 0.10), (fx + 0.12, sg * (wall - 0.021), fl + 1.42), 0.004, 2)
                # screen on the forward wall, shelf under it
                scr.append([x + 0.030, sg * 0.80, fl + 1.12, 0.56, 0.32, 0])
                rbox(S, "interior", "black", (0.016, 0.60, 0.355), (x + 0.028 - 0.004, sg * 0.80, fl + 1.12), 0.008, 2)
                rbox(S, "interior", "wood", (0.30, 0.62, 0.035), (x + 0.17, sg * 0.86, fl + 0.72), 0.012, 3)
                rbox(S, "interior", "trim", (0.31, 0.01, 0.012), (x + 0.17, sg * 0.55, fl + 0.72), 0.004, 2)
                rbox(S, "interior", "ambient", (0.24, 0.5, 0.008), (x + 0.16, sg * 0.86, fl + 0.698), 0.002, 1)
                # reading lamp
                lx = x + p - 0.10
                tube(S, "interior", "trim", smooth_path([(lx + 0.06, sg * 1.08, fl + 1.02), (lx - 0.05, sg * 1.08, fl + 1.02), (lx - 0.10, sg * 1.06, fl + 1.10), (lx - 0.13, sg * 1.05, fl + 1.06)], 16), 0.0075, 8)
                lathe(S, "interior", "trim", [(0.012, 0.03), (0.042, -0.03), (0.039, -0.031), (0.008, 0.02)], 20, Matrix.Translation((lx - 0.135, sg * 1.05, fl + 1.045)) @ Matrix.Rotation(math.pi / 2, 4, "X"))
                lathe(S, "interior", "ambient", [(0.0005, -0.02), (0.034, -0.022)], 16, Matrix.Translation((lx - 0.135, sg * 1.05, fl + 1.045)) @ Matrix.Rotation(math.pi / 2, 4, "X"))
        self.meta["screens"] = scr
        self.meta["suite"] = dict(x0=xa, pitch=p, wall=wall, door=0.92, height=ce - fl - 0.26)
        self.meta["bays"] = [xa, xb]

    def finish(self):
        self.front()
        self.flanks()
        self.rear()
        self.roof()
        self.door()
        self.interior()
        obs = self.S.build(self.mats)
        root = bpy.data.objects.new(self.id, None)
        bpy.context.scene.collection.objects.link(root)
        for group, lst in obs.items():
            e = bpy.data.objects.new(group, None)
            bpy.context.scene.collection.objects.link(e)
            e.parent = root
            for o in lst:
                o.parent = e
        self.meta.update(x0=self.x0, belt=self.s["bands"][0][0], bands=self.s["bands"], glassTop=self.vtop(0), pillars=self.s["n_win"], dtop=self.dtop,
                         halfWidth=self.B.w(1.2), inner=self.B.w(1.6) - 0.075)
        return root


def round_open(pts, seg):
    out = [pts[0]]
    for i in range(1, len(pts) - 1):
        a, b, c = Vector(pts[i - 1]), Vector(pts[i]), Vector(pts[i + 1])
        t = min((a - b).length, (c - b).length) * 0.45
        p, q = b + (a - b).normalized() * t, b + (c - b).normalized() * t
        for k in range(seg + 1):
            s = k / seg
            out.append(tuple(p * (1 - s) ** 2 + b * 2 * s * (1 - s) + q * s * s))
    return out + [pts[-1]]


def smooth_path(pts, n):
    P = [Vector(p) for p in pts]
    Q = [P[0]]
    for i in range(1, len(P) - 1):
        a, b, c = P[i - 1], P[i], P[i + 1]
        t = min((a - b).length, (c - b).length) * 0.45
        p, q = b + (a - b).normalized() * t, b + (c - b).normalized() * t
        for k in range(7):
            s = k / 6
            Q.append(p * (1 - s) ** 2 + b * 2 * s * (1 - s) + q * s * s)
    return Q + [P[-1]]


def wheel_objects(mats, dual=False):
    """One 22.5 inch wheel, axis along Y, outer face at -Y."""
    S = Store()
    R = 0.51
    g = "wheelRear" if dual else "wheelFront"

    def tyre(y):
        M = Matrix.Translation((0, y, 0))
        pr = [(0.292, -0.115), (0.300, -0.128), (0.330, -0.140), (0.380, -0.147), (0.430, -0.146), (0.470, -0.138), (0.495, -0.124), (0.506, -0.108), (R, -0.095)]
        gro = []
        for y0 in (-0.062, -0.021, 0.021, 0.062):
            gro += [(R, y0 - 0.006), (R - 0.012, y0 - 0.004), (R - 0.012, y0 + 0.004), (R, y0 + 0.006)]
        prof = pr + gro + [(r, -yy) for r, yy in reversed(pr)]
        lathe(S, g, "rubber", prof, 72, M, sharp=30)
        for k in range(60):      # shoulder blocks
            a = 2 * math.pi * k / 60
            for s in (-1, 1):
                T = M @ Matrix.Rotation(-a, 4, "Y") @ Matrix.Translation((0.5035, s * 0.112, 0))
                rbox(S, g, "rubber", (0.016, 0.034, 0.030), (0, 0, 0), 0, 1, M=T)
        for rr in (0.345, 0.452):
            lathe(S, g, "rubber", [(rr - 0.004, -0.1445), (rr, -0.150), (rr + 0.004, -0.1445)], 64, M)

    tyre(0.0)
    if dual:
        tyre(0.33)
    face = 0.075 if dual else -0.075
    rim = [(0.294, -0.118), (0.300, -0.132), (0.290, -0.136), (0.280, -0.126), (0.272, -0.100), (0.262, -0.02), (0.255, face - 0.004), (0.236, face - 0.022), (0.215, face - 0.026)] if dual else \
          [(0.294, -0.118), (0.300, -0.132), (0.290, -0.136), (0.280, -0.128), (0.268, -0.108), (0.250, face - 0.004), (0.236, face - 0.022), (0.215, face - 0.030)]
    lathe(S, g, "alloy", rim, 72, sharp=30)
    # disc with ten oval hand holes, as one trimmed sheet
    outer = [(0.215 * math.cos(t), 0.215 * math.sin(t)) for t in lin(0, 2 * math.pi, 73)[:-1]]
    inner = [(0.088 * math.cos(t), 0.088 * math.sin(t)) for t in lin(0, 2 * math.pi, 37)[:-1]]
    hs = [inner]
    for k in range(10):
        a = 2 * math.pi * k / 10
        c, s = math.cos(a), math.sin(a)
        hs.append([(0.176 * c + 0.024 * math.cos(t) * c - 0.031 * math.sin(t) * s, 0.176 * s + 0.024 * math.cos(t) * s + 0.031 * math.sin(t) * c) for t in lin(0, 2 * math.pi, 19)[:-1]])
    P, F = triangulate(outer, hs, 0.03, 0.03)
    cone = lambda r: face - (0.030 if not dual else 0.026) + (0.215 - r) * (-0.10 if not dual else 0.05)
    V = [(x, cone(math.hypot(x, z)), z) for x, z in P]
    S.add(g, "alloy", V, F, [Vector((0, -1, 0))] * len(V))
    for h in hs[1:]:
        n = len(h)
        c = Vector((sum(p[0] for p in h) / n, 0, sum(p[1] for p in h) / n))
        V = [Vector((x, cone(math.hypot(x, z)), z)) for x, z in h] + [Vector((x, cone(math.hypot(x, z)) + 0.022, z)) for x, z in h]
        N = [(c - Vector((v.x, 0, v.z))).normalized() for v in V]
        F = []
        for i in range(n):
            f = (i, (i + 1) % n, (i + 1) % n + n, i + n)
            q = (V[f[1]] - V[f[0]]).cross(V[f[2]] - V[f[0]])
            F.append(f if q.dot(N[i]) > 0 else tuple(reversed(f)))
        S.add(g, "alloy", V, F, N)
    lathe(S, g, "black", [(0.0005, face + 0.03), (0.23, face + 0.03)], 32)
    hub = cone(0.088)
    if dual:
        lathe(S, g, "alloy", [(0.090, hub + 0.002), (0.086, hub - 0.055), (0.074, hub - 0.070), (0.040, hub - 0.078), (0.0005, hub - 0.079)], 36, sharp=40)
    else:
        lathe(S, g, "alloy", [(0.090, hub + 0.002), (0.084, hub - 0.030), (0.066, hub - 0.044), (0.035, hub - 0.050), (0.0005, hub - 0.051)], 36, sharp=40)
    for k in range(10):
        a = 2 * math.pi * (k + 0.5) / 10
        M = Matrix.Translation((0.118 * math.cos(a), cone(0.118), 0.118 * math.sin(a)))
        lathe(S, g, "chrome", [(0.0145, 0.0), (0.0145, -0.016), (0.0115, -0.024), (0.006, -0.032), (0.0004, -0.033)], 6, M, sharp=20)
    return S.build(mats)[g]


def main():
    who, out = sys.argv[1], os.path.abspath(sys.argv[2])
    os.makedirs(out, exist_ok=True)
    shots = sys.argv[sys.argv.index("--shots") + 1] if "--shots" in sys.argv else None
    fonts_dir = os.path.abspath(sys.argv[sys.argv.index("--fonts") + 1]) if "--fonts" in sys.argv else os.path.join(HERE, "fonts")
    views = sys.argv[sys.argv.index("--views") + 1].split(",") if "--views" in sys.argv else ["hero"]
    for cid in (STYLE if who == "all" else [who]):
        mats = reset()
        fonts = {"display": bpy.data.fonts.load(os.path.join(fonts_dir, "figtree-display.ttf")), "sans": bpy.data.fonts.load(os.path.join(fonts_dir, "figtree-sans.ttf"))}
        co = Coach(cid, mats, fonts)
        root = co.finish()
        sc = bpy.context.scene
        kids = root.children_recursive
        tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in kids if o.type == "MESH")
        print(cid, "triangles", tris, "meshes", sum(o.type == "MESH" for o in kids))
        export(os.path.join(out, f"{cid}.glb"), [root])
        json.dump(co.meta, open(os.path.join(out, f"{cid}.json"), "w"), indent=1)
        # wheels, placed for the .blend file and the stills
        paints = {"dusk": (0.024, 0.030, 0.037), "midnight": (0.006, 0.018, 0.060), "dawn": (0.84, 0.86, 0.88)}
        b = next(n for n in mats["paint"].node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        b.inputs["Base Color"].default_value = (*paints[cid], 1)
        fw, rw = wheel_objects(mats, False), wheel_objects(mats, True)
        for i, x in enumerate(co.ax):
            for side in (-1, 1):
                for o in (fw if i == 0 else rw):
                    w = o.copy()
                    w.location = (x, side * (co.B.w(0.6) - 0.165), co.zw)
                    w.rotation_euler = (0, 0, 0 if side < 0 else math.pi)
                    w.parent = root
                    sc.collection.objects.link(w)
        for o in fw + rw:
            bpy.data.objects.remove(o)
        if shots:
            studio(sc, samples=18, res=(1120, 640))
            L, H, x0 = co.d["L"], co.d["H"], co.x0
            fl = co.d["floor"]
            V = {
                "hero": ((x0 - 7.5, -13.5, 2.3), (x0 + L * 0.42, 0, 1.75), 42),
                "side": ((0, -26, 1.9), (0, 0, 1.9), 55),
                "front": ((x0 - 9, -3.6, 1.7), (x0 + 0.6, -0.1, 1.75), 60),
                "rear": ((x0 + L + 8, -9.5, 2.4), (x0 + L * 0.72, 0, 1.7), 45),
                "lamp": ((x0 - 2.3, -2.7, 1.1), (x0 + 0.5, -0.75, 0.95), 50),
                "door": ((x0 + 1.4, -4.6, 1.75), (x0 + 1.5, 0, 1.75), 32),
                "aisle": ((x0 + 2.2, -co.d["aisle"], fl + 1.55), (x0 + 9, -co.d["aisle"], fl + 1.2), 18),
                "cockpit": ((x0 + 3.3, -co.d["aisle"] - 0.05, fl + 1.5), (x0 + 0.6, 0.2, fl + 0.6), 18),
                "wheel": ((co.ax[0] - 0.6, -3.2, 0.9), (co.ax[0], -1.1, 0.6), 50),
            }
            for v in views:
                eye, tgt, lens = V[v]
                shoot(sc, os.path.join(shots, f"{cid}-{v}.png"), eye, tgt, lens)
        if "--blend" in sys.argv:
            d = sys.argv[sys.argv.index("--blend") + 1]
            bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.abspath(d), f"{cid}.blend"), compress=True)


if __name__ == "__main__":
    main()
