// Left forearm cannon prosthesis (the user's spec sheet; built in Blender by blender/armcannon/build_armcannon.py,
// which also checks every frame for part intersections; no geometry is made here).
// Model frame (Blender mm, exported Y-up so): -Z = elbow -> wrist, +Y = palm side, +X = little-finger side,
// origin = centre of the elbow end, forearm length 260 mm. It is worn as a sleeve over the CloneX forearm: the body
// is not hidden or changed. Its own prosthetic hand is left out (the body's hand stays); the sheet's 15 deg hand tilt is
// not played (it would fight the pose layers on the body's LeftHand bone). Deploy = the 60-frame (2 s) clip; stow = the same clip backwards.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder as MOD } from 'three/addons/libs/meshopt_decoder.module.js';   // assets are stored meshopt-compressed (lossless)

export async function loadArmCannon(rig, scene, atRest = (f) => f(), url = 'assets/armcannon.glb') {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MOD).loadAsync(url);
  const root = gltf.scene.getObjectByName('Arm_Root');
  const holder = new THREE.Group(); holder.name = 'ArmCannon'; holder.add(gltf.scene); scene.add(holder);
  const pHand = gltf.scene.getObjectByName('Hand'); if (pHand) pHand.visible = false;
  gltf.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  const M = rig.map, W = (b) => b.getWorldPosition(new THREE.Vector3());
  const hand = M.LeftHand, fore = M.LeftForeArm;
  // palm direction in the hand's frame from the bind pose (CloneX binds palms down: palm = world -Y)
  let palmLocal = null, L = 0.26;
  atRest(() => { rig.group.updateMatrixWorld(true);
    palmLocal = new THREE.Vector3(0, -1, 0).applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()).invert());
    L = W(hand).distanceTo(W(fore)); });
  const S = L / 0.26;                       // model forearm 260 mm -> this forearm
  const mixer = new THREE.AnimationMixer(gltf.scene);
  const acts = gltf.animations.map((c) => { const a = mixer.clipAction(c); a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; a.play(); a.paused = true; a.time = 0; return a; });
  const DUR = Math.max(...gltf.animations.map((c) => c.duration), 2);
  let t = 0, dir = 0, visible = false;
  const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), m = new THREE.Matrix4();
  function update(dt = 0) {
    if (!visible) return;
    if (dir) { t = Math.min(DUR, Math.max(0, t + dir * dt)); if (t === 0 || t === DUR) dir = 0; }
    for (const a of acts) a.time = Math.min(t, a.getClip().duration);
    mixer.update(0);
    rig.group.updateMatrixWorld(true);
    const F = W(fore), H = W(hand); Z.copy(F).sub(H).normalize();          // model +Z points back to the elbow
    Y.copy(palmLocal).applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion())); Y.addScaledVector(Z, -Y.dot(Z)).normalize();
    X.crossVectors(Y, Z).normalize();
    m.makeBasis(X, Y, Z).scale(new THREE.Vector3(S, S, S)).setPosition(F);
    holder.matrixAutoUpdate = false; holder.matrix.copy(m); holder.matrixWorldNeedsUpdate = true;
  }
  holder.visible = false;
  return {
    holder, update,
    show(v) { visible = v; holder.visible = v; if (v) update(0); },
    deploy() { dir = 1; }, stow() { dir = -1; }, toggle() { dir = t > DUR / 2 ? -1 : 1; },
    get progress() { return t / DUR; },
    set(p) { t = Math.min(Math.max(p, 0), 1) * DUR; dir = 0; update(0); },
  };
}
