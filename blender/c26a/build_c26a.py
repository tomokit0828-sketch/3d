# C-26A kit (user upload) -> assets/c26a_motion.glb (skeleton + 10 actions, no meshes) and assets/c26a_weapon.glb
import bpy, os
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'assets_src/c26a/kit1/C26A_Avatar_Kit')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, 'C26A_Avatar_Shooting.glb'))
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
print('ARM', arm.name, len(arm.data.bones), [b.name for b in arm.data.bones][:60])
print('ACTIONS', [(a.name, a.frame_range[:]) for a in bpy.data.actions])
for o in list(bpy.data.objects):
    if o.type == 'MESH' or (o.type == 'EMPTY' and o.parent and o.parent.type == 'ARMATURE' and o.parent_bone and o.parent_bone.endswith('Hand') and False):
        pass
# keep only the armature: delete meshes and the gun (the gun comes from C26A_Weapon.glb)
keep = {arm}
for o in list(bpy.data.objects):
    if o not in keep: bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.object.select_all(action='DESELECT'); arm.select_set(True); bpy.context.view_layer.objects.active = arm
bpy.ops.export_scene.gltf(filepath=os.path.join(ROOT, 'assets/c26a_motion.glb'), use_selection=True, export_animations=True,
    export_animation_mode='ACTIONS', export_force_sampling=True, export_skins=False, export_morph=False)
# weapon
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, 'C26A_Weapon.glb'))
gun = bpy.data.objects['Seburo_C26A']
gun.name = 'BurstSMG'  # neutral name (no maker / franchise names in the viewer)
# where the kit's avatar holds it: local TRS under RightHand in C26A_Avatar_Shooting.glb (glTF frame, metres)
gun['hand_t'] = [-0.0705842, 0.0160374, -0.0250696]; gun['hand_r'] = [0.0232349, -0.0197164, 0.6467122, 0.7621251]; gun['hand_s'] = 0.8
for o in bpy.data.objects:
    if o.name.startswith('Socket'): print('SOCKET', o.name, o.parent.name if o.parent else None, [round(v, 4) for v in o.matrix_world.translation])
bpy.ops.export_scene.gltf(filepath=os.path.join(ROOT, 'assets/c26a_weapon.glb'), export_animations=True, export_image_format='WEBP', export_extras=True)
