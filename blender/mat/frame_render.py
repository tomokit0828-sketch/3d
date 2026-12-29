# Blender 4.0: build the AR-7 frame materials (Principled BSDF) on the exported parts, light them with the studio HDR,
# render with Cycles, and write the same material table as JSON for the viewer.
#   blender -b -P blender/mat/frame_render.py -- parts.glb texdir hdr outdir [shots]
# Textures are applied by world-space box (triplanar) projection so every part gets the same texel density
# (2 cm carbon tile, 1.2 cm hex tile, ...); the viewer does the same projection in its shader.
import bpy, sys, os, math, json
a = sys.argv[sys.argv.index('--') + 1:]
GLB, TEX, HDR, OUT = a[:4]; SHOTS = a[4].split(',') if len(a) > 4 else ['front', 'back', 'spine', 'foot', 'xray', 'hand']
os.makedirs(OUT, exist_ok=True)

# ---------- material table (Principled BSDF v2 inputs). tex: (map, world tile size m, usage)
MATS = {
  'gloss_black':   dict(base=(0.006, 0.0065, 0.0075), metal=0.0, rough=0.32, coat=1.0, coat_rough=0.045, tex=[('satin_r', 0.09, 'coat_rough', 0.03, 0.09), ('satin_r', 0.09, 'rough', 0.25, 0.4)]),
  'carbon':        dict(base=(0.012, 0.013, 0.015), metal=0.0, rough=0.38, coat=1.0, coat_rough=0.03, aniso=0.6, tex=[('carbon_n', 0.02, 'normal', 0.6), ('carbon_r', 0.02, 'rough', 0.22, 0.5)]),
  'titanium':      dict(base=(0.56, 0.57, 0.58), metal=1.0, rough=0.3, aniso=0.7, tex=[('brushed_r', 0.03, 'rough', 0.18, 0.38)]),
  'gunmetal':      dict(base=(0.11, 0.12, 0.13), metal=1.0, rough=0.34, aniso=0.5, coat=0.4, coat_rough=0.12, tex=[('brushed_r', 0.03, 'rough', 0.22, 0.42)]),
  'steel':         dict(base=(0.72, 0.73, 0.75), metal=1.0, rough=0.16, aniso=0.8, tex=[('brushed_r', 0.025, 'rough', 0.08, 0.24)]),
  'gold':          dict(base=(0.95, 0.72, 0.36), metal=1.0, rough=0.2, aniso=0.4, tex=[('brushed_r', 0.02, 'rough', 0.12, 0.28)]),
  'brass':         dict(base=(0.82, 0.62, 0.34), metal=1.0, rough=0.28, tex=[('brushed_r', 0.025, 'rough', 0.2, 0.36)]),
  'cable_red':     dict(base=(0.32, 0.012, 0.018), metal=0.0, rough=0.42, coat=0.6, coat_rough=0.15, tex=[('hex_n', 0.05, 'normal', 0.3)]),
  'cable_yellow':  dict(base=(0.62, 0.5, 0.22), metal=0.0, rough=0.4, coat=0.6, coat_rough=0.15, tex=[('hex_n', 0.05, 'normal', 0.3)]),
  'lattice_orange':dict(base=(0.62, 0.27, 0.07), metal=0.55, rough=0.36, coat=0.3, coat_rough=0.2, tex=[('satin_r', 0.06, 'rough', 0.3, 0.45)]),
  'tendon_white':  dict(base=(0.78, 0.78, 0.75), metal=0.0, rough=0.48, coat=0.35, coat_rough=0.25, sss=0.15, tex=[('carbon_n', 0.012, 'normal', 0.25)]),
  'rubber':        dict(base=(0.018, 0.018, 0.02), metal=0.0, rough=0.78, tex=[('satin_r', 0.02, 'rough', 0.7, 0.85)]),
  'glow_cyan':     dict(base=(0.01, 0.05, 0.06), metal=0.0, rough=0.3, emit=(0.22, 0.91, 1.0), emit_str=8.0),
  'window_red':    dict(base=(0.05, 0.0, 0.0), metal=0.0, rough=0.25, emit=(1.0, 0.13, 0.2), emit_str=6.0),
  'muscle_mesh':   dict(base=(0.028, 0.03, 0.034), metal=0.85, rough=0.3, coat=0.5, coat_rough=0.12, tex=[('hex_a', 0.22, 'alpha'), ('hex_n', 0.22, 'normal', 0.6), ('brushed_r', 0.03, 'rough', 0.22, 0.4)]),
  'sleeve_braid':  dict(base=(0.2, 0.205, 0.215), metal=1.0, rough=0.32, coat=0.25, coat_rough=0.2, tex=[('braid_n', 0.03, 'normal', 1.0), ('braid_r', 0.03, 'rough', 0.2, 0.62)]),
  'lattice_yellow':dict(base=(0.66, 0.52, 0.12), metal=0.25, rough=0.42, coat=0.4, coat_rough=0.2, tex=[('vor_a', 0.18, 'alpha'), ('vor_n', 0.18, 'normal', 0.8)]),
  'lattice_red':   dict(base=(0.3, 0.018, 0.025), metal=0.2, rough=0.38, coat=0.5, coat_rough=0.15, tex=[('vor_a', 0.15, 'alpha'), ('vor_n', 0.15, 'normal', 0.8)]),
  'lattice_amber': dict(base=(0.6, 0.26, 0.06), metal=0.5, rough=0.34, coat=0.4, coat_rough=0.18, tex=[('vor_a', 0.09, 'alpha'), ('vor_n', 0.09, 'normal', 0.8)]),
  'lattice_dark':  dict(base=(0.05, 0.052, 0.058), metal=0.9, rough=0.28, coat=0.6, coat_rough=0.08, tex=[('vor_a', 0.13, 'alpha'), ('vor_n', 0.13, 'normal', 0.8)]),
  'SKIN':          dict(base=(0.62, 0.7, 0.78), metal=0.0, rough=0.12, transmission=1.0, ior=1.33, coat=1.0, coat_rough=0.03, tex=[('hex_n', 0.11, 'normal', 0.3)]),
}
json.dump(MATS, open(os.path.join(OUT, 'ar7_materials.json'), 'w'), indent=1)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
sc.cycles.samples = 128; sc.cycles.use_denoising = False
try: sc.cycles.denoiser = 'OPENIMAGEDENOISE'
except Exception: pass
sc.cycles.max_bounces = 8; sc.cycles.transmission_bounces = 8; sc.cycles.glossy_bounces = 4
sc.view_settings.view_transform = 'AgX' if 'AgX' in [i.identifier for i in sc.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Filmic'
sc.view_settings.look = 'None'; sc.view_settings.exposure = 0.0
sc.render.resolution_x, sc.render.resolution_y = 720, 880
sc.render.image_settings.file_format = 'PNG'

# world: the studio HDR
w = bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True; nt = w.node_tree
env = nt.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(HDR)
nt.links.new(env.outputs['Color'], nt.nodes['Background'].inputs['Color']); nt.nodes['Background'].inputs['Strength'].default_value = 1.0

bpy.ops.import_scene.gltf(filepath=GLB)
imgs = {}
def img(n):
    if n not in imgs:
        im = bpy.data.images.load(os.path.join(TEX, n + '.webp')); im.colorspace_settings.name = 'Non-Color'; imgs[n] = im
    return imgs[n]

def build(name, spec):
    m = bpy.data.materials.new('AR7_' + name); m.use_nodes = True; t = m.node_tree; N = t.nodes; L = t.links
    bs = N['Principled BSDF']
    bs.inputs['Base Color'].default_value = (*spec['base'], 1); bs.inputs['Metallic'].default_value = spec['metal']; bs.inputs['Roughness'].default_value = spec['rough']
    if 'coat' in spec: bs.inputs['Coat Weight'].default_value = spec['coat']; bs.inputs['Coat Roughness'].default_value = spec.get('coat_rough', 0.05)
    if 'aniso' in spec: bs.inputs['Anisotropic'].default_value = spec['aniso']
    if 'transmission' in spec: bs.inputs['Transmission Weight'].default_value = spec['transmission']; bs.inputs['IOR'].default_value = spec.get('ior', 1.45)
    if 'sss' in spec: bs.inputs['Subsurface Weight'].default_value = spec['sss']; bs.inputs['Subsurface Radius'].default_value = (0.004, 0.003, 0.002)
    if 'emit' in spec: bs.inputs['Emission Color'].default_value = (*spec['emit'], 1); bs.inputs['Emission Strength'].default_value = spec['emit_str']
    tc = N.new('ShaderNodeTexCoord')
    for tx in spec.get('tex', []):
        mapn, size, use = tx[0], tx[1], tx[2]
        mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1 / size,) * 3; L.new(tc.outputs['Object'], mp.inputs['Vector'])
        it = N.new('ShaderNodeTexImage'); it.image = img(mapn); it.projection = 'BOX'; it.projection_blend = 0.35; L.new(mp.outputs['Vector'], it.inputs['Vector'])
        if use == 'alpha':
            tr = N.new('ShaderNodeBsdfTransparent'); mx = N.new('ShaderNodeMixShader'); out = N['Material Output']
            gt = N.new('ShaderNodeMath'); gt.operation = 'GREATER_THAN'; gt.inputs[1].default_value = 0.5; L.new(it.outputs['Color'], gt.inputs[0])
            L.new(gt.outputs[0], mx.inputs['Fac']); L.new(tr.outputs[0], mx.inputs[1]); L.new(bs.outputs[0], mx.inputs[2]); L.new(mx.outputs[0], out.inputs['Surface'])
            m.blend_method = 'CLIP'
        elif use == 'normal':
            nm = N.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = tx[3]; L.new(it.outputs['Color'], nm.inputs['Color']); L.new(nm.outputs['Normal'], bs.inputs['Normal'])
        else:
            mr = N.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = tx[3]; mr.inputs['To Max'].default_value = tx[4]
            L.new(it.outputs['Color'], mr.inputs['Value'])
            L.new(mr.outputs['Result'], bs.inputs['Coat Roughness' if use == 'coat_rough' else 'Roughness'])
    return m

built = {k: build(k, v) for k, v in MATS.items()}
skin = []
for o in list(sc.objects):
    if o.type != 'MESH': continue
    for slot in o.material_slots:
        n = slot.material.name if slot.material else ''
        key = n.replace('AR7_', '').split('.')[0]
        if key in built: slot.material = built[key]
        elif not o.name.startswith('SKIN'): slot.material = built['gunmetal']
    if o.name.startswith('SKIN'): skin.append(o)
    for p in o.data.polygons: p.use_smooth = True
# smooth shading with auto-smooth so hard edges on the faceted parts stay crisp
for o in sc.objects:
    if o.type == 'MESH':
        o.data.use_auto_smooth = True; o.data.auto_smooth_angle = math.radians(40)

# ground: dark glossy studio floor for contact reflections
bpy.ops.mesh.primitive_plane_add(size=20, location=(0, 0, 0)); fl = bpy.context.object
fm = bpy.data.materials.new('floor'); fm.use_nodes = True; fb = fm.node_tree.nodes['Principled BSDF']; fb.inputs['Base Color'].default_value = (0.02, 0.02, 0.022, 1); fb.inputs['Roughness'].default_value = 0.35; fl.data.materials.append(fm)

def look(cam, target):
    from mathutils import Vector
    d = Vector(target) - cam.location; cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()

bpy.ops.object.camera_add(); cam = bpy.context.object; sc.camera = cam
VIEWS = {  # Blender Z-up; viewer front (+z) is Blender -Y
  'front': ((0.75, -2.3, 1.15), (0, 0, 1.0), 40),
  'back':  ((-0.6, 2.2, 1.2), (0, 0, 1.05), 45),
  'spine': ((-0.35, 0.75, 1.35), (0, 0.04, 1.2), 50),
  'foot':  ((0.55, -0.45, 0.22), (0.1, -0.03, 0.06), 55),
  'hand':  ((0.85, -0.55, 0.95), (0.58, -0.02, 0.85), 70),
  'xray':  ((0.85, -2.1, 1.2), (0, 0, 1.0), 40),
  'chest': ((0.22, -0.62, 1.36), (0.0, -0.02, 1.25), 50),
  'abdo':  ((0.0, -0.75, 1.12), (0.0, 0.0, 1.12), 50),
  'chest2': ((-0.4, -0.45, 1.3), (0.0, 0.0, 1.24), 50),
}
for v in SHOTS:
    loc, tgt, lens = VIEWS[v]; cam.location = loc; look(cam, tgt); cam.data.lens = lens
    for o in skin: o.hide_render = v != 'xray'
    for o in sc.objects:
        if o.name.startswith('SHEATH'): o.hide_render = v.startswith('chest') or v == 'abdo'
    sc.render.filepath = os.path.join(OUT, 'r_' + v + '.png'); bpy.ops.render.render(write_still=True); print('WROTE', sc.render.filepath, flush=True)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'ar7_frame.blend'))
print('SAVED blend')
