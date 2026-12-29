# Second jacket (the user's puffer, assets_src/jacket2/jacket.glb) worn by the CloneX body, selectable next to the
# MetaJacket. The puffer was modelled with the arms hanging almost straight down (82 deg below horizontal), at its own
# scale (4.2 units tall, Z up, front -y) and much flatter front-to-back than a body (lining depth/width 0.43, a chest
# is 0.7). Fitting, in Blender only:
#   1. one uniform scale K (sleeve reaches the wrist), placed by its collar on the neck and resting on the shoulders
#   2. the torso only is deepened (y scale SY about the chest centre, faded out towards the sleeves)
#   3. the body's arms are posed along the jacket's sleeve axes (the garment's pose is not changed)
#   4. wherever the lining is closer than GAP to the body it is pushed out, and the push is spread to the shell layers
#      around it with a Gaussian falloff (the quilt keeps its thickness, no dents)
#   5. weights copied from the posed suit (sleeves from the arm, the rest from the torso, blended at the shoulder),
#      then the mesh is un-skinned to the bind (A-) pose and exported with the armature: assets/jacket2.glb
# Run: blender -b --factory-startup -P blender/jacket2/build_jacket2.py
import bpy, bmesh, os, sys, math
import numpy as np
from mathutils import Vector, Matrix, Quaternion, kdtree
from mathutils.bvhtree import BVHTree

ROOT = '/home/user/character'
SRC = ROOT + '/assets_src/jacket2/jacket.glb'
OUT = ROOT + '/assets/jacket2.glb'
K = float(os.environ.get('J2_K', '0.136'))       # jacket units -> metres
SY = float(os.environ.get('J2_SY', '1.45'))      # torso depth factor
GAP = float(os.environ.get('J2_GAP', '0.006'))   # lining clearance over the skin (the T-shirt sits at 6 mm)
KEEP_SHELLS = os.environ.get('J2_SHELLS', 'all') # 'all' or e.g. '0,12'

bpy.ops.import_scene.gltf(filepath=ROOT + '/assets/clonex/clonex.glb')
arm = bpy.data.objects['Genesis8_1Male']; suit = bpy.data.objects['CloneX_Male_SuitGeo']; headg = bpy.data.objects['CloneX_HeadGeo']
# the T-shirt and the pants are worn under the jacket and stand off the skin (pants waistband): the jacket clears them too,
# or they show through the front hem as dark holes
pants = bpy.data.objects['Pants']; tee = bpy.data.objects['Tshirt']
for o in list(bpy.data.objects):
    if o not in (arm, suit, headg, pants, tee): bpy.data.objects.remove(o, do_unlink=True)
AW = arm.matrix_world
def wpos(n, tail=False): b = arm.pose.bones[n]; return AW @ (b.tail if tail else b.head)
def aim(bone, tip, target):
    pb = arm.pose.bones[bone]; bpy.context.view_layer.update()
    h = wpos(bone); t = wpos(tip); q = (t - h).normalized().rotation_difference((target - h).normalized())
    newW = Matrix.Translation(h) @ q.to_matrix().to_4x4() @ Matrix.Translation(-h) @ (AW @ pb.matrix)
    pb.matrix = AW.inverted() @ newW; bpy.context.view_layer.update()

# ------------------------------------------------------------------ the jacket, as supplied
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=SRC)
new = [o for o in bpy.data.objects if o not in before]
jk = next(o for o in new if o.name == 'Jacket'); sl = next((o for o in new if o.name == 'Zip_Slider'), None)
for o in new:
    if o not in (jk, sl): bpy.data.objects.remove(o, do_unlink=True)
for o in (jk, sl):
    if o is None: continue
    o.animation_data_clear()
    if o.data.shape_keys: o.shape_key_clear()   # the zip-open keys are not kept (12 full copies of 135k vertices)
    o.data = o.data.copy(); o.data.transform(o.matrix_world); o.parent = None; o.matrix_world = Matrix.Identity(4)
if sl:
    bpy.ops.object.select_all(action='DESELECT'); jk.select_set(True); sl.select_set(True)
    bpy.context.view_layer.objects.active = jk; bpy.ops.object.join()
me = jk.data; names = [m.name for m in me.materials]
if KEEP_SHELLS != 'all':
    keep = {'Blue_%02d' % int(s) for s in KEEP_SHELLS.split(',')}
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if names[f.material_index].startswith('Blue_') and names[f.material_index] not in keep], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(me); bm.free()
# the black panels draw a brand logo across the front: no logos in this project, so they take the blue of the same
# shell layer (panel geometry and the quilting stay as they are)
ca = me.color_attributes[0]; blue = {}
for p in me.polygons:
    n = names[p.material_index]
    if n.startswith('Blue_'):
        b = blue.setdefault(n[5:], [np.zeros(4), 0])
        for li in p.loop_indices: b[0] += np.array(ca.data[li].color); b[1] += 1
logo_faces = 0
for p in me.polygons:
    n = names[p.material_index]
    if n.startswith('Black_') and n[6:] in blue:
        p.material_index = names.index('Blue_' + n[6:]); c = blue[n[6:]][0] / blue[n[6:]][1]
        for li in p.loop_indices: ca.data[li].color = tuple(c)
        logo_faces += 1
print('J2 logo panels recoloured', logo_faces)
# dark blotches in the source's vertex colours (shoulder blade, front hem) read as holes in the down: each shell layer's
# colours are floored at 70 % of that layer's median, keeping the soft quilting shade above it
lifted = 0
for key, (sm, cnt) in blue.items():
    med = sm / cnt; floor = med[:3] * 0.7
    for p in me.polygons:
        if names[p.material_index] != 'Blue_' + key: continue
        for li in p.loop_indices:
            c = np.array(ca.data[li].color)
            if (c[:3] < floor).any(): c[:3] = np.maximum(c[:3], floor); ca.data[li].color = tuple(c); lifted += 1
print('J2 dark vertex colours lifted', lifted)
# the lining and the innermost shell (white in the source) show through the open underarm of a drop-shoulder puffer
# whenever the arms hang: a dark navy inside reads as the jacket's own shadow, as on a real down jacket
# Blue_00 is the base surface under the 12 alpha-clipped down shells (shell texturing), not an inner layer: it gets
# the shells' blue (its source colours were partly white, which read as holes); only the lining goes dark
inner = 0; b1 = blue['01'][0] / blue['01'][1]
for p in me.polygons:
    n = names[p.material_index]
    if n == 'Lining_00':
        for li in p.loop_indices: ca.data[li].color = (0.006, 0.016, 0.16, 1.0)
        inner += 1
    elif n == 'Blue_00':
        # its material factor is white and the shells' blue lives in their factors (Blue_01 #203cb9), so the base
        # takes that blue as vertex colour (linear)
        for li in p.loop_indices: ca.data[li].color = (0.0144 * 0.9, 0.0452 * 0.9, 0.485 * 0.9, 1.0)
for m in me.materials:
    if m and m.name.split('.')[0] == 'Lining_00' and m.use_nodes:
        b = m.node_tree.nodes.get('Principled BSDF')
        if b and not b.inputs['Base Color'].is_linked: b.inputs['Base Color'].default_value = (0.006, 0.016, 0.16, 1)
print('J2 inner faces darkened', inner)
for i in reversed(range(len(me.materials))):
    if names[i].startswith('Black_'): pass        # left in the slot list (unused), indices stay valid
V0 = np.array([tuple(v.co) for v in me.vertices])              # jacket units
vm = np.full(len(V0), -1)
for p in me.polygons:
    for vi in p.vertices: vm[vi] = p.material_index
is_lin = vm == names.index('Lining_00')
print('J2 verts', len(V0), 'lining', int(is_lin.sum()))

# sleeve membership in the jacket's own frame: outside the torso lining (|x| 1.22) towards the sleeve axis (1.55);
# above the armpit the shoulder cap blends over |x| 0.95..1.35
ax = np.abs(V0[:, 0]); z = V0[:, 2]
def sstep(t): t = np.clip(t, 0, 1); return t * t * (3 - 2 * t)
lo = np.where(z < 2.9, 1.12, 0.95); hi = np.where(z < 2.9, 1.34, 1.38)
SLV = sstep((ax - lo) / (hi - lo))
SLV[z > 3.55] = 0.0                                              # the collar

# ------------------------------------------------------------------ 1-2. scale, deepen the torso, place
yc = 0.02                                                         # jacket torso centre (lining y -0.52..0.56)
V = V0.copy()
CZ0, CZK = 3.50, float(os.environ.get('J2_COLLAR', '0.20'))      # the funnel collar reached the nose: its height x0.20 (x0.45 still hid the mouth and chin)
V[:, 2] = np.where(V[:, 2] > CZ0, CZ0 + (V[:, 2] - CZ0) * CZK, V[:, 2])
V[:, 1] = yc + (V[:, 1] - yc) * (1 + (SY - 1) * (1 - SLV))
V *= K
neck = wpos('neckLower'); chest_y = -0.040                         # body chest centre (z 1.25: y -0.142..0.063)
off = np.array([0.0, chest_y - yc * K, 0.0])
V += off

# body (bind pose) for the shoulder rest height
def body_bvh(parts=None):
    dg = bpy.context.evaluated_depsgraph_get(); vs = []; fs = []
    for ob in (parts or (suit, headg, pants, tee)):
        e = ob.evaluated_get(dg); m = e.to_mesh(); b = len(vs)
        vs += [tuple(e.matrix_world @ v.co) for v in m.vertices]; fs += [tuple(b + i for i in p.vertices) for p in m.polygons]
        e.to_mesh_clear()
    return BVHTree.FromPolygons(vs, fs), np.array(vs)
def signed(bvh, P):
    out = np.full(len(P), 1.0); nrm = np.zeros((len(P), 3))
    for i, p in enumerate(P):
        loc, n, idx, d = bvh.find_nearest(Vector(p), 0.12)
        if loc is None: continue
        out[i] = (Vector(p) - loc).dot(n); nrm[i] = n
    return out, nrm

# rest on the shoulders: lowered from above the shoulders until the shoulder-slope lining (not the collar ring, which
# cannot pass over the head: a jacket goes on open) touches the suit
bvh0, _ = body_bvh((suit,))
top = is_lin & (V0[:, 2] > 3.0) & (V0[:, 2] < 3.55) & (np.abs(V0[:, 0]) > 0.45) & (SLV < 0.5)
best = None
for dz in np.arange(1.10, 0.70, -0.004):
    P = V[top] + np.array([0, 0, dz - 0]) ; s, _ = signed(bvh0, P)
    bad = int((s < GAP * 0.5).sum())
    if bad > 0.01 * len(P): best = dz + 0.004; break
V[:, 2] += best
print('J2 PLACE K', K, 'SY', SY, 'dz', round(best, 3), 'collar top', round(V[:, 2].max(), 3), 'hem', round(V[SLV < 0.5, 2].min(), 3))

# ------------------------------------------------------------------ 3. pose the arms along the sleeves
# The viewer's standing idle holds the arms almost straight down (hand 5.8 cm outside the shoulder over 44 cm, 8 deg).
# Fitting in that pose makes the idle look exactly as fitted: each sleeve is turned about the shoulder joint onto that
# arm line (share SLV, so the torso stays put), then the arm is posed along it.
IDLE = float(os.environ.get('J2_IDLE_DEG', '8'))
PIVS = []
for sg, L in [(1, 'l'), (-1, 'r')]:
    side = (V[:, 0] * sg > 0)
    S = V[(SLV > 0.9) & side & (V0[:, 2] < 3.0)]
    c = S.mean(0); u, s_, vt = np.linalg.svd(S - c); d = vt[0]
    if d[2] > 0: d = -d
    sh = np.array(wpos(L + 'ShldrBend'))
    # The sleeve axis hangs ~10 cm outside the joint (drop shoulder + 6 cm down fill), the idle arm only ~3 cm: in the
    # viewer the skinned sleeve then slid into the torso and the collider tore the underarm open. Turn the sleeve about
    # the top of its own axis (shoulder seam) until the axis meets the idle arm at elbow height.
    piv = c + d * ((sh[2] + float(os.environ.get('J2_PIV', '0.03')) - c[2]) / d[2])
    want = np.array([math.sin(math.radians(IDLE)) * sg, -0.02, -math.cos(math.radians(IDLE))]); want /= np.linalg.norm(want)
    E = sh + want * (0.25 / -want[2])
    a_now = c + d * ((sh[2] - 0.25) - c[2]) / d[2]
    q = Vector(a_now - piv).rotation_difference(Vector(E - piv))
    # only part of the way: the full turn pinched the shoulders in (user: shoulders look narrowed); a loose jacket's
    # sleeve hangs from a wide shoulder and stands off the arm
    q = Quaternion().slerp(q, float(os.environ.get('J2_TURN', '0.70')))
    print('J2 SLEEVE turn', L, round(math.degrees(q.angle), 1), 'deg about', piv.round(3)); PIVS.append(piv.copy())
    # rotation only (no shift: a shift blended over the 3 cm sleeve/torso band tore the shell), the sleeve top barely
    # moves; then the arm is laid along the turned sleeve axis as before
    sel = np.nonzero(side & (SLV > 0))[0]
    for i in sel:
        w = SLV[i]; qi = Quaternion().slerp(q, w) if w < 1 else q
        V[i] = np.array(qi @ Vector(V[i] - piv)) + piv
    S = V[(SLV > 0.9) & side & (V0[:, 2] < 3.0)]
    c = S.mean(0); u, s_, vt = np.linalg.svd(S - c); d = vt[0]
    if d[2] > 0: d = -d
    tq = ((sh[2] - 0.25) - c[2]) / d[2]; aim(L + 'ShldrBend', L + 'ForearmBend', Vector(c + d * tq))
    tq = ((sh[2] - 0.50) - c[2]) / d[2]; aim(L + 'ForearmBend', L + 'Hand', Vector(c + d * tq))
    cuff = V[(SLV > 0.9) & (V[:, 0] * sg > 0)][:, 2].min()
    print('J2 SLEEVE', L, 'axis dir', d.round(3), 'elbow', tuple(round(x, 3) for x in wpos(L + 'ForearmBend')),
          'wrist', tuple(round(x, 3) for x in wpos(L + 'Hand')), 'cuff z', round(cuff, 3))

# ------------------------------------------------------------------ 4. push out of the posed body, spread to the layers
# ease floor (user: wear it with more room): the lining is pushed out to at least this over the T-shirt / pants, by
# region (torso, lower torso, sleeve, shoulder). The shoulder floor stays small so the shoulder line keeps its width.
FL_T, FL_L, FL_S, FL_SH = (float(x) for x in os.environ.get('J2_FLOOR', '0.022,0.030,0.024,0.008').split(','))
# Target silhouette from the user's fit reference (front photo, widths over the widest width, chin->hem = 0..1):
# 0.13 -> 0.74, 0.24 -> 0.82, 0.38 -> 0.92, 0.5-0.75 -> 1.00 (sleeves billow below the elbow), hem 0.90 (rib band).
# So: sloped, not boxy shoulders; ease that grows down the sleeve; gathered cuffs and hem; roomy body.
def _ss(x, a, b): x = np.clip((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x)
def ease_of(V):
    z = V[:, 2]; t = np.clip((1.35 - z) / (1.35 - 0.89), 0, 1)          # down the sleeve, shoulder seam -> cuff
    hem = V[SLV < 0.5, 2].min()
    sleeve = (FL_S * 0.65 + FL_S * 1.4 * _ss(t, 0.25, 0.7)) * (1 - _ss(t, 0.74, 0.9)) + 0.008 * _ss(t, 0.74, 0.9)   # billow, then the rib cuff
    torso = np.where(z < hem + 0.05, 0.010, np.where(z > 1.15, FL_T, FL_L))
    f = np.where(z > 1.30, FL_SH, np.where(SLV > 0.5, sleeve, torso))
    return f, f + 0.010                                                   # floor (push out to), target (pull in past)
def floor_of(V):
    f = ease_of(V)[0]
    return np.where(is_lin, np.maximum(f, GAP), GAP * 0.6)   # the shell layers sit outside the lining: a smaller margin
def push_pass(V, it):
    bvh, _ = body_bvh()
    s, n = signed(bvh, V)
    need = floor_of(V) - s
    vio = np.nonzero((need > 0) & (np.linalg.norm(n, axis=1) > 0))[0]
    print('J2 PUSH pass', it, 'inside(<0)', int((s < 0).sum()), 'under gap', len(vio), 'max', round(float(need.max()) * 1000, 1), 'mm')
    if not len(vio): return V, 0
    D = need[vio, None] * n[vio]
    return spread(V, V[vio], D), len(vio)

def spread(V, PTS, D):
    # the moves are averaged into 8 mm cells first (each cell one move), then spread with a 25 mm gaussian
    cell = {}
    for j in range(len(PTS)):
        key = tuple((PTS[j] // 0.008).astype(int)); c = cell.setdefault(key, [np.zeros(3), np.zeros(3), 0])
        c[0] += PTS[j]; c[1] += D[j]; c[2] += 1
    CP = np.array([c[0] / c[2] for c in cell.values()]); D = np.array([c[1] / c[2] for c in cell.values()])
    kd = kdtree.KDTree(len(CP))
    for j, q in enumerate(CP): kd.insert(Vector(q), j)
    kd.balance()
    sig = 0.025; out = V.copy()
    for i in range(len(V)):
        if kd.find(Vector(V[i]))[2] > 2.5 * sig: continue
        hits = kd.find_range(Vector(V[i]), 2.5 * sig)
        if not hits: continue
        acc = np.zeros(3); ws = 0.0; g = 0.0
        for co, j, dist in hits:
            w = math.exp(-(dist / sig) ** 2); acc += w * D[j]; ws += w; g = max(g, w)
        out[i] = V[i] + acc / ws * g
    return out
# ---- 4a. fit: the source jacket was cut for a bigger, boxier body, so after scaling its lining stood 3-6 cm off the
# CloneX chest, shoulders and sides (the user: "it does not fit"). Pull every lining point that stands further than the
# target ease towards the body; the down shells ride along through the same smooth field, so their loft is kept.
def gap_report(tag, V):
    bvh, _ = body_bvh(); s, _ = signed(bvh, V[is_lin])
    P = V[is_lin]; sl = SLV[is_lin] > 0.5; hi = P[:, 2] > 1.15
    out = {}
    for nm, m in (('torso_up', ~sl & hi), ('torso_low', ~sl & ~hi), ('sleeve', sl)):
        if m.any(): out[nm] = [round(float(np.percentile(s[m], q)) * 1000, 1) for q in (50, 90)]
    print('J2 GAP', tag, 'lining to body mm [median, p90]', out)
    return s
EASE_T, EASE_L, EASE_S = (float(x) for x in os.environ.get('J2_EASE', '0.025,0.040,0.030').split(','))
EASE_SH = float(os.environ.get('J2_EASE_SH', '0.012'))   # shoulders and yoke: wide and relaxed, one ease for both
def pull_pass(V, it):
    bvh, _ = body_bvh(); s, n = signed(bvh, V)
    # above the armpit (z 1.22) the sleeve cap rests on the shoulder like the yoke: same ease, or its corner stands up
    tgt = np.maximum(ease_of(V)[1], np.where(V[:, 2] > 1.30, EASE_SH, 0))
    over = s - tgt
    vio = np.nonzero(is_lin & (over > 0.002) & (np.linalg.norm(n, axis=1) > 0))[0]
    print('J2 PULL pass', it, 'loose lining pts', len(vio), 'max', round(float(over[vio].max()) * 1000 if len(vio) else 0, 1), 'mm')
    if not len(vio): return V, 0
    D = -np.minimum(over[vio], 0.05)[:, None] * n[vio] * 0.8
    return spread(V, V[vio], D), len(vio)
# hem at the hip like the reference (it stopped at the belt): stretch the body below the chest down, sleeves untouched
_z0 = 1.20; _hem0 = V[SLV < 0.5, 2].min(); _f = (_z0 - float(os.environ.get('J2_HEM', '0.915'))) / (_z0 - _hem0)
_low = V[:, 2] < _z0; _w = (1 - SLV)[_low]
V[_low, 2] = V[_low, 2] + (_z0 - (_z0 - V[_low, 2]) * _f - V[_low, 2]) * _w
print('J2 HEM', round(float(_hem0), 3), '->', round(float(V[SLV < 0.5, 2].min()), 3))
gap_report('before', V)
VREF = V.copy()    # the layers' rest offsets, after the sleeve turn and before any push / pull
for it in range(5):
    V, nv = pull_pass(V, it)
    if nv == 0: break
gap_report('after pull', V)
# round the shoulder corners: the sleeve cap and the yoke met in a square, padded-looking corner (user: shoulders too
# broad, make them natural). The base surface around each shoulder seam is relaxed (Laplacian, 25 steps) and the move is
# carried to every layer, so the corner rolls into the sleeve as on a real drop-shoulder down jacket.
adj = [[] for _ in range(len(V))]
for e in me.edges: a, b = e.vertices; adj[a].append(b); adj[b].append(a)
b00 = vm == names.index('Blue_00'); R = np.zeros(len(V), bool)
for pv in PIVS: R |= b00 & (np.linalg.norm(V - pv, axis=1) < float(os.environ.get('J2_ROUND_R', '0.09'))) & (V[:, 2] > pv[2] - 0.05)
Ri = np.nonzero(R)[0]; W = V.copy()
for _ in range(int(os.environ.get('J2_ROUND_N', '25'))):
    W2 = W.copy()
    for i in Ri:
        if adj[i]: W2[i] = W[adj[i]].mean(0)
    W = W2
if len(Ri): V = spread(V, V[Ri], W[Ri] - V[Ri])
print('J2 SHOULDER rounded', len(Ri), 'max move mm', round(float(np.linalg.norm(W[Ri] - V[Ri], axis=1).max() if len(Ri) else 0) * 1000, 1))
for it in range(int(os.environ.get('J2_PUSH_N', '7'))):
    V, nv = push_pass(V, it)
    if nv == 0: break
# what the smooth field left: moved straight out
bvh, _ = body_bvh(); s, n = signed(bvh, V)
need = np.where(is_lin, GAP, GAP * 0.6) - s; fix = (need > 0) & (np.linalg.norm(n, axis=1) > 0)
V[fix] += need[fix, None] * n[fix]      # only the hard clearance here: the ease floor was laid by the smooth passes
s2, _ = signed(bvh, V)
# lock the 12 down shells to the base surface: each shell vertex takes the move of its nearest base vertex (at rest),
# so the layers stay parallel. Pushing every layer on its own let them drift apart under big moves: the inner, lighter
# layers showed through as blotches and the gaps as dark specks.
_b = np.nonzero(vm == names.index('Blue_00'))[0]
_kb = kdtree.KDTree(len(_b))
for k, j in enumerate(_b): _kb.insert(Vector(VREF[j]), k)
_kb.balance()
_sh = np.nonzero(np.array([names[m].startswith('Blue_') and names[m] != 'Blue_00' if m >= 0 else False for m in vm]))[0]
for i in _sh:
    j = _b[_kb.find(Vector(VREF[i]))[1]]
    V[i] = VREF[i] + (V[j] - VREF[j])
print('J2 SHELLS locked to the base', len(_sh))
s2, _ = signed(bvh, V)
print('J2 CLEAR posed: inside', int((s2 < 0).sum()), 'under 5 mm', int((s2 < 0.005).sum()), 'of', len(V))
gap_report('final', V)
# the lining must stay under the down: where it reaches the base surface (Blue_00) it shows through the translucent
# shells as dark patches. Measured against the body this missed the hanging lower front (lining and base nearest body
# points lie in different directions there), so measure it directly: nearest point on the Blue_00 surface, its face
# normal turned outward (same side as the body normal), and hold the lining 4 mm behind it.
from mathutils.bvhtree import BVHTree
_bf = [list(pl.vertices) for pl in me.polygons if pl.material_index == names.index('Blue_00')]
_bvh_b = BVHTree.FromPolygons([tuple(v) for v in V], _bf)
bvh, _ = body_bvh(); sl, nl = signed(bvh, V[is_lin]); lidx = np.nonzero(is_lin)[0]; tucked = 0; crossed0 = 0
LIN_IN = float(os.environ.get('J2_LIN_IN', '0.012'))
for _pass in range(3):
    moved = 0
    for k, i in enumerate(lidx):
        hit = _bvh_b.find_nearest(Vector(V[i]), 0.06)
        if hit[0] is None: continue
        nf = np.array(hit[1]); ref = nl[k] if np.any(nl[k]) else (V[i] - np.array(hit[0]))
        if np.dot(nf, ref) < 0: nf = -nf
        off = float(np.dot(V[i] - np.array(hit[0]), nf))
        if _pass == 0 and off > 0: crossed0 += 1
        if off > -LIN_IN:
            # never closer to the body than the clearance gap: the body normal points out, so moving by -nf lowers sl
            mv = min(off + LIN_IN, max(sl[k] - GAP, 0.0) / max(float(np.dot(nf, nl[k])), 0.3) if np.any(nl[k]) else off + LIN_IN)
            if mv > 1e-5: V[i] -= mv * nf; sl[k] -= mv * max(float(np.dot(nf, nl[k])), 0.0); moved += 1
    tucked += moved
    if moved == 0: break
print('J2 LINING crossing the base before', crossed0)
print('J2 LINING tucked under the base', tucked)

# ------------------------------------------------------------------ 5. weights from the posed suit, un-skin
dg = bpy.context.evaluated_depsgraph_get(); se = suit.evaluated_get(dg); sm = se.to_mesh()
BPT = np.array([tuple(se.matrix_world @ v.co) for v in sm.vertices]); se.to_mesh_clear()
gname = {g.index: g.name for g in suit.vertex_groups}
BW = [[(gname[e.group], e.weight) for e in v.groups if e.weight > 0.001] for v in suit.data.vertices]
ARMB = ('Shldr', 'Forearm', 'Hand', 'Carpal', 'Thumb', 'Index', 'Mid', 'Ring', 'Pinky')
isarm = np.array([any(a in g for a in ARMB for g, w in ([max(b, key=lambda e: e[1])] if b else [])) for b in BW])
kds = {}
for key, mask in (('torso', ~isarm), ('arm', isarm)):
    idx = np.nonzero(mask)[0]; t = kdtree.KDTree(len(idx))
    for i in idx: t.insert(Vector(BPT[i]), int(i))
    t.balance(); kds[key] = t
SKT = {pb.name: pb.matrix @ pb.bone.matrix_local.inverted() for pb in arm.pose.bones}
inv = AW.inverted(); groups = {}; WS = [None] * len(me.vertices)
for i, v in enumerate(me.vertices):
    p = Vector(V[i]); t = float(SLV[i]); acc = {}
    for key, wt in (('torso', 1 - t), ('arm', t)):
        if wt <= 1e-4: continue
        part = {}
        for co, bi, d in kds[key].find_n(p, 6):
            w = 1 / (d + 0.004)
            for g, gw in BW[bi]: part[g] = part.get(g, 0) + gw * w
        ps = sum(part.values()) or 1
        for g, w in part.items(): acc[g] = acc.get(g, 0) + wt * w / ps
    top4 = sorted(acc.items(), key=lambda e: -e[1])[:4]; sw = sum(w for _, w in top4) or 1
    WS[i] = [(g, w / sw) for g, w in top4]
for i, v in enumerate(me.vertices):
    p = Vector(V[i]); ws = WS[i]
    M = Matrix(((0, 0, 0, 0), (0, 0, 0, 0), (0, 0, 0, 0), (0, 0, 0, 0)))
    for g, w in ws: M = M + SKT[g] * w
    v.co = AW @ (M.inverted_safe() @ (inv @ p))
    for g, w in ws:
        vg = groups.get(g) or jk.vertex_groups.new(name=g); groups[g] = vg
        vg.add([i], w, 'REPLACE')
me.update()
for pb in arm.pose.bones: pb.matrix_basis = Matrix.Identity(4)
bpy.context.view_layer.update()
jk.name = 'Jacket2'; me.name = 'Jacket2'
md = jk.modifiers.new('Armature', 'ARMATURE'); md.object = arm
jk.parent = arm; jk.matrix_parent_inverse = arm.matrix_world.inverted()

# bind-pose clearance (the viewer's rest)
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get(); je = jk.evaluated_get(dg); jm = je.to_mesh()
PB = np.array([tuple(je.matrix_world @ v.co) for v in jm.vertices]); je.to_mesh_clear()
bvh, _ = body_bvh(); s3, _ = signed(bvh, PB)
_bvh_pb = BVHTree.FromPolygons([tuple(v) for v in PB], _bf); _cr = 0; _bsl, _bnl = signed(bvh, PB[is_lin])
for k, i in enumerate(np.nonzero(is_lin)[0]):
    hit = _bvh_pb.find_nearest(Vector(PB[i]), 0.06)
    if hit[0] is None: continue
    nf = np.array(hit[1]); ref = _bnl[k] if np.any(_bnl[k]) else (PB[i] - np.array(hit[0]))
    if np.dot(nf, ref) < 0: nf = -nf
    if np.dot(PB[i] - np.array(hit[0]), nf) > -0.001: _cr += 1
print('J2 LINING within 1 mm of / outside the base (bind)', _cr, 'of', int(is_lin.sum()))
print('J2 CLEAR bind: inside', int((s3 < 0).sum()), 'under 5 mm', int((s3 < 0.005).sum()), 'of', len(PB), 'bounds', PB.min(0).round(3), PB.max(0).round(3))

# ------------------------------------------------------------------ materials: Principled, vertex colour as base colour
for m in me.materials:
    nt = m.node_tree; bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    vc = next((n for n in nt.nodes if n.type == 'VERTEX_COLOR'), None)
    tex = next((n for n in nt.nodes if n.type == 'TEX_IMAGE'), None)
    if vc and not tex:
        for l in list(bsdf.inputs['Base Color'].links): nt.links.remove(l)
        nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    m.use_backface_culling = False

bpy.ops.object.select_all(action='DESELECT')
for o in (suit, headg, pants, tee): bpy.data.objects.remove(o, do_unlink=True)
arm.select_set(True); jk.select_set(True); bpy.context.view_layer.objects.active = jk
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_skins=True, export_morph=False,
                          export_animations=False, export_yup=True, export_apply=False, export_colors=True)
print('J2 WROTE', OUT, os.path.getsize(OUT))
