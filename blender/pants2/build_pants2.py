# The user's cargo pants (assets_src/pants2/cargo_pants_rigged.glb) worn by the CloneX body, selectable next to the
# default pants. The pants come with their own 6-bone rig (Hips, Thigh.L/R, Shin.L/R) on a shorter-legged figure
# (hip joints at 0.71 m, the body's at 0.90 m). Fitting, in Blender only:
#   1. retarget: every pants bone is mapped onto the matching body bone (head to head, direction to direction); along
#      the bone the length ratio stretches the cloth, across it one girth scale is used for the whole garment, and the
#      pants' own skin weights blend the bone maps (so pockets and flaps ride along with the cloth under them)
#   2. the waist is set on the body's waist, the hem rests on the shoe tops
#   3. wherever the cloth is closer than GAP to the body it is pushed out, spread with a gaussian (no dents)
#   4. weights copied from the nearest suit points of the same side (arms excluded); the fit is made in the bind pose,
#      so the mesh is exported as it is with the CloneX armature: assets/pants2.glb
# The logo meshes (Logo_*, BeltLogo_*) are a brand mark and are left out.
# Run: blender -b --factory-startup -P blender/pants2/build_pants2.py
import bpy, os, math
import numpy as np
from mathutils import Vector, Matrix, kdtree
from mathutils.bvhtree import BVHTree

ROOT = '/home/user/character'
SRC = ROOT + '/assets_src/pants2/cargo_pants_rigged.glb'
OUT = ROOT + '/assets/pants2.glb'
GAP = float(os.environ.get('P2_GAP', '0.008'))
WAIST = float(os.environ.get('P2_WAIST', '1.005'))   # top of the waistband (the default pants reach 1.00)
HEM = float(os.environ.get('P2_HEM', '0.045'))       # hem height: on the shoe tops, not the floor
DEC = float(os.environ.get('P2_DEC', '0.35'))        # decimate ratio for the 300k-vertex body panel

bpy.ops.import_scene.gltf(filepath=ROOT + '/assets/clonex/clonex.glb')
arm = bpy.data.objects['Genesis8_1Male']; suit = bpy.data.objects['CloneX_Male_SuitGeo']
for o in list(bpy.data.objects):
    if o not in (arm, suit): bpy.data.objects.remove(o, do_unlink=True)
AW = arm.matrix_world
def bh(n): return AW @ arm.pose.bones[n].head

before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=SRC)
new = [o for o in bpy.data.objects if o not in before]
prig = next(o for o in new if o.type == 'ARMATURE')
parts = [o for o in new if o.type == 'MESH' and o.vertex_groups and not o.name.startswith(('Logo_', 'BeltLogo_'))]
for o in new:
    if o is not prig and o not in parts: bpy.data.objects.remove(o, do_unlink=True)
print('P2 parts', len(parts), 'logo meshes left out')
PW = prig.matrix_world
PB = {b.name: (PW @ b.head_local, PW @ b.tail_local) for b in prig.data.bones}

# ------------------------------------------------------------------ 1. bone maps
SV = np.array([tuple(suit.matrix_world @ v.co) for v in suit.data.vertices])
torso = SV[(np.abs(SV[:, 0]) < 0.25)]
def half_width(z):
    s = torso[np.abs(torso[:, 2] - z) < 0.01]; return float(np.abs(s[:, 0]).max())
pz = np.concatenate([np.array([tuple(o.matrix_world @ v.co) for v in o.data.vertices]) for o in parts if o.name == 'Pants_Body'])
ptop = float(pz[:, 2].max()); pwaist = float(np.abs(pz[np.abs(pz[:, 2] - (ptop - 0.03)) < 0.01][:, 0]).max())
R = (half_width(WAIST - 0.03) + 0.012) / pwaist                # girth scale: waistband over the hips with 12 mm ease
print('P2 girth scale', round(R, 3), 'body half waist', round(half_width(WAIST - 0.03), 3), 'pants', round(pwaist, 3))

def bmap(ph, pt, th, tt, radial):
    d = (pt - ph).normalized(); q = d.rotation_difference((tt - th).normalized())
    ax = (tt - th).length / (pt - ph).length
    S = Matrix.Identity(3) * radial + (ax - radial) * Matrix(((d.x * d.x, d.x * d.y, d.x * d.z), (d.y * d.x, d.y * d.y, d.y * d.z), (d.z * d.x, d.z * d.y, d.z * d.z)))
    return Matrix.Translation(th) @ q.to_matrix().to_4x4() @ S.to_4x4() @ Matrix.Translation(-ph)

# hips: girth scale everywhere, placed so the waistband top lands at WAIST and centred on the body front-to-back
RL_T = float(os.environ.get('P2_RLT', '0.80')); RL_S = float(os.environ.get('P2_RLS', '0.86'))
print('P2 leg width scale thigh', RL_T, 'shin', RL_S)
hb, ht = PB['Hips']
cy_body = float(np.median(torso[np.abs(torso[:, 2] - (WAIST - 0.05)) < 0.01][:, 1])); cy_p = float(np.median(pz[np.abs(pz[:, 2] - (ptop - 0.05)) < 0.01][:, 1]))
hip_t = Vector((0, cy_body + (hb.y - cy_p) * R, WAIST - (ptop - hb.z) * R))
M = {'Root': None, 'Hips': Matrix.Translation(hip_t) @ Matrix.Scale(R, 4) @ Matrix.Translation(-hb)}
for s, bs in (('L', 'l'), ('R', 'r')):
    th0, tt0 = PB['Thigh.' + s]; sh0, st0 = PB['Shin.' + s]
    thigh_h = M['Hips'] @ th0                                   # the thigh starts where the hip map puts it
    knee = bh(bs + 'Shin'); foot = bh(bs + 'Foot')
    ank = knee + (foot - knee) * ((knee.z - HEM) / (knee.z - foot.z))   # the shin line carried down to the hem height
    hem_p = st0.z                                                # pants shin tail ~ hem
    # the legs keep more of their own width than the waist: cloth falls straight from the seat and the knee instead of
    # following the thigh and calf (the waist scale on the legs made them read as leggings)
    M['Thigh.' + s] = bmap(th0, tt0, thigh_h, knee, RL_T)
    M['Shin.' + s] = bmap(sh0, st0, knee, ank, RL_S)
M['Root'] = M['Hips']

for o in parts:
    me = o.data; mw = o.matrix_world.copy()
    gi = {g.index: g.name for g in o.vertex_groups}
    for v in me.vertices:
        p = mw @ v.co; acc = Vector((0, 0, 0)); tw = 0
        for e in v.groups:
            if e.weight <= 0: continue
            acc += (M[gi[e.group]] @ p) * e.weight; tw += e.weight
        v.co = acc / tw if tw > 0 else M['Hips'] @ p
    o.modifiers.clear(); o.parent = None; o.matrix_world = Matrix.Identity(4)
    for g in list(o.vertex_groups): o.vertex_groups.remove(g)
    me.update()
bpy.data.objects.remove(prig, do_unlink=True)

# one mesh (one skin in the viewer); the big panel decimated first (300k vertices is far over the body's density)
pb = next(o for o in parts if o.name == 'Pants_Body')
if DEC < 1:
    md = pb.modifiers.new('dec', 'DECIMATE'); md.ratio = DEC
    bpy.context.view_layer.objects.active = pb; bpy.ops.object.modifier_apply(modifier='dec')
bpy.ops.object.select_all(action='DESELECT')
for o in parts: o.select_set(True)
bpy.context.view_layer.objects.active = pb; bpy.ops.object.join()
pt = pb; pt.name = 'Pants2'; me = pt.data; me.name = 'Pants2'
V = np.array([tuple(v.co) for v in me.vertices])
print('P2 merged verts', len(V), 'bounds', V.min(0).round(3), V.max(0).round(3))

# ------------------------------------------------------------------ 3. clearance
sm = suit.data
bvh = BVHTree.FromPolygons([tuple(suit.matrix_world @ v.co) for v in sm.vertices], [tuple(p.vertices) for p in sm.polygons])
def signed(P):
    out = np.full(len(P), 1.0); nrm = np.zeros((len(P), 3))
    for i, p in enumerate(P):
        loc, n, idx, d = bvh.find_nearest(Vector(p), 0.10)
        if loc is None: continue
        out[i] = (Vector(p) - loc).dot(n); nrm[i] = n
    return out, nrm
def spread(V, PTS, D, sig=0.02):
    cell = {}
    for j in range(len(PTS)):
        key = tuple((PTS[j] // 0.008).astype(int)); c = cell.setdefault(key, [np.zeros(3), np.zeros(3), 0])
        c[0] += PTS[j]; c[1] += D[j]; c[2] += 1
    CP = np.array([c[0] / c[2] for c in cell.values()]); DD = np.array([c[1] / c[2] for c in cell.values()])
    kd = kdtree.KDTree(len(CP))
    for j, q in enumerate(CP): kd.insert(Vector(q), j)
    kd.balance(); out = V.copy()
    for i in range(len(V)):
        hits = kd.find_range(Vector(V[i]), 2.5 * sig)
        if not hits: continue
        w = np.array([math.exp(-(h[2] / sig) ** 2) for h in hits]); dv = DD[[h[1] for h in hits]]
        k = int(np.argmax(w)); out[i] = V[i] + dv[k] * 0 + (w[:, None] * dv).sum(0) / max(w.sum(), 1.0)
    return out
s, n = signed(V); print('P2 CLEAR before: inside', int((s < 0).sum()), 'under gap', int((s < GAP).sum()), 'of', len(V))
for it in range(6):
    s, n = signed(V); need = GAP - s; vio = np.nonzero((need > 0) & (np.linalg.norm(n, axis=1) > 0))[0]
    print('P2 push', it, len(vio))
    if not len(vio): break
    V = spread(V, V[vio], need[vio, None] * n[vio] * 1.1)
s, n = signed(V); need = GAP * 0.5 - s; fix = (need > 0) & (np.linalg.norm(n, axis=1) > 0); V[fix] += need[fix, None] * n[fix]
s, _ = signed(V); print('P2 CLEAR after: inside', int((s < 0).sum()), 'under 3 mm', int((s < 0.003).sum()), 'median gap mm', round(float(np.median(s[s < 0.1])) * 1000, 1))
for zz, nm in ((0.70, 'thigh'), (0.49, 'knee'), (0.30, 'calf'), (0.12, 'ankle')):
    k = (np.abs(V[:, 2] - zz) < 0.01) & (s < 0.15)
    print('P2 GAP', nm, 'median mm', round(float(np.median(s[k])) * 1000, 1) if k.any() else '-', 'leg half-width', round(float(np.ptp(V[k & (V[:, 0] > 0), 0]) / 2) if (k & (V[:, 0] > 0)).any() else 0, 3))
for i, v in enumerate(me.vertices): v.co = V[i]
me.update()

# ------------------------------------------------------------------ 4. weights from the suit (same side, no arms)
gname = {g.index: g.name for g in suit.vertex_groups}
BW = [[(gname[e.group], e.weight) for e in v.groups if e.weight > 0.001] for v in sm.vertices]
ARMB = ('Shldr', 'Forearm', 'Hand', 'Carpal', 'Thumb', 'Index', 'Mid', 'Ring', 'Pinky', 'Collar', 'Neck', 'Head', 'Chest')
ok = np.array([bool(b) and not any(a in max(b, key=lambda e: e[1])[0] for a in ARMB) for b in BW]) & (SV[:, 2] < 1.15)
kds = {}
for side, m in (('L', ok & (SV[:, 0] > -0.01)), ('R', ok & (SV[:, 0] < 0.01))):
    idx = np.nonzero(m)[0]; t = kdtree.KDTree(len(idx))
    for i in idx: t.insert(Vector(SV[i]), int(i))
    t.balance(); kds[side] = t
groups = {}
for i in range(len(V)):
    p = Vector(V[i]); acc = {}
    # wider, softer sampling than a tight garment: the loose cloth averages the skin under a larger patch, so it does
    # not copy every muscle bulge of the thigh and calf when the leg moves
    for co, bi, d in kds['L' if V[i, 0] >= 0 else 'R'].find_n(p, 16):
        w = 1 / (d + 0.03)
        for g, gw in BW[bi]: acc[g] = acc.get(g, 0) + gw * w
    top4 = sorted(acc.items(), key=lambda e: -e[1])[:4]; sw = sum(w for _, w in top4) or 1
    for g, w in top4:
        vg = groups.get(g) or pt.vertex_groups.new(name=g); groups[g] = vg
        vg.add([i], w / sw, 'REPLACE')
md = pt.modifiers.new('Armature', 'ARMATURE'); md.object = arm
pt.parent = arm; pt.matrix_parent_inverse = arm.matrix_world.inverted()
# fabric sheen: the source had a full-strength WHITE sheen (exported as KHR_materials_sheen colour 1,1,1), which turns
# black cloth grey at every grazing angle. Real woven cotton/nylon sheen is faint and takes the cloth's own colour
# (Estevez & Kulla 2017, "Production Friendly Microfacet Sheen BRDF"): tint it dark.
for m in me.materials:
    if not m: continue
    m.use_backface_culling = False
    b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None) if m.node_tree else None
    if b and 'Sheen Weight' in b.inputs and b.inputs['Sheen Weight'].default_value > 0:
        b.inputs['Sheen Weight'].default_value = 1.0
        b.inputs['Sheen Tint'].default_value = (0.05, 0.05, 0.055, 1)
        print('P2 sheen tinted', m.name)

bpy.ops.object.select_all(action='DESELECT')
bpy.data.objects.remove(suit, do_unlink=True)
arm.select_set(True); pt.select_set(True); bpy.context.view_layer.objects.active = pt
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_skins=True, export_morph=False,
                          export_animations=False, export_yup=True, export_apply=False)
print('P2 WROTE', OUT, os.path.getsize(OUT))
