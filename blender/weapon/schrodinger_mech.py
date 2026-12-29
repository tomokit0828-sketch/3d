# Schrödinger's working mechanism and its firing cycle. Run inside build_schrodinger.py (exec), after the shell parts.
# The layout is predicted from the outside: a bullpup puts the chamber over the magazine, behind the grip, so
#   - magazine top (x 412-466 px in the side view) -> the top round lies there, the chamber sits just ahead of it (x 351-400)
#   - the charging knob at x 455 rides on the bolt carrier, so the carrier sits behind the chamber and runs back into the stock
#   - the trigger is far forward of the action, so a trigger bar runs back along the lower receiver to the sear
#   - there is no room for a hammer beside the magazine, so the bolt carrier carries a striker (spring-loaded firing pin)
#   - long-stroke gas: gas block on the barrel at x 150, an operating rod above the barrel back to the carrier
# Round: 5.56 x 45 mm (57.4 mm overall, case 44.7 mm, rim 9.6 mm), so the stroke has to clear one full round: 72 px = 83 mm.
# Timing is real (one frame = 1 ms, scene at 1000 fps): one shot is 140 ms, which is a cycle of about 430 rounds/min when
# played back to back; the carrier part of the cycle (29-65 ms) matches a ~750 rounds/min action.
import bpy, bmesh, math
from mathutils import Vector, Matrix

BORE = 201                       # image row of the bore axis
BF = 400                         # bolt face at battery (image column)
STROKE = 72                      # carrier travel, px
mm = lambda v: v / 1000.0
px = lambda v: v * S             # image px -> metres
BRASS = mat('Brass', (0.78, 0.56, 0.26), 1, 0.30)
COPPER = mat('Copper_jacket', (0.80, 0.42, 0.25), 1, 0.30)
SPRING = mat('Spring_steel', (0.30, 0.30, 0.32), 1, 0.35)
PARK = mat('Phosphate_steel', (0.09, 0.09, 0.10), 1, 0.45)
FLASH = bpy.data.materials.new('Muzzle_flash'); FLASH.use_nodes = True
_b = FLASH.node_tree.nodes['Principled BSDF']; _b.inputs['Base Color'].default_value = (1, 0.55, 0.15, 1)
_b.inputs['Emission Color'].default_value = (1, 0.62, 0.22, 1); _b.inputs['Emission Strength'].default_value = 12.0

def tube(bm, z0, z1, r, y=0.0, x=0.0, seg=24, r1=None):
    """a closed cylinder along Z (gun forward) between z0 and z1 metres, centred at (x, y)"""
    g = bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r1 is None else r1, depth=abs(z1 - z0))
    bmesh.ops.translate(bm, verts=g['verts'], vec=(x, y, (z0 + z1) / 2))
def Z(xpx): return (OX - xpx) * S
def Y(ypx): return (OY - ypx) * S
def boxv(bm, x0, x1, y0, y1, z0, z1):
    g = bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, verts=g['verts'], vec=(abs(x1 - x0), abs(y1 - y0), abs(z1 - z0)))
    bmesh.ops.translate(bm, verts=g['verts'], vec=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
def obj(name, build, m, pivot=(0, 0, 0), bevel=0.0004):
    """build(bm) in gun space; the object's origin is moved to `pivot` (gun space) so it rotates about it"""
    bm = bmesh.new(); build(bm)
    bmesh.ops.translate(bm, verts=bm.verts, vec=-Vector(pivot))
    o = link(name, bm, m); o.location = pivot
    return finish(o, bevel, 1)

def cartridge(bm, head_z, y, x=0.0, case=True, bullet=True):
    """5.56 x 45 lying along Z, case head at head_z, pointing forward"""
    if case:
        tube(bm, head_z, head_z + mm(1.2), mm(4.8), y, x, 20)                      # rim
        tube(bm, head_z + mm(1.2), head_z + mm(2.4), mm(4.1), y, x, 20)            # extractor groove
        tube(bm, head_z + mm(2.4), head_z + mm(36.5), mm(4.75), y, x, 20, mm(4.55))  # body
        tube(bm, head_z + mm(36.5), head_z + mm(39.5), mm(4.55), y, x, 20, mm(3.1))  # shoulder
        tube(bm, head_z + mm(39.5), head_z + mm(44.7), mm(3.1), y, x, 20)          # neck
    if bullet:
        tube(bm, head_z + mm(44.7), head_z + mm(50.0), mm(2.85), y, x, 20)
        tube(bm, head_z + mm(50.0), head_z + mm(57.4), mm(2.85), y, x, 20, mm(0.5))  # ogive

# ---------- static internals
parts_static = []
parts = parts_static
def _barrel(bm):
    tube(bm, Z(BF), Z(48), mm(8.5), Y(BORE), 0, 32)                 # barrel inside the receiver
    tube(bm, Z(BF), Z(BF - 50), mm(12.5), Y(BORE), 0, 32)            # chamber / barrel extension
    tube(bm, Z(166), Z(150), mm(12.0), Y(BORE) + mm(6), 0, 24)       # gas block
    tube(bm, Z(300), Z(150), mm(6.0), Y(BORE) + mm(14), 0, 20)       # gas cylinder around the op-rod
    tube(bm, Z(566), Z(442), mm(2.2), Y(BORE), 0, 12)                # recoil spring guide rod
    tube(bm, Z(570), Z(566), mm(9.0), Y(BORE), 0, 24)                # buffer
obj('BarrelGroup', _barrel, PARK)
def _magwell(bm):                                                     # magazine body inside the receiver: two side plates
    for s in (1, -1):
        boxv(bm, s * mm(11.5), s * mm(12.7), Y(262), Y(214), Z(466), Z(412))
    boxv(bm, -mm(12.7), mm(12.7), Y(262), Y(216), Z(412), Z(410))      # front wall
shell_parts.append(obj('MagWell', _magwell, PARK)); parts_static.pop()   # part of the magazine: see-through with the shell

# ---------- moving parts (each its own object; animated below)
parts = []
moving = {}
def mover(name, build, m, pivot=(0, 0, 0)):
    o = obj(name, build, m, pivot); moving[name] = o; return o
def _carrier(bm):
    boxv(bm, -mm(11), mm(11), Y(214), Y(188), Z(462), Z(405))                 # carrier body
    tube(bm, Z(405), Z(160), mm(3.5), Y(BORE) + mm(14), 0, 16)                # operating rod to the gas piston
    tube(bm, Z(170), Z(160), mm(5.6), Y(BORE) + mm(14), 0, 20)                # piston head
    boxv(bm, mm(11), BODY_W / 2, Y(219), Y(211), Z(459), Z(451))              # knob stem through the left slot
    g = bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=mm(11.5), radius2=mm(11.5), depth=0.014)
    bmesh.ops.rotate(bm, verts=g['verts'], cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
    bmesh.ops.translate(bm, verts=g['verts'], vec=(BODY_W / 2 + 0.007, Y(215), Z(455)))   # the charging knob
mover('Carrier', _carrier, PARK)
moving['Carrier'].data.materials.append(SILVER)
for f in moving['Carrier'].data.polygons:
    if f.center.x > BODY_W / 2 + 0.0005: f.material_index = 1
def _bolt(bm):
    tube(bm, Z(428), Z(BF), mm(7.5), Y(BORE), 0, 24)
    for k in range(6):                                                         # locking lugs
        a = k * math.pi / 3
        boxv(bm, -mm(1.6), mm(1.6), Y(BORE) - mm(1.6), Y(BORE) + mm(1.6), Z(BF + 5), Z(BF))
        bm.verts.ensure_lookup_table()
        for v in bm.verts[-8:]:
            p = Vector((v.co.x, v.co.y - Y(BORE), 0)); p.y += mm(8.2)
            p = Matrix.Rotation(a, 3, 'Z') @ p; v.co.x, v.co.y = p.x, p.y + Y(BORE)
mover('Bolt', _bolt, PARK, pivot=(0, Y(BORE), Z(BF)))
def _striker(bm):
    tube(bm, Z(455), Z(BF + 7), mm(1.6), Y(BORE), 0, 12)
    boxv(bm, -mm(2), mm(2), Y(223), Y(BORE), Z(463), Z(455))                    # lug the sear holds
mover('Striker', _striker, STEEL)
mover('Sear', lambda bm: boxv(bm, -mm(2.5), mm(2.5), Y(236), Y(225), Z(478), Z(457)), STEEL, pivot=(0, Y(232), Z(474)))
def _trigger(bm):   # the thin dark blade in ref_side at x 256-262
    vs = [bm.verts.new(P(*p) + Vector((-0.003, 0, 0))) for p in [(255, 234), (261, 234), (263, 246), (262, 257), (258.5, 257), (258.5, 246)]]
    f = bm.faces.new(vs); e = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in [g for g in e['geom'] if isinstance(g, bmesh.types.BMVert)]: v.co.x += 0.006
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
mover('Trigger', _trigger, STEEL, pivot=(0, Y(234), Z(258)))
mover('TriggerBar', lambda bm: boxv(bm, mm(7), mm(10), Y(232), Y(228), Z(478), Z(258)), STEEL)   # runs above the guard and hand openings
def _spring(bm):                                                                # coil, origin at the rear end, runs forward
    L = Z(462) - Z(566); turns = 22; n = turns * 16; r = mm(5.0); w = mm(0.7)
    pts = [Vector((r * math.cos(2 * math.pi * i / 16), Y(BORE) + r * math.sin(2 * math.pi * i / 16), Z(566) + L * i / n)) for i in range(n + 1)]
    for i in range(n):
        a, b = pts[i], pts[i + 1]
        g = bmesh.ops.create_cone(bm, cap_ends=False, segments=6, radius1=w, radius2=w, depth=(b - a).length)
        q = (b - a).to_track_quat('Z', 'Y')
        bmesh.ops.rotate(bm, verts=g['verts'], cent=(0, 0, 0), matrix=q.to_matrix())
        bmesh.ops.translate(bm, verts=g['verts'], vec=(a + b) / 2)
mover('RecoilSpring', _spring, SPRING, pivot=(0, Y(BORE), Z(566)))
# rounds: the one in the chamber (case and bullet part ways when it fires), the top round, and the stack under it
mover('ChamberCase', lambda bm: cartridge(bm, Z(BF), Y(BORE), bullet=False), BRASS, pivot=(0, Y(BORE), Z(BF) + mm(22)))
mover('ChamberBullet', lambda bm: cartridge(bm, Z(BF), Y(BORE), case=False), COPPER, pivot=(0, Y(BORE), Z(BF) + mm(50)))
TOP_Y = 211
def _top(bm): cartridge(bm, Z(462), Y(TOP_Y))
mover('TopRound', _top, BRASS, pivot=(0, Y(TOP_Y), Z(462)))
STEP = 8.3
def _stack(bm):
    for k in range(5): cartridge(bm, Z(462), Y(TOP_Y + STEP * (k + 1)))
mover('MagStack', _stack, BRASS)
for nm in ('TopRound', 'MagStack'):                       # bullets copper, cases brass
    o = moving[nm]; o.data.materials.append(COPPER)
    for f in o.data.polygons:
        if f.center.z + o.location.z > Z(462) + mm(44.7): f.material_index = 1   # local + origin = gun space
def _flash(bm):
    for k in range(4):
        g = bmesh.ops.create_cone(bm, cap_ends=False, segments=8, radius1=mm(14), radius2=mm(1), depth=mm(70))
        bmesh.ops.scale(bm, verts=g['verts'], vec=(1, 0.25 if k % 2 else 1, 1))
        bmesh.ops.rotate(bm, verts=g['verts'], cent=(0, 0, 0), matrix=Matrix.Rotation(k * math.pi / 4, 3, 'Z'))
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, Y(BORE), Z(8) + mm(35)))
flash = obj('MuzzleFlash', _flash, FLASH, pivot=(0, Y(BORE), Z(8)))
flash.modifiers.clear(); moving['MuzzleFlash'] = flash; parts.remove(flash)
mech_moving = parts
parts = []

# ---------- the firing cycle (frame = ms)
def key(o, f, loc=None, rot=None, scl=None):
    if loc is not None: o.location = loc; o.keyframe_insert('location', frame=f)
    if rot is not None: o.rotation_euler = rot; o.keyframe_insert('rotation_euler', frame=f)
    if scl is not None: o.scale = scl; o.keyframe_insert('scale', frame=f)
back = lambda o, d: o['rest'] + Vector((0, 0, -px(d)))
for o in moving.values(): o['rest'] = o.location.copy()
def rest(o): return Vector(o['rest'])
car = [(0, 0), (29.5, 0), (33, 7), (38, 32), (42, 57), (45, STROKE), (47, STROKE), (52, 55), (57, 31), (62, 7), (65, 0), (140, 0)]
bolt = [(0, 0), (33, 0), (38, 25), (42, 50), (45, STROKE - 7), (47, STROKE - 7), (52, 48), (57, 24), (62, 0), (140, 0)]
def interp(tab, t):
    for (t0, v0), (t1, v1) in zip(tab, tab[1:]):
        if t0 <= t <= t1: return v0 + (v1 - v0) * (t - t0) / max(t1 - t0, 1e-9)
    return tab[-1][1]
C, B, ST = moving['Carrier'], moving['Bolt'], moving['Striker']
for t, d in car: key(C, t, loc=rest(C) + Vector((0, 0, -px(d))))
for t, d in bolt:
    a = math.radians(22.5) if 33 <= t <= 62 else 0.0
    key(B, t, loc=rest(B) + Vector((0, 0, -px(d))), rot=(0, 0, a))
key(B, 30, rot=(0, 0, 0)); key(B, 65, rot=(0, 0, 0))
# striker: cocked 7 px back, held by the sear; flies forward at 27-29 ms, rides with the carrier, caught again on the way home
stk = [(0, 7), (27, 7), (29, 0), (29.5, 0)] + [(t, interp(car, t)) for t in (33, 38, 42, 45, 47, 52, 57)] + [(62, 7), (65, 7), (140, 7)]
for t, d in stk: key(ST, t, loc=rest(ST) + Vector((0, 0, -px(d))))
# trigger and its bar; sear drops at 25-27, the disconnector lifts it again while the carrier is back
T, TB, SE = moving['Trigger'], moving['TriggerBar'], moving['Sear']
for t, a, d in ((0, 0, 0), (25, 14, 3), (80, 14, 3), (100, 0, 0), (140, 0, 0)):
    key(T, t, rot=(math.radians(a), 0, 0)); key(TB, t, loc=rest(TB) + Vector((0, 0, -px(d))))
for t, a in ((0, 0), (25, 0), (27, 15), (44, 15), (46, 0), (140, 0)): key(SE, t, rot=(math.radians(a), 0, 0))
# recoil spring compresses with the carrier
SP = moving['RecoilSpring']; L0 = Z(462) - Z(566)
for t, d in car: key(SP, t, scl=(1, 1, (L0 - px(d)) / L0))
# chambered round: the bullet leaves (900 m/s: the barrel in about 0.5 ms), the case comes out with the bolt and is thrown right
CB, CC = moving['ChamberBullet'], moving['ChamberCase']
key(CB, 0, loc=rest(CB), scl=(1, 1, 1)); key(CB, 29, loc=rest(CB), scl=(1, 1, 1))
key(CB, 30, loc=rest(CB) + Vector((0, 0, 0.9)), scl=(1, 1, 1)); key(CB, 31, loc=rest(CB) + Vector((0, 0, 0.9)), scl=(0, 0, 0))
key(CB, 139, scl=(0, 0, 0))
for t in (0, 33, 38, 41):
    key(CC, t, loc=rest(CC) + Vector((0, 0, -px(interp(bolt, t)))), rot=(0, 0, 0), scl=(1, 1, 1))
p0 = rest(CC) + Vector((0, 0, -px(interp(bolt, 41))))
for t in (46, 60, 80, 100, 120):    # 4.5 m/s to the right, a little up and forward, tumbling end over end
    dt = (t - 41) / 1000.0
    key(CC, t, loc=p0 + Vector((-4.5 * dt, 1.6 * dt - 4.9 * dt * dt, 0.9 * dt)), rot=(0, math.radians(2400 * dt), math.radians(-300 * dt)), scl=(1, 1, 1))
key(CC, 121, scl=(0, 0, 0)); key(CC, 139, scl=(0, 0, 0))
# top round: waits under the feed lips until the bolt face comes back past its rim (~48 ms), then is pushed up into the chamber
TR = moving['TopRound']; r0 = rest(TR)
key(TR, 0, loc=r0, rot=(0, 0, 0)); key(TR, 48, loc=r0, rot=(0, 0, 0))
for t, y, pitch in ((52, 207, 6), (57, 203, 3), (62, BORE, 0)):
    head = BF + interp(bolt, t)
    key(TR, t, loc=Vector((0, Y(y), Z(head))), rot=(math.radians(-pitch), 0, 0))
key(TR, 140, loc=Vector((0, Y(BORE), Z(BF))), rot=(0, 0, 0))
MS = moving['MagStack']; m0 = rest(MS)
key(MS, 0, loc=m0); key(MS, 54, loc=m0); key(MS, 57, loc=m0 + Vector((0, px(STEP), 0))); key(MS, 140, loc=m0 + Vector((0, px(STEP), 0)))
for t, s in ((0, 0), (29, 0), (29.4, 1), (31, 0.7), (33, 0.0), (140, 0)):
    key(flash, t, scl=(s, s, s * (1.2 if t < 31 else 1)))
for o in list(moving.values()):
    if o.animation_data and o.animation_data.action:
        for fc in o.animation_data.action.fcurves:
            for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
for o in moving.values():
    if 'rest' in o: del o['rest']
sc = bpy.context.scene; sc.render.fps = 1000; sc.frame_start = 0; sc.frame_end = 140
