// Humanoid skeleton + pose helpers. Exported bone names and hierarchy follow the Genesis 8 / CloneX avatar rig
// (hip, pelvis, abdomenLower ... lShldrBend, lShldrTwist ...), rest pose = T-pose; code uses short internal keys.
// Units: metres, +Y up, character faces +Z, character's left = +X.
import * as THREE from 'three';
import { HC, HS, CHIN_Y, HAIR_TOP_L } from './headDims.js';
import { V, DEG, mirrorName } from './util.js';

export const PREFIX = 'mixamorig:';
// uniform scale so the top of the hair lands at exactly 1.70 m
export const GLOBAL_SCALE = 1.70 / (CHIN_Y + HAIR_TOP_L * HS);
export const P = (n) => PREFIX + n;

// Rest (bind) pose = T-pose, as the reference avatar rig. Pose presets are still written for the A-pose
// (arms 45 deg down): userData.O on the arm chains maps that template to the T bind frame (see setBodyRotation).
const A = 0;
export const A_TEMPLATE = 45 * DEG;
export const ARM_DIR = V(Math.cos(A), -Math.sin(A), 0);     // left arm direction
// arm proportions taken from the supplied full-body model (used as the proportion guide): upper arm, forearm, hand scale
// (lengthened to fill the supplied jacket's sleeves: shoulders wider, arms longer)
// arm proportions measured on the supplied robot humanoid body (robot_humanoid_3d_model.glb, T-pose; cross-sections:
// shoulder joint x 0.105, elbow x 0.21, wrist x 0.335 at height 1, scaled so its chin meets the character's chin)
export const UA = 0.180, FA = 0.214, HK = 1.0;
// template sleeve/arm coordinate (elbow 0.27, wrist 0.515) -> actual distance along the arm
export const armA = (a) => (a <= 0.27 ? a * UA / 0.27 : UA + (a - 0.27) * FA / 0.245);
export const PALM_N = V(-Math.sin(A), -Math.cos(A), 0);     // left palm normal (palm side)
export const THUMB_T = V(0, 0, 1);                           // thumb side

export const J = {}; // joint world positions (left side + centre), filled below

function defineJoints() {
  J.Hips = V(0, 0.935, 0);
  J.Spine = V(0, 1.02, 0);
  J.Spine1 = V(0, 1.13, 0);
  J.Spine2 = V(0, 1.25, 0);
  J.Neck = V(0, 1.415, -0.012);
  J.Head = V(0, 1.50, -0.005);
  J.ChestUpper = V(0, 1.335, -0.008);
  J.NeckUpper = V(0, 1.458, -0.009);
  J.Pelvis = V(0, 0.905, 0);
  J.HeadTop_End = V(0, HC.y + 0.102 * HS, -0.005);
  J.Jaw = V(0, HC.y - 0.035 * HS, -0.002);
  J.JawEnd = V(0, HC.y - 0.114 * HS, HC.z + 0.05 * HS);
  J.LeftShoulder = V(0.034, 1.368, -0.025);
  J.LeftArm = V(0.172, 1.338, -0.035);
  J.LeftForeArm = J.LeftArm.clone().addScaledVector(ARM_DIR, UA);
  J.LeftHand = J.LeftForeArm.clone().addScaledVector(ARM_DIR, FA);
  J.LeftUpLeg = V(0.088, 0.875, 0.0);
  J.LeftLeg = V(0.095, 0.485, 0.008);
  // Genesis 8 extra bones: twist bones half way down the limb segments, upper chest, upper neck, pelvis
  J.LeftShldrTwist = J.LeftArm.clone().lerp(J.LeftForeArm, 0.5);
  J.LeftForearmTwist = J.LeftForeArm.clone().lerp(J.LeftHand, 0.5);
  J.LeftThighTwist = J.LeftUpLeg.clone().lerp(J.LeftLeg, 0.5);
  J.LeftFoot = V(0.10, 0.092, -0.025);
  J.LeftToeBase = V(0.10, 0.03, 0.115);
  J.LeftToe_End = V(0.10, 0.03, 0.185);
  // hand-frame helper: wrist + a*along + b*thumbSide + c*palmNormal
  const H = (a, b, c) => J.LeftHand.clone()
    .addScaledVector(ARM_DIR, a * HK).addScaledVector(THUMB_T, b * HK).addScaledVector(PALM_N, c * HK);
  const fingers = {
    Index: { b: 0.026, a0: 0.086, L: [0.038, 0.024, 0.02] },
    Middle: { b: 0.008, a0: 0.089, L: [0.042, 0.027, 0.022] },
    Ring: { b: -0.010, a0: 0.085, L: [0.039, 0.025, 0.021] },
    Pinky: { b: -0.027, a0: 0.078, L: [0.03, 0.02, 0.018] },
  };
  for (const [f, d] of Object.entries(fingers)) {
    let a = d.a0;
    // slight fan-out of the fingers
    const spread = d.b * 0.25;
    J[`LeftHand${f}1`] = H(a, d.b, 0.002);
    for (let i = 0; i < 3; i++) {
      a += d.L[i];
      J[`LeftHand${f}${i + 2}`] = H(a, d.b + spread * (i + 1) / 3, 0.002);
    }
  }
  // thumb: starts near the wrist on the palm side, points thumb-side/forward
  const td = ARM_DIR.clone().multiplyScalar(0.62).addScaledVector(THUMB_T, 0.66).addScaledVector(PALM_N, 0.42).normalize();
  J.LeftHandThumb1 = H(0.018, 0.02, 0.006);
  const TL = [0.034, 0.03, 0.026];
  let p = J.LeftHandThumb1.clone();
  const td2 = ARM_DIR.clone().multiplyScalar(0.8).addScaledVector(THUMB_T, 0.45).addScaledVector(PALM_N, 0.4).normalize();
  for (let i = 0; i < 3; i++) {
    const dir = i === 0 ? td : td2;
    p = p.clone().addScaledVector(dir, TL[i] * HK);
    J[`LeftHandThumb${i + 2}`] = p;
  }
}
defineJoints();

// Bone table: name, parent, primary child (for orientation), axis hint
const body = [
  ['Hips', null, 'Spine'],
  ['Spine', 'Hips', 'Spine1'],
  ['Spine1', 'Spine', 'Spine2'],
  ['Spine2', 'Spine1', 'ChestUpper'],
  ['ChestUpper', 'Spine2', 'Neck'],
  ['Neck', 'ChestUpper', 'NeckUpper'],
  ['NeckUpper', 'Neck', 'Head'],
  ['Head', 'NeckUpper', 'HeadTop_End'],
  ['Pelvis', 'Hips', null, 'down'],
  ['HeadTop_End', 'Head', null],
  ['Jaw', 'Head', 'JawEnd', 'custom'],
  ['JawEnd', 'Jaw', null, 'custom'],
];
const side = [
  ['LeftShoulder', 'ChestUpper', 'LeftArm'],
  ['LeftArm', 'LeftShoulder', 'LeftShldrTwist'],
  ['LeftShldrTwist', 'LeftArm', 'LeftForeArm'],
  ['LeftForeArm', 'LeftShldrTwist', 'LeftForearmTwist'],
  ['LeftForearmTwist', 'LeftForeArm', 'LeftHand'],
  ['LeftHand', 'LeftForearmTwist', 'LeftHandMiddle1'],
  ['LeftUpLeg', 'Pelvis', 'LeftThighTwist'],
  ['LeftThighTwist', 'LeftUpLeg', 'LeftLeg'],
  ['LeftLeg', 'LeftThighTwist', 'LeftFoot'],
  ['LeftFoot', 'LeftLeg', 'LeftToeBase', 'up'],
  ['LeftToeBase', 'LeftFoot', 'LeftToe_End', 'up'],
  ['LeftToe_End', 'LeftToeBase', null, 'up'],
];
for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
  for (let i = 1; i <= 4; i++) {
    side.push([`LeftHand${f}${i}`, i === 1 ? 'LeftHand' : `LeftHand${f}${i - 1}`, i < 4 ? `LeftHand${f}${i + 1}` : null]);
  }
}

export const CUSTOM = new Set(['Jaw', 'JawEnd']);
// internal key -> exported bone name (Genesis 8 / CloneX convention)
const G8 = {
  Hips: 'hip', Pelvis: 'pelvis', Spine: 'abdomenLower', Spine1: 'abdomenUpper', Spine2: 'chestLower', ChestUpper: 'chestUpper',
  Neck: 'neckLower', NeckUpper: 'neckUpper', Head: 'head', HeadTop_End: 'head_end', Jaw: 'lowerJaw', JawEnd: 'lowerJaw_end',
  LeftEye: 'lEye', RightEye: 'rEye',
  UpperFaceRig: 'upperFaceRig', LowerFaceRig: 'lowerFaceRig',
};
const G8S = {
  Shoulder: 'Collar', Arm: 'ShldrBend', ShldrTwist: 'ShldrTwist', ForeArm: 'ForearmBend', ForearmTwist: 'ForearmTwist', Hand: 'Hand',
  UpLeg: 'ThighBend', ThighTwist: 'ThighTwist', Leg: 'Shin', Foot: 'Foot', ToeBase: 'Toe', Toe_End: 'Toe_end',
};
export function boneName(n) {
  if (G8[n]) return G8[n];
  if (n.startsWith('Hair')) return n;
  const m = /^(Left|Right)(.*)$/.exec(n);
  if (!m) return n;
  const s = m[1] === 'Left' ? 'l' : 'r', k = m[2];
  if (G8S[k]) return s + G8S[k];
  const f = /^Hand(Thumb|Index|Middle|Ring|Pinky)(\d)$/.exec(k);
  if (f) return s + f[1] + (f[2] === '4' ? '3_end' : f[2]);
  return s + k;
}
// the arm chains (bound in the T-pose) get a rest offset from the A-pose template
export const ARM_CHAIN = (k) => /^(Left|Right)(Arm|ShldrTwist|ForeArm|ForearmTwist|Hand)/.test(k);
export function armOffset(k) {
  const s = k.startsWith('Left') ? 1 : -1;
  return new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), s * A_TEMPLATE);   // A-pose -> T-pose
}

export function mirrorV(v) { return V(-v.x, v.y, v.z); }

/** Build all bone definitions (adds right side mirrored and extra chains). */
export function boneDefs(extra = []) {
  const defs = [];
  for (const [n, p, c, h] of body) defs.push({ n, p, c, hint: h, pos: J[n] });
  for (const [n, p, c, h] of side) {
    defs.push({ n, p, c, hint: h, pos: J[n] });
    defs.push({ n: mirrorName(n), p: p && mirrorName(p), c: c && mirrorName(c), hint: h, pos: mirrorV(J[n]) });
  }
  for (const e of extra) defs.push(e);
  return defs;
}

const _Y = V(0, 1, 0);
function orient(dir, hint) {
  const y = dir.clone().normalize();
  let h = hint === 'up' ? V(0, 1, 0) : V(0, 0, 1);
  if (Math.abs(y.dot(h)) > 0.85) h = hint === 'up' ? V(0, 0, 1) : V(0, 1, 0);
  const x = new THREE.Vector3().crossVectors(y, h).normalize();
  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

/**
 * Create THREE.Bone hierarchy. Each bone gets userData:
 *   restWorldQ, restLocalQ, restLocalP, key (short name)
 */
export function buildSkeleton(defs) {
  const map = {};
  const byKey = {};
  for (const d of defs) { d.pos = d.pos.clone().multiplyScalar(GLOBAL_SCALE); byKey[d.n] = d; }
  // world rotations
  for (const d of defs) {
    let dir;
    if (d.c && byKey[d.c]) dir = byKey[d.c].pos.clone().sub(d.pos);
    else if (d.p && byKey[d.p]) dir = d.pos.clone().sub(byKey[d.p].pos);
    else dir = _Y.clone();
    if (d.n === 'Hips') dir = V(0, 1, 0);
    d.wq = d.forceQ ? d.forceQ.clone() : orient(dir, d.hint);
  }
  // leaf bones copy parent orientation
  for (const d of defs) if (!d.c && d.p && byKey[d.p]) d.wq = byKey[d.p].wq.clone();

  const bones = [];
  for (const d of defs) {
    const b = new THREE.Bone();
    b.name = boneName(d.n);
    b.userData.key = d.n;
    const parent = d.p ? byKey[d.p] : null;
    const pq = parent ? parent.wq : new THREE.Quaternion();
    const pp = parent ? parent.pos : V();
    const inv = pq.clone().invert();
    b.position.copy(d.pos.clone().sub(pp).applyQuaternion(inv));
    b.quaternion.copy(inv.clone().multiply(d.wq)).normalize();
    if (1 - Math.abs(b.quaternion.w) < 1e-9) b.quaternion.set(0, 0, 0, Math.sign(b.quaternion.w) || 1);
    b.userData.restLocalQ = b.quaternion.clone();
    b.userData.restLocalP = b.position.clone();
    b.userData.restWorldQ = d.wq.clone();
    b.userData.restWorldP = d.pos.clone();
    map[d.n] = b;
    bones.push(b);
  }
  for (const d of defs) if (d.p) map[d.p].add(map[d.n]);
  const root = map.Hips;
  root.updateMatrixWorld(true);
  return { bones, map, root };
}

// ---- pose helpers --------------------------------------------------------
// A pose value is a rotation D expressed in the character's rest (body) axes.
const _q = new THREE.Quaternion();
// Rest-pose offsets (userData.O): when a mesh is bound in a pose other than the template A-pose (the supplied
// reference model hangs its arms), O maps the template rest frame to the bind frame. Pose values stay in
// template terms: D' = O_parent * D * O^-1, so presets written for the A-pose give the same result.
const _I = new THREE.Quaternion();
const offs = (bone) => [bone.parent && bone.parent.userData && bone.parent.userData.O ? bone.parent.userData.O : _I, bone.userData.O || _I];
export function setBodyRotation(bone, D) {
  const Rw = bone.userData.restWorldQ;
  const Ri = Rw.clone().invert();
  const [Op, Ob] = offs(bone);
  if (Op !== _I || Ob !== _I) D = Op.clone().multiply(D).multiply(Ob.clone().invert());
  _q.copy(Ri).multiply(D).multiply(Rw);
  bone.quaternion.copy(bone.userData.restLocalQ).multiply(_q);
}
export function getBodyRotation(bone) {
  const Rw = bone.userData.restWorldQ;
  const qrlInv = bone.userData.restLocalQ.clone().invert();
  const D = Rw.clone().multiply(qrlInv).multiply(bone.quaternion).multiply(Rw.clone().invert());
  const [Op, Ob] = offs(bone);
  return (Op !== _I || Ob !== _I) ? Op.clone().invert().multiply(D).multiply(Ob) : D;
}
export const EULER_ORDER = 'XYZ';
export function eulerToQ(e) {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0] * DEG, e[1] * DEG, e[2] * DEG, EULER_ORDER));
}
export function qToEuler(q) {
  const e = new THREE.Euler().setFromQuaternion(q, EULER_ORDER);
  return [e.x / DEG, e.y / DEG, e.z / DEG];
}
