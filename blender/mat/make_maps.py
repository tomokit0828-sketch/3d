# Seamless 1024^2 material maps built from Blender's native shader nodes (Math, 4D Noise), rendered with Cycles.
#   blender -b -P blender/mat/make_maps.py -- <outdir>
# Periodicity: weaves/hex are integer-count lattices over the UV tile; noise is 4D Noise sampled on a torus
# (cos/sin of u and v), so every map wraps without a seam.
import bpy, sys, os, math
out = sys.argv[sys.argv.index('--') + 1]; os.makedirs(out, exist_ok=True)
TAU = math.tau

class G:
    def __init__(s, nt): s.nt = nt; s.L = nt.links
    def _sock(s, x, node, i):
        if isinstance(x, (int, float)): node.inputs[i].default_value = x
        else: s.L.new(x, node.inputs[i])
    def m(s, op, a, b=0.0, c=0.0):
        n = s.nt.nodes.new('ShaderNodeMath'); n.operation = op
        s._sock(a, n, 0); s._sock(b, n, 1); s._sock(c, n, 2); return n.outputs[0]
    add = lambda s, a, b: s.m('ADD', a, b); sub = lambda s, a, b: s.m('SUBTRACT', a, b)
    mul = lambda s, a, b: s.m('MULTIPLY', a, b); mad = lambda s, a, b, c: s.m('MULTIPLY_ADD', a, b, c)
    def mix(s, a, b, t): return s.add(a, s.mul(s.sub(b, a), t))
    def frac(s, a): return s.m('FRACT', a)
    def smooth(s, e0, e1, x): return s.m('SMOOTHSTEP', x, e0, e1) if False else s._ss(e0, e1, x)
    def _ss(s, e0, e1, x):
        t = s.m('MINIMUM', s.m('MAXIMUM', s.m('DIVIDE', s.sub(x, e0), e1 - e0), 0.0), 1.0)
        return s.mul(s.mul(t, t), s.sub(3.0, s.mul(2.0, t)))
    def torus_noise(s, u, v, fu, fv, scale, detail, seed):
        # integer frequencies fu, fv around the two circles -> periodic over the unit tile
        cu, su = s.m('COSINE', s.mul(u, TAU * fu)), s.m('SINE', s.mul(u, TAU * fu))
        cv, sv = s.m('COSINE', s.mul(v, TAU * fv)), s.m('SINE', s.mul(v, TAU * fv))
        cmb = s.nt.nodes.new('ShaderNodeCombineXYZ'); s.L.new(cu, cmb.inputs[0]); s.L.new(su, cmb.inputs[1]); s.L.new(cv, cmb.inputs[2])
        nz = s.nt.nodes.new('ShaderNodeTexNoise'); nz.noise_dimensions = '4D'
        sh = s.nt.nodes.new('ShaderNodeVectorMath'); sh.operation = 'ADD'; s.L.new(cmb.outputs[0], sh.inputs[0]); sh.inputs[1].default_value = (seed * 7.1, seed * 3.3, seed * 5.7)
        s.L.new(sh.outputs[0], nz.inputs['Vector']); s.L.new(s.add(sv, seed * 1.9), nz.inputs['W'])
        nz.inputs['Scale'].default_value = scale; nz.inputs['Detail'].default_value = detail; nz.inputs['Roughness'].default_value = 0.55
        return nz.outputs['Fac']

def carbon(g, u, v, rough):
    N = 12.0; uN, vN = g.mul(u, N), g.mul(v, N); i, j = g.m('FLOOR', uN), g.m('FLOOR', vN)
    over = g.m('FLOORED_MODULO', g.m('FLOOR', g.m('DIVIDE', g.add(i, j), 2.0)), 2.0)
    fu, fv = g.frac(uN), g.frac(vN); across = g.mix(fu, fv, over)
    prof = g.m('POWER', g.m('MAXIMUM', g.m('SINE', g.mul(across, math.pi)), 0.0), 0.6)
    fil = g.mul(g.m('SINE', g.mul(across, TAU * 9)), 0.06)
    if not rough: return g.add(g.add(0.15, g.mul(g.mul(prof, 0.7), g.mix(0.8, 1.0, over))), g.mul(fil, prof))
    nz = g.torus_noise(u, v, 1, 1, 3.0, 6, 3)
    return g.add(g.add(g.mix(0.42, 0.28, over), g.mul(g.sub(1.0, prof), 0.12)), g.mul(nz, 0.08))

def hexmap(g, u, v, height):
    C, R = 20.0, 23.0; x, y = g.mul(u, C), g.mul(v, R); row = g.m('FLOOR', y)
    xo = g.add(x, g.mul(g.m('FLOORED_MODULO', row, 2.0), 0.5))
    dx = g.m('ABSOLUTE', g.sub(g.frac(xo), 0.5)); dy = g.m('ABSOLUTE', g.sub(g.frac(y), 0.5))
    d = g.m('MAXIMUM', g.add(dx, g.mul(dy, 0.5)), dy)
    web = g._ss(0.41, 0.44, d)
    return g.mul(web, g.add(0.6, g.mul(g._ss(0.44, 0.5, d), 0.4))) if height else web

def brushed(g, u, v):
    a = g.torus_noise(u, v, 1, 60, 2.0, 8, 7)     # dense streaks along u (high v frequency, low u)
    b = g.torus_noise(u, v, 2, 240, 1.5, 4, 11)
    sc = g.torus_noise(u, v, 3, 3, 4.0, 2, 19)    # broad wear patches
    return g.add(g.add(0.2, g.mul(a, 0.18)), g.add(g.mul(b, 0.1), g.mul(g._ss(0.55, 0.75, sc), 0.12)))

def satin(g, u, v):
    return g.add(g.add(0.06, g.mul(g.torus_noise(u, v, 1, 1, 2.5, 4, 31), 0.12)), g.mul(g.torus_noise(u, v, 4, 4, 3.0, 6, 37), 0.06))

def braid(g, u, v, rough):
    """2/2 diamond braid (the McKibben sleeve weave): two families of flat carriers on the diagonals, each carrier 4 wires
    wide, passing over two and under two of the other family"""
    N = 10.0; s_, t_ = g.mul(g.sub(u, v), N), g.mul(g.add(u, v), N)
    fs, ft = g.frac(s_), g.frac(t_)
    top = g.m('FLOORED_MODULO', g.m('FLOOR', g.m('DIVIDE', g.add(g.m('FLOOR', s_), g.m('FLOOR', t_)), 2.0)), 2.0)
    pa = g.m('POWER', g.m('MAXIMUM', g.m('SINE', g.mul(fs, math.pi)), 0.0), 0.45)   # carrier A cross-section
    pb = g.m('POWER', g.m('MAXIMUM', g.m('SINE', g.mul(ft, math.pi)), 0.0), 0.45)
    wa = g.mul(g.m('ABSOLUTE', g.m('SINE', g.mul(fs, math.pi * 4))), 0.12)    # the 4 wires of a carrier
    wb = g.mul(g.m('ABSOLUTE', g.m('SINE', g.mul(ft, math.pi * 4))), 0.12)
    # where a carrier dives under the other one it bends down toward the crossing edge
    da = g.m('SINE', g.mul(ft, math.pi)); db = g.m('SINE', g.mul(fs, math.pi))
    ha = g.mul(g.add(pa, wa), g.mix(g.mul(da, 0.45), g.add(0.55, g.mul(da, 0.45)), top))
    hb = g.mul(g.add(pb, wb), g.mix(g.add(0.55, g.mul(db, 0.45)), g.mul(db, 0.45), top))
    h = g.m('MAXIMUM', ha, hb)
    if not rough: return h
    nz = g.torus_noise(u, v, 2, 2, 3.0, 5, 43)
    return g.add(g.add(0.62, g.mul(h, -0.42)), g.mul(nz, 0.08))   # glossy carrier crowns, dull dirty valleys

MAPS = [   # the Voronoi lattice (vor_a / vor_h) comes from voronoi_map.py: Blender's Voronoi node does not tile
       ('carbon_h', lambda g, u, v: carbon(g, u, v, False)), ('carbon_r', lambda g, u, v: carbon(g, u, v, True)),
        ('hex_a', lambda g, u, v: hexmap(g, u, v, False)), ('hex_h', lambda g, u, v: hexmap(g, u, v, True)),
        ('brushed_r', brushed), ('satin_r', satin),
        ('braid_h', lambda g, u, v: braid(g, u, v, False)), ('braid_r', lambda g, u, v: braid(g, u, v, True))]
if os.environ.get('MAPS_ONLY'): MAPS = [m for m in MAPS if m[0] in os.environ['MAPS_ONLY'].split(',')]

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
sc.view_settings.view_transform = 'Raw' if 'Raw' in [i.identifier for i in sc.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Standard'
sc.render.resolution_x = sc.render.resolution_y = 1024; sc.cycles.samples = 4; sc.cycles.use_denoising = False
sc.cycles.pixel_filter_type = 'BOX'; sc.cycles.filter_width = 1.0
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_depth = '16'; sc.render.image_settings.color_mode = 'BW'
sc.world = bpy.data.worlds.new('W')
bpy.ops.mesh.primitive_plane_add(size=1, location=(0.5, 0.5, 0)); pl = bpy.context.object
bpy.ops.object.camera_add(location=(0.5, 0.5, 2)); cam = bpy.context.object; sc.camera = cam; cam.data.type = 'ORTHO'; cam.data.ortho_scale = 1.0
for name, fn in MAPS:
    mt = bpy.data.materials.new('MAP_' + name); mt.use_nodes = True; nt = mt.node_tree; nt.nodes.clear(); g = G(nt)
    tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ'); g.L.new(tc.outputs['UV'], sep.inputs[0])
    val = fn(g, sep.outputs[0], sep.outputs[1])
    em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = (1, 1, 1, 1); g.L.new(val, em.inputs['Strength'])
    oo = nt.nodes.new('ShaderNodeOutputMaterial'); g.L.new(em.outputs[0], oo.inputs['Surface'])
    pl.data.materials.clear(); pl.data.materials.append(mt)
    sc.render.filepath = os.path.join(out, name + '.png'); bpy.ops.render.render(write_still=True); print('WROTE', sc.render.filepath, flush=True)
if not os.environ.get('MAPS_ONLY'): bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, 'ar7_maps.blend')); print('SAVED')
