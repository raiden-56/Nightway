"""Renders the view round the coach yard: a Western Ghats ridge line at sunset, by moonlight and at dawn.
python blender/world.py <sunset|night|dawn> <out dir> [--width 6144] [--samples 48]
Writes <name>-view (a horizon strip for the backdrop) and <name>-env (a small full sphere for lighting) as EXR."""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402
from lib import use_gpu  # noqa: E402

SKY = {
    # sun: elevation and azimuth in degrees (0 = straight behind the coach, + = right of the picture)
    "sunset": dict(el=2.2, az=15, air=1.25, dust=3.2, ozone=1.6, haze=9500, mist=2.6, light=(1.0, 0.52, 0.24), power=3.2, cloud=0.70, lit=(1.0, 0.46, 0.26), shade=(0.42, 0.30, 0.38), cgain=1.9, towns=0.5),
    "night": dict(el=-3.4, az=-34, air=1.1, dust=1.6, ozone=3.0, haze=15000, mist=1.6, light=(0.55, 0.70, 1.0), power=0.10, cloud=0.64, lit=(0.70, 0.80, 1.0), shade=(0.20, 0.24, 0.36), cgain=1.3, towns=1.0),
    "dawn": dict(el=4.6, az=-24, air=1.4, dust=3.4, ozone=2.6, haze=5600, mist=6.0, light=(1.0, 0.66, 0.46), power=3.0, cloud=0.72, lit=(1.0, 0.62, 0.55), shade=(0.62, 0.50, 0.60), cgain=1.8, towns=0.15),
}


def perlin(x, y, seed):
    rng = np.random.default_rng(seed)
    perm = rng.permutation(512)
    ang = rng.uniform(0, 2 * np.pi, 512)
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
    xf, yf = x - xi, y - yi
    u, v = xf ** 3 * (xf * (xf * 6 - 15) + 10), yf ** 3 * (yf * (yf * 6 - 15) + 10)

    def g(i, j, dx, dy):
        a = ang[perm[(perm[(xi + i) & 511] + yi + j) & 511]]
        return np.cos(a) * dx + np.sin(a) * dy
    a = g(0, 0, xf, yf) * (1 - u) + g(1, 0, xf - 1, yf) * u
    b = g(0, 1, xf, yf - 1) * (1 - u) + g(1, 1, xf - 1, yf - 1) * u
    return (a * (1 - v) + b * v) * 1.5


def fbm(x, y, seed, octaves, ridged=False):
    s, a, f, n = 0, 1.0, 1.0, 0
    w = 1.0
    for o in range(octaves):
        v = perlin(x * f + o * 17.3, y * f - o * 9.1, seed + o)
        if ridged:
            v = (1 - np.abs(v)) ** 2 * w
            w = np.clip(v * 1.6, 0, 1)
        s = s + a * v
        n += a
        a *= 0.5
        f *= 2.03
    return s / n


EYE = 640.0


def terrain():
    na, nr = 2880, 460
    th = np.linspace(0, 2 * np.pi, na, endpoint=False)
    r = 260 * (46000 / 260) ** np.linspace(0, 1, nr)
    T, R = np.meshgrid(th, r)
    X, Y = R * np.sin(T), R * np.cos(T)          # angle 0 looks along +Y, away from the viewer's coach
    warp = fbm(X / 5200, Y / 5200, 3, 4) * 1800
    ridge = fbm((X + warp) / 6100, (Y - warp) / 6100, 11, 8, True)
    big = fbm(X / 15000 + 4, Y / 15000, 29, 3)
    h = 80 + 1050 * np.clip(ridge - 0.30, 0, 1) ** 1.25 * (1.05 + 0.9 * big)
    # Deccan basalt weathers into steps and flat tops
    step = 92.0
    k = h / step
    fr = k - np.floor(k)
    h = h * 0.38 + 0.62 * step * (np.floor(k) + np.clip((fr - 0.60) / 0.40, 0, 1) ** 1.3)
    h = np.minimum(h, 850 + 60 * big + 40 * fbm(X / 900, Y / 900, 41, 4))
    h += 26 * fbm(X / 420, Y / 420, 53, 6) + 9 * fbm(X / 90, Y / 90, 59, 4)
    # keep the valley open in front, and close the view behind with a wooded slope
    front = np.cos(T)
    lim = EYE - 26 - (R - 260) * 0.20
    near = np.clip((R - 1500) / 2600, 0, 1)
    h = np.where(R < 4100, np.minimum(h, lim * (1 - near) + (h + 0) * near), h)
    s = np.clip((-front - 0.05) / 0.5, 0, 1)
    back = EYE - 12 + 78 * np.clip((R - 260) / 420, 0, 1) + 34 * fbm(X / 260, Y / 260, 71, 5) + 13 * np.abs(fbm(X / 22, Y / 22, 73, 3))
    back = np.where(R > 900, back - (R - 900) * 0.25, back)
    h = np.maximum(h, back * s + h * (1 - s))
    h = h - R ** 2 / (2 * 6.371e6) * 0.86
    V = np.stack([X, Y, h], -1).reshape(-1, 3)
    i = np.arange((nr - 1) * na).reshape(nr - 1, na)
    j = np.roll(i, -1, 1)
    F = np.stack([i, j, j + na, i + na], -1).reshape(-1, 4)
    me = bpy.data.meshes.new("terrain")
    me.vertices.add(len(V))
    me.vertices.foreach_set("co", V.astype(np.float32).ravel())
    me.loops.add(F.size)
    me.loops.foreach_set("vertex_index", F.astype(np.int32).ravel())
    me.polygons.add(len(F))
    me.polygons.foreach_set("loop_start", np.arange(0, F.size, 4, dtype=np.int32))
    me.update(calc_edges=True)
    me.polygons.foreach_set("use_smooth", np.ones(len(F), bool))
    ob = bpy.data.objects.new("terrain", me)
    bpy.context.scene.collection.objects.link(ob)
    return ob, (T, R, h)


class Nodes:
    def __init__(self, tree):
        self.t = tree

    def n(self, kind, **kw):
        node = self.t.nodes.new(kind)
        for k, v in kw.items():
            setattr(node, k, v)
        return node

    def link(self, a, b):
        self.t.links.new(a, b)

    def math(self, op, a, b=0.0, c=0.0, clamp=False):
        m = self.n("ShaderNodeMath", operation=op, use_clamp=clamp)
        for s, v in zip(m.inputs, (a, b, c)):
            if isinstance(v, (int, float)):
                s.default_value = v
            else:
                self.link(v, s)
        return m.outputs[0]

    def mix(self, f, a, b, mode="MIX"):
        m = self.n("ShaderNodeMix", data_type="RGBA", blend_type=mode)
        for s, v in zip((m.inputs[0], m.inputs[6], m.inputs[7]), (f, a, b)):
            if isinstance(v, (int, float)):
                s.default_value = v
            elif isinstance(v, tuple):
                s.default_value = (*v, 1)
            else:
                self.link(v, s)
        return m.outputs[2]

    def sky(self, S, vec=None):
        s = self.n("ShaderNodeTexSky", sky_type="MULTIPLE_SCATTERING")
        s.sun_disc = False
        s.sun_elevation = math.radians(S["el"])
        s.sun_rotation = math.radians(S["az"])
        s.altitude = 650
        s.air_density = S["air"]
        for k in ("aerosol_density", "dust_density"):
            if hasattr(s, k):
                setattr(s, k, S["dust"])
                break
        s.ozone_density = S["ozone"]
        if vec is not None:
            self.link(vec, s.inputs[0])
        return s.outputs[0]


def sun_dir(S, el=None):
    e, a = math.radians(S["el"] if el is None else el), math.radians(S["az"])
    return Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e)))


def world(S):
    w = bpy.data.worlds.new("w")
    bpy.context.scene.world = w
    w.use_nodes = True
    g = Nodes(w.node_tree)
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    d = g.n("ShaderNodeTexCoord").outputs["Generated"]
    sep = g.n("ShaderNodeSeparateXYZ")
    g.link(d, sep.inputs[0])
    x, y, z = sep.outputs
    up = g.n("ShaderNodeCombineXYZ")
    g.link(x, up.inputs[0])
    g.link(y, up.inputs[1])
    g.link(g.math("MAXIMUM", z, 0.030), up.inputs[2])
    un = g.n("ShaderNodeVectorMath", operation="NORMALIZE")
    g.link(up.outputs[0], un.inputs[0])
    base = g.sky(S, un.outputs[0])
    # clouds on a flat ceiling, so they thin and stack up toward the horizon as real ones do
    den = g.math("ADD", g.math("MAXIMUM", z, 0.0), 0.075)
    com = g.n("ShaderNodeCombineXYZ")
    g.link(g.math("DIVIDE", x, den), com.inputs[0])
    g.link(g.math("MULTIPLY", g.math("DIVIDE", y, den), 1.55), com.inputs[1])

    def noise(scale, detail, rough, dist, off):
        mp = g.n("ShaderNodeMapping")
        mp.inputs["Location"].default_value = off
        g.link(com.outputs[0], mp.inputs[0])
        nn = g.n("ShaderNodeTexNoise")
        nn.inputs["Scale"].default_value = scale
        nn.inputs["Detail"].default_value = detail
        nn.inputs["Roughness"].default_value = rough
        nn.inputs["Distortion"].default_value = dist
        g.link(mp.outputs[0], nn.inputs["Vector"])
        return nn.outputs[0]
    n1 = noise(0.42, 12, 0.60, 0.55, (3.1, 1.7, 0.0))
    n2 = noise(1.9, 10, 0.66, 0.9, (9.0, 4.0, 2.0))
    cov = g.math("ADD", g.math("MULTIPLY", n1, 0.72), g.math("MULTIPLY", n2, 0.28))
    dens = g.math("MULTIPLY", g.math("SUBTRACT", cov, 1.0 - S["cloud"] + 0.055), 5.2, clamp=True)
    dens = g.math("POWER", dens, 1.35)
    fade = g.math("MULTIPLY", g.math("SUBTRACT", z, 0.012), 16.0, clamp=True)
    dens = g.math("MULTIPLY", g.math("MULTIPLY", dens, fade), 0.86)
    sd = sun_dir(S)
    dot = g.n("ShaderNodeVectorMath", operation="DOT_PRODUCT")
    g.link(d, dot.inputs[0])
    dot.inputs[1].default_value = sd
    near = g.math("POWER", g.math("MULTIPLY", g.math("ADD", dot.outputs["Value"], 1.0), 0.5, clamp=True), 3.0)
    thin = g.math("SUBTRACT", 1.0, g.math("MULTIPLY", dens, 0.75))
    tone = g.mix(g.math("MULTIPLY", near, thin, clamp=True), S["shade"], S["lit"])
    # light the cloud with the sky's own level so it can never look pasted on
    lum = g.n("ShaderNodeRGBToBW")
    g.link(base, lum.inputs[0])
    glow = g.n("ShaderNodeVectorMath", operation="SCALE")
    g.link(tone, glow.inputs[0])
    g.link(g.math("MULTIPLY", lum.outputs[0], S["cgain"] * 1.35), glow.inputs[3])
    col = g.mix(dens, base, glow.outputs[0])
    g.link(col, bg.inputs[0])
    bg.inputs[1].default_value = 1.0


def land(S):
    m = bpy.data.materials.new("land")
    m.use_nodes = True
    g = Nodes(m.node_tree)
    m.node_tree.nodes.clear()
    geo = g.n("ShaderNodeNewGeometry")
    sep = g.n("ShaderNodeSeparateXYZ")
    g.link(geo.outputs["Normal"], sep.inputs[0])
    pos = g.n("ShaderNodeSeparateXYZ")
    g.link(geo.outputs["Position"], pos.inputs[0])
    nt = g.n("ShaderNodeTexNoise")
    nt.inputs["Scale"].default_value = 0.012
    nt.inputs["Detail"].default_value = 9
    g.link(geo.outputs["Position"], nt.inputs["Vector"])
    green = g.mix(nt.outputs[0], (0.030, 0.042, 0.016), (0.105, 0.095, 0.040))
    flat = g.math("MULTIPLY", g.math("SUBTRACT", sep.outputs[2], 0.70), 5.0, clamp=True)
    col = g.mix(flat, (0.050, 0.034, 0.026), green)
    dif = g.n("ShaderNodeBsdfDiffuse")
    g.link(col, dif.inputs[0])
    # aerial perspective: fade to the sky's own horizon colour, thicker down in the valley
    inc = g.n("ShaderNodeSeparateXYZ")
    g.link(geo.outputs["Incoming"], inc.inputs[0])
    hv = g.n("ShaderNodeCombineXYZ")
    g.link(g.math("MULTIPLY", inc.outputs[0], -1.0), hv.inputs[0])
    g.link(g.math("MULTIPLY", inc.outputs[1], -1.0), hv.inputs[1])
    hv.inputs[2].default_value = 0.035
    nv = g.n("ShaderNodeVectorMath", operation="NORMALIZE")
    g.link(hv.outputs[0], nv.inputs[0])
    air = g.sky(S, nv.outputs[0])
    em = g.n("ShaderNodeEmission")
    g.link(air, em.inputs[0])
    em.inputs[1].default_value = 0.90
    dist = g.n("ShaderNodeCameraData").outputs["View Distance"]
    low = g.math("EXPONENT", g.math("DIVIDE", g.math("SUBTRACT", 160.0, pos.outputs[2]), 95.0))
    low = g.math("MINIMUM", low, 2.2)
    k = g.math("MULTIPLY", g.math("DIVIDE", dist, S["haze"]), g.math("ADD", 1.0, g.math("MULTIPLY", low, S["mist"])))
    f = g.math("SUBTRACT", 1.0, g.math("EXPONENT", g.math("MULTIPLY", k, -1.0)))
    mx = g.n("ShaderNodeMixShader")
    g.link(f, mx.inputs[0])
    g.link(dif.outputs[0], mx.inputs[1])
    g.link(em.outputs[0], mx.inputs[2])
    out = g.n("ShaderNodeOutputMaterial")
    g.link(mx.outputs[0], out.inputs[0])
    return m


def towns(S, field, level):
    T, R, H = field
    rng = np.random.default_rng(5)
    V, F = [], []
    centres = [(-0.55, 5200, 700), (-0.12, 8200, 1300), (0.30, 6100, 600), (0.62, 9800, 1500), (-0.95, 7800, 900), (0.02, 12500, 2200), (1.2, 7000, 800), (-1.5, 9000, 1000)]
    na, nr = T.shape[1], T.shape[0]
    for a, r, s in centres:
        for _ in range(230):
            x, y = r * math.sin(a) + rng.normal(0, s), r * math.cos(a) + rng.normal(0, s * 0.8)
            t, d = math.atan2(x, y) % (2 * math.pi), math.hypot(x, y)
            i = int(round(math.log(max(d, 261) / 260) / math.log(46000 / 260) * (nr - 1)))
            z = H[min(i, nr - 1), int(t / (2 * math.pi) * na) % na]
            if z > 420:
                continue
            q = d * 0.00055 * rng.uniform(0.6, 1.3)
            o = len(V)
            V += [(x - q, y, z + 8), (x + q, y, z + 8), (x + q, y, z + 8 + 2 * q), (x - q, y, z + 8 + 2 * q)]
            F.append((o, o + 1, o + 2, o + 3))
    me = bpy.data.meshes.new("towns")
    me.from_pydata(V, [], F)
    m = bpy.data.materials.new("towns")
    m.use_nodes = True
    m.node_tree.nodes.clear()
    e, out = m.node_tree.nodes.new("ShaderNodeEmission"), m.node_tree.nodes.new("ShaderNodeOutputMaterial")
    e.inputs[0].default_value = (1.0, 0.62, 0.28, 1)
    e.inputs[1].default_value = level
    m.node_tree.links.new(e.outputs[0], out.inputs[0])
    me.materials.append(m)
    ob = bpy.data.objects.new("towns", me)
    bpy.context.scene.collection.objects.link(ob)


def render(path, width, samples, lo, hi, denoise=True):
    """Equirectangular strip between two elevations, in degrees."""
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = width, width // 2
    sc.render.use_border = sc.render.use_crop_to_border = True
    sc.render.border_min_x, sc.render.border_max_x = 0, 1
    sc.render.border_min_y, sc.render.border_max_y = (lo + 90) / 180, (hi + 90) / 180
    sc.cycles.samples = samples
    sc.cycles.use_denoising = denoise
    sc.render.image_settings.file_format = "OPEN_EXR"
    sc.render.image_settings.color_depth = "32"
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def main():
    name, out = sys.argv[1], sys.argv[2]
    arg = lambda k, d: type(d)(sys.argv[sys.argv.index(k) + 1]) if k in sys.argv else d
    width, samples = arg("--width", 6144), arg("--samples", 40)
    S = SKY[name]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    use_gpu(sc)
    sc.cycles.max_bounces = 3
    world(S)
    ob, field = terrain()
    ob.data.materials.append(land(S))
    towns(S, field, {"sunset": 0.6, "night": 1.6, "dawn": 0.5}[name] * S["towns"])
    l = bpy.data.lights.new("sun", "SUN")
    l.energy, l.color, l.angle = S["power"], S["light"], math.radians(1.2)
    o = bpy.data.objects.new("sun", l)
    d = sun_dir(S, max(S["el"], 3.0) if name != "night" else 24)
    o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    sc.collection.objects.link(o)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "PANO"
    cam.data.panorama_type = "EQUIRECTANGULAR"
    cam.data.clip_end = 1e6
    cam.location = (0, 0, EYE)
    cam.rotation_euler = (math.pi / 2, 0, 0)     # centre of the strip looks along +Y
    sc.collection.objects.link(cam)
    sc.camera = cam
    render(os.path.join(out, f"{name}-view.exr"), width, samples, -14, 52)
    render(os.path.join(out, f"{name}-env.exr"), 1024, samples, -90, 90)


if __name__ == "__main__":
    main()
