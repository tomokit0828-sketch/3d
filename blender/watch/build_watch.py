# Wristwatch (the user's own model, assets_src/watch/watch.glb, built in mm with a 0.001 root scale) -> assets/watch.glb.
# Kept as modelled; this pass only (1) applies the mm->m scale so the viewer gets metres, (2) records the frame the viewer
# fits to the wrist (dial centre at the origin, dial normal +Y, crown / 3 o'clock +X, 12 o'clock -Z, case back height),
# (3) shrinks the 4096 px dial to 1024 px (32 mm dial -> 32 px/mm: still sharp up close, a quarter of the bytes) and
# (4) keeps the hands' 12 h action. Run: blender -b --factory-startup -P blender/watch/build_watch.py
import bpy, mathutils, os, json
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC, OUT = os.path.join(ROOT, 'assets_src/watch/watch.glb'), os.path.join(ROOT, 'assets/watch.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
root = bpy.data.objects['Watch']
# apply the root scale to everything below it (meshes become metres, animated hands keep their pivots)
bpy.ops.object.select_all(action='DESELECT')
for o in [root] + list(root.children_recursive): o.select_set(True)
bpy.context.view_layer.objects.active = root
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True, properties=False)
case = bpy.data.objects['Case']
# Blender is Z-up: glTF (x, y, z) = Blender (x, z, -y). Everything below is reported in glTF axes.
G = lambda w: (w.x, w.z, -w.y)
cb = min(G(case.matrix_world @ v.co)[1] for v in case.data.vertices if abs(v.co.x) < 0.010 and abs(v.co.y) < 0.010)
# bracelet loop: inner extent of the links in y (palm side) and z (the sides of the wrist)
ys, zs = [], []
for o in bpy.data.objects:
    if o.type == 'MESH' and (o.name.startswith('Link_') or o.name.startswith('Clasp_')):
        for v in o.data.vertices: g = G(o.matrix_world @ v.co); ys.append(g[1]); zs.append(g[2])
info = {'caseBackY': round(cb, 5), 'loopMinY': round(min(ys), 5), 'loopZ': [round(min(zs), 5), round(max(zs), 5)],
        'dialNormal': [0, 1, 0], 'three': [1, 0, 0], 'twelve': [0, 0, -1]}
root['watchFrame'] = json.dumps(info)
for im in bpy.data.images:
    if im.size[0] > 1024: im.scale(1024, 1024); im.pack()
nv = sum(len(o.data.vertices) for o in bpy.data.objects if o.type == 'MESH')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_extras=True, export_animations=True, export_image_format='WEBP', export_apply=True)
print('WATCH', json.dumps(info), 'verts', nv, 'bytes', os.path.getsize(OUT))
