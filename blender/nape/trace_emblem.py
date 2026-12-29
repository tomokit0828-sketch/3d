# Trace the user's nape-socket emblem (emblem_src.webp, flat green on white) into closed outlines for Blender.
#   python3 trace_emblem.py emblem_src.webp emblem.json
# Filled = green. Outlines come from skimage find_contours at the half level on a lightly blurred mask, then
# approximate_polygon (0.8 px); each loop gets its nesting depth (even = solid boundary, odd = hole) so Blender's
# even-odd curve fill rebuilds the cut-outs. Coordinates are centred and scaled so the emblem is 1 unit wide.
import sys, json, numpy as np
from PIL import Image
from scipy import ndimage
from skimage import measure
src, out = sys.argv[1], sys.argv[2]
im = np.asarray(Image.open(src).convert('RGB')).astype(float)
g = (im[..., 1] - 0.5 * (im[..., 0] + im[..., 2])) / 255.0            # greenness
m = ndimage.gaussian_filter((g > 0.35).astype(float), 1.0)
H, W = m.shape
loops = []
for c in measure.find_contours(np.pad(m, 2), 0.5):
    c = measure.approximate_polygon(c - 2, 0.8)
    if len(c) < 4: continue
    area = 0.5 * np.sum(c[:-1, 1] * c[1:, 0] - c[1:, 1] * c[:-1, 0])
    if abs(area) < 60: continue                                          # specks
    loops.append(c)
def inside(p, poly):
    y, x = p; n = 0
    for (y1, x1), (y2, x2) in zip(poly[:-1], poly[1:]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1): n += 1
    return n % 2 == 1
res = []
for i, c in enumerate(loops):
    depth = sum(inside(c[0], d) for j, d in enumerate(loops) if j != i)
    pts = [[(x - W / 2) / W, (H / 2 - y) / W] for y, x in c[:-1]]
    res.append({'depth': depth, 'pts': pts})
json.dump({'aspect': H / W, 'loops': res}, open(out, 'w'))
print('loops', len(res), 'points', sum(len(r['pts']) for r in res), 'depths', sorted(set(r['depth'] for r in res)))
