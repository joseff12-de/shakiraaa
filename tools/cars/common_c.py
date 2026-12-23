"""Shared helpers for heirloom.py / brute.py.  Preview:
tools/heavy.sh blender blender -b --python tools/cars/common_c.py -- preview <id> [#paint] [views] [samples]"""
import bpy, sys, os, math, re
import numpy as np
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.path.join(ROOT, 'public/assets/cars')
PREV = os.path.join(ROOT, 'art/previews')
SURF = os.path.join(ROOT, 'public/assets/surfaces')
HDRI = '/home/murmur/ph/hdri'


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def empty(name, loc, parent=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = .02
    bpy.context.scene.collection.objects.link(e)
    e.location = loc
    if parent: e.parent = parent
    return e


def export(path, quality=88):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_image_format='WEBP', export_image_quality=quality,
                              export_yup=True, export_apply=True, export_animations=False, export_cameras=False, export_lights=False,
                              export_tangents=False, export_vertex_color='ACTIVE', export_all_vertex_colors=False, use_selection=False)
    print('EXPORTED', path, round(os.path.getsize(path) / 1e6, 3), 'MB')


def pack(path):
    """KHR_mesh_quantization (native in three.js): int16 normals, uint8 colours, uint16 UVs when inside 0..1; drops UVs of untextured primitives."""
    import json, struct
    d = open(path, 'rb').read(); n = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + n]); B = d[28 + n:]
    acc, bv = j['accessors'], j['bufferViews']
    CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
    NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
    def get(i):
        a = acc[i]; v = bv[a['bufferView']]; c = NC[a['type']]
        x = np.frombuffer(B, CT[a['componentType']], a['count'] * c, v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, c)
        if a.get('normalized'): x = x.astype(np.float32) / np.iinfo(CT[a['componentType']]).max
        return x
    nb, nv, na, cache = bytearray(), [], [], {}
    def put(raw, target=None, stride=None):
        while len(nb) % 4: nb.append(0)
        v = {'buffer': 0, 'byteOffset': len(nb), 'byteLength': len(raw)}
        if target: v['target'] = target
        if stride: v['byteStride'] = stride
        nb.extend(raw); nv.append(v); return len(nv) - 1
    def conv(i, kind):
        if (i, kind) in cache: return cache[i, kind]
        x = get(i); a = {'count': len(x), 'type': acc[i]['type']}
        def pad(y, w): return np.hstack([y, np.zeros((len(y), w - y.shape[1]), y.dtype)]).tobytes()
        if kind == 'NORMAL':
            a.update(componentType=5122, normalized=True); v = put(pad(np.round(np.clip(x, -1, 1) * 32767).astype(np.int16), 4), 34962, 8)
        elif kind == 'COLOR_0':
            x = x[:, :3]; a.update(componentType=5121, normalized=True, type='VEC3'); v = put(pad(np.round(np.clip(x, 0, 1) * 255).astype(np.uint8), 4), 34962, 4)
        elif kind == 'TEXCOORD_0' and x.min() >= 0 and x.max() <= 1:
            a.update(componentType=5123, normalized=True); v = put(np.round(x * 65535).astype(np.uint16).tobytes(), 34962, 4)
        elif kind == 'IDX':
            t = np.uint16 if x.max() < 65535 else np.uint32; a.update(componentType=5123 if t is np.uint16 else 5125); v = put(x.astype(t).tobytes(), 34963)
        else:
            a.update(componentType=5126); v = put(x.astype(np.float32).tobytes(), 34962, x.shape[1] * 4)
            if kind == 'POSITION': a.update(min=x.min(0).tolist(), max=x.max(0).tolist())
        a['bufferView'] = v; na.append(a); cache[i, kind] = len(na) - 1; return cache[i, kind]
    for m in j['meshes']:
        for p in m['primitives']:
            mat = j['materials'][p['material']] if 'material' in p else {}
            at = {k: v for k, v in p['attributes'].items() if k in ('POSITION', 'NORMAL', 'COLOR_0') or (k == 'TEXCOORD_0' and 'Texture' in json.dumps(mat))}
            p['attributes'] = {k: conv(v, k) for k, v in at.items()}; p['indices'] = conv(p['indices'], 'IDX')
    for im in j.get('images', []):
        v = bv[im['bufferView']]; im['bufferView'] = put(B[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']])
    while len(nb) % 4: nb.append(0)
    j['accessors'], j['bufferViews'], j['buffers'] = na, nv, [{'byteLength': len(nb)}]
    for k in ('extensionsUsed', 'extensionsRequired'): j[k] = sorted({*j.get(k, []), 'KHR_mesh_quantization'})
    t = json.dumps(j, separators=(',', ':')).encode(); t += b' ' * (-len(t) % 4)
    open(path, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(t) + len(nb)) + struct.pack('<II', len(t), 0x4E4F534A) + t + struct.pack('<II', len(nb), 0x4E4942) + bytes(nb))
    print('PACKED', path, round(os.path.getsize(path) / 1e6, 3), 'MB')


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c]


def report():
    tot = 0
    for o in bpy.data.objects:
        n = tris(o) if o.type == 'MESH' else 0
        tot += n
        print('NODE', o.name, o.type, 'parent', o.parent and o.parent.name, 'loc', [round(x, 4) for x in o.location], 'tris', n, [m.name for m in o.data.materials] if o.type == 'MESH' else '')
    ms = [o for o in bpy.data.objects if o.type == 'MESH']
    bpy.context.view_layer.update()
    P = np.array([o.matrix_world @ Vector(c) for o in ms for c in o.bound_box])
    print('TOTAL', tot, 'bbox', P.min(0).round(4), P.max(0).round(4))


def preview(cid, paint='#ffffff', views=('front', 'rear', 'side'), samples=48, res=900):
    reset()
    bpy.ops.import_scene.gltf(filepath=os.path.join(OUT, cid + '.glb'))
    report()
    sc = bpy.context.scene
    for m in bpy.data.materials:
        if not m.use_nodes: continue
        nt = m.node_tree
        b = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if not b: continue
        if m.name.startswith('paint'):
            s = b.inputs['Base Color']
            mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'; mix.inputs[0].default_value = 1
            mix.inputs[7].default_value = (*srgb(paint), 1)
            if s.is_linked: nt.links.new(s.links[0].from_socket, mix.inputs[6])
            else: mix.inputs[6].default_value = s.default_value
            nt.links.new(mix.outputs[2], s)
            if not b.inputs['Coat Weight'].is_linked: b.inputs['Coat Weight'].default_value = .8; b.inputs['Coat Roughness'].default_value = .06
        if m.name.startswith(('chrome',)) and os.environ.get('CLAY'): b.inputs['Metallic'].default_value = 0
    # wood plane
    bpy.ops.mesh.primitive_plane_add(size=6)
    pl = bpy.context.object
    m = bpy.data.materials.new('floor'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    d = os.path.join(SURF, 'smoked_walnut_veneer')
    tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (2, 2, 2)
    nt.links.new(tc.outputs['UV'], mp.inputs[0])
    for f in os.listdir(d):
        if f.startswith('diff'):
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(os.path.join(d, f)); nt.links.new(mp.outputs[0], t.inputs[0]); nt.links.new(t.outputs[0], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = .38
    pl.data.materials.append(m)
    # light
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; nt = w.node_tree
    e = nt.nodes.new('ShaderNodeTexEnvironment'); e.image = bpy.data.images.load(HDRI + '/artist_workshop.hdr'); nt.links.new(e.outputs[0], nt.nodes['Background'].inputs[0])
    nt.nodes['Background'].inputs[1].default_value = .35
    for loc, en, size, col in [((1.1, -.9, 1.5), 16, .6, (1, .78, .52)), ((-1.4, 1.0, 1.0), 5, .8, (.6, .75, 1))]:
        l = bpy.data.lights.new('a', 'AREA'); l.energy = en; l.size = size; l.color = col
        lo = bpy.data.objects.new('a', l); lo.location = loc; sc.collection.objects.link(lo)
        lo.rotation_euler = (-Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.clip_start = .01
    sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 8; sc.render.resolution_x = res; sc.render.resolution_y = int(res * .625)
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; sc.view_settings.exposure = .35
    sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 90
    V = {'front': ((.62, -.95, .42), (0, -.01, .085), 60), 'rear': ((-.62, .98, .46), (0, .01, .08), 60), 'side': ((1.25, -.03, .2), (0, 0, .095), 62),
         'chase': ((0, .95, .33), (0, 0, .08), 60), 'top': ((.35, -.3, 1.05), (0, 0, .05), 60), 'low': ((-.4, -.75, .1), (0, -.05, .1), 60),
         'close': ((.42, -.55, .3), (.02, -.12, .1), 70), 'crear': ((.32, .62, .24), (0, .15, .08), 60), 'door': ((.75, .12, .22), (.1, .02, .12), 75)}
    for v in views:
        p, t, lens = V[v]
        cam.location = p; cam.rotation_euler = (Vector(t) - Vector(p)).to_track_quat('-Z', 'Y').to_euler(); cam.data.lens = lens
        sc.render.filepath = f'{PREV}/{cid}_{v}.jpg' if v in ('front', 'rear', 'side', 'chase') else f'/home/murmur/scratch/cars-c/{cid}_{v}.jpg'
        bpy.ops.render.render(write_still=True)


if __name__ == '__main__' and '--' in sys.argv:
    a = sys.argv[sys.argv.index('--') + 1:]
    if a and a[0] == 'preview':
        preview(a[1], a[2] if len(a) > 2 else '#ffffff', a[3].split(',') if len(a) > 3 else ('front', 'rear', 'side'), int(a[4]) if len(a) > 4 else 48)
