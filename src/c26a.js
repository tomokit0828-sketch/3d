// C-26A shooting kit (user upload): ten motion clips on a Humanoid skeleton, played on the CloneX rig.
// Blender (blender/c26a/build_c26a.py) exports the kit's skeleton + actions (assets/c26a_motion.glb, no meshes) and its
// gun (assets/c26a_weapon.glb). Here the clips only drive bone rotations: per bone, the source's world rotation change
// since its bind pose is applied to our bind pose, after lining up the two bind poses' bone directions.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder as MOD } from 'three/addons/libs/meshopt_decoder.module.js';   // assets are stored meshopt-compressed (lossless)
import { twoBone, setWorldQ } from './skeletonGLB.js';

// Humanoid (kit) -> our rig keys
const MAP = { Hips: 'Hips', Spine: 'Spine1', Chest: 'Spine2', UpperChest: 'Chest', Neck: 'Neck', Head: 'Head' };
for (const [s, S] of [['Left', 'Left'], ['Right', 'Right']]) {
  Object.assign(MAP, {
    [s + 'Shoulder']: S + 'Shoulder', [s + 'UpperArm']: S + 'Arm', [s + 'LowerArm']: S + 'ForeArm', [s + 'Hand']: S + 'Hand',
    [s + 'UpperLeg']: S + 'UpLeg', [s + 'LowerLeg']: S + 'Leg', [s + 'Foot']: S + 'Foot', [s + 'Toes']: S + 'ToeBase',
  });
  for (const [f, F] of [['Thumb', 'Thumb'], ['Index', 'Index'], ['Middle', 'Middle'], ['Ring', 'Ring'], ['Little', 'Pinky']])
    ['Proximal', 'Intermediate', 'Distal'].forEach((p, i) => { MAP[s + f + p] = S + 'Hand' + F + (i + 1); });
}
// the bone each one points at (to line up bind-pose directions)
const AIM = { Hips: 'Spine', Spine: 'Chest', Chest: 'UpperChest', UpperChest: 'Neck', Neck: 'Head' };
for (const s of ['Left', 'Right']) {
  Object.assign(AIM, { [s + 'Shoulder']: s + 'UpperArm', [s + 'UpperArm']: s + 'LowerArm', [s + 'LowerArm']: s + 'Hand', [s + 'Hand']: s + 'MiddleProximal',
    [s + 'UpperLeg']: s + 'LowerLeg', [s + 'LowerLeg']: s + 'Foot', [s + 'Foot']: s + 'Toes' });
  for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Little']) Object.assign(AIM, { [s + f + 'Proximal']: s + f + 'Intermediate', [s + f + 'Intermediate']: s + f + 'Distal' });
}
export const C26A_CLIPS = ['Aim_Idle', 'Fire_Burst', 'Walk_Fire', 'Kneel_Fire', 'Hip_Fire', 'OneHand_Fire', 'Roll_Fire', 'SideRoll_Fire', 'Dive_Fire', 'Reload'];

export async function loadC26A(THREE, rig, base = 'assets/') {
  const ld = new GLTFLoader().setMeshoptDecoder(MOD);
  const [mo, wp] = await Promise.all([ld.loadAsync(base + 'c26a_motion.glb'), ld.loadAsync(base + 'c26a_weapon.glb')]);
  const src = mo.scene; src.updateMatrixWorld(true);
  const sb = {}; src.traverse((o) => { if (MAP[o.name] || o.name === 'Root') sb[o.name] = o; });
  const ourRoot = rig.map.Hips.parent;
  const qInv = (o) => o.getWorldQuaternion(new THREE.Quaternion()).invert();
  const R0o = qInv(ourRoot);
  const pairs = [];
  const v = new THREE.Vector3(), w = new THREE.Vector3();
  for (const [sn, on] of Object.entries(MAP)) {
    const s = sb[sn], o = rig.map[on]; if (!s || !o) continue;
    const Qs = s.getWorldQuaternion(new THREE.Quaternion());                     // source bind pose (scene = root frame)
    const Qo = R0o.clone().multiply(o.userData.restWorldQ || o.getWorldQuaternion(new THREE.Quaternion()));
    let A = new THREE.Quaternion();
    const as = AIM[sn] && sb[AIM[sn]], ao = AIM[sn] && rig.map[MAP[AIM[sn]]];
    if (as && ao) {
      as.getWorldPosition(v).sub(s.getWorldPosition(w)).normalize();
      const po = (ao.userData.restWorldP || ao.getWorldPosition(new THREE.Vector3())).clone().sub(o.userData.restWorldP || o.getWorldPosition(new THREE.Vector3()));
      po.applyQuaternion(R0o).normalize();
      if (v.lengthSq() > 0.5 && po.lengthSq() > 0.5) A.setFromUnitVectors(po, v);   // our bind direction -> the kit's
    }
    pairs.push({ s, o, QsInv: Qs.clone().invert(), AQo: A.multiply(Qo), sn });
  }
  // hips height ratio (the kit avatar is about 1.74 m, hips at 0.95 m)
  const hs = sb.Hips.getWorldPosition(new THREE.Vector3());
  const ho = (rig.map.Hips.userData.restWorldP || rig.map.Hips.getWorldPosition(new THREE.Vector3())).clone();
  const hoLocal = ourRoot.worldToLocal(ho.clone());
  const k = hoLocal.y / hs.y;
  // the gun, in our right hand where the kit's avatar holds it (local TRS under the kit's RightHand, made constant
  // in our hand frame: rest(ours)^-1 * rest(kit) * local)
  const gun = wp.scene; gun.name = 'C26A_Gun';
  const gr = gun.getObjectByName('BurstSMG') || gun.children[0];
  const ex = gr.userData || {};
  const holder = new THREE.Group(); holder.name = 'C26A_Holder'; holder.add(gun);
  {
    const hs_ = pairs.find((p) => p.sn === 'RightHand');
    const QsR = hs_.QsInv.clone().invert(), QoR = R0o.clone().multiply(rig.map.RightHand.userData.restWorldQ);
    const L = new THREE.Quaternion(...(ex.hand_r || [0, 0, 0, 1]));
    const M = QoR.clone().invert().multiply(QsR);
    holder.quaternion.copy(M).multiply(L);
    const sScale = sb.RightHand.getWorldScale(new THREE.Vector3()).x;
    const ourScale = rig.map.RightHand.getWorldScale(new THREE.Vector3()).x / ourRoot.getWorldScale(new THREE.Vector3()).x;
    holder.position.fromArray(ex.hand_t || [0, 0, 0]).multiplyScalar(sScale).applyQuaternion(QsR).applyQuaternion(QoR.clone().invert()).multiplyScalar(k / ourScale);
    holder.scale.setScalar((ex.hand_s || 0.8) * k / ourScale);
    gr.position.set(0, 0, 0); gr.quaternion.identity(); gr.scale.setScalar(1);
  }
  gun.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  holder.visible = false; rig.map.RightHand.add(holder);
  const mixer = new THREE.AnimationMixer(src), gmixer = new THREE.AnimationMixer(gun);
  const clips = Object.fromEntries(mo.animations.map((c) => [c.name, c]));
  const gclips = Object.fromEntries(wp.animations.map((c) => [c.name, c]));
  let act = null, name = null, active = false, loop = true;
  const q = new THREE.Quaternion(), pq = new THREE.Quaternion(), R = new THREE.Quaternion();
  // compare joint positions (root frame, kit scaled by k) after a frame
  const dbg = () => {
    api.update(0); rig.group.updateMatrixWorld(true);
    const out = {}; const iv = ourRoot.matrixWorld.clone().invert();
    for (const n of ['LeftHand', 'RightHand', 'LeftLowerArm', 'Head', 'LeftFoot']) {
      const a = sb[n].getWorldPosition(new THREE.Vector3()).multiplyScalar(k);
      const b = rig.map[MAP[n]].getWorldPosition(new THREE.Vector3()).applyMatrix4(iv);
      out[n] = { kit: a.toArray().map((x) => +x.toFixed(3)), ours: b.toArray().map((x) => +x.toFixed(3)), errMm: Math.round(a.distanceTo(b) * 1000) };
    }
    const T = holder, s = T.getObjectByName('Socket_LeftHand');
    if (s) out.leftHandToSocketMm = Math.round(s.getWorldPosition(new THREE.Vector3()).distanceTo(rig.map.LeftHandMiddle1.getWorldPosition(new THREE.Vector3())) * 1000);
    const sr = T.getObjectByName('Socket_RightHand'), P = (o) => o.getWorldPosition(new THREE.Vector3());
    if (s && sr) { out.socketSepMm = Math.round(P(s).distanceTo(P(sr)) * 1000); out.rSockToRPalmMm = Math.round(P(sr).distanceTo(P(rig.map.RightHandMiddle1)) * 1000);
      out.lShoulderToSockMm = Math.round(P(rig.map.LeftArm).distanceTo(P(s)) * 1000);
      out.lArmLenMm = Math.round((P(rig.map.LeftArm).distanceTo(P(rig.map.LeftForeArm)) + P(rig.map.LeftForeArm).distanceTo(P(rig.map.LeftHand)) + P(rig.map.LeftHand).distanceTo(P(rig.map.LeftHandMiddle1))) * 1000); }
    out.time = act ? +act.time.toFixed(3) : null; out.weight = act ? act.getEffectiveWeight() : null;
    out.rawRH = sb.RightHand.getWorldPosition(new THREE.Vector3()).toArray().map((x) => +x.toFixed(3)); out.srcParent = src.parent ? src.parent.name || src.parent.type : null;
    out.k = +k.toFixed(3); out.rootScale = ourRoot.getWorldScale(new THREE.Vector3()).x;
    return out;
  };
  let _armLen = 0;
  const armLen = () => {   // shoulder -> palm in world units, from the rest pose (once)
    if (_armLen) return _armLen;
    const P = (n) => rig.map[n].userData.restWorldP || rig.map[n].getWorldPosition(new THREE.Vector3());
    _armLen = P('LeftArm').distanceTo(P('LeftForeArm')) + P('LeftForeArm').distanceTo(P('LeftHand')) + P('LeftHand').distanceTo(P('LeftHandMiddle1'));
    return _armLen;
  };
  var api = {
    debug: dbg,
    clips: C26A_CLIPS.filter((c) => clips[c]), holder,
    get active() { return active; }, get clip() { return name; },
    play(c, { once = false } = {}) {
      if (!clips[c]) return false;
      if (act) act.fadeOut(0.15);
      act = mixer.clipAction(clips[c]); act.reset(); act.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat); act.clampWhenFinished = true; act.fadeIn(0.15).play();
      const gc = /Fire/.test(c) ? gclips.Fire_Burst : c === 'Reload' ? gclips.Reload : null;
      gmixer.stopAllAction(); if (gc) { const ga = gmixer.clipAction(gc); ga.reset(); ga.setLoop(THREE.LoopRepeat); ga.play(); }
      name = c; loop = !once; active = true; holder.visible = true; return true;
    },
    stop() { active = false; holder.visible = false; if (act) act.stop(); act = null; gmixer.stopAllAction(); name = null; },
    // drive our rig for this frame (call after the pose layer, before the natural / collision layers)
    update(dt) {
      if (!active) return;
      mixer.update(dt); gmixer.update(dt); src.updateMatrixWorld(true);
      ourRoot.getWorldQuaternion(R);
      for (const p of pairs) {
        p.s.getWorldQuaternion(q).multiply(p.QsInv).multiply(p.AQo);   // world rotation in the root frame
        q.premultiply(R);
        p.o.parent.getWorldQuaternion(pq);
        p.o.quaternion.copy(pq.invert().multiply(q));
        if (p.sn === 'Hips') {
          const hp = sb.Hips.getWorldPosition(v).multiplyScalar(k);      // includes the Root motion of the rolls / dives
          p.o.position.copy(p.o.parent.worldToLocal(ourRoot.localToWorld(hp.clone())));
        }
        p.o.updateMatrixWorld(true);
      }
      // Bone rotations alone put our hands about 15-20 cm off the kit's (the two bodies' segment lengths differ), so the
      // gun was held low and the left hand missed the gun by 60 cm. Arm IK fixes the contacts, the way the kit's own
      // avatar is set up: the right wrist goes where the kit's is relative to the chest (scaled), its elbow toward the
      // kit's elbow, the hand keeps its retargeted world rotation; then the left palm goes onto the gun's left-hand socket.
      const toOur = (o) => ourRoot.localToWorld(o.getWorldPosition(new THREE.Vector3()).multiplyScalar(k));
      const cp = pairs.find((p) => p.sn === 'UpperChest') || pairs.find((p) => p.sn === 'Chest');
      const ch = cp.o.getWorldPosition(new THREE.Vector3()), kch = toOur(cp.s);
      const arm = (side, target) => {
        const H = rig.map[side + 'Hand'], hq = H.getWorldQuaternion(new THREE.Quaternion());
        const pole = toOur(sb[side + 'LowerArm']).sub(toOur(sb[side + 'UpperArm']));
        twoBone(THREE, rig, side, target, pole); setWorldQ(THREE, H, hq); H.updateMatrixWorld(true);
      };
      const rT = toOur(sb.RightHand).sub(kch).add(ch);
      arm('Right', rT);
      // our torso sits about 7 cm further back than the kit's, so the gun's left-hand socket can end up out of the left
      // arm's reach (597 mm against a 544 mm arm in Aim_Idle): bring the gun back toward the left shoulder by the shortfall
      const sock = holder.getObjectByName('Socket_LeftHand');
      if (sock) for (let it = 0; it < 3; it++) {
        rig.group.updateMatrixWorld(true);
        const ls = rig.map.LeftArm.getWorldPosition(new THREE.Vector3()), sp = sock.getWorldPosition(new THREE.Vector3());
        const reach = armLen() * 0.93, d = sp.distanceTo(ls);
        if (d > reach) { rT.addScaledVector(sp.sub(ls).normalize(), -(d - reach)); arm('Right', rT); }
      }
      if (sock) for (let i = 0; i < 2; i++) {
        rig.group.updateMatrixWorld(true);
        const H = rig.map.LeftHand, palm = rig.map.LeftHandMiddle1.getWorldPosition(new THREE.Vector3());
        arm('Left', sock.getWorldPosition(new THREE.Vector3()).sub(palm).add(H.getWorldPosition(new THREE.Vector3())));
      }
    },
  };
  return api;
}
