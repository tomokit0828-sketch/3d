import bpy, numpy as np, colorsys, sys
out = sys.argv[sys.argv.index('--') + 1]
sc = bpy.context.scene
# 1. the supplied short hair (Shape Up) is kept as an alternative to the character's own bob (hidden in the viewer)
arm = bpy.data.objects['Genesis8_1Male']
keep = [o for o in bpy.data.objects if o.type == 'MESH' and o.parent == arm]
# 2. height: scale the whole rig so the top of the skull is at 1.665 m (the bob adds the rest up to 1.70 m)
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
h = bpy.data.objects['CloneX_HeadGeo'].evaluated_get(dg)
top = max((h.matrix_world @ v.co).z for v in h.data.vertices)
foot = min(min((o.evaluated_get(dg).matrix_world @ v.co).z for v in o.evaluated_get(dg).data.vertices) for o in keep)
print('TOP', top, 'FOOT', foot)
s = 1.665 / (top - foot)
arm.scale = tuple(x * s for x in arm.scale)
arm.location.z -= foot * s
# 2b. clothes box-modelled over the turnaround sheet, skinned to this armature (tools/clonex/blclothes.py)
bpy.context.view_layer.update()
exec(open('/home/user/character/tools/clonex/blclothes.py').read())
keep = [o for o in bpy.data.objects if o.type == 'MESH' and o.parent == arm]
# 2c. the head mesh runs down onto the collarbones; outside the neck that skin pokes through the jacket's shoulders
import bmesh as _bm
_hg = bpy.data.objects['CloneX_HeadGeo']; _nz = (arm.matrix_world @ arm.data.bones['neckLower'].head_local).z
_b = _bm.new(); _b.from_mesh(_hg.data); _W = _hg.matrix_world
_cut = [f for f in _b.faces if all(((_W @ v.co).z < _nz + 0.015 and abs((_W @ v.co).x) > 0.062) for v in f.verts)]
_b.free(); print('NECKCUT skipped (body kept as supplied)', len(_cut))
# 3. green eyes: hue-shift the saturated iris pixels of the eye texture, keep their value pattern
def rgb2hsv(a):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx = a[..., :3].max(-1); mn = a[..., :3].min(-1); d = mx - mn + 1e-9
    hh = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) / 6
    return hh, np.where(mx > 0, (mx - mn) / (mx + 1e-9), 0), mx
def hsv2rgb(hh, ss, vv):
    i = np.floor(hh * 6) % 6; f = hh * 6 - np.floor(hh * 6)
    p = vv * (1 - ss); q = vv * (1 - f * ss); t = vv * (1 - (1 - f) * ss)
    r = np.choose(i.astype(int), [vv, q, p, p, t, vv]); g = np.choose(i.astype(int), [t, vv, vv, q, p, p]); b = np.choose(i.astype(int), [p, p, t, vv, vv, q])
    return np.stack([r, g, b], -1)
img = bpy.data.images['M_PNKBLU_D']
W, H = img.size
px = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)
hh, ss, vv = rgb2hsv(px)
m = ss > 0.12
# map the pink->blue gradient onto light->deep green (reference eye: #6fc28a .. #2f7a4e)
nh = np.full_like(hh, 0.39) + 0.04 * np.sin(hh * 2 * np.pi)
rgb = hsv2rgb(nh, np.clip(ss * 0.72, 0, 1), vv * 0.9)   # softer grey-green, as the turnaround sheet
px[..., :3] = np.where(m[..., None], rgb, px[..., :3])
# 3a. repaint the iris as the sheet's eye: grey-green, dark upper half, black pupil, two white catch-lights.
# Iris on this 1024 texture (top-down px): centre (489, 534), radii 120 x 160.
yy, xx = np.mgrid[0:H, 0:W]; yt = (H - 1 - yy)
ex, ey = (xx - 489) / 120.0, (yt - 534) / 160.0
rr = np.hypot(ex, ey)
iris = rr < 1.0
def mix(a, b, t): t = np.clip(t, 0, 1)[..., None]; return a * (1 - t) + b * t
top, mid, bot = np.array([0.10, 0.16, 0.14]), np.array([0.27, 0.42, 0.34]), np.array([0.55, 0.74, 0.60])
col = mix(mix(top, mid, (ey + 0.9) / 0.9), bot, ey / 0.85)                 # dark at the top lid, light below
streak = 0.06 * np.sin(np.arctan2(ey, ex) * 23) * np.clip(rr - 0.35, 0, 1)   # radial fibres
col = col * (1 + streak[..., None])
col = mix(col, np.array([0.05, 0.08, 0.07]), (rr - 0.86) / 0.14)            # dark limbal ring
pupil = np.hypot(ex / 0.42, (ey + 0.02) / 0.46)
col = mix(col, np.array([0.02, 0.03, 0.03]), (1.08 - pupil) / 0.12)          # pupil, soft edge
hl1 = np.hypot((ex + 0.34) / 0.33, (ey + 0.36) / 0.30)                       # big catch-light, upper left
hl2 = np.hypot((ex - 0.32) / 0.14, (ey - 0.30) / 0.12)                       # small one, lower right
col = mix(col, np.array([1.0, 1.0, 1.0]), (1.0 - hl1) / 0.18)
col = mix(col, np.array([0.95, 0.98, 0.96]), (1.0 - hl2) / 0.25)
edge = np.clip((1.0 - rr) / 0.03, 0, 1)[..., None]
px[..., :3] = np.where(iris[..., None], col * edge + px[..., :3] * (1 - edge), px[..., :3])
img.pixels[:] = px.ravel()
img.update()
# 3c. eyelashes: the supplied flutter lashes stick out as long spikes; the sheet shows a thick upper liner with a short
# wing, so everything beyond the eyeball radius is pulled in to ~40% of its length (geometry, rest pose)
eyes = bpy.data.objects['Clonex_Eyes']; lash = bpy.data.objects['M_Flutter_Eyelashes_Geo']
EV = np.array([tuple(eyes.matrix_world @ v.co) for v in eyes.data.vertices])
EC = []
for sgn in (1, -1):
    e = EV[EV[:, 0] * sgn > 0]; c = (e.min(0) + e.max(0)) / 2; EC.append((c, (e.max(0)[0] - e.min(0)[0]) / 2))
LW = lash.matrix_world; LWi = LW.inverted()
from mathutils import Vector as _V
def _pull(co):
    p = np.array(tuple(LW @ co)); c, r = min(EC, key=lambda t: np.linalg.norm(p - t[0]))
    d = p - c; n = np.linalg.norm(d); R = r * 1.02
    return co if n <= R else LWi @ _V(tuple(c + d * ((R + (n - R) * 0.55) / n)))
_base = [v.co.copy() for v in lash.data.vertices]
_off = [_pull(c) - c for c in _base]          # the pull is taken in the open (rest) shape ...
for v, o in zip(lash.data.vertices, _off): v.co = v.co + o
if lash.data.shape_keys:                     # ... and every key keeps its own motion (blink closes the lashes as designed)
    for kb in lash.data.shape_keys.key_blocks:
        for d, o in zip(kb.data, _off): d.co = d.co + o
# 3b. no blush: on the face part of the head texture, pull the cheek reds back to the skin tone (shading kept)
img = bpy.data.images['F_Cute_Human_Light_D']
W, H = img.size
px = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)
yy, xx = np.mgrid[0:H, 0:W]
ytd = (H - 1 - yy) / H; xn = xx / W                       # top-down UV
skin = np.median(px[(ytd > 0.15) & (ytd < 0.25) & (xn > 0.4) & (xn < 0.6)][:, :3], axis=0)
# the two blush ellipses (cheeks under the eyes; the mouth below them is left as it is)
ell = lambda cx: np.clip(3.0 - 3.0 * np.sqrt(((xn - cx) / 0.095) ** 2 + ((ytd - 0.372) / 0.062) ** 2), 0, 1)
region = np.maximum(ell(0.405), ell(0.596))
notlash = np.clip((px[..., :3].max(-1) - 0.3) / 0.25, 0, 1) ** 2
mask = region * notlash
px[..., :3] = px[..., :3] * (1 - mask[..., None]) + skin[None, None, :] * mask[..., None]
img.pixels[:] = px.ravel(); img.update()
print('BLUSH removed px', int((mask > 0.5).sum()), 'skin', skin)
# 4. keep textures web-sized
for im in bpy.data.images:
    if im.size[0] > 2048 or im.size[1] > 2048:
        im.scale(min(2048, im.size[0]), min(2048, im.size[1]))
# 5. export
bpy.ops.object.select_all(action='DESELECT')
arm.select_set(True)
for o in keep: o.select_set(True); print('EXPORT', o.name)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_skins=True, export_morph=True,
    export_morph_normal=False, export_animations=False, export_yup=True, export_apply=False, export_image_format='WEBP' if 'WEBP' in [e.identifier for e in bpy.ops.export_scene.gltf.get_rna_type().properties['export_image_format'].enum_items] else 'JPEG')
print('DONE', out, s)
