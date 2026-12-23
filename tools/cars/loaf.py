"""LOAF - die-cast cab-over van.  tools/heavy.sh blender blender -b --python tools/cars/loaf.py"""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common_b import *

W, Y0, Y1, Z0, Z1 = .142, .058, .325, -.300, .300
B0, B1, WB, WT = .197, .285, .209, .2715           # cream band, window band
ZF, ZR, RT, HX = .176, -.166, .063, .1185           # axles, tyre radius, hub x
def ffd(p):
    x, y, z = p.T.copy(); u = np.clip((y - .2) / .125, 0, 1.3) ** 1.5; wf, wr = sstep(0, .3, z), sstep(0, -.3, z); k = (x / W) ** 2
    z = z + wf * (-.036 * u - .017 * k + .006 * np.exp(-((y - .135) / .06) ** 2)) + wr * (.013 * k + .013 * u)
    x = x * (1 - .078 * u - .045 * sstep(.125, .05, y)); y = y + sstep(.25, .325, y) * (.009 * (1 - k) + .004 * (1 - (z / .3) ** 2))
    return np.stack([x, y, z], 1)

reset(); M = Model(); box = RBox(W, Y0, Y1, Z0, Z1, .056, .066, .08, .052, ffd)
swage = lambda ab: .0016 * np.exp(-((ab[:, 1] - .1235) / .0034) ** 2)
def ribs(ab):
    x, z = ab.T; r = np.abs(((x + .0145) % .029) - .0145); return .0031 * sstep(.0068, .0022, r) * sstep(.103, .096, abs(x)) * sstep(.215, .2, z) * sstep(-.232, -.217, z)
C = {f: box.chart(f, swage) for f in 'LRFB'}; C['T'] = box.chart('T', ribs)
for f in 'LRFB': C[f].rect = (*C[f].rect[:2], Y0 - .004, Y1)
TW, TH = 2048, 1024; K = pack(list(C.values()), TW, TH)

rr = lambda x0, x1, y0, y1, r: sg.box(x0 + r, y0 + r, x1 - r, y1 - r).buffer(r, quad_segs=10)
disc = lambda x, y, r: sg.Point(x, y).buffer(r, quad_segs=16)
gapw = .00125
gl = lambda g: g.boundary.buffer(gapw) if g.geom_type == 'Polygon' else g.buffer(gapw)
both = lambda f: unary_union([f(1), f(-1)])

arches = unary_union([disc(z, .066, .0805).union(sg.box(z - .0805, 0, z + .0805, .066)) for z in (ZF, ZR)])
fw = shapely.affinity.skew(rr(.082, .197, WB, WT, .015), 0, 0) if hasattr(shapely, 'affinity') else rr(.082, .197, WB, WT, .015)
sidew = [fw] + [rr(a, b, WB, WT, .015) for a, b in ((-.052, .040), (-.156, -.064), (-.252, -.168))]
fdoor = rr(.064, .214, .068, .279, .012); mdoor = rr(-.067, .052, .068, .279, .012)
frontw = [rr(.0065, .121, WB, WT, .016), rr(-.121, -.0065, WB, WT, .016)]
rearw = [rr(.013, .092, WB, WT, .015), rr(-.092, -.013, WB, WT, .015)]
HL, IND, TL = (.0845, .1455), (.0885, .1835), (.1205, .128)
grille = unary_union([rr(x - .0023, x + .0023, .131, .168, .0022) for x in np.arange(-4, 5) * .0092])
rdoor = rr(-.103, .103, .068, .279, .012)
feat = {
    'L': dict(win=sidew, arch=arches, gap=gl(fdoor).union(gl(rr(-.262, -.205, .15, .186, .006)))),
    'R': dict(win=sidew, arch=arches, gap=gl(fdoor).union(gl(mdoor))),
    'F': dict(win=frontw, hole=both(lambda s: disc(s * HL[0], HL[1], .0255)).union(both(lambda s: disc(s * IND[0], IND[1], .0085))), slot=grille),
    'B': dict(win=rearw, gap=gl(rdoor).union(sg.LineString([(0, .068), (0, .279)]).buffer(gapw)), hole=both(lambda s: disc(s * TL[0], TL[1], .0125)))}
WALL = [(0, 0), (.0009, -.0003), (.0015, -.001), (.0016, -.002), (.0016, -.0068)]
LIP = [(0, 0), (.001, .0004), (.0022, .002), (.0036, .0042), (.0052, .0054), (.0068, .0053), (.008, .004), (.0083, .0024), (.0083, -.014)]
RIM = [(0, 0), (.0009, -.0003), (.0015, -.0012), (.0016, -.002), (.0016, -.010)]
band = lambda a, b: 'decal' if B0 < b < B1 else 'paint'
GB = lines(Y0, Y1, .03, [(.112, .135, .0023), (.262, Y1, .009)])
GA = {'L': lines(Z0, Z1, .03, [(Z0, -.248, .0075), (.22, Z1, .008)]), 'F': lines(-W, W, .025, [(-W, -.086, .008), (.086, W, .008)])}; GA['R'], GA['B'] = GA['L'], GA['F']
panels = []
for f in 'LRFB':
    ch, ft = C[f], feat[f]; a0, a1 = ch.rect[:2]; P = sg.box(a0 - .1, Y0, a1 + .1, Y1 + .1); ed = [(sg.LineString([(a0 - .1, Y0), (a1 + .1, Y0)]), RIM)]; hol = []
    for n, pr in (('win', WALL), ('arch', LIP), ('gap', WALL), ('hole', WALL), ('slot', WALL)):
        if n in ft:
            g = unary_union(ft[n]); P = P.difference(g); ed.append((g, pr))
            if n in ('win', 'arch', 'hole'): hol.append(g)
    sheet(M, ch, P, 'paint', GA[f], GB, ed, splits=[(a0 - .01, B0, a1 + .01, B0), (a0 - .01, B1, a1 + .01, B1)], matfn=band); panels.append((ch, P))
    liner = sg.box(a0 - .1, Y0 + .001, a1 + .1, Y1 + .1).difference(unary_union(hol))
    sheet(M, ch, liner, 'interior', lines(a0, a1, .04, [(a0, a0 + .05, .02), (a1 - .05, a1, .02)]), lines(Y0, Y1, .05, [(.27, Y1, .02)]), d0=-.0062, tol=3e-4)
    for w in ft['win']:                                             # glass + rubber gasket
        sheet(M, ch, w.buffer(-.0012), 'glass', GA[f], GB, d0=-.0022, clear=.004)
        strip(M, ch, ring_pts(w, ch), True, [(-.0044, -.0024), (-.0042, -.0002), (-.0032, .0014), (-.0014, .0022), (.0006, .0022), (.0021, .0015), (.0029, .0003), (.003, -.0006)], 'rubber')
    seam = [(a0, 0), (a1, 0)]
    for y, pr, mt in ((B0, [(-.0024, -.0004), (-.0022, .0009), (-.0012, .0019), (0, .0022), (.0012, .0019), (.0022, .0009), (.0024, -.0004)], 'chrome'),
                      (B1, [(-.0026, -.0005), (-.0024, .0022), (-.0014, .0042), (0, .0046), (.0012, .0038), (.002, .002), (.0036, -.0004)], 'paint')):
        pts = path_pts([(a1, y), (a0, y)], ch); strip(M, ch, pts, False, pr, mt)
T = C['T']; tP = sg.box(-W - .1, Z0 - .1, W + .1, Z1 + .1)
sheet(M, T, tP, 'paint', lines(-W, W, .02, [(-.1045, .1045, .00225), (-W, -.107, .007), (.107, W, .007)]), lines(Z0, Z1, .035, [(Z0, -.25, .009), (-.235, -.214, .004), (.198, .217, .004), (.225, Z1, .009)])); panels.append((T, tP))
sheet(M, box.chart('T'), tP, 'interior', lines(-W, W, .05, [(.09, W, .02), (-W, -.09, .02)]), lines(Z0, Z1, .06, [(Z0, -.25, .02), (.23, Z1, .02)]), d0=-.0062)

for f in 'LR':                                                      # wheel wells, door hardware
    ch = C[f]; sd = 1 if f == 'L' else -1
    for z in (ZF, ZR):
        a = disc(z, .066, .0738).union(sg.box(z - .0738, 0, z + .0738, .066)); c = [(z + .0738, Y0 - .004)] + arc(z, .066, .0738, 0, 180, 22) + [(z - .0738, Y0 - .004)]
        strip(M, ch, c, False, [(0, .001), (0, -.03), (0, -.052)], 'under'); sheet(M, ch, a.intersection(sg.box(-1, Y0 - .003, 1, 1)), 'under', [z], [.09], d0=-.052)
        rbox(M, (sd * (HX + .001), .046, z - .083), (.046, .042, .003), .0014, 'rubber', Rm=rot((1, 0, 0), 6))
    def handle(a, b, l=.024):
        p = np.vstack([ch.PD([(a, b)], -.001), ch.PD([(a, b)], .0065), ch.PD([(a + l, b)], .0065), ch.PD([(a + l, b)], -.001)])
        tube(M, fillet_path(p, .005, 5), rrect(.0042, .0032, .0012, 2), 'chrome'); lathe(M, [(0, .0022), (.0028, .002), (.0034, .001), (.0036, -.001)], 12, 'chrome', ch.P([(a - .006, b)])[0], ch.N([(a - .006, b)])[0])
    handle(.072, .182)
    if f == 'R': handle(-.06, .182)
    for a, bs in [(.2155, (.12, .182, .262))] + ([(.0535, (.09, .182, .262))] if f == 'R' else []):
        for b in bs: p = ch.PD([(a, b - .006), (a, b + .006)], .0012); tube(M, p, circ(.0024, 8), 'steel')
    b0 = ch.PD([(.205, .222)], 0)[0]; hd = b0 + A([sd * .034, .016, .016])   # mirrors
    tube(M, smooth_path([b0, b0 + A([sd * .018, .002, .010]), hd + A([0, -.012, 0]), hd + A([0, .002, .001])], 5), circ(.0014, 7), 'chrome')
    Rm = rot((0, 1, 0), sd * -14); rbox(M, hd, (.026, .037, .007), .0034, 'chrome', 2, Rm); rbox(M, hd + Rm @ A([0, 0, -.0032]), (.0215, .0325, .002), .0009, 'plate' if 0 else 'steel', 1, Rm)
    if f == 'L':
        q = (-.105, .16); lathe(M, [(0, .003), (.006, .0028), (.0084, .002), (.009, .0006), (.0092, -.001)], 24, 'chrome', ch.P([q])[0], ch.N([q])[0])
    q = (.262, .1535); lathe(M, [(0, .0034), (.003, .003), (.0048, .0016), (.005, -.001)], 16, 'amber', ch.P([q])[0], ch.N([q])[0], squash=(1.35, .9))

F, B = C['F'], C['B']
def lamp(ch, q, r, lensmat, bez=.0065, tilt=.5, seg=36, bmat='chrome'):
    c, n = ch.P([q])[0], ch.N([q])[0]; ax = unit(n * tilt + A([0, 0, np.sign(n[2])]) * (1 - tilt)); k = r / .02
    lathe(M, [(r * .95, -.005), (r * .97, bez * .35), (r * 1.05, bez * .85), (r * 1.14, bez), (r * 1.24, bez * .86), (r * 1.32, bez * .4), (r * 1.35, -.004), (r * 1.35, -.014)], seg, bmat, c, ax)
    lathe(M, [(0, bez * 1.05), (r * .3, bez), (r * .55, bez * .82), (r * .78, bez * .5), (r * .93, bez * .1), (r * .98, -.003)], seg, lensmat, c, ax, uvr=r); return c + ax * bez
heads, tails = {}, {}
for s, n in ((1, 'L'), (-1, 'R')):
    heads[n] = lamp(F, (s * HL[0], HL[1]), .0203, 'headlight', .0078)
    lamp(F, (s * IND[0], IND[1]), .0066, 'amber', .004, .8, 20)
    tails[n] = lamp(B, (s * TL[0], TL[1]), .0098, 'taillight', .005, .75, 28); lamp(B, (s * (TL[0] - .001), TL[1] + .031), .0066, 'amber', .004, .75, 20)
    # wipers
    piv = (s * .036 - .012, WB - .0062); tip = (piv[0] + .030, WB + .030)
    lathe(M, [(0, .006), (.0022, .0058), (.003, .0045), (.0032, -.001)], 12, 'steel', F.P([piv])[0], F.N([piv])[0])
    tube(M, np.vstack([F.PD([piv], .0045), F.PD([((piv[0] + tip[0]) / 2, (piv[1] + tip[1]) / 2)], .0062), F.PD([tip], .0038)]), rrect(.0022, .0012, .0005, 2), 'steel')
    bl = np.linspace(-.029, .029, 8); d = unit(A([.92, .40])); tube(M, F.PD(A(tip) + bl[:, None] * d, .0022), rrect(.0016, .0036, .0006, 2), 'black'); tube(M, F.PD(A(tip) + bl[1:-1, None] * d, .0042), rrect(.0022, .001, .0004, 2), 'steel')
def wrap(y, d, front=True, zend=.262):
    L_, R_, Fc = C['L'], C['R'], F if front else B; ze = Z1 if front else Z0; s = 1 if front else -1; n = 9
    a = np.linspace(s * zend, ze, n)[:-1]; x = np.linspace(-W, W, 33); p = np.vstack([R_.PD(np.stack([a, a * 0 + y], 1), d), Fc.PD(np.stack([x, x * 0 + y], 1), d), L_.PD(np.stack([a[::-1], a * 0 + y], 1), d)])
    p[:, 1] = y; return p
bsec = [(.001, -.0125), (-.0022, -.0122), (-.0034, -.0105), (-.0036, -.006), (-.0024, -.0035), (-.0022, 0), (-.0024, .0035), (-.0036, .006), (-.0034, .0105), (-.0022, .0122), (.001, .0125), (.002, .011), (.002, -.011)]
tube(M, wrap(.0815, .0098), bsec, 'chrome', up=(0, 1, 0)); tube(M, wrap(.0815, .0085, False, .275), bsec, 'chrome', up=(0, 1, 0))
for s in (1, -1):
    for ch, x in ((F, .078), (B, .085)):
        c = ch.PD([(s * x, .0815)], .0145)[0]; rbox(M, c, (.0105, .036, .0085), .0036, 'chrome', 2)
    c = F.P([(s * .047, .11)])[0] + A([0, -.001, .0155]); ax = unit(A([s * .06, 0, 1]))   # fog lamps
    lathe(M, [(.0122, .002), (.0126, .0045), (.0138, .0052), (.0148, .004), (.015, .001), (.0138, -.004), (.0105, -.009), (.005, -.012), (0, -.0126)], 30, 'chrome', c, ax)
    lathe(M, [(0, .0056), (.004, .0053), (.008, .0042), (.0112, .002), (.0124, 0)], 30, 'headlight', c, ax, uvr=.0124)
    tube(M, [c + A([0, -.012, -.004]), c + A([0, -.022, -.004])], circ(.0022, 8), 'steel')
def plate(ch, q, d, txt):
    c, n = ch.PD([q], d)[0], ch.N([q])[0]; u, v, w = frame(n); Rm = np.stack([u, v, w], 1); rbox(M, c, (.058, .0145, .0016), .0007, 'plate', 1, Rm)
    cu = bpy.data.curves.new('t', 'FONT'); cu.body = txt; cu.size = .0135; cu.align_x = cu.align_y = 'CENTER'; cu.resolution_u = 2; cu.offset = .00018; o = bpy.data.objects.new('t', cu); bpy.context.collection.objects.link(o); bpy.context.view_layer.update()
    me = o.to_mesh(); me.calc_loop_triangles(); V = A([tuple(x.co) for x in me.vertices]); f = [tuple(t.vertices) for t in me.loop_triangles]; V[:, 2] = .00095
    M.emit(c + V @ Rm.T, np.repeat(w[None], len(V), 0), f, 'black'); bpy.data.objects.remove(o)
plate(F, (0, .0815), .0152, '03·40 SH'); plate(B, (-.052, .118), .0025, '03·40 SH')
tube(M, fillet_path(np.vstack([B.PD([(.010, .186)], -.001), B.PD([(.010, .186)], .007), B.PD([(.010, .160)], .007), B.PD([(.010, .160)], -.001)]), .004, 4), rrect(.004, .0032, .0012, 2), 'chrome')
for s in (1, -1):
    for b in (.09, .182, .262): tube(M, B.PD([(s * .1045, b - .006), (s * .1045, b + .006)], .0012), circ(.0024, 8), 'steel')

# interior
rbox(M, (0, .078, -.01), (.235, .012, .53), .004, 'interior'); rbox(M, (0, .186, .238), (.215, .026, .045), .010, 'interior', 2); rbox(M, (0, .115, .20), (.07, .07, .09), .015, 'interior', 2)
def seat(x, y, z, w, h=.095):
    rbox(M, (x, y, z), (w, .028, .062), .011, 'seat', 2); rbox(M, (x, y + h / 2 + .006, z - .034), (w, h, .02), .009, 'seat', 2, rot((1, 0, 0), -10)); rbox(M, (x, y - .025, z), (w * .8, .03, .045), .004, 'under')
for x in (.052, -.052): seat(x, .125, .105, .072)
for z in (-.06, -.17): seat(0, .125, z, .19, .085)
sc = A([.054, .212, .178]); ax = unit(A([0, .75, -.66])); u, v, w = frame(ax); t = np.linspace(0, 2 * math.pi, 28, endpoint=False)
tube(M, sc + .0255 * (np.cos(t)[:, None] * u + np.sin(t)[:, None] * v), circ(.0019, 6), 'black', closed=True); lathe(M, [(0, .003), (.004, .0026), (.006, 0), (.0062, -.004)], 14, 'black', sc, ax)
for a in (90, 210, 330): e = sc + .025 * (math.cos(math.radians(a)) * u + math.sin(math.radians(a)) * v); tube(M, [sc, e], rrect(.003, .0015, .0005, 2), 'chrome')
tube(M, [sc, sc - ax * .06], circ(.003, 8), 'black')
# chassis
rbox(M, (0, .056, 0), (.17, .022, .57), .005, 'under'); rbox(M, (0, .056, .005), (.262, .016, .165), .004, 'under'); rbox(M, (0, .06, -.268), (.255, .012, .045), .004, 'under'); rbox(M, (0, .064, .272), (.235, .012, .03), .004, 'under')
for z in (ZF, ZR):
    tube(M, [(-.1, .063, z), (.1, .063, z)], circ(.0075, 12), 'under'); lathe(M, [(0, .017), (.009, .015), (.016, .008), (.018, 0), (.016, -.008), (.009, -.015), (0, -.017)], 16, 'under', (.02, .06, z), (0, 0, 1))
tube(M, smooth_path([(-.05, .047, .1), (-.055, .044, -.05), (-.06, .043, -.2), (-.078, .044, -.27), (-.08, .043, -.312)], 5), circ(.0052, 12), 'steel', caps=False); lathe(M, [(0, .0), (.0048, 0)], 12, 'black', (-.08, .043, -.309), (0, 0, -1))
lathe(M, [(0, .045), (.010, .044), (.0135, .041), (.0135, -.041), (.010, -.044), (0, -.045)], 18, 'steel', (-.058, .043, -.09), (0, 0, 1))

# wheel (left): chunky off-road tyre, steel rim
M.tag = 'wheel'; HW = .0238; NP = 20; p_ = 2 * math.pi * RT / NP
sh = lambda pts: sg.Polygon(pts)
blocks = [sh([(p_ * .06, -HW * 1.06), (p_ * .60, -HW * 1.06), (p_ * .66, -HW * .55), (p_ * .50, -HW * .44), (p_ * .10, -HW * .50)]), sh([(p_ * .56, HW * 1.06), (p_ * 1.10, HW * 1.06), (p_ * 1.10, HW * .50), (p_ * .70, HW * .44), (p_ * .54, HW * .55)]),
          sh([(p_ * .14, -HW * .34), (p_ * .56, -HW * .30), (p_ * .70, HW * .02), (p_ * .44, HW * .10), (p_ * .20, -HW * .06)]), sh([(p_ * .64, HW * .34), (p_ * 1.06, HW * .30), (p_ * 1.2, -HW * .02), (p_ * .94, -HW * .10), (p_ * .70, HW * .06)])]
tyre(M, RT, HW, .0375, NP, blocks, .0046)
lathe(M, [(.0290, .0055), (.0305, .0075), (.0318, .012), (.0332, .0165), (.0352, .0186), (.0370, .0186), (.0381, .0172), (.0383, .0140)], 48, 'wheel', ax=(1, 0, 0))
dep = lambda r: .0060 + .0085 * sstep(.0225, .0125, r)
dch = Chart(lambda ab: np.stack([dep(np.hypot(*ab.T)), ab[:, 1], ab[:, 0]], 1), (-1, 1, -1, 1), -1)
holes = unary_union([shapely.transform(disc(0, 0, .0030), lambda q, t=t: q * [1.0, 1.0] + [.0252 * math.cos(t), .0252 * math.sin(t)]) for t in np.arange(8) * math.pi / 4])
sheet(M, dch, disc(0, 0, .0302).difference(holes), 'wheel', np.arange(-.03, .031, .0032), np.arange(-.03, .031, .0032), [(holes, [(0, 0), (.0005, -.0002), (.0007, -.0008), (.0007, -.004)]), (disc(0, 0, .0302).boundary, None)], r=.0007, R=.0004, clear=.0012)
lathe(M, [(0, -.0045), (.037, -.0045)], 24, 'under', ax=(1, 0, 0)); lathe(M, [(0, -.012), (.037, -.012)][::-1], 24, 'under', ax=(1, 0, 0))
lathe(M, [(0, .0232), (.0035, .0229), (.0068, .0215), (.0088, .0192), (.0094, .0165), (.0095, .012)], 28, 'chrome', ax=(1, 0, 0))
for k in range(5): t = k * 2 * math.pi / 5; lathe(M, [(0, .0032), (.0015, .0031), (.0021, .0025), (.0021, -.002)], 6, 'steel', (dep(.0135), .0135 * math.cos(t), .0135 * math.sin(t)), (1, 0, 0))

print('TRIS', M.tris('body'), M.tris('wheel'))
hubs = {f'wheel_{a}{b}': (HX if b == 'L' else -HX, RT, ZF if a == 'F' else ZR) for a in 'FR' for b in 'LR'}
finish(M, 'loaf', panels, TW, TH, K, hubs, dict(exhaust=(-.08, .043, -.316), head_L=heads['L'], head_R=heads['R'], tail_L=tails['L'], tail_R=tails['R']))
