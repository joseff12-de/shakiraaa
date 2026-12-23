"""Heirloom: adapt the CC0 Khronos ToyCar.  blender -b --python tools/cars/heirloom.py"""
import bpy, sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common_c import *
import bmesh

SRC = '/home/murmur/ph/ToyCar.glb'
LEN, TARGET = .62, 43500
reset()
bpy.ops.import_scene.gltf(filepath=SRC, merge_vertices=True)
for o in list(bpy.data.objects):
    if o.name not in ('ToyCar', 'Glass'): bpy.data.objects.remove(o)
car, glass = bpy.data.objects['ToyCar'], bpy.data.objects['Glass']
for o in (car, glass):
    o.data.transform(o.matrix_world); o.matrix_world = Matrix()
P = np.array([v.co for v in car.data.vertices])
lo, hi = P.min(0), P.max(0)
s = LEN / (hi[1] - lo[1])
M = Matrix.Scale(s, 4) @ Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]))
for o in (car, glass): o.data.transform(M)

# --- split wheels: connected parts (welded by position) that sit inside a tyre's envelope
def parts(me):
    par = list(range(len(me.vertices))); d = {}
    def f(i):
        while par[i] != i: par[i] = par[par[i]]; i = par[i]
        return i
    for v in me.vertices:
        k = tuple(round(c, 5) for c in v.co)
        if k in d: par[v.index] = d[k]
        else: d[k] = v.index
    for e in me.edges:
        a, b = f(e.vertices[0]), f(e.vertices[1])
        if a != b: par[a] = b
    g = {}
    for v in me.vertices: g.setdefault(f(v.index), []).append(v.index)
    return list(g.values())

C = np.array([v.co for v in car.data.vertices])
pp = parts(car.data)
tyres = [p for p in pp if C[p, 2].min() < .002 and np.ptp(C[p, 2]) > .06 and np.ptp(C[p, 0]) < .08]
assert len(tyres) == 4, len(tyres)
wheels = {}
for t in tyres:
    c = (C[t].min(0) + C[t].max(0)) / 2; r = np.ptp(C[t, 2]) / 2
    wheels[('wheel_F' if c[1] < 0 else 'wheel_R') + ('L' if c[0] > 0 else 'R')] = (c, r)
tag = {}
for p in pp:
    q = C[p]; m = (q.min(0) + q.max(0)) / 2
    for n, (c, r) in wheels.items():
        if np.linalg.norm(m[1:] - c[1:]) < .3 * r and abs(m[0] - c[0]) < .06 and np.hypot(*(q[:, 1:] - c[1:]).T).max() < 1.03 * r:
            for i in p: tag[i] = n
print({n: (c.round(3), round(float(r), 3)) for n, (c, r) in wheels.items()}, 'tagged', len(tag))

def extract(names, newname):
    o = car.copy(); o.data = car.data.copy(); o.name = newname; bpy.context.scene.collection.objects.link(o)
    bm = bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if tag.get(v.index, 'body') != names], context='VERTS')
    bm.to_mesh(o.data); bm.free(); return o

obs = {n: extract(n, n) for n in ['body', *wheels]}
bpy.data.objects.remove(car)
total = sum(tris(o) for o in obs.values()) + tris(glass)

def decimate(o, ratio):
    """collapse decimate, then copy the original's shading normals back so it still reads smooth"""
    hi_ = o.copy(); hi_.data = o.data.copy(); bpy.context.scene.collection.objects.link(hi_)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
    if o.data.has_custom_normals: bpy.ops.mesh.customdata_custom_splitnormals_clear()
    m = o.modifiers.new('d', 'DECIMATE'); m.ratio = ratio; bpy.ops.object.modifier_apply(modifier='d')
    m = o.modifiers.new('n', 'DATA_TRANSFER'); m.object = hi_; m.use_loop_data = True; m.data_types_loops = {'CUSTOM_NORMAL'}; m.loop_mapping = 'POLYINTERP_LNORPROJ'
    bpy.ops.object.modifier_apply(modifier='n')
    bpy.data.objects.remove(hi_)

# the glass hugs its frame (keep it); wheels get a slightly larger share of the budget
gt = 1500; decimate(glass, gt / tris(glass))
wt = sum(tris(obs[n]) for n in wheels)
wr = .48; br = (TARGET - gt - wt * wr) / tris(obs['body'])
for n, o in obs.items(): decimate(o, br if n == 'body' else wr)

# --- materials
paint = obs['body'].data.materials[0]; paint.name = 'paint'
for n in paint.node_tree.nodes:                 # 1-channel PNGs cannot be written as WebP: promote to RGBA
    if n.type == 'TEX_IMAGE' and n.image and (n.image.channels < 3 or n.image.depth <= 16):
        a = n.image; px = np.empty(a.size[0] * a.size[1] * a.channels, np.float32); a.pixels.foreach_get(px)
        px = px.reshape(-1, a.channels)[:, :1]
        i = bpy.data.images.new(a.name + '_rgb', *a.size, alpha=False); i.colorspace_settings.name = a.colorspace_settings.name
        i.pixels.foreach_set(np.hstack([px, px, px, np.ones_like(px)]).ravel()); i.pack(); n.image = i
rub = paint.copy(); rub.name = 'wheel'          # same maps, no lacquer: tyres stay matt
b = next(n for n in rub.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
for i in ('Coat Weight', 'Coat Roughness'):
    for l in list(b.inputs[i].links): rub.node_tree.links.remove(l)
b.inputs['Coat Weight'].default_value = 0
for n in wheels: obs[n].data.materials[0] = rub
g = bpy.data.materials.new('glass'); g.use_nodes = True; b = g.node_tree.nodes['Principled BSDF']
b.inputs['Base Color'].default_value = (.05, .06, .06, 1); b.inputs['Roughness'].default_value = .04; b.inputs['Alpha'].default_value = .3
g.surface_render_method = 'BLENDED'; g.use_backface_culling = True
glass.data.materials.clear(); glass.data.materials.append(g)

# --- hierarchy
root = empty('heirloom', (0, 0, 0))
obs['body'].parent = root
for n, (c, r) in wheels.items():
    o = obs[n]; o.data.transform(Matrix.Translation(-Vector(c))); o.location = c; o.parent = root
glass.name = 'body_glass'; glass.parent = obs['body']
B = np.array([v.co for v in obs['body'].data.vertices])
for n, x, y, z in [('head_L', .116, B[:, 1].min(), .088), ('tail_L', .122, B[:, 1].max(), .091), ('exhaust_L', .07, B[:, 1].max(), .03)]:
    empty(n, (x, y, z), root); empty(n[:-1] + 'R', (-x, y, z), root)
report()
export(os.path.join(OUT, 'heirloom.glb'), 86)
pack(os.path.join(OUT, 'heirloom.glb'))
