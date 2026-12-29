# Check video for the hoverboard motion: follow camera (Cam_Follow), 1280x720, 24 fps, MP4 (H.264).
# Renders from the v002 file without saving it again (the studio settings in the file stay as they were).
import bpy, sys, os
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SRC = os.path.join(ROOT, 'hoverboard', 'hoverboard_v002_motion_claude.blend')
a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
F0 = int(a[0]) if a else 1; F1 = int(a[1]) if len(a) > 1 else 288; OUTDIR = a[2] if len(a) > 2 else os.path.join(ROOT, 'hoverboard', 'frames')
bpy.ops.wm.open_mainfile(filepath=SRC)
sc = bpy.context.scene
sc.camera = bpy.data.objects['Cam_Follow']
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = 1280, 720, 100
sc.render.film_transparent = False
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
sc.cycles.samples = int(os.environ.get('HB_SAMPLES', '24')); sc.cycles.use_adaptive_sampling = True
try: sc.cycles.use_denoising = True; sc.cycles.denoiser = 'OPENIMAGEDENOISE'
except Exception: sc.cycles.use_denoising = False
sc.cycles.max_bounces = 4; sc.cycles.glossy_bounces = 3; sc.cycles.transmission_bounces = 2; sc.cycles.diffuse_bounces = 2
sc.render.use_motion_blur = os.environ.get('HB_MB','0')=='1'; sc.render.motion_blur_shutter = 0.35
sc.render.image_settings.file_format = 'PNG'
os.makedirs(OUTDIR, exist_ok=True)
for f in range(F0, F1 + 1):
    sc.frame_set(f); sc.render.filepath = os.path.join(OUTDIR, 'f%04d.png' % f); bpy.ops.render.render(write_still=True)
    print('FRAME', f, flush=True)
