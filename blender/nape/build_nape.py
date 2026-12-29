# Nape socket: the user's emblem (emblem.json, traced by trace_emblem.py) as a raised titanium inlay on the back of the
# CloneX neck, with the central ring opening as the connector port (a dark recessed well behind it).
#   blender -b --factory-startup -P build_nape.py -- ../check/body.json emblem.json out.glb [preview.png]
# The emblem is built flat (X right, Y up, thickness along -Z = out of the neck), then every vertex is carried onto the
# rest-pose skin by casting along +Z at its (x, y): the plate follows the neck's curve and its back face sits SINK below
# the skin, so it reads as set into the neck. It is rigid on neckUpper (extras bone/rest, as the earrings) and checked
# against the skin in all dumped poses. Baked at the head's 3.5 px/mm (CLAUDE.md resolution standard).
import bpy, bmesh, sys, os, json, math
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
from texel import bake_to_density
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
argv = sys.argv[sys.argv.index('--') + 1:]
BODY, EMB, OUT = argv[:3]; PREVIEW = argv[3] if len(argv) > 3 else None
WIDTH, CY = 0.048, 1.392          # emblem width (m) and centre height on the neck
RAISE, SINK = 0.0007, 0.0004      # plate stands RAISE out of the skin, back face SINK under it
BONE = 'neckUpper'
D = json.load(open(BODY)); BI = {n: i for i, n in enumerate(D['bones'])}
E = json.load(open(EMB))
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
sc = bpy.context.scene

def M4(a): return Matrix(((a[0], a[4], a[8], a[12]), (a[1], a[5], a[9], a[13]), (a[2], a[6], a[10], a[14]), (a[3], a[7], a[11], a[15])))
SKIN = [k for k, m in enumerate(D['meshes']) if m['name'] in ('CloneX_Male_SuitGeo', 'CloneX_HeadGeo001')]
def skin(pose):
    V, F, off = [], [], 0
    for k in SKIN:
        a = D['poses'][pose]['pos'][k]; n = len(a) // 3
        V += [Vector(a[i:i + 3]) for i in range(0, len(a), 3)]
        idx = D['meshes'][k]['index']; F += [(idx[t] + off, idx[t + 1] + off, idx[t + 2] + off) for t in range(0, len(idx), 3)]
        off += n
    return V, F
RV, RF = skin('rest'); REST = BVHTree.FromPolygons(RV, RF)
def skin_z(x, y):   # the back surface of the neck at (x, y): first hit casting forward from behind
    hit = REST.ray_cast(Vector((x, y, -0.3)), Vector((0, 0, 1)))
    return hit[0].z if hit[0] else None

def mat(name, base, metal, rough):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*base, 1); b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough; return m
TI = mat('NapeTitanium', (0.62, 0.63, 0.65), 1.0, 0.30)     # CloneX chain metal, a shade darker than the earrings
PORT = mat('NapePort', (0.025, 0.026, 0.03), 0.0, 0.55)

# ---------- the emblem as a filled 2D curve (nested loops become holes), extruded, then meshed
cu = bpy.data.curves.new('emblem', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
cu.extrude = 0.5; cu.bevel_depth = 0.12; cu.bevel_resolution = 2; cu.resolution_u = 1   # mm, built at 1 unit = 1 mm
s = WIDTH * 1000
for L in E['loops']:
    if max(math.hypot(x, y) for x, y in L['pts']) < 0.125: continue   # central ring cut-outs: the receptacle replaces them
    sp = cu.splines.new('POLY'); sp.points.add(len(L['pts']) - 1); sp.use_cyclic_u = True
    for p, (x, y) in zip(sp.points, L['pts']): p.co = (x * s, y * s, 0, 1)
ob = bpy.data.objects.new('emblem', cu); sc.collection.objects.link(ob)
bpy.context.view_layer.objects.active = ob; ob.select_set(True)
bpy.ops.object.convert(target='MESH'); plate = bpy.context.active_object; plate.name = 'NapeSocket'
bm = bmesh.new(); bm.from_mesh(plate.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.01)
bm.to_mesh(plate.data); bm.free()
plate.data.materials.clear(); plate.data.materials.append(TI)
for p in plate.data.polygons: p.use_smooth = abs(p.normal.z) < 0.9

# ---------- onto the neck: x, y in metres; local z (mm, plate spans -0.62..+0.62) becomes depth along -Z from the skin
zmin = min(v.co.z for v in plate.data.vertices); zmax = max(v.co.z for v in plate.data.vertices)
T = RAISE + SINK
def wrap(o):
    miss = 0
    for v in o.data.vertices:
        x, y = v.co.x / 1000, CY + v.co.y / 1000
        z0 = skin_z(x, y)
        if z0 is None: miss += 1; z0 = skin_z(0, CY)
        f = (v.co.z - zmin) / (zmax - zmin)          # 0 = back face, 1 = front (outer) face
        v.co = Vector((x, y, z0 + SINK - f * T))
    return miss
print('NAPE wrap misses', wrap(plate), flush=True)
plate.data.update()
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'connector.py')).read())

# ---------- check in every dumped pose: the plate rides rigidly on the bone; the back face must stay under the skin and
# the front face must not sink (the inlay reads as set in, not floating and not swallowed)
front = [v.co.copy() for v in plate.data.vertices][::5]
TRS = {pose: BVHTree.FromPolygons(*skin(pose)) for pose in D['poses']}
def check(bone):
    Mi = M4(D['poses']['rest']['bones'][BI[bone]]).inverted(); rep = {}
    for pose, tr in TRS.items():
        Mp = M4(D['poses'][pose]['bones'][BI[bone]]) @ Mi
        d = []
        for p in front:
            q = Mp @ p; loc, n, i, _ = tr.find_nearest(q); d.append((q - loc).length * (1 if (q - loc).dot(n) >= 0 else -1))
        rep[pose] = [round(min(d) * 1000, 2), round(max(d) * 1000, 2)]
    worst = max(max(abs(a), abs(b)) for a, b in rep.values()); return worst, rep
from mathutils.kdtree import KDTree
kd = KDTree(len(RV))
for i, v in enumerate(RV): kd.insert(v, i)
kd.balance()
NB = [[(i, 1 / (d + 1e-4)) for _, i, d in kd.find_n(p, 3)] for p in front]
def follow():
    rep = {}
    for pose, tr in TRS.items():
        V = skin(pose)[0]; d = []
        for p, nb in zip(front, NB):
            t = sum(k for _, k in nb); q = p + sum(((V[i] - RV[i]) * (k / t) for i, k in nb), Vector())
            loc, n, _, _ = tr.find_nearest(q); d.append((q - loc).length * (1 if (q - loc).dot(n) >= 0 else -1))
        rep[pose] = [round(min(d) * 1000, 2), round(max(d) * 1000, 2)]
    return max(max(abs(a), abs(b)) for a, b in rep.values()), rep
w, r = follow(); print('NAPE skin-follow worst mm', round(w, 2), json.dumps(r), flush=True)
cands = [n for n in ('neckLower', 'neckUpper') if n in BI]
res = {n: check(n) for n in cands}
for n, (w, r) in res.items(): print('NAPE rigid on', n, 'worst mm', round(w, 2), flush=True)
BONE = 'neckUpper'
if os.environ.get('CHECK_ONLY'): sys.exit(0)

for o in [plate] + CONN: bake_to_density(o, px_per_mm=3.5, mm_per_unit=1000.0, name=o.name, ao_mm=3.0)
plate['bone'] = BONE; plate['rest'] = list(D['poses']['rest']['bones'][BI[BONE]]); plate['follow'] = 'skin'   # the viewer skins it to the neck
for o in CONN: o['bone'] = BONE; o['rest'] = plate['rest']; o['follow'] = 'anchor'; o['frame'] = FRAME; o['anchors'] = ANCH
print('NAPE', len(plate.data.vertices), 'verts', len(plate.data.polygons), 'faces', flush=True)
bpy.ops.object.select_all(action='DESELECT')
for o in [plate] + CONN: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=False, export_extras=True, export_apply=True)
print('WROTE', OUT, flush=True)

if PREVIEW:   # close-up from behind, with a grey stand-in of the neck skin around it
    me = bpy.data.meshes.new('neck'); me.from_pydata([v for v in RV], [], RF)
    nk = bpy.data.objects.new('neck', me); sc.collection.objects.link(nk); nk.data.materials.append(mat('skin', (0.55, 0.45, 0.4), 0, 0.6))
    for p in nk.data.polygons: p.use_smooth = True
    cd = bpy.data.cameras.new('cam'); cd.lens = 85; cam = bpy.data.objects.new('cam', cd); sc.collection.objects.link(cam); sc.camera = cam
    cam.location = Vector((0.05, CY + 0.05, -0.30)); f = (Vector((0, CY, 0.01)) - cam.location).normalized()
    rx = f.cross(Vector((0, 1, 0))).normalized(); up = rx.cross(f)
    cam.matrix_world = Matrix((( rx.x, up.x, -f.x, cam.location.x), (rx.y, up.y, -f.y, cam.location.y), (rx.z, up.z, -f.z, cam.location.z), (0, 0, 0, 1)))
    for nm, loc, e in (('key', (0.25, 1.7, -0.5), 6), ('rim', (-0.4, 1.5, 0.1), 5), ('fill', (0.0, 1.2, -0.6), 1.2)):
        ld = bpy.data.lights.new(nm, 'AREA'); ld.energy = e; ld.size = 0.4; lo = bpy.data.objects.new(nm, ld); sc.collection.objects.link(lo)
        lo.location = loc; lo.rotation_euler = (Vector((0, CY, 0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    sc.world = bpy.data.worlds.new('w'); sc.world.color = (0.02, 0.02, 0.025)
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 64; sc.render.resolution_x = 900; sc.render.resolution_y = 700
    sc.view_settings.view_transform = 'Filmic'
    try: sc.view_settings.look = 'Medium High Contrast'
    except TypeError: pass
    sc.render.filepath = PREVIEW; bpy.ops.render.render(write_still=True); print('WROTE', PREVIEW)
