# Digital wristwatch (the user's own model, assets_src/watch_digital/watch_digital.glb, mm with a 0.001 root scale)
# -> assets/watch_digital.glb. Kept as modelled, the same pass as build_watch.py: (1) apply the mm->m scale, (2) record the
# frame the viewer fits to the wrist (same axes as the analog watch: dial normal +Y, 3 o'clock +X, 12 o'clock -Z,
# glTF axes), (3) bring the LCD map to 1024 px wide and (4) keep every LCD digit glyph: the source shows a time by scaling
# the unused glyphs to 0; here all are set to scale 1 (so applying the scale keeps their shape) and tagged
# lcd = "<place>:<digit>", and the viewer shows the glyphs of the current time.
# The .blend that came with it was saved by a newer Blender than 4.0 and does not open here; the GLB is the same model.
# Run: blender -b --factory-startup -P blender/watch/build_watch_digital.py
import bpy, os, json, re, math, mathutils
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC, OUT = os.path.join(ROOT, 'assets_src/watch_digital/watch_digital.glb'), os.path.join(ROOT, 'assets/watch_digital.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
root = bpy.data.objects['Watch']
for o in root.children_recursive:
    m = re.match(r'Digit_([HMS][12])_(\d)$', o.name)
    if m: o.scale = (1, 1, 1); o['lcd'] = m.group(1) + ':' + m.group(2)
bpy.ops.object.select_all(action='DESELECT')
for o in [root] + list(root.children_recursive): o.select_set(True)
bpy.context.view_layer.objects.active = root
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True, properties=False)
G = lambda w: (w.x, w.z, -w.y)          # Blender (Z up) -> glTF axes
B = lambda g: mathutils.Vector((g[0], -g[2], g[1]))   # glTF axes -> Blender
# ---- fit the nylon strap to the CloneX wrist (the strap is soft; the case, buckle shapes and the LCD are not touched).
# As modelled, the loop is 64 mm across and 52 mm deep under the dial; the CloneX wrist at the seat (wrist_profile.json,
# measured in the viewer: 33 mm across, 54 mm dorsal-palmar under the case) needs it deeper, so as it came the strap and
# buckle sat ~19 mm inside the palm side of the wrist. Each strap vertex keeps its angle round the loop and its depth in
# the strap (distance from the loop's inner face); the inner face is moved onto the wrist section plus CLEAR. Under the
# case (within 45 deg of the dorsal direction) nothing moves; from 45 to 70 deg it blends in. Buckle parts move rigidly
# with the strap under them.
GAP = 0.0035     # case back lift over the centre-line skin in the viewer (src/watch.js reads it from watchFrame)
CLEAR = 0.0010
prof = json.load(open(os.path.join(ROOT, 'blender/watch/wrist_profile.json')))
# the profile is in the analog watch's frame, whose origin sat 30 mm above the forearm axis (profile 'centre'); this
# watch's origin sits rD - caseBack + GAP above it (rD = 17 mm, measured by the viewer at the same seat)
back = bpy.data.objects['Case_Back']
cb = min(G(back.matrix_world @ v.co)[1] for v in back.data.vertices)
RD = 0.017
dy = -prof['centre'][1] - (RD - cb + GAP)
W = [(y + dy, z) for y, z in prof['pts']]
cw = (prof['centre'][1] + dy, 0.0)
def ray_poly(cy, cz, ang):      # distance from (cy, cz) along angle ang (0 = +y dorsal, +90 deg = +z) to the polygon
    dy_, dz_ = math.cos(ang), math.sin(ang); best = None
    for i in range(len(W)):
        (y1, z1), (y2, z2) = W[i], W[(i + 1) % len(W)]
        ey, ez = y2 - y1, z2 - z1; den = dy_ * ez - dz_ * ey
        if abs(den) < 1e-12: continue
        t = ((y1 - cy) * ez - (z1 - cz) * ey) / den; u = ((y1 - cy) * dz_ - (z1 - cz) * dy_) / den
        if t > 0 and -1e-9 <= u <= 1 + 1e-9: best = t if best is None else max(best, t)
    return best
straps = [o for o in bpy.data.objects if o.type == 'MESH' and o.name.startswith('Strap')]
buckles = [o for o in bpy.data.objects if o.type == 'MESH' and o.name.startswith('Buckle')]
ys = [G(o.matrix_world @ v.co)[1] for o in straps for v in o.data.vertices]
cs = ((max(ys) + min(ys)) / 2, 0.0)
NB = 180; rin = [1e9] * NB
binof = lambda a: int(((a + math.pi) / (2 * math.pi)) * NB) % NB
for o in straps:
    for v in o.data.vertices:
        g = G(o.matrix_world @ v.co); a = math.atan2(g[2] - cs[1], g[1] - cs[0]); r = math.hypot(g[2] - cs[1], g[1] - cs[0])
        k = binof(a); rin[k] = min(rin[k], r)
for k in range(NB):          # fill empty bins from neighbours
    if rin[k] > 1: rin[k] = min((rin[(k + j) % NB] for j in range(-6, 7) if rin[(k + j) % NB] < 1), default=0.02)
def smooth(a, b, x): t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
def remap(g):
    a = math.atan2(g[2] - cs[1], g[1] - cs[0]); r = math.hypot(g[2] - cs[1], g[1] - cs[0])
    w = smooth(math.radians(45), math.radians(70), abs(a))
    if w <= 0: return g
    t = r - rin[binof(a)]
    R = ray_poly(cw[0], cw[1], a)
    if R is None: return g
    ny, nz = cw[0] + math.cos(a) * (R + CLEAR + t), cw[1] + math.sin(a) * (R + CLEAR + t)
    return (g[0], g[1] + (ny - g[1]) * w, g[2] + (nz - g[2]) * w)
moved = 0
for o in straps:
    mw, inv = o.matrix_world, o.matrix_world.inverted()
    for v in o.data.vertices:
        g = G(mw @ v.co); n = remap(g)
        if n != g: v.co = inv @ B(n); moved += 1
for o in buckles:
    vs = [G(o.matrix_world @ v.co) for v in o.data.vertices]
    c = tuple(sum(p[i] for p in vs) / len(vs) for i in range(3)); n = remap(c)
    o.location += B(n) - B(c)
print('STRAP fit: verts moved', moved, 'loop depth before', round(-min(ys) * 1000, 1), 'mm, wrist palmar skin at',
      round(min(y for y, z in W) * 1000, 1), 'mm')
ys, zs = [], []
for o in bpy.data.objects:
    if o.type == 'MESH' and o.name.startswith('Strap'):
        for v in o.data.vertices: g = G(o.matrix_world @ v.co); ys.append(g[1]); zs.append(g[2])
info = {'caseBackY': round(cb, 5), 'loopMinY': round(min(ys), 5), 'loopZ': [round(min(zs), 5), round(max(zs), 5)],
        'dialNormal': [0, 1, 0], 'three': [1, 0, 0], 'twelve': [0, 0, -1], 'kind': 'digital', 'gap': GAP}
root['watchFrame'] = json.dumps(info)
for im in bpy.data.images:
    if im.size[0] > 1024: im.scale(1024, max(1, round(im.size[1] * 1024 / im.size[0]))); im.pack()
nv = sum(len(o.data.vertices) for o in bpy.data.objects if o.type == 'MESH')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_extras=True, export_image_format='WEBP', export_apply=True)
print('WATCH', json.dumps(info), 'verts', nv, 'bytes', os.path.getsize(OUT))
