# Render a contact sheet of the arm cannon's deploy (frames 0..60) from two views.
#   blender -b <armcannon.blend> -P blender/armcannon/render_sheet.py -- <out_dir>
import bpy, sys, os, math
from mathutils import Vector
OUT = sys.argv[sys.argv.index('--') + 1]
sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'; sc.render.resolution_x = 640; sc.render.resolution_y = 480
sc.eevee.taa_render_samples = 32
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.18, 0.19, 0.21, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.6
for nm, rot, e in (('key', (50, 10, 30), 4.0), ('rim', (-40, 0, 200), 2.0)):
    L = bpy.data.lights.new(nm, 'SUN'); L.energy = e; o = bpy.data.objects.new(nm, L); sc.collection.objects.link(o)
    o.rotation_euler = [a * math.pi / 180 for a in rot]
cam = bpy.data.cameras.new('cam'); cam.lens = 40; cam.clip_start = 1; cam.clip_end = 5000
co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co
target = Vector((15, 200, 0))
views = {'q34': Vector((420, -60, 330)), 'top': Vector((40, 0, 560))}
frames = [0, 6, 14, 22, 30, 38, 44, 48, 54, 60]
for vn, pos in views.items():
    co.location = target + pos; co.rotation_euler = (target - co.location).to_track_quat('-Z', 'Z').to_euler()
    for f in frames:
        sc.frame_set(f); sc.render.filepath = os.path.join(OUT, f'{vn}_{f:02d}.png'); bpy.ops.render.render(write_still=True)
