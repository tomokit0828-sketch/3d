# Left cyborg forearm with a built-in cannon, built to the user's spec sheet (2026-12-22).
#   blender -b --factory-startup -P blender/armcannon/build_armcannon.py -- <out_dir>
# Units: mm (scene unit scale 0.001, so 1 Blender unit = 1 mm). Origin = centre of the forearm's elbow end,
# +Y = toward the wrist, +X = little-finger side, +Z = palm side. Forearm 260 long, wrist at Y = 260.
# Hierarchy, pivots, ranges and the 60-frame timing are exactly the sheet's. Mechanical parts are rigid: they only move
# and rotate (object transforms), no mesh is deformed. Every frame is checked for part-to-part intersections and the
# stowed cannon is checked to lie inside the skin; the numbers are printed (ARMCHECK lines) and written to check.json.
import bpy, bmesh, math, sys, os, json
from mathutils import Vector, Matrix, Euler
from mathutils.bvhtree import BVHTree
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
from texel import bake_to_density
OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/tmp/armcannon'
QUICK = '--quick' in sys.argv
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.unit_settings.system = 'METRIC'; sc.unit_settings.length_unit = 'MILLIMETERS'; sc.unit_settings.scale_length = 0.001
sc.render.fps = 30; sc.frame_start = 0; sc.frame_end = 60
D2R = math.pi / 180

# ---------------------------------------------------------------- forearm section (outer skin), mm
def radii(y):            # half widths of the forearm's elliptical section: rx across (thumb-little finger), rz palm-back
    t = min(max(y / 260.0, 0), 1)
    return 42 - 12 * t, 38 - 18 * t
WALL = 3.0               # skin thickness
GAP = 0.5                # seam groove width
def surf(y, th, inset=0.0):  # point on the skin at angle th (0 = +X little-finger side, +90 deg = +Z palm side)
    rx, rz = radii(y); return Vector(((rx - inset) * math.cos(th), y, (rz - inset) * math.sin(th)))
# shell outline: half angle (rad) as a function of y; 60 deg up to y 222, then narrowing to a sharp point at y 258.
# The point is short so the opening stays wide wherever the cannon passes through it when it swings out.
Y_HINGE, Y_TIP = 40.0, 258.0
def halfw(y):
    if y < Y_HINGE or y > Y_TIP: return 0.0
    return 60 * D2R if y <= 222 else 60 * D2R * (Y_TIP - y) / (Y_TIP - 222)
def dth(y):              # half the groove, as an angle at this y (arc length GAP/2 on the outer surface)
    rx, rz = radii(y); return (GAP / 2) / (0.5 * (rx + rz))

def mesh_obj(name, bm):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); return o
def grid_surface(name, rows):   # rows: list of lists of Vector (same length) -> quad surface
    bm = bmesh.new(); V = [[bm.verts.new(p) for p in r] for r in rows]
    for i in range(len(V) - 1):
        for j in range(len(V[i]) - 1): bm.faces.new((V[i][j], V[i][j + 1], V[i + 1][j + 1], V[i + 1][j]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    return mesh_obj(name, bm)
def solidify(o, t):
    m = o.modifiers.new('solid', 'SOLIDIFY'); m.thickness = t; m.offset = 1.0; m.use_even_offset = True
    apply_mods(o)
def apply_mods(o):
    bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)

NTH = 96
def yrows(y0, y1, n, dense=()):
    ys = [y0 + (y1 - y0) * i / n for i in range(n + 1)] + list(dense)
    return sorted(set(round(y, 4) for y in ys if y0 <= y <= y1))
# ---- Arm_Base: the forearm skin with the shell's window cut out (window + groove), hollow, open at the elbow end
base_rows = []
ys = yrows(0, 260, 130, dense=[Y_HINGE - GAP / 2 - 0.01, Y_HINGE - GAP / 2, Y_TIP + 0.5, Y_TIP + 0.51])
for y in ys:
    a = halfw(y) + dth(y) if Y_HINGE - GAP / 2 <= y <= Y_TIP + 0.5 else 0.0
    if Y_HINGE - GAP / 2 <= y <= Y_TIP + 0.5 and a < dth(y): a = dth(y)
    # angles from a to 2pi - a, normals outward (surface ordered so the solidify goes inward)
    base_rows.append([surf(y, a + (2 * math.pi - 2 * a) * k / NTH) for k in range(NTH + 1)])
arm_base = grid_surface('Arm_Base', base_rows)
# ---- Shell_Outer: the window piece, 0.25 mm smaller all round (the 0.5 mm groove), sharp wrist end, 3 mm thick
y_end = Y_TIP - 1.0
sh_rows = []
for y in yrows(Y_HINGE + GAP / 2, y_end, 90):
    a = max(halfw(y) - dth(y), 0.0)
    sh_rows.append([surf(y, -a + 2 * a * k / 24) for k in range(25)])
shell = grid_surface('Shell_Outer', sh_rows)
for o in (arm_base, shell):
    # outward normals: the grid winds so that its normals point outward for increasing angle and y; make sure
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    c = Vector((0, 150, 0)); f = max(bm.faces, key=lambda f: f.calc_area())
    if f.normal.dot(f.calc_center_median() - Vector((0, f.calc_center_median().y, 0))) < 0:
        for g in bm.faces: g.normal_flip()
    bm.to_mesh(o.data); bm.free()
    m = o.modifiers.new('solid', 'SOLIDIFY'); m.thickness = WALL; m.offset = -1.0; m.use_even_offset = True; m.use_rim = True
    apply_mods(o)
    sub = o.modifiers.new('ws', 'WEIGHTED_NORMAL') if False else None

# ---- Hand: rigid hand, palm toward +Z, little finger on +X. On the thumb half the wrist face is bevelled back 8 deg and
#      the base's wrist end too (a 16 deg joint opening; the little-finger half moves away when the hand tilts), so the hand can tilt 15 deg toward the thumb without touching the forearm.
def rounded_box(name, size, bevel, seg=3):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=seg, affect='EDGES', profile=0.5)
    return mesh_obj(name, bm)
def capsule(bm, p0, p1, r, seg=12):
    d = p1 - p0; L = d.length
    res = bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=8, radius=r)
    vs = res['verts']; q = d.to_track_quat('Z', 'Y')
    for v in vs:
        z = v.co.z; v.co.z = z + (L if z > 0 else 0)
        v.co = q @ v.co + p0
    return vs
def cyl(bm, p0, p1, r, seg=24):
    d = p1 - p0; L = d.length
    res = bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=L)
    q = d.to_track_quat('Z', 'Y')
    for v in res['verts']: v.co = q @ v.co + (p0 + p1) / 2
    return res['verts']
WR = 260.0
hbm = bmesh.new()
palm = bmesh.ops.create_cube(hbm, size=1.0)['verts']
for v in palm:
    x, y, z = v.co.x * 70, v.co.y * 88 + 44, v.co.z * 26     # palm 70 wide, 88 long, 26 thick (local: y from 0 to 88)
    v.co = Vector((x - 2, y, z))
bmesh.ops.bevel(hbm, geom=[e for e in hbm.edges], offset=8, segments=3, affect='EDGES', profile=0.5)
# V-shaped wrist face: push the proximal verts forward by |x| tan(8 deg) + 1.5 mm clearance
for v in hbm.verts:
    if v.co.y < 10: v.co.y = max(v.co.y, 0) + 1.5 + max(-v.co.x, 0) * math.tan(8 * D2R) * (1 - v.co.y / 10)
# fingers (relaxed, slightly curled toward the palm side +Z): index on -X (thumb side) ... little finger on +X
for i, (fx, L) in enumerate([(-24, 86), (-8, 92), (8, 88), (24, 72)]):
    r = 8.5 - i * 0.6 if i < 3 else 7.2
    p = Vector((fx, 86, 2)); d = Vector((0, 1, 0))
    segs = [L * 0.45, L * 0.32, L * 0.23]
    for k, sl in enumerate(segs):
        d = (Matrix.Rotation(12 * D2R, 3, 'X') @ d).normalized()   # curl toward +Z
        q = p + d * sl; capsule(hbm, p, q, r * (1 - 0.08 * k)); p = q
# thumb from the -X side of the palm, along the index finger, toward +Z a little
p = Vector((-34, 22, 6)); d = Vector((-0.45, 0.85, 0.3)).normalized()
for k, sl in enumerate([38, 30, 24]):
    q = p + d * sl; capsule(hbm, p, q, 10 - k); p = q; d = (Matrix.Rotation(-18 * D2R, 3, 'Z') @ d).normalized()
hand = mesh_obj('Hand', hbm)
hand.location = (0, WR, 0)
rm = hand.modifiers.new('remesh', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = 1.2; rm.use_smooth_shade = True
apply_mods(hand)
sm = hand.modifiers.new('smooth', 'CORRECTIVE_SMOOTH'); sm.iterations = 6; apply_mods(hand)
# base wrist end: reverse V, so the joint opens 16 deg in total
for v in arm_base.data.vertices:
    if v.co.y > WR - 6 and v.co.x < 0:
        v.co.y = min(v.co.y, WR - (-v.co.x) * math.tan(8 * D2R))

# ---- Inner_Frame (fixed, black metal): a spine on the thumb side, a back plate under the cannon bay, three C-ribs on
#      the thumb half, the pivot bracket under Cannon_Pivot, and the strap posts. Nothing on the +X half above z -13.
fbm = bmesh.new()
def box(bm, lo, hi, bevel=0.0):
    res = bmesh.ops.create_cube(bm, size=1.0); vs = res['verts']
    c = (Vector(lo) + Vector(hi)) / 2; s = Vector(hi) - Vector(lo)
    for v in vs: v.co = Vector((v.co.x * s.x, v.co.y * s.y, v.co.z * s.z)) + c
    if bevel > 0:
        es = list({e for v in vs for e in v.link_edges}); bmesh.ops.bevel(bm, geom=es, offset=bevel, segments=2, affect='EDGES', profile=0.5)
    return vs
box(fbm, (-25, 20, -8), (-19, 238, 8), 1.2)                    # spine
box(fbm, (-16, 22, -17.5), (12, 196, -14.0), 1.0)              # back plate (top face 1.5 mm under the receiver)
for yy in (100, 160, 220):                                       # C-ribs on the thumb half
    rx, rz = radii(yy); rx -= WALL + 1.6 + 1.0; rz -= WALL + 1.6 + 1.0   # rib centre line: 1 mm clear of the skin's inside
    for k in range(10):
        a0 = (100 + 16 * k) * D2R; a1 = a0 + 16 * D2R
        p0 = Vector((rx * math.cos(a0), yy, rz * math.sin(a0))); p1 = Vector((rx * math.cos(a1), yy, rz * math.sin(a1)))
        capsule(fbm, p0, p1, 1.6, seg=8)
cyl(fbm, Vector((0, 50, -17.5)), Vector((0, 50, -13.0)), 7.0)     # pivot bracket under Cannon_Pivot
box(fbm, (-6, 44, -17.5), (6, 56, -14.0), 0.6)
for yy, top in ((110, 16.0), (135, 13.4)):                       # strap posts (z up to each strap's underside)
    cyl(fbm, Vector((-14, yy, 8.0)), Vector((-14, yy, top)), 3.0, seg=16)
    box(fbm, (-20, yy - 3, 6.0), (-14, yy + 3, 9.0), 0.4)
inner = mesh_obj('Inner_Frame', fbm)
# copper part (the one accent): a coil can on the spine, elbow side
cbm = bmesh.new(); cyl(cbm, Vector((-15, 62, -4)), Vector((-15, 102, -4)), 5.0, seg=24)
for k in range(9): cyl(cbm, Vector((-15, 66 + 4 * k, -4)), Vector((-15, 67.6 + 4 * k, -4)), 5.6, seg=24)
copper = mesh_obj('Copper_Coil', cbm)

# ---- Cables (fixed): silver and black thin cables from the elbow end into the frame, thumb half
kbm_s, kbm_b = bmesh.new(), bmesh.new()
for i in range(10):
    a = (140 + i * 9) * D2R; r0 = 12 + (i % 3) * 3
    # each cable runs from the elbow opening into a socket on the spine's elbow end face (x -25..-19, z -8..8, y 20)
    end = Vector((-23.6 + 3.2 * (i % 2), 20 - 1.6 - 0.4, -6.8 + 1.5 * i))
    pts = [Vector((r0 * math.cos(a) - 4, y, r0 * math.sin(a) * 0.7)) for y in (-6, 2)]
    pts = [p + Vector((0.8 * math.sin(p.y * 0.12 + i), 0, 0.8 * math.cos(p.y * 0.1 + i))) for p in pts]
    pts += [pts[-1].lerp(end, 0.55) + Vector((0, 0, 0)), end]
    bm = kbm_s if i % 2 == 0 else kbm_b
    for p0, p1 in zip(pts, pts[1:]): capsule(bm, p0, p1, 1.1 if i % 2 == 0 else 1.4, seg=8)
cab_s, cab_b = mesh_obj('Cables', kbm_s), mesh_obj('Cables_Black', kbm_b)

# ---- Cannon: Cannon_Pivot (empty at 0,50,0) > Receiver (origin at the pivot) > Barrel (origin at its rear)
RX0, RX1, RZ = -7.0, 19.0, 12.0          # receiver section x -7..19, z -12..12
R_Y0, R_Y1 = 58.0, 208.0                 # 150 long
rbm = bmesh.new()
box(rbm, (RX0, R_Y0, -RZ), (RX1, R_Y1, RZ), 2.0)
box(rbm, (-6, 44, -RZ), (6, R_Y0 + 2, RZ), 1.0)                 # rear tab to the pivot pin
cyl(rbm, Vector((0, 50, -RZ)), Vector((0, 50, RZ)), 6.0)          # pivot pin (z -12..12)
cyl(rbm, Vector((RX0 - 2.0, 185, 0)), Vector((RX1 + 2.0, 185, 0)), 6.0)   # round axle boss, wrist side
for (sx, sy) in ((-2, 192), (14, 192), (-2, 178), (14, 178)):    # screw heads on the top face
    cyl(rbm, Vector((sx, sy, RZ - 0.2)), Vector((sx, sy, RZ + 0.7)), 1.6, seg=12)
receiver = mesh_obj('Receiver', rbm)
# bore: 9 mm radius along the receiver's axis from the front face back 105 mm
BX = 6.0                                   # bore axis x (receiver centre)
bb = bmesh.new(); cyl(bb, Vector((BX, R_Y1 - 112, 0)), Vector((BX, R_Y1 + 5, 0)), 9.0, seg=32); cutter = mesh_obj('_bore', bb)
bo = receiver.modifiers.new('bore', 'BOOLEAN'); bo.operation = 'DIFFERENCE'; bo.object = cutter; bo.solver = 'EXACT'; bo.use_self = True
# panel grooves on the receiver sides (machined look): three shallow slots
for gy in (90, 120, 150):
    gb = bmesh.new(); box(gb, (RX0 - 1, gy, -8), (RX0 + 0.6, gy + 1.2, 8)); g1 = mesh_obj('_g', gb)
    b2 = receiver.modifiers.new('g', 'BOOLEAN'); b2.operation = 'DIFFERENCE'; b2.object = g1; b2.solver = 'EXACT'; b2.use_self = True
apply_mods(receiver)
for o in [o for o in sc.objects if o.name.startswith('_')]: bpy.data.objects.remove(o, do_unlink=True)
# barrel: bellows shaft (r 7.0 / 8.4 rings), 120 long, then a 30 mm slotted tip (r 10); rear at y 100, tip end at 250
B_REAR, B_LEN, TIP = 98.0, 150.0, 30.0
brl = bmesh.new()
cyl(brl, Vector((BX, B_REAR, 0)), Vector((BX, B_REAR + B_LEN - TIP, 0)), 7.0, seg=24)
k = 0; yb = B_REAR + 2
while yb < B_REAR + B_LEN - TIP - 3:
    cyl(brl, Vector((BX, yb, 0)), Vector((BX, yb + 2.2, 0)), 8.4, seg=24); yb += 4.4
tip = bmesh.ops.create_cone(brl, cap_ends=True, segments=32, radius1=9.0, radius2=4.6, depth=TIP)['verts']   # tapered slotted tip
for v in tip: v.co = Matrix.Rotation(-math.pi / 2, 3, 'X') @ v.co + Vector((BX, B_REAR + B_LEN - TIP / 2, 0))
barrel = mesh_obj('Barrel', brl)
for k in range(4):                         # four slits in the tip
    a = k * 90 * D2R + 45 * D2R
    sb = bmesh.new(); res = box(sb, (-1.0, B_REAR + B_LEN - TIP + 5, 3.0), (1.0, B_REAR + B_LEN - 5, 12.0))
    for v in res: v.co = Matrix.Rotation(a, 3, 'Y') @ v.co + Vector((BX, 0, 0)) - Matrix.Rotation(a, 3, 'Y') @ Vector((0, 0, 0))
    so = mesh_obj('_slit', sb)
    m = barrel.modifiers.new('s', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = so; m.solver = 'EXACT'; m.use_self = True
mz = bmesh.new(); cyl(mz, Vector((BX, B_REAR + B_LEN - TIP - 1, 0)), Vector((BX, B_REAR + B_LEN + 1, 0)), 2.8, seg=24); mo = mesh_obj('_muzzle', mz)
m = barrel.modifiers.new('m', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = mo; m.solver = 'EXACT'; m.use_self = True
apply_mods(barrel)
for o in [o for o in sc.objects if o.name.startswith('_')]: bpy.data.objects.remove(o, do_unlink=True)

# ---- Straps A / B: diagonal parallel bands above the cannon bay (z 13.5..15.5, the receiver tops out at 12.9),
#      pivot end on the frame posts (thumb side). Open (stowed) = pointing along the arm, closed = across the receiver.
STRAP_Z0, STRAP_Z1, STRAP_L, STRAP_W = 13.5, 15.5, 78.0, 8.0
OPEN_A = 12 * D2R           # angle from +Y toward +X when open
straps = []
# Strap A sits one level (2.6 mm) above B: open, A lies along the arm over B's pivot, so the two must not share a plane
for nm, py, dz in (('Strap_A', 110.0, 2.6), ('Strap_B', 135.0, 0.0)):
    sb = bmesh.new(); box(sb, (-STRAP_W / 2, -STRAP_W / 2, STRAP_Z0 + dz), (STRAP_W / 2, STRAP_L, STRAP_Z1 + dz), 0.8)
    cyl(sb, Vector((0, 0, STRAP_Z0 + dz)), Vector((0, 0, STRAP_Z1 + dz)), 3.4, seg=16)   # pivot eye (flush with the strap top)
    o = mesh_obj(nm, sb); o.location = (-14.0, py, 0.0); straps.append(o)

# ---- move every mesh so its origin is its pivot, then build the hierarchy
def set_origin(o, p):
    p = Vector(p); o.data.transform(Matrix.Translation(-p)); o.location = p
set_origin(shell, (40, 40, 0))
for o in (receiver, barrel):
    pass
root = bpy.data.objects.new('Arm_Root', None); sc.collection.objects.link(root)
cpiv = bpy.data.objects.new('Cannon_Pivot', None); sc.collection.objects.link(cpiv); cpiv.location = (0, 50, 0); cpiv.empty_display_size = 8
receiver.data.transform(Matrix.Translation(Vector((0, -50, 0)))); receiver.location = (0, 0, 0)   # receiver origin = pivot
barrel.data.transform(Matrix.Translation(Vector((-BX, -B_REAR, 0))));                             # barrel origin = its rear centre
for o in (arm_base, hand, inner, copper, cab_s, cab_b, shell, cpiv) + tuple(straps): o.parent = root
copper.parent = inner; cab_b.parent = cab_s
receiver.parent = cpiv; barrel.parent = receiver; barrel.location = (BX, B_REAR - 50, 0)
hand.location = (0, WR, 0)
for o in sc.objects: o.rotation_mode = 'XYZ'

# ---------------------------------------------------------------- materials (Principled), then baked at 2.0 px/mm
def mat(name, base, rough, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*base, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    return m
SKIN = mat('Skin', (0.80, 0.58, 0.47), 0.45)
BLKMET = mat('Black_Metal', (0.035, 0.035, 0.038), 0.5, 1.0)
RESIN = mat('Black_Resin', (0.022, 0.022, 0.024), 0.55, 0.0)
COPPER = mat('Copper', (0.955, 0.638, 0.538), 0.32, 1.0)      # copper F0 (Hoffman 2013 table)
SILVER = mat('Cable_Silver', (0.80, 0.80, 0.82), 0.3, 1.0)
CBLACK = mat('Cable_Black', (0.015, 0.015, 0.016), 0.6, 0.0)
for o, m in ((arm_base, SKIN), (shell, SKIN), (hand, SKIN), (inner, BLKMET), (copper, COPPER), (cab_s, SILVER), (cab_b, CBLACK), (barrel, BLKMET)):
    o.data.materials.clear(); o.data.materials.append(m)
receiver.data.materials.clear(); receiver.data.materials.append(RESIN); receiver.data.materials.append(BLKMET)
for p in receiver.data.polygons:      # pin, axle boss and screws are metal; the housing is resin
    c = p.center
    if abs(c.x - (RX0 - 1.0)) < 1.5 or abs(c.x - (RX1 + 1.0)) < 1.5 or c.z > RZ - 0.1 or (abs(c.y - 0) < 7 and abs(c.x) < 7): p.material_index = 1
for o in straps: o.data.materials.clear(); o.data.materials.append(BLKMET)
for o in (arm_base, shell, hand):
    for p in o.data.polygons: p.use_smooth = True

# skin relief: pores (fine Voronoi) and wrinkles (stretched noise across the arm, stronger near the wrist), baked to a
# normal map; the 0.5 mm groove is real geometry. Subsurface is set on the baked material (weak, skin radius).
def skin_relief(nt):
    N = nt.nodes; L = nt.links.new
    tc = N.new('ShaderNodeTexCoord')
    vor = N.new('ShaderNodeTexVoronoi'); vor.feature = 'F1'; vor.inputs['Scale'].default_value = 1.6     # 1 mm = 1 unit: ~0.6 mm pores
    L(tc.outputs['Object'], vor.inputs['Vector'])
    pore = N.new('ShaderNodeMapRange'); pore.inputs['From Min'].default_value = 0.0; pore.inputs['From Max'].default_value = 0.18
    pore.inputs['To Min'].default_value = 0.35; pore.inputs['To Max'].default_value = 0.0; L(vor.outputs['Distance'], pore.inputs['Value'])
    mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (0.25, 2.2, 0.25); L(tc.outputs['Object'], mp.inputs['Vector'])
    wn = N.new('ShaderNodeTexNoise'); wn.inputs['Scale'].default_value = 0.35; wn.inputs['Detail'].default_value = 4; L(mp.outputs['Vector'], wn.inputs['Vector'])
    wr = N.new('ShaderNodeMapRange'); wr.inputs['From Min'].default_value = 0.52; wr.inputs['From Max'].default_value = 0.62; L(wn.outputs['Fac'], wr.inputs['Value'])
    ww = N.new('ShaderNodeMath'); ww.operation = 'MULTIPLY'; ww.inputs[1].default_value = 0.5; L(wr.outputs['Result'], ww.inputs[0])
    h = N.new('ShaderNodeMath'); h.operation = 'ADD'; L(pore.outputs['Result'], h.inputs[0]); L(ww.outputs[0], h.inputs[1])
    return h.outputs[0]
if not QUICK:
    for o in (arm_base, shell, hand):
        bake_to_density(o, px_per_mm=2.0, mm_per_unit=1.0, name='Arm_' + o.name, relief=skin_relief, relief_mm=0.12, ao_floor=0.6, cavity=0.25, rough_var=0.03)
        b = o.data.materials[0].node_tree.nodes['Principled BSDF']
        b.inputs['Subsurface Weight'].default_value = 0.12; b.inputs['Subsurface Radius'].default_value = (1.0, 0.35, 0.2); b.inputs['Subsurface Scale'].default_value = 2.5
    for o in (inner, receiver, barrel) + tuple(straps):
        bake_to_density(o, px_per_mm=2.0, mm_per_unit=1.0, name='Arm_' + o.name, ao_floor=0.4, wear=0.7, wear_mm=0.8, grime=0.5, rough_var=0.04)
    for o in (copper,):
        bake_to_density(o, px_per_mm=2.0, mm_per_unit=1.0, name='Arm_' + o.name, ao_floor=0.5, wear=0.3, grime=0.6, rough_var=0.05)

# ---------------------------------------------------------------- animation (30 fps, 60 frames)
def ease_out(t): return 1 - (1 - t) ** 3            # fast start, slows at the end
def key(o, path, f0, f1, v0, v1, idx=None, fn=ease_out, overshoot=None, step=1):
    for f in range(f0, f1 + 1, step):
        t = (f - f0) / max(f1 - f0, 1); u = fn(t)
        if overshoot:      # (amount, fraction of the move): pass v1 by `amount` then settle
            ov, fr = overshoot
            u = ease_out(min(t / fr, 1)) * (1 + ov) if t < fr else (1 + ov) - ov * (1 - (1 - (t - fr) / (1 - fr)) ** 2)
        val = v0 + (v1 - v0) * u
        cur = list(getattr(o, path)); cur[idx] = val; setattr(o, path, cur)
        o.keyframe_insert(path, index=idx, frame=f)
key(shell, 'location', 0, 6, 40.0, 42.0, idx=0)                            # unlock: +X 2 mm, seam opens
key(shell, 'rotation_euler', 6, 22, 0.0, -35 * D2R, idx=2)                  # open
key(hand, 'rotation_euler', 14, 24, 0.0, 15 * D2R, idx=2)                   # hand tilts toward the thumb
key(cpiv, 'rotation_euler', 22, 38, 0.0, -20 * D2R, idx=2)                  # cannon rises
key(barrel, 'location', 36, 48, B_REAR - 50, B_REAR - 50 + 100, idx=1, overshoot=(3 / 100, 0.7))   # +100, 3 mm past
CLOSE_A = 62 * D2R
for o, f0 in ((straps[0], 46), (straps[1], 48)):
    key(o, 'rotation_euler', 0, 0, -OPEN_A, -OPEN_A, idx=2)
    key(o, 'rotation_euler', f0, f0 + 6, -OPEN_A, -CLOSE_A, idx=2)          # lock across the receiver
# settle: the whole arm shivers and stops (damped, 0.25 deg / 0.15 mm)
for f in range(54, 61):
    t = (f - 54) / 6; a = 0.25 * D2R * math.exp(-4 * t) * math.cos(2 * math.pi * 2.2 * t) * (1 if f < 60 else 0)
    root.rotation_euler = (a * 0.6, 0, a); root.location = (0, 0, 0.15 * math.exp(-4 * t) * math.sin(2 * math.pi * 2.2 * t) * (1 if f < 60 else 0))
    root.keyframe_insert('rotation_euler', frame=f); root.keyframe_insert('location', frame=f)
root.rotation_euler = (0, 0, 0); root.location = (0, 0, 0); root.keyframe_insert('rotation_euler', frame=53); root.keyframe_insert('location', frame=53)
for o in sc.objects:
    if o.animation_data and o.animation_data.action:
        o.animation_data.action.name = o.name + '_Deploy'
        for fc in o.animation_data.action.fcurves:
            for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
# stow = the deploy played backwards: an NLA-friendly reversed copy of each action
for o in list(sc.objects):
    ad = o.animation_data
    if not (ad and ad.action): continue
    st = ad.action.copy(); st.name = o.name + '_Stow'
    for fc in st.fcurves:
        pts = [(60 - kp.co.x, kp.co.y) for kp in fc.keyframe_points]
        for kp, (x, y) in zip(fc.keyframe_points, sorted(pts)): kp.co = (x, y); kp.handle_left = kp.handle_right = kp.co
    st.use_fake_user = True

# ---------------------------------------------------------------- checks: intersections every frame, stowed inside skin
parts = [arm_base, shell, hand, inner, copper, cab_s, cab_b, receiver, barrel] + straps
def bvh(o):
    dg = bpy.context.evaluated_depsgraph_get(); oe = o.evaluated_get(dg); me = oe.to_mesh()
    M = o.matrix_world; vs = [M @ v.co for v in me.vertices]; fs = [tuple(p.vertices) for p in me.polygons]
    oe.to_mesh_clear(); return BVHTree.FromPolygons(vs, fs), vs
ALLOWED = {('Inner_Frame', 'Copper_Coil'), ('Cables', 'Cables_Black')}   # mounted / bundled together on purpose
report = {'frames': {}, 'pairs': {}}
for f in range(0, 61):
    sc.frame_set(f); bpy.context.view_layer.update()
    T = {o.name: bvh(o) for o in parts}; hits = []
    for i, a in enumerate(parts):
        for b in parts[i + 1:]:
            if (a.name, b.name) in ALLOWED or (b.name, a.name) in ALLOWED: continue
            n = len(T[a.name][0].overlap(T[b.name][0]))
            if n: hits.append(f'{a.name}x{b.name}:{n}'); report['pairs'][f'{a.name}x{b.name}'] = report['pairs'].get(f'{a.name}x{b.name}', 0) + 1
    report['frames'][f] = hits
    if hits: print('ARMCHECK frame', f, hits, flush=True)
sc.frame_set(0); bpy.context.view_layer.update()
# stowed: every cannon / strap vertex inside the closed skin's outer surface (ellipse test, 0.3 mm margin)
out_pts = 0
for o in (receiver, barrel) + tuple(straps):
    for v in bvh(o)[1]:
        rx, rz = radii(v.y)
        if v.y < 0 or v.y > WR or (v.x / (rx - 0.3)) ** 2 + (v.z / (rz - 0.3)) ** 2 > 1: out_pts += 1
report['stowed_points_outside_skin'] = out_pts
report['frames_with_intersections'] = sum(1 for v in report['frames'].values() if v)
print('ARMCHECK summary', json.dumps({k: report[k] for k in ('stowed_points_outside_skin', 'frames_with_intersections', 'pairs')}), flush=True)
json.dump(report, open(os.path.join(OUT, 'check.json'), 'w'), indent=1)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'armcannon.blend'))
# viewer GLB: mm -> m on the root (glTF is in metres), the Deploy actions only (the viewer plays them backwards to
# stow), materials as Principled BSDF with the baked maps
for o in sc.objects:
    ad = o.animation_data
    if ad and ad.action and ad.action.name.endswith('_Stow'): ad.action = bpy.data.actions[o.name + '_Deploy']
root.scale = (0.001, 0.001, 0.001)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'armcannon.glb'), export_format='GLB', export_extras=True, export_animations=True,
                          export_animation_mode='ACTIONS', export_image_format='WEBP', export_apply=False)
root.scale = (1, 1, 1)
print('DONE', OUT, flush=True)
