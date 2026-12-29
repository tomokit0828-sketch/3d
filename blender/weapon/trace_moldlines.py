# Trace the engraved panel lines (moulding) of the user's side view (ref_side.jpg): thin dark lines inside the gun.
#   python3 trace_moldlines.py ref_side.jpg moldlines.json [debug.png]
# Black-hat (closing minus image) keeps only features thinner than the structuring element, i.e. grooves, not panels.
import sys, json
import numpy as np
from PIL import Image
from scipy import ndimage
from skimage import measure, morphology
g = np.array(Image.open(sys.argv[1]).convert('L')).astype(float)
M = g < 235
inside = ndimage.binary_erosion(M, iterations=5)                       # not the outline itself
from skimage import feature
bh = ndimage.grey_closing(g, size=(7, 7)) - g                           # dark and thin: engraved lines
step = feature.canny(g, sigma=1.6, low_threshold=6, high_threshold=14)  # tone steps: one panel meeting another
lines = ((bh > 14) | ndimage.binary_dilation(step)) & inside
lines = morphology.remove_small_objects(lines, max_size=40)
sk = morphology.skeletonize(lines)
lab, n = ndimage.label(sk, structure=np.ones((3, 3)))
polys = []
for i in range(1, n + 1):
    ys, xs = np.nonzero(lab == i)
    if len(ys) < 18: continue
    # order the skeleton pixels into a path: start at an end (one neighbour), walk greedily
    pts = set(zip(ys.tolist(), xs.tolist()))
    nb = lambda p: [(p[0] + dy, p[1] + dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if (dy or dx) and (p[0] + dy, p[1] + dx) in pts]
    ends = [p for p in pts if len(nb(p)) == 1]
    while pts:
        cur = ends.pop() if ends and ends[-1] in pts else next(iter(pts))
        path = [cur]; pts.discard(cur)
        while True:
            nx = [q for q in nb(cur)]
            if not nx: break
            cur = min(nx, key=lambda q: abs(q[0] - path[-1][0]) + abs(q[1] - path[-1][1])); path.append(cur); pts.discard(cur)
        if len(path) >= 18:
            a = measure.approximate_polygon(np.array(path, float), tolerance=2.0)
            polys.append([[float(x), float(y)] for y, x in a])
# keep real panel lines only: long enough, not a little ring (screw heads), not on the polished magazine or on the
# highlights of the grip frame, which are reflections, not edges
def keep(p):
    a = np.array(p); L = np.linalg.norm(np.diff(a, axis=0), axis=1).sum(); ext = a.max(0) - a.min(0)
    mx, my = a.mean(0)
    if L < 30 or ext.max() < 22: return False
    if 380 <= mx <= 485 and my >= 262: return False                       # magazine shine
    if 228 <= mx <= 400 and my >= 246: return False                       # grip / lower-frame highlights
    if np.linalg.norm(a[0] - a[-1]) < 6 and ext.max() < 40: return False  # closed small loop
    d = np.diff(a, axis=0); ang = np.arctan2(d[:, 1], d[:, 0]); turn = np.abs((np.diff(ang) + np.pi) % (2 * np.pi) - np.pi).sum()
    if turn / L > 0.035: return False                                     # wiggly: shading, not a machined line
    return True
polys = [p for p in polys if keep(p)]
print(len(polys), 'mould lines,', sum(len(p) for p in polys), 'points')
json.dump({'lines': polys}, open(sys.argv[2], 'w'))
if len(sys.argv) > 3:
    from PIL import ImageDraw
    im = Image.open(sys.argv[1]).convert('RGB'); d = ImageDraw.Draw(im)
    for p in polys: d.line([tuple(q) for q in p], fill=(255, 0, 0), width=1)
    im.resize((im.width * 2, im.height * 2)).save(sys.argv[3])

# height mask for the bake: grooves 1.4 mm wide with a rounded V profile, drawn 8x supersampled in reference pixels.
# 1 ref px = 1.157 mm, so 1.4 mm = 1.2 px. White = groove bottom. Read by build_schrodinger.py (Blender) as an image texture.
from PIL import ImageDraw, ImageFilter
K = 8; W, H = g.shape[1], g.shape[0]
mask = Image.new('L', (W * K, H * K), 0); d = ImageDraw.Draw(mask)
for p in polys: d.line([(x * K + K / 2, y * K + K / 2) for x, y in p], fill=255, width=int(round(1.2 * K)), joint='curve')
mask = mask.filter(ImageFilter.GaussianBlur(K * 0.45))
mask.save(sys.argv[2].replace('.json', '_mask.png'))
print('mask', mask.size)
