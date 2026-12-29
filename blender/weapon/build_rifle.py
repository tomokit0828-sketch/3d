# The rifle the user supplied as a GLB (assets_src/rifle_upload/rifle.glb), brought into the viewer's gun format.
#   blender -b --factory-startup -P blender/weapon/build_rifle.py -- assets/rifle.glb [--quick]
# Nothing of the user's shape is changed. This script only:
#  - re-frames it to the viewer's gun frame (as build_schrodinger.py): metres, Y up, +Z toward the muzzle, X to the
#    gun's left, origin at the grip's web point (top back of the pistol grip);
#  - gives it a neutral name ('Rifle') and measures the points the hand rig needs from the mesh itself (grip web and
#    bottom, trigger, support under the forend, muzzle, butt, sight) into the root's extras;
#  - joins the 258 small objects into one object per section and per surface kind, and bakes the opaque ones to
#    textures at the project's density (2.0 px/mm: AO, edge wear, grime) like every other generated asset. The clear
#    acrylic parts keep their glass materials (nothing to bake on a transparent surface).
import bpy, sys, os, math
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
from texel import bake_to_density
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = next((a for a in args if a.endswith('.glb')), os.path.join(ROOT, 'assets', 'rifle.glb'))
QUICK = '--quick' in args
SRC = os.path.join(ROOT, 'assets_src', 'rifle_upload', 'rifle.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
src_root = next(o for o in bpy.data.objects if o.parent is None and o.type == 'EMPTY')
sections = [c for c in src_root.children]
CLEAR = {'Clear_Shell', 'Clear_Acrylic', 'Smoke_Acrylic'}

# ---- points, measured in the source frame (metres: -X muzzle, +X stock, +Z up, Y across)
def verts(name):
    o = bpy.data.objects[name]; return [o.matrix_world @ v.co for v in o.data.vertices]
g = verts('Grip_core')
top = [v for v in g if v.z > -0.030]; bot = [v for v in g if v.z < -0.130]
web = Vector((max(v.x for v in top) - 0.006, 0, max(v.z for v in top) - 0.006))          # back top of the grip, inside the web
gbot = Vector((max(v.x for v in bot) - 0.008, 0, min(v.z for v in bot) + 0.004))
t = verts('Trigger'); trig = Vector((min(v.x for v in t) + 0.004, 0, sum(v.z for v in t) / len(t)))
b = verts('Bore'); muz = Vector((min(v.x for v in b), 0, sum(v.z for v in b) / len(b)))
rear = [v for o in bpy.data.objects['06_Stock'].children_recursive if o.type == 'MESH' for v in verts(o.name)]
xr = max(v.x for v in rear); rf = [v for v in rear if v.x > xr - 0.006]
butt = Vector((xr, 0, sum(v.z for v in rf) / len(rf)))
sc_ = verts('Scope_body'); sight = Vector((max(v.x for v in sc_), 0, (max(v.z for v in sc_) + min(v.z for v in sc_)) / 2))
# support: the underside of the forend, a hand's width (0.11 m) in front of the trigger guard
hg = [v for o in bpy.data.objects['02_Handguard'].children_recursive if o.type == 'MESH' for v in verts(o.name)]
xs = min(v.x for v in verts('Trigger_guard')) - 0.075
under = [v.z for v in hg if abs(v.x - xs) < 0.01 and abs(v.y) < 0.012]
sup = Vector((xs, 0, min(under) if under else -0.06))
print('RIFLE points (mm, source frame)', {k: [round(c * 1000) for c in p] for k, p in
      dict(web=web, grip_bottom=gbot, trigger=trig, muzzle=muz, butt=butt, sight=sight, support=sup).items()}, flush=True)

# ---- re-frame: new X = -old Y (gun's left), new Y = old Z (up), new Z = -old X (muzzle); origin at the web
R = Matrix(((0, -1, 0), (0, 0, 1), (-1, 0, 0))).to_4x4()
F = R @ Matrix.Translation(-web)
def to_gun(p): return list(F @ p)

# ---- join per section and surface kind (opaque / clear), apply the frame
SEC = {o.name: sec.name for sec in sections for o in sec.children_recursive if o.type == 'MESH'}
bpy.ops.object.select_all(action='DESELECT')
for o in bpy.data.objects:
    if o.type == 'MESH':
        o.select_set(True)
bpy.context.view_layer.objects.active = next(o for o in bpy.data.objects if o.type == 'MESH')
bpy.ops.object.make_single_user(object=True, obdata=True)
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
gun = bpy.data.objects.new('Rifle', None); bpy.context.collection.objects.link(gun)
parts = []
for sec in sections:
    kids = [o for o in bpy.data.objects if o.type == 'MESH' and SEC.get(o.name) == sec.name]
    groups = {k: [o.name for o in kids if bool(o.data.materials and o.data.materials[0].name in CLEAR) == (k == 'clear')]
              for k in ('opaque', 'clear')}
    for kind in ('opaque', 'clear'):
        sel = [bpy.data.objects[n] for n in groups[kind]]
        if not sel: continue
        bpy.ops.object.select_all(action='DESELECT')
        for o in sel: o.select_set(True)
        bpy.context.view_layer.objects.active = sel[0]
        if len(sel) > 1: bpy.ops.object.join()
        j = bpy.context.view_layer.objects.active
        nm = sec.name.split('_', 1)[1] + ('_Clear' if kind == 'clear' else '')
        j.name = j.data.name = nm; j['_sec'] = 1
        j.data.transform(F); j.matrix_world = Matrix.Identity(4); j.parent = gun
        parts.append((j, kind))
for o in [o for o in bpy.data.objects if o.type == 'EMPTY' and o is not gun]: bpy.data.objects.remove(o, do_unlink=True)
for k, p in dict(grip_bottom=gbot, trigger=trig, muzzle=muz, butt=butt, sight=sight, support=sup).items(): gun[k] = to_gun(p)
gun['grip_web'] = [0.0, 0.0, 0.0]
gun['parts'] = 'supplied by the user as a GLB; re-framed, joined and baked in Blender'
print('RIFLE parts', [(o.name, len(o.data.polygons), k) for o, k in parts], flush=True)
print('RIFLE extras', {k: [round(c, 4) for c in gun[k]] for k in ('grip_bottom', 'trigger', 'support', 'muzzle', 'butt', 'sight')}, flush=True)

# ---- bake the opaque sections at 2.0 px/mm (metals: edge wear to bare steel, grime in the crevices)
if not QUICK:
    for o, kind in parts:
        if kind == 'opaque':
            bake_to_density(o, px_per_mm=2.0, mm_per_unit=1000.0, name='Rifle_' + o.name, samples=8, ao_samples=64,
                            ao_floor=0.45, wear=0.5, wear_mm=0.6, grime=0.4, rough_var=0.03)
# ---- collider (as build_schrodinger.py): the supplied grip is an open surface (3032 boundary edges) and the sections
# overlap, so the viewer's even-odd inside test read air round the grip as solid and pushed the firing hand 59 mm off it.
# A voxel remesh of the union of every section (opaque and clear: the hand cannot pass through acrylic either) is one
# closed manifold that parity tests correctly. 2.5 mm voxels keep the finger window and trigger guard open. Hidden in the
# viewer (userData.collider), used only for the hand's seat and penetration checks.
bpy.ops.object.select_all(action='DESELECT')
cps = []
for o, _ in parts:
    c = o.copy(); c.data = o.data.copy(); bpy.context.collection.objects.link(c); c.parent = None; c.matrix_world = o.matrix_world.copy(); cps.append(c)
for c in cps: c.select_set(True)
bpy.context.view_layer.objects.active = cps[0]; bpy.ops.object.join()
col = bpy.context.view_layer.objects.active; col.name = col.data.name = 'Collider'; col.data.materials.clear()
rm = col.modifiers.new('rm', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = 0.0025; rm.use_smooth_shade = False
dc = col.modifiers.new('dc', 'DECIMATE'); dc.ratio = 0.05   # about 15k faces (1.2 MB): the hand checks sample it every 4 mm
for m in list(col.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
for a_ in list(col.data.uv_layers): col.data.uv_layers.remove(a_)
col.parent = gun; col['collider'] = 1
import bmesh as _bmc
_b = _bmc.new(); _b.from_mesh(col.data); _nm = sum(1 for e in _b.edges if not e.is_manifold); _b.free()
print('COLLIDER faces', len(col.data.polygons), 'non-manifold edges', _nm, flush=True)
bpy.ops.object.select_all(action='DESELECT')
gun.select_set(True); col.select_set(True)
for o, _ in parts: o.select_set(True)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=False, export_extras=True,
                          export_apply=True, export_image_format='WEBP')
print('WROTE', OUT, os.path.getsize(OUT), flush=True)
