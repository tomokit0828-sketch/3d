# Hoverboard motion (instruction sheet "ホバーボード 挙動指示書"), Blender 5.3 (the .blend was saved by 5.3).
# Reads hoverboard/hoverboard.blend (untouched), writes hoverboard/hoverboard_v002_motion_claude.blend.
#   Move (path, height, heading) > Lean (pitch X, roll Y) > Float (bob, fine vibration) > Hoverboard_Blade (no keys)
# Every number comes from the sheet; the turn radius follows the lean (coordinated turn: R = v^2 / (g tan(roll))),
# so a 27 deg lean at 5 m/s gives R = 5.0 m, and the path follows the lean 6 frames later.
# Run:  <venv with bpy 5.3>/bin/python -I build_motion.py [--out PATH]
import bpy, math, sys, os, json
import numpy as np
from mathutils import Matrix, Vector, Euler

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SRC = os.path.join(ROOT, 'hoverboard', 'hoverboard.blend')
OUT = os.path.join(ROOT, 'hoverboard', 'hoverboard_v002_motion_claude.blend')
if '--out' in sys.argv: OUT = sys.argv[sys.argv.index('--out') + 1]
F0, F1, FPS = 1, 288, 24
N = F1 - F0 + 1
fr = np.arange(F0, F1 + 1, dtype=float)
G = 9.81
D = math.radians

bpy.ops.wm.open_mainfile(filepath=SRC)
sc = bpy.context.scene
sc.render.fps = FPS; sc.render.fps_base = 1; sc.frame_start = F0; sc.frame_end = F1


# ---------- curve helpers ----------
def spline(keys, f=fr):
    """Catmull-Rom through (frame, value) keys, flat outside; slopes clamped where neighbours turn (no overshoot at holds)"""
    k = sorted(keys); x = np.array([a for a, _ in k], float); y = np.array([b for _, b in k], float)
    m = np.zeros_like(y)
    for i in range(1, len(k) - 1):
        d0 = (y[i] - y[i - 1]) / (x[i] - x[i - 1]); d1 = (y[i + 1] - y[i]) / (x[i + 1] - x[i])
        m[i] = 0.0 if d0 * d1 <= 0 else (y[i + 1] - y[i - 1]) / (x[i + 1] - x[i - 1])
    out = np.empty_like(f)
    for j, t in enumerate(f):
        if t <= x[0]: out[j] = y[0]; continue
        if t >= x[-1]: out[j] = y[-1]; continue
        i = np.searchsorted(x, t) - 1; h = x[i + 1] - x[i]; s = (t - x[i]) / h
        h00 = 2 * s**3 - 3 * s**2 + 1; h10 = s**3 - 2 * s**2 + s; h01 = -2 * s**3 + 3 * s**2; h11 = s**3 - s**2
        out[j] = h00 * y[i] + h10 * h * m[i] + h01 * y[i + 1] + h11 * h * m[i + 1]
    return out


def bump(a, b):
    """raised-cosine pulse between frames a..b, area 1 (per frame)"""
    w = np.where((fr >= a) & (fr <= b), 1 - np.cos(2 * np.pi * (fr - a) / (b - a)), 0.0)
    return w / w.sum()


rng = np.random.default_rng(7)
def wobble(periods_s, amps):
    """sum of sines with unrelated periods and random phases: never repeats inside 12 s"""
    t = (fr - 1) / FPS; out = np.zeros(N)
    for p, a in zip(periods_s, amps): out += a * np.sin(2 * np.pi * t / p + rng.uniform(0, 2 * np.pi))
    return out


# ---------- 1. lean (deg): roll + = right side down, pitch + = nose up ----------
roll = spline([(1, 0), (58, 0), (62, 2.0), (68, 1.2), (76, 0), (82, 0), (86, 2.2), (92, 1.2), (100, 0),
               (142, 0), (151, 27), (177, 27),                       # right turn
               (181, 26), (188, 0), (195, -30),                      # switch: through level at 188
               (229, -30),                                           # left turn (stronger)
               (233, -30), (240, -33), (250, -22), (258, -8), (262, 0),   # hard stop: bottom shown to the travel
               (267, 4), (275, -1.5), (284, 0.4), (288, 0)])        # rock back
pitch = spline([(1, 0), (60, 0), (63, -1.5), (66, -0.5), (72, 0.6), (80, 0), (85, -1.6), (90, -0.4), (96, 0.6), (104, 0),
                (114, 0), (116, 2.6), (117, 2.6), (122, -10), (131, -9.5), (138, -5), (144, -4),
                (150, -3), (176, -3), (181, -3), (188, 0.5), (195, -2.5), (229, -2.5),
                (233, -1), (240, 4.5), (252, 3), (262, 0), (268, -2.6), (277, 1.0), (286, 0)])

# ---------- 2. speed (m/s): tilt first, the push 3-5 frames later ----------
acc = np.zeros(N)
acc += 1.25 * bump(65, 74)                 # kick 1 (roll / pitch start at 60-62)
acc += 1.17 * bump(89, 98)                 # kick 2 (lean from 84)
acc += 3.00 * bump(119, 137)               # turbine: glow from 114, nose up 115-117, nose down from 118, push from 119
acc -= 0.15 * bump(150, 180)               # slip drag, right turn
acc -= 0.30 * bump(197, 232)               # more slip on the left turn
v = np.zeros(N)
for i in range(1, N):
    f = fr[i]
    drag = 0.13 / FPS if 74 <= f <= 108 and v[i - 1] > 0 else 0.0   # glide, then a little slower
    v[i] = max(0.0, v[i - 1] + acc[i] - drag)
i_stop0 = int(233 - F0)
dec = bump(234, 257); dec /= dec[i_stop0:].sum()
for i in range(i_stop0, N):
    v[i] = max(0.0, v[i - 1] - v[i_stop0] * dec[i]) if i > i_stop0 else v[i]
v[fr >= 258] = 0.0

# ---------- 3. heading of travel psi (rad, + = left) from the lean 6 frames earlier ----------
# Lean-to-steer of a skateboard truck (HUSKY, arXiv 2602.03205, Eq. 1 and 9): the deck roll gamma turns the trucks by
# tan(sigma) = tan(lambda) sin(gamma), and the board yaws at psi_dot = (v / L) tan(sigma) (bicycle model, wheelbase L).
# So the turn radius R = L / (tan(lambda) sin(gamma)) depends on the lean only, not on the speed (unlike an aircraft's
# coordinated turn, omega = g tan(roll) / v, used before). L = 0.50 m (Burgess, arXiv 2310.11599, Table I). The pivot
# angle lambda of this board's "air trucks" is set from the sheet: a 27 deg lean at 5 m/s gives R = 5.0 m.
STEER_L = 0.50
STEER_LAMBDA = math.atan(STEER_L / (5.0 * math.sin(D(27))))
print('STEER lambda %.1f deg, R(27 deg) = %.2f m' % (math.degrees(STEER_LAMBDA), STEER_L / (math.tan(STEER_LAMBDA) * math.sin(D(27)))))
psi = np.zeros(N)
lag = 6
for i in range(1, N):
    f = fr[i]; j = max(0, i - lag)
    w = 1.0 if 144 <= f < 233 else (max(0.0, 1 - (f - 233) / 4) if 233 <= f < 237 else 0.0)
    rate = -(v[i] / STEER_L) * math.tan(STEER_LAMBDA) * math.sin(D(roll[j])) * w   # lean-to-steer
    psi[i] = psi[i - 1] + rate / FPS
# slip: nose inside the path (right turn: nose right of the path, board drifts out to the left)
beta = spline([(144, 0), (152, -4), (160, -10), (177, -10), (181, -8), (188, 0), (195, 8), (205, 16), (214, 20), (228, 18),
               (233, 22), (237, 70), (241, 90), (262, 90), (268, 97), (276, 88.5), (284, 90.6), (288, 90)])
yaw = psi + np.radians(beta)

# ---------- 4. path ----------
x = np.zeros(N); y = np.zeros(N)
for i in range(1, N):
    x[i] = x[i - 1] - math.sin(psi[i]) * v[i] / FPS
    y[i] = y[i - 1] + math.cos(psi[i]) * v[i] / FPS

# ---------- 5. float layer: bob 3 s, unrelated pitch / roll periods, fine vibration ----------
t = (fr - 1) / FPS
moving = np.clip(v / 2.0, 0, 1)
bob_amp = spline([(1, 0), (24, 0), (36, 1), (60, 1), (70, 0.45), (250, 0.45), (266, 0.7), (288, 1)])
fz = 0.015 * np.sin(2 * np.pi * t / 3.0 + 0.6) * bob_amp + wobble([1.7, 0.83], [0.003, 0.0015]) * bob_amp
fpx = (wobble([2.3, 4.9, 1.3], [1.0, 0.6, 0.25])) * spline([(1, 0), (30, 1), (288, 1)])
fpy = (wobble([3.7, 2.9, 1.1], [1.3, 0.6, 0.3])) * spline([(1, 0), (30, 1), (288, 1)])
# start-up tremble 8-20 and turbine buzz while pushing hard
trem = spline([(1, 0), (7, 0), (9, 1), (16, 1), (21, 0)]) + 0.35 * spline([(116, 0), (121, 1), (136, 1), (142, 0)]) + 0.3 * spline([(230, 0), (234, 1), (252, 1), (258, 0)])
fz += trem * 0.0025 * np.sin(2 * np.pi * fr / 2.6) * np.sin(2 * np.pi * fr / 3.7 + 1)
fpx += trem * 0.55 * np.sin(2 * np.pi * fr / 2.3 + 0.4)
fpy += trem * 0.65 * np.sin(2 * np.pi * fr / 3.1 + 2.0)

# ---------- 6. height: sheet table (board centre to ground) ----------
def h_roll(a):  return np.interp(np.abs(a), [0, 27, 30, 40], [0.25, 0.35, 0.38, 0.46])
def h_pitch(a): return np.where(a > 0, np.interp(a, [0, 15], [0.25, 0.32]), np.interp(-a, [0, 10], [0.25, 0.27]))
tot_r = roll + fpy; tot_p = pitch + fpx
need = 0.25 + (h_roll(tot_r) - 0.25) + (h_pitch(tot_p) - 0.25) + 0.01 * (np.abs(tot_r) > 20)
# rise before the tilt (look 4 frames ahead), fall back slowly (look 6 behind)
lead = np.array([need[max(0, i - 6):min(N, i + 5)].max() for i in range(N)])
lead = np.convolve(np.pad(lead, 3, mode='edge'), np.ones(7) / 7, mode='valid')
startup = spline([(1, 0.10), (8, 0.10), (16, 0.115), (27, 0.29), (31, 0.243), (34, 0.254), (37, 0.25)])
z = np.where(fr <= 37, startup, np.maximum(0.25, lead))
z -= 0.02 * np.exp(-((fr - 188) / 3.0) ** 2)                              # sink while passing level in the switch
z += -0.008 * np.exp(-((fr - 66) / 2.5) ** 2) - 0.008 * np.exp(-((fr - 90) / 2.5) ** 2)   # each kick dips the board


# ---------- 7. build the hierarchy ----------
blade = bpy.data.objects['Hoverboard_Blade']
coll = blade.users_collection[0]
def empty(name, parent, loc):
    o = bpy.data.objects.get(name) or bpy.data.objects.new(name, None)
    if o.name not in coll.objects: coll.objects.link(o)
    o.empty_display_type = 'PLAIN_AXES'; o.empty_display_size = 0.3
    o.parent = parent; o.matrix_parent_inverse = Matrix.Identity(4)
    o.location = loc; o.rotation_euler = (0, 0, 0); o.rotation_mode = 'XYZ'
    return o
move = empty('Move', None, (0, 0, 0.25))
lean = empty('Lean', move, (0, 0, 0))
flt = empty('Float', lean, (0, 0, 0))
blade.parent = flt; blade.matrix_parent_inverse = Matrix.Identity(4)
blade.location = (0, -0.89, 0); blade.rotation_euler = (D(-90), 0, 0); blade.scale = (1, 1, 1)
assert tuple(round(c, 4) for c in blade.location) == (0, -0.89, 0) and round(math.degrees(blade.rotation_euler.x), 3) == -90

# turbine origins: Object > Set Origin > Origin to Geometry (bounds centre)
for n in ('Turbine_Top_Blades', 'Turbine_Bottom_Blades'):
    o = bpy.data.objects[n]
    try:
        with bpy.context.temp_override(selected_editable_objects=[o], selected_objects=[o], active_object=o, object=o):
            bpy.ops.object.origin_set(type='ORIGIN_GEOMETRY', center='BOUNDS')
    except Exception as e:      # same result by hand
        print('origin_set via operator failed, by hand:', e)
        c = sum((Vector(b) for b in o.bound_box), Vector()) / 8
        o.data.transform(Matrix.Translation(-c)); o.location = o.location + c
    print('origin', n, [round(c, 4) for c in o.location])

# ---------- 8. glow (Turbine_Glow > Emission Strength) and turbine spin ----------
mat = bpy.data.materials['Turbine_Glow']
bsdf = next(nd for nd in mat.node_tree.nodes if nd.type == 'BSDF_PRINCIPLED')
sock = bsdf.inputs['Emission Strength']
GLOW = [(1, 0), (3, 0), (6, 3.4), (10, 2.6), (60, 2.6), (63, 3.0), (70, 2.6), (87, 3.0), (94, 2.6),
        (113, 2.6), (117, 4.6), (136, 4.6), (160, 2.6), (228, 2.6), (231, 4.8), (256, 4.8), (284, 2.6)]
nt = mat.node_tree
if nt.animation_data: nt.animation_data_clear()
for f, val in GLOW:
    sock.default_value = val; sock.keyframe_insert('default_value', frame=f)
sock.default_value = 2.6


def fcurves_of(idblock):
    """F-curves of an ID's action (Blender 5 keeps them in a layered action: layers > strips > channelbags)"""
    ad = idblock.animation_data
    if not ad or not ad.action: return []
    act = ad.action
    if hasattr(act, 'fcurves') and len(getattr(act, 'fcurves', [])): return list(act.fcurves)
    out = []
    for L in getattr(act, 'layers', []):
        for s in L.strips:
            for cb in s.channelbags: out += list(cb.fcurves)
    return out


glow_fc = [fc for fc in fcurves_of(nt) if 'Emission Strength' in fc.data_path or 'inputs[' in fc.data_path][0]
for kp in glow_fc.keyframe_points: kp.interpolation = 'BEZIER'; kp.handle_left_type = kp.handle_right_type = 'AUTO_CLAMPED'
glow_fc.update()
glow = np.array([glow_fc.evaluate(f) for f in fr])
DEG_PER_GLOW = 1.6          # deg per frame per unit of glow: 2.6 -> 4.2 deg/frame, 4.8 -> 7.7 deg/frame
spin = np.cumsum(np.radians(DEG_PER_GLOW * glow))
BLADES = 16                 # 18 loose parts = 16 blades + hub pieces; 360/16 = 22.5 deg spacing
assert (DEG_PER_GLOW * glow).max() < 0.5 * 360 / BLADES, 'spin would alias (strobe) at 24 fps'

# ---------- 9. clearance from the real vertices: raise where any frame comes closer than 3 cm ----------
deps = bpy.context.evaluated_depsgraph_get()
blade_inv = blade.matrix_world.inverted()
pts = []
for o in bpy.data.objects:
    if o.type != 'MESH' or not (o.parent == blade or (o.parent and o.parent.parent == blade)): continue
    me = o.evaluated_get(deps).to_mesh(); co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)[::2]
    M = np.array(o.matrix_local); co = co @ M[:3, :3].T + M[:3, 3]     # in Hoverboard_Blade space
    pts.append(co); o.evaluated_get(deps).to_mesh_clear()
P = np.concatenate(pts); print('clearance points', len(P))
Bm = np.array(Matrix.Translation((0, -0.89, 0)) @ Euler((D(-90), 0, 0)).to_matrix().to_4x4())
PB = P @ Bm[:3, :3].T + Bm[:3, 3]                                        # in Float space


def rotm(rx, ry, rz):
    return np.array(Euler((rx, ry, rz), 'XYZ').to_matrix())


def lowest(i):
    R = rotm(0, 0, yaw[i]) @ rotm(D(pitch[i]), D(roll[i]), 0) @ rotm(D(fpx[i]), D(fpy[i]), 0)
    return (PB @ R.T)[:, 2].min() + z[i] + fz[i]


low = np.array([lowest(i) for i in range(N)])
MARGIN = 0.03
for it in range(4):
    short = np.maximum(0, MARGIN - low)
    if short.max() <= 0: break
    pad = np.array([short[max(0, i - 6):min(N, i + 5)].max() for i in range(N)])
    z = z + np.convolve(np.pad(pad, 3, mode='edge'), np.ones(7) / 7, mode='valid') + 0.002 * (pad > 0)
    low = np.array([lowest(i) for i in range(N)])
print('lowest point above the ground: min %.3f m at frame %d' % (low.min(), fr[low.argmin()]))

# ---------- 10. keys ----------
for o in (move, lean, flt, bpy.data.objects['Turbine_Top_Blades'], bpy.data.objects['Turbine_Bottom_Blades']):
    o.animation_data_clear()
tb, bb = bpy.data.objects['Turbine_Top_Blades'], bpy.data.objects['Turbine_Bottom_Blades']
for i, f in enumerate(fr.astype(int)):
    move.location = (x[i], y[i], z[i]); move.rotation_euler = (0, 0, yaw[i])
    move.keyframe_insert('location', frame=f); move.keyframe_insert('rotation_euler', index=2, frame=f)
    lean.rotation_euler = (D(pitch[i]), D(roll[i]), 0); lean.keyframe_insert('rotation_euler', index=0, frame=f); lean.keyframe_insert('rotation_euler', index=1, frame=f)
    flt.location = (0, 0, fz[i]); flt.rotation_euler = (D(fpx[i]), D(fpy[i]), 0)
    flt.keyframe_insert('location', index=2, frame=f); flt.keyframe_insert('rotation_euler', index=0, frame=f); flt.keyframe_insert('rotation_euler', index=1, frame=f)
    tb.rotation_euler = (0, spin[i], 0); bb.rotation_euler = (0, -spin[i], 0)
    tb.keyframe_insert('rotation_euler', index=1, frame=f); bb.keyframe_insert('rotation_euler', index=1, frame=f)
for o in (move, lean, flt, tb, bb):
    for fc in fcurves_of(o):
        for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'    # one key per frame: no in-between overshoot

# ---------- 11. follow camera (new; the seven studio cameras stay as they are) + a ground to read the speed ----------
mc = bpy.data.collections.get('MotionCheck') or bpy.data.collections.new('MotionCheck')
if mc.name not in sc.collection.children: sc.collection.children.link(mc)
def link(o):
    for c in list(o.users_collection): c.objects.unlink(o)
    mc.objects.link(o)
cam_d = bpy.data.cameras.get('Cam_Follow') or bpy.data.cameras.new('Cam_Follow'); cam_d.lens = 40; cam_d.clip_end = 500
cam = bpy.data.objects.get('Cam_Follow') or bpy.data.objects.new('Cam_Follow', cam_d); link(cam)
tgt = bpy.data.objects.get('Cam_Follow_Target') or bpy.data.objects.new('Cam_Follow_Target', None); link(tgt)
cam.animation_data_clear(); tgt.animation_data_clear(); cam.constraints.clear()
tr = cam.constraints.new('TRACK_TO'); tr.target = tgt; tr.track_axis = 'TRACK_NEGATIVE_Z'; tr.up_axis = 'UP_Y'
sx, sy, sh = x[0], y[0], psi[0]
for i, f in enumerate(fr.astype(int)):
    a = 0.10
    sx += (x[i] - sx) * a * 1.6; sy += (y[i] - sy) * a * 1.6; sh += (psi[i] - sh) * a * 0.6
    back = Vector((-math.sin(sh), math.cos(sh), 0))       # path direction (smoothed)
    side = Vector((math.cos(sh), math.sin(sh), 0))        # right of the path
    p = Vector((sx, sy, 0)) - back * 2.5 - side * 1.25 + Vector((0, 0, 0.95))
    cam.location = p; cam.keyframe_insert('location', frame=f)
    tgt.location = (sx * 0.5 + x[i] * 0.5, sy * 0.5 + y[i] * 0.5, 0.28); tgt.keyframe_insert('location', frame=f)
ground = bpy.data.objects.get('Motion_Ground')
if not ground:
    me = bpy.data.meshes.new('Motion_Ground'); s = 120.0
    me.from_pydata([(-s, -s, 0), (s, -s, 0), (s, s, 0), (-s, s, 0)], [], [(0, 1, 2, 3)]); me.uv_layers.new()
    ground = bpy.data.objects.new('Motion_Ground', me); link(ground)
    gm = bpy.data.materials.new('Motion_Ground_Check'); gm.use_nodes = True
    n = gm.node_tree.nodes; b = n['Principled BSDF']; tc = n.new('ShaderNodeTexCoord'); ck = n.new('ShaderNodeTexChecker')
    ck.inputs['Scale'].default_value = 240; ck.inputs['Color1'].default_value = (0.55, 0.55, 0.57, 1); ck.inputs['Color2'].default_value = (0.32, 0.32, 0.34, 1)
    gm.node_tree.links.new(tc.outputs['UV'], ck.inputs['Vector']); gm.node_tree.links.new(ck.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.6; me.materials.append(gm)
ground.location = (x.mean(), y.mean(), 0)
sun = bpy.data.objects.get('Motion_Sun')
if not sun:
    ld = bpy.data.lights.new('Motion_Sun', 'SUN'); ld.energy = 3.0; ld.angle = D(3)
    sun = bpy.data.objects.new('Motion_Sun', ld); link(sun); sun.rotation_euler = (D(50), D(10), D(30))

sc.frame_set(1)
bpy.ops.wm.save_as_mainfile(filepath=OUT, compress=True)
print('saved', OUT)

# ---------- 12. numbers for the notes / checks ----------
def onset(sig, f0, f1, thr):
    seg = np.abs(sig[int(f0 - F0):int(f1 - F0)] - sig[int(f0 - F0)])
    k = np.argmax(seg > thr); return int(f0 + k) if seg.max() > thr else None
spd = v
rep = {
  'speed_mps': {'f108': round(float(spd[107]), 2), 'f144': round(float(spd[143]), 2), 'max': round(float(spd.max()), 2), 'f232': round(float(spd[231]), 2), 'stops_at_frame': int(fr[np.argmax((fr > 233) & (spd <= 0.001))])},
  'lowest_point_m': {'min': round(float(low.min()), 3), 'frame': int(fr[low.argmin()])},
  'height_m': {'f1': round(float(z[0]), 3), 'max_startup': round(float(z[:36].max()), 3), 'f48': round(float(z[47]), 3), 'right_turn_min_f152_176': round(float(z[151:176].min()), 3), 'left_turn_min_f197_228': round(float(z[196:228].min()), 3), 'stop_max': round(float(z[232:262].max()), 3)},
  'lead_frames': {
     'kick1: lean starts / push starts': [onset(roll, 58, 80, 0.3), onset(spd, 58, 80, 0.02)],
     'kick2': [onset(roll, 82, 100, 0.3), onset(spd, 84, 100, 0.05 + spd[83] - spd[83])],
     'turbine: glow / nose / push': [onset(glow, 108, 130, 0.2), onset(pitch, 110, 130, 0.5), int(fr[np.argmax((fr > 116) & (acc > 0.002))])],
     'right turn: lean / path curve': [onset(roll, 140, 170, 1.0), onset(np.degrees(psi), 140, 175, 1.0)],
     'left turn: lean / path curve (from the switch)': [188, int(fr[np.argmax((fr > 188) & (np.gradient(psi) > 0.002))])],
     'stop: glow / yaw / decel': [onset(glow, 225, 240, 0.2), onset(np.degrees(beta), 229, 245, 5), int(fr[np.argmax((fr > 233) & (dec > 1e-4))])]},
  'slip_deg': {'right_turn': round(float(beta[151:177].min()), 1), 'left_turn_max': round(float(beta[196:229].max()), 1)},
  'turn_radius_m': {'right_f165': round(float(spd[164] / max(1e-6, abs(np.gradient(psi)[164] * FPS))), 2), 'left_f215': round(float(spd[214] / max(1e-6, abs(np.gradient(psi)[214] * FPS))), 2)},
  'roll_deg': {'right_max': round(float(roll.max()), 1), 'left_min': round(float(roll.min()), 1)},
  'stop_yaw_overshoot_deg': round(float(beta[262:].max() - 90), 1),
  'spin_deg_per_frame': [round(float(DEG_PER_GLOW * glow.min()), 2), round(float(DEG_PER_GLOW * glow.max()), 2)],
  'path_length_m': round(float(np.sum(spd) / FPS), 1),
}
json.dump({'rep': rep, 'x': x.tolist(), 'y': y.tolist(), 'z': z.tolist(), 'v': v.tolist(), 'psi': psi.tolist(), 'yaw': yaw.tolist(),
           'roll': roll.tolist(), 'pitch': pitch.tolist(), 'glow': glow.tolist(), 'low': low.tolist(), 'beta': beta.tolist()},
          open(os.path.join(ROOT, 'hoverboard', 'motion_report.json'), 'w'))
print(json.dumps(rep, indent=1, ensure_ascii=False))
