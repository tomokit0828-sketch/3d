import bpy, json, sys
arm = bpy.data.objects['Genesis8_1Male']
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
top=None
h = bpy.data.objects['CloneX_HeadGeo'].evaluated_get(dg)
pts=[(h.matrix_world @ v.co) for v in h.data.vertices]
keep=[o for o in bpy.data.objects if o.type=='MESH' and o.parent==arm]
foot=min(min((o.evaluated_get(dg).matrix_world @ v.co).z for v in o.evaluated_get(dg).data.vertices) for o in keep)
top=max(p.z for p in pts); s=1.665/(top-foot)
cv=lambda p:[p.x*s, (p.z-foot)*s, -p.y*s]
eyes={}
for n in ['lEye','rEye','head','lowerJaw','neckUpper']:
    pb=arm.pose.bones[n]; eyes[n]=cv(arm.matrix_world @ pb.head)
json.dump({'eyes':eyes,'pts':[[round(c,5) for c in cv(p)] for p in pts[::2]]}, open(sys.argv[-1],'w'))
print('OK', eyes)
