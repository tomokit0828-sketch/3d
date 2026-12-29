import numpy as np
from PIL import Image, ImageFilter
src = Image.open('/home/user/character/assets/ref_sheet2.webp').convert('RGB')
A = np.asarray(src).astype(np.float32); H, W, _ = A.shape
M = np.zeros((H, W), bool)
def box(x0, x1, y0, y1): M[y0:y1, x0:x1] = True
# side view: sleeve + cuff, then the hand hanging over the thigh
box(572, 705, 380, 510); box(580, 640, 500, 568)
# front / back views: the cuffs beside the waist
box(30, 140, 400, 516); box(332, 440, 400, 516)
box(770, 862, 400, 516); box(1058, 1130, 400, 516)
out = A.copy()
for x in range(W):
    col = M[:, x]
    if not col.any(): continue
    ys = np.nonzero(col)[0]
    # contiguous runs
    runs = np.split(ys, np.nonzero(np.diff(ys) > 1)[0] + 1)
    for r in runs:
        y0, y1 = r[0], r[-1]
        L = y1 - y0 + 1
        for k, y in enumerate(range(y0, y1 + 1)):
            sy = y1 + 1 + (L - k) % max(1, min(L, H - y1 - 2))   # mirror of the fabric just below the masked run
            out[y, x] = A[min(H - 1, sy), x]
# feather: blur the filled area's border into the original
m = Image.fromarray((M * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(4))
a = np.asarray(m).astype(np.float32)[..., None] / 255
fill = Image.fromarray(out.clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))
res = A * (1 - a) + np.asarray(fill).astype(np.float32) * a
Image.fromarray(res.clip(0, 255).astype(np.uint8)).save('/home/user/character/assets/pants_tex.webp', quality=92)
im = Image.fromarray(res.clip(0, 255).astype(np.uint8))
S = Image.new('RGB', (1100, 300)); S.paste(im.crop((0, 380, 460, 680)), (0, 0)); S.paste(im.crop((500, 380, 740, 680)), (460, 0)); S.paste(im.crop((760, 380, 1160, 680)), (700, 0))
S.save('/tmp/claude-0/s/486377581251/scratchpad/ptex/check.png')
