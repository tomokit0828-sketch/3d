# Trace the per-part silhouettes of the user's side view (ref_side.jpg) into outline polygons (image px) for build_schrodinger.py.
#   python3 trace_silhouette.py ref_side.jpg silhouette.json
import sys, json
import numpy as np
from PIL import Image
from skimage import measure
from scipy import ndimage
def area(p): q = np.roll(p, -1, 0); return abs((p[:, 0] * q[:, 1] - q[:, 0] * p[:, 1]).sum()) / 2
im = np.array(Image.open(sys.argv[1]).convert('L')).astype(int)
M = im < 235            # the same mask the build's silhouette check uses: no smoothing, so the outlines are exact
H, W = M.shape; yy, xx = np.mgrid[0:H, 0:W]
mag = M & (xx >= 388) & (xx < 482) & (yy >= 266)
parts = {
    'housing': M & (yy < 162) & (xx > 100) & (xx < 360),
    'receiver': M & (yy >= 158) & (xx >= 48) & (xx < 515) & ~mag,
    'buttpad': M & (xx >= 515),
    'magazine': mag,
    'lower': M & (yy >= 238) & (xx >= 186) & (xx < 412) & ~mag,
}
# Contours of the binary mask follow the pixel staircase, and that staircase became geometry ("pixelated" hole edges).
# Blur the mask by about one pixel and take the 0.5 level: a sub-pixel smooth curve that stays within half a pixel of
# the mask on straight edges and rounds the corners by about one pixel.
SIGMA, TOL = 1.0, 0.3
def soft(m): return ndimage.gaussian_filter(np.pad(m, 1).astype(float), SIGMA)
out = {}
for k, m in parts.items():
    lab, n = ndimage.label(m); sizes = ndimage.sum(m, lab, range(1, n + 1)); m = lab == (1 + int(np.argmax(sizes)))
    cs = measure.find_contours(soft(m), 0.5)
    polys = [measure.approximate_polygon(c, tolerance=TOL)[:-1, ::-1] - 1 for c in cs if len(c) > 20]
    polys.sort(key=lambda p: -area(p))
    outer, holes = polys[0], [p for p in polys[1:] if area(p) > 60]
    out[k] = {'outer': outer.round(1).tolist(), 'holes': [h.round(1).tolist() for h in holes], 'area_px': int(m.sum())}
    print(k, len(outer), 'pts', len(holes), 'holes', int(m.sum()), 'px')
# the whole outline as one polygon with holes: the clip prism that keeps every detail inside the side silhouette
lab, n = ndimage.label(M); cnt = np.bincount(lab.ravel()); big = np.isin(lab, [i for i in range(1, n + 1) if cnt[i] > 500])
print('whole-mask components kept', [int(cnt[i]) for i in range(1, n + 1) if cnt[i] > 500])
# every closed curve of the smoothed whole mask: outer ones (more ink inside than out) and holes, each hole under its outer
# level 0.35 sits ~0.4 px outside the parts' 0.5 level: no coplanar walls for the boolean
cs = [c - 1 for c in measure.find_contours(soft(big), 0.35) if len(c) > 20]
F = soft(big)
def _inside(c):
    q = measure.approximate_polygon(c + 1, tolerance=TOL); cy, cx = q[:, 0].mean(), q[:, 1].mean()
    return q
polys = [measure.approximate_polygon(c, tolerance=TOL)[:-1] for c in cs]
polys = [p for p in polys if area(p) > 60]
def signed(p): q = np.roll(p, -1, 0); return (p[:, 1] * q[:, 0] - q[:, 1] * p[:, 0]).sum() / 2
o_sign = np.sign(signed(max(polys, key=area)))   # the biggest curve is an outer one: its winding marks "outer"
outers = [p for p in polys if np.sign(signed(p)) == o_sign]; holes = [p for p in polys if np.sign(signed(p)) != o_sign]
xy = lambda p: [[float(x), float(y)] for y, x in p]
groups = []
for o in outers:
    hs = [h for h in holes if measure.points_in_poly(h[:1], o)[0]]
    groups.append({'outer': xy(o), 'holes': [xy(h) for h in hs]})
out['all'] = {'groups': groups}
print('all', len(groups), 'outer curves', sum(len(g['holes']) for g in groups), 'holes')
# muzzle and barrel ahead of the receiver: per-column top and bottom of the mask -> a turned (lathe) profile about the bore
cols = {}
for x in range(0, 48):
    ys = np.where(M[:, x] & (yy[:, x] > 170) & (yy[:, x] < 235))[0]
    if len(ys): cols[x] = (int(ys.min()), int(ys.max()))
cy = float(np.median([(a + b + 1) / 2 for a, b in cols.values()]))
out['muzzle'] = {'axis_y': cy, 'rings': [[x, (a + b + 1) / 2, (b + 1 - a) / 2] for x, (a, b) in sorted(cols.items())]}
print('muzzle', len(cols), 'columns, axis', cy, 'centre spread', round(float(np.std([(a + b + 1) / 2 for a, b in cols.values()])), 2))
out['mask_area'] = int(M.sum())
json.dump(out, open(sys.argv[2], 'w'))
