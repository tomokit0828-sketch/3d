# The handgun the user supplied as a rigged GLB (assets_src/xgun_upload/xgun.glb), brought into the viewer's gun format.
#   blender -b --factory-startup -P blender/weapon/build_xgun.py -- assets/handgun.glb
# Nothing of the user's shape, rig or animation is changed. This script only:
#  - hangs the user's root under a new root 'Handgun' that carries the viewer's gun frame (metres, Y up, +Z toward the
#    muzzle, X to the gun's left, origin at the grip's web point), so every animated part keeps its own local channels;
#  - measures the points the hand rig needs from the mesh (grip web and bottom, trigger, muzzle, sight, support for the
#    other hand under the front of the frame) into the root's extras;
#  - puts the metal surfaces on the project's metal chain (metallic 1, roughness about 0.3, like the CloneX body's
#    metals); the user's own roughness / normal maps stay on them.
import bpy, sys, os
from mathutils import Vector, Matrix
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = next((a for a in args if a.endswith('.glb')), os.path.join(ROOT, 'assets', 'handgun.glb'))
SRC = os.path.join(ROOT, 'assets_src', 'xgun_upload', 'xgun.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
src_root = next(o for o in bpy.data.objects if o.parent is None)

# ---- points, measured in the source frame (metres: -X muzzle, +X rear, +Z up, Y across)
def verts(*names):
    out = []
    for n in names:
        o = bpy.data.objects[n]; out += [o.matrix_world @ v.co for v in o.data.vertices]
    return out
g = verts('Body_Grip_Grip_Rubber')
band = [v for v in g if -0.030 < v.z < -0.012]                       # just under the frame: where the web sits
web = Vector((max(v.x for v in band) - 0.008, 0, -0.016))
bot = [v for v in g if v.z < min(v.z for v in g) + 0.010]
gbot = Vector((sum(v.x for v in bot) / len(bot), 0, min(v.z for v in bot) + 0.004))
tu, tl = bpy.data.objects['Trigger_Upper'].matrix_world.translation, bpy.data.objects['Trigger_Lower'].matrix_world.translation
trig = Vector(((tu.x + tl.x) / 2 - 0.004, 0, (tu.z + tl.z) / 2))
front = verts('Core_Dark_Grey', 'Core_Gunmetal', 'Core_Body_Black')
xm = min(v.x for v in front); muz = Vector((xm, 0, sum(v.z for v in front if v.x < xm + 0.004) / max(1, len([v for v in front if v.x < xm + 0.004]))))
sc = verts('Body_Scope_Dark_Grey', 'Body_Scope_Silver')
sight = Vector((max(v.x for v in sc), 0, max(v.z for v in sc)))
# two-hand pistol grip: the support hand's palm closes on the front strap of the grip, under the trigger guard, its
# fingers over the firing hand's fingers (the support point is where the support hand's palm centre goes)
tf = verts('Body_TriggerFrame_Gunmetal', 'Body_TriggerFrame_Deep_Black')
zg = min(v.z for v in tf) - 0.018
fs = [v for v in g if abs(v.z - zg) < 0.008]
sup = Vector((min(v.x for v in fs) - 0.012, 0, zg))
P = dict(web=web, grip_bottom=gbot, trigger=trig, muzzle=muz, sight=sight, support=sup)
print('XGUN points (mm, source frame)', {k: [round(c * 1000) for c in p] for k, p in P.items()}, flush=True)

# ---- re-frame: new X = -old Y (gun's left), new Y = old Z (up), new Z = -old X (muzzle); origin at the web
R = Matrix(((0, -1, 0), (0, 0, 1), (-1, 0, 0))).to_4x4()
F = R @ Matrix.Translation(-web)
gun = bpy.data.objects.new('Handgun', None); bpy.context.scene.collection.objects.link(gun)
mw = src_root.matrix_world.copy()
src_root.parent = gun; src_root.matrix_parent_inverse = Matrix.Identity(4); src_root.matrix_basis = F @ mw
for k, p in P.items():
    if k != 'web': gun[k] = list(F @ p)
gun['grip_web'] = [0.0, 0.0, 0.0]
print('XGUN extras', {k: [round(c, 4) for c in gun[k]] for k in P if k != 'web'}, flush=True)

# ---- metals on the project chain
METAL = {'Gunmetal': 0.32, 'Silver': 0.26, 'Trim_Steel': 0.28, 'Shell_Brushed': 0.3}
for m in bpy.data.materials:
    bs = m.node_tree.nodes.get('Principled BSDF') if m.use_nodes else None
    if bs and m.name in METAL:
        bs.inputs['Metallic'].default_value = 1.0
        if not bs.inputs['Roughness'].is_linked: bs.inputs['Roughness'].default_value = METAL[m.name]
        else:  # the user's roughness map stays, scaled toward the chain's value
            mul = m.node_tree.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.inputs[1].default_value = METAL[m.name] / 0.5
            src = bs.inputs['Roughness'].links[0].from_socket
            m.node_tree.links.new(src, mul.inputs[0]); m.node_tree.links.new(mul.outputs[0], bs.inputs['Roughness'])

# ---- fewer draw calls: the source is 133 separate meshes (1 primitive each), drawn again in the shadow, mirror and AO
#      passes, which made the page crawl with the gun out. Meshes that do not move on their own are joined per
#      animated ancestor (the slide, trigger, hammer... keep their own node and channels); a joined mesh still
#      exports one primitive per material.
anim = {o for o in bpy.data.objects if o.animation_data and (o.animation_data.action or o.animation_data.nla_tracks)}
def anchor(o):
    p = o.parent
    while p is not None and p not in anim: p = p.parent
    return p.name if p else ''
groups = {}
for o in [o for o in gun.children_recursive if o.type == 'MESH' and o not in anim]: groups.setdefault(anchor(o), []).append(o)
n0 = sum(1 for o in gun.children_recursive if o.type == 'MESH')
for k, objs in groups.items():
    if len(objs) < 2: continue
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    bpy.context.view_layer.objects.active.name = 'Static_' + (k or 'Frame')
n1 = sum(1 for o in gun.children_recursive if o.type == 'MESH')
print('XGUN meshes joined', n0, '->', n1, 'animated', len(anim), flush=True)

bpy.ops.object.select_all(action='DESELECT')
gun.select_set(True)
for o in gun.children_recursive: o.select_set(True)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=False, export_extras=True,
                          export_animations=True, export_image_format='WEBP')
print('WROTE', OUT, os.path.getsize(OUT), flush=True)
