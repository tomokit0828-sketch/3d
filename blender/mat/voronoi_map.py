# Periodic Voronoi lattice (distance to the nearest cell edge) for the AR-7 lattice parts:
#   python3 blender/mat/voronoi_map.py <outdir>  -> vor_a.png (strut mask), vor_h.png (rounded strut height), 1024^2 16-bit
# Blender's Voronoi node is not periodic (and on a 4D torus mapping its cells bulge), so the cell pattern is computed here
# from a jittered 18x18 seed grid with wrapped copies; the maps then feed Blender materials like the others.
import sys, os, numpy as np
from PIL import Image
from scipy.spatial import cKDTree
out = sys.argv[1]; N, S, W = 18, 1024, 0.15
rng = np.random.default_rng(7); g = (np.stack(np.meshgrid(np.arange(N), np.arange(N)), -1).reshape(-1, 2) + 0.5 + (rng.random((N * N, 2)) - 0.5) * 0.85) / N
seeds = np.concatenate([g + [dx, dy] for dx in (-1, 0, 1) for dy in (-1, 0, 1)])
t = (np.arange(S) + 0.5) / S; P = np.stack(np.meshgrid(t, t), -1).reshape(-1, 2)
d, i = cKDTree(seeds).query(P, k=2)
a, b = seeds[i[:, 0]], seeds[i[:, 1]]                       # exact distance to the bisector between the two nearest seeds
e = np.abs(np.einsum('ij,ij->i', P - (a + b) / 2, (b - a) / np.linalg.norm(b - a, axis=1, keepdims=True))) * N
e = e.reshape(S, S)
sm = lambda e0, e1, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - e0) / (e1 - e0), 0, 1))
mask = 1 - sm(W - 0.012, W + 0.012, e); tt = np.clip(1 - e / W, 0, 1); h = np.sqrt(tt * (2 - tt))
for n, a_ in (('vor_a', mask), ('vor_h', h)): Image.fromarray((a_ * 65535).astype(np.uint16)).save(os.path.join(out, n + '.png')); print('WROTE', n)
