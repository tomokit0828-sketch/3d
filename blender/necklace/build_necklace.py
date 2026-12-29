# Necklace (the user's own model, assets_src/necklace/necklace.glb) worn on the CloneX body -> assets/necklace.glb.
#   blender -b --factory-startup -P blender/necklace/build_necklace.py
# The pendant (every part but the cord) is kept exactly as modelled and only placed: centred on the chest, its back
# CHEST_CLEAR off the skin (room for the T-shirt), tilted to lie on the chest's slope. The cord is the user's own mesh,
# bent, not remade: as modelled it lies flat in a U. Each cord vertex is written as (arc length along the U's centreline,
# offset across it); the centreline is then laid along a path round the neck (sleeve -> chest -> top of the trapezius ->
# back of the neck at C7 -> the other side) pushed CORD_CLEAR out of the skin, and each vertex goes to the same arc length
# and offset there. The cord keeps its modelled length: the pendant height is solved (bisection) so the path is exactly
# that long, so it hangs where that length lets it.
# Viewer axes (body.json, export_yup False, as the nape socket and earrings): metres, Y up, the body faces +Z.
# The pendant rides chestUpper rigidly; the cord follows the skin (extras follow = 'skin': skinned in the viewer to the
# nearest CloneX skin vertices), so it moves with the neck and shoulders.
import bpy, sys, os, json, math
from mathutils import Vector, Matrix, Quaternion
from mathutils.bvhtree import BVHTree
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC, OUT = os.path.join(ROOT, 'assets_src/necklace/necklace.glb'), os.path.join(ROOT, 'assets/necklace.glb')
BODY = os.path.join(ROOT, 'blender/check/body.json')
CHEST_CLEAR = 0.0045   # pendant back over the chest skin (T-shirt about 2-3 mm, plus air)
CORD_CLEAR = 0.0012    # cord surface over the skin
# As modelled the cord is 317 mm: a choker for a much smaller neck (the CloneX neck root alone is ~400 mm round, and the
# shortest path from the sleeves round it is ~540 mm). It is lengthened along its run only (tube section unchanged) to a
# standard pendant length; the pendant then hangs where that length puts it.
RISE = 0.035           # loop height at the back of the neck over the sleeve ends
NECK_Y = 1.383         # the loop stays at or above the neck root: below it a horizontal ray to the side meets the
                       # trapezius 12 cm out (neck girth 334 mm at 1.38 m, 584 mm at 1.37 m; 243 mm at 1.39 m)
DBG = os.environ.get("DBG")
D = json.load(open(BODY)); BI = {n: i for i, n in enumerate(D['bones'])}
def M4(a): return Matrix(((a[0], a[4], a[8], a[12]), (a[1], a[5], a[9], a[13]), (a[2], a[6], a[10], a[14]), (a[3], a[7], a[11], a[15])))
SKIN = [k for k, m in enumerate(D['meshes']) if m['name'] in ('CloneX_Male_SuitGeo', 'CloneX_HeadGeo001')]
V, F, off = [], [], 0
for k in SKIN:
    a = D['poses']['rest']['pos'][k]; n = len(a) // 3
    V += [Vector(a[i:i + 3]) for i in range(0, len(a), 3)]
    idx = D['meshes'][k]['index']; F += [(idx[t] + off, idx[t + 1] + off, idx[t + 2] + off) for t in range(0, len(idx), 3)]
    off += n
# the T-shirt over the skin (rest pose, dumped from the viewer after its clearance pass: blender/check/tee_rest.json):
# the necklace lies on whichever is outermost, so it rides on the shirt instead of passing through it
TEE = os.path.join(ROOT, 'blender/check/tee_rest.json')
if os.path.exists(TEE):
    for nm, m in json.load(open(TEE)).items():
        a = m['pos']; n = len(a) // 3
        V += [Vector(a[i:i + 3]) for i in range(0, len(a), 3)]
        idx = m['index'] or list(range(n)); F += [(idx[t] + off, idx[t + 1] + off, idx[t + 2] + off) for t in range(0, len(idx), 3)]
        off += n; print('TEE included', nm, n)
BVH = BVHTree.FromPolygons(V, F)
# per mesh too: the head mesh runs down the neck to 1.28 m, under the suit at the back and sides and over it at the
# throat; the surface that shows is whichever is outermost at a point
PER = []
for k in SKIN:
    a = D['poses']['rest']['pos'][k]; Vk = [Vector(a[i:i + 3]) for i in range(0, len(a), 3)]; idx = D['meshes'][k]['index']
    PER.append(BVHTree.FromPolygons(Vk, [(idx[t], idx[t + 1], idx[t + 2]) for t in range(0, len(idx), 3)]))
def outside(p):     # signed distance to the visible (outermost) skin surface at p
    sd = []
    for t in PER:
        q, n, i, d = t.find_nearest(p)
        if q is not None: sd.append((p - q).dot(n))
    return min(sd) if sd else 1.0
bone_t = lambda n: Vector(D['poses']['rest']['bones'][BI[n]][12:15])
def cast(o, d):
    h = BVH.ray_cast(Vector(o), Vector(d).normalized()); return (h[0], h[1]) if h[0] else (None, None)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
root = bpy.data.objects['Necklace']
bpy.ops.object.select_all(action='DESELECT')
for o in [root] + list(root.children_recursive): o.select_set(True)
bpy.context.view_layer.objects.active = root
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True, properties=False)
cord = bpy.data.objects['Cord']
pend = [o for o in root.children_recursive if o.type == 'MESH' and o.name != 'Cord']
for o in [cord] + pend:               # free them from the root (kept for nothing else)
    mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
bpy.ops.object.select_all(action='DESELECT'); cord.select_set(True); bpy.context.view_layer.objects.active = cord
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# ---- the cord's centreline as modelled (a U in the XY plane, opening down): vertices binned by angle round a point
# below the U's top, the centroid of each bin is the centre of the tube there
cv = [v.co.copy() for v in cord.data.vertices]
ymin = min(p.y for p in cv); O = Vector((0, ymin - 0.01, 0))
NB = 240
bins = [[] for _ in range(NB)]
ang = lambda p: math.atan2(p.x - O.x, p.y - O.y)       # -pi/2 .. pi/2 from the left leg over the top to the right
for p in cv: bins[min(NB - 1, max(0, int((ang(p) + math.pi / 2) / math.pi * NB)))].append(p)
C = [sum(b, Vector()) / len(b) for b in bins if len(b) > 3]
C.sort(key=lambda p: ang(p))
S = [0.0]
for i in range(1, len(C)): S.append(S[-1] + (C[i] - C[i - 1]).length)
L = S[-1]
radius = max(abs(p.z - C[0].z) for p in cv if (p - C[0]).length < 0.004)
def project(p):                          # nearest point on the centreline -> (s, offset vector)
    best = (1e9, 0, None)
    for i in range(len(C) - 1):
        a, b = C[i], C[i + 1]; ab = b - a; t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared)); q = a + ab * t
        d = (p - q).length_squared
        if d < best[0]: best = (d, S[i] + t * ab.length, (i, t))
    i, t = best[2]; tan = (C[i + 1] - C[i]).normalized(); q = C[i] + (C[i + 1] - C[i]) * t
    nrm = Vector((0, 0, 1)).cross(tan).normalized()      # in-plane normal
    o = p - q
    return best[1], o.dot(nrm), o.dot(Vector((0, 0, 1))), o.dot(tan)
coords = [project(p) for p in cv]
L0 = L     # the modelled length is kept: the device is a neckband, the cord a close loop round the neck root
print('CORD modelled length', round(L0 * 1000, 1), 'mm, tube radius', round(radius * 1000, 2), 'mm, centreline pts', len(C))

# ---- body landmarks (rest pose)
nl, nu, ch = bone_t('neckLower'), bone_t('neckUpper'), bone_t('chestUpper')
zN = nl.z
def neck_back(y):  # the back of the neck at height y
    h, n = cast((0, y, -0.4), (0, 0, 1)); return h
def chest_front(x, y):
    h, n = cast((x, y, 0.5), (0, 0, -1)); return h, n
def top_down(x, z, y0):
    h, n = cast((x, y0, z), (0, -1, 0)); return h, n
def outer(p):
    # the outermost skin surface seen from outside along the line from the neck's vertical axis through p: the head
    # mesh's neck lies under the suit at the back and sides, so the nearest surface is often a hidden one
    d = Vector((p.x, 0, p.z - neck_centre(p.y)))
    if d.length < 1e-6: return None, None
    d.normalize(); h = BVH.ray_cast(p + d * 0.12, -d, 0.2)
    return (h[0], d) if h[0] is not None else (None, d)
UP = Vector((0, 1, 0))
def under_top(p, need):
    # an upward-facing skin surface (top of the trapezius) just above p or less than need below it: a horizontal ray
    # cannot see this, it grazes the slope
    h = BVH.ray_cast(p + UP * 0.012, -UP, 0.012 + need)
    if h[0] is not None and abs(h[1].y) > 0.3: return h[0].y + need - p.y   # abs: the shirt's faces are not all wound outward
    return 0.0
def top_above(p):
    # the first surface met coming down from 6 cm above p (the T-shirt's shoulder beside the collar, or the trapezius)
    h = BVH.ray_cast(p + UP * 0.06, -UP, 0.06 + 0.03)
    return h[0]
def push_out(p, need):
    q, d = outer(p)
    if q is not None and (p - q).dot(d) < need:
        # under a sloped surface (the shirt's shoulder seen edge-on from the side): of the two ways out, horizontal and
        # up onto it, take the shorter, so the cord rides over the fabric instead of being pushed off the shoulder
        mh = need - (p - q).dot(d); t = top_above(p); mv = (t.y + need - p.y) if t is not None and t.y + need > p.y else 1e9
        p = p + UP * mv if mv < mh else p + d * mh
    dy = under_top(p, need)
    return p + UP * dy if dy > 0 else p
# ---- the pendant, placed at height yP on the chest
pb = [o.matrix_world @ v.co for o in pend for v in o.data.vertices]
pback = min(p.z for p in pb)                  # its back face (model z)
# where the cord enters the sleeves: the two ends of the centreline, in model space
endL, endR = C[0].copy(), C[-1].copy()
PS_SAMPLE = pb[::max(1, len(pb) // 600)]
ptop = max(p.y for p in pb); pbot = min(p.y for p in pb)
def _place(yP, pitch):
    R = Matrix.Rotation(pitch, 4, 'X'); fwd = (R.to_3x3() @ Vector((0, 0, 1))).normalized()
    c0 = chest_front(0.0, yP)[0]
    if c0 is None: return None, 1e9
    X = Matrix.Translation(c0 + fwd * 0.05) @ R; gaps = []
    for v in PS_SAMPLE:
        w = X @ v; h = BVH.ray_cast(w, -fwd, 1.0)[0]
        if h is not None: gaps.append((w - h).dot(fwd))
    if not gaps: return None, 1e9
    g0 = min(gaps)
    # mean gap of the back half of the samples (the face that meets the chest), after the slide
    back = sorted(gaps)[:max(1, len(gaps) // 2)]
    return Matrix.Translation(-fwd * (g0 - CHEST_CLEAR)) @ X, sum(back) / len(back) - g0
def pendant_xform(yP):
    # a rigid flat device bridging the jugular notch: the tilt (about X) that lays its back closest to the skin on
    # average, then slid along its facing until the nearest point of its back is CHEST_CLEAR off the skin
    best = None
    for k in range(-2, 15):
        a = -math.radians(5 * k)                     # 10 deg forward .. 70 deg back
        X, m = _place(yP, a)
        if X is not None and (best is None or m < best[1]): best = (X, m)
    return best[0] if best else None
plen = lambda P: sum((P[i] - P[i - 1]).length for i in range(1, len(P)))
def neck_centre(y):    # the neck's centre (z) at height y, from the outer surface in front and behind
    f = BVH.ray_cast(Vector((0, y, 0.4)), Vector((0, 0, -1)))[0]; b = BVH.ray_cast(Vector((0, y, -0.4)), Vector((0, 0, 1)))[0]
    return (f.z + b.z) / 2 if f is not None and b is not None else zN
def ring_pt(th, y, need):
    # outermost skin at height y in the horizontal direction th (0 = +X side, pi/2 = back -Z) seen from outside
    zc = neck_centre(y); d = Vector((math.cos(th), 0, -math.sin(th)))
    h = BVH.ray_cast(Vector((0, y, zc)) + d * 0.2, -d, 0.2)[0]
    return h + d * need if h is not None else None
def path(yP, rise=None):
    X = pendant_xform(yP)
    if X is None: return None
    aL, aR = X @ endL, X @ endR
    if aL.x < aR.x: aL, aR = aR, aL; flip = True
    else: flip = False
    # the loop lies in a plane through the two sleeve ends, rising RISE to the back of the neck (the neck root is higher
    # behind, at C7, than at the jugular notch in front)
    yb = (aL.y + aR.y) / 2 + (RISE if rise is None else rise)
    zc0 = neck_centre(aL.y)
    th0 = math.atan2(-(aL.z - zc0), aL.x)          # the sleeve ends' angles round the neck
    th1 = math.pi - th0
    N = 120; KS = 28                                 # ring samples; the first/last KS are replaced by the joins
    ring = []
    for k in range(KS, N - KS + 1):
        w = math.sin(math.pi * k / N)                # 0 at the sleeves, 1 at the back
        yy = aL.y + (yb - aL.y) * w; yy = max(NECK_Y, yy) if w < 0.7 else yy   # sides kept on the neck; the back may drape
        q = ring_pt(th0 + (th1 - th0) * k / N, yy, radius + CORD_CLEAR)
        if q is None: return None
        ring.append(q)
    R3 = X.to_3x3()
    tL = (R3 @ (C[min(6, len(C) - 1)] - C[0])).normalized(); tR = (R3 @ (C[-1 - min(6, len(C) - 1)] - C[-1])).normalized()
    if flip: tL, tR = tR, tL
    def herm(p0, m0, p1, m1, n):
        out = []
        for k in range(n):
            t = k / n; h00 = 2 * t ** 3 - 3 * t ** 2 + 1; h10 = t ** 3 - 2 * t ** 2 + t; h01 = -2 * t ** 3 + 3 * t ** 2; h11 = t ** 3 - t ** 2
            out.append(p0 * h00 + m0 * h10 + p1 * h01 + m1 * h11)
        return out
    dL = (ring[0] - aL).length; dR = (ring[-1] - aR).length
    P = herm(aL, tL * dL * 0.6, ring[0], (ring[1] - ring[0]).normalized() * dL * 0.8, KS) + ring + \
        list(reversed(herm(aR, tR * dR * 0.6, ring[-1], (ring[-2] - ring[-1]).normalized() * dR * 0.8, KS)))[:-1] + [aR.copy()]
    P = [P[0]] + P[1:]
    for it in range(8):
        P = [P[0]] + [push_out(p, radius + CORD_CLEAR) for p in P[1:-1]] + [P[-1]]
        P = [P[0], P[1]] + [(P[i - 1] + P[i] * 2 + P[i + 1]) / 4 for i in range(2, len(P) - 2)] + [P[-2], P[-1]]
    P = [P[0]] + [push_out(p, radius + CORD_CLEAR) for p in P[1:-1]] + [P[-1]]
    if flip: P.reverse()
    return P, X
# the pendant sits at the jugular notch (YP); the cord's own length then sets how far the loop drapes at the back
# (bisection on the back height): with the T-shirt in the way the loop round the neck is longer than over bare skin
YP = 1.322
lo, hi = -0.06, 0.05
for it in range(30):
    mid = (lo + hi) / 2; r = path(YP, mid)
    if r is None or plen(r[0]) > L: lo = mid      # too long: lift the back
    else: hi = mid
RISE_SOLVED = (lo + hi) / 2
yP = YP; P, X = path(yP, RISE_SOLVED); print('BACK of the loop', round(RISE_SOLVED * 1000), 'mm over the sleeve ends')
print('PENDANT centre height', round(yP, 4), 'm (neck root', round(nl.y, 3), ', chestUpper', round(ch.y, 3), ') path', round(plen(P) * 1000, 1), 'mm vs cord', round(L * 1000, 1))

# ---- place the pendant, bend the cord
for o in pend: o.matrix_world = X @ o.matrix_world
PS = [0.0]
for i in range(1, len(P)): PS.append(PS[-1] + (P[i] - P[i - 1]).length)
k = L / PS[-1]; PS = [s * k for s in PS]       # exact: the residual of the bisection spread evenly
def frame(s):
    s = max(0.0, min(L, s)); i = 1
    while i < len(PS) - 1 and PS[i] < s: i += 1
    a, b = P[i - 1], P[i]; t = (s - PS[i - 1]) / max(1e-9, PS[i] - PS[i - 1]); q = a.lerp(b, t)
    tan = (b - a).normalized()
    _, n = outer(q); out = (n - tan * n.dot(tan)).normalized()
    side = tan.cross(out).normalized()
    return q, tan, out, side
for v, (s, a, b, c) in zip(cord.data.vertices, coords):
    q, tan, out, side = frame(s)
    # modelled frame: in-plane normal -> across the body along the skin, out of plane (+Z) -> out of the skin
    v.co = q + side * a + out * b + tan * c
cord.data.update()
# check: cord vertices inside the skin (closer than 0.3 mm or behind it)
# a point is in the skin when a ray from it straight away from the body's vertical axis meets skin within 6 cm (any mesh,
# either facing): nearest-point normals are no use here, the head mesh's neck lies under the suit at the back and sides
# and over it at the throat
def in_skin(p, lift=0.0003):
    q, d = outer(p)
    if q is not None and (p - q).dot(d) < lift:
        t = top_above(p)        # behind a slope seen from the side but on top of it seen from above: outside
        if t is None or p.y < t.y + lift - 1e-6: return True
    return under_top(p, lift) > 0
bad = 0; hist = {}
for v, c in zip(cord.data.vertices, coords):
    if in_skin(v.co):
        bad += 1; k = int(c[0] / L * 10); hist[k] = hist.get(k, 0) + 1
if DBG: print('BADHIST (tenths of the cord length)', sorted(hist.items()))
pbad = 0
for o in pend:
    for v in o.data.vertices:
        w = o.matrix_world @ v.co
        if in_skin(w, 0.0005): pbad += 1
gmax = 0.0
fwdP = (X.to_3x3() @ Vector((0, 0, 1))).normalized()
for o in pend:
    for v in list(o.data.vertices)[::7]:
        w = o.matrix_world @ v.co; h = BVH.ray_cast(w, -fwdP, 0.2)[0]
        if h is not None: gmax = max(gmax, (w - h).dot(fwdP))
print('PENDANT back-to-skin gap: min', CHEST_CLEAR * 1000, 'mm, largest (front face incl.)', round(gmax * 1000, 1), 'mm')
print('CHECK cord verts at/inside skin', bad, 'of', len(cord.data.vertices), '| pendant verts at/inside skin', pbad)

# ---- extras for the viewer
rest = lambda n: list(D['poses']['rest']['bones'][BI[n]])
cord['bone'] = 'neckLower'; cord['rest'] = rest('neckLower'); cord['follow'] = 'skin'
for o in pend: o['bone'] = 'chestUpper'; o['rest'] = rest('chestUpper')
bpy.ops.object.select_all(action='DESELECT')
for o in [cord] + pend: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=False, export_extras=True,
                          export_apply=True, export_image_format='WEBP')
print('WROTE', OUT, os.path.getsize(OUT))
