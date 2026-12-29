import bpy, sys, math
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]; p, out = a[0], a[1]
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
bpy.ops.wm.stl_import(filepath=p); o = bpy.context.selected_objects[0]
bpy.ops.object.shade_smooth()
sc = bpy.context.scene; sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'STUDIO'
sc.display.shading.color_type = 'RANDOM' if 'rand' in out else 'SINGLE'
sc.render.resolution_x = sc.render.resolution_y = 700
c = o.matrix_world @ (sum((Vector(b) for b in o.bound_box), Vector()) / 8)
cam = bpy.data.objects.new('C', bpy.data.cameras.new('C')); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = 1.4
for nm, d in [('side', (1, 0, 0)), ('top', (0, 0, 1)), ('q', (1, -1, 0.7)), ('back', (-1, 0.3, 0.3))]:
    d = Vector(d).normalized(); cam.location = c + d * 3
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Z' if nm != 'top' else 'Y').to_euler()
    sc.render.filepath = out + '_' + nm + '.png'; bpy.ops.render.render(write_still=True)
