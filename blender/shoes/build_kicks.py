# The user's CryptoKicks sneaker (assets_src/cryptokicks, STL cage, 33 loose parts) -> the character's alternative shoe.
# blender -b --factory-startup -P blender/shoes/build_kicks.py -- <cage.stl> <out.glb>
# Parts are classified by their bounding boxes (sole rubber, upper leather, collar/tongue textile, side fins, small
# eyelets and the sole window), given Principled materials in the character's palette (black, charcoal, gunmetal,
# violet glow), smoothed with one Catmull-Clark level (the STL is the subdivision cage) and baked to 2.0 px/mm
# (CLAUDE.md resolution standard). Glowing parts stay a separate unbaked emissive mesh. Exported as one LEFT shoe,
# length along +X with the toe at +X, Z up (the same convention as the Dunk GLB, so the viewer's fit code is shared).
import bpy, bmesh, sys, os
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'common'))
from texel import bake_to_density
a = sys.argv[sys.argv.index('--') + 1:]; src, out = a[0], a[1]
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
bpy.ops.wm.stl_import(filepath=src); o = bpy.context.selected_objects[0]
bpy.context.view_layer.objects.active = o
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=1e-5)
bpy.ops.mesh.separate(type='LOOSE'); bpy.ops.object.mode_set(mode='OBJECT')
parts = [p for p in bpy.context.scene.objects if p.type == 'MESH']
# shoe frame: length is Y in the STL; the heel end is the taller one
allv = [p.matrix_world @ v.co for p in parts for v in p.data.vertices]
y0, y1 = min(v.y for v in allv), max(v.y for v in allv); L = y1 - y0
top = lambda a, b: max((v.z for v in allv if a <= v.y <= b), default=0)
toe_pos = top(y0, y0 + 0.15 * L) < top(y1 - 0.15 * L, y1)          # True: toe at -Y
print('toe at', '-Y' if toe_pos else '+Y')
zmin = min(v.z for v in allv); H = max(v.z for v in allv) - zmin
def mat(name, base, rough, metal=0.0, emit=None):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*base, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if emit: b.inputs['Emission Color'].default_value = (*emit, 1); b.inputs['Emission Strength'].default_value = 4.0
    return m
M = {'sole': mat('Kicks_Sole', (0.03, 0.028, 0.034), 0.7),
     'upper': mat('Kicks_Upper', (0.02, 0.019, 0.022), 0.55),
     'textile': mat('Kicks_Textile', (0.035, 0.032, 0.04), 0.85),
     'fin': mat('Kicks_Fin', (0.32, 0.31, 0.34), 0.32, 1.0),
     'glow': mat('Kicks_Glow', (0.25, 0.08, 0.6), 0.4, 0.0, (0.55, 0.2, 1.0))}
glow, solid = [], []
for p in parts:
    vs = [p.matrix_world @ v.co for v in p.data.vertices]
    lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    hi = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs))); d = hi - lo
    n = len(vs)
    if n < 90: k = 'glow'                                               # eyelet studs and the sole window insert
    elif lo.z - zmin < 0.06 * H and hi.z - zmin < 0.4 * H: k = 'sole'  # outsole / midsole shells
    elif d.x < 0.08 and n < 300: k = 'fin'                              # narrow side fins and straps
    elif hi.z - zmin > 0.85 * H and d.x < 0.3: k = 'textile'           # tongue and collar
    else: k = 'upper'
    p.data.materials.clear(); p.data.materials.append(M[k])
    (glow if k == 'glow' else solid).append(p)
    print('part', n, k, tuple(round(x, 2) for x in lo), tuple(round(x, 2) for x in hi))
def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for x in objs: x.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join(); j = bpy.context.view_layer.objects.active; j.name = name
    if j.data.users > 1: j.data = j.data.copy()
    sm = j.modifiers.new('sub', 'SUBSURF'); sm.levels = sm.render_levels = 1
    bpy.ops.object.modifier_apply(modifier='sub'); bpy.ops.object.shade_smooth(); return j
shoe, lit = join(solid, 'KicksShoe'), join(glow, 'KicksGlow')
# to the export frame: toe -> +X, Z up, heel-bottom-centre at the origin, real size 0.29 m long (the viewer rescales)
k = 0.29 / L
R = Matrix.Rotation(-1.5708 if not toe_pos else 1.5708, 4, 'Z')     # Y axis -> X axis with the toe at +X
c = Vector(((min(v.x for v in allv) + max(v.x for v in allv)) / 2, (y0 + y1) / 2, zmin))
T = Matrix.Scale(k, 4) @ R @ Matrix.Translation(-c)
for x in (shoe, lit): x.data.transform(T); x.matrix_world = Matrix()
vs = [v.co for v in shoe.data.vertices]
print('DIM', [round(max(v[i] for v in vs) - min(v[i] for v in vs), 3) for i in range(3)], 'faces', len(shoe.data.polygons), len(lit.data.polygons))
bake_to_density(shoe, px_per_mm=2.0, mm_per_unit=1000.0, name='Kicks')
bpy.ops.object.select_all(action='DESELECT'); shoe.select_set(True); lit.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_yup=True, export_apply=True, export_image_format='WEBP')
print('DONE', out)
