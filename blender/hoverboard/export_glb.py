# Hoverboard for the viewer: hoverboard/hoverboard_v003_tricks_claude.blend (the user's board with the motion from
# build_motion.py and the tricks from build_tricks.py) -> assets/hoverboard.glb. Blender 5.3 (the .blend was saved by 5.3), the source .blend is not saved.
#   <venv with bpy 5.3>/bin/python -I blender/hoverboard/export_glb.py [--out assets/hoverboard.glb]
# What it does, and only this:
#  - drops the check-only collections (MotionCheck: follow camera, chequer ground, sun; Studio: cameras and lights)
#  - joins the meshes that do not move on their own, one mesh per animated ancestor (the board has hundreds of small
#    parts; separately each would be drawn again in the shadow, mirror and AO passes). The animated nodes (Move, Lean,
#    Float, the two turbine rotors) keep their own nodes and channels. Shape, materials and maps are the user's, unchanged.
#  - writes, as extras on the root 'Hoverboard' (metres, glTF frame: Y up, the board's nose along -Z):
#      deck_top: centre of the standing surface, in the Float node's frame (the rider stands on it and follows Float)
#      nose: the nose direction in that frame; deck_len / deck_w: the standing surface's size
#      glow: Turbine_Glow emission strength per frame (glTF has no portable material animation, so it is a curve)
#      fps, frames, idle: the idle loop (37..60, Move held still apart from the bob)
import bpy
import numpy as np, sys, os, json
from mathutils import Vector, Matrix
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SRC = os.path.join(ROOT, 'hoverboard', 'hoverboard_v003_tricks_claude.blend')
OUT = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else os.path.join(ROOT, 'assets', 'hoverboard.glb')
bpy.ops.wm.open_mainfile(filepath=SRC)
sc = bpy.context.scene
F0, F1, FPS = sc.frame_start, sc.frame_end, sc.render.fps

# ---- glow curve, read before anything changes
mat = bpy.data.materials['Turbine_Glow']
bs = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
glow = []
rp, rR = [], []          # the rider frame per frame: world position (Rider) and its rotation
rider_o = bpy.data.objects['Rider']
for f in range(F0, F1 + 1):
    sc.frame_set(f); glow.append(round(float(bs.inputs['Emission Strength'].default_value), 3))
    M = rider_o.matrix_world; rp.append(np.array(M.translation)); rR.append(np.array(M.to_3x3().normalized()))
sc.frame_set(F0)

# ---- what the rider's body feels, per frame (baked: the viewer only reads it)
# A standing body lines up with the support force it needs, f = a - g (specific force): it leans into an acceleration
# and into a turn by atan(a / g) and sags or rises with the load |f| / g. The board's own bank already tilts the
# rider (the Rider node rides the Lean / Float nodes), so only what the bank does not cover is left for the body.
# The head is stabilised toward the world vertical (vestibulo-collic reflex), so the world up is baked as well.
# Axes are the Rider node's: +Y nose (the body's left), +X the board's side, +Z deck normal.
G = 9.81
P = np.array(rp); n = len(P); A = np.zeros_like(P)
A[1:-1] = (P[2:] - 2 * P[1:-1] + P[:-2]) * FPS * FPS
A[np.linalg.norm(A, axis=1) > 80] = 0          # clip / loop seams (a teleport, not a motion)
cuts = {0, n - 1}
TR = json.loads(sc['tricks']) if 'tricks' in sc else []
for t in TR: cuts |= {t['frames'][0] - F0, t['frames'][1] - F0}
cuts |= {288 - F0, 289 - F0}
for c in cuts:
    if 0 <= c < n: A[c] = A[c - 1] if c > 0 else 0
lean = []
st = np.zeros(4); tau = 0.12                      # postural response lag, first order (~120 ms)
k = 1 - np.exp(-1 / (FPS * tau))
for i in range(n):
    Rm = rR[i]; fl = Rm.T @ (A[i] + np.array([0, 0, G])); up = Rm.T @ np.array([0, 0, 1.0])
    load = float(np.linalg.norm(fl) / G)
    ln = np.arctan2(fl[1], max(fl[2], 1e-3)) if load > 0.25 else 0.0     # toward the nose
    ls = np.arctan2(fl[0], max(fl[2], 1e-3)) if load > 0.25 else 0.0     # toward the board's side (toe / heel)
    un = np.arctan2(up[1], up[2]); us = np.arctan2(up[0], up[2])          # where the world vertical is
    tgt = np.array([np.clip(ln, -0.45, 0.45), np.clip(ls, -0.45, 0.45), min(load, 2.5), 0.0])
    st = st + k * (tgt - st) if i else tgt
    lean.append([round(float(st[0]), 4), round(float(st[1]), 4), round(float(st[2]), 3),
                 round(float(np.clip(un, -1.2, 1.2)), 4), round(float(np.clip(us, -1.2, 1.2)), 4)])
L = np.array(lean)
print('LEAN nose deg max %.1f side deg max %.1f load %.2f..%.2f' % (np.degrees(np.abs(L[:, 0]).max()),
      np.degrees(np.abs(L[:, 1]).max()), L[:, 2].min(), L[:, 2].max()))

# ---- drop check-only objects
for cn in ('MotionCheck', 'Studio'):
    c = bpy.data.collections.get(cn)
    if c:
        for o in list(c.objects): bpy.data.objects.remove(o, do_unlink=True)
for o in [o for o in bpy.data.objects if o.type in ('CAMERA', 'LIGHT')]: bpy.data.objects.remove(o, do_unlink=True)

move, flt = bpy.data.objects['Move'], bpy.data.objects['Float']
# ---- deck: the board's top surface (Board_Core is the standing panel), measured in Float's frame at rest
sc.frame_set(F0); bpy.context.view_layer.update()
inv = flt.matrix_world.inverted()
core = bpy.data.objects['Board_Core']; frame = bpy.data.objects['Board_Frame']
pts = [inv @ (core.matrix_world @ v.co) for v in core.data.vertices]
ptf = [inv @ (frame.matrix_world @ v.co) for v in frame.data.vertices]
ztop = max(p.z for p in pts + ptf)
xs, ys = [p.x for p in pts], [p.y for p in pts]
cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
deck_len, deck_w = max(ys) - min(ys), max(xs) - min(xs)      # nose along Float +Y (build_motion: round nose at +Y)
print('HB deck (Float frame, Blender Z up): centre', round(cx, 3), round(cy, 3), 'top', round(ztop, 3), 'len', round(deck_len, 3), 'w', round(deck_w, 3), flush=True)

# ---- join static meshes per animated ancestor
anim = {o for o in bpy.data.objects if o.animation_data and o.animation_data.action}
def anchor(o):
    p = o.parent
    while p is not None and p not in anim: p = p.parent
    return p.name if p else ''
groups = {}
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
for o in meshes:
    if o not in anim: groups.setdefault(anchor(o), []).append(o)
n0 = len(meshes)
for k, objs in groups.items():
    if len(objs) < 2: continue
    with bpy.context.temp_override(active_object=objs[0], selected_editable_objects=objs, selected_objects=objs):
        bpy.ops.object.join()
    objs[0].name = 'Board_Static_' + (k or 'Root')
n1 = len([o for o in bpy.data.objects if o.type == 'MESH'])
print('HB meshes joined', n0, '->', n1, 'animated', sorted(o.name for o in anim), flush=True)

# ---- root with extras (glTF frame: Blender (x, y, z) -> (x, z, -y))
root = bpy.data.objects.new('Hoverboard', None); sc.collection.objects.link(root)
for o in [o for o in bpy.data.objects if o.parent is None and o is not root]: o.parent = root
g = lambda v: [round(v[0], 4), round(v[2], 4), round(-v[1], 4)]
root['deck_top'] = g((cx, cy, ztop)); root['nose'] = g((0, 1, 0))
root['deck_len'] = round(deck_len, 4); root['deck_w'] = round(deck_w, 4)
root['glow'] = json.dumps(glow); root['lean'] = json.dumps(lean); root['fps'] = FPS; root['frames'] = [F0, F1]; root['idle'] = [37, 60]
root['course'] = list(sc.get('course', [1, 288])); root['tricks'] = sc.get('tricks', '[]')
print('HB extras', {k: root[k] for k in ('deck_top', 'nose', 'deck_len', 'deck_w', 'frames', 'idle')}, flush=True)

bpy.ops.object.select_all(action='SELECT')
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_extras=True,
                          export_animations=True, export_animation_mode='SCENE', export_image_format='WEBP',
                          export_frame_range=True, export_force_sampling=True)
print('WROTE', OUT, os.path.getsize(OUT), flush=True)
