// Idle mannerisms: the small self-directed movements people make while standing — tucking the hair behind the ear,
// a hand to the chin, rubbing the back of the neck, a neck stretch, a glance over the shoulder, hands together in
// front. Self-touches of the face are frequent: observed adults touch their face about 23 times an hour (Kwok,
// Gralton & McLaws 2015, Am J Infect Control 43:112).
// The hand moves on a straight path with a minimum-jerk speed profile, as point-to-point reaches do (Morasso 1981;
// Flash & Hogan 1985). The arm reaches with a two-bone IK whose elbow is a pure hinge (the upper arm and forearm keep
// their elbow axis common) and whose elbow points along a pole direction, as people keep the elbow low and out.
// Targets are given in the head's frame (hair, chin, neck) or the pelvis's (hands together), so the hand stays on the
// head while the head tilts or the body sways. Applied for drawing only and restored afterwards, like the idle layer.
import * as THREE from 'three';
import { setBodyRotation, eulerToQ } from './rig.js';

const V = (a) => new THREE.Vector3(...a);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const mj = (t) => { t = clamp01(t); return t * t * t * (10 - 15 * t + 6 * t * t); };
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _gq = new THREE.Quaternion();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

function setWorldQ(b, wq) { b.parent.getWorldQuaternion(_q2); b.quaternion.copy(_q2.invert().multiply(wq)); b.updateMatrixWorld(true); }
// rotation taking the orthonormal pair (d0, h0) onto (d1, h1)
function frameRot(d0, h0, d1, h1) {
  const m0 = new THREE.Matrix4().makeBasis(d0, h0, new THREE.Vector3().crossVectors(d0, h0));
  const m1 = new THREE.Matrix4().makeBasis(d1, h1, new THREE.Vector3().crossVectors(d1, h1));
  return new THREE.Quaternion().setFromRotationMatrix(m1.multiply(m0.transpose()));
}
const ortho = (v, d) => v.clone().addScaledVector(d, -v.dot(d)).normalize();

// rest frames of an arm, in rig (body) axes: bone directions and the elbow axis (flexion carries the forearm forward)
function armRest(rig, side) {
  const A = rig.map[side + 'Arm'], F = rig.map[side + 'ForeArm'], H = rig.map[side + 'Hand'];
  const M = rig.map[side + 'HandMiddle1'], I = rig.map[side + 'HandIndex1'], P = rig.map[side + 'HandPinky1'];
  const dA = F.userData.restWorldP.clone().sub(A.userData.restWorldP).normalize();
  const dF = H.userData.restWorldP.clone().sub(F.userData.restWorldP).normalize();
  const fwd = V([0, 0, 1]);
  const bend = ortho(fwd, dA), hinge = new THREE.Vector3().crossVectors(dA, bend).normalize();
  const dH = M.userData.restWorldP.clone().sub(H.userData.restWorldP).normalize();
  // palm normal: across the knuckles (index -> pinky) crossed with the fingers, signed to face the body's midline / down
  const across = P.userData.restWorldP.clone().sub(I.userData.restWorldP).normalize();
  let palm = new THREE.Vector3().crossVectors(dH, across).normalize();
  const sgn = side === 'Left' ? -1 : 1;
  if (palm.dot(V([sgn, -1, 0]).normalize()) < 0) palm.negate();
  return { A, F, H, dA, dF, hinge, dH, palm: ortho(palm, dH) };
}

/** Two-bone arm IK: wrist to `wrist` (world), elbow toward `pole` (world direction), hand fingers along `fd` with the
 * palm facing `pn` (world). Only the three arm bones are set. */
// Two-bone arm IK with a pure-hinge elbow. The elbow's swivel about the shoulder-wrist line is not fixed by the
// pole alone: like people do (the arm's posture is chosen so the wrist ends up near the middle of its range,
// Kang et al. 2005 / Zhao et al. "swivel angle"), the swivel is searched around the pole for the one that needs the least
// wrist bend and forearm turn, with a small cost for leaving the pole. What is left past the wrist's range is clamped.
export function armIK(rig, side, wrist, pole, fd, pn, search = true) {
  const R = rig.userData.armRest || (rig.userData.armRest = {});
  const r = R[side] || (R[side] = armRest(rig, side));
  rig.group.getWorldQuaternion(_gq);
  const toW = (v) => v.clone().applyQuaternion(_gq);
  const S = r.A.getWorldPosition(new THREE.Vector3()), E = r.F.getWorldPosition(new THREE.Vector3()), W = r.H.getWorldPosition(new THREE.Vector3());
  const L1 = S.distanceTo(E), L2 = E.distanceTo(W);
  const goal = wrist.clone();
  let d = S.distanceTo(goal);
  d = Math.min(Math.max(d, Math.abs(L1 - L2) + 1e-3), (L1 + L2) * 0.999);
  const u = goal.clone().sub(S).normalize();
  const p0 = ortho(pole, u);
  const cosA = (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const Wd = S.clone().addScaledVector(u, d);
  const dA = toW(r.dA), dF = toW(r.dF), h0 = toW(r.hinge);
  const hA = ortho(h0, dA), hF = ortho(h0, dF);
  // flexion turns dA toward the bend side about +hinge: check the sign with the rest frame
  const flip = new THREE.Vector3().crossVectors(dA, ortho(toW(V([0, 0, 1])), dA)).dot(h0) < 0;
  const restQ = (b) => _gq.clone().multiply(b.userData.restWorldQ);
  const ax = toW(r.dH).normalize(), n0 = ortho(toW(r.palm), ax), b0 = new THREE.Vector3().crossVectors(ax, n0);
  const D = Math.PI / 180, OUT = toW(V([side === 'Left' ? 1 : -1, 0, 0]));
  const arm = (p) => {
    const Ed = S.clone().addScaledVector(u, L1 * cosA).addScaledVector(p, L1 * sinA);
    const d1 = Ed.clone().sub(S).normalize(), d2 = Wd.clone().sub(Ed).normalize();
    let h1 = new THREE.Vector3().crossVectors(d1, d2);
    if (h1.lengthSq() < 1e-8) h1 = ortho(h0, d1); else h1.normalize();
    if (flip) h1.negate();
    // upper-arm axial rotation: the elbow axis against where a pure swing from the hanging arm would put it
    const hs = hA.clone().applyQuaternion(new THREE.Quaternion().setFromUnitVectors(dA, d1));
    const rot = Math.atan2(new THREE.Vector3().crossVectors(hs, h1).dot(d1), hs.dot(h1));
    return { Ra: frameRot(dA, hA, d1, h1), Rf: frameRot(dF, hF, d2, h1), rot, med: -d1.dot(OUT) };
  };
  // the hand's turn relative to the forearm: twist about the forearm (pronation / supination) and swing as a rotation
  // vector (about the palm normal = radial / ulnar deviation, about the other axis = flexion / extension)
  const Rh0 = fd && pn ? frameRot(toW(r.dH), toW(r.palm), fd.clone().normalize(), ortho(pn, fd.clone().normalize())) : null;
  const wristOf = (Rf) => {
    const L = Rf.clone().invert().multiply(Rh0);
    const pj = ax.dot(V([L.x, L.y, L.z]));
    const tw = new THREE.Quaternion(ax.x * pj, ax.y * pj, ax.z * pj, L.w);
    if (tw.lengthSq() < 1e-10) tw.set(0, 0, 0, 1); else tw.normalize();
    if (tw.w < 0) tw.set(-tw.x, -tw.y, -tw.z, -tw.w);
    const sw = L.clone().multiply(tw.clone().invert());
    if (sw.w < 0) sw.set(-sw.x, -sw.y, -sw.z, -sw.w);
    const a = 2 * Math.acos(Math.min(1, sw.w)), sn = Math.sqrt(Math.max(1e-12, 1 - sw.w * sw.w));
    const rv = V([sw.x, sw.y, sw.z]).multiplyScalar(a / sn);
    const ta = 2 * Math.acos(Math.min(1, tw.w)) * Math.sign(ax.dot(V([tw.x, tw.y, tw.z])) || 1);
    return { ta, dev: rv.dot(n0), flx: rv.dot(b0) };
  };
  const over = (x, m) => Math.max(0, Math.abs(x) - m);
  let pBest = p0;
  if (Rh0 && search) {
    let best = Infinity;
    for (let k = -10; k <= 10; k++) {
      const th = k * 10 * D, p = p0.clone().applyAxisAngle(u, th);
      const A = arm(p), w = wristOf(A.Rf);
      // comfort: wrist and forearm near the middle of their ranges, then stay near the asked-for elbow
      const c = 3 * (over(w.dev, 14 * D) + over(w.flx, 55 * D) + over(w.ta, 75 * D)) + 0.15 * (Math.abs(w.dev) + 0.4 * Math.abs(w.flx) + 0.3 * Math.abs(w.ta)) + 0.12 * Math.abs(th) + 2 * over(A.rot, 70 * D) + 0.05 * Math.abs(A.rot) + 4 * Math.max(0, A.med - 0.1);   // the elbow across the chest is the shoulder's tightest direction
      if (c < best) { best = c; pBest = p; }
    }
  }
  const { Ra, Rf } = arm(pBest);
  setWorldQ(r.A, Ra.clone().multiply(restQ(r.A)));
  setWorldQ(r.F, Rf.clone().multiply(restQ(r.F)));
  if (Rh0) {
    const w = wristOf(Rf), cl = (x, m) => Math.max(-m, Math.min(m, x));
    const tw = new THREE.Quaternion().setFromAxisAngle(ax, cl(w.ta, 80 * D));
    const v2 = n0.clone().multiplyScalar(cl(w.dev, 11 * D)).addScaledVector(b0, cl(w.flx, 55 * D));
    const an = v2.length(), sw = an > 1e-9 ? new THREE.Quaternion().setFromAxisAngle(v2.normalize(), an) : new THREE.Quaternion();
    setWorldQ(r.H, Rf.clone().multiply(sw.multiply(tw)).multiply(restQ(r.H)));
  }
}

// rotation applied in rig axes on top of a bone (like balance.js addBody), Euler XYZ degrees
function addBody(rig, k, e, w = 1) {
  const b = rig.map[k]; if (!b) return;
  rig.group.getWorldQuaternion(_gq); b.parent.getWorldQuaternion(_q2);
  _q.setFromEuler(new THREE.Euler(e[0] * w * THREE.MathUtils.DEG2RAD, e[1] * w * THREE.MathUtils.DEG2RAD, e[2] * w * THREE.MathUtils.DEG2RAD, 'XYZ'));
  const r = _gq.clone().multiply(_q).multiply(_gq.clone().invert());
  b.quaternion.premultiply(_q2.clone().invert().multiply(r).multiply(_q2));
  b.updateMatrixWorld(true);
}

// finger shapes (degrees of curl per joint, index / middle / ring / pinky; thumb [y, z])
const HANDS = {
  flat: { c: [[3, 4, 3], [3, 4, 3], [4, 5, 3], [5, 5, 4]], th: [-10, -5] },
  soft: { c: [[10, 14, 9], [14, 18, 10], [18, 20, 12], [22, 22, 14]], th: [-6, -6] },
  point: { c: [[0, 2, 2], [60, 75, 40], [70, 80, 45], [75, 80, 45]], th: [5, 30] },
  knuckle: { c: [[55, 70, 40], [60, 75, 40], [65, 75, 40], [70, 75, 40]], th: [10, 25] },
  hold: { c: [[25, 35, 20], [30, 40, 22], [35, 42, 24], [40, 45, 25]], th: [4, 12] },
};
function handTargets(rig, side, shape) {
  const s = side === 'Left' ? -1 : 1, out = [];
  const H = HANDS[shape]; if (!H) return out;
  ['Index', 'Middle', 'Ring', 'Pinky'].forEach((f, i) => [1, 2, 3].forEach((j) => {
    const b = rig.map[`${side}Hand${f}${j}`]; if (!b) return;
    const keep = b.quaternion.clone(); setBodyRotation(b, eulerToQ([0, 0, s * H.c[i][j - 1]])); out.push([b, b.quaternion.clone()]); b.quaternion.copy(keep);
  }));
  const t = rig.map[`${side}HandThumb1`];
  if (t) { const keep = t.quaternion.clone(); setBodyRotation(t, eulerToQ([0, s * H.th[0], s * H.th[1]])); out.push([t, t.quaternion.clone()]); t.quaternion.copy(keep); }
  return out;
}

// ---------------------------------------------------------------- the gestures
// Arm keys: t (s), at: 'head' | 'hips', c: contact point (fingers' middle) in that frame (Right-hand values; the left
// hand mirrors x), fd: fingers direction, pn: palm facing, pole: elbow direction (rig axes). The first key's time is
// when the reach arrives; before it the hand travels from where it hung (minimum jerk), after the last it goes back.
// head: [t, [x, y, z] degrees on Neck/Head]; face: [t, {shapes}, gaze target (rig space) | null, spot].
export const GESTURES = {
  hairTuck: {
    label: 'Tuck hair behind ear', dur: 2.8, side: 'Right', hand: 'flat',
    arm: [
      { t: 0.75, at: 'head', c: [-0.135, 0.07, 0.07], fd: [0.05, 0.6, -0.8], pn: [1, 0.1, 0.1], pole: [-0.35, -0.55, 0.75] },
      { t: 1.35, at: 'head', c: [-0.14, 0.04, -0.01], fd: [0, -0.1, -1], pn: [1, 0.1, 0], pole: [-0.4, -0.6, 0.7] },
      { t: 1.65, at: 'head', c: [-0.14, 0.0, -0.04], fd: [0, -0.6, -0.8], pn: [1, 0, 0], pole: [-0.4, -0.7, 0.6] },
    ],
    head: [[0, [0, 0, 0]], [0.7, [3, 4, -7]], [1.7, [2, 3, -6]], [2.6, [0, 0, 0]]],
    face: [[0, {}, null, 0], [0.5, { mouthSmileLeft: 0.25, mouthSmileRight: 0.25 }, [0.4, 0.6, 1.6], 0.7], [2.0, { mouthSmileLeft: 0.3, mouthSmileRight: 0.3 }, [0.4, 0.6, 1.6], 0.6], [2.8, {}, null, 0]],
  },
  hoodFix: {
    label: 'Adjust hood', dur: 2.6, side: 'Right', hand: 'hold',
    arm: [
      { t: 0.75, at: 'head', c: [-0.13, 0.08, 0.1], fd: [0.15, 0.6, -0.4], pn: [1, -0.1, 0.4], pole: [-0.8, -0.4, 0.3] },
      { t: 1.4, at: 'head', c: [-0.125, 0.07, 0.125], fd: [0.15, 0.55, -0.3], pn: [1, -0.1, 0.4], pole: [-0.8, -0.4, 0.3] },
    ],
    head: [[0, [0, 0, 0]], [0.7, [4, 3, -4]], [1.5, [3, 2, -3]], [2.4, [0, 0, 0]]],
    face: [[0, {}, null, 0], [0.5, { browInnerUp: 0.2 }, [0.3, 0.9, 2], 0.5], [2.6, {}, null, 0]],
  },
  thinkChin: {
    label: 'Hand on chin', dur: 4.2, side: 'Left', hand: 'knuckle',
    arm: [
      { t: 0.85, at: 'head', c: [-0.004, -0.062, 0.088], off: 0, fd: [-0.6, 0.55, 0.4], pn: [-0.55, -0.1, -0.8], pole: [0.25, -0.7, 0.65] },
      { t: 3.4, at: 'head', c: [-0.004, -0.062, 0.088], off: 0, fd: [-0.6, 0.55, 0.4], pn: [-0.55, -0.1, -0.8], pole: [0.25, -0.7, 0.65] },
    ],
    head: [[0, [0, 0, 0]], [0.9, [4, 0, -4]], [3.3, [3, -2, -5]], [4.0, [0, 0, 0]]],
    face: [[0, {}, null, 0], [0.7, { mouthPressLeft: 0.35, mouthPressRight: 0.35, browDownLeft: 0.15, browInnerUp: 0.25, mouthRollLower: 0.2 }, [0.9, 2.4, 2.2], 0.95],
      [2.4, { mouthPressLeft: 0.4, mouthPressRight: 0.4, browInnerUp: 0.3, mouthLeft: 0.2 }, [0.6, 2.2, 2.5], 0.95], [3.6, { mouthSmileLeft: 0.15 }, [0, 1.4, 3], 0.6], [4.2, {}, null, 0]],
  },
  neckRub: {
    label: 'Rub back of neck', dur: 3.6, side: 'Right', path: 'joint', hand: 'soft', rub: { amp: 0.012, hz: 2.2, from: 0.9, to: 2.7 },
    arm: [   // from above: the wrist over the shoulder, fingers down the back of the neck, elbow out to the side
      { t: 0.9, at: 'head', c: [-0.03, -0.045, -0.07], fd: [0.4, -0.5, -0.75], pn: [0.85, 0, 0.45], pole: [-0.4, 0.3, 0.85] },
      { t: 2.7, at: 'head', c: [-0.03, -0.055, -0.07], fd: [0.4, -0.5, -0.75], pn: [0.85, 0, 0.45], pole: [-0.4, 0.3, 0.85] },
    ],
    head: [[0, [0, 0, 0]], [0.9, [9, 3, -4]], [2.7, [10, -3, -3]], [3.4, [0, 0, 0]]],
    face: [[0, {}, null, 0], [0.8, { eyeBlinkLeft: 0.45, eyeBlinkRight: 0.45, mouthSmileLeft: 0.2, mouthStretchRight: 0.15 }, [0.2, 0.2, 1.5], 0.8], [3.0, { mouthSmileLeft: 0.15 }, null, 0.3], [3.6, {}, null, 0]],
  },
  neckStretch: {
    label: 'Neck stretch', dur: 4.4, side: null,
    head: [[0, [0, 0, 0]], [1.1, [2, 0, 16]], [1.6, [2, 0, 16]], [2.6, [-2, 0, -15]], [3.1, [-2, 0, -15]], [4.2, [0, 0, 0]]],
    shoulders: [[0, 0], [1.1, 1], [2.6, -1], [4.2, 0]],
    face: [[0, {}, null, 0], [0.6, { eyeBlinkLeft: 0.85, eyeBlinkRight: 0.85, jawOpen: 0.05 }, null, 0], [3.6, { eyeBlinkLeft: 0.85, eyeBlinkRight: 0.85 }, null, 0], [4.4, {}, null, 0]],
  },
  lookBack: {
    label: 'Look back', dur: 3.4, side: null, trunk: [[0, 0], [0.8, 1], [2.3, 1], [3.2, 0]],
    face: [[0, {}, null, 0], [0.3, { browInnerUp: 0.2, eyeWideLeft: 0.2, eyeWideRight: 0.2 }, [-2.6, 1.45, -0.6], 1], [2.2, {}, [-2.6, 1.45, -0.6], 1], [2.6, {}, [0, 1.45, 3], 0.6], [3.4, {}, null, 0]],
  },
  handsFront: {
    label: 'Hands clasped in front', dur: 5.5, side: 'Both', hand: 'hold',
    arm: [
      { t: 1.0, at: 'hips', c: [-0.035, -0.04, 0.2], fd: [0.75, -0.55, 0.2], pn: [0.3, 0.2, -1], pole: [-0.5, -1, -0.3] },
      { t: 4.4, at: 'hips', c: [-0.035, -0.045, 0.2], fd: [0.75, -0.55, 0.2], pn: [0.3, 0.2, -1], pole: [-0.5, -1, -0.3] },
    ],
    head: [[0, [0, 0, 0]], [1.0, [3, 0, 2]], [4.6, [2, 0, 3]], [5.4, [0, 0, 0]]],
    face: [[0, {}, null, 0], [1.0, { mouthSmileLeft: 0.12, mouthSmileRight: 0.12 }, null, 0], [5.5, {}, null, 0]],
  },
};
// auto mode: what comes up and how often (relative weights)
const PICK = [['hairTuck', 3], ['thinkChin', 2], ['neckRub', 1.2], ['neckStretch', 1.2], ['lookBack', 1.4], ['handsFront', 1.2]];

function keyAt(keys, t) {          // [[t, [x,y,z]] ...] eased (minimum jerk between keys)
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [ta, a] = keys[i], [tb, b] = keys[i + 1];
    if (t <= tb) { const u = mj((t - ta) / Math.max(1e-6, tb - ta)); return Array.isArray(a) ? a.map((v, k) => v + (b[k] - v) * u) : a + (b - a) * u; }
  }
  return keys[keys.length - 1][1];
}
const mirrorV = (v, m) => (m ? [-v[0], v[1], v[2]] : v);

export class Gestures {
  constructor() { this.cur = null; this.next = 8 + Math.random() * 10; this.clock = 0; this.auto = true; this.jacket = false; }
  play(name) { if (name === 'hairTuck' && this.jacket) name = 'hoodFix'; if (GESTURES[name]) this.cur = { name, t: 0 }; }
  get active() { return !!this.cur; }
  /** advance time; with auto on, start one now and then (every 20-45 s) */
  step(dt, allowed, cancel = false) {
    if (cancel) { this.cur = null; return; }
    if (!allowed) return;           // paused (e.g. while a pose transition runs)
    this.clock += dt;
    if (this.cur) { this.cur.t += dt; if (this.cur.t >= GESTURES[this.cur.name].dur) { this.cur = null; this.next = this.clock + 20 + Math.random() * 25; } return; }
    if (this.auto && this.clock >= this.next) {
      const tot = PICK.reduce((s, p) => s + p[1], 0); let r = Math.random() * tot, name = PICK[0][0];
      for (const [k, w] of PICK) { r -= w; if (r <= 0) { name = k; break; } }
      this.play(name);
    }
  }
  /** the face part of the running gesture: { shapes, spot, target } or null */
  face() {
    const c = this.cur; if (!c) return null;
    const K = GESTURES[c.name].face; if (!K) return null;
    let i = 0; while (i < K.length - 2 && K[i + 1][0] <= c.t) i++;
    const A = K[i], B = K[i + 1], u = mj((c.t - A[0]) / Math.max(1e-6, B[0] - A[0]));
    const shapes = {};
    for (const k of new Set([...Object.keys(A[1]), ...Object.keys(B[1])])) shapes[k] = (A[1][k] || 0) * (1 - u) + (B[1][k] || 0) * u;
    const spot = A[3] * (1 - u) + B[3] * u;
    const ta = A[2] || B[2], tb = B[2] || A[2];
    const target = ta ? V(ta).lerp(V(tb), u) : new THREE.Vector3(0, 1.45, 3);
    return { shapes, spot, target };
  }
  /** pose the body for the running gesture at its time; returns what to restore after drawing */
  apply(rig, t = this.cur && this.cur.t, name = this.cur && this.cur.name) {
    if (!name) return null;
    const G = GESTURES[name];
    const saved = rig.bones.map((b) => b.quaternion.clone());
    rig.group.updateMatrixWorld(true);
    rig.group.getWorldQuaternion(_gq);
    const T = G.dur;
    // head and neck: tilt toward the hand, nod, look down
    if (G.head) { const e = keyAt(G.head, t); addBody(rig, 'Neck', e, 0.4); addBody(rig, 'Head', e, 0.6); }
    if (G.trunk) {                   // glance over the shoulder: the trunk turns a little, the head / eyes do the rest
      const w = keyAt(G.trunk, t);
      addBody(rig, 'Spine', [0, -4, 0], w); addBody(rig, 'Spine1', [0, -5, 0], w); addBody(rig, 'Spine2', [0, -6, 0], w);
      addBody(rig, 'Neck', [0, -10, 0], w); addBody(rig, 'Head', [0, -12, 0], w);
    }
    if (G.shoulders) {               // the shoulder opposite the tilt drops, the other rises a little
      const s = keyAt(G.shoulders, t);
      addBody(rig, 'LeftShoulder', [0, 0, -4 * s]); addBody(rig, 'RightShoulder', [0, 0, -4 * s]);
    }
    rig.group.updateMatrixWorld(true);
    if (G.arm) {
      const sides = G.side === 'Both' ? ['Right', 'Left'] : [G.side];
      const K = G.arm, t0 = K[0].t, t1 = K[K.length - 1].t;
      for (const side of sides) {
        const m = side === 'Left' ? G.side !== 'Left' : G.side === 'Left';   // values are written for G.side (Both: right)
        const mir = (v) => mirrorV(v, side === 'Left' ? G.side !== 'Left' : false);
        const frame = (at) => {
          const b = at === 'hips' ? rig.map.Hips : rig.map.Head;
          const Rq = _gq.clone().multiply(b.userData.restWorldQ);
          const M = b.getWorldQuaternion(new THREE.Quaternion()).multiply(Rq.invert()).premultiply(_gq.clone().invert());  // rotation from rest, rig axes
          return { p: b.getWorldPosition(new THREE.Vector3()), q: _gq.clone().multiply(M) };
        };
        const keyPose = (k) => {
          const F = frame(k.at);
          const c = V(mir(k.c)).applyQuaternion(F.q).add(F.p);
          const fd = V(mir(k.fd)).normalize().applyQuaternion(F.q), pn = V(mir(k.pn)).normalize().applyQuaternion(F.q);
          return { c, fd, pn, pole: V(mir(k.pole)).normalize().applyQuaternion(_gq) };
        };
        // where along the keys
        let i = 0; while (i < K.length - 2 && K[i + 1].t <= t) i++;
        const A = keyPose(K[i]), B = keyPose(K[Math.min(i + 1, K.length - 1)]);
        const u = K.length > 1 ? mj((t - K[i].t) / Math.max(1e-6, K[Math.min(i + 1, K.length - 1)].t - K[i].t)) : 0;
        const P = { c: A.c.clone().lerp(B.c, u), fd: A.fd.clone().lerp(B.fd, u).normalize(), pn: A.pn.clone().lerp(B.pn, u).normalize(), pole: A.pole.clone().lerp(B.pole, u).normalize() };
        if (G.rub && t > G.rub.from && t < G.rub.to) {
          const e = Math.sin(Math.PI * (t - G.rub.from) / (G.rub.to - G.rub.from));
          P.c.addScaledVector(V([0, 1, 0]).applyQuaternion(frame('head').q), G.rub.amp * e * Math.sin(2 * Math.PI * G.rub.hz * (t - G.rub.from)));
        }
        // reach in / hold / go back: the weight on the gesture, minimum jerk
        const s = t < t0 ? mj(t / t0) : t > t1 ? 1 - mj((t - t1) / Math.max(0.3, T - t1 - 0.1)) : 1;
        if (s <= 1e-4) continue;
        const Hb = rig.map[side + 'Hand'], Mb = rig.map[side + 'HandMiddle1'];
        const bones = [rig.map[side + 'Arm'], rig.map[side + 'ForeArm'], Hb];
        const q0 = bones.map((b) => b.quaternion.clone());
        const w0 = Hb.getWorldPosition(new THREE.Vector3());
        const off = K[i].off !== undefined ? K[i].off : 0.035;                                   // knuckles (0) or the fingers' middle
        const reachOff = Mb.getWorldPosition(new THREE.Vector3()).distanceTo(w0) + off;
        // the hand's own path: a straight line from where it hung to the contact (Flash & Hogan), the wrist behind it
        const wristGoal = P.c.clone().addScaledVector(P.fd, -reachOff).addScaledVector(P.pn, -0.012);
        // hand frame as it hangs (before this gesture), for the way in and out
        const Mq0 = Hb.getWorldQuaternion(new THREE.Quaternion()).multiply(_gq.clone().multiply(Hb.userData.restWorldQ).invert());
        const E0 = bones[1].getWorldPosition(new THREE.Vector3()), S0 = bones[0].getWorldPosition(new THREE.Vector3());
        const pole0 = E0.clone().sub(S0.clone().lerp(w0, 0.5)); if (pole0.lengthSq() < 1e-8) pole0.copy(P.pole); pole0.normalize();
        // solve the held pose first
        armIK(rig, side, wristGoal, P.pole, P.fd, P.pn);
        { // the hand may have been turned less than asked (wrist range): put its actual contact point on the target
          const Wp = Hb.getWorldPosition(new THREE.Vector3()), Mp = Mb.getWorldPosition(new THREE.Vector3());
          const cNow = Mp.clone().addScaledVector(Mp.clone().sub(Wp).normalize(), off), cWant = P.c.clone().addScaledVector(P.pn, -0.012);
          if (cNow.distanceTo(cWant) > 0.005) { wristGoal.add(cWant.sub(cNow)); bones.forEach((b, j) => { b.quaternion.copy(q0[j]); b.updateMatrixWorld(true); }); armIK(rig, side, wristGoal, P.pole, P.fd, P.pn); }
        }
        if (s < 1 && G.path === 'joint') {
          // a reach that ends with the elbow up and out (behind the neck): each joint turns the short way from how it hung,
          // a straight wrist line would roll the upper arm past its rotation range
          bones.forEach((b, j) => { b.quaternion.slerpQuaternions(q0[j], b.quaternion.clone(), s); b.updateMatrixWorld(true); });
        } else if (s < 1) {
          // on the way: the wrist on a straight line (Flash & Hogan 1985), the elbow swinging over and the hand turning
          // with it (both by the same minimum-jerk s), solved with the same comfort-seeking IK, so the arm is in range all along
          const R0 = rig.userData.armRest[side];
          const fd0 = R0.dH.clone().applyQuaternion(_gq).applyQuaternion(Mq0).normalize(), pn0 = R0.palm.clone().applyQuaternion(_gq).applyQuaternion(Mq0).normalize();
          const Hq1 = Hb.getWorldQuaternion(new THREE.Quaternion()).multiply(_gq.clone().multiply(Hb.userData.restWorldQ).invert());
          const fd1 = R0.dH.clone().applyQuaternion(_gq).applyQuaternion(Hq1).normalize(), pn1 = R0.palm.clone().applyQuaternion(_gq).applyQuaternion(Hq1).normalize();
          const turn = (a, b, k) => a.clone().applyQuaternion(new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(a, b), k));
          const pole = turn(pole0, P.pole.clone().normalize(), s);
          bones.forEach((b, j) => { b.quaternion.copy(q0[j]); b.updateMatrixWorld(true); });
          armIK(rig, side, w0.clone().lerp(wristGoal, s), pole, turn(fd0, fd1, s), turn(pn0, pn1, s));
          // leaving the hanging pose: ease the joints out of it over the first fifth so the start has no jump
          const wj = Math.min(1, s * 5);
          if (wj < 1) bones.forEach((b, j) => { b.quaternion.slerpQuaternions(q0[j], b.quaternion.clone(), mj(wj)); b.updateMatrixWorld(true); });
        }
        if (G.hand) for (const [b, q] of handTargets(rig, side, G.hand)) { b.quaternion.slerp(q, s); b.updateMatrixWorld(true); }
        void m;
      }
    }
    rig.group.updateMatrixWorld(true);
    return saved;
  }
  restore(rig, saved) { if (!saved) return; rig.bones.forEach((b, i) => b.quaternion.copy(saved[i])); rig.group.updateMatrixWorld(true); }
}
