# Blender trace scene: the 4-view reference sheet as orthographic underlays, aligned exactly to the model
# (same sheet <-> world mapping as the viewer's match view). Run: blender -b -P setup_trace.py
import bpy, math, os, sys
D = os.path.dirname(os.path.abspath(__file__))
U = 0.0010781163975440969          # world metres per sheet pixel
# panel centres (three.js Y-up coords) for front, right(-x camera), left(+x camera), back
P3 = [(-0.025113, 1.408927, 0.003739), (0, 1.408927, -0.025627), (0, 1.408927, -0.025850), (-0.024258, 1.408927, 0.003739)]
DIR3 = [(0, 0, 1), (-1, 0, 0), (1, 0, 0), (0, 0, -1)]   # camera direction from the subject (three coords)
b = lambda v: (v[0], -v[2], v[1])                     # three (x,y,z) -> blender (x,-z,y)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
glb = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else os.path.join(D, '..', 'character.glb')
bpy.ops.import_scene.gltf(filepath=glb)
sc.render.engine = 'BLENDER_WORKBENCH'
sc.display.shading.light = 'FLAT'; sc.display.shading.color_type = 'TEXTURE'
sc.render.resolution_x, sc.render.resolution_y = 336, 756
sc.render.film_transparent = False
sc.view_settings.view_transform = 'Standard'
sc.world = bpy.data.worlds.new('W'); sc.world.color = (0, 0, 0)
NAMES = ['front', 'right', 'left', 'back']
for v in range(4):
    c, d = b(P3[v]), b(DIR3[v])
    # underlay plane 1 m behind the subject, facing the camera
    img = bpy.data.images.load(os.path.join(D, f'ref_v{v}.png'))
    bpy.ops.mesh.primitive_plane_add(size=1)
    pl = bpy.context.object; pl.name = f'REF_{NAMES[v]}'
    pl.scale = (336 * U, 756 * U, 1)
    pl.location = (c[0] - d[0] * 1.0, c[1] - d[1] * 1.0, c[2] - d[2] * 1.0)
    pl.rotation_mode = 'XYZ'
    # plane normal is +Z: rotate so it faces direction d
    if v == 0: pl.rotation_euler = (math.radians(90), 0, math.radians(180))
    elif v == 3: pl.rotation_euler = (math.radians(90), 0, 0)
    elif v == 1: pl.rotation_euler = (math.radians(90), 0, math.radians(-90))
    else: pl.rotation_euler = (math.radians(90), 0, math.radians(90))
    m = bpy.data.materials.new(f'REF_{NAMES[v]}'); m.use_nodes = True
    nt = m.node_tree; tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = img
    nt.links.new(tex.outputs['Color'], nt.nodes['Principled BSDF'].inputs['Base Color'])
    pl.data.materials.append(m)
    pl.hide_render = True
    # orthographic camera
    cam = bpy.data.cameras.new(f'CAM_{NAMES[v]}'); cam.type = 'ORTHO'; cam.ortho_scale = 756 * U; cam.clip_end = 20
    co = bpy.data.objects.new(f'CAM_{NAMES[v]}', cam); sc.collection.objects.link(co)
    co.location = (c[0] + d[0] * 5, c[1] + d[1] * 5, c[2] + d[2] * 5)
    tr = co.constraints.new('TRACK_TO')
    tgt = bpy.data.objects.new(f'TGT_{NAMES[v]}', None); sc.collection.objects.link(tgt); tgt.location = c
    tr.target = tgt; tr.track_axis = 'TRACK_NEGATIVE_Z'; tr.up_axis = 'UP_Y'
bpy.context.view_layer.update()
out = os.path.join(D, 'renders'); os.makedirs(out, exist_ok=True)
for v in range(4):
    sc.camera = bpy.data.objects[f'CAM_{NAMES[v]}']
    sc.render.filepath = os.path.join(out, f'model_{NAMES[v]}.png')
    bpy.ops.render.render(write_still=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(D, 'trace.blend'))
print('TRACE_OK')
