# Joint pass, exec'd by build_skeleton.py after containment (it uses PARTS, BM, BI, POSES, TREES, WIND, MARGIN, CREASE).
# Containment moves and shrinks every part on its own, so a bone came out of it 10-35 mm short of its partner (the
# shoulder bearing 35 mm off the glenoid, the clavicle 30 mm off the sternum) or sunk into it (the femoral neck 23 mm
# into the hip bone). A mechanism is physical only if every joint keeps its two members in contact through the whole
# range of motion and no two links occupy the same space (kinematic pair: surface contact between the members,
# Reuleaux's lower pairs). So, over all the dumped poses at once:
#   1. close: for each articulation (blender/common/joints.py), in the pose where it gapes most, both members are
#      drawn out locally toward each other, the larger member drawn the most (a glenoid neck grows out of the
#      scapula rather than the small bearing growing a spike). Smooth radial falloff, so it reads as a neck or boss.
#   2. clear: in every pose, a member that another link passes into is carved: its vertices inside the intruder are
#      pushed onto the intruder's surface + CLEAR. The larger member is carved (the hip bone takes the socket of the
#      femoral head: the acetabulum is the swept envelope of the head over the motion), the dent is relaxed into its
#      surroundings so it has no torn rim.
#   3. close / clear repeat until both stop improving. Last, any vertex the pass moved out of the skin is pulled back.
import os, sys, re
from joints import pairs, is_cable
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import numpy as _np

CLEAR = 0.0006          # clearance left after carving (m)
OPEN_OK = 0.0012        # a joint gap under this is contact (m)
O = {o.name: o for o in PARTS}
JP = [(O[a], O[b], g) for a, b, g in pairs(list(O)) if O[a]['bone'] != O[b]['bone']]
GROUPS = {}
for A, B, g in JP: GROUPS.setdefault(g, []).append((A, B))
JSET = {frozenset((A.name, B.name)) for A, B, g in JP}
_RI = {b: BM['rest'][b].inverted() for b in range(len(BM['rest']))}
def to_pose(o, p): b = BI[o['bone']]; return BM[p][b] @ _RI[b]
def rel(A, B, p): return to_pose(A, p).inverted() @ to_pose(B, p)     # B's rest frame -> A's rest frame, in pose p
def co(o): a = _np.zeros(len(o.data.vertices) * 3); o.data.vertices.foreach_get('co', a); return a.reshape(-1, 3)
def set_co(o, a): o.data.vertices.foreach_set('co', a.reshape(-1)); o.data.update()
def faces(o): return [tuple(p.vertices) for p in o.data.polygons]
_F = {o.name: faces(o) for o in PARTS}
def tree(o, M=None):
    V = [Vector(v) for v in co(o)]
    if M is not None: V = [M @ v for v in V]
    return BVHTree.FromPolygons(V, _F[o.name]), V
def size(o):
    a = co(o); return float(_np.linalg.norm(a.max(0) - a.min(0)))
SIZE = {o.name: size(o) for o in PARTS}
def bbox(V): a = _np.array([tuple(v) for v in V]); return a.min(0), a.max(0)
def closest(A, B, p):
    """gap between A and B in pose p, with the closest points, both in A's rest frame"""
    M = rel(A, B, p); tA, VA = tree(A); tB, VB = tree(B, M)
    best = (1e9, None, None)
    for v in VB[::max(1, len(VB) // 600)]:
        loc = tA.find_nearest(v)[0]
        if loc is not None and (loc - v).length < best[0]: best = ((loc - v).length, loc.copy(), v.copy())
    for v in VA[::max(1, len(VA) // 600)]:
        loc = tB.find_nearest(v)[0]
        if loc is not None and (loc - v).length < best[0]: best = ((loc - v).length, v.copy(), loc.copy())
    return best
def inside(t, p):
    votes = 0
    for d in (Vector((0.577, 0.577, 0.577)), Vector((-0.6, 0.48, 0.64)), Vector((0.31, -0.8, 0.51))):
        n, o = 0, p.copy()
        for _ in range(40):
            h = t.ray_cast(o, d)
            if h[0] is None: break
            n += 1; o = h[0] + d * 1e-5
        votes += n % 2
    return votes >= 2
def stretch(o, at, disp, rho):
    """move o's vertices near `at` (o's rest frame) by disp, radial falloff (1-(d/rho)^2)^2"""
    a = co(o); d = _np.linalg.norm(a - _np.array(tuple(at)), axis=1)
    w = _np.clip(1 - (d / rho) ** 2, 0, 1) ** 2
    a += w[:, None] * _np.array(tuple(disp))[None, :]; set_co(o, a)
MOVED = {o.name: _np.zeros(len(o.data.vertices), bool) for o in PARTS}
ORIG = {o.name: co(o).copy() for o in PARTS}   # the contained shapes, before this pass

def close_round():
    fixed, worst = 0, 0.0
    for g, L in GROUPS.items():
        # the pose where this joint gapes most (the group's best pair in each pose)
        gp = []
        for p in POSES:
            gp.append(min((closest(A, B, p) + (A, B) for A, B in L), key=lambda r: r[0]) + (p,))
        gap, pa, pb, A, B, p = max(gp, key=lambda r: r[0])
        worst = max(worst, gap)
        if gap <= OPEN_OK: continue
        sA, sB = SIZE[A.name], SIZE[B.name]; fA = sA / (sA + sB)
        need = (pb - pa) * ((gap + 0.0004) / gap)                        # A's frame: from A's point to B's point, a hair past
        rho = min(0.04, max(0.010, 1.2 * gap + 0.008))
        stretch(A, pa, need * fA, rho)
        Minv = rel(A, B, p).inverted()
        pbB = Minv @ pb; needB = (Minv.to_3x3() @ (-need)) * (1 - fA)
        stretch(B, pbB, needB, rho)
        for o, at in ((A, pa), (B, pbB)):
            MOVED[o.name] |= _np.linalg.norm(co(o) - _np.array(tuple(at)), axis=1) < rho
        fixed += 1
    return fixed, worst

def clear_round():
    n_pairs, deep = 0, 0.0
    names = list(O)
    for p in POSES:
        PV = {}
        for o in PARTS:
            M = to_pose(o, p); a = co(o); PV[o.name] = (a @ _np.array(M.to_3x3()).T) + _np.array(tuple(M.translation))
        BB = {n: (v.min(0), v.max(0)) for n, v in PV.items()}
        for i, na in enumerate(names):
            for nb in names[i + 1:]:
                A, B = O[na], O[nb]
                if A['bone'] == B['bone'] or (is_cable(na) and is_cable(nb)): continue
                (a0, a1), (b0, b1) = BB[na], BB[nb]
                if (a0 > b1).any() or (b0 > a1).any(): continue
                # carve the larger member; the smaller one keeps its shape
                C, K = (A, B) if SIZE[na] >= SIZE[nb] else (B, A)
                M = rel(C, K, p); tK, VK = tree(K, M); kb0, kb1 = bbox(VK)
                a = co(C); hit = False; disp = _np.zeros_like(a)
                for vi in _np.nonzero(((a >= kb0) & (a <= kb1)).all(1))[0]:
                    v = Vector(a[vi])
                    if not inside(tK, v): continue
                    loc = tK.find_nearest(v)[0]
                    if loc is None: continue
                    dv = loc - v; dep = dv.length
                    if dep < 0.0002: continue
                    disp[vi] = tuple(dv + dv.normalized() * CLEAR); deep = max(deep, dep); hit = True
                if not hit: continue
                # relax the dent into its rim: spread each push over 4 mm (no torn edge), never weaker than the push itself
                mv = _np.nonzero(_np.linalg.norm(disp, axis=1) > 0)[0]
                spread = _np.zeros_like(a)
                for vi in mv:
                    d = _np.linalg.norm(a - a[vi], axis=1); w = _np.clip(1 - (d / 0.004) ** 2, 0, 1) ** 2; w[vi] = 0
                    spread += w[:, None] * disp[vi][None, :] * 0.35
                tot = disp + spread * (_np.linalg.norm(disp, axis=1) == 0)[:, None]
                set_co(C, a + tot); MOVED[C.name] |= _np.linalg.norm(tot, axis=1) > 0
                n_pairs += 1
    return n_pairs, deep

_JC = os.environ.get('JOINT_CACHE')   # scratch npz of the state after the close/clear rounds (to iterate the sockets)
if _JC and os.path.exists(_JC):
    _c = _np.load(_JC)
    MOVED = {}
    for o in PARTS:
        _sk = os.environ.get('SKEL_CACHE_SKIP')
        if o.name in _c.files and len(_c[o.name]) == len(o.data.vertices) and not (_sk and re.search(_sk, o.name)):
            set_co(o, _c[o.name]); MOVED[o.name] = _c['M_' + o.name]
        else: MOVED[o.name] = _np.zeros(len(o.data.vertices), bool); print('JOINT cache: fresh shape for', o.name, flush=True); _ROUNDS = 0; print('JOINT cache loaded', flush=True)
else: _ROUNDS = int(os.environ.get('JOINT_ROUNDS', '4'))
for rnd in range(_ROUNDS):
    f, w = close_round()
    c, d = clear_round()
    print('JOINT round', rnd, 'closed', f, 'worst gap mm', round(w * 1000, 1), 'carved pairs', c, 'deepest mm', round(d * 1000, 1), flush=True)
    if f == 0 and c == 0: break
if _JC and _ROUNDS:
    _np.savez(_JC, **{o.name: co(o) for o in PARTS}, **{'M_' + o.name: MOVED[o.name] for o in PARTS})


# 4. sockets: a member buried in its partner (the femoral neck 12 mm inside the hip bone, the mandible inside the skull)
#    cannot be cleared by moving vertices: the cavity is inside the partner's solid, where it has no vertices. So the larger
#    member gets a real socket: boolean DIFFERENCE with the smaller member's swept volume, sampled at every pose where
#    they overlap, dilated by CLEAR (exact solver, self-intersecting cutter allowed).
import bpy, time as _time
_TC = {}
def rtree(o):
    """o's BVH in its own rest frame, cached until o changes"""
    k = (o.name, len(o.data.vertices))
    if k not in _TC: t, V = tree(o); _TC[k] = (t, bbox(V))
    return _TC[k]
def pen_depth(A, B, p, n=300):
    """deepest sampled vertex of B inside A in pose p (m)"""
    M = rel(A, B, p); tA, (b0, b1) = rtree(A)
    w = co(B); w = w[::max(1, len(w) // n)] @ _np.array(M.to_3x3()).T + _np.array(tuple(M.translation))
    m = ((w >= b0) & (w <= b1)).all(1); worst = 0.0
    for v in w[m]:
        v = Vector(v)
        if not inside(tA, v): continue
        loc = tA.find_nearest(v)[0]
        if loc is not None: worst = max(worst, (loc - v).length)
    return worst
def limb(n):
    r = O[n]['region']
    if r in ('arm', 'hand'): return n[0] + 'arm'
    if r == 'leg': return n[0] + 'leg'
    return 'trunk'
def mvol(me):
    import bmesh
    bm = bmesh.new(); bm.from_mesh(me); v = bm.calc_volume(signed=False); bm.free(); return v
def mbox(me):
    a = _np.zeros(len(me.vertices) * 3); me.vertices.foreach_get('co', a); a = a.reshape(-1, 3); return a.min(0), a.max(0)
def edge_use(me):
    from collections import Counter
    c = Counter()
    for q in me.polygons:
        vs = list(q.vertices)
        for i in range(len(vs)): c[tuple(sorted((vs[i], vs[(i + 1) % len(vs)])))] += 1
    return c
def ball_cutter(C, K, poses):
    """an articulation: the socket is a ball about the joint pivot (the origin of whichever member's bone is the child
    of the joint), radius = the farthest point of K inside C over the poses + CLEAR. A pose sweep of a large rotation
    (thumb, knee, hip) came out of the exact solver as a near-empty part (jt7: HipBone_l, lFemur, lThumbBone1 rejected
    at 0-9 % volume); a sphere is a clean manifold and is what a ball-and-socket bearing is."""
    tC, (b0, b1) = rtree(C); pts = []
    Kv = co(K); Kv = Kv[::max(1, len(Kv) // 500)]
    piv = {}
    for p in poses:
        M = rel(C, K, p); w = Kv @ _np.array(M.to_3x3()).T + _np.array(tuple(M.translation))
        m = ((w >= b0) & (w <= b1)).all(1)
        pts += [v for v in w[m] if inside(tC, Vector(v))]
        piv.setdefault('K', []).append(tuple(M @ BM['rest'][BI[K['bone']]].translation))
    if not pts: return None
    P = _np.array(pts); c = P.mean(0)
    cand = [_np.array(piv['K']).mean(0), _np.array(tuple(BM['rest'][BI[C['bone']]].translation))]
    pv = min(cand, key=lambda q: _np.linalg.norm(q - c))
    r = float(_np.linalg.norm(P - pv, axis=1).max()) + CLEAR
    if r > 0.45 * SIZE[C.name] or r > 0.045: return None
    import bmesh
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=4, radius=r)
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(tuple(pv)))
    me = bpy.data.meshes.new('cut'); bm.to_mesh(me); bm.free(); return me
def sweep_cutter(C, K, poses):
    Kv = co(K); kn = _np.zeros(len(Kv) * 3); K.data.vertices.foreach_get('normal', kn); kn = kn.reshape(-1, 3)
    V, F = [], []
    for p in poses:
        M = rel(C, K, p); R = _np.array(M.to_3x3()); t = _np.array(tuple(M.translation))
        w = (Kv + kn * CLEAR) @ R.T + t; off = len(V)
        V += [tuple(x) for x in w]; F += [tuple(i + off for i in f) for f in _F[K.name]]
    me = bpy.data.meshes.new('cut0'); me.from_pydata(V, [], F); me.update()
    tmp = bpy.data.objects.new('cut0', me); bpy.context.scene.collection.objects.link(tmp)
    # the copies overlap each other: fuse them into one closed envelope first (voxel remesh, 0.7 mm), so the boolean
    # gets two clean manifolds and needs no self-intersection handling (which is very slow in the exact solver)
    rm = tmp.modifiers.new('env', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = 0.0007; rm.adaptivity = 0.0
    env = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(tmp); bpy.data.meshes.remove(me); return env
def socket(C, K, poses, ball=False):
    me = ball_cutter(C, K, poses) if ball else sweep_cutter(C, K, poses)
    if me is None: return False
    env = me
    cut = bpy.data.objects.new('cut', me); bpy.context.scene.collection.objects.link(cut); cut.matrix_world = C.matrix_world
    # the close/clear stretches can fold a part through itself; the exact solver (no self-intersection mode) then
    # classifies the wrong side and returns nothing (jt8: HipBone_l <- lFemoralNeck ball, 0 % volume). A voxel remesh
    # first rebuilds the part as one clean closed solid
    keep0 = C.data; vox = min(0.0008, max(0.0004, SIZE[C.name] / 80))
    m2 = C.modifiers.new('pre', 'REMESH'); m2.mode = 'VOXEL'; m2.voxel_size = vox; m2.adaptivity = 0.0
    pre = bpy.data.meshes.new_from_object(C.evaluated_get(bpy.context.evaluated_depsgraph_get())); C.modifiers.remove(m2)
    C.data = pre
    md = C.modifiers.new('sock', 'BOOLEAN'); md.operation = 'DIFFERENCE'; md.solver = 'EXACT'; md.object = cut
    n0 = len(C.data.vertices)
    new = bpy.data.meshes.new_from_object(C.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    eV = [v.co.copy() for v in env.vertices]; eT = BVHTree.FromPolygons(eV, [tuple(q.vertices) for q in env.polygons])
    C.modifiers.remove(md); bpy.data.objects.remove(cut); bpy.data.meshes.remove(me)
    C.data = keep0; bpy.data.meshes.remove(pre); n0 = len(keep0.vertices)
    if len(new.vertices) < 50:   # the solver lost the part: keep the old one
        print('  REJECT', C.name, '<-', K.name, 'empty', flush=True)
        bpy.data.meshes.remove(new); return False
    keep = C.data; C.data = new   # the original stays until the result has passed the checks below
    # the exact boolean leaves non-manifold seams where the cutter crossed folds of the part, and imprints the dense
    # cutter: re-voxelise (as fuse() does after its cuts), relax lightly, and decimate back to the part's budget
    vox = min(0.0008, max(0.0004, SIZE[C.name] / 80))
    for mt, kw in (('REMESH', dict(mode='VOXEL', voxel_size=vox, adaptivity=0.0)),):
        m2 = C.modifiers.new('m', mt)
        for k2, v2 in kw.items(): setattr(m2, k2, v2)
        nm = bpy.data.meshes.new_from_object(C.evaluated_get(bpy.context.evaluated_depsgraph_get())); C.modifiers.remove(m2)
        old = C.data; C.data = nm; bpy.data.meshes.remove(old)
    budget = max(1500, int(n0 * 1.15))
    if len(C.data.vertices) > budget:
        m2 = C.modifiers.new('dc', 'DECIMATE'); m2.ratio = budget / len(C.data.vertices)
        nm = bpy.data.meshes.new_from_object(C.evaluated_get(bpy.context.evaluated_depsgraph_get())); C.modifiers.remove(m2)
        old = C.data; C.data = nm; bpy.data.meshes.remove(old)
    # acceptance (jt6 lost lFemur to 98 vertices / 0 volume and Rib_9_l to 8 vertices, and grew lPatella and
    # rHumerus where the difference came out as a union): a socket only takes material away, so the result must be
    # closed, inside the old bounding box (+1 mm), and keep 55-100.5 % of the old volume; otherwise the old part stays
    v0, v1 = mvol(keep), mvol(C.data); b0, b1 = mbox(keep), mbox(C.data)
    nb = sum(1 for e in edge_use(C.data).values() if e != 2)
    good = v0 > 0 and (0.4 if ball else 0.55) * v0 <= v1 <= 1.005 * v0 and (b1[0] >= b0[0] - 0.001).all() and (b1[1] <= b0[1] + 0.001).all() and nb == 0
    if not good:
        print('  REJECT', C.name, '<-', K.name, 'vol', round(v1 / max(v0, 1e-12), 2), 'bad edges', nb, flush=True)
        bad = C.data; C.data = keep; bpy.data.meshes.remove(bad); return False
    bpy.data.meshes.remove(keep)
    for q in C.data.polygons: q.use_smooth = True
    _F[C.name] = faces(C)
    # only the socket wall moved: the vertices within 3 mm of the cutter
    MOVED[C.name] = _np.array([(eT.find_nearest(v.co)[0] - v.co).length < 0.003 for v in C.data.vertices], bool)
    return True
names = list(O); nsock = 0
def posed_bb(o, p):
    M = to_pose(o, p); w = co(o) @ _np.array(M.to_3x3()).T + _np.array(tuple(M.translation)); return w.min(0), w.max(0)
BBP = {p: {n: posed_bb(O[n], p) for n in names} for p in POSES}
# socket cutting is off by default: measured on the FAST build (endo_audit, open+pen sums over 10 poses) the rounds alone
# gave 406 + 1397 mm; sweep sockets 1494 + 1975, ball sockets 2242 + 1337. A cut cavity is wider than the member in all
# poses but the one that shaped it, so joints that the rounds had closed opened again (femur-patella 0 -> 30 mm).
SOCKETS = os.environ.get('SKEL_SOCKETS', '0') == '1'
for i, na in enumerate(names if SOCKETS else []):
    for nb in names[i + 1:]:
        A, B = O[na], O[nb]
        if A['bone'] == B['bone'] or (is_cable(na) and is_cable(nb)): continue
        if limb(na) != limb(nb) and 'trunk' not in (limb(na), limb(nb)): continue   # arm against leg: the body's own skin contact
        ov = [p for p in POSES if not ((BBP[p][na][0] > BBP[p][nb][1]).any() or (BBP[p][nb][0] > BBP[p][na][1]).any())]
        if not ov: continue
        C, K = (A, B) if SIZE[na] >= SIZE[nb] else (B, A)
        hit = [p for p in ov if max(pen_depth(C, K, p), pen_depth(K, C, p)) > 0.0008]
        if not hit: continue
        _t0 = _time.time(); jt = frozenset((na, nb)) in JSET; ok = socket(C, K, ov if jt else hit, ball=jt)
        nsock += ok
        print('SOCKET', C.name, round(_time.time() - _t0, 1), 's', '<-', K.name, len(hit), 'poses', 'ok' if ok else 'FAILED', flush=True)
print('JOINT sockets', nsock, flush=True)

# back inside the skin. A vertex pull-back along the nearest skin normal failed (jreal2: 30k vertices pulled, outside
# 1200 -> 1900 per pose, penetration 1218 -> 4905 mm): on thin fingers the nearest skin is often the next finger's, and a
# pushed vertex dents its part. So:
#   - hand parts (phalanges, metacarpals, carpus) go back to their contained shape: the rounds stretched the left
#     phalanges out of the finger skin, and finger joints are left as containment built them
#   - any other part that the pass took out of the skin is contained again by the build's own rigid containment
#     (moved or scaled as a whole, toward its joint anchor), on that part alone
def _outside(o, step=1):
    b = BI[o['bone']]; a = co(o)[::step]
    for p in POSES:
        Mp = BM[p][b] @ _RI[b]; tr = TREES[p][o['region']]
        for v in a:
            w = Mp @ Vector(v); loc, nrm, fi, dist = tr.find_nearest(w)
            if loc is not None and 0 < (w - loc).dot(nrm) < CREASE - MARGIN and WIND[p](w) < 0.5: return True   # the final OUTSIDE test
    return False
# jreal3 restored every hand part and re-contained the rest: outside went to 0 but the finger joints reopened (open
# 900 -> 2118 mm) and containment shrank lHumerus to 0.54. Now only a part that really pokes out goes back to its
# contained shape (which was inside); every other part keeps what the rounds gave it.
back = [o.name for o in PARTS if len(ORIG[o.name]) == len(o.data.vertices) and _outside(o)]
for o in PARTS:
    if o.name in back: set_co(o, ORIG[o.name])
print('JOINT parts back to their contained shape', len(back), back, flush=True)
