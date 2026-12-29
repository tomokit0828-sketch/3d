# Nape connector: a generic circular bayonet connector (receptacle + plug + cable), exec'd by build_nape.py.
# Parts follow the patent drawings noted in RESEARCH_mech_cg.md ("Circular bayonet connector"): a receptacle shell
# with a keyway and three bayonet pins, an insert carrying pin contacts; a plug with socket holes and a key, a fluted
# coupling ring, a backshell and a ribbed strain-relief boot, then the cable.
# Built in millimetres in the connector frame (origin on the skin at the port centre, +Z out of the neck, +Y up), then
# carried to the viewer's world (metres) by FRAME. The plug is placed mated; the viewer animates it along +Z.
# Defines CONN (objects to export), FRAME (16 floats, column-major, connector frame -> world, metres) and ANCH (4 world
# points round the port where the viewer reads the skinned plate to move the connector with the neck).
hit = REST.ray_cast(Vector((0, CY, -0.3)), Vector((0, 0, 1)))
P0, NRM = hit[0], -hit[1] if hit[1].z > 0 else hit[1]          # NRM: outward (towards -Z, the back)
NRM = NRM.normalized()
zl = NRM; yl = (Vector((0, 1, 0)) - zl * zl.y).normalized(); xl = yl.cross(zl)
CF = Matrix(((xl.x, yl.x, zl.x, P0.x), (xl.y, yl.y, zl.y, P0.y), (xl.z, yl.z, zl.z, P0.z), (0, 0, 0, 1)))
FRAME = [CF[r][c] for c in range(4) for r in range(4)]
ANCH = [list(CF @ Vector((dx * 0.0085, dy * 0.0085, 0))) for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))]
TOW = CF @ Matrix.Scale(0.001, 4)

GOLD = mat('NapeContact', (1.0, 0.78, 0.36), 1.0, 0.28)
DIEL = mat('NapeInsert', (0.045, 0.047, 0.052), 0.0, 0.45)
ANOD = mat('NapeCoupling', (0.20, 0.21, 0.23), 1.0, 0.34)
RUB = mat('NapeRubber', (0.018, 0.018, 0.02), 0.0, 0.62)
LED = mat('NapeStatus', (0.55, 0.85, 1.0), 0.0, 0.3)
b_ = LED.node_tree.nodes['Principled BSDF']; b_.inputs['Emission Color'].default_value = (0.55, 0.85, 1.0, 1); b_.inputs['Emission Strength'].default_value = 3.0

def lathe(name, prof, m, seg=64, flute=None):
    """prof: (r, z, outer?) points of a closed section; flute(theta) scales r of the outer points"""
    bm = bmesh.new(); rings = []
    for k in range(seg):
        t = 2 * math.pi * k / seg; c, s = math.cos(t), math.sin(t)
        rings.append([bm.verts.new(((r * (flute(t) if (flute and o) else 1)) * c, (r * (flute(t) if (flute and o) else 1)) * s, z)) for r, z, o in prof])
    n = len(prof)
    for k in range(seg):
        A, B = rings[k], rings[(k + 1) % seg]
        for i in range(n):
            j = (i + 1) % n
            if A[i] is A[j]: continue
            try: bm.faces.new((A[i], A[j], B[j], B[i]))
            except ValueError: pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = bpy.data.objects.new(name, bpy.data.meshes.new(name)); sc.collection.objects.link(o); bm.to_mesh(o.data); bm.free()
    o.data.materials.append(m)
    for p in o.data.polygons: p.use_smooth = True
    return o

def cyl(name, r, z0, z1, m, at=(0, 0), seg=20, axis='Z', cap_r=None):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=cap_r if cap_r is not None else r, depth=z1 - z0)
    o = bpy.data.objects.new(name, bpy.data.meshes.new(name)); sc.collection.objects.link(o); bm.to_mesh(o.data); bm.free()
    for v in o.data.vertices: v.co.z += (z0 + z1) / 2
    o.data.materials.append(m)
    for p in o.data.polygons: p.use_smooth = abs(p.normal.z) < 0.9
    o.location = (at[0], at[1], 0); return o

def box(name, x0, x1, y0, y1, z0, z1, m):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    o = bpy.data.objects.new(name, bpy.data.meshes.new(name)); sc.collection.objects.link(o); bm.to_mesh(o.data); bm.free()
    for v in o.data.vertices: v.co = Vector(((x0 + x1) / 2 + v.co.x * (x1 - x0), (y0 + y1) / 2 + v.co.y * (y1 - y0), (z0 + z1) / 2 + v.co.z * (z1 - z0)))
    o.data.materials.append(m); return o

def cut(o, tool):
    md = o.modifiers.new('cut', 'BOOLEAN'); md.operation = 'DIFFERENCE'; md.object = tool; md.solver = 'EXACT'
    bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='cut'); bpy.data.objects.remove(tool)

def join(name, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join(); o = bpy.context.active_object; o.name = name; o.data.name = name; return o

KEY_A = math.pi / 2                       # key at the top (+Y)
CONTACTS = [(0.0, 0.0)] + [(2.6 * math.cos(math.radians(30 + 60 * k)), 2.6 * math.sin(math.radians(30 + 60 * k))) for k in range(6)]

# ---------- receptacle (on the neck)
shell = lathe('shell', [(4.6, -3.0, 0), (4.6, 4.2, 0), (4.85, 4.5, 0), (5.4, 4.5, 1), (5.6, 4.3, 1), (5.6, -3.0, 1)], TI)
cut(shell, box('kw', -0.5, 0.5, 4.3, 5.25, 0.6, 4.7, TI))                                     # keyway
flange = lathe('flange', [(5.5, -0.6, 0), (7.0, -0.6, 1), (7.25, 0.35, 1), (6.7, 0.95, 1), (5.5, 0.95, 0)], TI)
insert = lathe('insert', [(0.0, -3.0, 0), (4.6, -3.0, 0), (4.6, 1.45, 0), (4.4, 1.6, 0), (0.0, 1.6, 0)], DIEL)
pins = [cyl(f'pc{i}', 0.32, 1.5, 3.1, GOLD, at=c, seg=12) for i, c in enumerate(CONTACTS)]
tips = [cyl(f'pt{i}', 0.32, 3.1, 3.35, GOLD, at=c, seg=12, cap_r=0.12) for i, c in enumerate(CONTACTS)]
lugs = []
for k, a in enumerate((KEY_A - math.radians(60), KEY_A + math.radians(60), KEY_A + math.pi)):   # three bayonet pins, 120 deg apart, none on the key
    l = cyl(f'lug{k}', 0.45, 5.45, 6.3, TI, seg=12); l.data.transform(Matrix.Rotation(math.pi / 2, 4, 'Y')); l.location = (0, 0, 0)
    l.data.transform(Matrix.Translation((0, 0, 3.3))); l.rotation_euler = (0, 0, a); lugs.append(l)
receptacle = join('NapeReceptacle', [shell, flange, insert] + pins + tips + lugs)

# ---------- plug (mated position)
barrel = lathe('barrel', [(0.0, 1.7, 0), (4.3, 1.7, 0), (4.45, 1.85, 1), (4.45, 8.2, 1), (0.0, 8.2, 0)], TI)
for i, c in enumerate(CONTACTS): cut(barrel, cyl(f'h{i}', 0.45, 1.2, 3.9, TI, at=c, seg=14))        # socket holes for the pins
key = box('key', -0.4, 0.4, 4.3, 4.95, 1.95, 8.2, TI)
face = lathe('pface', [(0.6, 1.66, 0), (4.25, 1.66, 0), (4.25, 1.75, 0), (0.6, 1.75, 0)], DIEL, seg=48)   # dark insert face ring
for i, c in enumerate(CONTACTS[1:]): cut(face, cyl(f'fh{i}', 0.45, 1.5, 2.0, DIEL, at=c, seg=14))
sockets = [lathe(f'sk{i}', [(0.45, 1.68, 0), (0.62, 1.68, 0), (0.62, 1.74, 0), (0.45, 1.74, 0)], GOLD, seg=16) for i in range(len(CONTACTS))]
for o, c in zip(sockets, CONTACTS): o.location = (c[0], c[1], 0)
backshell = lathe('backshell', [(4.2, 8.2, 0), (5.9, 8.2, 1), (5.9, 9.6, 1), (3.5, 15.5, 1), (2.2, 15.5, 0), (2.2, 8.2, 0)], TI)
status = lathe('status', [(5.92, 8.6, 1), (5.95, 8.6, 1), (5.95, 9.1, 1), (5.92, 9.1, 1)], LED, seg=48)
boot_prof = [(2.2, 15.0, 0)]
for i in range(8):
    z = 15.0 + i * 1.6; r = 3.3 - i * 0.1
    boot_prof += [(r, z + 0.2, 1), (r, z + 0.9, 1), (r - 0.35, z + 1.1, 1), (r - 0.35, z + 1.6, 1)]
boot_prof += [(2.45, 28.0, 1), (2.2, 28.0, 0)]
boot = lathe('boot', boot_prof, RUB, seg=32)
plug = join('NapePlug', [barrel, key, face] + sockets + [backshell, status, boot])

# coupling ring: over the receptacle shell and its bayonet pins, fluted outside; turns 60 deg to lock
coupling = lathe('NapeCoupling', [(6.45, 1.25, 0), (7.1, 1.25, 1), (7.32, 1.45, 1), (7.32, 7.6, 1), (7.0, 8.0, 1), (4.5, 8.0, 0), (4.5, 7.3, 0), (6.45, 7.3, 0)],
                 ANOD, seg=96, flute=lambda t: 1 - 0.035 * max(0.0, math.cos(18 * t)) ** 6)

# cable: straight along +Z from the boot, rings every 7 mm (the viewer bends it along a rope)
L, NS, RS, RC = 420.0, 60, 12, 2.2
bm = bmesh.new(); rings = []
for i in range(NS + 1):
    z = 27.0 + L * i / NS
    rings.append([bm.verts.new((RC * math.cos(2 * math.pi * k / RS), RC * math.sin(2 * math.pi * k / RS), z)) for k in range(RS)])
for i in range(NS):
    for k in range(RS):
        bm.faces.new((rings[i][k], rings[i][(k + 1) % RS], rings[i + 1][(k + 1) % RS], rings[i + 1][k]))
end = bm.verts.new((0, 0, 27.0 + L))
for k in range(RS): bm.faces.new((rings[-1][k], rings[-1][(k + 1) % RS], end))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
cable = bpy.data.objects.new('NapeCable', bpy.data.meshes.new('NapeCable')); sc.collection.objects.link(cable); bm.to_mesh(cable.data); bm.free()
cable.data.materials.append(RUB)
for p in cable.data.polygons: p.use_smooth = True

# ---------- function checks (connector frame, mm): mated plug and the insertion path must not cut the receptacle;
# the key must clear the keyway walls; turning the coupling ring must clear the bayonet pins
def tree(o):
    me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    return BVHTree.FromPolygons([o.matrix_world @ v.co for v in me.vertices], [p.vertices[:] for p in me.polygons])
for o in (receptacle, plug, coupling): bpy.context.view_layer.update()
TR = tree(receptacle)
path = {}
for dz in (0.0, 0.5, 1.0, 2.0, 4.0, 8.0):
    plug.location.z = dz; coupling.location.z = dz; bpy.context.view_layer.update()
    path[dz] = (len(TR.overlap(tree(plug))), len(TR.overlap(tree(coupling))))
plug.location.z = 0; coupling.location.z = 0
turn = {}
for a in (0, 20, 40, 60):
    coupling.rotation_euler.z = math.radians(a); bpy.context.view_layer.update(); turn[a] = len(TR.overlap(tree(coupling)))
coupling.rotation_euler.z = 0
print('NAPE connector overlaps: insertion (plug, ring) by offset mm', json.dumps(path), 'ring turn deg', json.dumps(turn), flush=True)

for o in (receptacle, plug, coupling, cable):
    bpy.context.view_layer.update()
    o.data.transform(TOW @ o.matrix_world); o.matrix_world = Matrix.Identity(4)
CONN = [receptacle, plug, coupling, cable]
