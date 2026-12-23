"""CIGAR - 1930s tin grand-prix racer. blender -b --python tools/cars/cigar.py [-- fast]"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common_a import *
FAST = 'fast' in sys.argv
OUT = f'{ROOT}/public/assets/cars/cigar.glb'
reset()
ZT, ZN = -.272, .286                                   # tail tip, grille plane
WF, WR, TX = .188, -.160, .124                         # axles, track half width
RF, RR = .054, .061
# ---------------------------------------------------------------- body surface
tip = (ZT, .335)
w = Spline([(ZT, 0), (-.262, .0085), (-.23, .021), (-.18, .037), (-.12, .0495), (-.05, .0565), (.03, .058), (.12, .0545), (.20, .0475), (.25, .0415), (ZN, .0345), (.335, .0)], tip)
top = Spline([(ZT, 0), (-.262, .0075), (-.23, .017), (-.18, .029), (-.12, .0395), (-.05, .0455), (.03, .0475), (.12, .0465), (.20, .0435), (.25, .0405), (ZN, .0355), (.335, .0)], tip)
bot = Spline([(ZT, 0), (-.262, .0075), (-.23, .016), (-.18, .025), (-.12, .031), (-.05, .034), (.03, .035), (.12, .035), (.20, .0345), (.25, .034), (ZN, .0315), (.335, .0)], tip)
yc = Spline([(ZT, .069), (-.18, .0655), (-.05, .062), (.12, .062), (.25, .0605), (.335, .058)])
fus = tear(ZT, .335, 0, w, top, bot, yc, 2.25, 2.7)
hz0, hz1 = -.262, -.098                                # head fairing
hw = Spline([(hz0, 0), (-.235, .0055), (-.19, .0115), (-.15, .0158), (-.12, .0165), (-.105, .0125), (hz1, 0)], (hz0, hz1))
hh = Spline([(hz0, 0), (-.235, .010), (-.19, .023), (-.15, .0335), (-.12, .0365), (-.105, .029), (hz1, 0)], (hz0, hz1))
hy = Spline([(hz0, .078), (-.19, .091), (-.13, .096), (hz1, .096)])
fair = tear(hz0, hz1, 0, hw, hh, hh, hy, 2.0)
body = lambda x, y, z: smin(fus(x, y, z), fair(x, y, z), .010)
zs = np.concatenate([ZT+(np.array([0, .0012, .004, .009, .016])), np.linspace(-.246, -.124, 19), np.linspace(-.119, -.092, 8), np.linspace(-.080, .23, 22), np.linspace(.243, ZN, 6)])
P = polar(body, zs, 60, yc)
V, F, UV = grid(P, True, False)
P = P.copy(); cap = [tuple(range((len(zs)-1)*60, len(zs)*60))]; ce = P[-1]
UV += [(p[0]+.6, p[1]) for p in ce]
skin = mk('skin', V, F+cap, 'paint', PAINT, UV, sharp=60)
log('body', tris(skin))
side = lambda z, y, sx=1: cast(body, np.stack(np.broadcast_arrays(np.asarray(sx*.2, float), y, z), -1), (-sx, 0, 0), .2)
topc = lambda z, x: cast(body, np.stack(np.broadcast_arrays(np.asarray(x, float), .22, z), -1), (0, -1, 0), .2)
# ---------------------------------------------------------------- cockpit + grille openings
CZ, CL, CW = -.047, .050, .0375
ph = np.linspace(0, 2*np.pi, 48, endpoint=False)
def hole(k=1.): 
    c, s = np.cos(ph), np.sin(ph); q = 2.5; return np.sign(c)*np.abs(c)**(2/q)*CW*k*(1-.10*np.sign(s)*np.abs(s)), CZ+np.sign(s)*np.abs(s)**(2/q)*(CL-(1-k)*CW)
hx, hzz = hole()
cut = np.stack([np.stack([hx*(.97 if y < .06 else 1), 0*hx+y, hzz], 1) for y in (.040, .044, .20)])
cV, cF, _ = grid(cut, True); cF += [tuple(range(48)), tuple(range(96, 144))]
c1 = mk('cut1', cV, cF, 'parts', BLACK, reg=False)
gx, gy = np.cos(ph)*(.0345-.0052), np.sin(ph); gy = yc(ZN)+np.where(gy > 0, gy*(.0355-.0052), gy*(.0315-.0045))
gv, gf, _ = grid(np.stack([np.stack([gx*k, (gy-.06)*k+.06, 0*gx+z], 1) for z, k in ((.2715, .98), (.30, 1.0))]), True); gf += [tuple(range(48)), tuple(range(48, 96))]
c2 = mk('cut2', gv, gf, 'parts', SLOT, reg=False)
boolean(skin, [c1, c2])
C = centers(skin); ins = body(C[:, 0], C[:, 1], C[:, 2]) < -.0012
capm = (C[:, 2] > ZN-1e-4); ins &= ~capm
tub = split(skin, ins, 'tub'); Ct = centers(tub); set_faces(tub, 'parts', np.where(Ct[:, 2] > .2, SLOT, BLACK), 1)
custom_normals(skin, lambda V: grad(body, V))
# rim of the cockpit: padded leather roll with stitches
rp, rn = topc(hzz, hx); tube('rim', rp+rn*.0012, .0031, 10, 'parts', LEATHER, closed=True)
# ---------------------------------------------------------------- grille
eo = lambda k, z, off=0: np.stack([np.cos(ph)*(.0345-k), yc(ZN)+np.where(np.sin(ph) > 0, np.sin(ph)*(.0355-k), np.sin(ph)*(.0315-k)), 0*ph+z], 1)
rows = [eo(-.0009, ZN-.0060), eo(-.0016, ZN-.0035), eo(-.0012, ZN+.0008), eo(.0004, ZN+.0036), eo(.0026, ZN+.0042), eo(.0044, ZN+.0026), eo(.0054, ZN-.001), eo(.0056, ZN-.007)]
add_grid('surround', np.stack(rows), 'chrome', CHROME, True, False)
for i in range(-6, 7):
    x = i*.0044; k = math.sqrt(max(0, 1-(x/.0292)**2)); y0, y1 = yc(ZN)-.0268*k, yc(ZN)+.030*k
    if k < .3: continue
    yy = np.linspace(y0-.001, y1+.001, 6); bulge = .0022*(1-((yy-yc(ZN))/.032)**2)
    tube(f'bar{i}', np.stack([0*yy+x, yy, ZN-.0032+bulge], 1), .0011 if i else .0019, 6, 'chrome', CHROME, cap=None, rb=.8)
for y in (.048, .060, .072): tube('hbar', [(-.027, y, ZN-.0062), (0, y, ZN-.0048), (.027, y, ZN-.0062)], .0008, 5, 'chrome', STEEL, cap=None)
# maker's badge (blank enamel shield) on top of the surround
lathe('badge', round_prof([(0, .0016), (.0036, .0014), (.0046, .0004), (.0046, -.002)], .0006), (0, .0968, ZN-.0012), (0, .55, 1), 18, 'chrome', [RED, RED, BRASS, BRASS, BRASS])
# ---------------------------------------------------------------- bonnet: louvres, straps, fittings
def louvre(z, y0, y1, dz, sx, h=.0030, top_=False):
    a = np.array([0, .4, .8, 1.0, 1.03]); prof = np.array([-.0005, .46*h, .97*h, .9*h, -.0004]); b = np.array([-1, -.88, -.6, 0, .6, .88, 1]); env = np.clip(1-np.abs(b)**3.2, 0, 1)**.6
    A, B = np.meshgrid(a, b, indexing='ij'); Z = z+dz*(.5-A); Y = (y0+y1)/2+(y1-y0)/2*B
    Q, N = topc(Z, Y) if top_ else side(Z, Y, sx)
    H = prof[:, None]*env[None]-(1-env[None])*.0006; H[-1] = -.0006
    V, F, UV = grid(Q+N*H[..., None]); mk('louvre', V, F, 'paint', PAINT, UV, sharp=50, out=lambda c, n=N[2, 3]: n)
    q = Q[-2:]+N[-2:]*np.array([[.72*h], [.0001]])[..., None]*env[None, :, None]; q[..., 2] -= .00035; q = q[:, 1:-1]
    V, F, UV = grid(q); mk('slit', V, F, 'parts', SLOT, UV, out=(0, 0, -1))
for sx in (1, -1):
    for i in range(13): louvre(.078+i*.0098, .0655, .0890-.0004*i, .0066, sx)
    for i in range(9): louvre(.086+i*.0125, sx*.0165-.0065, sx*.0165+.0065, .0072, sx, .0024, True)
def strap(z, wd=.0080):
    a = np.linspace(-.40, np.pi+.40, 28); zz = z+np.linspace(-wd/2, wd/2, 5); A, Z = np.meshgrid(a, zz, indexing='ij'); Y0 = float(yc(z))
    o = np.stack([.2*np.cos(A), Y0+.2*np.sin(A), Z], -1); d = np.stack([-np.cos(A), -np.sin(A), 0*A], -1); Q, N = cast(body, o, d, .2)
    ribbon('strap', Q, N, .0017, 'parts', LEATHER, .15)
    for sx in (1, -1):
        q, n = side(np.array(z), np.array(.0555), sx); X, Y, A_ = basis(n); R = np.stack([X, Y, A_], 1); c = q+n*.0026
        fr = [c+X*u*(wd/2+.0014)+Y*v*.0042 for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        pts = np.concatenate([np.linspace(fr[i], fr[(i+1) % 4], 4, endpoint=False) for i in range(4)]); tube('buckle', pts, .00075, 6, 'chrome', BRASS, closed=True); tube('prong', [c-Y*.0044+n*.0004, c+n*.0012, c+Y*.0042+n*.0006], .0006, 5, 'chrome', BRASS)
        q, n = side(np.array(z), np.array(.0425), sx); lathe('stud', round_prof([(0, .0022), (.0022, .0018), (.0026, -.001)], .0008), q, n, 10, 'chrome', BRASS)
strap(.2125); strap(.0640)
# fuel filler on the tail deck, side of the fairing
for sx, z in ((1, -.130),):
    q, n = topc(np.array(z), np.array(sx*.031)); X, Y, A_ = basis(n)
    lathe('filler', round_prof([(0, .0072), (.0062, .0068), (.0070, .0050), (.0070, .0032), (.0088, .0026), (.0092, -.002)], .0008), q, n, 28, 'chrome', CHROME)
    tube('fillbar', [q+n*.0072-X*.0085, q+n*.0084, q+n*.0072+X*.0095], .0013, 7, 'chrome', CHROME)
# ---------------------------------------------------------------- exhaust both sides
YE = .0445
for sx in (1, -1):
    ex = smooth_path([(sx*.050, .052, .165), (sx*.066, .047, .150), (sx*.0735, YE, .120), (sx*.0745, YE, .02), (sx*.0745, YE, -.10), (sx*.0735, YE+.002, -.20), (sx*.070, YE+.004, -.268)], 26)
    r = .0050+.0010*ss(.1, .0, ex[:, 2])+.0009*ss(-.240, -.260, ex[:, 2]); tube('exh', ex, r, 12, 'chrome', IRON, cap=None)
    e = ex[-1]; lathe('tip', [(.0068, .010), (.0074, .001), (.0070, -.0006), (.0056, .0004), (.0052, .014)], e, (0, 0, 1), 20, 'chrome', CHROME); lathe('tipin', [(0, 0), (.0056, .0001)], e+[0, 0, .009], (0, 0, -1), 14, 'parts', SLOT, out=(0, 0, -1))
    for z in (.128, .105, .082): 
        p, n = side(np.array(z), np.array(.058), sx); tube('stub', smooth_path([p-n*.003, p+n*.006, (sx*.071, .051, z-.008), (sx*.0742, YE+.001, z-.018)], 7), .0037, 8, 'chrome', IRON, cap=None); lathe('flange', round_prof([(.0036, .0022), (.0060, .002), (.0063, -.001)], .0005), p, n, 14, 'chrome', STEEL)
    for z in (-.02, -.22): lathe('clamp', round_prof([(.0058, .0028), (.0075, .0026), (.0075, -.0026), (.0058, -.0028)], .0006), (sx*(.0745 if z > -.1 else .0728), YE+(0 if z > -.1 else .0024), z), (0, 0, 1), 14, 'chrome', STEEL); p, n = side(np.array(z), np.array(.051), sx); tube('brk', [p-n*.002, (sx*.072, YE+.005, z)], .0016, 6, 'chrome', STEEL)
# ---------------------------------------------------------------- suspension
for sx in (1, -1):
    k = lambda x, y, z: (sx*x, y, z); hub = .1035
    for y, r in ((.041, .0021), (.066, .0018)):
        for dz in (.026, -.026): tube('arm', [k(.040, y+.003, WF+dz), k(.075, y+.001, WF+dz*.45), k(hub, y, WF+dz*.08)], r, 8, 'chrome', STEEL, rb=1.5)
    tube('upright', [k(hub, .038, WF), k(hub+.001, .069, WF)], .0036, 9, 'chrome', STEEL); 
    for i in range(3): tube('spring', [k(.03, .0335-.0018*i+.004, WF+.006), k(.075, .0325-.0016*i, WF+.006), k(.102-.016*i, .036-.0012*i, WF+.006)], .00085, 6, 'chrome', IRON, rb=5, up=(0, 1, 0))
    lathe('damper', round_prof([(0, .005), (.0026, .005), (.0032, .003), (.0078, .003), (.0082, -.003), (0, -.004)], .0007), k(.0585, .068, WF-.036), (sx, 0, 0), 20, 'chrome', STEEL); tube('dlink', [k(.0625, .068, WF-.036), k(.080, .072, WF-.02), k(hub, .067, WF-.003)], .0016, 7, 'chrome', STEEL)
    # steering rod
    tube('steer', [k(.045, .056, WF-.045), k(hub-.004, .054, WF-.020)], .0014, 7, 'chrome', STEEL)
    # rear: half shaft, radius rods, damper
    tube('axle', [k(.025, RR+.001, WR), k(hub, RR, WR)], .0056, 12, 'chrome', STEEL); lathe('gaiter', [(.0066+.0016*(i % 2), i*.0022) for i in range(9)], k(.050, RR+.0008, WR), (sx, 0, 0), 16, 'parts', RUBBER)
    tube('rod', [k(.050, .046, WR+.085), k(.078, .058, WR+.040), k(hub-.004, RR-.003, WR+.006)], .0030, 9, 'chrome', STEEL, ru=1.25, rb=.75)
    lathe('damper', round_prof([(0, .005), (.0026, .005), (.0032, .003), (.0082, .003), (.0086, -.003), (0, -.004)], .0007), k(.052, .079, WR+.036), (sx, .2, 0), 20, 'chrome', STEEL); tube('dlink', [k(.057, .080, WR+.036), k(.080, .083, WR+.018), k(hub-.004, RR+.010, WR+.002)], .0017, 7, 'chrome', STEEL)
# ---------------------------------------------------------------- cockpit fittings
sb = []
for y, wd, z in ((.050, .024, -.074), (.062, .0265, -.082), (.080, .027, -.0875), (.098, .0245, -.0915), (.109, .019, -.0935), (.1125, .010, -.0945)):
    a = np.linspace(0, 2*np.pi, 28, endpoint=False); sb.append(np.stack([wd*np.sign(np.cos(a))*np.abs(np.cos(a))**.7, 0*a+y, z+.0055*np.sign(np.sin(a))*np.abs(np.sin(a))**.8+.10*(wd*np.cos(a))**2/.027], 1))
V, F, UV = grid(np.stack(sb), True); V = np.concatenate([V, [[0, .1132, -.0945]]]); n0 = 5*28; F += [(n0+i, n0+(i+1) % 28, len(V)-1) for i in range(28)]; mk('seat', V, F, 'parts', LEATHER, None)
hz_ = -.013; a = np.linspace(0, np.pi, 17); dash = [np.stack([.0335*np.cos(a), .066+k*np.sin(a), 0*a+z], 1) for z, k in ((.003, .0362), (-.0005, .0362), (-.0015, .0350), (-.0015, .0))]
add_grid('dash', np.stack(dash), 'parts', STEEL, sharp=30)
for x, r in ((-.0135, .0062), (.0135, .0062), (0, .0044)):
    y = .0905 if x else .0935; lathe('gauge', round_prof([(r*1.18, -.001), (r*1.18, .0016), (r, .0018), (r*.96, .0006)], .0004), (x, y, -.0018), (0, 0, -1), 20, 'chrome', BRASS); lathe('face', [(0, 0), (r*.98, .00005)], (x, y, -.0026), (0, 0, -1), 16, 'parts', CREAM, out=(0, 0, -1)); tube('needle', [(x, y, -.0031), (x+r*.5, y+r*.55, -.0031)], .00035, 4, 'parts', BLACK)
SW, SA = np.array([0, .1000, -.0190]), nrm([0, .42, -1]); X, Y, _ = basis(SA)
tube('wheelrim', [SW+(X*math.cos(t)+Y*math.sin(t))*.0172 for t in np.linspace(0, 2*np.pi, 36, endpoint=False)], .0016, 8, 'parts', LEATHER_DK, closed=True)
for t in (0, np.pi/2, np.pi, 1.5*np.pi): d = X*math.cos(t+.785)+Y*math.sin(t+.785); tube('spoke', [SW-SA*.003+d*.003, SW+d*.017], .0010, 6, 'chrome', STEEL, ru=.7, rb=1.8)
lathe('boss', round_prof([(0, .002), (.0036, .0014), (.0044, -.002), (.0030, -.006)], .0008), SW-SA*.003, SA, 16, 'chrome', BRASS); tube('column', [SW-SA*.004, SW-SA*.028], .0022, 8, 'chrome', STEEL)
# aero screen
sa = np.linspace(-1.12, 1.12, 21); R0 = .0255
def scr(t, u): return np.stack([R0*(1-.10*u)*np.sin(t)*1.08, .1045+(.0235*np.cos(t*.72)**1.2)*u-.004*np.abs(np.sin(t)), -.016+R0*(1-.12*u)*np.cos(t)-.010*u], -1)
Tq, Uq = np.meshgrid(sa, np.linspace(0, 1, 6), indexing='ij'); glass = join([add_grid('g', scr(Tq, Uq), 'glass', 0, reg=False, out=lambda c: (c[0], 0, c[2]+.016)), add_grid('g2', scr(Tq, Uq)-np.array([0, 0, .0007]), 'glass', 0, reg=False, out=lambda c: (-c[0], 0, -c[2]-.016))], 'body_glass')
u_ = np.linspace(0, 1, 5); edge = np.concatenate([scr(np.full(5, sa[0]), u_)[:-1], scr(sa, np.ones(21)), scr(np.full(5, sa[-1]), u_[::-1])[1:]]); tube('scrframe', edge, .0010, 7, 'chrome', CHROME); tube('scrbase', scr(sa, np.zeros(21)), .0015, 7, 'chrome', CHROME)
for sx in (1, -1):  # mirrors
    p, n = side(np.array(.030), np.array(.099), sx); c = p+np.array([sx*.017, .013, 0]); tube('mstem', smooth_path([p-n*.002, p+[sx*.008, .006, 0], c], 8), .0010, 6, 'chrome', CHROME)
    lathe('mirror', round_prof([(0, .0052), (.0035, .0046), (.0066, .0018), (.0070, -.0008), (.0060, -.0010)], .0008), c, (0, 0, 1), 20, 'chrome', CHROME); lathe('mface', [(0, 0), (.0061, .0001)], c-[0, 0, .0009], (0, 0, -1), 20, 'chrome', REFL, out=(0, 0, -1))
# ---------------------------------------------------------------- driver
DZ = -.0690; H = np.array([0, .1430, DZ-.0005])
driver(DZ, H, SW, X, Y, SA)
# ---------------------------------------------------------------- wind-up key (separate node, spins about local Z)
KP = np.array([0, float(yc(ZT)), ZT-.001])
tube('kshaft', [KP+[0, 0, .012], KP+[0, 0, -.012]], .0026, 12, 'chrome', BRASS, grp=1); lathe('kcollar', round_prof([(.0024, -.002), (.0052, -.0015), (.0058, .001), (.0052, .0035), (.0030, .005)], .0008), KP, (0, 0, -1), 18, 'chrome', BRASS)
lathe('kboss', round_prof([(.0024, -.003), (.0040, -.002), (.0044, .003), (.0030, .005)], .001), KP-[0, 0, .013], (0, 0, -1), 16, 'chrome', BRASS, grp=1)
for sx in (1, -1):
    t = np.linspace(0, 2*np.pi, 26, endpoint=False); lob = np.stack([sx*(.0128+.0118*np.cos(t)), .0112*np.sin(t)*(1+.22*np.cos(t)), -.0205-.0030*np.cos(t)*0-.0020*np.cos(t)], 1)+KP; tube('kwing', lob, .0024, 9, 'chrome', BRASS, closed=True, up=(0, 0, 1), ru=.75, rb=1.45, grp=1)
rbox('kweb', KP+[0, 0, -.0195], (.0085, .0085, .0040), .0012, 2, 'chrome', BRASS, grp=1)
# belly pan screws / tail lamp-less GP car; tow hook front
for sx in (1, -1): tube('hook', smooth_path([(sx*.018, .031, .262), (sx*.018, .028, .282), (sx*.018, .031, .293), (sx*.018, .036, .291)], 9), .0019, 7, 'chrome', STEEL)
# ---------------------------------------------------------------- nose rake (whole body group leans back above the axle line)
def rake(V): return np.stack([V[:, 0], V[:, 1], V[:, 2]-.20*(V[:, 1]-.050)*ss(.205, .29, V[:, 2])], 1)
log('parts built', len(OBJS), sum(tris(o) for o in OBJS)); tally(OBJS)
o = join(list(OBJS), 'body'); OBJS.clear()
# ---------------------------------------------------------------- decals
def roundel(sx, z, y, r, uvc, uvr):
    rr = np.linspace(0, 1, 9); a = np.linspace(0, 2*np.pi, 49); Rr, Aa = np.meshgrid(rr, a, indexing='ij'); Z = z-sx*Rr*np.cos(Aa)*r; Y = y+Rr*np.sin(Aa)*r; q, n = side(Z, Y, sx); V, F, _ = grid(q+n*.00055); uv = np.stack([uvc[0]+uvr*Rr*np.cos(Aa), uvc[1]+uvr*Rr*np.sin(Aa)], -1).reshape(-1, 2)
    ob = mk('dec', V, F, 'decal', 0, [uv[i] for f in F for i in f], out=(sx, 0, 0), reg=False); custom_normals(ob, lambda V: grad(body, V), 80); return ob
def topstripe(z0, z1, hw_, n, vs):
    zz = np.linspace(z0, z1, n); xx = np.linspace(-1, 1, 9); Z, Xx = np.meshgrid(zz, xx, indexing='ij'); q, nn = topc(Z, Xx*hw_*ss(-.285, -.20, Z)**.6); V, F, _ = grid(q+nn*.0005); uv = np.stack([.75+.2*Xx, vs+.9*(Z+.3)/.6], -1).reshape(-1, 2); ob = mk('dec', V, F, 'decal', 0, [uv[i] for f in F for i in f], out=(0, 1, 0), reg=False); custom_normals(ob, lambda V: grad(body, V), 80); return ob
decs = [roundel(sx, -.052, .0735, .0235, (.25, .75), .235) for sx in (1, -1)]
decs += [topstripe(.0085, .2815, .0085, 44, .05), topstripe(-.268, -.1175, .0085, 40, .05)]
# nose roundel lies on the bonnet top in front of the strap
rr = np.linspace(0, 1, 8); a = np.linspace(0, 2*np.pi, 49); Rr, Aa = np.meshgrid(rr, a, indexing='ij'); q, n = topc(.246-Rr*np.sin(Aa)*.0170, Rr*np.cos(Aa)*.0170); 
V, F, _ = grid(q+n*.0009); uv = np.stack([.25+.235*Rr*np.cos(Aa), .75+.235*Rr*np.sin(Aa)], -1).reshape(-1, 2); d = mk('dec', V, F, 'decal', 0, [uv[i] for f in F for i in f], out=(0, 1, 0), reg=False); custom_normals(d, lambda V: grad(body, V), 80); decs.append(d)
dec = join(decs, 'body_decals')
for ob in (o, dec, glass): 
    # rake keeps shading normals (angle change is tiny)
    Vv = verts(ob); L = np.empty(len(ob.data.loops)*3, np.float32); ob.data.corner_normals.foreach_get('vector', L); set_verts(ob, rake(Vv)); ob.data.normals_split_custom_set(L.reshape(-1, 3).tolist())
# ---------------------------------------------------------------- wheel (built at origin, axle X, outer side +X), R = 1 unit scaled later
def wheel():
    R, W = RF, .0175; pr = [(.70, -.62), (.745, -.80), (.80, -.93), (.86, -.985), (.915, -.93), (.955, -.80), (.982, -.62), (.995, -.32), (1.0, 0)]; pr = pr+[(r, -h) for r, h in pr[-2::-1]]
    ob = []; ob.append(lathe('tyre', [(r*R, h*W) for r, h in pr], seg=48, mat='rubber', mid=RUBBER, sharp=80))
    rim = [(.735, .70), (.75, .80), (.735, .86), (.70, .82), (.675, .70), (.655, .45), (.62, .36), (.60, 0), (.62, -.36), (.655, -.45), (.675, -.70), (.70, -.82), (.735, -.86), (.75, -.80), (.735, -.70)]
    ob.append(lathe('rim', [(r*R, h*W) for r, h in rim], seg=40, mat='chrome_wheel', mid=CHROME, sharp=60))
    ob.append(lathe('drum', round_prof([(0, .0005), (.40*R, .0005), (.47*R, -.0010), (.50*R, -.0030), (.50*R, -.0125), (.44*R, -.0145), (0, -.0145)], .0010, 2), seg=32, mat='chrome_wheel', mid=STEEL))
    for i in range(0): ob.append(lathe('fin', [(.50*R, -.0008), (.535*R, -.0004), (.535*R, .0004), (.50*R, .0008)], (-.0042-i*.0019, 0, 0), seg=30, mat='chrome_wheel', mid=STEEL))
    ob.append(lathe('hub', round_prof([(.0066, .001), (.0078, .0020), (.0056, .0040), (.0050, .0080), (.0066, .0098), (.0070, .0108), (.0052, .0116)], .0004), seg=16, mat='chrome_wheel', mid=CHROME))
    ob.append(lathe('nut', round_prof([(.0052, .0112), (.0058, .0120), (.0054, .0155), (.0030, .0172), (0, .0176)], .0009), seg=22, mat='chrome_wheel', mid=BRASS))
    for t in (.35, .35+2*np.pi/3, .35+4*np.pi/3):
        d = np.array([0, math.cos(t), math.sin(t)]); s = np.array([0, -math.sin(t), math.cos(t)]); tube_ = tube('ear', [d*.003+[.0136, 0, 0], d*.0075+[.0140, 0, 0], d*.0112+s*.0004+[.0146, 0, 0], d*.0135+s*.0006+[.0150, 0, 0]], [.0024, .0021, .0024, .0019], 8, 'chrome_wheel', BRASS, up=(1, 0, 0), ru=.6, rb=1.15); ob.append(tube_)
    n = 18
    for i in range(n):
        for side_, hr, hx, rx, tw in ((1, .0066, .0102, .0052, .42), (-1, .0066, .0102, .0052, -.42), (0, .0074, .0020, -.0020, .5*(1 if i % 2 else -1))):
            t = 2*np.pi*(i+(.25 if side_ == 1 else -.25 if side_ == -1 else 0))/n; p0 = np.array([hx, hr*math.cos(t), hr*math.sin(t)]); q = t+tw; p1 = np.array([rx, .625*R*math.cos(q), .625*R*math.sin(q)])
            ob.append(tube('sp', [p0, p1], .00064, 4, 'chrome_wheel', CHROME, cap=None))
    ob.append(tube('valve', [(.0085, .64*R, 0), (.0120, .60*R, 0)], .0011, 6, 'chrome_wheel', BRASS))
    return ob
wl = wheel(); tally(wl); wh = join(wl, 'wheel'); OBJS.clear(); log('wheel tris', tris(wh), 'body tris', tris(o), 'glass', tris(glass), 'dec', tris(dec))
# ---------------------------------------------------------------- unwrap + bake
SP = 1024 if FAST else 2048
unwrap(o, [['paint'], ['parts', 'chrome']], .003); unwrap(wh, [['rubber', 'chrome_wheel']], .003); log('unwrapped')
wh.hide_render = glass.hide_render = dec.hide_render = True
B = bake(o, {'paint': (SP, ['paint']), 'parts': (1024, ['parts', 'chrome'])}, samples=6 if FAST else 14)
wh.hide_render = False; o.hide_render = True; B.update(bake(wh, {'wheel': (1024, ['rubber', 'chrome_wheel'])}, samples=6 if FAST else 14)); o.hide_render = False
Z0 = lambda P: P[:, 2]+.20*(P[:, 1]-.050)*ss(.205, .29, P[:, 2])     # undo rake for the panel lines
def lines(P, N):
    z = Z0(P); y = P[:, 1]; x = P[:, 0]; g = np.minimum(np.abs(z-.0480), np.abs(z-.2275)); g = np.minimum(g, np.where((z > .048) & (z < .2275), np.abs(y-.0610), 9)); g = np.minimum(g, np.where((z > .048) & (z < .2275) & (y > .08), np.abs(np.abs(x)-.0112), 9))
    g = np.minimum(g, np.where((z < .048) & (y < .07), np.abs(y-.0400), 9)); g = np.minimum(g, np.where((y < .1), np.abs(z+.1260), 9)); return np.minimum(g, np.where(z < -.126, np.where(y > .07, 9, np.abs(y-.0400)), 9))
rv = []
def rv_side(zz, yy):
    for sx in (1, -1): q, n = side(np.asarray(zz, float), np.asarray(yy, float), sx); rv.extend(rake(q[~np.isnan(q[:, 0])]))
yy = np.linspace(.046, .100, 9); rv_side(0*yy+.0435, yy); rv_side(0*yy+.2325, np.linspace(.040, .092, 9)); rv_side(0*yy-.1215, np.linspace(.046, .097, 9)); rv_side(0*yy-.1305, np.linspace(.046, .095, 9)); zz = np.linspace(-.112, .036, 15); rv_side(zz, 0*zz+.0438)
hc = rake(H[None])[0]
def extra(P, mid, N, h, col, ro, me, k):
    sk = mid == SKIN; q = P-hc; mouth = np.exp(-((q[:, 1]+.0118)/.0009)**2)*(np.abs(q[:, 0]) < .0052)*(q[:, 2] > 0); chk = np.exp(-(((np.abs(q[:, 0])-.0095)/.0042)**2+((q[:, 1]+.0055)/.0036)**2))*(q[:, 2] > 0)
    col[sk] = (col*(1-.45*chk[:, None]*np.array([0, .55, .55]))*(1-mouth[:, None])+np.array([.28, .05, .035])*mouth[:, None])[sk]; return h, col, ro, me
imgs = {}
def finish(key, res): b, r, n = res; imgs[key] = [save_img(f'cigar_{key}_col', b, 'sRGB'), save_img(f'cigar_{key}_orm', r, 'Non-Color'), save_img(f'cigar_{key}_nor', n, 'Non-Color')]
finish('paint', compose(B['paint'], SP, lines, rv, nscr=500 if FAST else 900)); finish('parts', compose(B['parts'], 1024, extra=extra, seed=8))
def tread(P, mid, N, h, col, ro, me, k):
    ru = mid == RUBBER; r = np.hypot(P[:, 1], P[:, 2])/RF; x = P[:, 0]/.0175; a = np.arctan2(P[:, 1], P[:, 2])/(2*np.pi); tri = lambda t: np.abs((t % 1)*2-1)*2-1
    zz = tri(a*44)*.055; gr = np.full(len(P), 9.)
    for c in (-.56, -.19, .19, .56): gr = np.minimum(gr, np.abs(x-c-zz))
    g = 1-ss(.035, .075, gr); rib = np.floor((x+.56+.37)/.375); s2 = np.abs(((a*88+rib*.5) % 1)-.5)/88*2*np.pi*RF; sipe = (1-ss(.0003, .00075, s2))*(np.abs(x) < .60)*.8; sh = np.abs(((a*66) % 1)-.5)/66*2*np.pi*RF; shl = (1-ss(.0004, .0010, sh))*(np.abs(x) > .60)*(r > .93)
    dr = (mid == STEEL) & (np.hypot(P[:, 1], P[:, 2]) > .492*RF); h[dr] += (.0006*ss(-.3, .3, np.sin((P[:, 0]+.003)*2*np.pi/.0021)))[dr]
    T = np.maximum(np.maximum(g, sipe), shl)*(r > .925); h[ru] -= (T*.0011)[ru]; sw = r <= .925; ring = sum(np.exp(-((r-c)/w_)**2)*q for c, w_, q in ((.905, .006, .00045), (.885, .004, .0003), (.79, .008, .0006), (.765, .004, .0003))); h[ru] += (ring*sw)[ru]
    col[ru] = (col*(1-.75*T[:, None]))[ru]; du = (.16*ss(.45, .7, k['n1'])*(1-T)*(r > .97)+.10*ss(.5, .8, k['n3']+.2*k['n1'])+.12*T*ss(.4, .6, k['n1']))[:, None]; col[ru] = (col*(1-du)+DUST*du*.8)[ru]; ro[ru] = np.where(r > .965, .62, .72)[ru]+.15*du[ru, 0]; return h, col, ro, me
finish('wheel', compose(B['wheel'], 1024, extra=tread, seed=12))
# decal atlas: left/top = roundel, right = stripe
S = 512; Y, Xg = np.mgrid[0:S, 0:S]+.5; u, v = Xg/S, Y/S; P3 = np.stack([u, v, 0*u], -1).astype(np.float32); nz = fbm(P3, 14, 3, 4); nf = fbm(P3, 90, 2, 6); cr = lin('#e9e0c8'); ink = lin('#17140f'); rd = np.hypot(u-.25, v-.75)/.235
img = np.ones((S, S, 3), np.float32)*cr; ring = ss(.86, .875, rd)*(1-ss(.955, .97, rd)); img = img*(1-ring[..., None])+ink*ring[..., None]; tx = raster_text('7', S, .247*S, .75*S, .245*S, 1.05)[..., None]; img = img*(1-tx)+ink*tx
st = u > .5; ed = (np.abs(np.abs(u-.75)-.155) < .012) & st; img[ed] = ink; img *= (.86+.22*nz)[..., None]; wearm = ss(.64, .72, nf*.6+nz*.45)+ss(.6, .9, scratches(S, 120, 5)); wearm = np.clip(wearm, 0, 1); img = img*(1-.45*wearm[..., None])+np.array([.30, .27, .22])*.45*wearm[..., None]
dc = save_img('cigar_decal_col', srgb(img), 'sRGB'); dr = save_img('cigar_decal_orm', np.stack([np.ones_like(u), np.clip(.34+.2*nz+.3*wearm, 0, 1), 0*u], -1).astype(np.float32), 'Non-Color')
pbr('paint', *imgs['paint']); pbr('parts', *imgs['parts']); pbr('chrome', *imgs['parts']); pbr('rubber', *imgs['wheel']); pbr('chrome_wheel', *imgs['wheel']); pbr('decal', dc, dr, None); flat('glass', (.75, .82, .80), .04, 0, .22, double=True)
# ---------------------------------------------------------------- assemble
root = bpy.data.objects.new('cigar', None); bpy.context.scene.collection.objects.link(root)
g = np.empty(len(o.data.polygons), np.int32); o.data.attributes['grp'].data.foreach_get('value', g); key = split(o, g == 1, 'key'); OBJS.clear(); key.data.name = 'key'; kp = rake(KP[None])[0]
set_verts(key, verts(key)-kp); key.location = (kp[0], -kp[2], kp[1])
for ob in (dec, glass, key): ob.parent = o
o.parent = root; ws = []
for nm, sx, z, R in (('FL', 1, WF, RF), ('FR', -1, WF, RF), ('RL', 1, WR, RR), ('RR', -1, WR, RR)):
    ws.append(place_wheel(wh, nm, sx, TX, z, R, R/RF, 1.06 if R > RF else 1, root))
bpy.data.objects.remove(wh)
e = [empty('exhaust_L', (.070, YE+.004, -.270), root), empty('exhaust_R', (-.070, YE+.004, -.270), root), empty('head_L', (.03, .066, .29), root), empty('head_R', (-.03, .066, .29), root), empty('tail_L', (.03, .07, -.262), root), empty('tail_R', (-.03, .07, -.262), root)]
for ob in [o, key, glass, dec]+ws:
    for a_ in ('mid', 'nouv', 'grp'):
        if a_ in ob.data.attributes: ob.data.attributes.remove(ob.data.attributes[a_])
log('TOTAL TRIS', sum(tris(q) for q in [o, key, glass, dec]+ws))
export(OUT, [root, o, key, glass, dec]+ws+e, 78)
