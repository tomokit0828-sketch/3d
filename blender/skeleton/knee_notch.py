# Round 18: the femur's intercondylar notch, a clevis slot the tibia swings through in deep flexion.
# r16b in seiza (knee 148 deg): the back of the tibia head (it lies wholly behind the knee pivot: 4-62 mm) swung up behind
# the knee ball into the femur, 21-56 mm above the ball centre, 6.5 mm deep. A real femur leaves this space open: the
# tibial spines and cruciates sit in the notch between the condyles. A robot knee uses a clevis for the same reason.
# The cutter is the convex hull of the tibia's vertices that come inside the femur (in any pose, in the femur's
# frame), grown by CLR, swept straight out of the back of the femur. The narrow tibia (14 mm) makes it a slot, and the
# ball, which is a separate part, keeps carrying the joint. The slot is on the femur alone.
#   exec'd by build_skeleton.py (PARTS, BM, BI, POSES in scope) or standalone on a built GLB:
#   blender -b --factory-startup -P blender/skeleton/knee_notch.py -- blender/check/body.json in.glb out.glb
import bpy, bmesh, os, sys, json
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from relief import _inside, _vol, _shells

def knee_notch(PARTS, BM, BI, POSES, CLR=0.0028, BACK=0.06, MAXVOL=0.12, VOX=0.0008):
    byn = {o.name.split('.')[0]: o for o in PARTS}
    def mot(b, p): return BM[p][BI[b]] @ BM['rest'][BI[b]].inverted()
    for S in ('l', 'r'):
        of, ot = byn.get(S + 'Femur'), byn.get(S + 'Tibia')
        if not of or not ot: continue
        fb, tb = of['bone'], ot['bone']
        Vf = [v.co.copy() for v in of.data.vertices]
        tf = BVHTree.FromPolygons(Vf, [tuple(f.vertices) for f in of.data.polygons], epsilon=0.0)
        lo = [min(q[k] for q in Vf) for k in range(3)]; hi = [max(q[k] for q in Vf) for k in range(3)]
        H, per = [], {}
        for p in POSES:
            T = mot(fb, p).inverted() @ mot(tb, p)
            # the tibia is coarse (about 1000 vertices): its faces between vertices also reach in, so sample them too
            # (vertices, edge midpoints, face centres, at the posed position)
            tv = [T @ v.co for v in ot.data.vertices]
            Q = tv + [(tv[e.vertices[0]] + tv[e.vertices[1]]) * 0.5 for e in ot.data.edges] + [sum((tv[i] for i in f.vertices), Vector()) / len(f.vertices) for f in ot.data.polygons]
            Q = [q for q in Q if all(lo[k] - 1e-3 < q[k] < hi[k] + 1e-3 for k in range(3))]
            ins = [q for q in Q if _inside(tf, q)]
            if ins: per[p] = len(ins); H += ins
        if len(H) < 8: print('NOTCH', S, 'nothing to clear', per, flush=True); continue
        bm = bmesh.new()
        c = sum(H, Vector()) / len(H)
        for q in H:
            d = (q - c); d = d.normalized() * CLR if d.length > 1e-9 else Vector()
            for e in (Vector(), Vector((0, 0, -BACK))):   # swept straight out of the back (-z)
                for k in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1)):   # grown by CLR on every side
                    bm.verts.new(q + e + Vector(k) * CLR)
        bmesh.ops.convex_hull(bm, input=bm.verts[:], use_existing_faces=False)
        for v in [v for v in bm.verts if not v.link_faces]: bm.verts.remove(v)
        me = bpy.data.meshes.new('notchcut'); bm.to_mesh(me); bm.free()
        co = bpy.data.objects.new('notchcut', me); bpy.context.scene.collection.objects.link(co)
        cx = [min(v.co.x for v in me.vertices), max(v.co.x for v in me.vertices)]
        cy = [min(v.co.y for v in me.vertices), max(v.co.y for v in me.vertices)]
        cz = [min(v.co.z for v in me.vertices), max(v.co.z for v in me.vertices)]
        keep = of.data.copy()
        # one clean closed surface first: the ball pass leaves the femur shell folded inside the ball (exact boolean read
        # the whole femur as outside: 100 % lost). A voxel remesh at VOX re-skins it; at the shaft it moves the surface
        # by under VOX / 2, and inside the ball it is hidden.
        rm = of.modifiers.new('rm', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = VOX; rm.use_smooth_shade = True
        for o_ in bpy.context.view_layer.objects: o_.select_set(False)
        bpy.context.view_layer.objects.active = of; of.select_set(True); bpy.ops.object.modifier_apply(modifier='rm'); of.select_set(False)
        clean = of.data.copy(); v0 = _vol(clean); ok = False
        print('NOTCH', S, 'remesh verts', len(keep.vertices), '->', len(clean.vertices), 'volume', round(_vol(keep) * 1e6, 2), '->', round(v0 * 1e6, 2), 'cm3', flush=True)
        # the femur shell is pulled inside the ball at the joint (self-touching there): exact boolean variants in turn
        for solver, us, ht in (('EXACT', False, False), ('EXACT', True, False), ('EXACT', False, True), ('EXACT', True, True), ('FAST', False, False)):
            of.data = clean.copy()
            for o_ in bpy.context.view_layer.objects: o_.select_set(False)
            bpy.context.view_layer.objects.active = of; of.select_set(True)
            bo = of.modifiers.new('b', 'BOOLEAN'); bo.operation = 'DIFFERENCE'; bo.solver = solver; bo.object = co
            if solver == 'EXACT': bo.use_self = us; bo.use_hole_tolerant = ht
            bpy.ops.object.modifier_apply(modifier='b')
            # and once more after the cut: the boolean left single non-manifold edges where the slot met the voxel surface
            rm = of.modifiers.new('rm', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = VOX; rm.use_smooth_shade = True
            bpy.ops.object.modifier_apply(modifier='rm'); of.select_set(False)
            bmc = bmesh.new(); bmc.from_mesh(of.data)
            bmesh.ops.remove_doubles(bmc, verts=bmc.verts[:], dist=1e-6); bmesh.ops.dissolve_degenerate(bmc, edges=bmc.edges[:], dist=1e-6)
            bmesh.ops.triangulate(bmc, faces=bmc.faces[:]); nm = sum(1 for e in bmc.edges if not e.is_manifold)
            bmc.to_mesh(of.data); bmc.free(); of.data.update()
            # slivers the slot cut off (and voxel islands) go: shells under 1 % of the volume
            bmc = bmesh.new(); bmc.from_mesh(of.data); bmc.verts.ensure_lookup_table(); drop = []
            for comp in _shells(of.data):
                sub = bmesh.new(); sub.from_mesh(of.data); sub.verts.ensure_lookup_table()
                bmesh.ops.delete(sub, geom=[v for v in sub.verts if v.index not in comp], context='VERTS')
                if abs(sub.calc_volume()) < 0.01 * v0: drop += [bmc.verts[i] for i in comp]
                sub.free()
            if drop: bmesh.ops.delete(bmc, geom=drop, context='VERTS')
            bmc.to_mesh(of.data); bmc.free(); of.data.update()
            # back to about the old vertex count (the remesh made ~11x)
            dc = of.modifiers.new('dc', 'DECIMATE'); dc.ratio = min(1.0, 1.4 * len(keep.vertices) / max(1, len(of.data.vertices)))
            for o_ in bpy.context.view_layer.objects: o_.select_set(False)
            bpy.context.view_layer.objects.active = of; of.select_set(True); bpy.ops.object.modifier_apply(modifier='dc'); of.select_set(False)
            bmc = bmesh.new(); bmc.from_mesh(of.data); bmesh.ops.triangulate(bmc, faces=bmc.faces[:]); nm = sum(1 for e in bmc.edges if not e.is_manifold); bmc.to_mesh(of.data); bmc.free(); of.data.update()
            v1, s1 = _vol(of.data), len(_shells(of.data)); s0 = 1
            msg = ('NOTCH', S, solver, us, ht, 'poses', per, 'slot x mm %.0f..%.0f y %.0f..%.0f z %.0f..%.0f' % (cx[0] * 1e3, cx[1] * 1e3, cy[0] * 1e3, cy[1] * 1e3, cz[0] * 1e3, cz[1] * 1e3),
                   'volume lost %.1f %%' % (100 * (1 - v1 / v0)), 'shells', s1, 'nonmanifold', nm, 'verts', len(of.data.vertices))
            print(*msg, flush=True)
            if not (nm or s1 != s0 or v1 < (1 - MAXVOL) * v0): ok = True; break
        bpy.data.objects.remove(co)
        if not ok: of.data = keep; print('NOTCH', S, 'REFUSED', flush=True); continue
        for f in of.data.polygons: f.use_smooth = True
        print(*msg, flush=True)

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
        bm_ = bmesh.new(); bm_.from_mesh(o.data); bmesh.ops.remove_doubles(bm_, verts=bm_.verts[:], dist=1e-7); bm_.to_mesh(o.data); bm_.free()
    for o in list(bpy.data.objects):
        if o not in PARTS: bpy.data.objects.remove(o)
    knee_notch(PARTS, BM, BI, POSES, CLR=float(os.environ.get('NOTCH_CLR', '0.0028')))
    for o in bpy.data.objects: o.select_set(o in PARTS)
    bpy.ops.export_scene.gltf(filepath=GOUT, export_format='GLB', use_selection=True, export_yup=False, export_extras=True, export_apply=True)
    print('WROTE', GOUT, flush=True)
