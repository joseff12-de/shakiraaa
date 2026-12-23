"""KOPEK - boxy sedan with a loaded roof rack.  tools/heavy.sh blender blender -b --python tools/cars/kopek.py"""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common_b import *

W, Y0, Y1, Z0, Z1 = .128, .035, .130, -.296, .296            # lower body
GW, GY0, GY1, GZ0, GZ1 = .110, .112, .2055, -.172, .102      # greenhouse
ZF, ZR, RT, HW, HX = .188, -.172, .048, .0195, .1105; RA = .058; YC = .1125
def ffd(p):
    x, y, z = p.T.copy(); k = np.minimum((x / W) ** 2, 1.2); up = sstep(.055, .13, y); wf, wr = sstep(.1, .3, z), sstep(-.1, -.3, z)
    e = .0011; dn = np.logaddexp(0, (YC - y) / e) * e; ov = np.logaddexp(0, (y - YC) / e) * e         # crisp character line at YC
    f = 1 - (.42 * dn ** 2 / .077 + .34 * ov + .0021 * np.exp(-((y - .1045) / .0035) ** 2)) / W
    f = f * (1 - .035 * sstep(.13, .31, abs(z)))
    y = y + up * (.0045 * (1 - k) - .013 * np.clip((z - .1) / .2, 0, 1) ** 1.6 - .008 * np.clip((-z - .17) / .13, 0, 1) ** 1.5)
    z = z - wf * .010 * k + wr * (.007 * k + .008 * sstep(.075, .135, y)) - wf * .004 * sstep(.075, .04, y)
    return np.stack([x * f, y, z], 1)
def gffd(p):
    x, y, z = p.T.copy(); h = np.clip((y - .13) / .0755, -.3, 1.2); k = np.minimum((x / GW) ** 2, 1.2)
    a = np.clip((z + .02) / .12, 0, 1.2) ** 1.1; b = np.clip((-.02 - z) / .15, 0, 1.2) ** 1.1
    z2 = z - a * (h * .056 + .011 * k) + b * (h * .040 + .008 * k)
    y = y + sstep(.17, .2055, y) * (.0055 * (1 - k) + .003 * (1 - ((z + .035) / .137) ** 2))
    return np.stack([x * (1 - .135 * h), y, z2], 1)

reset(); M = Model(); lo = RBox(W, Y0, Y1, Z0, Z1, .017, .013, .017, .017, ffd); gh = RBox(GW, GY0, GY1, GZ0, GZ1, .017, .016, .02, .022, gffd)
C = {f: lo.chart(f) for f in 'LRFBT'}; G = {f: gh.chart(f) for f in 'LRFBT'}; YB = .1372
for f in 'LRFB': C[f].rect = (*C[f].rect[:2], Y0 - .004, Y1); G[f].rect = (*G[f].rect[:2], YB - .003, GY1); G[f].name = f.lower()
TW, TH = 2048, 1024; K = pack(list(C.values()) + list(G.values()), TW, TH)
rr = lambda x0, x1, y0, y1, r: sg.box(x0 + r, y0 + r, x1 - r, y1 - r).buffer(r, quad_segs=8)
disc = lambda x, y, r: sg.Point(x, y).buffer(r, quad_segs=14)
gapw = .0011
ln = lambda *p: sg.LineString(p).buffer(gapw, join_style='round')
both = lambda f: unary_union([f(1), f(-1)])

# ---- greenhouse foot: fillet curve on the deck
def deck_param(xz):
    ab = xz.copy()
    for _ in range(12): ab += xz - C['T'].P(ab)[:, [0, 2]]
    return ab
def foot(f, n):
    a0, a1 = G[f].rect[:2]; fine = np.linspace(0, 1, 5)[:-1] * .02; a = np.r_[a0 + fine, np.linspace(a0 + .02, a1 - .02, n), a1 - fine[::-1]]
    wall = np.stack([a, a * 0 + YB], 1); Pw, Nw = G[f].P(wall), G[f].N(wall); nh = Nw.copy(); nh[:, 1] = 0; nh = unit(nh)
    dn = G[f].P(wall - A([0, .004])); c = Pw + (dn - Pw) * 1.4
    d = deck_param((c + nh * .0062)[:, [0, 2]]); return wall, Pw, Nw, d, C['T'].P(d), C['T'].N(d), c
loop = []
for f, n, rev in (('F', 7, 0), ('L', 9, 1), ('B', 7, 1), ('R', 9, 0)):
    wall, Pw, Nw, d, Pd, Nd, c = foot(f, n); c[:, 1] = Pd[:, 1]; t = np.linspace(0, 1, 5)[None, :, None]
    V = (1 - t) ** 2 * Pw[:, None] + 2 * t * (1 - t) * c[:, None] + t * t * Pd[:, None]; N = unit(Nw[:, None] * (1 - t) + Nd[:, None] * t)
    UV = np.repeat(G[f].uv(wall)[:, None], 5, 1); M.emit(V.reshape(-1, 3), N.reshape(-1, 3), grid_faces(len(wall), 5), 'paint', UV.reshape(-1, 2)); loop += list(d[::-1] if rev else d)
hole = sg.Polygon(loop).buffer(0)

# ---- feature curves
arches = unary_union([disc(z, RT, RA).union(sg.box(z - RA, 0, z + RA, RT)) for z in (ZF, ZR)]); X = .2
fillr = both(lambda s: rr(min(s * .090, s * .1155), max(s * .090, s * .1155), .0705, .1085, .003)); trunkx = .0865
grille = rr(-.1135, .1135, .0665, .1085, .007)
feat = {'L': dict(arch=arches, gap=unary_union([ln((.094, X), (.094, .047), (-.018, .047), (-.018, X)), ln((-.018, .047), (-.105, .047), (-.105, .047)), ln((-.122, X), (-.122, .09))])),
        'F': dict(hole=grille), 'B': dict(hole=fillr, gap=ln((-trunkx, X), (-trunkx, .0665), (trunkx, .0665), (trunkx, X))),
        'T': dict(foot=hole.buffer(-.0041), gap=unary_union([ln((-.103, .118), (-.103, .2745), (.103, .2745), (.103, .118), (-.103, .118)), ln((-trunkx, -X * 2), (-trunkx, -.186), (trunkx, -.186), (trunkx, -X * 2))] +
             [ln((s * .1, z), (s * .3, z)) for s in (1, -1) for z in (.094, -.018, -.122)]), slot=unary_union([rr(x - .0085, x + .0085, .1125, .1145, .0009) for x in np.arange(-3, 4) * .022]))}
feat['R'] = feat['L']
WALL = [(0, 0), (.0011, -.0009), (.0012, -.0058)]; DEEP = WALL[:2] + [(.0012, -.0095)]
LIP = [(0, 0), (.0015, .0008), (.003, .0026), (.0045, .0032), (.0059, .0024), (.0065, .0008), (.0065, -.012)]; RIM = [(0, 0), (.0011, -.0009), (.0012, -.008)]
cz = lambda a, b, r, st: lines(a, b, st, [(a, a + r, r / 1.5), (b - r, b, r / 1.5)])
GB = np.array([.05, .065, .08, .092, .0995, .1045, .1095, .1118, .1132, .1170, .1235, Y1])
GAs = {'L': cz(Z0, Z1, .018, .05), 'F': cz(-W, W, .018, .04)}; GAs['R'], GAs['B'] = GAs['L'], GAs['F']; GAs['T'] = cz(-W, W, .013, .032); GTB = cz(Z0, Z1, .017, .04)
panels = []
for f in 'LRFBT':
    ch, ft = C[f], feat[f]; a0, a1, b0, b1 = ch.rect; T_ = f == 'T'; P = sg.box(a0 - .1, (b0 - .1) if T_ else Y0, a1 + .1, b1 + .1)
    ed = [] if T_ else [(sg.LineString([(a0 - .1, Y0), (a1 + .1, Y0)]), RIM)]; hol = []
    for n, pr in (('foot', None), ('arch', LIP), ('gap', WALL), ('hole', DEEP), ('slot', WALL)):
        if n in ft:
            P = P.difference(ft[n]); ed.append((ft[n], pr))
            if n in ('arch', 'hole', 'foot'): hol.append(ft[n])
    sheet(M, ch, P, 'paint', GAs[f], GTB if T_ else GB, ed, r=.0012, R=.0029 if n == 'foot' else .0018); panels.append((ch, P))
    lin = sg.box(a0 - .1, (b0 - .1) if T_ else Y0 + .001, a1 + .1, b1 + .1).difference(unary_union(hol))
    sheet(M, ch, lin, 'interior', cz(a0, a1, .016, .12), cz(b0, b1, .016, .12), d0=-.0052, tol=4e-4)

# ---- greenhouse
sidew = [rr(-.0095, .0775, .1445, .1885, .0065), rr(-.1135, -.0265, .1445, .1885, .0065)]; bars = [.0545]
gfeat = {'L': dict(win=sidew, gap=unary_union([ln((.0865, 0), (.0865, .1935), (-.018, .1935), (-.018, 0)), ln((-.018, .1935), (-.122, .1935), (-.122, 0))]), slot=unary_union([rr(z - .0013, z + .0013, .158, .174, .0012) for z in (-.1325, -.1405, -.1485)])),
         'F': dict(win=[rr(-.0955, .0955, .1435, .193, .010)]), 'B': dict(win=[rr(-.089, .089, .1455, .1905, .010)]), 'T': dict(win=[])}; gfeat['R'] = gfeat['L']
GGB = np.array([.15, .16, .172, .182, .1895, .1935, .1975, .2015, GY1])
for f in 'LRFBT':
    ch, ft = G[f], gfeat[f]; a0, a1, b0, b1 = ch.rect; T_ = f == 'T'; bb = b0 - .1 if T_ else YB; ga = cz(a0, a1, .02, .04); gb = cz(b0, b1, .02, .035) if T_ else GGB
    P = sg.box(a0 - .1, bb, a1 + .1, b1 + .1); ed = [] if T_ else [(sg.LineString([(a0 - .1, bb), (a1 + .1, bb)]), None)]; hol = []
    if not T_: P = sg.box(a0 - .1, bb - .0012, a1 + .1, b1 + .1)
    for n, pr in (('win', WALL), ('gap', WALL), ('slot', WALL)):
        if n in ft and ft[n]:
            g = unary_union(ft[n]); P = P.difference(g); ed.append((g, pr))
            if n == 'win': hol.append(g)
    sheet(M, ch, P, 'paint', ga, gb, ed, r=.0012, R=.0012 if f in 'LR' else .002); panels.append((ch, P))
    lin = sg.box(a0 - .1, bb - .01, a1 + .1, b1 + .1); sheet(M, ch, lin.difference(unary_union(hol)) if hol else lin, 'interior', cz(a0, a1, .02, .12), cz(b0, b1, .02, .12), d0=-.0052, tol=4e-4, rect=(a0, a1, b0 - (0 if T_ else .01), b1))
    for w in ft['win']:
        sheet(M, ch, w.buffer(-.001), 'glass', ga, np.array([.155, .168, .18]), d0=-.002, clear=.006); q = ring_pts(w, ch, 3e-4)
        strip(M, ch, q, True, [(-.0036, -.0022), (-.0031, -.0002), (-.0016, .0006), (-.0006, .0006)], 'rubber')
        strip(M, ch, q, True, [(-.0009, .0002), (-.0003, .0016), (.0012, .0015), (.002, -.0004)], 'chrome')
    if f in 'LR':
        for z in bars: strip(M, ch, path_pts([(z, .146), (z, .187)], ch), False, [(-.0013, -.002), (-.0011, -.0003), (0, .0003), (.0011, -.0003), (.0013, -.002)], 'chrome')
        strip(M, ch, path_pts([(.080, .1972), (-.155, .1972)] if f == 'L' else [(.080, .1972), (-.155, .1972)], ch), False, [(-.0022, -.0004), (-.0019, .0026), (-.0006, .0034), (.0008, .0026), (.0016, -.0004)], 'chrome', caps=True)

# ---- side furniture, wheel wells
for f in 'LR':
    ch = C[f]; sd = 1 if f == 'L' else -1; g = G[f]
    for z in (ZF, ZR):
        r = RA - .0053; c = [(z + r, Y0 - .003)] + arc(z, RT, r, 0, 180, 14) + [(z - r, Y0 - .003)]
        strip(M, ch, c, False, [(0, .001), (0, -.025), (0, -.047)], 'under'); sheet(M, ch, disc(z, RT, r).union(sg.box(z - r, 0, z + r, RT)).intersection(sg.box(-1, Y0 - .002, 1, 1)), 'under', [z], [.07], d0=-.047)
    for a0, a1 in ((ZF - RA - .009, .0962), (.0918, -.0158), (-.0202, ZR + RA + .009)): strip(M, ch, path_pts([(a0, .0765), (a1, .0765)], ch), False, [(-.0019, -.0003), (-.0014, .0012), (0, .0018), (.0014, .0012), (.0019, -.0003)], 'chrome', caps=True)
    handle(M, ch, -.0125, .0985, .022, .0062, .0036); handle(M, ch, -.1155, .0985, .022, .0062, .0036)
    for a in (.0145, -.0885): lathe(M, [(0, .0016), (.0014, .0014), (.0017, -.001)], 8, 'chrome', ch.P([(a, .0985)])[0], ch.N([(a, .0985)])[0])
    q = (.254, .0985); rbox(M, ch.PD([q], .0008)[0], (.004, .0058, .013), .0018, 'amber', 1)
    b0 = ch.PD([(.080, .1245)], -.001)[0]; hd = b0 + A([sd * .0185, .0205, .005])
    tube(M, smooth_path([b0, b0 + A([sd * .007, .007, .002]), hd + A([-sd * .003, -.006, 0]), hd], 2), circ(.0017, 6), 'chrome', scale=np.linspace(1.5, .8, 7))
    Rm = rot((0, 1, 0), sd * -14); rbox(M, hd, (.0255, .0165, .007), .0034, 'chrome', 1, Rm); rbox(M, hd + Rm @ A([0, 0, -.0032]), (.0215, .0125, .002), .0009, 'steel', 1, Rm)
q = (-.145, .1045 - .002); lathe(M, [(0, .0012), (.006, .0011), (.0068, .0006), (.007, -.001)], 20, 'chrome', C['R'].P([q])[0], C['R'].N([q])[0]) if 0 else None

# ---- nose
F, B = C['F'], C['B']; heads = {}
sheet(M, F, grille.buffer(.002), 'black', np.linspace(-.1, .1, 7), [.087], d0=-.0094)
gq = ring_pts(grille, F, 3e-4); strip(M, F, gq, True, [(-.0034, -.009), (-.003, .0008), (-.0014, .0024), (.0004, .0022), (.0016, .001), (.002, -.0006)], 'chrome')
for y in np.linspace(.0725, .1025, 6): strip(M, F, path_pts([(.111, y), (-.111, y)], F, 3e-4), False, [(-.0014, -.0085), (-.0011, -.0045), (0, -.0036), (.0011, -.0045), (.0014, -.0085)], 'chrome')
for x in (-.0135, 0, .0135): strip(M, F, [(x, .070), (x, .105)], False, [(-.0011, -.006), (-.0008, -.0034), (0, -.0029), (.0008, -.0034), (.0011, -.006)], 'chrome')
for s, n in ((1, 'L'), (-1, 'R')):
    a = lamp(M, F, (s * .0895, .0875), .0149, 'headlight', .0062, .35, 24, d=-.0015, back=-.010); b = lamp(M, F, (s * .0498, .0875), .0132, 'headlight', .0056, .35, 22, d=-.0015, back=-.010); heads[n] = (a + b) / 2
    piv = (s * .034 - .016, .1392); tip = (piv[0] + .032, .1595); g = G['F']        # wipers
    lathe(M, [(0, .0056), (.0022, .0052), (.0028, .004), (.003, -.002)], 10, 'steel', g.P([piv])[0], g.N([piv])[0])
    tube(M, np.vstack([g.PD([piv], .0042), g.PD([((piv[0] + tip[0]) / 2, (piv[1] + tip[1]) / 2)], .0056), g.PD([tip], .0036)]), rrect(.002, .0011, .0005, 2), 'steel')
    bl = np.linspace(-.029, .029, 6); d = unit(A([.95, .26])); tube(M, g.PD(A(tip) + bl[:, None] * d, .0021), rrect(.0015, .0034, .0006, 2), 'black'); tube(M, g.PD(A(tip) + bl[1:-1, None] * d, .0039), rrect(.002, .0009, .0004, 2), 'steel')
TAPER = np.r_[.62, .92, np.ones(21), .92, .62]        # bumper ends tuck in and taper
def wrap(y, d, front, zend):
    Fc = F if front else B; ze = Z1 if front else Z0; s = 1 if front else -1; da = np.array([.0012, .006, d, d, d, d, d])[:, None]; a = np.array([zend, zend + .003, zend + .009, .272, .28, .287, .2925]) * s
    x = np.r_[-.1262, -.121, -.112, np.linspace(-.09, .09, 5), .112, .121, .1262]
    p = np.vstack([C['R'].PD(np.stack([a, a * 0 + y], 1), da), Fc.PD(np.stack([x, x * 0 + y], 1), d), C['L'].PD(np.stack([a[::-1], a * 0 + y], 1), da[::-1])]); p[:, 1] = y; return p
blade = [(.0015, -.0088), (-.0012, -.0086), (-.0036, -.0066), (-.0044, -.003), (-.0036, -.0008), (-.0036, .0008), (-.0044, .003), (-.0036, .0066), (-.0012, .0086), (.0015, .0088)]; YBM = .0495
tube(M, wrap(YBM, .0085, True, .256), blade, 'chrome', up=(0, 1, 0), scale=TAPER); tube(M, wrap(YBM, .0085, False, .246), blade, 'chrome', up=(0, 1, 0), scale=TAPER)
for s in (1, -1):
    for ch in (F, B):
        sg_ = 1 if ch is F else -1; c = ch.PD([(s * .058, YBM)], .0118)[0]; c[1] = YBM + .001
        rbox(M, c, (.0105, .029, .0100), .0044, 'chrome', 1); rbox(M, c + A([0, 0, sg_ * .0046]), (.0055, .021, .003), .0014, 'rubber', 1)
plate(M, F, (0, YBM), .0135, '05·55 SH')

# ---- tail
tails = {}
for s, n in ((1, 'L'), (-1, 'R')):
    x0, x1 = sorted((s * .0905, s * .115)); box_ = rr(x0, x1, .071, .108, .003); sheet(M, B, box_.buffer(.001), 'black', [s * .1], [.09], d0=-.0055)
    strip(M, B, ring_pts(box_, B, 3e-4), True, [(-.0021, -.005), (-.0018, .0012), (-.0006, .0028), (.0007, .0024), (.0017, .0008), (.002, -.0006)], 'chrome')
    PIL_ = [(0, 0), (.0012, -.0006), (.002, -.0022), (.002, -.006)]
    for y0, y1, m in ((.0730, .0808, 'plate'), (.0812, .0958, 'taillight'), (.0962, .1062, 'amber')):
        g = sg.box(x0 + .0021, y0, x1 - .0021, y1); sheet(M, B, g, m, np.linspace(x0, x1, 4), np.linspace(y0, y1, 3), [(g.boundary, PIL_)], r=.002, R=.0004, d0=.0022, clear=.003)
    tails[n] = B.PD([(s * .1027, .0885)], .004)[0]
plate(M, B, (0, .0785), .0018, '05·55 SH'); rbox(M, B.PD([(0, .0885)], .0025)[0], (.03, .0036, .006), .0016, 'chrome', 1)
lathe(M, [(0, .0024), (.0022, .0022), (.0036, .001), (.0038, -.001)], 14, 'chrome', B.P([(0, .1005)])[0], B.N([(0, .1005)])[0])
strip(M, B, path_pts([(.083, .1105), (-.083, .1105)], B), False, [(-.0013, -.0003), (-.0009, .0011), (0, .0015), (.0009, .0011), (.0013, -.0003)], 'chrome', caps=True)
tube(M, smooth_path([(-.055, .031, .08), (-.06, .031, -.15), (-.068, .031, -.25), (-.07, .030, -.29)], 4), circ(.0048, 10), 'steel', caps=False)
lathe(M, [(.0058, -.012), (.0076, -.0115), (.0078, .013), (.0072, .0145), (.0064, .0135), (.0062, .002), (0, .001)][::-1], 18, 'chrome', (-.07, .030, -.298), (0, 0, -1), ang=62); lathe(M, [(0, .0022), (.0061, .0022)], 12, 'black', (-.07, .030, -.298), (0, 0, -1))
tube(M, [C['T'].P([(-.108, .150)])[0], C['T'].P([(-.108, .150)])[0] + A([-.004, .125, -.05])], circ(.0007, 5), 'steel', scale=[1.3, .7]); lathe(M, [(0, .006), (.0014, .0055), (.0026, .0012), (.0034, -.001)], 10, 'chrome', C['T'].P([(-.108, .150)])[0], (0, 1, 0))

# ---- cabin and chassis
rbox(M, (0, .05, -.03), (.215, .01, .27), .003, 'interior'); rbox(M, (0, .124, .083), (.19, .022, .042), .008, 'interior', 1); rbox(M, (0, .08, .12), (.2, .08, .012), .003, 'interior'); rbox(M, (0, .09, -.155), (.2, .075, .012), .003, 'interior'); rbox(M, (0, .1355, -.150), (.19, .003, .05), .001, 'interior')
for x in (.047, -.047): seat(M, x, .092, .012, .068, .078)
seat(M, 0, .092, -.082, .176, .072); steering(M, (.047, .1475, .052), .0225)
rbox(M, (0, .0405, .008), (.206, .012, .21), .003, 'under'); rbox(M, (0, .036, 0), (.115, .012, .57), .003, 'under'); rbox(M, (0, .042, .272), (.225, .012, .034), .003, 'under'); rbox(M, (0, .042, -.264), (.225, .012, .05), .003, 'under')
for z in (ZF, ZR): tube(M, [(-.095, RT, z), (.095, RT, z)], circ(.006, 8), 'under')
lathe(M, [(0, .013), (.009, .011), (.0135, 0), (.009, -.011), (0, -.013)], 12, 'under', (0, .043, ZR), (0, 0, 1))

# ================================================================ roof rack + dacha load
RY, RX, RZ0, RZ1 = .2275, .079, -.128, .048; nb = len(M.parts); cx = lambda z: A([RX, 0, z])
frame_ = lambda y, i=0: fillet_path([(-RX + i, y, RZ0 + i), (RX - i, y, RZ0 + i), (RX - i, y, RZ1 - i), (-RX + i, y, RZ1 - i)], .016, 5, closed=True)
tube(M, frame_(RY), circ(.0019, 6), 'chrome', closed=True); tube(M, frame_(RY + .0135), circ(.0019, 6), 'chrome', closed=True)
for s in (1, -1):
    for z in (.032, -.04, -.112):
        gp = G['L' if s > 0 else 'R'].PD([(z + .002, .1972)], .0028)[0]; top = A([s * RX, RY + .0135, z]); mid = A([s * RX, RY, z])
        tube(M, fillet_path([gp + A([s * .0006, -.004, 0]), gp + A([s * .0016, .004, 0]), mid + A([0, -.003, 0]), top], .008, 3), rrect(.0046, .0024, .0008, 2), 'chrome', up=(0, 0, 1)); rbox(M, gp + A([s * .0016, .000, 0]), (.0045, .0085, .0095), .0014, 'steel', 1)
    for x in (.026,): 
        for z in (RZ0, RZ1): tube(M, [(s * x, RY, z), (s * x, RY + .0135, z)], circ(.0014, 6), 'chrome', caps=False)
for z in np.linspace(RZ0 + .016, RZ1 - .016, 6): rbox(M, (0, RY + .0012, z), (2 * RX - .002, .0030, .0125), .0009, 'wood', 1)
L0 = len(M.parts); YL = RY + .0029
# cargo atlas: carpet [0,.5]x[0,1], leather [.5,1]x[0,.5], cloth [.5,1]x[.5,.9], rope [.5,1]x[.92,1]
S0, SS, Sr = A([-.026, YL + .0195, .006]), A([.098, .038, .066]), rot((0, 1, 0), 5)
loc = lambda p: S0 + Sr @ A(p)
rbox(M, S0, SS, .0065, 'cargo', 1, Sr, div=(2, 1, 1), uv=lambda f, a, b: np.stack([.52 + .46 * a, .02 + .44 * b], 1))
for x in (-.029, .029):                                                              # straps
    h = SS / 2 + .0007; tube(M, [loc(p) for p in fillet_path([(x, h[1], h[2]), (x, -h[1], h[2]), (x, -h[1], -h[2]), (x, h[1], -h[2])], .0065, 5, closed=True)], rrect(.0016, .0075, .0006, 2), 'strap', closed=True, up=Sr @ A([1, 0, 0])); rbox(M, loc((x, .006, h[2] + .0008)), (.0105, .0085, .0024), .0008, 'brass', 1, Sr)
h = SS / 2 + .0004; tube(M, [loc(p) for p in fillet_path([(-h[0], .003, -h[2]), (h[0], .003, -h[2]), (h[0], .003, h[2]), (-h[0], .003, h[2])], .0065, 5, closed=True)], rrect(.0012, .0022, .0004, 2), 'brass', closed=True, up=(0, 1, 0))
for sx in (1, -1):
    for sy in (1, -1):
        for sz in (1, -1): rbox(M, loc(A([sx, sy, sz]) * (SS / 2 - .0052)), (.0125, .0125, .0125), .0058, 'strap', 1, Sr)
tube(M, [loc(p) for p in smooth_path([(-.013, .002, h[2]), (-.012, .002, h[2] + .006), (0, .002, h[2] + .0085), (.012, .002, h[2] + .006), (.013, .002, h[2])], 4)], rrect(.004, .003, .0012, 2), 'strap')
# rolled carpet: a real spiral
CC, CR, CL, turns, th = A([.0535, YL + .0205, -.036]), .0205, .212, 3.6, .0026
def spiral(n, r0, r1, a0, a1): t = np.linspace(a0, a1, n); r = np.linspace(r0, r1, n); return np.stack([r * np.cos(t), r * np.sin(t)], 1)
ta = 2 * math.pi * turns; pitch = (CR - .005) / turns; e0 = 1.9
sp = spiral(34, CR - pitch, CR, ta - 2 * math.pi + e0, ta + e0); zz = np.linspace(-CL / 2, CL / 2, 7); Rc = rot((0, 1, 0), -2.5) @ rot((1, 0, 0), .8)
sag = lambda P: P @ Rc.T + CC + np.stack([0 * P[:, 0], -.0035 * np.clip((abs(P[:, 2]) - .07) / .036, 0, 2) ** 2, 0 * P[:, 0]], 1)
arcl = np.r_[0, np.cumsum(np.linalg.norm(np.diff(sp, axis=0), axis=1))]; V = np.stack([np.r_[p, z] for p in sp for z in zz]); rn = unit(sp); N = np.stack([np.r_[p, 0] for p in rn for z in zz]); UV = np.stack([[.005 + .49 * (l / arcl[-1]), (z / CL + .5)] for l in arcl for z in zz])
M.emit(sag(V), N @ Rc.T, grid_faces(34, 7), 'cargo', UV)
sf = spiral(62, .004, CR, e0, ta + e0); so = sf; si = sf - unit(sf) * th
for s in (1, -1):
    zE = s * CL / 2; zi = zE - s * .012; k = len(sf); ring = lambda q, z: np.c_[q, np.full(k, z)]; uvc = np.stack([np.linspace(.01, .49, k), np.full(k, .004)], 1)
    fp = lambda V, N, U=None: M.emit(sag(V), N @ Rc.T, grid_faces(2, k), 'cargo', np.vstack([uvc, uvc]) if U is None else U)
    fp(np.vstack([ring(si, zE), ring(so, zE)]), np.tile([0, 0, s], (2 * k, 1)))
    fp(np.vstack([ring(si, zE), ring(si, zi)]), np.tile(np.c_[-unit(sf), np.zeros(k)], (2, 1))); fp(np.vstack([ring(so, zE), ring(so, zi)]), np.tile(np.c_[unit(sf), np.zeros(k)], (2, 1)))
    lathe(M, [(0, 0), (CR - th, 0)], 20, 'black', sag(A([[0, 0, zi]]))[0], (0, 0, s))
tipv = np.vstack([np.r_[so[-1], z] for z in (-CL / 2, CL / 2)] + [np.r_[si[-1], z] for z in (-CL / 2, CL / 2)]); tn = np.r_[-math.sin(ta + e0), math.cos(ta + e0), 0]
M.emit(sag(tipv), np.tile(tn, (4, 1)) @ Rc.T, [(0, 1, 3), (0, 3, 2)], 'cargo', np.tile([.25, .004], (4, 1)))
# tied bundle: cloth gathered to a knot
BC, nU, nV = A([-.030, YL, -.078]), 44, 14; th_ = np.linspace(0, 2 * math.pi, nU, endpoint=False); ph = np.linspace(0, 1, nV); V = np.zeros((nU, nV, 3))
for j, p in enumerate(ph):
    a = p * 2.72; R_ = .0335 * math.sin(a) ** .82 * (1 + .1 * math.cos(a)) if a > 0 else 0; y = .0225 - .0225 * math.cos(a) * 1.02; g_ = sstep(.45, 1, p)
    R_ = max(R_, .0062) if p > .9 else R_; y = y + .010 * sstep(.86, 1, p)
    fold = 1 + g_ * (.13 * np.cos(th_ * 7 + 1.3 * np.sin(th_ * 2)) + .07 * np.cos(th_ * 12 + 1)) + .035 * np.cos(th_ * 3 + 2) * math.sin(a); V[:, j] = np.stack([R_ * fold * np.cos(th_) * 1.12, np.full(nU, max(y, .0004)), R_ * fold * np.sin(th_) * .98], 1)
Fb = grid_faces(nU, nV, cu=True); Vf = V.reshape(-1, 3); Nb = recalc(Vf, Fb); Nb = Nb * np.sign((Nb * (Vf - A([0, .02, 0]))).sum()); UV = np.stack([.75 + Vf[:, 0] / .16 + .0 * Vf[:, 1], .7 + Vf[:, 2] / .2], 1); UV[:, 1] += np.sign(Vf[:, 2]) * Vf[:, 1] * .8; M.emit(Vf + BC, Nb, Fb, 'cargo', np.clip(UV, [.505, .505], [.995, .895]))
kn = BC + A([0, .0545, 0]); uvk = (.52, .55, 2.5)
rbox(M, kn, (.015, .0115, .0125), .0055, 'cargo', 1, rot((0, 1, 0), 25), uv=lambda f, a, b: np.stack([.6 + .06 * a, .6 + .06 * b], 1))
for a, l, up_ in ((20, .025, .012), (160, .023, .010), (205, .021, .002), (335, .024, .001)):                             # ears
    d = A([math.cos(math.radians(a)), 0, math.sin(math.radians(a))]); p = smooth_path([kn, kn + d * l * .4 + A([0, up_, 0]), kn + d * l * .8 + A([0, up_ * .8, 0]), kn + d * l * 1.1 + A([0, up_ * .1 - .004, 0])], 2)
    tube(M, p, rrect(.0145, .0034, .0016, 2), 'cargo', scale=[.45, .7, .95, 1.1, 1.0, .75, .3], uvs=uvk, up=None)
# ropes: hull of everything on the rack at a given station
cloud = np.vstack([p['V'] for p in M.parts[L0:]]); RR = .00145; i_r = len(M.parts)
def rope(pts):
    s2 = [(RR * .55 * math.cos(q) + RR * .5 * math.cos(c), RR * .55 * math.sin(q) + RR * .5 * math.sin(c)) for c in np.radians([0, 120, 240]) for q in c + np.radians([-62, 0, 62])]
    tube(M, pts, circ(RR, 5), 'cargo', uvs=(.51, .925, 5.0), caps=False)
for zc, skew in ((.030, .0), (-.012, .0), (-.066, .006), (-.094, -.004)):
    sl = cloud[abs(cloud[:, 2] - zc) < .010][:, :2]; h_ = sg.MultiPoint(list(map(tuple, sl)) + [(-RX, RY + .0135), (RX, RY + .0135)]).convex_hull.buffer(RR * 1.05, quad_segs=5); c = A(shapely.segmentize(orient(h_, 1.0).exterior, .011).coords)[:-1]
    k = np.where(c[:, 1] > RY + .0135)[0]; c = c[k]; o = np.argsort(np.arctan2(c[:, 1] - RY - .013, c[:, 0])); c = c[o]; c = np.vstack([[(RX + .0022, RY + .0095)], c, [(-RX - .0022, RY + .0095)]]); zz_ = zc + skew * c[:, 0] / RX
    rope(np.c_[c, zz_])
    for s in (1, -1): t = np.linspace(0, 2 * math.pi, 7)[:-1]; [tube(M, A([s * RX, RY + .0135, zc + s * skew + dz]) + .0032 * np.c_[np.cos(t), np.sin(t), t * 0], circ(RR * .9, 4), 'cargo', closed=True, uvs=(.51, .925, 5.0)) for dz in (0, .0028)]

def cargo_maps(n=1024):
    rng = np.random.default_rng(5); bc = np.zeros((n, n, 3)); ro = np.full((n, n), .8); hg = np.zeros((n, n)); h = n // 2; c = lambda x: (A([int(x[i:i + 2], 16) for i in (0, 2, 4)]) / 255)
    red, dark, cream, blue, ochre = map(c, ('7d1f1c', '2a1518', 'd9c49a', '27395a', 'b67a2c'))
    Y, X_ = np.mgrid[0:n, 0:h]; qx = np.floor(X_ / 6) * 6 / h; qy = np.floor(Y / 6) * 6 / n                      # woven steps
    im = np.ones((n, h, 3)) * red; ex = np.minimum(qx, 1 - qx); ey = np.minimum(qy, 1 - qy) * 2
    e_ = np.minimum(ex * 1.0, ey)
    def put(m, col): im[m] = col
    put(e_ < .17, dark); put((e_ > .035) & (e_ < .05), cream); put((e_ > .145) & (e_ < .16), cream)
    u, v = (qx * 12) % 1 - .5, (qy * 24) % 1 - .5; dm = abs(u) + abs(v); bd = (e_ > .055) & (e_ < .14); put(bd & (dm < .42), ochre); put(bd & (dm < .24), red); put(bd & (dm < .1), cream)
    f = e_ > .17; u, v = (qx * 2 + .0) % 1 - .5, (qy * 5) % 1 - .5; dm = abs(u) * 1.1 + abs(v)
    for t, col in ((.50, blue), (.44, cream), (.40, dark), (.30, ochre), (.25, blue), (.16, cream), (.10, red)): put(f & (dm < t), col)
    u2, v2 = (qx * 2 + .5) % 1 - .5, (qy * 5 + .5) % 1 - .5; dm2 = abs(u2) + abs(v2); put(f & (dm > .55) & (dm2 < .2), cream); put(f & (dm > .55) & (dm2 < .13), blue)
    im *= (.80 + .20 * np.abs(np.sin(Y * math.pi / 6)) * np.abs(np.sin(X_ * math.pi / 6)))[..., None] * (1 + .06 * fbm(n, h, 40, rng))[..., None]; bc[:, :h] = im; ro[:, :h] = .95; hg[:, :h] = np.abs(np.sin(Y * math.pi / 6)) * np.abs(np.sin(X_ * math.pi / 6)) * 1.2
    g = fbm(h, h, 5, rng, 3); g2 = fbm(h, h, 90, rng); le = c('8a5226') * (1 + .10 * g + .13 * g2)[..., None]; xx, yy = np.meshgrid(np.linspace(0, 1, h), np.linspace(0, 1, h)); ed = np.minimum(np.minimum(xx, 1 - xx), np.minimum(yy, 1 - yy))
    le *= (.62 + .38 * sstep(0, .14, ed + .02 * g2))[..., None]; st = (abs(ed - .055) < .0045) & (((xx + yy) * 60) % 1 < .6); le[st] = c('d8b98a'); bc[:h, h:] = le; ro[:h, h:] = .48 + .06 * g; hg[:h, h:] = g * .35
    m = int(n * .9) - h; yy, xx = np.mgrid[0:m, 0:h]; a_, b_ = (xx // 20) % 2, (yy // 20) % 2; cl = np.where((a_ + b_)[..., None] == 0, c('e8e0cc'), np.where((a_ + b_)[..., None] == 1, c('6d8fb0'), c('27496e'))); wv = .86 + .14 * ((xx + yy) % 4 < 2); cl = cl * wv[..., None] * (1 + .05 * fbm(m, h, 60, rng))[..., None]; bc[h:h + m, h:] = cl; ro[h:h + m, h:] = .92; hg[h:h + m, h:] = ((xx + yy) % 4 < 2) * .4
    yy, xx = np.mgrid[0:n - h - m, 0:h]; tw = ((xx + yy * 1.2) / 11) % 1; s_ = np.sin(tw * math.pi); bc[h + m:, h:] = c('c9a873') * (.45 + .6 * s_)[..., None] * (1 + .1 * rng.standard_normal(xx.shape))[..., None]; ro[h + m:, h:] = .95; hg[h + m:, h:] = s_ * 2.2
    gy, gx = np.gradient(ndi.gaussian_filter(hg, .6)); nn = unit(np.stack([-gx, -gy, np.full((n, n), 1.3)], -1)); orm = np.stack([np.ones((n, n)), np.clip(ro, 0, 1), np.zeros((n, n))], -1)
    rs = lambda a, k: ndi.zoom(a, (k, k, 1), order=1); return dict(bc=img_from(np.clip(bc, 0, 1), 'kopek_cargo'), nor=img_from(rs(nn * .5 + .5, .5), 'kopek_cargo_n', True), orm=img_from(rs(orm, .25), 'kopek_cargo_orm', True))
print('CARGO', sum(len(p['F']) for p in M.parts[nb:]))

# ================================================================ wheel
M.tag = 'wheel'; NP = 18; p_ = 2 * math.pi * RT / NP; sh = sg.Polygon
blocks = [sh([(p_ * .04, -HW * 1.05), (p_ * .84, -HW * 1.05), (p_ * .96, -HW * .56), (p_ * .16, -HW * .56)]), sh([(p_ * .30, HW * 1.05), (p_ * 1.1, HW * 1.05), (p_ * .98, HW * .56), (p_ * .18, HW * .56)]),
          sh([(p_ * .10, -HW * .45), (p_ * .96, -HW * .45), (p_ * 1.10, -HW * .06), (p_ * .24, -HW * .06)]), sh([(p_ * .24, HW * .06), (p_ * 1.10, HW * .06), (p_ * .96, HW * .45), (p_ * .10, HW * .45)])]
tyre(M, RT, HW, .0315, NP, blocks, .0022, seg=32, bulge=.0018, roll=.0006, crown=.0008)
lathe(M, [(.0225, .0020), (.0245, .0030), (.0262, .0072), (.0272, .0128), (.0290, .0150), (.0308, .0156), (.0320, .0146), (.0322, .0125)], 36, 'wheel', ax=(1, 0, 0), ang=62)
dep = lambda r: .0024 + .0062 * sstep(.0205, .0145, r) - .0005 * sstep(.021, .023, r); dch = Chart(lambda ab: np.stack([dep(np.hypot(*ab.T)), ab[:, 1], ab[:, 0]], 1), (-1, 1, -1, 1), -1)
holes = unary_union([shapely.affinity.rotate(rr(.0182, .0208, -.0027, .0027, .0012), k * 45, origin=(0, 0)) for k in range(8)])
sheet(M, dch, disc(0, 0, .0232).difference(holes), 'wheel', np.arange(-.022, .0221, .0055), np.arange(-.022, .0221, .0055), [(holes, [(0, 0), (.0004, -.0002), (.0006, -.0008), (.0006, -.003)]), (disc(0, 0, .0232).boundary, None)], r=.0006, R=.0003, clear=.0014)
lathe(M, [(0, -.004), (.031, -.004)], 20, 'under', ax=(1, 0, 0)); lathe(M, [(0, -.010), (.031, -.010)][::-1], 20, 'under', ax=(1, 0, 0))
lathe(M, [(0, .0164), (.0028, .0162), (.0042, .0152), (.0050, .0140), (.0085, .0132), (.0118, .0112), (.0134, .0082), (.0137, .0045)], 22, 'chrome', ax=(1, 0, 0), ang=40)

print('TRIS', M.tris('body'), M.tris('wheel'))
MATS.update(strap=(srgb('#3a2012'), 0, .5, 1), brass=((.80, .58, .26), 1, .24, 1), wheel=(srgb('#b9bab6'), .55, .32, 1), seat=(srgb('#5b2420'), 0, .55, 1))
hubs = {f'wheel_{a}{b}': (HX if b == 'L' else -HX, RT, ZF if a == 'F' else ZR) for a in 'FR' for b in 'LR'}
finish(M, 'kopek', panels, TW, TH, K, hubs, dict(exhaust=(-.07, .030, -.314), head_L=heads['L'], head_R=heads['R'], tail_L=tails['L'], tail_R=tails['R']), cargo=cargo_maps(), seed=11, lowdust=.045)
