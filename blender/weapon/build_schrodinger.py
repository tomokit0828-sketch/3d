# "Schrödinger" compact bullpup carbine, modelled from the user's own design images (blender/weapon/ref_side.jpg, ref_34.jpg).
#   blender -b --factory-startup -P build_schrodinger.py -- out.glb render_dir
# The side outline is measured on ref_side.jpg in pixels and scaled so the gun is 650 mm long; widths come from the
# three-quarter view. Frame of the exported GLB (the viewer's): metres, Y up, +Z toward the muzzle, X to the gun's left,
# origin at the web of the grip (the top back of the pistol grip, where the shooting hand's web sits).
# Extras on the root carry the points the hand rig needs: trigger, grip bottom, support (under the forend), muzzle, butt, sight.
import bpy, bmesh, sys, os, math
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
from texel import bake_to_density
QUICK = bool(os.environ.get('SIL_ONLY'))   # silhouette check only: no bakes, no export, no presentation renders
if QUICK: bake_to_density = lambda *a, **k: 0
argv = sys.argv[sys.argv.index('--') + 1:]
OUT, RDIR = argv[0], argv[1]
os.makedirs(RDIR, exist_ok=True)
for o in list(bpy.data.objects): bpy.data.objects.remove(o)

S = 0.650 / (570 - 8)          # metres per reference pixel
OX, OY = 300, 240             # grip web in the reference image
def P(x, y): return Vector((0.0, (OY - y) * S, (OX - x) * S))   # image px -> (X, Y up, Z forward)

def mat(name, base, metal=0.0, rough=0.5):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*base, 1); b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rough
    return m
POLY = mat('Polymer_dark', (0.030, 0.032, 0.036), 0, 0.45)
UPPER = mat('Upper_dark', (0.042, 0.044, 0.049), 0, 0.40)
LIGHT = mat('Polymer_grey', (0.11, 0.11, 0.12), 0, 0.55)
RUBBER = mat('Rubber', (0.012, 0.012, 0.013), 0, 0.80)
SLOT = mat('Recess_black', (0.005, 0.005, 0.006), 0, 0.60)
STEEL = mat('Steel_black', (0.025, 0.025, 0.027), 1, 0.35)
SILVER = mat('Steel_satin', (0.74, 0.74, 0.76), 1, 0.30)   # the CloneX chain's finish

parts = []
def side_weights(o, w):
    me = o.data; a = me.attributes.get('bevel_weight_edge') or me.attributes.new('bevel_weight_edge', 'FLOAT', 'EDGE')
    for e in me.edges:
        v0, v1 = me.vertices[e.vertices[0]].co, me.vertices[e.vertices[1]].co
        a.data[e.index].value = 1.0 if abs(v0.x - v1.x) < 1e-7 and abs(abs(v0.x) - w / 2) < 1e-5 else 0.0
def finish(o, bevel=0.0012, segs=2, profile_w=None):
    if bevel >= 0.004: segs = 1   # big flat chamfers, like the reference's faceted shell
    b = o.modifiers.new('bv', 'BEVEL'); b.width = bevel; b.segments = segs; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(30)
    if profile_w is not None: side_weights(o, profile_w); b.limit_method = 'WEIGHT'
    b.harden_normals = True; o.data.use_auto_smooth = True; o.data.auto_smooth_angle = math.radians(35)
    o.modifiers.new('wn', 'WEIGHTED_NORMAL').keep_sharp = True
    parts.append(o); return o
def link(name, bm, m):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); o.data.materials.append(m); return o

def slab(name, pts, width, m, x0=None, bevel=0.0012):
    """the outline (image px) extruded across X: from x0 to x0+width, centred when x0 is None"""
    x0 = -width / 2 if x0 is None else x0
    bm = bmesh.new(); vs = [bm.verts.new(P(*p) + Vector((x0, 0, 0))) for p in pts]
    f = bm.faces.new(vs); bmesh.ops.recalc_face_normals(bm, faces=[f])
    if f.normal.x > 0: f.normal_flip()
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    for v in [g for g in ext['geom'] if isinstance(g, bmesh.types.BMVert)]: v.co.x += width
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=[g for g in bm.faces if abs(g.normal.x) > 0.99 and len(g.verts) > 4], quad_method='BEAUTY', ngon_method='EAR_CLIP')
    return finish(link(name, bm, m), bevel)

def slab_holes(name, outer, holes, width, m, bevel=0.0012):
    from mathutils.geometry import tessellate_polygon
    loops = [[P(*p) for p in outer]] + [[P(*p) for p in h] for h in holes]
    bm = bmesh.new(); x0, x1 = -width / 2, width / 2
    L = [[bm.verts.new(v + Vector((x0, 0, 0))) for v in lp] for lp in loops]
    R = [[bm.verts.new(v + Vector((x1, 0, 0))) for v in lp] for lp in loops]
    flat = [v for lp in L for v in lp]
    for tri in tessellate_polygon([[(v.y, v.z, 0) for v in lp] for lp in loops]):
        a, b, c = (flat[i] for i in tri); bm.faces.new((a, b, c))
        idx = [flat.index(v) for v in (a, b, c)]; rf = [v for lp in R for v in lp]
        bm.faces.new((rf[idx[2]], rf[idx[1]], rf[idx[0]]))
    for l, r in zip(L, R):
        n = len(l)
        for i in range(n): bm.faces.new((l[i], l[(i + 1) % n], r[(i + 1) % n], r[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return finish(link(name, bm, m), bevel, profile_w=width)

def cyl(name, x0, x1, y, r, m, seg=32, axis='Z', at=None):
    """a cylinder along Z between image columns x0 and x1 at image row y (or across X at image point `at`)"""
    bm = bmesh.new()
    if axis == 'Z':
        a, b = P(x0, y), P(x1, y)
        bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=(a - b).length)
        bmesh.ops.translate(bm, verts=bm.verts, vec=(a + b) / 2)
    else:   # across X: x0 = start X (m), x1 = end X (m)
        c = P(*at); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=abs(x1 - x0))
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
        bmesh.ops.translate(bm, verts=bm.verts, vec=c + Vector(((x0 + x1) / 2, 0, 0)))
    return finish(link(name, bm, m), 0.0006, 1)

# ---------- main masses (outline traced from ref_side.jpg)
BODY_W, BOX_W, PAD_W, GRIP_W = 0.044, 0.052, 0.050, 0.030
# every main mass is the silhouette traced from ref_side.jpg (trace_silhouette.py -> silhouette.json), not hand-placed points
import json
SIL = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'silhouette.json')))
def sil(k): return [tuple(p) for p in SIL[k]['outer']], [[tuple(p) for p in h] for h in SIL[k]['holes']]
o, h = sil('receiver'); slab_holes('Receiver', o, h, BODY_W, POLY, bevel=0.007)
o, h = sil('lower'); slab_holes('LowerFrame', o, h, BODY_W + 0.002, LIGHT, bevel=0.005)
o, h = sil('housing'); box = slab_holes('SightHousing', o, h, BOX_W, UPPER, bevel=0.006)
o, h = sil('buttpad'); slab_holes('Buttpad', o, h, PAD_W, RUBBER, bevel=0.005)
o, h = sil('magazine'); slab_holes('Magazine', o, h, 0.020, SILVER, bevel=0.0015)
# the sight window: the housing's front face is open, a dark lens set back inside it
bm = bmesh.new(); bm.from_mesh(box.data)
front = [f for f in bm.faces if f.normal.z > 0.9]
if front:
    bmesh.ops.inset_region(bm, faces=front, thickness=0.004, depth=0.0, use_even_offset=True)   # in plane: the outline never moves
    for f in front: f.material_index = 1
bm.to_mesh(box.data); bm.free(); box.data.materials.append(SLOT)

# ---------- barrel and muzzle device
def _muzzle():
    R = SIL['muzzle']['rings']; seg = 32; bm = bmesh.new(); loops = []
    for x, cyy, r in R + [[R[-1][0] + 1, R[-1][1], R[-1][2]]]:
        for xe in (x - 0.5,):
            c = P(xe, cyy); loops.append([bm.verts.new((r * S * math.cos(2 * math.pi * k / seg), c.y + r * S * math.sin(2 * math.pi * k / seg), c.z)) for k in range(seg)])
    for l0, l1 in zip(loops, loops[1:]):
        for k in range(seg): bm.faces.new((l0[k], l0[(k + 1) % seg], l1[(k + 1) % seg], l1[k]))
    bm.faces.new(loops[0][::-1]); bm.faces.new(loops[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = link('Muzzle', bm, STEEL); o.data.use_auto_smooth = True; o.data.auto_smooth_angle = math.radians(40); parts.append(o)
_muzzle()

# ---------- surface details on both sides (proud by about 1 mm, so the baked AO and normals read them)
def both(name, pts, m, w, half):
    for s, tag in ((1, 'L'), (-1, 'R')):
        slab(f'{name}_{tag}', pts, w, m, x0=(half if s > 0 else -half - w), bevel=0.0004)
both('SideSlot', [(140, 200), (345, 200), (345, 212), (140, 212)], SLOT, 0.0008, BODY_W / 2)
both('SideWindow', [(330, 177), (356, 177), (356, 195), (330, 195)], SLOT, 0.0008, BODY_W / 2)
for k in range(3):
    dx = 16 * k
    both(f'Vent{k}', [(438 + dx, 172), (448 + dx, 172), (468 + dx, 206), (458 + dx, 206)], SLOT, 0.0008, BODY_W / 2)
both('HousingPlate', [(178, 113), (262, 113), (290, 138), (262, 160), (178, 160)], UPPER, 0.0012, BOX_W / 2)
for k in range(5):
    x = 100 + 17 * k
    both(f'GripRib{k}', [(x, 262), (x + 8, 262), (x + 8, 276), (x, 276)], LIGHT, 0.0015, BODY_W / 2)
for i, (x, y) in enumerate([(62, 232), (117, 196), (205, 186), (197, 214), (330, 213), (150, 255)]):
    for s in (1, -1):
        cyl(f'Screw{i}{"LR"[s < 0]}', s * BODY_W / 2, s * (BODY_W / 2 + 0.0012), 0, 0.0052, STEEL, seg=16, axis='X', at=(x, y))
for i, (x, y) in enumerate([(225, 160), (262, 128), (205, 128)]):
    for s in (1, -1):
        cyl(f'HScrew{i}{"LR"[s < 0]}', s * BOX_W / 2, s * (BOX_W / 2 + 0.0012), 0, 0.0052, STEEL, seg=16, axis='X', at=(x, y))
# the charging knob rides on the bolt carrier (schrodinger_mech.py): its slot on the left, the ejection port on the right
slab('KnobSlot', [(446, 208), (534, 208), (534, 222), (446, 222)], 0.0008, SLOT, x0=BODY_W / 2, bevel=0.0003)
recv = bpy.data.objects['Receiver']
pc = bpy.data.objects.new('PortCutter', bpy.data.meshes.new('PortCutter')); bpy.context.collection.objects.link(pc)
_bm = bmesh.new(); _g = bmesh.ops.create_cube(_bm, size=1.0)
bmesh.ops.scale(_bm, verts=_g['verts'], vec=(0.04, 26 * S, 54 * S))
bmesh.ops.translate(_bm, verts=_g['verts'], vec=(-0.02 - 0.0015, (OY - 201) * S, (OX - 427) * S)); _bm.to_mesh(pc.data); _bm.free()
pc.hide_render = True; pc.hide_viewport = True
bo = recv.modifiers.new('port', 'BOOLEAN'); bo.object = pc; bo.operation = 'DIFFERENCE'; bo.solver = 'EXACT'
bpy.context.view_layer.objects.active = recv
bpy.ops.object.modifier_move_to_index(modifier='port', index=0)

MAIN = {'Receiver', 'LowerFrame', 'SightHousing', 'Buttpad', 'Magazine', 'Muzzle'}
def clip_to_silhouette(objs):
    # every detail is cut by the whole traced outline pushed through the gun: seen from the side nothing can stick out
    prs = []
    for g in SIL['all']['groups']:
        pr = slab_holes('SilPrism', [tuple(p) for p in g['outer']], [[tuple(p) for p in h] for h in g['holes']], 0.4, SLOT, bevel=0.0)
        parts.remove(pr); pr.modifiers.clear(); prs.append(pr)
    bpy.ops.object.select_all(action='DESELECT')
    for q in prs: q.select_set(True)
    bpy.context.view_layer.objects.active = prs[0]; bpy.ops.object.join(); pr = bpy.context.active_object
    pr.hide_render = True; pr.hide_viewport = True
    for ob in objs:
        m = ob.modifiers.new('silclip', 'BOOLEAN'); m.object = pr; m.operation = 'INTERSECT'; m.solver = 'EXACT'
    return pr

# ---------- the working mechanism and its firing cycle
shell_parts = parts
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'schrodinger_mech.py')).read(), globals())
SILPRISM = clip_to_silhouette(list(shell_parts) + list(parts_static))

# ---------- objects, each baked alone to the suit's texel density (CLAUDE.md resolution standard)
bpy.context.scene.frame_set(0)
def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.convert(target='MESH'); bpy.ops.object.join(); o = bpy.context.active_object; o.name = name
    freeze_triangles(o); return o
def freeze_triangles(o):
    # boolean output has big concave n-gons; edit mode (UV unwrap for the bake) re-triangulates them differently and they
    # spill over the outline. Rebuild the mesh from the triangles the renderer already draws, so the shape is fixed.
    me = o.data; me.calc_loop_triangles(); sm = {p.index: p.use_smooth for p in me.polygons}
    bm = bmesh.new(); vs = [bm.verts.new(v.co) for v in me.vertices]
    for t in me.loop_triangles:
        try: f = bm.faces.new([vs[i] for i in t.vertices])
        except ValueError: continue
        f.material_index = t.material_index; f.smooth = sm[t.polygon_index]
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bm.to_mesh(me); bm.free(); me.use_auto_smooth = True; me.auto_smooth_angle = math.radians(30)
    if QUICK:   # simulate the bake's edit-mode round trip so the quick check sees what the full build sees
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.object.mode_set(mode='OBJECT')
shell = join(shell_parts, 'Shell'); inner = join(parts_static, 'Internals')
# moulding: the panel lines traced from ref_side.jpg (trace_moldlines.py -> moldlines_mask.png) are projected onto the
# side faces from the side (world X), so the same lines are on both sides, and baked as normal + cavity at the texel density.
MOLD = bpy.data.images.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'moldlines_mask.png'))
MOLD.colorspace_settings.name = 'Non-Color'
RW, RH = 590, 443
def mould(nt):
    N = nt.nodes; L = nt.links.new
    geo = N.new('ShaderNodeNewGeometry'); xyz = N.new('ShaderNodeSeparateXYZ'); L(geo.outputs['Position'], xyz.inputs[0])
    def lin(sock, a, b):   # a * sock + b
        m = N.new('ShaderNodeMath'); m.operation = 'MULTIPLY_ADD'; L(sock, m.inputs[0]); m.inputs[1].default_value = a; m.inputs[2].default_value = b
        return m.outputs[0]
    u = lin(xyz.outputs['Z'], -1 / (S * RW), (OX + 0.5) / RW)            # x = OX - Z/S
    v = lin(xyz.outputs['Y'], 1 / (S * RH), (RH - OY - 0.5) / RH)        # image rows run down; Blender v runs up
    uv = N.new('ShaderNodeCombineXYZ'); L(u, uv.inputs['X']); L(v, uv.inputs['Y'])
    tex = N.new('ShaderNodeTexImage'); tex.image = MOLD; tex.extension = 'CLIP'; tex.interpolation = 'Cubic'; L(uv.outputs[0], tex.inputs['Vector'])
    nx = N.new('ShaderNodeSeparateXYZ'); L(geo.outputs['Normal'], nx.inputs[0])
    ab = N.new('ShaderNodeMath'); ab.operation = 'ABSOLUTE'; L(nx.outputs['X'], ab.inputs[0])
    side = N.new('ShaderNodeMapRange'); L(ab.outputs[0], side.inputs['Value']); side.inputs['From Min'].default_value = 0.75; side.inputs['From Max'].default_value = 0.95
    h = N.new('ShaderNodeMath'); h.operation = 'MULTIPLY'; L(tex.outputs['Color'], h.inputs[0]); L(side.outputs['Result'], h.inputs[1])
    return h.outputs[0]
bake_to_density(shell, px_per_mm=2.0, mm_per_unit=1000.0, name='Schrodinger_Shell', relief=mould, relief_mm=0.6, ao_floor=0.35)
for o in [inner] + mech_moving: bake_to_density(o, px_per_mm=2.0, mm_per_unit=1000.0, name='Schrodinger_' + o.name)
gun = bpy.data.objects.new('Schrodinger', None); bpy.context.collection.objects.link(gun)
recoil = bpy.data.objects.new('Recoil', None); bpy.context.collection.objects.link(recoil); recoil.parent = gun
for o in [shell, inner, flash] + mech_moving: o.parent = recoil
# recoil: the gun turns about the butt on the shoulder: back 7 mm and muzzle up 1.6 deg at 33 ms, settles by 110 ms
BUTT = P(572, 212)
for t, back_mm, up in ((0, 0, 0), (29, 0, 0), (33, 7, 1.6), (45, 5, 1.9), (60, 3, 1.2), (85, 1, 0.4), (110, 0, 0), (140, 0, 0)):
    R = Matrix.Rotation(math.radians(-up), 3, 'X')
    recoil.location = BUTT - R @ BUTT + Vector((0, 0, -back_mm / 1000)); recoil.rotation_euler = R.to_euler()
    recoil.keyframe_insert('location', frame=t); recoil.keyframe_insert('rotation_euler', frame=t)
# hand points, measured row by row on ref_side.jpg (dark < 235), 2026-12-23:
#   the grip's front edge (rear edge of the finger window) runs x = 276 + 0.6 (y - 266): it rakes BACK about 31 deg going
#   down, so the grip axis runs from the web (300, 240) parallel to it to the frame bottom at (334, 300) (80 mm). The old
#   grip_bottom (284, 322) lay forward of the web and 8 px below the frame, in air: the grip axis raked the wrong way.
#   trigger: the blade's front face, where the finger pad presses (256, 255), not the window's front corner (240, 248).
pts = {'trigger': (256, 255), 'grip_bottom': (334, 300), 'support': (150, 284), 'muzzle': (8, 201), 'butt': (572, 212), 'sight': (300, 100)}
for k, v in pts.items(): gun[k] = list(P(*v))
gun['grip_web'] = [0.0, 0.0, 0.0]; gun['clip'] = 'Fire'; gun['clip_ms'] = 140
gun['parts'] = 'Shell is the outer body; Internals and the moving parts show through when Shell is see-through'
print('GUN dims mm', tuple(round(d * 1000) for d in shell.dimensions), 'moving', [o.name for o in mech_moving], flush=True)
# collider: the shell is several closed masses joined into one mesh and overlapping, so an even-odd (parity) inside test
# reads the overlaps as OUTSIDE and open trim panels as slabs. A voxel remesh of the shell is their union as one closed
# manifold (Blender Remesh, voxel mode), which parity tests correctly. Hidden in the viewer; used only for the hand's seat
# and penetration checks. 2 mm voxels keep the 30-50 mm grip, window and trigger guard openings.
col = shell.copy(); col.data = shell.data.copy(); col.name = 'Collider'; bpy.context.collection.objects.link(col)
col.parent = gun; col.matrix_world = shell.matrix_world.copy(); col.animation_data_clear()
col.data.materials.clear()
rm = col.modifiers.new('rm', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = 0.002; rm.use_smooth_shade = False
dc = col.modifiers.new('dc', 'DECIMATE'); dc.ratio = 0.15
bpy.context.view_layer.objects.active = col
for m in list(col.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
col['collider'] = 1
import bmesh as _bmc
_b = _bmc.new(); _b.from_mesh(col.data); nm = sum(1 for e in _b.edges if not e.is_manifold); _b.free()
print('COLLIDER faces', len(col.data.polygons), 'non-manifold edges', nm, flush=True)
bpy.ops.object.select_all(action='DESELECT')
for o in [gun, recoil, shell, inner, flash, col] + mech_moving: o.select_set(True)
kw = dict(filepath=OUT, export_format='GLB', use_selection=True, export_yup=False, export_extras=True, export_apply=True,
          export_animations=True, export_force_sampling=True)
if QUICK: pass
else:
  try: bpy.ops.export_scene.gltf(**kw, export_animation_mode='SCENE')
  except TypeError: bpy.ops.export_scene.gltf(**kw)
print('WROTE', OUT, flush=True)

# ---------- renders next to the references (Blender is Z up: stand the viewer frame up for the cameras only)
rig = bpy.data.objects.new('rig', None); bpy.context.collection.objects.link(rig); gun.parent = rig
rig.rotation_euler = (math.pi / 2, 0, 0)        # +Y (up) -> +Z, +Z (forward) -> -Y
sc = bpy.context.scene; sc.frame_set(0); sc.render.engine = 'CYCLES'; sc.cycles.samples = 128
sc.cycles.use_denoising = False   # this Blender build has no OpenImageDenoise; render noise is cut by samples instead
sc.render.resolution_x = 1200; sc.render.resolution_y = 900
# contrast: the reference is a dark gun with a bright top edge and deep crevices. Filmic with a high-contrast look keeps the
# highlights from clipping while the shadows go deep; a low ambient world and a smaller, harder key make the engraved lines
# and the AO read (a soft big key and a white world flattened everything to mid grey).
sc.view_settings.view_transform = 'Filmic'
for look in ('Filmic - Medium High Contrast', 'Medium High Contrast'):
    try: sc.view_settings.look = look; break
    except TypeError: pass
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.8, 0.85, 1, 1)
w.node_tree.nodes['Background'].inputs[1].default_value = 0.02
sc.render.film_transparent = True
# key: close above the gun, so the side panels darken from top to bottom and the engraved lines catch it at a grazing
# angle; rim and kick from behind outline the top edges. Energies set so the body averages about 40/255 in the side
# render, as the reference does (47); at three times this everything washed out to mid grey (121).
for nm, loc, en, sz in (('key', (0.22, -0.05, 0.42), 4.6, 0.3), ('rim', (-0.9, 0.5, 0.7), 15, 0.5),
                         ('fill', (0.9, -0.7, -0.3), 0.5, 1.2), ('kick', (0.8, 0.9, 0.35), 4, 0.3)):
    L = bpy.data.lights.new(nm, 'AREA'); L.energy = en; L.size = sz; ob = bpy.data.objects.new(nm, L); sc.collection.objects.link(ob)
    ob.location = loc; ob.rotation_euler = (-Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
ctr = Vector((0, 0.02, 0.0))   # roughly the middle of the gun once stood up (forward is -Y)
def shoot(name, loc, lens):
    cam.location = loc; cam.data.lens = lens
    cam.rotation_euler = (ctr - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    if QUICK: return
    sc.render.filepath = os.path.join(RDIR, name); bpy.ops.render.render(write_still=True); print('WROTE', name, flush=True)
shoot('side.png', (1.6, 0.02, 0.0), 85)
shoot('three_quarter.png', (1.05, -1.1, 0.45), 85)

import numpy as np
from PIL import Image as _I
cam.data.type = 'ORTHO'; cam.data.ortho_scale = 590 * S
c = P(295, 221.5); cam.location = (1.5, c.z * -1, c.y); cam.rotation_euler = (math.pi / 2, 0, math.pi / 2)
sc.render.resolution_x, sc.render.resolution_y = 590, 443; sc.cycles.samples = 8; sc.cycles.pixel_filter_type = 'BOX'; sc.cycles.filter_width = 1.0
sc.render.filepath = os.path.join(RDIR, 'sil.png'); bpy.ops.render.render(write_still=True)
A = np.array(_I.open(os.path.join(RDIR, 'sil.png')).convert('RGBA'))[..., 3] > 127
R = np.array(_I.open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ref_side.jpg')).convert('L')) < 235
iou = (A & R).sum() / (A | R).sum()
print(f'SILHOUETTE IoU {iou:.3f}  render-only {int((A & ~R).sum())} px  ref-only {int((R & ~A).sum())} px', flush=True)
# the reference is a 590 px JPEG with soft (anti-aliased, compressed) edges: a pixel on its outline is neither in nor out.
# Count the mismatch that lies more than one pixel away from the reference outline: that is real shape error.
def _grow(m):
    o = m.copy()
    for ax in (0, 1):
        for d in (1, -1): o |= np.roll(m, d, ax)
    return o
band = _grow(R) & _grow(~R)
far = ((A ^ R) & ~band)
print(f'SILHOUETTE beyond-1px mismatch {int(far.sum())} px of {int(R.sum())}  -> match {(1 - far.sum() / R.sum()) * 100:.2f} %', flush=True)
_I.fromarray((far * 255).astype(np.uint8)).save(os.path.join(RDIR, 'sil_far.png'))
ov = np.full(A.shape + (3,), 255, np.uint8); ov[A & R] = (90, 90, 90); ov[A & ~R] = (220, 40, 40); ov[R & ~A] = (40, 90, 220)
_I.fromarray(ov).save(os.path.join(RDIR, 'sil_overlay.png'))

# ---------- the mechanism through a see-through shell, from the right (ejection) side, at six moments of one shot
sc.cycles.samples = 96; sc.render.resolution_x, sc.render.resolution_y = 1100, 520; cam.data.type = 'PERSP'
bs = shell.data.materials[0].node_tree.nodes['Principled BSDF']; bs.inputs['Alpha'].default_value = 0.13
shell.data.materials[0].blend_method = 'BLEND'
ctr = Vector((0, -(OX - 440) * S * -1 * -1, (OY - 215) * S)); ctr = Vector((0, -((OX - 440) * S), (OY - 215) * S))
cam.data.lens = 85
for t, label in () if QUICK else ((0, 'ready'), (29, 'fire'), (41, 'eject'), (45, 'full_back'), (54, 'feed'), (65, 'locked')):
    sc.frame_set(t); cam.location = ctr + Vector((-0.95, 0.06, 0.12))
    cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = os.path.join(RDIR, f'mech_{t:03d}_{label}.png'); bpy.ops.render.render(write_still=True)
    print('WROTE mech', t, label, flush=True)
