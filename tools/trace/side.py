import numpy as np
from PIL import Image
def load(p, box=None):
    I = Image.open(p).convert('RGB')
    if box: I = I.crop(box)
    im = np.asarray(I).astype(int); r, g, b = im[..., 0], im[..., 1], im[..., 2]
    hair = (r > 60) & (r - g > 45) & (g < 120)
    green = (g > r + 15) & (g > b) & (g > 90)
    ys, xs = np.nonzero(green)
    return hair, (xs.mean(), ys.mean())
RB = (690, 100, 1003, 440)
Ah, ai = load('/home/user/character/assets/ref_sheet.jpg', RB)
Bh, bi = load('s1.png')
rec, mec = 88.0, 116.0
print('iris', ai, bi)
for yec in np.arange(-2.0, 1.6, 0.1):
    ra = int(round(ai[1] + yec * rec)); rb = int(round(bi[1] + yec * mec))
    a = np.nonzero(Ah[ra])[0] if 0 <= ra < Ah.shape[0] else []
    b = np.nonzero(Bh[rb])[0] if 0 <= rb < Bh.shape[0] else []
    if len(a) < 4 or len(b) < 4: print(round(yec, 2), len(a), len(b)); continue
    fa = (a.min() - ai[0]) / rec; ba = (a.max() - ai[0]) / rec
    fb = (b.min() - bi[0]) / mec; bb = (b.max() - bi[0]) / mec
    print(round(yec, 2), 'front', round(fa, 3), round(fb, 3), 'back', round(ba, 3), round(bb, 3))
