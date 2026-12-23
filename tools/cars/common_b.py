"""Shared CAD-ish toolkit for loaf.py / kopek.py  (run inside Blender 4.5: blender -b --python tools/cars/loaf.py)

Every body panel is a trimmed patch: a 2D polygon (shapely CSG: windows, arches, shut lines) in the (a,b) chart of a
rounded box, pushed through a free-form deformation. Vertex normals come from the analytic surface, not from the
triangulation, so highlights stay clean. Beads, gaskets and trims are profiles swept along chart curves.
Authoring space = glTF space (x = car's left, y up, z forward).
"""
import sys, os, math, subprocess
PYLIB = os.environ.get('CARS_PYLIB', '/home/murmur/scratch/cars_b/pylib')
sys.path.insert(0, PYLIB)
try:
    import shapely, scipy, PIL
except ImportError:
    subprocess.check_call([sys.executable if 'python' in os.path.basename(sys.executable) else os.path.join(sys.prefix, 'bin', 'python3.11'),
                           '-m', 'pip', 'install', '--target', PYLIB, '--no-deps', 'shapely', 'scipy', 'pillow'])
import numpy as np, shapely, bpy
import shapely.geometry as sg, shapely.affinity
from shapely.geometry.polygon import orient
from shapely.ops import unary_union
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt
from scipy import ndimage as ndi
from PIL import Image, ImageDraw

REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
SCR = '/home/murmur/scratch/cars_b'
os.makedirs(SCR, exist_ok=True)

def A(x): return np.asarray(x, dtype=np.float64)
def unit(v): return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)
def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def arc(cx, cy, r, a0, a1, n):
    t = np.radians(np.linspace(a0, a1, n)); return [(cx + r * math.cos(k), cy + r * math.sin(k)) for k in t]

# ---------------------------------------------------------------- charts
class Chart:
    def __init__(s, fn, rect, sign, name=''):
        s.fn, s.rect, s.sign, s.name = fn, rect, sign, name
        s.uvx = None
    def P(s, ab): return s.fn(A(ab).reshape(-1, 2))
    def N(s, ab, h=2.5e-4):
        ab = A(ab).reshape(-1, 2); da = A([h, 0]); db = A([0, h])
        return unit(np.cross(s.fn(ab + da) - s.fn(ab - da), s.fn(ab + db) - s.fn(ab - db))) * s.sign
    def PD(s, ab, d): return s.P(ab) + s.N(ab) * d
    def uv(s, ab):
        ab = A(ab).reshape(-1, 2)
        if s.uvx is None: return np.zeros((len(ab), 2))
        u0, v0, ku, kv, rot, flip = s.uvx; a0, a1, b0, b1 = s.rect
        x = (a1 - ab[:, 0]) if flip else (ab[:, 0] - a0); y = ab[:, 1] - b0
        if rot: x, y = y, (a1 - a0) - x
        return np.stack([u0 + x * ku, v0 + y * kv], 1)

class RBox:
    """Rounded box (elliptic edge radii) + deformation. Faces are charts meeting on the 45 degree lines."""
    def __init__(s, x, y0, y1, z0, z1, rx, ryt, rzf, rzr, ffd=None, ryb=0):
        s.x, s.y0, s.y1, s.z0, s.z1 = x, y0, y1, z0, z1
        s.r = (rx, ryt, ryb, rzf, rzr); s.ffd = ffd
    def map(s, p):
        rx, ryt, ryb, rzf, rzr = s.r
        r = np.empty_like(p); r[:, 0] = rx
        r[:, 1] = np.where(p[:, 1] > (s.y0 + s.y1) / 2, ryt, ryb or 1.0)
        r[:, 2] = np.where(p[:, 2] > (s.z0 + s.z1) / 2, rzf, rzr)
        q = np.empty_like(p)
        q[:, 0] = np.clip(p[:, 0], -s.x + rx, s.x - rx)
        q[:, 1] = np.clip(p[:, 1], s.y0 + ryb if ryb else -9, s.y1 - ryt)
        q[:, 2] = np.clip(p[:, 2], s.z0 + rzr, s.z1 - rzf)
        e = (p - q) / r; h = np.stack([e[:, 0], e[:, 2]], 1); m = np.abs(h).max(1); l = np.hypot(m, e[:, 1]); l = np.maximum(l, 1e-9)
        h = unit(h) * (m / l)[:, None]; o = q + r * np.stack([h[:, 0], e[:, 1] / l, h[:, 1]], 1)      # latitude first: b = const stays level round corners
        return s.ffd(o) if s.ffd else o
    def chart(s, f, disp=None):
        def mk(build):
            return lambda ab: s.map(build(ab[:, 0], ab[:, 1], np.ones(len(ab))))
        x, y0, y1, z0, z1 = s.x, s.y0, s.y1, s.z0, s.z1
        fn, rect, sg_ = {
            'L': (mk(lambda a, b, o: np.stack([o * x, b, a], 1)), (z0, z1, y0, y1), -1),
            'R': (mk(lambda a, b, o: np.stack([-o * x, b, a], 1)), (z0, z1, y0, y1), 1),
            'F': (mk(lambda a, b, o: np.stack([a, b, o * z1], 1)), (-x, x, y0, y1), 1),
            'B': (mk(lambda a, b, o: np.stack([a, b, o * z0], 1)), (-x, x, y0, y1), -1),
            'T': (mk(lambda a, b, o: np.stack([a, o * y1, b], 1)), (-x, x, z0, z1), -1),
            'D': (mk(lambda a, b, o: np.stack([a, o * y0, b], 1)), (-x, x, z0, z1), 1)}[f]
        base = Chart(fn, rect, sg_, f)
        if disp is None: return base
        c = Chart(lambda ab: base.P(ab) + base.N(ab) * disp(ab)[:, None], rect, sg_, f)
        return c

def pack(charts, W, H, m=6):
    """Shelf-pack charts in a WxH px texture; sets chart.uvx."""
    items = []
    for c in charts:
        a0, a1, b0, b1 = c.rect; w, h = a1 - a0, b1 - b0; rot = h > w
        items.append((c, max(w, h), min(w, h), rot))
    items.sort(key=lambda t: -t[2])
    def trypack(k):
        x = y = m; sh = 0; out = []
        for c, w, h, rot in items:
            pw, ph = w * k, h * k
            if x + pw + m > W: x, y, sh = m, y + sh + m, 0
            if x + pw + m > W: return None
            out.append((c, x, y, rot)); x += pw + m; sh = max(sh, ph)
        return out if y + sh + m <= H else None
    lo, hi = 10, 20000
    for _ in range(40):
        k = (lo + hi) / 2
        if trypack(k): lo = k
        else: hi = k
    for c, x, y, rot in trypack(lo):
        c.uvx = (x / W, y / H, lo / W, lo / H, rot, c.sign < 0)
    print('PACK px/u', round(lo))
    return lo

# ---------------------------------------------------------------- mesh accumulator
class Model:
    def __init__(s): s.parts = []; s.tag = 'body'
    def emit(s, V, N, F, mat, UV=None):
        V, N, F = A(V), A(N), np.asarray(F, int).reshape(-1, 3)
        if not len(F): return
        fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
        ok = np.linalg.norm(fn, axis=1) > 1e-13; F, fn = F[ok], fn[ok]
        fl = np.einsum('ij,ij->i', fn, N[F].sum(1)) < 0
        F = np.where(fl[:, None], F[:, ::-1], F)
        mats = np.asarray(mat, object) if not isinstance(mat, str) else None
        if mats is not None: mats = mats[ok]
        UV = np.zeros((len(V), 2)) if UV is None else A(UV)
        for m in ([mat] if mats is None else sorted(set(mats))):
            f = F if mats is None else F[mats == m]
            u, inv = np.unique(f, return_inverse=True)
            s.parts.append(dict(tag=s.tag, V=V[u], N=N[u], UV=UV[u], F=inv.reshape(-1, 3), mat=m))
    def tris(s, tag=None): return sum(len(p['F']) for p in s.parts if tag in (None, p['tag']))
    def copy(s, i0, fnV, fnN=None, tag=None):
        """Duplicate the parts added since index i0 through a rigid map."""
        for p in s.parts[i0:len(s.parts)]:
            V = fnV(p['V']); N = (fnN or fnV)(p['N']); F = p['F']
            fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
            F = np.where((np.einsum('ij,ij->i', fn, N[F].sum(1)) < 0)[:, None], F[:, ::-1], F)
            s.parts.append(dict(p, V=V, N=N, F=F, tag=tag or p['tag']))

MX = lambda v: v * A([-1, 1, 1])

def grid_faces(n, m, cu=False, cv=False):
    i = np.arange(n if cu else n - 1); j = np.arange(m if cv else m - 1)
    I, J = [k.ravel() for k in np.meshgrid(i, j, indexing='ij')]
    I2, J2 = (I + 1) % n, (J + 1) % m
    a, b, c, d = I * m + J, I2 * m + J, I2 * m + J2, I * m + J2
    return np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)])

def prof_pieces(prof, ang=42, closed=False):
    p = A(prof); q = np.vstack([p, p[:1]]) if closed else p
    t = unit(np.diff(q, axis=0)); n = np.stack([-t[:, 1], t[:, 0]], 1); k = len(t)
    if closed:
        dots = np.einsum('ij,ij->i', t, np.roll(t, 1, 0)); br = np.where(dots < math.cos(math.radians(ang)))[0]
        if not len(br):
            return [(np.vstack([p, p[:1]]), np.vstack([unit(n + np.roll(n, 1, 0)), unit(n[:1] + n[-1:])]))]
        r = br[0]; q = np.vstack([np.roll(p, -r, 0), p[r:r + 1]]); n = np.roll(n, -r, 0); t = np.roll(t, -r, 0)
    out = []; s = 0
    for i in range(1, k + 1):
        if i == k or t[i - 1] @ t[i] < math.cos(math.radians(ang)):
            nn = n[s:i]; vn = np.vstack([nn[:1], unit(nn[1:] + nn[:-1]), nn[-1:]])
            out.append((q[s:i + 1], vn)); s = i
    return out

def offdirs(p, closed):
    t = unit(np.diff(np.vstack([p, p[:1]]) if closed else p, axis=0))
    n = np.stack([t[:, 1], -t[:, 0]], 1)
    if closed: a, b = np.roll(n, 1, 0), n
    else: a, b = np.vstack([n[:1], n]), np.vstack([n, n[-1:]])
    s = a + b; return s / np.maximum((s * s).sum(1, keepdims=True) / 2, .5)

def strip(M, ch, pts, closed, prof, mat, ms=None, ang=62, caps=False, d0=0, lead=False):
    """Sweep profile [(s,d)] along chart polyline; s = to the right of travel, d = off the surface."""
    pts = A(pts); ms = offdirs(pts, closed) if ms is None else ms; n = len(pts)
    ends = []
    for ip, (q, qn) in enumerate(prof_pieces(prof, ang)):
        V, N, U = [], [], []
        if lead and not ip: qn = qn.copy(); qn[0] = (0, 1)      # leave the panel tangentially
        for (s, d), (ns, nd) in zip(q, qn):
            x = pts + ms * s; nn = ch.N(x)
            m3 = ch.P(x + ms * 3e-4) - ch.P(x - ms * 3e-4); m3 = unit(m3 - nn * (m3 * nn).sum(1, keepdims=True))
            V.append(ch.P(x) + nn * (d + d0)); N.append(m3 * ns + nn * nd); U.append(ch.uv(x))
        V, N, U = np.stack(V, 1), np.stack(N, 1), np.stack(U, 1); k = len(q)
        F = grid_faces(n, k, cu=closed); mm = mat
        if not isinstance(mat, str):
            m1 = np.asarray(mat, object); segs = n if closed else n - 1
            one = np.repeat(m1[:segs], k - 1); mm = np.concatenate([one, one])
        M.emit(V.reshape(-1, 3), N.reshape(-1, 3), F, mm, U.reshape(-1, 2)); ends.append((V[0], V[-1]))
    if caps and not closed:
        for e, i, j in ((0, 0, 1), (1, -1, -2)):
            ring = np.vstack([x[e] for x in ends]); c = ring.mean(0); t = unit(ch.P(pts[i]) - ch.P(pts[j]))[0]
            k = len(ring); M.emit(np.vstack([ring, c]), np.repeat(t[None], k + 1, 0), [(a, (a + 1) % k, k) for a in range(k)],
                                  mat if isinstance(mat, str) else mat[0], np.repeat(ch.uv(pts[i]), k + 1, 0))

def rdp(P, tol, maxlen):
    n = len(P); keep = np.zeros(n, bool); keep[0] = keep[-1] = True; st = [(0, n - 1)]
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    while st:
        i, j = st.pop()
        if j <= i + 1: continue
        a, b = P[i], P[j]; ab = b - a; l2 = ab @ ab; x = P[i + 1:j] - a
        t = np.clip(x @ ab / l2, 0, 1) if l2 > 1e-14 else np.zeros(len(x))
        d = np.linalg.norm(x - t[:, None] * ab, axis=1); k = int(d.argmax())
        if d[k] > tol: k += i + 1
        elif L[j] - L[i] > maxlen: k = min(max(int(np.searchsorted(L, (L[i] + L[j]) / 2)), i + 1), j - 1)
        else: continue
        keep[k] = True; st += [(i, k), (k, j)]
    return np.where(keep)[0]

def lines(a0, a1, step, fine=()):
    """Grid coordinates: coarse step plus (lo,hi,step) refinement zones."""
    v = list(np.linspace(a0, a1, max(2, int(round((a1 - a0) / step)) + 1)))
    for lo, hi, st in fine:
        v = [x for x in v if not (lo - st * .6 < x < hi + st * .6)]
        v += list(np.linspace(lo, hi, max(2, int(round((hi - lo) / st)) + 1)))
    return np.array(sorted(v))

def polys(g):
    if g.is_empty: return []
    return [g] if g.geom_type == 'Polygon' else [p for p in getattr(g, 'geoms', []) if p.geom_type == 'Polygon' and p.area > 1e-7]

def sheet(M, ch, P, mat, ga, gb, edges=None, r=.0016, R=.0025, d0=0, splits=(), matfn=None, tol=2.2e-4, maxlen=.06, clear=.004, rect=None):
    """Trimmed patch. edges = [(feature geom, profile)]: rim profile chosen per nearest feature. None = plain."""
    a0, a1, b0, b1 = rect or ch.rect; box = sg.box(a0, b0, a1, b1); e = 1e-6
    Q = (P.buffer(-(r + R), quad_segs=4).buffer(R, quad_segs=4) if edges else P).intersection(box)
    for q in polys(Q):
        q = orient(q, 1.0); V2, E = [], []
        for ring in [q.exterior] + list(q.interiors):
            c = A(shapely.segmentize(ring, .003).coords)[:-1]
            c = c[np.linalg.norm(c - np.roll(c, 1, 0), axis=1) > 1e-7]; n = len(c); nx = np.roll(c, -1, 0); mid = (c + nx) / 2
            on = lambda p, q_: ((abs(p[:, 0] - a0) < e) & (abs(q_[:, 0] - a0) < e)) * 1 + ((abs(p[:, 0] - a1) < e) & (abs(q_[:, 0] - a1) < e)) * 2 + \
                ((abs(p[:, 1] - b0) < e) & (abs(q_[:, 1] - b0) < e)) * 3 + ((abs(p[:, 1] - b1) < e) & (abs(q_[:, 1] - b1) < e)) * 4
            cls = -on(c, nx).astype(int)
            if edges:
                D = np.stack([shapely.distance(g, shapely.points(mid)) for g, _ in edges]); cls = np.where(cls < 0, cls, D.argmin(0))
            elif not edges: cls = np.where(cls < 0, cls, 0)
            mk = np.array([matfn(*m) for m in mid], object) if matfn else np.array([mat] * n, object)
            brk = [i for i in range(n) if cls[i] != cls[i - 1] or mk[i] != mk[i - 1]]
            closed = not brk
            s0 = brk[0] if brk else 0; idx = np.roll(np.arange(n), -s0); c, cls, mk = c[idx], cls[idx], mk[idx]
            ms = offdirs(c, True); P3 = ch.P(c); starts = [(b - s0) % n for b in brk] or [0]; starts = sorted(starts) + [n]
            keep = []
            for i, j in zip(starts[:-1], starts[1:]):
                ids = np.r_[np.arange(i, j), j % n] if not closed else np.r_[np.arange(n), 0]
                if cls[i] < 0:                                      # chart seam: shared stations so neighbours line up
                    ax = 1 if cls[i] in (-1, -2) else 0; g = np.round(c[ids, ax] / .01)
                    k = [0] + [t for t in range(1, len(ids) - 1) if abs(c[ids[t], ax] - g[t] * .01) < .0016 and g[t] != g[t - 1] and int(g[t]) % 2 == 0] + [len(ids) - 1]
                    for t in k[1:-1]: c[ids[t], ax] = g[t] * .01
                    k = np.array(k)
                else: k = rdp(P3[ids], tol, maxlen)
                run = ids[k]; keep += list(run[:-1])
                if edges and cls[i] >= 0:
                    prof = edges[cls[i]][1]
                    if prof:
                        m2 = ms[run].copy()
                        if not closed:                                # on a seam, slide along the seam
                            for t, nb in ((0, 1), (-1, -2)):
                                u = c[run[t]]
                                if min(abs(u[0] - a0), abs(u[0] - a1)) < e: m2[t] = [0, np.sign(m2[t][1]) or 1]
                                elif min(abs(u[1] - b0), abs(u[1] - b1)) < e: m2[t] = [np.sign(m2[t][0]) or 1, 0]
                        pp, mm = (c[run[:-1]], m2[:-1]) if closed else (c[run], m2)
                        strip(M, ch, pp, closed, prof, mk[i], ms=mm, d0=d0, lead=True)
            o = len(V2); V2 += [tuple(x) for x in c[keep]]; k = len(keep); E += [(o + i, o + (i + 1) % k) for i in range(k)]
        gx, gy = [g.ravel() for g in np.meshgrid(ga, gb)]
        pt = shapely.points(gx, gy); ok = shapely.contains(q, pt) & (shapely.distance(q.boundary, pt) > clear)
        V2 += list(zip(gx[ok], gy[ok]))
        for (x0, y0, x1, y1) in splits:
            o = len(V2); V2 += [(x0, y0), (x1, y1)]; E.append((o, o + 1))
        v, _, f, *_ = delaunay_2d_cdt([Vector(x) for x in V2], E, [], 0, 1e-7)
        v = A([tuple(x) for x in v]); f = np.array(f, int); cen = v[f].mean(1)
        f = f[shapely.contains_xy(q, cen[:, 0], cen[:, 1])]
        mm = mat if not matfn else [matfn(*x) for x in v[f].mean(1)]
        nn = ch.N(v); M.emit(ch.P(v) + nn * d0, nn, f, mm, ch.uv(v))

def ring_pts(poly, ch, tol=2e-4, maxlen=.06):
    c = A(shapely.segmentize(orient(poly, 1.0).exterior, .002).coords); k = rdp(ch.P(c), tol, maxlen); return c[k[:-1]]
def path_pts(pts, ch, tol=1.5e-4, maxlen=.06):
    c = A(shapely.segmentize(sg.LineString(pts), .002).coords); return c[rdp(ch.P(c), tol, maxlen)]

def frame(ax, up=(0, 1, 0)):
    ax = unit(A(ax)); up = A(up)
    if abs(ax @ up) > .95: up = A([0, 0, 1.])
    u = unit(np.cross(up, ax)); return u, np.cross(ax, u), ax

def lathe(M, prof, seg, mat, o=(0, 0, 0), ax=(0, 0, 1), up=(0, 1, 0), ang=42, uvr=None, a0=0, a1=360, squash=(1, 1)):
    """Revolve [(radius, height)] around ax. Profile runs so that the outside is on the left of travel. uvr -> planar uv 0..1."""
    u, v, w = frame(ax, up); full = a1 - a0 == 360; o = A(o)
    t = np.radians(np.linspace(a0, a1, seg + 1)); 
    if full: t = t[:-1]
    ca, sa = np.cos(t), np.sin(t); D = ca[:, None] * u * squash[0] + sa[:, None] * v * squash[1]
    for q, qn in prof_pieces([(r, h) for r, h in prof], ang):
        V = o + D[:, None] * q[None, :, 0, None] + w * q[None, :, 1, None]
        N = unit(D[:, None] * qn[None, :, 0, None] + w * qn[None, :, 1, None])
        UV = None
        if uvr: UV = np.stack([.5 + ca[:, None] * q[None, :, 0] / uvr / 2, .5 + sa[:, None] * q[None, :, 0] / uvr / 2], -1).reshape(-1, 2)
        M.emit(V.reshape(-1, 3), N.reshape(-1, 3), grid_faces(len(t), len(q), cu=full), mat, UV)

def circ(r, n=8): return [(r * math.cos(t), r * math.sin(t)) for t in np.linspace(0, 2 * math.pi, n, endpoint=False)]
def rrect(w, h, r, k=3):
    o = []
    for cx, cy, a in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)): o += arc(cx, cy, r, a, a + 90, k)
    return o

def tube(M, path, sec, mat, closed=False, up=None, caps=True, scale=None, uvs=None, ang=50):
    """Sweep closed CCW section (u,v) along a 3D path. up fixes the section's v axis, else parallel transport."""
    p = A(path); n = len(p)
    t = unit(np.roll(p, -1, 0) - np.roll(p, 1, 0)) if closed else unit(np.vstack([p[1:2] - p[:1], p[2:] - p[:-2], p[-1:] - p[-2:-1]]))
    if up is not None:
        vv = np.broadcast_to(A(up), p.shape); u = unit(np.cross(vv, t)); v = np.cross(t, u)
    else:
        a = A([0, 1, 0.]) if abs(t[0][1]) < .9 else A([1., 0, 0]); u0 = unit(np.cross(a, t[0])); us = [u0]
        for i in range(1, n): x = us[-1] - t[i] * (us[-1] @ t[i]); us.append(unit(x))
        u = A(us); v = np.cross(t, u)
    sc = np.ones(n) if scale is None else A(scale); sec = A(sec)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    for q, qn in prof_pieces(sec[::-1], ang, closed=True):
        V = p[:, None] + (u[:, None] * q[None, :, 0, None] + v[:, None] * q[None, :, 1, None]) * sc[:, None, None]
        N = u[:, None] * qn[None, :, 0, None] + v[:, None] * qn[None, :, 1, None]
        N = -N if (N[0, 0] @ (V[0, 0] - p[0])) < 0 and len(sec) > 5 else N
        UV = None
        if uvs is not None:
            pl = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]); UV = np.stack(np.broadcast_arrays(uvs[0] + L[:, None] * uvs[2], uvs[1] + pl[None] * uvs[2]), -1).reshape(-1, 2)
        M.emit(V.reshape(-1, 3), N.reshape(-1, 3), grid_faces(n, len(q), cu=closed), mat, UV)
    if caps and not closed:
        k = len(sec)
        for i, sgn in ((0, -1), (-1, 1)):
            V = p[i] + (u[i] * sec[:, :1] + v[i] * sec[:, 1:]) * sc[i]
            M.emit(np.vstack([V, p[i]]), np.repeat((t[i] * sgn)[None], k + 1, 0), [(a, (a + 1) % k, k) for a in range(k)], mat)

def smooth_path(pts, n=6, closed=False):
    """Catmull-Rom."""
    p = A(pts); m = len(p); out = []
    g = (lambda i: p[i % m]) if closed else (lambda i: p[min(max(i, 0), m - 1)])
    for i in range(m if closed else m - 1):
        a, b, c, d = g(i - 1), g(i), g(i + 1), g(i + 2)
        for t in np.linspace(0, 1, n, endpoint=False):
            out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    if not closed: out.append(p[-1])
    return A(out)

def fillet_path(pts, r, n=5, closed=False):
    """Polyline with rounded corners."""
    p = A(pts); m = len(p); out = []
    for i in range(m):
        if not closed and i in (0, m - 1): out.append(p[i]); continue
        a, b, c = p[i - 1], p[i], p[(i + 1) % m]; u, v = unit(a - b), unit(c - b)
        rr = min(r, np.linalg.norm(a - b) * .49, np.linalg.norm(c - b) * .49)
        for t in np.linspace(0, 1, n): out.append((1 - t) ** 2 * (b + u * rr) + 2 * t * (1 - t) * b + t * t * (b + v * rr))
    return A(out)

def rot(ax, deg):
    x, y, z = unit(A(ax)); t = math.radians(deg); c, s = math.cos(t), math.sin(t); C = 1 - c
    return A([[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])

def recalc(V, F):
    key = np.round(V / 1e-6).astype(np.int64); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel()
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); acc = np.zeros((inv.max() + 1, 3))
    for k in range(3): np.add.at(acc, inv[F[:, k]], fn)
    return unit(acc[inv])

def rbox(M, c, size, r, mat, seg=1, Rm=None, fn=None, div=(1, 1, 1), uv=None):
    """Rounded box; fn deforms local points (normals recomputed). uv(face, local a,b in 0..1) -> uv."""
    h = A(size) / 2; r = min(r, h.min() * .999); c = A(c); L = []
    for i in range(3):
        e = [h[i] - r + r * math.tan(math.radians(a)) for a in np.linspace(0, 45, seg + 1)]; inner = list(np.linspace(-(h[i] - r), h[i] - r, div[i] + 1))
        L.append(np.array([-x for x in e[::-1]][:-1] + inner + e[1:]))
    for ax in range(3):
        for s in (-1, 1):
            i, j = [(2, 1), (0, 2), (0, 1)][ax]; gi, gj = np.meshgrid(L[i], L[j], indexing='ij')
            p = np.zeros(gi.shape + (3,)); p[..., i], p[..., j], p[..., ax] = gi, gj, s * h[ax]
            q = np.clip(p, -(h - r), h - r); n = unit(p - q); V = (q + n * r).reshape(-1, 3); N = n.reshape(-1, 3)
            F = grid_faces(*gi.shape)
            UV = None if uv is None else uv('xyz'[ax] + '-+'[s > 0], (gi.ravel() / h[i] + 1) / 2, (gj.ravel() / h[j] + 1) / 2)
            if fn is not None:
                V2 = fn(V); 
                e = 1e-4; t1 = unit(np.cross(N, A([.3, .9, .2]))); t2 = np.cross(N, t1)
                N = unit(np.cross(fn(V + t1 * e) - V2, fn(V + t2 * e) - V2)); V = V2
            if Rm is not None: V, N = V @ Rm.T, N @ Rm.T
            M.emit(V + c, N, F, mat, UV)

# ---------------------------------------------------------------- wheels
def tyre(M, R, hw, rimr, pitches, blocks, depth, seg=36, bulge=.0025, roll=.0009, crown=.0016):
    """Carcass lathe + moulded tread blocks (polygons in (arc, across) for one pitch)."""
    Rb = R - depth; s = hw
    f = lambda k: rimr + (Rb - rimr) * k
    side = [(rimr, s * .72), (rimr + .0015, s * .87), (f(.2), s * .95), (f(.34), s * .99 + bulge * .3), (f(.38), s + bulge * .4 + .0007), (f(.46), s + bulge * .4), (f(.72), s + bulge * .1), (Rb - .003, s * .95), (Rb, s * .80)]
    prof = side + [(r, -h) for r, h in side[::-1][::2]]
    lathe(M, prof[::-1], seg, 'rubber', ax=(1, 0, 0), ang=60)
    P_ = 2 * math.pi * R / pitches
    def fn(ab):
        t = ab[:, 0] / R; w = ab[:, 1]; k = np.abs(w) / s; r = R - crown * k ** 2 - .0045 * np.clip((k - .82) / .25, 0, 2) ** 2
        return np.stack([w, r * np.cos(t), r * np.sin(t)], 1)
    ch = Chart(fn, (-1, 1, -1, 1), 1); ch.sign = 1 if (ch.N([[0, 0]])[0][1] > 0) else -1
    i0 = len(M.parts); g = unary_union(blocks)
    pr = [(0, 0), (roll, -roll * .75), (roll * 1.3, -depth * 1.15)]
    for b in polys(g): sheet(M, ch, b, 'rubber', np.arange(-P_, 2 * P_, P_ / 2), np.linspace(-s, s, 5), edges=[(b.boundary, pr)], r=roll, R=1e-5, tol=3.5e-4, clear=.004)
    base = len(M.parts); src = M.parts[i0:base]
    for k in range(1, pitches):
        m = rot((1, 0, 0), 360 / pitches * k)
        for p in src: M.parts.append(dict(p, V=p['V'] @ m.T, N=p['N'] @ m.T))

# ---------------------------------------------------------------- fittings
def lamp(M, ch, q, r, lensmat, bez=.0065, tilt=.5, seg=30, bmat='chrome', d=0, back=-.014, lens_seg=None):
    c, n = ch.PD([q], d)[0], ch.N([q])[0]; ax = unit(n * tilt + A([0, 0, np.sign(n[2])]) * (1 - tilt))
    lathe(M, [(r * .95, -.004), (r * .99, bez * .5), (r * 1.10, bez), (r * 1.22, bez * .9), (r * 1.32, bez * .4), (r * 1.35, -.003), (r * 1.35, back)], seg, bmat, c, ax, ang=62)
    lathe(M, [(0, bez * 1.05), (r * .4, bez * .95), (r * .75, bez * .55), (r * .98, -.001)], lens_seg or seg, lensmat, c, ax, uvr=r); return c + ax * bez

def plate(M, ch, q, d, txt):
    c, n = ch.PD([q], d)[0], ch.N([q])[0]; u, v, w = frame(n); Rm = np.stack([u, v, w], 1); rbox(M, c, (.058, .0145, .0016), .0007, 'plate', 1, Rm)
    cu = bpy.data.curves.new('t', 'FONT'); cu.body = txt; cu.size = .0135; cu.align_x = cu.align_y = 'CENTER'; cu.resolution_u = 1; cu.offset = .00018; o = bpy.data.objects.new('t', cu); bpy.context.collection.objects.link(o); bpy.context.view_layer.update()
    me = o.to_mesh(); me.calc_loop_triangles(); V = A([tuple(x.co) for x in me.vertices]); f = [tuple(t.vertices) for t in me.loop_triangles]; V[:, 2] = .00095
    M.emit(c + V @ Rm.T, np.repeat(w[None], len(V), 0), f, 'black'); bpy.data.objects.remove(o)

def handle(M, ch, a, b, l=.024, d=.0065, w=.0042):
    p = np.vstack([ch.PD([(a, b)], -.001), ch.PD([(a, b)], d), ch.PD([(a + l, b)], d), ch.PD([(a + l, b)], -.001)])
    tube(M, fillet_path(p, .005, 4), rrect(w, .0032, .0012, 2), 'chrome')

def seat(M, x, y, z, w, h=.095, lean=-10):
    rbox(M, (x, y, z), (w, .028, .062), .011, 'seat', 1); rbox(M, (x, y + h / 2 + .006, z - .034), (w, h, .02), .009, 'seat', 1, rot((1, 0, 0), lean)); rbox(M, (x, y - .025, z), (w * .8, .03, .045), .004, 'under')

def steering(M, sc, r=.0255):
    ax = unit(A([0, .75, -.66])); u, v, w = frame(ax); t = np.linspace(0, 2 * math.pi, 22, endpoint=False); sc = A(sc)
    tube(M, sc + r * (np.cos(t)[:, None] * u + np.sin(t)[:, None] * v), circ(.0018, 5), 'black', closed=True); lathe(M, [(0, .003), (.004, .0026), (.006, 0), (.0062, -.004)], 12, 'black', sc, ax)
    for a in (90, 210, 330): e = sc + r * (math.cos(math.radians(a)) * u + math.sin(math.radians(a)) * v); tube(M, [sc, e], rrect(.003, .0015, .0005, 2), 'chrome', caps=False)
    tube(M, [sc, sc - ax * .06], circ(.003, 6), 'black', caps=False)

# ---------------------------------------------------------------- materials / textures
def srgb(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c)

MATS = {  # name: (base colour linear, metallic, roughness, alpha)
    'paint': ((1, 1, 1), 0, .3, 1), 'decal': (srgb('#efe3c4'), 0, .32, 1),
    'chrome': ((.86, .86, .85), 1, .09, 1), 'steel': ((.62, .62, .6), 1, .34, 1), 'wheel': (srgb('#e4dcc6'), 0, .35, 1),
    'rubber': (srgb('#232323'), 0, .78, 1), 'glass': (srgb('#1a2422'), 0, .04, .42), 'headlight': ((1, 1, 1), 0, .08, 1),
    'taillight': (srgb('#c0120c'), 0, .12, 1), 'amber': (srgb('#e0760e'), 0, .12, 1), 'interior': (srgb('#2b2622'), 0, .8, 1),
    'seat': (srgb('#7a4a2c'), 0, .62, 1), 'under': (srgb('#1d1d1e'), .3, .6, 1), 'black': (srgb('#0c0c0d'), 0, .5, 1), 'cargo': ((1, 1, 1), 0, .75, 1),
    'plate': (srgb('#e9e6da'), 0, .4, 1), 'wood': (srgb('#a9794a'), 0, .6, 1)}

def img_from(arr, name, data=False):
    h, w = arr.shape[:2]; im = bpy.data.images.new(name, w, h, alpha=False, is_data=data)
    if data: im.colorspace_settings.name = 'Non-Color'          # before the pixels: changing it reloads the buffer
    if arr.ndim == 2: arr = np.repeat(arr[..., None], 3, 2)
    px = np.ones((h, w, 4), np.float32); px[..., :3] = np.clip(arr, 0, 1); im.pixels.foreach_set(px.ravel())
    p = f'{SCR}/{name}.png'; im.filepath_raw = p; im.file_format = 'PNG'; im.save(); im.pack(); return im

def occl_group():
    g = bpy.data.node_groups.get('glTF Material Output')
    if not g:
        g = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree'); g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    return g

def material(name, maps=None, over=None):
    col, met, ro, al = (over or MATS)[name]; m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Metallic'].default_value = met; b.inputs['Roughness'].default_value = ro; b.inputs['Alpha'].default_value = al
    m.use_backface_culling = name not in ('interior', 'cargo'); L = nt.links.new
    if al < 1: m.surface_render_method = 'BLENDED'
    if maps:
        if 'bc' in maps:
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = maps['bc']
            if min(col) < 1:
                x = nt.nodes.new('ShaderNodeMix'); x.data_type = 'RGBA'; x.blend_type = 'MULTIPLY'; x.inputs[0].default_value = 1; L(t.outputs[0], x.inputs[6]); x.inputs[7].default_value = (*col, 1); L(x.outputs[2], b.inputs['Base Color'])
            else: L(t.outputs[0], b.inputs['Base Color'])
        if 'orm' in maps:
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = maps['orm']; s = nt.nodes.new('ShaderNodeSeparateColor'); L(t.outputs[0], s.inputs[0]); L(s.outputs[1], b.inputs['Roughness']); L(s.outputs[2], b.inputs['Metallic'])
            o = nt.nodes.new('ShaderNodeGroup'); o.node_tree = occl_group(); L(s.outputs[0], o.inputs[0])
        if 'nor' in maps:
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = maps['nor']; n = nt.nodes.new('ShaderNodeNormalMap'); L(t.outputs[0], n.inputs['Color']); L(n.outputs[0], b.inputs['Normal'])
    return m

def lens_tex(kind, n=256):
    """Pressed-glass lamp face: reflector bowl, bulb, flutes. Returns sRGB-ish array (row 0 = bottom)."""
    y, x = np.mgrid[0:n, 0:n]; x = (x + .5) / n * 2 - 1; y = (y + .5) / n * 2 - 1; r = np.hypot(x, y)
    fl = .5 + .5 * np.cos(x * math.pi * 11); fl = fl ** .6
    bowl = .42 + .5 * sstep(.95, .25, r) * (.75 + .25 * np.cos(3.2 * r * math.pi)) + .22 * np.clip(y, 0, 1) * (r > .3)
    v = bowl * (.78 + .22 * fl) + .55 * np.exp(-(r / .17) ** 2); v *= 1 - .55 * sstep(.86, 1.0, r)
    hb = np.exp(-((y - .0) / .02) ** 2) * .0; v = np.clip(v - hb, 0, 1)
    c = np.stack([v, v * .975, v * .91], -1)
    return c

def fbm(h, w, scale, rng, oct=4):
    o = np.zeros((h, w)); amp = 1; tot = 0
    for _ in range(oct):
        s = max(scale, 1.0); g = rng.random((int(h / s) + 4, int(w / s) + 4)); z = ndi.zoom(g, (h / (g.shape[0] - 3), w / (g.shape[1] - 3)), order=3 if s > 2 else 1)[:h, :w]
        o += z * amp; tot += amp; amp *= .55; scale /= 2.1
    o /= tot; return (o - o.mean()) / (o.std() + 1e-9)

def paint_maps(charts, W, H, k, ao, seed=3, lowdust=.07):
    """charts: [(chart, panel geometry)] ; ao: HxW 0..1 (row 0 = v 0). Returns bc, orm, nor arrays."""
    rng = np.random.default_rng(seed); dist = np.full((H, W), .05); high = np.zeros((H, W)); SS = 2
    for ch, g in charts:
        im = Image.new('L', (W * SS, H * SS), 0); d = ImageDraw.Draw(im)
        for p in polys(g):
            for ring, f in [(p.exterior, 1)] + [(i, 0) for i in p.interiors]:
                uv = ch.uv(A(ring.coords)) * [W * SS, H * SS]; d.polygon([tuple(x) for x in uv], fill=f)
        a0, a1, b0, b1 = ch.rect; c = ch.uv([(a0, b0), (a1, b1)]) * [W, H]; x0, y0 = np.floor(c.min(0)).astype(int) - 3; x1, y1 = np.ceil(c.max(0)).astype(int) + 3
        m = np.asarray(im)[max(y0, 0) * SS:y1 * SS, max(x0, 0) * SS:x1 * SS]
        dd = ndi.distance_transform_edt(np.pad(m, 1, mode='edge'))[1:-1, 1:-1][::SS, ::SS] / (k * SS); dist[max(y0, 0):y1, max(x0, 0):x1] = dd
        yy, xx = np.mgrid[max(y0, 0):min(y1, H), max(x0, 0):min(x1, W)]; u0, v0, ku, kv, ro, fl = ch.uvx
        low = (yy + .5) / H - v0; low = low / kv + b0
        if ch.name in 'LRFB' : high[max(y0, 0):y1, max(x0, 0):x1] = sstep(lowdust + .045, lowdust - .02, low)[:dd.shape[0], :dd.shape[1]]
    n1, n2, n3 = fbm(H, W, 90, rng), fbm(H, W, 22, rng), fbm(H, W, 7, rng, 3); fine = ndi.gaussian_filter(rng.standard_normal((H, W)), .8)
    # scratches
    im = Image.new('L', (W * 2, H * 2), 0); d = ImageDraw.Draw(im)
    for _ in range(620):
        x, y = rng.random() * W * 2, rng.random() * H * 2; t = rng.normal(0, .5) + (math.pi / 2 if rng.random() < .15 else 0); l = rng.exponential(60) + 14; b = rng.normal(0, .12)
        pts = [(x + math.cos(t + b * j) * l * j / 5, y + math.sin(t + b * j) * l * j / 5) for j in range(6)]; d.line(pts, fill=int(rng.integers(40, 200)), width=1)
    scr = np.asarray(im.resize((W, H), Image.BOX)).astype(float) / 255
    # edge wear: broken line along shut lines, stronger where noise says hands touched it
    e = np.exp(-(dist / .0011) ** 1.6); wear = np.clip((e * 1.15 + n3 * .16 + n2 * .18 + n1 * .16 - 1.08) * 5, 0, 1)
    chips = np.clip((n3 * .5 + n2 * .55 + n1 * .35 + 1.6 * np.exp(-dist / .004) - 3.0) * 5, 0, 1); bare = np.maximum(wear, chips * (dist < .02))
    bare = ndi.gaussian_filter(bare, .5); prim = np.clip(ndi.gaussian_filter(bare, 1.4) * 1.6 - bare, 0, 1)
    dust = np.clip(np.exp(-dist / .0045) * (.55 + .3 * n2) * .8 + high * (.45 + .28 * n1 + .15 * n3) + np.clip(1 - ao, 0, 1) * .35, 0, 1)
    aos = ndi.gaussian_filter(ao, .8)
    bc = np.ones((H, W, 3)) * (.955 + .012 * n1 + .006 * n2)[..., None]
    bc = bc * (1 - dust[..., None] * .36) + dust[..., None] * .36 * A([.50, .44, .36])
    bc *= (1 - prim * .35)[..., None]; bc = bc * (1 - bare[..., None]) + bare[..., None] * A([.80, .79, .77])
    bc *= (1 - scr * .10)[..., None]; bc *= (.42 + .58 * np.clip(aos, 0, 1) ** .9)[..., None]
    ro = .27 + .05 * n1 * .6 + .02 * n2 + dust * .42 + scr * .28 + fine * .012; ro = ro * (1 - bare) + bare * (.36 + .05 * n3)
    orm = np.stack([np.clip(aos, 0, 1), np.clip(ro, .12, .95), bare * .92], -1)
    hgt = -bare * .8 - scr * .35 + fine * .05 + ndi.gaussian_filter(rng.standard_normal((H, W)), 3.2) * .55 + dust * n3 * .05
    gy, gx = np.gradient(hgt); s = 1.0; nn = unit(np.stack([-gx * s, -gy * s, np.ones((H, W)) * 2.2], -1))
    return np.clip(bc, 0, 1), orm, nn * .5 + .5

# ---------------------------------------------------------------- blender objects
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.world = bpy.data.worlds.new('w'); return s

def obj(parts, name, mats):
    V = np.concatenate([p['V'] for p in parts]); N = np.concatenate([p['N'] for p in parts]); UV = np.concatenate([p['UV'] for p in parts])
    o = np.cumsum([0] + [len(p['V']) for p in parts]); F = np.concatenate([p['F'] + k for p, k in zip(parts, o)])
    mi_names = list(dict.fromkeys(p['mat'] for p in parts)); mi = np.concatenate([np.full(len(p['F']), mi_names.index(p['mat'])) for p in parts])
    B = lambda v: np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1)
    me = bpy.data.meshes.new(name); me.vertices.add(len(V)); me.vertices.foreach_set('co', B(V).astype(np.float32).ravel())
    me.loops.add(len(F) * 3); me.loops.foreach_set('vertex_index', F.ravel().astype(np.int32)); me.polygons.add(len(F))
    me.polygons.foreach_set('loop_start', np.arange(0, len(F) * 3, 3, dtype=np.int32)); me.polygons.foreach_set('material_index', mi.astype(np.int32))
    for m in mi_names: me.materials.append(mats[m])
    uvl = me.uv_layers.new(name='UVMap'); uvl.data.foreach_set('uv', UV[F.ravel()].astype(np.float32).ravel())
    me.update(calc_edges=True); me.polygons.foreach_set('use_smooth', np.ones(len(F), bool)); me.normals_split_custom_set_from_vertices(B(unit(N)).astype(np.float32))
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); return ob

def sel(ob):
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob

def bake_image(ob, W, H, samples=24, dist=.12):
    s = bpy.context.scene; s.cycles.samples = samples; s.world.light_settings.distance = dist; im = bpy.data.images.new('aobake', W, H, is_data=True)
    im.generated_color = (1, 1, 1, 1); nodes = []
    for m in ob.data.materials: t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = im; m.node_tree.nodes.active = t; nodes.append((m, t))
    sel(ob); bpy.ops.object.bake(type='AO', margin=8, use_clear=True); a = np.empty(W * H * 4, np.float32); im.pixels.foreach_get(a)
    for m, t in nodes: m.node_tree.nodes.remove(t)
    return ndi.gaussian_filter(a.reshape(H, W, 4)[..., 0].astype(float), .7)

def bake_verts(ob, samples=48, dist=.09, lo=.18, power=1.0):
    s = bpy.context.scene; s.cycles.samples = samples; s.world.light_settings.distance = dist; me = ob.data
    at = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); me.color_attributes.active_color = at; me.attributes.render_color_index = 0
    sel(ob); bpy.ops.object.bake(type='AO', target='VERTEX_COLORS'); n = len(me.loops); c = np.empty(n * 4, np.float32); at.data.foreach_get('color', c); c = c.reshape(-1, 4)[:, 0]
    vi = np.empty(n, np.int32); me.loops.foreach_get('vertex_index', vi); acc = np.bincount(vi, c, len(me.vertices)) / np.maximum(np.bincount(vi, minlength=len(me.vertices)), 1)
    set_col(ob, lo + (1 - lo) * np.clip(acc, 0, 1) ** power)

def set_col(ob, v):
    me = ob.data
    while me.color_attributes: me.color_attributes.remove(me.color_attributes[0])
    at = me.color_attributes.new('Col', 'BYTE_COLOR', 'POINT'); v = np.round(np.broadcast_to(v, len(me.vertices)) * 63) / 63
    c = np.ones((len(v), 4), np.float32); c[:, :3] = v[:, None]; at.data.foreach_set('color', c.ravel()); me.color_attributes.active_color = at; me.color_attributes.render_color_index = 0

def finish(M, car, charts, W, H, k, hubs, empties, cargo=None, seed=3, matover=None, lowdust=.07):
    """Bake AO, paint maps, assemble nodes, export GLB."""
    over = dict(MATS, **(matover or {})); names = {p['mat'] for p in M.parts}; mats = {n: material(n, over=over) for n in names}
    pm = [p for p in M.parts if p['tag'] == 'body' and p['mat'] in ('paint', 'decal')]; rest = [p for p in M.parts if p['tag'] == 'body' and p['mat'] not in ('paint', 'decal', 'glass')]
    gl = [p for p in M.parts if p['mat'] == 'glass']; wl = [p for p in M.parts if p['tag'] == 'wheel']
    op, orr, og, wL = obj(pm, 'bp', mats), obj(rest, 'br', mats), obj(gl, 'bg', mats), obj(wl, 'wheel_L', mats)
    fl = lambda v: v * A([-1, 1, -1]); wr = [dict(p, V=fl(p['V']), N=fl(p['N'])) for p in wl]; wR = obj(wr, 'wheel_R', mats)
    og.hide_render = True; bl = lambda p: (p[0], -p[2], p[1]); W_ = {}
    for n, p in hubs.items():
        o = (wL if n.endswith('L') else wR).copy(); o.name = n; o.location = bl(p); bpy.context.collection.objects.link(o); W_[n] = o
    wL.hide_render = wR.hide_render = True
    bpy.ops.mesh.primitive_plane_add(size=4); gp = bpy.context.object; gp.location.z = -.0005
    ao = bake_image(op, W, H); np.save(f'{SCR}/{car}_ao.npy', ao)
    bake_verts(orr); set_col(op, 1); set_col(og, 1)
    for o in W_.values(): o.hide_render = True
    wL.hide_render = False; gp.hide_render = True; bake_verts(wL, lo=.12, power=1.2)
    c = np.empty(len(wL.data.vertices) * 4, np.float32); wL.data.color_attributes[0].data.foreach_get('color', c); set_col(wR, c.reshape(-1, 4)[:, 0]); bpy.data.objects.remove(gp)
    bc, orm, nor = paint_maps(charts, W, H, k, ao, seed, lowdust)
    mp = dict(bc=img_from(bc, f'{car}_bc'), orm=img_from(orm, f'{car}_orm', True), nor=img_from(nor, f'{car}_nor', True))
    new = {n: material(n, mp, over) for n in ('paint', 'decal') if n in names}
    new['headlight'] = material('headlight', dict(bc=img_from(lens_tex('head'), 'lens')), over)
    if cargo: new['cargo'] = material('cargo', cargo, over)
    for n, m in new.items():
        if n in mats: mats[n].name = n + '_old'; m.name = n; mats[n].user_remap(m); bpy.data.materials.remove(mats[n])
    og.hide_render = False; bpy.ops.object.select_all(action='DESELECT')
    for o in (op, orr, og): o.select_set(True)
    bpy.context.view_layer.objects.active = op; bpy.ops.object.join(); op.name = op.data.name = 'body'
    root = bpy.data.objects.new(car, None); bpy.context.collection.objects.link(root); op.parent = root
    for o in W_.values(): o.hide_render = False; o.parent = root
    for n, p in empties.items(): e = bpy.data.objects.new(n, None); e.location = bl(p); bpy.context.collection.objects.link(e); e.parent = root
    bpy.data.objects.remove(wL); bpy.data.objects.remove(wR)
    out = f'{REPO}/public/assets/cars/{car}.glb'
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_image_format='WEBP', export_image_quality=82, export_vertex_color='ACTIVE', export_all_vertex_colors=False,
                              export_animations=False, export_skins=False, export_morph=False, export_extras=False, export_cameras=False, export_lights=False)
    bt, wt = M.tris('body'), M.tris('wheel'); print(f'DONE {car}: body {bt} wheel {wt} total {bt + 4 * wt} tris, {os.path.getsize(out) / 1e6:.2f} MB; mats {sorted(names)}')

# ---------------------------------------------------------------- preview:  blender -b --python common_b.py -- loaf '#6f8a72' [views] [px] [spp]
VIEWS = {'front34': ((.62, .30, .86), (0, .135, .01), 58), 'rear34': ((-.66, .34, -.84), (0, .135, -.01), 58), 'side': ((1.15, .17, .0), (0, .125, 0), 62),
         'front': ((.0, .16, 1.15), (0, .13, 0), 80), 'closef': ((.30, .20, .58), (.05, .13, .22), 62), 'chase': ((.10, .42, -1.0), (0, .10, 0), 55), 'closer': ((-.42, .22, -.52), (-.06, .13, -.16), 58), 'top': ((.35, .75, .35), (0, .15, 0), 62), 'wheel': ((.42, .10, .36), (.12, .075, .17), 70)}
def preview(car, hexc, views, px=900, spp=48, prefix=None):
    s = reset(); bpy.ops.import_scene.gltf(filepath=f'{REPO}/public/assets/cars/{car}.glb'); L = lambda nt, a, b: nt.links.new(a, b)
    ms = [o for o in s.objects if o.type == 'MESH']; print('NODES', sorted(o.name for o in s.objects), 'TRIS', sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in ms))
    for m in {m for o in ms for m in o.data.materials}:
        nt = m.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'); i = b.inputs['Base Color']; m.use_backface_culling = False
        def mul(col=None):
            x = nt.nodes.new('ShaderNodeMix'); x.data_type = 'RGBA'; x.blend_type = 'MULTIPLY'; x.inputs[0].default_value = 1
            if i.links: L(nt, i.links[0].from_socket, x.inputs[6])
            else: x.inputs[6].default_value = i.default_value
            if col: x.inputs[7].default_value = (*col, 1)
            else: c = nt.nodes.new('ShaderNodeVertexColor'); L(nt, c.outputs[0], x.inputs[7])
            L(nt, x.outputs[2], i)
        if m.name.startswith('paint'): mul(srgb(hexc))
        if m.name[:5] in ('paint', 'decal'): b.inputs['Coat Weight'].default_value = 1; b.inputs['Coat Roughness'].default_value = .04
        mul()
    bpy.ops.mesh.primitive_plane_add(size=6); g = bpy.context.object; m = bpy.data.materials.new('wood'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; g.data.materials.append(m)
    mp = nt.nodes.new('ShaderNodeMapping'); tc = nt.nodes.new('ShaderNodeTexCoord'); L(nt, tc.outputs['UV'], mp.inputs[0]); mp.inputs['Scale'].default_value = (3, 3, 1); mp.inputs['Rotation'].default_value = (0, 0, .5)
    for f, k in (('diff', 'Base Color'), ('rough', 'Roughness')):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(f'{REPO}/public/assets/surfaces/smoked_walnut_veneer/{f}.webp'); L(nt, mp.outputs[0], t.inputs[0]); L(nt, t.outputs[0], b.inputs[k])
        if f == 'rough': t.image.colorspace_settings.name = 'Non-Color'
    def area(p, tgt, w, sz, col):
        l = bpy.data.lights.new('a', 'AREA'); l.energy = w; l.size = sz[0]; l.shape = 'RECTANGLE'; l.size_y = sz[1]; l.color = col; o = bpy.data.objects.new('a', l); s.collection.objects.link(o); o.location = p; o.rotation_euler = (Vector(tgt) - Vector(p)).to_track_quat('-Z', 'Y').to_euler()
    area((1.3, -1.0, 1.5), (0, 0, .1), 34, (.7, .5), (1, .78, .52)); area((-1.6, .7, .9), (0, 0, .1), 5, (.4, 1.4), (.62, .76, 1)); area((-.2, 1.6, 1.3), (0, 0, .1), 6, (1.3, .3), (1, .86, .7))
    w = s.world; w.use_nodes = True; e = w.node_tree.nodes.new('ShaderNodeTexEnvironment'); e.image = bpy.data.images.load('/home/murmur/ph/hdri/reading_room.hdr'); w.node_tree.links.new(e.outputs[0], w.node_tree.nodes['Background'].inputs[0]); w.node_tree.nodes['Background'].inputs[1].default_value = .4
    s.view_settings.view_transform = 'AgX'; s.view_settings.look = 'AgX - Medium High Contrast'; s.cycles.samples = spp; s.cycles.use_denoising = True; s.render.resolution_x = px; s.render.resolution_y = int(px * .64)
    s.render.image_settings.file_format = 'JPEG'; s.render.image_settings.quality = 90; s.cycles.max_bounces = 8; s.cycles.transparent_max_bounces = 12
    cd = bpy.data.cameras.new('c'); c = bpy.data.objects.new('c', cd); s.collection.objects.link(c); s.camera = c; cd.sensor_width = 36
    for v in views:
        p, t, fl = VIEWS[v]; p, t = [Vector((q[0], -q[2], q[1])) for q in (p, t)]; c.location = p; c.rotation_euler = (t - p).to_track_quat('-Z', 'Y').to_euler(); cd.lens = fl * .86; cd.clip_start = .01
        cd.dof.use_dof = True; cd.dof.focus_distance = (t - p).length * .9; cd.dof.aperture_fstop = 11
        s.render.filepath = f'{prefix or REPO + "/art/previews"}/{car}_{v}.jpg'; bpy.ops.render.render(write_still=True)

if __name__ == '__main__' and '--' in sys.argv:
    a = sys.argv[sys.argv.index('--') + 1:]; preview(a[0], a[1], a[2].split(','), int(a[3]), int(a[4]), a[5] if len(a) > 5 else None)
