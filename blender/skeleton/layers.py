# Layers over the bones (exec'd by build_skeleton.py after the cable merge, before export; uses its globals).
# The submitted sheets (12-22, the gloss-black cyborg skeletons) keep the bones slim. Their body comes from what is
# layered on the bones:
#   - braided "muscle" sleeves: a dark core inside an open hex/fishnet net, ending in brass bands;
#   - pale tendon cables running over the back of the hand and the top of the foot to every digit, with brass clamps;
#   - yellow wires following each rib.
# Placement rule: each layer sits where its human counterpart is, traced from the sheets (biceps / triceps,
# forearm flexors / extensors, quadriceps / hamstrings, calf / tibialis anterior, extensor tendons, intercostal
# wiring). The sizes come from the room the CloneX skin leaves around each bone in all 10 poses.
# Containment: each ring of a layer is shrunk until no vertex leaves the skin in any pose.
# Sleeves are rigid on the bone they lie on. Tendons cross joints, so they are flexible runs skinned along their bone chain.
#   extras: follow 'blend', wb (bones), wp / wn (boundary point and normal before each bone after the first), wh (per-
#   boundary half width).
import math
from mathutils import Vector
from mathutils.bvhtree import BVHTree

for k in ('sleeve_braid', 'tendon_white', 'brass'):
    if k not in MAT: MAT[k] = from_spec(k)
LBY = {o.name: o for o in PARTS}
SKT = TREES['rest'][next(iter(TREES['rest']))]       # the whole closed skin at rest


def sstep(t): t = min(max(t, 0.0), 1.0); return t * t * (3 - 2 * t)


def plane_weights(v, wp, wn, wh):
    t = [1.0] + [sstep((v - p).dot(n) / (2 * h) + 0.5) for p, n, h in zip(wp, wn, wh)] + [0.0]
    return [t[k] - t[k + 1] for k in range(len(wp) + 1)]


def posed_pts(pts, p, bone=None, blend=None):
    """pts (rest) in pose p: rigid on bone, or blended (wb, wp, wn, wh)"""
    if blend is None:
        b = BI[bone]; M = BM[p][b] @ BM['rest'][b].inverted(); return [M @ q for q in pts]
    wb, wp, wn, wh = blend; Ms = [BM[p][BI[x]] @ BM['rest'][BI[x]].inverted() for x in wb]; out = []
    for q in pts:
        ws = plane_weights(q, wp, wn, wh); out.append(sum(((M @ q) * w for M, w in zip(Ms, ws) if w > 0), Vector()))
    return out


# the bone parts (not the flexible spine runs, not the layers) posed rigidly in every pose, as one BVH per pose: a layer
# must stay out of them too (the audit's penetration test), e.g. the calf against the femur in seiza
BONEPARTS = [o for o in PARTS if 'follow' not in o]
_PB = {}; _PBN = []   # face -> part name (the same order in every pose)
def posed_bones(p):
    if p not in _PB:
        V, F = [], []; _PBN.clear()
        for o in BONEPARTS:
            b = BI[o['bone']]; M = BM[p][b] @ BM['rest'][b].inverted(); k = len(V)
            V += [M @ v.co for v in o.data.vertices]; F += [tuple(i + k for i in f.vertices) for f in o.data.polygons]
            _PBN.extend([o.name] * len(o.data.polygons))
        _PB[p] = BVHTree.FromPolygons(V, F)
    return _PB[p]
_RD = Vector((0.31, 0.87, 0.38)).normalized()
def in_bones(pb, w):
    """inside test by ray parity: the nearest face's normal misreports in the concave corners of a bone part"""
    n, o = 0, w
    for _ in range(24):
        h = pb.ray_cast(o, _RD, 0.3)
        if h[0] is None: break
        n += 1; o = h[0] + _RD * 1e-6
    return n % 2 == 1
CLEAR = 0.0004   # a layer keeps this far off any bone
SKIN_IN = 0.0006   # and this far inside the skin (the bones' own test: no vertex outside it)


WHY = {}   # (reason, pose, part) -> count of the last outside_flags call, for the log
def outside_flags(V, bone=None, blend=None, bones=True):
    bad = [False] * len(V); WHY.clear()
    for p in POSES:
        tree = TREES[p][next(iter(TREES[p]))]; pb = posed_bones(p) if bones else None
        for i, w in enumerate(posed_pts(V, p, bone, blend)):
            if bad[i]: continue
            loc, nrm, fi, dist = tree.find_nearest(w)
            if loc is not None and 0 < (w - loc).dot(nrm) < CREASE - MARGIN and WIND[p](w) < 0.5:
                bad[i] = True; WHY[('skin', p, '')] = WHY.get(('skin', p, ''), 0) + 1; continue
            if pb:
                loc, nrm, fi, dist = pb.find_nearest(w, 0.02)
                if loc is not None and (dist < CLEAR or ((w - loc).dot(nrm) < 0 and in_bones(pb, w))):
                    bad[i] = True; k = ('bone', p, _PBN[fi]); WHY[k] = WHY.get(k, 0) + 1
    return bad


REST_BONES = posed_bones('rest')
def push_out(path, r, passes=4):
    """move a path's points out of the rest bones to r + 0.5 mm off their surface, then smooth"""
    need = r + 0.0006
    for it in range(passes + 1):
        out = []
        for q in path:
            loc, nrm, fi, dist = REST_BONES.find_nearest(q, 0.03)
            if loc is not None and ((q - loc).dot(nrm) < 0 or dist < need): q = loc + nrm * need
            out.append(q)
        path = smooth(out, 1) if it < passes else out   # the last pass is not smoothed, so nothing creeps back in
    return path


def ring_room(C, bone=None, blend=None):
    """per ring centre, the free radius in the worst pose: distance to the skin (inside it) less MARGIN and to the
    nearest bone part less CLEAR; negative where the centre itself is outside the skin or inside a bone"""
    room = [1.0] * len(C)
    for p in POSES:
        tree = TREES[p][next(iter(TREES[p]))]; pb = posed_bones(p)
        for i, w in enumerate(posed_pts(C, p, bone, blend)):
            loc, nrm, fi, d = tree.find_nearest(w)
            out = (w - loc).dot(nrm) > 0 and WIND[p](w) < 0.5
            r = rs = -1.0 if out else d - SKIN_IN
            loc, nrm, fi, d = pb.find_nearest(w, 0.05)
            rb = 1.0 if loc is None else (-1.0 if (w - loc).dot(nrm) < 0 and in_bones(pb, w) else d - CLEAR)
            r = min(r, rb); room[i] = min(room[i], r)
            if DBG is not None: DBG.setdefault(p, []).append('%.1f/%.1f%s' % (rs * 1000, rb * 1000, '' if loc is None else _PBN[fi][:6]))
    if DBG is not None and DBG:
        for p, v in DBG.items(): print('  ROOM', p, v, flush=True)
        DBG.clear()
    return room
DBG = {} if os.environ.get('LAYDBG') else None


def fit_rings(C, R, keep, bone=None, blend=None, frac=0.5):
    """radii capped by the room in the worst pose; the longest run of rings with at least keep left is kept
    (None if it is shorter than frac of the whole)"""
    room = ring_room(C, bone, blend); R = [min(r, m) for r, m in zip(R, room)]
    best, i = (0, 0), 0
    while i < len(R):
        if R[i] < keep: i += 1; continue
        j = i
        while j < len(R) and R[j] >= keep: j += 1
        if j - i > best[1] - best[0]: best = (i, j)
        i = j
    i0, i1 = best
    if i1 - i0 < max(4, frac * len(R)): return None
    return C[i0:i1], R[i0:i1]


def relax_path(C, R, bone=None, blend=None, iters=6, step=1.0, fix_ends=False):
    """move the ring centres (rest) so that in every pose each keeps R + CLEAR off the bones and R + MARGIN inside
    the skin: per ring the largest correction over the poses, taken back to rest through the dominant bone, then
    smoothed. Where bones and skin leave less room than R, fit_rings shrinks the radius afterwards."""
    C = list(C)
    for it in range(iters):
        corr = [Vector() for _ in C]; worst = 0.0
        for p in POSES:
            tree = TREES[p][next(iter(TREES[p]))]; pb = posed_bones(p); W = posed_pts(C, p, bone, blend)
            if blend is None: Ri = [(BM[p][BI[bone]] @ BM['rest'][BI[bone]].inverted()).to_3x3().inverted()] * len(C)
            else:
                Ms = [(BM[p][BI[x]] @ BM['rest'][BI[x]].inverted()).to_3x3().inverted() for x in blend[0]]
                Ri = [Ms[max(range(len(Ms)), key=lambda k: ws[k])] for ws in (plane_weights(q, *blend[1:]) for q in C)]
            for i, w in enumerate(W):
                v = Vector(); r = R[i]
                loc, nrm, fi, d = pb.find_nearest(w, 0.03)
                if loc is not None:
                    sd = (w - loc).dot(nrm); need = r + CLEAR
                    if sd < need: v += nrm * (need - sd)
                loc, nrm, fi, d = tree.find_nearest(w)
                if loc is not None:
                    depth = -(w - loc).dot(nrm); need = r + SKIN_IN
                    if depth < need and (depth > -0.01 or WIND[p](w) < 0.5): v -= nrm * (need - depth)
                v = Ri[i] @ v
                if v.length > corr[i].length: corr[i] = v
                worst = max(worst, v.length)
        if worst < 1e-5: break
        C = [q + c * step for q, c in zip(C, corr)]
        if fix_ends: C = [C[0]] + smooth(C, 1)[1:-1] + [C[-1]]
        else: C = smooth(C, 1)
    return C


def axis_of(names):
    """centroid, unit axis (pointing away from the first part's bone head), min and max along it, of the parts' vertices"""
    P = [v.co.copy() for n in names for v in LBY[n].data.vertices]
    c = sum(P, Vector()) / len(P)
    import numpy as np
    A = np.array([tuple(q - c) for q in P]); a = Vector(np.linalg.svd(A, full_matrices=False)[2][0])
    head = BM['rest'][BI[LBY[names[0]]['bone']]].translation
    if (c - head).dot(a) < 0: a = -a
    ts = [(q - c).dot(a) for q in P]
    return c, a, min(ts), max(ts)


def part_tree(names):
    V, F = [], []
    for n in names:
        o = LBY[n]; k = len(V); V += [v.co.copy() for v in o.data.vertices]; F += [tuple(i + k for i in f.vertices) for f in o.data.polygons]
    return BVHTree.FromPolygons(V, F)


def ray(tree, q, d, far=0.2):
    h = tree.ray_cast(q, d, far)
    return h[3] if h[0] is not None else None


def perp(a, h):
    h = h - a * h.dot(a); return h.normalized() if h.length > 1e-6 else frame(a)[0]


def emit_layer(name, V, F, m, bone, reg, blend=None):
    o = emit_mesh(name, V, F, m, bone, reg)
    if blend:
        wb, wp, wn, wh = blend
        o['follow'] = 'blend'; o['wb'] = list(wb); o['wp'] = [x for q in wp for x in q]; o['wn'] = [x for q in wn for x in q]
        o['wh'] = list(wh); o['wr'] = [x for b in wb for x in D['poses']['rest']['bones'][BI[b]]]
    o['layer'] = 1
    return o


def contained_tube(centres, radii, seg, bone=None, blend=None, flat=1.0, shrink=0.85, tries=10, rmin=0.0003):
    """the tube of rings (centres, radii), each ring shrunk about its centre until it is inside the skin in all poses"""
    R = list(radii)
    for it in range(tries):
        V, F = tube(centres, (lambda u, R=R: R[min(len(R) - 1, int(round(u * (len(R) - 1))))]), seg, flat)
        bad = outside_flags(V, bone, blend); rings = {i // seg for i, b in enumerate(bad) if b and i < len(centres) * seg}
        if bad[-2]: rings.add(0)
        if bad[-1]: rings.add(len(centres) - 1)
        if not rings: return V, F, R, 0
        for i in rings:
            for j in (i - 1, i, i + 1):
                if 0 <= j < len(R): R[j] = max(rmin, R[j] * shrink)
    return V, F, R, len(rings)


def smooth(path, n=2):
    for _ in range(n): path = [path[0]] + [(path[i - 1] + path[i] * 2 + path[i + 1]) / 4 for i in range(1, len(path) - 1)] + [path[-1]]
    return path


def resample(path, step):
    L = [0.0]
    for i in range(1, len(path)): L.append(L[-1] + (path[i] - path[i - 1]).length)
    N = max(4, int(L[-1] / step)); out = []; j = 0
    for i in range(N + 1):
        s = L[-1] * i / N
        while j < len(L) - 2 and L[j + 1] < s: j += 1
        t = (s - L[j]) / max(L[j + 1] - L[j], 1e-9); out.append(path[j].lerp(path[j + 1], t))
    return out


STATS = {'sleeves': 0, 'tendons': 0, 'wires': 0, 'left_outside': 0}

# ---------- 1. braided sleeves on the long bones
SLEEVES = [   # (name, bone parts, t0, t1 along the bone, side hint in rest world, max radius m)
    ('Biceps', ['Humerus'], 0.22, 0.86, Vector((0, 0, 1)), 0.011),
    ('Triceps', ['Humerus'], 0.14, 0.80, Vector((0, 0, -1)), 0.012),
    ('Flexor', ['Radius', 'Ulna'], 0.10, 0.66, Vector((0, 0, 1)), 0.009),
    ('Extensor', ['Radius', 'Ulna'], 0.10, 0.62, Vector((0, 0, -1)), 0.008),
    ('Quadriceps', ['Femur'], 0.18, 0.86, Vector((0, 0, 1)), 0.018),
    ('Hamstring', ['Femur'], 0.16, 0.80, Vector((0, 0, -1)), 0.016),
    ('Calf', ['Tibia', 'Fibula'], 0.06, 0.56, Vector((0, 0, -1)), 0.016),
    ('TibialisAnt', ['Tibia'], 0.10, 0.70, Vector((0.6, 0, 1)), 0.008),
]
SLEEVE_END = {}
for S in 'lr':
    sx = 1 if S == 'l' else -1
    for nm, bones_, t0, t1, hint, rcap in SLEEVES:
        names = [S + b for b in bones_]
        if not all(n in LBY for n in names): continue
        c, a, tmin, tmax = axis_of(names); bt = part_tree(names); L = tmax - tmin
        carrier = LBY[names[0]]['bone']; reg = LBY[names[0]]['region']
        h = Vector((hint.x * sx, hint.y, hint.z)); base = perp(a, h)
        # the direction round the bone (within +-50 deg of the hint) with the most room under the skin
        cand = []
        for k in range(-5, 6):
            d = (base * math.cos(k * 0.17) + a.cross(base) * math.sin(k * 0.17)).normalized()
            q = c + a * (tmin + L * (t0 + t1) / 2); db = ray(bt, q, d) or 0.004; sk = ray(SKT, q, d) or 0.0
            cand.append((sk - db, k, d))
        cand.sort(key=lambda x: -x[0])
        # the roomiest directions first, then a smaller sleeve: the rest-pose room misses the skin that folds in
        # the poses (the biceps' skin at the elbow crease in a tuck), so one candidate may fail where its neighbour fits
        fr = None
        for _, _, d in cand:
            for sc in (1.0, 0.7, 0.5):
                N = 22; C, R = [], []
                for i in range(N + 1):
                    u = i / N; q = c + a * (tmin + L * (t0 + (t1 - t0) * u))
                    db = ray(bt, q, d) or 0.004; sk = ray(SKT, q, d) or db + 0.004
                    r = sc * min(rcap, 0.46 * max(sk - db, 0.002)) * max(0.3, math.sin(math.pi * u) ** 0.6)
                    C.append(q + d * (db + r + 0.0008)); R.append(r)   # tangent to the bone, 0.8 mm off it
                # no relax here: a sleeve rides rigidly on one bone, so moving its rings off the ribs of the poses where the
                # arm lies on the chest bent it into an S beside the humerus. It stays a straight spindle and only thins.
                fr = fit_rings(smooth(C, 2), R, 0.0015, bone=carrier, frac=0.45)
                if fr is not None: break
            if fr is not None: break
        if fr is None:
            print('LAYER sleeve', S + nm, 'dropped: no room', flush=True); STATS['dropped'] = STATS.get('dropped', 0) + 1; continue
        C, R = fr; N = len(C) - 1
        Vn, Fn, Rn, left = contained_tube(C, R, 12, bone=carrier)
        if left:
            print('LAYER sleeve', S + nm, 'dropped: rings still out', left, sorted(WHY.items(), key=lambda x: -x[1])[:4], flush=True); STATS['dropped'] = STATS.get('dropped', 0) + 1; continue
        # an opaque steel braid (the McKibben sleeve weave, braid_n/braid_r baked in blender/mat/make_maps.py): the open
        # hex net over a carbon core read as one black lump on the black bones, its 11 mm cells being as big as the sleeve
        emit_layer('%s%s_net' % (S, nm), Vn, Fn, 'sleeve_braid', carrier, reg)
        BV, BF = [], []
        for u in (0.07, 0.93):   # brass end bands, 4 mm long, just over the net (as proud as the room allows)
            i = int(round(u * N)); i2 = min(N, i + 1) if u < 0.5 else max(0, i - 1)
            for sc in (1.12, 1.06, 1.02):
                v, f = tube([C[i], C[i].lerp(C[i2], 0.004 / max((C[i2] - C[i]).length, 1e-6))], Rn[i] * sc, 12)
                if not any(outside_flags(v, bone=carrier)): break
            else: continue
            k = len(BV); BV += v; BF += [tuple(x + k for x in ff) for ff in f]
        if BV: emit_layer('%s%s_band' % (S, nm), BV, BF, 'brass', carrier, reg)
        if nm in ('Quadriceps', 'Hamstring'):   # the shin sleeves built later keep off the thigh ones (calf against
            # hamstring in seiza). Sleeves on one bone never move against each other, so they are not obstacles to each other.
            BONEPARTS.append(next(o for o in PARTS if o.name == '%s%s_net' % (S, nm))); _PB.clear()
        SLEEVE_END[S + nm] = (C[-3], C[-1], Rn[-3])   # the distal end: tendons leave the sleeve here
        STATS['sleeves'] += 1; STATS['left_outside'] += left
        print('LAYER sleeve', S + nm, 'radius mm %.1f-%.1f' % (min(Rn) * 1000, max(Rn) * 1000), 'rings still out', left, flush=True)

# ---------- 2. extensor tendons over the hand and the foot, one flexible run per digit
DOR = {}
def tendon(S, nm, chain, segs, start, lateral, r, reg):
    """segs: [(part names, t0, t1)] in order from proximal to distal. The run lies on the dorsal side of each part
    (the side with less skin over the bone), r + 0.5 mm off its surface; start is the proximal point on the limb."""
    pts = [start]; dor = None
    for names, t0, t1 in segs:
        c, a, tmin, tmax = axis_of(names); bt = part_tree(names); L = tmax - tmin
        n = perp(a, a.cross(lateral))
        q = c + a * (tmin + L * 0.5)
        d = n if (ray(SKT, q, n) or 1) < (ray(SKT, q, -n) or 1) else -n
        if dor is not None and d.dot(dor) < 0 and abs(d.dot(dor)) > 0.3: d = -d
        dor = d
        for k in range(5):
            q = c + a * (tmin + L * (t0 + (t1 - t0) * k / 4)); db = ray(bt, q, d) or 0.003
            pts.append(q + d * (db + r + 0.0005))
    path = push_out(resample(smooth(pts, 3), 0.0015), r)
    wb, wp, wn, wh = [chain[0]], [], [], []
    for b in chain[1:]:
        p = BM['rest'][BI[b]].translation.copy()
        j = min(range(len(path) - 1), key=lambda i: (path[i] - p).length)
        if (path[j] - p).length > 0.03: continue    # the run does not pass this bone
        wb.append(b); wp.append(p); wn.append((path[j + 1] - path[j]).normalized())
    for k in range(len(wp)):
        gaps = [(wp[k] - wp[k - 1]).length if k > 0 else 0.03, (wp[k + 1] - wp[k]).length if k + 1 < len(wp) else 0.03]
        wh.append(max(0.002, min(0.008, 0.3 * min(gaps))))
    # over a bending joint the blended run takes the chord between its two rigid halves: at weight w a point at distance
    # h from the pivot ends up at h * |(1 - w) + w e^(i theta)|. Lifting it by the inverse at rest keeps it at h in the
    # most bent pose, as an extensor arches over the knuckle.
    for k, (p0, n0, h0) in enumerate(zip(wp, wn, wh)):
        th = 0.0
        for p in POSES:
            Ma = BM[p][BI[wb[k]]] @ BM['rest'][BI[wb[k]]].inverted(); Mb = BM[p][BI[wb[k + 1]]] @ BM['rest'][BI[wb[k + 1]]].inverted()
            th = max(th, (Ma.inverted() @ Mb).to_quaternion().angle)
        th = min(th, 2.1); out = []
        for q in path:
            w = sstep((q - p0).dot(n0) / (2 * h0) + 0.5)
            if 0 < w < 1:
                f = 1 / max(0.45, math.sqrt((1 - w) ** 2 + w * w + 2 * w * (1 - w) * math.cos(th)))
                rad = (q - p0) - n0 * (q - p0).dot(n0); q = q + rad * (f - 1)
            out.append(q)
        path = out
    blend = (wb, wp, wn, wh)
    path = relax_path(path, [r] * len(path), blend=blend, iters=16, step=0.6)
    fr = fit_rings(path, [r] * len(path), 0.0004, blend=blend, frac=0.55)
    if fr is None:
        print('LAYER tendon', S + nm, 'dropped: no room', flush=True); STATS['dropped'] = STATS.get('dropped', 0) + 1; return
    path, RR = fr
    V, F, Rn, left = contained_tube(path, RR, 6, blend=blend, flat=0.65, shrink=0.8)
    if left:
        print('LAYER tendon', S + nm, 'dropped: rings still out', left, sorted(WHY.items(), key=lambda x: -x[1])[:4], flush=True); STATS['dropped'] = STATS.get('dropped', 0) + 1; return
    emit_layer('%s%s_tendon' % (S, nm), V, F, 'tendon_white', wb[0], reg, blend)
    BV, BF = []   , []
    for u in (0.78,):   # a brass clamp on the metacarpal / metatarsal stretch
        i = min(int(u * (len(path) - 1)), len(path) - 3)
        for sc in (1.45, 1.3, 1.15):
            v, f = tube([path[i], path[i + 2]], Rn[i] * sc, 6, 0.8)
            if not any(outside_flags(v, blend=blend)): break
        k = len(BV); BV += v; BF += [tuple(x + k for x in ff) for ff in f]
    if not any(outside_flags(BV, blend=blend)): emit_layer('%s%s_clamp' % (S, nm), BV, BF, 'brass', wb[0], reg, blend)
    STATS['tendons'] += 1; STATS['left_outside'] += left; DOR[S + nm] = dor
    print('LAYER tendon', S + nm, 'bones', len(wb), 'radius mm %.2f' % (min(Rn) * 1000), 'rings still out', left, flush=True)


def piece(S, nm, part, dref, r, reg, t0=0.15, t1=0.85):
    """the tendon over one phalanx: rigid on its bone, on the dorsal side (dref, the run's dorsal direction carried
    down the digit), with a brass clamp at its middle. The digits' joints bend too far for one skinned run over the
    thin dorsal skin, so the cable is held on each phalanx and the gaps sit over the knuckles."""
    if part not in LBY: return
    bone = LBY[part]['bone']; c, a, tmin, tmax = axis_of([part]); bt = part_tree([part]); L = tmax - tmin
    d = perp(a, dref); pts = []
    for k in range(6):
        q = c + a * (tmin + L * (t0 + (t1 - t0) * k / 5)); db = ray(bt, q, d) or 0.002
        pts.append(q + d * (db + r + 0.0006))
    path = push_out(resample(smooth(pts, 2), 0.0012), r)
    path = relax_path(path, [r] * len(path), bone=bone, iters=8, step=0.7)
    fr = fit_rings(path, [r] * len(path), 0.00035, bone=bone, frac=0.35)
    if fr is None:
        print('LAYER piece', nm, 'dropped: no room', flush=True); STATS['dropped'] = STATS.get('dropped', 0) + 1; return
    path, RR = fr
    V, F, Rn, left = contained_tube(path, RR, 6, bone=bone, flat=0.65, shrink=0.8)
    if left:
        print('LAYER piece', nm, 'dropped: rings still out', left, flush=True); STATS['dropped'] = STATS.get('dropped', 0) + 1; return
    emit_layer(nm + '_tendon', V, F, 'tendon_white', bone, reg)
    i = len(path) // 2; i2 = min(i + 2, len(path) - 1)
    for sc in (1.5, 1.3, 1.15):
        BV, BF = tube([path[i], path[i2]], Rn[i] * sc, 6, 0.8)
        if not any(outside_flags(BV, bone=bone)): emit_layer(nm + '_clamp', BV, BF, 'brass', bone, reg); break
    STATS['pieces'] = STATS.get('pieces', 0) + 1


for S in 'lr':
    if S + 'Carpus' not in LBY: continue
    lat = (axis_of([S + 'PinkyMetacarpal'])[0] - axis_of([S + 'IndexMetacarpal'])[0]).normalized()
    fc, fa, fmin, fmax = axis_of([S + 'Radius', S + 'Ulna'])
    for k, F_ in enumerate(['Index', 'Mid', 'Ring', 'Pinky']):
        if S + F_ + 'Phalanx3' not in LBY: continue
        mc = axis_of([S + F_ + 'Metacarpal'])
        dsk = perp(fa, fa.cross(lat)); dsk = dsk if (ray(SKT, fc, dsk) or 1) < (ray(SKT, fc, -dsk) or 1) else -dsk
        q = fc + fa * (fmin + (fmax - fmin) * 0.74) + lat * (0.006 * (k - 1.5))
        start = q + dsk * ((ray(part_tree([S + 'Radius', S + 'Ulna']), q, dsk) or 0.006) + 0.0015)
        if S + 'Extensor' in SLEEVE_END:   # out of the extensor sleeve's distal end, fanned across it
            e0, e1, er = SLEEVE_END[S + 'Extensor']; start = e1 + (e1 - e0).normalized() * 0.0012 + lat * (er * 0.45 * (k - 1.5) / 1.5)
        tendon(S, F_, [S + 'ForearmBend', S + 'Hand', S + 'Carpal%d' % (k + 1)],
               [([S + 'Carpus'], 0.3, 0.7), ([S + F_ + 'Metacarpal'], 0.1, 0.85)], start, lat, 0.0009, 'hand')
        if S + F_ in DOR:
            for j, (t0, t1) in enumerate(((0.15, 0.85), (0.15, 0.85), (0.1, 0.5)), 1):
                piece(S, S + F_ + 'P%d' % j, S + F_ + 'Phalanx%d' % j, DOR[S + F_], 0.0007, 'hand', t0, t1)
    if S + 'ThumbBone3' in LBY:
        q = fc + fa * (fmin + (fmax - fmin) * 0.74) - lat * 0.012
        dsk = perp(fa, fa.cross(lat)); dsk = dsk if (ray(SKT, fc, dsk) or 1) < (ray(SKT, fc, -dsk) or 1) else -dsk
        start = q + dsk * ((ray(part_tree([S + 'Radius', S + 'Ulna']), q, dsk) or 0.006) + 0.0015)
        tendon(S, 'Thumb', [S + 'ForearmBend', S + 'Hand', S + 'Thumb1'], [([S + 'ThumbBone1'], 0.1, 0.85)], start, lat, 0.0009, 'hand')
        if S + 'Thumb' in DOR:
            piece(S, S + 'ThumbP2', S + 'ThumbBone2', DOR[S + 'Thumb'], 0.0007, 'hand')
            piece(S, S + 'ThumbP3', S + 'ThumbBone3', DOR[S + 'Thumb'], 0.0007, 'hand', 0.1, 0.5)
    # foot: shin front -> over the talus -> metatarsal k -> toe k
    if S + 'Talus' in LBY:
        tc, ta, tmin, tmax = axis_of([S + 'Tibia'])
        lat = (axis_of([S + 'Metatarsal5'])[0] - axis_of([S + 'Metatarsal1'])[0]).normalized()
        toes = [(S + 'BigToe', S + 'BigToe_2')] + [(S + 'SmallToe%d' % i, S + 'SmallToe%d_2' % i) for i in range(1, 5)]
        for k in range(5):
            if S + 'Metatarsal%d' % (k + 1) not in LBY or S + 'Phalanx%d' % (k + 1) not in LBY: continue
            q = tc + ta * (tmin + (tmax - tmin) * 0.80) + lat * (0.005 * (k - 2))
            dsk = Vector((0, 0, 1)); start = q + dsk * ((ray(part_tree([S + 'Tibia']), q, dsk) or 0.008) + 0.0015)
            if S + 'TibialisAnt' in SLEEVE_END:   # out of the tibialis anterior sleeve's distal end
                e0, e1, er = SLEEVE_END[S + 'TibialisAnt']; start = e1 + (e1 - e0).normalized() * 0.0012 + lat * (er * 0.45 * (k - 2) / 2)
            tendon(S, 'Toe%d' % (k + 1), [S + 'Shin', S + 'Foot', S + 'Metatarsals'],
                   [([S + 'Talus'], 0.3, 0.8), ([S + 'Metatarsal%d' % (k + 1)], 0.1, 0.85)], start, lat, 0.0011, 'leg')
            if S + 'Toe%d' % (k + 1) in DOR:
                piece(S, S + 'Toe%dP1' % (k + 1), S + 'Phalanx%d' % (k + 1), DOR[S + 'Toe%d' % (k + 1)], 0.0008, 'leg')

# ---------- 3. a yellow wire under every rib (rigid on the rib's bone), merged per bone and side
GW = {}; RW = {}
for o in [o for o in PARTS if re.match(r'Rib_\d+_[lr]$', o.name)]:
    seg = 8; n = (len(o.data.vertices) - 2) // seg
    rings = [[o.data.vertices[i * seg + j].co for j in range(seg)] for i in range(n)]
    C = [sum(rg, Vector()) / seg for rg in rings]; rr = [sum((q - c).length for q in rg) / seg for rg, c in zip(rings, C)]
    pts = []
    for i in range(int(n * 0.26), int(n * 0.8)):
        t = (C[min(n - 1, i + 1)] - C[max(0, i - 1)]).normalized(); dn = perp(t, Vector((0, -1, 0)))
        pts.append(C[i] + dn * (rr[i] + 0.0009))
    if len(pts) < 4: continue
    pts = push_out(smooth(pts, 1), 0.0007, 2)
    pts = relax_path(pts, [0.0007] * len(pts), bone=o['bone'], iters=4)
    fr = fit_rings(pts, [0.0007] * len(pts), 0.0004, bone=o['bone'], frac=0.5)
    if fr is None: STATS['dropped'] = STATS.get('dropped', 0) + 1; print('LAYER wire', o.name, 'dropped: no room', flush=True); continue
    pts, RR = fr
    V, F, Rn, left = contained_tube(pts, RR, 6, bone=o['bone'], shrink=0.8)
    if left: STATS['dropped'] = STATS.get('dropped', 0) + 1; print('LAYER wire', o.name, 'dropped', sorted(WHY.items(), key=lambda x: -x[1])[:3], flush=True); continue
    if left: STATS['dropped'] = STATS.get('dropped', 0) + 1; continue
    RW[o.name] = (o['bone'], V, F)
for nm_, (bone, V, F) in RW.items():   # only ribs whose mirror also has its wire: the pair stays symmetric
    if nm_[:-1] + ('r' if nm_[-1] == 'l' else 'l') not in RW: continue
    g = GW.setdefault((bone, nm_[-1]), [[], []]); k = len(g[0]); g[0].extend(V); g[1].extend(tuple(x + k for x in f) for f in F)
    STATS['wires'] += 1
for (bone, side), (V, F) in GW.items(): emit_layer('RibWire_%s_%s' % (bone, side), V, F, 'yel', bone, 'trunk')

# symmetry: a sleeve or tendon whose mirror was dropped goes too (fewer parts beat a lopsided frame)
names = {o.name for o in PARTS if o.get('layer')}
for o in [o for o in PARTS if o.get('layer') and o.name[0] in 'lr']:
    if ('r' if o.name[0] == 'l' else 'l') + o.name[1:] not in names:
        print('LAYER mirror missing, removed', o.name, flush=True); PARTS.remove(o); bpy.data.objects.remove(o)
print('LAYERS', json.dumps(STATS), flush=True)
