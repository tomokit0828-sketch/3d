// Facial blendshapes (morph targets), VRM preset names: blinks, the five vowels, emotions.
// Each shape is posed with the Genesis face rig (face bones + lowerJaw) and baked as relative morph deltas, so the
// exported GLB carries both: bones for animation tools, blendshapes for VRM / Unity / lip sync.
import * as THREE from 'three';
import { setBodyRotation, eulerToQ, GLOBAL_SCALE } from './rig.js';
import { HS } from './headDims.js';

// offsets in metres (before GLOBAL_SCALE, face sized by HS), character's left = +x; Left* keys are mirrored to Right*
const SHAPES = {
  Blink_L: { b: { LeftEyelidUpper: [0, -0.021, 0.002], LeftEyelidLower: [0, 0.004, 0], LeftBrowMid: [0, -0.002, 0] } },
  Blink_R: { mirrorOf: 'Blink_L' },
  Blink: { both: 'Blink_L' },
  A: { jaw: 14, b: { LeftLipCorner: [-0.002, -0.001, 0] } },
  I: { jaw: 4, b: { LeftLipCorner: [0.006, 0.001, -0.001] } },
  U: { jaw: 5, b: { LeftLipCorner: [-0.007, 0, 0.002], LipUpperMiddle: [0, 0, 0.004], LipLowerMiddle: [0, 0, 0.004] } },
  E: { jaw: 8, b: { LeftLipCorner: [0.004, 0, 0] } },
  O: { jaw: 11, b: { LeftLipCorner: [-0.005, -0.001, 0.001], LipUpperMiddle: [0, 0.001, 0.002], LipLowerMiddle: [0, 0, 0.002] } },
  Joy: { b: { LeftLipCorner: [0.003, 0.006, 0], LeftCheekUpper: [0, 0.004, 0.001], LeftEyelidLower: [0, 0.006, 0], LeftBrowMid: [0, 0.003, 0], LeftBrowInner: [0, 0.003, 0] } },
  Angry: { b: { LeftBrowInner: [-0.003, -0.006, 0.001], LeftBrowMid: [0, -0.003, 0], LeftBrowOuter: [0, 0.002, 0], LeftLipCorner: [0, -0.003, 0], LeftEyelidUpper: [0, -0.004, 0] } },
  Sorrow: { b: { LeftBrowInner: [0, 0.006, 0], LeftBrowOuter: [0, -0.003, 0], LeftLipCorner: [0, -0.004, 0], LeftEyelidUpper: [0, -0.006, 0] } },
  Fun: { b: { LeftLipCorner: [0.002, 0.005, 0], LeftCheekUpper: [0, 0.003, 0] } },
  Surprised: { jaw: 10, b: { LeftBrowInner: [0, 0.007, 0], LeftBrowMid: [0, 0.008, 0], LeftBrowOuter: [0, 0.006, 0], LeftEyelidUpper: [0, 0.003, 0], LeftLipCorner: [-0.003, 0, 0] } },
};
export const EXPRESSIONS = Object.keys(SHAPES);

function resolve(name) {
  const s = SHAPES[name], out = {};
  const mir = (b) => { for (const [k, d] of Object.entries(b)) if (k.startsWith('Left')) out[k.replace('Left', 'Right')] = [-d[0], d[1], d[2]]; };
  if (s.mirrorOf) { mir(SHAPES[s.mirrorOf].b); for (const k of Object.keys(out)) if (k.startsWith('Left')) delete out[k]; return { jaw: SHAPES[s.mirrorOf].jaw || 0, b: out }; }
  if (s.both) { Object.assign(out, SHAPES[s.both].b); mir(SHAPES[s.both].b); return { jaw: SHAPES[s.both].jaw || 0, b: out }; }
  Object.assign(out, s.b); mir(s.b);
  for (const [k, d] of Object.entries(s.b)) if (!k.startsWith('Left') && !k.startsWith('Right')) out[k] = d;
  return { jaw: s.jaw || 0, b: out };
}

export function buildExpressions(rig, names = ['Body', 'Face', 'FaceLines', 'EyeLashes']) {
  const { map } = rig;
  const meshes = names.map((n) => rig.meshes[n]).filter(Boolean);
  const G = GLOBAL_SCALE * HS;
  const saved = new Map();
  for (const b of rig.bones) saved.set(b, [b.position.clone(), b.quaternion.clone()]);
  const reset = () => { for (const [b, [p, q]] of saved) { b.position.copy(p); b.quaternion.copy(q); } rig.group.updateMatrixWorld(true); };
  // only vertices that follow the head / jaw / face bones can move
  const faceIdx = new Set();
  rig.bones.forEach((b, i) => { const k = b.userData.key; if (k === 'Head' || k === 'Jaw' || /Brow|Eyelid|Cheek|Lip|Nose|FaceRig/.test(k)) faceIdx.add(i); });
  const data = meshes.map((m) => {
    const g = m.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, idx = [];
    for (let i = 0; i < g.attributes.position.count; i++) {
      let w = 0;
      for (let c = 0; c < 4; c++) if (faceIdx.has(si.getComponent(i, c))) w += sw.getComponent(i, c);
      if (w > 0.01) idx.push(i);
    }
    return { m, idx, targets: [] };
  });
  const v = new THREE.Vector3(), r = new THREE.Vector3();
  reset();
  const rest = data.map(({ m, idx }) => idx.map((i) => { m.getVertexPosition(i, r); return r.clone(); }));
  for (const name of EXPRESSIONS) {
    const s = resolve(name);
    for (const [k, d] of Object.entries(s.b)) if (map[k]) map[k].position.add(new THREE.Vector3(d[0], d[1], d[2]).multiplyScalar(G));
    if (s.jaw) setBodyRotation(map.Jaw, eulerToQ([s.jaw, 0, 0]));
    rig.group.updateMatrixWorld(true);
    data.forEach(({ m, idx, targets }, j) => {
      const arr = new Float32Array(m.geometry.attributes.position.count * 3);
      idx.forEach((i, q) => { m.getVertexPosition(i, v); v.sub(rest[j][q]); arr[i * 3] = v.x; arr[i * 3 + 1] = v.y; arr[i * 3 + 2] = v.z; });
      targets.push(new THREE.Float32BufferAttribute(arr, 3));
    });
    reset();
  }
  for (const { m, targets } of data) {
    m.geometry.morphAttributes.position = targets;
    m.geometry.morphTargetsRelative = true;
    m.updateMorphTargets();
    m.morphTargetDictionary = Object.fromEntries(EXPRESSIONS.map((n, i) => [n, i]));
    m.morphTargetInfluences = EXPRESSIONS.map(() => 0);
  }
}

/** Set one expression weight (0..1) on every mesh that has the blendshapes. */
export function setExpression(rig, name, w) {
  for (const m of Object.values(rig.meshes)) {
    const d = m.morphTargetDictionary;
    if (d && d[name] !== undefined) m.morphTargetInfluences[d[name]] = w;
  }
}
