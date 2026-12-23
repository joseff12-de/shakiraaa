"""Cycles preview + lightmap/vertex-irradiance baker for SMALL HOURS tracks.

  tools/heavy.sh blender blender -b --python tools/bake.py -- <id> --preview [--cam x,y,z,tx,ty,tz,fov] [--chase S] [--out f.jpg]
  tools/heavy.sh blender blender -b --python tools/bake.py -- <id> --bake [--spp 160] [--tw 2560]
  common: [--json path] (instead of src/data/tracks/<id>.json)

Coordinates: everything on the command line / in the JSON is three.js space (Y up, u = 10 cm, fov = vertical degrees).
Blender space = C * three with C: (x, y, z) -> (x, -z, y).
Prop transform (identical in game, sim and bake):   object.quaternion = qY(rotY) * qEulerXYZ(rot);  object.position = pos;  object.scale = scale
i.e. `rot` (three Euler order 'XYZ' = Rx*Ry*Rz) is applied first, then the yaw.
env.rotY = scene.environmentRotation.y = scene.backgroundRotation.y (degrees -> radians).
Light units (three -> Cycles): spot/point power = 4*pi*candela; sun strength = intensity; area power = radiance*pi*area.
Spot penumbra -> blend = (cos(a(1-p)) - cos a)/(1 - cos a) which reproduces three's smoothstep exactly.
Gobo: mask on the plane through `target` perpendicular to the light axis (see GOBO below), light local axes = three lookAt axes.

BAKE OUTPUT  public/assets/baked/<id>/
  table.webp  lightmap of the table top. u = (x + w/2)/w, v = (z + d/2)/d, image row 0 = v 0 (texture.flipY = false).
  props.bin   Uint8 RGBA per vertex (A = 255), concatenated.
  bake.json   { version, layout (sha1 of table+props+lights), range, gamma: 2, table: {file, w, h, range}, props: [ {asset, meshes: [ {offset, count} ]} ], propsRange }
     DECODE:  value = R * rgb^2      with rgb in 0..1 (raw bytes, NoColorSpace) and R = table.range for the lightmap, propsRange for props.bin.
              value = irradiance/pi in scene-linear light => outgoing diffuse radiance = albedo * value  (no extra 1/pi, no colour-space conversion).
     props[i] matches def.props[i]; meshes[k] = k-th THREE.Mesh met by gltf.scene.traverse() (GLTFLoader makes one Mesh per primitive);
     offset/count are in VERTICES (byte offset = offset*4) in POSITION accessor order.
  Contents: key light bounce only (its direct part is realtime), fills + env direct + bounce, contact AO. Dynamics, ramps, cars, tape are not in it.
"""
import bpy, sys, os, hashlib, json, math, struct, subprocess, time
import numpy as np
from mathutils import Matrix, Vector, Quaternion, Euler
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE); sys.dont_write_bytecode = True
import check_track as CT
A = os.path.join(ROOT, 'public/assets'); T0 = time.time()
C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1))); CI = C.inverted()
FLOOR_Y = -7.4
GOBO = {  # opening width x height in u on the target plane, mullion width, columns, rows
    'window': dict(w=15.0, h=20.0, bar=0.7, cols=2, rows=3), 'blinds': dict(w=17.0, h=20.0, bar=0.55, cols=1, rows=16)}
def log(*a): print(f'[bake {time.time()-T0:6.1f}s]', *a, flush=True)

# ---------------- args ----------------
av = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
opt = {}; pos = []
while av:
    a = av.pop(0)
    if a in ('--json', '--cam', '--chase', '--out', '--spp', '--tw', '--res', '--pspp'): opt[a[2:]] = av.pop(0)
    elif a.startswith('--'): opt[a[2:]] = True
    else: pos.append(a)
TID = pos[0]
T = json.load(open(opt.get('json') or os.path.join(ROOT, 'src/data/tracks', TID+'.json')))
BAKE = 'bake' in opt

# ---------------- helpers ----------------
def hexlin(h):
    h = h.lstrip('#'); h = ''.join(c*2 for c in h) if len(h) == 3 else h
    return tuple((c/12.92 if c <= .04045 else ((c+.055)/1.055)**2.4) for c in (int(h[i:i+2], 16)/255 for i in (0, 2, 4)))
def prop_matrix(p):
    q = Quaternion((0, 1, 0), math.radians(p.get('rotY') or 0)).to_matrix() @ rot_xyz(p.get('rot')); s = p.get('scale') or 1
    return Matrix.Translation(p['pos']) @ (q*s).to_4x4()
def rot_xyz(r):
    x, y, z = [math.radians(a) for a in (r or (0, 0, 0))]
    return Matrix.Rotation(x, 3, 'X') @ Matrix.Rotation(y, 3, 'Y') @ Matrix.Rotation(z, 3, 'Z')
def look_at(p, t):
    """three.js light/camera lookAt basis (columns x, y, z), looks along -z."""
    z = Vector(p)-Vector(t); z = z.normalized() if z.length > 1e-9 else Vector((0, 0, 1)); up = Vector((0, 1, 0)); x = up.cross(z)
    if x.length < 1e-7: z.z += 1e-4; z.normalize(); x = up.cross(z)
    x.normalize(); y = z.cross(x); return Matrix((x, y, z)).transposed()
def b(v): return Vector((v[0], -v[2], v[1]))
def mesh_obj(name, verts, faces, uvs=None, mat=None, smooth=False):
    """verts in three space"""
    m = bpy.data.meshes.new(name); m.from_pydata([b(v) for v in verts], [], faces)
    if uvs:
        l = m.uv_layers.new(name='UVMap'); idx = np.empty(len(m.loops), int); m.loops.foreach_get('vertex_index', idx); l.data.foreach_set('uv', np.asarray(uvs, np.float32)[idx].ravel())
    if mat: m.materials.append(mat)
    if smooth: m.shade_smooth()
    m.update(); o = bpy.data.objects.new(name, m); S.collection.objects.link(o); return o
def nodes(mat):
    mat.use_nodes = True; nt = mat.node_tree; nt.nodes.clear(); return nt, nt.nodes.new('ShaderNodeOutputMaterial')
def flat_mat(name, col, rough=.6):
    m = bpy.data.materials.new(name); nt, out = nodes(m); p = nt.nodes.new('ShaderNodeBsdfPrincipled'); p.inputs['Base Color'].default_value = (*col, 1); p.inputs['Roughness'].default_value = rough
    nt.links.new(p.outputs[0], out.inputs[0]); return m
def surface_mat(name, dim=1.0):
    d = os.path.join(A, 'surfaces', name); m = bpy.data.materials.new('surf_'+name); nt, out = nodes(m); N = nt.nodes.new; L = nt.links.new
    def img(f, cs):
        n = N('ShaderNodeTexImage'); n.image = bpy.data.images.load(os.path.join(d, f), check_existing=True); n.image.colorspace_settings.name = cs; return n
    col = img('diff.webp', 'sRGB'); csock = col.outputs[0]
    if dim != 1.0:
        mx = N('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1; mx.inputs[7].default_value = (dim, dim, dim, 1); L(csock, mx.inputs[6]); csock = mx.outputs[2]
    if BAKE:
        p = N('ShaderNodeBsdfDiffuse'); L(csock, p.inputs[0])
    else:
        p = N('ShaderNodeBsdfPrincipled'); L(csock, p.inputs['Base Color']); nm = N('ShaderNodeNormalMap'); nm.inputs[0].default_value = .8; L(img('nor.webp', 'Non-Color').outputs[0], nm.inputs[1]); L(nm.outputs[0], p.inputs['Normal'])
        if os.path.exists(os.path.join(d, 'rough.webp')): L(img('rough.webp', 'Non-Color').outputs[0], p.inputs['Roughness'])
        else:
            sp = N('ShaderNodeSeparateColor'); L(img('arm.webp', 'Non-Color').outputs[0], sp.inputs[0]); L(sp.outputs[1], p.inputs['Roughness'])
    L(p.outputs[0], out.inputs[0]); return m

# ---------------- scene ----------------
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene
S.render.engine = 'CYCLES'; cy = S.cycles; cy.device = 'CPU'; S.render.threads_mode = 'AUTO'
cy.caustics_reflective = cy.caustics_refractive = False; cy.blur_glossy = 1.0; cy.max_bounces = 5; cy.diffuse_bounces = 4; cy.glossy_bounces = 2; cy.transmission_bounces = 4; cy.transparent_max_bounces = 8
cy.sample_clamp_indirect = 6; cy.use_auto_tile = False; cy.use_adaptive_sampling = not BAKE; S.render.use_persistent_data = False
W, D, TH = T['table']['w'], T['table']['d'], T['table']['thick']

def build_table():
    r = min(.14, TH*.4); n = 5; prof = [(r*(1-math.sin(a)), -r*(1-math.cos(a))) for a in [math.pi/2*i/n for i in range(n+1)]][::-1]  # (inset, y): from side to top
    prof = [(0, -TH)]+prof; tile = T['table']['tile']; V = []; UV = []; F = []
    for inset, y in prof:
        for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1)): V.append((sx*(W/2-inset), y, sz*(D/2-inset)))
    k = len(prof); drop = lambda v: v[1]*1.0
    UV = [((x+W/2+(drop((x, y, z)) if abs(x) > abs(z)*W/D else 0))/tile, (z+D/2+drop((x, y, z)))/tile) for x, y, z in V]
    for i in range(k-1):
        for j in range(4): q = (j+1) % 4; F.append((i*4+j, (i+1)*4+j, (i+1)*4+q, i*4+q))
    F.append(tuple((k-1)*4+j for j in (3, 2, 1, 0))); F.append((0, 1, 2, 3))
    o = mesh_obj('table', V, F, UV, surface_mat(T['table']['surface']))
    import bmesh
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free()
    return o
def build_room():
    e = 70; mesh_obj('floor', [(-e, FLOOR_Y, -e), (e, FLOOR_Y, -e), (e, FLOOR_Y, e), (-e, FLOOR_Y, e)], [(3, 2, 1, 0)], [(0, 0), (12, 0), (12, 12), (0, 12)], surface_mat('old_wooden_floor_01', .45))

CLEAR = ('alarm_clock_01_Glass',)   # blended glass that must not cast a shadow in the bake
def simplify(mat):
    """bake: diffuse-only copy (fast, no fireflies); glass -> transparent"""
    if mat.get('_s'): return
    mat['_s'] = 1
    if 'flame' in mat.name: return
    nt = mat.node_tree; p = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None); out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output)
    if not p: return
    if mat.name.startswith(CLEAR): nt.links.new(nt.nodes.new('ShaderNodeBsdfTransparent').outputs[0], out.inputs[0]); log('clear glass:', mat.name); return
    bc = p.inputs['Base Color']; em = p.inputs['Emission Strength'].default_value if p.inputs['Emission Strength'].default_value > 0 and (p.inputs['Emission Color'].is_linked or sum(p.inputs['Emission Color'].default_value[:3]) > 0) else 0
    if p.inputs['Transmission Weight'].default_value > .5:
        n = nt.nodes.new('ShaderNodeBsdfTransparent'); n.inputs[0].default_value = (.85, .85, .85, 1)
    else:
        n = nt.nodes.new('ShaderNodeBsdfDiffuse')
        if bc.is_linked: nt.links.new(bc.links[0].from_socket, n.inputs[0])
        else: n.inputs[0].default_value = bc.default_value
    res = n.outputs[0]; al = p.inputs['Alpha']
    if al.is_linked:
        t = nt.nodes.new('ShaderNodeBsdfTransparent'); mx = nt.nodes.new('ShaderNodeMixShader'); nt.links.new(al.links[0].from_socket, mx.inputs[0]); nt.links.new(t.outputs[0], mx.inputs[1]); nt.links.new(res, mx.inputs[2]); res = mx.outputs[0]
    if em and p.inputs['Emission Color'].is_linked:
        e = nt.nodes.new('ShaderNodeEmission'); nt.links.new(p.inputs['Emission Color'].links[0].from_socket, e.inputs[0]); e.inputs[1].default_value = em; ad = nt.nodes.new('ShaderNodeAddShader'); nt.links.new(res, ad.inputs[0]); nt.links.new(e.outputs[0], ad.inputs[1]); res = ad.outputs[0]
    nt.links.new(res, out.inputs[0])

def flame(mat):
    """candle flame cards: additive glow in the preview, nothing at all in the bake (the light itself is a fill)"""
    mat['_f'] = 1; nt = mat.node_tree; im = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None); src = im.inputs['Emission Color'].links[0].from_socket if im and im.inputs['Emission Color'].is_linked else None
    out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'); t = nt.nodes.new('ShaderNodeBsdfTransparent'); res = t.outputs[0]
    if src and not BAKE:
        e = nt.nodes.new('ShaderNodeEmission'); e.inputs[1].default_value = 6; nt.links.new(src, e.inputs[0]); lp = nt.nodes.new('ShaderNodeLightPath'); mu = nt.nodes.new('ShaderNodeMath'); mu.operation = 'MULTIPLY'; mu.inputs[1].default_value = 6; nt.links.new(lp.outputs['Is Camera Ray'], mu.inputs[0]); nt.links.new(mu.outputs[0], e.inputs[1])
        ad = nt.nodes.new('ShaderNodeAddShader'); nt.links.new(res, ad.inputs[0]); nt.links.new(e.outputs[0], ad.inputs[1]); res = ad.outputs[0]
    nt.links.new(res, out.inputs[0])

lib = {}
def asset(name, folder='props'):
    if name in lib: return lib[name]
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=os.path.join(A, folder, name+'.glb'), merge_vertices=False)
    bpy.context.view_layer.update(); new = [o for o in bpy.data.objects if o not in before]; r = [(o.data, o.matrix_world.copy()) for o in new if o.type == 'MESH']
    for o in new: bpy.data.objects.remove(o)
    for m, _ in r:
        for mt in m.materials:
            if mt and 'flame' in mt.name and not mt.get('_f'): flame(mt)
    if BAKE:
        for m, _ in r:
            for mt in m.materials:
                if mt: simplify(mt)
    lib[name] = r; return r
def place(name, M, tag, folder='props'):
    for m, mw in asset(name, folder):
        o = bpy.data.objects.new(tag, m); S.collection.objects.link(o); o.matrix_world = C @ M @ CI @ mw

def add_light(L, name, key=False):
    t = L['type']; ld = bpy.data.lights.new(name, {'spot': 'SPOT', 'point': 'POINT', 'sun': 'SUN', 'area': 'AREA'}[t]); I = L['intensity']; ld.color = hexlin(L['color']); p = Vector(L['pos']); tgt = Vector(L.get('target') or (0, 0, 0)); gob = L.get('gobo'); dist = max(1e-3, (p-tgt).length)
    if t == 'sun' and gob:      # a far spot = sun with a projectable mask
        ld = bpy.data.lights.new(name, 'SPOT'); ld.color = hexlin(L['color']); d = (p-tgt).normalized(); dist = 200.0; p = tgt+d*dist; ld.energy = 4*math.pi*I*dist*dist; ld.spot_size = math.radians(14); ld.spot_blend = 0; ld.shadow_soft_size = .9
    elif t in ('spot', 'point'):
        ld.energy = 4*math.pi*I; ld.shadow_soft_size = .22 if t == 'spot' else .35
        if t == 'spot':
            a = math.radians(L.get('angle') or 45); pn = L.get('penumbra') or 0; ld.spot_size = min(math.pi, 2*a); ld.spot_blend = max(0, min(1, (math.cos(a*(1-pn))-math.cos(a))/(1-math.cos(a))))
    elif t == 'sun': ld.energy = I; ld.angle = math.radians(1.2)
    elif t == 'area':
        w, h = L.get('size') or (2, 2); ld.shape = 'RECTANGLE'; ld.size = w; ld.size_y = h; ld.energy = I*math.pi*w*h
    if gob: gobo_nodes(ld, GOBO[gob], dist)
    o = bpy.data.objects.new(name, ld); S.collection.objects.link(o); R = look_at(p, tgt); o.matrix_world = Matrix.Translation(b(p)) @ (C.to_3x3() @ R).to_4x4()
    return o
def gobo_nodes(ld, g, dist):
    ld.use_nodes = True; nt = ld.node_tree; N = nt.nodes.new; K = nt.links.new; em = next(n for n in nt.nodes if n.type == 'EMISSION')
    tc = N('ShaderNodeTexCoord'); sep = N('ShaderNodeSeparateXYZ'); K(tc.outputs['Normal'], sep.inputs[0])
    def M(op, a, bb=None, c=None):
        n = N('ShaderNodeMath'); n.operation = op
        for i, v in enumerate((a, bb, c)):
            if v is None: continue
            if isinstance(v, (int, float)): n.inputs[i].default_value = v
            else: K(v, n.inputs[i])
        return n.outputs[0]
    z = M('ABSOLUTE', sep.outputs[2]); x = M('MULTIPLY', M('DIVIDE', sep.outputs[0], z), dist); y = M('MULTIPLY', M('DIVIDE', sep.outputs[1], z), dist)
    def axis(v, size, n):  # 1 inside the panes
        q = M('ADD', M('DIVIDE', v, size), .5); ins = M('MULTIPLY', M('GREATER_THAN', q, 0), M('LESS_THAN', q, 1)); f = M('FRACT', M('MULTIPLY', q, n)); e = M('MULTIPLY', M('ABSOLUTE', M('SUBTRACT', f, .5)), size/n)
        return M('MULTIPLY', ins, M('LESS_THAN', e, size/n/2-g['bar']/2))
    K(M('MULTIPLY', axis(x, g['w'], g['cols']), axis(y, g['h'], g['rows'])), em.inputs['Strength'])

def build_world():
    e = T['lights']['env']; w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; nt = w.node_tree; nt.nodes.clear(); N = nt.nodes.new; K = nt.links.new
    out = N('ShaderNodeOutputWorld'); f = os.path.join(A, 'env', e['file'])
    if not os.path.exists(f): f = '/home/murmur/ph/hdri/'+os.path.basename(e['file'])
    im = N('ShaderNodeTexEnvironment'); im.image = bpy.data.images.load(f); mp = N('ShaderNodeMapping'); mp.inputs['Rotation'].default_value = (0, 0, -math.radians(e.get('rotY') or 0)); tc = N('ShaderNodeTexCoord'); K(tc.outputs['Generated'], mp.inputs[0]); K(mp.outputs[0], im.inputs[0])
    bg = N('ShaderNodeBackground'); K(im.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = e['intensity']; bc = N('ShaderNodeBackground'); K(im.outputs[0], bc.inputs[0]); bc.inputs[1].default_value = e.get('background', e['intensity'])
    lp = N('ShaderNodeLightPath'); mx = N('ShaderNodeMixShader'); K(lp.outputs['Is Camera Ray'], mx.inputs[0]); K(bg.outputs[0], mx.inputs[1]); K(bc.outputs[0], mx.inputs[2]); K(mx.outputs[0], out.inputs[0])
    w.cycles.sampling_method = 'MANUAL'; w.cycles.sample_map_resolution = 512

# ---------------- preview extras ----------------
def build_road_marks():
    CL, L = CT.resample(CT.catmull([tuple(p) for p in T['road']['points']]), .12); n = len(CL); hw = T['road']['width']/2; V = []; F = []; tp = T['road'].get('tape', ''); col = hexlin(tp) if tp.startswith('#') else (.72, .6, .38); mt = flat_mat('tape', col, .75)
    for sd in (-1, 1):
        o = len(V)
        for i in range(n):
            a, c = CL[i-1], CL[(i+1) % n]; tx, tz = c[0]-a[0], c[1]-a[1]; l = math.hypot(tx, tz) or 1; nx, nz = tz/l, -tx/l
            for q in (hw-.07, hw+.07): V.append((CL[i][0]+nx*q*sd, .006, CL[i][1]+nz*q*sd))
        for i in range(n): j = (i+1) % n; F.append((o+i*2, o+i*2+1, o+j*2+1, o+j*2) if sd > 0 else (o+i*2+1, o+i*2, o+j*2, o+j*2+1))
    mesh_obj('tape', V, F, None, mt); a, c = CL[0], CL[1]; h = math.degrees(math.atan2(c[0]-a[0], c[1]-a[1])); mesh_obj('start', [(x, .007, z) for x, z in CT.rect(a, h, hw*2, .16)], [(0, 1, 2, 3)], None, flat_mat('start', (.55, .03, .03)))
    wood = flat_mat('ramp', (.45, .28, .13), .5)
    for r in T.get('ramps', []):
        q = CT.rect(r['pos'], r['rotY'], r['width'], r['length']); hh = r['height']; mesh_obj('ramp', [(*(q[0][0], .004, q[0][1]),), (q[1][0], .004, q[1][1]), (q[2][0], hh, q[2][1]), (q[3][0], hh, q[3][1]), (q[2][0], 0, q[2][1]), (q[3][0], 0, q[3][1])], [(3, 2, 1, 0), (5, 4, 2, 3), (1, 2, 4), (0, 5, 3), (0, 1, 4, 5)], None, wood)
    for bp in T.get('boosts', []): mesh_obj('boost', [(x, .008, z) for x, z in CT.rect(bp['pos'], bp['rotY'], .7, .9)], [(0, 1, 2, 3)], None, flat_mat('boost', (.05, .4, .5), .3))
    for d in T.get('dynamics', []): place(d['asset'], prop_matrix(d), 'dyn')
    return CL, L

def preview():
    CL, L = build_road_marks(); cam = bpy.data.cameras.new('c'); o = bpy.data.objects.new('c', cam); S.collection.objects.link(o); S.camera = o; suffix = '_preview'
    if 'cam' in opt: v = [float(x) for x in opt['cam'].split(',')]; p, t, fov = v[:3], v[3:6], (v[6] if len(v) > 6 else 40)
    elif 'chase' in opt:
        s = float(opt['chase']) if opt['chase'] is not True else 0; at = lambda q: CL[int((q % L)/L*len(CL)) % len(CL)]; a, c, f = at(s), at(s+.4), at(s+3.2); h = math.atan2(c[0]-a[0], c[1]-a[1]); p = (a[0]-math.sin(h)*1.9, .85, a[1]-math.cos(h)*1.9); t = (f[0]*.7+a[0]*.3, .2, f[1]*.7+a[1]*.3); fov = 52; suffix = '_chase'
        cars = [c for c in os.listdir(os.path.join(A, 'cars')) if c.endswith('.glb')]
        if cars: place(sorted(cars)[0][:-4], Matrix.Translation((a[0], 0, a[1])) @ Matrix.Rotation(h, 4, 'Y'), 'car', 'cars')
        cam.dof.use_dof = True; cam.dof.focus_distance = (Vector(p)-Vector((a[0], .2, a[1]))).length; cam.lens_unit = 'FOV'; cam.dof.aperture_fstop = 9
    else: p, t, fov = (W*.30, 9.5, D*1.02), (W*.02, 0, D*.03), 44
    cam.sensor_fit = 'VERTICAL'; cam.angle_y = math.radians(fov); cam.clip_start = .02; cam.clip_end = 500
    if 'chase' in opt: cam.dof.aperture_fstop = cam.lens/1000/.10  # aperture ~0.1 u
    o.matrix_world = Matrix.Translation(b(p)) @ (C.to_3x3() @ look_at(p, t)).to_4x4()
    rx, ry = [int(x) for x in opt.get('res', '960x540').split('x')]; S.render.resolution_x, S.render.resolution_y, S.render.resolution_percentage = rx, ry, 100
    cy.samples = int(opt.get('spp', 64)); cy.use_denoising = True; cy.denoiser = 'OPENIMAGEDENOISE'; cy.adaptive_threshold = .03
    S.view_settings.view_transform = 'AgX'; S.view_settings.look = 'AgX - Medium High Contrast'; S.view_settings.exposure = math.log2(max(1e-3, T['grade'].get('exposure', 1)))
    out = opt.get('out') or os.path.join(ROOT, 'art/tmp', TID+suffix+'.jpg'); os.makedirs(os.path.dirname(out), exist_ok=True)
    S.render.image_settings.file_format = 'JPEG'; S.render.image_settings.quality = 90; S.render.filepath = out; log('render'); bpy.ops.render.render(write_still=True); log('preview ->', out)

# ---------------- bake ----------------
def glb_meshes(name):
    """[(pos Nx3, nrm Nx3, tris Mx3)] per primitive in GLTFLoader traverse order, node transforms applied, three space"""
    raw = open(os.path.join(A, 'props', name+'.glb'), 'rb').read(); jl = struct.unpack_from('<I', raw, 12)[0]; j = json.loads(raw[20:20+jl]); base = 28+jl; res = []
    def acc(i):
        a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]; dt = {5126: '<f4', 5123: '<u2', 5125: '<u4', 5121: 'u1'}[a['componentType']]; nc = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]; sz = np.dtype(dt).itemsize*nc
        return np.ndarray((a['count'], nc), dt, raw, base+bv.get('byteOffset', 0)+a.get('byteOffset', 0), (bv.get('byteStride') or sz, np.dtype(dt).itemsize)).copy()
    def walk(i, M):
        nd = j['nodes'][i]
        if 'matrix' in nd: m = Matrix([nd['matrix'][r::4] for r in range(4)])
        else: q = nd.get('rotation', (0, 0, 0, 1)); m = Matrix.LocRotScale(Vector(nd.get('translation', (0, 0, 0))), Quaternion((q[3], *q[:3])), Vector(nd.get('scale', (1, 1, 1))))
        W_ = M @ m
        if 'mesh' in nd:
            R = np.array(W_.to_3x3()); t = np.array(W_.translation); NR = np.array(W_.to_3x3().inverted().transposed())
            for p in j['meshes'][nd['mesh']]['primitives']:
                P = acc(p['attributes']['POSITION'])@R.T+t; n = acc(p['attributes']['NORMAL'])@NR.T; n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9); I = acc(p['indices']).reshape(-1, 3).astype(np.int64) if 'indices' in p else np.arange(len(P)).reshape(-1, 3); res.append((P, n, I))
        for c in nd.get('children', []): walk(c, W_)
    for r in j['scenes'][j.get('scene', 0)]['nodes']: walk(r, Matrix.Identity(4))
    return res

def probe_material(img):
    m = bpy.data.materials.new('probe'); nt, out = nodes(m); d = nt.nodes.new('ShaderNodeBsdfDiffuse'); d.inputs[0].default_value = (1, 1, 1, 1); nt.links.new(d.outputs[0], out.inputs[0]); t = nt.nodes.new('ShaderNodeTexImage'); t.image = img; nt.nodes.active = t; t.select = True; return m
def hide_from_rays(o):
    for k in ('camera', 'diffuse', 'glossy', 'transmission', 'shadow'): setattr(o, 'visible_'+k, False)   # volume_scatter stays on: Cycles skips objects with no visibility at all
def do_bake(o, img, spp):
    for q in bpy.context.selected_objects: q.select_set(False)
    o.hide_render = False; o.select_set(True); bpy.context.view_layer.objects.active = o; cy.samples = spp; t = time.time()
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, target='IMAGE_TEXTURES', margin=0, use_clear=False); o.hide_render = True
    a = np.empty(img.size[0]*img.size[1]*4, np.float32); img.pixels.foreach_get(a); a = a.reshape(img.size[1], img.size[0], 4); log(f'baked {o.name} {img.size[0]}x{img.size[1]} @{spp} in {time.time()-t:.1f}s'); return a
def denoise(a):
    """OIDN through the compositor. a: HxWx3 linear"""
    h, w = a.shape[:2]; im = bpy.data.images.new('dn_in', w, h, float_buffer=True, is_data=True); im.pixels.foreach_set(np.dstack([a, np.ones((h, w), np.float32)]).astype(np.float32).ravel()); im.update()
    sc = bpy.data.scenes.new('dn'); sc.use_nodes = True; nt = sc.node_tree; nt.nodes.clear(); i = nt.nodes.new('CompositorNodeImage'); i.image = im; d = nt.nodes.new('CompositorNodeDenoise'); d.use_hdr = True; d.prefilter = 'NONE'; out = nt.nodes.new('CompositorNodeComposite'); nt.links.new(i.outputs[0], d.inputs[0]); nt.links.new(d.outputs[0], out.inputs[0])
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100; sc.view_settings.view_transform = 'Raw' if False else 'Standard'; sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '32'; f = f'/home/murmur/scratch/baker/dn_{TID}.exr'; sc.render.filepath = f
    cd = bpy.data.cameras.new('dnc'); co = bpy.data.objects.new('dnc', cd); sc.collection.objects.link(co); sc.camera = co
    bpy.ops.render.render(write_still=True, scene=sc.name); r = bpy.data.images.load(f, check_existing=False); r.colorspace_settings.name = 'Non-Color'; q = np.empty(w*h*4, np.float32); r.pixels.foreach_get(q); bpy.data.images.remove(r); bpy.data.scenes.remove(sc); os.remove(f)
    return q.reshape(h, w, 4)[..., :3]
def sharp(raw, w, h, ch, js, out):
    subprocess.run(['node', '-e', f"const s=require('sharp');let b=[];process.stdin.on('data',d=>b.push(d)).on('end',()=>s(Buffer.concat(b),{{raw:{{width:{w},height:{h},channels:{ch}}}}}){js}.toFile(process.argv[1]).catch(e=>{{console.error(e);process.exit(1)}}))", out], input=raw, cwd=ROOT, check=True)
def encode(v, rng, dither=0):
    e = np.sqrt(np.clip(v/rng, 0, 1))*255
    if dither: e = e+(np.random.default_rng(1).random(e.shape)-.5)*dither
    return np.clip(np.round(e), 0, 255).astype(np.uint8)

def bake(key):
    outd = os.path.join(A, 'baked', TID); os.makedirs(outd, exist_ok=True)
    # --- probes: one tiny triangle per GLB vertex, one pixel each
    P, Nn, meta, edges, off = [], [], [], [], 0; cache = {}
    for p in T['props']:
        M = prop_matrix(p); R = np.array(M.to_3x3()); s = p.get('scale') or 1; t = np.array(M.translation); ms = []
        if p['asset'] not in cache: cache[p['asset']] = glb_meshes(p['asset'])
        for V, n, I in cache[p['asset']]:
            Vw = V@R.T+t; nw = n@(R/s).T
            # pull the sample off the vertex: towards the adjacent faces (max 0.05 u) and out along the normal
            c = Vw[I].mean(1); ac = np.zeros_like(Vw); w = np.zeros(len(Vw)); fa = np.linalg.norm(np.cross(Vw[I[:, 1]]-Vw[I[:, 0]], Vw[I[:, 2]]-Vw[I[:, 0]]), axis=1)+1e-9
            for k in range(3): np.add.at(ac, I[:, k], c*fa[:, None]); np.add.at(w, I[:, k], fa)
            d = ac/np.maximum(w, 1e-12)[:, None]-Vw; d[w == 0] = 0; l = np.linalg.norm(d, axis=1, keepdims=True); d *= np.minimum(1, .05/np.maximum(l, 1e-9))*.6
            q = Vw+d+nw*.012
            q[:, 1] = np.where((q[:, 1] < .015) & (q[:, 1] > -.2), .015, q[:, 1]); P.append(q); Nn.append(nw); ms.append({'offset': off, 'count': len(V)})
            E = np.concatenate([I[:, [0, 1]], I[:, [1, 2]], I[:, [2, 0]]])+off; edges.append(E); off += len(V)
        meta.append({'asset': p['asset'], 'meshes': ms})
    P = np.concatenate(P); Nn = np.concatenate(Nn); N = len(P); log(f'{len(meta)} props, {N} vertices')
    pw = 1024; ph = math.ceil(N/pw); a = np.where(np.abs(Nn[:, 1:2]) < .9, np.array([[0, 1., 0]]), np.array([[1., 0, 0]])); t1 = np.cross(a, Nn); t1 /= np.linalg.norm(t1, axis=1, keepdims=True); t2 = np.cross(Nn, t1); r = .006
    tri = np.stack([P+(t1*math.cos(q)+t2*math.sin(q))*r for q in (0, 2*math.pi/3, 4*math.pi/3)], 1).reshape(-1, 3); tri = np.stack([tri[:, 0], -tri[:, 2], tri[:, 1]], 1)
    px = np.arange(N) % pw; py = np.arange(N)//pw; uv = np.stack([np.stack([(px+u)/pw, (py+v)/ph], 1) for u, v in ((.1, .1), (.9, .1), (.5, .95))], 1).reshape(-1, 2)
    m = bpy.data.meshes.new('probes'); m.vertices.add(N*3); m.vertices.foreach_set('co', tri.astype(np.float32).ravel()); m.loops.add(N*3); m.loops.foreach_set('vertex_index', np.arange(N*3, dtype=np.int32)); m.polygons.add(N); m.polygons.foreach_set('loop_start', np.arange(0, N*3, 3, dtype=np.int32)); m.uv_layers.new(name='UVMap').data.foreach_set('uv', uv.astype(np.float32).ravel()); m.update(calc_edges=True)
    ip = bpy.data.images.new('ip', pw, ph, float_buffer=True, is_data=True, alpha=True); m.materials.append(probe_material(ip)); op = bpy.data.objects.new('props', m); S.collection.objects.link(op); hide_from_rays(op)
    tw = int(opt.get('tw', 2560)); th = round(tw*D/W/4)*4; y = .004
    it = bpy.data.images.new('it', tw, th, float_buffer=True, is_data=True, alpha=True); ot = mesh_obj('tabletop', [(-W/2, y, -D/2), (W/2, y, -D/2), (W/2, y, D/2), (-W/2, y, D/2)], [(3, 2, 1, 0)], [(0, 0), (1, 0), (1, 1), (0, 1)], probe_material(it)); hide_from_rays(ot)   # v=0 at z=-d/2; blender row 0 = v 0
    # key lights everything except the probes: its direct part stays out, its bounce gets in
    col = bpy.data.collections.new('nokey')
    for o in (op, ot): col.objects.link(o); o.hide_render = True
    key.light_linking.receiver_collection = col
    for c in col.collection_objects: c.light_linking.link_state = 'EXCLUDE'
    spp = int(opt.get('spp', 160))
    pa = do_bake(op, ip, int(opt.get('pspp', spp*2))).reshape(-1, 4)[:N, :3].astype(np.float64)
    ta = do_bake(ot, it, spp)[..., :3]
    log('table raw mean/max', ta.mean(), ta.max(), 'props mean/max', pa.mean(), pa.max(), 'nan', int(np.isnan(ta).sum()+np.isnan(pa).sum()))
    ta = np.nan_to_num(ta); pa = np.nan_to_num(pa); ta = np.clip(denoise(np.minimum(ta, np.percentile(ta, 99.99)*1.5)), 0, None); log('denoised')
    # vertex smoothing along edges between similar normals (removes MC noise, keeps creases); welded duplicates are tied together
    E = np.concatenate(edges); key_ = np.round(np.concatenate([P, Nn*4], 1)*200).astype(np.int64); _, inv = np.unique(key_, axis=0, return_inverse=True); inv = inv.ravel(); G = inv.max()+1; cnt = np.bincount(inv, minlength=G); gv = np.stack([np.bincount(inv, pa[:, k], G)/cnt for k in range(3)], 1); gn = np.stack([np.bincount(inv, Nn[:, k], G)/cnt for k in range(3)], 1); gp = np.stack([np.bincount(inv, P[:, k], G)/cnt for k in range(3)], 1)
    e = np.unique(np.sort(inv[E], 1), axis=0); e = e[e[:, 0] != e[:, 1]]; dl = np.linalg.norm(gp[e[:, 0]]-gp[e[:, 1]], axis=1); w = np.clip((gn[e[:, 0]]*gn[e[:, 1]]).sum(1), 0, 1)**4*np.exp(-(dl/.12)**2)
    for _ in range(6):
        num = gv*1.0; den = np.ones(G)
        for i, j in ((0, 1), (1, 0)):
            den += np.bincount(e[:, i], w, G)
            for k in range(3): num[:, k] += np.bincount(e[:, i], w*gv[e[:, j], k], G)
        gv = num/den[:, None]
    pa = gv[inv]
    tr = float(max(.05, np.percentile(ta, 99.98))*1.02); pr = float(max(.05, np.percentile(pa, 99.7))*1.05)
    open(os.path.join(outd, 'props.bin'), 'wb').write(np.dstack([encode(pa, pr)[None], np.full((1, N, 1), 255, np.uint8)]).tobytes())
    te = encode(ta, tr, .9); sharp(te.tobytes(), tw, th, 3, ".webp({quality:94,smartSubsample:true,effort:5})", os.path.join(outd, 'table.webp')); sharp(encode(ta, tr).tobytes(), tw, th, 3, ".resize(1500).png()", os.path.join(ROOT, 'art/tmp', TID+'_lightmap.png'))
    json.dump({'version': 1, 'layout': hashlib.sha1(json.dumps([T['table'], T['props'], T['lights']], sort_keys=True).encode()).hexdigest()[:12], 'range': tr, 'gamma': 2, 'table': {'file': 'table.webp', 'w': tw, 'h': th, 'range': tr}, 'propsRange': pr, 'props': meta}, open(os.path.join(outd, 'bake.json'), 'w'), separators=(',', ':'))
    dark = [f"{i}:{q['asset']}" for i, q in enumerate(meta) if np.mean([pa[k['offset']:k['offset']+k['count']].mean() for k in q['meshes']]) < .12*pa.mean()]
    log(f"range table {tr:.3f} props {pr:.3f}; table median {np.median(ta):.4f} props median {np.median(pa):.4f}; clipped props verts {(pa > pr).any(1).mean()*100:.2f}%"); log('suspiciously dark props:', dark or 'none')
    for f in os.listdir(outd): log(f, os.path.getsize(os.path.join(outd, f))//1024, 'KB')

def main():
    build_table(); build_room()
    for i, p in enumerate(T['props']): place(p['asset'], prop_matrix(p), f'prop{i}')
    key = add_light(T['lights']['key'], 'key', True)
    for i, l in enumerate(T['lights'].get('fills', [])): add_light(l, f'fill{i}')
    build_world(); log('scene built', len(bpy.data.objects), 'objects')
    if 'preview' in opt or not BAKE: preview()
    if BAKE: bake(key)
if __name__ == '__main__':
    try: main()
    except Exception:
        import traceback; traceback.print_exc(); sys.stdout.flush(); os._exit(1)
