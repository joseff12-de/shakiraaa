"""Normalise Poly Haven glTFs into game props.
Output: public/assets/props/<id>.glb in GAME UNITS (1 u = 10 cm), Y-up, origin at the centre of the base,
plus a JSON record (size, 2D collision hull below car height, tris).
Usage: blender -b --python tools/process_props.py -- <raw_dir> <out_dir> <id> [<id> ...]"""
import bpy, sys, os, json, math
from mathutils import Matrix, Vector
argv = sys.argv[sys.argv.index('--')+1:]
raw, out, ids = argv[0], argv[1], argv[2:]
S = 10.0
SPLIT = set('chess_set tea_set_01 stationery_supplies postcard_set_01 screwdrivers_02 spray_paint_bottles spray_paint_bottles_02 russian_food_cans_01 book_encyclopedia_set_01 office_notepads wine_bottles_01 hamburger_buns brass_candleholders long_life_food can_rusted measuring_tape_01'.split())
def hull2(pts):
    pts = sorted(set((round(x,3), round(y,3)) for x,y in pts))
    if len(pts) < 3: return pts
    def half(ps):
        h=[]
        for p in ps:
            while len(h)>1 and (h[-1][0]-h[-2][0])*(p[1]-h[-2][1])-(h[-1][1]-h[-2][1])*(p[0]-h[-2][0])<=0: h.pop()
            h.append(p)
        return h
    a,b=half(pts),half(pts[::-1]); h=a[:-1]+b[:-1]
    while len(h)>12:   # drop the vertex that removes the least area
        def tri(i):
            p,q,r=h[i-1],h[i],h[(i+1)%len(h)]
            return abs((q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]))
        h.pop(min(range(len(h)),key=tri))
    return h
def export(objs, name, maxtris):
    bpy.ops.object.select_all(action='DESELECT')
    dup=[]
    for o in objs:
        c=o.copy(); c.data=o.data.copy(); bpy.context.scene.collection.objects.link(c)
        c.parent=None; c.data.transform(Matrix.Scale(S,4)@o.matrix_world); c.matrix_world=Matrix.Identity(4); dup.append(c); c.select_set(True)
    bpy.context.view_layer.objects.active=dup[0]
    if len(dup)>1: bpy.ops.object.join()
    o=bpy.context.view_layer.objects.active
    o.name=name; o.data.name=name
    n=sum(len(p.vertices)-2 for p in o.data.polygons)
    if n>maxtris:
        m=o.modifiers.new('d','DECIMATE'); m.ratio=maxtris/n; bpy.ops.object.modifier_apply(modifier=m.name)
    vs=[v.co for v in o.data.vertices]
    mn=[min(v[i] for v in vs) for i in range(3)]; mx=[max(v[i] for v in vs) for i in range(3)]
    o.data.transform(Matrix.Translation((-(mn[0]+mx[0])/2,-(mn[1]+mx[1])/2,-mn[2])))
    low=[(v.co.x,-v.co.y) for v in o.data.vertices if v.co.z<0.35] or [(v.co.x,-v.co.y) for v in o.data.vertices]
    bpy.ops.export_scene.gltf(filepath=os.path.join(out,name+'.glb'),export_format='GLB',use_selection=True,export_yup=True,export_apply=True,export_image_format='WEBP',export_image_quality=82,export_animations=False)
    o.data.calc_loop_triangles()
    rec=dict(file=name+'.glb',size=[round(mx[0]-mn[0],3),round(mx[2]-mn[2],3),round(mx[1]-mn[1],3)],hull=[[round(a,3),round(b,3)] for a,b in hull2(low)],tris=len(o.data.loop_triangles))
    json.dump(rec,open(os.path.join(out,name+'.json'),'w')); bpy.data.objects.remove(o)
for a in ids:
    try:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=f'{raw}/{a}/{a}.gltf')
        bpy.context.view_layer.update()
        ms=[o for o in bpy.context.scene.objects if o.type=='MESH' and not o.name.startswith('Icosphere')]  # rigged files bring a bone-widget ball
        for o in ms: [o.modifiers.remove(m) for m in list(o.modifiers) if m.type=='ARMATURE']
        if a in SPLIT and len(ms)>1:
            for o in ms: export([o], f"{a}__{o.name.replace('.','_').replace(a+'_','')}", 7000)
            if a in('chess_set','book_encyclopedia_set_01'): export(ms,a,40000)
        else: export(ms,a,22000)
        print('OK',a,len(ms))
    except Exception as e: print('FAIL',a,e)
