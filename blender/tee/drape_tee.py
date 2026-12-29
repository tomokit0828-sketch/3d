# T-shirt drape: the CloneX tee draped on the CloneX body by Blender's cloth solver (gravity, body collision), so it
# hangs like a knit instead of following the skin at a constant offset.
#   blender -b --factory-startup -P blender/tee/drape_tee.py -- <dump.json> assets/tee_drape.json
# The dump (viewer, rest pose, metres, Y up) holds the tee as the viewer builds it (after its clearance pass) and the
# body suit skin. Measured before this pass (scratch teeease.py): chest ease 6.3 cm and a near-constant 12-17 mm gap all
# over, i.e. a shrink-wrapped look. A regular-fit tee carries about 10-15 cm chest ease (RESEARCH_mech_cg.md), hangs
# from the shoulder tops (contact there) and drops straight from the chest to the hem.
#   1. the tee is widened about the torso axis so the chest ease is EASE_CM, sleeves about their own axes likewise
#   2. collar ring pinned (a tee hangs from its neckband), the rest falls under gravity onto the body for FRAMES frames
#      (cotton jersey: soft bending), body = collision object, self-collision on
#   3. out: the draped rest-pose position of every original tee vertex (split seam copies get the same position)
import bpy, json, sys, math, os
import numpy as np
from mathutils import Vector
argv = sys.argv[sys.argv.index('--') + 1:]
D = json.load(open(argv[0])); OUT = argv[1]
EASE_CM = float(argv[2]) if len(argv) > 2 else 15.0
FRAMES = int(argv[3]) if len(argv) > 3 else 70
GROW = float(argv[4]) if len(argv) > 4 else 0.0     # cloth shrink_min = -GROW: the knit's rest length grows by this fraction
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
T = np.array(D['tee']['pos']).reshape(-1, 3); TI = np.array(D['tee']['index']).reshape(-1, 3)
B = np.array(D['body']['pos']).reshape(-1, 3); BI_ = np.array(D['body']['index']).reshape(-1, 3)
to_b = lambda a: np.stack([a[:, 0], -a[:, 2], a[:, 1]], 1)      # viewer Y-up -> Blender Z-up
to_v = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)
# weld split copies
key = {}; rep = np.zeros(len(T), int); U = []
for i, p in enumerate(T):
    k = tuple(np.round(p * 2e4).astype(int))
    if k not in key: key[k] = len(U); U.append(p)
    rep[i] = key[k]
U = np.array(U); F = [tuple(rep[f]) for f in TI if len(set(rep[f])) == 3]
# girth of a horizontal slice (2-D convex hull perimeter), torso only
def girth(P, y0, y1, xm=0.17):
    m = (P[:, 1] > y0) & (P[:, 1] < y1) & (np.abs(P[:, 0]) < xm)
    if m.sum() < 8: return None
    Q = sorted(map(tuple, P[m][:, [0, 2]]))
    cr = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    def half(L):
        h = []
        for q in L:
            while len(h) >= 2 and cr(h[-2], h[-1], q) <= 0: h.pop()
            h.append(q)
        return h
    H = half(Q)[:-1] + half(Q[::-1])[:-1]   # monotone-chain hull
    return sum(math.dist(H[k], H[(k + 1) % len(H)]) for k in range(len(H)))
gt, gb = girth(U, 1.27, 1.30), girth(B, 1.27, 1.30)
s = (gb + EASE_CM / 100) / gt
print('chest girth tee', round(gt * 100, 1), 'body', round(gb * 100, 1), 'scale', round(s, 3))
# widen: torso about the vertical axis through the chest centre, fading to 1 at the collar; sleeves radially about the arm
c = U[(U[:, 1] > 1.2) & (U[:, 1] < 1.32) & (np.abs(U[:, 0]) < 0.17)].mean(0)
W = U.copy()
ycol = U[:, 1].max()
for i, p in enumerate(U):
    f = 1 + (s - 1) * min(1.0, max(0.0, (ycol - 0.03 - p[1]) / 0.08))     # collar keeps its size
    W[i, 0] = c[0] + (p[0] - c[0]) * f; W[i, 2] = c[2] + (p[2] - c[2]) * f
me = bpy.data.meshes.new('tee'); me.from_pydata([tuple(v) for v in to_b(W)], [], F); me.update()
tee = bpy.data.objects.new('tee', me); bpy.context.scene.collection.objects.link(tee)
mb = bpy.data.meshes.new('body'); mb.from_pydata([tuple(v) for v in to_b(B)], [], [tuple(f) for f in BI_]); mb.update()
body = bpy.data.objects.new('body', mb); bpy.context.scene.collection.objects.link(body)
# pin: the neckband, i.e. tee vertices within 1.5 cm of the collar's open edge
from collections import Counter
ec = Counter()
for f in F:
    for a in range(3): ec[tuple(sorted((f[a], f[(a + 1) % 3])))] += 1
bverts = {v for e, n in ec.items() if n == 1 for v in e}
collar = [v for v in bverts if U[v, 1] > ycol - 0.06 and abs(U[v, 0]) < 0.11]
cp = U[collar]
pin = tee.vertex_groups.new(name='pin')
for i, p in enumerate(U):
    d = np.min(np.linalg.norm(cp - p, axis=1)) if len(cp) else 1
    if d < 0.015: pin.add([i], 1.0, 'REPLACE')
print('collar edge verts', len(collar), 'pinned', sum(1 for i in range(len(U)) if any(g.group == pin.index for g in me.vertices[i].groups)))
col = body.modifiers.new('col', 'COLLISION'); body.collision.thickness_outer = 0.004; body.collision.thickness_inner = 0.003; body.collision.cloth_friction = 8
cl = tee.modifiers.new('cloth', 'CLOTH'); st = cl.settings; cs = cl.collision_settings
# mass is per vertex: a real tee is about 0.15 kg over these ~3900 vertices; 0.15 per vertex (590 kg in all) stretched the
# knit down under gravity and narrowed it (chest ease 7.5 -> 5.0 cm). Light and hard to stretch, soft to bend:
st.quality = 12; st.mass = float(os.environ.get('TEE_MASS', '0.02')); st.air_damping = 1.0
st.tension_stiffness = st.compression_stiffness = 40; st.shear_stiffness = 10; st.bending_stiffness = 0.02
st.tension_damping = st.compression_damping = st.shear_damping = 5
st.vertex_group_mass = 'pin'
st.shrink_min = -GROW   # Blender cloth: a negative shrink grows the cloth's rest lengths (ease without moving the collar)
cs.collision_quality = 5; cs.distance_min = 0.003; cs.use_self_collision = True; cs.self_distance_min = 0.002
sc = bpy.context.scene; sc.frame_start = 1; sc.frame_end = FRAMES; cl.point_cache.frame_end = FRAMES
for f in range(1, FRAMES + 1):
    sc.frame_set(f)
    if f % 10 == 0: print('frame', f, flush=True)
dg = bpy.context.evaluated_depsgraph_get(); ev = tee.evaluated_get(dg)
R = to_v(np.array([tuple(v.co) for v in ev.data.vertices]))
print('moved median mm', round(1000 * float(np.median(np.linalg.norm(R - U, axis=1))), 1), 'max', round(1000 * float(np.linalg.norm(R - U, axis=1).max()), 1))
json.dump({'pos': [round(float(x), 5) for x in R[rep].reshape(-1)], 'note': 'rest-pose world positions (m, Y up) of the CloneX tee after the Blender drape', 'ease_cm': EASE_CM}, open(OUT, 'w'))
print('WROTE', OUT)
