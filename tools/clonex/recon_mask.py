# Rebuild the CloneX "SFTY" safety mask from what the supplied blend still holds of it.
# The mask object and mesh were deleted from cloneXbody.blend, but its shape-key datablock (KEM_SFTY_Mask_Geo.001)
# was saved: 1371 vertex positions (head-local, cm) for the basis and for each of the 51 ARKit shapes, no faces.
# Blender drops such orphan keys on load, so they are read from the file directly (blender-asset-tracer), the outer
# surface is fitted as r(theta, z) about a vertical axis behind the face, re-meshed as a clean grid and every
# blendshape is carried over by inverse-distance weighting of the original points' offsets.
# Run with system python:  python3 tools/clonex/recon_mask.py <cloneXbody.blend>  -> tools/clonex/mask_recon.npz
import sys, pathlib, numpy as np
from scipy.spatial import cKDTree
from scipy import ndimage as nd
from blender_asset_tracer import blendfile

bf = blendfile.open_cached(pathlib.Path(sys.argv[1]))
keys = {}
for blk in bf.code_index[b'KE']:
    if blk.id_name != b'KEM_SFTY_Mask_Geo.001': continue
    kb = blk.get_pointer((b'block', b'first'))
    while kb is not None:
        n = kb.get(b'totelem'); raw = kb.get_pointer(b'data').raw_data()
        keys[kb.get(b'name').decode().split('.')[-1]] = np.frombuffer(raw[:n * 12], '<f4').reshape(n, 3).astype(float)
        kb = kb.get_pointer(b'next')
B = keys.pop('Basis'); print('points', len(B), 'shapes', len(keys))

YC = -2.0                                            # cylinder axis (cm, head-local), behind the mouth
th = np.arctan2(B[:, 0], -(B[:, 1] - YC)); r = np.hypot(B[:, 0], B[:, 1] - YC); z = B[:, 2]
R0 = float(np.median(r))
P2 = np.c_[th * R0, z]; t2 = cKDTree(P2)             # parameter plane in cm (arc length, height)
S = np.arange(th.min() * R0 - 0.2, th.max() * R0 + 0.2, 0.25)
Z = np.arange(z.min() - 0.1, z.max() + 0.1, 0.2)
GS, GZ = np.meshgrid(S, Z)                           # rows: z, cols: s
q = np.c_[GS.ravel(), GZ.ravel()]
d, _ = t2.query(q)
cover = (d < 0.55).reshape(GS.shape)
cover = nd.binary_closing(cover, np.ones((3, 3))); cover = nd.binary_fill_holes(cover)
cover = nd.binary_opening(cover, np.ones((2, 2)))
# outer envelope: high percentile of r among the points near each node, then smoothed
RR = np.zeros(len(q))
for i, nb in enumerate(t2.query_ball_point(q, 0.8)):
    RR[i] = np.percentile(r[nb], 85) if len(nb) else np.nan
RR = RR.reshape(GS.shape)
fill = np.where(np.isnan(RR), np.nanmedian(RR), RR)
RR = np.where(np.isnan(RR), nd.gaussian_filter(fill, 3), RR)
RR = nd.gaussian_filter(RR, 1.0)
T = GS / R0
V = np.stack([RR * np.sin(T), YC - RR * np.cos(T), GZ], -1)        # head-local cm
# grid faces where all four corners are covered
idx = -np.ones(GS.shape, int); keep = np.zeros(GS.shape, bool)
F = []
for i in range(GS.shape[0] - 1):
    for j in range(GS.shape[1] - 1):
        if cover[i, j] and cover[i + 1, j] and cover[i, j + 1] and cover[i + 1, j + 1]:
            F.append((i, j)); keep[i, j] = keep[i + 1, j] = keep[i, j + 1] = keep[i + 1, j + 1] = True
ii, jj = np.nonzero(keep); idx[ii, jj] = np.arange(len(ii))
verts = V[ii, jj]
faces = np.array([(idx[i, j], idx[i, j + 1], idx[i + 1, j + 1], idx[i + 1, j]) for i, j in F])
# texture coordinates: the mask's front panel in the atlas (u 0.005..0.63, top-down v 0.045..0.61)
s_ = GS[ii, jj]; z_ = GZ[ii, jj]
uv = np.c_[0.005 + (s_ - s_.min()) / np.ptp(s_) * 0.625, 1 - (0.045 + (z_.max() - z_) / np.ptp(z_) * 0.565)]
# blendshapes: inverse-distance weights of the 8 nearest original points (3D, basis)
t3 = cKDTree(B); dd, nn = t3.query(verts, 8); w = 1 / (dd + 0.05); w /= w.sum(1, keepdims=True)
deltas = {k: (np.einsum('vk,vkc->vc', w, (P - B)[nn])) for k, P in keys.items()}
np.savez(pathlib.Path(__file__).with_name('mask_recon.npz'), verts=verts, faces=faces, uv=uv,
         names=np.array(list(deltas)), deltas=np.stack(list(deltas.values())))
print('grid verts', len(verts), 'faces', len(faces), 'max jawOpen offset', np.abs(deltas['jawOpen']).max().round(3))
