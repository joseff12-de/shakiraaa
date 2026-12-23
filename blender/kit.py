"""Modelling + procedural-material + baking kit shared by every asset script.

Convention: Blender +Y is "forward" (becomes -Z in glTF / three.js), +Z is up,
z = 0 is the waterline. Every asset is built from parts, joined, unwrapped into
one atlas, baked (base colour + ORM + normal) and then split back into named
nodes so the game can animate propellers, arms, wings and so on.
"""
import math
import os
import random
import sys
import time

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector, noise

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "out")
FONT = os.path.join(ROOT, "fonts", "DelaGothicOne-Regular.ttf")
os.makedirs(OUT, exist_ok=True)

PARTS = []      # (obj, part name)
PIVOTS = {}     # part name -> Vector
MATS = {}


# --------------------------------------------------------------------- scene
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    PARTS.clear()
    PIVOTS.clear()
    MATS.clear()
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.use_denoising = True
    s.view_settings.view_transform = "AgX"
    random.seed(7)


def _finish(bm, name, mat, part, loc=(0, 0, 0), rot=(0, 0, 0), smooth=True):
    me = bpy.data.meshes.new(name)
    m = Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    if mat is not None:
        me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = smooth
    PARTS.append((ob, part))
    return ob


def pivot(part, loc):
    PIVOTS[part] = Vector(loc)


# ----------------------------------------------------------------- primitives
def box(size, loc, mat, rot=(0, 0, 0), bevel=0.03, seg=2, part="body", taper=1.0, taper_y=None, shear_y=0.0, vbevel=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    sx, sy, sz = size
    ty = taper if taper_y is None else taper_y
    for v in bm.verts:
        k = v.co.z + 0.5
        v.co.x *= sx * (1 + (taper - 1) * k)
        v.co.y = v.co.y * sy * (1 + (ty - 1) * k) + shear_y * k
        v.co.z *= sz
    if vbevel:
        es = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > sz * 0.5]
        bmesh.ops.bevel(bm, geom=es, offset=vbevel, segments=5, profile=0.5, affect="EDGES")
    if bevel:
        es = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > 0.6]
        bmesh.ops.bevel(bm, geom=es, offset=bevel, segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)
    return _finish(bm, "box", mat, part, loc, rot)


def lathe(profile, loc, mat, rot=(0, 0, 0), seg=24, part="body", scale=(1, 1), closed=False):
    """profile: list of (radius, z)."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r < 1e-5:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((math.cos(a) * r * scale[0], math.sin(a) * r * scale[1], z))
                          for a in (i * math.tau / seg for i in range(seg))])
    pairs = list(zip(rings, rings[1:]))
    if closed:
        pairs.append((rings[-1], rings[0]))
    for a, b in pairs:
        for i in range(seg):
            j = (i + 1) % seg
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1:
                bm.faces.new((a[0], b[i], b[j]))
            elif len(b) == 1:
                bm.faces.new((a[i], a[j], b[0]))
            else:
                bm.faces.new((a[i], a[j], b[j], b[i]))
    if not closed:
        for r in (rings[0], rings[-1]):
            if len(r) > 1:
                bm.faces.new(r)
    return _finish(bm, "lathe", mat, part, loc, rot)


def cyl(r, h, loc, mat, rot=(0, 0, 0), seg=20, bevel=0.02, r2=None, part="body", scale=(1, 1)):
    r2 = r if r2 is None else r2
    b = min(bevel, r * 0.45, r2 * 0.45, h * 0.45)
    hh = h / 2
    k = 0.3
    pr = [(r - b, -hh), (r - b * k, -hh + b * k), (r, -hh + b), (r2, hh - b), (r2 - b * k, hh - b * k), (r2 - b, hh)] if b > 0 \
        else [(r, -hh), (r2, hh)]
    return lathe(pr, loc, mat, rot, seg, part, scale)


def torus(R, r, loc, mat, rot=(0, 0, 0), seg=32, rseg=10, part="body", squash=1.0):
    pr = [(R + math.cos(a) * r, math.sin(a) * r * squash) for a in (i * math.tau / rseg for i in range(rseg))]
    return lathe(pr, loc, mat, rot, seg, part, closed=True)


def tube(pts, r, mat, seg=8, closed=False, part="body", radius=None, flat=1.0, caps=True):
    """Sweep a circle along pts (parallel-transport frames)."""
    pts = [Vector(p) for p in pts]
    n = len(pts)
    bm = bmesh.new()
    rings = []
    up = None
    for i, p in enumerate(pts):
        a = pts[(i - 1) % n] if (closed or i > 0) else pts[i]
        b = pts[(i + 1) % n] if (closed or i < n - 1) else pts[i]
        t = (b - a).normalized()
        if up is None:
            up = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
        side = t.cross(up).normalized()
        up = side.cross(t).normalized()
        rr = r if radius is None else r * radius(i / max(1, n - 1))
        rings.append([bm.verts.new(p + side * math.cos(k * math.tau / seg) * rr + up * math.sin(k * math.tau / seg) * rr * flat)
                      for k in range(seg)])
    m = n if closed else n - 1
    for i in range(m):
        a, b = rings[i], rings[(i + 1) % n]
        for k in range(seg):
            j = (k + 1) % seg
            bm.faces.new((a[k], a[j], b[j], b[k]))
    if not closed and caps:
        bm.faces.new(rings[0])
        bm.faces.new(rings[-1])
    return _finish(bm, "tube", mat, part)


def curve(ctrl, n=24, closed=False):
    """Catmull-Rom through ctrl points."""
    c = [Vector(p) for p in ctrl]
    m = len(c)
    out = []
    segs = m if closed else m - 1
    for i in range(segs):
        p0 = c[(i - 1) % m] if closed or i > 0 else c[i]
        p1, p2 = c[i], c[(i + 1) % m]
        p3 = c[(i + 2) % m] if closed or i + 2 < m else p2
        k = max(2, n // segs)
        for j in range(k):
            t = j / k
            out.append(0.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                              + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    if not closed:
        out.append(c[-1])
    return out


def grid_surface(rows, mat, part="body", close_u=False, name="surf", cap=False):
    """rows: list of equally long point lists -> quad surface."""
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in row] for row in rows]
    w = len(rows[0])
    for a, b in zip(vs, vs[1:]):
        for i in range(w if close_u else w - 1):
            j = (i + 1) % w
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if cap:
        bm.faces.new(vs[0])
        bm.faces.new(vs[-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    return _finish(bm, name, mat, part)


def frame(w, h, bar, depth, loc, mat, rot=(0, 0, 0), radius=0.06, part="body", seg=4):
    """Rounded-rectangle window frame lying in local XZ, facing local -Y."""
    def outline(w, h, r):
        pts = []
        for cx, cz, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
            for i in range(seg + 1):
                a = math.radians(a0 + 90 * i / seg)
                pts.append((cx + math.cos(a) * r, cz + math.sin(a) * r))
        return pts
    o = outline(w + bar * 2, h + bar * 2, radius + bar)
    i_ = outline(w, h, radius)
    b = min(bar, depth) * 0.3
    o2 = outline(w + bar * 2 - b * 2, h + bar * 2 - b * 2, radius + bar - b)
    i2 = outline(w + b * 2, h + b * 2, radius + b)
    rows = [[(x, 0, z) for x, z in o], [(x, -depth + b, z) for x, z in o], [(x, -depth, z) for x, z in o2],
            [(x, -depth, z) for x, z in i2], [(x, -depth + b, z) for x, z in i_], [(x, 0, z) for x, z in i_]]
    ob = grid_surface(rows, mat, part, close_u=True, name="frame")
    ob.data.transform(Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4())
    return ob


def pane(w, h, loc, mat, rot=(0, 0, 0), part="glass"):
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in ((-w / 2, 0, -h / 2), (w / 2, 0, -h / 2), (w / 2, 0, h / 2), (-w / 2, 0, h / 2))]
    bm.faces.new(vs)
    return _finish(bm, "pane", mat, part, loc, rot)


def text(s, size, depth, loc, mat, rot=(0, 0, 0), part="body", bend=None):
    cu = bpy.data.curves.new("t", "FONT")
    cu.body = s
    cu.font = bpy.data.fonts.load(FONT, check_existing=True)
    cu.size = size
    cu.extrude = depth
    cu.align_x = "CENTER"
    cu.align_y = "CENTER"
    cu.resolution_u = 2
    ob = bpy.data.objects.new("t", cu)
    bpy.context.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob)
    if bend:
        for v in me.vertices:
            v.co = bend(v.co)
    me.transform(Matrix.Translation(Vector(loc)) @ Euler(rot, "XYZ").to_matrix().to_4x4())
    me.materials.clear()
    me.materials.append(mat)
    ob = bpy.data.objects.new("text", me)
    bpy.context.collection.objects.link(ob)
    PARTS.append((ob, part))
    return ob


def blob(loc, scale, mat, rot=(0, 0, 0), sub=3, part="body", fn=None, noise_amt=0.0, noise_scale=2.0):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
    for v in bm.verts:
        if fn:
            v.co = Vector(fn(v.co))
        v.co = Vector((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2]))
        if noise_amt:
            v.co += v.normal * noise.noise(v.co * noise_scale + Vector(loc)) * noise_amt
    return _finish(bm, "blob", mat, part, loc, rot)


def modify(ob, kind, **kw):
    """Apply one modifier immediately."""
    m = ob.modifiers.new("m", kind)
    for k, v in kw.items():
        setattr(m, k, v)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    ob.modifiers.clear()
    old = ob.data
    ob.data = me
    bpy.data.meshes.remove(old)
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob


def mirror_x(ob, part=None):
    """Duplicate ob mirrored across X=0."""
    me = ob.data.copy()
    me.transform(Matrix.Scale(-1, 4, (1, 0, 0)))
    me.flip_normals()
    o2 = bpy.data.objects.new(ob.name + "_m", me)
    bpy.context.collection.objects.link(o2)
    src = next(p for o, p in PARTS if o == ob)
    PARTS.append((o2, part or src))
    return o2


# ------------------------------------------------------------------ materials
def hexc(h, a=1.0):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c) + (a,)


class G:
    """Tiny node-graph helper; sockets or plain numbers/colours are accepted everywhere."""

    def __init__(self, mat):
        self.t = mat.node_tree
        self.n = self.t.nodes
        self.l = self.t.links
        self.co = self.n.new("ShaderNodeTexCoord").outputs["Object"]
        self.xyz = self.node("ShaderNodeSeparateXYZ", {0: self.co})
        self.x, self.y, self.z = self.xyz.outputs

    def put(self, sock, v):
        if isinstance(v, bpy.types.NodeSocket):
            self.l.new(v, sock)
        elif v is not None:
            if sock.type == "RGBA" and isinstance(v, (int, float)):
                v = (v, v, v, 1)
            sock.default_value = v

    def node(self, kind, inputs=None, **props):
        nd = self.n.new(kind)
        for k, v in props.items():
            setattr(nd, k, v)
        for k, v in (inputs or {}).items():
            self.put(nd.inputs[k], v)
        return nd

    def math(self, op, a, b=None, c=None, clamp=False):
        nd = self.node("ShaderNodeMath", operation=op, use_clamp=clamp)
        self.put(nd.inputs[0], a)
        if b is not None:
            self.put(nd.inputs[1], b)
        if c is not None:
            self.put(nd.inputs[2], c)
        return nd.outputs[0]

    def mul(self, a, b): return self.math("MULTIPLY", a, b)
    def add(self, a, b): return self.math("ADD", a, b)
    def sub(self, a, b): return self.math("SUBTRACT", a, b)
    def mx(self, a, b): return self.math("MAXIMUM", a, b)

    def noise(self, scale, detail=5, rough=0.6, vec=None, stretch=None, dist=0.0, off=0.0):
        v = vec or self.co
        if stretch or off:
            v = self.node("ShaderNodeMapping", {0: v, 1: (off, off * 1.7, off * 0.6), 3: stretch or (1, 1, 1)}).outputs[0]
        return self.node("ShaderNodeTexNoise", {"Vector": v, "Scale": scale, "Detail": detail, "Roughness": rough, "Distortion": dist}).outputs[0]

    def voro(self, scale, feature="F1", out=0, vec=None, rand=1.0):
        return self.node("ShaderNodeTexVoronoi", {"Vector": vec or self.co, "Scale": scale, "Randomness": rand}, feature=feature).outputs[out]

    def rmap(self, v, a, b, c=0.0, d=1.0, smooth=True):
        nd = self.node("ShaderNodeMapRange", {0: v, 1: a, 2: b, 3: c, 4: d}, interpolation_type="SMOOTHSTEP" if smooth else "LINEAR")
        return nd.outputs[0]

    def mix(self, f, a, b, mode="MIX"):
        nd = self.node("ShaderNodeMix", data_type="RGBA", blend_type=mode, clamp_factor=True)
        self.put(nd.inputs[0], f)
        self.put(nd.inputs[6], a)
        self.put(nd.inputs[7], b)
        return nd.outputs[2]

    def mixf(self, f, a, b):
        nd = self.node("ShaderNodeMix", data_type="FLOAT", clamp_factor=True)
        self.put(nd.inputs[0], f)
        self.put(nd.inputs[2], a)
        self.put(nd.inputs[3], b)
        return nd.outputs[0]

    def ao(self, dist=0.4, inside=False, samples=8):
        return self.node("ShaderNodeAmbientOcclusion", {"Distance": dist}, samples=samples, inside=inside).outputs["AO"]

    def edge(self, radius=0.03, samples=8):
        """1 on convex/concave edges, 0 on flats."""
        bv = self.node("ShaderNodeBevel", {"Radius": radius}, samples=samples).outputs[0]
        geo = self.node("ShaderNodeNewGeometry")
        d = self.node("ShaderNodeVectorMath", {0: bv, 1: geo.outputs["Normal"]}, operation="DOT_PRODUCT").outputs["Value"]
        return self.rmap(d, 0.995, 0.80)

    def up(self):
        geo = self.node("ShaderNodeNewGeometry")
        return self.node("ShaderNodeSeparateXYZ", {0: geo.outputs["Normal"]}).outputs[2]

    def cell(self, v, size):
        """(fractional position 0..1, integer id) for repeating planks / plates."""
        q = self.math("DIVIDE", v, size)
        return self.math("FRACT", q), self.math("FLOOR", q)

    def rand(self, v, w=None):
        c = self.node("ShaderNodeCombineXYZ", {0: v, 1: w if w is not None else 0.0}).outputs[0]
        return self.node("ShaderNodeTexWhiteNoise", {"Vector": c}, noise_dimensions="3D").outputs[0]


def material(name, fn=None, color="#888888", rough=0.5, metal=0.0, var=0.12, var_scale=3.0, wear=0.0, wear_col="#8d8a86",
             wear_metal=0.0, wear_rough=0.45, edge_r=0.03, dirt=0.5, dirt_col="#2b2620", dirt_dist=0.35, streak=0.0, streak_col="#6b2f14",
             bump=0.12, bump_scale=40.0, bump_dist=0.01, bevel=0.012, paint=0.0, sss=0.0):
    """Layered weathered surface. `fn(g)` may return dict(color, rough, metal, height, paint) overrides."""
    if name in MATS:
        return MATS[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.node_tree.nodes.clear()
    g = G(mat)
    base = hexc(color)
    big = g.noise(var_scale, 6, 0.6)
    fine = g.noise(bump_scale, 6, 0.65)
    ex = fn(g) if fn else {}
    col = ex.get("color", base)
    rg = ex.get("rough", rough)
    mt = ex.get("metal", metal)
    pm = ex.get("paint", paint)
    ht = ex.get("height", None)
    # tonal variation
    col = g.mix(1.0, col, g.node("ShaderNodeCombineColor", {0: g.rmap(big, .25, .75, 1 - var, 1 + var), 1: g.rmap(big, .25, .75, 1 - var, 1 + var), 2: g.rmap(big, .25, .75, 1 - var * .8, 1 + var * .8)}).outputs[0], "MULTIPLY")
    rg = g.add(rg, g.mul(g.sub(fine, 0.5), 0.35))
    if dirt > 0:
        cav = g.rmap(g.ao(dirt_dist), 0.95, 0.35)
        d = g.mul(g.mul(cav, g.rmap(big, 0.2, 0.6, 0.45, 1.0)), dirt)
        col = g.mix(d, col, hexc(dirt_col))
        rg = g.mixf(d, rg, 0.85)
    if streak > 0:
        s = g.noise(9, 4, 0.6, stretch=(1, 1, 0.09))
        patch = g.noise(1.6, 5, 0.6, off=3.1)
        st = g.mul(g.mul(g.rmap(s, 0.52, 0.72), g.rmap(patch, 0.45, 0.65)), streak)
        up = g.math("ABSOLUTE", g.up())
        st = g.mul(st, g.rmap(up, 0.8, 0.4))
        col = g.mix(st, col, hexc(streak_col))
        rg = g.mixf(st, rg, 0.9)
        pm = g.mul(pm, g.sub(1.0, st))
    if wear > 0:
        e = g.edge(edge_r)
        w = g.rmap(g.add(g.mul(e, 0.75), g.mul(g.noise(14, 6, 0.7, off=1.3), 0.6)), 1.02 - wear * 0.45, 1.12 - wear * 0.45)
        chips = g.rmap(g.noise(5, 8, 0.72, off=8.3), 0.74 - wear * 0.06, 0.76 - wear * 0.06)
        w = g.mx(w, g.mul(chips, min(1.0, wear * 1.2)))
        col = g.mix(w, col, hexc(wear_col))
        rg = g.mixf(w, rg, wear_rough)
        mt = g.mixf(w, mt, wear_metal)
        pm = g.mul(pm, g.sub(1.0, w))
        h2 = g.mul(w, -0.35)
        ht = h2 if ht is None else g.add(ht, h2)
    h = g.mul(fine, bump * 2)
    if ht is not None:
        h = g.add(h, ht)
    nrm = None
    if bevel:
        nrm = g.node("ShaderNodeBevel", {"Radius": bevel}, samples=8).outputs[0]
    bmp = g.node("ShaderNodeBump", {"Height": h, "Distance": bump_dist, "Strength": 1.0})
    if nrm:
        g.put(bmp.inputs["Normal"], nrm)
    pr = g.node("ShaderNodeBsdfPrincipled", {"Base Color": col, "Roughness": g.math("ADD", rg, 0.0, clamp=True), "Metallic": mt, "Normal": bmp.outputs[0]})
    if sss:
        pr.inputs["Subsurface Weight"].default_value = sss
    aoo = g.ao(1.2, samples=12)
    orm = g.node("ShaderNodeCombineColor", {0: aoo, 1: g.math("ADD", rg, 0.0, clamp=True), 2: g.math("ADD", mt, 0.0, clamp=True)}).outputs[0]
    pmc = g.node("ShaderNodeCombineColor", {0: pm, 1: pm, 2: pm}).outputs[0]
    ec = g.node("ShaderNodeEmission", {0: col})
    eo = g.node("ShaderNodeEmission", {0: orm})
    ep = g.node("ShaderNodeEmission", {0: pmc})
    out = g.node("ShaderNodeOutputMaterial")
    g.l.new(pr.outputs[0], out.inputs[0])
    img = g.node("ShaderNodeTexImage")
    img.name = "BAKE"
    mat["k"] = 1
    MATS[name] = mat
    mat["_n"] = [pr.name, ec.name, eo.name, ep.name, out.name]
    return mat


def raw(name, color, rough=0.1, metal=0.0, emit=None, strength=1.0):
    """Unbaked material, tuned in the engine by name."""
    if name in MATS:
        return MATS[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    p = mat.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = hexc(color)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    if emit:
        p.inputs["Emission Color"].default_value = hexc(emit)
        p.inputs["Emission Strength"].default_value = strength
    MATS[name] = mat
    return mat


# --------------------------------------------------------------- join and bake
def _route(mats, idx):
    for m in mats:
        nt = m.node_tree
        names = list(m["_n"])
        out = nt.nodes[names[4]]
        nt.links.new(nt.nodes[names[idx]].outputs[0], out.inputs[0])


def _bake(ob, mats, kind, idx, size, samples, noncolor=True):
    img = bpy.data.images.new(kind + str(idx), size, size, alpha=False, float_buffer=False)
    if noncolor:
        img.colorspace_settings.name = "Non-Color"
    for m in mats:
        nd = m.node_tree.nodes["BAKE"]
        nd.image = img
        m.node_tree.nodes.active = nd
        nd.select = True
    _route(mats, idx)
    s = bpy.context.scene
    s.cycles.samples = samples
    s.render.bake.margin = max(4, size // 170)
    s.render.bake.margin_type = "EXTEND"
    bpy.ops.object.bake(type=kind)
    px = np.empty(size * size * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    return img, px.reshape(size, size, 4)


def select(obs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def finalize(name, size=1024, samples=16, angle=38, normal_samples=8, paint=False, uv_margin=0.002, armature=None, preview=None, uv_scale=None):
    """Join parts, unwrap, bake, split into nodes, export GLB."""
    t0 = time.time()
    baked = [(o, p) for o, p in PARTS if o.data.materials and o.data.materials[0].get("k")]
    rawp = [(o, p) for o, p in PARTS if (o, p) not in baked]
    parts = sorted({p for _, p in baked})
    for o, p in baked:
        at = o.data.attributes.new("part", "INT", "FACE")
        at.data.foreach_set("value", [parts.index(p)] * len(o.data.polygons))
    select([o for o, _ in baked])
    if len(baked) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=uv_margin, area_weight=0.2, correct_aspect=True)
    if uv_scale:
        uv_scale(ob)
    bpy.ops.object.mode_set(mode="OBJECT")
    ob.data.set_sharp_from_angle(angle=math.radians(angle))
    mats = [m for m in ob.data.materials if m]
    print(f"[{name}] tris={sum(len(p.vertices) - 2 for p in ob.data.polygons)} parts={parts} mats={len(mats)}", flush=True)

    # Animated parts must not darken the hull next to them: raw parts are hidden while baking.
    for o, _ in rawp:
        o.hide_render = True
    ci, cp = _bake(ob, mats, "EMIT", 1, size, samples, noncolor=False)
    oi, op = _bake(ob, mats, "EMIT", 2, size, samples)
    ni, np_ = _bake(ob, mats, "NORMAL", 0, size, normal_samples)
    if paint:
        pi, pp = _bake(ob, mats, "EMIT", 3, size, 8)
        cp[:, :, 3] = pp[:, :, 0]
        ci2 = bpy.data.images.new("basea", size, size, alpha=True)
        ci2.alpha_mode = "CHANNEL_PACKED"
        ci2.pixels.foreach_set(cp.ravel())
        ci = ci2
    for o, _ in rawp:
        o.hide_render = False
    print(f"[{name}] baked in {time.time() - t0:.1f}s", flush=True)

    # final material
    fm = bpy.data.materials.new(name)
    fm.use_nodes = True
    nt = fm.node_tree
    p = nt.nodes["Principled BSDF"]
    tc = nt.nodes.new("ShaderNodeTexImage")
    tc.image = ci
    nt.links.new(tc.outputs[0], p.inputs["Base Color"])
    if paint:                                    # preview in red livery; the mask is exported as alpha
        g = G(fm)
        nt.links.new(g.mix(tc.outputs[1], tc.outputs[0], g.mix(1.0, tc.outputs[0], hexc("#d23a1e"), "MULTIPLY")), p.inputs["Base Color"])
    to = nt.nodes.new("ShaderNodeTexImage")
    to.image = oi
    sp = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(to.outputs[0], sp.inputs[0])
    nt.links.new(sp.outputs[1], p.inputs["Roughness"])
    nt.links.new(sp.outputs[2], p.inputs["Metallic"])
    gg = bpy.data.node_groups.get("glTF Material Output")
    if not gg:
        gg = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        gg.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
        gg.nodes.new("NodeGroupInput")
    gn = nt.nodes.new("ShaderNodeGroup")
    gn.node_tree = gg
    nt.links.new(sp.outputs[0], gn.inputs[0])
    tn = nt.nodes.new("ShaderNodeTexImage")
    tn.image = ni
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(tn.outputs[0], nm.inputs[1])
    nt.links.new(nm.outputs[0], p.inputs["Normal"])
    ob.data.materials.clear()
    ob.data.materials.append(fm)
    for poly in ob.data.polygons:
        poly.material_index = 0

    # split into nodes
    nodes = [ob]
    if len(parts) > 1:
        ids = np.empty(len(ob.data.polygons), dtype=np.int32)
        ob.data.attributes["part"].data.foreach_get("value", ids)
        nodes = []
        for i, pn in enumerate(parts):
            o2 = ob.copy()
            o2.data = ob.data.copy()
            bpy.context.collection.objects.link(o2)
            bm = bmesh.new()
            bm.from_mesh(o2.data)
            bm.faces.ensure_lookup_table()
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if ids[f.index] != i], context="FACES")
            bm.to_mesh(o2.data)
            bm.free()
            o2.name = pn
            nodes.append(o2)
        bpy.data.objects.remove(ob)
    else:
        ob.name = parts[0]
    groups = {}
    for o, pn in rawp:
        groups.setdefault(pn, []).append(o)
    for pn, os_ in groups.items():
        select(os_)
        if len(os_) > 1:
            bpy.ops.object.join()
        o = bpy.context.view_layer.objects.active
        o.name = pn
        nodes.append(o)
    for o in nodes:
        if "part" in o.data.attributes:
            o.data.attributes.remove(o.data.attributes["part"])
        pv = PIVOTS.get(o.name)
        if pv:
            o.data.transform(Matrix.Translation(-pv))
            o.location = pv
    if armature:
        armature(nodes[0])
    for i, shot in enumerate(preview or []):
        render(os.path.join(OUT, f"{name}{i or ''}.png"), **shot)
    if paint:
        nt.links.new(tc.outputs[0], p.inputs["Base Color"])
        nt.links.new(tc.outputs[1], p.inputs["Alpha"])
    select(nodes)
    if armature:
        for o in bpy.data.objects:
            if o.type == "ARMATURE":
                o.select_set(True)
    path = os.path.join(OUT, name + ".glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=False, export_tangents=False,
                              export_image_format="AUTO", export_animations=False, export_yup=True, export_skins=bool(armature))
    print(f"[{name}] done in {time.time() - t0:.1f}s -> {os.path.getsize(path) / 1e6:.1f} MB", flush=True)
    return nodes


def render(path, cam=(9, -11, 6), target=(0, 0, 1), lens=50, res=(960, 720), samples=48, sun=(50, 0, 130), sun_e=4.0, bg="#8fb0c4", bg_e=0.9, ground=None):
    s = bpy.context.scene
    w = bpy.data.worlds.new("w")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = hexc(bg)
    w.node_tree.nodes["Background"].inputs[1].default_value = bg_e
    s.world = w
    tmp = []
    ld = bpy.data.lights.new("sun", "SUN")
    ld.energy = sun_e
    ld.angle = 0.03
    ld.color = (1, .86, .68)
    lo = bpy.data.objects.new("sun", ld)
    lo.rotation_euler = [math.radians(a) for a in sun]
    cd = bpy.data.cameras.new("c")
    cd.lens = lens
    co = bpy.data.objects.new("c", cd)
    co.location = cam
    co.rotation_euler = (Vector(target) - Vector(cam)).to_track_quat("-Z", "Y").to_euler()
    for o in (lo, co):
        bpy.context.collection.objects.link(o)
        tmp.append(o)
    s.camera = co
    s.render.resolution_x, s.render.resolution_y = res
    s.cycles.samples = samples
    s.render.filepath = path
    bpy.ops.render.render(write_still=True)
    for o in tmp:
        bpy.data.objects.remove(o)


def noise3(p, s=1.0, o=4):
    return noise.fractal(Vector(p) * s, 0.8, 2.1, o)
