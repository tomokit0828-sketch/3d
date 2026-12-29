# Bake a generated asset to the CloneX texel density (CLAUDE.md "Resolution standard").
#   from texel import bake_to_density
#   bake_to_density(obj, px_per_mm=3.5, mm_per_unit=1000)
# The object's Principled materials (plain values, no textures) and its ambient occlusion are baked into one set of maps
# at the given density: base colour (with AO multiplied in) and an ORM map (R occlusion, G roughness, B metallic, as glTF
# reads it). The object then carries one material built from those maps, so on screen it has the same pixel grain as
# the CloneX skin and suit instead of perfectly sharp procedural shading.
import bpy, bmesh, math
import numpy as np

def _area(obj, uv=False):
    bm = bmesh.new(); bm.from_mesh(obj.data); bm.faces.ensure_lookup_table(); a = 0.0
    lay = bm.loops.layers.uv.active
    for f in bm.faces:
        if uv:
            p = [l[lay].uv for l in f.loops]
            for i in range(1, len(p) - 1):
                a += abs((p[i].x - p[0].x) * (p[i + 1].y - p[0].y) - (p[i + 1].x - p[0].x) * (p[i].y - p[0].y)) / 2
        else:
            a += f.calc_area()
    bm.free(); return a

def _select_only(obj):
    bpy.ops.object.select_all(action='DESELECT'); obj.select_set(True); bpy.context.view_layer.objects.active = obj

def _island_mask(obj, S):
    # texels covered by UV faces (rasterised at the texel centres), so blurring never pulls in the empty background
    from PIL import Image, ImageDraw
    im = Image.new('L', (S, S), 0); d = ImageDraw.Draw(im); uv = obj.data.uv_layers.active.data
    for p in obj.data.polygons:
        pts = [(uv[i].uv.x * S, (1 - uv[i].uv.y) * S) for i in p.loop_indices]
        d.polygon(pts, fill=255)
    return np.flipud(np.array(im) > 0)    # Blender images are stored bottom row first

def _blur1(a, k, axis):
    out = np.zeros_like(a); r = len(k) // 2
    for i, w in enumerate(k): out += w * np.roll(a, i - r, axis=axis)
    return out

def _masked_blur(a, mask, sigma=1.5):
    r = int(3 * sigma); x = np.arange(-r, r + 1); k = np.exp(-x * x / (2 * sigma * sigma)); k /= k.sum()
    m = mask.astype(float); num = _blur1(_blur1(a * m, k, 0), k, 1); den = _blur1(_blur1(m, k, 0), k, 1)
    return np.where(den > 1e-4, num / np.maximum(den, 1e-4), a)

def _grain(a, mask):
    k = np.ones(3) / 3; b = _blur1(_blur1(a, k, 0), k, 1); inner = mask & np.roll(mask, 1, 0) & np.roll(mask, -1, 0) & np.roll(mask, 1, 1) & np.roll(mask, -1, 1)
    return float(np.abs(a - b)[inner].mean()) if inner.any() else 0.0

def bake_to_density(obj, px_per_mm=3.5, mm_per_unit=1000.0, samples=16, name=None, ao_samples=256, ao_mm=8.0,
                    relief=None, relief_mm=0.6, ao_floor=0.55, cavity=0.6, wear=0.0, wear_mm=0.8, grime=0.0, rough_var=0.0):
    # relief: optional fn(node_tree) -> float socket, 1 at the bottom of an engraved line (panel line / moulding), 0 on the
    # surface. It is baked twice: as a tangent-space normal map (Bump, relief_mm deep) and as a cavity mask that darkens
    # the groove in the colour and occlusion. Engraving in the maps keeps the mesh and the silhouette exactly as they are.
    # ao_floor: occlusion is mixed as ao_floor + (1 - ao_floor) * ao; lower = deeper shading in crevices.
    # wear: edge wear on convex edges (0..1). The convex-edge mask is baked from the Cycles Bevel node: on a rounded edge
    #   the bevelled normal departs from the true normal (|Nb - N|), the usual curvature mask of PBR texturing (Substance
    #   "curvature" generators; Blender Bevel-node curvature bake). Kept only where the occlusion is high (open, convex).
    #   On metals the worn edge becomes brighter, less rough bare metal; on dielectrics a lighter, smoother scuff.
    # grime: darker, rougher fill in the occluded crevices (AO driven). rough_var: low-frequency roughness variation
    #   (fingerprints / handling marks), so a large flat panel does not read as one perfect CG value.
    name = name or obj.name
    hidden = [o for o in bpy.data.objects if o.type == 'MESH' and o is not obj and not o.hide_render]
    for o in hidden: o.hide_render = True    # bake each object alone: no occlusion from parts that sit inside or around it
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.cycles.use_denoising = False
    sc.cycles.device = 'CPU'
    _select_only(obj)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.01, area_weight=1.0)
    bpy.ops.object.mode_set(mode='OBJECT')
    A = _area(obj) * mm_per_unit ** 2; Au = max(_area(obj, uv=True), 1e-9)
    S = int(math.ceil(px_per_mm * math.sqrt(A / Au) / 4.0) * 4); S = max(64, min(S, 4096))
    keys = ('base', 'rough', 'metal', 'ao') + (('normal', 'cavity') if relief else ()) + (('edge',) if wear > 0 else ())
    imgs = {k: bpy.data.images.new(f'{name}_{k}', S, S, alpha=False, float_buffer=False) for k in keys}
    for k in keys[1:]: imgs[k].colorspace_settings.name = 'Non-Color'
    mats = [s.material for s in obj.material_slots if s.material]
    saved = {}
    for m in mats:
        nt = m.node_tree; bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
        saved[m.name] = (bsdf, out, bsdf.inputs['Base Color'].default_value[:], bsdf.inputs['Roughness'].default_value,
                         bsdf.inputs['Metallic'].default_value)
        tex = nt.nodes.new('ShaderNodeTexImage'); tex.name = '_bake_target'; nt.nodes.active = tex
        emi = nt.nodes.new('ShaderNodeEmission'); emi.name = '_bake_emit'
        if relief:
            h = relief(nt); bump = nt.nodes.new('ShaderNodeBump'); bump.name = '_bake_bump'; bump.invert = True
            bump.inputs['Distance'].default_value = relief_mm / mm_per_unit
            nt.links.new(h, bump.inputs['Height']); nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
            cav = nt.nodes.new('ShaderNodeEmission'); cav.name = '_bake_cav'; nt.links.new(h, cav.inputs['Color'])
        if wear > 0:   # convex-edge mask: |bevel normal - geometric normal|, scaled to 0..1
            bv = nt.nodes.new('ShaderNodeBevel'); bv.inputs['Radius'].default_value = wear_mm / mm_per_unit; bv.samples = 16
            geo = nt.nodes.new('ShaderNodeNewGeometry')
            dif = nt.nodes.new('ShaderNodeVectorMath'); dif.operation = 'DISTANCE'
            nt.links.new(bv.outputs['Normal'], dif.inputs[0]); nt.links.new(geo.outputs['Normal'], dif.inputs[1])
            mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0.08; mr.inputs['From Max'].default_value = 0.6
            nt.links.new(dif.outputs['Value'], mr.inputs['Value'])
            ed = nt.nodes.new('ShaderNodeEmission'); ed.name = '_bake_edge'; nt.links.new(mr.outputs['Result'], ed.inputs['Color'])
    def set_target(img):
        for m in mats: m.node_tree.nodes['_bake_target'].image = img; m.node_tree.nodes.active = m.node_tree.nodes['_bake_target']
    def emit_from(fn):
        for m in mats:
            nt = m.node_tree; bsdf, out, base, rough, metal = saved[m.name]; e = nt.nodes['_bake_emit']
            e.inputs['Color'].default_value = fn(base, rough, metal); nt.links.new(e.outputs[0], out.inputs['Surface'])
    _select_only(obj)
    for key, fn in (('base', lambda b, r, m: b), ('rough', lambda b, r, m: (r, r, r, 1)), ('metal', lambda b, r, m: (m, m, m, 1))):
        emit_from(fn); set_target(imgs[key]); bpy.ops.object.bake(type='EMIT', margin=16)
    if relief:   # cavity: the emission strength is the height, colour white
        for m in mats:
            nt = m.node_tree; nt.links.new(nt.nodes['_bake_cav'].outputs[0], saved[m.name][1].inputs['Surface'])
        set_target(imgs['cavity']); bpy.ops.object.bake(type='EMIT', margin=16)
    if wear > 0:
        for m in mats:
            nt = m.node_tree; nt.links.new(nt.nodes['_bake_edge'].outputs[0], saved[m.name][1].inputs['Surface'])
        set_target(imgs['edge']); bpy.ops.object.bake(type='EMIT', margin=16)
    for m in mats:   # back to the real surface for the occlusion pass
        bsdf, out = saved[m.name][0], saved[m.name][1]; m.node_tree.links.new(bsdf.outputs[0], out.inputs['Surface'])
    # occlusion: local only (within ao_mm), many samples, then smoothed inside each UV island. Raw AO at 48 samples was
    # speckled from texel to texel, and that grain is what read as "pixelated" on flat panels.
    if sc.world is None: sc.world = bpy.data.worlds.new('bake_world')
    sc.world.light_settings.distance = ao_mm / mm_per_unit
    sc.cycles.samples = ao_samples
    set_target(imgs['ao']); bpy.ops.object.bake(type='AO', margin=16)
    sc.cycles.samples = samples
    if relief:
        set_target(imgs['normal']); bpy.ops.object.bake(type='NORMAL', normal_space='TANGENT', margin=16)
    px = {k: np.array(imgs[k].pixels[:]).reshape(S, S, 4) for k in imgs}
    raw = px['ao'][..., 0]
    used = _island_mask(obj, S)
    smooth = _masked_blur(raw, used, sigma=1.6)
    print(f'TEXEL {name}: AO grain {_grain(raw, used):.4f} -> {_grain(smooth, used):.4f} (mean |texel - 3x3 mean| on the islands)', flush=True)
    ao = (ao_floor + (1 - ao_floor) * smooth)
    if relief:
        cav = px['cavity'][..., 0]; ao = ao * (1 - cavity * cav)
        print(f'TEXEL {name}: relief covers {(cav > 0.3).mean() * 100:.2f} % of the texels', flush=True)
    ao = ao[..., None]
    base = px['base'].copy(); rough = px['rough'][..., 0].copy(); metal = px['metal'][..., 0]
    if wear > 0:
        aon = _masked_blur(raw, used, sigma=2.5)
        edge = np.clip(_masked_blur(px['edge'][..., 0], used, sigma=1.0) * np.clip((aon - 0.55) / 0.3, 0, 1), 0, 1) * wear
        # break the edge line up (wear is patchy, not a uniform highlight): smoothed random field
        rng = np.random.default_rng(7); nz = _masked_blur(rng.random((S, S)), used, sigma=3.0); nz = np.clip((nz - nz[used].mean()) * 6 + 0.6, 0, 1)
        edge = edge * nz
        bare = np.array([0.56, 0.57, 0.58])     # bare steel F0 (Hoffman, SIGGRAPH 2013 physics of shading course: iron 0.56..0.58)
        for c in range(3):
            base[..., c] = np.where(metal > 0.5, base[..., c] * (1 - edge) + bare[c] * edge, base[..., c] + (0.10 - base[..., c]) * edge * 0.6)
        rough = rough - edge * np.where(metal > 0.5, 0.22, 0.12)
        print(f'TEXEL {name}: worn edges cover {(edge > 0.25).mean() * 100:.2f} % of the texels', flush=True)
    if grime > 0:
        g = np.clip((0.75 - _masked_blur(raw, used, sigma=2.0)) / 0.5, 0, 1) * grime
        base[..., :3] *= (1 - 0.35 * g)[..., None]; rough = rough + 0.15 * g
    if rough_var > 0:
        rng = np.random.default_rng(11); f = _masked_blur(rng.random((S, S)), used, sigma=12.0); f = (f - f[used].mean()) / (f[used].std() + 1e-6)
        rough = rough + rough_var * f
    rough = np.clip(rough, 0.04, 1.0)
    base[..., :3] *= ao
    orm = np.ones((S, S, 4)); orm[..., 0] = ao[..., 0]; orm[..., 1] = rough; orm[..., 2] = metal
    out_base = bpy.data.images.new(f'{name}_BaseColor', S, S); out_base.pixels = base.ravel()
    out_orm = bpy.data.images.new(f'{name}_ORM', S, S); out_orm.colorspace_settings.name = 'Non-Color'; out_orm.pixels = orm.ravel()
    outs = [out_base, out_orm]
    if relief:
        nm = px['normal'].copy(); nm[..., 3] = 1
        out_n = bpy.data.images.new(f'{name}_Normal', S, S); out_n.colorspace_settings.name = 'Non-Color'; out_n.pixels = nm.ravel()
        outs.append(out_n)
    for im in outs: im.pack()
    for im in imgs.values(): bpy.data.images.remove(im)
    # one material from the maps
    m = bpy.data.materials.new(f'{name}_baked'); m.use_nodes = True; nt = m.node_tree; bsdf = nt.nodes['Principled BSDF']
    tb = nt.nodes.new('ShaderNodeTexImage'); tb.image = out_base; tb.interpolation = 'Linear'
    to = nt.nodes.new('ShaderNodeTexImage'); to.image = out_orm; to.interpolation = 'Linear'
    sp = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(tb.outputs['Color'], bsdf.inputs['Base Color']); nt.links.new(to.outputs['Color'], sp.inputs['Color'])
    nt.links.new(sp.outputs['Green'], bsdf.inputs['Roughness']); nt.links.new(sp.outputs['Blue'], bsdf.inputs['Metallic'])
    if relief:
        tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = out_n; tn.interpolation = 'Linear'
        nmn = nt.nodes.new('ShaderNodeNormalMap'); nmn.space = 'TANGENT'
        nt.links.new(tn.outputs['Color'], nmn.inputs['Color']); nt.links.new(nmn.outputs['Normal'], bsdf.inputs['Normal'])
    obj.data.materials.clear(); obj.data.materials.append(m)
    for p in obj.data.polygons: p.material_index = 0
    for o in hidden: o.hide_render = False
    print(f'TEXEL {name}: {S}x{S} px for {A:.0f} mm2 at {px_per_mm} px/mm', flush=True)
    return S
