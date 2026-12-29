import bpy, sys, bmesh
from mathutils import Vector
p = sys.argv[sys.argv.index('--') + 1]
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete()
bpy.ops.wm.stl_import(filepath=p)
o = bpy.context.selected_objects[0]
print('NAME', o.name, 'V', len(o.data.vertices), 'F', len(o.data.polygons), 'DIM', tuple(round(d, 3) for d in o.dimensions))
bm = bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table()
seen = set(); parts = []
for v in bm.verts:
    if v.index in seen: continue
    st = [v]; seen.add(v.index); comp = []
    while st:
        x = st.pop(); comp.append(x)
        for e in x.link_edges:
            y = e.other_vert(x)
            if y.index not in seen: seen.add(y.index); st.append(y)
    lo = Vector((min(c.co.x for c in comp), min(c.co.y for c in comp), min(c.co.z for c in comp)))
    hi = Vector((max(c.co.x for c in comp), max(c.co.y for c in comp), max(c.co.z for c in comp)))
    parts.append((len(comp), tuple(round(a, 2) for a in lo), tuple(round(a, 2) for a in hi)))
parts.sort(reverse=True)
print('PARTS', len(parts))
for q in parts[:40]: print('P', q)
