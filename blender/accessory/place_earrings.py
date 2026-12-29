# Hang the cross earring (assets/earring_cross.glb from build_earring.py) on both earlobes of the CloneX head.
#   blender -b --factory-startup -P place_earrings.py -- body.json earring_cross.glb out.glb
# The lobe is measured on the rest-pose skin from body.json (lowest skin point near each ear bone). The hoop sits in the
# frontal plane with its top passing through the lobe 4 mm above its lower edge, swung 20 deg outward; each earring carries
# its ear bone and that bone's rest world matrix in extras, so the viewer hangs it on the bone (same as the skeleton parts).
import bpy, sys, json, math, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
from texel import bake_to_density
from mathutils import Vector, Matrix
argv = sys.argv[sys.argv.index('--') + 1:]
BODY, SRC, OUT = argv
D = json.load(open(BODY)); BI = {n: i for i, n in enumerate(D['bones'])}
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
bpy.ops.import_scene.gltf(filepath=SRC)
# the hoop (with its soldered loop and hinge pin) stays on the lobe; the jump ring, eyelet and cross swing as one
# pendulum about the point where the jump ring hangs in the hoop loop (the viewer simulates the swing)
FIXED = {'Hoop', 'HingePin', 'HoopLoop'}
def joined(names, label):
    ms = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name in names]
    bpy.ops.object.select_all(action='DESELECT')
    for o in ms: o.select_set(True)
    bpy.context.view_layer.objects.active = ms[0]
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.join(); o = bpy.context.active_object; o.name = label
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # the glTF importer turns the file's Y-up into Blender's Z-up; undo it so the build frame (hang along -Y, face +Z) comes back
    o.data.transform(Matrix.Rotation(-math.pi / 2, 4, 'X'))
    return o
allm = {o.name for o in bpy.context.scene.objects if o.type == 'MESH'}
hoop = joined(FIXED & allm, 'hoop'); dang = joined(allm - FIXED, 'dangle')
# CloneX look (CLAUDE.md resolution standard): satin metal like the avatar's chain, baked at the head's 3.5 px/mm
for m in bpy.data.materials:
    b = m.node_tree.nodes.get('Principled BSDF') if m.use_nodes else None
    if b and b.inputs['Metallic'].default_value > 0.5:
        b.inputs['Roughness'].default_value = 0.30; b.inputs['Base Color'].default_value = (0.86, 0.86, 0.87, 1)
for o in (hoop, dang): bake_to_density(o, px_per_mm=3.5, mm_per_unit=1000.0, name='Earring_' + o.name)
for o in [o for o in bpy.context.scene.objects if o.type != 'MESH']: bpy.data.objects.remove(o)
top = max((v.co for v in dang.data.vertices), key=lambda c: c.y)
pivot_local = Vector((0, top.y - 0.0003, 0))   # the inside top of the jump ring, where it bears on the hoop loop
RI, RO = 0.0046, 0.0065; pierce_local = Vector((0, (RI + RO) / 2, 0))
skin = D['poses']['rest']['pos'][0]; V = [Vector(skin[i:i + 3]) for i in range(0, len(skin), 3)]
def lobe(side, bone):
    M = D['poses']['rest']['bones'][BI[bone]]; e = Vector((M[12], M[13], M[14]))
    near = [v for v in V if (v - e).length < 0.03 and v.x * side > 0.06]
    low = min(near, key=lambda v: v.y)
    pts = [v for v in near if v.y < low.y + 0.006]
    c = sum(pts, Vector()) / len(pts)
    return Vector((c.x, low.y + 0.004, c.z)), M
for side, bone in ((1, 'lEar'), (-1, 'rEar')):
    P, M = lobe(side, bone)
    R = Matrix.Rotation(math.radians(20) * side, 4, 'Y')
    T = Matrix.Translation(P) @ R @ Matrix.Translation(-pierce_local)
    if side < 0: T = T @ Matrix.Scale(-1, 4, Vector((1, 0, 0)))
    for src, part in ((hoop, 'hoop'), (dang, 'dangle')):
        o = src.copy(); o.data = src.data.copy(); bpy.context.collection.objects.link(o)
        o.name = f'Earring_{bone}_{part}'
        o.data.transform(T)
        if side < 0: o.data.flip_normals()
        o['bone'] = bone; o['rest'] = list(M)
        if part == 'dangle':
            pv = T @ pivot_local; o['pivot'] = [pv.x, pv.y, pv.z]
            low = min((v.co for v in o.data.vertices), key=lambda c: c.y); o['length'] = (pv - low).length
    print('EARRING', bone, 'pierce', tuple(round(x, 4) for x in P), flush=True)
bpy.data.objects.remove(hoop); bpy.data.objects.remove(dang)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=False, export_extras=True, export_apply=True)
print('WROTE', OUT)
