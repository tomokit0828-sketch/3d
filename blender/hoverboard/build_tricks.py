# Hoverboard tricks, Blender 5.3. Reads hoverboard/hoverboard_v002_motion_claude.blend (the motion run, untouched),
# writes hoverboard/hoverboard_v003_tricks_claude.blend: the same run on frames 1..288, then the tricks one after
# another on later frames, each starting and ending in the idle hover (board centre 0.25 m up, level, nose +Y).
#   Move > Lean > Float > Trick > Hoverboard_Blade      Trick: board-only rotation (the rider does not follow)
#                        Float > Rider                  Rider: where the rider's feet are (lifted off the deck mid-trick)
# The viewer stands the character on Rider and reads the trick table (frames + rider pose cues) from the GLB extras.
# Tricks (24 fps):
#   ollie      crouch, pop with the nose up, 0.55 m of air, land and absorb
#   shove360   pop, feet lifted clear of the board while the board alone spins 360 deg under them, land
#   spin360    the rider and the board turn a full 360 together in the air
#   barrel     turbine boost, a 2.4 m launch and a full roll about the nose axis around the rider's centre of mass
# Run:  <venv with bpy 5.3>/bin/python -I build_tricks.py
import bpy, math, os, json
import numpy as np
from mathutils import Matrix, Vector, Euler

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SRC = os.path.join(ROOT, 'hoverboard', 'hoverboard_v002_motion_claude.blend')
OUT = os.path.join(ROOT, 'hoverboard', 'hoverboard_v003_tricks_claude.blend')
bpy.ops.wm.open_mainfile(filepath=SRC)
sc = bpy.context.scene; FPS = sc.render.fps
D = math.radians
COURSE = (1, 288)
H0 = 0.25                       # idle hover height of the board centre (build_motion: sheet table)


def fcurves_of(idblock):
    ad = idblock.animation_data
    if not ad or not ad.action: return []
    act = ad.action
    if hasattr(act, 'fcurves') and len(getattr(act, 'fcurves', [])): return list(act.fcurves)
    out = []
    for L in getattr(act, 'layers', []):
        for s in L.strips:
            for cb in s.channelbags: out += list(cb.fcurves)
    return out


def ease(u): u = np.clip(u, 0, 1); return u * u * (3 - 2 * u)
def ramp(f, a, b): return ease((f - a) / (b - a))
def hump(f, a, b, peak):        # air time: a parabola from a to b
    u = np.clip((f - a) / (b - a), 0, 1); return 4 * peak * u * (1 - u)
def dip(f, c, w, depth): return -depth * np.exp(-((f - c) / w) ** 2)


# ---------- hierarchy: Trick between Float and the board, Rider beside it ----------
move, lean, flt = (bpy.data.objects[n] for n in ('Move', 'Lean', 'Float'))
blade = bpy.data.objects['Hoverboard_Blade']; coll = blade.users_collection[0]
def empty(name, parent):
    o = bpy.data.objects.get(name) or bpy.data.objects.new(name, None)
    if o.name not in coll.objects: coll.objects.link(o)
    o.empty_display_type = 'PLAIN_AXES'; o.empty_display_size = 0.2
    o.parent = parent; o.matrix_parent_inverse = Matrix.Identity(4)
    o.location = (0, 0, 0); o.rotation_euler = (0, 0, 0); o.rotation_mode = 'XYZ'
    return o
trick = empty('Trick', flt); rider = empty('Rider', flt)
bl, br = blade.location.copy(), blade.rotation_euler.copy()
blade.parent = trick; blade.matrix_parent_inverse = Matrix.Identity(4); blade.location = bl; blade.rotation_euler = br
# the blade end leads (user: 「Hoverboard_Blade構えで大丈夫」): turn the whole board 180 deg about the vertical under Trick,
# so the blade points along +Y, the direction the course travels; the rider frame (nose +Y) is unchanged
blade.matrix_basis = Matrix.Rotation(np.pi, 4, 'Z') @ blade.matrix_basis

# board extent in Float's frame (for the shove-it clearance)
sc.frame_set(48); bpy.context.view_layer.update()
inv = flt.matrix_world.inverted(); deps = bpy.context.evaluated_depsgraph_get()
P = []
for o in bpy.data.objects:
    if o.type != 'MESH': continue
    p = o.parent
    while p is not None and p != blade: p = p.parent
    if p is None: continue
    me = o.evaluated_get(deps).to_mesh(); M = inv @ o.matrix_world
    P += [M @ v.co for v in list(me.vertices)[::3]]; o.evaluated_get(deps).to_mesh_clear()
P = np.array([tuple(v) for v in P])
core = bpy.data.objects['Board_Core']; frame_o = bpy.data.objects['Board_Frame']
deck_top = max(max((inv @ (o.matrix_world @ v.co)).z for v in o.data.vertices) for o in (core, frame_o))
board_top = float(P[:, 2].max())
R_ROLL = float(np.sqrt(P[:, 0] ** 2 + P[:, 2] ** 2).max())     # sweep radius when the board rolls about its long axis
R_PITCH = float(np.percentile(np.sqrt(P[:, 1] ** 2 + P[:, 2] ** 2), 99.5))   # ... when it flips end over end
LIFT_YAW = max(0.12, board_top - deck_top + 0.05)
LIFT_ROLL = R_ROLL - deck_top + 0.04            # the rider's soles stay this far above the deck while the board turns over
LIFT_PITCH = R_PITCH - deck_top + 0.04
print('TR deck top %.3f board top %.3f sweep roll %.3f pitch %.3f -> lift yaw %.3f roll %.3f pitch %.3f' %
      (deck_top, board_top, R_ROLL, R_PITCH, LIFT_YAW, LIFT_ROLL, LIFT_PITCH), flush=True)

# ---------- the tricks ----------
# One generator for all fifteen, listed hardest first. Every trick: crouch 0..8, pop at 8, air for A frames, land,
# absorb, back in the idle hover 12 frames after landing.
#   h      height the rider's centre of mass gains (m)       spin/roll/flip  turns of rider AND board
#            yaw (about up), roll (about the nose axis), pitch (+ = front flip, nose down)
#   b*     turns of the board alone (shove = yaw, flip = roll about the nose axis, imp = end over end); the rider's
#          feet lift clear of the swept volume meanwhile (Rider node)
#   boost  turbine launch (glow up) for the big airs
# Rider rotations turn about the rider's centre of mass (COM above the deck), so the body flies one smooth arc and the
# board swings around it, as a rider throwing the rotation from the hips does.
COM = 0.72                       # centre of mass above the deck, crouched/tucked (CloneX 170 cm)
G = 9.81
SPEC = [  # key, name, h, A (air frames), yaw, roll, pitch, bshove, bflip, bimp, boost
    ('cork1080',  'DOUBLE CORK 1080', 2.9, 58, 3, 2, 0, 0, 0, 0, True),
    ('dbback',    'DOUBLE BACKFLIP',  2.9, 56, 0, 0, -2, 0, 0, 0, True),
    ('barrel720', 'DOUBLE BARREL ROLL', 2.8, 54, 0, 2, 0, 0, 0, 0, True),
    ('rodeo',     'BACKFLIP 360',     2.4, 48, 1, 0, -1, 0, 0, 0, True),
    ('front',     'FRONTFLIP',        2.1, 44, 0, 0, 1, 0, 0, 0, True),
    ('back',      'BACKFLIP',         2.1, 44, 0, 0, -1, 0, 0, 0, True),
    ('barrel',    'BARREL ROLL',      2.2, 46, 0, 1, 0, 0, 0, 0, True),
    ('spin720',   '720 SPIN',         1.3, 34, 2, 0, 0, 0, 0, 0, False),
    ('treflip',   '360 FLIP',         1.0, 30, 0, 0, 0, 1, 1, 0, False),
    ('impossible', 'IMPOSSIBLE',      1.0, 30, 0, 0, 0, 0, 0, 1, False),
    ('kickflip',  'KICKFLIP',         0.9, 28, 0, 0, 0, 0, 1, 0, False),
    ('heelflip',  'HEELFLIP',         0.9, 28, 0, 0, 0, 0, -1, 0, False),
    ('spin360',   '360 SPIN',         0.85, 24, 1, 0, 0, 0, 0, 0, False),
    ('shove360',  '360 SHOVE-IT',     0.7, 22, 0, 0, 0, 1, 0, 0, False),
    ('ollie',     'OLLIE',            0.55, 16, 0, 0, 0, 0, 0, 0, False),
]
K = None
# ---------- the pop, after the ollie model of Burgess (arXiv 2310.11599, "Hybrid Trajectory Optimization of Simple
# Skateboarding Tricks through Contact", Table I: 32 in board, wheelbase L 0.50 m, tail w 0.16 m, deck height d 0.10 m,
# wheel radius r 0.0275 m, restitution e 0.8). Phases: (1) the weight goes back until the front reaction is zero;
# (2) the board pivots about the REAR axle, nose up, until the tail strikes: r + (d - r) cos(phi) = w sin(phi) (Eq. 6);
# (3) kick-off: an inelastic impact, the board's pitch rate reverses and keeps e of its size (Eq. 7), the board rises
# and is levelled in the air; (4) it lands FRONT first, pivoting about the front axle, then the back wheels come down.
# This deck (0.843 m) is the size of a 32 in board, so the paper's geometry is used as it is.
OL_L, OL_W, OL_D, OL_R, OL_E = 0.50, 0.16, 0.10, 0.0275, 0.80
def _eq6(phi): return OL_R + (OL_D - OL_R) * math.cos(phi) - OL_W * math.sin(phi)
_a, _b = 0.0, 1.2
for _ in range(60):
    _m = 0.5 * (_a + _b); _a, _b = (_m, _b) if _eq6(_m) > 0 else (_a, _m)
PHI_KICK = 0.5 * (_a + _b)
print('OLLIE tail-strike angle (Eq. 6): %.1f deg' % math.degrees(PHI_KICK))

def pop_track(f, land):
    """board-only pitch (rad, + nose up) and its pivot y (rear axle while nose up, front axle while nose down)"""
    ph = np.zeros_like(f)
    t_up0, t_k = 7.0, 9.5                                  # (1)->(2): the snap, about 100 ms to the tail strike
    t_lvl = t_k + (t_k - t_up0) / OL_E                     # (3): reversed at e x the rate, levelled
    for i, x in enumerate(f):
        if t_up0 <= x <= t_k: u = (x - t_up0) / (t_k - t_up0); ph[i] = PHI_KICK * (u * u * (3 - 2 * u))
        elif t_k < x <= t_lvl + 3:
            u = min(1.0, (x - t_k) / (t_lvl + 3 - t_k)); ph[i] = PHI_KICK * (1 - u) ** 1.6
        elif land - 3 <= x <= land:                        # (4) front first: nose 6 deg down, then flat
            u = (x - (land - 3)) / 3.0; ph[i] = -math.radians(6) * math.sin(math.pi * u)
    piv = np.where(ph >= 0, -OL_L / 2, OL_L / 2)
    return ph, piv

def make(h, A, yaw, roll, pitch, bshove, bflip, bimp, boost):
    land = 8 + A; n = land + 12
    f = np.arange(n + 1, dtype=float)
    c = {}
    com = (H0 + deck_top + COM) + dip(f, 6, 2.5, 0.04) + hump(f, 8, land, h) + dip(f, land + 3, 2.2, 0.03 + 0.01 * h)
    body = (yaw or roll or pitch)
    u = ramp(f, 10, land - 3) if body else 0 * f
    Y = 2 * np.pi * yaw * u; Rr = 2 * np.pi * roll * u; Pp = 2 * np.pi * pitch * u
    pop = 0 * f                                       # the whole rig no longer pitches at the pop: the board does (below)
    k = deck_top + COM
    mx, my, mz = np.zeros_like(f), np.zeros_like(f), np.zeros_like(f)
    for i in range(len(f)):
        Rm = Matrix.Rotation(Y[i], 4, 'Z') @ Euler((D(pop[i]) + Pp[i], Rr[i], 0), 'XYZ').to_matrix().to_4x4()
        off = Rm @ Vector((0, 0, k))
        mx[i], my[i], mz[i] = -off.x, -off.y, com[i] - off.z
    c['mx'], c['my'], c['mz'] = mx, my, mz
    c['myaw'] = Y; c['pitch'] = pop + np.degrees(Pp); c['roll'] = np.degrees(Rr)
    # board alone: lift the feet clear of its swept volume, turn it, put the feet back on
    ub = ramp(f, 12, land - 4)
    ph, piv = pop_track(f, land)
    c['tyaw'] = 2 * np.pi * bshove * ub; c['troll'] = 2 * np.pi * bflip * ub; c['tpitch'] = 2 * np.pi * bimp * ub + ph
    # the board turns about the axle, not its middle: Trick is moved so the pivot stays where it is
    c['tly'] = piv - (piv * np.cos(ph)); c['tlz'] = -(piv * np.sin(ph))
    lift = max(LIFT_YAW if bshove else 0, LIFT_ROLL if bflip else 0, LIFT_PITCH if bimp else 0)
    # the rider leaves the deck at the pop (the paper's rider mass goes up first): the soles are kept above the
    # tilted deck under them (front foot about 0.2 m from the middle, i.e. 0.45 m from the pivot axle) + 2 cm
    feet = (OL_L / 2 + 0.20) * np.abs(np.sin(ph)) + np.where(np.abs(ph) > 1e-4, 0.02, 0.0)
    c['rz'] = np.maximum(lift * (ramp(f, 8, 12) - ramp(f, land - 4, land)), feet)
    c['glow'] = (2.6 + 2.2 * ramp(f, 4, 9) - 2.2 * ramp(f, land - 4, land + 10)) if boost else 2.6 + 1.2 * np.exp(-((f - 9) / 3) ** 2)
    tuck = body or lift > 0.2
    air = 'rideTuck' if tuck else 'rideAir'
    poses = [[0, 'ride'], [2, 'rideCrouch'], [9, air], [land - 4, air if not tuck else 'rideAir'], [land, 'rideCrouch'], [land + 8, 'ride']]
    return c, poses
TRICKS = [(k, nm, (lambda a=a: make(*a))) for k, nm, *a in SPEC]

# ---------- keys ----------
tb, bb = bpy.data.objects['Turbine_Top_Blades'], bpy.data.objects['Turbine_Bottom_Blades']
mat = bpy.data.materials['Turbine_Glow']; bs = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
sock = bs.inputs['Emission Strength']
spin = next(fc for fc in fcurves_of(tb) if fc.array_index == 1).evaluate(COURSE[1])
for o in (trick, rider):
    o.animation_data_clear()
    for fk in COURSE: o.keyframe_insert('location', frame=fk); o.keyframe_insert('rotation_euler', frame=fk)

def key_state(fk, mx=0.0, my=0.0, mz=H0, myaw=0.0, pitch=0.0, roll=0.0, tyaw=0.0, troll=0.0, tpitch=0.0, rz=0.0, glow=2.6, tly=0.0, tlz=0.0):
    global spin
    move.location = (mx, my, mz); move.rotation_euler = (0, 0, myaw)
    move.keyframe_insert('location', frame=fk); move.keyframe_insert('rotation_euler', index=2, frame=fk)
    lean.rotation_euler = (D(pitch), D(roll), 0)   # with pitch keyed in degrees, roll in degrees
    lean.keyframe_insert('rotation_euler', index=0, frame=fk); lean.keyframe_insert('rotation_euler', index=1, frame=fk)
    flt.location = (0, 0, 0); flt.rotation_euler = (0, 0, 0)
    flt.keyframe_insert('location', index=2, frame=fk); flt.keyframe_insert('rotation_euler', index=0, frame=fk); flt.keyframe_insert('rotation_euler', index=1, frame=fk)
    trick.rotation_euler = (tpitch, troll, tyaw); trick.location = (0, tly, tlz); trick.keyframe_insert('rotation_euler', frame=fk); trick.keyframe_insert('location', frame=fk)
    rider.location = (0, 0, rz); rider.keyframe_insert('location', frame=fk); rider.keyframe_insert('rotation_euler', frame=fk)
    spin += D(1.6 * glow)        # build_motion: 1.6 deg per frame per unit of glow
    tb.rotation_euler = (0, spin, 0); bb.rotation_euler = (0, -spin, 0)
    tb.keyframe_insert('rotation_euler', index=1, frame=fk); bb.keyframe_insert('rotation_euler', index=1, frame=fk)
    sock.default_value = glow; sock.keyframe_insert('default_value', frame=fk)

table, fk = [], 300
for fk_ in range(COURSE[1] + 1, fk): key_state(fk_)
low_all, rider_low, board_low = [], {}, {}
for key, name, fn in TRICKS:
    c, poses = fn(); n = len(c['mz']) - 1; f0 = fk + 1
    for i in range(n + 1):
        key_state(f0 + i, **{k: float(v[i]) for k, v in c.items()})
    # lowest board point above the ground during the trick (rotations of the real vertices)
    for i in range(0, n + 1, 2):
        sc.frame_set(f0 + i); bpy.context.view_layer.update()
        Mw = np.array(flt.matrix_world) @ np.array(trick.matrix_local)      # P is in Float's frame (Trick at rest)
        low_all.append(float((P @ Mw[:3, :3].T + Mw[:3, 3])[:, 2].min()))
        # the rider: soles to the crown of a tucked rider (1.2 m above the soles), in the Rider frame
        Mr = np.array(flt.matrix_world) @ np.array(rider.matrix_local)
        body = np.array([[0, 0, deck_top + z] for z in np.linspace(0, 1.2, 7)])
        rider_low.setdefault(key, []).append(float((body @ Mr[:3, :3].T + Mr[:3, 3])[:, 2].min()))
    rider_low[key] = round(min(rider_low[key]), 3); board_low[key] = round(min(low_all[-(n // 2 + 1):]), 3)
    table.append({'key': key, 'name': name, 'frames': [f0, f0 + n], 'poses': [[f0 + a, p] for a, p in poses]})
    for j in range(1, 13): key_state(f0 + n + j)       # 12 frames of idle hover between tricks
    fk = f0 + n + 12
sc.frame_end = fk
for o in (move, lean, flt, trick, rider, tb, bb):
    for fc in fcurves_of(o):
        for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
for fc in fcurves_of(mat.node_tree):
    for kp in fc.keyframe_points:
        if kp.co.x > COURSE[1]: kp.interpolation = 'LINEAR'
sc['tricks'] = json.dumps(table); sc['course'] = list(COURSE)
sc.frame_set(1)
bpy.ops.wm.save_as_mainfile(filepath=OUT, compress=True)
print('TR lowest board point in the tricks %.3f m' % min(low_all), flush=True)
print('TR lowest per trick: board', json.dumps(board_low), '\nTR rider (soles..tucked crown)', json.dumps(rider_low), flush=True)
print('TR table', json.dumps(table), flush=True)
print('saved', OUT, 'frames', sc.frame_start, sc.frame_end, flush=True)
