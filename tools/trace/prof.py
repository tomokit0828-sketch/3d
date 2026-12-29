import numpy as np
from PIL import Image
def outline(path, box, flip=False):
    I = Image.open(path).convert('RGB')
    if flip: I = I.transpose(0)
    im = np.asarray(I).astype(int)
    x0,y0,x1,y1 = box; B = im[y0:y1, x0:x1]; r,g,b = B[...,0],B[...,1],B[...,2]
    lum = (r+g+b)/3
    skin = (lum > 120) & (r >= g) & (np.abs(r - b) < 60)
    green = (g > r + 15) & (g > b)
    ys, xs = np.nonzero(green); ic = (xs.mean(), ys.mean())
    rows = {}
    for y in range(B.shape[0]):
        s = np.nonzero(skin[y])[0]
        if len(s): rows[y] = s.max()
    return ic, rows
import sys
