"""Modelling toolkit for the Nightway coaches.

A coach body is one smooth analytic surface. Every panel, window, lamp and shut line is a polygon
drawn in that surface's own coordinates (p along the perimeter, v up the side and over the
shoulder), triangulated, then lifted to 3D with exact normals. That is what keeps reflections clean
across panel gaps.

Axes: nose at -X, tail at +X, door side -Y, up +Z. Units are metres.
"""
import math
import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.geometry import delaunay_2d_cdt


# ---------------------------------------------------------------- curves

class Spline:
    """Natural cubic spline, clamped to its end values outside the range."""

    def __init__(self, pts):
        x = np.array([p[0] for p in pts], float)
        y = np.array([p[1] for p in pts], float)
        n = len(x)
        h = np.diff(x)
        A = np.eye(n)
        r = np.zeros(n)
        for i in range(1, n - 1):
            A[i, i - 1], A[i, i], A[i, i + 1] = h[i - 1], 2 * (h[i - 1] + h[i]), h[i]
            r[i] = 6 * ((y[i + 1] - y[i]) / h[i] - (y[i] - y[i - 1]) / h[i - 1])
        self.x, self.y, self.h, self.m = x, y, h, np.linalg.solve(A, r)

    def __call__(self, t):
        t = min(max(t, self.x[0]), self.x[-1])
        i = int(min(max(np.searchsorted(self.x, t) - 1, 0), len(self.h) - 1))
        h, a, b = self.h[i], self.x[i + 1] - t, t - self.x[i]
        m0, m1, y0, y1 = self.m[i], self.m[i + 1], self.y[i], self.y[i + 1]
        return (m0 * a ** 3 + m1 * b ** 3) / (6 * h) + (y0 / h - m0 * h / 6) * a + (y1 / h - m1 * h / 6) * b


def smooth(a, b, t):
    k = min(max((t - a) / (b - a), 0.0), 1.0)
    return k * k * (3 - 2 * k)


# ---------------------------------------------------------------- mesh store

class Store:
    """Collects raw geometry by (group, material), then writes one Blender object for each."""

    def __init__(self):
        self.parts = {}

    def add(self, group, mat, V, F, N):
        """N holds one normal per vertex, or per face corner when it is a list of lists."""
        part = self.parts.setdefault((group, mat), {"V": [], "F": [], "C": []})
        o = len(part["V"])
        part["V"].extend(tuple(map(float, v)) for v in V)
        per_corner = len(N) and isinstance(N[0], list)
        for fi, f in enumerate(F):
            part["F"].append(tuple(i + o for i in f))
            part["C"].extend(N[fi] if per_corner else [N[i] for i in f])

    def add_mesh(self, group, mat, me, M=None):
        M = M or Matrix()
        R = M.to_3x3().inverted_safe().transposed()
        flip = M.to_3x3().determinant() < 0
        V = [M @ v.co for v in me.vertices]
        cn = [Vector(c.vector) for c in me.corner_normals]
        F, N = [], []
        for p in me.polygons:
            idx, li = list(p.vertices), list(p.loop_indices)
            if flip:
                idx.reverse()
                li.reverse()
            F.append(idx)
            N.append([(R @ cn[l]).normalized() for l in li])
        self.add(group, mat, V, F, N)

    def build(self, mats, uv_scale=1.0):
        out = {}
        for (group, mat), d in self.parts.items():
            me = bpy.data.meshes.new(f"{group}.{mat}")
            me.from_pydata(d["V"], [], d["F"])
            uv = me.uv_layers.new(name="UVMap")
            for poly in me.polygons:
                n = poly.normal
                ax = max(range(3), key=lambda k: abs(n[k]))
                for li in poly.loop_indices:
                    c = me.vertices[me.loops[li].vertex_index].co
                    q = (c.y, c.z) if ax == 0 else (c.x, c.z) if ax == 1 else (c.x, c.y)
                    uv.data[li].uv = (q[0] * uv_scale, q[1] * uv_scale)
            me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
            me.normals_split_custom_set([Vector(c) for c in d["C"]])
            me.materials.append(mats[mat])
            ob = bpy.data.objects.new(f"{group}.{mat}", me)
            bpy.context.scene.collection.objects.link(ob)
            out.setdefault(group, []).append(ob)
        return out


def evaluated(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    return bpy.data.meshes.new_from_object(ob.evaluated_get(dg), depsgraph=dg)


def rbox(store, group, mat, size, loc, r=0.02, seg=3, rot=(0, 0, 0), M=None, taper=None):
    """A box with rounded edges. taper = (sx, sy) scales the top face."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        if taper and v.co.z > 0:
            v.co.x *= taper[0]
            v.co.y *= taper[1]
    r = min(r, min(size) * 0.49)
    me = bpy.data.meshes.new("t")
    if r > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=r, segments=seg, profile=0.5, affect="EDGES")
    bm.to_mesh(me)
    bm.free()
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    ob = bpy.data.objects.new("t", me)
    bpy.context.scene.collection.objects.link(ob)
    mod = ob.modifiers.new("w", "WEIGHTED_NORMAL")
    mod.keep_sharp = False
    mod.weight = 100
    T = Matrix.Translation(loc) @ Matrix.Rotation(rot[2], 4, "Z") @ Matrix.Rotation(rot[1], 4, "Y") @ Matrix.Rotation(rot[0], 4, "X")
    bpy.context.view_layer.update()
    store.add_mesh(group, mat, evaluated(ob), (M or Matrix()) @ T)
    bpy.data.objects.remove(ob)


def lathe(store, group, mat, profile, seg=48, M=None, closed=False, sharp=35):
    """Turn a (radius, y) profile round the Y axis. Corners sharper than `sharp` degrees stay crisp."""
    P = [Vector((r, y)) for r, y in profile]
    n = len(P)
    spans = n if closed else n - 1
    V, F, N = [], [], []

    def seg_n(i):
        d = (P[(i + 1) % n] - P[i % n]).normalized()
        return Vector((d.y, -d.x))

    for i in range(spans):
        a, b = P[i], P[(i + 1) % n]
        n0 = seg_n(i)
        na = nb = n0
        if closed or i > 0:
            m = seg_n((i - 1) % n)
            if m.angle(n0, 0) < math.radians(sharp):
                na = (m + n0).normalized()
        if closed or i < spans - 1:
            m = seg_n((i + 1) % n)
            if m.angle(n0, 0) < math.radians(sharp):
                nb = (m + n0).normalized()
        o = len(V)
        for k in range(seg + 1):
            t = 2 * math.pi * k / seg
            c, s = math.cos(t), math.sin(t)
            V += [(a.x * c, a.y, a.x * s), (b.x * c, b.y, b.x * s)]
            N += [Vector((na.x * c, na.y, na.x * s)), Vector((nb.x * c, nb.y, nb.x * s))]
        for k in range(seg):
            q = o + 2 * k
            F.append((q, q + 1, q + 3, q + 2))
    if M:
        R = M.to_3x3()
        V = [M @ Vector(v) for v in V]
        N = [(R @ v).normalized() for v in N]
    F2 = []
    for f in F:
        a, b, c = (Vector(V[i]) for i in f[:3])
        g = (b - a).cross(c - a)
        if g.length < 1e-12:
            a, b, c = (Vector(V[f[i]]) for i in (1, 2, 3))
            g = (b - a).cross(c - a)
        F2.append(f if g.dot(N[f[0]] + N[f[2]]) >= 0 else tuple(reversed(f)))
    store.add(group, mat, V, F2, N)


def tube(store, group, mat, pts, r, seg=8, cap=True, M=None, flat=1.0):
    """Sweep a round (or flattened) section along points."""
    P = [Vector(p) for p in pts]
    if M:
        P = [M @ p for p in P]
    n = len(P)
    T = [(P[min(i + 1, n - 1)] - P[max(i - 1, 0)]).normalized() for i in range(n)]
    up = Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0))
    V, F, N = [], [], []
    for i in range(n):
        side = T[i].cross(up).normalized()
        up = side.cross(T[i]).normalized()
        rr = r(i / (n - 1)) if callable(r) else r
        for k in range(seg):
            a = 2 * math.pi * k / seg
            d = side * math.cos(a) + up * math.sin(a) * flat
            V.append(P[i] + d * rr)
            N.append(d.normalized())
    for i in range(n - 1):
        for k in range(seg):
            a, b = i * seg + k, i * seg + (k + 1) % seg
            F.append((a, b, b + seg, a + seg))
    if cap:
        for i, s in ((0, -1), (n - 1, 1)):
            o = len(V)
            V += [V[i * seg + k] for k in range(seg)]
            N += [T[i] * s] * seg
            F.append(tuple(range(o, o + seg)) if s > 0 else tuple(reversed(range(o, o + seg))))
    a, b, c = (V[i] for i in F[0][:3])
    if (b - a).cross(c - a).dot(N[F[0][0]] + N[F[0][2]]) < 0:
        F = [tuple(reversed(f)) for f in F]
    store.add(group, mat, V, F, N)


def prism(store, group, mat, poly, axis, a, b):
    """Extrude a flat polygon between two planes. axis 0 takes (y, z) points, axis 2 takes (x, y)."""
    def at(p, t):
        return Vector((t, p[0], p[1])) if axis == 0 else Vector((p[0], p[1], t))
    n = len(poly)
    c = sum((at(p, 0) for p in poly), Vector()) / n
    e = Vector((1, 0, 0)) if axis == 0 else Vector((0, 0, 1))
    V, F, N = [], [], []
    for t, s in ((a, -1), (b, 1)):
        o = len(V)
        V += [at(p, t) for p in poly]
        N += [e * s] * n
        f = tuple(range(o, o + n))
        g = (V[f[1]] - V[f[0]]).cross(V[f[2]] - V[f[1]])
        F.append(f if g.dot(e * s) > 0 else tuple(reversed(f)))
    for i in range(n):
        p, q = poly[i], poly[(i + 1) % n]
        d = at(q, 0) - at(p, 0)
        m = d.cross(e).normalized()
        if m.dot((at(p, 0) + at(q, 0)) / 2 - c) < 0:
            m = -m
        o = len(V)
        V += [at(p, a), at(q, a), at(q, b), at(p, b)]
        N += [m] * 4
        f = (o, o + 1, o + 2, o + 3)
        g = (V[o + 1] - V[o]).cross(V[o + 2] - V[o])
        F.append(f if g.dot(m) > 0 else tuple(reversed(f)))
    store.add(group, mat, V, F, N)


def text_mesh(store, group, mat, body, font, size, M, extrude=0.004, bevel=0.0, spacing=1.0):
    cu = bpy.data.curves.new("txt", "FONT")
    cu.body, cu.size, cu.extrude, cu.bevel_depth = body, size, extrude, bevel
    cu.align_x, cu.align_y, cu.space_character = "CENTER", "CENTER", spacing
    cu.resolution_u = 4
    if font:
        cu.font = font
    ob = bpy.data.objects.new("txt", cu)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.update()
    store.add_mesh(group, mat, evaluated(ob), M)
    bpy.data.objects.remove(ob)


# ---------------------------------------------------------------- 2D polygons

def densify(poly, step):
    out = []
    for i, a in enumerate(poly):
        b = poly[(i + 1) % len(poly)]
        k = max(1, int(math.ceil(math.dist(a, b) / step)))
        out += [(a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k) for j in range(k)]
    return out


def area(poly):
    return 0.5 * sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(poly, poly[1:] + poly[:1]))


def ccw(poly):
    return poly if area(poly) > 0 else poly[::-1]


def offset(poly, d):
    """Grow (+) or shrink (-) a counter-clockwise polygon with mitred corners."""
    out, n = [], len(poly)
    for i in range(n):
        a, b, c = Vector(poly[i - 1]), Vector(poly[i]), Vector(poly[(i + 1) % n])
        e0, e1 = (b - a), (c - b)
        if e0.length < 1e-9 or e1.length < 1e-9:
            out.append(tuple(b))
            continue
        e0.normalize()
        e1.normalize()
        n0, n1 = Vector((e0.y, -e0.x)), Vector((e1.y, -e1.x))
        m = n0 + n1
        if m.length < 1e-6:
            m = n0.copy()
        m.normalize()
        out.append(tuple(b + m * (d / max(m.dot(n0), 0.4))))
    return out


def rrect(x0, x1, y0, y1, r, seg=6):
    r = min(r, (x1 - x0) / 2 - 1e-4, (y1 - y0) / 2 - 1e-4)
    if r <= 0:
        return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    out = []
    for cx, cy, a0 in ((x1 - r, y0 + r, -90), (x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180)):
        for k in range(seg + 1):
            t = math.radians(a0 + 90 * k / seg)
            out.append((cx + r * math.cos(t), cy + r * math.sin(t)))
    return out


def round_poly(poly, r, seg=5):
    """Fillet the corners of any polygon. r may be one number or one per corner."""
    out, n = [], len(poly)
    for i in range(n):
        rr = r[i] if isinstance(r, (list, tuple)) else r
        a, b, c = Vector(poly[i - 1]), Vector(poly[i]), Vector(poly[(i + 1) % n])
        u, w = (a - b), (c - b)
        ang = u.angle(w, math.pi)
        if rr <= 0 or ang > math.radians(172):
            out.append(tuple(b))
            continue
        t = min(rr / math.tan(ang / 2), u.length * 0.48, w.length * 0.48)
        u.normalize()
        w.normalize()
        p, q = b + u * t, b + w * t
        for k in range(seg + 1):
            s = k / seg
            out.append(tuple(p * (1 - s) ** 2 + b * 2 * s * (1 - s) + q * s * s))
    return out


def inside(poly, X, Y):
    r = np.zeros(X.shape, bool)
    n = len(poly)
    for i in range(n):
        (x0, y0), (x1, y1) = poly[i], poly[(i + 1) % n]
        if y0 == y1:
            continue
        hit = ((y0 > Y) != (y1 > Y)) & (X < (x1 - x0) * (Y - y0) / (y1 - y0) + x0)
        r ^= hit
    return r


def edge_dist(poly, X, Y):
    d = np.full(X.shape, 1e9)
    n = len(poly)
    for i in range(n):
        (x0, y0), (x1, y1) = poly[i], poly[(i + 1) % n]
        dx, dy = x1 - x0, y1 - y0
        L = dx * dx + dy * dy
        if L < 1e-14:
            continue
        t = np.clip(((X - x0) * dx + (Y - y0) * dy) / L, 0, 1)
        d = np.minimum(d, np.hypot(X - x0 - t * dx, Y - y0 - t * dy))
    return d


def triangulate(outer, holes, dx, dy):
    pts = [Vector(p) for p in outer]
    edges = [(i, (i + 1) % len(outer)) for i in range(len(outer))]
    for h in holes:
        o = len(pts)
        pts += [Vector(p) for p in h]
        edges += [(o + i, o + (i + 1) % len(h)) for i in range(len(h))]
    xs, ys = [p[0] for p in outer], [p[1] for p in outer]
    nx = max(1, int(round((max(xs) - min(xs)) / dx)))
    ny = max(1, int(round((max(ys) - min(ys)) / dy)))
    X, Y = np.meshgrid(np.linspace(min(xs), max(xs), nx + 1), np.linspace(min(ys), max(ys), ny + 1))
    X, Y = X.ravel(), Y.ravel()
    ok = inside(outer, X, Y) & (edge_dist(outer, X, Y) > min(dx, dy) * 0.45)
    for h in holes:
        ok &= ~inside(h, X, Y) & (edge_dist(h, X, Y) > min(dx, dy) * 0.45)
    pts += [Vector((x, y)) for x, y in zip(X[ok], Y[ok])]
    v, _, f, _, _, _ = delaunay_2d_cdt(pts, edges, [], 1, 1e-7)
    if not f:
        return [], []
    cx = np.array([sum(v[i].x for i in t) / len(t) for t in f])
    cy = np.array([sum(v[i].y for i in t) / len(t) for t in f])
    keep = inside(outer, cx, cy)
    for h in holes:
        keep &= ~inside(h, cx, cy)
    F = []
    for t, k in zip(f, keep):
        if k:
            a = area([tuple(v[i]) for i in t])
            if abs(a) > 1e-9:
                F.append(tuple(t) if a > 0 else tuple(reversed(t)))
    return [tuple(p) for p in v], F


# ---------------------------------------------------------------- the body surface

class Body:
    """Rounded plan outline at every height, closed by a soft shoulder and a crowned roof."""

    def __init__(self, L, W, H, zs, front, rear, nose, tail, side, nf, nr, shoulder=0.30, brow=1.7, m=2.35, crown=0.035):
        self.L, self.W, self.H, self.zs = L, W, H, zs
        self.xf, self.xr = -L / 2 + front, L / 2 - rear
        self.front, self.rear = front, rear
        self.nose, self.tail, self.w = Spline(nose), Spline(tail), Spline(side)
        self.nf, self.nr, self.R, self.brow, self.m, self.crown = nf, nr, shoulder, brow, m, crown
        self.slope = (self.w(zs) - self.w(zs - 0.05)) / 0.05
        self.tf, self.Af = self._table(front - self.nose(1.4), W / 2, nf)
        self.tr, self.Ar = self._table(rear - self.tail(1.4), W / 2, nr)
        self.Lsh = 0.5 * math.pi * 0.5 * (shoulder + (H - zs))
        self.pf = self.xf - self.Af        # centre line of the nose
        self.pr = self.xr + self.Ar        # centre line of the tail

    @staticmethod
    def _table(ax, ay, n):
        th = np.linspace(0, math.pi / 2, 1601)
        x, y = ax * np.sin(th) ** (2 / n), ay * np.cos(th) ** (2 / n)
        s = np.concatenate([[0], np.cumsum(np.hypot(np.diff(x), np.diff(y)))])
        return (s / s[-1], th), float(s[-1])

    def p_at(self, d):
        """Perimeter coordinate of the point d metres behind the nose tip, on the flank."""
        x = -self.L / 2 + d
        if x >= self.xf:
            return x
        lo, hi = self.pf, self.xf
        for _ in range(40):
            mid = (lo + hi) / 2
            if self.at(mid, 1.4).x < x:
                lo = mid
            else:
                hi = mid
        return (lo + hi) / 2

    def at(self, p, v, out=0.0):
        p_in, side = p, -1.0
        if p < self.pf:
            p, side = 2 * self.pf - p, 1.0
        elif p > self.pr:
            p, side = 2 * self.pr - p, 1.0
        z = min(v, self.zs)
        w, nose, tail = self.w(z), self.nose(z), self.tail(z)
        if v > self.zs:
            q = min((v - self.zs) / self.Lsh, 1.0) * math.pi / 2
            d = self.R * (1 - max(math.cos(q), 0) ** (2 / self.m))
            up = (self.H - self.zs) * math.sin(q) ** (2 / self.m)
            z = self.zs + up
            lean = self.slope * up * 0.5
            w, nose, tail = w - d + lean, nose + d * self.brow - lean, tail + d * 1.15 - lean
        if p < self.xf:
            t = (self.xf - p) / self.Af
            th = float(np.interp(t, *self.tf))
            c, s = max(math.cos(th), 0.0), math.sin(th)
            x, y = self.xf - (self.front - nose) * s ** (2 / self.nf), w * c ** (2 / self.nf)
        elif p > self.xr:
            t = (p - self.xr) / self.Ar
            th = float(np.interp(t, *self.tr))
            c, s = max(math.cos(th), 0.0), math.sin(th)
            x, y = self.xr + (self.rear - tail) * s ** (2 / self.nr), w * c ** (2 / self.nr)
        else:
            x, y = p, w
        P = Vector((x, side * y, z))
        return P + self.normal(p_in, v) * out if out else P

    def normal(self, p, v):
        e = 0.012
        v0, v1 = v - e, min(v + e, self.zs + self.Lsh)
        dp = self.at(p + e, v) - self.at(p - e, v)
        dv = self.at(p, v1) - self.at(p, v0)
        n = dp.cross(dv)
        if n.length < 1e-10:
            return Vector((0, 0, 1))
        return n.normalized()

    # ---- trimmed panels

    def panel(self, store, group, mat, poly, holes=(), out=0.0, thick=0.02, bevel=0.004, gap=0.0,
              res=(0.3, 0.12), edge=0.09, mirror=False, inward=False, both=False, hole_thick=None):
        """Lift a polygon in (p, v) onto the body as a solid panel with softly rounded edges."""
        if both:
            for m in (False, True):
                self.panel(store, group, mat, poly, holes, out, thick, bevel, gap, res, edge, m, inward, False, hole_thick)
            return
        outer = ccw([tuple(q) for q in poly])
        if gap:
            outer = offset(outer, -gap)
        outer = densify(outer, edge)
        holes = [densify(ccw([tuple(q) for q in h]), edge) for h in holes]
        face_o = offset(outer, -bevel) if bevel else outer
        face_h = [offset(h, bevel) if bevel else h for h in holes]
        P2, F = triangulate(face_o, face_h, *res)
        if not F:
            print("  empty panel", group, mat)
            return
        flip = -1.0 if inward else 1.0
        V = [self.at(p, v, out) for p, v in P2]
        N = [self.normal(p, v) * flip for p, v in P2]
        T = [tuple(reversed(f)) if inward else f for f in F]

        def rim(loop, inner, depth, ccw_out):
            n = len(loop)
            o = len(V)
            for (p, v), (pi, vi) in zip(loop, inner):
                nn = self.normal(p, v)
                a, b = self.at(pi, vi, out), self.at(p, v, out)
                s = (b - a)
                s = (s - nn * s.dot(nn))
                s = s.normalized() if s.length > 1e-9 else nn
                fn = nn * flip
                V.extend([a, b - fn * bevel, b - fn * depth])
                N.extend([fn, (s + fn * 0.35).normalized(), s])
            for i in range(n):
                j = (i + 1) % n
                for k in (0, 1):
                    q = (o + 3 * i + k, o + 3 * j + k, o + 3 * j + k + 1, o + 3 * i + k + 1)
                    T.append(q if ccw_out != inward else tuple(reversed(q)))

        if thick:
            src = face_o if bevel else offset(outer, -1e-4)
            rim(outer, src, thick, False)
            for h, fh in zip(holes, face_h):
                src = fh if bevel else offset(h, 1e-4)
                rim(h, src, hole_thick or thick, True)
        if mirror:
            V = [Vector((v.x, -v.y, v.z)) for v in V]
            N = [Vector((n.x, -n.y, n.z)) for n in N]
            T = [tuple(reversed(f)) for f in T]
        # settle winding against the normals, so culling never bites
        F2 = []
        for f in T:
            g = (V[f[1]] - V[f[0]]).cross(V[f[2]] - V[f[0]])
            if g.length < 1e-12 and len(f) == 4:
                g = (V[f[2]] - V[f[1]]).cross(V[f[3]] - V[f[1]])
            F2.append(f if g.dot(N[f[0]] + N[f[1]] + N[f[2]]) >= 0 else tuple(reversed(f)))
        store.add(group, mat, V, F2, N)

    def grid(self, store, group, mat, ps, lo, hi, rows, mirror=False):
        """A structured patch between two curves v = lo(p) and v = hi(p), for the big smooth areas."""
        V, N, F = [], [], []
        for p in ps:
            a, b = lo(p), hi(p)
            for k in range(rows + 1):
                v = a + (b - a) * k / rows
                q, n = self.at(p, v), self.normal(p, v)
                V.append(Vector((q.x, -q.y, q.z)) if mirror else q)
                N.append(Vector((n.x, -n.y, n.z)) if mirror else n)
        w = rows + 1
        for i in range(len(ps) - 1):
            for k in range(rows):
                f = (i * w + k, (i + 1) * w + k, (i + 1) * w + k + 1, i * w + k + 1)
                g = (V[f[2]] - V[f[0]]).cross(V[f[3]] - V[f[1]])
                if g.length < 1e-10:
                    continue
                F.append(f if g.dot(N[f[0]] + N[f[2]]) > 0 else tuple(reversed(f)))
        store.add(group, mat, V, F, N)

    def roof(self, store, group, mat, x0=None, x1=None, out=0.0, inward=False, step=0.18, across=12, p0=None, p1=None):
        """The crowned cap that joins the two shoulders."""
        top = self.zs + self.Lsh
        p0 = self.pf if p0 is None else p0
        p1 = self.pr if p1 is None else p1
        ps = sorted(set([p0] + list(np.linspace(p0, min(self.xf, p1), 22)) + list(np.arange(max(self.xf, p0), min(self.xr, p1), step * 2)) + list(np.linspace(max(self.xr, p0), p1, 12)) + [p1]))
        V, F = [], []
        for p in ps:
            a = self.at(p, top)
            for k in range(across + 1):
                u = -1 + 2 * k / across
                y = -a.y * u
                V.append(Vector((a.x, -y, a.z + out + self.crown * (1 - u * u) * min(1, abs(a.y) / (self.W * 0.3)) )))
        w = across + 1
        for i in range(len(ps) - 1):
            for k in range(across):
                q = (i * w + k, (i + 1) * w + k, (i + 1) * w + k + 1, i * w + k + 1)
                F.append(q)
        N = [Vector((0, 0, 0)) for _ in V]
        G = []
        for f in F:
            g = (V[f[2]] - V[f[0]]).cross(V[f[3]] - V[f[1]])
            if g.length < 1e-10:
                continue
            if g.z < 0:
                f, g = tuple(reversed(f)), -g
            G.append(f)
            for i in f:
                N[i] += g
        N = [n.normalized() if n.length > 0 else Vector((0, 0, 1)) for n in N]
        if inward:
            N, G = [-n for n in N], [tuple(reversed(f)) for f in G]
        store.add(group, mat, V, G, N)


# ---------------------------------------------------------------- scene, materials, render, export

MATS = {
    # name: base colour, metallic, roughness, emission strength, alpha
    "paint": ((0.02, 0.10, 0.07), 0.55, 0.28, 0, 1), "gloss": ((0.006, 0.006, 0.007), 0.0, 0.08, 0, 1),
    "glass": ((0.03, 0.04, 0.04), 0.0, 0.03, 0, 0.35), "chrome": ((0.8, 0.8, 0.8), 1.0, 0.12, 0, 1),
    "trim": ((0.78, 0.55, 0.26), 1.0, 0.22, 0, 1), "black": ((0.015, 0.015, 0.016), 0.0, 0.55, 0, 1),
    "rubber": ((0.02, 0.02, 0.02), 0.0, 0.85, 0, 1), "alloy": ((0.62, 0.63, 0.65), 1.0, 0.28, 0, 1),
    "liner": ((0.62, 0.57, 0.50), 0.0, 0.7, 0, 1), "floor": ((0.23, 0.13, 0.07), 0.0, 0.45, 0, 1),
    "wood": ((0.16, 0.075, 0.035), 0.0, 0.35, 0, 1), "fabric": ((0.05, 0.16, 0.12), 0.0, 0.9, 0, 1),
    "accent": ((0.75, 0.52, 0.25), 0.0, 0.8, 0, 1), "linen": ((0.80, 0.77, 0.70), 0.0, 0.9, 0, 1),
    "leather": ((0.05, 0.045, 0.04), 0.0, 0.5, 0, 1), "head": ((1.0, 0.96, 0.88), 0.0, 0.3, 12, 1),
    "drl": ((1.0, 0.97, 0.92), 0.0, 0.3, 18, 1), "tail": ((1.0, 0.03, 0.02), 0.0, 0.3, 6, 1),
    "amber": ((1.0, 0.36, 0.04), 0.0, 0.3, 4, 1), "ambient": ((1.0, 0.72, 0.42), 0.0, 0.4, 5, 1),
    "screen": ((0.02, 0.03, 0.03), 0.0, 0.2, 0, 1), "board": ((1.0, 0.55, 0.10), 0.0, 0.4, 2, 1),
    "plate": ((0.85, 0.60, 0.05), 0.0, 0.5, 0, 1), "status": ((0.3, 0.9, 0.6), 0.0, 0.4, 2, 1),
    "tile": ((0.3, 0.9, 0.6), 0.0, 0.6, 1, 1), "under": ((0.01, 0.01, 0.01), 0.0, 0.9, 0, 1),
}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return make_materials()


def make_materials():
    out = {}
    for name, (col, metal, rough, emit, alpha) in MATS.items():
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        b.inputs["Base Color"].default_value = (*col, 1)
        b.inputs["Metallic"].default_value = metal
        b.inputs["Roughness"].default_value = rough
        b.inputs["Alpha"].default_value = alpha
        if name == "paint":
            b.inputs["Coat Weight"].default_value = 1.0
            b.inputs["Coat Roughness"].default_value = 0.04
        if emit:
            b.inputs["Emission Color"].default_value = (*col, 1)
            b.inputs["Emission Strength"].default_value = emit
        out[name] = m
    return out


def use_gpu(scene):
    prefs = bpy.context.preferences.addons["cycles"].preferences
    try:
        prefs.compute_device_type = "OPTIX"
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == "OPTIX"
        scene.cycles.device = "GPU"
    except Exception as e:
        print("GPU not used:", e)


def studio(scene, samples=48, res=(1400, 800), dusk=False):
    scene.render.engine = "CYCLES"
    use_gpu(scene)
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = res
    scene.view_settings.view_transform = "AgX"
    w = bpy.data.worlds.new("w")
    scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
    tc, sep, ramp = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeSeparateXYZ"), nt.nodes.new("ShaderNodeValToRGB")
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])
    nt.links.new(sep.outputs["Z"], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], bg.inputs[0])
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.0, (1.0, 0.72, 0.5, 1)
    e[1].position, e[1].color = 0.6, (0.10, 0.17, 0.26, 1)
    bg.inputs[1].default_value = 0.8
    me = bpy.data.meshes.new("g")
    me.from_pydata([(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [], [(0, 1, 2, 3)])
    g = bpy.data.objects.new("_ground", me)
    m = bpy.data.materials.new("_ground")
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (0.05, 0.05, 0.055, 1)
    b.inputs["Roughness"].default_value = 0.35
    me.materials.append(m)
    scene.collection.objects.link(g)
    for loc, size, power, col in (((-9, -11, 9), 7, 1700, (1, 0.93, 0.84)), ((8, -9, 7), 6, 700, (0.8, 0.9, 1)), ((0, 10, 6), 8, 900, (1, 0.75, 0.55))):
        l = bpy.data.lights.new("_a", "AREA")
        l.size, l.energy, l.color = size, power, col
        o = bpy.data.objects.new("_a", l)
        o.location = loc
        o.rotation_euler = (Vector((0, 0, 1.5)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(o)


def shoot(scene, path, eye, target, lens=50):
    cam = scene.camera
    if not cam:
        cam = bpy.data.objects.new("_cam", bpy.data.cameras.new("_cam"))
        scene.collection.objects.link(cam)
        scene.camera = cam
    cam.data.lens = lens
    cam.data.clip_start = 0.02
    cam.location = eye
    cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def export(path, objects):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
        for c in o.children_recursive:
            c.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True,
                              export_apply=False, export_animations=False, export_extras=True, export_cameras=False, export_lights=False)
