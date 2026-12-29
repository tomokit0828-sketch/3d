# Endoskeleton physics audit: is the skeleton one connected, non-interpenetrating mechanism in every dumped pose?
#   blender -b --factory-startup -P blender/check/endo_audit.py -- blender/check/body.json assets/ar7_skeleton.glb out.json
# Each GLB part is rigid on one CloneX bone (extras bone / rest). In pose p a vertex goes to BM[p][bone] @ rest^-1 @ v,
# exactly as the viewer attaches it. Measured per pose:
#   joints : the anatomical articulations of blender/common/joints.py. gap = closest surface distance; a joint is
#            "open" when gap > 3 mm (a real joint keeps its surfaces in contact, or a few mm of cartilage).
#   pen    : vertices of part A inside part B (closed-mesh inside test by ray parity), depth = distance to B's surface,
#            for every pair of parts on different bones, counted when deeper than 2 mm. Cable segments overlapping each
#            other are one cable and are not counted.
import bpy, sys, json, math, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
from joints import pairs, is_cable
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
argv = sys.argv[sys.argv.index('--') + 1:]
BODY, GLB, OUT = argv[:3]
ONLY = argv[3].split(',') if len(argv) > 3 else None
D = json.load(open(BODY)); BI = {n: i for i, n in enumerate(D['bones'])}; PAR = D['parents']
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
bpy.ops.import_scene.gltf(filepath=GLB)
def M4(a): return Matrix(((a[0], a[4], a[8], a[12]), (a[1], a[5], a[9], a[13]), (a[2], a[6], a[10], a[14]), (a[3], a[7], a[11], a[15])))
parts = []
for o in bpy.data.objects:
    if o.type != 'MESH' or 'bone' not in o: continue
    mw = o.matrix_world.copy()
    V = [mw @ v.co for v in o.data.vertices]; F = [tuple(p.vertices) for p in o.data.polygons]
    if not V: continue
    # glTF import is Z-up: convert back to the viewer's Y-up metres
    C = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
    V = [C @ v for v in V]
    rest = M4(list(o['rest']))
    pt = dict(name=o.name.split('.')[0], bone=o['bone'], V=V, F=F, restInv=rest.inverted())
    if o.get('follow') == 'blend':   # a flexible run skinned to several bones by rest height (build_skeleton round 8)
        wr = list(o['wr'])
        pt['wb'] = list(o['wb']); pt['wrInv'] = [M4(wr[16 * k:16 * k + 16]).inverted() for k in range(len(pt['wb']))]
        ss = lambda t: (lambda u: u * u * (3 - 2 * u))(min(max(t, 0.0), 1.0))
        if 'wp' in o:   # plane boundaries (layers.py: tendons): point wp_k, normal wn_k, half width wh_k before bone k+1
            wp, wn, whs = list(o['wp']), list(o['wn']), list(o['wh'])
            P = [Vector(wp[3 * k:3 * k + 3]) for k in range(len(whs))]; N = [Vector(wn[3 * k:3 * k + 3]) for k in range(len(whs))]
            def _w(v):
                t = [1.0] + [ss((v - p).dot(n) / (2 * h) + 0.5) for p, n, h in zip(P, N, whs)] + [0.0]
                return [t[k] - t[k + 1] for k in range(len(whs) + 1)]
            pt['W'] = [_w(v) for v in V]
        else:           # rest-height boundaries (spine runs)
            wy, wh = list(o['wy']), float(o['wh'])
            def _w(y):
                t = [1.0] + [ss((y - yk + wh) / (2 * wh)) for yk in wy] + [0.0]
                return [t[k] - t[k + 1] for k in range(len(wy) + 1)]
            pt['W'] = [_w(v.y) for v in V]
    parts.append(pt)
print('PARTS', len(parts))
def anc(b, k=3):
    out = []; i = BI[b]
    for _ in range(k):
        i = PAR[i]
        if i < 0: break
        out.append(D['bones'][i])
    return out
def posed(pt, pose):
    if 'wb' in pt:
        Ms = [M4(D['poses'][pose]['bones'][BI[b]]) @ ri for b, ri in zip(pt['wb'], pt['wrInv'])]
        return [sum(((Mk @ v) * wk for Mk, wk in zip(Ms, ws) if wk > 0), Vector()) for v, ws in zip(pt['V'], pt['W'])]
    M = M4(D['poses'][pose]['bones'][BI[pt['bone']]]) @ pt['restInv']
    return [M @ v for v in pt['V']]
def sub(V, n=400):
    s = max(1, len(V) // n); return V[::s]
def inside(tree, p):
    # ray parity along 3 directions, majority vote (robust to grazing hits)
    votes = 0
    for d in (Vector((0.577, 0.577, 0.577)), Vector((-0.6, 0.48, 0.64)), Vector((0.31, -0.8, 0.51))):
        n, o = 0, p.copy()
        for _ in range(40):
            h = tree.ray_cast(o, d)
            if h[0] is None: break
            n += 1; o = h[0] + d * 1e-5
        votes += n % 2
    return votes >= 2
POSES = list(D['poses'].keys())
# candidate pairs
names = [p['name'] for p in parts]
def trees(pose):
    out = []
    for p in parts:
        V = posed(p, pose); out.append((V, BVHTree.FromPolygons(V, p['F'], epsilon=0.0)))
    return out
def bbox(V):
    xs = [v.x for v in V]; ys = [v.y for v in V]; zs = [v.z for v in V]
    return (min(xs), min(ys), min(zs), max(xs), max(ys), max(zs))
def overlap(b1, b2, m):
    return all(b1[k] - m <= b2[k + 3] and b2[k] - m <= b1[k + 3] for k in range(3))
def gap(A, Bt):
    g = 1e9
    for v in sub(A, 300):
        h = Bt.find_nearest(v)
        if h[0] is not None: g = min(g, (h[0] - v).length)
    return g
def pen(A, Bt, Bbox):
    worst, n = 0.0, 0
    for v in sub(A, 500):
        if not (Bbox[0] <= v.x <= Bbox[3] and Bbox[1] <= v.y <= Bbox[4] and Bbox[2] <= v.z <= Bbox[5]): continue
        if inside(Bt, v):
            h = Bt.find_nearest(v); d = (h[0] - v).length if h[0] is not None else 0
            if d > 0.001: n += 1; worst = max(worst, d)
    return worst, n
R = {}
T0 = trees('rest')
idx = {n: k for k, n in enumerate(names)}
joints = []; GRP = {}
for a, b, g in pairs(names):
    i, k = idx[a], idx[b]
    if parts[i]['bone'] == parts[k]['bone']: continue
    joints.append((i, k)); GRP[(i, k)] = g
print('JOINTS', len(joints))
for pose in POSES:
    if ONLY and pose not in ONLY: continue
    T = T0 if pose == 'rest' else trees(pose); BB = [bbox(V) for V, _ in T]
    openJ, pens, gg = [], [], {}
    for (i, k) in joints:
        g = 0.03 if not overlap(BB[i], BB[k], 0.03) else min(gap(T[i][0], T[k][1]), gap(T[k][0], T[i][1]))
        gg.setdefault(GRP[(i, k)], []).append((g, i, k))
    for grp, L in gg.items():
        g, i, k = min(L)
        if g > 0.003: openJ.append([parts[i]['name'], parts[k]['name'], round(g * 1000, 1)])
    for i in range(len(parts)):
        for k in range(len(parts)):
            if i == k or (parts[i]['bone'] == parts[k]['bone'] and 'wb' not in parts[i] and 'wb' not in parts[k]) or not overlap(BB[i], BB[k], 0.0): continue
            if is_cable(parts[i]['name']) and is_cable(parts[k]['name']): continue
            w, n = pen(T[i][0], T[k][1], BB[k])
            if n and w > 0.002: pens.append([parts[i]['name'], parts[k]['name'], round(w * 1000, 1), n])
    pens.sort(key=lambda r: -r[2]); openJ.sort(key=lambda r: -r[2])
    R[pose] = dict(open=openJ, pen=pens, open_mm=round(sum(r[2] for r in openJ), 1), pen_mm=round(sum(r[2] for r in pens), 1))
    print('POSE', pose, 'open', len(openJ), 'pen', len(pens), 'openSum', R[pose]['open_mm'], 'penSum', R[pose]['pen_mm'], 'worstPen', pens[0] if pens else None, 'worstOpen', openJ[0] if openJ else None, flush=True)
json.dump(R, open(OUT, 'w'), indent=1)
print('TOTAL open', sum(len(R[p]['open']) for p in R), 'pen', sum(len(R[p]['pen']) for p in R),
      'openSum_mm', round(sum(R[p]['open_mm'] for p in R)), 'penSum_mm', round(sum(R[p]['pen_mm'] for p in R)))
