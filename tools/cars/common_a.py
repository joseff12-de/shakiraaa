"""Shared modelling / baking toolkit for the tin cars (cigar, comet).
Everything is authored in *car space* = glTF space: +X left, +Y up, +Z forward, units u (1 u = 10 cm).
As a script: blender -b --python common_a.py -- <file.glb> <out_prefix> <paint hex> [samples] [views]   -> Cycles previews."""
import bpy, bmesh, numpy as np, math, os, sys, time
from mathutils import Vector
T0 = time.time()
def log(*a): print(f'[{time.time()-T0:6.1f}s]', *a, flush=True)
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
SCR = '/home/murmur/scratch/cars_a'
(PAINT, CHROME, STEEL, IRON, LEATHER, LEATHER_DK, SKIN, CLOTH, BLACK, RUBBER, BRASS, RED, GOGGLE, SLOT, CREAM, REFL) = range(16)

# ------------------------------------------------------------------ maths
def ss(a, b, x):
    t = np.clip((x-a)/(b-a), 0, 1); return t*t*(3-2*t)
def smin(a, b, k):
    h = np.clip(.5+.5*(b-a)/k, 0, 1); return b*(1-h)+a*h-k*h*(1-h)
def nrm(v):
    v = np.asarray(v, float); return v/np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)
class Spline:
    """natural cubic; if tips given (z0,z1) the abscissa is acos-warped so w~theta gives perfectly round ends"""
    def __init__(s, pts, tips=None):
        pts = sorted(pts); s.tips = tips
        x = s.warp(np.array([p[0] for p in pts], float)); y = np.array([p[1] for p in pts], float)
        n = len(x); h = np.diff(x); A = np.eye(n); r = np.zeros(n)
        for i in range(1, n-1):
            A[i, i-1:i+2] = h[i-1], 2*(h[i-1]+h[i]), h[i]; r[i] = 6*((y[i+1]-y[i])/h[i]-(y[i]-y[i-1])/h[i-1])
        s.x, s.y, s.m = x, y, np.linalg.solve(A, r)
    def warp(s, z):
        if s.tips is None: return z
        t = np.clip((z-s.tips[0])/(s.tips[1]-s.tips[0]), 0, 1); return np.arccos(1-2*t)
    def __call__(s, z):
        q = np.clip(s.warp(np.asarray(z, float)), s.x[0], s.x[-1]); i = np.clip(np.searchsorted(s.x, q)-1, 0, len(s.x)-2)
        h = s.x[i+1]-s.x[i]; a = (s.x[i+1]-q)/h; b = 1-a
        return a*s.y[i]+b*s.y[i+1]+((a**3-a)*s.m[i]+(b**3-b)*s.m[i+1])*h*h/6
def tear(z0, z1, xc, w, yt, yb, yc, n=2.2, nb=None):
    """implicit superelliptic tube along Z; w,yt,yb,yc callables/values of z (yt,yb are half heights)"""
    c = lambda q, z: q(z) if callable(q) else q
    def f(x, y, z):
        zz = np.clip(z, z0, z1); W = np.maximum(c(w, zz), 1e-5); dy = y-c(yc, zz)
        H = np.maximum(np.where(dy > 0, c(yt, zz), c(yb, zz)), 1e-5); e = np.where(dy > 0, n, nb or n)
        q = ((np.abs(x-xc)/W)**e+(np.abs(dy)/H)**e)**(1/e); m = np.minimum(W, H)
        d = np.where(q > 1e-6, (q-1)*m, -m); dz = z-zz
        return np.where(dz == 0, d, np.hypot(np.maximum(d, 0), dz)+np.minimum(d, 0)*0)
    return f
def grad(f, P, e=3e-4):
    x, y, z = P[..., 0], P[..., 1], P[..., 2]
    return nrm(np.stack([f(x+e, y, z)-f(x-e, y, z), f(x, y+e, z)-f(x, y-e, z), f(x, y, z+e)-f(x, y, z-e)], -1))
def cast(f, o, d, tmax=.4, n=260):
    """first hit marching from outside. o,d (...,3). returns P,N (nan where missed)"""
    o = np.asarray(o, float); d = nrm(np.broadcast_to(np.asarray(d, float), o.shape)); t = np.linspace(0, tmax, n)
    Q = o[..., None, :]+d[..., None, :]*t[:, None]; v = f(Q[..., 0], Q[..., 1], Q[..., 2]) < 0
    hit = v.any(-1); i = np.maximum(v.argmax(-1), 1); lo, hi = t[i-1], t[i]
    for _ in range(22):
        m = (lo+hi)/2; q = o+d*m[..., None]; s = f(q[..., 0], q[..., 1], q[..., 2]) < 0; hi = np.where(s, m, hi); lo = np.where(s, lo, m)
    P = o+d*hi[..., None]; P[~hit] = np.nan
    return P, grad(f, P)
def polar(f, zs, nang, yc, rmax=.26, equal=True, bias=None):
    a = np.linspace(-np.pi/2, 1.5*np.pi, nang, endpoint=False)
    for it in range(2 if equal else 1):
        Z, A = np.meshgrid(zs, a, indexing='ij'); Y = np.broadcast_to(np.asarray(yc(zs))[:, None], Z.shape)
        o = np.stack([rmax*np.cos(A), Y+rmax*np.sin(A), Z], -1); d = np.stack([-np.cos(A), -np.sin(A), 0*A], -1)
        P, _ = cast(f, o, d, rmax, 420)
        bad = np.isnan(P[..., 0]); P[bad] = np.stack([0*Z, Y, Z], -1)[bad]
        if it == 0 and equal:
            R = np.median(np.linalg.norm(np.roll(P, -1, 1)-P, axis=2)[len(zs)//5:-len(zs)//5], axis=0)+.12*2*np.pi/nang*.1
            R = (R+R[::-1])/2; c = np.concatenate([[0], np.cumsum(R)]); c /= c[-1]
            a = np.interp(np.linspace(0, 1, nang, endpoint=False), c, np.concatenate([a, [1.5*np.pi]]))
    return P

# ------------------------------------------------------------------ mesh makers
OBJS = []
def mk(name, V, F, mat='parts', mid=STEEL, uv=None, sharp=38, out=None, weld=True, reg=True, grp=0):
    V = np.asarray(V, float); me = bpy.data.meshes.new(name)
    me.from_pydata(np.stack([V[:, 0], -V[:, 2], V[:, 1]], 1).tolist(), [], [tuple(int(i) for i in f) for f in F])
    ul = me.uv_layers.new(name='UVMap')
    if uv is not None: ul.data.foreach_set('uv', np.asarray(uv, np.float32).ravel())
    n = len(me.polygons)
    at = me.attributes.new('mid', 'FLOAT', 'FACE'); at.data.foreach_set('value', np.broadcast_to(np.asarray(mid, np.float32), (n,)).copy())
    at = me.attributes.new('nouv', 'INT', 'FACE'); at.data.foreach_set('value', np.full(n, 0 if uv is not None else 1, np.int32))
    at = me.attributes.new('grp', 'INT', 'FACE'); at.data.foreach_set('value', np.full(n, grp, np.int32))
    bm = bmesh.new(); bm.from_mesh(me)
    if weld: bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-6); bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-7)
    if out is None: bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    else:
        bm.normal_update(); s = 0
        for f in bm.faces:
            c = f.calc_center_median(); cc = np.array([c.x, c.z, -c.y]); w = out(cc) if callable(out) else np.asarray(out); s += f.calc_area()*(f.normal.x*w[0]+f.normal.z*w[1]-f.normal.y*w[2])
        if s < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(sharp))
    m = bpy.data.materials.get(mat) or bpy.data.materials.new(mat); me.materials.append(m)
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    if reg: OBJS.append(o)
    return o
def grid(P, cu=False, cv=False):
    """P (nv,nu,3) -> V,F,UV(per loop, arc length)"""
    P = np.asarray(P, float); nv, nu = P.shape[:2]; V = P.reshape(-1, 3)
    Pu = np.concatenate([P, P[:, :1]], 1) if cu else P; Pv = np.concatenate([P, P[:1]], 0) if cv else P
    du = np.linalg.norm(np.diff(Pu, axis=1), axis=2).max(0)*.5+np.linalg.norm(np.diff(Pu, axis=1), axis=2).mean(0)*.5; dv = np.linalg.norm(np.diff(Pv, axis=0), axis=2).mean(1)
    U = np.concatenate([[0], np.cumsum(du)]); W = np.concatenate([[0], np.cumsum(dv)])
    F, UV = [], []
    for j in range(nv if cv else nv-1):
        for i in range(nu if cu else nu-1):
            a, b = (i+1) % nu, (j+1) % nv; F.append((j*nu+i, j*nu+a, b*nu+a, b*nu+i)); UV += [(U[i], W[j]), (U[i+1], W[j]), (U[i+1], W[j+1]), (U[i], W[j+1])]
    return V, F, UV
def add_grid(name, P, mat='parts', mid=STEEL, cu=False, cv=False, **k):
    V, F, UV = grid(P, cu, cv); return mk(name, V, F, mat, mid, UV, **k)
def frames(pts, closed=False, up=None):
    n = len(pts); t = nrm(np.roll(pts, -1, 0)-np.roll(pts, 1, 0)) if closed else nrm(np.gradient(pts, axis=0))
    if up is not None: b = nrm(np.cross(t, np.broadcast_to(up, t.shape))); return t, nrm(np.cross(b, t)), b
    r = np.array([0, 1, 0]) if abs(t[0][1]) < .9 else np.array([1, 0, 0]); u = [nrm(np.cross(np.cross(t[0], r), t[0]))]
    for i in range(1, n):
        v = u[-1]-t[i]*np.dot(u[-1], t[i]); u.append(nrm(v))
    u = np.array(u)
    if closed:
        v = u[-1]-t[0]*np.dot(u[-1], t[0]); b0 = np.cross(t[0], u[0]); ang = math.atan2(np.dot(v, b0), np.dot(v, u[0])); k = -ang*np.arange(n)/n
        b = np.cross(t, u); u = u*np.cos(k)[:, None]+b*np.sin(k)[:, None]
    return t, u, np.cross(t, u)
def tube(name, pts, r, seg=10, mat='parts', mid=STEEL, closed=False, up=None, ru=1., rb=1., cap='round', **k):
    """sweep a (squashed: ru along up, rb along binormal) circle; rounded end caps"""
    pts = np.asarray(pts, float); n = len(pts); r = np.broadcast_to(np.asarray(r, float), (n,)).copy(); rm = r.max()*max(ru, rb); seg = min(seg, 4 if rm < .00065 else 5 if rm < .0012 else 6 if rm < .0023 else 8 if rm < .0045 else 99)
    t, u, b = frames(pts, closed, up)
    if not closed and cap:
        q = np.array([0, .55, .9]) if cap == 'round' and rm > .0014 else np.array([0, .9]) if cap == 'round' else np.array([0, .9]); lon = np.sqrt(1-q**2)*(1 if cap == 'round' else .15); m = min(ru, rb)
        A = pts[0]-t[0]*(r[0]*m*lon)[:, None]; B = (pts[-1]+t[-1]*(r[-1]*m*lon)[:, None])[::-1]
        pts = np.concatenate([A, pts, B]); r = np.concatenate([r[0]*q, r, (r[-1]*q)[::-1]]); z = len(q)
        u = np.concatenate([np.repeat(u[:1], z, 0), u, np.repeat(u[-1:], z, 0)]); b = np.concatenate([np.repeat(b[:1], z, 0), b, np.repeat(b[-1:], z, 0)])
    a = np.linspace(0, 2*np.pi, seg, endpoint=False)
    P = pts[:, None]+(np.cos(a)[None, :, None]*u[:, None]*ru+np.sin(a)[None, :, None]*b[:, None]*rb)*r[:, None, None]
    return add_grid(name, P, mat, mid, True, closed, **k)
def smooth_path(pts, n=24, closed=False):
    pts = np.asarray(pts, float)
    if closed: pts = np.concatenate([pts[-3:], pts, pts[:3]])
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1)**.7)])
    q = np.linspace(s[3], s[-3], n, endpoint=False) if closed else np.linspace(0, s[-1], n)
    return np.stack([Spline(list(zip(s, pts[:, i])))(q) for i in range(3)], 1)
def basis(ax, up=(0, 1, 0)):
    ax = nrm(ax); up = np.asarray(up, float)
    if abs(np.dot(ax, up)) > .97: up = np.array([0, 0, 1.])
    a = nrm(np.cross(up, ax)); return a, np.cross(ax, a), ax       # right, up, axis
def lathe(name, prof, c=(0, 0, 0), ax=(1, 0, 0), seg=32, mat='parts', mid=STEEL, sx=1., sy=1., rf=None, up=(0, 1, 0), **k):
    """prof [(r,h)] revolved about ax through c. mid may be a list per profile span"""
    seg = min(seg, 12 if max(p[0] for p in prof) < .0045 else 16 if max(p[0] for p in prof) < .0075 else 20 if max(p[0] for p in prof) < .0095 else 99)
    r = np.array([p[0] for p in prof], float); h = np.array([p[1] for p in prof], float); X, Y, A = basis(ax, up)
    a = np.linspace(0, 2*np.pi, seg, endpoint=False); R = r[:, None]*(np.ones(seg)[None] if rf is None else rf(a, r[:, None]))
    P = np.asarray(c, float)+R[..., None]*(np.cos(a)[None, :, None]*X*sx+np.sin(a)[None, :, None]*Y*sy)+h[:, None, None]*A
    if isinstance(mid, (list, tuple)): mid = np.repeat(np.array(mid, float), seg); k['weld'] = k.get('weld', False)
    return add_grid(name, P, mat, mid, True, False, **k)
def round_prof(pts, r=.0008, n=2):
    """fillet the corners of an open (r,h) polyline"""
    pts = [np.array(p, float) for p in pts]; o = [pts[0]]
    for a, b, c in zip(pts[:-2], pts[1:-1], pts[2:]):
        u, v = a-b, c-b; lu, lv = np.linalg.norm(u), np.linalg.norm(v); q = min(r, lu*.45, lv*.45); p0, p1 = b+u/lu*q, b+v/lv*q
        for t in np.linspace(0, 1, n): o.append((1-t)**2*p0+2*t*(1-t)*b+t*t*p1)
    return o+[pts[-1]]
def rbox(name, c, size, bev=.001, seg=2, mat='parts', mid=STEEL, rot=None, **k):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts: v.co = Vector((v.co.x*size[0], v.co.y*size[1], v.co.z*size[2]))
    bmesh.ops.bevel(bm, geom=list(bm.edges)+list(bm.verts), offset=bev, segments=seg, profile=.5, affect='EDGES')
    V = np.array([v.co[:] for v in bm.verts]); bm.verts.index_update(); F = [[v.index for v in f.verts] for f in bm.faces]; bm.free()
    if rot is not None: V = V@np.asarray(rot).T
    return mk(name, V+np.asarray(c, float), F, mat, mid, **k)
def rot(ax, deg):
    x, y, z = nrm(ax); a = math.radians(deg); c, s = math.cos(a), math.sin(a); K = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]]); return np.eye(3)+s*K+(1-c)*K@K
def ribbon(name, P, N, th, mat='parts', mid=LEATHER, crown=0., sink=.0008, **k):
    """strip (n,m,3) lying on a surface, with rounded edges and thickness th"""
    P, N = np.asarray(P), np.asarray(N); m = P.shape[1]; w = np.linspace(-1, 1, m); h = th*(1-crown*w**2)
    Q = P+N*h[None, :, None]; e0 = P[:, :1]-N[:, :1]*sink; e1 = P[:, -1:]-N[:, -1:]*sink
    return add_grid(name, np.concatenate([e0, Q[:, :1]*.93+P[:, :1]*.07, Q, Q[:, -1:], e1], 1), mat, mid, out=lambda c: N[np.argmin(((P[:, m//2]-c)**2).sum(1)), m//2], **k)
def boolean(o, cutters):
    for c in cutters:
        m = o.modifiers.new('b', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = c; m.solver = 'EXACT'
        bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier=m.name); OBJS[:] = [q for q in OBJS if q is not c]; bpy.data.objects.remove(c)
def split(o, fmask, name):
    """move faces where mask into a new registered object"""
    d = o.copy(); d.data = o.data.copy(); d.name = name; bpy.context.scene.collection.objects.link(d)
    for ob, dele in ((o, fmask), (d, ~fmask)):
        bm = bmesh.new(); bm.from_mesh(ob.data); bm.faces.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[f for f in bm.faces if dele[f.index]], context='FACES'); bm.to_mesh(ob.data); bm.free()
    OBJS.append(d); return d
def set_faces(o, mat=None, mid=None, nouv=None):
    n = len(o.data.polygons)
    if mat: o.data.materials.clear(); o.data.materials.append(bpy.data.materials.get(mat) or bpy.data.materials.new(mat)); o.data.polygons.foreach_set('material_index', np.zeros(n, np.int32))
    if mid is not None: o.data.attributes['mid'].data.foreach_set('value', np.broadcast_to(np.asarray(mid, np.float32), (n,)).copy())
    if nouv is not None: o.data.attributes['nouv'].data.foreach_set('value', np.full(n, nouv, np.int32))
def centers(o):
    c = np.empty(len(o.data.polygons)*3); o.data.polygons.foreach_get('center', c); c = c.reshape(-1, 3); return np.stack([c[:, 0], c[:, 2], -c[:, 1]], 1)
def verts(o):
    c = np.empty(len(o.data.vertices)*3); o.data.vertices.foreach_get('co', c); c = c.reshape(-1, 3); return np.stack([c[:, 0], c[:, 2], -c[:, 1]], 1)
def set_verts(o, V): o.data.vertices.foreach_set('co', np.stack([V[:, 0], -V[:, 2], V[:, 1]], 1).ravel()); o.data.update()
def custom_normals(o, fn, max_dev=50):
    """analytic normals on every corner whose face normal is within max_dev of it"""
    me = o.data; N = fn(verts(o)); N = np.stack([N[:, 0], -N[:, 2], N[:, 1]], 1); L = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', L)
    at = me.attributes.get('cn') or me.attributes.new('cn', 'FLOAT_VECTOR', 'CORNER'); C = N[L].astype(np.float32); C[~np.isfinite(C).all(1)] = 0
    fn_ = np.empty(len(me.polygons)*3); me.polygons.foreach_get('normal', fn_); fn_ = fn_.reshape(-1, 3); lt = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get('loop_total', lt)
    C[(C*np.repeat(fn_, lt, 0)).sum(1) < math.cos(math.radians(max_dev))] = 0; at.data.foreach_set('vector', C.ravel())
def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name; o.data.name = name; me = o.data
    a = me.attributes.get('cn')
    if a:
        C = np.empty(len(me.loops)*3, np.float32); a.data.foreach_get('vector', C); me.normals_split_custom_set(C.reshape(-1, 3).tolist()); me.attributes.remove(me.attributes['cn'])
    return o
def tally(objs):
    d = {}
    for o in objs: k = o.name.split('.')[0]; d[k] = d.get(k, 0)+tris(o)
    print('TALLY', sorted(d.items(), key=lambda t: -t[1]))
def tris(o): o.data.calc_loop_triangles(); return len(o.data.loop_triangles)
def unwrap(o, atlases, margin=.004, boost=None):
    """atlases: list of sets of material names, each packed in its own 0..1 square"""
    me = o.data; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    n = len(me.polygons); mi = np.empty(n, np.int32); me.polygons.foreach_get('material_index', mi); nu = np.empty(n, np.int32); me.attributes['nouv'].data.foreach_get('value', nu)
    names = [m.name for m in me.materials]
    def sel(mask): 
        bpy.ops.object.mode_set(mode='OBJECT'); me.vertices.foreach_set('select', np.zeros(len(me.vertices), bool)); me.edges.foreach_set('select', np.zeros(len(me.edges), bool)); me.polygons.foreach_set('select', mask); 
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_mode(type='FACE')
        bpy.ops.uv.select_all(action='SELECT')
    bpy.context.scene.tool_settings.use_uv_select_sync = False
    for at in atlases:
        m = np.isin(mi, [i for i, q in enumerate(names) if q in at])
        if (m & (nu == 1)).any(): sel(m & (nu == 1)); bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0, scale_to_bounds=False)
        sel(m); bpy.ops.uv.average_islands_scale()
        bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=margin, shape_method='CONVEX')
    bpy.ops.object.mode_set(mode='OBJECT')

# ------------------------------------------------------------------ baking to numpy
def setup_cycles(samples=8):
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = samples; s.cycles.use_denoising = False; s.cycles.use_adaptive_sampling = False; s.render.film_transparent = True
    s.view_settings.view_transform = 'Standard'; s.render.bake.margin = 0; s.render.bake.use_clear = True
def bake(o, atl, ao_dist=.045, samples=14, bev=.0022):
    """atl {atlas: (size, [material names])} -> {atlas: dict(P,N,ao,edge,mid,ok)}"""
    res = {a: {} for a in atl}; me = o.data
    for mode in ('P', 'N', 'M'):
        imgs = {}
        for a, (size, names) in atl.items():
            im = bpy.data.images.new(f'bk_{a}_{mode}', size, size, alpha=True, float_buffer=True); im.colorspace_settings.name = 'Non-Color'; imgs[a] = im
            for nm in names:
                m = bpy.data.materials.get(nm)
                if not m: continue
                m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); L = nt.links.new; A = nt.nodes.new
                out = A('ShaderNodeOutputMaterial'); em = A('ShaderNodeEmission'); L(em.outputs[0], out.inputs[0]); g = A('ShaderNodeNewGeometry')
                if mode in 'PN':
                    v = A('ShaderNodeVectorMath'); v.operation = 'ADD'; v.inputs[1].default_value = (2, 2, 2); L(g.outputs['Position' if mode == 'P' else 'Normal'], v.inputs[0]); L(v.outputs[0], em.inputs[0])
                else:
                    c = A('ShaderNodeCombineColor'); ao = A('ShaderNodeAmbientOcclusion'); ao.samples = 8; ao.inputs['Distance'].default_value = ao_dist; L(ao.outputs['AO'], c.inputs[0])
                    b = A('ShaderNodeBevel'); b.samples = 6; b.inputs['Radius'].default_value = bev; d = A('ShaderNodeVectorMath'); d.operation = 'DOT_PRODUCT'; L(b.outputs[0], d.inputs[0]); L(g.outputs['Normal'], d.inputs[1])
                    s = A('ShaderNodeMath'); s.operation = 'SUBTRACT'; s.inputs[0].default_value = 1; L(d.outputs['Value'], s.inputs[1]); L(s.outputs[0], c.inputs[1])
                    t = A('ShaderNodeAttribute'); t.attribute_name = 'mid'; q = A('ShaderNodeMath'); q.operation = 'MULTIPLY_ADD'; q.inputs[1].default_value = 1; q.inputs[2].default_value = 1; L(t.outputs['Fac'], q.inputs[0]); L(q.outputs[0], c.inputs[2]); L(c.outputs[0], em.inputs[0])
                ti = A('ShaderNodeTexImage'); ti.image = im; nt.nodes.active = ti
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.context.scene.cycles.samples = samples if mode == 'M' else 1
        bpy.ops.object.bake(type='EMIT', margin=0, use_clear=True)
        for a, im in imgs.items():
            S = im.size[0]; b = np.empty(S*S*4, np.float32); im.pixels.foreach_get(b); b = b.reshape(S, S, 4); r = res[a]
            if mode in 'PN':
                q = b[..., :3]; r['ok'] = q[..., 0] > .5; v = q-2; r[mode] = np.stack([v[..., 0], v[..., 2], -v[..., 1]], -1)
            else: r['ao'], r['edge'], r['mid'] = b[..., 0], b[..., 1], np.rint(b[..., 2]-1).astype(int)
            bpy.data.images.remove(im)
        log('baked', mode)
    return res
def vnoise(P, scale, seed=0):
    p = P*scale+np.array([17.3+seed*7.1, 31.7+seed*3.3, 11.9+seed*5.7]); i = np.floor(p); f = (p-i).astype(np.float32); i = i.astype(np.int64).astype(np.uint32); f = f*f*(3-2*f); o = np.zeros(P.shape[:-1], np.float32)
    for c in range(8):
        a, b, d = c & 1, c >> 1 & 1, c >> 2; h = (i[..., 0]+np.uint32(a))*np.uint32(374761393)+(i[..., 1]+np.uint32(b))*np.uint32(668265263)+(i[..., 2]+np.uint32(d))*np.uint32(1440662683)
        h = (h ^ (h >> np.uint32(13)))*np.uint32(1274126177); h ^= h >> np.uint32(16)
        o += (h & np.uint32(0xffff)).astype(np.float32)/65535*(f[..., 0] if a else 1-f[..., 0])*(f[..., 1] if b else 1-f[..., 1])*(f[..., 2] if d else 1-f[..., 2])
    return o
def fbm(P, s, o=3, seed=0): return sum(vnoise(P, s*2**i, seed+i)*.5**i for i in range(o))/sum(.5**i for i in range(o))
def scratches(S, n, seed=1, lmin=.02, lmax=.16):
    r = np.random.default_rng(seed); m = np.zeros((S, S), np.float32); k = S//3
    for _ in range(n):
        p = r.random(2)*S; a = r.random()*2*np.pi; L = (lmin+r.random()**3*(lmax-lmin))*S; t = np.linspace(0, 1, k); a = a+t*r.normal(0, .5)
        x = p[0]+np.cumsum(np.cos(a))*L/k; y = p[1]+np.cumsum(np.sin(a))*L/k; v = r.random()**1.5*np.sin(np.pi*t)**.5; xi, yi = np.floor(x).astype(int), np.floor(y).astype(int); fx, fy = x-xi, y-yi
        for dx, dy, w in ((0, 0, (1-fx)*(1-fy)), (1, 0, fx*(1-fy)), (0, 1, (1-fx)*fy), (1, 1, fx*fy)): 
            X, Y = (xi+dx) % S, (yi+dy) % S; m[Y, X] = np.maximum(m[Y, X], v*w)
    return m
def height_normal(P, h, ok, strength=1.):
    """tangent-space normal (GL) of height h (u) defined on texels at positions P"""
    def d(ax):
        dp = np.linalg.norm(np.diff(P, axis=ax), axis=2); dh = np.diff(h, axis=ax); v = (np.take(ok, range(1, ok.shape[ax]), ax) & np.take(ok, range(ok.shape[ax]-1), ax)) & (dp > 1e-7); med = np.median(dp[v]); v &= dp < med*6
        s = np.where(v, dh/np.maximum(dp, med*.15), 0); w = v.astype(np.float32); z = [(0, 0), (0, 0)]; z[ax] = (1, 0); a, wa = np.pad(s, z), np.pad(w, z); z[ax] = (0, 1); b, wb = np.pad(s, z), np.pad(w, z); return (a+b)/np.maximum(wa+wb, 1)
    gu, gv = d(1)*strength, d(0)*strength; l = np.sqrt(gu*gu+gv*gv+1); return np.stack([-gu/l, -gv/l, 1/l], -1)
def dilate(img, ok, it=10):
    img = img.copy(); ok = ok.copy()
    for _ in range(it):
        s = np.zeros_like(img); c = np.zeros(ok.shape, np.float32)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)): r = np.roll(ok, (dy, dx), (0, 1)); s += np.roll(img, (dy, dx), (0, 1))*r[..., None]; c += r
        n = ~ok & (c > 0); img[n] = s[n]/c[n][:, None]; ok |= n
    if (~ok).any(): img[~ok] = img[ok].mean(0)
    return img
def srgb(x): x = np.clip(x, 0, 1); return np.where(x < .0031308, x*12.92, 1.055*x**(1/2.4)-.055)
def lin(hexs): 
    c = np.array([int(hexs.lstrip('#')[i:i+2], 16)/255 for i in (0, 2, 4)]); return np.where(c < .04045, c/12.92, ((c+.055)/1.055)**2.4)
def save_img(name, a, colorspace):
    H, W = a.shape[:2]; im = bpy.data.images.new(name, W, H, alpha=a.shape[2] == 4); im.colorspace_settings.name = colorspace
    b = np.ones((H, W, 4), np.float32); b[..., :a.shape[2]] = np.clip(a, 0, 1); im.pixels.foreach_set(b.ravel()); im.filepath_raw = f'{SCR}/{name}.png'; im.file_format = 'PNG'; im.save(); return im

# ------------------------------------------------------------------ surface composition
#        colour(linear)            rough metal
TAB = {CHROME: ((.80, .80, .79), .13, 1), STEEL: ((.56, .56, .55), .34, 1), IRON: ((.22, .19, .17), .5, 1), LEATHER: (lin('#7a4322'), .52, 0), LEATHER_DK: (lin('#4a2917'), .48, 0), SKIN: (lin('#d79a72'), .42, 0),
       CLOTH: (lin('#d9d0ba'), .7, 0), BLACK: ((.018, .018, .02), .55, 0), RUBBER: ((.022, .021, .021), .74, 0), BRASS: ((.78, .55, .24), .25, 1), RED: (lin('#a01810'), .3, 0), GOGGLE: ((.03, .045, .05), .06, 0), SLOT: ((.006, .006, .006), .8, 0), CREAM: (lin('#e6dcc0'), .4, 0), REFL: ((.9, .9, .88), .08, 1)}
DUST = lin('#8d8271')
def rivet_h(P, pts, r=.0017, h=.0006):
    o = np.zeros(P.shape[:-1], np.float32)
    for p in pts:
        d = np.sqrt(((P-np.asarray(p, np.float32))**2).sum(-1)); o = np.maximum(o, h*np.sqrt(np.clip(1-(d/r)**2, 0, 1)))
    return o
def compose(b, S, lines=None, rivets=None, extra=None, wear=1., seed=3, nscr=900):
    """returns base(srgb), orm, normal images (H,W,3). lines(P)->distance to panel gap; extra(P,mid,N)->height,colour mult or None"""
    ok = b['ok']; P = b['P'][ok].astype(np.float32); N = b['N'][ok]; ao = np.clip(b['ao'][ok], 0, 1); edge = b['edge'][ok]; mid = b['mid'][ok]; n = len(P)
    col = np.zeros((n, 3), np.float32); ro = np.zeros(n, np.float32); me = np.zeros(n, np.float32); h = np.zeros(n, np.float32)
    n1 = fbm(P, 90, 3, seed); n2 = fbm(P, 420, 2, seed+9); n3 = fbm(P, 22, 2, seed+20); sc = scratches(S, nscr, seed)[ok]; sc2 = scratches(S, nscr//6, seed+1, .01, .05)[ok]
    convex = ss(.03, .16, edge)*ss(.45, .75, ao); pt = mid == PAINT
    for k, (c, r, m) in TAB.items():
        q = mid == k; col[q] = c; ro[q] = r; me[q] = m
    # --- paint: neutral, thick enamel with chips to tinplate
    g = np.full(n, 9., np.float32)
    if lines is not None: g[pt] = lines(P[pt], N[pt])
    gap = 1-ss(.0004, .0011, g); h -= gap*.0011*pt; lip = ss(.0009, .0013, g)*(1-ss(.0016, .0034, g))
    if rivets is not None: 
        rh = rivet_h(P, rivets)*pt; h += rh
    else: rh = 0*h
    chip = wear*np.maximum(ss(.56, .66, convex*.62+n2*.5+(n1-.5)*.7), ss(.60, .68, lip*.40+n2*.42+(n1-.5)*.9)); chip = np.maximum(chip, ss(.80, .84, n2*.62+n1*.5)*wear*.9)*pt*(1-gap)
    chip = np.maximum(chip, ss(.72, .9, sc2)*pt*wear)
    v = .93+.05*(n3-.5)+.03*(n1-.5); base = np.stack([v, v, v], 1)
    crev = np.clip(1-ao, 0, 1); grime = ss(.25, .75, crev+(n1-.5)*.35)
    base *= (1-.55*grime-.75*gap*(1-grime))[:, None].clip(.1, 1)
    base = base*(1-chip[:, None])+np.array([.93, .92, .90])*chip[:, None]
    rp = .24+.10*(n3-.5)+.10*(n1-.5)+.16*sc+.34*grime+.25*gap; rp = rp*(1-chip)+.36*chip
    col[pt] = base[pt]; ro[pt] = rp[pt]; me[pt] = chip[pt]*(1-.3*grime[pt]); h -= chip*.00022; h -= sc*.00006*pt; h += (fbm(P, 260, 2, 5)-.5)*.00006*pt
    # --- everything else
    q = ~pt; metal = q & (me > .5)
    ro[metal] += (.12*(n1-.5)+.22*sc+.10*(n2-.5))[metal]; h[metal] -= (sc*.00006)[metal]
    pol = ss(.4, .9, convex)[:, None]
    col[metal] = (col*(1+.35*pol*(me[:, None] > .5)))[metal]; ro[metal] -= .1*pol[metal, 0]*(ro[metal] > .3)
    le = (mid == LEATHER) | (mid == LEATHER_DK); gr = np.abs(fbm(P, 520, 2, 7)-.5)*2; h[le] += (ss(.0, .35, gr)*.00035)[le]; k = (.72+.45*n1+.45*convex)[:, None]; col[le] = (col*k)[le]; ro[le] += (.25*(n2-.5)-.1*convex)[le]
    cl = mid == CLOTH; h[cl] += ((np.sin(P[:, 0]*3200)*np.sin(P[:, 1]*3200)*.00006)+(fbm(P, 70, 2, 3)-.5)*.003)[cl]
    ru = mid == RUBBER; col[ru] = (col*(1+1.6*(n1-.4)+1.2*convex)[:, None])[ru]; h[ru] += ((n2-.5)*.00012)[ru]
    ir = mid == IRON; col[ir] = (col*(1-.55*ss(.4, .7, n1))[:, None]+np.array([.16, .07, .03])*(.6*ss(.5, .75, n2*.5+n1*.5))[:, None])[ir]
    grq = (grime*.75)[:, None]*q[:, None]*(mid != RUBBER)[:, None]; col = np.where(q[:, None], col*(1-grq)+np.array([.035, .028, .022])*grq, col); ro = np.where(q, ro+.35*grq[:, 0], ro); me = np.where(metal, me*(1-.7*grq[:, 0]), me)
    # dust settles in crevices and on up-facing horizontal ledges
    du = (ss(.35, .8, crev+(n1-.5)*.5)*.22+ss(.7, .98, N[:, 1])*ss(.5, .75, n1)*.05)*(mid != SLOT)*np.where(ru, 1.2, 1); col = col*(1-du[:, None])+(np.where(pt[:, None], .75, 1)*DUST)*du[:, None]*1.; ro = ro+(.8-ro)*du
    if extra is not None: h, col, ro, me = extra(P, mid, N, h, col, ro, me, dict(n1=n1, n2=n2, n3=n3, ao=ao, convex=convex, grime=grime, sc=sc))
    full = lambda a, d=0.: (lambda o: (o.__setitem__(ok, a), o)[1])(np.full(ok.shape+a.shape[1:], d, np.float32))
    nm = height_normal(b['P'], full(h), ok); 
    B = dilate(np.concatenate([srgb(full(col)), np.stack([full(.25+.75*ao**.8), full(np.clip(ro, .04, 1)), full(np.clip(me, 0, 1))], -1), nm*.5+.5], -1), ok)
    log('composed', S, 'coverage %.2f' % ok.mean()); return B[..., :3], B[..., 3:6], B[..., 6:9]
def pbr(mat, base, orm, nor, nstr=1.):
    m = bpy.data.materials.get(mat)
    if not m: return
    m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); A = nt.nodes.new; L = nt.links.new; out = A('ShaderNodeOutputMaterial'); p = A('ShaderNodeBsdfPrincipled'); L(p.outputs[0], out.inputs[0])
    t = A('ShaderNodeTexImage'); t.image = base; L(t.outputs[0], p.inputs['Base Color'])
    if orm:
        t = A('ShaderNodeTexImage'); t.image = orm; s = A('ShaderNodeSeparateColor'); L(t.outputs[0], s.inputs[0]); L(s.outputs[1], p.inputs['Roughness']); L(s.outputs[2], p.inputs['Metallic'])
        gn = bpy.data.node_groups.get('glTF Material Output')
        if not gn: gn = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree'); gn.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
        g = A('ShaderNodeGroup'); g.node_tree = gn; L(s.outputs[0], g.inputs['Occlusion'])
    if nor: t = A('ShaderNodeTexImage'); t.image = nor; k = A('ShaderNodeNormalMap'); k.inputs[0].default_value = nstr; L(t.outputs[0], k.inputs[1]); L(k.outputs[0], p.inputs['Normal'])
    m.use_backface_culling = True; return m
def flat(mat, col, rough=.1, metal=0., alpha=1., emit=None, double=False):
    m = bpy.data.materials.get(mat) or bpy.data.materials.new(mat); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); out = nt.nodes.new('ShaderNodeOutputMaterial'); p = nt.nodes.new('ShaderNodeBsdfPrincipled'); nt.links.new(p.outputs[0], out.inputs[0])
    p.inputs['Base Color'].default_value = (*col, 1); p.inputs['Roughness'].default_value = rough; p.inputs['Metallic'].default_value = metal; p.inputs['Alpha'].default_value = alpha
    if emit: p.inputs['Emission Color'].default_value = (*emit, 1); p.inputs['Emission Strength'].default_value = 1
    m.use_backface_culling = not double
    if alpha < 1: m.surface_render_method = 'BLENDED'
    return m
def raster_text(txt, size, cx, cy, hgt, sx=1.):
    """antialiased coverage (row0 = bottom) of a glyph string from a system font, centred at cx,cy (px)"""
    import glob
    c = bpy.data.curves.new('t', 'FONT'); c.body = txt; fs = glob.glob('/usr/share/fonts/**/URWGothic-Demi.*', recursive=True)+['/usr/share/fonts/truetype/freefont/FreeSansBold.ttf']; 
    for f in fs:
        if f.endswith('.t1'): continue
        try: c.font = bpy.data.fonts.load(f); break
        except Exception: pass
    c.resolution_u = 16; o = bpy.data.objects.new('t', c); bpy.context.scene.collection.objects.link(o); bpy.context.view_layer.update(); me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o)
    me.calc_loop_triangles(); V = np.array([v.co[:2] for v in me.vertices]); mn, mx = V.min(0), V.max(0); k = hgt/(mx[1]-mn[1]); V = (V-(mn+mx)/2)*k*[sx, 1]+[cx, cy]; SS = 4; m = np.zeros((size*SS, size*SS), bool); V = V*SS
    for t in me.loop_triangles:
        a, b, c_ = (V[i] for i in t.vertices); x0, y0 = np.maximum(np.floor(np.minimum(np.minimum(a, b), c_)).astype(int), 0); x1, y1 = np.minimum(np.ceil(np.maximum(np.maximum(a, b), c_)).astype(int)+1, size*SS)
        if x1 <= x0 or y1 <= y0: continue
        Y, X = np.mgrid[y0:y1, x0:x1]+.5; e = lambda p, q: (q[0]-p[0])*(Y-p[1])-(q[1]-p[1])*(X-p[0]); w0, w1, w2 = e(a, b), e(b, c_), e(c_, a); m[y0:y1, x0:x1] |= ((w0 >= 0) & (w1 >= 0) & (w2 >= 0)) | ((w0 <= 0) & (w1 <= 0) & (w2 <= 0))
    return m.reshape(size, SS, size, SS).mean((1, 3)).astype(np.float32)
def empty(name, p, parent):
    e = bpy.data.objects.new(name, None); e.location = (p[0], -p[2], p[1]); e.empty_display_size = .01; bpy.context.scene.collection.objects.link(e); e.parent = parent; return e
def quantize(path):
    import subprocess
    t = path[:-4]+'.tmp.glb'; subprocess.run([f'{ROOT}/node_modules/.bin/gltf-transform', 'quantize', path, t, '--pattern', '{NORMAL,TEXCOORD_0}', '--quantize-normal', '12', '--quantize-texcoord', '14'], check=True); os.replace(t, path); log('quantized', os.path.getsize(path)//1024, 'KB')
def export(path, objs, q=80):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=False, export_image_format='WEBP', export_image_quality=q, export_animations=False, export_attributes=False, export_normals=True, export_tangents=False, export_extras=False)
    log('exported', path, os.path.getsize(path)//1024, 'KB'); quantize(path)
def reset(): bpy.ops.wm.read_factory_settings(use_empty=True); OBJS.clear(); setup_cycles()

def driver(DZ, H, SW, X, Y, SA):
    """bust with leather helmet + goggles; H head centre, SW steering wheel centre with X,Y in-plane axes and SA axis"""
    dy = H[1]-.1430
    tb = []
    for y, wx, wz, z in ((.060, .025, .015, -.004), (.078, .0275, .0165, -.003), (.094, .030, .0165, -.001), (.104, .0305, .0155, 0), (.1105, .0275, .0135, 0), (.1155, .0205, .0110, 0), (.119, .0135, .0090, 0), (.1225, .0100, .0084, .0), (.127, .0088, .0082, .0005)):
        a = np.linspace(0, 2*np.pi, 26, endpoint=False); tb.append(np.stack([wx*np.sign(np.cos(a))*np.abs(np.cos(a))**.85, 0*a+y+dy, DZ+z+wz*np.sin(a)], 1))
    add_grid('torso', np.stack(tb), 'parts', CLOTH, True)
    tube('collar', [(.0106*math.cos(t), .1225+dy+.0012*math.sin(t), DZ+.0004+.0100*math.sin(t)) for t in np.linspace(0, 2*np.pi, 24, endpoint=False)], .0024, 7, 'parts', RED, closed=True)
    def headpt(A, E, k=0.):   # azimuth 0 = forward, elevation
        d = np.stack([np.sin(A)*np.cos(E), np.sin(E), np.cos(A)*np.cos(E)], -1); r = np.array([.0163, .0205, .0188])
        jaw = ss(-.1, -1., d[..., 1]); r = r*np.stack([1-.22*jaw, 1-.02*jaw, 1-.04*jaw+.05*jaw*(d[..., 2] > 0)], -1)+k; p = d*r
        fr = np.exp(-(A/.17)**2); p[..., 2] += (k == 0)*fr*(.0046*np.exp(-((E+.17)/.17)**2)+.0016*np.exp(-((E+.52)/.07)**2)+.0012*np.exp(-((E+.66)/.06)**2)+.0022*np.exp(-((E+.98)/.13)**2)); return p
    A, E = np.meshgrid(np.linspace(-np.pi, np.pi, 32, endpoint=False), np.concatenate([[-np.pi/2, -1.25], np.linspace(-1.08, .45, 16), [.9, np.pi/2]])); add_grid('head', H+headpt(A, E), 'parts', SKIN, True)
    def brow(A): a = np.abs(A); return .40-1.28*ss(.62, 1.25, a)+.42*ss(1.7, 2.6, a)
    az = np.linspace(-np.pi, np.pi, 36, endpoint=False); T = np.linspace(0, 1, 9); A, Tm = np.meshgrid(az, T); E = brow(A)+(np.pi/2-brow(A))*Tm
    hel = H+headpt(A, E, .0017); edge_in = H+headpt(az, brow(az), .0002); add_grid('helmet', np.concatenate([edge_in[None], hel]), 'parts', LEATHER_DK, True); tube('helroll', H+headpt(az, brow(az), .0016), .0010, 6, 'parts', LEATHER, closed=True)
    for A0 in (0, np.pi/2*1.0, -np.pi/2): e = np.linspace(.42 if A0 == 0 else -.55, np.pi/2, 10); tube('seam', H+headpt(0*e+A0, e, .0019), .0006, 5, 'parts', LEATHER, cap=None)
    e = np.linspace(-.35, np.pi/2, 12); tube('seam', H+headpt(0*e+np.pi, e, .0019), .0006, 5, 'parts', LEATHER, cap=None)
    az2 = np.linspace(.52, 2*np.pi-.52, 34); az2 = np.where(az2 > np.pi, az2-2*np.pi, az2); st = H+headpt(az2, .17+.10*(np.abs(az2)/np.pi), .0026); tube('gstrap', st, .0006, 6, 'parts', BLACK, up=(0, 1, 0), ru=4.2, rb=1.3)
    for sx in (1, -1):
        c = H+np.array([sx*.0071, .0036, .0182]); ax = nrm([sx*.38, .02, 1]); lathe('gog', [(.0066, -.0036), (.0069, 0), (.0066, .0016), (.0057, .0020), (.0052, .0012)], c, ax, 22, 'chrome', BRASS, sx=1.05, sy=.9); lathe('goglens', [(0, .0024), (.0026, .0021), (.0045, .0014), (.0055, .0006)], c, ax, 18, 'parts', GOGGLE, sx=1.05, sy=.9, out=(0, 0, 1))
    tube('bridge', [H+[-.0022, .0040, .0202], H+[0, .0046, .0208], H+[.0022, .0040, .0202]], .0011, 6, 'chrome', BRASS)
    for sx in (1, -1):
        hnd = SW+X*(sx*.0165)+Y*.004-SA*(-.0008); pth = smooth_path([(sx*.0265, .1070+dy, DZ), (sx*.0335, .1010+dy, DZ+.012), (sx*.0315, .0945+dy, DZ+.028), (sx*.0240, .0985+dy, DZ+.041), hnd+[sx*.002, .001, -.004]], 16); tube('armd', pth, np.interp(np.linspace(0, 1, 16), [0, .2, .5, .85, 1], [.0085, .0086, .0072, .0052, .0050]), 11, 'parts', CLOTH)
        lathe('cuff', round_prof([(.0040, .0030), (.0062, .0022), (.0056, -.0050), (.0042, -.0056)], .0008), pth[-2], nrm(pth[-4]-pth[-1]), 14, 'parts', LEATHER); g = np.stack([hnd+[sx*.002, .001, -.003], hnd+[sx*.001, .0016, .0002], hnd+[-sx*.0006, .0006, .0034]]); tube('glove', smooth_path(g, 5), [.0044, .0050, .0052, .0048, .0036], 10, 'parts', LEATHER)
        for f in range(4): q = hnd+Y*(.0042-.0028*f); tube('finger', [q+[sx*.003, .0010, .003], q+[-sx*.0008, .0008, .0046], q-SA*.001+[-sx*.0034, .0002, .001]], .0015, 6, 'parts', LEATHER)
def place_wheel(wh, nm, sx, tx, z, R, s, wide, root):
    """copy of the master wheel (outer face +X) scaled, mirrored for the right side, origin on the hub"""
    m = wh.data.copy(); q = bpy.data.objects.new('wheel_'+nm, m); m.name = 'wheel_'+nm; bpy.context.scene.collection.objects.link(q); V = verts(q)*s*[wide, 1, 1]
    if sx < 0:
        V[:, 0] *= -1; bm = bmesh.new(); bm.from_mesh(m); bmesh.ops.reverse_faces(bm, faces=bm.faces); bm.to_mesh(m); bm.free()
    set_verts(q, V); q.location = (sx*tx, -z, R); q.parent = root; return q
# ------------------------------------------------------------------ preview renderer
def preview(glb, prefix, paint, samples=48, views=('f34', 'r34', 'side')):
    bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene; bpy.ops.import_scene.gltf(filepath=glb)
    p = bpy.data.materials.get('paint')
    if p:
        nt = p.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'); l = b.inputs['Base Color'].links; mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1; mx.inputs[7].default_value = (*lin(paint), 1)
        if l: nt.links.new(l[0].from_socket, mx.inputs[6])
        nt.links.new(mx.outputs[2], b.inputs['Base Color']); b.inputs['Coat Weight'].default_value = .8; b.inputs['Coat Roughness'].default_value = .06
    bpy.ops.mesh.primitive_plane_add(size=6); pl = bpy.context.object; m = bpy.data.materials.new('wood'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (.5, .5, .5); nt.links.new(tc.outputs['Object'], mp.inputs[0]); d = f'{ROOT}/public/assets/surfaces/smoked_walnut_veneer'
    for f in sorted(os.listdir(d)):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(f'{d}/{f}'); nt.links.new(mp.outputs[0], t.inputs[0])
        if f.startswith('diff'): nt.links.new(t.outputs[0], b.inputs['Base Color'])
        elif f.startswith('rough'): t.image.colorspace_settings.name = 'Non-Color'; nt.links.new(t.outputs[0], b.inputs['Roughness'])
        elif f.startswith('arm'): t.image.colorspace_settings.name = 'Non-Color'; sp = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(t.outputs[0], sp.inputs[0]); nt.links.new(sp.outputs[1], b.inputs['Roughness'])
    pl.data.materials.append(m)
    def area(loc, size, e, col, tgt=(0, 0, .05)):
        l = bpy.data.lights.new('a', 'AREA'); l.size = size; l.energy = e; l.color = col; o = bpy.data.objects.new('a', l); o.location = loc; o.rotation_euler = (Vector(tgt)-Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); s.collection.objects.link(o)
    area((.9, -.9, 1.5), .7, 16, (1, .74, .48)); area((-1.6, .5, .9), 1.2, 7, (.55, .7, 1)); area((.6, 1.6, .7), .5, 6, (1, .8, .6)); area((-.8, -1.7, .5), .5, 3, (1, .85, .7))
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.05, .045, .045, 1)
    setup_cycles(samples); s.cycles.use_denoising = True; s.cycles.use_adaptive_sampling = True; s.render.film_transparent = False; s.view_settings.view_transform = 'AgX'; s.view_settings.look = 'AgX - Medium High Contrast'; s.view_settings.exposure = .3; s.render.resolution_x = 960; s.render.resolution_y = 600; s.render.image_settings.file_format = 'JPEG'; s.render.image_settings.quality = 90
    V = dict(f34=((.66, -.92, .40), (0, 0, .055), 62), r34=((-.55, .88, .46), (0, .01, .055), 62), side=((1.35, 0, .16), (0, 0, .07), 62), front=((0.1, -1.2, .16), (0, 0, .07), 80), rear=((0, 1.15, .38), (0, 0, .06), 62), top=((0.01, .05, 1.5), (0, 0, .05), 66), cock=((.26, -.30, .33), (0, .04, .10), 60), nose=((.30, -.62, .16), (.02, -.2, .06), 62), wheel=((.52, -.36, .12), (.12, -.17, .055), 62), tail=((-.3, .62, .22), (0, .2, .07), 62))
    for v in views:
        loc, tgt, lens = V[v]; c = bpy.data.cameras.new(v); c.lens = lens; c.clip_start = .01; o = bpy.data.objects.new(v, c); o.location = loc; o.rotation_euler = (Vector(tgt)-Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); s.collection.objects.link(o); s.camera = o; s.render.filepath = f'{prefix}_{v}.jpg'; bpy.ops.render.render(write_still=True); log('rendered', v)
if __name__ == '__main__':
    a = sys.argv[sys.argv.index('--')+1:]; preview(a[0], a[1], a[2], int(a[3]) if len(a) > 3 else 48, a[4].split(',') if len(a) > 4 else ('f34', 'r34', 'side'))
