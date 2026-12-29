# The sci-fi launcher the user supplied (assets_src/launcher/scifi_launcher.glb, already PBR-baked), in the viewer's gun format.
#   blender -b --factory-startup -P blender/weapon/build_launcher.py -- assets/launcher.glb
# The user's shape and maps are kept. This script only:
#  - scales it to a hand-held size (the rear pistol grip about 10 cm tall, like a real grip; the source is in free units)
#  - hangs it under a root 'Launcher' in the viewer's gun frame (metres, Y up, +Z toward the muzzle, X to the gun's left,
#    origin at the rear grip's web point) and measures the grip / trigger / support / muzzle / sight points into extras
#  - keeps the 4096 maps: the atlas covers only ~42 % of the UV square, so 4096 gives 1.98 px/mm (texel_audit.py)
#    and 2048 gave 0.99 px/mm, half the project's 2.0 px/mm standard (the grain read coarser than the body)
import bpy, sys, os
from mathutils import Vector, Matrix
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = next((a for a in args if a.endswith('.glb')), os.path.join(ROOT, 'assets', 'launcher.glb'))
SRC = os.path.join(ROOT, 'assets_src', 'launcher', 'scifi_launcher.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.data.objects if o.type == 'MESH']

def verts(name):
    o = bpy.data.objects[name]; return [o.matrix_world @ v.co for v in o.data.vertices]
grips = verts('Launcher_Grips')                     # source: -X muzzle, +Z up, free units
rear = [v for v in grips if v.x > 2.75]             # the rear (pistol) grip
front = [v for v in grips if 0.3 < v.x < 2.3]       # the slanted front grip
ztop = max(v.z for v in rear)
gh = ztop - min(v.z for v in rear)
S = 0.105 / gh                                      # grip about 10.5 cm from frame to grip end
band = [v for v in rear if ztop - 0.75 < v.z < ztop - 0.15]
web = Vector((max(v.x for v in band) - 0.008 / S, 0, ztop - 0.35))
bot = [v for v in rear if v.z < min(v.z for v in rear) + 0.25]
gbot = Vector((sum(v.x for v in bot) / len(bot), 0, min(v.z for v in bot) + 0.1))
fr_band = [v for v in front if -1.6 < v.z < -0.9]
sup = Vector((sum(v.x for v in fr_band) / max(1, len(fr_band)), 0, -1.25))
up = verts('Launcher_Upper')
xm = min(v.x for v in up); nose = [v for v in up if v.x < xm + 0.25]
muz = Vector((xm, 0, (min(v.z for v in nose) + max(v.z for v in nose)) / 2))
body = [v for v in up if abs(v.y) < 0.6 and v.x < 6.0]   # leave the cables at the back out
sight = Vector((web.x + 0.5, 0, max(v.z for v in body)))
trig = Vector((min(v.x for v in rear) - 0.12, 0, ztop - 0.75))
P = dict(web=web, grip_bottom=gbot, trigger=trig, muzzle=muz, sight=sight, support=sup)
print('LAUNCHER scale', round(S, 4), 'points (source units)', {k: [round(c, 2) for c in p] for k, p in P.items()}, flush=True)

R = Matrix(((0, -1, 0), (0, 0, 1), (-1, 0, 0))).to_4x4()
F = R @ Matrix.Scale(S, 4) @ Matrix.Translation(-web)
gun = bpy.data.objects.new('Launcher', None); bpy.context.scene.collection.objects.link(gun)
for o in [o for o in bpy.data.objects if o.parent is None and o is not gun]:
    mw = o.matrix_world.copy(); o.parent = gun; o.matrix_parent_inverse = Matrix.Identity(4); o.matrix_basis = F @ mw
for k, p in P.items():
    if k != 'web': gun[k] = list(F @ p)
gun['grip_web'] = [0.0, 0.0, 0.0]
print('LAUNCHER extras', {k: [round(c, 4) for c in gun[k]] for k in P if k != 'web'}, flush=True)
TEX = int(os.environ.get('LAUNCHER_TEX', '4096'))
for im in bpy.data.images:
    if im.size[0] > TEX: im.scale(TEX, TEX)
bpy.ops.object.select_all(action='DESELECT')
gun.select_set(True)
for o in gun.children_recursive: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=False, export_extras=True,
                          export_image_format='WEBP')
print('WROTE', OUT, os.path.getsize(OUT), flush=True)
