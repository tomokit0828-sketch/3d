# Cross drop huggie earring, modelled from the user's product photo (dimensions read off the photo, hoop outer 13 mm).
#   blender -b --factory-startup -P blender/accessory/build_earring.py -- out.glb render_dir
# Built in millimetres, scaled to metres on export. Y up in the build (the photo's up), the earring faces +Z.
import bpy, bmesh, math, sys, os
from mathutils import Vector, Matrix
a = sys.argv[sys.argv.index('--') + 1:]
OUT, RD = a[0], a[1]; os.makedirs(RD, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene

def mat(name, base, metal, rough, ior=1.5, coat=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; P = m.node_tree.nodes['Principled BSDF']
    P.inputs['Base Color'].default_value = (*base, 1); P.inputs['Metallic'].default_value = metal
    P.inputs['Roughness'].default_value = rough; P.inputs['IOR'].default_value = ior; P.inputs['Coat Weight'].default_value = coat
    return m
SILVER = mat('Silver_satin', (0.86, 0.86, 0.87), 1.0, 0.30)   # the CloneX chain's finish (metal 1, rough 0.3)
STONE = mat('Black_spinel', (0.004, 0.004, 0.005), 0.0, 0.02, ior=1.72, coat=1.0)

def obj(name, bm, m):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); o.data.materials.append(m)
    for p in me.polygons: p.use_smooth = True
    return o

def finish(o, bevel=0.12, seg=3, angle=35):
    """polished jewellery edges: a small rounded bevel on the hard edges, then weighted normals so the flat faces stay flat"""
    b = o.modifiers.new('bevel', 'BEVEL'); b.width = bevel; b.segments = seg; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(angle)
    b.harden_normals = True
    o.modifiers.new('wn', 'WEIGHTED_NORMAL').keep_sharp = True
    o.data.use_auto_smooth = True; o.data.auto_smooth_angle = math.radians(angle)

# ---------- the cross: outline of four flared arms with three-point (fleur) tips
W0 = 1.25            # half width where the arms meet
def arm_profile(L):
    """half width along the arm, s from W0 to the tip L: flare, outer lobe points, notch, pointed centre lobe"""
    Lb = L - 3.0; wt = 2.05; pts = []
    for i in range(14):
        s = W0 + (Lb - W0) * i / 13; pts.append((s, W0 + (wt - W0) * (i / 13) ** 1.8))
    pts += [(Lb + 0.55, wt + 0.55), (Lb + 0.95, wt + 0.95),   # the side lobe sweeps out to a point
            (Lb + 1.05, wt + 0.70), (Lb + 1.25, wt * 0.80), (Lb + 1.55, wt * 0.62)]   # and back into the notch
    for i in range(1, 9):   # the centre lobe: an ogive to the tip point
        t = i / 8; pts.append((Lb + 1.55 + (L - Lb - 1.55) * math.sin(t * math.pi / 2), wt * 0.62 * math.cos(t * math.pi / 2) ** 0.85))
    return pts
ARMS = [((0, 1), 12.3), ((-1, 0), 9.1), ((0, -1), 19.2), ((1, 0), 9.1)]   # top, left, bottom, right (counter-clockwise)
from mathutils.geometry import tessellate_polygon
def hfun(prof, s):
    """half width at s (piecewise linear over the profile; before the junction it stays W0)"""
    if s <= prof[0][0]: return prof[0][1]
    for (s0, h0), (s1, h1) in zip(prof, prof[1:]):
        if s <= s1: return h0 + (h1 - h0) * (s - s0) / max(s1 - s0, 1e-9)
    return 0.0
def outline_at(delta):
    """the cross outline moved in by delta: every arm sampled at the same parameters, so the outlines pair up point by
    point (inner corners land on the same diagonal as the outer ones). The concave n-gon + inset of the first try folded
    over itself; separate rings of quads cannot."""
    pts = []
    for (dx, dy), L in ARMS:
        d = Vector((dx, dy)); n = Vector((dy, -dx)); prof = arm_profile(L)
        S = [ps for ps, ph in prof]; s0, s1 = W0 - delta, L - delta * 1.6
        Si = [s0 + (x - W0) * (s1 - s0) / (L - W0) for x in S]
        H = [max(hfun(prof, si) - delta, 0.02) if k < len(Si) - 1 else 0.0 for k, si in enumerate(Si)]
        H[0] = W0 - delta
        right = [d * si + n * h for si, h in zip(Si, H)]; left = [d * si - n * h for si, h in zip(reversed(Si), reversed(H))]
        pts += right[:-1] + left
    return pts
T = 1.5
O = outline_at(0.0); I = outline_at(0.40); G = outline_at(0.62)   # edge, inner edge of the border, inner edge of the groove
zt, zg, zf, zb = T / 2, T / 2 - 0.16, T / 2 - 0.06, -T / 2         # border top, groove bottom, field, back
bm = bmesh.new(); N = len(O)
def loop(P, z): return [bm.verts.new((p.x, p.y, z)) for p in P]
Ob, Ot, It, Ig, Gg, Gf = loop(O, zb), loop(O, zt), loop(I, zt), loop(I, zg), loop(G, zg), loop(G, zf)
def band(A, B):
    for k in range(N):
        k2 = (k + 1) % N
        try: bm.faces.new((A[k], A[k2], B[k2], B[k]))
        except ValueError: pass
band(Ob, Ot)        # side wall
band(Ot, It)        # flat border
band(It, Ig)        # groove outer wall
band(Ig, Gg)        # groove floor
band(Gg, Gf)        # groove inner wall up to the field
# field: each arm is a gable, two faces meeting on a ridge along the arm's centre line (it fades out into the tip
# point); the four ridges meet at the stone and the diagonals between them sink into valleys, which makes the
# four-point star round the stone in the photo
RIDGE = 0.30
ZC = zf + RIDGE
center = bm.verts.new((0, 0, ZC + 0.02))
off = 0
for (dx, dy), L in ARMS:
    d = Vector((dx, dy)); m = len(arm_profile(L)); prof = arm_profile(L)
    S = [ps for ps, ph in prof]; s0, s1 = W0 - 0.62, L - 0.62 * 1.6
    Si = [s0 + (x - W0) * (s1 - s0) / (L - W0) for x in S]
    R = [Gf[off + k] for k in range(m - 1)] + [Gf[off + m - 1]]
    Lf = [Gf[off + (m - 1) + (m - 1 - k)] for k in range(m)]
    C = []
    for k in range(m - 1):
        hk = (R[k].co.xy - d * Si[k]).length
        C.append(bm.verts.new((*(d * Si[k]), zf + RIDGE * min(1.0, hk / 0.9))))
    C.append(R[m - 1])   # the ridge runs out at the tip point
    for k in range(m - 1):
        for quad in ((R[k], R[k + 1], C[k + 1], C[k]), (C[k], C[k + 1], Lf[k + 1], Lf[k])):
            q = [v for i, v in enumerate(quad) if v not in quad[:i]]
            if len(q) >= 3: bm.faces.new(q)
    bm.faces.new((center, R[0], C[0])); bm.faces.new((center, C[0], Lf[0]))
    off += 2 * m - 1
for tri in tessellate_polygon([[Vector((p.x, p.y, 0)) for p in O]]): bm.faces.new([Ob[i] for i in reversed(tri)])
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
cross = obj('Cross', bm, SILVER)
print('CROSS', len(cross.data.vertices), 'verts', len(cross.data.polygons), 'faces', flush=True)
for p in cross.data.polygons: p.use_smooth = False
finish(cross, 0.16, 3, 40)

# centre stone: a 1.6 mm round brilliant (table, crown, pavilion) in a bezel cup with a four-point star cut round it
def brilliant(r, c):
    bm = bmesh.new(); n = 16; table = 0.55 * r; crown = 0.16 * r * 2; girdle = 0.03 * r * 2; pav = 0.43 * r * 2
    rings = [(table, crown + girdle), (r, girdle), (r, 0.0)]
    vv = [[bm.verts.new(c + Vector((math.cos(2 * math.pi * k / n) * rr, math.sin(2 * math.pi * k / n) * rr, z))) for k in range(n)] for rr, z in rings]
    bm.faces.new(vv[0])
    for i in range(2):
        for k in range(n): bm.faces.new((vv[i][k], vv[i][(k + 1) % n], vv[i + 1][(k + 1) % n], vv[i + 1][k]))
    tip = bm.verts.new(c + Vector((0, 0, -pav)))
    for k in range(n): bm.faces.new((vv[2][(k + 1) % n], vv[2][k], tip))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm
stone = obj('Stone', brilliant(0.8, Vector((0, 0, ZC + 0.12))), STONE)
for p in stone.data.polygons: p.use_smooth = False
bm = bmesh.new(); n = 32
def ring(rr, z): return [bm.verts.new((math.cos(2 * math.pi * k / n) * rr, math.sin(2 * math.pi * k / n) * rr, z)) for k in range(n)]
r0, r1, r2, r3 = ring(0.82, ZC + 0.17), ring(1.05, ZC + 0.29), ring(1.25, ZC - 0.04), ring(0.82, ZC - 0.35)
for A, B in ((r3, r0), (r0, r1), (r1, r2)):
    for k in range(n): bm.faces.new((A[k], A[(k + 1) % n], B[(k + 1) % n], B[k]))
bezel = obj('Bezel', bm, SILVER); finish(bezel, 0.05, 2, 40)

# ---------- the hoop: huggie with a rectangular section, a hinge seam at the top right
RI, RO, WD = 4.6, 6.5, 2.4
bm = bmesh.new(); n = 96
sect = [(RI, -WD / 2), (RO, -WD / 2), (RO, WD / 2), (RI, WD / 2)]
rings = [[bm.verts.new((math.cos(2 * math.pi * k / n) * r, math.sin(2 * math.pi * k / n) * r, z)) for k in range(n)] for r, z in sect]
for i in range(4):
    A, B = rings[i], rings[(i + 1) % 4]
    for k in range(n): bm.faces.new((A[k], A[(k + 1) % n], B[(k + 1) % n], B[k]))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
hoop = obj('Hoop', bm, SILVER); finish(hoop, 0.35, 4, 30)
# hinge seam: a thin cut across the band at 50 degrees, and the hinge pin head on the face
cut = bpy.data.objects.new('seam', bpy.data.meshes.new('seam')); sc.collection.objects.link(cut)
bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0); bm.to_mesh(cut.data); bm.free()
cut.scale = (2.6, 0.07, 3.2); cut.location = (math.cos(math.radians(50)) * 5.55, math.sin(math.radians(50)) * 5.55, 0)
cut.rotation_euler = (0, 0, math.radians(50)); cut.display_type = 'WIRE'
bo = hoop.modifiers.new('seam', 'BOOLEAN'); bo.operation = 'DIFFERENCE'; bo.object = cut; bo.solver = 'EXACT'
hoop.modifiers.move(hoop.modifiers.find('seam'), 0)
pin = obj('HingePin', (lambda: (lambda b: (bmesh.ops.create_cone(b, cap_ends=True, segments=20, radius1=0.32, radius2=0.32, depth=0.08), b)[1])(bmesh.new()))(), SILVER)
pin.location = (math.cos(math.radians(38)) * 5.55, math.sin(math.radians(38)) * 5.55, WD / 2 + 0.03)

# ---------- links: hoop loop (soldered, YZ plane) -> jump ring (XY plane) -> cross eyelet (YZ plane), each through the last
def torus(name, R, r, c, plane):
    bm = bmesh.new(); n, m = 32, 12
    vv = []
    for i in range(n):
        u = 2 * math.pi * i / n; row = []
        for j in range(m):
            w = 2 * math.pi * j / m; rr = R + r * math.cos(w)
            p = Vector((rr * math.cos(u), rr * math.sin(u), r * math.sin(w)))
            if plane == 'YZ': p = Vector((p.z, p.y, p.x))
            row.append(bm.verts.new(c + p))
        vv.append(row)
    for i in range(n):
        for j in range(m): bm.faces.new((vv[i][j], vv[(i + 1) % n][j], vv[(i + 1) % n][(j + 1) % m], vv[i][(j + 1) % m]))
    return obj(name, bm, SILVER)
RL, rl = 0.95, 0.30
RB = 1.5
yA = -RO - RL + 0.35; yB = yA - (RB - 0.15); yE = yB - (RB - 0.15)
torus('HoopLoop', RL, rl, Vector((0, yA, 0)), 'YZ')
torus('JumpRing', RB, rl, Vector((0, yB, 0)), 'XY')
torus('Eyelet', RL, rl, Vector((0, yE, 0)), 'YZ')
cy = yE - RL - 12.3 + 0.45   # the cross top tip sits in the eyelet's lower bow
for o in (cross, stone, bezel): o.location.y = cy

# ---------- one earring = everything under an empty; the pair is the photo's layout
ear = bpy.data.objects.new('Earring_Cross', None); sc.collection.objects.link(ear)
for o in [o for o in sc.objects if o.type == 'MESH' and o.name != 'seam']: o.parent = ear
# clearance check between linked parts (they must not intersect)
from mathutils.bvhtree import BVHTree
dg = bpy.context.evaluated_depsgraph_get()
def tree(o):
    e = o.evaluated_get(dg); m = e.to_mesh(); m.transform(o.matrix_world)
    t = BVHTree.FromPolygons([v.co.copy() for v in m.vertices], [tuple(p.vertices) for p in m.polygons]); e.to_mesh_clear(); return t
names = ['Hoop', 'HoopLoop', 'JumpRing', 'Eyelet', 'Cross']
bad = []
for i, a in enumerate(names):
    for b in names[i + 1:]:
        if (a, b) in (('Hoop', 'HoopLoop'), ('Eyelet', 'Cross')): continue   # soldered joints
        if tree(sc.objects[a]).overlap(tree(sc.objects[b])): bad.append((a, b))
print('INTERSECTIONS', bad, flush=True)

# export one earring in metres, Y up as built (glTF is Y up)
ear.scale = (0.001,) * 3
for o in sc.objects: o.select_set(o.type == 'MESH' and o.name != 'seam' or o == ear)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=False, export_apply=True)
print('WROTE', OUT, flush=True)

# ---------- look renders: white seamless sweep like the product photo, and a three-quarter close view
ear.scale = (1, 1, 1); ear.rotation_euler = (math.pi / 2, 0, 0)   # Blender is Z up: stand it up, facing -Y
ear.location = (-11, 0, 30)
twin = ear.copy(); sc.collection.objects.link(twin); twin.location = (11, 0, 30)
for c in list(ear.children):
    k = c.copy(); k.data = c.data; sc.collection.objects.link(k); k.parent = twin
    for m in c.modifiers:
        if m.type == 'BOOLEAN': k.modifiers[m.name].object = cut
w = bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.35
bm = bmesh.new(); s = 400
for p in [(-s, -s, 0), (s, -s, 0), (s, s, 0), (-s, s, 0), (-s, s, s), (s, s, s)]: bm.verts.new(p)
bm.verts.ensure_lookup_table(); bm.faces.new(bm.verts[0:4]); bm.faces.new((bm.verts[3], bm.verts[2], bm.verts[5], bm.verts[4]))
sweep = obj('sweep', bm, mat('paper', (0.92, 0.92, 0.92), 0.0, 0.8))
def light(name, loc, e, size):
    d = bpy.data.lights.new(name, 'AREA'); d.energy = e; d.size = size
    o = bpy.data.objects.new(name, d); o.location = loc; sc.collection.objects.link(o)
    o.rotation_euler = (Vector((0, 0, 25)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
light('top', (0, -40, 160), 9e4, 220); light('left', (-140, -90, 60), 3e4, 120); light('right', (140, -90, 60), 3e4, 120)
# dark cards out of frame so the polished silver shows edges instead of a white mirror
for i, (x, z) in enumerate(((-60, 20), (60, 20))):
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=30); card = obj('card%d' % i, bm, mat('black%d' % i, (0, 0, 0), 0, 1))
    card.location = (x, -30, z); card.rotation_euler = (math.pi / 2, 0, -math.copysign(0.6, x)); card.visible_camera = False
cd = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cd); sc.collection.objects.link(cam); sc.camera = cam
sc.render.engine = 'CYCLES'; sc.cycles.samples = 160; sc.cycles.use_denoising = False; sc.cycles.device = 'CPU'
sc.view_settings.view_transform = 'Standard'
def shoot(fn, loc, target, lens, res):
    cam.location = loc; cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); cd.lens = lens
    sc.render.resolution_x, sc.render.resolution_y = res; sc.render.filepath = os.path.join(RD, fn); bpy.ops.render.render(write_still=True); print('WROTE', fn, flush=True)
shoot('pair_front.png', (0, -260, 18), (0, 0, 18), 100, (1000, 1000))
shoot('close_34.png', (-60, -95, 45), (-11, 0, 22), 100, (900, 1100))
