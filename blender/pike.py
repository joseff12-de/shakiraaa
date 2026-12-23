"""The giant pike, 15 m of it. Nodes: body (with fins and tail), jaw, eyes, finL, finR."""
import math
import random

from kit import *

reset()
R = random.Random(11)


def lerp_table(tab, y):
    if y <= tab[0][0]:
        return tab[0][1:]
    for a, b in zip(tab, tab[1:]):
        if y <= b[0]:
            t = (y - a[0]) / (b[0] - a[0])
            t = t * t * (3 - 2 * t) * .5 + t * .5
            return tuple(p + (q - p) * t for p, q in zip(a[1:], b[1:]))
    return tab[-1][1:]


#        y      half-w  top    bottom
BODY = [(-7.0, .13, .34, -.34), (-6.2, .20, .36, -.36), (-5.2, .36, .50, -.48), (-4.0, .58, .76, -.70), (-2.5, .78, .96, -.90),
        (-.5, .90, 1.05, -1.04), (1.6, .92, 1.04, -1.06), (3.0, .90, .95, -1.02), (3.9, .88, .86, -.96), (4.5, .84, .80, -.88)]
HEAD = [(4.5, .84, .80), (4.95, .80, .74), (5.35, .74, .56), (5.9, .66, .40), (6.6, .62, .31), (7.3, .56, .25), (7.75, .40, .15), (7.95, .14, .04)]
JAW = [(4.1, .74, -.80), (4.6, .78, -.84), (5.3, .72, -.70), (6.1, .64, -.55), (6.9, .59, -.43), (7.6, .50, -.33), (8.05, .34, -.24), (8.25, .10, -.12)]


def mouth(y):
    t = max(0, min(1, (y - 4.3) / 3.7))
    return -.30 + .22 * t + .05 * math.sin(t * math.pi * 2)


def sup(a, e):
    c = math.cos(a)
    return math.copysign(abs(c) ** e, c)


# ---------------------------------------------------------------- materials
def skin(g):
    cz = g.z
    ax = g.math("ABSOLUTE", g.x)
    back = g.rmap(g.add(cz, g.mul(g.sub(g.noise(1.1, 5, .65), .5), .7)), -.25, .75)
    belly = g.rmap(g.add(cz, g.mul(g.sub(g.noise(2.0, 4, .6, off=5), .5), .35)), -.45, -.85)
    c = g.mix(back, hexc("#6f7a2c"), hexc("#1b2a17"))
    # bean-shaped pale spots in loose rows
    v = g.node("ShaderNodeMapping", {0: g.co, 3: (.0, 1.35, 2.6)}).outputs[0]
    warp = g.node("ShaderNodeVectorMath", {0: v, 1: g.node("ShaderNodeTexNoise", {"Vector": g.co, "Scale": 1.6}).outputs[1]}, operation="ADD").outputs[0]
    sp = g.rmap(g.voro(1.35, vec=warp, rand=.75), .30, .22)
    ring = g.rmap(g.voro(1.35, vec=warp, rand=.75), .42, .30)
    body = g.rmap(g.y, 4.4, 3.4)
    c = g.mix(g.mul(ring, .45), c, hexc("#141d10"))
    c = g.mix(g.mul(sp, g.mixf(body, .22, .85)), c, hexc("#c9bf6d"))
    c = g.mix(belly, c, hexc("#d8cfa6"))
    # scales
    sv = g.node("ShaderNodeMapping", {0: g.co, 3: (6.5, 6.0, 9.0)}).outputs[0]
    sc = g.voro(1.0, vec=sv, rand=.35)
    se = g.voro(1.0, feature="DISTANCE_TO_EDGE", vec=sv, rand=.35)
    line = g.mul(g.rmap(se, .10, .0), body)
    c = g.mix(g.mul(line, .55), c, hexc("#0e130a"))
    head = g.sub(1.0, body)
    veins = g.math("ABSOLUTE", g.sub(g.noise(2.6, 3, .55, dist=1.5, off=2), .5))
    c = g.mix(g.mul(g.mul(head, g.rmap(veins, .05, .0)), .55), c, hexc("#b9ad58"))
    slime = g.noise(1.5, 6, .7, off=11)
    moss = g.mul(g.rmap(slime, .58, .70), g.rmap(g.up(), .1, .8))
    c = g.mix(g.mul(moss, .75), c, hexc("#33401a"))
    h = g.add(g.mul(g.mul(g.sub(1.0, sc), body), 2.6), g.mul(line, -2.2))
    h = g.add(h, g.mul(g.mul(head, g.noise(9, 5, .7)), 1.6))
    return dict(color=c, rough=g.mixf(moss, g.mixf(belly, .27, .40), .8), height=h)


def fin_fn(g):
    n = g.noise(2.3, 5, .65)
    blot = g.rmap(g.noise(1.9, 4, .7, off=6), .50, .60)
    c = g.mix(g.rmap(n, .35, .65), hexc("#8a3a1a"), hexc("#c0702f"))
    return dict(color=g.mix(g.mul(blot, .85), c, hexc("#27220f")), rough=.42)


SKINM = material("pike", skin, var=.10, dirt=.55, dirt_col="#0c0f08", dirt_dist=.30, wear=.20, wear_col="#a9a37c", wear_rough=.6, bump=.12, bump_scale=30, bump_dist=.03, bevel=.02)
FIN = material("fin", fin_fn, dirt=.25, bump=.5, bump_scale=18, bump_dist=.02, bevel=0)
FLESH = material("flesh", lambda g: dict(color=g.mix(g.rmap(g.noise(2.4, 5, .65), .35, .7), hexc("#6d1a19"), hexc("#c9685a")), height=g.mul(g.math("SINE", g.mul(g.y, 16)), 1.6)), rough=.26, dirt=.9, dirt_col="#1b0405", dirt_dist=.9, bump_dist=.03)
TOOTH = material("tooth", lambda g: dict(color=g.mix(g.rmap(g.noise(7, 4), .4, .7), hexc("#efe6c8"), hexc("#b59a5c"))), rough=.24, dirt=.8, dirt_col="#4a2414", dirt_dist=.16, bevel=0)
RUST = material("rust", color="#6b3a22", rough=.75, metal=.4, wear=.5, wear_col="#93908a", wear_metal=1, dirt=.7, bump=.7)
CHROME = material("chrome", color="#cfcac0", rough=.2, metal=1, wear=.2, wear_col="#c23a22", dirt=.5)
POLE = material("pole", color="#7a5a38", rough=.8, wear=.3, wear_col="#b5976b", dirt=.8)
NET = material("netm", color="#a49a72", rough=.95, dirt=.5, bevel=0)
SCAR = material("scar", color="#b98a80", rough=.4, dirt=.5, dirt_col="#57211d")
EYE = raw("eye", "#e0a21c", rough=.06, emit="#ffb21f", strength=.35)
PUPIL = raw("pupil", "#050403", rough=.04)

# -------------------------------------------------------------------- body
SEG = 44


def loop(y, w, t, b):
    pts = []
    for k in range(SEG):
        a = k * math.tau / SEG
        s = math.sin(a)
        x, z = sup(a, .92) * w, (t if s > 0 else -b) * math.copysign(abs(s) ** .92, s)
        gill = math.exp(-((y - 3.55 + .55 * abs(s) ** 2) / .16) ** 2)              # gill cover edge
        x *= 1 + .075 * gill * (1 if abs(s) < .92 else .4)
        x *= 1 + .03 * math.exp(-((y - 4.15) / .45) ** 2)
        n = noise3((x, y * .8, z), .9, 3) * .035
        pts.append((x * (1 + n), y, z * (1 + n)))
    return pts


rows = [loop(y, *lerp_table(BODY, y)) for y in [-7 + i * (11.5 / 92) for i in range(93)]]
body = grid_surface(rows, SKINM, close_u=True)

# upper head: skin over the top, palate underneath
H = 26
ux, pal = [], []
for i in range(41):
    y = 4.5 + 3.45 * i / 40
    w, t = lerp_table(HEAD, y)
    m = mouth(y)
    top = []
    for k in range(H + 1):
        a = math.pi * k / H
        s = max(0, math.sin(a))
        x = sup(a, .80) * w
        z = m + (t - m) * s ** .85
        brow = math.exp(-((y - 5.0) / .34) ** 2) * math.exp(-((abs(a - math.pi / 2) - .72) / .22) ** 2)
        x *= 1 + .16 * brow
        z += .13 * brow
        nos = math.exp(-((y - 6.0) / .10) ** 2) * math.exp(-((abs(a - math.pi / 2) - .55) / .13) ** 2)
        z -= .05 * nos
        lip = math.exp(-((s - .12) / .10) ** 2)
        x *= 1 + .05 * lip
        z += noise3((x * 1.4, y * 1.4, z), 1.2, 3) * .022
        top.append((x, y, z))
    ux.append(top)
    pal.append([top[0]] + [(w * .86 * math.cos(math.pi * k / 10), y, m + .02 + (t - m) * .55 * math.sin(math.pi * k / 10)) for k in range(11)] + [top[-1]])
for g_, y in ((ux, 8.06), (pal, 7.9)):                                      # close the snout
    g_.append([(0, y, mouth(7.95) + .03)] * len(g_[0]))
grid_surface(ux, SKINM)
grid_surface(pal, FLESH)
# throat
th = []
for i in range(9):
    t = i / 8
    y = 4.62 - 3.2 * t
    q = 1 - .72 * t
    th.append([(math.cos(a) * .80 * q, y, -.10 + math.sin(a) * (.62 if math.sin(a) > 0 else .66) * q - .1 * t) for a in (k * math.tau / 22 for k in range(22))])
grid_surface(th, FLESH, close_u=True)
for i in range(4):                                                         # gill rakers seen through the mouth
    y = 4.35 - i * .22
    tube([(math.cos(a) * .72, y - .25 * abs(math.cos(a)), -.12 + math.sin(a) * .56) for a in (k * math.tau / 26 for k in range(26))], .055, FLESH, seg=6, closed=True)
# gill covers: overlapping plates
for sx in (-1, 1):
    pl = []
    for i in range(13):
        u = i / 12
        row = []
        for k in range(13):
            a = -1.05 + 2.0 * k / 12
            ed = 3.32 + .42 * (a / 1.05) ** 2
            y = 4.55 + (ed - 4.55) * u
            w, t, b = lerp_table(BODY, y)
            off = 1.02 + .085 * math.sin(u * math.pi * .72) + (.0 if u < .97 else -.05)
            row.append((sx * abs(math.cos(a)) ** .92 * w * off, y, (t if a > 0 else -b) * math.copysign(abs(math.sin(a)) ** .92, a) * off))
        pl.append(row)
    modify(grid_surface(pl, SKINM), "SOLIDIFY", thickness=.05, offset=0)

# --------------------------------------------------------------- lower jaw
J = dict(part="jaw")
pivot("jaw", (0, 4.35, -.34))
lo, fl = [], []
for i in range(41):
    y = 4.1 + 4.15 * i / 40
    w, b = lerp_table(JAW, y)
    m = mouth(max(4.3, y)) - .03 + .10 * max(0, (y - 7.3) / .9) ** 2
    row = []
    for k in range(H + 1):
        a = -math.pi * k / H
        s = max(0, -math.sin(a))
        x = sup(a, .72) * w
        z = m + (b - m) * s ** .8
        x *= 1 + .05 * math.exp(-((s - .12) / .1) ** 2)
        z += noise3((x * 1.3, y * 1.3, z + 7), 1.1, 3) * .025
        row.append((x, y, z))
    lo.append(row)
    fl.append([row[0]] + [(w * .84 * math.cos(math.pi * k / 10), y, m - .01 + (b - m) * .62 * max(0, math.sin(math.pi * k / 10)) ** .8) for k in range(11)] + [row[-1]])
for g_, y in ((lo, 8.36), (fl, 8.2)):
    g_.append([(0, y, .06)] * len(g_[0]))
grid_surface(lo, SKINM, **J)
grid_surface(fl, FLESH, **J)
blob((0, 5.9, -.44), (.34, 1.25, .13), FLESH, sub=4, fn=lambda c: Vector((c.x * (1 - .25 * max(0, c.y)), c.y, c.z - .25 * (1 - abs(c.x)) * (c.z > 0) * .6)), **J)
for i in range(5):                                                         # sensory pores
    for sx in (-1, 1):
        y = 4.9 + i * .6
        w, b = lerp_table(JAW, y)
        blob((sx * w * .66, y, b * .86 + .0), (.035, .055, .03), FLESH, sub=2, **J)


def tooth(p, d, ln, r, part):
    p, d = Vector(p), Vector(d).normalized()
    b = Vector((0, -.32, 0)) * ln
    tube([p - d * ln * .12, p + d * ln * .35 + b * .10, p + d * ln * .72 + b * .42, p + d * ln + b], r, TOOTH, seg=8, part=part, radius=lambda t: [1.15, .92, .55, .05][round(t * 3)])
    torus(r * 1.1, r * .42, p + d * ln * .02, FLESH, rot=d.to_track_quat("Z", "Y").to_euler(), seg=10, rseg=5, part=part)


for sx in (-1, 1):
    y = 4.75
    i = 0
    while y < 8.0:                                                         # lower: big canines
        w, b = lerp_table(JAW, y)
        big = i % 3 == 1
        ln = (.50 if big else .24) * R.uniform(.85, 1.15) * (1 - .25 * max(0, (y - 7.2)))
        tooth((sx * w * .90, y, mouth(y) - .05), (sx * .10, .12, 1), ln, .068 if big else .042, "jaw")
        y += (.27 if big else .20) * R.uniform(.9, 1.1)
        i += 1
    y = 4.85
    while y < 7.8:                                                         # upper: dense and small, fangs at the snout
        w, t = lerp_table(HEAD, y)
        ln = (.17 + .20 * max(0, (y - 6.6)) * (R.random() > .4)) * R.uniform(.85, 1.15)
        tooth((sx * w * .90, y, mouth(y) + .04), (sx * .06, .10, -1), ln, .040 + .03 * ln, "body")
        y += .175 * R.uniform(.85, 1.15)
    for y in [5.2 + .30 * q for q in range(8)]:                            # palatine rows
        w, t = lerp_table(HEAD, y)
        tooth((sx * w * .42, y, mouth(y) + .16), (0, -.35, -1), .15, .036, "body")

# --------------------------------------------------------------------- eyes
for sx in (-1, 1):
    c = Vector((sx * .655, 5.05, .40))
    ax = Vector((sx * .86, .30, .42)).normalized()
    q = ax.to_track_quat("Z", "Y").to_euler()
    blob(c, (.205, .205, .17), EYE, rot=q, sub=4, part="eyes")
    blob(c + ax * .096, (.115, .085, .085), PUPIL, rot=q, sub=3, part="eyes")
    torus(.205, .062, c + ax * .035, SKINM, rot=q, seg=28, rseg=10)
    lid = [[c + Matrix.Rotation(a, 3, ax) @ (Vector((0, 0, 1)) - ax * ax.z).normalized() * rr + ax * h for a in (-1.35 + 2.7 * k / 14 for k in range(15))] for rr, h in ((.30, -.02), (.25, .11), (.17, .165), (.10, .16))]
    modify(grid_surface(lid, SKINM), "SOLIDIFY", thickness=.04, offset=0)


# -------------------------------------------------------------------- fins
def fin(base, tip, rays, part="body", bulge=.12, jag=.10, thick=.05, wave=.05, axis=Vector((1, 0, 0))):
    """base/tip: polylines of equal length; membrane sags between rays."""
    n = rays * 4
    rows = []
    for i in range(n + 1):
        t = i / n
        b, e = poly(base, t), poly(tip, t)
        rib = abs(math.sin(t * rays * math.pi))
        ln = 1 - jag * rib - .06 * R.random() * (rib > .5)
        row = []
        for j in range(9):
            u = j / 8
            p = b + (e - b) * u * ln
            p += axis * (math.sin(u * 3 + t * 5) * wave * u + (.5 - rib) * thick * (1 - .4 * u))
            row.append(p)
        rows.append(row)
    ob = modify(grid_surface(rows, FIN, part=part), "SOLIDIFY", thickness=.035, offset=0)
    for i in range(rays + 1):
        t = i / rays
        b, e = poly(base, t), poly(tip, t)
        tube([b + (e - b) * u + axis * math.sin(u * 3 + t * 5) * wave * u for u in (0, .3, .6, .9, 1.02)], .034, FIN, seg=6, part=part, radius=lambda q: 1 - .75 * q)
    return ob


def poly(p, t):
    p = [Vector(q) for q in p]
    f = t * (len(p) - 1)
    i = min(int(f), len(p) - 2)
    return p[i].lerp(p[i + 1], f - i)


fin([(0, -3.2, .82), (0, -4.2, .68), (0, -5.3, .46)], [(0, -3.9, 1.75), (0, -5.1, 1.95), (0, -6.2, 1.15)], 13)                           # dorsal, far back
fin([(0, -3.6, -.74), (0, -4.5, -.58), (0, -5.3, -.44)], [(0, -4.3, -1.55), (0, -5.3, -1.62), (0, -6.0, -.98)], 11)                    # anal
fin([(0, -6.7, .30), (0, -7.0, .12), (0, -7.05, 0), (0, -7.0, -.12), (0, -6.7, -.30)],
    [(0, -8.6, 1.75), (0, -8.45, .95), (0, -7.95, 0), (0, -8.45, -.95), (0, -8.6, -1.75)], 18, jag=.07)                                # tail
for sx, nm in ((-1, "finL"), (1, "finR")):
    pivot(nm, (sx * .80, 3.0, -.55))
    fin([(sx * .78, 3.15, -.45), (sx * .80, 3.0, -.58), (sx * .76, 2.85, -.72)], [(sx * 1.75, 2.55, -.55), (sx * 2.0, 1.75, -.95), (sx * 1.45, 1.55, -1.35)], 9, part=nm, axis=Vector((0, .3, 1)))
    fin([(sx * .55, -.2, -.88), (sx * .52, -.45, -.90), (sx * .48, -.7, -.90)], [(sx * 1.25, -.9, -1.25), (sx * 1.2, -1.5, -1.55), (sx * .8, -1.6, -1.5)], 7, axis=Vector((0, .3, 1)))

# ------------------------------------------------- trophies of past anglers
tube([(.55, .6, .82), (1.05, .1, 1.75), (1.5, -.4, 2.6)], .055, POLE, seg=8)
tube([(.50, .66, .70), (.62, .54, .95)], .085, RUST, seg=8)
tube(curve([(.72, .42, 1.15), (.9, -.2, 1.02), (.95, -1.2, .75), (1.02, -2.2, .55), (.98, -2.9, .2)], 20), .022, NET, seg=5)
tube([(-.62, -1.4, .72), (-1.1, -2.0, 1.45)], .05, POLE, seg=8)
for x, y, z, s in ((.66, 6.4, -.05, 1), (-.62, 7.0, -.02, .8), (.70, 5.6, -.45, .9)):  # spinner lures hooked in the lips
    sx = math.copysign(1, x)
    tube(curve([(x - sx * .06, y, z + .08), (x + sx * .10, y, z + .10), (x + sx * .12, y, z - .08), (x + sx * .03, y, z - .14)], 10), .016, CHROME, seg=6)
    blob((x + sx * .13, y - .02, z - .10 - .22 * s), (.022, .10 * s, .20 * s), CHROME, sub=3)
    tube(curve([(x + sx * .13, y, z + .10), (x + sx * .3, y - .5, z + .25), (x + sx * .45, y - 1.2, z + .02), (x + sx * .4, y - 1.8, z - .3)], 14), .008, NET, seg=4)
for a, b in (((.60, 1.9, .74), (.90, .9, .15)), ((.72, 1.65, .62), (.95, .75, -.05)), ((.45, 2.1, .86), (.82, 1.1, .38)), ((-.5, 5.5, .50), (-.62, 6.3, .16))):   # healed claw marks
    p = [Vector(a).lerp(Vector(b), t) for t in (i / 8 for i in range(9))]
    q = []
    for v in p:
        w, t, bb = lerp_table(BODY, v.y) if v.y < 4.5 else (*lerp_table(HEAD, v.y), 0)
        an = math.atan2(v.z / (t if v.z > 0 else -bb or 1), abs(v.x) / w)
        q.append((math.copysign(abs(math.cos(an)) ** .92 * w * 1.012, v.x), v.y, (t if v.z > 0 else -bb) * math.copysign(abs(math.sin(an)) ** .92, an) * 1.012))
    tube(q, .045, SCAR, seg=6, radius=lambda t: math.sin(math.pi * (.08 + .84 * t)), flat=.6)

finalize("pike", size=2048, samples=12, uv_margin=.0012, preview=None)
jaw = bpy.data.objects["jaw"]
render(os.path.join(OUT, "pike.png"), cam=(13, 13, 4.5), target=(0, .8, 0), lens=45, res=(1300, 700))
jaw.rotation_euler.x = -.75
render(os.path.join(OUT, "pike_open.png"), cam=(5.5, 14, 2.2), target=(0, 5.2, -.3), lens=48, res=(1100, 800))
