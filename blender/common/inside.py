# Generalised winding number (Jacobson et al. 2013): w(p) = sum over triangles of the signed solid angle / 4 pi.
# w ~ 1 inside, ~ 0 outside, and it stays right where a deep crease makes the skin overlap itself (w ~ 2 there),
# which the nearest-surface normal test gets wrong.
import numpy as np
class Winding:
    def __init__(self, V, F):
        self.V = np.asarray([tuple(v) for v in V], dtype=np.float64); self.F = np.asarray(F, dtype=np.int64)
    def __call__(self, p):
        a = self.V[self.F[:, 0]] - p; b = self.V[self.F[:, 1]] - p; c = self.V[self.F[:, 2]] - p
        la, lb, lc = np.linalg.norm(a, axis=1), np.linalg.norm(b, axis=1), np.linalg.norm(c, axis=1)
        det = np.einsum('ij,ij->i', a, np.cross(b, c))
        den = la * lb * lc + np.einsum('ij,ij->i', a, b) * lc + np.einsum('ij,ij->i', b, c) * la + np.einsum('ij,ij->i', c, a) * lb
        return float(np.sum(2 * np.arctan2(det, den)) / (4 * np.pi))
