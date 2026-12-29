# Compare skull cross-sections of the procedural head (prochead.json, from prochead.mjs) and the CloneX head
# (cxheadpts.json, from blhead.py) above the eyes -> HAIR_FIT in src/clonexModel.js (scale + translation).
import json, sys, numpy as np
a = json.load(open(sys.argv[1])); b = json.load(open(sys.argv[2]))
P = np.array(a['pts']); C = np.array(b['pts'])
for nm, X, ey in [('proc', P, a['eye'][1]), ('cx', C, b['eyes']['lEye'][1])]:
    print(nm, 'top above eye', X[:, 1].max() - ey)
    for dy in np.arange(-0.08, 0.13, 0.02):
        s = X[np.abs(X[:, 1] - ey - dy) < 0.004]
        if len(s): print(f'  dy {dy:+.2f} halfW {np.abs(s[:, 0]).max():.4f} zmin {s[:, 2].min():.4f} zmax {s[:, 2].max():.4f}')
