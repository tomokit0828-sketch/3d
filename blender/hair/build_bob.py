# AR-7 bob, built in Blender from the reference turnaround (assets/ref_sheet.jpg) around the CloneX head.
#   blender -b --factory-startup -P blender/hair/build_bob.py -- blender/hair/head.json assets/ar7_bob.glb
#
# The silhouette is the reference's, measured off the sheet in "head units" (hair top = 0, chin = 1, eye line = E):
#   front view  -> half-width a(v) of the hair and the inner edge of the curtains (the face opening)
#   side view   -> how far the hair reaches in front of / behind the chin, per height
#   fringe      -> blunt fringe at v ~0.53 (eyebrows), shorter toward the temples
#   hem         -> curtains end a little below the chin (v 1.12), the back at chin height (v 1.0)
# Heights are mapped piecewise through the CloneX hair top, eye line and chin, widths scale with top..chin.
# The volume is a shell (superellipse cross-sections, front and back halves with their own depth); the hair is
# made of overlapping lens-shaped locks lying on that shell in two layers, a fringe in two layers, and a dark
# under-layer that fills the gaps. Ends turn under (the bob's rounded hem). Nothing goes inside the head:
# every vertex closer than 4 mm to the CloneX scalp is pushed out along the scalp normal.
# Material: Principled BSDF; strands are a procedural bump baked to a tangent normal map + an albedo map
# (2048 atlas of 8 lock tiles, >= 3.5 px/mm on the locks), the colour gradient (red crown -> magenta ends)
# and baked ambient occlusion are vertex colours.
import bpy, bmesh, json, math, sys, os
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:]
HEAD_JSON, OUT = argv[0], argv[1]
D = json.load(open(HEAD_JSON))
rng = np.random.default_rng(5)

# ---------------- anchors on the CloneX head (hair bind space, metres, Y up, +Z forward) ----------------
TOP, EYE_Y, CHIN_Y, CHIN_Z = 1.690, 1.520, 1.418, 0.110
H = TOP - CHIN_Y
E = 190 / 273                         # eye line on the sheet, fraction of hair-top..chin
Z0 = CHIN_Z - 0.37 * H                # crown axis: the sheet's hair top sits 0.37 head units behind the chin
N_EXP = 2.3                           # superellipse exponent of the cross-sections

def y_of(v):
    v = np.asarray(v, float)
    return np.where(v < E, TOP - v / E * (TOP - EYE_Y), EYE_Y - (v - E) / (1 - E) * (EYE_Y - CHIN_Y))

def tab(xs, ys):
    xs, ys = np.array(xs, float), np.array(ys, float)
    return lambda v: np.interp(v, xs, ys)

# front view: half-width (head units)
A = tab([-0.03, -0.024, -0.015, -0.006, 0, 0.011, 0.022, 0.044, 0.067, 0.089, 0.111, 0.155, 0.2, 0.244, 0.289, 0.333, 0.378, 0.422, 0.466, 0.511, 0.555, 0.6, 0.644, 0.689, 0.732, 0.776, 0.819, 0.862, 0.906, 0.949, 0.993, 1.036, 1.08, 1.15],
        [0.0, 0.07, 0.115, 0.15, 0.17, 0.185, 0.205, 0.24, 0.27, 0.294, 0.32, 0.36, 0.394, 0.426, 0.447, 0.469, 0.484, 0.495, 0.504, 0.511, 0.513, 0.513, 0.509, 0.50, 0.493, 0.482, 0.469, 0.45, 0.43, 0.406, 0.385, 0.36, 0.335, 0.30])
# side view: hair reaching behind the chin (head units)
BK = tab([-0.03, -0.024, -0.015, -0.006, 0, 0.022, 0.044, 0.067, 0.089, 0.111, 0.133, 0.155, 0.2, 0.244, 0.289, 0.333, 0.378, 0.422, 0.466, 0.511, 0.555, 0.6, 0.666, 0.71, 0.754, 0.797, 0.841, 0.884, 0.928, 0.971, 1.014, 1.06, 1.15],
         [0.37, 0.43, 0.47, 0.50, 0.515, 0.555, 0.577, 0.614, 0.643, 0.669, 0.688, 0.706, 0.732, 0.765, 0.779, 0.794, 0.809, 0.82, 0.827, 0.835, 0.838, 0.842, 0.846, 0.835, 0.824, 0.812, 0.798, 0.775, 0.75, 0.72, 0.69, 0.66, 0.60])
# side view: hair in front of the chin over the fringe (head units, negative = behind the chin)
FR = tab([-0.03, -0.024, -0.015, -0.006, 0, 0.022, 0.044, 0.067, 0.089, 0.111, 0.133, 0.155, 0.2, 0.244, 0.289, 0.333, 0.378, 0.422, 0.466, 0.511, 0.555, 0.62],
         [-0.37, -0.31, -0.27, -0.24, -0.22, -0.17, -0.121, -0.085, -0.026, 0.015, 0.044, 0.066, 0.099, 0.118, 0.14, 0.151, 0.15, 0.154, 0.151, 0.14, 0.121, 0.09])
# front view: inner edge of the curtains (face opening), and side view: their front edge (behind the chin)
XI = tab([0.56, 0.6, 0.644, 0.689, 0.732, 0.776, 0.819, 0.862, 0.906, 0.949, 0.993, 1.036, 1.08, 1.15],
         [0.36, 0.35, 0.335, 0.325, 0.318, 0.309, 0.30, 0.287, 0.272, 0.254, 0.236, 0.226, 0.212, 0.19])
FE = -0.115

# ---------------- the shell is the CloneX scalp plus a hair thickness (round 3) ----------------
# Rounds 1-2 drew the shell from the sheet's outline, anchored on the chin. The sheet's face is not the CloneX face, so the
# shell stood 36 mm (median) off the scalp and the fringe stood ~5 cm off the forehead: a helmet with a visor.
# Now: rays from the head centre hit the scalp, and the hair thickness is added on top. Above the eye line the hair hugs the
# skull. Below it the ring at the eye line hangs down and tucks in toward the hem, as a bob does. The sheet still sets lengths
# (fringe, hem) and the face opening.
_P = np.array(D['heads'][0]['P']).reshape(-1, 3); _I = np.array(D['heads'][0]['I']).reshape(-1, 3)
HEAD_BVH = BVHTree.FromPolygons([tuple(p) for p in _P], _I.tolist())
CEN = np.array([0.0, EYE_Y, 0.0])
V0, V1, NVG, NPG = -0.03, 1.22, 250, 360
DOME_N = 2.2                          # 2 = ellipse; a little more keeps the temples full
VG = np.linspace(V0, V1, NVG); PG = np.linspace(-math.pi, math.pi, NPG, endpoint=False)

BOB_W = float(os.environ.get('BOB_W', '0.010'))       # side thickness reduction (m), fitted by silhouette IoU
BOB_NS = int(os.environ.get('BOB_NS', '17'))       # side/back locks per side, inner layer
BOB_NF = int(os.environ.get('BOB_NF', '7'))       # fringe locks, inner layer
BOB_GROOVE = float(os.environ.get('BOB_GROOVE', '0.32'))   # albedo in the strand grooves
BOB_BUMP = float(os.environ.get('BOB_BUMP', '1.0'))
BOB_CLUMPS = float(os.environ.get('BOB_CLUMPS', '3'))   # visible strand bundles per lock
BOB_TIN = float(os.environ.get('BOB_TIN', '0.0052'))   # inner side layer thickness: 0.7 of it (3.6 mm) stays under the outer layer's 4 mm
BOB_HEM = float(os.environ.get('BOB_HEM', '0.12'))   # extra tuck toward the hem
BOB_FTIP = float(os.environ.get('BOB_FTIP', '1.0'))   # fringe lock points: 1 = round-6 points, 0 = blunt
BOB_TOUT = float(os.environ.get('BOB_TOUT', '0.008'))   # outer side layer thickness
def thickness(phi, v):
    """hair thickness over the scalp (m): thin in front (the fringe lies on the forehead), fuller at the sides and back"""
    ap = np.abs(phi)
    wf = np.clip((math.radians(60) - ap) / math.radians(35), 0, 1); wf = wf * wf * (3 - 2 * wf)
    # side and back thickness from the sheet's front half-width minus ours on the bare scalp shell (bobfit, round 3)
    side = np.interp(v, [0.0, 0.08, 0.2, 0.35, 0.55, E], [0.018, 0.014, 0.012, 0.021, 0.032, 0.031])
    lat = np.sin(phi) ** 2 * np.interp(v, [0.15, 0.4, 0.6, E], [0.0, 0.012, 0.016, 0.015])   # the sheet is widest at the cheekbones
    # round 5 (silhouette IoU vs the sheet, scratch bob/sil.py): the front view came out ~12 mm wider each side at every
    # height (IoU 0.756): the side thickness is taken down by BOB_W, never below 8 mm over the scalp
    side = np.maximum(side - BOB_W * np.sin(phi) ** 2, 0.008)   # the sides only: the back and crown keep their depth (side view)
    return (side + lat) * (1 - wf) + 0.004 * wf

def _build_grid():
    R = np.zeros((NVG, NPG)); Rraw = np.zeros((NVG, NPG))
    EAR = np.zeros((NVG, NPG), bool)
    for i, v in enumerate(VG):
        el = math.pi / 2 * (1 - (min(v, E) - V0) / (E - V0))
        for j, ph in enumerate(PG):
            d = Vector((math.sin(ph) * math.cos(el), math.sin(el), math.cos(ph) * math.cos(el)))
            loc, nor, idx, dist = HEAD_BVH.ray_cast(Vector(CEN), d, 1.0)
            Rraw[i, j] = dist if loc is not None else 0.08
            if loc is not None and abs(loc[0]) > 0.086 and 1.45 < loc[1] < 1.565 and abs(loc[2]) < 0.045: EAR[i, j] = True
    # the ears stick out ~25 mm past the skull: a bob falls over them, it does not wrap them. Ear hits take the skull
    # radius interpolated (in azimuth) from the cells around them.
    for i in range(NVG):
        m = EAR[i]
        if m.any() and (~m).any():
            ok = np.where(~m)[0]; x = np.concatenate([PG[ok] - 2 * math.pi, PG[ok], PG[ok] + 2 * math.pi]); y = np.tile(Rraw[i, ok], 3)
            Rraw[i, m] = np.interp(PG[m], x, y)
    # one radius per azimuth below the eye line (the bob hangs from there); smooth out the ears and the eye sockets
    def gaussian_filter(F, sig, mode=None):   # separable: clamped along v (axis 0), wrapped along phi (axis 1)
        for ax, sg in enumerate(sig):
            k = np.arange(-int(3 * sg), int(3 * sg) + 1); w = np.exp(-0.5 * (k / sg) ** 2); w /= w.sum()
            acc = np.zeros_like(F)
            for kk, ww in zip(k, w):
                if ax == 1: acc += ww * np.roll(F, kk, 1)
                else: acc += ww * F[np.clip(np.arange(F.shape[0]) + kk, 0, F.shape[0] - 1)]
            F = acc
        return F
    Rs = gaussian_filter(Rraw, (10, 5), mode=('nearest', 'wrap'))   # a wide blur along v rounds the CloneX skull's square top corners (the sheet's dome is round)
    R = gaussian_filter(np.maximum(Rs, Rraw - 0.008), (3, 2), mode=('nearest', 'wrap'))   # may sink 8 mm into a corner: the hair thickness (>= 12 mm) still covers it
    G = np.zeros((NVG, NPG, 3))
    iE = int(np.searchsorted(VG, E))
    for i, v in enumerate(VG):
        el = math.pi / 2 * (1 - (min(v, E) - V0) / (E - V0))
        T = thickness(PG, v)
        if v <= E:
            # egg dome (round 4): an ellipse per azimuth through the eye-line ring and the hair top, never closer than 8 mm
            # to the scalp. Following the scalp alone copied the CloneX skull's flat top and square corners: a bucket.
            a_h = R[iE] + thickness(PG, E); b_v = R[0] + thickness(PG, 0.0) + 0.004
            ce, se = math.cos(el), math.sin(el)
            r_e = 1 / ((ce / a_h) ** DOME_N + (se / b_v) ** DOME_N) ** (1 / DOME_N)
            r = np.maximum(r_e, Rraw[i] + 0.008)
            G[i, :, 0] = CEN[0] + np.sin(PG) * math.cos(el) * r
            G[i, :, 1] = CEN[1] + math.sin(el) * r
            G[i, :, 2] = CEN[2] + np.cos(PG) * math.cos(el) * r
        else:
            u = (v - E) / (1.12 - E)
            back = np.clip(-np.cos(PG), 0, 1) ** 2
            sc = 1 - (0.22 + BOB_HEM + 0.30 * back) * np.clip(u, 0, 1.3) ** 1.5       # a bob tucks in toward the hem, the nape most (sheet back view: the hem lies on the nape, no hollow seen from below)
            r = (R[iE] + thickness(PG, E)) * sc
            G[i, :, 0] = CEN[0] + np.sin(PG) * r
            G[i, :, 1] = y_of(v)
            G[i, :, 2] = CEN[2] + np.cos(PG) * r
    # normals on the grid (outward)
    dP = np.roll(G, -1, 1) - np.roll(G, 1, 1)
    dV = np.gradient(G, axis=0)
    Nn = np.cross(dV, dP); Nn /= np.linalg.norm(Nn, axis=-1, keepdims=True) + 1e-12
    out = G - CEN; flip = (Nn * out).sum(-1) < 0; Nn[flip] *= -1
    return G, Nn, Rraw

SHELL_G, SHELL_N, SCALP_R = _build_grid()

def _interp(F, phi, v):
    phi = np.asarray(phi, float); v = np.asarray(v, float)
    phi, v = np.broadcast_arrays(phi, v)
    fp = ((phi + math.pi) % (2 * math.pi)) / (2 * math.pi) * NPG
    fv = np.clip((v - V0) / (V1 - V0) * (NVG - 1), 0, NVG - 1.001)
    j0 = np.floor(fp).astype(int) % NPG; j1 = (j0 + 1) % NPG; tj = (fp - np.floor(fp))[..., None]
    i0 = np.floor(fv).astype(int); i1 = i0 + 1; ti = (fv - i0)[..., None]
    a = F[i0, j0] * (1 - tj) + F[i0, j1] * tj; b = F[i1, j0] * (1 - tj) + F[i1, j1] * tj
    return a * (1 - ti) + b * ti

def shell(phi, v):
    """point on the hair surface: phi = 0 front, +pi/2 = +X side, pi = back"""
    return _interp(SHELL_G, phi, v)

def shell_normal(phi, v):
    n = _interp(SHELL_N, phi, v); return n / (np.linalg.norm(n, axis=-1, keepdims=True) + 1e-12)

_PH = np.linspace(0, math.pi / 2, 400)
def phi_face(v):
    """azimuth of the curtains' inner edge at v: where the shell's x reaches the sheet's face opening"""
    v = np.asarray(v, float); out = np.zeros_like(v)
    for k, vv in np.ndenumerate(v):
        xs = shell(_PH, np.full_like(_PH, vv))[:, 0]
        out[k] = np.interp(XI(vv) * H * float(np.interp(vv, [0.62, 0.82, 0.95, 1.12], [0.95, 1.12, 1.12, 0.98])), xs, _PH)   # frame the cheeks (sheet opening ~0.32 each side); the ends turn in toward the chin
    return out

PHI_F = float(phi_face(0.6))          # the fringe spans |phi| < PHI_F
FACE_MARGIN = 0.11                    # about half a side lock's width (rad)

def curtain_phi(phiL, v):
    """a side lock keeps its azimuth over the crown and follows the face opening below the fringe"""
    v = np.asarray(v, float); sg = np.sign(phiL); pl = np.abs(phiL)
    p0 = phi_face(np.maximum(v, 0.6)) + FACE_MARGIN     # the lock's inner side, not its centre, follows the opening
    p = p0 + (pl - PHI_F) * (math.pi - p0) / (math.pi - PHI_F)
    t = np.clip((v - 0.35) / 0.45, 0, 1); t = t * t * (3 - 2 * t)   # round 6: over 0.5-0.62 the switch bent every side lock into an S (kinks at mid-length)
    return sg * (pl * (1 - t) + p * t)

def hem_side(phiL):
    """lower end of a side/back lock (head units)"""
    pl = abs(phiL)
    return float(np.interp(pl, [PHI_F, math.radians(90), math.radians(140), math.pi], [1.12, 1.08, 0.97, 0.94]))

def fringe_hem(phi):
    """fringe length: the tips reach the upper eyelids in the middle (sheet), a little shorter toward the temples"""
    x = abs(float(math.sin(phi)))
    return float(os.environ.get('BOB_FL', '0.665')) - 0.10 * x * x / 0.42

# ---------------- head (for clearance and as the AO occluder) ----------------
def head_object():
    h = D['heads'][0]
    P = np.array(h['P']).reshape(-1, 3); I = np.array(h['I']).reshape(-1, 3)
    me = bpy.data.meshes.new('cxHead'); me.from_pydata([(x, -z, y) for x, y, z in P], [], I.tolist()); me.update()
    ob = bpy.data.objects.new('cxHead', me); bpy.context.collection.objects.link(ob)
    return ob, BVHTree.FromPolygons([(x, -z, y) for x, y, z in P], I.tolist())

# ---------------- mesh assembly ----------------
VERTS, FACES, UVS, COLS, TAGS = [], [], [], [], []   # viewer space (x, y, z)
def grid(P, UV, COL, closed_cols):
    """P: (rows, cols, 3) -> quads; cols wrap if closed_cols"""
    R, C = P.shape[:2]; base = len(VERTS)
    VERTS.extend(P.reshape(-1, 3).tolist()); UVS.extend(UV.reshape(-1, 2).tolist()); COLS.extend(COL.reshape(-1, 3).tolist())
    cc = C if closed_cols else C - 1
    for i in range(R - 1):
        for j in range(cc):
            j2 = (j + 1) % C
            FACES.append((base + i * C + j, base + i * C + j2, base + (i + 1) * C + j2, base + (i + 1) * C + j))

# reference sheet: bright crimson-pink crown, magenta through the middle, purple-magenta ends (sRGB ff2f52 e01a5c b01488 7c1490)
sl = lambda h: np.array([((int(h[i:i + 2], 16) / 255 + 0.055) / 1.055) ** 2.4 for i in (0, 2, 4)])
# round 5: re-measured per height band on the sheet (scratch bob/colcmp.py, front+side views, 6 bands): dc3249 c02649 851146
# 7f0f54 7d0e59 6f0e55. The old ends (7c1490, hue 286) rendered too purple (hue 301-306 vs 315-319) and the magenta came in
# too late (band 3 v 0.77 vs 0.53-0.64)
RED, MID, MAG, DEEP = sl('e02848'), sl('c8244a'), sl(os.environ.get('BOB_MAG', 'b8127b')), sl(os.environ.get('BOB_DEEP', 'cc14a1'))   # r5b render: ends v 0.29-0.43 hue 328-331 (too dark, too red) -> lighter, bluer
FR_DEEP = sl('c8164e')
def grad(v, fringe=False):
    v = np.asarray(v, float)
    if fringe:
        xs, cs = [0.0, 0.25, 0.6], [RED, RED, FR_DEEP]
    else:
        xs, cs = [0.0, 0.15, 0.36, 0.58, 1.1], [RED, RED, MID, MAG, DEEP]
    return np.stack([np.interp(v, xs, [c[k] for c in cs]) for k in range(3)], -1)

TILES = 8
ANISO = 0.5    # three.js stretches the lobe along the anisotropy direction: rotation pi/2 = along the lock (UV v), long streaks down each lock as on the sheet. Needs exported tangents.
def lock(phi_of_v, v0, v1, width, th, off, tile, tip=0.015, point=1.0, curl=0.010, fringe=False, dark=1.0, NL=34, NW=9):
    """one lens-shaped lock: centre azimuth path phi_of_v(v), from v0 to v1 (head units), width in azimuth (rad)"""
    ws = np.linspace(-1, 1, NW)
    us = np.linspace(0, 1, NL) ** 0.85                       # denser toward the end
    ring = [(k, 1) for k in range(NW)] + [(k, -1) for k in range(NW - 2, 0, -1)]
    P = np.zeros((NL, len(ring), 3)); UV = np.zeros((NL, len(ring), 2)); COL = np.zeros((NL, len(ring), 3))
    for i, u in enumerate(us):
        for j, (k, sd) in enumerate(ring):
            w = ws[k]
            uend = 1 - tip * abs(w) ** 1.6                  # tip outline inside the lock
            vv = v0 + (v1 - v0) * u * uend
            taper = (1 - (1 - point) * np.clip((u - 0.65) / 0.35, 0, 1) ** 1.5) * (0.85 + 0.15 * min(1, u / 0.12))   # full width at the root: no slits where the locks converge at the crown
            ph = phi_of_v(vv) + w * width / 2 * taper
            p = shell(np.array([ph]), np.array([vv]))[0]; n = shell_normal(np.array([ph]), np.array([vv]))[0]
            t = th * (1 - abs(w) ** 1.5) ** 0.7 * float(np.clip((vv - 0.02) / 0.22, 0, 1)) ** 1.5 * (0.45 + 0.55 * (1 - np.clip((u - 0.8) / 0.2, 0, 1))) * (0.5 + 0.5 * min(1, u / 0.15))
            offv = off * float(np.clip((vv - 0.01) / 0.14, 0, 1)) ** 1.5           # layers merge at the whorl: no stepped knot where ~40 roots meet
            q = p + n * (offv + (t * 0.7 + 0.0015 * min(1, max(vv, 0) / 0.06 + 0.3) if sd > 0 else -t * 0.3))   # 1.5 mm between the faces: no z-fight where t -> 0 at the crown
            uc = np.clip((u - 0.72) / 0.28, 0, 1)
            q = q - n * curl * uc * uc                        # ends turn under
            q[1] += curl * 0.35 * uc ** 3
            P[i, j] = q
            UV[i, j] = ((tile + (w + 1) / 2 * 0.96 + 0.02) / TILES, u)
            col = grad(vv, fringe) * dark * (0.97 if sd < 0 else 1.0) * (1 - 0.18 * abs(w) ** 3)
            COL[i, j] = col
    grid(P, UV, COL, True)

def build():
    # under-layer: continuous, 5 mm inside the shell, darker; stops above the fringe line in front
    NC, NV = 160, 48
    phis = np.linspace(-math.pi, math.pi, NC, endpoint=False)
    P = np.zeros((NV, NC, 3)); UV = np.zeros((NV, NC, 2)); COL = np.zeros((NV, NC, 3))
    for j, ph in enumerate(phis):
        fr = abs(ph) < PHI_F
        v1 = (fringe_hem(ph) - 0.05) if fr else hem_side(ph) - 0.035 + 0.025 * max(0.0, -math.cos(ph)) ** 2   # at the back it reaches the hem: the inside of the nape is hair, not a hollow
        pv = (lambda v, ph=ph: ph * np.ones_like(np.asarray(v, float))) if fr else (lambda v, ph=ph: curtain_phi(ph, v))
        for i in range(NV):
            u = i / (NV - 1); vv = -0.027 + (v1 + 0.027) * u   # start just off the pole: a collapsed row gives zero-area faces and NaN tangents (a bright spot)
            pp = float(pv(vv)); p = shell(np.array([pp]), np.array([vv]))[0]; n = shell_normal(np.array([pp]), np.array([vv]))[0]
            P[i, j] = p - n * 0.0015       # just under the locks: a continuous hair volume, so a gap between locks shows hair, not a hole
            UV[i, j] = ((j % 20) / 20 / TILES + 7 / TILES, 0.5 * u)
            COL[i, j] = grad(vv) * float(np.interp(vv, [0.0, 0.12, 0.8, 1.1], [1.0, 0.8, 0.8, 0.95]))   # the crown cap shows (locks start below it); the hem underside is seen from below
    grid(P, UV, COL, True)
    # side and back: two layers of locks, the outer one offset half a step, a touch shorter
    for layer, (n_side, off, th, short, dark) in enumerate([(BOB_NS, 0.0, BOB_TIN, 0.0, 0.8), (BOB_NS - 3, 0.0040, BOB_TOUT, 0.016, 1.0)]):   # r6f: the inner layer (th 9 mm, 6.3 outward) poked through the outer (4 mm off): wavy cut lines   # round 5: narrower, flatter locks (sheet: fine strands, not tubes)
        for side in (-1, 1):
            for i in range(n_side):
                f = (i + 0.5 + 0.5 * layer) / (n_side + 0.5 * layer)
                pl = PHI_F + (math.pi - PHI_F) * f
                if layer == 1 and pl > math.pi - 0.02: continue
                pl += rng.uniform(-0.6, 0.6) * (math.pi - PHI_F) / n_side * 0.25
                phiL = side * pl
                step = (math.pi - PHI_F) / n_side
                v1 = hem_side(phiL) - short + rng.uniform(-0.02, 0.02)
                lock(lambda v, phiL=phiL: curtain_phi(phiL, v), -0.026, v1, step * (2.05 if layer == 0 else 1.7), th, off, int(rng.integers(0, 7)),
                     tip=0.05, point=0.55 + 0.25 * max(0.0, -math.cos(phiL)) ** 2, curl=0.015 - 0.006 * max(0.0, -math.cos(phiL)) ** 2,
                     dark=dark * rng.uniform(0.94, 1.06))   # back locks: blunt one-length ends (sheet), less turned under, so no row of teeth from below
    # fringe: two layers across the front, blunt with slightly pointed lock ends, shorter toward the temples
    for layer, (n, off, th, dark) in enumerate([(BOB_NF, 0.0005, 0.008, 0.82), (BOB_NF + 1, 0.0035, 0.007, 1.0)]):
        for i in range(n):
            ph = -PHI_F * 1.04 + 2 * PHI_F * 1.04 * (i + 0.5) / n + rng.uniform(-0.3, 0.3) * PHI_F / n
            v1 = fringe_hem(ph) + rng.uniform(-0.03, 0.015) - 0.012 * layer + (0.02 if layer and i % 3 == 1 else 0.0)   # sheet: uneven, a few longer pointed pieces
            lock(lambda v, ph=ph: ph * np.ones_like(np.asarray(v, float)), -0.02 + 0.0, v1, 2 * PHI_F / n * (1.8 if layer == 0 else 1.4), th, off, int(rng.integers(0, 7)),
                 tip=(0.16 if layer else 0.10) * BOB_FTIP, point=1 - (1 - (0.12 if layer else 0.3)) * BOB_FTIP, curl=0.004, fringe=True, dark=dark * rng.uniform(0.95, 1.05))

def to_blender(p): return (p[0], -p[2], p[1])

def make_object(bvh):
    V = np.array(VERTS)
    # clearance: nothing within 4 mm of the scalp (or inside it)
    moved = 0
    for i in range(len(V)):
        b = Vector(to_blender(V[i])); loc, nor, idx, dist = bvh.find_nearest(b, 0.03)
        if loc is None: continue
        d = (b - loc).dot(nor)
        if d < 0.004:
            b = b + nor * (0.004 - d); V[i] = (b.x, b.z, -b.y); moved += 1
    # the cross earrings (assets/ar7_earrings.glb) hang under the hair: keep the hair 6 mm clear of them, pushed outward
    ear_glb = os.path.join(os.path.dirname(os.path.abspath(OUT)), 'ar7_earrings.glb')
    if os.path.exists(ear_glb):
        from mathutils.kdtree import KDTree
        before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=ear_glb)
        EP = [o.matrix_world @ v.co for o in set(bpy.data.objects) - before if o.type == 'MESH' for v in o.data.vertices]
        for o in set(bpy.data.objects) - before: bpy.data.objects.remove(o, do_unlink=True)
        kd = KDTree(len(EP))
        for k, e in enumerate(EP): kd.insert(e, k)
        kd.balance(); pushed = 0
        for i in range(len(V)):
            b = Vector(to_blender(V[i])); co, idx, d = kd.find(b)
            if d < 0.006:
                out = Vector((b.x, b.y, 0)).normalized()                 # horizontally away from the head axis
                b = b + out * (0.006 - (b - co).dot(out) if (b - co).dot(out) < 0.006 else 0)
                V[i] = (b.x, b.z, -b.y); pushed += 1
        print(f'EARRING clearance: {len(EP)} earring verts, hair verts pushed {pushed}')
    me = bpy.data.meshes.new('Bob')
    me.from_pydata([to_blender(p) for p in V], [], FACES); me.update()
    uv = me.uv_layers.new(name='UVMap')
    loops = np.zeros(len(me.loops), int); me.loops.foreach_get('vertex_index', loops)
    U = np.array(UVS); uv.data.foreach_set('uv', U[loops].ravel())
    ca = me.color_attributes.new('Grad', 'FLOAT_COLOR', 'POINT')
    C = np.array(COLS); ca.data.foreach_set('color', np.c_[C, np.ones(len(C))].ravel())
    for p in me.polygons: p.use_smooth = True
    # every part is wound the same way; make the normals point away from the head (lens tops outward)
    me.update(); n = len(me.vertices)
    Pv = np.zeros(n * 3); me.vertices.foreach_get('co', Pv); Pv = Pv.reshape(-1, 3)
    Nv = np.zeros(n * 3); me.vertices.foreach_get('normal', Nv); Nv = Nv.reshape(-1, 3)
    ctr = np.array([0.0, -Z0, 1.55]); out = ((Pv - ctr) * Nv).sum(1)
    print(f'normals pointing out: {np.mean(out > 0):.2f}')
    if np.mean(out > 0) < 0.5:
        for p in me.polygons: p.flip()
        me.update()
    ob = bpy.data.objects.new('Bob', me); bpy.context.collection.objects.link(ob)
    ds = []
    for i in range(0, len(V), 7):
        b = Vector(to_blender(V[i])); loc, nor, idx, dist = bvh.find_nearest(b, 1.0)
        if loc is not None: ds.append((b - loc).dot(nor))
    ds = np.array(ds)
    print(f'BOB verts {len(V)} faces {len(FACES)} pushed off the scalp {moved}  PHI_F {math.degrees(PHI_F):.1f} deg  clearance mm p1 {1000*np.percentile(ds,1):.1f} p10 {1000*np.percentile(ds,10):.1f} p50 {1000*np.median(ds):.1f}')
    return ob

# ---------------- strand maps (round 6: generated from one height field in numpy, inside Blender) ----------------
# The node bake (wave bands on a plane) gave an albedo range of only 0.78-0.84 sRGB: its 26 strands per lock were ~0.6 mm,
# below a pixel at viewing distance, and the bundles never showed (render strand contrast 0.077 vs sheet 0.104, scratch
# bob/strand.py). The sheet reads as bundles about 6 mm wide with narrow dark gaps, fine strands inside them, and the
# edges of each lock rolling under. One height field h(u, v) per tile now gives both maps, so albedo and normal agree.
def bake_maps(size=2048):
    r = np.random.default_rng(11)
    tw = size // TILES; x = (np.arange(tw) + 0.5) / tw; y = (np.arange(size) + 0.5) / size
    H = np.zeros((size, size)); X, Y = np.meshgrid(x, y)
    for t in range(TILES):
        # lateral sway along the lock, so bundles are not ruled lines
        xs = X + 0.004 * np.sin(2 * np.pi * (0.8 * Y + r.random())) + 0.002 * np.sin(2 * np.pi * (2.1 * Y + r.random()))   # r6e: 0.012 read as wavy hair in the viewer; the sheet's strands are straight
        edge = np.clip(np.sin(np.pi * np.clip(X, 0, 1)), 0, 1) ** 0.35
        # bundles: jittered borders, flat tops, narrow gaps
        nb = int(BOB_CLUMPS); b = np.sort(np.r_[0.0, (np.arange(1, nb) + r.uniform(-0.22, 0.22, nb - 1)) / nb, 1.0])
        k = np.clip(np.searchsorted(b, xs) - 1, 0, nb - 1); lo, hi = b[k], b[k + 1]
        tt = np.clip((xs - lo) / (hi - lo), 0, 1); prof = 1 - np.abs(2 * tt - 1) ** 3.0
        amp = r.uniform(0.85, 1.0, nb)[k]
        # bundles split near the ends: a second, shorter gap inside some bundles from v 0.6
        split = (r.random(nb) < 0.5)[k] & (Y > r.uniform(0.55, 0.8, nb)[k])
        prof = np.where(split, prof * (1 - np.exp(-((tt - 0.5) / 0.06) ** 2) * 0.7), prof)
        # fine strands inside the bundles
        fine = 0.5 + 0.5 * np.sin(2 * np.pi * (xs * 34 + 0.08 * np.sin(2 * np.pi * Y * 2)))
        h = edge * (0.25 + 0.75 * prof * amp) * (0.88 + 0.12 * fine)
        H[:, t * tw:(t + 1) * tw] = h
    # albedo (linear): the grooves BOB_GROOVE, the bundle tops 1
    A = BOB_GROOVE + (1 - BOB_GROOVE) * np.clip(H, 0, 1) ** 0.8
    enc = lambda c: np.where(c <= 0.0031308, 12.92 * c, 1.055 * np.power(np.clip(c, 0, 1), 1 / 2.4) - 0.055)
    # normal (tangent space: x across the lock = u, y along it = v); a lock tile is ~15 mm wide, the height ~0.5 mm
    gx = np.gradient(H, axis=1) * size / TILES / 15.0 * 0.5 * BOB_BUMP; gy = np.gradient(H, axis=0) * size / 300.0 * 0.5 * BOB_BUMP
    Nn = np.stack([-gx, -gy, np.ones_like(H)], -1); Nn /= np.linalg.norm(Nn, axis=-1, keepdims=True)
    imgs = {}
    for name, data, cs in (('bob_a', np.repeat(enc(A)[..., None], 3, -1), 'sRGB'), ('bob_n', 0.5 + 0.5 * Nn, 'Non-Color')):
        img = bpy.data.images.new(name, size, size, alpha=False, float_buffer=False); img.colorspace_settings.name = cs
        px = np.concatenate([data[::-1], np.ones((size, size, 1))], -1)   # Blender rows go bottom-up; v = 0 is the root
        img.pixels.foreach_set(px.astype(np.float32).ravel())
        img.filepath_raw = os.path.join(os.path.dirname(OUT), f'../blender/hair/{name}.png'); img.file_format = 'PNG'; img.save()
        print(f'BAKED {name}: mean {data.mean((0, 1)).round(3)}, p1 {np.percentile(data[..., 0], 1):.3f} p99 {np.percentile(data[..., 0], 99):.3f}')
        imgs[name] = img
    return imgs

def bake_ao(ob, head):
    """ambient occlusion per vertex, ray-cast in Blender against the hair and the head (Cycles' vertex-colour AO
    bake returned zeros in background mode, so the same hemisphere sampling is done with a BVH): 32 cosine-weighted
    rays, 3 cm reach"""
    me = ob.data; n = len(me.vertices)
    P = np.zeros(n * 3); me.vertices.foreach_get('co', P); P = P.reshape(-1, 3)
    Nn = np.zeros(n * 3); me.vertices.foreach_get('normal', Nn); Nn = Nn.reshape(-1, 3)
    hv = [v.co.copy() for v in head.data.vertices]; hf = [tuple(p.vertices) for p in head.data.polygons]
    bv = [tuple(v) for v in P]; bf = [tuple(p.vertices) for p in me.polygons]; off = len(hv)
    bvh = BVHTree.FromPolygons(hv + bv, hf + [tuple(i + off for i in f) for f in bf], epsilon=0.0)
    K = 32; r = np.random.default_rng(3); u1, u2 = r.random(K), r.random(K)
    L = np.stack([np.sqrt(u1) * np.cos(2 * np.pi * u2), np.sqrt(u1) * np.sin(2 * np.pi * u2), np.sqrt(1 - u1)], -1)
    ao = np.zeros(n)
    for i in range(n):
        nz = Vector(Nn[i]); t = nz.orthogonal().normalized(); b = nz.cross(t)
        o = Vector(P[i]) + nz * 0.0006; hit = 0
        for l in L:
            d = t * l[0] + b * l[1] + nz * l[2]
            if bvh.ray_cast(o, d, 0.02)[0] is not None: hit += 1
        ao[i] = 1 - hit / K
    # a lone vertex that ends up under a neighbouring lock reads ao ~0 and, where it pokes back out, shows as a dark dot
    # (the temple spot): replace each value by the median of itself and its edge neighbours, twice, then floor it
    E = np.zeros(len(me.edges) * 2, int); me.edges.foreach_get('vertices', E); E = E.reshape(-1, 2)
    nb = [[i] for i in range(n)]
    for a_, b_ in E: nb[a_].append(b_); nb[b_].append(a_)
    for _ in range(2): ao = np.array([np.median(ao[k]) for k in nb])
    ao = np.maximum(ao, 0.35)
    g = np.zeros(n * 4); me.color_attributes['Grad'].data.foreach_get('color', g); g = g.reshape(-1, 4)
    g[:, :3] *= (0.6 + 0.4 * ao)[:, None]
    col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); col.data.foreach_set('color', g.ravel())
    me.color_attributes.remove(me.color_attributes['Grad'])
    me.color_attributes.active_color = me.color_attributes['Col']
    print(f'AO baked: mean {ao.mean():.3f}, p5 {np.percentile(ao, 5):.3f}')

def material(ob, imgs):
    m = bpy.data.materials.new('Hair'); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links
    bs = N['Principled BSDF']
    bs.inputs['Roughness'].default_value = 0.5; bs.inputs['Sheen Weight'].default_value = 0.35
    bs.inputs['Specular IOR Level'].default_value = 0.25   # round 5: the white dielectric reflection desaturated the crown (render s 0.62 vs sheet 0.75); half the F0
    ta = N.new('ShaderNodeTexImage'); ta.image = imgs['bob_a']
    vc = N.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'
    mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs['Factor'].default_value = 1.0
    L.new(ta.outputs[0], mx.inputs[6]); L.new(vc.outputs[0], mx.inputs[7]); L.new(mx.outputs[2], bs.inputs['Base Color'])
    tn = N.new('ShaderNodeTexImage'); tn.image = imgs['bob_n']; tn.image.colorspace_settings.name = 'Non-Color'
    nm = N.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = 1.0
    L.new(tn.outputs[0], nm.inputs['Color']); L.new(nm.outputs[0], bs.inputs['Normal'])
    m.use_backface_culling = False
    # angel ring: anisotropic highlight stretched across the strands (Kajiya-Kay / Scheuermann 2004). The Blender 4.0 glTF
    # exporter has no KHR_materials_anisotropy, so the values also go out as material extras for the viewer to apply.
    bs.inputs['Anisotropic'].default_value = ANISO; bs.inputs['Anisotropic Rotation'].default_value = 0.25
    m['ar7_anisotropy'] = ANISO; m['ar7_anisotropy_rotation'] = math.pi / 2; m['ar7_roughness'] = 0.42; m['ar7_sheen'] = 0.04; m['ar7_specular'] = 0.5   # round 5: sheen washed the crown out (render s 0.60 vs sheet 0.75)
    ob.data.materials.append(m)

def texel(ob, size=2048):
    me = ob.data; uv = me.uv_layers[0].data; tot3 = tot2 = 0.0
    for p in me.polygons:
        vs = [me.vertices[i].co for i in p.vertices]; us = [uv[l].uv for l in p.loop_indices]
        a3 = (vs[1] - vs[0]).cross(vs[2] - vs[0]).length / 2 + (vs[2] - vs[0]).cross(vs[3] - vs[0]).length / 2
        a2 = abs((us[1] - us[0]).cross(us[2] - us[0])) / 2 + abs((us[2] - us[0]).cross(us[3] - us[0])) / 2
        tot3 += a3; tot2 += a2
    return math.sqrt(tot2 * size * size / (tot3 * 1e6))

bpy.ops.wm.read_factory_settings(use_empty=True)
head, bvh = head_object()
build()
bob = make_object(bvh)
imgs = bake_maps()
bake_ao(bob, head)
material(bob, imgs)
print(f'TEXEL {texel(bob):.2f} px/mm')
bpy.data.objects.remove(head)
for o in bpy.context.scene.objects: o.select_set(o == bob)
bpy.ops.export_scene.gltf(filepath=OUT, use_selection=True, export_format='GLB', export_yup=True, export_apply=False,
                          export_colors=True, export_extras=True, export_image_format='WEBP', export_normals=True, export_tangents=True)
print('WROTE', OUT, os.path.getsize(OUT))
