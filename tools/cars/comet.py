"""COMET - art-deco streamlined record car. blender -b --python tools/cars/comet.py [-- fast]"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common_a import *
FAST = 'fast' in sys.argv
OUT = f'{ROOT}/public/assets/cars/comet.glb'
reset()
WF, WR, TX, RW = .172, -.168, .1035, .050
# ---------------------------------------------------------------- body surface: fuselage + pontoons + pan + cabin fairing, smooth union
def sp(z0, z1, pts): return Spline([(z0, 0)]+pts+[(z1, 0)], (z0, z1))
Z0, Z1 = -.322, .312
fw = sp(Z0, Z1, [(-.29, .020), (-.22, .044), (-.12, .067), (0, .080), (.10, .083), (.20, .073), (.27, .050), (.30, .027)])
ft = sp(Z0, Z1, [(-.29, .015), (-.22, .032), (-.12, .046), (0, .0535), (.10, .053), (.20, .0445), (.27, .030), (.30, .017)])
fb = sp(Z0, Z1, [(-.29, .013), (-.22, .026), (-.12, .034), (0, .037), (.10, .037), (.20, .034), (.27, .025), (.30, .014)])
fus = tear(Z0, Z1, 0, fw, ft, fb, Spline([(Z0, .058), (-.12, .0585), (.10, .058), (Z1, .052)]), 2.15, 2.6)
def fender(z0, z1, zc, x, wd, h, y, tail):
    L0, L1 = zc-z0, z1-zc
    env = [(zc-L0*.93, tail*.36), (zc-L0*.75, tail*.72), (zc-L0*.45, .90), (zc, 1.0), (zc+L1*.45, .925), (zc+L1*.8, .62)]
    return tear(z0, z1, x, sp(z0, z1, [(z, wd*e) for z, e in env]), sp(z0, z1, [(z, h*e) for z, e in env]), sp(z0, z1, [(z, .040*e**.6) for z, e in env]), y, 2.35, 3)
fF, fR = fender(-.005, .284, .176, .1035, .0355, .0480, .0630, .85), fender(-.316, -.045, -.158, .1000, .0365, .0470, .0620, .88)
pan = tear(-.300, .272, 0, sp(-.300, .272, [(-.27, .062), (-.18, .108), (0, .1165), (.15, .113), (.24, .085)]), sp(-.300, .272, [(-.27, .013), (-.18, .021), (0, .024), (.15, .023), (.24, .017)]), sp(-.300, .272, [(-.27, .013), (-.18, .021), (0, .023), (.15, .022), (.24, .017)]), .044, 3.2)
def base(x, y, z):
    ax = np.sqrt(x*x+1e-7); d = smin(fus(x, y, z), pan(x, y, z), .018); return smin(smin(d, fF(ax, y, z), .021), fR(ax, y, z), .021)
C0, C1, ZH = -.235, .076, -.034
cw = sp(C0, C1, [(-.20, .0115), (-.13, .0265), (-.07, .0375), (-.02, .0420), (.03, .0355), (.062, .0190)])
ch = sp(C0, C1, [(-.20, .020), (-.13, .042), (-.07, .0555), (-.02, .0590), (.03, .0495), (.062, .0265)])
can = tear(C0, C1, 0, cw, ch, ch, Spline([(C0, .078), (-.1, .093), (C1, .095)]), 2.1)
body = lambda x, y, z: smin(base(x, y, z), np.maximum(can(x, y, z), z-ZH), .0065)
YC = .0545
# stadium sweep: vertical rays over the flat middle, fans round the flanks -> resolves the fender valleys
zs = np.concatenate([Z0+np.array([0, .0012, .004, .009, .016]), np.linspace(-.297, -.245, 7), np.linspace(-.235, ZH-.0065, 25), [ZH-.0025, ZH-.0003, ZH+.0004, ZH+.004], np.linspace(ZH+.013, .238, 30), np.linspace(.246, .292, 9), Z1-np.array([.013, .007, .003, .0008, 0])])
xh = np.array([cast(body, np.array([[.2, YC, z]]), (-1, 0, 0), .2)[0][0, 0] for z in zs]); L = np.maximum(np.nan_to_num(xh)-.030, 0)
nT, nS, nB = 34, 13, 12; aS = np.linspace(-np.pi/2, np.pi/2, nS+2)[1:-1]
def ring(z, l):
    x = np.concatenate([np.linspace(l, -l, nT), np.full(nS, -l), np.linspace(-l, l, nB), np.full(nS, l)]); ang = np.concatenate([np.full(nT, np.pi/2), np.pi/2+(aS+np.pi/2), np.full(nB, -np.pi/2), aS]); return x, ang
R_ = [ring(z, l) for z, l in zip(zs, L)]; Xo = np.stack([r[0] for r in R_]); An = np.stack([r[1] for r in R_]); Zo = np.broadcast_to(zs[:, None], Xo.shape); D = np.stack([np.cos(An), np.sin(An), 0*An], -1); O = np.stack([Xo, 0*Xo+YC, Zo], -1)
P, _ = cast(body, O+D*.16, -D, .16, 420); bad = np.isnan(P[..., 0]); P[bad] = O[bad]; P[0] = [0, .058, Z0]; P[-1] = [0, .052, Z1]
V, F, UV = grid(P, True, False); skin = mk('skin', V, F, 'paint', PAINT, UV, sharp=60); log('body', tris(skin), 'missed', bad.sum())
def side(z, y, sx=1): return cast(body, np.stack(np.broadcast_arrays(np.asarray(sx*.2, float), y, z), -1), (-sx, 0, 0), .2)
def topc(z, x): return cast(body, np.stack(np.broadcast_arrays(np.asarray(x, float), .24, z), -1), (0, -1, 0), .24)
def front(x, y, s=1): return cast(body, np.stack(np.broadcast_arrays(np.asarray(x, float), y, s*.4), -1), (0, 0, -s), .4)
# ---------------------------------------------------------------- openings
NP = 40; ph = np.linspace(0, 2*np.pi, NP, endpoint=False)
def prism(rows, name): V, F, _ = grid(np.stack(rows), True); return mk(name, V, F+[tuple(range(NP)), tuple(range((len(rows)-1)*NP, len(rows)*NP))], 'parts', BLACK, reg=False)
cuts = []
# canopy base line: where the glass bubble meets the deck
def base_line(k=1.):
    zz = np.linspace(ZH, C1-.0005, 26); xs = []
    for z in zz:
        xx = np.linspace(0, .05, 160); p, _ = topc(np.full(160, z+1e-3), xx); q = can(xx, np.nan_to_num(p[:, 1]), np.full(160, z)); i = np.where(q < 0)[0]; xs.append(xx[i[-1]] if len(i) else 0)
    return zz, np.array(xs)
bz, bx = base_line(); loop_z = np.concatenate([bz, bz[-2::-1]]); loop_x = np.concatenate([bx, -bx[-2::-1]])
s_ = np.concatenate([[0], np.cumsum(np.hypot(np.diff(loop_x), np.diff(loop_z)))]); q_ = np.linspace(0, s_[-1], 28); lx, lz = np.interp(q_, s_, loop_x), np.interp(q_, s_, loop_z)
bk = np.linspace(-1, 1, NP-28+2)[1:-1]; hx = np.concatenate([lx*.86, bk*bx[0]*.86]); hz = np.concatenate([(lz-.02)*.90+.018, 0*bk+(ZH-.02)*.90+.018]); hz = np.maximum(hz, ZH+.0022)
cuts.append(prism([np.stack([hx, 0*hx+y, hz], 1) for y in (.034, .038, .130)], 'cut'))
gA, gB, gY = .046, .0135, .0505; go = lambda k=0.: (np.sign(np.cos(ph))*np.abs(np.cos(ph))**.8*(gA-k), gY+np.sign(np.sin(ph))*np.abs(np.sin(ph))**.8*(gB-k))
gx, gy = go(); cuts.append(prism([np.stack([gx, gy, 0*gx+z-.0*np.abs(gx)], 1) for z in (.262, .4)], 'cut'))
HX, HY, HR = .1035, .0690, .0168; hq, _ = front(HX+HR*1.02*np.cos(ph), HY+HR*1.02*np.sin(ph)); LIP = np.nanmax(hq[:, 2])+.0012; log('headlight lip', LIP, np.nanmin(hq[:, 2]))
for sx in (1, -1):
    cuts.append(prism([np.stack([sx*HX+HR*np.cos(ph), HY+HR*np.sin(ph), 0*ph+z], 1) for z in (.236, .4)], 'cut'))
    for zc in (WF, WR):
        cuts.append(prism([np.stack([0*ph+sx*x, .050+.0565*np.sin(ph)*np.where(np.sin(ph) < 0, .75, 1), zc+.0565*np.cos(ph)], 1) for x in (.0810, .1285)], 'cut'))
        cuts.append(prism([np.stack([0*ph+sx*x, .0150+.0290*np.sin(ph), zc+.0530*np.cos(ph)], 1) for x in (.1100, .2)], 'cut'))
boolean(skin, cuts); C = centers(skin); ins = body(C[:, 0], C[:, 1], C[:, 2]) < -.0010
tub = split(skin, ins, 'tub'); set_faces(tub, 'parts', BLACK, 1); custom_normals(skin, lambda V: grad(body, V), 45); log('cut', tris(skin), tris(tub))
# ---------------------------------------------------------------- spats: rolled chrome edge, moon disc
for sx in (1, -1):
    for zc in (WF, WR):
        a = np.linspace(.18, np.pi-.18, 24); p, n = side(zc+.0530*np.cos(a), .0150+.0290*np.sin(a), sx); ok = ~np.isnan(p[:, 0]); tube('arch', p[ok]+n[ok]*.0002, .0013, 6, 'chrome', CHROME)
        p, n = side(np.array(zc), np.array(.0700), sx); lathe('moon', round_prof([(0, .0042), (.0045, .0038), (.0092, .0022), (.0100, .0010), (.0128, .0008), (.0134, -.0022)], .0008), p, n, 26, 'chrome', [CHROME]*7+[CHROME]*2); 
# ---------------------------------------------------------------- grille mouth with teeth
gx, gy = go(-.0004); p, n = front(gx, gy); tube('mouth', p+n*.0004, .0024, 9, 'chrome', CHROME, closed=True)
for i in range(-5, 6):
    x = i*.0079; k = (1-min(1, abs(x)/(gA))**2.5)**(1/2.5); yy = np.linspace(gY-gB*k-.0008, gY+gB*k+.0008, 8); p, _ = front(0*yy+x, yy); p[:, 2] = p[:, 2]-.0032+.0034*(1-((yy-gY)/gB)**2); tube('tooth', p, .0021, 8, 'chrome', CHROME, cap=None, up=(1, 0, 0), ru=.85, rb=1.5)
xx = np.linspace(-.046, .046, 17); p, _ = front(xx, 0*xx+gY); tube('gbar', p-[0, 0, .0052], .0014, 6, 'chrome', STEEL, cap=None)
# ---------------------------------------------------------------- headlights, tail lights
lens = []
for sx in (1, -1):
    c = np.array([sx*HX, HY, LIP]); fz = (0, 0, 1)
    lathe('bezel', [(.0166, -.030), (.0170, -.010), (.0182, -.0024), (.0187, -.0002), (.0180, .0014), (.0166, .0018), (.0155, .0010), (.0152, -.0008)], c, fz, 34, 'chrome', CHROME, sharp=70)
    lathe('refl', [(.0154, -.0006), (.0140, -.0042), (.0112, -.0078), (.0070, -.0102), (.0030, -.0112), (0, -.0113)], c, fz, 26, 'headlight', REFL, out=fz)
    lathe('bulb', [(.0030, -.0112), (.0030, -.0080), (.0042, -.0062), (.0040, -.0036), (.0022, -.0018), (0, -.0014)], c, fz, 12, 'headlight', CREAM)
    lens.append(lathe('lens', [(.0156, .0006), (.0135, .0026), (.0100, .0041), (.0055, .0050), (0, .0053)], c, fz, 26, 'glass', 0, out=fz, reg=False))
    p, n = front(np.array(sx*.0985), np.array(.0720), -1); X, Y, A_ = basis(n*[.3, .3, 1]); lathe('tbez', round_prof([(.0072, .0006), (.0084, .0016), (.0096, .0006), (.0100, -.005)], .0006), p+A_*.0012, A_, 20, 'chrome', CHROME); lathe('tail', [(0, .0082), (.0028, .0076), (.0052, .0056), (.0068, .0026), (.0073, -.0006)], p+A_*.0012, A_, 18, 'taillight', RED)
    TL = p+A_*.009 if sx > 0 else TL
# ---------------------------------------------------------------- tail fin
fz_ = np.concatenate([-.318+.012*(1-np.cos(np.linspace(0, np.pi/2, 8))), np.linspace(-.300, -.118, 22), np.linspace(-.110, -.082, 5)])
crest = Spline([(-.318, .118), (-.312, .1500), (-.304, .1640), (-.290, .1725), (-.272, .1755), (-.24, .1735), (-.19, .1655), (-.14, .1585), (-.10, .1530), (-.08, .1480)])
yb = topc(fz_, 0*fz_)[0][:, 1]; rows = []
v = np.array([0, .05, .12, .25, .42, .6, .76, .88, .955, 1.0])
for i, (z, y0) in enumerate(zip(fz_, yb)):
    yt = max(float(crest(z)), y0+.0005); H_ = yt-y0; edge = min(1, ((z+.3187)/.010))**.5; th = .0040*edge*ss(-.076, -.13, z)**.5+.0004; fl = .0085*edge*min(1, H_/.02)
    yy = y0+H_*v; hx_ = th*np.sqrt(np.clip(1-v**5, 0, 1))*(1-.35*v)+fl*np.exp(-(yy-y0)/.0055); hx_[-1] = 0; q, _ = topc(np.array(z), np.array(hx_[0])); yy[0] = (q[1] if q.ndim == 1 else q[0, 1])-.0006; yy[1] = max(yy[1], yy[0]+.0004)
    rows.append(np.concatenate([np.stack([hx_, yy, 0*yy+z], 1), np.stack([-hx_, yy, 0*yy+z], 1)[-2::-1]]))
fin = add_grid('fin', np.stack(rows), 'paint', PAINT, sharp=75)
FN = np.stack(rows)
def finside(z, y, sx):    # surface point on the fin blade
    s = cast(lambda x, yy, zz: np.abs(x)-np.interp(zz, fz_, [np.interp(.5, v, r[:len(v), 0]) for r in rows]), np.stack(np.broadcast_arrays(np.asarray(sx*.03, float), y, z), -1), (-sx, 0, 0), .03); return s
cz = np.linspace(-.3135, -.105, 26); tube('fintrim', np.stack([0*cz, crest(cz)+.0002, cz], 1), np.interp(cz, [-.3135, -.29, -.105], [.0012, .0021, .0012]), 7, 'chrome', CHROME, up=(0, 1, 0), ru=.8, rb=1.15)
# ---------------------------------------------------------------- canopy glass, hoops
def can_pt(z, a, off=0.):
    y0 = Spline([(C0, .078), (-.1, .093), (C1, .095)])(z); o = np.stack([.12*np.cos(a), y0+.12*np.sin(a), 0*a+z], -1); p, n = cast(can, o, np.stack([-np.cos(a), -np.sin(a), 0*a], -1), .12, 400); return p+n*off
def low_angle(z):
    a = np.linspace(-.9, np.pi/2, 240); p = can_pt(z, a); b = base(p[:, 0], p[:, 1], p[:, 2]); i = np.where(b < -.0012)[0]; return a[i[-1]] if len(i) else -.9
gz = np.concatenate([np.linspace(ZH, .045, 12), C1-np.array([.024, .017, .011, .006, .0028])]); gz = gz[[low_angle(z) < 1.45 for z in gz]]; la = [low_angle(z) for z in gz]
G = np.stack([can_pt(z, np.linspace(a, np.pi-a, 25)) for z, a in zip(gz, la)]); tipz = gz[-1]+.0016; G = np.concatenate([G, np.stack([topc(np.full(25, tipz), G[-1][:, 0]*.6)[0]-[0, .0005, 0]])])
cc = np.array([0, .09, 0]); g1 = add_grid('g', G, 'glass', 0, out=lambda c: c-[0, .09, min(c[2], .02)], reg=False); g2 = add_grid('g2', G*[.982, 1, 1]-[0, .0008, .0004], 'glass', 0, out=lambda c: -(c-[0, .09, min(c[2], .02)]), reg=False)
bl = np.concatenate([G[:-1, 0], G[-1:, 12], G[-2::-1, -1]]); bl = smooth_path(bl, 46); tube('cbase', bl+[0, .0006, 0], .0017, 7, 'chrome', CHROME)
for z, r in ((ZH+.0006, .0023), (.022, .0013)): a0 = low_angle(z); tube('hoop', can_pt(z, np.linspace(a0, np.pi-a0, 27), .0002), r, 7, 'chrome', CHROME, up=(0, 0, 1), ru=1.4, rb=.75, cap=None)
sz = np.linspace(.0225, gz[-1], 12); tube('split', np.concatenate([can_pt(z, np.array([np.pi/2]), .0002) for z in sz]), .0012, 6, 'chrome', CHROME, cap=None)
# ---------------------------------------------------------------- brightwork: hood spear, speed lines, sill, portholes
def strip(z0, z1, fn, wd, th, n=22, taper=(0, 1), mid=CHROME):
    t = np.linspace(0, 1, n); z = z0+(z1-z0)*t; w_ = wd*np.clip(np.minimum((t+.012)/max(taper[0], 1e-3), (1.012-t)/max(taper[1], 1e-3)), 0, 1)**.6; m = np.array([-1, -.6, 0, .6, 1.]); P = []; N = []
    for zi, wi in zip(z, w_): p, n_ = fn(np.full(5, zi), wi*m); P.append(p); N.append(n_)
    P, N = np.stack(P), np.stack(N)
    if np.isnan(P).any(): log('strip nan', z0, z1); return
    ribbon('strip', P, N, th, 'chrome', mid, .45, sink=.0010)
strip(.290, .079, lambda z, w_: topc(z, w_), .0036, .0024, 30, (.05, .5))
for sx in (1, -1):
    for i in range(3):
        y = .0800-.0085*i; f = lambda z, w_, y=y: side(z, y+w_, sx); strip(.088-.010*i, -.075+.012*i, f, .0017, .0016, 24, (.06, .5))
        strip(-.225-.006*i, -.297+.010*i, lambda z, w_, y=y: side(z, y-.006+w_, sx), .0016, .0015, 14, (.1, .5))
    strip(.108, -.106, lambda z, w_: side(z, .0350+w_, sx), .0034, .0022, 26, (.06, .06))
    for i in range(4):          # portholes along the bonnet shoulder
        z = .176-i*.0215; r = .0066-.0005*i; o = np.array([sx*.052, .24, z]); p, n = topc(np.array(z), np.array(sx*.0470)); lathe('port', round_prof([(r-.0016, -.0012), (r-.0012, .0012), (r, .0020), (r+.0016, .0010), (r+.0020, -.0014)], .0006), p, n, 20, 'chrome', CHROME); lathe('portin', [(0, 0), (r-.001, .00005)], p+n*.0003, n, 16, 'parts', SLOT, out=n)
    ex = np.array([[sx*.030, .034, -.225], [sx*.030, .0335, -.27], [sx*.030, .034, -.312]]); tube('exh', ex, .0056, 12, 'chrome', STEEL, cap=None); lathe('tip', [(.0056, .012), (.0072, .010), (.0074, .001), (.0070, -.0006), (.0056, .0004), (.0052, .014)], ex[-1], (0, 0, 1), 20, 'chrome', CHROME); lathe('tipin', [(0, 0), (.0056, .0001)], ex[-1]+[0, 0, .009], (0, 0, -1), 14, 'parts', SLOT, out=(0, 0, -1))
# filler cap on the rear deck, door handles
p, n = topc(np.array(-.135), np.array(.050)); lathe('filler', round_prof([(0, .0040), (.0052, .0036), (.0064, .0024), (.0068, .0012), (.0080, .0008), (.0084, -.002)], .0008), p, n, 24, 'chrome', CHROME)
# ---------------------------------------------------------------- cockpit + driver
DZ = -.0060; H = np.array([0, .1215, DZ]); dy = H[1]-.1430
SW, SA = np.array([0, .1000+dy, DZ+.050]), nrm([0, .42, -1]); X, Y, _ = basis(SA); driver(DZ, H, SW, X, Y, SA)
tube('wheelrim', [SW+(X*math.cos(t)+Y*math.sin(t))*.0165 for t in np.linspace(0, 2*np.pi, 26, endpoint=False)], .0016, 6, 'parts', LEATHER_DK, closed=True)
for t in (0, 2.1, 4.2): d = X*math.sin(t)+Y*math.cos(t); tube('spoke', [SW-SA*.003+d*.003, SW+d*.016], .0010, 5, 'chrome', STEEL, cap=None)
rbox('seatb', (0, .078, DZ-.0225), (.050, .070, .008), .0036, 3, 'parts', LEATHER)
OBJS[:] = [q for q in OBJS if q.name.split('.')[0] not in ('finger', 'cuff')]
tally(OBJS); log('parts built', len(OBJS), sum(tris(o) for o in OBJS)); o = join(list(OBJS), 'body'); OBJS.clear(); glass = join([g1, g2]+lens, 'body_glass')
# ---------------------------------------------------------------- decals
def disc(fn, uvsgn, nf, out, rings=9, off=.0005):
    rr = np.linspace(0, 1, rings); a = np.linspace(0, 2*np.pi, 45); Rr, Aa = np.meshgrid(rr, a, indexing='ij'); q, n = fn(Rr*np.cos(Aa), Rr*np.sin(Aa)); V, F, _ = grid(q+n*off); uv = np.stack([.25+.235*Rr*np.cos(Aa), .5+.47*Rr*np.sin(Aa)], -1).reshape(-1, 2)
    ob = mk('dec', V, F, 'decal', 0, [uv[i] for f in F for i in f], out=out, reg=False)
    if nf: custom_normals(ob, nf, 80)
    return ob
gb = lambda V: grad(body, V)
decs = [disc(lambda u, w_: topc(.128-w_*.0265, u*.0265), 1, gb, (0, 1, 0), 12, .0009)]
for sx in (1, -1): decs.append(disc(lambda u, w_: finside(-.262-sx*u*.0165, .1440+w_*.0165, sx), 1, None, (sx, 0, 0), 5, .0004))
dec = join(decs, 'body_decals')
# ---------------------------------------------------------------- wheels
def wheel():
    R, W = RW, .0135; pr = [(.66, -.55), (.70, -.80), (.78, -.96), (.86, -.98), (.93, -.88), (.975, -.62), (.995, -.32), (1.0, 0)]; pr = pr+[(r, -h) for r, h in pr[-2::-1]]
    ob = [lathe('tyre', [(r*R, h*W) for r, h in pr], seg=44, mat='rubber', mid=RUBBER, sharp=80)]
    ob.append(lathe('disc', [(0, .0128), (.0060, .0124), (.0110, .0112), (.0155, .0090), (.0185, .0066), (.0196, .0062), (.0222, .0070), (.0250, .0092), (.0290, .0102), (.0320, .0104), (.0336, .0094), (.0338, .0060)], seg=36, mat='chrome_wheel', mid=CHROME, sharp=60)); ob.append(lathe('back', [(.0335, -.0070), (.0300, -.0085), (.0120, -.0070), (0, -.0070)], seg=24, mat='chrome_wheel', mid=STEEL)); return ob
wl = wheel(); wh = join(wl, 'wheel'); OBJS.clear(); log('wheel tris', tris(wh), 'body tris', tris(o), 'glass', tris(glass), 'dec', tris(dec))
# ---------------------------------------------------------------- unwrap + bake
SP = 1024 if FAST else 2048
unwrap(o, [['paint'], ['parts', 'chrome', 'headlight', 'taillight']], .003); unwrap(wh, [['rubber', 'chrome_wheel']], .004); log('unwrapped')
wh.hide_render = glass.hide_render = dec.hide_render = True
B = bake(o, {'paint': (SP, ['paint']), 'parts': (1024, ['parts', 'chrome', 'headlight', 'taillight'])}, samples=6 if FAST else 14)
wh.hide_render = False; o.hide_render = True; B.update(bake(wh, {'wheel': (512, ['rubber', 'chrome_wheel'])}, samples=14)); o.hide_render = False
def lines(P, N):
    x, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]; g = np.full(len(P), 9.); tp = (N[:, 1] > .25); f = lambda m, d: np.where(m, d, 9)
    hood = (z > .086) & (z < .2585) & (y > .06) & tp; hw = .0605-.10*np.maximum(z-.20, 0); g = np.minimum(g, f(hood, np.abs(x-hw))); g = np.minimum(g, f((x < .0605) & tp & (y > .05), np.minimum(np.abs(z-.086), 9))); g = np.minimum(g, f((x < .0605-.10*.0585) & (y > .05), np.abs(z-.2585)))
    dk = (z < -.115) & (z > -.262) & tp & (x > .012); dw = .052-.13*np.maximum(-.17-z, 0); g = np.minimum(g, f(dk & (y > .05), np.abs(x-dw))); g = np.minimum(g, f((x < .052) & tp, np.abs(z+.115))); g = np.minimum(g, f((x < .040) & tp & (y < .10), np.abs(z+.262)))
    for zc in (WF, WR): r = np.hypot(y-.045, z-zc); g = np.minimum(g, f((x > .118) & (y > .030), np.abs(r-.0560)))
    return np.minimum(g, f((x > .10) & (z > -.10) & (z < .10) & (y > .038) & (y < .10), np.abs(z-.0005)*0+9))
rv = []
for sx in (1, -1):
    for zc in (WF, WR): 
        a = np.linspace(.12, np.pi-.12, 9); q, _ = side(zc+.0525*np.cos(a), .045+.0525*np.sin(a), sx); rv.extend(q[~np.isnan(q[:, 0])])
    zz = np.linspace(.095, .250, 12); q, _ = topc(zz, sx*(.0570-.10*np.maximum(zz-.20, 0))); rv.extend(q); zz = np.linspace(-.125, -.250, 9); q, _ = topc(zz, sx*(.0485-.13*np.maximum(-.17-zz, 0))); rv.extend(q)
hc = H
def extra(P, mid, N, h, col, ro, me, k):
    sk = mid == SKIN; q = P-hc; mouth = np.exp(-((q[:, 1]+.0118)/.0009)**2)*(np.abs(q[:, 0]) < .0052)*(q[:, 2] > 0); chk = np.exp(-(((np.abs(q[:, 0])-.0095)/.0042)**2+((q[:, 1]+.0055)/.0036)**2))*(q[:, 2] > 0)
    col[sk] = (col*(1-.45*chk[:, None]*np.array([0, .55, .55]))*(1-mouth[:, None])+np.array([.28, .05, .035])*mouth[:, None])[sk]; return h, col, ro, me
def tyre(P, mid, N, h, col, ro, me, k):
    ru = mid == RUBBER; r = np.hypot(P[:, 1], P[:, 2])/RW; x = P[:, 0]/.0135; a = np.arctan2(P[:, 1], P[:, 2])/(2*np.pi); gr = np.min([np.abs(x-c-.05*np.abs(((a*40) % 1)*2-1)) for c in (-.55, -.18, .18, .55)], 0)
    s = np.abs(((a*72) % 1)-.5)/72*2*np.pi*RW; T = np.maximum(1-ss(.03, .08, gr), (1-ss(.0004, .001, s))*(np.abs(x) > .60))*(r > .94); h[ru] -= (T*.001)[ru]; col[ru] = (col*(1-.7*T[:, None]))[ru]
    ww = ss(.735, .745, r)*(1-ss(.875, .885, r))*(x > 0); col[ru] = (col*(1-ww[:, None])+lin('#ded5bf')*(.8+.25*k['n1'])[:, None]*ww[:, None])[ru]; h[ru] += (.0004*(np.exp(-((r-.735)/.006)**2)+np.exp(-((r-.885)/.006)**2)))[ru]; return h, col, ro, me
imgs = {}
def finish(key, res): b, r, n = res; imgs[key] = [save_img(f'comet_{key}_col', b, 'sRGB'), save_img(f'comet_{key}_orm', r, 'Non-Color'), save_img(f'comet_{key}_nor', n, 'Non-Color')]
finish('paint', compose(B['paint'], SP, lines, rv, seed=21, wear=.92, nscr=500 if FAST else 900)); finish('parts', compose(B['parts'], 1024, extra=extra, seed=31)); finish('wheel', compose(B['wheel'], 512, extra=tyre, seed=41, nscr=300))
S = 512; Yg, Xg = np.mgrid[0:S, 0:S]+.5; u, v_ = Xg/S, Yg/S; P3 = np.stack([u, v_, 0*u], -1).astype(np.float32); nz = fbm(P3, 14, 3, 4); nf = fbm(P3, 90, 2, 6); cr = lin('#ece4cd'); ink = lin('#14161a'); redc = lin('#a3201a'); rd = np.hypot((u-.25)*2, v_-.5)/.47
img = np.ones((S, S, 3), np.float32)*cr; ring_ = (ss(.80, .812, rd)*(1-ss(.86, .872, rd)))[..., None]; r2 = ss(.94, .952, rd)[..., None]; img = img*(1-ring_)+redc*ring_; img = img*(1-r2)+ink*r2; tx = raster_text('12', S, .245*S, .5*S, .50*S, .5)[..., None]; img = img*(1-tx)+ink*tx
img *= (.88+.18*nz)[..., None]; wm = np.clip(ss(.66, .74, nf*.6+nz*.45)+ss(.6, .9, scratches(S, 90, 5)), 0, 1); img = img*(1-.4*wm[..., None])+np.array([.30, .27, .22])*.4*wm[..., None]
dc = save_img('comet_decal_col', srgb(img), 'sRGB'); dr = save_img('comet_decal_orm', np.stack([np.ones_like(u), np.clip(.30+.2*nz+.3*wm, 0, 1), 0*u], -1).astype(np.float32), 'Non-Color')
pbr('paint', *imgs['paint'])
for m in ('parts', 'chrome', 'headlight', 'taillight'): pbr(m, *imgs['parts'])
pbr('rubber', *imgs['wheel']); pbr('chrome_wheel', *imgs['wheel']); pbr('decal', dc, dr, None); flat('glass', (.70, .80, .82), .03, 0, .24)
# ---------------------------------------------------------------- assemble
root = bpy.data.objects.new('comet', None); bpy.context.scene.collection.objects.link(root)
for ob in (dec, glass): ob.parent = o
o.parent = root; ws = [place_wheel(wh, nm, sx, TX, z, RW, 1, 1, root) for nm, sx, z in (('FL', 1, WF), ('FR', -1, WF), ('RL', 1, WR), ('RR', -1, WR))]; bpy.data.objects.remove(wh)
e = [empty('exhaust_L', (.030, .034, -.315), root), empty('exhaust_R', (-.030, .034, -.315), root), empty('head_L', (HX, HY, LIP+.006), root), empty('head_R', (-HX, HY, LIP+.006), root), empty('tail_L', TL, root), empty('tail_R', TL*[-1, 1, 1], root)]
for ob in [o, glass, dec]+ws:
    for a_ in ('mid', 'nouv', 'grp'):
        if a_ in ob.data.attributes: ob.data.attributes.remove(ob.data.attributes[a_])
log('TOTAL TRIS', sum(tris(q) for q in [o, glass, dec]+ws)); export(OUT, [root, o, glass, dec]+ws+e, 76)
