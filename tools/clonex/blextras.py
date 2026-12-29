# Extras rebuilt from the supplied blend's own textures, whose meshes are not in the file (exec'd by blclothes.py):
#  - VEST: a plate carrier. Its texture atlas holds the front and back panels laid flat; their outlines (taken from
#    the M map, tools/clonex/vest_mask.npy, see README) are the sewing pattern. A torso shell is cut to those outlines,
#    each panel at its own atlas scale, given 1 cm of thickness and textured with the atlas itself.
#  - MASK: the "ウイルス" safety mask. Its mesh was deleted from the blend, but its shape keys were left in the file:
#    the vertex positions of the basis and of all 51 ARKit shapes. tools/clonex/recon_mask.py re-meshes that point
#    cloud; here it is skinned to the head and gets the 51 shapes back, its texture's front panel mapped on.
#  - CHAIN: a gold curb chain round the base of the neck, links textured with the gold cable maps.
#  - SHAPE_UP: the supplied buzz-cut mesh, with its own textures connected (they were not wired in the blend).
import bpy, bmesh, math, numpy as np
from mathutils import Vector, Matrix, kdtree

_VMASK = np.load(ROOT + 'tools/clonex/vest_mask.npy')            # 512 x 512, top-down, True inside a panel
# panel boxes in the atlas (u, top-down v): front = left island, back = right island
_PANEL = {'front': (0.006, 0.436, 0.012, 0.531), 'back': (0.506, 0.979, 0.031, 0.516)}

def _img(n):
    return bpy.data.images.get(n)
def pbr_mat(name, d=None, n=None, rough=0.8, metal=0.0, color=(1, 1, 1, 1)):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree
    p = nt.nodes['Principled BSDF']; p.inputs['Roughness'].default_value = rough; p.inputs['Metallic'].default_value = metal
    p.inputs['Base Color'].default_value = color
    if d is not None:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = d; nt.links.new(t.outputs['Color'], p.inputs['Base Color'])
    if n is not None:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = n; t.image.colorspace_settings.name = 'Non-Color'
        nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(t.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], p.inputs['Normal'])
    return m
def _shrink(img, size):
    if img is not None and img.size[0] > size: img.scale(size, size)
    return img

_VSDF = np.load(ROOT + 'tools/clonex/vest_sdf.npy')               # signed distance to the panel outlines, atlas px (512)
def _sdf(u, v):
    """bilinear signed distance (px, > 0 inside) and its gradient at atlas (u, top-down v)"""
    x, y = np.clip(u * 512 - 0.5, 0, 510.999), np.clip(v * 512 - 0.5, 0, 510.999)
    i, j = int(y), int(x); fy, fx = y - i, x - j
    a, b, c, d = _VSDF[i, j], _VSDF[i, j + 1], _VSDF[i + 1, j], _VSDF[i + 1, j + 1]
    val = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
    gx = ((b - a) * (1 - fy) + (d - c) * fy); gy = ((c - a) * (1 - fx) + (d - b) * fx)
    return val, gx, gy

def vest_from_texture(ob, hem=0.985, top=1.37):
    me = ob.data; bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    H = top - hem
    def scale(side):
        u0, u1, v0, v1 = _PANEL[side]; return H / (v1 - v0), (u0 + u1) / 2, v1
    def uv_of(co, side):
        S, uc, v1 = scale(side)
        return (uc + co.x / S if side == 'front' else uc - co.x / S), v1 - (co.z - hem) / S
    side_of = {}
    for v in bm.verts:
        ny = sum(f.normal.y for f in v.link_faces)
        side_of[v] = 'front' if ny < 0 else 'back'
    kill = []
    for f in bm.faces:
        side = 'front' if f.normal.y < 0 else 'back'
        uvs = [uv_of(l.vert.co, side) for l in f.loops]
        cu = sum(a for a, _ in uvs) / len(uvs); cv = sum(b for _, b in uvs) / len(uvs)
        if _sdf(cu, cv)[0] < 0: kill.append(f)
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    # small islands left beside the panels (where the shell's sides touch a panel's edge) are dropped
    seen, comps = set(), []
    for f in bm.faces:
        if f in seen: continue
        comp, stack = [], [f]; seen.add(f)
        while stack:
            g = stack.pop(); comp.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h not in seen: seen.add(h); stack.append(h)
        comps.append(comp)
    big = max(len(c) for c in comps)
    bmesh.ops.delete(bm, geom=[f for c in comps if len(c) < 0.05 * big for f in c], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    # the cut edge onto the panel outline: boundary vertices step along the distance field to its zero line
    # (atlas offsets back to metres: u -> x, v -> z), then relax along the boundary
    bnd = [v for v in bm.verts if v.is_boundary]
    for it in range(4):
        for v in bnd:
            side = side_of.get(v, 'front'); S, uc, v1 = scale(side)
            u, vv = uv_of(v.co, side); val, gx, gy = _sdf(u, vv); g2 = gx * gx + gy * gy
            if g2 < 1e-6: continue
            du, dv = -val * gx / g2 / 512, -val * gy / g2 / 512
            v.co.x += du * S * (1 if side == 'front' else -1); v.co.z -= dv * S
        for v in bnd:
            nb = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
            if len(nb) == 2: v.co = v.co * 0.5 + (nb[0].co + nb[1].co) * 0.25
    uvl = bm.loops.layers.uv.new('UVMap')
    for f in bm.faces:
        side = 'front' if f.normal.y < 0 else 'back'
        for l in f.loops:
            u, vv = uv_of(l.vert.co, side); l[uvl].uv = (u, 1 - vv)
    bm.to_mesh(me); bm.free()
    sol = ob.modifiers.new('Solid', 'SOLIDIFY'); sol.thickness = 0.01; sol.offset = -1; sol.use_rim = True
    bpy.context.view_layer.objects.active = ob; bpy.ops.object.modifier_apply(modifier='Solid')
    d = _shrink(_img('M_BRWN_TCTCL_Vest_D'), 1024); n = _shrink(_img('M_BRWN_TCTCL_Vest_N'), 1024)
    ob.data.materials.append(pbr_mat('Vest', d, n, 0.75))
    for p in ob.data.polygons: p.use_smooth = True
    print('VEST faces', len(ob.data.polygons), 'cut', len(kill), 'edge verts', len(bnd))

def _weights_from(src, idxs):
    """averaged vertex-group weights of src vertices idxs (top 4, normalised)"""
    names = {g.index: g.name for g in src.vertex_groups}; acc = {}
    for i in idxs:
        for e in src.data.vertices[i].groups:
            if e.weight > 1e-4: acc[names[e.group]] = acc.get(names[e.group], 0) + e.weight
    top = sorted(acc.items(), key=lambda t: -t[1])[:4]; s = sum(w for _, w in top) or 1
    return [(g, w / s) for g, w in top]
def _skin(ob, wl):
    groups = {}
    for vi, ws in enumerate(wl):
        for g, w in ws:
            vg = groups.get(g) or ob.vertex_groups.new(name=g); groups[g] = vg; vg.add([vi], w, 'REPLACE')
    md = ob.modifiers.new('Armature', 'ARMATURE'); md.object = arm

def build_mask():
    """the supplied safety mask, re-meshed from its leftover shape keys (tools/clonex/recon_mask.py)"""
    R = np.load(ROOT + 'tools/clonex/mask_recon.npz')
    head = bpy.data.objects['CloneX_HeadGeo']
    me = bpy.data.meshes.new('SafetyMask')
    me.from_pydata([tuple(v) for v in R['verts']], [], [tuple(int(i) for i in f) for f in R['faces']])
    uvl = me.uv_layers.new(name='UVMap')
    for l in me.loops: uvl.data[l.index].uv = tuple(R['uv'][l.vertex_index])
    ob = bpy.data.objects.new('SafetyMask', me); bpy.context.scene.collection.objects.link(ob)
    ob.parent = head.parent; ob.matrix_parent_inverse = head.matrix_parent_inverse.copy(); ob.matrix_basis = head.matrix_basis.copy()
    kd = kdtree.KDTree(len(head.data.vertices))
    for i, v in enumerate(head.data.vertices): kd.insert(v.co, i)
    kd.balance()
    _skin(ob, [_weights_from(head, [i for _, i, _ in kd.find_n(v.co, 8)]) for v in me.vertices])
    ob.shape_key_add(name='Basis')
    for nm, D in zip(R['names'], R['deltas']):
        k = ob.shape_key_add(name='BS_Node_SFTY_Mask.' + str(nm), from_mix=False)
        for vi, v in enumerate(me.vertices): k.data[vi].co = v.co + Vector(tuple(D[vi]))
    me.update(); me.calc_normals() if hasattr(me, 'calc_normals') else None
    # outward normals (away from the face)
    c = sum((v.co for v in me.vertices), Vector()) / len(me.vertices)
    if sum(p.normal.y for p in me.polygons) > 0: me.flip_normals()
    d = _shrink(_img('M_SFTY_Mask_D'), 1024); n = _shrink(_img('M_SFTY_Mask_N'), 1024)
    me.materials.append(pbr_mat('SafetyMask', d, n, 0.7))
    for p in me.polygons: p.use_smooth = True
    print('MASK verts', len(me.vertices), 'shapes', len(R['names']))
    return ob

def build_chain():
    nl = AW @ arm.data.bones['neckLower'].head_local
    # path round the base of the neck, hanging lower at the front, kept 5 mm off the body
    pts = []
    for i in range(160):
        t = 2 * math.pi * i / 160
        front = ((1 + math.cos(t)) / 2) ** 2
        pts.append(Vector((0.072 * math.sin(t), nl.y - 0.066 * math.cos(t) - 0.012 * front, nl.z - 0.004 - 0.05 * front)))
    for it in range(6):
        for i, p in enumerate(pts):
            for c, j, dd in _kt.find_n(p, 6):
                bc, bn = _BV[j]; s_ = (p - bc).dot(bn)
                if s_ < 0.006 and dd < 0.05: p += bn * (0.006 - s_)
            pts[i] = p
        pts = [(pts[i - 1] + pts[i] * 2 + pts[(i + 1) % len(pts)]) / 4 for i in range(len(pts))]
    L = [0.0]
    for i in range(1, len(pts) + 1): L.append(L[-1] + (pts[i % len(pts)] - pts[i - 1]).length)
    n = int(L[-1] / 0.0085) // 2 * 2
    def at(s):
        s %= L[-1]; i = max(0, int(np.searchsorted(L, s)) - 1); f = (s - L[i]) / max(1e-9, L[i + 1] - L[i])
        a, b = pts[i % len(pts)], pts[(i + 1) % len(pts)]; return a.lerp(b, f), (b - a).normalized()
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap'); wl = []
    R, r, NM, NS = 0.0052, 0.0016, 12, 6
    for k in range(n):
        c, tng = at((k + 0.5) * L[-1] / n)
        out = Vector((c.x, c.y - nl.y, 0)).normalized()
        side = tng.cross(out).normalized(); out = side.cross(tng).normalized()
        if k % 2: out, side = side, -out            # every other link turned 90 degrees about the chain
        grid = []
        for a in range(NM):
            A = 2 * math.pi * a / NM; ring = []
            cen = c + tng * (R * 1.35 * math.cos(A)) + out * (R * 0.8 * math.sin(A))
            rad = (tng * math.cos(A) * 1.35 + out * math.sin(A) * 0.8).normalized()
            for b in range(NS):
                B = 2 * math.pi * b / NS
                ring.append(bm.verts.new(cen + rad * (r * math.cos(B)) + side * (r * math.sin(B))))
            grid.append(ring)
        for a in range(NM):
            for b in range(NS):
                q = (grid[a][b], grid[(a + 1) % NM][b], grid[(a + 1) % NM][(b + 1) % NS], grid[a][(b + 1) % NS])
                f = bm.faces.new(q)
                for l, (ua, vb) in zip(f.loops, ((a, b), (a + 1, b), (a + 1, b + 1), (a, b + 1))):
                    l[uvl].uv = (0.15 + 0.7 * ua / NM, vb / NS)
        j = _kt.find(c)[1]; ws = BW_BIND[j]
        wl += [ws] * (NM * NS)
    me = bpy.data.meshes.new('GoldChain'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('GoldChain', me); bpy.context.scene.collection.objects.link(ob)
    _skin(ob, wl); ob.parent = arm; ob.matrix_parent_inverse = arm.matrix_world.inverted()
    d = _shrink(_img('M_GLD_CBLE_D_2k'), 512); nn = _shrink(_img('M_GLD_CBLE_N_2k'), 512)
    me.materials.append(pbr_mat('GoldChain', d, nn, 0.28, 1.0))
    for p in me.polygons: p.use_smooth = True
    print('CHAIN links', n, 'len', round(L[-1], 3))
    return ob

def shape_up():
    o = bpy.data.objects.get('M_BLU_Shape_Up_Geo')
    if not o: return None
    d = _shrink(_img('M_BLU_Shape_Up_D'), 1024); n = _shrink(_img('M_BLU_Shape_Up_N'), 1024)
    o.data.materials.clear(); o.data.materials.append(pbr_mat('ShapeUp', d, n, 0.85))
    print('SHAPEUP', len(o.data.vertices), o.parent and o.parent.name)
    return o

def build_extras_bind_pose():
    global BW_BIND
    names = {g.index: g.name for g in suit.vertex_groups}
    BW_BIND = [[(names[e.group], e.weight) for e in v.groups if e.weight > 1e-4] for v in suit.data.vertices]
    BW_BIND = [sorted(w, key=lambda t: -t[1])[:4] for w in BW_BIND]
    BW_BIND = [[(g, x / (sum(y for _, y in w) or 1)) for g, x in w] for w in BW_BIND]
    return [build_mask(), build_chain(), shape_up()]
