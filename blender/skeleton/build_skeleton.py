# AR-7 internal skeleton, built in Blender from the CloneX body itself.
#   blender -b --factory-startup -P build_skeleton.py -- body.json out.glb [preview.png]
# body.json is dumped from the viewer (rest pose + several deep poses): skin vertex positions, faces, each vertex's
# dominant bone and every bone's world matrix per pose. Everything here is in the viewer's world space (metres, Y up);
# the GLB is written with export_yup=False so the coordinates go out unchanged.
#
# 1. compute: every bone is sized from the skin round it (cross-section radius along the joint axis, back/front depth
#    for the spine, a contour of the trunk at each rib level, the hip contour for the pelvis, the head surface for the skull)
# 2. cover: the skeleton is checked against the skin in every dumped pose, each part moved rigidly with its bone; any
#    vertex not at least MARGIN inside the skin of its own body region is pulled in (in the bone's frame) and the
#    rounds repeat until nothing is outside
# 3. materials are Principled BSDF, written into the GLB as they are (clearcoat, emission, roughness)
# Shapes: generic anatomical layout (real bone counts and proportions) in the frame's own gloss-black and titanium build.
import bpy, bmesh, json, math, sys, os, re
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
from inside import Winding
from mathutils import Vector, Quaternion, Matrix
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = argv[0], argv[1]
PREVIEW = argv[2] if len(argv) > 2 else None
MARGIN = 0.003
CREASE = 0.035
D = json.load(open(SRC))
BONES = D['bones']; BI = {n: i for i, n in enumerate(BONES)}
SKIN = [k for k, m in enumerate(D['meshes']) if m['name'] in ('CloneX_Male_SuitGeo', 'CloneX_HeadGeo001')]

def region(name, head=False):
    if head: return 'head'
    import re
    if re.search(r'Hand|Thumb|Index|Mid\d|Ring|Pinky|Carpal', name): return 'hand'
    if re.search(r'Shldr|Forearm', name): return 'arm'
    if re.search(r'Thigh|Shin|Foot|Toe|Metatarsal|Heel', name): return 'leg'
    if re.search(r'^(head|lowerJaw|neckUpper)|Face|Lip|Brow|Nose|Cheek|Eye|Ear|Jaw|Chin|Teeth|tongue|Nasolabial|Squint|Temple', name): return 'head'
    return 'trunk'

# ---------- skin per pose
def M4(a):  # three.js column-major 16 -> mathutils
    return Matrix(((a[0], a[4], a[8], a[12]), (a[1], a[5], a[9], a[13]), (a[2], a[6], a[10], a[14]), (a[3], a[7], a[11], a[15])))
POSES = list(D['poses'].keys())
BM = {p: [M4(m) for m in D['poses'][p]['bones']] for p in POSES}
skinV, skinF, skinR = {}, [], []   # per pose list of verts; faces global; region per face
off = 0; vreg = []
for k in SKIN:
    m = D['meshes'][k]; n = len(m['dom']); ishead = m['name'].startswith('CloneX_Head')
    vreg += [region(b, ishead) for b in m['dom']]
    idx = m['index']
    for t in range(0, len(idx), 3):
        a, b, c = idx[t] + off, idx[t + 1] + off, idx[t + 2] + off
        skinF.append((a, b, c))
        r = [vreg[a], vreg[b], vreg[c]]; skinR.append(max(set(r), key=r.count))
    off += n
for p in POSES:
    V = []
    for k in SKIN:
        a = D['poses'][p]['pos'][k]; V += [Vector((a[i], a[i + 1], a[i + 2])) for i in range(0, len(a), 3)]
    skinV[p] = V
REST = skinV['rest']
def bvh_for(pose, regs):
    F = [f for f, r in zip(skinF, skinR) if r in regs]
    return BVHTree.FromPolygons(skinV[pose], F)
REGS = {'trunk': ('trunk',), 'arm': ('arm',), 'hand': ('hand',), 'leg': ('leg',), 'head': ('head',), 'hip': ('trunk', 'leg'), 'neck': ('trunk', 'head')}
# containment is judged against the whole closed skin: a region's own patch is an open surface and its normals near
# the cut edge point anywhere (the first cycle found parts the region test called inside sticking out of the body)
_whole = {p: BVHTree.FromPolygons(skinV[p], skinF) for p in POSES}
WIND = {p: Winding(skinV[p], skinF) for p in POSES}   # a crease makes the skin overlap itself: there only w tells inside
TREES = {p: {k: _whole[p] for k in REGS} for p in POSES}
restTree = TREES['rest']

def W(name):  # rest world position of a bone
    return BM['rest'][BI[name]].to_translation()

# skin vertices whose dominant bone name starts with one of the prefixes
DOMS = []
for k in SKIN: DOMS += D['meshes'][k]['dom']
def skin_of(prefixes):
    return [REST[i] for i, b in enumerate(DOMS) if any(b == p or b.startswith(p + '_') for p in prefixes)]

def section_radius(a, b, prefixes, q=0.2):
    """skin radius round the segment a->b: per slice along the axis, the q-quantile distance from the axis"""
    pts = skin_of(prefixes); ax = (b - a); L = ax.length; ax = ax.normalized(); rs = []
    for p in pts:
        t = (p - a).dot(ax) / L
        if 0.2 < t < 0.8: rs.append(((p - a) - ax * (p - a).dot(ax)).length)
    if not rs: return 0.02
    rs.sort(); return rs[int(len(rs) * q)]

# ---------- materials (Principled BSDF)
def mat(name, base, metal, rough, coat=0.0, coat_rough=0.05, emit=None, emit_str=0.0, aniso=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; P = m.node_tree.nodes['Principled BSDF']
    P.inputs['Base Color'].default_value = (*base, 1); P.inputs['Metallic'].default_value = metal; P.inputs['Roughness'].default_value = rough
    P.inputs['Coat Weight'].default_value = coat; P.inputs['Coat Roughness'].default_value = coat_rough
    P.inputs['Anisotropic'].default_value = aniso
    if emit: P.inputs['Emission Color'].default_value = (*emit, 1); P.inputs['Emission Strength'].default_value = emit_str
    return m
# the frame's material table, authored in Blender (blender/mat/frame_render.py -> assets/tex/ar7_materials.json): the
# same Principled values here, and the viewer swaps in the full versions (with their Blender-rendered maps) by name
SPEC = json.load(open(__file__.rsplit('/', 3)[0] + '/assets/tex/ar7_materials.json'))
def from_spec(key):
    s = SPEC[key]
    return mat('AR7_' + key, tuple(s['base']), s['metal'], s['rough'], coat=s.get('coat', 0), coat_rough=s.get('coat_rough', 0.05),
               emit=tuple(s['emit']) if s.get('emit') else None, emit_str=s.get('emit_str', 0), aniso=s.get('aniso', 0))
MAT = {'bone': from_spec('gloss_black'), 'ti': from_spec('titanium'), 'disc': from_spec('rubber'), 'cord': from_spec('glow_cyan'),
       'red': from_spec('cable_red'), 'yel': from_spec('cable_yellow')}

# ---------- geometry helpers (all in world space)
PARTS = []   # (object, bone, region)
def emit_mesh(name, verts, faces, m, bone, reg, smooth=True):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces); me.update()
    if smooth:
        for p in me.polygons: p.use_smooth = True
    o = bpy.data.objects.new(name, me); o.data.materials.append(MAT[m]); bpy.context.scene.collection.objects.link(o)
    o['bone'] = bone; o['region'] = reg; PARTS.append(o); return o

def frame(d):
    d = d.normalized(); u = Vector((1, 0, 0)) if abs(d.x) < 0.9 else Vector((0, 0, 1))
    x = d.cross(u).normalized(); y = d.cross(x).normalized(); return x, y, d

def lathe(a, b, prof, seg=20, side=None):
    """surface of revolution round a->b; prof = [(t 0..1, radius)], optional per-angle radius scale side(theta)"""
    x, y, d = frame(b - a); L = (b - a).length; V, F = [], []
    for t, r in prof:
        c = a + d * (t * L)
        for k in range(seg):
            th = 2 * math.pi * k / seg; s = side(th) if side else 1.0
            V.append(c + (x * math.cos(th) + y * math.sin(th)) * r * s)
    n = len(prof)
    for i in range(n - 1):
        for k in range(seg):
            k2 = (k + 1) % seg; F.append((i * seg + k, i * seg + k2, (i + 1) * seg + k2, (i + 1) * seg + k))
    V.append(a + d * (prof[0][0] * L)); V.append(a + d * (prof[-1][0] * L)); c0, c1 = len(V) - 2, len(V) - 1
    for k in range(seg):
        k2 = (k + 1) % seg; F.append((c0, k2, k)); F.append((c1, (n - 1) * seg + k, (n - 1) * seg + k2))
    return V, F

def sphere(c, r, seg=14, ring=9, sc=(1, 1, 1)):
    V, F = [], []
    for i in range(ring + 1):
        ph = math.pi * i / ring
        for k in range(seg):
            th = 2 * math.pi * k / seg
            V.append(c + Vector((math.sin(ph) * math.cos(th) * r * sc[0], math.cos(ph) * r * sc[1], math.sin(ph) * math.sin(th) * r * sc[2])))
    for i in range(ring):
        for k in range(seg):
            k2 = (k + 1) % seg; F.append((i * seg + k, i * seg + k2, (i + 1) * seg + k2, (i + 1) * seg + k))
    return V, F

def tube(pts, r, seg=8, flat=1.0, up=None):
    """swept section along a polyline; flat < 1 flattens it (ribs)"""
    V, F = [], []; n = len(pts)
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        u = (up or Vector((0, 1, 0))); x = t.cross(u).normalized() if t.cross(u).length > 1e-4 else frame(t)[0]; y = t.cross(x).normalized()
        rr = r(i / (n - 1)) if callable(r) else r
        for k in range(seg):
            th = 2 * math.pi * k / seg; V.append(p + x * math.cos(th) * rr * flat + y * math.sin(th) * rr)
    for i in range(n - 1):
        for k in range(seg):
            k2 = (k + 1) % seg; F.append((i * seg + k, i * seg + k2, (i + 1) * seg + k2, (i + 1) * seg + k))
    V += [pts[0], pts[-1]]; c0, c1 = len(V) - 2, len(V) - 1
    for k in range(seg):
        k2 = (k + 1) % seg; F.append((c0, k2, k)); F.append((c1, (n - 1) * seg + k, (n - 1) * seg + k2))
    return V, F

def join(*parts):
    V, F = [], []
    for v, f in parts:
        o = len(V); V += v; F += [tuple(i + o for i in ff) for ff in f]
    return V, F

def fuse(name, parts, m, bone, reg, voxel=0.0015, cuts=(), smooth=6, target=1500):
    """one organic solid from overlapping primitives (the sculpt-then-retopo way, done procedurally): join the closed
    pieces, voxel-remesh them into their union, cut holes with exact booleans, relax the voxel steps, decimate"""
    V, F = join(*parts)
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in V], [], F); me.update()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    rm = o.modifiers.new('rm', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = voxel; bpy.ops.object.modifier_apply(modifier='rm')
    for cv, cf in cuts:
        cm = bpy.data.meshes.new('cut'); cm.from_pydata([tuple(v) for v in cv], [], cf); cm.update()
        co = bpy.data.objects.new('cut', cm); bpy.context.scene.collection.objects.link(co)
        bo = o.modifiers.new('b', 'BOOLEAN'); bo.operation = 'DIFFERENCE'; bo.solver = 'EXACT'; bo.object = co
        bpy.ops.object.modifier_apply(modifier='b'); bpy.data.objects.remove(co)
    if cuts:   # re-voxelise after the booleans so the cut rims get the same soft edge as the rest
        rm = o.modifiers.new('rm', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = voxel; bpy.ops.object.modifier_apply(modifier='rm')
    if smooth:
        sm = o.modifiers.new('sm', 'SMOOTH'); sm.factor = 0.8; sm.iterations = smooth * 3; bpy.ops.object.modifier_apply(modifier='sm')
    if len(o.data.vertices) > target:   # vertex budget: containment cost grows with vertices x poses
        dc = o.modifiers.new('dc', 'DECIMATE'); dc.ratio = target / len(o.data.vertices); bpy.ops.object.modifier_apply(modifier='dc')
    o.select_set(False)
    for p in o.data.polygons: p.use_smooth = True
    o.data.materials.append(MAT[m]); o['bone'] = bone; o['region'] = reg; PARTS.append(o); return o

def sheet_solid(G, t):
    """closed slab from a grid of points G[i][j]: the sheet offset +-t/2 along its local normal, with side walls"""
    R, C = len(G), len(G[0]); V, F = [], []
    def nrm(i, j):
        a = G[min(i + 1, R - 1)][j] - G[max(i - 1, 0)][j]; b = G[i][min(j + 1, C - 1)] - G[i][max(j - 1, 0)]
        n = b.cross(a); return n.normalized() if n.length > 1e-9 else Vector((0, 0, 1))
    for side in (1, -1):
        for i in range(R):
            for j in range(C): V.append(G[i][j] + nrm(i, j) * (side * t / 2))
    o = R * C; idx = lambda i, j: i * C + j
    for i in range(R - 1):
        for j in range(C - 1):
            F.append((idx(i, j), idx(i, j + 1), idx(i + 1, j + 1), idx(i + 1, j)))
            F.append((o + idx(i, j), o + idx(i + 1, j), o + idx(i + 1, j + 1), o + idx(i, j + 1)))
    ring = [idx(0, j) for j in range(C)] + [idx(i, C - 1) for i in range(1, R)] + [idx(R - 1, j) for j in range(C - 2, -1, -1)] + [idx(i, 0) for i in range(R - 2, 0, -1)]
    for k in range(len(ring)):
        a_, b_ = ring[k], ring[(k + 1) % len(ring)]; F.append((a_, o + a_, o + b_, b_))
    return V, F

def ell3(c, r, seg=24, ring=14):   # ellipsoid with radii r = (rx, ry, rz)
    return sphere(c, 1.0, seg, ring, r)

def long_bone(name, bone, reg, a, b, r, heads=(1.5, 1.35), condyle=False):
    """anatomical long bone: thin waisted shaft, flared metaphyses, a rounded head at a, condyles at b"""
    prof = []
    for k in range(25):
        t = k / 24; e = abs(t - 0.5) * 2
        prof.append((0.04 + 0.92 * t, r * (0.78 + 0.62 * e ** 4)))
    parts = [lathe(a, b, prof, 18)]
    d = (b - a).normalized(); x, y, _ = frame(d)
    parts.append(sphere(a + d * (0.04 * (b - a).length), r * heads[0]))
    if condyle:
        for s in (1, -1): parts.append(sphere(b - d * (0.05 * (b - a).length) + x * s * r * 0.75, r * heads[1] * 0.8))
    else:
        parts.append(sphere(b - d * (0.04 * (b - a).length), r * heads[1]))
    if r >= 0.006:   # big bones: heads blend into the shaft (one surface, no sphere-on-stick seams)
        return fuse(name, parts, 'bone', bone, reg, voxel=max(0.0012, r * 0.18), smooth=4, target=1000)
    V, F = join(*parts); return emit_mesh(name, V, F, 'bone', bone, reg)

def joint_ring(name, bone, reg, c, axis, r, w):
    """titanium bearing housing at a hinge: a short cylinder with a lip either side"""
    a, b = c - axis.normalized() * w / 2, c + axis.normalized() * w / 2
    V, F = lathe(a, b, [(0, r * 1.12), (0.12, r * 1.12), (0.14, r), (0.86, r), (0.88, r * 1.12), (1, r * 1.12)], 22)
    return emit_mesh(name, V, F, 'ti', bone, reg)

# ---------- 1. compute and build
HIP = {}
for S in ('l', 'r'):
    sx = 1 if S == 'l' else -1
    # arm: clavicle, humerus, radius + ulna, bearing rings at shoulder and elbow
    C, Sh, E, H = W(S + 'Collar'), W(S + 'ShldrBend'), W(S + 'ForearmBend'), W(S + 'Hand')
    rU = section_radius(Sh, E, [S + 'ShldrBend', S + 'ShldrTwist']); rF = section_radius(E, H, [S + 'ForearmBend', S + 'ForearmTwist'])
    long_bone(S + 'Clavicle', S + 'Collar', 'trunk', C + (Sh - C) * 0.12, Sh - (Sh - C) * 0.1, 0.0042, (1.3, 1.4))
    long_bone(S + 'Humerus', S + 'ShldrBend', 'arm', Sh, E, rU * 0.3, (1.55, 1.3), condyle=True)
    # no anchor on the humerus: soft_fit bent the shaft into an S (sigma 10 mm, 24 its; 2026-12-26). A straight bone with
    # 5 hidden points in the closed armpit (tuckLeap) beats a wavy one with 3.
    # the elbow condyles leave the skin in a deep tuck: soft-fit them, holding only the ball of the shoulder joint
    ax = (E - Sh).normalized(); side = ax.cross(Vector((0, 0, 1))).normalized()
    for nm, o, rr in (('Radius', 0.34, 0.24), ('Ulna', -0.34, 0.27)):
        long_bone(S + nm, S + 'ForearmBend', 'arm', E + side * rF * o + (H - E) * 0.04, H + side * rF * o * 0.9 - (H - E) * 0.04, rF * rr, (1.35, 1.25))
    joint_ring(S + 'ElbowBearing', S + 'ForearmBend', 'arm', E, side, rU * 0.36, rU * 0.75)
    # leg: femur, tibia + fibula, patella, bearings at the knee
    T, K, A = W(S + 'ThighBend'), W(S + 'Shin'), W(S + 'Foot')
    rT = section_radius(T, K, [S + 'ThighBend', S + 'ThighTwist']); rS = section_radius(K, A, [S + 'Shin'])
    # the femoral head is a ball centred on the hip pivot itself (a real hip turns about the head's centre), so it stays
    # put in any flexion; the neck runs out and down to the trochanter where the shaft starts
    troch = T + Vector((sx * 0.022, -0.03, 0))
    kz_ = Vector((0, 0, 1))
    # round 18: posterior condylar offset. The knee ball (flexion centre) sits behind the shaft axis, as on a real femur:
    # the distal shaft ends FEMUR_PCO_MM in front of it. With the shaft on the axis, the tibia's back hit the femoral shaft
    # in seiza (148 deg: 218 tibia vertices 6.5 mm deep, 21-56 mm above the ball). This is the impingement that limits
    # flexion after knee replacement: about 3-6 deg per mm of offset lost (Bellemans 2002 JBJS Br 84:50; see RESEARCH r18).
    _pco = float(os.environ.get('FEMUR_PCO_MM', '0')) / 1000
    long_bone(S + 'Femur', S + 'ThighBend', 'leg', troch, K + kz_ * _pco, rT * 0.26, (1.3, 1.3), condyle=True)
    # long_bone centres its head 4 % of the length in from a: start that far back so the ball's centre is the pivot itself
    # (it was 1.5 mm off, so the ball wandered in its socket as the thigh turned)
    long_bone(S + 'FemoralNeck', S + 'ThighBend', 'hip', T - (troch - T) * (0.04 / 0.96), troch, rT * 0.18, (1.7, 1.0))
    HIP[S] = (T.copy(), troch.copy(), rT * 0.18)   # pivot, trochanter, neck radius: the socket is cut round these
    kz = Vector((0, 0, 1)); kx = Vector((1, 0, 0))
    long_bone(S + 'Tibia', S + 'Shin', 'leg', K + (A - K) * 0.03 + kz * rS * 0.15, A - (A - K) * 0.02, rS * 0.27, (1.55, 1.2))
    long_bone(S + 'Fibula', S + 'Shin', 'leg', K + (A - K) * 0.08 + kx * sx * rS * 0.42 - kz * rS * 0.12, A + kx * sx * rS * 0.36 - kz * rS * 0.05, rS * 0.11, (1.4, 1.5))
    V, F = sphere(K + kz * rT * 0.62 + Vector((0, 0.01, 0)), rT * 0.2, sc=(1, 1.15, 0.55)); emit_mesh(S + 'Patella', V, F, 'bone', S + 'Shin', 'leg')
    joint_ring(S + 'KneeBearing', S + 'Shin', 'leg', K + Vector((0, 0.008, 0)), kx, rT * 0.3, rT * 0.9)
    # foot: talus/calcaneus block, five metatarsals, toe phalanges
    MT, TO = W(S + 'Metatarsals'), W(S + 'Toe')
    V, F = sphere(A + Vector((0, -0.028, -0.025)), 0.017, sc=(0.9, 0.85, 1.6)); emit_mesh(S + 'Calcaneus', V, F, 'bone', S + 'Foot', 'leg')
    V, F = sphere(A + Vector((0, -0.012, 0.012)), 0.014, sc=(1.0, 0.8, 1.1)); emit_mesh(S + 'Talus', V, F, 'bone', S + 'Foot', 'leg')
    toes = [S + 'BigToe', S + 'SmallToe1', S + 'SmallToe2', S + 'SmallToe3', S + 'SmallToe4']
    for i, t in enumerate(toes):
        if t not in BI: continue
        tp = W(t); base = A + Vector((sx * (0.012 - 0.012 * i) * 0.8, -0.03, 0.03))
        long_bone(S + 'Metatarsal%d' % (i + 1), S + 'Metatarsals', 'leg', base, tp - (tp - base).normalized() * 0.004, 0.0042 if i == 0 else 0.0028, (1.3, 1.35))
        t2 = t + '_2'
        if t2 in BI:
            # round 15: the big toe's phalanx starts 0.8 mm past the joint (2.5 opened 4.5 mm in highKick): its cap sat 2.3 mm in the metatarsal's in every
            # pose. (The rig bends the toes at the Toe head, 28.8 mm behind: fitted from the 10 poses with 0.0 mm residual,
            # so there is no turning at this joint for a ball to serve; the overlap was the two end caps.)
            _p0 = tp + (W(t2) - tp).normalized() * (0.0008 if i == 0 else 0.0)
            long_bone(S + 'Phalanx%d' % (i + 1), t, 'leg', _p0, W(t2), 0.0036 if i == 0 else 0.0022, (1.2, 1.2))
    # hand: carpal block, metacarpals and three phalanges per finger, thumb
    Hh = W(S + 'Hand')
    for f in ('Index', 'Mid', 'Ring', 'Pinky'):
        car = S + 'Carpal' + str(['Index', 'Mid', 'Ring', 'Pinky'].index(f) + 1)
        j = [W(car), W(S + f + '1'), W(S + f + '2'), W(S + f + '3')]
        tip = j[3] + (j[3] - j[2]) * 0.6   # distal phalanx ends under the nail bed, not at the skin of the pad
        long_bone(S + f + 'Metacarpal', car, 'hand', j[0] + (j[1] - j[0]) * 0.12, j[1], 0.0028, (1.2, 1.2))
        for i, (p, q) in enumerate(((j[1], j[2]), (j[2], j[3]), (j[3], tip))):
            long_bone(S + f + 'Phalanx%d' % (i + 1), S + f + str(i + 1), 'hand', p, q, 0.0022 - 0.0003 * i, (1.15, 1.15))
    th = [W(S + 'Thumb1'), W(S + 'Thumb2'), W(S + 'Thumb3')]; tip = th[2] + (th[2] - th[1]) * 0.8
    for i, (p, q) in enumerate(((th[0], th[1]), (th[1], th[2]), (th[2], tip))):
        long_bone(S + 'ThumbBone%d' % (i + 1), S + 'Thumb' + str(i + 1), 'hand', p, q, 0.0036 - 0.0005 * i, (1.25, 1.2))
    V, F = sphere(Hh + (W(S + 'Carpal2') - Hh) * 0.35, 0.013, sc=(1.25, 0.6, 1.0)); emit_mesh(S + 'Carpus', V, F, 'bone', S + 'Hand', 'hand')

# ---------- spine: 7 cervical, 12 thoracic, 5 lumbar, at their depth between the back and front skin
trunkPts = [REST[i] for i, b in enumerate(DOMS) if region(b) in ('trunk',)]
headY = W('head').y; pelY = W('pelvis').y
def mid_depth(y, band=0.012):
    zs = [p.z for p in REST if abs(p.y - y) < band and abs(p.x) < 0.02]
    if not zs: return None
    return min(zs), max(zs)
yTop, yBot = headY - 0.012, pelY + 0.045
lv = [('C', i + 1, 1.0) for i in range(7)] + [('T', i + 1, 1.25 + i * 0.03) for i in range(12)] + [('L', i + 1, 1.7 + i * 0.05) for i in range(5)]
tot = sum(l[2] for l in lv); acc = 0; SP = []
for l in lv:
    y = yTop - (yTop - yBot) * (acc + l[2] / 2) / tot; h = (yTop - yBot) * l[2] / tot; acc += l[2]
    md = mid_depth(y); back, front = md if md else (-0.06, 0.06)
    frac = 0.3 if l[0] == 'C' else 0.27 if l[0] == 'T' else 0.33
    SP.append({'l': l, 'y': y, 'h': h, 'back': back, 'front': front, 'z': back + (front - back) * frac})
for it in range(3):   # smooth the curve
    z = [s['z'] for s in SP]
    for i in range(1, len(SP) - 1): SP[i]['z'] = (z[i - 1] + 2 * z[i] + z[i + 1]) / 4
SPINE_BONES = ['pelvis', 'abdomenLower', 'abdomenUpper', 'chestLower', 'chestUpper', 'neckLower', 'neckUpper']
def nearest_spine(p):
    return min(SPINE_BONES, key=lambda n: (W(n) - p).length)
cordPts = []; _DISC = {}
for i, s in enumerate(SP):
    k, n, _ = s['l']; c = Vector((0, s['y'], s['z']))
    up = (Vector((0, SP[i - 1]['y'], SP[i - 1]['z'])) if i else c + Vector((0, 0.02, 0))) - (Vector((0, SP[i + 1]['y'], SP[i + 1]['z'])) if i < len(SP) - 1 else c - Vector((0, 0.02, 0)))
    up.normalize()
    r = (0.0075 + n * 0.0004) if k == 'C' else (0.0105 + n * 0.0004) if k == 'T' else (0.0155 + n * 0.0006)
    hb = s['h'] * 0.36
    body = lathe(c - up * hb, c + up * hb, [(0, r * 1.06), (0.12, r), (0.5, r * 0.9), (0.88, r), (1, r * 1.06)], 18)
    canal = r * 0.5 + 0.002; back = Vector((0, 0, -1))
    ac = c + back * (r + canal + 0.0012)
    arch = tube([ac + Vector((math.cos(a) * (canal + 0.0015), 0, math.sin(a) * (canal + 0.0015))) for a in [math.pi * 2 * q / 14 for q in range(15)]], 0.0017, 6)
    reach = max(0.003 if k == 'C' else 0.008, (s['z'] - s['back']) - r - 2 * canal - 0.011)
    ang = 0.25 if k == 'C' else (0.95 if n < 10 else 0.6) if k == 'T' else 0.1
    sd = Vector((0, -math.sin(ang), -math.cos(ang)))
    sp0 = c + back * (r + 2 * canal + 0.001)
    spin = tube([sp0, sp0 + sd * reach], lambda t: (0.0034 if k == 'L' else 0.0024) * (1 - 0.35 * t), 6, flat=0.6)
    tl = r * 1.2 if k == 'C' else r * 1.9 if k == 'T' else r * 1.6
    tps = [tube([ac + Vector((sx * canal * 0.8, 0, 0)), ac + Vector((sx * (canal * 0.8 + tl), 0.0, 0.004 if k == 'T' else 0))], 0.0022, 6) for sx in (1, -1)]
    V, F = join(body, arch, spin, *tps)
    bn = nearest_spine(c)
    if os.environ.get('VERT_SEG', '1') == '1':
        # round 16: a rig bone bends at its head, so a vertebra belongs to the bone whose segment holds it: the one with
        # the highest head at or below it. By the nearest head the splits fell 3-4 levels from the pivots (neckLower
        # turns at 1.357 m, between T1 and T2, but T2-T5 rode it and the column bent across T5/T6: 3.9 mm deep), the
        # same fault round 13 fixed for L5 alone.
        _bl = [n_ for n_ in SPINE_BONES if n_ != 'pelvis' and W(n_).y <= c.y + 1e-4]
        if _bl: bn = max(_bl, key=lambda n_: W(n_).y)
    # round 13: L5 rides abdomenLower, the rig bone whose pivot (its head, 0.994 m) is the lumbosacral joint. By the
    # nearest head it went to abdomenUpper, so two rig pivots sat between L5 and the sacrum and no joint face could stay
    # closed (the fitted centre had a residual; endo_audit: 16 mm open in crawlKneel, 9 mm deep in handSplit).
    if (k, n) == ('L', 5): bn = 'abdomenLower'
    emit_mesh('Vertebra_%s%d' % (k, n), V, F, 'bone', bn, 'neck' if k == 'C' else 'trunk')
    if i < len(SP) - 1:   # elastomer disc to the next level down
        c2 = Vector((0, SP[i + 1]['y'], SP[i + 1]['z'])); u2 = (c - c2)
        a, b = c2 + u2 * 0.5 - u2.normalized() * 0.0025, c2 + u2 * 0.5 + u2.normalized() * 0.0025
        V, F = lathe(a, b, [(0, r * 0.95), (0.5, r * 1.0), (1, r * 0.95)], 16); _do = emit_mesh('Disc_%s%d' % (k, n), V, F, 'disc', bn, 'trunk')
        _DISC[_do.name] = (c2 + u2 * 0.5, u2.normalized(), (b - a).length * 0.5)
    s['c'] = c; s['r'] = r; s['ac'] = ac; s['canal'] = canal; s['bone'] = bn; cordPts.append(ac)
_VB = {s_['l'][0] + str(s_['l'][1]): s_['bone'] for s_ in SP}
# the data trunk through the canals, one piece per carrier bone so it bends with the column
# round 7: each piece used to span the vertebrae assigned to its bone, so the cuts fell 75-86 mm below the joint pivots
# and a bend swung the ends apart (up to 34 mm in sideBend). Now the cord path is cut at the height of each child bone's
# pivot, so a bend moves the cut mostly along the cable, and the ends overlap by CAB_OVL there (a telescoping sleeve).
# Each piece keeps its point count (resampled), so the shape cache still matches.
CAB_OVL = float(os.environ.get('CAB_OVL', '0.035'))   # tuckLeap bends the trunk ~0.8 rad with the cord ~56 mm behind the pivot: ~45 mm of slide
_FP = [s['ac'] for s in SP]
if _FP[0].y > _FP[-1].y: _FP = _FP[::-1]
_FY = [q.y for q in _FP]
def _at_y(y):
    y = min(max(y, _FY[0]), _FY[-1])
    for k in range(len(_FY) - 1):
        if _FY[k] <= y <= _FY[k + 1]:
            t = (y - _FY[k]) / max(_FY[k + 1] - _FY[k], 1e-9); return _FP[k].lerp(_FP[k + 1], t)
    return _FP[-1].copy()
def _cord_piece(bn, n):
    k = SPINE_BONES.index(bn)
    lo = BM['rest'][BI[bn]].translation.y - CAB_OVL if k > 0 else _FY[0]
    hi = BM['rest'][BI[SPINE_BONES[k + 1]]].translation.y + CAB_OVL if k + 1 < len(SPINE_BONES) else _FY[-1]
    lo, hi = max(lo, _FY[0]), min(hi, _FY[-1])
    return [_at_y(lo + (hi - lo) * i / (n - 1)) for i in range(n)]
for bn in SPINE_BONES:
    seg = [s['ac'] for s in SP if s['bone'] == bn]
    if len(seg) >= 2:
        seg = _cord_piece(bn, len(seg))
        V, F = tube(seg, 0.0026, 8); emit_mesh('Cord_' + bn, V, F, 'cord', bn, 'trunk')
        for sx, m, o in ((1, 'red', 0.006), (-1, 'red', 0.006), (1, 'yel', 0.011), (-1, 'yel', 0.011)):
            V, F = tube([p + Vector((sx * o, 0, -0.002)) for p in seg], 0.0018, 6); emit_mesh('Cable%s_%s_%d' % (m, bn, sx), V, F, m, bn, 'trunk')

# ---------- ribs: the trunk contour at each thoracic level, inset, from the transverse process round to the sternum
def contour(y, cz, band=0.008, regs=('trunk',)):
    """skin radius r(theta) round (0, y, cz) in the horizontal plane, 72 bins, trunk skin only (arms excluded)"""
    bins = [[] for _ in range(72)]
    for p, b in zip(REST, DOMS):
        if abs(p.y - y) > band or region(b) not in regs: continue
        dx, dz = p.x, p.z - cz; th = math.atan2(dz, dx); k = int((th + math.pi) / (2 * math.pi) * 72) % 72
        bins[k].append(math.hypot(dx, dz))
    R = [min(b) if b else None for b in bins]
    for _ in range(3):   # fill gaps
        R = [R[i] if R[i] is not None else next((R[(i + d) % 72] for d in (1, -1, 2, -2, 3, -3) if R[(i + d) % 72] is not None), None) for i in range(72)]
    return lambda th: R[int((th + math.pi) / (2 * math.pi) * 72) % 72]
thor = [s for s in SP if s['l'][0] == 'T']
sternum = []
for s in thor:
    n = s['l'][1]; c = s['c']; ln = 1.0 if n <= 7 else 0.82 - (n - 8) * 0.06 if n <= 10 else 0.5 - (n - 11) * 0.12
    drop = 0.04 + 0.004 * n                                   # ribs slope down toward the front
    rr = contour(c.y - drop * 0.5, c.z)
    for sx in (1, -1):
        pts = []
        for q in range(25):
            t = q / 24 * ln
            th = math.pi / 2 + sx * (math.pi * 0.96) * (1 - t) if False else None
            # angle in the x-z plane: from straight back (-z, th=-pi/2) round the side (sx*x) to the front (+z, th=+pi/2)
            a = -math.pi / 2 + (math.pi) * t
            thx = math.cos(a) * sx; thz = math.sin(a)
            ang = math.atan2(thz, thx)
            R = (rr(ang) or 0.1) - 0.011 - 0.003 * math.sin(math.pi * t)
            R0 = s['r'] * 2.4
            R = max(R, R0) if t < 0.08 else R
            y = c.y - drop * (0.5 - 0.5 * math.cos(math.pi * min(t / max(ln, 1e-3), 1)))
            pts.append(Vector((thx * R, y, c.z + thz * R)))
        pts[0] = s['ac'] + Vector((sx * (s['canal'] * 0.8 + s['r'] * 1.6), 0, 0.002))
        V, F = tube(pts, lambda t: 0.0034 - 0.001 * t, 8, flat=0.55)
        _ro = emit_mesh('Rib_%d_%s' % (n, 'l' if sx > 0 else 'r'), V, F, 'bone', _VB['T%d' % n] if 2 <= n <= 7 and 'T%d' % n in _VB else 'chestUpper' if n <= 6 else 'chestLower', 'trunk')
        _vb = _ro['bone']
        # round 16: ribs 2-7 ride their own vertebra's bone (T2-T7 are on chestUpper with the sternum now, so rib 7 needs
        # no cartilage blend). Rib 1 stays on chestUpper: on T1's neckLower it opened 3.8 mm at the manubrium and its
        # cached, contained shape left the skin (40 vertices); rib 8 stays on chestLower (on chestUpper 13 outside).
        if n <= 7 and _vb != 'chestUpper' and os.environ.get('RIB7_CART', '1') == '1':
            # round 15: the 7th is the last true rib: its vertebra rides chestLower, its front end the sternum (chestUpper),
            # so as one rigid piece the sternal end opened 8.5 mm (highKick). The front 20 % is the costal cartilage: it
            # blends from chestLower to chestUpper across a plane at 90 % of the arc (half width 10 %), the layer-tendon
            # convention; the rib wire (layers.py) ends at 80 %, before the blend starts.
            _L = [0.0]
            for q in range(1, len(pts)): _L.append(_L[-1] + (pts[q] - pts[q - 1]).length)
            _q = min(range(len(pts)), key=lambda q: abs(_L[q] - 0.9 * _L[-1]))
            _t = (pts[min(_q + 1, len(pts) - 1)] - pts[max(_q - 1, 0)]).normalized()
            _ro['follow'] = 'blend'; _ro['wb'] = [_vb, 'chestUpper']; _ro['wp'] = list(pts[_q]); _ro['wn'] = list(_t)
            _ro['wh'] = [0.1 * _L[-1]]; _ro['wr'] = [x for b_ in _ro['wb'] for x in D['poses']['rest']['bones'][BI[b_]]]
        if n <= 7: sternum.append(pts[-1])
if len(sternum) >= 4:
    top, bot = max(sternum, key=lambda p: p.y), min(sternum, key=lambda p: p.y)
    a, b = Vector((0, top.y + 0.01, top.z)), Vector((0, bot.y - 0.025, bot.z))
    V, F = lathe(a, b, [(0, 0.012), (0.2, 0.014), (0.6, 0.011), (1, 0.005)], 14, side=lambda th: 1.0 if abs(math.sin(th)) < 0.7 else 0.35)
    emit_mesh('Sternum', V, F, 'bone', 'chestUpper', 'trunk')

# ---------- pelvis: iliac wings following the hip contour at the crest, sacrum, pubic arch to both hip sockets
P0 = W('pelvis'); crestY = P0.y + 0.02
lowS = SP[-1]; rr = contour(crestY, lowS['c'].z, regs=('trunk', 'leg'))
# Hip bones as in the sheets: a broad iliac wing with a thick crest and a window, the acetabular cup, and the obturator
# ring (superior pubic ramus -> symphysis -> inferior ramus -> ischial tuberosity -> back up to the socket). One fused
# solid per side, a flat sacrum of five fused segments between them.
for sx, S in ((1, 'l'), (-1, 'r')):
    hipJ = W(S + 'ThighBend')   # acetabulum: the socket round the hip pivot
    rows, cols = 7, 12; G = []
    for i in range(rows + 1):
        u = i / rows; row = []
        for j in range(cols + 1):
            a = -math.pi / 2 + math.pi * (0.12 + 0.62 * j / cols); thx, thz = math.cos(a) * sx, math.sin(a)
            R = (rr(math.atan2(thz, thx)) or 0.12) - 0.024
            crest = Vector((thx * R, crestY + 0.014 * math.sin(math.pi * j / cols) ** 0.7, lowS['c'].z + thz * R))
            low = hipJ + Vector((-sx * 0.010, 0.012, 0))   # wings narrow to the thick body above the socket
            ctrl = Vector((low.x * 0.7 + crest.x * 0.3, crest.y - 0.3 * (crest.y - low.y), crest.z * 0.5 + low.z * 0.5))
            row.append(crest * (1 - u) ** 2 + ctrl * (2 * u * (1 - u)) + low * u ** 2)   # concave outline from crest to socket
        G.append(row)
    for i in range(1, rows):   # iliac fossa: the inner face is dished (concave toward the body's centre line)
        for j in range(1, cols):
            q = G[i][j]; out = Vector((q.x, 0, q.z - lowS['c'].z)).normalized()
            G[i][j] = q + out * (0.008 * math.sin(math.pi * i / rows) * math.sin(math.pi * j / cols))
    parts = [sheet_solid(G, 0.007)]
    parts.append(tube([G[0][j] for j in range(cols + 1)], lambda t: 0.0042 + 0.0012 * math.sin(math.pi * t), 10))   # iliac crest
    sym_t, sym_b = Vector((0, hipJ.y - 0.022, hipJ.z + 0.040)), Vector((0, hipJ.y - 0.046, hipJ.z + 0.034))
    isch = hipJ + Vector((-sx * 0.004, -0.050, -0.018))
    ring = [hipJ + Vector((-sx * 0.004, 0.0, 0.012)), hipJ.lerp(sym_t, 0.55) + Vector((0, 0.004, 0.006)), sym_t, sym_b,
            sym_b.lerp(isch, 0.5) + Vector((0, -0.004, 0)), isch, hipJ + Vector((-sx * 0.006, -0.018, -0.016))]
    parts.append(tube(ring, lambda t: 0.0068 if t < 0.15 or t > 0.7 else 0.0055, 10))
    parts.append(ell3(isch, (0.010, 0.012, 0.010)))                                   # ischial tuberosity
    parts.append(ell3(hipJ, (0.028, 0.028, 0.028)))                                  # acetabular rim body
    parts.append(ell3(sym_t.lerp(sym_b, 0.5), (0.005, 0.016, 0.008)))               # symphysis face
    wc = G[2][cols // 2].lerp(G[3][cols // 2 + 1], 0.5)                               # window in the wing (sheets)
    wn = (G[2][cols // 2 + 1] - G[2][cols // 2]).cross(G[3][cols // 2] - G[2][cols // 2]).normalized()
    # The socket is a cup, not a closed ball: the femoral neck leaves it through the open side. The ball (radius 1.7 x the
    # neck radius, centred on the pivot) gets a titanium liner 1.2 mm thick with 0.5 mm running clearance, and the rim is
    # cut back wherever the neck passes in the 10 test poses and half way to each of them from rest (the swept clearance
    # of the motion, plus 2 mm). The old cut (22 mm) was smaller than the ball (about 24 mm), and the rim body closed
    # round the neck, so the neck went through 21 mm of bone in every pose.
    hj, tr, rn = HIP[S]; rH = rn * 1.7; rIn, rOut = rH + 0.0005, rH + 0.0017
    pel, th = BI['pelvis'], BI[S + 'ThighBend']; neck_cuts = []
    for p in POSES:
        Mr = BM['rest'][pel] @ BM[p][pel].inverted() @ BM[p][th] @ BM['rest'][th].inverted()   # thigh relative to pelvis
        for f in ((1.0, 0.5) if p != 'rest' else (1.0,)):
            q = Quaternion().slerp(Mr.to_quaternion(), f) if f < 1 else Mr.to_quaternion()
            d = (q @ (tr - hj)).normalized()
            neck_cuts.append(lathe(hj + d * rH * 0.55, hj + d * 0.06, [(0, rn * 1.45 + 0.002), (1, rn * 1.45 + 0.002)], 16))
    cuts = [lathe(wc - wn * 0.03, wc + wn * 0.03, [(0, 0.0125), (1, 0.0125)], 20),
            ell3(hj, (rOut, rOut, rOut))] + neck_cuts
    fuse('HipBone_' + S, parts, 'bone', 'pelvis', 'hip', voxel=0.0016, cuts=cuts, smooth=6, target=3000)['anchor'] = list(hipJ)   # the socket stays on the femoral head
    fuse('Acetabulum_' + S, [ell3(hj, (rOut, rOut, rOut), 32, 18)], 'ti', 'pelvis', 'hip', voxel=0.0005,
         cuts=[ell3(hj, (rIn, rIn, rIn), 32, 18)] + neck_cuts, smooth=1, target=2500)
# sacrum: five fused segments narrowing downward, flattened front to back, with alae out to the wings, and the coccyx
sa = lowS['c'] + Vector((0, -0.012, -0.006)); sb = sa + Vector((0, -0.075, -0.024))
parts = []
for k in range(5):
    t = k / 4; c = sa.lerp(sb, t * 0.85); w = 0.030 * (1 - 0.65 * t)
    parts.append(ell3(c, (w, 0.009, 0.010)))
    for sx in (1, -1):
        if k < 2: parts.append(tube([c + Vector((sx * w * 0.6, 0, 0)), c + Vector((sx * (w + 0.022), 0.004, -0.004))], 0.0075, 10, flat=0.7))
parts.append(tube([sa.lerp(sb, 0.85), sb + Vector((0, -0.010, 0.006))], lambda t: 0.004 * (1 - 0.5 * t), 8))   # coccyx
cuts = [lathe(sa.lerp(sb, (k + 0.5) / 4 * 0.85) + Vector((sx * 0.012 * (1 - 0.5 * k / 3), 0, -0.03)), sa.lerp(sb, (k + 0.5) / 4 * 0.85) + Vector((sx * 0.012 * (1 - 0.5 * k / 3), 0, 0.03)), [(0, 0.0026), (1, 0.0026)], 10)
        for k in range(4) for sx in (1, -1)]                                       # sacral foramina
fuse('Sacrum', parts, 'bone', 'pelvis', 'hip', voxel=0.0013, cuts=cuts, smooth=5)['anchor'] = list(sa)

# ---------- shoulder blades: a triangular plate on the back of the ribs under each shoulder
for sx, S in ((1, 'l'), (-1, 'r')):
    Sh = W(S + 'ShldrBend'); ups = Sh + Vector((-sx * 0.035, 0.01, -0.045)); med = Vector((sx * 0.045, Sh.y - 0.005, Sh.z - 0.06)); inf = Vector((sx * 0.07, Sh.y - 0.12, Sh.z - 0.055))
    V, F = [], []
    for i in range(9):
        for j in range(9 - i):
            u, v = i / 8, j / 8; p = ups * (1 - u - v) + med * u + inf * v
            V.append(p)
    idx = {}; k = 0
    for i in range(9):
        for j in range(9 - i): idx[(i, j)] = k; k += 1
    for i in range(8):
        for j in range(8 - i):
            F.append((idx[(i, j)], idx[(i + 1, j)], idx[(i, j + 1)]))
            if (i + 1, j + 1) in idx: F.append((idx[(i + 1, j)], idx[(i + 1, j + 1)], idx[(i, j + 1)]))
    bm = bmesh.new()
    for v in V: bm.verts.new(v)
    bm.verts.ensure_lookup_table()
    for f in F: bm.faces.new([bm.verts[i] for i in f])
    me = bpy.data.meshes.new('Scapula_' + S); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('Scapula_' + S, me); bpy.context.scene.collection.objects.link(o)
    mod = o.modifiers.new('t', 'SOLIDIFY'); mod.thickness = 0.004; mod.offset = 0
    bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.modifier_apply(modifier='t'); o.select_set(False)
    for p in o.data.polygons: p.use_smooth = True
    o.data.materials.append(MAT['bone']); o['bone'] = S + 'Collar'; o['region'] = 'trunk'; PARTS.append(o)
    o['anchor'] = list(Sh)   # soft-fit to the back skin; only the shoulder-joint centre is held (the plate corner must be free to move)
    joint_ring(S + 'ShoulderBearing', S + 'ShldrBend', 'arm', Sh, Vector((0, 0, 1)), 0.016, 0.02)

# ---------- skull (task #53, from the submitted cyborg-skeleton sheets). Before: a lathe dome with struts, which read
# as a helmet, not a skull.
hk = [k for k in SKIN if D['meshes'][k]['name'] == 'CloneX_HeadGeo001'][0]
hoff = sum(len(D['meshes'][k]['dom']) for k in SKIN[:SKIN.index(hk)])
hm = D['meshes'][hk]; hv = REST[hoff:hoff + len(hm['dom'])]
EL, ER = W('lEye'), W('rEye'); eyeY = (EL.y + ER.y) / 2
cap = [v for v in hv if v.y > eyeY + 0.02]
xs = [v.x for v in cap]; zs = [v.z for v in cap]; top = max(v.y for v in cap)
rx = (max(xs) - min(xs)) / 2 * 0.80; rz = (max(zs) - min(zs)) / 2 * 0.74; cz = (max(zs) + min(zs)) / 2 - 0.008
base = eyeY + 0.02
def ell(th):   # lathe angle 0 -> -Z, 90 deg -> -X: radius of the rx/rz ellipse in that direction
    return 1.0 / math.sqrt((math.cos(th) / rz) ** 2 + (math.sin(th) / rx) ** 2)
# Anatomical skull traced from the cyborg-skeleton sheets (gloss-black skull with deep orbits, cheekbones, nasal opening,
# separate jaw on temporal bearings), sized from this head: every centre/radius below is relative to the eye pivots
# (eye level, eye depth) and the measured cap (rx, rz, cz, top), so it sits inside the CloneX head with the skin margin.
fwd = Vector((0, 0, 1)); ex = (EL.x - ER.x) / 2; ez = (EL.z + ER.z) / 2
yC = (top - 0.014 + eyeY - 0.028) / 2; ryC = (top - 0.014 - (eyeY - 0.028)) / 2   # vault stops above the neck seam
fz = ez + 0.036                       # front plane of the face bones (the anime face is flat; skin front is ~0.12)
skull = [ell3(Vector((0, yC, cz)), (rx * 0.90, ryC * 0.97, rz * 0.97)),                                   # vault
         ell3(Vector((0, eyeY + 0.016, fz - 0.040)), (ex * 2.4, 0.030, 0.040)),              # frontal / brow
         ell3(Vector((0, eyeY - 0.025, fz - 0.041)), (ex * 2.05, 0.034, 0.035)),             # midface (maxilla body), behind the nose skin
         ell3(Vector((0, eyeY - 0.052, fz - 0.026)), (ex * 1.25, 0.014, 0.026)),             # upper tooth arch
         ell3(Vector((0, eyeY - 0.006, cz - 0.025)), (rx * 0.74, 0.026, rz * 0.62))]         # skull base / occiput (inside the head mesh, not the neck)
for sx in (1, -1):
    skull.append(ell3(Vector((sx * rx * 0.60, eyeY + 0.006, ez - 0.014)), (0.017, 0.028, 0.034)))   # temporal: vault flows into the face
    skull.append(ell3(Vector((sx * ex * 1.85, eyeY - 0.020, fz - 0.024)), (0.016, 0.012, 0.022)))   # cheekbone
    skull.append(tube([Vector((sx * ex * 2.0, eyeY - 0.021, fz - 0.035)), Vector((sx * (rx * 0.80), eyeY - 0.026, ez - 0.055))], 0.005, 10, flat=0.7))  # zygomatic arch
cuts = [ell3(Vector((sx * ex * 1.08, eyeY + 0.001, fz + 0.006)), (0.0185, 0.0165, 0.050)) for sx in (1, -1)]   # orbits
cuts.append(ell3(Vector((0, eyeY - 0.030, fz + 0.004)), (0.0075, 0.013, 0.026)))                              # nasal opening
# jaw: ramus from each temporal bearing down to the angle, body forward to the chin, lower tooth arch, mental bump
JL, JR = W('lJawClench') - Vector((0.012, 0, 0.004)), W('rJawClench') - Vector((-0.012, 0, 0.004))
CH = Vector((0, W('Chin').y + 0.010, fz - 0.014))
jaw = [ell3(CH, (0.015, 0.009, 0.010)), ell3(Vector((0, eyeY - 0.058, fz - 0.022)), (ex * 0.95, 0.006, 0.013))]
for J, sx in ((JL, 1), (JR, -1)):
    ang = Vector((sx * (abs(J.x) - 0.007), CH.y + 0.006, J.z + 0.006))
    jaw.append(tube([J, ang], 0.0058, 10, flat=0.55, up=Vector((1, 0, 0))))
    jaw.append(tube([ang, ang.lerp(CH, 0.5) + Vector((0, 0, 0.004)), CH], lambda t: 0.0058 - 0.001 * t, 10, flat=0.6, up=Vector((1, 0, 0))))
MANDIBLE = fuse('Mandible', jaw, 'bone', 'lowerJaw', 'head', voxel=0.0012, smooth=4); MANDIBLE['anchor'] = list((JL + JR) * 0.5)
JAW_PIVOT = (JL + JR) * 0.5
fuse('Skull', skull, 'bone', 'head', 'head', voxel=0.0015, cuts=cuts, smooth=5, target=6000)['anchor'] = list(W('head'))   # shrinks toward the atlas joint
for S, E in (('l', EL), ('r', ER)):
    sx = 1 if S == 'l' else -1
    V, F = sphere(Vector((sx * ex * 1.08, eyeY + 0.001, fz - 0.040)), 0.0105); emit_mesh(S + 'EyeUnit', V, F, 'ti', 'head', 'head')
    J = W(S + 'JawClench') - Vector((sx * 0.012, 0, 0.004))
    joint_ring(S + 'TemporalBearing', 'head', 'head', J, Vector((1, 0, 0)), 0.0065, 0.006)

# ---------- 2. cover: keep every part inside the skin of its region in every pose
def pushes_of(o):
    """every vertex of a part that is outside the skin (or inside the margin band) in any pose: (push in rest frame, depth)"""
    b = BI[o['bone']]; res = []
    for p in POSES:
        Mp = BM[p][b] @ BM['rest'][b].inverted(); R = Mp.inverted().to_3x3(); tree = TREES[p][o['region']]
        for v in o.data.vertices:
            w = Mp @ v.co; loc, nrm, fi, dist = tree.find_nearest(w)
            if loc is None: continue
            d = (w - loc).dot(nrm) + MARGIN
            if 0 < d < CREASE and (d <= MARGIN or WIND[p](w) < 0.5): res.append((R @ (-nrm * d), d))
    return res

def soft_fit(o, its=10, sigma=0.015, hold=0.022):
    """anchored parts: pull only the region that leaves the skin, with a Gaussian falloff (sigma 15 mm) so the surface
    bends smoothly instead of crumpling, and keep a ball of radius `hold` around the joint fixed."""
    import numpy as _np
    b = BI[o['bone']]; vs = o.data.vertices; n = len(vs)
    X = _np.array([v.co[:] for v in vs]); anc = _np.array(o['anchor'])
    keep = _np.clip((_np.linalg.norm(X - anc, axis=1) - hold) / 0.012, 0, 1)[:, None]
    for it in range(its):
        best = {}
        for p in POSES:
            Mp = BM[p][b] @ BM['rest'][b].inverted(); R = Mp.inverted().to_3x3(); tree = TREES[p][o['region']]
            for i in range(n):
                w = Mp @ Vector(X[i]); loc, nrm, fi, dist = tree.find_nearest(w)
                if loc is None: continue
                d = (w - loc).dot(nrm) + MARGIN
                if 0 < d < CREASE and (d <= MARGIN or WIND[p](w) < 0.5) and d > best.get(i, (0,))[0]:
                    best[i] = (d, R @ (-nrm * (d + 0.0004)))
        if not best:
            for v, x in zip(vs, X): v.co = Vector(x)
            return it
        Q = _np.array([X[i] for i in best]); U = _np.array([best[i][1][:] for i in best])
        D = _np.zeros_like(X); W = _np.zeros(n)
        for k in range(0, len(Q), 256):
            w = _np.exp(-((X[:, None, :] - Q[None, k:k + 256, :]) ** 2).sum(-1) / (2 * sigma * sigma))
            D += w @ U[k:k + 256]; W += w.sum(1)
        X = X + keep * D / _np.maximum(1.0, W)[:, None] * 1.15
        print('softfit', o.name, it, len(best), round(max(v[0] for v in best.values()) * 1000, 1),
              'c', [round(x, 3) for x in Q.mean(0)], 'anc_d', round(float(_np.linalg.norm(Q - anc, axis=1).min()), 3),
              'keep', round(float(keep[list(best)].mean()), 2), flush=True)
    for v, x in zip(vs, X): v.co = Vector(x)
    return its

def contain_all(maxit=14):
    """rigid containment: a part is moved or scaled as a whole, never bent vertex by vertex (pushing single vertices
    crumpled the pelvis, scapulae and kneecaps like foil). Long parts only get thinner, so the joints stay where they are."""
    rep = {}
    for o in PARTS:
        if os.environ.get('SKEL_ONLY') and not re.match(os.environ['SKEL_ONLY'], o.name): continue
        vs = o.data.vertices; c = sum((v.co for v in vs), Vector()) / len(vs)
        cov = [[sum((v.co[i] - c[i]) * (v.co[j] - c[j]) for v in vs) for j in range(3)] for i in range(3)]
        import numpy as _np
        ev, evec = _np.linalg.eigh(_np.array(cov)); ax = Vector(evec[:, 2]); elong = ev[2] > 4 * ev[1]
        anc0 = Vector(o['anchor']) if 'anchor' in o.keys() else None   # jointed part: shrink toward its joint, never slide off it
        if anc0 is not None:
            sf = soft_fit(o, its=int(o.get('fit_its', 10)), sigma=float(o.get('fit_sigma', 0.015)), hold=float(o.get('fit_hold', 0.022)))
            if sf: print('softfit done', o.name, sf, flush=True)
        if anc0 is not None and not elong: c = anc0.copy()   # plates shrink toward the joint; long bones only get thinner (length kept)
        scale = 1.0; it = 0
        tipish = bool(re.search(r'Phalanx3|Rib_1[12]_', o.name))   # distal phalanges and floating ribs may also get shorter
        for it in range(maxit + (8 if tipish else 0)):
            P = pushes_of(o)
            if anc0 is not None: P = [(q, d) for q, d in P if d > MARGIN + 0.0005]   # after soft_fit only true exits count
            if not P: break
            mean = sum((q for q, d in P), Vector()) / len(P); mx = max(d for q, d in P)
            t = mean.normalized() * min(mx, 0.006) if mean.length > 1e-6 else Vector()
            if elong: t -= ax * t.dot(ax)
            if anc0 is None and it < 5 and t.length > 0.3 * mx:
                for v in vs: v.co += t
                c += t
            else:
                k = 0.95; scale *= k
                if tipish and elong and scale < 0.8:   # thinning alone no longer helps: shorten from the joint end (fingertips, floating ribs)
                    hd = BM['rest'][BI[o['bone']]].translation
                    ends = [min(vs, key=lambda v: (v.co - c).dot(ax)).co.copy(), max(vs, key=lambda v: (v.co - c).dot(ax)).co.copy()]
                    anc = min(ends, key=lambda e: (e - hd).length); s0 = (anc - c).dot(ax)
                for v in vs:
                    r = v.co - c
                    if elong:
                        al = ax * r.dot(ax); v.co = c + al + (r - al) * k
                        if tipish and scale < 0.8:
                            u = (v.co - c).dot(ax); v.co += ax * ((s0 + (u - s0) * 0.95) - u)
                    else:
                        v.co = c + r * k
                if tipish and elong and scale < 0.8: c = sum((v.co for v in vs), Vector()) / len(vs)
            if scale < (0.4 if tipish else 0.55): break
        rep[o.name] = (it, round(scale, 3))
        if it: print('contain', o.name, 'iterations', it, 'scale', round(scale, 3), flush=True)
    return rep
if os.environ.get('SKEL_DIAG'):   # where do the named parts leave the skin (per pose: count, centroid of the offenders, worst mm)
    for o in PARTS:
        if not re.match(os.environ['SKEL_DIAG'], o.name): continue
        b = BI[o['bone']]
        for p in POSES:
            Mp = BM[p][b] @ BM['rest'][b].inverted(); tree = TREES[p][o['region']]; bad = []
            for v in o.data.vertices:
                w = Mp @ v.co; loc, nrm, fi, dist = tree.find_nearest(w)
                if loc is None: continue
                d = (w - loc).dot(nrm) + MARGIN
                if 0 < d < CREASE and (d <= MARGIN or WIND[p](w) < 0.5) and (not os.environ.get('SKEL_DIAG_TRUE') or d > MARGIN + 0.0005): bad.append((v.co, d))
            if bad:
                c = sum((q for q, d in bad), Vector()) / len(bad)
                print('DIAG', o.name, p, len(bad), [round(x, 3) for x in c], round(max(d for q, d in bad) * 1000, 1), flush=True)
                if os.environ.get('SKEL_DIAG_TRUE'): print('  pts', [[round(x, 3) for x in q] for q, d in sorted(bad, key=lambda e: -e[1])[:6]], 'Sh', [round(x, 3) for x in W(o.name[0] + 'ShldrBend')] if o.name[0] in 'lr' else '', 'E', [round(x, 3) for x in W(o.name[0] + 'ForearmBend')] if o.name[0] in 'lr' else '', flush=True)
FAST = os.environ.get('SKEL_FAST') == '1'   # shape preview only: no containment, no outside count
# containment cache: the contained vertex positions per part (scratch npz), so the joint passes after it can be
# iterated without the 75-minute containment. SKEL_CACHE_SAVE=path writes it, SKEL_CACHE_LOAD=path reads it instead
# of containing (the shapes must be built by the same code: vertex counts are checked).
import numpy as _npc
if os.environ.get('SKEL_CACHE_LOAD'):
    _C = _npc.load(os.environ['SKEL_CACHE_LOAD']); rep = {}
    _skip = re.compile(os.environ['SKEL_CACHE_SKIP']) if os.environ.get('SKEL_CACHE_SKIP') else None
    for o in PARTS:
        if (_skip and _skip.search(o.name)) or o.name not in _C.files or len(_C[o.name]) != len(o.data.vertices):
            print('CACHE fresh shape kept for', o.name, flush=True); continue   # parts rebuilt since the cache was written
        a = _C[o.name]; o.data.vertices.foreach_set('co', a.reshape(-1))
    print('CACHE loaded', len(PARTS), flush=True)
    _fresh = [o.name for o in PARTS if (_skip and _skip.search(o.name)) or o.name not in _C.files or len(_C[o.name]) != len(o.data.vertices)]
    if os.environ.get('SKEL_CACHE_CONTAIN_RE'): _fresh = [n for n in _fresh if re.search(os.environ['SKEL_CACHE_CONTAIN_RE'], n)]
    if _fresh and not FAST and os.environ.get('SKEL_CACHE_CONTAIN') == '1':   # rebuilt parts still have to be fitted inside the skin
        os.environ['SKEL_ONLY'] = '(' + '|'.join(re.escape(n) for n in _fresh) + ')$'
        contain_all(); del os.environ['SKEL_ONLY']; print('CACHE contained the fresh parts', _fresh, flush=True)
    # the cord pieces in the cache were contained with the old cuts (containment pushed the neck pieces up to 13 mm
    # forward): rebuild them along the cached, contained centreline, cut at the pivot heights (round 7)
    _byn = {o.name: o for o in PARTS}; _nr = 0
    for pat, sg in [('Cord_%s', 8)] + [('Cable%s_%%s_%d' % (m, sx), 6) for m in ('red', 'yel') for sx in (1, -1)]:
        ps = [(bn, _byn[pat % bn]) for bn in SPINE_BONES if (pat % bn) in _byn]
        C0 = []; R0 = []
        for bn, o in ps:
            a = _C[o.name]; n = (len(a) - 2) // sg; rg = a[:n * sg].reshape(n, sg, 3); c = rg.mean(1)
            C0 += [Vector(q) for q in c]; R0.append(float(_npc.linalg.norm(rg - c[:, None], axis=-1).mean()))
        C0.sort(key=lambda q: q.y); Y0 = [q.y for q in C0]
        def _aty(y):
            y = min(max(y, Y0[0]), Y0[-1])
            for k in range(len(Y0) - 1):
                if Y0[k] <= y <= Y0[k + 1]: return C0[k].lerp(C0[k + 1], (y - Y0[k]) / max(Y0[k + 1] - Y0[k], 1e-9))
            return C0[-1].copy()
        for (bn, o), r0 in zip(ps, R0):
            n = (len(o.data.vertices) - 2) // sg; k = SPINE_BONES.index(bn)
            lo = BM['rest'][BI[bn]].translation.y - CAB_OVL if k > 0 else Y0[0]
            hi = BM['rest'][BI[SPINE_BONES[k + 1]]].translation.y + CAB_OVL if k + 1 < len(SPINE_BONES) else Y0[-1]
            lo, hi = max(lo, Y0[0]), min(hi, Y0[-1])
            V, F = tube([_aty(lo + (hi - lo) * i / (n - 1)) for i in range(n)], r0, sg)
            assert len(V) == len(o.data.vertices), o.name
            o.data.vertices.foreach_set('co', [x for v in V for x in v]); _nr += 1
    print('CACHE cord pieces rebuilt at the pivot heights', _nr, flush=True)
else:
    rep = contain_all() if not FAST else {}
    if os.environ.get('SKEL_CACHE_SAVE'):
        _out = {}
        for o in PARTS:
            a = _npc.zeros(len(o.data.vertices) * 3); o.data.vertices.foreach_get('co', a); _out[o.name] = a.reshape(-1, 3)
        _npc.savez(os.environ['SKEL_CACHE_SAVE'], **_out); print('CACHE saved', flush=True)
for o in PARTS: o.data.update()
if (os.environ.get('SKEL_JOINTS', '1') == '1' and not FAST) or os.environ.get('SKEL_JOINTS') == 'force':
    exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'joint_pass.py')).read())

# ---------- pivot-centred joint faces (round 13)
# A joint whose two members turn about a fixed point P keeps the same gap in every pose only if the faces between them
# are spheres about P. The rig turns the lumbar column about a point ~5 cm below L5 (abdomenLower's head), so with the
# flat L5/sacrum faces the column slid 15 mm over the sacrum (0.3 rad x 5 cm), opening 16 mm in crawlKneel and 9 mm
# deep in handSplit. P is fitted from the 10 poses (least squares of (R-I)P = -t for the relative motion); the
# member on the carrier side is clipped inside the sphere |v-P| = Rj - g and the other pushed outside Rj + g, within
# the joint's footprint. No boolean, no re-voxel: vertices move along the radius only.
def pivot_fit(bA, bB):
    import numpy as _n
    A, b = [], []
    for p in POSES:
        T = (BM[p][BI[bA]] @ BM['rest'][BI[bA]].inverted()).inverted() @ (BM[p][BI[bB]] @ BM['rest'][BI[bB]].inverted())
        R = _n.array(T.to_3x3()); t = _n.array(tuple(T.translation)); A.append(R - _n.eye(3)); b.append(-t)
    A, b = _n.vstack(A), _n.concatenate(b)
    if _n.linalg.norm(A) < 1e-6: return None
    return Vector(tuple(_n.linalg.lstsq(A, b, rcond=None)[0]))
def sphere_joint(inner, outer, face, axis, foot, g=0.0006, foot_in=None):
    """inner: name of the member inside the sphere (carrier side); outer: the one outside; face: a point on the
    interface; axis: unit vector from P toward outer; foot: radius of the joint's footprint around P-face line"""
    oi, oo = bpy.data.objects.get(inner), bpy.data.objects.get(outer)
    if not oi or not oo: return
    P = pivot_fit(oi['bone'], oo['bone'])
    if P is None: print('PIVOT', inner, outer, 'same carrier: skipped', flush=True); return
    Rj = (face - P).length; ax = (face - P).normalized(); mv = {}
    for o, sgn in ((oi, -1), (oo, 1)):
        n = 0
        for v in o.data.vertices:
            d = v.co - P; r = d.length
            if r < 1e-6 or d.dot(ax) <= 0 or (d - ax * d.dot(ax)).length > (foot_in if sgn < 0 and foot_in else foot): continue
            tgt = Rj + sgn * g
            if (sgn < 0 and r > tgt) or (sgn > 0 and r < tgt): v.co = P + d * (tgt / r); n += 1
        o.data.update(); mv[o.name] = n
    res = max((((BM[p][BI[oi['bone']]] @ BM['rest'][BI[oi['bone']]].inverted()).inverted() @ (BM[p][BI[oo['bone']]] @ BM['rest'][BI[oo['bone']]].inverted())) @ P - P).length for p in POSES)
    print('PIVOT', inner, '|', outer, oi['bone'], oo['bone'], 'residual mm', round(res * 1000, 2), 'P', [round(x, 4) for x in P], 'R mm', round(Rj * 1000, 1), 'moved', mv, flush=True)
if not FAST:
    _L5 = SP[-1]; _up = (Vector((0, SP[-2]['y'], SP[-2]['z'])) - _L5['c']).normalized()
    _face = _L5['c'] - _up * (_L5['h'] * 0.36 - 0.0035)
    # the sacrum is clipped over the whole sliding range (L5's footprint + the 25 deg turn), not L5's footprint alone:
    # sph3 left 2-4 mm of sacrum outside the footprint that L5 slid over in highKick / handSplit / sideBend / tuckLeap
    _Rf = (_face - W('abdomenLower')).length
    sphere_joint('Sacrum', 'Vertebra_L5', _face, _up, _L5['r'] * 1.6, foot_in=_Rf * math.sin(math.atan2(_L5['r'] * 1.15, _Rf) + math.radians(25) + 0.05))
    # the column turns up to 25 deg about P (crawlKneel), so L5's cup slides ~24 mm and ran off the part of the sacrum
    # that reached the sphere (sph2: 9 mm open in crawlKneel, 7.8 in lunge). A titanium bearing cap on the sacrum
    # carries the sphere over the whole sliding range, as the hip, knee and elbow bearings do: a shell 3 mm thick inside
    # |v-P| = R - g, out to L5's footprint angle + the largest rotation, and only in front of the cord canal.
    _P = W('abdomenLower'); _R = (_face - _P).length - 0.0006; _ax = (_face - _P).normalized()
    _rot = 0.0
    for _p in POSES:
        _T = (BM[_p][BI['pelvis']] @ BM['rest'][BI['pelvis']].inverted()).inverted() @ (BM[_p][BI['abdomenLower']] @ BM['rest'][BI['abdomenLower']].inverted())
        _rot = max(_rot, _T.to_quaternion().angle)
    _tmax = math.atan2(_L5['r'] * 1.15, _R) + _rot + 0.05; _zmin = _L5['c'].z - _L5['r'] * 0.95   # front of the canal
    _e1 = _ax.cross(Vector((1, 0, 0))).normalized(); _e2 = _ax.cross(_e1).normalized()
    def _pt(t, f, rad): return _P + (_ax * math.cos(t) + (_e1 * math.cos(f) + _e2 * math.sin(f)) * math.sin(t)) * rad
    NA, NT = 40, 16; V = []; F = []
    lim = []
    for a in range(NA):
        f = 2 * math.pi * a / NA; lo, hi = 0.0, _tmax
        if _pt(hi, f, _R).z < _zmin:
            for _ in range(30):
                m = (lo + hi) / 2
                if _pt(m, f, _R).z < _zmin: hi = m
                else: lo = m
        lim.append(hi)
    for rad in (_R, _R - 0.003):
        V.append(_pt(0, 0, rad))
        for i in range(1, NT + 1):
            for a in range(NA): V.append(_pt(lim[a] * i / NT, 2 * math.pi * a / NA, rad))
    off = 1 + NT * NA
    for side in (0, 1):
        b = side * off; fl = (lambda q: q) if side else (lambda q: q[::-1])
        for a in range(NA): F.append(fl((b, b + 1 + a, b + 1 + (a + 1) % NA)))
        for i in range(NT - 1):
            for a in range(NA):
                r0, r1 = b + 1 + i * NA, b + 1 + (i + 1) * NA
                F.append(fl((r0 + a, r1 + a, r1 + (a + 1) % NA, r0 + (a + 1) % NA)))
    last = 1 + (NT - 1) * NA
    for a in range(NA):   # the rim between the two skins
        F.append((last + a, last + (a + 1) % NA, off + last + (a + 1) % NA, off + last + a))
    emit_mesh('LumbosacralBearing', V, F, 'ti', 'pelvis', 'trunk')
    print('BEARING lumbosacral R mm', round(_R * 1000, 1), 'cap deg', round(math.degrees(_tmax), 1), 'max turn deg', round(math.degrees(_rot), 1), flush=True)

# ---------- round 15: discs between two rig bones, measured choice
# A disc whose two vertebrae ride different rig bones can follow the upper bone, the lower one, or (elastomer) blend from
# its lower face to its upper face across its mid plane. Each is posed in the 10 poses against both vertebrae and the one
# with the least penetration plus opening past 3 mm is kept (blending everywhere fixed Disc_L4, 4.5 mm open in
# crawlKneel, but put L3 5.7 mm into Disc_L2: its bulging mid ring meets the flared end plate).
if os.environ.get('DISC_FLEX', '1') == '1':
    from mathutils.bvhtree import BVHTree as _BVd
    def _par(tree, q):
        v = 0
        for d in (Vector((0.577, 0.577, 0.577)), Vector((-0.6, 0.48, 0.64)), Vector((0.31, -0.8, 0.51))):
            n, o_ = 0, q.copy()
            for _ in range(40):
                h = tree.ray_cast(o_, d)
                if h[0] is None: break
                n += 1; o_ = h[0] + d * 1e-5
            v += n % 2
        return v >= 2
    def _mt(b, p): return BM[p][BI[b]] @ BM['rest'][BI[b]].inverted()
    _byd = {o.name: o for o in PARTS}
    _ord = [o.name[9:] for o in PARTS if o.name.startswith('Vertebra_')]
    _nf = []
    for dn_, (P, N, h) in _DISC.items():
        o = _byd.get(dn_); v = dn_[5:]
        if not o or v not in _ord or _ord.index(v) + 1 >= len(_ord): continue
        U, L = _byd['Vertebra_' + v], _byd['Vertebra_' + _ord[_ord.index(v) + 1]]
        if U['bone'] == L['bone']: continue
        hh = max(float(h), 0.0015); ss = lambda t: (lambda u: u * u * (3 - 2 * u))(min(max(t, 0.0), 1.0))
        wv = [ss((q.co - P).dot(N) / (2 * hh) + 0.5) for q in o.data.vertices]   # weight of the upper bone
        F = [tuple(f.vertices) for f in o.data.polygons]
        sc = {}
        for opt in ('up', 'lo', 'blend'):
            tot = 0.0
            for p in POSES:
                Mu, Ml = _mt(U['bone'], p), _mt(L['bone'], p)
                if opt == 'up': Vd = [Mu @ q.co for q in o.data.vertices]
                elif opt == 'lo': Vd = [Ml @ q.co for q in o.data.vertices]
                else: Vd = [(Mu @ q.co) * w + (Ml @ q.co) * (1 - w) for q, w in zip(o.data.vertices, wv)]
                td = _BVd.FromPolygons(Vd, F, epsilon=0.0)
                for ov, M in ((U, Mu), (L, Ml)):
                    Vv = [M @ q.co for q in ov.data.vertices]; tv = _BVd.FromPolygons(Vv, [tuple(f.vertices) for f in ov.data.polygons], epsilon=0.0)
                    pen = 0.0; gap = 1e9
                    for w in Vd:
                        hit = tv.find_nearest(w)
                        if hit[0] is None: continue
                        gap = min(gap, hit[3])
                        if _par(tv, w): pen = max(pen, hit[3])
                    for w in Vv:
                        hit = td.find_nearest(w)
                        if hit[0] is not None and hit[3] < 0.012 and _par(td, w): pen = max(pen, hit[3]); gap = 0.0
                    tot += pen + max(0.0, gap - 0.003)
            sc[opt] = tot
        best = min(sc, key=sc.get)
        if sc[best] > sc['up'] - 0.001: best = 'up'   # change only for a clear gain (a near tie on Disc_C5 opened it 103 mm in the audit)
        print('DISC', dn_, U['bone'], L['bone'], {k: round(x * 1000, 1) for k, x in sc.items()}, '->', best, flush=True)
        if best == 'lo': o['bone'] = L['bone']
        elif best == 'blend':
            o['follow'] = 'blend'; o['wb'] = [L['bone'], U['bone']]; o['wp'] = list(P); o['wn'] = list(N); o['wh'] = [hh]
            o['wr'] = [x for b_ in (L['bone'], U['bone']) for x in D['poses']['rest']['bones'][BI[b_]]]
        _nf.append((dn_, best))
    print('DISC choices', _nf, flush=True)

# ---------- elbow and knee as pivot ball joints (round 14)
# Fitted from the 10 poses (pivot_fit with the bone head as the tie-break for a pure hinge), the forearm turns about the
# ForearmBend head and the shin about the Shin head with 0.0 mm residual (the knee is a pure hinge: rank-2 fit, the head
# is the point of the axis used). The old bearings were solid pins on the distal bone that sat 4-6 mm deep in the
# humerus / femur in every pose, even at rest (sph4: 300 of the skeleton's 454 mm of penetration). Same construction as
# the lumbosacral joint: a titanium ball of radius R - g about the pivot on the proximal bone (it replaces the pin, same
# name); the distal cup members pushed out to R + g along the radius; the proximal end pulled in to R - g in the shell
# and, where a distal member still reaches it in some pose, in along its radius only as far as that pose needs. The
# patella is a sesamoid on the ball: its outer face stays and its back is squeezed onto the ball. A cup rim the proximal shaft still reaches
# in deep flexion goes down the distal axis (<= 15 mm, the posterior tibial slope), to the depth that clears the most
# poses. Meshes are first subdivided round the joint to 2 mm edges, so faces between moved and unmoved vertices do not
# cut through the other member (sph4 proto: 21 mm left with the coarse 5 mm voxel mesh). Measured on the sph4 parts
# (scratchpad hinge/proto.py): elbow + knee penetration 300 -> 14 mm, no joint open; the rest is seiza, where at 148 deg
# the femoral and tibial shafts both pass through the pivot 32 deg apart and must overlap within ~40 mm of it.
if not FAST and os.environ.get('SKEL_BALLJ', '1') == '1':
    import bmesh as _bmesh
    from mathutils.bvhtree import BVHTree as _BV
    from mathutils.kdtree import KDTree as _KD
    _g = 0.0006
    def _mot(b, p): return BM[p][BI[b]] @ BM['rest'][BI[b]].inverted()
    def _ins(tree, q):
        votes = 0
        for d in (Vector((0.577, 0.577, 0.577)), Vector((-0.6, 0.48, 0.64)), Vector((0.31, -0.8, 0.51))):
            n, o = 0, q.copy()
            for _ in range(40):
                h = tree.ray_cast(o, d)
                if h[0] is None: break
                n += 1; o = h[0] + d * 1e-5
            votes += n % 2
        return votes >= 2
    def _tree(o): return _BV.FromPolygons([v.co.copy() for v in o.data.vertices], [tuple(f.vertices) for f in o.data.polygons], epsilon=0.0)
    def _refine(o, c, rmax, emax=0.002):
        # whole faces, all three edges: splitting single edges left mixed patterns that went non-manifold on the 2nd pass
        for _ in range(2):
            bm = _bmesh.new(); bm.from_mesh(o.data)
            fs = [f for f in bm.faces if max(e.calc_length() for e in f.edges) > emax and min((v.co - c).length for v in f.verts) < rmax]
            es = list({e for f in fs for e in f.edges})
            if not es: bm.free(); break
            _bmesh.ops.subdivide_edges(bm, edges=es, cuts=1, use_grid_fill=True); _bmesh.ops.triangulate(bm, faces=bm.faces)
            bm.to_mesh(o.data); bm.free(); o.data.update()
        for f in o.data.polygons: f.use_smooth = True
    def _ball(c, r, nu=28, nv=18):
        V, F = [c + Vector((0, r, 0))], []
        for i in range(1, nv):
            ph = math.pi * i / nv
            for k in range(nu): th = 2 * math.pi * k / nu; V.append(c + Vector((math.sin(ph) * math.cos(th), math.cos(ph), math.sin(ph) * math.sin(th))) * r)
        V.append(c - Vector((0, r, 0))); last = len(V) - 1
        for k in range(nu): F.append((0, 1 + (k + 1) % nu, 1 + k))
        for i in range(nv - 2):
            for k in range(nu):
                a, b = 1 + i * nu, 1 + (i + 1) * nu; F.append((a + k, a + (k + 1) % nu, b + (k + 1) % nu, b + k))
        for k in range(nu): F.append((last, 1 + (nv - 2) * nu + k, 1 + (nv - 2) * nu + (k + 1) % nu))
        return V, F
    _byn = {o.name: o for o in PARTS}
    _RE, _RK = float(os.environ.get('BALL_ELBOW_MM', '16')) / 1000, float(os.environ.get('BALL_KNEE_MM', '22')) / 1000
    for S in ('l', 'r'):
        for prox, cups, ses, brg, db, tip, R, reg in ((S + 'Humerus', [S + 'Ulna', S + 'Radius'], [], S + 'ElbowBearing', S + 'ForearmBend', S + 'Hand', _RE, 'arm'),
                                                      (S + 'Femur', [S + 'Tibia', S + 'Fibula'], [S + 'Patella'], S + 'KneeBearing', S + 'Shin', S + 'Foot', _RK, 'leg')):
            if prox not in _byn or db not in BI or tip not in BI: continue
            op = _byn[prox]; pb = op['bone']; Pv = W(db)
            res = max((_mot(pb, p).inverted() @ _mot(db, p) @ Pv - Pv).length for p in POSES)
            if res > 0.0005:   # round 15: a bone between them (Metatarsals -> Toe -> BigToe): fit the centre, head as tie-break
                import numpy as _n
                Am, bm = [], []
                for p in POSES:
                    T = _mot(pb, p).inverted() @ _mot(db, p); Am.append(_n.array(T.to_3x3()) - _n.eye(3)); bm.append(-_n.array(tuple(T.translation)))
                Am, bm = _n.vstack(Am), _n.concatenate(bm); h0 = _n.array(tuple(Pv))
                Pf = Vector(tuple(h0 + _n.linalg.pinv(Am, rcond=1e-3) @ (bm - Am @ h0)))
                rf = max((_mot(pb, p).inverted() @ _mot(db, p) @ Pf - Pf).length for p in POSES)
                print('BALLJ fitted centre', prox, 'head residual mm', round(res * 1000, 2), '-> fit', round(rf * 1000, 2), 'moved mm', round((Pf - Pv).length * 1000, 1), flush=True)
                if rf < res and (Pf - Pv).length < 0.012: Pv, res = Pf, rf
            # 1. the pin becomes the ball, on the proximal bone
            if brg in _byn: PARTS.remove(_byn[brg]); bpy.data.objects.remove(_byn[brg])
            V, F = _ball(Pv, R - _g); _byn[brg] = emit_mesh(brg, V, F, 'ti', pb, reg)
            # 2. subdivide round the joint, push the cup members out, pull the proximal shell in
            _refine(op, Pv, R + 0.03); nc = 0
            # cups: the ball R + g cut out with an exact boolean (ball1 pushed the vertices out one by one; points on one
            # ray landed on one spot and folded the surface: 5 non-manifold parts)
            bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=40, radius=R + _g, location=Pv); _cut = bpy.context.active_object
            for cn in cups:
                oc = _byn[cn]; n0 = len(oc.data.vertices)
                if min((v.co - Pv).length for v in oc.data.vertices) >= R + _g: continue   # never reaches the ball (fibula)
                _keep = oc.data.copy(); _bb0 = [min(v.co[k] for v in oc.data.vertices) for k in range(3)] + [max(v.co[k] for v in oc.data.vertices) for k in range(3)]
                bpy.context.view_layer.objects.active = oc; oc.select_set(True)
                _bo = oc.modifiers.new('b', 'BOOLEAN'); _bo.operation = 'DIFFERENCE'; _bo.solver = 'EXACT'; _bo.object = _cut
                bpy.ops.object.modifier_apply(modifier='b'); oc.select_set(False)
                _bb1 = [min(v.co[k] for v in oc.data.vertices) for k in range(3)] + [max(v.co[k] for v in oc.data.vertices) for k in range(3)] if len(oc.data.vertices) else None
                _lost = 0
                if _bb1:   # round 15: a difference only removes what is inside the sphere: every old vertex 1 mm outside it must still be on the surface
                    _tr = _tree(oc)
                    for q in _keep.vertices:
                        if (q.co - Pv).length > R + _g + 0.001:
                            hq = _tr.find_nearest(q.co)
                            if hq[0] is None or hq[3] > 0.0005: _lost += 1
                if not _bb1 or _lost or any(_bb1[k] < _bb0[k] - 0.001 for k in range(3)) or any(_bb1[k] > _bb0[k + 3] + 0.001 for k in range(3)):
                    oc.data = _keep; print('BALLJ boolean rejected', cn, 'lost', _lost, flush=True); continue   # a difference only removes
                nc += len(oc.data.vertices) - n0
                for f in oc.data.polygons: f.use_smooth = True
            bpy.data.objects.remove(_cut)
            # a sesamoid keeps its outer face and is squeezed along the radius onto the ball (ball1 moved it out whole,
            # 16 mm: 177 vertices through the skin in seiza / tuckLeap)
            for sn in ses:
                os_ = _byn[sn]; rr = [(v.co - Pv).length for v in os_.data.vertices]; r0, r1 = min(rr), max(rr)
                Rc = R + _g; r1n = max(r1, Rc + 0.002)
                for v in os_.data.vertices:
                    d = v.co - Pv; r = d.length; v.co = Pv + d * ((Rc + (r - r0) * (r1n - Rc) / max(r1 - r0, 1e-6)) / r)
                os_.data.update(); print('BALLJ sesamoid', sn, 'r mm', round(r0 * 1000, 1), round(r1 * 1000, 1), '->', round(Rc * 1000, 1), round(r1n * 1000, 1), flush=True)
            # proximal shell in to just under R - g, keeping the order of points along each ray (no two land on one spot)
            def _fl(r): return R - _g - 0.0004 + 0.0004 * min(1.0, (r - R + _g) / 0.06)   # monotone in r, <= R - g
            np_ = 0
            for v in op.data.vertices:
                d = v.co - Pv; r = d.length
                if R - _g < r < R + _g: v.co = Pv + d * (_fl(r) / r); np_ += 1
            op.data.update()
            # 3. proximal clearance over every pose, radial moves only
            Ts = [(_mot(_byn[cn]['bone'], p).inverted() @ _mot(pb, p), _tree(_byn[cn])) for p in POSES for cn in cups]
            def _blk(q):
                for T, tb in Ts:
                    w = T @ q; h = tb.find_nearest(w)
                    if h[0] is not None and ((h[0] - w).length < _g or _ins(tb, w)): return True
                return False
            nsw = 0
            for it in range(3):
                tp = _tree(op); kd = _KD(len(op.data.vertices))
                for i, v in enumerate(op.data.vertices): kd.insert(v.co, i)
                kd.balance(); cand = set()
                for i, v in enumerate(op.data.vertices):
                    r = (v.co - Pv).length
                    if R - _g + 1e-5 < r < R + 0.05 and _blk(v.co): cand.add(i)
                for p in POSES:
                    for cn in cups:
                        Ti = _mot(pb, p).inverted() @ _mot(_byn[cn]['bone'], p)
                        for v in _byn[cn].data.vertices:
                            w = Ti @ v.co
                            if (w - Pv).length < R + 0.05 and _ins(tp, w):
                                for (_, i, _) in kd.find_range(w, 0.003):
                                    if (op.data.vertices[i].co - Pv).length > R - _g + 1e-5: cand.add(i)
                n = 0
                for i in cand:
                    v = op.data.vertices[i]; d = v.co - Pv; r = d.length; u = d / r; t = r
                    while t > R - _g and _blk(Pv + u * t): t -= 0.0005
                    t = max(t - 0.0005, _fl(r))   # order along the ray kept
                    if t < r - 1e-6: v.co = Pv + u * t; n += 1
                op.data.update(); nsw += n
                if not n: break
            # 4. cup rim down the distal axis where the proximal shaft still reaches it (as few poses blocked as it can)
            dn = (W(tip) - Pv).normalized(); tp = _tree(op); nch = 0
            for cn in cups:
                oc = _byn[cn]; Tp = [_mot(pb, p).inverted() @ _mot(oc['bone'], p) for p in POSES]
                def _nb(q):
                    n = 0
                    for T in Tp:
                        w = T @ q; h = tp.find_nearest(w)
                        if h[0] is not None and ((h[0] - w).length < _g or _ins(tp, w)): n += 1
                    return n
                for v in oc.data.vertices:
                    if (v.co - Pv).length > R + 0.03: continue
                    n0 = _nb(v.co)
                    if not n0: continue
                    best, bs, s0 = n0, None, 0.0005
                    while s0 <= 0.015:
                        n = _nb(v.co + dn * s0)
                        if n < best: best, bs = n, s0
                        if n == 0: break
                        s0 += 0.0005
                    if bs is not None: v.co = v.co + dn * (bs + (0.0005 if best == 0 else 0)); nch += 1
                oc.data.update()
            print('BALLJ', prox, '|', brg, pb, 'residual mm', round(res * 1000, 2), 'R mm', round(R * 1000, 1), 'cup pushed', nc, 'shell', np_, 'cleared', nsw, 'rim', nch, flush=True)

# Jaw clearance in the skull, cut from the final (contained, jointed) shapes. The maxilla and the upper tooth arch reached
# down to the chin, so half the jaw (754 of 1503 vertices) sat inside the skull, 13 mm deep, in every pose. The cut is the
# final jaw offset 1.2 mm along its normals and turned about the temporal axis from closed to 24 deg open, so the mouth can
# open without the jaw touching the skull. Exact boolean, no re-voxel, so the rest of the fitted skull is not moved.
if not FAST and os.environ.get('SKEL_JAW_CARVE', '1') == '1':
    _sk = next(o for o in PARTS if o.name == 'Skull'); _jw = next(o for o in PARTS if o.name == 'Mandible')
    _jw.data.update(); _n0 = len(_sk.data.vertices)
    for _deg in (0, 8, 16, 24):
        _R = Matrix.Rotation(math.radians(_deg), 3, 'X')
        _V = [tuple(JAW_PIVOT + _R @ (v.co + v.normal * 0.0012 - JAW_PIVOT)) for v in _jw.data.vertices]
        _cm = bpy.data.meshes.new('jawcut'); _cm.from_pydata(_V, [], [tuple(p.vertices) for p in _jw.data.polygons]); _cm.update()
        _co = bpy.data.objects.new('jawcut', _cm); bpy.context.scene.collection.objects.link(_co)
        bpy.context.view_layer.objects.active = _sk; _sk.select_set(True)
        _bo = _sk.modifiers.new('b', 'BOOLEAN'); _bo.operation = 'DIFFERENCE'; _bo.solver = 'EXACT'; _bo.object = _co
        bpy.ops.object.modifier_apply(modifier='b'); _sk.select_set(False); bpy.data.objects.remove(_co)
    for _p in _sk.data.polygons: _p.use_smooth = True
    print('JAWCARVE skull vertices', _n0, '->', len(_sk.data.vertices), flush=True)
    # the jaw's condyles ran 2.8 mm into the walls of the temporal bearing rings: cut the rings (+0.5 mm) out of the jaw. The
    # rings are coaxial with the hinge, so the clearance holds at any opening.
    _n1 = len(_jw.data.vertices)
    for _bn in ('lTemporalBearing', 'rTemporalBearing'):
        _br = next(o for o in PARTS if o.name == _bn); _br.data.update()
        _c = sum((v.co for v in _br.data.vertices), Vector()) / len(_br.data.vertices)
        _V = [tuple(v.co + v.normal * 0.0005) for v in _br.data.vertices]
        _cm = bpy.data.meshes.new('ringcut'); _cm.from_pydata(_V, [], [tuple(p.vertices) for p in _br.data.polygons]); _cm.update()
        _co = bpy.data.objects.new('ringcut', _cm); bpy.context.scene.collection.objects.link(_co)
        bpy.context.view_layer.objects.active = _jw; _jw.select_set(True)
        _bo = _jw.modifiers.new('b', 'BOOLEAN'); _bo.operation = 'DIFFERENCE'; _bo.solver = 'EXACT'; _bo.object = _co
        bpy.ops.object.modifier_apply(modifier='b'); _jw.select_set(False); bpy.data.objects.remove(_co)
    print('JAWCARVE mandible vertices', _n1, '->', len(_jw.data.vertices), flush=True)

# ---------- round 17: relief cuts (as a machined joint gets a relief where the mating link swings past)
# r16b: what stays after the joints, the discs and the cups is where a neighbour's body swings through in one or two
# poses: the femoral shaft through the back of the tibial plateau in seiza (148 deg: 6.5 / 5.2 mm), the shoulder
# bearing and the humerus head through the end of the clavicle (2.1-4.8 mm in 4 poses), the skull's occipital rim
# through C1 (3.8), T1 / C7 through the T1 disc (2.0-2.4). For each pair "cut<by" and each pose where they overlap,
# the posed "by" part (put in the cut part's rest frame, offset 0.6 mm along its normals) is cut out of the cut part with
# an exact boolean. A difference only removes material, so no other pose can get deeper. Only parts that follow one
# bone (no blended discs or cables). A cut that moves the part's bounding box by more than 12 mm is refused.
if not FAST and os.environ.get('SKEL_RELIEF', '0') == '1':   # r17: off, boolean relief did not lower pen (see RESEARCH r17)
    from mathutils.bvhtree import BVHTree as _BVr
    _RP = os.environ.get('SKEL_RELIEF_PAIRS', 'lTibia<lFemur,rTibia<rFemur,lClavicle<lShoulderBearing,rClavicle<rShoulderBearing,'
                         'lClavicle<lHumerus,rClavicle<rHumerus,Vertebra_C1<Skull,Disc_T1<Vertebra_T1,Disc_T1<Vertebra_C7')
    _byr = {o.name: o for o in PARTS}
    def _mo(b, p): return BM[p][BI[b]] @ BM['rest'][BI[b]].inverted()
    def _insr(tree, q):
        votes = 0
        for d in (Vector((0.577, 0.577, 0.577)), Vector((-0.6, 0.48, 0.64)), Vector((0.31, -0.8, 0.51))):
            n, o_ = 0, q.copy()
            for _ in range(40):
                h = tree.ray_cast(o_, d)
                if h[0] is None: break
                n += 1; o_ = h[0] + d * 1e-5
            votes += n % 2
        return votes >= 2
    for _pr in [x.split('<') for x in _RP.split(',') if '<' in x]:
        cn, bn = _pr
        if cn not in _byr or bn not in _byr: print('RELIEF missing', cn, bn, flush=True); continue
        oc, ob = _byr[cn], _byr[bn]
        if oc.get('follow') == 'blend' or ob.get('follow') == 'blend': print('RELIEF skip blended', cn, bn, flush=True); continue
        ob.data.update(); _did = []
        for p in POSES:
            T = _mo(oc['bone'], p).inverted() @ _mo(ob['bone'], p); Tn = T.to_3x3()
            _V = [T @ (v.co + v.normal * 0.0006) for v in ob.data.vertices]; _F = [tuple(f.vertices) for f in ob.data.polygons]
            tb = _BVr.FromPolygons(_V, _F, epsilon=0.0)
            # bounding boxes first (cheap), then vertices of the cut part inside the posed neighbour
            lo = [min(q[k] for q in _V) for k in range(3)]; hi = [max(q[k] for q in _V) for k in range(3)]
            cand = [v.co for v in oc.data.vertices if all(lo[k] - 1e-3 < v.co[k] < hi[k] + 1e-3 for k in range(3))]
            nin = sum(1 for q in cand if _insr(tb, q))
            if not nin: continue
            _keep = oc.data.copy(); n0 = len(oc.data.vertices)
            bb0 = [min(v.co[k] for v in oc.data.vertices) for k in range(3)] + [max(v.co[k] for v in oc.data.vertices) for k in range(3)]
            _cm = bpy.data.meshes.new('reliefcut'); _cm.from_pydata([tuple(q) for q in _V], [], _F); _cm.update()
            _co = bpy.data.objects.new('reliefcut', _cm); bpy.context.scene.collection.objects.link(_co)
            for o_ in bpy.context.view_layer.objects: o_.select_set(False)
            bpy.context.view_layer.objects.active = oc; oc.select_set(True)
            _bo = oc.modifiers.new('b', 'BOOLEAN'); _bo.operation = 'DIFFERENCE'; _bo.solver = 'EXACT'; _bo.object = _co
            bpy.ops.object.modifier_apply(modifier='b'); oc.select_set(False); bpy.data.objects.remove(_co)
            nv = len(oc.data.vertices)
            bb1 = [min(v.co[k] for v in oc.data.vertices) for k in range(3)] + [max(v.co[k] for v in oc.data.vertices) for k in range(3)] if nv else None
            if not bb1 or max(abs(bb1[k] - bb0[k]) for k in range(6)) > 0.012:
                oc.data = _keep; print('RELIEF refused', cn, '<', bn, p, 'inside', nin, 'bbox moved mm', None if not bb1 else round(1000 * max(abs(bb1[k] - bb0[k]) for k in range(6)), 1), flush=True); continue
            for f in oc.data.polygons: f.use_smooth = True
            _did.append((p, nin, nv - n0))
        print('RELIEF', cn, '<', bn, _did, flush=True)

# round 18: the femur's intercondylar notch, a clevis slot the tibia swings through in deep flexion (knee_notch.py)
if not FAST and os.environ.get('SKEL_NOTCH', '1') == '1':
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from knee_notch import knee_notch
    knee_notch(PARTS, BM, BI, POSES)

# final count: vertices outside the skin (should be 0) per pose
outside = {}; per_part = {}
for p in ([] if FAST else POSES):
    n = 0
    for o in PARTS:
        if os.environ.get('SKEL_ONLY') and not re.match(os.environ['SKEL_ONLY'], o.name): continue
        n0 = n
        b = BI[o['bone']]; Mp = BM[p][b] @ BM['rest'][b].inverted(); tree = TREES[p][o['region']]
        for v in o.data.vertices:
            w = Mp @ v.co; loc, nrm, fi, dist = tree.find_nearest(w)
            if loc is not None and 0 < (w - loc).dot(nrm) < CREASE - MARGIN and WIND[p](w) < 0.5: n += 1
        if n > n0: per_part[o.name] = per_part.get(o.name, 0) + (n - n0)
    outside[p] = n
print('OUTSIDE_PARTS', json.dumps(sorted(per_part.items(), key=lambda x: -x[1])[:25]), flush=True)
print('OUTSIDE', json.dumps(outside), 'PARTS', len(PARTS), 'VERTS', sum(len(o.data.vertices) for o in PARTS), flush=True)

# ---------- spine cables as one flexible run each (round 8)
# Rigid pieces, one per spine bone, cannot stay joined: a twist of the trunk swings the cord (56 mm behind the joint pivots)
# sideways by up to 20-33 mm at the overlaps (measured from body.json), and even the telescoping sleeve of round 7 left
# 4.5-7 mm open at chestLower-abdomenUpper. A real cable bends: so each run is rebuilt as ONE tube along the contained
# centreline of its pieces, skinned to the spine bones by its rest height. Below the pivot of bone k it follows bone k-1,
# above it bone k, with a smoothstep blend over +-CAB_BLEND round the pivot (a bending zone like a cable's minimum bend
# radius; the width is my own choice, under half the 71-90 mm pivot spacing so at most two bones mix).
# extras: follow 'blend', wb (bone names), wy (pivot heights of wb[1:]), wh (half width), wr (each bone's rest matrix).
CAB_BLEND = float(os.environ.get('CAB_BLEND', '0.025'))
def _sstep(t): t = min(max(t, 0.0), 1.0); return t * t * (3 - 2 * t)
def blend_weights(y, wy, wh):
    t = [1.0] + [_sstep((y - yk + wh) / (2 * wh)) for yk in wy] + [0.0]
    return [t[k] - t[k + 1] for k in range(len(wy) + 1)]
if os.environ.get('CAB_MERGE', '1') == '1':
    _byn = {o.name: o for o in PARTS}; _new = []
    from mathutils.bvhtree import BVHTree as _BVH
    _OBST = [_BVH.FromPolygons([v.co.copy() for v in o.data.vertices], [tuple(f.vertices) for f in o.data.polygons]) for o in PARTS
             if re.match(r'(Vertebra|Disc|Sacrum|Skull|Atlas|Axis|Rib_)', o.name)]   # round 15: + ribs (Rib_5_l sat 2 mm in the cord)
    for pat, sg, base, m in [('Cord_%s', 8, 'Cord_spine', 'cord')] + [('Cable%s_%%s_%d' % (c, sx), 6, 'Cable%s_spine_%d' % (c, sx), c) for c in ('red', 'yel') for sx in (1, -1)]:
        ps = [(bn, _byn[pat % bn]) for bn in SPINE_BONES if (pat % bn) in _byn]
        if len(ps) < 2: continue
        C, R = [], []
        for k, (bn, o) in enumerate(ps):
            n = (len(o.data.vertices) - 2) // sg
            rg = [[o.data.vertices[i * sg + j].co for j in range(sg)] for i in range(n)]
            lo = BM['rest'][BI[bn]].translation.y if k > 0 else -1e9
            hi = BM['rest'][BI[ps[k + 1][0]]].translation.y if k + 1 < len(ps) else 1e9
            for ring in rg:
                c = sum(ring, Vector()) / sg
                if lo <= c.y < hi: C.append(c)
                R.append(sum((q - c).length for q in ring) / sg)
        C.sort(key=lambda q: q.y); r0 = sum(R) / len(R)
        for _ in range(4):   # relax the joins between the pieces' own centrelines
            C = [C[0]] + [(C[i - 1] + C[i] * 2 + C[i + 1]) / 4 for i in range(1, len(C) - 1)] + [C[-1]]
        L = [0.0]
        for i in range(1, len(C)): L.append(L[-1] + (C[i] - C[i - 1]).length)
        N = max(8, int(L[-1] / 0.004)); path = []; j = 0
        for i in range(N + 1):   # uniform 4 mm spacing, so the bend zones have rings to bend with
            s_ = L[-1] * i / N
            while j < len(L) - 2 and L[j + 1] < s_: j += 1
            t = (s_ - L[j]) / max(L[j + 1] - L[j], 1e-9); path.append(C[j].lerp(C[j + 1], t))
        # keep the run clear of the vertebrae and discs it threads through (merged centrelines cut the canal corners):
        # push each ring centre out of any part closer than its radius + 0.6 mm, relax, repeat
        for _ in range(10):
            moved = 0
            for i, q in enumerate(path):
                for tr in _OBST:
                    loc, nrm, fi, dist = tr.find_nearest(q)
                    if loc is None or dist > r0 + 0.004: continue
                    sd = (q - loc).dot(nrm); need = r0 + 0.0006
                    if sd < need: path[i] = q = q + nrm * (need - sd); moved += 1
            path = [path[0]] + [(path[i - 1] + path[i] * 2 + path[i + 1]) / 4 for i in range(1, len(path) - 1)] + [path[-1]]
        print('CABLE', base, 'rings pushed clear in the last pass', moved, flush=True)
        V, F = tube(path, r0, sg)
        wb = [bn for bn, _ in ps]
        o = emit_mesh(base, V, F, m, wb[0], 'trunk')
        o['follow'] = 'blend'; o['wb'] = wb; o['wy'] = [BM['rest'][BI[bn]].translation.y for bn in wb[1:]]; o['wh'] = CAB_BLEND
        o['wr'] = [x for bn in wb for x in D['poses']['rest']['bones'][BI[bn]]]
        _new.append(o)
        for _, q in ps: PARTS.remove(q); bpy.data.objects.remove(q)
    # containment of the flexible runs, the same test as above with each vertex blended between its bones
    out2 = {}
    for p in ([] if FAST else POSES):
        n = 0
        for o in _new:
            Ms = [BM[p][BI[bn]] @ BM['rest'][BI[bn]].inverted() for bn in o['wb']]; tree = TREES[p][o['region']]
            for v in o.data.vertices:
                ws = blend_weights(v.co.y, list(o['wy']), o['wh'])
                w = sum(((Mk @ v.co) * wk for Mk, wk in zip(Ms, ws) if wk > 0), Vector())
                loc, nrm, fi, dist = tree.find_nearest(w)
                if loc is not None and 0 < (w - loc).dot(nrm) < CREASE - MARGIN and WIND[p](w) < 0.5: n += 1
        out2[p] = n
    print('CABLES merged into flexible runs', len(_new), [len(o.data.vertices) for o in _new], 'OUTSIDE', json.dumps(out2), flush=True)

# ---------- layers over the bones (sleeves, tendons, rib wires), traced from the 12-22 sheets: blender/skeleton/layers.py
if os.environ.get('SKEL_LAYERS', '1') == '1':
    exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'layers.py')).read())

for o in PARTS: o['rest'] = D['poses']['rest']['bones'][BI[o['bone']]]   # the bone's world matrix the part was built against
# exploded view (the technical-illustration convention: each part slides out from the assembly's centre along the line
# from that centre through the part, farther the farther it sits, so neighbours separate and the order stays readable).
# Stored per part as a rest-world offset (m, Y up); the viewer only scales it by its slider.
_cen = (W('pelvis') + W('head')) * 0.5
for o in PARTS:
    vs = [v.co for v in o.data.vertices]
    c = sum(vs, Vector()) / max(1, len(vs)); d = c - _cen
    L = d.length; u = d / L if L > 1e-6 else Vector((0, 1, 0))
    o['explode'] = list(u * (0.04 + 0.30 * L))
# ---------- 3. export: one GLB, each part with its bone in extras, coordinates as they are (Y up)
for o in bpy.data.objects: o.select_set(o in PARTS)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=False, export_extras=True, export_apply=True)
print('WROTE', OUT, flush=True)

if PREVIEW:
    root = bpy.data.objects.new('YupToZup', None); bpy.context.scene.collection.objects.link(root); root.rotation_euler = (math.pi / 2, 0, 0)
    for o in PARTS: o.parent = root   # a Cycles look at the frame from the front-left, the studio way the materials will be judged
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.device = 'CPU'; sc.cycles.use_denoising = False
    sc.render.resolution_x, sc.render.resolution_y = 700, 1000
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.05, 0.055, 0.065, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.6
    for (loc, en) in (((1.2, 1.8, 2.0), 900), ((-1.6, 1.2, -1.0), 600), ((0.0, 2.5, 0.5), 300)):
        ld = bpy.data.lights.new('L', 'AREA'); ld.energy = en; ld.size = 1.2; lo = bpy.data.objects.new('L', ld); lo.location = loc; sc.collection.objects.link(lo)
        lo.location = (loc[0], -loc[2], loc[1]); lo.rotation_euler = (Vector((0, 0, 0.95)) - lo.location).to_track_quat('-Z', 'Z').to_euler()
    cd = bpy.data.cameras.new('C'); cd.lens = 50; co = bpy.data.objects.new('C', cd); sc.collection.objects.link(co); sc.camera = co
    co.location = (0.9, -2.7, 1.15); co.rotation_euler = (Vector((0, 0, 0.9)) - co.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = PREVIEW; bpy.ops.render.render(write_still=True)
