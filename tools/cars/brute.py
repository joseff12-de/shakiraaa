"""Brute: die-cast hot-rod pickup, fully procedural.  tools/heavy.sh blender blender -b --python tools/cars/brute.py
Cast parts are signed-distance surfaces meshed with OpenVDB (real fillets, grooves, shell thickness), decimated and re-projected;
turned / bent parts are lathes and sweeps.  Working units: 1 = 1 cm of toy (x lateral, f forward = -Y, z up), scaled by S at the end."""
import bpy, bmesh, sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common_c import *
import openvdb

SCR = '/home/murmur/scratch/cars-c'
FAST = bool(os.environ.get('FAST'))
RF, RR, WF, WR = .58, .78, .32, .70                 # tyre radii / widths
HF, HR, XF, XR = 2.36, -2.0, 1.20, 1.24             # hub positions
reset()
SC = bpy.context.scene
MATS = {}


def mat(name, col=(.8, .8, .8), metal=0., rough=.5, alpha=1., double=False):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough; b.inputs['Alpha'].default_value = alpha
    m.use_backface_culling = not double
    MATS[name] = m; return m


mat('paint'); mat('chrome', (.9, .9, .9), 1, .07); mat('alloy', (1, 1, 1), 1, .36); mat('trim', (1, 1, 1), 0, .52); mat('enamel', (1, 1, 1), 0, .2)
mat('rubber'); mat('wood'); mat('glass', (.03, .035, .035), 0, .03, .34); mat('headlight', (1, 1, 1), 0, .07); mat('taillight', (.62, .012, .008), 0, .1); mat('decal')
W1 = (1, 1, 1); ALU = (.78, .77, .74); IRON = (.075, .08, .085); BRASS = (.72, .45, .16)
BLK = (.016, .016, .017); LEATHER = (.21, .062, .024); RED = (.24, .012, .010); CREAM = (.74, .66, .47)

PARTS = {}                                          # group -> [objects]


def add(me, group, material, tint=W1, normals=None, sharp=38, uv=None):
    """register a mesh (x,y,z with y=-f already) under a node group"""
    o = bpy.data.objects.new(group + '_' + material, me); SC.collection.objects.link(o)
    me.materials.clear(); me.materials.append(MATS[material])
    me.shade_smooth()
    if normals is None:
        me.set_sharp_from_angle(angle=math.radians(sharp)); n = np.empty(len(me.loops) * 3, np.float32); me.corner_normals.foreach_get('vector', n)
        me.normals_split_custom_set(n.reshape(-1, 3).tolist())
    else: me.normals_split_custom_set_from_vertices(normals.tolist())
    c = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); c.data.foreach_set('color', np.tile(np.array([*tint, 1], np.float32), len(me.loops)))
    if not me.uv_layers: me.uv_layers.new(name='UVMap')
    PARTS.setdefault(group, []).append(o); return o


def F(p): return np.array([p[0], -p[1], p[2]], float)   # (x,f,z) -> blender


def mesh(V, Q, uvs=None):
    me = bpy.data.meshes.new('m'); me.from_pydata([tuple(map(float, v)) for v in V], [], [tuple(map(int, q)) for q in Q]); me.update()
    if uvs is not None:
        l = me.uv_layers.new(name='UVMap'); l.data.foreach_set('uv', np.asarray(uvs, np.float32).ravel())
    return me


# ---------------------------------------------------------------- turned & bent parts
def basis(d):
    d = np.asarray(d, float); d = d / np.linalg.norm(d); u = np.cross(d, (0, 0, 1.) if abs(d[2]) < .9 else (1., 0, 0)); u /= np.linalg.norm(u)
    return d, u, np.cross(d, u)


def lathe(prof, origin, axis, segs, group, material, tint=W1, sharp=38, phase=0.):
    """prof: (along, radius) from back to front along axis (x,f,z)"""
    d, u, w = basis(F(axis)); o = F(origin); V, Q = [], []; rows = []
    for a, r in prof:
        if r < 1e-6: V.append(o + d * a); rows.append([len(V) - 1] * segs); continue
        rows.append(list(range(len(V), len(V) + segs)))
        for i in range(segs):
            t = 2 * math.pi * (i + phase) / segs; V.append(o + d * a + (u * math.cos(t) + w * math.sin(t)) * r)
    for A, B in zip(rows, rows[1:]):
        for i in range(segs):
            k = (i + 1) % segs; q = [A[i], A[k], B[k], B[i]]; q = [x for n, x in enumerate(q) if x not in q[:n]]
            if len(q) > 2: Q.append(q)
    return add(mesh(V, Q), group, material, tint, sharp=sharp)


def spline(P, n):
    """Catmull-Rom through P, n samples"""
    P = np.asarray(P, float); P = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]]); out = []
    for t in np.linspace(0, len(P) - 3 - 1e-9, n):
        i = int(t); s = t - i; a, b, c, d = P[i:i + 4]
        out.append(.5 * (2 * b + (c - a) * s + (2 * a - 5 * b + 4 * c - d) * s * s + (3 * b - a - 3 * c + d) * s ** 3))
    return np.array(out)


def tube(path, r, sides, group, material, tint=W1, closed=False, caps=True, section=None, up=None, sharp=50):
    """sweep a round (or custom 2-D) section along path [(x,f,z)...]"""
    P = np.array([F(p) for p in path]); n = len(P); r = np.broadcast_to(np.asarray(r, float), n)
    T = np.array([P[(i + 1) % n if closed else min(i + 1, n - 1)] - P[(i - 1) % n if closed else max(i - 1, 0)] for i in range(n)]); T /= np.linalg.norm(T, axis=1)[:, None]
    u = basis(T[0])[1] if up is None else F(up)
    sec = section if section is not None else [(math.cos(2 * math.pi * i / sides), math.sin(2 * math.pi * i / sides)) for i in range(sides)]
    k = len(sec); V, Q = [], []
    for i in range(n):
        u = u - T[i] * u.dot(T[i]); u /= np.linalg.norm(u); w = np.cross(T[i], u)
        if up is not None: u = F(up) - T[i] * F(up).dot(T[i]); u /= np.linalg.norm(u); w = np.cross(T[i], u)
        V += [P[i] + (u * a + w * b) * r[i] for a, b in sec]
    for i in range(n if closed else n - 1):
        j = (i + 1) % n
        for a in range(k): b = (a + 1) % k; Q.append((i * k + a, i * k + b, j * k + b, j * k + a))
    if caps and not closed: Q += [tuple(range(k))[::-1], tuple(range((n - 1) * k, n * k))]
    return add(mesh(V, Q), group, material, tint, sharp=sharp)


def box(c, half, r, group, material, tint=W1, rot=None, grain=None, seed=0, segs=1):
    """bevelled box with face-weighted normals; grain = axis index for wood UVs"""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=2)
    for v in bm.verts: v.co = Vector((v.co.x * half[0], v.co.y * half[1], v.co.z * half[2]))
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=r, segments=segs, profile=.5, affect='EDGES')
    if grain is not None:
        uv = bm.loops.layers.uv.new('UVMap'); g = grain; rs = np.random.RandomState(seed); ou, ov = rs.rand(2)
        for fc in bm.faces:
            n = max(range(3), key=lambda i: abs(fc.normal[i])); ac = [i for i in range(3) if i != g and i != n]; a = ac[0] if ac else (g + 1) % 3
            for l in fc.loops: l[uv].uv = ((l.vert.co[a] * .55 + ou + n * .3), (l.vert.co[g] * .42 + ov))
    me = bpy.data.meshes.new('b'); bm.to_mesh(me); bm.free()
    M = Matrix.Translation(F(c)) @ (rot.to_4x4() if rot else Matrix.Identity(4))
    me.transform(M)
    A = np.zeros((len(me.vertices), 3))
    for p in me.polygons:
        for i in p.vertices: A[i] += np.array(p.normal) * p.area ** 1.5
    return add(me, group, material, tint, normals=A / np.linalg.norm(A, axis=1)[:, None])


# ---------------------------------------------------------------- signed-distance parts
def smax(a, b, k): h = np.maximum(k - np.abs(a - b), 0) / k; return np.maximum(a, b) + h * h * k * .25
def smin(a, b, k): return -smax(-a, -b, k)
def rbox(x, y, z, hx, hy, hz, r):
    a, b, c = np.abs(x) - hx + r, np.abs(y) - hy + r, np.abs(z) - hz + r
    return np.sqrt(np.maximum(a, 0) ** 2 + np.maximum(b, 0) ** 2 + np.maximum(c, 0) ** 2) + np.minimum(np.maximum(a, np.maximum(b, c)), 0) - r
def rrect(x, y, hx, hy, r):
    a, b = np.abs(x) - hx + r, np.abs(y) - hy + r
    return np.hypot(np.maximum(a, 0), np.maximum(b, 0)) + np.minimum(np.maximum(a, b), 0) - r
def bump(t, w): return np.exp(-(t / w) ** 2)
def groove(t, w): return np.exp(-(t / w) ** 4)
def clamp01(t): return np.clip(t, 0, 1)
def seg(x, y, z, a, b, r):
    a, b = np.array(a, float), np.array(b, float); d = b - a
    t = clamp01(((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / d.dot(d))
    return np.sqrt((x - a[0] - t * d[0]) ** 2 + (y - a[1] - t * d[1]) ** 2 + (z - a[2] - t * d[2]) ** 2) - r


def grad(fn, V, e):
    x, f, z = V.T
    return np.stack([fn(x + e, f, z) - fn(x - e, f, z), fn(x, f + e, z) - fn(x, f - e, z), fn(x, f, z + e) - fn(x, f, z - e)], 1) / (2 * e)


def voxel(fn, lo, hi, h):
    """-> verts (x,f,z), quads, oriented outward"""
    ax = [np.arange(lo[i], hi[i] + h, h, dtype=np.float32) for i in range(3)]
    D = np.clip(np.broadcast_to(fn(*np.meshgrid(*ax, indexing='ij', sparse=True)), [len(a) for a in ax]).astype(np.float32), -3 * h, 3 * h)
    g = openvdb.FloatGrid(3 * h); g.copyFromArray(np.ascontiguousarray(D)); V, Q = g.convertToQuads(0.)
    V = V.astype(np.float64) * h + np.array(lo)
    for _ in range(2):
        G = grad(fn, V, h * .5); L = (G ** 2).sum(1); V -= np.clip(fn(*V.T) / np.maximum(L, .2), -h, h)[:, None] * G
    G = grad(fn, V, h * .5)
    n = np.cross(V[Q[:, 1]] - V[Q[:, 0]], V[Q[:, 2]] - V[Q[:, 0]])
    if (n * G[Q[:, 0]]).sum() < 0: Q = Q[:, ::-1]
    return V, Q


def decim(V, Q, target):
    """V in (x,f,z), Q outward in that frame -> blender mesh (y flipped, winding kept outward)"""
    me = mesh(np.c_[V[:, 0], -V[:, 1], V[:, 2]], Q[:, ::-1])
    if target:
        o = bpy.data.objects.new('d', me); SC.collection.objects.link(o); m = o.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, target / (2 * len(Q)))
        dg = bpy.context.evaluated_depsgraph_get(); dg.update(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); bpy.data.objects.remove(o)
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    return me


def mverts(me): V = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', V); return V.reshape(-1, 3).astype(float)


def refit(me, fn, h):
    """snap decimated verts back on the surface, return analytic normals"""
    V = mverts(me) * (1, -1, 1)
    for _ in range(2):
        G = grad(fn, V, h * .5); V -= np.clip(fn(*V.T) / np.maximum((G ** 2).sum(1), .2), -h, h)[:, None] * G
    G = grad(fn, V, h); G /= np.linalg.norm(G, axis=1)[:, None] + 1e-9
    V *= (1, -1, 1); me.vertices.foreach_set('co', V.astype(np.float32).ravel()); me.update()
    return G * (1, -1, 1)


def cast(fn, lo, hi, h, target, group, material, tint=W1):
    V, Q = voxel(fn, lo, hi, h); me = decim(V, Q, target); return add(me, group, material, tint, normals=refit(me, fn, h))


def march(fn, P, D, tmax=4.):
    """project points along D (x,f,z) on to fn=0"""
    P = np.array(P, float); D = np.broadcast_to(np.asarray(D, float), P.shape); t = np.zeros(len(P))
    for _ in range(160): t = np.minimum(t + .7 * fn(*(P + D * t[:, None]).T), tmax)
    return P + D * t[:, None]


# ================================================================ PAINTED BODY
def cab0(x, f, z):
    ax = np.abs(x); s = clamp01((f + .2) / .9)
    w = .98 - .30 * s ** 1.5 - .07 * clamp01((1.35 - z) / .85) ** 2
    dl = (ax - w) * .94
    dl = smax(dl, -1.06 - f, .30)
    dl = smax(dl, z - (1.53 - .06 * s - .10 * (x / .9) ** 2 * (.25 + .75 * s)), .16)
    dl = smax(smax(dl, f - .68, .08), .50 - z, .08)
    t = z - 1.5
    du = smax((ax - (.925 - .17 * np.maximum(t, -.1) / .65)) * .97, f - (.40 - .30 * t), .15)
    du = smax(du, -(f + 1.03 - .10 * t), .28)
    du = smax(du, z - (2.15 - .07 * (x / .8) ** 2 - .05 * ((f + .35) / .7) ** 2), .18)
    return smin(dl, np.maximum(du, 1.2 - z), .05)


def win_side(f, z): return smax(smax(f - (.115 - .30 * (z - 1.76)), -(f + .60), .10), smax(z - 1.95, 1.595 - z, .02), .10)
def win_front(x, z): return rrect(x, z - 1.775, .70, .185, .09)
def win_rear(x, z): return rrect(x, z - 1.79, .40, .125, .10)
def door(f, z): return smax(smax(f - (.225 - .30 * np.maximum(z - 1.5, 0)), -(f + .705), .09), smax(z - 2.02, .62 - z, .02), .09)


def cab(x, f, z):
    d0 = cab0(x, f, z); ax = np.abs(x); side = clamp01((ax - .5) / .08); fr = clamp01((f - .02) / .08); rr = clamp01((-.75 - f) / .08)
    ws, wf, wr = win_side(f, z), win_front(x, z), win_rear(x, z)
    out = clamp01((d0 + .03) / .015)
    d = d0 - out * (.017 * (side * bump(ws - .032, .02) + fr * bump(wf - .032, .02) + rr * bump(wr - .032, .02))
                    + .024 * bump(z - 1.41 + .05 * clamp01((f + .1) / .8), .022) + .015 * bump(z - 2.035, .018) * side * clamp01((f + .85) / .1) * clamp01((.32 - f) / .1))
    d = d + .036 * side * groove(door(f, z), .014) * clamp01((d0 + .05) / .02)
    d = d + .03 * groove(rrect(x, f - .555, .17, .05, .03), .013) * clamp01((z - 1.3) / .05) * clamp01((d0 + .05) / .02)
    d = smax(d, -(d0 + .06), .015)
    d = smax(d, -np.maximum(ws, .45 - ax), .016); d = smax(d, -np.maximum(wf, -f), .016); return smax(d, -np.maximum(wr, f + .7), .016)


ZB = 1.38                                            # bed rail height
def bed(x, f, z):
    ax = np.abs(x); g = f + 2.07
    b = rbox(x, g, z - 1.18, .80, .91, .20, .045)
    b = b - .017 * clamp01((ax - .7) / .05) * (bump(z - 1.09, .022) + bump(z - 1.25, .022))
    tail = clamp01((-2.9 - f) / .04)
    b = b - .020 * tail * clamp01(-rrect(x, z - 1.175, .47, .115, .05) / .03) + .034 * tail * groove(rrect(x, z - 1.18, .575, .175, .03), .013)
    b = smax(b, -rbox(x, g, z - 1.6, .74, .85, .54, .03), .02)
    ring = np.hypot(rrect(x, g, .775, .885, .07), z - ZB) - .043
    d = smin(b, ring, .03)
    for q in (-1.27, -1.80, -2.34, -2.87): d = smin(d, rbox(ax - .800, f - q, z - 1.44, .026, .042, .33, .018), .02)
    return smin(d, rbox(ax - .60, f + 2.965, z - 1.55, .042, .026, .22, .018), .02)


def zc(f): s = clamp01((-.95 - f) / .75); return .62 + .27 * s * s * (3 - 2 * s)
def frame(x, f, z):
    ax = np.abs(x); d = smax(np.abs(ax - .5) - .05, np.abs(z - zc(f) - .06 * clamp01((f - 1.8) / .6)) - (.082 - .03 * clamp01((f - 1.6) / .8)), .03)
    d = smax(d, smax(-2.97 - f, f - 2.44, .02), .05)
    d = smin(d, rbox(x, f - 2.05, z - .64, .5, .06, .05, .03), .03); d = smin(d, rbox(x, f + 2.93, z - .885, .5, .035, .065, .03), .03)
    return np.maximum(d, -rbox(x, f + .19, z - .8, 1, .85, .4, .01))


H = .016 if FAST else .011
HI, LOW = [], []                                     # paint high / low


def paint_part(fn, lo, hi, target, inner=None):
    V, Q = voxel(fn, lo, hi, H); me = decim(V, Q, target); n = refit(me, fn, H)
    if inner:                                        # inside skin of the cab -> separate dark material, not worth paint texels
        v = mverts(me) * (1, -1, 1); idx = np.array([list(p.vertices) for p in me.polygons]); dep = cab0(*v[idx].mean(1).T) < -.047
        for sel, group in ((~dep, 'paint'), (dep, 'trim')):
            ii = idx[sel]; u, inv = np.unique(ii, return_inverse=True); m2 = mesh(mverts(me)[u], inv.reshape(-1, 3))
            if group == 'paint': LOW.append(add(m2, 'paintlo', 'paint', normals=n[u]))
            else:
                add(m2, 'body', 'trim', (.028, .026, .025), normals=n[u])
    else: LOW.append(add(me, 'paintlo', 'paint', normals=n))
    hi_ = mesh(V * (1, -1, 1), Q[:, ::-1]); hi_.shade_smooth()
    e = .035; c = sum(fn(*(V + np.array(a) * e).T) for a in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))) / 6 / e
    at = hi_.attributes.new('curv', 'FLOAT', 'POINT'); at.data.foreach_set('value', c.astype(np.float32))
    o = bpy.data.objects.new('hi', hi_); SC.collection.objects.link(o); HI.append(o); print('paint', fn.__name__, len(Q), '->', len(me.polygons))


paint_part(cab, (-1.1, -1.2, .4), (1.1, .82, 2.3), 9200, True)
paint_part(bed, (-.9, -3.1, .9), (.9, -1.05, 1.86), 4300)
paint_part(frame, (-.65, -3.05, .4), (.65, 2.55, 1.05), 1300)

# ---- glass (single skin 0.03 under the paint) and rubber gaskets that follow the body
def pane(a, b, nu, nv, P, D):
    u, v = np.meshgrid(np.linspace(*a, nu), np.linspace(*b, nv), indexing='ij'); p0 = np.array([P(x, y) for x, y in zip(u.ravel(), v.ravel())])
    fn = lambda x, f, z: cab0(x, f, z) + .032
    S = march(fn, p0, D); Q = [(i * nv + j, (i + 1) * nv + j, (i + 1) * nv + j + 1, i * nv + j + 1) for i in range(nu - 1) for j in range(nv - 1)]
    n = grad(fn, S, .01); n /= np.linalg.norm(n, axis=1)[:, None]; B = S * (1, -1, 1); q = Q[0]
    if np.cross(B[q[1]] - B[q[0]], B[q[2]] - B[q[0]]).dot(n[0] * (1, -1, 1)) < 0: Q = [q[::-1] for q in Q]
    add(mesh(B, Q), 'body', 'glass', normals=n * (1, -1, 1))


def slant(z): return .115 - .30 * (z - 1.76)
for sx in (1, -1): pane((0, 1), (1.575, 1.97), 7, 5, lambda u, z, sx=sx: (sx * 1.6, -.62 + u * (slant(z) + .64), z), (-sx, 0, 0))
pane((-.72, .72), (1.575, 1.975), 11, 5, lambda x, z: (x, 1.6, z), (0, -1, 0)); pane((-.42, .42), (1.655, 1.925), 7, 4, lambda x, z: (x, -2.2, z), (0, 1, 0))
def gasket(win, keep):
    def fn(x, f, z): return np.maximum(smax(np.abs(cab0(x, f, z) + .018) - .040, np.abs(win(x, f, z) + .016) - .022, .022), keep(x, f, z))
    return fn
cast(gasket(lambda x, f, z: win_side(f, z), lambda x, f, z: .5 - np.abs(x)), (-1.05, -.75, 1.5), (1.05, .3, 2.06), .010, 640, 'body', 'trim', BLK)
cast(gasket(lambda x, f, z: win_front(x, z), lambda x, f, z: -f), (-.85, .05, 1.5), (.85, .6, 2.06), .010, 420, 'body', 'trim', BLK)
cast(gasket(lambda x, f, z: win_rear(x, z), lambda x, f, z: f + .7), (-.6, -1.2, 1.55), (.6, -.8, 2.0), .010, 300, 'body', 'trim', BLK)

# ---- interior: tuck-and-roll bench, dash, wheel
def bench(x, f, z):
    pl = .5 + .5 * np.abs(np.sin(math.pi * x / .13)) ** .6
    a = rbox(x, f + .50, z - .84, .80, .27, .15, .07); t = (z - 1.2) * .16
    b = rbox(x, f + .82 + t, z - 1.18, .80, .09, .40, .07)
    return smin(a, b, .03) - .022 * pl
cast(bench, (-.9, -1.1, .62), (.9, -.15, 1.68), .02, 1300, 'body', 'trim', LEATHER)
box((0, .33, 1.40), (.74, .08, .10), .03, 'body', 'trim', (.03, .028, .026), segs=2)
for x in (.38, .16, -.06): lathe([(0, .062), (.018, .062), (.022, .052), (.016, .050)], (x, .25, 1.43), (0, -1, .15), 14, 'body', 'chrome'); lathe([(.017, .05), (.018, 0)], (x, .25, 1.43), (0, -1, .15), 14, 'body', 'trim', CREAM)
c, ax_ = np.array((.40, .02, 1.46)), np.array((0, -.86, .5)); u_ = np.array((1., 0, 0)); v_ = np.cross(ax_, u_)
tube([c + .235 * (u_ * math.cos(t) + v_ * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 28, endpoint=False)], .020, 7, 'body', 'trim', (.10, .022, .012), closed=True)
for t in (.5, 2.64, 4.71): tube([c - ax_ * .03, c + .225 * (u_ * math.cos(t) + v_ * math.sin(t))], .013, 6, 'body', 'chrome')
lathe([(-.42, .03), (-.03, .03), (-.02, .06), (.02, .055), (.03, 0)], c, ax_, 12, 'body', 'chrome')
tube([(-.02, -.02, .62), (-.02, .02, .95), (-.01, -.04, 1.2)], .014, 6, 'body', 'chrome'); lathe([(-.04, .0), (-.03, .03), (0, .042), (.03, .03), (.04, 0)], (-.01, -.045, 1.23), (0, 0, 1), 10, 'body', 'trim', CREAM)


# ================================================================ ENGINE
EC, CR = 1.24, .74                                   # block centre (f), crank height
R2 = math.sqrt(.5)
def bank(x, z): a = np.abs(x); return (a - (z - CR)) * R2, (a + (z - CR)) * R2      # across, along
def block(x, f, z):
    u, v = bank(x, z)
    d = smin(rbox(x, f - EC, z - .70, .19, .43, .17, .05), rbox(u, f - EC, v - .24, .135, .42, .24, .03), .05)
    d = smin(d, rbox(x, f - EC + .03, z - .47, .13, .34, .10, .05), .04)
    d = smin(d, rbox(x, f - 1.68, z - .80, .16, .035, .24, .03), .02)
    return d - .012 * bump(np.abs(z - .545), .016)
cast(block, (-.7, .75, .3), (.7, 1.75, 1.35), .013, 1500, 'body', 'alloy', IRON)
FI = [EC + q for q in (-.315, -.105, .105, .315)]
def heads(x, f, z):
    u, v = bank(x, z); d = rbox(u, f - EC, v - .545, .150, .43, .075, .025); g = np.minimum(np.minimum(np.abs(f - FI[0]), np.abs(f - FI[1])), np.minimum(np.abs(f - FI[2]), np.abs(f - FI[3])))
    d = smin(d, np.maximum(np.hypot(g, v - .535) - .068, np.abs(u - .10) - .085), .02)
    i = rbox(x, f - EC, z - 1.27, .19, .40, .055, .03)
    a = np.abs(x); t = clamp01((a - .10) / .25); r = np.sqrt(g ** 2 + ((z - 1.27 + .13 * t)) ** 2); d = smin(d, np.maximum(np.maximum(r - .062, a - .36), .08 - a), .03)
    return smin(d, i, .03)
cast(heads, (-.8, .75, .9), (.8, 1.75, 1.42), .012, 2300, 'body', 'alloy', ALU)
def covers(x, f, z):
    u, v = bank(x, z); d = rbox(u, f - EC, v - .69, .118, .415, .085, .055)
    d = d - .014 * clamp01((v - .725) / .02) * clamp01((.36 - np.abs(f - EC)) / .03) * (.5 + .5 * np.cos(2 * math.pi * u / .052)) * clamp01((.095 - np.abs(u)) / .01)
    return smin(d, rbox(u, f - EC, v - .628, .138, .425, .012, .008), .012)
cast(covers, (-.85, .78, 1.0), (.85, 1.7, 1.5), .009, 2600, 'body', 'chrome')

# velocity stacks on throttle bodies
for sx in (1, -1):
    for fi in FI:
        d = np.array((sx * .17, 0, 1.)); d /= np.linalg.norm(d); o = np.array((sx * .115, fi, 1.31))
        lathe([(-.02, .075), (.03, .075), (.035, .062), (.16, .062), (.165, .074), (.20, .074)], o, d, 12, 'body', 'alloy', ALU)
        lathe([(.19, .060), (.42, .062), (.55, .068), (.64, .080), (.69, .097), (.703, .101), (.712, .097), (.706, .088), (.66, .072), (.58, .058), (.40, .050)], o, d, 16, 'body', 'chrome', sharp=70)
        lathe([(.41, .052), (.411, 0)], o, d, 10, 'body', 'trim', (.006, .006, .006))
    y = sx * .262
    tube([(y, FI[0] - .10, 1.445), (y, FI[-1] + .10, 1.445)], .021, 8, 'body', 'alloy', BRASS)
    for fi in FI: tube([(y, fi, 1.445), (sx * .19, fi, 1.42)], .016, 6, 'body', 'alloy', BRASS)
    tube(spline([(y, FI[0] - .10, 1.445), (y, FI[0] - .19, 1.44), (sx * .20, FI[0] - .27, 1.36), (sx * .16, .66, 1.30)], 9), .016, 6, 'body', 'trim', RED)
tube([(.0, FI[0] - .05, 1.55), (0, FI[-1] + .05, 1.55)], .011, 6, 'body', 'chrome')

# distributor + plug wires
lathe([(-.16, .05), (0, .05), (.005, .085), (.07, .085)], (0, .86, 1.50), (0, 0, 1), 12, 'body', 'alloy', ALU)
lathe([(.07, .08), (.13, .078), (.16, .06), (.17, 0)], (0, .86, 1.50), (0, 0, 1), 12, 'body', 'trim', (.09, .018, .010))
for sx in (1, -1):
    for k, fi in enumerate(FI):
        a = .4 + k * .55
        p0 = (sx * .05 * math.sin(a), .86 - .05 * math.cos(a), 1.65); top = 1.50 + .012 * k
        tube(spline([p0, (sx * .10, .845 + .01 * k, 1.72 - .01 * k), (sx * (.33 + .02 * k), .83 + .05 * k, top), (sx * .66, fi - .05 * (3 - k) * .6, 1.30), (sx * .645, fi + .05, 1.12), (sx * .575, fi + .05, 1.05)], 13), .0135, 5, 'body', 'trim', RED)

# front drive
def puls(c, r, a0): lathe([(a0 - .035, 0), (a0 - .035, r), (a0 - .015, r + .004), (a0, r - .018), (a0 + .015, r + .004), (a0 + .035, r), (a0 + .036, r * .72), (a0 + .018, r * .62), (a0 + .018, r * .30), (a0 + .045, r * .25), (a0 + .05, 0)], (c[0], 0, c[1]), (0, 1, 0), 20, 'body', 'chrome')
PC = [((0, .68), .125), ((0, 1.02), .092), ((.0, 1.43), .062)]
for c_, r_ in PC: puls(c_, r_, 1.755)
lathe([(1.52, .0), (1.52, .07), (1.54, .088), (1.69, .088), (1.71, .06), (1.75, .03)], (0, 0, 1.43), (0, 1, 0), 14, 'body', 'alloy', IRON)
bl = [(.125 * math.cos(t), 1.755, .68 + .125 * math.sin(t)) for t in np.linspace(math.pi, 2 * math.pi, 9)] + [(.062 * math.cos(t), 1.755, 1.43 + .062 * math.sin(t)) for t in np.linspace(0, math.pi, 7)]
tube(bl, 1, 4, 'body', 'trim', BLK, closed=True, section=[(-.010, -.016), (.010, -.016), (.010, .016), (-.010, .016)], up=(0, 1, 0), sharp=30)

# lakes headers: four primaries into a growing cone, then a straight side pipe
for sx in (1, -1):
    for k, fi in enumerate(FI):
        q = np.array((sx * (.150 + .535) * R2 + sx * .02, fi, CR + (.535 - .15) * R2))
        tube(spline([q, q + (sx * .11, 0, -.07), (sx * .87, fi - .06, .86), (sx * .965, fi - .17, .66), (sx * .995, fi - .30, .565)], 10), .056, 9, 'body', 'chrome')
        lathe([(-.012, .08), (.012, .08)], q, (sx, 0, -1), 9, 'body', 'alloy', ALU)
    lathe([(0, 0), (.0, .05), (.03, .062), (.45, .088), (.92, .112), (.98, .114), (1.0, .104), (1.05, .092), (1.10, .088), (2.05, .088), (2.12, .094), (2.20, .108), (2.215, .108), (2.21, .096), (2.10, .080), (1.9, .076), (1.89, 0)], (sx * 1.005, 1.36, .53), (sx * .045, -1, -.01), 18, 'body', 'chrome', sharp=60)
    for f0 in (.05, -.52): tube([(sx * .88, f0, .60), (sx * 1.06, f0, .60)], 1, 4, 'body', 'alloy', IRON, section=[(-.02, -.012), (.02, -.012), (.02, .012), (-.02, .012)], up=(0, 1, 0), sharp=30)

# ================================================================ GRILLE + RADIATOR
GF = 2.0
def shape(x, z): return smax(smax((np.abs(x) - (.385 + .125 * clamp01((z - .62) / 1.0) ** .8)), z - (1.70 - .30 * x * x), .16), .60 - z, .07)
def shell(x, f, z):
    q = shape(x, z); ax = np.abs(x); g = f - GF + .10 * ax
    d = smax(q, np.abs(g) - .165, .07) - .012 * bump(g - .12, .02)
    return smax(d, -np.maximum(q + .058, -1), .02)
cast(shell, (-.65, 1.7, .5), (.65, 2.25, 1.8), .011, 1900, 'body', 'chrome')
for i in range(-7, 8):
    x = i * .055; zs = np.linspace(.55, 1.8, 400); ok = zs[shape(x, zs) < -.045]
    f = GF + .115 - .10 * abs(x); w = .017 if i == 0 else .0115
    tube([(x, f, ok[0]), (x, f, ok[-1])], 1, 4, 'body', 'chrome', section=[(-w, -.03), (0, .034), (w, -.03)], up=(1, 0, 0), sharp=30, caps=False)
def rad(x, f, z): return smax(shape(x, z) + .05, np.abs(f - 1.90) - .055, .03)
cast(rad, (-.6, 1.8, .5), (.6, 2.0, 1.8), .02, 300, 'body', 'trim', (.012, .012, .013))
lathe([(-.02, .045), (.02, .045), (.025, .066), (.055, .066), (.062, .05), (.066, .022), (.10, .018), (.125, .036), (.15, .038), (.175, .02), (.18, 0)], (0, GF - .03, 1.69), (0, 0, 1), 16, 'body', 'chrome')
tube(spline([(.16, 1.86, 1.52), (.16, 1.76, 1.54), (.10, 1.66, 1.42), (.06, 1.60, 1.33)], 9), .044, 9, 'body', 'trim', BLK); tube(spline([(-.22, 1.86, .74), (-.22, 1.79, .73), (-.14, 1.70, .84), (-.05, 1.66, .95)], 8), .040, 8, 'body', 'trim', BLK)
for sx in (1, -1): tube([(sx * .30, GF - .12, 1.60), (sx * .44, .67, 1.40)], .017, 7, 'body', 'chrome')

# ================================================================ LAMPS
for sx in (1, -1):
    o = (sx * .735, 2.10, 1.18)
    lathe([(-.30, 0), (-.29, .05), (-.24, .115), (-.15, .175), (-.05, .213), (.03, .226), (.035, .244), (.07, .250), (.095, .240), (.102, .222), (.085, .212)], o, (0, 1, 0), 28, 'body', 'chrome', sharp=60)
    # fluted lens
    N, M_ = 32, 5; V, Q = [np.array((0, 0, 0.))], []
    for r in np.linspace(.0, .216, M_ + 1)[1:]:
        for i in range(N): t = 2 * math.pi * (i + .5) / N; V.append(np.array((r * math.cos(t), 0, r * math.sin(t))))
    V = np.array(V); V[:, 1] = .125 - .045 * (np.hypot(V[:, 0], V[:, 2]) / .216) ** 2
    for i in range(N): Q.append((0, 1 + i, 1 + (i + 1) % N))
    for m_ in range(M_ - 1):
        for i in range(N): a, b = 1 + m_ * N + i, 1 + m_ * N + (i + 1) % N; Q.append((a, a + N, b + N, b))
    n = np.c_[V[:, 0] * .5 / .216 + .30 * np.sin(V[:, 0] / .216 * 9 * math.pi / 2 * 1.4), np.ones(len(V)), V[:, 2] * .5 / .216]; n /= np.linalg.norm(n, axis=1)[:, None]
    B = (V + o) * (1, -1, 1); q = Q[0]
    if np.cross(B[q[1]] - B[q[0]], B[q[2]] - B[q[0]])[1] > 0: Q = [q[::-1] for q in Q]
    add(mesh(B, Q), 'body', 'headlight', (.86, .80, .66), normals=n * (1, -1, 1))
    tube([(sx * .735, 2.07, .99), (sx * .735, 2.07, .92)], .034, 8, 'body', 'chrome')
    tube(spline([(sx * .52, 2.02, .70), (sx * .60, 2.05, .80), (sx * .66, 2.07, .92)], 6), .028, 8, 'body', 'chrome')
    # tail lamps
    o = (sx * .69, -2.975, 1.18)
    lathe([(-.02, .102), (.03, .100), (.05, .092), (.056, .080), (.045, .074)], o, (0, -1, 0), 22, 'body', 'chrome'); lathe([(.04, .078), (.065, .068), (.085, .045), (.093, .02), (.094, 0)], o, (0, -1, 0), 20, 'body', 'taillight')
    # cowl lamp-style peep mirror, handle, hinges
    X = lambda f, z: march(cab0, [(sx * 1.6, f, z)], (-sx, 0, 0))[0]
    h = X(-.575, 1.24); tube([h + (0, 0, 0), h + (sx * .045, 0, 0)], .024, 8, 'body', 'chrome'); tube(spline([h + (sx * .045, .035, .0), h + (sx * .055, -.03, .002), h + (sx * .045, -.16, -.004)], 6), [.016, .019, .017, .015, .014, .010], 7, 'body', 'chrome')
    for z in (.80, 1.24): h = X(.235, z); tube([h + (sx * .012, 0, -.05), h + (sx * .012, 0, .05)], .022, 8, 'body', 'chrome')
    h = X(.16, 1.52); tube(spline([h, h + (sx * .10, .03, .05), h + (sx * .17, .03, .10)], 5), .011, 6, 'body', 'chrome'); lathe([(-.03, 0), (-.022, .04), (0, .068), (.012, .068), (.014, .060)], h + (sx * .20, .02, .15), (0, -1, 0), 16, 'body', 'chrome'); lathe([(.010, .062), (.011, 0)], h + (sx * .20, .02, .15), (0, -1, 0), 16, 'body', 'chrome', (.6, .65, .7))
tube(spline([(-.76, 2.07, .93), (-.3, 2.24, .915), (0, 2.262, .912), (.3, 2.24, .915), (.76, 2.07, .93)], 15), .030, 9, 'body', 'chrome')

# ================================================================ FRONT AXLE, REAR END
ib = [(-.035, -.055), (.035, -.055), (.035, -.03), (.012, -.018), (.012, .018), (.035, .03), (.035, .055), (-.035, .055), (-.035, .03), (-.012, .018), (-.012, -.018), (-.035, -.03)]
tube(spline([(-1.0, HF, .60), (-.90, HF, .595), (-.72, HF, .47), (-.5, HF, .43), (0, HF, .42), (.5, HF, .43), (.72, HF, .47), (.90, HF, .595), (1.0, HF, .60)], 25), 1, 0, 'body', 'chrome', section=ib, up=(0, 1, 0), sharp=30)
for k in range(3): L = .62 - .13 * k; tube(spline([(-L, HF, .535 + .028 * k + .0), (0, HF, .60 + .028 * k + .06 * (1 - k * .15)), (L, HF, .535 + .028 * k)], 9), 1, 4, 'body', 'alloy', IRON, section=[(-.045, -.012), (.045, -.012), (.045, .012), (-.045, .012)], up=(0, 1, 0), sharp=30)
for sx in (1, -1):
    lathe([(-.10, .035), (-.09, .045), (.09, .045), (.10, .035), (.105, 0)], (sx * .995, HF, .59), (0, 0, 1), 10, 'body', 'chrome')
    lathe([(0, 0), (.0, .24), (.03, .25), (.05, .24)], (sx * 1.01, HF, RF), (sx, 0, 0), 20, 'body', 'alloy', IRON)
    for dz in (.055, -.055): tube(spline([(sx * .80, HF - .02, .535 + dz), (sx * .76, 1.9, .555 + dz * .8), (sx * .60, .95, .60 + dz * .25)], 7), .020, 7, 'body', 'chrome')
    tube([(sx * .62, HF - .03, .50), (sx * .56, 2.12, .86)], .030, 9, 'body', 'chrome')
    # rear ladder bars + coil-overs
    tube([(sx * .72, HR + .05, .74), (sx * .56, -1.0, .60)], .024, 7, 'body', 'chrome')
    s0, s1 = np.array((sx * .66, HR - .16, .62)), np.array((sx * .55, HR - .25, .98)); d = (s1 - s0); tube([s0, s1], .030, 8, 'body', 'chrome')
    tube([s0 + d * (.18 + .7 * t / 40) + .055 * np.array((math.cos(t * 2 * math.pi / 8), math.sin(t * 2 * math.pi / 8), 0)) for t in range(41)], .012, 4, 'body', 'enamel', RED)
tube([(-.98, HF - .17, .52), (.98, HF - .17, .52)], .018, 7, 'body', 'chrome')
tube([(-.93, HR, RR), (.93, HR, RR)], .062, 10, 'body', 'alloy', IRON)
def diff(x, f, z):
    q = z - .76; g = f - HR; d = smin(np.sqrt((x * 1.15) ** 2 + g ** 2 + q ** 2) - .165, np.maximum(np.hypot(g, q) - .10, np.abs(x) - .26), .06)
    c_ = rbox(x, g + .17, q, .115, .05, .12, .03) - .010 * clamp01((-g - .19) / .02) * (.5 + .5 * np.cos(2 * math.pi * q / .05)); return smin(d, c_, .02)
cast(diff, (-.35, -2.35, .5), (.35, -1.75, .98), .012, 800, 'body', 'chrome', (.92, .92, .92))
tube(spline([(-.50, -2.92, .885), (-.60, -3.03, .87), (-.70, -3.085, .86), (-.35, -3.10, .86), (.35, -3.10, .86), (.70, -3.085, .86), (.60, -3.03, .87), (.50, -2.92, .885)], 27), .034, 9, 'body', 'chrome')

# ================================================================ BED TIMBER + SPARE
for k in range(7): x = (k - 3) * .211; box((x, -2.07, 1.055), (.098, .845, .022), .010, 'body', 'wood', (.9 + .1 * (k % 2),) * 3, grain=1, seed=k)
for k in range(6): box(((k - 2.5) * .211, -2.07, 1.071), (.012, .845, .012), .004, 'body', 'chrome')
for j, z in enumerate((1.505, 1.665)):
    for sx in (1, -1): box((sx * .752, -2.07, z), (.022, .865, .060), .012, 'body', 'wood', (1, .97, .94), grain=1, seed=20 + j * 3 + sx)
    box((0, -2.918, z), (.735, .021, .060), .012, 'body', 'wood', W1, grain=0, seed=31 + j); box((0, -1.225, z), (.735, .021, .060), .012, 'body', 'wood', W1, grain=0, seed=41 + j)
    for q in (-1.27, -1.80, -2.34, -2.87):
        for sx in (1, -1): lathe([(0, .017), (.008, .016), (.013, .009), (.014, 0)], (sx * .825, q, z), (sx, 0, 0), 8, 'body', 'chrome')
    for sx in (1, -1): lathe([(0, .017), (.008, .016), (.013, .009), (.014, 0)], (sx * .60, -2.990, z), (0, -1, 0), 8, 'body', 'chrome')


# ================================================================ WHEELS
def wheel(g, R, W, Rr, sx, segs, dished, tgt, at=None, rot=None):
    """hub at the origin, sx = outward side"""
    h = W / 2; start = {k: len(v) for k, v in PARTS.items()}.get(g, 0)
    gr = [] if W < .5 else [(.33 * h * .8 - .014, 0), (.33 * h * .8 - .008, .022), (.33 * h * .8 + .008, .022), (.33 * h * .8 + .014, 0)]
    half = [(x, R - d) for x, d in gr] + ([(.80 * h, R - .008), (.93 * h, R - .032), (.995 * h, R - .085), (1.03 * h, R - .165), (.985 * h, R - .245), (.86 * h, Rr + .015), (.80 * h, Rr - .01)] if W > .5 else
            [(.55 * h, R - .003), (.82 * h, R - .018), (.97 * h, R - .055), (1.02 * h, R - .105), (.92 * h, R - .160), (.78 * h, Rr + .006), (.72 * h, Rr - .01)])
    prof = [(-x, r) for x, r in half[::-1]] + [(x, r) for x, r in half]; pr = np.array(prof); th = .8 * h
    arc = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pr, axis=0), axis=1))]; i0 = np.argmin(abs(pr[:, 0] + th) + (pr[:, 1] < R - .03) * 9); i1 = len(pr) - 1 - i0
    v = np.where(np.arange(len(pr)) < i0, arc / arc[i0] * .26, np.where(np.arange(len(pr)) > i1, .74 + (arc - arc[i1]) / (arc[-1] - arc[i1]) * .26, .5 + pr[:, 0] / pr[i1, 0] * .24))
    V, Q, U = [], [], []
    for a, r in prof:
        for i in range(segs): t = 2 * math.pi * i / segs; V.append((a, r * math.cos(t), r * math.sin(t)))
    for m in range(len(prof) - 1):
        for i in range(segs):
            k = (i + 1) % segs; Q.append((m * segs + i, m * segs + k, (m + 1) * segs + k, (m + 1) * segs + i)[::-1])
            U += [(2 * i / segs, v[m]), (2 * (i + 1) / segs, v[m]), (2 * (i + 1) / segs, v[m + 1]), (2 * i / segs, v[m + 1])][::-1]
    add(mesh(V, Q, U), g, 'rubber', sharp=42)
    s = sx; xo = .80 * h; xd = xo - dished
    lathe([(-xo, Rr + .012), (-xo - .012, Rr), (-xo, Rr - .02), (-xo * .8, Rr - .045), (xd - .03, Rr - .05), (xo * .72, Rr - .045), (xo - .015, Rr - .028), (xo + .010, Rr - .012), (xo + .020, Rr + .004), (xo + .012, Rr + .018), (xo - .01, Rr + .016)], (0, 0, 0), (s, 0, 0), max(segs - 12, 30), g, 'chrome', sharp=60)
    rh = Rr * .64
    def disc(x, f, z):
        r = np.hypot(f, z); a = np.arctan2(z, f); n = 8; am = (a / (2 * math.pi / n) - np.round(a / (2 * math.pi / n))) * 2 * math.pi / n
        x0 = xd + .035 * np.exp(-((r - Rr * .50) / (.10 * Rr / .4)) ** 2) - .02 * clamp01((r - Rr * .72) / .08)
        d = smax(np.abs(s * x - x0) - .015, r - (Rr - .043), .01); q = np.hypot((r - rh - Rr * .06) * 1.0, r * am * .80) - Rr * .125
        return smax(d - .009 * bump(q - .012, .012), -q, .014)
    lo = xd - .06, xd + .08
    cast(disc, (min(s * lo[0], s * lo[1]), -Rr, -Rr), (max(s * lo[0], s * lo[1]), Rr, Rr), .0105, tgt, g, 'enamel', (.30, .017, .012))
    lathe([(0, .39 * Rr), (.030, .39 * Rr), (.040, .365 * Rr), (.062, .31 * Rr), (.080, .21 * Rr), (.088, .10 * Rr), (.090, 0)], (s * (xd + .014), 0, 0), (s, 0, 0), 24, g, 'chrome', sharp=60)
    lathe([(0, Rr - .06), (.01, 0)], (s * (xd - .10), 0, 0), (s, 0, 0), 20, g, 'alloy', (.05, .05, .052)); lathe([(0, Rr - .06), (.01, 0)], (s * (xd - .11), 0, 0), (-s, 0, 0), 20, g, 'alloy', (.05, .05, .052))
    if at is not None:
        M = Matrix.Translation(F(at)) @ rot.to_4x4()
        for o in PARTS[g][start:]:
            n = np.empty(len(o.data.loops) * 3, np.float32); o.data.corner_normals.foreach_get('vector', n); n = n.reshape(-1, 3) @ np.array(rot.to_3x3()).T
            o.data.transform(M); o.data.normals_split_custom_set(n.tolist())


WH = {'wheel_FL': (RF, WF, .395, 1, 44, .075, 760, (XF, HF, RF)), 'wheel_FR': (RF, WF, .395, -1, 44, .075, 760, (-XF, HF, RF)),
      'wheel_RL': (RR, WR, .475, 1, 52, .17, 900, (XR, HR, RR)), 'wheel_RR': (RR, WR, .475, -1, 52, .17, 900, (-XR, HR, RR))}
for n, w in WH.items(): wheel(n, *w[:7])
from mathutils import Euler
wheel('body', RF, WF, .395, 1, 34, .075, 500, at=(.0, -1.84, 1.285), rot=(Matrix.Rotation(math.radians(-14), 4, 'X') @ Matrix.Rotation(math.radians(-90), 4, 'Y')))


# ================================================================ TEXTURES
def newimg(name, a, srgb_=False, alpha=False):
    h, w = a.shape[:2]; im = bpy.data.images.new(name, w, h, alpha=alpha); im.colorspace_settings.name = 'sRGB' if srgb_ else 'Non-Color'
    if a.shape[2] == 3: a = np.dstack([a, np.ones((h, w))])
    im.pixels.foreach_set(np.clip(a, 0, 1).astype(np.float32).ravel()); im.update(); im.pack(); return im


def enc(c): c = np.clip(c, 0, 1); return np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
def fnoise(h, w, beta, seed, ax=1., ay=1.):
    """tileable power-law noise, unit range"""
    r = np.random.RandomState(seed); q = np.hypot(np.fft.fftfreq(h)[:, None] * h * ay, np.fft.fftfreq(w)[None] * w * ax); q[0, 0] = 1
    n = np.fft.ifft2(np.fft.fft2(r.randn(h, w)) * q ** -beta).real; return np.clip((n - n.mean()) / n.std() / 5 + .5, 0, 1)


FONT = next((p for p in ('/usr/share/fonts/truetype/liberation/LiberationSansNarrow-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf', '/usr/share/fonts/truetype/freefont/FreeSansBold.ttf') if os.path.exists(p)))
def artwork():
    """text / roundel atlas drawn with curves, 1024x512"""
    s = bpy.data.scenes.new('art'); font = bpy.data.fonts.load(FONT)
    def em(c): m = bpy.data.materials.new('e'); m.use_nodes = True; nt = m.node_tree; e = nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (*c, 1); nt.links.new(e.outputs[0], nt.nodes['Material Output'].inputs[0]); return m
    ink, cr, rd = em((.012, .012, .013)), em((.80, .72, .53)), em((.38, .02, .012))
    def disc(r, m, z): bpy.data.meshes; bm = bmesh.new(); bmesh.ops.create_circle(bm, cap_ends=True, radius=r, segments=128); me = bpy.data.meshes.new('c'); bm.to_mesh(me); bm.free(); me.materials.append(m); o = bpy.data.objects.new('c', me); o.location = (256, 256, z); s.collection.objects.link(o)
    def rect(x0, y0, x1, y1, m): me = mesh([(x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0)], [(0, 1, 2, 3)]); me.materials.append(m); s.collection.objects.link(bpy.data.objects.new('r', me))
    def text(t, x, y, w, h, m, sp=1.):
        c = bpy.data.curves.new('t', 'FONT'); c.body = t; c.font = font; c.size = 100; c.space_character = sp; o = bpy.data.objects.new('t', c); s.collection.objects.link(o); c.materials.append(m)
        s.view_layers[0].update(); b = np.array(o.bound_box); lo, hi = b.min(0), b.max(0); sx_, sy_ = w / (hi[0] - lo[0]), h / (hi[1] - lo[1]); o.scale = (sx_, sy_, 1); o.location = (x - lo[0] * sx_, y - lo[1] * sy_, 2)
    disc(246, cr, 0); disc(228, ink, .3); disc(219, cr, .6); text('32', 108, 128, 296, 256, ink, .92)
    text('SMALL HOURS', 524, 400, 488, 84, cr, 1.12); text('SMALL HOURS  •  TOY WORKS', 524, 292, 488, 40, cr, 1.15)
    rect(512, 0, 1024, 60, cr); rect(512, 68, 1024, 128, rd)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); s.collection.objects.link(cam); s.camera = cam; cam.location = (512, 256, 50); cam.data.type = 'ORTHO'; cam.data.ortho_scale = 1024; cam.data.clip_end = 100
    s.render.engine = 'CYCLES'; s.cycles.samples = 24; s.cycles.use_denoising = False; s.render.resolution_x, s.render.resolution_y = 1024, 512; s.render.film_transparent = True; s.view_settings.view_transform = 'Standard'
    s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'; s.render.filepath = SCR + '/art.png'
    bpy.ops.render.render(write_still=True, scene='art'); im = bpy.data.images.load(SCR + '/art.png', check_existing=False); a = np.empty(1024 * 512 * 4, np.float32); im.pixels.foreach_get(a)
    for o in list(s.objects): bpy.data.objects.remove(o)
    bpy.data.scenes.remove(s); return a.reshape(512, 1024, 4)


ART = artwork(); letters = ART[256:384, 512:1024, 3].copy(); D_ = ART.copy(); D_[256:384, 512:] = 0
al = D_[..., 3] > .02
for c_, (y0, y1, x0, x1) in ((D_[300, 60, :3], (0, 512, 0, 512)), (D_[30, 700, :3], (380, 512, 512, 1024))): D_[y0:y1, x0:x1, :3] = np.where(al[y0:y1, x0:x1, None], D_[y0:y1, x0:x1, :3], c_)   # no dark fringes
sc_ = fnoise(512, 1024, 1.1, 5, 1, 9); pat = fnoise(512, 1024, 1.5, 6); D_[..., 3] *= 1 - .75 * clamp01((sc_ - .80) / .05) * clamp01((pat - .45) / .1); D_[..., :3] *= (.90 + .16 * pat)[..., None]


def link(m, base=None, orm=None, nor=None, alpha=False, vcol=True):
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    def tex(im): t = nt.nodes.new('ShaderNodeTexImage'); t.image = im; return t
    if base:
        t = tex(base); nt.links.new(t.outputs[0], b.inputs['Base Color'])
        if alpha: nt.links.new(t.outputs[1], b.inputs['Alpha']); m.surface_render_method = 'BLENDED'
    if orm:
        t = tex(orm); s = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(t.outputs[0], s.inputs[0]); nt.links.new(s.outputs[1], b.inputs['Roughness']); nt.links.new(s.outputs[2], b.inputs['Metallic'])
        g = bpy.data.node_groups.get('glTF Material Output')
        if not g: g = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree'); g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
        n = nt.nodes.new('ShaderNodeGroup'); n.node_tree = g; nt.links.new(s.outputs[0], n.inputs[0])
    if nor: t = tex(nor); n = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(t.outputs[0], n.inputs['Color']); nt.links.new(n.outputs[0], b.inputs['Normal'])


link(MATS['decal'], newimg('decal', D_, True, True), alpha=True); MATS['decal'].node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = .3
MATS['glass'].surface_render_method = 'BLENDED'

def rubber_maps(h=512, w=1024):
    v, u = np.meshgrid((np.arange(h) + .5) / h, (np.arange(w) + .5) / w, indexing='ij'); t = (v - .5) / .24; at = np.abs(t); tr = at < 1
    tri = lambda x: 2 * np.abs(x - np.floor(x + .5)) * 2 - 1; S = lambda d, w_: clamp01(1 - (np.abs(d) / w_) ** 3); n = 18
    per = lambda x: (x - np.round(x)) / n
    g = S(at - .70 - .035 * tri(u * n * 2), .030) + S(t - .035 * tri(u * n * 2), .024)
    lat = S(per(u * n + .5 * (t > 0) + .25 * at), .0065) * (at > .70) + S(per(u * n + .25 * (t > 0) + .9 * at), .0045) * (at > .40) * (at < .66) + S(per(u * n * 1. + 1.2 * t), .0040) * (at > .05) * (at < .27)
    H_ = -np.clip(g + lat, 0, 1) * tr; gro = -H_ + .75 * S(at - .33, .045) * tr
    side = np.where(v < .26, .26 - v, v - .74); so = ~tr; rib = np.zeros_like(v)
    for c_, w_ in ((.035, .006), (.055, .006), (.205, .005), (.222, .005)): rib += S(side - c_, w_) * so
    sh = so * S(per(u * n * 2), .008) * (side < .028); H_ = H_ - .7 * sh; L = np.zeros_like(v); k = np.repeat(letters, 1, 0)
    ys = np.arange(128); band = k[30:84]; hh = 46
    for flip in (0, 1):
        for rp in (0,):
            y0 = int((.74 + .098) * h) if not flip else int((.26 - .098) * h) - hh; b_ = band[np.linspace(0, len(band) - 1, hh).astype(int)]; b_ = b_[::-1] if flip else b_
            L[y0:y0 + hh, 256:768] = np.maximum(L[y0:y0 + hh, 256:768], b_)
    H_ += .30 * rib + .35 * L + .05 * (fnoise(h, w, .6, 3) - .5); d = .020; du, dv = 2.45 / w, 1.5 / h
    gx = (np.roll(H_, -1, 1) - np.roll(H_, 1, 1)) * d / (2 * du); gy = np.gradient(H_, axis=0) * d / dv; N = np.dstack([-gx, -gy, np.ones_like(gx)]); N /= np.linalg.norm(N, axis=2)[..., None]
    dust = fnoise(h, w, 1.2, 4); wear = tr * clamp01(1 - gro) * clamp01((dust - .35) * 2)
    base = np.array((.021, .021, .022)) * (1 - .55 * gro)[..., None] + np.array((.050, .044, .036)) * (.55 * wear + .45 * gro * dust + .30 * L + .20 * so * clamp01(dust - .4))[..., None]
    ring = S(side - .188, .0075) * so * (.75 + .25 * dust); base = base * (1 - ring[..., None]) + np.array((.60, .53, .38)) * ring[..., None]
    return newimg('rubber_base', enc(base), True), newimg('rubber_orm', np.dstack([1 - .65 * clamp01(gro), .70 + .22 * dust * tr + .10 * so * dust, 0 * v])), newimg('rubber_nor', N * .5 + .5)
link(MATS['rubber'], *rubber_maps())

def wood_maps():
    def ld(n, f): i = bpy.data.images.load(f'{SURF}/{n}/{f}.webp'); i.colorspace_settings.name = 'Non-Color'; w, h = i.size; a = np.empty(w * h * 4, np.float32); i.pixels.foreach_get(a); bpy.data.images.remove(i); return a.reshape(h, w, 4)[..., :3]
    a = ld('kitchen_wood', 'diff'); s = max(a.shape[0] // 1024, 1); lin = a[::s, ::s][:512, :512] ** 2.2; g = lin.mean(2, keepdims=True); g = g / g.mean()
    c = np.array((.36, .165, .055)) * clamp01(g * .5) ** .9 * 1.9; n = ld('kitchen_wood', 'nor')[::s, ::s][:512, :512]
    return newimg('wood_base', enc(c), True), newimg('wood_orm', np.dstack([np.ones((512, 512)), .42 + .18 * clamp01(1.4 - g[..., 0]), np.zeros((512, 512))])), newimg('wood_nor', n)
link(MATS['wood'], *wood_maps())


# ================================================================ DECALS (projected on the body)
OFF = lambda x, f, z: cab0(x, f, z) - .009
def dmesh(P, Q, U, N):
    B = P * (1, -1, 1); N = N * (1, -1, 1); q = Q[0]
    if np.cross(B[q[1]] - B[q[0]], B[q[2]] - B[q[0]]).dot(N[0]) < 0: Q = [q[::-1] for q in Q]
    U = np.asarray(U); add(mesh(B, Q, U[np.concatenate(Q)]) if len({len(q) for q in Q}) == 1 else mesh(B, Q, np.concatenate([U[list(q)] for q in Q])), 'body', 'decal', normals=N)


def gn(fn, P): G = grad(fn, P, .02); return G / np.linalg.norm(G, axis=1)[:, None]
for sx in (1, -1):
    ND, r_, c0 = 32, .262, (-.24, .985); pts, uv = [(sx * 1.6, *c0)], [(.25, .5)]
    for m in range(1, 5):
        for i in range(ND): t = 2 * math.pi * i / ND; a, b = math.cos(t) * m / 4, math.sin(t) * m / 4; pts.append((sx * 1.6, c0[0] - sx * a * r_, c0[1] + b * r_)); uv.append((.25 + a * .2415, .5 + b * .483))
    P = march(OFF, pts, (-sx, 0, 0)); Q = [(0, 1 + i, 1 + (i + 1) % ND) for i in range(ND)] + [(1 + m * ND + i, 1 + (m + 1) * ND + i, 1 + (m + 1) * ND + (i + 1) % ND, 1 + m * ND + (i + 1) % ND) for m in range(3) for i in range(ND)]
    dmesh(P, Q, uv, gn(OFF, P))
for dz, w_, vv in ((0, .0085, .06), (-.026, .0042, .19)):
    NS = 84; e_ = math.pi - math.atan2(.70, .90); ph = np.linspace(-e_, e_, NS); cf = -.30; pts, uv, D = [], [], []
    for p in ph:
        q = np.array((math.sin(p), -math.cos(p))); f_ = cf + q[1]; zz = 1.345 - .05 * clamp01((f_ + .1) / .8) + dz
        for s in (-1, 1): pts.append((q[0] * 2.4, cf + q[1] * 2.4, zz + s * w_)); D.append((-q[0], -q[1], 0)); uv.append((.75, vv))
    P = march(OFF, pts, np.array(D)); dmesh(P, [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(NS - 1)], uv, gn(OFF, P))
TF = lambda x, f, z: bed(x, f, z) - .008
xs = np.linspace(-.40, .40, 5); pts = [(x, -3.3, z) for x in xs for z in (1.115, 1.235)]; P = march(TF, pts, (0, 1, 0)); P[:, 1] = P[:, 1].min()
dmesh(P, [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(4)], [(.5 + .5 * (.40 - x) / .80, .765 + .20 * (z > 1.2)) for x in xs for z in (1.115, 1.235)], np.tile((0, -1., 0), (10, 1)))


# ================================================================ BAKE
def only(objs, active):
    for o in bpy.context.view_layer.objects: o.select_set(False)
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = active
def join(objs, name):
    only(objs, objs[0]); bpy.ops.object.join(); o = bpy.context.view_layer.objects.active; o.name = name; o.data.name = name; return o


for n, w in WH.items():
    for o in PARTS[n]: o.location = F(w[7])
GR = {g: join(PARTS[g], g) for g in ('body', *WH)}
low = join(LOW, 'paint_low'); low.data.materials.clear(); low.data.materials.append(MATS['paint'])
only([low], low); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(58), island_margin=.0025, area_weight=.3, correct_aspect=False, scale_to_bounds=False); bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.mesh.primitive_plane_add(size=14, location=(0, 0, 0)); floor = bpy.context.object
SC.render.engine = 'CYCLES'; SC.cycles.device = 'CPU'; SC.cycles.use_denoising = False
SC.world = bpy.data.worlds.new('w'); SC.world.light_settings.distance = .55; SC.world.light_settings.ao_factor = 1

RES = 512 if FAST else 1024
hm = bpy.data.materials.new('hi'); hm.use_nodes = True; nt = hm.node_tree; N = nt.nodes; Lk = nt.links.new
def nd(t, **k):
    n = N.new('ShaderNode' + t)
    for a, b in k.items(): setattr(n, a, b)
    return n
def mth(op, a, b=None, c=None, clamp=False):
    n = nd('Math', operation=op, use_clamp=clamp)
    for i, v in enumerate((a, b, c)):
        if v is None: continue
        if isinstance(v, (int, float)): n.inputs[i].default_value = v
        else: Lk(v, n.inputs[i])
    return n.outputs[0]
def ss(x, a, b): n = nd('MapRange', interpolation_type='SMOOTHSTEP'); Lk(x, n.inputs[0]); n.inputs[1].default_value = a; n.inputs[2].default_value = b; return n.outputs[0]
def noise(scale, det=4, vec=(1, 1, 1), off=0): m = nd('Mapping'); m.inputs['Scale'].default_value = vec; m.inputs['Location'].default_value = (off, off, off); Lk(geo.outputs['Position'], m.inputs[0]); n = nd('TexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = det; Lk(m.outputs[0], n.inputs[0]); return n.outputs[0]
def mix(f, a, b):
    n = nd('Mix', data_type='RGBA'); Lk(f, n.inputs[0])
    for i, v in ((6, a), (7, b)):
        if isinstance(v, tuple): n.inputs[i].default_value = (*v, 1)
        else: Lk(v, n.inputs[i])
    return n.outputs[2]
geo = nd('NewGeometry'); cu = nd('Attribute', attribute_name='curv').outputs['Fac']; ao_ = nd('AmbientOcclusion', samples=16); ao_.inputs['Distance'].default_value = .4; ao = ao_.outputs['AO']
nA, nB, nC = noise(2.2, 6), noise(14, 5, off=3), noise(1.3, 3, off=9)
wear = mth('MULTIPLY', ss(mth('ADD', cu, mth('MULTIPLY', mth('SUBTRACT', nB, .5), .30)), .17, .23), ss(nA, .46, .60))
cav = ss(mth('MULTIPLY', cu, -1), .035, .14); occ = mth('SUBTRACT', 1, ss(ao, .15, .75))
scr = mth('MULTIPLY', mth('MAXIMUM', ss(noise(5, 2, (.35, .5, 26), 1), .69, .72), ss(noise(5, 2, (12, .4, 12), 5), .71, .74)), ss(nC, .50, .60))
dust = mth('MULTIPLY', mth('MAXIMUM', mth('MULTIPLY', cav, .55), mth('MULTIPLY', occ, .30)), ss(nB, .25, .65), clamp=True)
col = mix(ss(nC, .3, .7), (.93, .93, .93), (.86, .86, .855)); col = mix(mth('MULTIPLY', occ, .35), col, (.40, .38, .36)); col = mix(dust, col, (.46, .40, .31)); col = mix(mth('MULTIPLY', scr, .30), col, (.98, .98, .98)); col = mix(wear, col, (.80, .79, .77))
rough = mth('ADD', mth('ADD', .27, mth('MULTIPLY', nA, .10)), mth('ADD', mth('MULTIPLY', dust, .55), mth('MULTIPLY', scr, .22)), clamp=True); cc = nd('CombineColor')
aof = mth('ADD', .12, mth('MULTIPLY', ao, .88), clamp=True)
Lk(aof, cc.inputs[0]); Lk(mth('ADD', rough, mth('MULTIPLY', wear, .08)), cc.inputs[1]); Lk(mth('MULTIPLY', wear, .9), cc.inputs[2])
bmp = nd('Bump'); bmp.inputs['Distance'].default_value = .004; bmp.inputs['Strength'].default_value = .5; Lk(mth('SUBTRACT', 1, mth('MAXIMUM', wear, mth('MULTIPLY', scr, .4))), bmp.inputs['Height'])
bs = N['Principled BSDF']; Lk(bmp.outputs[0], bs.inputs['Normal']); em = nd('Emission'); mo = N['Material Output']
for o in HI: o.data.materials.clear(); o.data.materials.append(hm)

pn = MATS['paint'].node_tree; tn = pn.nodes.new('ShaderNodeTexImage'); pn.nodes.active = tn; tn.select = True; IM = {}
SC.render.bake.use_selected_to_active = True; SC.render.bake.cage_extrusion = .03; SC.render.bake.max_ray_distance = .065; SC.render.bake.margin = 8; SC.render.bake.normal_space = 'TANGENT'
for k, src, spp in (('nor', None, 8), ('base', col, 24), ('orm', cc.outputs[0], 24)):
    im = bpy.data.images.new('paint_' + k, RES, RES, alpha=False); im.colorspace_settings.name = 'sRGB' if k == 'base' else 'Non-Color'; tn.image = im; IM[k] = im
    if src: Lk(src, em.inputs[0]); Lk(em.outputs[0], mo.inputs[0])
    else: Lk(bs.outputs[0], mo.inputs[0])
    SC.cycles.samples = spp if not FAST else 6; only([*HI, low], low); bpy.ops.object.bake(type='EMIT' if src else 'NORMAL', use_selected_to_active=True, cage_extrusion=.03, max_ray_distance=.065); im.pack(); print('baked', k)
pn.nodes.remove(tn); link(MATS['paint'], IM['base'], IM['orm'], IM['nor'])

# vertex AO x tint for everything else
for o in HI: bpy.data.objects.remove(o)
def vao(o, lo_, spp=48):
    me = o.data; a = me.color_attributes.new('AO', 'FLOAT_COLOR', 'CORNER'); me.color_attributes.active_color = a; only([o], o); SC.cycles.samples = spp if not FAST else 8; SC.render.bake.use_selected_to_active = False
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS', use_selected_to_active=False); n = len(me.loops)
    A, C = np.empty(n * 4, np.float32), np.empty(n * 4, np.float32); me.color_attributes['AO'].data.foreach_get('color', A); me.color_attributes['Col'].data.foreach_get('color', C); A, C = A.reshape(-1, 4), C.reshape(-1, 4)
    # weld: average the corners that share vertex + normal direction so the exporter does not split them
    V = np.empty(n, np.int32); me.loops.foreach_get('vertex_index', V); s = np.zeros(len(me.vertices)); c = np.zeros(len(me.vertices)); np.add.at(s, V, A[:, 0]); np.add.at(c, V, 1); ao_v = (s / np.maximum(c, 1))[V]
    mi = np.repeat([p.material_index for p in me.polygons], [p.loop_total for p in me.polygons]); fl = np.array([lo_.get(m.name, .3) for m in me.materials])[mi]; k = fl + (1 - fl) * clamp01(ao_v * 1.08) ** 1.1
    C[:, :3] *= k[:, None]; me.color_attributes['Col'].data.foreach_set('color', C.ravel()); me.color_attributes.remove(me.color_attributes['AO']); me.color_attributes.active_color = me.color_attributes['Col']; me.color_attributes.render_color_index = 0
FL = {'chrome': .30, 'wood': .45, 'decal': 1, 'glass': 1, 'headlight': .9, 'taillight': .8, 'rubber': .35, 'alloy': .25}
vao(GR['body'], FL)
for o in GR.values(): o.hide_render = o.name.startswith('body')
low.hide_render = True; floor.hide_render = True
for n in WH: vao(GR[n], FL)
bpy.data.objects.remove(floor)

# paint + glass/decal carry no vertex colour of interest; keep white
# ================================================================ ASSEMBLE
body = join([GR['body'], low], 'body'); obs = [body, *[GR[n] for n in WH]]
bpy.context.view_layer.update(); P = np.vstack([mverts(o.data) + np.array(o.location) for o in obs]); y0, y1 = P[:, 1].min(), P[:, 1].max(); S = .62 / (y1 - y0); cy = (y0 + y1) / 2
root = empty('brute', (0, 0, 0)); T_ = Vector((0, -cy, 0))
for o in obs:
    loc = Vector(o.location); o.data.transform(Matrix.Scale(S, 4)); o.location = (loc + T_) * S if o is not body else Vector((0, 0, 0)); o.parent = root
body.data.transform(Matrix.Translation(T_ * S))
def E_(n, p): empty(n, (Vector(F(p)) + T_) * S, root)
for sx, s in ((1, 'L'), (-1, 'R')):
    E_('head_' + s, (sx * .735, 2.24, 1.18)); E_('tail_' + s, (sx * .69, -3.08, 1.18)); E_('exhaust_' + s, (sx * 1.10, -.87, .51))
for me in list(bpy.data.meshes):
    if not me.users: bpy.data.meshes.remove(me)
report(); print('unique materials', [m.name for m in body.data.materials])
import collections
ct = collections.Counter(); [ct.update({body.data.materials[p.material_index].name: len(p.vertices) - 2}) for p in body.data.polygons]; print('BODYTRIS', dict(ct))
export(os.path.join(OUT, 'brute.glb'), 86); pack(os.path.join(OUT, 'brute.glb'))
if os.environ.get('BLEND'): bpy.ops.wm.save_as_mainfile(filepath=SCR + '/brute.blend')
