# Supplied RTFKT "ANGEL" skin vial -> assets for the viewer: colours converted to the character's current sneakers
# (black leather + glowing violet swoosh): white/grey shell -> matte black, gold caps -> dark gunmetal,
# blue liquid -> violet (emission too). Scaled to 14 cm tall, exported as GLB (WEBP textures).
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
def edit(name, fn):
    im = bpy.data.images[name]; W, H = im.size
    px = np.array(im.pixels[:], dtype=np.float32).reshape(H, W, 4)
    px[..., :3] = fn(px[..., :3]); im.pixels[:] = px.ravel(); im.update()
VIOLET = 0.775   # hue of the sneaker swoosh (#a62bff)
def shell(c):
    h, s, v = hsv(c)
    gold = (s > 0.2) & (h > 0.06) & (h < 0.2)
    nv = np.where(gold, 0.10 + 0.12 * v, 0.045 + 0.13 * v)          # leather black / gunmetal
    ns = np.where(gold, 0.18, 0.06)
    return rgb(np.full_like(h, VIOLET), ns, nv)
def liquid(c):
    h, s, v = hsv(c)
    blue = s > 0.15
    return np.where(blue[..., None], rgb(VIOLET + 0.03 * np.sin((h - 0.53) * 12), np.clip(s * 1.05, 0, 1), v), c)
edit('skin_vial_LP_angel_Bake1_PBR StoA_Diffuse', shell)
edit('skin_vial_LP_angel_glass_Bake1_PBR_Diffuse', liquid)
edit('skin_vial_LP_angel_glass_Bake1_PBR_Emission', liquid)
o = bpy.data.objects['skin_vial_LP_angel']
s = 0.14 / o.dimensions.z
o.scale = tuple(x * s for x in o.scale)
bpy.context.view_layer.update()
for im in bpy.data.images:
    if im.size[0] > 1024: im.scale(1024, 1024)
bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_yup=True, export_apply=True, export_image_format='WEBP')
print('DONE', out, o.dimensions[:])
