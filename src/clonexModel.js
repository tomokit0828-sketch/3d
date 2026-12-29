// The supplied CloneX avatar (assets/clonex/clonex.glb, exported from the supplied Genesis 8.1 blend by
// tools/clonex/blexport.py: short hair removed, scaled so the skull top is 1.665 m, iris recoloured green) used
// as-is: its meshes, skin weights, ARKit blendshapes and Genesis 8.1 skeleton. The character's own bob is
// grafted onto its head bone (hair bones included, so the hair secondary motion keeps working).
// Returns the same rig interface as buildCharacter(): { group, bones, map, meshes, materials, tris }.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder as MOD } from 'three/addons/libs/meshopt_decoder.module.js';   // assets are stored meshopt-compressed (lossless)
import { boneDefs, buildSkeleton, boneName, ARM_CHAIN, A_TEMPLATE } from './rig.js';
import { buildHair, buildHairCards, CARDS, hairBoneDefs, setHemExt, setTraceFringe, setHairStyle, HAIR_STYLE } from './hair.js';
import { eyeBoneDefs, faceBoneDefs } from './head.js';
import { drawTee, teeUV, smoothNeckline, seamCopies } from './garments.js';
import { computeNormals } from './builder.js';

// procedural head -> CloneX head (measured: skull bounding box above the eyes, tools/clonex/fit_hair.py)
export const SHOE_FIT = { ankle: 0.1, cut: 0.075, len: 1.24, wide: 1.12, yaw: -Math.PI / 2, mirror: 1, dx: 0, dy: 0, dz: -0.006 };
// s: per-axis scale about the procedural eye-level centre (from) placed at (to); hem: extra length of the bob ends
export const HAIR_SHADE = { aniso: 0, rot: Math.PI / 2 };
function strandTexture() {
  const W = 256, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), img = x.createImageData(W, H);
  let seed = 9; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const col = new Float32Array(W);
  for (let k = 0; k < 3; k++) { const a = [0.5, 0.3, 0.2][k], n = [12, 40, 128][k], v = []; for (let i = 0; i <= n; i++) v.push(r());
    for (let i = 0; i < W; i++) { const t = i / W * n, i0 = Math.floor(t), f = t - i0, s = f * f * (3 - 2 * f); col[i] += a * (v[i0] * (1 - s) + v[(i0 + 1) % (n + 1)] * s); } }
  for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) {
    const g = 0.78 + 0.22 * col[(i + Math.round(3 * Math.sin(y / H * Math.PI * 2))) % W] - 0.04 * r();
    const o = (y * W + i) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.round(255 * Math.min(1, g)); img.data[o + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
export const HAIR_FIT = { s: [1.06, 1.05, 1.03], from: [0, 1.518, -0.0015], to: [0, 1.5107, 0.0245], hem: 0.02, cheek: 0.1, tuck: 0.11, ear: 0.45, traceFringe: false, slim: 0.09 };

// expression presets (VRM names used by the UI) as ARKit blendshape mixes
const ARKIT = {
  Blink_L: { eyeBlinkLeft: 1 },
  Blink_R: { eyeBlinkRight: 1 },
  Blink: { eyeBlinkLeft: 1, eyeBlinkRight: 1 },
  A: { jawOpen: 0.55, mouthLowerDownLeft: 0.25, mouthLowerDownRight: 0.25 },
  I: { jawOpen: 0.12, mouthStretchLeft: 0.6, mouthStretchRight: 0.6, mouthSmileLeft: 0.2, mouthSmileRight: 0.2 },
  U: { jawOpen: 0.1, mouthPucker: 0.9, mouthFunnel: 0.3 },
  E: { jawOpen: 0.3, mouthStretchLeft: 0.45, mouthStretchRight: 0.45 },
  O: { jawOpen: 0.4, mouthFunnel: 0.8 },
  Joy: { mouthSmileLeft: 1, mouthSmileRight: 1, cheekSquintLeft: 0.6, cheekSquintRight: 0.6, eyeSquintLeft: 0.4, eyeSquintRight: 0.4, browInnerUp: 0.2 },
  Angry: { browDownLeft: 1, browDownRight: 1, mouthFrownLeft: 0.5, mouthFrownRight: 0.5, noseSneerLeft: 0.4, noseSneerRight: 0.4, eyeSquintLeft: 0.3, eyeSquintRight: 0.3 },
  Sorrow: { browInnerUp: 1, mouthFrownLeft: 0.7, mouthFrownRight: 0.7, eyeSquintLeft: 0.2, eyeSquintRight: 0.2 },
  Fun: { mouthSmileLeft: 0.7, mouthSmileRight: 0.7, cheekSquintLeft: 0.4, cheekSquintRight: 0.4 },
  Surprised: { browInnerUp: 1, browOuterUpLeft: 1, browOuterUpRight: 1, eyeWideLeft: 1, eyeWideRight: 1, jawOpen: 0.35 },
  Wink_L: { eyeBlinkLeft: 1, cheekSquintLeft: 0.5, mouthSmileLeft: 0.6, mouthSmileRight: 0.25, browDownLeft: 0.3 },
  Wink_R: { eyeBlinkRight: 1, cheekSquintRight: 0.5, mouthSmileRight: 0.6, mouthSmileLeft: 0.25, browDownRight: 0.3 },
  Smirk: { mouthSmileLeft: 0.75, mouthLeft: 0.3, mouthDimpleLeft: 0.4, cheekSquintLeft: 0.3, browOuterUpRight: 0.35, eyeSquintLeft: 0.2 },
  Pout: { mouthPucker: 0.7, mouthShrugLower: 0.6, mouthFrownLeft: 0.3, mouthFrownRight: 0.3, browInnerUp: 0.4, cheekPuff: 0.2 },
  Kiss: { mouthPucker: 1, mouthFunnel: 0.2, eyeBlinkLeft: 0.85, eyeBlinkRight: 0.85, cheekSquintLeft: 0.2, cheekSquintRight: 0.2 },
  Tongue: { jawOpen: 0.3, tongueOut: 1, eyeBlinkLeft: 0.9, mouthSmileLeft: 0.35, mouthSmileRight: 0.35, browOuterUpRight: 0.3 },
  Disgust: { noseSneerLeft: 1, noseSneerRight: 1, mouthUpperUpLeft: 0.6, mouthUpperUpRight: 0.6, browDownLeft: 0.6, browDownRight: 0.6, eyeSquintLeft: 0.5, eyeSquintRight: 0.5 },
  Fear: { browInnerUp: 1, eyeWideLeft: 1, eyeWideRight: 1, mouthStretchLeft: 0.7, mouthStretchRight: 0.7, jawOpen: 0.15 },
  Sleepy: { eyeBlinkLeft: 0.6, eyeBlinkRight: 0.6, eyeLookDownLeft: 0.3, eyeLookDownRight: 0.3, browInnerUp: 0.3, mouthClose: 0.1 },
  Determined: { browDownLeft: 0.6, browDownRight: 0.6, eyeSquintLeft: 0.4, eyeSquintRight: 0.4, mouthPressLeft: 0.7, mouthPressRight: 0.7, jawForward: 0.2 },
  Puff: { cheekPuff: 1, mouthClose: 0.3, mouthPucker: 0.3, eyeWideLeft: 0.3, eyeWideRight: 0.3 },
};
export const ARKIT_PRESETS = ARKIT;
export const CLONEX_EXPRESSIONS = Object.keys(ARKIT);

/** Weight one expression preset; the presets are summed into the ARKit shapes of every face mesh. */
export function setClonexExpression(rig, name, w) {
  rig.exprW[name] = w;
  if (rig.face) return;                       // the face layer (src/face.js) mixes presets in every frame
  const sum = {};
  for (const [n, wn] of Object.entries(rig.exprW)) for (const [k, v] of Object.entries(ARKIT[n] || {})) sum[k] = (sum[k] || 0) + v * wn;
  for (const m of rig.morphMeshes) {
    const d = m.morphTargetDictionary;
    for (const [full, i] of Object.entries(d)) m.morphTargetInfluences[i] = Math.min(1, sum[full.slice(full.lastIndexOf('.') + 1)] || 0);
  }
}

// the GLB is fetched from assets/clonex_body.glb (src/clonexData.js holds it base64 as a fallback); a URL can be given instead
export async function loadClonexCharacter(url = null) {
  const t0 = performance.now();
  let gltf;
  if (url) gltf = await new GLTFLoader().setMeshoptDecoder((await import('three/addons/libs/meshopt_decoder.module.js')).MeshoptDecoder).loadAsync(url);
  else {
    // the GLB is stored meshopt-compressed (lossless: every vertex, weight and morph value is the original's) and
    // the face morphs as sparse accessors, 9.7 MB instead of 13.1 MB; the decoder unpacks it in WebAssembly
    // served as a binary file (assets/clonex_body.glb, the same bytes): no 13 MB script to parse and no base64 decode.
    // src/clonexData.js (base64 of it) is only the fallback when the file cannot be fetched.
    const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js'); await MeshoptDecoder.ready;
    let buf = null;
    try { const r = await fetch(new URL('../assets/clonex_body.glb', import.meta.url).href); if (r.ok) { buf = await r.arrayBuffer(); if (new Uint32Array(buf, 0, 1)[0] !== 0x46546c67) buf = null; } } catch (e) { buf = null; }
    if (!buf) { const { default: b64 } = await import('./clonexData.js'); const b = atob(b64), u = new Uint8Array(b.length);
      for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); buf = u.buffer; console.log('CloneX body from the base64 fallback'); }
    gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(buf, '');
  }
  const group = new THREE.Group(); group.name = 'Character';
  const scene = gltf.scene;
  while (scene.children.length) group.add(scene.children[0]);
  group.updateMatrixWorld(true);

  // ---- skeleton: internal keys (as the pose presets use them) from the Genesis names
  const inv = {};
  for (const d of boneDefs([...eyeBoneDefs(), ...faceBoneDefs()])) inv[boneName(d.n)] = d.n;
  const alias = (n) => n.replace(/^([lr])Mid(\d)$/, '$1Middle$2');
  const meshes = {}, materials = {}, morphMeshes = [];
  let skeleton = null, tris = 0;
  group.traverse((o) => {
    if (o.isSkinnedMesh && !skeleton) skeleton = o.skeleton;
    if (o.isMesh) {
      o.castShadow = o.receiveShadow = true; o.frustumCulled = false;
      const n = o.name.replace(/\.\d+$/, '').replace(/_\d+$/, '');
      meshes[o.name] = o;
      tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
      for (const m of [].concat(o.material)) materials[m.name] = m;
      if (o.morphTargetDictionary && Object.keys(o.morphTargetDictionary).length) morphMeshes.push(o);
      if (/Eyelashes|LINES/.test(n)) { o.castShadow = false; }
    }
  });
  const bones = skeleton.bones.slice();
  const map = {};
  for (const b of bones) {
    const key = inv[b.name] || inv[alias(b.name)] || b.name;
    b.userData.key = key;
    map[key] = b;
  }
  const setRest = (b) => {
    b.userData.restLocalQ = b.quaternion.clone();
    b.userData.restLocalP = b.position.clone();
    b.userData.restWorldQ = b.getWorldQuaternion(new THREE.Quaternion());
    b.userData.restWorldP = b.getWorldPosition(new THREE.Vector3());
  };
  // the bob hides the ears in the turnaround sheet: shrink them under the hair (rest pose, so also in the export)
  for (const n of ['lEar', 'rEar']) if (map[n]) { map[n].scale.setScalar(HAIR_FIT.ear); map[n].updateMatrixWorld(true); }
  group.updateMatrixWorld(true);
  for (const b of bones) setRest(b);
  // presets are written for the template A-pose (arms 45 deg down): offset the arm chains by the difference
  for (const side of ['Left', 'Right']) {
    const a = map[side + 'Arm'].userData.restWorldP, e = map[side + 'ForeArm'].userData.restWorldP;
    const ang = Math.atan2(a.y - e.y, Math.abs(e.x - a.x));        // arm angle below horizontal
    const s = side === 'Left' ? 1 : -1;
    const O = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), s * (A_TEMPLATE - ang));
    for (const b of bones) if (b.userData.key.startsWith(side) && ARM_CHAIN(b.userData.key)) b.userData.O = O;
  }
  // root translation unit (bones live under the armature node, which carries the cm -> m scale)
  const hipsUnit = 1 / map.Hips.parent.getWorldScale(new THREE.Vector3()).y;

  // ---- hair: procedural bob + its bone chains, mapped onto the CloneX head
  const hdefs = boneDefs(hairBoneDefs());
  const ph = buildSkeleton(hdefs);
  const T = new THREE.Matrix4().makeTranslation(...HAIR_FIT.to)
    .multiply(new THREE.Matrix4().makeScale(...HAIR_FIT.s))
    .multiply(new THREE.Matrix4().makeTranslation(...HAIR_FIT.from.map((v) => -v)));
  const procHead = ph.map.Head;
  const headW = new THREE.Matrix4().compose(procHead.userData.restWorldP, procHead.userData.restWorldQ, new THREE.Vector3(1, 1, 1));
  const hairRoot = new THREE.Bone(); hairRoot.name = 'HairRoot'; hairRoot.userData.key = 'HairRoot';
  const cxHead = map.Head;
  new THREE.Matrix4().copy(cxHead.matrixWorld).invert().multiply(T).multiply(headW)
    .decompose(hairRoot.position, hairRoot.quaternion, hairRoot.scale);
  cxHead.add(hairRoot);
  const hairBones = ph.bones.filter((b) => b.userData.key.startsWith('Hair'));
  for (const b of hairBones) if (b.parent === procHead) hairRoot.add(b);
  group.updateMatrixWorld(true);
  setRest(hairRoot);
  for (const b of hairBones) setRest(b);
  const hbList = [hairRoot, ...hairBones];
  const hIndex = {}; hbList.forEach((b, i) => { hIndex[b.userData.key] = i; });
  hIndex.Head = 0;
  if (HAIR_FIT.hem != null) { setHemExt(HAIR_FIT.hem); HAIR_STYLE.hem = HAIR_FIT.hem; }
  setTraceFringe(HAIR_FIT.traceFringe);   // the new sheet's fringe is a blunt, even cut (the traced one was from the older close-up)
  if (window.__hairOpts) window.__hairOpts({ setTraceFringe, HAIR_FIT });
  // the bob's geometry (rebuilt by rebuildHair below when the hairstyle editor changes a parameter)
  // CloneX scalp (rest pose) for the hair's clearance pass: positions + normals, hashed on a 1 cm grid
  const scalp = (() => {
    const hm = group.getObjectByName('CloneX_HeadGeo001'); if (!hm) return null;
    const { P: pos, N: nor } = worldPN(hm), G = new Map();
    for (let i = 0; i < pos.length; i++) {
      const v = pos[i], k = `${Math.floor(v.x / 0.01)},${Math.floor(v.y / 0.01)},${Math.floor(v.z / 0.01)}`;
      (G.get(k) || G.set(k, []).get(k)).push(i);
    }
    return { pos, nor, G };
  })();
  const HAIR_CLEAR = 0.0035;
  const clearScalp = (g) => {
    if (!scalp) return 0;
    const p = g.attributes.position, v = new THREE.Vector3(), d = new THREE.Vector3(); let moved = 0;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const X = Math.floor(v.x / 0.01), Y = Math.floor(v.y / 0.01), Z = Math.floor(v.z / 0.01);
      let best = -1, bd = 4e-4;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let c = -2; c <= 2; c++) {
        const L = scalp.G.get(`${X + a},${Y + b},${Z + c}`); if (!L) continue;
        for (const j of L) { const e = v.distanceToSquared(scalp.pos[j]); if (e < bd) { bd = e; best = j; } }
      }
      if (best < 0) continue;
      const n = scalp.nor[best], h = d.copy(v).sub(scalp.pos[best]).dot(n);
      if (h < HAIR_CLEAR) { v.addScaledVector(n, HAIR_CLEAR - h); p.setXYZ(i, v.x, v.y, v.z); moved++; }
    }
    return moved;
  };
  // the bob authored in Blender (blender/hair/build_bob.py, traced from the turnaround sheet around this head, in the
  // hair's bind space). It takes the skin weights of the nearest procedural hair vertices (4, inverse distance), so the
  // hair bones and their secondary motion drive it unchanged. The hairstyle editor still rebuilds the procedural bob.
  let bobSrc = null;
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('bob') === 'proc') console.log('bob: procedural (?bob=proc)');
  else try {
    const bg = await new GLTFLoader().setMeshoptDecoder(MOD).loadAsync(new URL('../assets/ar7_bob.glb', import.meta.url).href);
    bg.scene.traverse((o) => { if (o.isMesh && !bobSrc) bobSrc = o; });
  } catch (e) { console.warn('Blender bob not loaded', e); }
  const bobFromBlender = (proc) => {
    const g = bobSrc.geometry.clone(), p = g.attributes.position, q = proc.attributes.position;
    const si = proc.attributes.skinIndex, sw = proc.attributes.skinWeight, C = 0.012, G = new Map();
    for (let i = 0; i < q.count; i++) { const k = `${Math.floor(q.getX(i) / C)},${Math.floor(q.getY(i) / C)},${Math.floor(q.getZ(i) / C)}`; (G.get(k) || G.set(k, []).get(k)).push(i); }
    const SI = new Uint16Array(p.count * 4), SW = new Float32Array(p.count * 4); let far = 0;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), X = Math.floor(x / C), Y = Math.floor(y / C), Z = Math.floor(z / C);
      let best = []; for (let R = 1; R <= 4 && best.length < 4; R++) { best = [];
        for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) for (let c = -R; c <= R; c++) { const L = G.get(`${X + a},${Y + b},${Z + c}`); if (!L) continue;
          for (const j of L) { const d = (q.getX(j) - x) ** 2 + (q.getY(j) - y) ** 2 + (q.getZ(j) - z) ** 2; best.push([d, j]); } } }
      if (!best.length) { far++; SI[i * 4] = 0; SW[i * 4] = 1; continue; }
      best.sort((u, v) => u[0] - v[0]); const acc = new Map();
      for (const [d, j] of best.slice(0, 4)) { const w = 1 / (Math.sqrt(d) + 1e-4); for (let k = 0; k < 4; k++) { const wk = sw.getComponent(j, k) * w; if (wk > 0) { const b = si.getComponent(j, k); acc.set(b, (acc.get(b) || 0) + wk); } } }
      const top = [...acc].sort((u, v) => v[1] - u[1]).slice(0, 4), tot = top.reduce((s, e) => s + e[1], 0) || 1;
      top.forEach(([b, w], k) => { SI[i * 4 + k] = b; SW[i * 4 + k] = w / tot; });
    }
    // nearest-neighbour weights differ between neighbouring vertices where two hair bones meet (fringe / side): when the
    // bones sway the lock tears and shows a dark speck. Smooth the weights over the mesh's own edges (8 passes).
    { const idx = g.index.array, n = p.count, nb = Array.from({ length: n }, () => []);
      for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) { const a = idx[t + e], b = idx[t + (e + 1) % 3]; nb[a].push(b); nb[b].push(a); }
      let W = Array.from({ length: n }, (_, i) => { const m = new Map(); for (let k = 0; k < 4; k++) if (SW[i * 4 + k] > 0) m.set(SI[i * 4 + k], SW[i * 4 + k]); return m; });
      for (let it = 0; it < 8; it++) {
        W = W.map((m, i) => { const acc = new Map(m); const L = nb[i]; for (const j of L) for (const [b, w] of W[j]) acc.set(b, (acc.get(b) || 0) + w); const k = 1 + L.length; for (const [b, w] of acc) acc.set(b, w / k); return acc; });
      }
      for (let i = 0; i < n; i++) { const top = [...W[i]].sort((u, v) => v[1] - u[1]).slice(0, 4), tot = top.reduce((s, e) => s + e[1], 0) || 1;
        for (let k = 0; k < 4; k++) { SI[i * 4 + k] = top[k] ? top[k][0] : 0; SW[i * 4 + k] = top[k] ? top[k][1] / tot : 0; } } }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
    window.__bobSkin = { SI, SW };   // for blender/pack/bake_bob_weights.mjs
    console.log(`bob from Blender: ${p.count} verts, ${g.index.count / 3} tris, skin weights from the procedural hair (${far} without a neighbour)`);
    return g;
  };
  let useBlenderBob = !!bobSrc;
  // The bob's weights are computed once (above, from the procedural cards) and stored in ar7_bob.glb as JOINTS_0 /
  // WEIGHTS_0 with the signature of the hair skeleton they index (blender/pack/bake_bob_weights.mjs). Loading then
  // skips the cards and the nearest-vertex search (about 5 s). A changed hair skeleton, a re-exported bob without the
  // attributes, or the hairstyle editor (any later call) falls back to computing them.
  const hairSig = (() => { let h = 5381; const t = hbList.length + ':' + hbList.map((b) => b.name).join('|'); for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0; return 'h' + h.toString(16); })();
  window.__hairSig = hairSig;
  let hairCalls = 0;
  const makeHairGeo = () => {
  if (useBlenderBob && hairCalls++ === 0 && bobSrc.geometry.attributes.skinIndex && bobSrc.geometry.attributes.skinWeight && (bobSrc.userData || {}).ar7_skin_sig === hairSig) {
    const g = bobSrc.geometry.clone(); const sw = g.attributes.skinWeight;
    if (sw.normalized || !(sw.array instanceof Float32Array)) { const a = new Float32Array(sw.count * 4); for (let i = 0; i < sw.count; i++) for (let k = 0; k < 4; k++) a[i * 4 + k] = sw.getComponent(i, k); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(a, 4)); }
    console.log(`bob from Blender: ${g.attributes.position.count} verts, stored skin weights (${hairSig})`); return g;
  }
  const hair = buildHairCards();
  const hgeo = hair.toGeometry(new Proxy(hIndex, { get: (t, k) => (k in t ? t[k] : 0) }));
  hgeo.applyMatrix4(T);
  // turnaround sheet: the side curtains frame the cheeks closely and the ends tuck in toward the jaw
  {
    const p = hgeo.attributes.position, eyeY = map.LeftEye.userData.restWorldP.y, zc = map.LeftEye.userData.restWorldP.z - 0.03;
    const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const dy = eyeY - y;
      // slimmer bob: the crown stays on the skull, the volume from the temples down comes in toward the head
      { const k = 1 - HAIR_FIT.slim * sm(-0.06, 0.04, dy), cz = zc - 0.02; x *= k; if (z < cz) z = cz + (z - cz) * (1 - 0.6 * HAIR_FIT.slim * sm(-0.06, 0.04, dy)); p.setXYZ(i, x, y, z); }
      if (dy <= 0) continue;
      const front = sm(zc - 0.05, zc + 0.02, z);
      const fo = 1 - Math.max(0, HAIR_STYLE.flip);   // flicked-out ends are not tucked back in toward the jaw
      const f = 1 - HAIR_FIT.cheek * sm(0.0, 0.07, dy) * front * fo - HAIR_FIT.tuck * sm(0.06, 0.14, dy) * fo;
      p.setX(i, x * f);
      if (z < zc) p.setZ(i, zc + (z - zc) * (1 - HAIR_FIT.tuck * 0.8 * sm(0.06, 0.14, dy) * fo));
    }
  }
  const moved = clearScalp(hgeo);
  computeNormals(hgeo, true);
  hgeo.computeBoundingSphere();
  console.log(`hair cards: ${hgeo.attributes.position.count} verts, ${hgeo.index.count / 3} tris, ${moved} pushed off the scalp`);
  if (useBlenderBob) { const g = bobFromBlender(hgeo); hgeo.dispose(); return g; }
  return hgeo;
  };
  const hgeo = makeHairGeo();
  const hairMat = new THREE.MeshPhysicalMaterial({ name: 'Hair', vertexColors: true, roughness: 0.55, metalness: 0.0, sheen: 0.35, sheenColor: new THREE.Color(0xff3a48), sheenRoughness: 0.45, side: THREE.DoubleSide });
  // strand texture (u across a lock, v along it) and an anisotropic highlight stretched across the strands
  if (CARDS.strandTex) {
    hairMat.map = strandTexture();
    if (HAIR_SHADE.aniso) { hairMat.anisotropy = HAIR_SHADE.aniso; hairMat.anisotropyRotation = HAIR_SHADE.rot; }
  }
  // the fringe lies millimetres off the forehead: a depth bias keeps the CloneX brow lines from showing through it
  hairMat.polygonOffset = true; hairMat.polygonOffsetFactor = 0; hairMat.polygonOffsetUnits = -40;   // constant only: a slope term reorders the overlapping locks (speckles)
  // the Blender bob brings its own baked strand maps (albedo x vertex colour = gradient and AO, tangent normal map)
  const bobMaps = bobSrc && useBlenderBob ? { map: bobSrc.material.map, normalMap: bobSrc.material.normalMap, ns: bobSrc.material.normalScale.clone() } : null;
  if (bobMaps) { hairMat.map = bobMaps.map; hairMat.normalMap = bobMaps.normalMap; hairMat.normalScale.copy(bobMaps.ns); const X = bobSrc.material.userData || {};   // values authored on the Blender material (exported as extras)
    hairMat.sheen = X.ar7_sheen ?? 0.12; hairMat.roughness = X.ar7_roughness ?? 0.4; hairMat.sheenColor.set(0xff5a8a); hairMat.specularIntensity = X.ar7_specular ?? 1;
    if (X.ar7_anisotropy && !window.__noAniso) { hairMat.anisotropy = X.ar7_anisotropy; hairMat.anisotropyRotation = window.__anisoRot ?? X.ar7_anisotropy_rotation ?? 0; } }
  const hairMesh = new THREE.SkinnedMesh(hgeo, hairMat);
  // the Blender bob carries its own baked occlusion; the shadow map would print the head's shadow through the back of the
  // bob (its sheen keeps the far side lit), so it only receives shadows in the procedural fallback
  hairMesh.name = 'Hair'; hairMesh.frustumCulled = false; hairMesh.receiveShadow = !bobMaps;
  group.add(hairMesh);
  hairMesh.updateMatrixWorld(true);
  hairMesh.bind(new THREE.Skeleton(hbList), hairMesh.matrixWorld);
  meshes.Hair = hairMesh; materials.Hair = hairMat;
  tris += hgeo.index.count / 3;
  bones.push(...hbList);
  for (const b of hbList) map[b.userData.key] = b;

  // ---- shoes: the supplied RTFKT Nike Dunk, recoloured to the earlier sneakers (tools/dunk/bldunk.py), one per foot
  const shoes = [];
  try {
    const b = atob((await import('./dunkData.js')).default), u = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js'); await MeshoptDecoder.ready;   // stored meshopt-compressed (lossless)
    const dg = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(u.buffer, '');
    shoes.push(...fitShoes(dg.scene.children[0], map, group, materials));
  } catch (e) { console.warn('shoes not loaded', e); }
  // ---- clothes (box-modelled over the turnaround sheet in tools/clonex/blclothes.py, shipped in the GLB);
  // the T-shirt's print is a canvas the UI draws into (chosen image), it sits under the closed jacket
  // the jacket is the supplied MetaJacket (several materials -> a group of primitives in three.js)
  const mj = group.getObjectByName('MetaJacket') || meshes.Jacket;
  const garments = { jacket: mj, pants: meshes.Pants, tee: meshes.Tshirt, upperArms: meshes.UpperArms };
  if (garments.upperArms) garments.upperArms.visible = false;
  for (const g of [garments.pants, garments.tee]) if (g) { g.material.side = THREE.DoubleSide; g.material.roughness = 0.82; }
  // the pants' sheet texture with the sneakers painted out under the hems (tools/clonex/pants_hem.py): the GLB's copy
  // still has the sheet's shoes there, and the 3D hem reaches a little lower than the drawn one
  if (garments.pants && garments.pants.material.map) {
    const old = garments.pants.material.map;
    new THREE.TextureLoader().loadAsync(new URL('../assets/pants_tex.webp', import.meta.url).href).then((t) => {
      t.flipY = old.flipY; t.colorSpace = old.colorSpace; t.wrapS = old.wrapS; t.wrapT = old.wrapT; t.anisotropy = old.anisotropy; t.channel = old.channel;
      garments.pants.material.map = t; garments.pants.material.needsUpdate = true; old.dispose();
    }).catch((e) => console.warn('pants texture not loaded', e));
  }
  // the body is never edited: where it pokes through a garment in the rest pose (T-shirt shoulders), the garment is moved off it
  const body = group.getObjectByName('CloneX_Male_SuitGeo');
  if (body) {
    const teeSeams = garments.tee && seamCopies(garments.tee);
    if (garments.tee) console.log('tee clearance:', clearGarment(garments.tee, body, 0.009, 0.006, 1.27), 'verts moved');
    if (teeSeams) console.log('tee seams:', teeSeams.count, 'split vertices,', teeSeams.rejoin(), 'copies rejoined');
    if (garments.tee) console.log('tee neckline:', smoothNeckline(garments.tee), 'edge verts relaxed');
    // the drape (blender/tee/drape_tee.py: Blender cloth on the body, gravity, collar pinned) replaces the constant
    // clearance offset: its rest-pose positions are taken in through the skinning, as the clearance does
    // the pose the drape must be computed in is this one (load time), so it is kept for the dump (scratch teerest.js)
    if (garments.tee) { const grab = (m) => { const v = new THREE.Vector3(), p = m.geometry.attributes.position, a = new Float32Array(p.count * 3);
      m.updateMatrixWorld(true); if (m.skeleton) m.skeleton.update();
      for (let i = 0; i < p.count; i++) { m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld); a[i * 3] = v.x; a[i * 3 + 1] = v.y; a[i * 3 + 2] = v.z; } return a; };
      garments.tee.userData.loadWorld = grab(garments.tee); garments.tee.userData.loadIndex = Array.from(garments.tee.geometry.index.array); body.userData.loadWorld = grab(body); }
    if (garments.tee && !/nodrape/.test(location.search)) try {
      const r = await fetch('assets/tee_drape.json');
      if (r.ok) console.log('tee drape:', placeWorld(garments.tee, (await r.json()).pos), 'verts placed');
    } catch (e) { console.warn('tee drape not loaded', e); }
    if (garments.tee) console.log('tee uv:', JSON.stringify(teeUV(garments.tee, THREE)));
    if (garments.pants) console.log('pants clearance:', clearGarment(garments.pants, body, 0.006, 0.006), 'verts moved');
    if (garments.pants) console.log('pants crotch weights from the body:', crotchWeights(garments.pants, body), 'verts');
    if (shoes.length) {   // the hidden foot vertices are stored (assets/shoe_hide.json, written from window.__shoeHideIdx); computed if it does not match
      let st = null; try { const r = await fetch('assets/shoe_hide.json'); if (r.ok) st = await r.json(); } catch (e) { /* computed below */ }
      console.log('feet inside the shoes:', shoeHide(body, shoes, st), 'body vertices hidden while the shoes are on');
    }
  }
  if (garments.tee) {
    if (!garments.tee.userData.layout) teeUV(garments.tee, THREE);
    const Lo = garments.tee.userData.layout, c = document.createElement('canvas'); c.width = Lo.W; c.height = Lo.Hpx;
    const tt = new THREE.CanvasTexture(c); tt.colorSpace = THREE.SRGBColorSpace; tt.anisotropy = 8; tt.flipY = false;
    tt.wrapS = THREE.RepeatWrapping;   // the body's seam: faces across it run past u = 1
    garments.tee.material.map = tt; garments.tee.material.color.set(0xffffff); garments.tee.material.needsUpdate = true;
    // where the shirt folds over itself (shoulders with the arms raised) its inside showed as black slits: the
    // back faces were lit with the flipped normal, from inside. They now take the outer normal and a little shade,
    // so a fold reads as a crease of the same cloth
    { const m = garments.tee.material, pv = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => { if (pv) pv(sh, r);
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;'))
          .replace('#include <color_fragment>', '#include <color_fragment>\n\tif (!gl_FrontFacing) diffuseColor.rgb *= 0.82;'); };
      m.customProgramCacheKey = () => 'teeFold'; }
    garments.tee.userData.canvas = c;
    drawTee(garments.tee, {});
    garments.tee.visible = false;
  }
  // extras rebuilt from the blend's leftover data (tools/clonex/blextras.py): plate-carrier vest cut from its texture's
  // pattern pieces, the safety mask re-meshed from its orphan shape keys, a gold chain, and the supplied Shape Up hair
  const find = (re) => Object.values(meshes).find((o) => re.test(o.name));
  garments.vest = find(/^Vest/); garments.mask = find(/^SafetyMask/); garments.chain = find(/^GoldChain/); garments.shapeUp = find(/^M_BLU_Shape_Up/);
  for (const k of ['vest', 'mask', 'chain', 'shapeUp']) if (garments[k]) {
    garments[k].visible = false;
    for (const m of [].concat(garments[k].material)) m.side = THREE.DoubleSide;
  }
  if (garments.chain) for (const m of [].concat(garments.chain.material)) { m.metalness = 1; m.roughness = 0.3; m.envMapIntensity = 1.2; }
  if (mj) mj.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; for (const m of [].concat(o.material)) m.side = THREE.DoubleSide; } });
  // the jacket 8% smaller: every vertex moves toward the skeleton (its bones' segments, by skin weight) — girth and the
  // hood shrink, the sleeves still end at the wrists and the hem stays where it was; then nothing of the body may poke through
  if (mj && body) {
    const moved = shrinkGarment(mj, JACKET_SCALE);
    let c = 0; mj.traverse((o) => { if (o.isSkinnedMesh) c += clearGarment(o, body, 0.006, 0.004); });
    console.log(`jacket x${JACKET_SCALE}: ${moved} verts, body clearance ${c} verts moved`);
  }
  if (mj) { hoodClip(group, mj, meshes.Hair, map.Head); faceCut(group, mj, map); }
  // hairstyle editor: new parameters -> new bob and new hair bone positions. Call with every bone at rest.
  const rebuildHair = (style) => {
    setHairStyle(style);
    if (useBlenderBob) { useBlenderBob = false; hairMat.map = strandTexture(); hairMat.normalMap = null; hairMat.needsUpdate = true; }
    const ph2 = buildSkeleton(boneDefs(hairBoneDefs()));
    const byKey = {}; for (const b of ph2.bones) byKey[b.userData.key] = b;
    for (const b of hairBones) { const nb = byKey[b.userData.key]; if (nb) { b.position.copy(nb.position); b.quaternion.copy(nb.quaternion); } }
    group.updateMatrixWorld(true);
    for (const b of hairBones) setRest(b);
    const old = hairMesh.geometry; hairMesh.geometry = makeHairGeo(); old.dispose();
    hairMesh.skeleton.calculateInverses();
    if (mj) hoodAttr(hairMesh, map.Head);
    return hairMesh.geometry;
  };
  const rig = { group, bones, map, meshes, materials, tris: Math.round(tris), morphMeshes, exprW: {}, exprPresets: ARKIT, hipsUnit, clonex: true, shoes, garments, rebuildHair, hairStyle: HAIR_STYLE };
  console.log(`CloneX character loaded in ${(performance.now() - t0).toFixed(0)} ms, ${bones.length} bones, ${rig.tris} tris`);
  return rig;
}

// rest-pose world positions and normals of a skinned mesh (normals from the skinned triangles: the GLB meshes carry
// axis-swapping node transforms, so their stored normals cannot simply be rotated by matrixWorld)
export function worldPN(m) {
  m.skeleton && m.skeleton.update();
  const pa = m.geometry.attributes.position, n = pa.count, P = new Array(n), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) { m.getVertexPosition(i, v); P[i] = v.clone().applyMatrix4(m.matrixWorld); }
  const N = P.map(() => new THREE.Vector3()), ix = m.geometry.index ? m.geometry.index.array : [...Array(n).keys()];
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), f = new THREE.Vector3();
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t], b = ix[t + 1], c = ix[t + 2];
    f.crossVectors(e1.subVectors(P[b], P[a]), e2.subVectors(P[c], P[a]));
    N[a].add(f); N[b].add(f); N[c].add(f);
  }
  // weld: vertices at the same spot share one normal (UV seams)
  const key = new Map();
  for (let i = 0; i < n; i++) { const k = `${Math.round(P[i].x * 2e4)},${Math.round(P[i].y * 2e4)},${Math.round(P[i].z * 2e4)}`; const j = key.get(k); if (j === undefined) key.set(k, i); else N[j].add(N[i]); }
  for (let i = 0; i < n; i++) { const k = `${Math.round(P[i].x * 2e4)},${Math.round(P[i].y * 2e4)},${Math.round(P[i].z * 2e4)}`; N[i].copy(N[key.get(k)]).normalize(); }
  return { P, N };
}

// ---- feet in the shoes: the Dunk is rigid on the Foot bone while the body's foot (and toes) still deform inside it, so
// toes and heel poke through the upper and the sole. Body vertices inside a shoe in the rest pose (a ray from the vertex
// meets the shoe below and on all four sides; the collar is open on top) get shoeHide = 1; the viewer drops their
// triangles from the body's index while the shoes are worn (the mesh itself is untouched). The foot itself (vertices
// that follow the Foot bone and its toes, below 9 cm) goes too: the suit's sole sits a few mm under the Dunk's sole.
// Ankle vertices above the collar are kept.
export function shoeHide(body, shoes, stored = null) {
  const nb = body.geometry.attributes.position.count;
  if (stored && stored.nBody === nb && Array.isArray(stored.idx)) {
    const hide = new Float32Array(nb); for (const i of stored.idx) hide[i] = 1;
    body.geometry.setAttribute('shoeHide', new THREE.BufferAttribute(hide, 1)); return stored.idx.length + ' (stored)';
  }
  const { P } = worldPN(body);
  const meshes = [], sides = [];
  for (const s of shoes) { s.updateMatrixWorld(true); s.traverse((o) => { if (o.isMesh) { meshes.push(o); for (const m of [].concat(o.material)) { sides.push([m, m.side]); m.side = THREE.DoubleSide; } } }); }
  const rc = new THREE.Raycaster(); rc.far = 0.4;
  const dirs = [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0.7, 0, 0.7], [-0.7, 0, 0.7], [0.7, 0, -0.7], [-0.7, 0, -0.7]].map((d) => new THREE.Vector3(...d).normalize());
  const box = new THREE.Box3(); for (const m of meshes) box.expandByObject(m); box.expandByScalar(0.01);
  const hide = new Float32Array(P.length); let n = 0;
  // how much of each vertex follows the foot (Foot and everything under it: toes)
  const sk = body.geometry.attributes.skinIndex, sw = body.geometry.attributes.skinWeight, bl = body.skeleton.bones;
  const isFoot = bl.map((b) => { for (let o = b; o && o.isBone; o = o.parent) if (/(Left|Right)Foot$/.test(o.userData.key || '')) return true; return false; });
  const footW = (i) => { let w = 0; for (let k = 0; k < 4; k++) if (isFoot[sk.getComponent(i, k)]) w += sw.getComponent(i, k); return w; };
  for (let i = 0; i < P.length; i++) {
    if (!box.containsPoint(P[i])) continue;
    if (P[i].y < 0.09 && footW(i) > 0.5) { hide[i] = 1; n++; continue; }
    let hits = 0;
    for (const d of dirs) { rc.set(P[i], d); const h = rc.intersectObjects(meshes, false)[0]; if (h) hits++; }
    if (hits >= dirs.length - 1) { hide[i] = 1; n++; }
  }
  for (const [m, sd] of sides) m.side = sd;
  body.geometry.setAttribute('shoeHide', new THREE.BufferAttribute(hide, 1));
  window.__shoeHideIdx = { nBody: nb, idx: [...hide.keys()].filter((i) => hide[i]) };
  return n;
}

// ---- garment clearance: every garment vertex closer than D to the body surface (or inside it) is pushed out along the
// body normal, in the rest pose. The push is taken back through the vertex's own skinning (a numeric Jacobian), so
// the edited bind-pose position lands exactly where wanted. Neighbours are smoothed a little so no ridge forms.
export const JACKET_SCALE = 0.92;
// put a skinned mesh's vertices at given world positions in the current pose: each world move is taken back to the
// bind-space position through the vertex's own skinning (numeric Jacobian, two Newton steps)
export function placeWorld(o, P) {
  const pos = o.geometry.attributes.position, w = new THREE.Vector3(), q = new THREE.Vector3(), J = new THREE.Matrix3();
  o.updateMatrixWorld(true); o.skeleton.update(); let n = 0;
  for (let i = 0; i < pos.count && i * 3 + 2 < P.length; i++) {
    for (let it = 0; it < 2; it++) {
      o.getVertexPosition(i, w); w.applyMatrix4(o.matrixWorld);
      const dw = new THREE.Vector3(P[i * 3] - w.x, P[i * 3 + 1] - w.y, P[i * 3 + 2] - w.z);
      if (dw.lengthSq() < 1e-12) break;
      const lx = pos.getX(i), ly = pos.getY(i), lz = pos.getZ(i), cols = [];
      for (let a = 0; a < 3; a++) {
        const e = 0.01; pos.setXYZ(i, lx + (a === 0 ? e : 0), ly + (a === 1 ? e : 0), lz + (a === 2 ? e : 0));
        o.getVertexPosition(i, q); q.applyMatrix4(o.matrixWorld); cols.push(q.clone().sub(w).divideScalar(e));
      }
      J.set(cols[0].x, cols[1].x, cols[2].x, cols[0].y, cols[1].y, cols[2].y, cols[0].z, cols[1].z, cols[2].z).invert();
      const dl = dw.applyMatrix3(J); pos.setXYZ(i, lx + dl.x, ly + dl.y, lz + dl.z); if (it === 0) n++;
    }
  }
  pos.needsUpdate = true; o.geometry.computeVertexNormals(); o.geometry.computeBoundingSphere();
  return n;
}
// shrink a skinned garment toward its bones in the rest pose: each vertex toward the weighted nearest points on the
// segments of the bones that move it (bone -> its child bone; an end bone is a point), by factor k
export function shrinkGarment(root, k) {
  const V3 = THREE.Vector3, segs = new Map();
  const seg = (b) => {
    if (segs.has(b)) return segs.get(b);
    const a = b.getWorldPosition(new V3());
    const kids = b.children.filter((c) => c.isBone && !/Twist|Bend|Thumb|Index|Ring|Pinky|Pectoral|Eye|Jaw|Tongue|hair/i.test(c.name));
    let e = null; if (kids.length) { e = new V3(); for (const c of kids) e.add(c.getWorldPosition(new V3())); e.multiplyScalar(1 / kids.length); }
    const r = { a, e }; segs.set(b, r); return r;
  };
  const near = (r, w, out) => { if (!r.e) return out.copy(r.a); const d = r.e.clone().sub(r.a), t = Math.max(0, Math.min(1, w.clone().sub(r.a).dot(d) / d.lengthSq())); return out.copy(r.a).addScaledVector(d, t); };
  let n = 0;
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.skeleton.update();
    const pos = o.geometry.attributes.position, si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
    const J = new THREE.Matrix3();
    const w = new V3(), c = new V3(), q = new V3();
    for (let i = 0; i < pos.count; i++) {
      o.getVertexPosition(i, w); w.applyMatrix4(o.matrixWorld);
      c.set(0, 0, 0); let ws = 0;
      for (let j = 0; j < 4; j++) { const wt = sw.getComponent(i, j); if (wt <= 0) continue; near(seg(o.skeleton.bones[si.getComponent(i, j)]), w, q); c.addScaledVector(q, wt); ws += wt; }
      if (ws <= 0) continue;
      c.multiplyScalar(1 / ws);
      // world move -> local move: the skinned mapping's Jacobian, measured numerically (bind matrix and node scale
      // differ per mesh, so matrixWorld alone is not the mapping)
      const dw = c.sub(w).multiplyScalar(1 - k), lx = pos.getX(i), ly = pos.getY(i), lz = pos.getZ(i), cols = [];
      for (let a = 0; a < 3; a++) {
        const e = 0.01; pos.setXYZ(i, lx + (a === 0 ? e : 0), ly + (a === 1 ? e : 0), lz + (a === 2 ? e : 0));
        o.getVertexPosition(i, q); q.applyMatrix4(o.matrixWorld); cols.push(q.clone().sub(w).divideScalar(e));
      }
      J.set(cols[0].x, cols[1].x, cols[2].x, cols[0].y, cols[1].y, cols[2].y, cols[0].z, cols[1].z, cols[2].z).invert();
      const dl = dw.applyMatrix3(J);
      pos.setXYZ(i, lx + dl.x, ly + dl.y, lz + dl.z); n++;
    }
    pos.needsUpdate = true; o.geometry.computeBoundingSphere();
  });
  return n;
}

// The pants' crotch came with weights that follow the hips more than the body's skin there does (the skin follows the
// thigh bend bones), so with a thigh raised high (fallReach, crawlKneel) the crotch skin came through the cloth.
// Standard garment practice: the cloth takes the skin weights of the body under it. Done here for the crotch only
// (within 14 cm of the crotch point, full within 8 cm), as an average of the 6 nearest body vertices; the body is
// untouched and so is the rest pose (weights do not move vertices there)
export function crotchWeights(g, body, inflate = 0) {
  const V3 = THREE.Vector3; body.skeleton.update(); g.skeleton.update();
  const bone = (sk, re) => sk.bones.find((b) => re.test(b.name));
  const lT = bone(body.skeleton, /^lThighBend$/) || bone(body.skeleton, /^lThigh/), rT = bone(body.skeleton, /^rThighBend$/) || bone(body.skeleton, /^rThigh/);
  if (!lT || !rT) return 0;
  const c = lT.getWorldPosition(new V3()).add(rT.getWorldPosition(new V3())).multiplyScalar(0.5);
  const bp = body.geometry.attributes.position, bSI = body.geometry.attributes.skinIndex, bSW = body.geometry.attributes.skinWeight;
  // the crotch point: lowest body vertex near the centre line between the hip joints
  const BP = [], v = new V3(); let low = null;
  for (let i = 0; i < bp.count; i++) { body.getVertexPosition(i, v); v.applyMatrix4(body.matrixWorld); BP.push(v.clone());
    if (Math.abs(v.x - c.x) < 0.012 && v.y < c.y && v.y > c.y - 0.2 && Math.abs(v.z - c.z) < 0.08 && (!low || v.y < low.y)) low = v.clone(); }
  if (!low) return 0;
  const near = []; for (let i = 0; i < BP.length; i++) if (BP[i].distanceTo(low) < 0.2) near.push(i);
  const name2g = new Map(g.skeleton.bones.map((b, i) => [b.name, i]));
  const gp = g.geometry.attributes.position, gN = g.geometry.attributes.normal, gSI = g.geometry.attributes.skinIndex, gSW = g.geometry.attributes.skinWeight; let n = 0;
  for (let i = 0; i < gp.count; i++) {
    g.getVertexPosition(i, v); v.applyMatrix4(g.matrixWorld); const dc = v.distanceTo(low); if (dc > 0.14) continue;
    const f = 1 - Math.min(1, Math.max(0, (dc - 0.08) / 0.06));
    const best = near.map((j) => [BP[j].distanceToSquared(v), j]).sort((a, b) => a[0] - b[0]).slice(0, 6);
    const W = new Map();
    for (let k = 0; k < 4; k++) { const w = gSW.getComponent(i, k); if (w > 0) W.set(gSI.getComponent(i, k), (W.get(gSI.getComponent(i, k)) || 0) + w * (1 - f)); }
    for (const [, j] of best) for (let k = 0; k < 4; k++) { const w = bSW.getComponent(j, k); if (w <= 0) continue; const gi = name2g.get(body.skeleton.bones[bSI.getComponent(j, k)].name); if (gi == null) continue; W.set(gi, (W.get(gi) || 0) + w * f / best.length); }
    const top = [...W.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((s2, e) => s2 + e[1], 0) || 1;
    for (let k = 0; k < 4; k++) { gSI.setComponent(i, k, top[k] ? top[k][0] : 0); gSW.setComponent(i, k, top[k] ? top[k][1] / sum : 0); }
    // a little ease at the crotch (the skin bulges over the hip crease with a thigh raised high): out along the normal
    if (inflate > 0 && gN) { const k = inflate * f; gp.setXYZ(i, gp.getX(i) + gN.getX(i) * k, gp.getY(i) + gN.getY(i) * k, gp.getZ(i) + gN.getZ(i) * k); }
    n++;
  }
  if (inflate > 0) { gp.needsUpdate = true; g.geometry.computeBoundingSphere(); }
  gSI.needsUpdate = gSW.needsUpdate = true; return n;
}

export function clearGarment(g, body, D = 0.008, minPush = 0.006, smoothAbove = null) {
  const V3 = THREE.Vector3;
  const nk = (x, y, z) => ((x + 1024) * 2048 + (y + 1024)) * 2048 + (z + 1024);   // numeric grid key (string keys cost seconds on a phone)
  body.skeleton.update(); g.skeleton.update();
  const { P, N } = worldPN(body), G = new Map(), cell = 0.02;
  for (let i = 0; i < P.length; i++) {
    const v = P[i];
    const k = nk(Math.floor(v.x / cell), Math.floor(v.y / cell), Math.floor(v.z / cell)); (G.get(k) || G.set(k, []).get(k)).push(i);
  }
  const gp = g.geometry.attributes.position, n = gp.count, push = new Float32Array(n * 3), w = new V3(), d = new V3();
  let moved = 0;
  for (let i = 0; i < n; i++) {
    g.getVertexPosition(i, w); w.applyMatrix4(g.matrixWorld);
    const X = Math.floor(w.x / cell), Y = Math.floor(w.y / cell), Z = Math.floor(w.z / cell);
    let h = Infinity, best = -1;
    // nearest few body vertices: the signed height over the closest one decides
    let bd = Infinity;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const L = G.get(nk(X + a, Y + b, Z + c)); if (!L) continue;
      for (const j of L) { const e = w.distanceToSquared(P[j]); if (e < bd) { bd = e; best = j; } }
    }
    if (best < 0) continue;
    h = d.copy(w).sub(P[best]).dot(N[best]);
    if (h < D) { const m = Math.max(D - h, 0); push[i * 3] = N[best].x * m; push[i * 3 + 1] = N[best].y * m; push[i * 3 + 2] = N[best].z * m; moved++; }
  }
  // body vertices poking out between the (coarser) garment vertices: each lifts the garment vertices around it
  {
    const gpn = worldPN(g), GW = [], GN = [], GG = new Map(), R = 0.06;
    for (let i = 0; i < n; i++) {
      w.copy(gpn.P[i]);
      w.x += push[i * 3]; w.y += push[i * 3 + 1]; w.z += push[i * 3 + 2];
      GW.push(w.clone()); GN.push(gpn.N[i].clone());
      const k = nk(Math.floor(w.x / cell), Math.floor(w.y / cell), Math.floor(w.z / cell)); (GG.get(k) || GG.set(k, []).get(k)).push(i);
    }
    // optional: relax the garment's own folds in a band (T-shirt yoke) before the clearance, seams kept together
    if (smoothAbove != null) {
      const ixs = g.geometry.index.array, key = new Map(), rep = new Int32Array(n);
      for (let i = 0; i < n; i++) { const P0 = gpn.P[i], k = `${Math.round(P0.x * 2e4)},${Math.round(P0.y * 2e4)},${Math.round(P0.z * 2e4)}`; if (!key.has(k)) key.set(k, i); rep[i] = key.get(k); }
      const nbr = new Map(), ecount = new Map();
      for (let t = 0; t < ixs.length; t += 3) for (let a2 = 0; a2 < 3; a2++) {
        const u = rep[ixs[t + a2]], v2 = rep[ixs[t + (a2 + 1) % 3]];
        (nbr.get(u) || nbr.set(u, new Set()).get(u)).add(v2); (nbr.get(v2) || nbr.set(v2, new Set()).get(v2)).add(u);
        const ek = u < v2 ? u + '_' + v2 : v2 + '_' + u; ecount.set(ek, (ecount.get(ek) || 0) + 1);
      }
      const border = new Set(); for (const [ek, c] of ecount) if (c === 1) for (const x of ek.split('_')) border.add(+x);
      for (let it = 0; it < 8; it++) {
        const nw = new Map();
        for (const [u, S] of nbr) {
          if (border.has(u) || GW[u].y < smoothAbove) continue;
          const m = new V3(); for (const q of S) m.add(GW[q]); m.divideScalar(S.size);
          const f = 0.5 * THREE.MathUtils.smoothstep(GW[u].y, smoothAbove, smoothAbove + 0.04);
          nw.set(u, GW[u].clone().lerp(m, f));
        }
        for (const [u, v2] of nw) GW[u].copy(v2);
      }
      for (let i = 0; i < n; i++) {
        if (rep[i] !== i) GW[i].copy(GW[rep[i]]);
        const dx = GW[i].x - gpn.P[i].x, dy = GW[i].y - gpn.P[i].y, dz = GW[i].z - gpn.P[i].z;
        if (dx || dy || dz) { if (!(push[i * 3] || push[i * 3 + 1] || push[i * 3 + 2])) moved++; push[i * 3] = dx; push[i * 3 + 1] = dy; push[i * 3 + 2] = dz; }
      }
    }
    // body vertices against the garment's triangles: a ray along the body normal finds the garment surface over
    // each body vertex; where it is lower than D above the body, the three corners of that triangle are lifted
    const ix2 = g.geometry.index.array, TC = new Map(), tc = 0.03;
    for (let t = 0; t < ix2.length; t += 3) {
      const A = GW[ix2[t]], B2 = GW[ix2[t + 1]], C = GW[ix2[t + 2]];
      const k = nk(Math.floor((A.x + B2.x + C.x) / 3 / tc), Math.floor((A.y + B2.y + C.y) / 3 / tc), Math.floor((A.z + B2.z + C.z) / 3 / tc));
      (TC.get(k) || TC.set(k, []).get(k)).push(t);
    }
    const e1 = new V3(), e2 = new V3(), pv = new V3(), tv = new V3(), qv = new V3();
    for (let pass = 0; pass < 3; pass++) {
      const need = new Float32Array(n), dir = new Float32Array(n * 3);
      for (let j = 0; j < P.length; j++) {
        const o = P[j], nb = N[j], X = Math.floor(o.x / tc), Y = Math.floor(o.y / tc), Z = Math.floor(o.z / tc);
        let bestS = Infinity, bestT = -1, bu = 0, bv = 0;
        for (let a2 = -1; a2 <= 1; a2++) for (let b3 = -1; b3 <= 1; b3++) for (let c3 = -1; c3 <= 1; c3++) {
          const L = TC.get(nk(X + a2, Y + b3, Z + c3)); if (!L) continue;
          for (const t of L) {
            const A = GW[ix2[t]];
            e1.subVectors(GW[ix2[t + 1]], A); e2.subVectors(GW[ix2[t + 2]], A);
            pv.crossVectors(nb, e2); const det = e1.dot(pv); if (Math.abs(det) < 1e-12) continue;
            tv.subVectors(o, A); const u = tv.dot(pv) / det; if (u < -0.02 || u > 1.02) continue;
            qv.crossVectors(tv, e1); const v2 = nb.dot(qv) / det; if (v2 < -0.02 || u + v2 > 1.04) continue;
            const sd = e2.dot(qv) / det;                      // garment height above the body vertex along its normal
            if (sd < -0.03 || sd > 0.04) continue;
            if (Math.abs(sd) < Math.abs(bestS)) { bestS = sd; bestT = t; bu = u; bv = v2; }
          }
        }
        if (bestT < 0 || bestS >= D) continue;
        const req = D - bestS, wts = [1 - bu - bv, bu, bv];
        const wmax = Math.max(...wts.map((x) => Math.max(0, x)), 1e-3);
        for (let k = 0; k < 3; k++) {
          const i = ix2[bestT + k], f = Math.min(1, Math.max(0, wts[k]) / wmax * 0.6 + 0.4);
          if (req * f > need[i]) { need[i] = req * f; dir[i * 3] = nb.x; dir[i * 3 + 1] = nb.y; dir[i * 3 + 2] = nb.z; }
        }
      }
      let cnt = 0;
      for (let i = 0; i < n; i++) if (need[i] > 0) {
        if (!(push[i * 3] || push[i * 3 + 1] || push[i * 3 + 2])) moved++;
        push[i * 3] += dir[i * 3] * need[i]; push[i * 3 + 1] += dir[i * 3 + 1] * need[i]; push[i * 3 + 2] += dir[i * 3 + 2] * need[i];
        GW[i].set(gpn.P[i].x + push[i * 3], gpn.P[i].y + push[i * 3 + 1], gpn.P[i].z + push[i * 3 + 2]); cnt++;
      }
      if (!cnt) break;
    }
  }
  // smooth the push over the welded neighbourhood (2 passes) so the edit has no edge
  const ix = g.geometry.index ? g.geometry.index.array : null;
  if (ix) for (let pass = 0; pass < 2; pass++) {
    const acc = new Float32Array(n * 3), cnt = new Float32Array(n);
    for (let t = 0; t < ix.length; t += 3) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
      const p = ix[t + a], q = ix[t + b];
      acc[p * 3] += push[q * 3]; acc[p * 3 + 1] += push[q * 3 + 1]; acc[p * 3 + 2] += push[q * 3 + 2]; cnt[p]++;
    }
    for (let i = 0; i < n; i++) if (cnt[i]) for (let k = 0; k < 3; k++) {
      const s = acc[i * 3 + k] / cnt[i], o = push[i * 3 + k];
      push[i * 3 + k] = Math.abs(o) > Math.abs(s) ? o : s;   // never weaken a needed push, only spread it
    }
  }
  // world delta -> bind-pose delta through each vertex's skinning (numeric Jacobian, 3 probes)
  const base = new V3(), probe = new V3(), J = new THREE.Matrix3(), loc = new V3();
  for (let i = 0; i < n; i++) {
    const px = push[i * 3], py = push[i * 3 + 1], pz = push[i * 3 + 2];
    if (px * px + py * py + pz * pz < 1e-10) continue;
    g.getVertexPosition(i, base); base.applyMatrix4(g.matrixWorld);
    loc.fromBufferAttribute(gp, i);
    const cols = [];
    for (let k = 0; k < 3; k++) {
      const e = 0.01; gp.setXYZ(i, loc.x + (k === 0 ? e : 0), loc.y + (k === 1 ? e : 0), loc.z + (k === 2 ? e : 0));
      g.getVertexPosition(i, probe); probe.applyMatrix4(g.matrixWorld);
      cols.push(probe.clone().sub(base).divideScalar(e));
    }
    J.set(cols[0].x, cols[1].x, cols[2].x, cols[0].y, cols[1].y, cols[2].y, cols[0].z, cols[1].z, cols[2].z).invert();
    const dl = new V3(px, py, pz).applyMatrix3(J);
    gp.setXYZ(i, loc.x + dl.x, loc.y + dl.y, loc.z + dl.z);
  }
  gp.needsUpdate = true;
  if (moved) computeNormals(g.geometry, true);
  g.geometry.computeBoundingSphere();
  return moved;
}

// ---- hair under the MetaJacket's hood: only the fringe shows. While the jacket is worn every hair vertex outside
// the fringe (in front of the forehead, inside the hood's face opening) is flagged and discarded in the fragment
// shader (uniform uHood); taking the jacket off shows the whole bob again.
export const HOOD_UNIFORM = { value: 1 };
export const FRINGE_BOX = { front: 0.035, top: 0.075, halfW: 0.095 };
const HAIRLINE = 0.03;   // forehead hairline height above the head point C (m)   // relative to the head point C
// which hair vertices the hood hides (all but the fringe); recomputed when the hairstyle is rebuilt
function hoodAttr(hair, head) {
  const C = head.userData.restWorldP.clone().add(new THREE.Vector3(0, 0.1, -0.01));
  hair.skeleton.update();
  const v = new THREE.Vector3(), hp = hair.geometry.attributes.position, hide = new Float32Array(hp.count);
  let n = 0;
  for (let i = 0; i < hp.count; i++) {
    hair.getVertexPosition(i, v); v.applyMatrix4(hair.matrixWorld);
    const fringe = v.z - C.z > FRINGE_BOX.front && v.y - C.y < FRINGE_BOX.top && Math.abs(v.x - C.x) < FRINGE_BOX.halfW;
    if (!fringe) { hide[i] = 1; n++; }
  }
  hair.geometry.setAttribute('hoodHide', new THREE.BufferAttribute(hide, 1));
  return { n, C, v, hp };
}
function hoodClip(group, jacket, hair, head) {
  if (!hair) return;
  group.updateMatrixWorld(true);
  const { n, C, v, hp } = hoodAttr(hair, head);
  const mat = hair.material, prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uHood = HOOD_UNIFORM;
    sh.vertexShader = 'attribute float hoodHide;\nvarying float vHoodHide;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvHoodHide = hoodHide;');
    sh.fragmentShader = 'uniform float uHood;\nvarying float vHoodHide;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\nif (uHood > 0.5 && vHoodHide > 0.5) discard;');
  };
  mat.needsUpdate = true;
  // the hood is open at the back: with the bob hidden the scalp would show bare, so while the jacket is worn the
  // head's scalp (above the ears, outside the face) takes the hair's root colour, like hair cut close under the hood
  const heads = []; group.traverse((o) => { if (o.isSkinnedMesh && /^CloneX_HeadGeo/.test(o.name)) heads.push(o); });
  for (const hm of heads) {
    hm.skeleton.update();
    const p = hm.geometry.attributes.position, sc = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      hm.getVertexPosition(i, v); v.applyMatrix4(hm.matrixWorld);
      // the face (forehead and below) keeps its skin; everything above the hairline and the back of the head take the
      // hair's root colour. (The front-top was left bare before: the smoothstep there had its edges reversed.)
      const dy = v.y - C.y, dz = v.z - C.z;
      const face = dz > 0.02 && dy < HAIRLINE;
      const up = THREE.MathUtils.smoothstep(dy, -0.075, -0.045);
      const top = THREE.MathUtils.smoothstep(dy, HAIRLINE - 0.012, HAIRLINE + 0.006);           // crown, front included
      const back = THREE.MathUtils.smoothstep(-dz, -0.05, -0.01);                               // sides and back
      sc[i] = face ? 0 : up * Math.max(back, top);
    }
    hm.geometry.setAttribute('scalp', new THREE.BufferAttribute(sc, 1));
    for (const m of [].concat(hm.material)) {
      const pv = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => {
        if (pv) pv(sh, r);
        sh.uniforms.uHood = HOOD_UNIFORM;
        sh.vertexShader = 'attribute float scalp;\nvarying float vScalp;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvScalp = scalp;');
        sh.fragmentShader = 'uniform float uHood;\nvarying float vScalp;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.012, 0.09), uHood * clamp(vScalp, 0.0, 1.0));');
      };
      m.needsUpdate = true;
    }
  }
  console.log(`hood: fringe only, ${n} of ${hp.count} hair vertices hidden while the jacket is on`);
}

// ---- keep the face visible: the MetaJacket's high collar / zip flap rises in front of the mouth and nose. Jacket
// vertices in front of the face (between the eyes' height and the chin, inside the face's width) are flagged in the
// rest pose and discarded in the fragment shader, which opens the collar in front of the face.
export const FACE_BOX = { halfW: 0.1, above: 0.03, below: 0.17, behind: 0.05 };
function faceCut(group, jacket, map) {
  const eL = map.LeftEye && map.LeftEye.userData.restWorldP, eR = map.RightEye && map.RightEye.userData.restWorldP;
  if (!eL || !eR) return;
  const E = eL.clone().add(eR).multiplyScalar(0.5);
  const v = new THREE.Vector3(); let n = 0;
  group.updateMatrixWorld(true);
  jacket.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.skeleton.update();
    const p = o.geometry.attributes.position, cut = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld);
      // an oval opening around the face (eyes to chin): a continuous value, > 0 inside, so the cut edge runs
      // smoothly through the triangles instead of following them
      const cy = E.y + (FACE_BOX.above - FACE_BOX.below) / 2, ry = (FACE_BOX.above + FACE_BOX.below) / 2;
      const dy = v.y - cy, w = FACE_BOX.halfW * (1 - 0.3 * THREE.MathUtils.clamp(-dy / ry, 0, 1));
      const val = 1 - Math.hypot((v.x - E.x) / w, dy / ry);
      cut[i] = v.z > E.z - FACE_BOX.behind ? val : -1;
      if (cut[i] > 0) n++;
    }
    o.geometry.setAttribute('faceCut', new THREE.BufferAttribute(cut, 1));
    for (const m of [].concat(o.material)) {
      if (m.userData.faceCut) continue; m.userData.faceCut = true;
      const pv = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => {
        if (pv) pv(sh, r);
        sh.vertexShader = 'attribute float faceCut;\nvarying float vFaceCut;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFaceCut = faceCut;');
        sh.fragmentShader = 'varying float vFaceCut;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\nif (vFaceCut > 0.0) discard;');
      };
      m.customProgramCacheKey = () => 'faceCut';
      m.needsUpdate = true;
    }
  });
  console.log(`face: ${n} jacket vertices in front of the face hidden`);
}

// one shoe model (left, length along +X, toe at +X, Z up in Blender) -> a fitted pair on the CloneX feet. Shared by the
// Dunk and the alternative CryptoKicks (blender/shoes/build_kicks.py), so both sit on the foot the same way.
export function fitShoes(proto, map, group, materials, fit = SHOE_FIT, tag = '') {
  const shoes = [];
  proto.updateMatrixWorld(true);
  const sb = new THREE.Box3().setFromObject(proto), ss = sb.getSize(new THREE.Vector3());
  for (const side of [1, -1]) {
    const fs = new THREE.Vector3(0.1164, 0.0999, 0.2618), fc = new THREE.Vector3(side * 0.2159, 0.05, 0.0406);
    const shoe = proto.clone(true); shoe.name = (side > 0 ? 'ShoeLeft' : 'ShoeRight') + tag;
    const k = (fs.z * fit.len) / ss.x;
    const root = new THREE.Group(); root.name = shoe.name;
    shoe.position.copy(sb.getCenter(new THREE.Vector3())).negate();
    root.add(shoe);
    root.rotation.y = fit.yaw;
    root.scale.set(k, k, k * fit.wide * (side > 0 ? 1 : -1) * fit.mirror);
    root.position.set(fc.x + side * fit.dx, ss.y * k / 2 + fit.dy, fc.z + fit.dz);
    root.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; for (const m of [].concat(o.material)) { if (m.emissiveMap) m.emissiveIntensity = 1.1;
      if ('roughness' in m && !fit.keepMaterials) { m.roughness = Math.max(m.roughness, 0.85); m.metalness = 0; if (m.roughnessMap) m.roughnessMap = null; m.envMapIntensity = 0.35; m.needsUpdate = true; }
      materials['Shoe' + tag + '_' + m.name] = m; } } });
    group.add(root); group.updateMatrixWorld(true);
    map[(side > 0 ? 'Left' : 'Right') + 'Foot'].attach(root);
    shoes.push(root);
  }
  return shoes;
}
