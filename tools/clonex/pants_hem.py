# Paint the sneakers out of the bottom of the pants texture (assets/pants_tex.webp, made by pants_tex.py from the
# reference sheet). The sheet's shoes sit under the trouser hems, and the 3D hem reaches a little lower than the
# drawn one, so the shoe's purple side logo and laces were printed onto the cloth. Below each view's hem line the
# fabric just above it is mirrored down (with a soft seam), so the hem shows plain black cloth.
import sys
import numpy as np
from PIL import Image, ImageFilter
P = sys.argv[1] if len(sys.argv) > 1 else '/home/user/character/assets/pants_tex.webp'
A = np.asarray(Image.open(P).convert('RGB')).astype(np.float32); H, W, _ = A.shape
cut = np.full(W, H, np.int32)               # first masked row per column
def span(x0, x1, y): cut[x0:x1] = np.minimum(cut[x0:x1], y)
span(40, 440, 898)                          # front view: both hems
span(500, 760, 932)                         # side view: back of the hem
span(500, 612, 878)                         # side view: front, where the laces and tongue rise over the cloth
span(612, 640, 905)
span(780, 1150, 928)                        # back view
# smooth the steps between spans so the mirrored seam is a slope, not a block edge
c = cut.astype(np.float32); inside = c < H
k = np.ones(31) / 31
cs = np.convolve(np.where(inside, c, 0), k, 'same') / np.maximum(np.convolve(inside.astype(np.float32), k, 'same'), 1e-6)
cut = np.where(inside, np.minimum(cut, np.round(cs)).astype(np.int32), H)
out = A.copy()
for x in range(W):
    y0 = cut[x]
    if y0 >= H: continue
    for y in range(y0, H):
        sy = max(0, 2 * y0 - y - 1)         # reflect about the cut
        sy = max(sy, y0 - 60) if y - y0 < 60 else y0 - 60 + (y - y0) % 60
        out[y, x] = A[sy, x] * 0.92
M = np.zeros((H, W), np.uint8)
for x in range(W):
    if cut[x] < H: M[cut[x]:, x] = 255
m = np.asarray(Image.fromarray(M).filter(ImageFilter.GaussianBlur(3))).astype(np.float32)[..., None] / 255
m = np.maximum(m, M[..., None] / 255.0)
res = A * (1 - m) + out * m
Image.fromarray(res.clip(0, 255).astype(np.uint8)).save(P, quality=92)
print('ok', P)
