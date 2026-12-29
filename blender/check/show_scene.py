# Render what is in the Blender scene right now, for the user to see:
#   blender -b --factory-startup -P blender/check/show_scene.py -- in.glb outdir
# viewport.png: Workbench (looks like the Blender viewport, solid shading + cavity)
# front.png / torso.png / arm.png: Cycles with the authored Principled materials
import bpy, sys, os, math
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]
src, out = a[0], a[1]; os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
obs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
lo = Vector((1e9,) * 3); hi = Vector((-1e9,) * 3)
for o in obs:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c); lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
ctr = (lo + hi) / 2; H = hi.z - lo.z
print('bbox', lo, hi)
sc = bpy.context.scene
w = bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (0.004, 0.004, 0.005, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 1.0
# gloss black needs a dark surround and long thin strip lights: big soft boxes and a grey world mirror off a clearcoat as
# chrome (RESEARCH_mech_cg.md section 10)
def strip(name, loc, e, sx, sy, col=(1, 1, 1)):
    d = bpy.data.lights.new(name, 'AREA'); d.shape = 'RECTANGLE'; d.size = sx; d.size_y = sy; d.energy = e; d.color = col
    o = bpy.data.objects.new(name, d); o.location = loc; sc.collection.objects.link(o)
    o.rotation_euler = (ctr - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
strip('key', ctr + Vector((-1.3, -1.5, 0.5)), 260, 0.12, 2.2)
strip('rim', ctr + Vector((1.5, 1.1, 0.4)), 320, 0.08, 2.2, (0.75, 0.88, 1.0))
strip('top', ctr + Vector((0.2, -0.4, 1.9)), 120, 1.6, 0.1)
pm = bpy.data.meshes.new('floor'); pm.from_pydata([(-3, -3, lo.z), (3, -3, lo.z), (3, 3, lo.z), (-3, 3, lo.z)], [], [(0, 1, 2, 3)])
fl = bpy.data.objects.new('floor', pm); sc.collection.objects.link(fl)
fm = bpy.data.materials.new('floor'); fm.use_nodes = True
fm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.008, 0.008, 0.009, 1)
fm.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.35; pm.materials.append(fm)
cd = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cd); sc.collection.objects.link(cam); sc.camera = cam
def shoot(name, target, dist, yaw, pitch, lens, res=(900, 1200), engine='CYCLES', samples=96):
    d = Vector((math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch)))
    cam.location = target + d * dist; cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler(); cd.lens = lens
    sc.render.engine = engine; sc.render.resolution_x, sc.render.resolution_y = res
    if engine == 'CYCLES':
        sc.cycles.samples = samples; sc.cycles.use_denoising = False; sc.cycles.device = 'CPU'
    else:
        sh = sc.display.shading; sh.light = 'STUDIO'; sh.color_type = 'MATERIAL'; sh.show_cavity = True; sh.cavity_type = 'BOTH'
        sh.show_specular_highlight = True; sc.display.render_aa = '8'
    sc.render.filepath = os.path.join(out, name); bpy.ops.render.render(write_still=True); print('WROTE', sc.render.filepath)
shoot('viewport.png', ctr, H * 1.9, 0.5, 0.12, 50, engine='BLENDER_WORKBENCH')
shoot('front.png', ctr, H * 1.9, 0.35, 0.08, 50)
shoot('torso.png', ctr + Vector((0, 0, H * 0.22)), H * 0.62, 0.6, 0.1, 50)
shoot('arm.png', Vector((lo.x * 0.62, ctr.y, ctr.z + H * 0.13)), H * 0.45, -0.9, 0.15, 50)
