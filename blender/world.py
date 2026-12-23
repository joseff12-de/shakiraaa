"""Everything the boat meets on the flooded river. Each function builds one GLB; ONLY=izba,mine rebuilds a subset."""
import math
import os
import random

from kit import *

R = random.Random()
ASSETS = []


def asset(size=512, samples=10, **kw):
    def deco(fn):
        def run():
            reset()
            R.seed(5)
            fn()
            finalize(fn.__name__, size=size, samples=samples, **kw)
        ASSETS.append((fn.__name__, run))
        return fn
    return deco


def shot(cam, target=(0, 0, 1), lens=50, **kw):
    return dict(preview=[dict(cam=cam, target=target, lens=lens, res=(900, 700), samples=32, **kw)])


def planks(a, b, scale):
    def fn(g):
        n = g.noise(1, 7, .65, stretch=scale, dist=.5)
        big = g.noise(.9, 4, .6, off=4)
        c = g.mix(g.rmap(n, .32, .68), hexc(a), hexc(b))
        return dict(color=g.mix(g.rmap(big, .4, .7), c, hexc("#7f7d74")), height=g.mul(n, 1.6), rough=.82)
    return fn


def waterline(g, c, h=.45, col="#1c2113"):
    """Dark, wet, algae-stained band just above z = 0."""
    n = g.mul(g.sub(g.noise(1.7, 5, .65), .5), .7)
    return g.mix(g.mul(g.rmap(g.add(g.z, n), h, h * .15), .88), c, hexc(col))


# --------------------------------------------------------------------- mine
@asset(1024, **shot((3, -3, 2.0), (0, 0, .3)))
def mine():
    def paint(g):
        stripe = g.rmap(g.math("ABSOLUTE", g.sub(g.z, .42)), .13, .12, smooth=False)
        return dict(color=waterline(g, g.mix(stripe, hexc("#3a4038"), hexc("#b8301b")), .12), rough=.5)
    m = material("mine", paint, wear=.75, wear_col="#8a5a3c", wear_metal=.5, wear_rough=.6, dirt=.8, streak=.9, streak_col="#7a3a17", bump=.35)
    rust = material("rustm", color="#7a4425", rough=.75, metal=.5, wear=.5, wear_col="#a59c90", wear_metal=1, dirt=.7, bump=.6)
    brass = material("horn", color="#a87f36", rough=.35, metal=1, wear=.5, wear_col="#e4c67c", wear_metal=1, dirt=.7)
    blob((0, 0, .25), (.95, .95, .95), m, sub=5)
    torus(.955, .055, (0, 0, .25), rust, seg=56, rseg=10)
    for i in range(20):
        a = i * math.tau / 20
        cyl(.035, .15, (math.cos(a) * .985, math.sin(a) * .985, .25), rust, seg=6)
    for th, n, o in ((0, 1, 0), (.72, 5, 0), (1.28, 7, .4), (2.1, 6, .1)):
        for k in range(n):
            a = k * math.tau / n + o
            d = Vector((math.sin(th) * math.cos(a), math.sin(th) * math.sin(a), math.cos(th)))
            q = d.to_track_quat("Z", "Y").to_euler()
            c = Vector((0, 0, .25)) + d * .93
            cyl(.15, .07, c + d * .02, rust, rot=q, seg=18)
            for j in range(6):
                u = q.to_matrix() @ Vector((math.cos(j * math.tau / 6) * .115, math.sin(j * math.tau / 6) * .115, .06))
                cyl(.018, .03, c + u, rust, rot=q, seg=6)
            lathe([(.0, 0), (.075, 0), (.07, .16), (.05, .26), (.045, .30), (.0, .32)], c + d * .05, brass, rot=q, seg=14)
    for sx in (-1, 1):
        tube(curve([(sx * .32, -.62, .85), (sx * .32, -.86, .92), (sx * .32, -.98, .68), (sx * .32, -.90, .5)], 10), .035, rust, seg=8)
    text("НЕ ТРОГАТЬ", .155, .004, (0, 0, 0), material("lt", color="#d9d2bb", rough=.6, wear=.8, wear_col="#4a3a2c", dirt=.4),
         bend=lambda c: Vector((math.sin(c.x / .95) * (.965 + c.z), -math.cos(c.x / .95) * (.965 + c.z), .43 + c.y)))


# -------------------------------------------------------------------- rocks
@asset(1024, **shot((9, -9, 5), (0, 0, .6), 45))
def rocks():
    def stone(g):
        st = g.noise(1.0, 6, .6, stretch=(.6, .6, 3.2), dist=.8)
        c = g.mix(g.rmap(st, .3, .7), hexc("#5b5750"), hexc("#a59c8b"))
        c = g.mix(g.rmap(g.noise(3.5, 6, .7, off=3), .56, .66), c, hexc("#a79a80"))
        moss = g.mul(g.rmap(g.up(), .45, .85), g.rmap(g.noise(1.8, 6, .7, off=7), .42, .56))
        c = waterline(g, c, .55)
        crack = g.mul(g.rmap(g.math("ABSOLUTE", g.sub(g.noise(.8, 4, .55, dist=2.2, off=9), .5)), .012, .0), g.rmap(g.noise(1.3, 3, off=4), .45, .6))
        return dict(color=g.mix(moss, g.mix(g.mul(crack, .6), c, hexc("#1c1a17")), hexc("#5d6a26")), height=g.add(g.mul(st, 3), g.add(g.mul(crack, -4), g.mul(moss, 1.5))),
                    rough=g.mixf(g.rmap(g.z, .5, .15), .86, .28))
    m = material("stone", stone, wear=.35, wear_col="#b4ab98", wear_rough=.9, edge_r=.08, dirt=.8, dirt_col="#15130f", dirt_dist=.8, bump=.5, bump_scale=14, bump_dist=.05, bevel=.05)
    for part, off, sc, seed in (("rockA", 0, (1.9, 1.7, 1.9), 3), ("rockB", 6, (2.9, 1.8, 1.35), 21)):
        rr = random.Random(seed)
        cuts = [(Vector((rr.gauss(0, 1), rr.gauss(0, 1), rr.gauss(.25, .8))).normalized(), rr.uniform(.55, .90)) for _ in range(24)]

        def carve(c):
            p = Vector(c) * (1 + .30 * noise3(Vector(c) + Vector((seed, 0, 0)), 1.2, 3))
            for n, d in cuts:
                e = p.dot(n) - d
                if e > 0:
                    p -= n * e * .93
            return p * (1 + .035 * noise3(p, 5, 4))
        blob((off, 0, 0), sc, m, sub=5, fn=carve, part=part)
        for k in range(4):
            a = rr.uniform(0, 6.28)
            s = rr.uniform(.25, .55)
            blob((off + math.cos(a) * sc[0] * 1.05, math.sin(a) * sc[1] * 1.05, -.12), (s, s * .8, s * .75), m, rot=(a, a, a), sub=3, fn=carve, part=part)
        pivot(part, (off, 0, 0))


# --------------------------------------------------------------------- izba
@asset(1024, **shot((9, -12, 6), (0, 0, .8), 45))
def izba():
    roof = material("roofp", planks("#4a4640", "#97907f", (9, .8, 9)), wear=.4, wear_col="#c0b59c", dirt=.9, dirt_dist=.5, bump=.4, bump_scale=20, bump_dist=.03, bevel=.02)
    mossy = material("roofm", lambda g: dict(color=g.mix(g.rmap(g.noise(1.4, 5, .7), .45, .58), hexc("#6b675b"), hexc("#5a6b24")), rough=.9), dirt=.8, bump=.6, bump_dist=.03)
    log = material("log", lambda g: dict(color=waterline(g, g.mix(g.rmap(g.noise(1, 7, .65, stretch=(12, .7, 12)), .3, .7), hexc("#3d2a1c"), hexc("#8a6744")), .3), height=g.mul(g.noise(1, 7, .65, stretch=(12, .7, 12)), 1.6)), rough=.85, dirt=.9)
    carve = material("carve", color="#e4ddc9", rough=.6, wear=.75, wear_col="#8c7354", wear_rough=.9, dirt=.8, edge_r=.03)
    blue = material("blue", color="#2f6f86", rough=.5, wear=.75, wear_col="#9a8160", wear_rough=.9, dirt=.8)

    def brickf(g):
        n = g.node("ShaderNodeTexBrick", {"Vector": g.node("ShaderNodeCombineXYZ", {0: g.add(g.x, g.y), 1: g.z}).outputs[0], "Color1": hexc("#8f3f28"), "Color2": hexc("#6b2c1f"), "Mortar": hexc("#a59b8a"), "Scale": 1.0, "Mortar Size": .012, "Brick Width": .26, "Row Height": .085})
        return dict(color=n.outputs[0], height=g.mul(n.outputs[1], -3), rough=.85)
    brick = material("brick", brickf, wear=.4, wear_col="#b98a70", dirt=.9, bump=.4)
    W, D, Hh = 3.6, 5.0, 2.35                                  # half-width X, half-run Y, ridge height
    ang = math.atan2(Hh, D)
    ln = math.hypot(Hh, D)
    n = 24
    for s in (-1, 1):
        for i in range(n):
            x = -W + (i + .5) * 2 * W / n
            l = ln * R.uniform(.96, 1.05)
            for lay in (0, 1):
                box((2 * W / n * (.96 if lay else .8), l - lay * .1, .055), (x + lay * W / n, s * (D / 2 + .04) * l / ln, Hh / 2 + .06 + lay * .05 + R.uniform(-.012, .012) - (l / ln - 1) * Hh / 2), roof if R.random() > .16 else mossy,
                    rot=(-s * ang + R.uniform(-.004, .004), 0, R.uniform(-.006, .006)), bevel=.014, seg=1)
        for sx in (-1, 1):                                     # carved barge boards
            box((.07, ln + .2, .30), (sx * (W + .10), s * D / 2, Hh / 2 + .08), carve, rot=(-s * ang, 0, 0), bevel=.02)
            for k in range(13):
                t = (k + .5) / 13
                y, z = s * D * (1 - t), Hh * t
                cyl(.12, .06, (sx * (W + .11), y, z - .12), carve, rot=(0, math.pi / 2, 0), seg=12, bevel=.012)
                cyl(.045, .075, (sx * (W + .115), y, z - .12), blue, rot=(0, math.pi / 2, 0), seg=10, bevel=.01)
    cyl(.15, 2 * W + .9, (0, 0, Hh + .16), roof, rot=(0, math.pi / 2, 0), seg=12)
    for sx in (-1, 1):                                         # ridge horse
        prof = [(-.05, 0), (.55, .02), (.66, .30), (.62, .62), (.80, .72), (1.02, .60), (1.08, .70), (.98, .92), (.74, 1.08), (.70, 1.24), (.62, 1.08), (.40, .92), (.22, .55), (-.05, .28)]
        grid_surface([[(sx * (W + .1 + px), y * (1 if q in (1, 2) else .55), Hh + .10 + pz) for px, pz in prof] for q, y in enumerate((-.09, -.075, .075, .09))], carve, close_u=True, cap=True)
        for k in range(10):                                    # log gable
            z = -.55 + k * .27
            half = D * (1 - max(0, z + .10) / Hh) - .28
            if half > .25:
                cyl(.15, half * 2, (sx * (W - .22), 0, z), log, rot=(math.pi / 2, 0, 0), seg=12, bevel=.03)
        rz = (math.pi / 2) * sx
        x = sx * (W - .04)
        box((.05, .74, .86), (sx * (W - .10), 0, .92), material("void", color="#0b0d0c", rough=.12, var=0, dirt=0), bevel=0)
        frame(.62, .74, .11, .10, (x, 0, .92), carve, rot=(0, 0, rz), radius=.02)
        box((.05, .035, .74), (x, 0, .92), carve, bevel=.008)
        box((.05, .62, .035), (x, 0, 1.02), carve, bevel=.008)
        box((.14, 1.16, .07), (x, 0, 1.42), carve, bevel=.02)
        box((.12, 1.06, .07), (x, 0, .46), carve, bevel=.02)
        for s in (-1, 1):
            box((.08, .52, .09), (x, s * .25, 1.56), blue, rot=(-s * .5, 0, 0), bevel=.02)
            box((.045, .30, .80), (x, s * .60, .92), blue, rot=(0, 0, s * sx * .35), bevel=.015)
            for k in range(3):
                box((.02, .20, .17), (x + sx * .03, s * .60, .68 + k * .24), carve, rot=(0, 0, s * sx * .35), bevel=.01)
        for k in range(7):
            cyl(.055, .05, (x + sx * .03, -.45 + k * .15, 1.37), blue, rot=(0, math.pi / 2, 0), seg=10, bevel=.01)
    box((.62, .62, 1.9), (2.5, 1.5, 2.1), brick, bevel=.015)
    for z, s in ((3.02, .78), (3.12, .86)):
        box((s, s, .10), (2.5, 1.5, z), brick, bevel=.012)


# -------------------------------------------------------------------- tower
@asset(2048, **shot((26, -30, 9), (0, 0, 11), 40))
def tower():
    def plaster(g):
        n = g.node("ShaderNodeTexBrick", {"Vector": g.node("ShaderNodeCombineXYZ", {0: g.add(g.x, g.y), 1: g.z}).outputs[0], "Color1": hexc("#9a5038"), "Color2": hexc("#7a3a28"), "Mortar": hexc("#b3a794"), "Scale": 1.0, "Mortar Size": .02, "Brick Width": .5, "Row Height": .17})
        peel = g.rmap(g.add(g.noise(.55, 8, .72, off=2), g.mul(g.rmap(g.z, 4, 0), .12)), .545, .56)
        c = g.mix(g.rmap(g.noise(.5, 5), .35, .65), hexc("#e6dfcf"), hexc("#c3b9a4"))
        c = g.mix(peel, c, n.outputs[0])
        return dict(color=waterline(g, c, 1.1, "#2a2d1a"), height=g.mul(peel, g.add(-6, g.mul(n.outputs[1], -3))), rough=.88)
    pl = material("plaster", plaster, dirt=.8, dirt_dist=.7, streak=.55, streak_col="#6f675a", bump=.4, bump_scale=9, bump_dist=.03, bevel=.04)
    dome = material("dome", color="#3f7a63", rough=.55, metal=.4, wear=.55, wear_col="#8a4e2f", wear_metal=.6, wear_rough=.8, dirt=.6, streak=.7, streak_col="#7a3f24", bump=.3, bump_scale=8)
    gold = material("gold", color="#d8a23c", rough=.28, metal=1, wear=.3, wear_col="#8a6a34", dirt=.5)
    dark = material("dark", color="#191613", rough=.95, dirt=.6)
    bell = material("bell", color="#6f5a35", rough=.4, metal=1, wear=.4, wear_col="#b99a5c", wear_metal=1, dirt=.7)

    def arch(w, h, aw, ah, d, y, z0, ang):
        """Wall panel with an arched opening, built as a ring between the outer rectangle and the arch."""
        k = 14
        inn = [(-aw / 2, 0), (-aw / 2, (ah - aw / 2) * .5)] + [(-aw / 2 * math.cos(math.pi * i / k), ah - aw / 2 + aw / 2 * math.sin(math.pi * i / k)) for i in range(k + 1)] + [(aw / 2, (ah - aw / 2) * .5), (aw / 2, 0)]
        out = []
        for i, (x, z) in enumerate(inn):
            if i < 2 or i >= len(inn) - 2:
                out.append((math.copysign(w / 2, x), z if z else 0))
            else:
                a = math.pi * (i - 2) / k
                c, s = -math.cos(a), math.sin(a)
                q = min(w / 2 / max(1e-3, abs(c)), (h - ah + aw / 2) / max(1e-3, s))
                out.append((c * q, ah - aw / 2 + s * q))
        rot = Matrix.Rotation(ang, 4, "Z")
        rows = [[rot @ Vector((x, yy, z0 + z)) for x, z in ln] for ln, yy in ((out, y + d), (out, y), (inn, y), (inn, y + d))]
        grid_surface(rows, pl)
        trim = [rot @ Vector((x * 1.10, y - .05, z0 + ah - aw / 2 + (z - ah + aw / 2) * 1.10)) for x, z in inn[2:-2]]
        tube(trim, .13, pl, seg=6)

    z = -2.0
    for i, (w, h, aw, ah) in enumerate(((7.4, 9.0, 2.6, 6.2), (6.0, 6.6, 2.1, 4.8), (4.8, 6.0, 2.0, 4.6), (3.5, 4.0, 1.2, 2.8))):
        for s in range(4):
            a = s * math.pi / 2
            arch(w - .5, h, aw, ah, .7, -w / 2 + .12, z, a)
            m = Matrix.Rotation(a, 3, "Z")
            for sx in (-1, 1):
                p = m @ Vector((sx * (w / 2 - .42), -w / 2 + .05, z + h / 2))
                box((.62, .34, h), p, pl, rot=(0, 0, a), bevel=.05)
                p = m @ Vector((sx * (w / 2 - .42), -w / 2 + .02, z + h - .35))
                box((.80, .46, .30), p, pl, rot=(0, 0, a), bevel=.06)
        for q, (dh, e) in enumerate(((0, .25), (.22, .55), (.42, .85))):
            box((w + e, w + e, .24), (0, 0, z + h + dh), pl, bevel=.05)
        if i != 2:
            box((w - 1.5, w - 1.5, h), (0, 0, z + h / 2), dark, bevel=0)
        else:
            lathe([(.95, 0), (.90, .12), (.70, .45), (.58, .95), (.42, 1.25), (0, 1.34)], (0, 0, z + 2.4), bell, seg=28)
            cyl(.09, 3.6, (0, 0, z + 4.0), dark, rot=(0, math.pi / 2, 0), seg=10)
            box((3.4, 3.4, .3), (0, 0, z + .2), dark, bevel=0)
        z += h + .52
    lathe([(1.95, 0), (1.85, .35), (1.35, .8), (.95, 1.05), (.90, 1.7)], (0, 0, z), dome, seg=32)
    lathe([(.90, 0), (1.18, .35), (1.28, .8), (1.12, 1.35), (.72, 1.9), (.34, 2.5), (.16, 3.2), (.09, 3.8), (0, 3.85)], (0, 0, z + 1.6), dome, seg=32)
    for k in range(12):
        a = k * math.tau / 12
        tube([(math.cos(a) * r, math.sin(a) * r, z + 1.6 + zz) for r, zz in ((.92, 0), (1.20, .35), (1.30, .8), (1.14, 1.35), (.74, 1.9), (.36, 2.5))], .025, dome, seg=5)
    z += 5.4
    blob((0, 0, z), (.24, .24, .24), gold, sub=3)
    for s, l, dz, r in (((.09, .09, 1.9), 0, .95, 0), ((.85, .08, .09), 0, 1.15, 0), ((.42, .08, .08), 0, 1.50, 0), ((.55, .08, .08), 0, .65, .4)):
        box(s, (0, 0, z + dz), gold, rot=(0, r, 0), bevel=.015)


# --------------------------------------------------------------------- pole
@asset(512, **shot((5, -7, 5), (0, 0, 3.2), 40))
def pole():
    w = material("polew", lambda g: dict(color=waterline(g, g.mix(g.rmap(g.noise(1, 7, .65, stretch=(12, 12, .5)), .3, .7), hexc("#3b3128"), hexc("#8b7a63")), .5), height=g.mul(g.noise(1, 7, .65, stretch=(12, 12, .5)), 2)), rough=.88, dirt=.7)
    st = material("polest", color="#6a4a36", rough=.7, metal=.6, dirt=.6)
    cer = material("cer", color="#e8e6dc", rough=.15, dirt=.5)
    cyl(.17, 8.5, (0, 0, 2.6), w, r2=.12, seg=12)
    for z in (6.2, 5.45):
        box((2.3, .14, .16), (0, -.14, z), w, bevel=.02)
        for x in (-1.0, -.4, .4, 1.0):
            cyl(.018, .22, (x, -.14, z + .15), st, seg=6)
            lathe([(.03, 0), (.07, .02), (.05, .07), (.065, .10), (.045, .15), (0, .17)], (x, -.14, z + .20), cer, seg=12)
    for s in (-1, 1):
        box((.04, .9, .05), (0, 0, 0), st, bevel=0).data.transform(Matrix.Translation((s * .38, -.14, 5.85)) @ Matrix.Rotation(s * .95, 4, "Y") @ Matrix.Rotation(math.pi / 2, 4, "X"))
    box((.42, .05, .30), (0, -.18, 2.0), cer, bevel=.015)
    text("НЕ ВЛЕЗАЙ\nУБЬЁТ", .062, .004, (0, -.21, 2.0), material("polet", color="#b22a18", rough=.6), rot=(math.pi / 2, 0, 0))


# --------------------------------------------------------------------- buoy
@asset(512, **shot((3.2, -4.2, 2.4), (0, 0, .9)))
def buoy():
    def pf(g):
        b = g.math("GREATER_THAN", g.math("SINE", g.mul(g.z, 6.0)), .25)
        return dict(color=waterline(g, g.mix(b, hexc("#c43a1f"), hexc("#e6dcc4")), .10), rough=.45)
    p = material("buoyp", pf, wear=.6, wear_col="#7a4a30", wear_metal=.3, dirt=.7, streak=.6)
    st = material("buoys", color="#54514b", rough=.5, metal=.8, wear=.5, wear_col="#99948a", wear_metal=1, dirt=.7)
    lathe([(0, -.5), (.60, -.45), (.78, -.10), (.78, .18), (.66, .30), (.34, .55), (.22, 1.45), (.20, 1.55), (0, 1.56)], (0, 0, 0), p, seg=32)
    torus(.79, .05, (0, 0, .05), st, seg=36)
    for k in range(4):
        a = k * math.pi / 2 + .4
        tube([(math.cos(a) * .70, math.sin(a) * .70, .28), (math.cos(a) * .52, math.sin(a) * .52, .9), (math.cos(a) * .24, math.sin(a) * .24, 1.5)], .025, st, seg=6)
        tube(curve([(math.cos(a) * .76, math.sin(a) * .76, .25), (math.cos(a) * .90, math.sin(a) * .90, .34), (math.cos(a) * .78, math.sin(a) * .78, .42)], 8), .022, st, seg=6)
    cyl(.17, .08, (0, 0, 1.60), st, seg=18)
    cyl(.18, .05, (0, 0, 1.95), st, r2=.10, seg=18)
    for k in range(5):
        a = k * math.tau / 5
        tube([(math.cos(a) * .15, math.sin(a) * .15, 1.62), (math.cos(a) * .15, math.sin(a) * .15, 1.95)], .010, st, seg=5)
    lathe([(.09, 0), (.12, .06), (.12, .22), (.08, .28)], (0, 0, 1.64), raw("buoylamp", "#ff5a36", emit="#ff3a1a", strength=5), seg=16, part="lamp")


# --------------------------------------------------------------------- snag
@asset(512, **shot((6, -8, 4.5), (0, 0, 2.2), 45))
def snag():
    def bark(g):
        n = g.noise(1, 7, .7, stretch=(5, 5, .8), dist=1)
        c = g.mix(g.rmap(n, .3, .7), hexc("#2f2a26"), hexc("#a39a8c"))
        return dict(color=waterline(g, c, .5), height=g.mul(n, 4), rough=.9)
    m = material("bark", bark, dirt=.6, bump=.5, bump_dist=.03)

    def branch(p, d, ln, r, lvl):
        pts, q = [p], p
        for i in range(6):
            d = (d + Vector((R.gauss(0, .16), R.gauss(0, .16), R.gauss(.02, .10)))).normalized()
            q = q + d * ln / 6
            pts.append(q)
        tube(pts, r, m, seg=[10, 7, 5][lvl], radius=lambda t: 1 - (.62 if lvl == 0 else .85) * t)
        if lvl < 2:
            for i in range(2, 7):
                for _ in range(1 + (lvl == 0)):
                    a = R.uniform(0, 6.28)
                    e = (d * .55 + Vector((math.cos(a), math.sin(a), .25))).normalized()
                    branch(pts[i], e, ln * R.uniform(.28, .48), r * (1 - .1 * i) * .48, lvl + 1)
    branch(Vector((0, 0, -.8)), Vector((.12, .05, 1)), 6.0, .36, 0)
    for k in range(5):
        a = k * 1.3
        tube(curve([(0, 0, .5), (math.cos(a) * .45, math.sin(a) * .45, .12), (math.cos(a) * .95, math.sin(a) * .95, -.4)], 8), .17, m, seg=7, radius=lambda t: 1 - .5 * t)


# -------------------------------------------------------------------- trees
@asset(512, **shot((9, -12, 6), (0, 0, 5), 40))
def spruce():
    def needles(g):
        r = g.math("SQRT", g.add(g.mul(g.x, g.x), g.mul(g.y, g.y)))
        n = g.noise(7, 6, .75)
        c = g.mix(g.rmap(n, .3, .7), hexc("#0f1f16"), hexc("#3d5a33"))
        return dict(color=g.mix(g.mul(g.rmap(r, .6, 2.0), .45), c, hexc("#6d7a3c")), height=g.mul(n, 4), rough=.85)
    m = material("needles", needles, dirt=.8, dirt_col="#060c08", dirt_dist=.9, bump_dist=.05, bevel=0)
    tr = material("trunk", color="#4b382a", rough=.9)
    cyl(.17, 2.2, (0, 0, .8), tr, r2=.13, seg=8)
    n = 19
    for i in range(n):
        t = i / (n - 1)
        z, r = .9 + 9.2 * t ** .95, (2.25 * (1 - t) ** .85 + .20) * R.uniform(.84, 1.12)
        k = max(6, round(13 - 7 * t))
        tilt, lean = R.uniform(0, 6.28), R.uniform(0, .10) * r
        reach = [R.uniform(.72, 1.18) for _ in range(k)]
        rows = []
        for u in (0, .4, .75, 1):
            row = []
            for j in range(k * 2):
                a = (j + i * .7) * math.pi / k
                tip = j % 2 == 0
                rr = r * u * (reach[j // 2] if tip else 1 - .62 * u ** 1.5)
                row.append((math.cos(a) * rr, math.sin(a) * rr, z + .85 * (1 - u) * (1.1 - t * .3) - r * .30 * u ** 1.6 + (.10 if tip else -.10) * u + math.cos(a - tilt) * lean * u))
            rows.append(row)
        grid_surface(rows, m, close_u=True)
    lathe([(.14, 0), (.05, .5), (0, .9)], (0, 0, 10.3), m, seg=6)


@asset(512, **shot((9, -12, 6), (0, 0, 4.2), 40))
def birch():
    def bark(g):
        n = g.noise(1, 5, .7, stretch=(1.5, 1.5, 9))
        return dict(color=g.mix(g.rmap(n, .57, .62), hexc("#e9e5da"), hexc("#26221e")), rough=.7)
    b = material("birchb", bark, dirt=.4, bevel=0)

    def leaf(g):
        i = g.node("ShaderNodeNewGeometry").outputs["Random Per Island"]
        c = g.mix(g.rmap(i, 0, .6, smooth=False), hexc("#d9921f"), hexc("#f2c23c"))
        return dict(color=g.mix(g.rmap(i, .75, .95), c, hexc("#a8b03a")), rough=.7)
    lf = material("leaf", leaf, dirt=.75, dirt_col="#5a3208", dirt_dist=.7, var=.2, bevel=0, bump=0)
    trunk = curve([(0, 0, -.3), (.12, 0, 2), (-.05, .1, 4.2), (.10, 0, 6.4), (.05, 0, 7.6)], 16)
    tube(trunk, .16, b, seg=8, radius=lambda t: 1 - .85 * t)
    clumps = []
    for i in range(13):
        t = .30 + .66 * i / 12
        p = trunk[int(t * (len(trunk) - 1))]
        a = i * 2.4
        ln = 1.75 * math.sin(math.pi * (.22 + .72 * (t - .3) / .66))
        e = p + Vector((math.cos(a) * ln, math.sin(a) * ln, .75))
        tube([p, p.lerp(e, .5) + Vector((0, 0, .22)), e], .045, b, seg=5, radius=lambda q: 1 - .8 * q)
        clumps += [(e, .85), (p.lerp(e, .55), .7)]
    clumps.append((trunk[-1], .8))
    for c, r in clumps:
        for _ in range(52):
            d = Vector((R.gauss(0, 1), R.gauss(0, 1), R.gauss(0, 1))).normalized()
            q = c + Vector((d.x * r, d.y * r, d.z * r * .8 - R.random() * .3)) * R.uniform(.55, 1)
            s = R.uniform(.20, .36)
            rot = Euler((R.uniform(-1, 1), R.uniform(-1, 1), R.uniform(0, 6.28))).to_matrix()
            grid_surface([[q + rot @ Vector(v) * s for v in ((-.45, 0, 0), (0, 1, .12))], [q + rot @ Vector(v) * s for v in ((0, -1, .12), (.5, 0, -.05))]], lf)


@asset(512, **shot((2.6, -3.4, 2.2), (0, 0, .9), 45))
def reeds():
    gr = material("reed", lambda g: dict(color=g.mix(g.rmap(g.z, .1, 1.9), hexc("#4a4f22"), g.mix(g.rmap(g.node("ShaderNodeNewGeometry").outputs["Random Per Island"], .2, .8), hexc("#b0993f"), hexc("#8a8f3c")))), rough=.75, dirt=.3, bevel=0, bump=0)
    cat = material("cat", color="#4a2a16", rough=.95, bump=.8, bump_scale=60)
    for i in range(46):
        a, r = R.uniform(0, 6.28), math.sqrt(R.random()) * .85
        x, y, h, l = math.cos(a) * r, math.sin(a) * r, R.uniform(1.2, 2.5), R.uniform(.15, .75)
        b, w = R.uniform(0, 6.28), R.uniform(.025, .045)
        dx, dy = math.cos(b), math.sin(b)
        grid_surface([[(x + dx * l * t * t - dy * w * s * (1 - t * .95), y + dy * l * t * t + dx * w * s * (1 - t * .95), -.4 + (h + .4) * t - .25 * l * t ** 3) for s in (-1, 1)] for t in (0, .35, .7, 1)], gr)
        if i % 5 == 0:
            tube([(x, y, -.4), (x + .04, y, 1.3), (x + .1, y, h + .1)], .013, gr, seg=4)
            lathe([(0, 0), (.045, .03), (.048, .28), (0, .33)], (x + .09, y, h - .15), cat, seg=8)


# -------------------------------------------------------------------- wreck
@asset(1024, **shot((13, -13, 8), (0, 0, 1), 42))
def wreck():
    def rp(a):
        def fn(g):
            r = g.rmap(g.add(g.noise(.8, 8, .72), g.mul(g.rmap(g.z, 2.5, 0), .10)), .47, .56)
            return dict(color=waterline(g, g.mix(r, hexc(a), g.mix(g.rmap(g.noise(5, 6, .7), .35, .65), hexc("#4f2413"), hexc("#a3552a"))), .4), rough=g.mixf(r, .45, .9), height=g.mul(r, 2.5))
        return fn
    kw = dict(wear=.4, wear_col="#8a5a3c", dirt=.8, streak=.9, streak_col="#6a2f14", bump=.4, bump_scale=16, bump_dist=.03, dirt_dist=.6)
    hull = material("whull", rp("#2c3a3d"), **kw)
    cab = material("wcab", rp("#cfc8b4"), **kw)
    red = material("wred", rp("#a8321e"), **kw)
    void = material("wvoid", color="#0a0c0c", rough=.12, var=0, dirt=0)
    L = 6.0
    rows = []
    for i in range(31):
        t = i / 30
        y = -L + 2 * L * t
        b = 2.1 * (1 - max(0, (t - .5) / .5) ** 2.4) * (.82 + .18 * min(1, t * 5)) + .02
        top = 1.0 + 1.1 * max(0, (t - .45) / .55) ** 2
        rows.append([(-b, y, top + .45), (-b * .99, y, top), (-b * .93, y, top - 1.1), (-b * .55, y, -1.3), (0, y, -1.5), (b * .55, y, -1.3), (b * .93, y, top - 1.1), (b * .99, y, top), (b, y, top + .45)])
    modify(grid_surface(rows, hull, cap=False), "SOLIDIFY", thickness=.09, offset=0)
    grid_surface([[(r[1][0], r[1][1], r[1][2] - .06), (0, r[1][1], r[1][2]), (r[7][0], r[7][1], r[7][2] - .06)] for r in rows], cab)
    grid_surface([[(x * .99, -L + .03 * k, z) for x, _, z in rows[0]] for k in (0, 1)], hull, cap=True)
    for sx in (0, 8):
        tube([Vector(r[sx]) for r in rows], .09, red, seg=8)
    box((2.7, 3.6, 1.7), (0, -1.6, 1.85), cab, bevel=.10, seg=3)
    box((3.0, 3.9, .12), (0, -1.6, 2.72), red, bevel=.05)
    box((2.2, 2.0, 1.5), (0, -.9, 3.5), cab, bevel=.10, seg=3, taper=.94)
    box((2.6, 2.5, .13), (0, -.9, 4.3), red, bevel=.05)
    for x in (-.68, 0, .68):
        box((.52, .06, .6), (x, .11, 3.65), void, bevel=0)
        frame(.50, .58, .06, .07, (x, .10, 3.65), cab, rot=(0, 0, math.pi), radius=.06)
    for sx in (-1, 1):
        for y in (-1.4, -.5):
            box((.06, .58, .6), (sx * 1.07, y, 3.65), void, bevel=0)
            frame(.56, .58, .06, .07, (sx * 1.06, y, 3.65), cab, rot=(0, 0, sx * math.pi / 2), radius=.06)
        for y in (-2.8, -1.8, -.8):
            cyl(.22, .08, (sx * 1.36, y, 1.95), red, rot=(0, math.pi / 2, 0), seg=20)
            cyl(.16, .10, (sx * 1.36, y, 1.95), void, rot=(0, math.pi / 2, 0), seg=20)
    cyl(.48, 1.9, (0, -2.7, 3.6), red, r2=.42, seg=24, rot=(.10, 0, 0))
    torus(.45, .06, (0, -2.79, 4.5), hull, seg=24, rot=(.10, 0, 0))
    tube([(0, -.6, 4.3), (.05, -.6, 6.4)], .06, hull, seg=8)
    tube([(-.7, -.6, 5.6), (.75, -.6, 5.75)], .04, hull, seg=6)
    for x, y in ((-.7, 4.6), (.7, 4.6), (0, 3.4)):
        cyl(.13, .55, (x, y, 1.95 if y > 4 else 1.7), red, seg=14)
    torus(.40, .10, (-1.45, -1.6, 2.35), red, rot=(0, math.pi / 2, 0), seg=24)
    text("УДАЧА", .52, .02, (0, 0, 0), cab, bend=lambda c: Vector((2.12 - .012 * (c.x + 1) ** 2, c.x - .5, .75 + c.y)))
    text("УДАЧА", .52, .02, (0, 0, 0), cab, bend=lambda c: Vector((-2.12 + .012 * (c.x - 1) ** 2, -c.x - .5, .75 + c.y)))
    m = Matrix.Translation((0, 0, -.35)) @ Matrix.Rotation(.20, 4, "Y") @ Matrix.Rotation(.13, 4, "X")
    for o, _ in PARTS:
        o.data.transform(m)


# ------------------------------------------------------------------ pickups
@asset(512, **shot((1.5, -1.1, .7), (0, 0, 0), 50))
def carp():
    def sk(g):
        sv = g.node("ShaderNodeMapping", {0: g.co, 2: (math.pi / 4, 0, 0), 3: (14, 21, 21)}).outputs[0]
        e = g.rmap(g.voro(1, "DISTANCE_TO_EDGE", vec=sv, rand=.25), .14, .0)
        b = g.rmap(g.y, .30, .24)
        c = g.mix(g.rmap(g.z, -.2, .25), hexc("#ffcf5a"), hexc("#d97a12"))
        return dict(color=g.mix(g.mul(g.mul(e, b), .7), c, hexc("#8a3d06")), height=g.mul(g.mul(e, b), -3), rough=.24, metal=.75)
    m = material("carps", sk, dirt=.35, dirt_col="#5a1f04", dirt_dist=.1, bump_dist=.006, bevel=0)
    f = material("carpf", lambda g: dict(color=g.mix(g.rmap(g.noise(14, 3, stretch=(1, .3, 1)), .4, .6), hexc("#e8641a"), hexc("#ffb03a"))), rough=.35, metal=.3, dirt=.2, bevel=0)
    rows = []
    for i in range(25):
        t = i / 24
        y = .48 - .86 * t
        pr = max(.02, math.sin(math.pi * min(1, t * .93 + .02) ** .72)) ** .75
        h, w = .27 * pr + .045 * t, .115 * pr + .015
        rows.append([(math.cos(a) * w, y, math.sin(a) * h * (1.12 if math.sin(a) > 0 else .9)) for a in (k * math.tau / 20 for k in range(20))])
    grid_surface(rows, m, close_u=True, cap=True)

    def fin(b, e, n):
        r = [[Vector(b[0]).lerp(Vector(b[1]), i / n).lerp(Vector(e[0]).lerp(Vector(e[1]), i / n) + Vector((0, 0, .05 * math.sin(math.pi * i / n))), u * (1 - .09 * (i % 2))) + Vector((.012 * (i % 2), 0, 0)) for u in (0, .5, 1)] for i in range(n + 1)]
        modify(grid_surface(r, f), "SOLIDIFY", thickness=.012, offset=0)
    fin(((0, .16, .25), (0, -.22, .15)), ((0, .02, .44), (0, -.34, .24)), 12)
    fin(((0, -.12, -.17), (0, -.25, -.10)), ((0, -.24, -.30), (0, -.34, -.18)), 7)
    fin(((0, -.34, .06), (0, -.34, 0)), ((0, -.66, .28), (0, -.52, .0)), 8)
    fin(((0, -.34, 0), (0, -.34, -.06)), ((0, -.52, .0), (0, -.66, -.26)), 8)
    for s in (-1, 1):
        fin(((s * .09, .17, -.10), (s * .09, .10, -.13)), ((s * .20, .02, -.16), (s * .16, -.02, -.24)), 6)
        blob((s * .072, .345, .05), (.022, .034, .034), material("carpe", color="#f3e7c2", rough=.1, dirt=.2), sub=2)
        blob((s * .088, .350, .05), (.012, .018, .018), material("carpp", color="#0b0906", rough=.1, dirt=0), sub=2)


@asset(512, **shot((1.6, -1.8, 1.2), (0, 0, .1), 50))
def canister():
    r = material("canr", color="#c93a1c", rough=.35, wear=.5, wear_col="#8d8780", wear_metal=1, dirt=.5)
    b = material("canb", color="#c9a040", rough=.3, metal=1, wear=.4, wear_col="#f0d890", wear_metal=1)
    w = material("canw", color="#efe6d0", rough=.5, wear=.4, wear_col="#c93a1c")
    box((.26, .74, .86), (0, 0, 0), r, bevel=.09, seg=5)
    for s in (-.085, 0, .085):
        tube(curve([(s, -.22, .40), (s, -.18, .52), (s, .10, .52), (s, .14, .40)], 10), .026, r, seg=8)
    cyl(.075, .12, (0, .27, .47), b, rot=(-.5, 0, 0), seg=18)
    for s in (-1, 1):
        for q in (.70, -.70):
            box((.03, .82, .055), (s * .128, 0, -.02), r, rot=(q, 0, 0), bevel=.013)
        cyl(.18, .03, (s * .137, 0, -.02), w, rot=(0, math.pi / 2, 0), seg=28)
        text("76", .24, .008, (s * .154, 0, -.02), r, rot=(math.pi / 2, 0, s * math.pi / 2))


@asset(512, **shot((1.5, -2.2, 1.2), (0, 0, 0), 50))
def ring():
    def pf(g):
        a = g.math("ARCTAN2", g.x, g.z)
        return dict(color=g.mix(g.math("GREATER_THAN", g.math("SINE", g.mul(a, 4)), .15), hexc("#efe8d8"), hexc("#d23a1e")), rough=.5)
    m = material("ringm", pf, wear=.35, wear_col="#b9a988", dirt=.5, bump=.4, bump_scale=60)
    rp = material("ringr", lambda g: dict(height=g.mul(g.math("SINE", g.mul(g.add(g.x, g.add(g.y, g.mul(g.z, 2))), 90)), .6)), color="#c4ad7e", rough=.9, dirt=.7)
    torus(.44, .135, (0, 0, 0), m, rot=(math.pi / 2, 0, 0), seg=48, rseg=16)
    for k in range(4):
        a0 = k * math.pi / 2 + math.pi / 4
        tube([(math.cos(a0 + t * math.pi / 2) * (.60 + .06 * math.sin(math.pi * t)), 0, math.sin(a0 + t * math.pi / 2) * (.60 + .06 * math.sin(math.pi * t))) for t in (i / 10 for i in range(11))], .017, rp, seg=6)
        torus(.145, .02, (math.cos(a0) * .44, 0, math.sin(a0) * .44), rp, rot=(math.pi / 2, 0, 0), seg=16, rseg=6).data.transform(
            Matrix.Translation((math.cos(a0) * .44, 0, math.sin(a0) * .44)) @ Matrix.Rotation(-a0, 4, "Y") @ Matrix.Rotation(math.pi / 2, 4, "X") @ Matrix.Translation((-math.cos(a0) * .44, 0, -math.sin(a0) * .44)))


@asset(512, **shot((1.6, -1.6, 1.3), (0, 0, 0), 45))
def gull():
    wm = material("gullw", lambda g: dict(color=g.mix(g.rmap(g.math("ABSOLUTE", g.x), .92, 1.0, smooth=False), g.mix(g.rmap(g.math("ABSOLUTE", g.x), .1, .2), hexc("#f3f0e8"), hexc("#a9b1b6")), hexc("#17181a"))), rough=.7, dirt=.2, bevel=0)
    b = material("gullb", color="#f3f0e8", rough=.7, dirt=.3)
    o = material("gullo", color="#e8952a", rough=.4)
    k = material("gullk", color="#0c0c0c", rough=.1, dirt=0)
    lathe([(0, -.40), (.03, -.36), (.075, -.2), (.105, 0), (.09, .16), (.06, .25), (.07, .31), (.055, .38), (0, .41)], (0, 0, 0), b, rot=(-math.pi / 2, 0, 0), seg=16, scale=(1, .92))
    lathe([(.022, 0), (.02, .05), (.012, .10), (0, .12)], (0, .39, 0), o, rot=(-math.pi / 2 - .15, 0, 0), seg=8)
    modify(grid_surface([[(x, -.36 - .22 * u + .03 * abs(x) * 10 * u, .01) for x in (-.05 - .07 * u, 0, .05 + .07 * u)] for u in (0, .5, 1)], b), "SOLIDIFY", thickness=.012)
    for s, n in ((-1, "wingL"), (1, "wingR")):
        blob((s * .048, .31, .025), (.012, .012, .012), k, sub=2)
        rw = []
        for i in range(13):
            t = i / 12
            ch = .26 * (1 - t ** 2.2 * .86)
            y0 = .13 + .10 * math.sin(t * math.pi * .9) - .20 * t * t
            rw.append([(s * (.04 + 1.05 * t), y0 - ch * q - (.02 * (i % 2) if q == 1 else 0), .045 * math.sin(math.pi * q) * (1 - t) + .10 * math.sin(t * math.pi * .75)) for q in (0, .3, .65, 1)])
        modify(grid_surface(rw, wm, part=n), "SOLIDIFY", thickness=.014)
        pivot(n, (s * .05, 0, .02))


# --------------------------------------------------------------------- bank
@asset(1024, **shot((-22, -34, 14), (14, 0, 2), 35))
def bank():
    """64 m strip of shore, tileable along Y; x = 0 is the waterline."""
    L = 64

    def tn(x, y, s, o):
        t = (y + L / 2) / L
        return noise3((x + 9, y, 3), s, o) * (1 - t) + noise3((x + 9, y - L, 3), s, o) * t

    def grass(g):
        slope = g.rmap(g.up(), .72, .90)
        n = g.noise(.35, 6, .65)
        fine = g.noise(3.2, 7, .75)
        c = g.mix(g.rmap(n, .35, .65), hexc("#5d5f24"), hexc("#a5863a"))
        c = g.mix(g.mul(g.rmap(fine, .4, .7), .6), c, hexc("#31381a"))
        mud = g.mix(g.rmap(fine, .3, .7), hexc("#33281d"), hexc("#6d5a42"))
        k = g.mul(slope, g.rmap(g.add(g.z, g.mul(g.sub(n, .5), .9)), .35, .85))
        return dict(color=g.mix(k, mud, c), height=g.mul(fine, 7), rough=g.mixf(g.rmap(g.z, .35, .1), .95, .35))
    m = material("ground", grass, dirt=.6, dirt_col="#17130c", dirt_dist=1.5, bump=.4, bump_scale=6, bump_dist=.12, bevel=0)
    rows = []
    for j in range(73):
        y = -L / 2 + L * j / 72
        row = []
        for i in range(37):
            x = -6 + 56 * (i / 36) ** 1.5
            e = x + 3.4 * tn(0, y, .07, 3)
            z = -1.4 + 1.5 * min(1, max(0, (e + 6) / 6)) + max(0, e) ** .72 * .62 + .55 * tn(x, y, .16, 4) * min(1, max(0, e / 4)) + .10 * tn(x, y, .8, 3)
            if 0 < e < 2.2:
                z += .55 * math.sin(e / 2.2 * math.pi / 2)            # undercut turf edge
            elif e >= 2.2:
                z += .55
            row.append((x, y, z))
        rows.append(row)
    grid_surface(rows, m)


only = set(filter(None, os.environ.get("ONLY", "").split(",")))
for nm, run in ASSETS:
    if not only or nm in only:
        run()
