# Blender (4.0, background) material authoring for the prosthesis frame.
#   blender -b -P blender/mat/make_materials.py -- <outdir>
# 1. A photographic-studio light rig (large overhead softbox, two tall strip lights for rims, a low fill card, a dark
#    cyclorama) rendered to an equirectangular HDR with Cycles: the reflections every glossy part in the viewer sees.
# 2. Seamless 1024² pattern maps drawn by OSL shaders (all periodic over the tile) and rendered through an orthographic
#    camera as 16-bit PNG: carbon 2x2 twill (height + roughness), hex perforated sheath (alpha + height), hairline-brushed
#    metal (roughness), satin micro-variation for the glossy black (roughness). Normal maps are made from the heights
#    afterwards (wrapped Sobel, so they tile too).
import bpy, sys, os, math

out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/tmp/mat'
os.makedirs(out, exist_ok=True)

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
    return sc

def emissive_plane(name, size, loc, rot, strength, color=(1, 1, 1)):
    bpy.ops.mesh.primitive_plane_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object; o.name = name; o.scale = (size[0], size[1], 1)
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    e = nt.nodes.new('ShaderNodeEmission'); e.inputs['Color'].default_value = (*color, 1); e.inputs['Strength'].default_value = strength
    # softbox falloff: brighter centre, soft edge (gradient on the plane's own coordinates)
    tc = nt.nodes.new('ShaderNodeTexCoord'); gr = nt.nodes.new('ShaderNodeTexGradient'); gr.gradient_type = 'SPHERICAL'
    mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1.6, 1.6, 1)
    nt.links.new(tc.outputs['Generated'], mp.inputs['Vector']); mp.inputs['Location'].default_value = (-0.8 + 0.0, -0.8, 0)
    ramp = nt.nodes.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].position = 0.0; ramp.color_ramp.elements[1].position = 0.35
    nt.links.new(mp.outputs['Vector'], gr.inputs['Vector']); nt.links.new(gr.outputs['Fac'], ramp.inputs['Fac'])
    mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.inputs[1].default_value = strength
    nt.links.new(ramp.outputs['Color'], mul.inputs[0]); nt.links.new(mul.outputs[0], e.inputs['Strength'])
    o_ = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(e.outputs[0], o_.inputs['Surface'])
    o.data.materials.append(m)
    return o

# ---------------------------------------------------------------- 1. studio HDR
sc = reset()
w = bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True
bg = w.node_tree.nodes['Background']; bg.inputs['Color'].default_value = (0.012, 0.013, 0.016, 1); bg.inputs['Strength'].default_value = 1
# cyclorama: a big dark grey sweep floor/wall that gives the lower hemisphere a soft gradient
bpy.ops.mesh.primitive_uv_sphere_add(radius=12, location=(0, 0, 0), segments=64, ring_count=32)
cyc = bpy.context.object; m = bpy.data.materials.new('cyc'); m.use_nodes = True
bs = m.node_tree.nodes['Principled BSDF']; bs.inputs['Base Color'].default_value = (0.05, 0.05, 0.055, 1); bs.inputs['Roughness'].default_value = 1
cyc.data.materials.append(m)
for p in cyc.data.polygons: p.use_smooth = True
# lights (Z up; the viewer's +Z front becomes Blender -Y after the glTF-style axis swap done when loading: we keep
# the key above-front, rims behind left/right, a fill low front)
emissive_plane('key', (5.0, 3.2), (0, -3.2, 5.0), (math.radians(-35), 0, 0), 22)
emissive_plane('top', (3.0, 3.0), (0, 0.5, 6.5), (0, 0, 0), 9)
emissive_plane('rimL', (0.7, 4.5), (-4.2, 2.6, 2.0), (math.radians(90), 0, math.radians(-125)), 30)
emissive_plane('rimR', (0.7, 4.5), (4.2, 2.6, 2.0), (math.radians(90), 0, math.radians(125)), 30)
emissive_plane('fill', (4.0, 1.2), (0, -5.0, 0.6), (math.radians(-80), 0, 0), 3.5, (0.92, 0.96, 1.0))
emissive_plane('warm', (0.8, 0.8), (3.5, -3.0, 3.0), (math.radians(-60), 0, math.radians(40)), 12, (1.0, 0.82, 0.62))
bpy.ops.object.camera_add(location=(0, 0, 1.2), rotation=(math.radians(90), 0, 0))
cam = bpy.context.object; sc.camera = cam
cam.data.type = 'PANO'
try: cam.data.panorama_type = 'EQUIRECTANGULAR'
except Exception: cam.data.cycles.panorama_type = 'EQUIRECTANGULAR'
sc.render.resolution_x, sc.render.resolution_y = 2048, 1024
sc.cycles.samples = 48; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 3
sc.render.image_settings.file_format = 'HDR'
sc.render.filepath = os.path.join(out, 'studio.hdr')
bpy.ops.render.render(write_still=True)
print('WROTE', sc.render.filepath)

# ---------------------------------------------------------------- 2. seamless pattern maps (OSL)
OSL = r'''
#define TAU 6.28318530718
float h1(float x, float s) { return hashnoise(point(x, s, 1.7)); }
// periodic smooth noise: integer-frequency waves only, so the tile wraps
float pnoise2(float u, float v, int waves, int fmin, int fmax, float seed) {
  float s = 0, n = 0;
  for (int k = 0; k < waves; k++) {
    float fu = floor(mix((float)fmin, (float)fmax + 0.999, h1(k, seed))) * (h1(k, seed + 1) < 0.5 ? -1 : 1);
    float fv = floor(mix((float)fmin, (float)fmax + 0.999, h1(k, seed + 2)));
    float a = 1.0 / (1.0 + 0.15 * (abs(fu) + fv));
    s += a * sin(TAU * (fu * u + fv * v) + TAU * h1(k, seed + 3)); n += a;
  }
  return 0.5 + 0.5 * s / n;
}
shader pattern(int mode = 0, point P = P, output float Val = 0) {
  float u = P[0], v = P[1];
  if (mode == 0 || mode == 1) {               // carbon 2x2 twill, 12 tows per tile
    float N = 12; float i = floor(u * N), j = floor(v * N);
    int over = (int)mod(floor((i + j) / 2), 2);
    float fu = u * N - i, fv = v * N - j;
    float across = over ? fv : fu;          // across the tow
    float along  = over ? fu : fv;
    float prof = pow(sin(M_PI * across), 0.6);
    float fil = 0.06 * sin(TAU * across * 9);  // filament ridges
    if (mode == 0) Val = 0.15 + 0.7 * prof * (over ? 1.0 : 0.8) + fil * prof;
    else Val = (over ? 0.28 : 0.42) + 0.12 * (1 - prof) + 0.05 * pnoise2(u, v, 24, 2, 9, 3);
  } else if (mode == 2 || mode == 3) {        // hex perforation, 20 columns (rows set so the lattice wraps)
    float C = 20, R = 23;                     // 23 rows ~ 20 * 2/sqrt(3)
    float x = u * C, y = v * R;
    float row = floor(y); float xo = x + (mod(row, 2) * 0.5);
    float cx = floor(xo) + 0.5, cy = row + 0.5;
    float dx = (xo - cx), dy = (y - cy) * 0.866 / 0.866;
    // distance to the hole centre in hex-ish metric
    float d = max(abs(dx) * 1.0 + abs(dy) * 0.5, abs(dy));
    float hole = smoothstep(0.30, 0.34, d);   // 1 = web, 0 = hole
    if (mode == 2) Val = hole;
    else Val = hole * (0.6 + 0.4 * smoothstep(0.34, 0.5, d));   // web is crowned between the holes
  } else if (mode == 4) {                     // hairline brushed metal (streaks along u) + sparse scratches
    float s = pnoise2(0, v, 40, 30, 260, 7) * 0.6 + pnoise2(0, v, 20, 400, 900, 11) * 0.4;
    float sc = 0;
    for (int k = 0; k < 14; k++) { float a = TAU * h1(k, 21); float c = h1(k, 22), o = h1(k, 23);
      float dd = abs(mod(cos(a) * v * 3 - sin(a) * u * 3 + o, 1.0) - 0.5); if (round(cos(a) * 3) == cos(a) * 3) {}
      sc = max(sc, (1 - smoothstep(0.0, 0.0025, dd)) * step(c, 0.6) * pnoise2(u, v, 6, 1, 3, k)); }
    Val = 0.22 + 0.16 * s + 0.25 * sc;
  } else {                                    // satin micro-variation for glossy black (clearcoat roughness)
    Val = 0.08 + 0.10 * pnoise2(u, v, 32, 1, 6, 31) + 0.05 * pnoise2(u, v, 32, 14, 40, 37);
  }
}
'''
maps = [('carbon_h', 0), ('carbon_r', 1), ('hex_a', 2), ('hex_h', 3), ('brushed_r', 4), ('satin_r', 5)]
for name, mode in maps:
    sc = reset()
    sc.cycles.shading_system = True                       # OSL (CPU)
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
    sc.render.resolution_x = sc.render.resolution_y = 1024
    sc.cycles.samples = 4; sc.cycles.use_denoising = False; sc.cycles.pixel_filter_type = 'BOX'; sc.cycles.filter_width = 1.0
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_depth = '16'; sc.render.image_settings.color_mode = 'BW'
    w = bpy.data.worlds.new('W'); sc.world = w
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0.5, 0.5, 0)); pl = bpy.context.object
    mt = bpy.data.materials.new('p'); mt.use_nodes = True; nt = mt.node_tree; nt.nodes.clear()
    txt = bpy.data.texts.get('pattern.osl') or bpy.data.texts.new('pattern.osl'); txt.from_string(OSL)
    sn = nt.nodes.new('ShaderNodeScript'); sn.mode = 'INTERNAL'; sn.script = txt
    bpy.ops.node.select_all if False else None
    try: sn.update()
    except Exception: pass
    tc = nt.nodes.new('ShaderNodeTexCoord')
    em = nt.nodes.new('ShaderNodeEmission'); oo = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(em.outputs[0], oo.inputs['Surface'])
    # compile the script node, then wire sockets by name
    bpy.context.view_layer.update()
    if 'mode' not in sn.inputs:
        with bpy.context.temp_override(): pass
    sn.inputs['mode'].default_value = mode
    nt.links.new(tc.outputs['UV'], sn.inputs['P'])
    nt.links.new(sn.outputs['Val'], em.inputs['Strength']); em.inputs['Color'].default_value = (1, 1, 1, 1)
    pl.data.materials.append(mt)
    bpy.ops.object.camera_add(location=(0.5, 0.5, 2), rotation=(0, 0, 0)); cam = bpy.context.object; sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 1.0
    sc.render.filepath = os.path.join(out, name + '.png')
    bpy.ops.render.render(write_still=True)
    print('WROTE', sc.render.filepath)
