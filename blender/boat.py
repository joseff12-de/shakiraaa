"""Clinker motorboat, outboard and the old fisherman. Nodes: boat, motor, prop, ded, head, earL, earR, armL, flag, lamp."""
import math
import random

from kit import *

reset()
R = random.Random(3)
L0, L1 = -2.5, 3.0


def smooth(a, b, x):
    t = max(0, min(1, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def section(y):
    """half-beam, keel z, sheer z"""
    t = (y - L0) / (L1 - L0)
    b = 1.12 * (0.86 + 0.14 * smooth(0, .35, t)) * (1 - max(0, (t - .42) / .58) ** 2.3) + .03
    k = -.34 + .95 * max(0, (t - .55) / .45) ** 2.4
    s = .56 + .55 * t ** 2.3 + .05 * (1 - t) ** 3
    return b, k, s


def side(y, u, off=0.0):
    """u: 0 keel -> 1 gunwale, returns (x, z)."""
    b, k, s = section(y)
    chine = .36
    if u < chine:
        q = u / chine
        x, z = b * .74 * q, k + (s - k) * .20 * q ** 1.4
    else:
        q = (u - chine) / (1 - chine)
        x, z = b * (.74 + .26 * math.sin(q * math.pi / 2) ** .9), k + (s - k) * (.20 + .80 * q)
    return x + off * .9, z - off * .35 * (1 - u)


def hull_x(y, z):
    lo, hi = 0, 1
    for _ in range(24):
        m = (lo + hi) / 2
        lo, hi = (m, hi) if side(y, m)[1] < z else (lo, m)
    return side(y, lo)[0]


# ---------------------------------------------------------------- materials
def hull_paint(g):
    u = g.z
    plank, pid = g.cell(g.add(g.y, 10), .9)
    top = g.rmap(g.sub(u, g.mul(g.math("POWER", g.mx(g.add(g.y, 0), 0), 2.0), .045)), .36, .375, smooth=False)
    low = g.rmap(g.add(u, g.mul(g.noise(3, 3), .03)), .03, .015, smooth=False)
    white, red = hexc("#dcd8cc"), hexc("#7b2a1c")
    c = g.mix(top, white, hexc("#e9dfc4"))
    c = g.mix(low, c, red)
    grain = g.noise(18, 6, .7, stretch=(1, .06, 1))
    pm = g.mul(g.sub(1.0, top), g.sub(1.0, low))
    return dict(color=c, paint=pm, height=g.mul(grain, .5), rough=.42)


HULL = material("hull", hull_paint, wear=.62, wear_col="#8a6a48", wear_rough=.8, edge_r=.025, dirt=.75, dirt_col="#241d16", streak=.5, streak_col="#3b2a1a", bump=.1, bevel=.012)


def wood_fn(a, b, scale=(14, .7, 14)):
    def fn(g):
        n = g.noise(1.0, 7, .65, stretch=scale, dist=.6)
        n2 = g.noise(2.4, 4, .6, off=4)
        c = g.mix(g.rmap(n, .32, .68), hexc(a), hexc(b))
        return dict(color=g.mix(g.mul(g.rmap(n2, .45, .7), .5), c, hexc("#6f6a60")), height=g.mul(n, 1.1), rough=.72)
    return fn


WOOD = material("wood", wood_fn("#6a4526", "#b98a55"), wear=.4, wear_col="#cba877", wear_rough=.85, dirt=.8)
WOODD = material("woodd", wood_fn("#3f2a18", "#7a5635"), wear=.4, wear_col="#a98456", dirt=.8)
RIM = material("rim", wood_fn("#4d2f19", "#85582f", (10, .8, 10)), wear=.55, wear_col="#c39a67", dirt=.5, rough=.5)
RUBBER = material("rubber", color="#17181a", rough=.8, var=.3, dirt=.5, dirt_col="#4b4437", bump=.25)
STEEL = material("steel", color="#8d9297", rough=.36, metal=1, wear=.3, wear_col="#c6c8c8", wear_metal=1, dirt=.8, streak=.6)
COWL = material("cowl", color="#2f4a54", rough=.34, wear=.6, wear_col="#a9aaa6", wear_metal=1, dirt=.6, streak=.2)
COWLW = material("cowlw", color="#d8d2bf", rough=.4, wear=.6, wear_col="#8f8f8c", wear_metal=1, dirt=.6)
JERRY = material("jerry", color="#b5301c", rough=.4, wear=.6, wear_col="#77706a", wear_metal=.8, dirt=.7)
BRASS = material("brass", color="#b98a3c", rough=.3, metal=1, wear=.4, wear_col="#e8c77a", wear_metal=1, dirt=.8)
OLIVE = material("olive", color="#4c5433", rough=.5, wear=.6, wear_col="#8e8a78", wear_metal=.8, dirt=.6)
ROPE = material("rope", lambda g: dict(height=g.mul(g.math("SINE", g.mul(g.add(g.add(g.x, g.y), g.mul(g.z, 2)), 130)), .7)), color="#b79f74", rough=.92, dirt=.9, var=.25)
NETM = material("net", color="#6f8a5f", rough=.9)
FISHM = material("fishm", color="#9aa39a", rough=.28, metal=.5, dirt=.5)


def quilt(g):
    a = g.math("ARCTAN2", g.x, g.add(g.y, 1.42))
    s = g.math("ABSOLUTE", g.math("SINE", g.mul(a, 9.0)))
    q = g.math("POWER", s, .45)
    sm = g.noise(26, 5, .7, stretch=(1, 1, .35))
    return dict(color=g.mix(g.rmap(q, .2, .75), hexc("#232a2a"), hexc("#566057")), height=g.add(g.mul(q, 6.0), g.mul(sm, 1.3)), rough=.88)


JACKET = material("jacket", quilt, wear=.35, wear_col="#8f8f7e", wear_rough=.95, dirt=.6, bump=.35, bump_scale=120, bevel=.02)
PANTS = material("pants", color="#3a3f31", rough=.92, var=.25, dirt=.6, bump=.6, bump_scale=60)
BOOT = material("boot", color="#1f2a20", rough=.38, var=.2, dirt=.6, dirt_col="#5a4c36")
SKIN = material("skin", lambda g: dict(color=g.mix(g.rmap(g.noise(5, 4), .42, .68), hexc("#d29a74"), hexc("#c0664a"))), rough=.55, dirt=.55, dirt_col="#7a3a28", dirt_dist=.10, bump=.3, bump_scale=30, bevel=.004)


def furfn(a, b, st):
    def fn(g):
        n = g.noise(1, 6, .75, stretch=st, dist=.5)
        return dict(color=g.mix(g.rmap(n, .3, .7), hexc(a), hexc(b)), height=g.mul(n, 3.0), rough=.95)
    return fn


FUR = material("fur", furfn("#2f1f14", "#8a6444", (28, 28, 9)), dirt=.6, dirt_dist=.12, bump=.5, bevel=0)
BEARD = material("beard", furfn("#8d8a84", "#efece4", (34, 34, 5)), dirt=.55, dirt_dist=.10, dirt_col="#5c4c40", bump=.4, bevel=0)
CLOTH = material("cloth", color="#5b5240", rough=.93, var=.2, dirt=.7, bump=.7, bump_scale=90)
SCARF = material("scarf", lambda g: dict(color=g.mix(g.math("GREATER_THAN", g.math("SINE", g.mul(g.add(g.z, g.mul(g.x, .3)), 95)), .1), hexc("#a63224"), hexc("#d9b98a")), height=g.noise(60, 3, .8)), rough=.95, dirt=.4)
WHITE = material("white", color="#ece6da", rough=.2, dirt=.2)
BLACK = material("black", color="#0c0b0a", rough=.15, dirt=0, var=0)
FLAGM = material("flagm", lambda g: dict(color=g.mix(g.math("GREATER_THAN", g.z, 1.52), hexc("#a5281b"), hexc("#d8c79a"))), rough=.9, dirt=.4, wear=.2, bump=.4, bevel=0)
GLASS = raw("lampglass", "#ffd9a0", rough=.1, emit="#ffb35a", strength=4)

# -------------------------------------------------------------------- hull
N = 44
ys = [L0 + (L1 - L0) * i / N for i in range(N + 1)]
us = [0, .10, .20, .30, .36]
strakes = 5
rows = []
for y in ys:
    half = [(side(y, u)[0], side(y, u)[1]) for u in us[:-1]]
    for i in range(strakes):
        a, b = .36 + .64 * i / strakes, .36 + .64 * (i + 1) / strakes
        fade = .022 * (1 - smooth(2.2, 3.0, y)) + .004
        half.append(side(y, a, fade))
        half.append(side(y, (a + b) / 2, fade * .6))
        half.append(side(y, b - .002, 0))
    rows.append([(-x, y, z) for x, z in reversed(half[1:])] + [(x, y, z) for x, z in half])
grid_surface(rows, HULL)
inner = []
for y in [y for y in ys if y < 2.72]:
    b, k, s = section(y)
    fl = max(-.10, k + .10)
    h = [(max(.0, hull_x(y, fl) - .07), fl)] + [(max(.0, hull_x(y, fl + (s - fl) * q) - .055), fl + (s - fl) * q) for q in (.1, .3, .5, .7, .9, 1)]
    inner.append([(-x, y, z) for x, z in reversed(h)] + [(x, y, z) for x, z in h])
ob = grid_surface(inner, WOODD)
ob.data.flip_normals()
# transom
b0 = [(-x, z) for x, z in reversed([side(L0, u / 14) for u in range(1, 15)])] + [side(L0, u / 14) for u in range(15)]
grid_surface([[(x * .5, L0 - .035, z * .5 + .06) for x, z in b0], [(x, L0 - .035, z) for x, z in b0], [(x, L0 + .035, z) for x, z in b0], [(x * .5, L0 + .035, z * .5 + .06) for x, z in b0]], HULL, close_u=True, cap=True)
box((1.0, .15, .30), (0, L0 - .01, .50), WOODD, bevel=.03)
# gunwale, rubbing strake, keel, stem
for sx in (-1, 1):
    tube([(sx * (section(y)[0] - .012), y, section(y)[2] + .012) for y in ys if y < 2.99], .048, RIM, seg=8, flat=.75)
    tube([(sx * (side(y, .80)[0] + .018), y, side(y, .80)[1]) for y in ys if y < 2.9], .02, ROPE, seg=6)
tube([(0, y, section(y)[1] - .02) for y in ys] + [(0, 3.04, 1.0), (0, 3.05, 1.22)], .045, RIM, seg=8)
box((.62, .42, .05), (0, 2.52, .98), RIM, bevel=.02, taper=.9)
# ribs, floor, thwarts
for y in (-1.9, -1.2, -.5, .2, .9, 1.6, 2.2):
    b, k, s = section(y)
    pts = [(hull_x(y, z) - .075, y, z) for z in [max(-.08, k + .12) + (s - .03 - max(-.08, k + .12)) * q / 6 for q in range(7)]]
    for sx in (-1, 1):
        tube([(sx * x, yy, z) for x, yy, z in pts], .03, WOODD, seg=6)
for i in range(-3, 4):
    ln = 4.2 - abs(i) * .42
    box((.19, ln, .035), (i * .205, -2.35 + ln / 2, -.055), WOOD, bevel=.01)
for y, w in ((-1.45, 1), (.35, 1), (1.75, .8)):
    bw = hull_x(y, .36) * 2 - .10
    for j in (-.115, .115):
        box((bw, .21, .05), (0, y + j, .36), WOOD, bevel=.014)
    for sx in (-1, 1):
        box((.05, .30, .14), (sx * (bw / 2 - .05), y, .28), WOODD, bevel=.012)
# name on both bows
for sx in (-1, 1):
    def bend(c, sx=sx):
        y = .95 + c.x * sx
        z = .30 + c.y + .035 * (y - .2)
        return Vector((sx * (hull_x(y, z) + .026 + c.z), y, z))
    text("КАРАСЬ", .27, .006, (0, 0, 0), COWLW, bend=bend)
# tyres, cleats
for sx, y in ((-1, -.55), (1, -.55), (-1, -1.75), (1, -1.75)):
    x = hull_x(y, .28) + .10
    torus(.17, .075, (sx * x, y, .27), RUBBER, rot=(0, math.pi / 2, 0), seg=24, rseg=10)
    for k in range(12):
        a = k * math.tau / 12
        box((.10, .02, .05), (sx * (x + .02), y + math.cos(a) * .235, .27 + math.sin(a) * .235), RUBBER, rot=(a, 0, 0), bevel=.005, seg=1)
    tube(curve([(sx * (x - .02), y, .42), (sx * (x - .06), y, .56), (sx * (x - .16), y, .62)], 8), .014, ROPE, seg=6)
# bow lantern
lathe([(.0, 0), (.10, 0), (.115, .02), (.10, .05), (.07, .06), (.075, .08)], (0, 2.52, 1.0), BRASS, seg=16)
lathe([(.075, .0), (.05, .02), (.075, .06), (.08, .1), (.03, .13), (.0, .15)], (0, 2.52, 1.29), BRASS, seg=16)
for a in range(4):
    q = a * math.pi / 2 + .78
    tube([(math.cos(q) * .10, 2.52 + math.sin(q) * .10, 1.03), (math.cos(q) * .115, 2.52 + math.sin(q) * .115, 1.17), (math.cos(q) * .08, 2.52 + math.sin(q) * .08, 1.31)], .009, BRASS, seg=6)
tube([(math.cos(a) * .10, 2.52, 1.40 + math.sin(a) * .12) for a in (math.pi * i / 10 for i in range(11))], .008, BRASS, seg=6)
lathe([(.06, 0), (.085, .06), (.09, .11), (.07, .18), (.055, .21)], (0, 2.52, 1.08), GLASS, seg=16, part="lamp")
# bucket with the morning catch
lathe([(.0, .02), (.13, .02), (.135, 0), (.19, .33), (.205, .335), (.205, .35), (.18, .35), (.13, .06), (0, .06)], (.52, 1.05, -.04), STEEL, seg=24)
for i in range(5):
    a = i * 1.3
    x, y = .52 + math.cos(a) * .08, 1.05 + math.sin(a) * .08
    blob((x, y, .30), (.035, .07, .16), FISHM, rot=(.35 * math.sin(a), .35 * math.cos(a), a), sub=2)
    grid_surface([[(x + math.cos(a + s) * .03, y + math.sin(a + s) * .03, .42) for s in (-.5, 0, .5)], [(x + math.cos(a + s) * .13, y + math.sin(a + s) * .13, .56 - .05 * (s == 0)) for s in (-.8, 0, .8)]], FISHM)
tube([(.52 + math.cos(a) * .205, 1.05 + math.sin(a) * .06 + .07, .32 + math.sin(a) * .20) for a in (math.pi * i / 12 for i in range(13))], .010, STEEL, seg=6)
# jerrycan, tackle box, thermos, rope coil
box((.17, .42, .46), (-.60, 1.0, .19), JERRY, rot=(0, 0, .25), bevel=.045, seg=4)
for s in (-.07, 0, .07):
    box((.02, .24, .03), (-.60 + s, 1.0, .45), JERRY, rot=(0, 0, .25), bevel=.01)
for q in (.7, -.7):
    box((.182, .44, .03), (-.60, 1.0, .19), JERRY, rot=(q, 0, .25), bevel=.01)
cyl(.045, .07, (-.62, 1.20, .43), BRASS, seg=14)
box((.52, .28, .22), (.45, -.45, .08), OLIVE, rot=(0, 0, -.2), bevel=.025, seg=3)
box((.54, .30, .06), (.45, -.45, .21), OLIVE, rot=(0, 0, -.2), bevel=.025, seg=3)
box((.10, .05, .05), (.42, -.61, .17), BRASS, rot=(0, 0, -.2), bevel=.01)
lathe([(0, 0), (.07, 0), (.075, .02), (.075, .26), (.055, .29), (.055, .30), (.06, .30), (.06, .38), (.05, .40), (0, .40)], (-.45, -.55, -.03), JERRY, seg=18)
for i in range(5):
    torus(.20 - i * .006 + R.random() * .012, .026, (R.uniform(-.015, .015), 1.98 + R.uniform(-.015, .015), .02 + i * .045), ROPE, seg=28, rseg=6)
# rods in holders and landing net
for x, y, l, dx in ((.86, -.95, 3.0, .20), (.80, -1.12, 2.6, .42)):
    p = [(x + dx * t, y - 1.35 * t ** 1.1, .35 + l * t - .38 * t ** 3) for t in (i / 14 for i in range(15))]
    tube(p, .022, WOODD, seg=6, radius=lambda t: 1 - .82 * t)
    tube(p[:3], .036, RUBBER, seg=8)
    cyl(.06, .08, (x - .06, p[2][1], p[2][2] + .02), STEEL, rot=(0, math.pi / 2, 0), seg=14)
    for q in (5, 8, 11, 14):
        torus(.028, .006, (p[q][0], p[q][1] - .03, p[q][2]), STEEL, rot=(.5, 0, 0), seg=10, rseg=5)
tube([(-.86, .1, .42), (-.90, -.5, .86), (-.92, -1.03, 1.50)], .02, WOOD, seg=6)
hoop = [Vector((-.92, -1.25, 1.35)) + Vector((math.cos(a) * .27, math.sin(a) * .27 * .8, math.sin(a) * .27 * .55)) for a in (i * math.tau / 24 for i in range(24))]
tube(hoop, .016, STEEL, seg=6, closed=True)
for i in range(0, 24, 2):
    p = hoop[i]
    tube([p, p * .55 + Vector((-.92, -1.2, 1.08)) * .45, Vector((-.92, -1.18, .92))], .005, NETM, seg=4)
for q in (.33, .66):
    tube([p * (1 - q * .75) + Vector((-.92, -1.19, .98)) * q * .75 + Vector((0, 0, -.05)) for p in hoop], .005, NETM, seg=4, closed=True)
# pennant
tube([(-.80, -2.42, .55), (-.82, -2.52, 1.78)], .015, WOOD, seg=6)
fl = [[(-.82 - .02 * math.sin(u * 5), -2.52 - .62 * u, 1.74 - .30 * v * (1 - .55 * u) - .06 * u + .02 * math.sin(u * 6 + v)) for v in (0, .5, 1)] for u in (i / 12 for i in range(13))]
modify(grid_surface(fl, FLAGM, part="flag"), "SOLIDIFY", thickness=.008, offset=0)
pivot("flag", (-.82, -2.52, 1.6))

# ---------------------------------------------------------------- outboard
mp = dict(part="motor")
box((.36, .54, .40), (0, -2.86, .98), COWL, bevel=.11, seg=5, taper=.86, **mp)
box((.375, .555, .07), (0, -2.86, .82), COWLW, bevel=.03, seg=3, **mp)
box((.33, .48, .12), (0, -2.86, .74), COWL, bevel=.04, seg=3, taper=1.08, **mp)
box((.14, .30, .05), (0, -2.90, 1.19), COWL, bevel=.022, **mp)
for sx in (-1, 1):
    text("ВОЛНА", .078, .003, (sx * .192, -2.86, .83), JERRY, rot=(math.pi / 2, 0, sx * math.pi / 2), **mp)
    for i in range(4):
        box((.02, .17, .018), (sx * .176, -2.92, .93 + i * .045), RUBBER, bevel=.006, rot=(0, sx * -.10, 0), **mp)
box((.13, .26, .80), (0, -2.82, .32), COWL, bevel=.05, seg=3, taper=1.2, **mp)
box((.30, .44, .03), (0, -2.90, -.02), STEEL, bevel=.012, **mp)
lathe([(0, -.36), (.05, -.30), (.085, -.12), (.09, .10), (.075, .22), (0, .24)], (0, -2.93, -.24), COWL, rot=(math.pi / 2, 0, 0), seg=16, **mp)
box((.03, .24, .22), (0, -2.86, -.40), COWL, bevel=.012, taper_y=1.5, taper=1, **mp)
box((.28, .16, .34), (0, -2.60, .50), STEEL, bevel=.03, **mp)
for sx in (-1, 1):
    tube([(sx * .09, -2.62, .62), (sx * .09, -2.47, .66), (sx * .09, -2.42, .52)], .025, STEEL, seg=8, **mp)
tube(curve([(.03, -2.64, .78), (.10, -2.35, .84), (.14, -2.05, .86), (.16, -1.80, .87)], 12), .026, STEEL, seg=8, **mp)
tube([(.145, -2.0, .862), (.16, -1.76, .872)], .042, RUBBER, seg=10, **mp)
pivot("motor", (0, -2.62, .5))
for i in range(3):
    a = i * math.tau / 3
    pr = []
    for t in (0, .25, .5, .75, 1):
        r = .04 + .17 * t
        w = .10 * math.sin(math.pi * (.25 + .65 * t)) + .01
        pr.append([(math.cos(a + s * w / r * .8) * r, -3.22 + s * .055 * (1 - .4 * t), -.24 + math.sin(a + s * w / r * .8) * r) for s in (-1, 0, 1)])
    modify(grid_surface(pr, BRASS, part="prop"), "SOLIDIFY", thickness=.012, offset=0)
lathe([(0, 0), (.045, 0), (.05, .06), (.03, .14), (0, .16)], (0, -3.15, -.24), BRASS, rot=(math.pi / 2, 0, 0), seg=14, part="prop")
pivot("prop", (0, -3.2, -.24))

# ------------------------------------------------------------- the old man
D = dict(part="ded")
C = Vector((-.10, -1.42, 0))


def at(x, y, z):
    return (C.x + x, C.y + y, z)


# torso: quilted jacket as a lathe with drape
tors = []
for i in range(15):
    t = i / 14
    z = .37 + .80 * t
    rx = .36 + .05 * math.sin(t * 2.6) - .17 * smooth(.72, 1, t) + .025 * math.sin(t * 22)
    ry = .29 + .06 * math.sin(t * 2.8) - .12 * smooth(.72, 1, t) + .02 * math.sin(t * 22 + 1)
    tors.append([at(math.cos(a) * rx * (1 + .035 * math.sin(a * 9 + i)), math.sin(a) * ry + .05 * t, z) for a in (k * math.tau / 36 for k in range(36))])
modify(grid_surface(tors, JACKET, close_u=True, cap=True, **D), "SUBSURF", levels=1)
torus(.37, .035, at(0, 0, .43), OLIVE, seg=30, rseg=8, squash=1.2, **D).scale = (1, .84, 1)
torus(.19, .075, at(0, .05, 1.16), FUR, seg=26, rseg=10, squash=.9, **D)
torus(.165, .05, at(0, .06, 1.23), SCARF, seg=24, rseg=8, **D)
for i in range(4):
    cyl(.022, .02, at(.02, .345 + .022 * math.sin(i * .9 + .6), .56 + i * .15), BRASS, rot=(math.pi / 2, 0, 0), seg=12, **D)
box((.18, .05, .16), at(-.2, .305, .62), JACKET, rot=(0, 0, .35), bevel=.02, **D)
# legs and rubber boots
for sx in (-1, 1):
    tube(curve([at(sx * .16, 0, .45), at(sx * .19, .30, .50), at(sx * .20, .56, .46), at(sx * .20, .62, .24)], 16), .135, PANTS, seg=14, radius=lambda t: 1.08 - .3 * t, **D)
    tube(curve([at(sx * .20, .625, .34), at(sx * .20, .63, .16), at(sx * .20, .64, .02)], 8), .118, BOOT, seg=14, **D)
    torus(.118, .018, at(sx * .20, .625, .335), BOOT, seg=18, rseg=6, **D)
    blob(at(sx * .21, .74, .025), (.105, .20, .085), BOOT, sub=3, fn=lambda c: Vector((c.x, c.y, max(c.z, -.6))), **D)
    box((.20, .38, .035), at(sx * .21, .73, -.028), RUBBER, bevel=.015, vbevel=.08, **D)


def arm(sx, pts, part):
    c = curve([at(*p) for p in pts], 18)
    tube(c, .115, JACKET, seg=14, radius=lambda t: (1.12 - .28 * t) * (1 + .06 * math.sin(t * 38)), part=part)
    e, d = c[-1], (c[-1] - c[-3]).normalized()
    q = d.to_track_quat("Z", "Y").to_euler()
    torus(.088, .03, e, FUR, rot=q, seg=18, rseg=8, part=part)
    h = e + d * .10
    blob(h, (.085, .07, .10), OLIVE, rot=q, sub=3, part=part)
    blob(h + Vector((-.06 * sx, .03, .02)), (.032, .032, .065), OLIVE, rot=(.5, -.7 * sx, 0), sub=2, part=part)


arm(1, [(.30, .02, 1.02), (.44, -.12, .82), (.42, -.30, .76), (.30, -.36, .84)], "ded")
arm(-1, [(-.30, .04, 1.02), (-.46, .10, .80), (-.42, .32, .66), (-.28, .46, .62)], "armL")
pivot("armL", at(-.30, .04, 1.02))
pivot("ded", at(0, 0, .40))

# head
H = dict(part="head")
hc = Vector(at(0, .10, 1.50))
pivot("head", at(0, .06, 1.24))


def hd(x, y, z):
    return tuple(hc + Vector((x, y, z)))


def headshape(c):
    x, y, z = c
    if y > 0:
        y *= .92
        if -.1 < z < .3:
            y -= .10 * (1 - abs(z - .1) / .2)          # eye sockets
    x *= 1 - .16 * max(0, -z)
    return x, y, z


blob(hd(0, 0, 0), (.225, .235, .27), SKIN, sub=4, fn=headshape, **H)
blob(hd(0, .25, -.03), (.058, .075, .062), SKIN, sub=3, **H)                 # nose
for sx in (-1, 1):
    blob(hd(sx * .045, .225, -.045), (.034, .04, .032), SKIN, sub=2, **H)
    blob(hd(sx * .115, .175, -.045), (.066, .055, .05), SKIN, sub=3, **H)    # cheeks
    blob(hd(sx * .078, .182, .045), (.040, .034, .034), WHITE, sub=3, **H)
    blob(hd(sx * .076, .212, .044), (.017, .012, .019), BLACK, sub=2, **H)
    blob(hd(sx * .08, .186, .072), (.050, .040, .020), SKIN, rot=(.2, sx * .18, 0), sub=2, **H)
    blob(hd(sx * .08, .192, .018), (.044, .030, .013), SKIN, sub=2, **H)


def tuft(p, d, ln, r, mat, part, droop=.35, flat=.6):
    p, d = Vector(p), Vector(d).normalized()
    pts = [p, p + d * ln * .4, p + d * ln * .75 + Vector((0, 0, -droop * ln * .25)), p + d * ln * .95 + Vector((0, 0, -droop * ln * .6))]
    tube(pts, r, mat, seg=5, part=part, radius=lambda t: [1, 1.05, .62, .12][round(t * 3)], flat=flat, caps=True)


# beard: overlapping clumps, long in the middle
blob(hd(0, .10, -.20), (.18, .15, .15), BEARD, sub=3, noise_amt=.03, noise_scale=9, **H)
for ring in range(6):
    n = 15 - ring
    for i in range(n):
        a = (i / (n - 1) - .5) * (2.75 - ring * .22)
        z = -.05 - ring * .052 - .03 * math.cos(a)
        rr = .215 - ring * .012
        p = hd(math.sin(a) * rr, math.cos(a) * rr - .02 + ring * .006, z)
        d = (math.sin(a) * .45 + R.uniform(-.12, .12), math.cos(a) * .55, -1 + R.uniform(-.1, .1))
        tuft(p, d, .15 + .055 * ring * max(0, math.cos(a)) + R.uniform(0, .035), .036, BEARD, "head", droop=.2)
for sx in (-1, 1):
    for i in range(6):                                                       # moustache
        tuft(hd(sx * (.012 + i * .017), .262 - i * .010, -.085 + i * .002), (sx * (.7 + i * .16), .30, -.55 + i * .06), .135 + .012 * i, .026, BEARD, "head", droop=.1)
    for i in range(5):                                                       # brows
        tuft(hd(sx * (.03 + i * .024), .214 - i * .006, .088 + .006 * math.sin(i)), (sx * .9, .38, .18 - i * .08), .075, .019, BEARD, "head", droop=.5)
# ushanka
lathe([(.258, 0), (.272, .05), (.268, .15), (.235, .225), (.15, .262), (0, .272)], hd(0, -.012, .125), CLOTH, seg=32, scale=(1, 1.04), **H)
tube([hd(0, y, .125 + .272 * math.sqrt(max(0, 1 - (y / .29) ** 2)) ** .9 + .012) for y in (-.26, -.2, -.1, 0, .1, .2)], .010, OLIVE, seg=6, **H)


def furpatch(fnp, nu, nv, ln, r, part):
    """fnp(u,v) -> (point, normal)"""
    for i in range(nu):
        for j in range(nv):
            u, v = (i + .5 * (j % 2) + R.uniform(-.2, .2)) / nu, (j + R.uniform(-.2, .2)) / max(1, nv - 1)
            p, nrm = fnp(u, v)
            d = Vector(nrm) * .55 + Vector((R.uniform(-.3, .3), R.uniform(-.2, .2), -.75))
            tuft(p, d, ln * R.uniform(.8, 1.2), r, FUR, part, droop=.4, flat=.55)


def front(u, v):
    a = (u - .5) * 2.1
    n = Vector((math.sin(a), math.cos(a), .15))
    return Vector(hd(math.sin(a) * .285, math.cos(a) * .292, .185 + v * .13)), n


pr = [[hd(math.sin(a) * r, math.cos(a) * r * 1.02, z) for r, z in ((.262, .15), (.300, .165), (.312, .24), (.298, .31), (.262, .315))] for a in ((i / 16 - .5) * 2.1 for i in range(17))]
grid_surface(pr, FUR, **H)
furpatch(front, 22, 4, .058, .022, "head")


def back(u, v):
    a = math.pi + (u - .5) * 3.0
    n = Vector((math.sin(a), math.cos(a), .1))
    return Vector(hd(math.sin(a) * .272, math.cos(a) * .285, .06 + v * .13)), n


furpatch(back, 24, 3, .085, .026, "head")
for sx, nm in ((-1, "earL"), (1, "earR")):
    ep = dict(part=nm)
    piv = Vector(hd(sx * .27, -.01, .13))
    pivot(nm, piv)
    rows = []
    for i in range(9):
        t = i / 8
        w = .125 * (1 - .35 * t ** 2) * (1 if t < .9 else .7)
        rows.append([tuple(piv + Vector((sx * (.035 + .16 * t), -.0 + w * s, -.34 * t + .02))) for s in (-1, -.6, 0, .6, 1)])
    modify(grid_surface(rows, CLOTH, **ep), "SOLIDIFY", thickness=.045, offset=0)
    for i in range(6):
        for j in range(5):
            t, s = (i + R.uniform(-.2, .2)) / 5, (j - 2) / 2 * .9
            p = piv + Vector((sx * (.055 + .16 * t), .115 * s * (1 - .35 * t * t), -.34 * t + .03))
            tuft(p, (sx * .8, s * .5, -.8), .085, .027, FUR, nm, droop=.3, flat=.55)
    tube(curve([piv + Vector((sx * .19, 0, -.32)), piv + Vector((sx * .22, .02, -.42)), piv + Vector((sx * .20, -.01, -.52))], 8), .008, ROPE, seg=5, **ep)

for o, _ in PARTS:
    if tuple(o.scale) != (1, 1, 1):
        o.data.transform(Matrix.Translation(C) @ Matrix.Diagonal((*o.scale, 1)) @ Matrix.Translation(-C))
        o.scale = (1, 1, 1)

finalize("boat", size=2048, samples=12, paint=True, uv_margin=.0015, preview=[
    dict(cam=(5.2, 5.6, 3.6), target=(0, -.2, .75), res=(1100, 800)),
    dict(cam=(-3.6, -7.2, 3.8), target=(0, -.4, .7), res=(1100, 800)),
    dict(cam=(1.0, 1.0, 1.9), target=(-.1, -1.3, 1.25), lens=60, res=(900, 900)),
])
