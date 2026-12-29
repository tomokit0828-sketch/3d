# Trace the mouth off the reference close-up (16ccf6ab): RGBA decal, alpha unmixed against the local skin colour.
import numpy as np
from PIL import Image
from scipy import ndimage as nd
SRC = '/root/.claude/uploads/67972085-f3a2-58a8-968a-5a2b60843958/16ccf6ab-image.jpg'
im = np.asarray(Image.open(SRC).convert('RGB')).astype(float)
S = 0.0818 / 194.0; FCX = 513.75; MY = 556.0          # px per metre (unscaled head-local), face centre x, mouth line y
W_M, H_M = 0.031, 0.0115                               # decal size, unscaled metres
x0, x1 = FCX - W_M / 2 / S, FCX + W_M / 2 / S; y0, y1 = MY - H_M / 2 / S, MY + H_M / 2 / S
# local skin: normalized convolution with the mouth band masked out
X0, X1, Y0, Y1 = int(x0) - 40, int(x1) + 40, int(y0) - 40, int(y1) + 40
B = im[Y0:Y1, X0:X1]
yy, xx = np.mgrid[Y0:Y1, X0:X1]
feat = (np.abs(yy - MY) < 13) & (np.abs(xx - FCX) < 36)
msk = (~feat).astype(float)
skin = np.stack([nd.gaussian_filter(B[..., c] * msk, 9) / np.maximum(nd.gaussian_filter(msk, 9), 1e-3) for c in range(3)], -1)
DW = 384; DH = int(round(DW * H_M / W_M))
u = (np.arange(DW) + 0.5) / DW; v = (np.arange(DH) + 0.5) / DH
PX = np.broadcast_to(x0 + u[None, :] * (x1 - x0), (DH, DW)); PY = np.broadcast_to(y0 + v[:, None] * (y1 - y0), (DH, DW))
def samp(A, px, py):
    return np.stack([nd.map_coordinates(A[..., c], [py - Y0, px - X0], order=1) for c in range(3)], -1)
col = samp(B, PX, PY); sk = samp(skin, PX, PY)
# symmetrize about the face centre (the reference head is turned a hair): average with the mirrored image, relative to local skin
SKM = np.array([248., 228., 220.])          # model skin (head.js SKIN): the decal carries the reference's colour *ratio* to its skin
d = SKM * col / sk - SKM
d = (d + d[:, ::-1]) / 2
# the light parts (lower-lip sheen, philtrum light) come from the render's key light: keep them faint, lighting adds its own
lum_d = d.mean(-1, keepdims=True)
d = np.where(lum_d > 0, d * 0.4, d)
d[:DH // 2 - 6] = np.where(lum_d[:DH // 2 - 6] > 0, 0, d[:DH // 2 - 6])
D = np.linalg.norm(d, axis=-1)
a = np.clip((D - 7.0) / 70.0, 0, 1) ** 0.85
skc = SKM
c = skc + d
rgb = (c - (1 - a[..., None]) * skc) / np.maximum(a[..., None], 1e-3)
rgb = np.where(a[..., None] > 0.02, rgb, c)
# fade at the decal border
fx = np.minimum(u, 1 - u)[None, :]; fy = np.minimum(v, 1 - v)[:, None]
a = a * np.clip(fx / 0.08, 0, 1) * np.clip(fy / 0.12, 0, 1)
out = np.dstack([np.clip(rgb, 0, 255), a * 255]).astype(np.uint8)
Image.fromarray(out, 'RGBA').save('/home/user/character/assets/trace/mouth.webp', lossless=True)
print(DW, DH, a.max(), skc)
# preview over grey
pv = Image.fromarray(out, 'RGBA'); bg = Image.new('RGBA', pv.size, tuple(int(x) for x in skc) + (255,)); bg.alpha_composite(pv); bg.resize((DW * 2, DH * 2)).save('/tmp/claude-0/s/486377581251/scratchpad/mouth_pv.png')
