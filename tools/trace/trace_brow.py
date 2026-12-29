# brow centre line + thickness off the reference close-up (character's left brow, visible between fringe locks)
import numpy as np
from PIL import Image
im = np.asarray(Image.open('/root/.claude/uploads/67972085-f3a2-58a8-968a-5a2b60843958/16ccf6ab-image.jpg').convert('RGB')).astype(float)
S = 0.0818 / 194.0; FCX = 513.75
lum = im.mean(-1); sat = im.max(-1) - im.min(-1)
pts = []
for px in range(556, 700):
    col = slice(312, 348)
    dark = (lum[col, px] < 95) & (sat[col, px] < 60)
    ys = np.nonzero(dark)[0]
    if len(ys) == 0 or len(ys) > 9: continue
    w = (110 - lum[312 + ys, px]).clip(0)
    cy = 312 + (ys * w).sum() / w.sum()
    pts.append((px, cy, len(ys)))
pts = np.array(pts)
for p in pts[::6]: print(p)
# head-local
X = (pts[:, 0] - FCX) * S; Y = -0.03224 - (pts[:, 1] - 436) * S; T = pts[:, 2] * S
# fit cubic poly y(x) and thickness
cy = np.polyfit(X, Y, 3); ct = np.polyfit(X, T, 2)
xs = np.linspace(X.min(), X.max(), 9)
print('x0,x1', X.min(), X.max())
print('ctrl', [(round(x, 4), round(np.polyval(cy, x), 4), round(np.polyval(ct, x), 4)) for x in xs])
