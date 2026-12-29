// Hoverboard ride (viewer only): loads assets/hoverboard.glb, which Blender wrote with the board's motion
// (blender/hoverboard/build_motion.py -> export_glb.py), plays it, and carries the character on the deck.
// Nothing is modelled here: the board, its animation, the deck point and the glow curve all come from the GLB.
//   Modes: 'idle' = hovering in place (frames 37..60 looped), 'course' = the whole 288-frame run (kick-offs, turbine,
//   right and left carve, hard stop), looped. Tricks (ollie, 360 shove-it, 360 spin, barrel roll) play once from the
//   hover and return to it; their rider pose cues come from the GLB (blender/hoverboard/build_tricks.py). The rider stands sideways on the deck, left foot toward the nose
//   (regular stance), and follows the Float node: the bob, the lean into the turns and the stop all reach the body.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder as MOD } from 'three/addons/libs/meshopt_decoder.module.js';   // assets are stored meshopt-compressed (lossless)

export async function loadHoverboard(THREE, scene, url = 'assets/hoverboard.glb') {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MOD).loadAsync(url);
  const root = gltf.scene; root.name = 'HoverboardScene';
  const hb = root.getObjectByName('Hoverboard') || root;
  const X = hb.userData || {};
  const glow = typeof X.glow === 'string' ? JSON.parse(X.glow) : (X.glow || []);
  const leanT = typeof X.lean === 'string' ? JSON.parse(X.lean) : (X.lean || []);   // baked in Blender: [nose, side, load, upNose, upSide] per frame
  const fps = X.fps || 24, [f0] = X.frames || [1, 288], idle = X.idle || [37, 60];
  const flt = root.getObjectByName('Float');
  const glowMats = [];
  root.traverse((o) => { if (!o.isMesh) return; o.castShadow = true; o.receiveShadow = true;
    for (const m of [].concat(o.material)) if (/Turbine_Glow/i.test(m.name) && !glowMats.includes(m)) glowMats.push(m); });
  // Blender's scene export writes one animation per animated object (Move, Lean, Float, Trick, Rider, turbines):
  // they share one timeline, so they are played as one clip
  const clip = new THREE.AnimationClip('board', -1, gltf.animations.flatMap((a) => a.tracks));
  let t0 = Infinity; for (const tr of clip.tracks) t0 = Math.min(t0, tr.times[0]);
  const F = (f) => Math.round(t0 * fps + f - f0);          // a Blender frame as subclip's frame number
  const sub = (name, a, b) => THREE.AnimationUtils.subclip(clip, name, F(a), F(b), fps);
  const course = X.course || [1, 288];
  const tricks = typeof X.tricks === 'string' ? JSON.parse(X.tricks) : (X.tricks || []);
  const mixer = new THREE.AnimationMixer(root);
  const clips = { idle: [sub('idle', idle[0], idle[1]), idle[0]], course: [sub('course', course[0], course[1]), course[0]] };
  for (const t of tricks) clips[t.key] = [sub(t.key, t.frames[0], t.frames[1]), t.frames[0]];
  const acts = {};
  for (const [k, [c, fs]] of Object.entries(clips)) {
    const a = mixer.clipAction(c); a.userData = { fs };
    if (tricks.some((t) => t.key === k)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    acts[k] = a;
  }
  // the rider stands on the Rider node (Float's child; lifted off the deck in the tricks that spin the board alone)
  const riderNode = root.getObjectByName('Rider') || flt;
  // the rider's frame in Rider's frame: origin on the deck top, X (the body's left) along the nose, Y up, Z (facing)
  // to the board's side; the deck point and the nose come from the GLB extras
  const deck = new THREE.Vector3(...(X.deck_top || [0, 0.03, 0]));
  const nose = new THREE.Vector3(...(X.nose || [0, 0, -1])).normalize(), up = new THREE.Vector3(0, 1, 0);
  const face = new THREE.Vector3().crossVectors(nose, up).normalize();
  const R = new THREE.Matrix4().makeBasis(nose, up, face).setPosition(deck);
  const M = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  const lastF = new THREE.Vector3(), curF = new THREE.Vector3();
  let cur = null, cueI = 0;
  const ctl = {
    root, mode: null, follow: true, deckLen: X.deck_len || 0.84, tricks,
    /** pose cues of the running trick that came due this frame: [[seconds to the next cue, pose name], ...] */
    onCue: null, onTrickEnd: null,
    start(mode, z = 0) {
      if (!root.parent) scene.add(root);
      root.position.set(0, 0, z); root.visible = true;
      for (const [k, a] of Object.entries(acts)) { if (k === mode) a.reset().play(); else a.stop(); }
      ctl.mode = mode; cur = acts[mode]; cueI = 0; mixer.update(0); root.updateMatrixWorld(true); flt.getWorldPosition(lastF);
    },
    /** play one trick from the hover (the board is put back in the idle hover first, then returns to it) */
    trick(key) {
      if (!acts[key]) return false;
      if (ctl.mode !== 'idle' && ctl.mode !== null && !tricks.some((t) => t.key === ctl.mode)) ctl.start('idle', root.position.z);
      const prev = cur, a = acts[key]; a.reset().play();
      if (prev && prev !== a) a.crossFadeFrom(prev, 0.12, false);
      ctl.mode = key; cur = a; cueI = 0; return true;
    },
    stop() { ctl.mode = null; cur = null; for (const a of Object.values(acts)) a.stop(); root.visible = false; },
    /** advance the board; returns how far Float moved this frame (for the camera to follow) */
    update(dt) {
      if (!ctl.mode) return null;
      mixer.update(dt); root.updateMatrixWorld(true);
      const f = Math.round(cur.userData.fs + cur.time * fps);
      const g = glow[Math.max(0, Math.min(glow.length - 1, f - f0))] || 0;
      for (const m of glowMats) m.emissiveIntensity = g;
      const t = tricks.find((x) => x.key === ctl.mode);
      if (t) {
        while (cueI < t.poses.length && f >= t.poses[cueI][0]) {
          const nx = t.poses[cueI + 1] ? (t.poses[cueI + 1][0] - t.poses[cueI][0]) / fps : 0.3;
          if (ctl.onCue) ctl.onCue(t.poses[cueI][1], Math.max(0.06, Math.min(0.5, nx)));
          cueI++;
        }
        if (f >= t.frames[1]) { ctl.start('idle', root.position.z); if (ctl.onTrickEnd) ctl.onTrickEnd(t.key); }
      }
      flt.getWorldPosition(curF); const d = curF.clone().sub(lastF); lastF.copy(curF);
      return d.lengthSq() > 4 ? new THREE.Vector3() : d;     // the loop's jump back to the start is not followed
    },
    /** what the rider's body feels now (baked per frame in export_glb.py), interpolated between frames */
    lean() {
      if (!leanT.length || !cur) return null;
      const f = cur.time * fps + (cur.userData.fs || 0) - f0, i = Math.max(0, Math.min(leanT.length - 2, Math.floor(f))), t = Math.min(1, Math.max(0, f - i));
      const a = leanT[i], b = leanT[i + 1]; return a.map((v, k) => v + (b[k] - v) * t);
    },
    /** horizontal world direction the board travels in (the scene root's heading; does not spin with the tricks) */
    noseWorld(out = new THREE.Vector3()) {
      root.getWorldQuaternion(q); out.set(nose.x, 0, nose.z).applyQuaternion(q); out.y = 0;
      return out.lengthSq() > 1e-8 ? out.normalize() : out.set(0, 0, -1);
    },
    /** world matrix of the rider's frame (feet on the deck, facing the board's side) */
    rider(out = new THREE.Matrix4()) { return out.multiplyMatrices(riderNode.matrixWorld, R); },
    /** put a group (the character) on the deck */
    carry(group) { ctl.rider(M).decompose(p, q, s); group.position.copy(p); group.quaternion.copy(q); group.updateMatrixWorld(true); },
  };
  root.visible = false;
  return ctl;
}
