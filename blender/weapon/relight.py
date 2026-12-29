# Quick look-dev of the exported gun: import the GLB (baked maps, normal map included) and render the side view with the
# presentation lights, without rebuilding and rebaking.  blender -b --factory-startup -P relight.py -- gun.glb out.png [3q]
import bpy, sys, math
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
bpy.ops.import_scene.gltf(filepath=a[0])
for o in bpy.data.objects:
    if o.type == 'MESH' and o.name not in ('Shell',) and o.parent and 'Flash' in o.name: o.hide_render = True
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 64; sc.cycles.use_denoising = False
sc.render.resolution_x, sc.render.resolution_y = 1200, 900; sc.render.film_transparent = True
sc.view_settings.view_transform = 'Filmic'; sc.view_settings.look = 'Medium High Contrast'; sc.view_settings.exposure = 0.0
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.8, 0.85, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.02
# glTF import is Y up -> Blender Z up, gun forward (+Z viewer) -> -Y Blender, gun left (+X) -> +X
for nm, loc, en, sz in (('key', (0.22, -0.05, 0.42), 14, 0.3), ('rim', (-0.9, 0.5, 0.7), 45, 0.5),
                         ('fill', (0.9, -0.7, -0.3), 1.5, 1.2), ('kick', (0.8, 0.9, 0.35), 12, 0.3)):
    L = bpy.data.lights.new(nm, 'AREA'); L.energy = en; L.size = sz; ob = bpy.data.objects.new(nm, L); sc.collection.objects.link(ob)
    ob.location = loc; ob.rotation_euler = (-Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
ctr = Vector((0, -0.07, 0.02))
loc = (1.05, -1.1, 0.45) if len(a) > 2 else (1.6, -0.07, 0.02)
cam.location = loc; cam.data.lens = 85; cam.rotation_euler = (ctr - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
sc.render.filepath = a[1]; bpy.ops.render.render(write_still=True)
