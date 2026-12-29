# Texel-density audit of every generated asset against the CloneX standard (CLAUDE.md "Resolution standard").
#   blender -b --factory-startup -P blender/check/texel_audit.py -- OUT.json assets/a.glb [assets/b.glb ...]
# For each mesh: px/mm = sqrt(texture pixels x UV area / surface area in mm^2), from the largest image its material
# uses (base colour, else any). A mesh with no image at all is reported as 'untextured' (its shading is perfectly sharp
# and reads as "floating" next to the 2.0-3.5 px/mm skin). The viewer is in metres, so 1 unit = 1000 mm.
import bpy, bmesh, sys, json, math, os

argv = sys.argv[sys.argv.index('--') + 1:]
OUT, FILES = argv[0], argv[1:]

def areas(o):
    bm = bmesh.new(); bm.from_mesh(o.data); bm.transform(o.matrix_world); bm.faces.ensure_lookup_table()
    lay = bm.loops.layers.uv.active; A = U = 0.0
    for f in bm.faces:
        A += f.calc_area()
        if lay:
            p = [l[lay].uv for l in f.loops]
            for i in range(1, len(p) - 1):
                U += abs((p[i].x - p[0].x) * (p[i + 1].y - p[0].y) - (p[i + 1].x - p[0].x) * (p[i].y - p[0].y)) / 2
    bm.free(); return A, U

def image_px(o):
    best = 0
    for s in o.material_slots:
        m = s.material
        if not (m and m.use_nodes): continue
        for n in m.node_tree.nodes:
            if n.type == 'TEX_IMAGE' and n.image and n.image.size[0]:
                best = max(best, n.image.size[0] * n.image.size[1])
    return best

rows = []
for f in FILES:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=f)
    for o in bpy.context.scene.objects:
        if o.type != 'MESH' or not o.data.polygons: continue
        A, U = areas(o); px = image_px(o); mm2 = A * 1e6
        d = math.sqrt(px * U / mm2) if px and U > 0 and mm2 > 0 else 0.0
        rows.append({'file': os.path.basename(f), 'mesh': o.name, 'area_cm2': round(A * 1e4, 1), 'px_per_mm': round(d, 2),
                     'textured': bool(px), 'uv_used': round(U, 3)})
json.dump(rows, open(OUT, 'w'), indent=1)
by = {}
for r in rows:
    b = by.setdefault(r['file'], {'meshes': 0, 'untextured_cm2': 0.0, 'cm2': 0.0, 'w': 0.0})
    b['meshes'] += 1; b['cm2'] += r['area_cm2']
    if not r['textured']: b['untextured_cm2'] += r['area_cm2']
    else: b['w'] += r['area_cm2'] * r['px_per_mm']
for k, b in by.items():
    tex = b['cm2'] - b['untextured_cm2']
    print('TEXEL %-22s meshes %4d  area %8.0f cm2  untextured %5.1f%%  mean %.2f px/mm' % (k, b['meshes'], b['cm2'],
          100 * b['untextured_cm2'] / max(1e-9, b['cm2']), b['w'] / tex if tex > 0 else 0), flush=True)
