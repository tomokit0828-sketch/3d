// Wristwatch on the left wrist (the user's model, re-exported by blender/watch/build_watch.py; no geometry is made here).
// Fit, worn the standard way: the dial on the back of the wrist, the crown (3 o'clock, model +X) toward the hand,
// the dial reading upright to its wearer. The model frame (dial normal +Y, 3 o'clock +X, 12 o'clock -Z) is a proper
// rotation, so with +X = forearm -> hand and +Y = dorsal, Z = X x Y is fixed and the 12 lands on the little-finger side,
// as on a real left-wrist watch read with the forearm across the chest.
// Seat: 30 mm proximal to the wrist joint (just above the ulnar styloid, where a watch rests), case back on the dorsal
// skin (measured by ray against the body at load). The frame follows the forearm axis and the hand's twist about it
// (the distal forearm turns with the radius in pronation), not the hand's flexion. Hands show the local time.
// The digital watch (blender/watch/build_watch_digital.py) uses the same frame; its LCD shows the local time by showing
// one glyph per place (each glyph mesh carries lcd = "<H1|H2|M1|M2|S1|S2>:<digit>").
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder as MOD } from 'three/addons/libs/meshopt_decoder.module.js';   // assets are stored meshopt-compressed (lossless)

export async function loadWatch(rig, scene, atRest = (f) => f(), url = 'assets/watch.glb') {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MOD).loadAsync(url);
  const root = gltf.scene.getObjectByName('Watch') || gltf.scene;
  const info = JSON.parse(root.userData.watchFrame || '{}');
  const caseBack = info.caseBackY ?? -0.0122;
  const holder = new THREE.Group(); holder.name = 'Wristwatch'; holder.add(gltf.scene); scene.add(holder);
  gltf.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  const M = rig.map, W = (b) => b.getWorldPosition(new THREE.Vector3());
  rig.group.updateMatrixWorld(true);
  // dorsal direction in the hand's own frame, fixed once: the palmar side of the knuckle plane is where the thumb lies
  const hand = M.LeftHand, fore = M.LeftForeArm;
  // the back of the hand, taken from the bind pose: Genesis 8.1 (CloneX) binds in an A-pose with the palms down, so at
  // rest the dorsal side is world +Y; stored in the hand's frame. (The thumb-side test is unreliable here: the CloneX
  // thumb rests out to the side, and it put the dial on the thumb edge of the wrist.)
  let dorsalLocal = null, thumbTest = null;
  atRest(() => { rig.group.updateMatrixWorld(true); dorsalLocal = new THREE.Vector3(0, 1, 0).applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()).invert());
    const n = W(M.LeftHandIndex1).sub(W(M.LeftHandPinky1)).cross(W(M.LeftHandMiddle1).sub(W(hand))).normalize();
    thumbTest = +n.dot(new THREE.Vector3(0, 1, 0)).toFixed(2); });
  rig.group.updateMatrixWorld(true);
  // GAP: measured in the viewer (scratchpad wfit.js, Stand pose, 988 watch vertices ray-tested against the skin):
  // the case back is 42 mm long along the forearm and the forearm widens proximally, so a case seated on the centre-line
  // skin height cut 7.4 mm into it at its elbow-side edge (Case_1, pushers). Lifted 7.7 mm: case 0 mm, clasp <1 mm.
  const BACK = 0.03, GAP = info.gap ?? 0.0085;
  const frame = () => {
    const H = W(hand), ax = H.clone().sub(W(fore)).normalize();
    const d = dorsalLocal.clone().applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()));
    d.addScaledVector(ax, -d.dot(ax)).normalize();
    return { C: H.addScaledVector(ax, -BACK), ax, d };
  };
  // dorsal skin radius at the seat, by ray from outside toward the forearm axis
  let body = null; rig.group.traverse((m) => { if (m.isSkinnedMesh && /SuitGeo/.test(m.name)) body = m; });
  let rD = 0.026;
  if (body) { const { C, d } = frame(), rc = new THREE.Raycaster(C.clone().addScaledVector(d, 0.08), d.clone().negate(), 0, 0.08);
    const hit = rc.intersectObject(body, false)[0]; if (hit) rD = 0.08 - hit.distance; }
  const hh = root.getObjectByName('Hand_Hour'), hm = root.getObjectByName('Hand_Minute'), Y = new THREE.Vector3(0, 1, 0);
  const lcd = {}; root.traverse((o) => { const k = o.userData && o.userData.lcd; if (k) { const [pl, dg] = k.split(':'); (lcd[pl] = lcd[pl] || [])[+dg] = o; } });
  const two = (n) => String(n).padStart(2, '0');
  const m = new THREE.Matrix4(), z = new THREE.Vector3();
  let visible = true;
  function update() {
    if (!visible) return;
    rig.group.updateMatrixWorld(true);
    const { C, ax, d } = frame();
    z.crossVectors(ax, d).normalize();
    m.makeBasis(ax, d, z).setPosition(C.addScaledVector(d, rD - caseBack + GAP));
    holder.matrixAutoUpdate = false; holder.matrix.copy(m); holder.matrixWorldNeedsUpdate = true;
    // local time: hands start at 12 (-Z) and turn clockwise seen from the dial side (negative about +Y)
    const t = new Date(), mins = t.getMinutes() + t.getSeconds() / 60, hrs = (t.getHours() % 12) + mins / 60;
    if (hm) hm.quaternion.setFromAxisAngle(Y, -mins / 60 * Math.PI * 2);
    if (hh) hh.quaternion.setFromAxisAngle(Y, -hrs / 12 * Math.PI * 2);
    const txt = two(t.getHours()) + two(t.getMinutes()) + two(t.getSeconds());
    ['H1', 'H2', 'M1', 'M2', 'S1', 'S2'].forEach((pl, i) => { const g = lcd[pl]; if (g) g.forEach((o, dg) => { if (o) o.visible = dg === +txt[i]; }); });
  }
  update();
  console.log('wristwatch', JSON.stringify({ knuckleCrossDotUp: thumbTest, dorsalSkinMm: Math.round(rD * 1000), caseBackMm: Math.round(caseBack * 1000) }));
  return { holder, update, show(v) { visible = v; holder.visible = v; if (v) update(); } };
}
