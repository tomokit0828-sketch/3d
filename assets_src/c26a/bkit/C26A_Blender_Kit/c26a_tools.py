bl_info = {"name": "C-26A 射撃モーション", "author": "", "version": (1, 0), "blender": (4, 2, 0), "location": "3Dビュー > サイドバー(N) > C-26A", "category": "Animation"}
# C26A_Avatar.blend 用の操作パネル。動作の再生と、別のアバターへの適用(リターゲット)を行う。
import bpy, json, re, math
from mathutils import Matrix, Vector, Quaternion

FINGERS = ('Thumb', 'Index', 'Middle', 'Ring', 'Little')
PARTS = ('Proximal', 'Intermediate', 'Distal')
NAMES = {'Hips': ('hips', 'pelvis', 'hip'), 'Neck': ('neck', 'neck1', 'neck01'), 'Head': ('head',),
         'Shoulder': ('shoulder', 'clavicle', 'collar', 'collarbone'), 'UpperArm': ('upperarm', 'arm', 'uparm'), 'LowerArm': ('lowerarm', 'forearm', 'elbow'), 'Hand': ('hand', 'wrist'),
         'UpperLeg': ('upperleg', 'upleg', 'thigh'), 'LowerLeg': ('lowerleg', 'calf', 'shin', 'knee'), 'Foot': ('foot', 'ankle'), 'Toes': ('toes', 'toe', 'toebase', 'ball')}
NEXT = {'Shoulder': 'UpperArm', 'UpperArm': 'LowerArm', 'LowerArm': 'Hand', 'Hand': 'MiddleProximal', 'UpperLeg': 'LowerLeg', 'LowerLeg': 'Foot'}


def split_name(name):
    """骨の名前を (左右, 小文字の本体名) に分ける"""
    s = re.sub(r'^mixamorig\d*[:_]', '', name)
    s = re.sub(r'^(J_Bip_|DEF-|ORG-|Bip\d+[ _]|CC_Base_)', '', s)
    side = None
    m = re.match(r'(?i)^(left|right)', s)
    if m:
        side, s = m.group(1)[0].upper(), s[m.end():]
    else:
        m = re.search(r'(?i)(^|[_. -])(left|right|l|r)(?=$|[_. -])', s)
        if m:
            side, s = m.group(2)[0].upper(), s[:m.start()] + '_' + s[m.end():]
    if side is None:
        s = re.sub(r'^C_', '', s)
    return side, re.sub(r'[^a-z0-9]', '', s.lower())


def map_bones(arm):
    """アーマチュアの骨を Humanoid の名前に対応付ける"""
    info = {b.name: split_name(b.name) for b in arm.data.bones}
    out = {}

    def find(side, keys):
        for k in keys:
            hit = [n for n, v in info.items() if v == (side, k) or (side is None and v[1] == k and v[0] is None)]
            if hit:
                return min(hit, key=lambda n: len(arm.data.bones[n].parent_recursive))
    for h in ('Hips', 'Neck', 'Head'):
        out[h] = find(None, NAMES[h])
    has_knee = any(v[1] == 'knee' for v in info.values())
    for s, S in (('Left', 'L'), ('Right', 'R')):
        for h in ('Shoulder', 'UpperArm', 'LowerArm', 'Hand', 'UpperLeg', 'LowerLeg', 'Foot', 'Toes'):
            keys = NAMES[h]
            if h == ('UpperLeg' if has_knee else 'LowerLeg'):
                keys = keys + ('leg',)
            out[s + h] = find(S, keys)
        hand = out[s + 'Hand']
        if hand:
            for f in FINGERS:
                words = ('little', 'pinky') if f == 'Little' else (f.lower(),)
                hit = [b for b in arm.data.bones[hand].children_recursive if any(w in b.name.lower() for w in words) and not re.search(r'(?i)metacarpal|_end|tip', b.name)]
                hit.sort(key=lambda b: len(b.parent_recursive))
                for part, b in zip(PARTS, hit):
                    out[s + f + part] = b.name
    if out['Neck'] and out['Hips']:
        chain = []
        b = arm.data.bones[out['Neck']].parent
        while b and b.name != out['Hips']:
            chain.insert(0, b.name)
            b = b.parent
        if len(chain) == 1:
            out['UpperChest'] = chain[0]
        elif len(chain) == 2:
            out['Spine'], out['UpperChest'] = chain
        elif chain:
            out['Spine'], out['Chest'], out['UpperChest'] = chain[0], chain[len(chain) // 2], chain[-1]
    return {k: v for k, v in out.items() if v}


NEED = ['Hips', 'Head', 'UpperChest'] + [s + p for s in ('Left', 'Right') for p in ('UpperArm', 'LowerArm', 'Hand', 'UpperLeg', 'LowerLeg', 'Foot')]


def motions(scene):
    return json.loads(scene.get('c26a_motions', '[]'))


def parts():
    return bpy.data.objects.get('Avatar'), bpy.data.objects.get('Seburo_C26A')


def attach(gun, arm, bone, world):
    gun.parent, gun.parent_type, gun.parent_bone = arm, 'BONE', bone
    gun.matrix_parent_inverse = Matrix.Identity(4)
    bpy.context.view_layer.update()
    gun.matrix_world = world


class C26A_OT_play(bpy.types.Operator):
    bl_idname, bl_label, bl_description = 'c26a.play', '再生', 'この動作だけを繰り返し再生する'
    name: bpy.props.StringProperty()

    def execute(self, context):
        s = context.scene
        m = next((m for m in motions(s) if m[0] == self.name), None)
        s.use_preview_range = bool(m)
        if m:
            s.frame_preview_start, s.frame_preview_end = m[2], m[3]
        s.frame_set(m[2] if m else s.frame_start)
        if context.screen and not context.screen.is_animation_playing:
            bpy.ops.screen.animation_play()
        return {'FINISHED'}


class C26A_OT_apply(bpy.types.Operator):
    bl_idname, bl_label, bl_options = 'c26a.apply', '選択中のアバターに適用', {'REGISTER', 'UNDO'}
    bl_description = '選択したアーマチュアに動作を焼き込み、銃を持たせる'
    only: bpy.props.StringProperty(description='1 つの動作だけを適用する場合の名前。空なら全部')

    @classmethod
    def poll(cls, context):
        o = context.object
        return bool(o and o.type == 'ARMATURE' and o != parts()[0])

    def execute(self, context):
        src, gun = parts()
        tgt, scene = context.object, context.scene
        if not src or not gun:
            self.report({'ERROR'}, '見本の Avatar か Seburo_C26A がシーンにありません')
            return {'CANCELLED'}
        bones = map_bones(tgt)
        missing = [n for n in NEED if n not in bones]
        if missing:
            self.report({'ERROR'}, '対応する骨が見つかりません: ' + ', '.join(missing))
            return {'CANCELLED'}
        ms = [m for m in motions(scene) if not self.only or m[0] == self.only]
        f0, f1 = min(m[2] for m in ms), max(m[3] for m in ms)
        keep = scene.frame_current

        # --- 初期姿勢の比較 ---
        W = tgt.matrix_world
        Wq, k_obj = W.to_quaternion(), W.to_scale()[0]
        rest = {b.name: W @ b.head_local for b in tgt.data.bones}
        across = rest[bones['LeftUpperArm']] - rest[bones['RightUpperArm']]
        F = Quaternion((0, 0, 1), math.atan2(across.y, across.x))          # アバターの向き
        Fi = F.inverted()
        sb = src.data.bones
        srest = {b.name: b.head_local.copy() for b in sb}
        offset = {}
        for h, n in bones.items():
            q = Fi @ (Wq @ tgt.data.bones[n].matrix_local.to_quaternion())
            base = re.sub('^(Left|Right)', '', h)
            side = h[:len(h) - len(base)]
            a = b = None
            nxt = side + NEXT[base] if base in NEXT else None
            if nxt and nxt in bones:
                a, b = Fi @ (rest[bones[nxt]] - rest[n]), srest[nxt] - srest[h]
            elif any(base.startswith(f) for f in FINGERS):
                tb = tgt.data.bones[n]
                i = next(i for i, p in enumerate(PARTS) if base.endswith(p))
                nn = h.replace(PARTS[i], PARTS[i + 1]) if i < 2 else None
                end = rest[bones[nn]] if nn in bones else W @ tb.tail_local
                a, b = Fi @ (end - rest[n]), sb[h].tail_local - sb[h].head_local
            if a and b and a.length > 1e-6:
                q = a.rotation_difference(b) @ q                            # A ポーズなどの差を T ポーズに合わせる
            offset[n] = sb[h].matrix_local.to_quaternion().inverted() @ q
        length = lambda a, b: (rest[bones[a]] - rest[bones[b]]).length
        fit = length('RightLowerArm', 'RightHand') / (srest['RightLowerArm'] - srest['RightHand']).length
        ground = W.translation.z
        k_leg = (length('LeftUpperLeg', 'LeftLowerLeg') + length('LeftLowerLeg', 'LeftFoot')) / ((srest['LeftUpperLeg'] - srest['LeftLowerLeg']).length + (srest['LeftLowerLeg'] - srest['LeftFoot']).length)
        l1, l2 = length('LeftUpperArm', 'LeftLowerArm'), length('LeftLowerArm', 'LeftHand')
        ankle = min(rest[bones['LeftFoot']].z, rest[bones['RightFoot']].z) - ground - srest['LeftFoot'].z * k_leg
        hipdrop = (rest[bones['LeftUpperLeg']] - rest[bones['Hips']]).z - (srest['LeftUpperLeg'] - srest['Hips']).z * k_leg

        # --- 焼き込み ---
        human = {n: h for h, n in bones.items()}
        order = sorted(tgt.data.bones, key=lambda b: len(b.parent_recursive))
        rel = {b.name: (b.parent.matrix_local.inverted() @ b.matrix_local) if b.parent else b.matrix_local.copy() for b in order}
        used = [b.name for b in order if b.name in human]
        tgt.animation_data_create()
        for t in tgt.animation_data.nla_tracks:
            t.mute = True
        tgt.animation_data.action = bpy.data.actions.new('C26A_' + (self.only or 'All') + '_' + tgt.name)
        for pb in tgt.pose.bones:
            pb.matrix_basis = Matrix.Identity(4)
        for n in used:
            tgt.pose.bones[n].rotation_mode = 'QUATERNION'
        Wi, Wqi, last, first_world = W.inverted(), Wq.inverted(), {}, None
        wm = context.window_manager
        wm.progress_begin(f0, f1)
        origin = Vector((W.translation.x, W.translation.y, ground))
        for f in range(f0, f1 + 1):
            scene.frame_set(f)
            sp = {pb.name: src.matrix_world @ pb.matrix for pb in src.pose.bones}
            q = {n: F @ (sp[human[n]].to_quaternion() @ offset[n]) for n in used}
            hips = sp['Hips'].translation * k_leg + Vector((0, 0, ankle - hipdrop))
            hips_w = origin + F @ hips
            M, fix = {}, {}
            for b in order:
                n = b.name
                base = (M[b.parent.name] if b.parent else Matrix.Identity(4)) @ rel[n]
                if n not in human:
                    M[n] = base
                    continue
                h = human[n]
                loc = Wi @ hips_w if h == 'Hips' else base.translation
                if h == 'LeftUpperArm':                                      # 体格差があっても左手を銃に合わせる
                    pass
                M[n] = Matrix.LocRotScale(loc, Wqi @ q[n], None)
                fix[n] = base
            # 左腕の 2 ボーン IK
            u, l, e = bones['LeftUpperArm'], bones['LeftLowerArm'], bones['LeftHand']
            a = W @ M[u].translation
            goal = W @ M[bones['RightHand']].translation + F @ ((sp['LeftHand'].translation - sp['RightHand'].translation) * fit)
            to = goal - a
            d = max(abs(l1 - l2) + 1e-4, min(to.length, (l1 + l2) * .999))
            nrm = to.normalized()
            pole = (W @ M[l].translation) - a
            pole = (pole - nrm * pole.dot(nrm)).normalized()
            x = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
            elbow = a + nrm * x + pole * math.sqrt(max(0, l1 * l1 - x * x))
            q[u] = ((W @ M[l].translation) - a).rotation_difference(elbow - a) @ q[u]
            q[l] = ((W @ M[e].translation) - (W @ M[l].translation)).rotation_difference(a + nrm * d - elbow) @ q[l]
            M = {}
            for b in order:
                n = b.name
                base = (M[b.parent.name] if b.parent else Matrix.Identity(4)) @ rel[n]
                if n not in human:
                    M[n] = base
                    continue
                loc = Wi @ hips_w if human[n] == 'Hips' else base.translation
                M[n] = Matrix.LocRotScale(loc, Wqi @ q[n], None)
                basis = base.inverted() @ M[n]
                pb, bq = tgt.pose.bones[n], basis.to_quaternion()
                if n in last and last[n].dot(bq) < 0:
                    bq.negate()
                last[n] = bq
                pb.rotation_quaternion = bq
                pb.keyframe_insert('rotation_quaternion', frame=f)
                if human[n] == 'Hips':
                    pb.location = basis.translation
                    pb.keyframe_insert('location', frame=f)
            if first_world is None:
                g = src.matrix_world @ src.pose.bones['RightHand'].matrix @ Matrix.Translation((0, sb['RightHand'].length, 0)) @ Matrix(json.loads(scene['c26a_gun']))
                p = W @ M[bones['RightHand']].translation + F @ ((g.translation - sp['RightHand'].translation) * fit)
                first_world = Matrix.LocRotScale(p, F @ g.to_quaternion(), g.to_scale() * fit)
            wm.progress_update(f)
        wm.progress_end()
        scene.frame_set(f0)
        attach(gun, tgt, bones['RightHand'], first_world)
        for o in (src, bpy.data.objects.get('Avatar_Mesh')):
            if o:
                o.hide_set(True)
                o.hide_render = True
        if self.only:
            scene.use_preview_range = True
            scene.frame_preview_start, scene.frame_preview_end = f0, f1
        else:
            scene.frame_set(keep)
        self.report({'INFO'}, '%s に %d フレームを適用しました(骨 %d 本)' % (tgt.name, f1 - f0 + 1, len(used)))
        return {'FINISHED'}


class C26A_OT_restore(bpy.types.Operator):
    bl_idname, bl_label, bl_options = 'c26a.restore', '見本の人型に銃を戻す', {'REGISTER', 'UNDO'}

    def execute(self, context):
        src, gun = parts()
        for o in (src, bpy.data.objects.get('Avatar_Mesh')):
            o.hide_set(False)
            o.hide_render = False
        gun.parent, gun.parent_type, gun.parent_bone = src, 'BONE', 'RightHand'
        gun.matrix_parent_inverse = Matrix.Identity(4)
        gun.matrix_basis = Matrix(json.loads(context.scene['c26a_gun']))
        return {'FINISHED'}


class C26A_PT_panel(bpy.types.Panel):
    bl_label, bl_idname, bl_space_type, bl_region_type, bl_category = 'C-26A 射撃モーション', 'C26A_PT_panel', 'VIEW_3D', 'UI', 'C-26A'

    def draw(self, context):
        c, ms = self.layout.column(align=True), motions(context.scene)
        c.operator('c26a.play', text='全部を通しで再生', icon='PLAY').name = ''
        g = self.layout.grid_flow(columns=2, align=True, even_columns=True)
        for m in ms:
            g.operator('c26a.play', text=m[1]).name = m[0]
        b = self.layout.box()
        b.label(text='自分のアバターに使う', icon='ARMATURE_DATA')
        b.label(text='アーマチュアを選択してから押す')
        b.operator('c26a.apply', text='全動作を適用').only = ''
        s = context.scene
        cur = next((m for m in ms if m[2] <= s.frame_current <= m[3]), None)
        if cur:
            b.operator('c26a.apply', text='「%s」だけ適用' % cur[1]).only = cur[0]
        b.operator('c26a.restore', icon='LOOP_BACK')


CLASSES = (C26A_OT_play, C26A_OT_apply, C26A_OT_restore, C26A_PT_panel)


def register():
    for c in CLASSES:
        old = getattr(bpy.types, c.__name__, None)
        if old:
            bpy.utils.unregister_class(old)
        bpy.utils.register_class(c)


def unregister():
    for c in reversed(CLASSES):
        bpy.utils.unregister_class(c)


if __name__ == '__main__':
    register()
