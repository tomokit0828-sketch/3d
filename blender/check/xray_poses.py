# Verification render (Cycles): every test pose, skin as a faint glass shell, the Blender skeleton posed inside it,
# and every skeleton vertex that is outside the skin painted red. One contact sheet + a JSON report.
#   blender -b --factory-startup -P xray_poses.py -- body.json ar7_skeleton.glb out_dir
import bpy, json, sys, math, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
from inside import Winding
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
a = sys.argv[sys.argv.index('--') + 1:]; SRC, GLB, OUT = a[0], a[1], a[2]
D = json.load(open(SRC)); BONES = D['bones']; BI = {n: i for i, n in enumerate(BONES)}
SKIN = [k for k, m in enumerate(D['meshes']) if m['name'] in ('CloneX_Male_SuitGeo', 'CloneX_HeadGeo001')]
C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # viewer Y-up -> Blender Z-up
Ci = C.inverted()
def M4(e): return Matrix(((e[0], e[4], e[8], e[12]), (e[1], e[5], e[9], e[13]), (e[2], e[6], e[10], e[14]), (e[3], e[7], e[11], e[15])))
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
bpy.ops.import_scene.gltf(filepath=GLB)
parts = [o for o in bpy.data.objects if o.type == 'MESH' and 'bone' in o]
for o in parts:   # bake the import transform so vertices are world Z-up rest
    o.data.transform(o.matrix_world); o.matrix_world = Matrix()
rest_co = {o.name: [v.co.copy() for v in o.data.vertices] for o in parts}
F = []; off = 0
for k in SKIN:
    idx = D['meshes'][k]['index']; F += [(idx[t] + off, idx[t + 1] + off, idx[t + 2] + off) for t in range(0, len(idx), 3)]; off += len(D['meshes'][k]['dom'])
glass = bpy.data.materials.new('glass'); glass.use_nodes = True; nt = glass.node_tree; P = nt.nodes['Principled BSDF']
P.inputs['Base Color'].default_value = (0.6, 0.75, 0.9, 1); P.inputs['Alpha'].default_value = 0.12; P.inputs['Roughness'].default_value = 0.3
glass.blend_method = 'BLEND'
red = bpy.data.materials.new('out'); red.use_nodes = True; red.node_tree.nodes['Principled BSDF'].inputs['Emission Color'].default_value = (1, 0, 0, 1); red.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = 8
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 24; sc.cycles.use_denoising = False
sc.render.resolution_x, sc.render.resolution_y = 420, 560; sc.render.film_transparent = False
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.32, 0.34, 0.38, 1)
for loc, e in (((1.5, -2, 2.5), 600), ((-2, 1, 1.5), 400)):
    L = bpy.data.lights.new('L', 'AREA'); L.energy = e; L.size = 2; lo = bpy.data.objects.new('L', L); lo.location = loc; sc.collection.objects.link(lo)
    lo.rotation_euler = (Vector((0, 0, 0.9)) - lo.location).to_track_quat('-Z', 'Y').to_euler()
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
skin_me = bpy.data.meshes.new('skin'); skin = bpy.data.objects.new('skin', skin_me); sc.collection.objects.link(skin)
report = {}; shots = []
for p, pd in D['poses'].items():
    V = []
    for k in SKIN:
        q = pd['pos'][k]; V += [C @ Vector((q[i], q[i + 1], q[i + 2])) for i in range(0, len(q), 3)]
    skin_me.clear_geometry(); skin_me.from_pydata(V, [], F); skin_me.update(); skin.data.materials.clear(); skin.data.materials.append(glass)
    tree = BVHTree.FromPolygons(V, F); wind = Winding(V, F); crease = 0
    out = 0; worst = 0.0; per = {}
    for o in parts:
        b = BI[o['bone']]; M = C @ M4(pd['bones'][b]) @ M4(D['poses']['rest']['bones'][b]).inverted() @ Ci
        bad = False
        for v, r in zip(o.data.vertices, rest_co[o.name]):
            v.co = M @ r; loc, n, fi, d = tree.find_nearest(v.co)
            if loc is not None and (v.co - loc).dot(n) > 0.0005 and d < 0.03 and (crease := crease + 0) == crease and wind(v.co) < 0.5: out += 1; worst = max(worst, d); bad = True; per[o.name] = per.get(o.name, 0) + 1
        o.data.update(); o.data.materials[0] if o.data.materials else None
        o['bad'] = bad
    for o in parts:
        if o.get('bad'):
            if len(o.data.materials) and o.data.materials[0].name != 'out': o['m0'] = o.data.materials[0].name
            o.data.materials.clear(); o.data.materials.append(red)
        elif 'm0' in o:
            o.data.materials.clear(); o.data.materials.append(bpy.data.materials[o['m0']])
    xs = [v.x for v in V]; zs = [v.z for v in V]; cx = (min(xs) + max(xs)) / 2; cz = (min(zs) + max(zs)) / 2; h = max(max(zs) - min(zs), max(xs) - min(xs))
    cam.location = (cx + h * 0.9, -h * 1.9, cz + h * 0.15); cam.rotation_euler = (Vector((cx, 0, cz)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = f'{OUT}/{p}.png'; bpy.ops.render.render(write_still=True); shots.append(sc.render.filepath)
    report[p] = {'outside_vertices': out, 'worst_mm': round(worst * 1000, 1), 'parts': dict(sorted(per.items(), key=lambda kv: -kv[1])[:8])}
    print('POSE', p, report[p], flush=True)
json.dump(report, open(f'{OUT}/report.json', 'w'), indent=1)
