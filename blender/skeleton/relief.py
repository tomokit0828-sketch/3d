# Round 17: relief cuts, as a machined joint gets a relief where the mating link swings past.
# For each pair "cut<by" and each pose where they overlap, the cut part loses the region the posed "by" part occupies:
# the "by" vertices within RAD of the overlap, as a convex hull (always a closed manifold, so the exact boolean is
# reliable: r17a's cutters were the whole neighbour offset along its normals, which self-intersected and the boolean
# returned garbage, bounding boxes moved by 18-342 mm), grown by OFF. A difference only removes material.
#   used by build_skeleton.py (exec, with PARTS, BM, BI, POSES in scope), or standalone on a built GLB:
#   blender -b --factory-startup -P blender/skeleton/relief.py -- blender/check/body.json in.glb out.glb
import bpy, bmesh, os, sys, json
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

# only where the neighbour passes away from an articular contact (r17: cutting C1 under the skull, or the T1 disc
# under T1, opened that joint by 3.7-4.7 mm in another pose; the clavicle's bearing seat shell vanished in the cut)
RELIEF_PAIRS = 'lTibia<lFemur,rTibia<rFemur,lClavicle<lShoulderBearing,Disc_T1<Vertebra_C7'

def _inside(tree, q):
    votes = 0
    for d in (Vector((0.577, 0.577, 0.577)), Vector((-0.6, 0.48, 0.64)), Vector((0.31, -0.8, 0.51))):
        n, o = 0, q.copy()
        for _ in range(40):
            h = tree.ray_cast(o, d)
            if h[0] is None: break
            n += 1; o = h[0] + d * 1e-5
        votes += n % 2
    return votes >= 2

def _vol(me):
    bm = bmesh.new(); bm.from_mesh(me); v = abs(bm.calc_volume(signed=False)); bm.free(); return v

def _shells(me):
    """vertex index sets of the mesh's loose parts"""
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table(); seen, out = set(), []
    for v in bm.verts:
        if v.index in seen: continue
        st, comp = [v], {v.index}; seen.add(v.index)
        while st:
            x = st.pop()
            for e in x.link_edges:
                y = e.other_vert(x)
                if y.index not in seen: seen.add(y.index); comp.add(y.index); st.append(y)
        out.append(comp)
    bm.free(); return out

def cut_by_shell(me0, cutter, solver):
    """a new mesh: me0 minus the cutter, one loose part at a time (a part made of overlapping shells, such as C1 or the
    clavicle with its bearing rings, is not one closed volume: the exact boolean dropped a shell, or with self
    intersection fused them into non-manifold edges). Shells away from the cutter are kept as they are."""
    cb = [min(v.co[k] for v in cutter.data.vertices) for k in range(3)] + [max(v.co[k] for v in cutter.data.vertices) for k in range(3)]
    out = bmesh.new()
    for comp in _shells(me0):
        bm = bmesh.new(); bm.from_mesh(me0); bm.verts.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index not in comp], context='VERTS')
        lo = [min(v.co[k] for v in bm.verts) for k in range(3)]; hi = [max(v.co[k] for v in bm.verts) for k in range(3)]
        if any(hi[k] < cb[k] or lo[k] > cb[k + 3] for k in range(3)):
            me = bpy.data.meshes.new('shell'); bm.to_mesh(me); bm.free()
        else:
            me = bpy.data.meshes.new('shell'); bm.to_mesh(me); bm.free()
            ob = bpy.data.objects.new('shell', me); bpy.context.scene.collection.objects.link(ob)
            for o_ in bpy.context.view_layer.objects: o_.select_set(False)
            bpy.context.view_layer.objects.active = ob; ob.select_set(True)
            bo = ob.modifiers.new('b', 'BOOLEAN'); bo.operation = 'DIFFERENCE'; bo.solver = solver; bo.object = cutter
            bpy.ops.object.modifier_apply(modifier='b'); ob.select_set(False); bpy.data.objects.remove(ob)
        tmp = bmesh.new(); tmp.from_mesh(me)
        vm = {v: out.verts.new(v.co) for v in tmp.verts}
        for f in tmp.faces:
            try: out.faces.new([vm[v] for v in f.verts])
            except ValueError: pass
        tmp.free(); bpy.data.meshes.remove(me)
    res = me0.copy(); out.to_mesh(res); out.free()
    for m_ in me0.materials if False else []: pass
    return res

def relief(PARTS, BM, BI, POSES, pairs=RELIEF_PAIRS, RAD=0.012, OFF=0.0008, MAXBB=0.006):
    byn = {o.name.split('.')[0]: o for o in PARTS}
    def mot(b, p): return BM[p][BI[b]] @ BM['rest'][BI[b]].inverted()
    for pr in [x.split('<') for x in pairs.split(',') if '<' in x]:
        cn, bn = pr
        if cn not in byn or bn not in byn: print('RELIEF missing', cn, bn, flush=True); continue
        oc, ob = byn[cn], byn[bn]
        if oc.get('follow') == 'blend' or ob.get('follow') == 'blend': print('RELIEF skip blended', cn, bn, flush=True); continue
        did = []
        for p in POSES:
            T = mot(oc['bone'], p).inverted() @ mot(ob['bone'], p)
            Vb = [T @ v.co for v in ob.data.vertices]; Fb = [tuple(f.vertices) for f in ob.data.polygons]
            tb = BVHTree.FromPolygons(Vb, Fb, epsilon=0.0)
            lo = [min(q[k] for q in Vb) for k in range(3)]; hi = [max(q[k] for q in Vb) for k in range(3)]
            Q = [v.co.copy() for v in oc.data.vertices if all(lo[k] - 1e-3 < v.co[k] < hi[k] + 1e-3 for k in range(3))]
            Q = [q for q in Q if _inside(tb, q)]
            if not Q: continue
            # the neighbour's vertices near the overlap -> convex hull, grown by OFF from its centroid
            kd = KDTree(len(Q))
            for i, q in enumerate(Q): kd.insert(q, i)
            kd.balance()
            H = [q for q in Vb if kd.find(q)[2] < RAD]
            if len(H) < 8: continue
            bm = bmesh.new()
            for q in H: bm.verts.new(q)
            bmesh.ops.convex_hull(bm, input=bm.verts[:], use_existing_faces=False)
            for v in [v for v in bm.verts if not v.link_faces]: bm.verts.remove(v)
            bm.normal_update(); base = [(v.co.copy(), v.normal.copy()) for v in bm.verts]; hull = bm
            keep = oc.data.copy(); n0 = len(oc.data.vertices)
            bb0 = [min(v.co[k] for v in oc.data.vertices) for k in range(3)] + [max(v.co[k] for v in oc.data.vertices) for k in range(3)]
            ok, why = False, []
            # exact boolean variants, first that gives a closed part with a near outline wins: plain; self-intersection
            # aware (parts made of overlapping shells: C1, clavicles); plain with the cutter grown a little more
            for solver, off in (('EXACT', OFF), ('EXACT', OFF * 1.7), ('FAST', OFF), ('FAST', OFF * 1.7)):
                for v, (q, n) in zip(hull.verts, base): v.co = q + n * off
                me = bpy.data.meshes.new('reliefcut'); hull.to_mesh(me)
                co = bpy.data.objects.new('reliefcut', me); bpy.context.scene.collection.objects.link(co)
                oc.data = cut_by_shell(keep, co, solver)
                bpy.data.objects.remove(co)
                bmc = bmesh.new(); bmc.from_mesh(oc.data)
                bmesh.ops.remove_doubles(bmc, verts=bmc.verts[:], dist=1e-6); bmesh.ops.dissolve_degenerate(bmc, edges=bmc.edges[:], dist=1e-6)
                bmesh.ops.triangulate(bmc, faces=bmc.faces[:]); bmc.to_mesh(oc.data); oc.data.update()
                nm = sum(1 for e in bmc.edges if not e.is_manifold); bmc.free(); nv = len(oc.data.vertices)
                bb1 = [min(v.co[k] for v in oc.data.vertices) for k in range(3)] + [max(v.co[k] for v in oc.data.vertices) for k in range(3)] if nv else None
                mv = None if not bb1 else max(abs(bb1[k] - bb0[k]) for k in range(6))
                if mv is not None and mv <= MAXBB and not nm and len(_shells(oc.data)) == len(_shells(keep)) and _vol(oc.data) > 0.95 * _vol(keep): ok = True; break   # no shell may vanish or split off, <= 5 % of the volume goes
                why.append((solver, round(off * 1000, 2), None if mv is None else round(mv * 1000, 1), nm))
            hull.free()
            if not ok:
                oc.data = keep; print('RELIEF refused', cn, '<', bn, p, 'inside', len(Q), 'tries (self, off mm, bbox mm, nonmanifold)', why, flush=True); continue
            for f in oc.data.polygons: f.use_smooth = True
            did.append((p, len(Q), nv - n0, round(mv * 1000, 1)))
        print('RELIEF', cn, '<', bn, did, flush=True)

if __name__ == '__main__' and '--' in sys.argv:
    argv = sys.argv[sys.argv.index('--') + 1:]; BODY, GIN, GOUT = argv[:3]
    D = json.load(open(BODY)); BI = {n: i for i, n in enumerate(D['bones'])}; POSES = list(D['poses'].keys())
    def M4(a): return Matrix(((a[0], a[4], a[8], a[12]), (a[1], a[5], a[9], a[13]), (a[2], a[6], a[10], a[14]), (a[3], a[7], a[11], a[15])))
    BM = {p: [M4(m) for m in D['poses'][p]['bones']] for p in POSES}
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    bpy.ops.import_scene.gltf(filepath=GIN)
    C = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))   # glTF import is Z-up: back to Y-up
    PARTS = []
    for o in list(bpy.data.objects):
        if o.type != 'MESH' or 'bone' not in o: continue
        mw = C @ o.matrix_world
        o.parent = None; o.data.transform(mw); o.matrix_world = Matrix.Identity(4); PARTS.append(o)
        bm_ = bmesh.new(); bm_.from_mesh(o.data); bmesh.ops.remove_doubles(bm_, verts=bm_.verts[:], dist=1e-7); bm_.to_mesh(o.data); bm_.free()   # glTF splits vertices at seams
    for o in list(bpy.data.objects):
        if o not in PARTS: bpy.data.objects.remove(o)
    relief(PARTS, BM, BI, POSES, os.environ.get('SKEL_RELIEF_PAIRS', RELIEF_PAIRS), RAD=float(os.environ.get('RELIEF_RAD', '0.012')), MAXBB=float(os.environ.get('RELIEF_MAXBB', '0.006')))
    for o in bpy.data.objects: o.select_set(o in PARTS)
    bpy.ops.export_scene.gltf(filepath=GOUT, export_format='GLB', use_selection=True, export_yup=False, export_extras=True, export_apply=True)
    print('WROTE', GOUT, flush=True)
