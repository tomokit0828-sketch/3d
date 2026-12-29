# Three-view check stills (side / top / rear 3/4) at the key frames, from cameras placed relative to the board's
# heading (Move), so each view shows the lean, slip and height the same way all along the path.
#   bpy53/bin/python -I render_views.py -- OUTDIR
# Renders from the v002 file without saving it (existing cameras untouched; temporary cameras are not saved).
import bpy, sys, os, math
from mathutils import Vector, Matrix
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = a[0] if a else os.path.join(ROOT, 'hoverboard', 'views')
FRAMES = [(48, 'idle'), (118, 'turbine'), (165, 'right_turn'), (188, 'switch'), (215, 'left_turn'), (241, 'stop'), (270, 'settle')]
bpy.ops.wm.open_mainfile(filepath=os.path.join(ROOT, 'hoverboard', 'hoverboard_v002_motion_claude.blend'))
sc = bpy.context.scene
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = 640, 400, 100
sc.render.film_transparent = False; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 12
try: sc.cycles.use_denoising = True
except Exception: pass
sc.render.use_motion_blur = False
cd = bpy.data.cameras.new('ViewCheck'); cam = bpy.data.objects.new('ViewCheck', cd); sc.collection.objects.link(cam); sc.camera = cam
move = bpy.data.objects['Move']
os.makedirs(OUT, exist_ok=True)
i = 0
for f, tag in FRAMES:
    sc.frame_set(f)
    p = move.matrix_world.translation.copy(); yaw = move.matrix_world.to_euler('XYZ').z
    fwd = Vector((-math.sin(yaw), math.cos(yaw), 0)); right = Vector((math.cos(yaw), math.sin(yaw), 0))
    c = p.copy(); c.z = 0.3
    views = [('side', c + right * 7.0 + Vector((0, 0, 0.9)), 'SIDE'),
             ('top', c + Vector((0, 0, 4.0)), 'ORTHO'),
             ('rear34', c - fwd * 2.6 - right * 1.6 + Vector((0, 0, 1.1)), 'PERSP')]
    for name, pos, kind in views:
        cd.type = 'PERSP' if kind == 'SIDE' else kind; cd.ortho_scale = 2.4; cd.lens = 110 if kind == 'SIDE' else 45
        d = (c - pos).normalized()
        up = fwd if name == 'top' else Vector((0, 0, 1))
        cam.matrix_world = Matrix.Translation(pos) @ d.to_track_quat('-Z', 'Y' if name != 'top' else 'Y').to_matrix().to_4x4()
        if name == 'top':   # nose up in the picture
            cam.matrix_world = Matrix.Translation(pos) @ (Matrix.Rotation(yaw, 4, 'Z'))
        i += 1
        sc.render.filepath = os.path.join(OUT, 'v%02d_%03d_%s_%s.png' % (i, f, tag, name))
        bpy.ops.render.render(write_still=True)
        print('VIEW', f, tag, name, flush=True)
