# Clothes for the CloneX avatar, box-modelled over the turnaround sheet (assets/ref_sheet2.webp) the way the
# reference video builds a model: the sheet's front / side views are the background, each garment starts as a
# low-poly box cage (half, mirrored at x = 0), loops are extruded along the body (torso up from the hem, sleeves
# out of the shoulder faces, collar up from the neck, legs down from the hips) and every loop is moved onto the
# sheet's silhouette (never inside the body + ease); then Mirror + Subdivision Surface, UVs projected from the sheet
# panels, skin weights copied from the suit, and the garment is un-skinned from the sheet pose to the bind pose.
# Run inside blexport.py (needs `arm`, the scaled Genesis8_1Male armature). Blender: z up, the character faces -y.
import bpy, bmesh, numpy as np, math, re
from mathutils import Vector, Matrix, kdtree

ROOT = '/home/user/character/'
K = 1.70 / 990; FLOOR = 1002; CX = 242; CXB = 961.5          # sheet: 990 px = 1.70 m, panel centre columns
FRONT, SIDE = (0, 460), (460, 740)

# ---------------------------------------------------------------- the reference sheet (background image)
sheet = bpy.data.images.load(ROOT + 'assets/ref_sheet2.webp', check_existing=True)
SW, SH = sheet.size
px = np.array(sheet.pixels[:], dtype=np.float32).reshape(SH, SW, 4)[::-1]      # top-down rows
MASK = px[..., :3].mean(-1) > 10 / 255
def runs(row, c0, c1):
    row = int(round(min(SH - 1, max(0, row))))
    xs = np.nonzero(MASK[row, c0:c1])[0] + c0
    if not len(xs): return []
    out, s, last = [], xs[0], xs[0]
    for x in xs[1:]:
        if x - last > 6: out.append((s, last)); s = x
        last = x
    out.append((s, last)); return out
row_of = lambda h: FLOOR - h / K
x_of = lambda col: (col - CX) * K
def front_run(h, xc):
    best = None
    for a, b in runs(row_of(h), *FRONT):
        c = x_of((a + b) / 2)
        if best is None or abs(c - xc) < abs(best[0] - xc): best = (c, (b - a) / 2 * K)
    return best
CXS = [614.0]
def side_span(h):      # (front y, back y) in Blender y (front is -y)
    r = runs(row_of(h), *SIDE)
    if not r: return None
    a, b = r[0][0], r[-1][1]
    return ((a - CXS[0]) * K, (b - CXS[0]) * K)

# ---------------------------------------------------------------- pose the rig like the sheet
AW = arm.matrix_world
def wpos(n, tail=False):
    pb = arm.pose.bones[n]; return AW @ (pb.tail if tail else pb.head)
def aim(bone, tip, target):
    bpy.context.view_layer.update()
    a, b = wpos(bone), wpos(tip)
    q = (b - a).rotation_difference(target - a)
    pb = arm.pose.bones[bone]
    # rotation in world space about the bone head -> armature space
    R = AW.to_3x3().inverted() @ q.to_matrix() @ AW.to_3x3()
    m = pb.matrix.copy(); head = m.translation.copy()
    m3 = R @ m.to_3x3(); nm = m3.to_4x4(); nm.translation = head
    pb.matrix = nm
    bpy.context.view_layer.update()
for s, L in [(1, 'l'), (-1, 'r')]:
    sh = wpos(L + 'ShldrBend')
    aim(L + 'ShldrBend', L + 'Hand', Vector((s * 0.262, sh.y - 0.025, 0.862)))
    ft = wpos(L + 'Foot')
    aim(L + 'ThighBend', L + 'Foot', Vector((s * 0.18, ft.y, ft.z)))
bpy.context.view_layer.update()

# ---------------------------------------------------------------- the posed body (suit), by body part
suit = bpy.data.objects['CloneX_Male_SuitGeo']
dg = bpy.context.evaluated_depsgraph_get()
se = suit.evaluated_get(dg); sm_ = se.to_mesh()
BP = np.array([tuple(se.matrix_world @ v.co) for v in sm_.vertices]); se.to_mesh_clear()
gname = {g.index: g.name for g in suit.vertex_groups}
CAT_RE = [(2, re.compile(r'Hand|Thumb|Index|Mid|Ring|Pinky|Carpal')), (1, re.compile(r'(ShldrBend|ShldrTwist|ForearmBend|ForearmTwist)$')),
          (3, re.compile(r'ThighBend|ThighTwist|Shin|Foot|Toe|Metatarsals'))]
BW = []          # per vertex [(group name, w)]
BCAT = np.zeros(len(BP), dtype=np.int8)
for v in suit.data.vertices:
    ws = sorted(((gname[g.group], g.weight) for g in v.groups if g.weight > 0), key=lambda e: -e[1])[:4]
    BW.append(ws)
    top = ws[0][0] if ws else ''
    BCAT[v.index] = next((c for c, r in CAT_RE if r.search(top)), 0)
def body_slab(h, cats, half=0.008):
    m = (np.abs(BP[:, 2] - h) < half) & np.isin(BCAT, cats)
    return BP[m]
# side panel alignment: the sheet's hip centre onto the body's hip centre (0.86 m)
_s = body_slab(0.86, [0, 3]); _r = runs(row_of(0.86), *SIDE)
CXS[0] = (_r[0][0] + _r[-1][1]) / 2 - ((_s[:, 1].min() + _s[:, 1].max()) / 2) / K

# ---------------------------------------------------------------- box-modelling helpers (half cage, x >= 0)
TH = [0, 35, 65, 90, 115, 145, 180]          # loop vertices: front centre -> side -> back centre
def half_loop(cx, cy, z, a, yf, yb, n=2.6):
    out = []
    for t in TH:
        r = math.radians(t); s, c = math.sin(r), math.cos(r)
        e = 2 / n
        x = cx + a * (abs(s) ** e)
        y = cy + (yf if c > 0 else yb) * (abs(c) ** e) * (1 if c > 0 else 1)
        if t in (0, 180): x = 0.0
        out.append(Vector((x, y, z)))
    return out
def new_obj(name):
    me = bpy.data.meshes.new(name); ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    return ob
def finish(ob, bm, levels=2):
    bm.to_mesh(ob.data); bm.free()
    mm = ob.modifiers.new('Mirror', 'MIRROR'); mm.use_clip = True; mm.use_mirror_merge = True; mm.merge_threshold = 0.002
    ss = ob.modifiers.new('Subd', 'SUBSURF'); ss.levels = levels; ss.render_levels = levels
    bpy.context.view_layer.objects.active = ob
    for m in list(ob.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
def fit_torso(h, ease, extra=0.0, use_sheet=True):
    b = body_slab(h, [0])
    if not len(b): b = body_slab(h, [0, 1], 0.015)
    a = b[:, 0].max() + ease + extra
    yf = b[:, 1].min() - ease - extra; yb = b[:, 1].max() + ease + extra * 0.7
    if use_sheet:
        fr = front_run(h, 0.0)
        # the sheet silhouette at chest height includes the hanging arms, so it is capped by the MetaJacket's own
        # half-width (measured on the supplied jacket scaled 0.79x onto this body: ~0.17 m torso, 0.19 m shoulders)
        mj = float(np.interp(h, [0.95, 1.2, 1.24, 1.4], [0.168, 0.165, 0.19, 0.19]))
        if fr and fr[1] < 0.3: a = max(a, min(fr[1], mj))
        sd = side_span(h)
        if sd and h > 0.97: yf = min(yf, max(sd[0], yf - 0.03)); yb = max(yb, min(sd[1], yb + 0.03))
    cy = (yf + yb) / 2
    return a, cy, yf - cy, yb - cy

# ================================================================= JACKET (bomber, as the sheet)
def build_top(name, hem, top, ease, blouse, sleeve_len, sleeve_r, collar, use_sheet):
    ob = new_obj(name); bm = bmesh.new()
    ob.vertex_groups.new(name='PART_SLEEVE')
    dl = bm.verts.layers.deform.verify()
    levels = list(np.linspace(hem, 1.2, 6)) + [1.24, 1.28, 1.315, top]   # denser at the shoulder: armhole up to 1.315 m
    neck = wpos('neckLower'); neck_u = wpos('neckUpper')
    loops = []
    for i, h in enumerate(levels):                   # cube at the hem, extruded upward loop by loop
        loose = blouse * min(1, max(0, (h - hem - 0.02) / 0.06)) * (1 - min(1, max(0, (h - 1.12) / 0.13)))
        a, cy, yf, yb = fit_torso(h, ease, loose, use_sheet)
        sh = min(1, max(0, (h - 1.27) / (top - 1.27)))          # shoulders slope into the neck
        a = a + (0.09 - a) * sh * 0.6
        yf = yf + (-0.075 - yf) * sh; yb = yb + (0.075 - yb) * sh; cy = cy + (neck.y - cy) * sh
        loops.append([bm.verts.new(p) for p in half_loop(0, cy, h, a, yf, yb)])
    FACE = {}
    for i in range(len(loops) - 1):
        for j in range(len(TH) - 1):
            FACE[(i, j)] = bm.faces.new((loops[i][j], loops[i][j + 1], loops[i + 1][j + 1], loops[i + 1][j]))
    # sleeve: cut the 2x2 face patch at the side below the shoulder (armhole) and extrude its edge loop along the arm
    bm.faces.ensure_lookup_table()
    li = len(loops) - 3
    patch = [FACE[(i, j)] for i in (li - 1, li) for j in (2, 3)]
    hole = {v for f in patch for v in f.verts}
    inner = [v for v in hole if all(f in patch for f in v.link_faces)]
    bmesh.ops.delete(bm, geom=patch, context='FACES_ONLY')
    for v in inner: bm.verts.remove(v)
    cur = [v for v in hole if v.is_valid]
    sh, el, wr = wpos('lShldrBend'), wpos('lForearmBend'), wpos('lHand')
    seg1, seg2 = (el - sh).length, (wr - el).length
    def arm_at(t):
        d = t * (seg1 + seg2)
        return (sh.lerp(el, d / seg1), (el - sh).normalized()) if d < seg1 else (el.lerp(wr, min(1, (d - seg1) / seg2)), (wr - el).normalized())
    nsteps = 7 if sleeve_len > 0 else 0
    pxr, pzr = Vector((0, 0, 1)), Vector((0, -1, 0))   # the armhole lies in the torso side: up / front
    for step in range(1, nsteps + 1):
        edges = list({e for v in cur for e in v.link_edges if all(w in cur for w in e.verts) and len(e.link_faces) == 1})
        ret = bmesh.ops.extrude_edge_only(bm, edges=edges)
        nv = [e for e in ret['geom'] if isinstance(e, bmesh.types.BMVert)]
        t = sleeve_len * step / nsteps
        c, d = arm_at(t)
        # ring frame across the arm: zr = front, xr = up (both perpendicular to the arm). The hole on the torso side lies
        # in a plane holding front and up, so measuring angles in this frame keeps the ring round from the first step.
        # new ring frame: zr = front, xr = the other axis across the arm, on the outer / upper side
        ref = Vector((0, -1, 0)); zr = (ref - d * ref.dot(d)).normalized()
        xr = d.cross(zr).normalized()
        if xr.dot(Vector((1, 0, 1))) < 0: xr = -xr
        r = sleeve_r(t / sleeve_len)
        m = np.isin(BCAT, [1, 2]) & (np.abs((BP - np.array(c)) @ np.array(d)) < 0.01) & (BP[:, 0] > 0)
        if m.any():
            q = BP[m] - np.array(c); q = q - np.outer(q @ np.array(d), np.array(d))
            r = max(r, float(np.max(np.linalg.norm(q, axis=1))) + 0.015)
        cen = sum((v.co for v in nv), Vector()) / len(nv)
        for v in nv:
            o = v.co - cen; ang = math.atan2(o.dot(pxr), o.dot(pzr))   # angle in the previous ring's frame
            v.co = c + (xr * math.sin(ang) + zr * math.cos(ang)) * r * (1 if abs(math.cos(ang)) < 0.7 else 0.96)
            v[dl][0] = 1.0
        cur = nv; pxr, pzr = xr, zr
    # collar: extrude the top loop up around the neck
    if collar:
        cur = loops[-1]
        for hc in collar:
            edges = [bm.edges.get((cur[j], cur[j + 1])) for j in range(len(cur) - 1)]
            ret = bmesh.ops.extrude_edge_only(bm, edges=edges)
            nv = [e for e in ret['geom'] if isinstance(e, bmesh.types.BMVert)]
            nv.sort(key=lambda v: min(range(len(cur)), key=lambda j: (cur[j].co - v.co).length))
            cn = neck.lerp(neck_u, min(1, max(0, (hc - neck.z) / max(1e-3, neck_u.z - neck.z))))
            bsl = body_slab(hc, [0], 0.006); bsl = bsl[np.abs(bsl[:, 0]) < 0.065]
            rr = max(0.068, (np.max(np.hypot(bsl[:, 0], bsl[:, 1] - cn.y)) + 0.014) if len(bsl) else 0.07)
            for j, v in enumerate(nv):
                r = math.radians(TH[j]); v.co = Vector((rr * math.sin(r), cn.y - rr * math.cos(r), hc))
            cur = nv
    for v in bm.verts:
        if abs(v.co.x) < 0.004: v.co.x = 0.0
    finish(ob, bm)
    return ob

JACKET = build_top('Jacket', 0.945, 1.335, 0.028, 0.02, 1.0,
                   lambda u: 0.082 - 0.02 * u if u < 0.88 else 0.047, [1.36, 1.39, 1.41], True)
TEE = build_top('Tshirt', 0.92, 1.335, 0.012, 0.0, 0.42, lambda u: 0.084 - 0.016 * u, [1.355], False)
VEST = build_top('Vest', 0.985, 1.335, 0.034, 0.0, 0, None, None, False)

# ================================================================= PANTS (cargo, two legs from one hip block)
def build_pants():
    ob = new_obj('Pants'); bm = bmesh.new()
    hipL = []
    hip_levels = [1.0, 0.95, 0.9, 0.85, 0.8]
    for h in hip_levels:
        b = body_slab(h, [0, 3]); b = b[b[:, 0] > -0.005]
        fr = front_run(h, 0.0)
        a = max(b[:, 0].max() + 0.018, fr[1] if fr and fr[1] < 0.25 else 0)
        yf, yb = b[:, 1].min() - 0.018, b[:, 1].max() + 0.018
        sd = side_span(h)
        if sd: yf = min(yf, max(sd[0], yf - 0.02)); yb = max(yb, min(sd[1], yb + 0.02))
        cy = (yf + yb) / 2
        hipL.append([bm.verts.new(p) for p in half_loop(0, cy, h, a, yf - cy, yb - cy, 3.2)])
    for i in range(len(hipL) - 1):
        for j in range(len(TH) - 1): bm.faces.new((hipL[i][j], hipL[i][j + 1], hipL[i + 1][j + 1], hipL[i + 1][j]))
    # crotch: the bottom of the half block becomes the leg's first loop (arc + a crotch point on x = 0)
    bot = hipL[-1]
    crotch = bm.verts.new(Vector((0, (bot[0].co.y + bot[-1].co.y) / 2, 0.775)))
    loop = [bot[0]] + bot[1:-1] + [bot[-1], crotch]               # front centre, side arc, back centre, crotch (closed)
    hp, kn, an = wpos('lThighBend'), wpos('lShin'), wpos('lFoot')
    cur = loop
    for h in [0.75] + list(np.arange(0.71, 0.069, -0.045)) + [0.07]:
        axis = hp.lerp(kn, (hp.z - h) / (hp.z - kn.z)) if h > kn.z else kn.lerp(an, min(1, (kn.z - h) / (kn.z - an.z)))
        fr = front_run(h, axis.x)
        if fr and abs(fr[0] - axis.x) < 0.08: cx, a = fr[0], fr[1]
        else: cx, a = axis.x, 0.08
        sd = side_span(h); dy = min((sd[1] - sd[0]) / 2, 0.1) if sd else 0.08
        b = BP[(np.abs(BP[:, 2] - h) < 0.008) & (BP[:, 0] > 0.0) & np.isin(BCAT, [3, 0])]
        if len(b):
            a = max(a, (b[:, 0].max() - b[:, 0].min()) / 2 + 0.016); dy = max(dy, (b[:, 1].max() - b[:, 1].min()) / 2 + 0.016)
            cx = min(max(cx, b[:, 0].min() + a - 0.004), b[:, 0].max() - a + 0.004 + 0.03)
        cy = axis.y
        edges = [bm.edges.get((cur[j], cur[(j + 1) % len(cur)])) or bm.edges.new((cur[j], cur[(j + 1) % len(cur)])) for j in range(len(cur))]
        ret = bmesh.ops.extrude_edge_only(bm, edges=edges)
        nv = [e for e in ret['geom'] if isinstance(e, bmesh.types.BMVert)]
        nv.sort(key=lambda v: min(range(len(cur)), key=lambda j: (cur[j].co - v.co).length))
        PHI = [-45, 0, 45, 90, 135, 180, 225, 270]      # front-inner, front, front-outer, outer, back-outer, back, back-inner, crotch
        e = 2 / 2.4
        for j, v in enumerate(nv):
            r = math.radians(PHI[j]); ss, cc = math.sin(r), math.cos(r)
            v.co = Vector((cx + a * math.copysign(abs(ss) ** e, ss), cy - dy * math.copysign(abs(cc) ** e, cc), h))
        cur = nv
    for v in bm.verts:
        if abs(v.co.x) < 0.004: v.co.x = 0.0
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    finish(ob, bm)
    return ob
PANTS = build_pants()

# ---------------------------------------------------------------- UVs: the sheet projected per face (posed space)
def project_sheet(ob):
    me = ob.data; uvl = me.uv_layers.new(name='UVMap')
    for p in me.polygons:
        n = p.normal
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            row = row_of(co.z)
            if abs(n.y) >= abs(n.x) * 0.9: col = CX + co.x / K if n.y < 0 else CXB - co.x / K
            else: col = CXS[0] + co.y / K
            uvl.data[li].uv = (col / SW, 1 - row / SH)
def project_tee(ob):
    me = ob.data; uvl = me.uv_layers.new(name='UVMap')
    for p in me.polygons:
        front = p.normal.y < 0
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            u = 0.25 + co.x / 0.8 if front else 0.75 - co.x / 0.8
            uvl.data[li].uv = (u, (co.z - 0.9) / 0.55)
for ob in (JACKET, PANTS): project_sheet(ob)
project_tee(TEE)
exec(open(ROOT + 'tools/clonex/blextras.py').read())     # VEST pattern pieces from the supplied vest texture
vest_from_texture(VEST)

# ---------------------------------------------------------------- weights from the suit, then un-skin to the bind pose
def kd_for(cats):
    idx = np.nonzero(np.isin(BCAT, cats))[0]; t = kdtree.KDTree(len(idx))
    for k, i in enumerate(idx): t.insert(Vector(BP[i]), int(i))
    t.balance(); return t
KD = {c: kd_for(c) for c in [(0,), (1, 2), (0, 3), (3,)]}
inv_aw = AW.inverted()
SK = {pb.name: pb.matrix @ pb.bone.matrix_local.inverted() for pb in arm.pose.bones}
def bind(ob, cat_of):
    me = ob.data
    groups = {}
    for v in me.vertices:
        nn = KD[cat_of(v)].find_n(v.co, 6)
        acc = {}
        for co, i, d in nn:
            w = 1 / (d + 0.004)
            for g, gw in BW[i]: acc[g] = acc.get(g, 0) + gw * w
        top = sorted(acc.items(), key=lambda e: -e[1])[:4]; s = sum(w for _, w in top) or 1
        ws = [(g, w / s) for g, w in top]
        # un-skin: v_rest = (sum w_i S_i)^-1 v  (armature space)
        M = Matrix(((0, 0, 0, 0), (0, 0, 0, 0), (0, 0, 0, 0), (0, 0, 0, 0)))
        for g, w in ws: M = M + SK[g] * w
        va = inv_aw @ v.co
        v.co = AW @ (M.inverted_safe() @ va)
        for g, w in ws:
            vg = groups.get(g) or ob.vertex_groups.new(name=g); groups[g] = vg
            vg.add([v.index], w, 'REPLACE')
    me.update()
    md = ob.modifiers.new('Armature', 'ARMATURE'); md.object = arm
    ob.parent = arm; ob.matrix_parent_inverse = arm.matrix_world.inverted()
def sleeve_of(ob):
    g = ob.vertex_groups['PART_SLEEVE'].index
    S = {v.index for v in ob.data.vertices for e in v.groups if e.group == g and e.weight > 0.5}
    ob.vertex_groups.remove(ob.vertex_groups['PART_SLEEVE'])
    return S
for ob in (JACKET, TEE, VEST):
    S = sleeve_of(ob); bind(ob, lambda v, S=S: (1, 2) if v.index in S else (0,))
bind(PANTS, lambda v: (0, 3) if v.co.z > 0.8 else (3,))

# ---------------------------------------------------------------- materials
def tex_mat(name, img=None, rough=0.8, color=(1, 1, 1, 1)):
    m = bpy.data.materials.new(name); m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']; p.inputs['Roughness'].default_value = rough
    p.inputs['Base Color'].default_value = color
    if img is not None:
        t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.image = img
        m.node_tree.links.new(t.outputs['Color'], p.inputs['Base Color'])
    return m
JACKET.data.materials.append(tex_mat('Jacket', sheet, 0.78))
# the sheet with the arms painted out of the pants (side view: sleeve, cuff and hand hang over the thigh; front/back:
# cuffs beside the waist) -- tools/clonex/pants_tex.py; same size, so the projected UVs are unchanged
pants_img = bpy.data.images.load(ROOT + 'assets/pants_tex.webp', check_existing=True)
PANTS.data.materials.append(tex_mat('Pants', pants_img, 0.85))
TEE.data.materials.append(tex_mat('Tshirt', None, 0.9, (0.95, 0.95, 0.95, 1)))
for ob in (JACKET, PANTS, TEE):
    for p in ob.data.polygons: p.use_smooth = True

# ================================================================= METAJACKET (the supplied jacket itself, worn as-is)
# Its mesh is in a T-pose, in cm with its own origin. Worn at its original size: 0.01 x 1.024 (this rig is the
# CloneX scaled 1.024 to 170 cm), hood made for the bare CloneX head. (0.79 x 0.01 would fit the body closer:
# torso half-width ~0.17 m, shoulders 0.19 m, sleeve ends at the wrist); the sleeve axis (z 50.4) goes onto the arm
# line and the sleeve centre (y 9.1) onto the arm. Weights come from the T-posed suit, then it is un-skinned to the bind pose.
MJ_PATH = '/root/.claude/uploads/67972085-f3a2-58a8-968a-5a2b60843958/4520cc1e-meta_jacket_1_1.glb'
import os
def wear_metajacket(k=0.012, dy=0.06, dz=0.04):
    saved = {pb.name: pb.matrix_basis.copy() for pb in arm.pose.bones}
    for pb in arm.pose.bones: pb.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()
    for sg, L in [(1, 'l'), (-1, 'r')]:
        a = wpos(L + 'ShldrBend'); aim(L + 'ShldrBend', L + 'ForearmBend', a + Vector((sg, 0, 0)))
        a = wpos(L + 'ForearmBend'); aim(L + 'ForearmBend', L + 'Hand', a + Vector((sg, 0, 0)))
    dg = bpy.context.evaluated_depsgraph_get()
    se = suit.evaluated_get(dg); sm = se.to_mesh()
    BPT = np.array([tuple(se.matrix_world @ v.co) for v in sm.vertices]); se.to_mesh_clear()
    shl = wpos('lShldrBend')
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=MJ_PATH)
    new = [o for o in bpy.data.objects if o not in before]
    parts = [o for o in new if o.type == 'MESH']
    # placement = one uniform scale + one translation: the sleeves' axis is put on the arm (T-pose), nothing reshaped
    S = Matrix.Scale(k, 4)
    for o in parts:
        o.data = o.data.copy(); o.data.transform(S @ o.matrix_world)
        o.parent = None; o.matrix_world = Matrix.Identity(4)
    SLEEVE = {'group1_2', 'defaultMaterial_21'}
    sv = np.array([tuple(v.co) for o in parts if (o.name in SLEEVE or o.data.name in SLEEVE) for v in o.data.vertices])
    sv = sv[(sv[:, 0] > 0.30) & (sv[:, 0] < 0.42)]
    AP_ = BPT[np.isin(BCAT, (1,))]; AP_ = AP_[(AP_[:, 0] > 0.30) & (AP_[:, 0] < 0.42)]
    off = Vector((0, AP_[:, 1].mean() - (sv[:, 1].min() + sv[:, 1].max()) / 2, AP_[:, 2].mean() - (sv[:, 2].min() + sv[:, 2].max()) / 2))
    print('MJ_PLACE k', k, 'off', tuple(round(x, 4) for x in off))
    for o in parts: o.data.transform(Matrix.Translation(off))
    # the only change to the jacket itself: the hood (with its headphones) is moved back as it is, so the head fits
    # inside (blhood3 search: 0 crossings at 6 cm); the move fades out towards the collar so the neckline stays put
    HOOD = {'group1', 'group1_3', 'defaultMaterial_19', 'defaultMaterial_22'}
    head_z0 = wpos('head').z
    for o in parts:
        dn = o.data.name; nm = o.name
        is_hood = nm in HOOD or dn in HOOD or dn.startswith(('group1.', 'group1_3.'))
        is_headgear = dn.startswith(('ears', 'holos_2'))
        if not (is_hood or is_headgear): continue
        for v in o.data.vertices:
            h = 1.0 if is_headgear else min(1.0, max(0.0, (v.co.z - (head_z0 - 0.10)) / 0.10))
            h = h * h * (3 - 2 * h)
            v.co.y += dy * h; v.co.z += dz * h
    for o in new:
        if o.type != 'MESH': bpy.data.objects.remove(o, do_unlink=True)
    # rigid parts keep their shape: beads / chest screen / holograms ride on the upper chest, the hood's top and
    # the headphones on the head; marked before the join with a vertex group that names the bone
    head_z = wpos('head').z
    for o in parts:
        mats = {m.name for m in o.data.materials if m}
        dn = o.data.name
        bone = None
        if dn.startswith(('ears', 'holos_2')): bone = 'head'
        elif mats & {'blinn3SG', 'blinn4SG', 'blinn7SG'}: bone = 'chestUpper'
        if bone:
            g = o.vertex_groups.new(name='RIGID_' + bone); g.add([v.index for v in o.data.vertices], 1.0, 'REPLACE')
        if dn in ('group1', 'group1_3') or dn.startswith(('group1.', 'group1_3.')):   # the hood and its lining
            g = o.vertex_groups.new(name='RIGID_head')        # head share rises with height: no seam at the neck
            for v in o.data.vertices:
                h = min(1.0, max(0.0, (v.co.z - (head_z - 0.03)) / 0.09)); h = h * h * (3 - 2 * h)
                if h > 0: g.add([v.index], h, 'REPLACE')
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts: o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = 'MetaJacket'
    V = np.array([tuple(v.co) for v in ob.data.vertices])
    print('METAJACKET', len(V), V.min(0).round(3), V.max(0).round(3))
    # ---- measure sleeve vs arm (T-pose, arms along +-x)
    wrl = wpos('lHand')
    AP = BPT[np.isin(BCAT, (1,))]
    for xb in np.linspace(shl.x + 0.02, wrl.x + 0.06, 14):
        for sg in (1,):
            a = AP[np.abs(AP[:, 0] * sg - xb) < 0.01]; j = V[np.abs(V[:, 0] * sg - xb) < 0.01]
            if len(a) == 0 or len(j) == 0: print('SLV', round(xb, 3), len(a), len(j)); continue
            ac = a[:, 1:].mean(0); jc = (j[:, 1:].min(0) + j[:, 1:].max(0)) / 2
            ar = np.abs(a[:, 1:] - ac).max(0); jr = (j[:, 1:].max(0) - j[:, 1:].min(0)) / 2
            print('SLV', round(xb, 3), 'arm c', ac.round(3), 'r', ar.round(3), '| jkt c', jc.round(3), 'r', jr.round(3))
    # weights: sleeves from the arms, the rest from the torso / neck; the armpit band may take either
    kd = {}
    for cats in [(0,), (1, 2), (0, 1, 2)]:
        idx = np.nonzero(np.isin(BCAT, cats))[0]; t = kdtree.KDTree(len(idx))
        for i in idx: t.insert(Vector(BPT[i]), int(i))
        t.balance(); kd[cats] = t
    SKT = {pb.name: pb.matrix @ pb.bone.matrix_local.inverted() for pb in arm.pose.bones}
    inv = AW.inverted(); groups = {}
    rigid = {g.index: g.name[6:] for g in ob.vertex_groups if g.name.startswith('RIGID_')}
    for v in ob.data.vertices:
        rr = max(((rigid[e.group], e.weight) for e in v.groups if e.group in rigid), key=lambda e: e[1], default=(None, 0.0))
        rb = rr[0] if rr[1] > 0.999 else None
        if rb:
            M = SKT[rb]; v.co = AW @ (M.inverted_safe() @ (inv @ v.co))
            vg = groups.get(rb) or ob.vertex_groups.new(name=rb); groups[rb] = vg
            vg.add([v.index], 1.0, 'REPLACE'); continue
        # torso weights -> arm weights blended across the shoulder, only at sleeve height: no hard switch, so the
        # body panel does not get torn across the chest when the arms come down
        ax = abs(v.co.x)
        t = 0.0 if v.co.z < shl.z - 0.2 else min(1.0, max(0.0, (ax - (shl.x + 0.06)) / 0.12))
        t = t * t * (3 - 2 * t)
        acc = {}
        for cats, wt in (((0,), 1 - t), ((1, 2), t)):
            if wt <= 1e-4: continue
            part = {}
            for co, i, d in kd[cats].find_n(v.co, 6):
                w = 1 / (d + 0.004)
                for g, gw in BW[i]: part[g] = part.get(g, 0) + gw * w
            ps = sum(part.values()) or 1
            for g, w in part.items(): acc[g] = acc.get(g, 0) + wt * w / ps
        if rr[1] > 0:                                     # partly rigid (hood bottom): mix in the fixed bone
            sa = sum(acc.values()) or 1
            acc = {g: w / sa * (1 - rr[1]) for g, w in acc.items()}; acc[rr[0]] = acc.get(rr[0], 0) + rr[1]
        top = sorted(acc.items(), key=lambda e: -e[1])[:4]; sw = sum(w for _, w in top) or 1
        ws = [(g, w / sw) for g, w in top]
        M = Matrix(((0, 0, 0, 0), (0, 0, 0, 0), (0, 0, 0, 0), (0, 0, 0, 0)))
        for g, w in ws: M = M + SKT[g] * w
        v.co = AW @ (M.inverted_safe() @ (inv @ v.co))
        for g, w in ws:
            vg = groups.get(g) or ob.vertex_groups.new(name=g); groups[g] = vg
            vg.add([v.index], w, 'REPLACE')
    for g in [g for g in ob.vertex_groups if g.name.startswith('RIGID_')]: ob.vertex_groups.remove(g)
    ob.data.update()
    md = ob.modifiers.new('Armature', 'ARMATURE'); md.object = arm
    ob.parent = arm; ob.matrix_parent_inverse = arm.matrix_world.inverted()
    for m in ob.data.materials:
        if m: m.use_backface_culling = False
    for pb in arm.pose.bones: pb.matrix_basis = saved[pb.name]   # back to the sheet pose for the steps after
    bpy.context.view_layer.update()
    return ob
import os
# 0.012 (1.17x the original size): the smallest size whose hood holds the head once the sleeves sit on the arms;
# the jacket is placed by its sleeves, the hood alone is moved 6 cm back (blhood3 search)
METAJACKET = wear_metajacket(float(os.environ.get('MJ_K', '0.012')), float(os.environ.get('MJ_DY', '0.06')), float(os.environ.get('MJ_DZ', '0.0')))
bpy.data.objects.remove(JACKET, do_unlink=True)   # the box-modelled jacket is replaced by the MetaJacket

# the body (suit) is used exactly as supplied: no faces removed, its own material
# back to the bind pose
for pb in arm.pose.bones: pb.matrix_basis = Matrix.Identity(4)
bpy.context.view_layer.update()
CLOTHES = [METAJACKET, PANTS, TEE, VEST]
# the body stays as supplied, so where it would show through a box-modelled garment the garment gives way: each
# garment vertex is kept at least `gap` outside the nearest body surface (along the body normal), bind pose
_bw = suit.matrix_world; _bn = _bw.to_3x3().inverted().transposed()
_BV = [(_bw @ v.co, (_bn @ v.normal).normalized()) for v in suit.data.vertices]
_kt = kdtree.KDTree(len(_BV))
for _i, (_c, _n) in enumerate(_BV): _kt.insert(_c, _i)
_kt.balance()
def clear_body(ob, gap):
    W = ob.matrix_world; Wi = W.inverted(); moved = 0
    for v in ob.data.vertices:
        p = W @ v.co; push = 0.0; dirn = None
        for c, i, d in _kt.find_n(p, 8):
            bc, bn = _BV[i]; s_ = (p - bc).dot(bn)
            if s_ < gap and gap - s_ > push and d < 0.06: push, dirn = gap - s_, bn
        if dirn is not None:
            v.co = Wi @ (p + dirn * push); moved += 1
    ob.data.update(); return moved
print('CLEAR', 'Pants', clear_body(PANTS, 0.009), 'Tshirt', clear_body(TEE, 0.006), 'Vest', clear_body(VEST, 0.02))
EXTRAS = build_extras_bind_pose()
print('CLOTHES', [(o.name, len(o.data.vertices)) for o in CLOTHES], 'CXS', CXS[0])
