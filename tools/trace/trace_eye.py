# Trace the eye straight off the reference close-up (16ccf6ab, character's left eye = image right).
# Outputs: eye outline (upper/lower curves) + iris, the eyeball texture (reference pixels) and the lash/crease decal.
import json, numpy as np
from PIL import Image
from scipy import ndimage as nd
SRC = '/root/.claude/uploads/67972085-f3a2-58a8-968a-5a2b60843958/16ccf6ab-image.jpg'
OUT = '/home/user/character/assets/trace/'
im = np.asarray(Image.open(SRC).convert('RGB')).astype(float)
H0, W0, _ = im.shape
# reference px <-> head-local metres: iris centre (610,436) = eyeball centre, eye->chin 194 px = 0.0818 m, face centre x 513.75
S = 0.0818 / 194.0
FCX, EYPX = 513.75, 436.0
EYE_BALL_Y = -0.03224
EC = (0.0475, -0.0335)                      # EYE_C (eye-local origin)
def px2loc(px, py): return ((px - FCX) * S - EC[0], EYE_BALL_Y - (py - EYPX) * S - EC[1])
def loc2px(ex, ey): return ((ex + EC[0]) / S + FCX, EYPX - (ey + EC[1] - EYE_BALL_Y) / S)
def sample(px, py):
    return np.stack([nd.map_coordinates(im[:, :, c], [py, px], order=1, mode='nearest') for c in range(3)], -1)

# ---- segmentation in the eye box
x0, x1, y0, y1 = 552, 698, 352, 482
B = im[y0:y1, x0:x1]
r, g, b = B[..., 0], B[..., 1], B[..., 2]
lum = 0.3 * r + 0.59 * g + 0.11 * b
skin = (r - b > 9) & (lum > 120)
lash = lum < 70
cand = (((r - b) < 6) & (lum > 115)) | ((g > r + 6) & (lum > 60))     # white of the eye / iris
lab, n = nd.label(cand)
cy, cx = 436 - y0, 610 - x0
# the component under the iris centre (search a few px around it: the pupil itself is dark)
best = 0
for dy in range(0, 30):
    if lab[cy + dy, cx]: best = lab[cy + dy, cx]; break
op = lab == best
op = nd.binary_closing(op, iterations=2)
# per column: everything between the top and the bottom of the region (pupil and highlights included)
op2 = np.zeros_like(op)
for c in np.nonzero(op.any(0))[0]:
    ys = np.nonzero(op[:, c])[0]; op2[ys.min():ys.max() + 1, c] = True
op = op2
# upward to the black lash band (pure black, max channel < 22): the dark upper iris and pupil belong to the opening
blk = B.max(-1) < 22
for c in np.nonzero(op.any(0))[0]:
    ys = np.nonzero(op[:, c])[0]; y = ys.min()
    while y > 0 and not blk[y - 1, c] and not skin[y - 1, c]: y -= 1
    op[y:ys.max() + 1, c] = True
cols = np.nonzero(op.any(0))[0]
up, lo = [], []
for c in cols:
    ys = np.nonzero(op[:, c])[0]
    up.append(px2loc(c + x0, ys.min() + y0 - 0.5)); lo.append(px2loc(c + x0, ys.max() + y0 + 0.5))
up, lo = np.array(up), np.array(lo)
inner, outer = up[0].copy(), up[-1].copy()
inner[1] = (up[0, 1] + lo[0, 1]) / 2; outer[1] = (up[-1, 1] + lo[-1, 1]) / 2
def fit_bez(P, A, D):
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]; t = d / d[-1]
    b0, b1, b2, b3 = (1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t * t, t ** 3
    R = P - np.outer(b0, A) - np.outer(b3, D)
    M = np.stack([b1, b2], 1); sol, *_ = np.linalg.lstsq(M, R, rcond=None)
    return [A.tolist(), sol[0].tolist(), sol[1].tolist(), D.tolist()]
UP = fit_bez(np.vstack([inner, up, outer]), inner, outer)
LO = fit_bez(np.vstack([inner, lo, outer]), inner, outer)
# iris: green pixels (+ the dark pupil inside) -> horizontal extent and bottom; top is hidden by the lash
gre = (g > r + 6) & op
xs = np.nonzero(gre.any(0))[0]; ys = np.nonzero(gre.any(1))[0]
ix0, ix1, iyb = xs.min() + x0, xs.max() + x0, ys.max() + y0
icx, irx = (ix0 + ix1) / 2, (ix1 - ix0) / 2
iry = irx * 1.18
icy = iyb - iry
ic = px2loc(icx, icy)
IRIS = {'x': ic[0], 'y': ic[1], 'rx': irx * S, 'ry': iry * S}
allp = np.vstack([up, lo])
pad = 0.003
RECT = {'x0': float(allp[:, 0].min() - pad), 'x1': float(allp[:, 0].max() + pad), 'y0': float(allp[:, 1].min() - pad), 'y1': float(allp[:, 1].max() + pad)}

# ---- eyeball texture in RECT space: reference pixels; texels under the lids repeat the nearest opening row
TW = 640; TH = int(round(TW * (RECT['y1'] - RECT['y0']) / (RECT['x1'] - RECT['x0'])))
u = (np.arange(TW) + 0.5) / TW; v = (np.arange(TH) + 0.5) / TH
EX = RECT['x0'] + u[None, :] * (RECT['x1'] - RECT['x0']); EY = RECT['y1'] - v[:, None] * (RECT['y1'] - RECT['y0'])
EX = np.broadcast_to(EX, (TH, TW)); EY = np.broadcast_to(EY, (TH, TW))
PX, PY = loc2px(EX, EY)
# clamp into the opening per column (eyeball parts under the lids keep the colour at the lid line)
opf = np.zeros((H0, W0), bool); opf[y0:y1, x0:x1] = op
opi = nd.binary_erosion(opf, iterations=2)
PXi = np.clip(np.round(PX).astype(int), 0, W0 - 1)
for j in range(TW):
    c = PXi[0, j]; ys = np.nonzero(opi[:, c])[0]
    if len(ys) == 0:
        okc = np.nonzero(opi.any(0))[0]; cc = okc[np.argmin(np.abs(okc - c))]; ys = np.nonzero(opi[:, cc])[0]
        PX[:, j] = cc
    PY[:, j] = np.clip(PY[:, j], ys.min(), ys.max())
ball = sample(PX, PY)
Image.fromarray(np.clip(ball, 0, 255).astype(np.uint8)).save(OUT + 'eye_ball.webp', quality=92)

# ---- lash / crease / lower lash decal around the eye (outside the opening), alpha unmixed against the skin
LR = {'x0': RECT['x0'] - 0.004, 'x1': RECT['x1'] + 0.010, 'y0': RECT['y0'] - 0.004, 'y1': RECT['y1'] + 0.012}
DW = 512; DH = int(round(DW * (LR['y1'] - LR['y0']) / (LR['x1'] - LR['x0'])))
u = (np.arange(DW) + 0.5) / DW; v = (np.arange(DH) + 0.5) / DH
EX = np.broadcast_to(LR['x0'] + u[None, :] * (LR['x1'] - LR['x0']), (DH, DW)); EY = np.broadcast_to(LR['y1'] - v[:, None] * (LR['y1'] - LR['y0']), (DH, DW))
PX, PY = loc2px(EX, EY)
col = sample(PX, PY)
skin_c = np.median(B[skin], 0)
L = 0.3 * col[..., 0] + 0.59 * col[..., 1] + 0.11 * col[..., 2]; Ls = 0.3 * skin_c[0] + 0.59 * skin_c[1] + 0.11 * skin_c[2]
a = np.clip((Ls - L) / (Ls - 15) * 1.25 - 0.08, 0, 1)
inop = nd.map_coordinates(opf.astype(float), [PY, PX], order=1) > 0.5
a[inop] = 0
# hair in the corner (magenta) is not part of the eye
mag = ((col[..., 0] > 110) & (col[..., 2] > col[..., 1] + 30)) | (PX > 683); a[mag] = 0   # hair at the temple is not part of the eye
# clean-up: teeth / a vertical streak hanging from the lash band into the opening (pupil and reflection pixels),
# the temple hair's shadow beside the outer corner, and stray specks
near = nd.binary_dilation(inop, iterations=10) & ~inop
solid = nd.binary_opening(a > 0.35, structure=np.ones((1, 9)))
a[near & ~solid] = 0
UU, VV = np.meshgrid(u, v)
a[(UU > 0.835) & (VV > 0.3)] = 0
a[(UU > 0.88) & ((VV < 0.16) | (VV > 0.27))] = 0
a[(UU < 0.16) & (VV < 0.1)] = 0
lab, n = nd.label(a > 0.05)
if n:
    sz = nd.sum(np.ones_like(a), lab, range(1, n + 1))
    a[np.isin(lab, np.nonzero(sz < 150)[0] + 1)] = 0
# the reference lash band overlaps the eyeball's rim; extend it into the opening along the boundary (deeper toward the
# outer corner) so the decal also hides the socket rim that perspective uncovers on the model
dist, (iy, ix) = nd.distance_transform_edt(inop, return_indices=True)
UUg = np.broadcast_to(u[None, :], inop.shape)
dk = 6 + 24 * np.clip((UUg - 0.35) / 0.5, 0, 1)
src_a = a[iy, ix]
ext = inop & (src_a > 0.5) & (dist < dk + 6)
fade = np.clip((dk + 6 - dist) / 6, 0, 1)
col = np.where(ext[..., None], col[iy, ix], col)
a = np.where(ext, np.maximum(a, fade), a)
rgb = (col - (1 - a[..., None]) * skin_c) / np.maximum(a[..., None], 1e-3)
rgb = np.where(a[..., None] > 0.02, rgb, col)
rgba = np.dstack([np.clip(rgb, 0, 255), a * 255]).astype(np.uint8)
Image.fromarray(rgba, 'RGBA').save(OUT + 'eye_lash.webp', lossless=True)
r6 = lambda v: round(float(v), 6)
T = {'source': '16ccf6ab reference close-up, traced', 'upper': [[r6(x), r6(y)] for x, y in UP], 'lower': [[r6(x), r6(y)] for x, y in LO],
     'iris': {k: r6(v) for k, v in IRIS.items()}, 'rect': {k: r6(v) for k, v in RECT.items()}, 'lashRect': {k: r6(v) for k, v in LR.items()}}
open('/home/user/character/src/eyeTrace.js', 'w').write('// Generated by trace_eye.py: the eye traced off the reference close-up (eye-local metres, character\'s left eye).\nexport const TRACE = ' + json.dumps(T) + ';\n')
print(json.dumps(T, indent=1)); print('ball', TW, TH, 'lash', DW, DH)
# debug overlay
dbg = Image.fromarray(B.astype(np.uint8)).resize(((x1 - x0) * 4, (y1 - y0) * 4))
from PIL import ImageDraw
d = ImageDraw.Draw(dbg)
def bz(Pc, t): P = np.array(Pc); return ((1 - t) ** 3)[:, None] * P[0] + (3 * (1 - t) ** 2 * t)[:, None] * P[1] + (3 * (1 - t) * t * t)[:, None] * P[2] + (t ** 3)[:, None] * P[3]
tt = np.linspace(0, 1, 60)
for Pc, cl in [(UP, (255, 0, 0)), (LO, (0, 255, 255))]:
    q = bz(Pc, tt); pp = [((loc2px(x, y)[0] - x0) * 4, (loc2px(x, y)[1] - y0) * 4) for x, y in q]; d.line(pp, fill=cl, width=2)
cxp, cyp = loc2px(IRIS['x'], IRIS['y']); d.ellipse([((cxp - x0) - irx) * 4, ((cyp - y0) - iry) * 4, ((cxp - x0) + irx) * 4, ((cyp - y0) + iry) * 4], outline=(255, 255, 0), width=2)
dbg.save('/tmp/claude-0/s/486377581251/scratchpad/trace_dbg.png')
