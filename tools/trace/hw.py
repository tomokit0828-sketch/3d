import numpy as np, sys, json
from PIL import Image
def m(p):
  im=np.asarray(Image.open(p).convert('RGB').resize((1024,1024))).astype(int); r,g,b=im[...,0],im[...,1],im[...,2]
  return (r>60)&(r-g>45)&(g<120)
A=m('/root/.claude/uploads/67972085-f3a2-58a8-968a-5a2b60843958/16ccf6ab-image.jpg'); B=m('mref.png')
out=[]
for py in range(40,660,20):
  a=np.nonzero(A[py])[0]; b=np.nonzero(B[py])[0]
  y=-0.03224-(py-436)*0.0818/194
  if len(a)<6 or len(b)<6: print(py, round(y,4), len(a), len(b)); continue
  ha=(a.max()-a.min())/2; hb=(b.max()-b.min())/2
  print(py, round(y,4), a.min(), a.max(), b.min(), b.max(), 'ratio', round(ha/hb,3))
