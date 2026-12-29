# Supplied RTFKT Nike Dunk -> the character's sneaker. Colours converted to the current sneakers
# (black leather, glowing violet swoosh): neutral greys/whites -> black/charcoal keeping their contrast,
# the cyan swoosh -> violet; emission kept on the swoosh only. One shoe (left), transforms applied, GLB/WEBP.
import bpy, numpy as np, sys
out = sys.argv[sys.argv.index('--') + 1]
def hsv(a):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx = a[..., :3].max(-1); mn = a[..., :3].min(-1); d = mx - mn + 1e-9
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) / 6
    return h, np.where(mx > 0, (mx - mn) / (mx + 1e-9), 0), mx
def rgb(h, s, v):
    i = np.floor(h * 6) % 6; f = h * 6 - np.floor(h * 6)
    p = v * (1 - s); q = v * (1 - f * s); t = v * (1 - (1 - f) * s); i = i.astype(int)
    return np.stack([np.choose(i, [v, q, p, p, t, v]), np.choose(i, [t, v, v, q, p, p]), np.choose(i, [p, p, t, v, v, q])], -1)
VIOLET = 0.735
def edit(name, fn):
    im = bpy.data.images[name]; W, H = im.size
    px = np.array(im.pixels[:], dtype=np.float32).reshape(H, W, 4)
    px[..., :3] = fn(px[..., :3]); im.pixels[:] = px.ravel(); im.update()
def base(c):
    h, s, v = hsv(c)
    accent = (s > 0.25) & (h > 0.45) & (h < 0.7)
    dark = rgb(np.full_like(h, VIOLET), np.full_like(h, 0.08), 0.035 + 0.17 * v ** 1.2)
    acc = rgb(VIOLET + 0.02 * np.sin((h - 0.55) * 20), np.clip(s * 1.1, 0, 1), np.clip(v * 1.05, 0, 1))
    return np.where(accent[..., None], acc, dark)
def emis(c):
    h, s, v = hsv(c)
    accent = (s > 0.25) & (h > 0.45) & (h < 0.7)
    return np.where(accent[..., None], rgb(np.full_like(h, VIOLET), np.clip(s * 1.1, 0, 1), v), 0)
for im in list(bpy.data.images):
    if 'BaseColor' in im.name: edit(im.name, base)
    if 'Emissive' in im.name: edit(im.name, emis)
# untextured slot (plain white in the source) -> the sole's charcoal
for m in bpy.data.materials:
    if m.use_nodes and not any(n.type == 'TEX_IMAGE' for n in m.node_tree.nodes):
        p = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if p: p.inputs['Base Color'].default_value = (0.03, 0.028, 0.034, 1); p.inputs['Roughness'].default_value = 0.6
bpy.data.objects.remove(bpy.data.objects['shoe_retopo_laces.001'], do_unlink=True)
o = bpy.data.objects['shoe_retopo_laces']
o.location = (0, 0, 0)
bpy.context.view_layer.update()
for im in bpy.data.images:
    if im.size[0] > 1024: im.scale(1024, 1024)
bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_yup=True, export_apply=True, export_image_format='WEBP')
import mathutils
vs = [v.co for v in o.data.vertices]
xs = [v.x for v in vs]; x0, x1 = min(xs), max(xs)
hi = lambda a, b: max(v.z for v in vs if a <= v.x <= b)
print('DONE', o.dimensions[:], 'x', x0, x1, 'height at -x end', hi(x0, x0 + 0.1 * (x1 - x0)), 'at +x end', hi(x1 - 0.1 * (x1 - x0), x1), 'zmin', min(v.z for v in vs), 'y', min(v.y for v in vs), max(v.y for v in vs))
