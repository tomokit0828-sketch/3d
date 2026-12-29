// Human range of motion (ROM) for the Genesis 8 body rig: measurement and limiting.
// Ranges are the usual clinical (AAOS / Norkin & White) adult active ranges, in degrees, measured from the
// anatomical neutral; the spine and neck totals are spread over their segments. Each joint is measured as
//   swing: where the segment points, relative to its parent segment (frame = the parent's rotation from rest),
//          as an angle away from neutral in a direction; the allowed angle is an ellipse through the four limits
//          (e.g. shoulder: flexion 180 forward, abduction 180 sideways, extension 60 back, adduction 45 across)
//   twist: rotation about the segment's own axis (shoulder / hip rotation, forearm pronation-supination, ...)
// Elbow and knee are hinges and are handled by natural.js (flexion 0..150 / 0..155). romClamp() pulls any joint that
// is past its range back onto the edge of the range (direction kept), so slider poses stay human too.
import * as THREE from 'three';
import { setBodyRotation, eulerToQ } from './rig.js';

const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0), FWD = new THREE.Vector3(0, 0, 1);
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

// limits: [A+, B+, A-, B-] for the swing (A, B: reference directions), twist: [min, max]
function defs(side) {
  const L = side === 'Left', sx = L ? 1 : -1, OUT = new THREE.Vector3(sx, 0, 0), S = side;
  const fingers = [];
  for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) {
    const tw = f === 'Pinky' ? 30 : f === 'Ring' ? 25 : 20;   // conjunct rotation in flexion, largest in the little finger
    fingers.push({ name: `${S} ${f} MCP`, bone: `${S}Hand${f}1`, end: `${S}Hand${f}2`, A: 'palm', B: 'radial', lim: [90, 20, 25, 20], twist: [-tw - 5, tw + 5] });
    fingers.push({ name: `${S} ${f} PIP`, bone: `${S}Hand${f}2`, end: `${S}Hand${f}3`, A: 'palm', B: 'radial', lim: [110, 12, 5, 12], twist: [-tw, tw] });
    fingers.push({ name: `${S} ${f} DIP`, bone: `${S}Hand${f}3`, A: 'palm', B: 'radial', lim: [90, 12, 5, 12], twist: [-20, 20] });
  }
  return [
    { name: `${S} clavicle`, bone: `${S}Shoulder`, end: `${S}Arm`, A: UP, B: FWD, lim: [40, 25, 10, 25], twist: [-20, 20] },
    // shoulder complex (with the shoulder blade): highest elevation per plane of elevation, 0 = forward (flexion),
    // 90 = sideways (abduction), 180 = back (extension 60), -90 = across the front (adduction 45, horizontal
    // adduction lets the raised arm reach well across); the arm may go straight up and a little behind the head
    { name: `${S} shoulder`, bone: `${S}Arm`, end: `${S}ForeArm`, twistBone: `${S}ShldrTwist`, isb: true, neutral: DOWN, A: FWD, B: OUT, lim: [180, 180, 60, 45],
      table: [[-180, 60], [-150, 50], [-120, 40], [-90, 45], [-75, 110], [-60, 150], [-30, 178], [0, 180], [90, 180], [120, 175], [150, 100], [180, 60]], twist: [-80, 80] },
    { name: `${S} forearm rotation`, bone: `${S}Hand`, frame: `${S}ForeArm`, axisFrom: `${S}ForeArm`, axisTo: `${S}Hand`, twistOnly: true, twist: [-85, 85] },
    { name: `${S} wrist`, bone: `${S}Hand`, end: `${S}HandMiddle1`, A: 'palm', B: 'radial', lim: [80, 20, 70, 30] },
    { name: `${S} thumb CMC`, bone: `${S}HandThumb1`, end: `${S}HandThumb2`, A: 'palm', B: 'radial', lim: [50, 50, 50, 50], twist: [-30, 30] },
    { name: `${S} thumb MCP`, bone: `${S}HandThumb2`, end: `${S}HandThumb3`, A: 'palm', B: 'radial', lim: [60, 60, 60, 60], twist: [-15, 15] },
    { name: `${S} thumb IP`, bone: `${S}HandThumb3`, A: 'palm', B: 'radial', lim: [80, 80, 80, 80], twist: [-10, 10] },
    ...fingers,
    // hip flexion is 125 with the knee bent but ~90 with it straight (hamstrings): see kneeDependent
    { name: `${S} hip`, bone: `${S}UpLeg`, end: `${S}Leg`, twistBone: `${S}ThighTwist`, isb: true, neutral: DOWN, A: FWD, B: OUT, lim: [125, 45, 30, 30], twist: [-45, 45], kneeDependent: `${S}Leg` },
    // dorsiflexion 40 under body weight (weight-bearing lunge), 20 unloaded
    { name: `${S} ankle`, bone: `${S}Foot`, end: `${S}ToeBase`, A: UP, B: OUT, lim: [40, 20, 50, 25], twist: [-30, 30] },
    { name: `${S} toes MTP`, bone: `${S}ToeBase`, axis: 'footFwd', A: UP, B: OUT, lim: [70, 20, 40, 20], twist: [-20, 20] },
  ];
}
const SPINE = [
  // thoracolumbar totals 85 flexion / 38 extension / 42 side bend / 45 rotation each way, lumbar bends, thorax turns
  { name: 'lumbar (lower)', bone: 'Spine', end: 'Spine1', A: FWD, B: 'left', lim: [25, 12, 15, 12], twist: [-5, 5] },
  { name: 'lumbar (upper)', bone: 'Spine1', end: 'Spine2', A: FWD, B: 'left', lim: [25, 12, 10, 12], twist: [-5, 5] },
  { name: 'thoracic (lower)', bone: 'Spine2', end: 'ChestUpper', A: FWD, B: 'left', lim: [20, 10, 8, 10], twist: [-18, 18] },
  { name: 'thoracic (upper)', bone: 'ChestUpper', end: 'Neck', A: FWD, B: 'left', lim: [15, 8, 5, 8], twist: [-17, 17] },
  // cervical totals 50 flexion / 60 extension / 45 side bend / 85 rotation each way
  { name: 'neck (lower)', bone: 'Neck', end: 'NeckUpper', A: FWD, B: 'left', lim: [25, 20, 30, 20], twist: [-35, 35] },
  { name: 'neck (upper)', bone: 'NeckUpper', end: 'Head', A: FWD, B: 'left', lim: [10, 10, 10, 10], twist: [-15, 15] },
  { name: 'head (C0-C2)', bone: 'Head', A: FWD, B: 'left', lim: [15, 15, 20, 15], twist: [-35, 35] },
];

// Two ranges. 'typical' is the clinical adult range above. 'record' is the most flexible people measured or on
// record: contortionists (Peoples et al. 2008, J Neurosurg Spine, dynamic MRI: C3-L5 extension ~188 deg in
// total, mostly at the mid-cervical, thoracolumbar and lower lumbar levels; flexion barely past normal), the
// hypermobile end of the Beighton score (little-finger MCP extension past 90, elbow and knee hyperextension past 10),
// over-splits and legs-behind-the-head (hip flexion ~175 with the knee straight, abduction ~100 each side), arms
// carried straight back over the head ("dislocates": shoulder extension to 180) and en-pointe plantar flexion (~90).
// The joints and their axes stay the same: only how far each may go.
const RECORD = {
  clavicle: { lim: [55, 40, 20, 40], twist: [-30, 30] },
  shoulder: { table: [[-180, 180], [-150, 170], [-120, 150], [-90, 140], [-60, 175], [-30, 180], [0, 180], [90, 180], [120, 180], [150, 180], [180, 180]], twist: [-120, 120] },
  'forearm rotation': { twist: [-110, 110] },
  wrist: { lim: [100, 35, 100, 45] },
  'thumb CMC': { lim: [70, 70, 70, 70], twist: [-45, 45] }, 'thumb MCP': { lim: [80, 80, 80, 80], twist: [-25, 25] }, 'thumb IP': { lim: [90, 90, 90, 90], twist: [-15, 15] },
  MCP: { lim: [100, 30, 95, 30], twistAdd: 15 }, PIP: { lim: [120, 15, 20, 15] }, DIP: { lim: [100, 15, 30, 15] },
  hip: { lim: [175, 100, 90, 45], twist: [-90, 90], kneeDependent: null },
  ankle: { lim: [60, 35, 90, 45], twist: [-45, 45] }, 'toes MTP': { lim: [100, 35, 60, 35], twist: [-30, 30] },
  'lumbar (lower)': { lim: [25, 20, 55, 20], twist: [-8, 8] }, 'lumbar (upper)': { lim: [25, 20, 45, 20], twist: [-8, 8] },
  'thoracic (lower)': { lim: [20, 16, 30, 16], twist: [-27, 27] }, 'thoracic (upper)': { lim: [15, 12, 15, 12], twist: [-25, 25] },
  'neck (lower)': { lim: [30, 30, 30, 30], twist: [-50, 50] }, 'neck (upper)': { lim: [12, 15, 13, 15], twist: [-20, 20] }, 'head (C0-C2)': { lim: [20, 20, 25, 20], twist: [-45, 45] },
};
// elbow / knee hinge ranges [hyperextension (negative), flexion] for natural.js
export const HINGES = { typical: { elbow: [-4, 150], knee: [-3, 155] }, record: { elbow: [-25, 160], knee: [-20, 165] } };
// The built-in poses and motions were made (and matched to their photos) inside the typical range, so they are
// always drawn with it and look exactly as approved. The selected profile is for posing by hand: the pose editor,
// the gizmo, the sliders and saved user poses.
let SELECTED = 'record', PROFILE = 'record';
export const romProfile = () => PROFILE;           // the one in force now
export const romSelected = () => SELECTED;         // the one chosen for posing by hand
export function setRomProfile(p) { SELECTED = p === 'typical' ? 'typical' : 'record'; }
export function romUse(kind) { const p = kind === 'user' ? SELECTED : 'typical'; if (p !== PROFILE) { PROFILE = p; cache = null; } }
function recordOf(d) {
  const n = d.name.replace(/^(Left|Right) /, '');
  const r = RECORD[n] || RECORD[n.replace(/^(Index|Middle|Ring|Pinky) /, '')];
  if (!r) return d;
  const o = { ...d };
  if (r.lim) o.lim = r.lim; if (r.table) o.table = r.table; if (r.twist) o.twist = r.twist;
  if (r.twistAdd && d.twist) o.twist = [d.twist[0] - r.twistAdd, d.twist[1] + r.twistAdd];
  if ('kneeDependent' in r) o.kneeDependent = r.kneeDependent;
  return o;
}

const restDir = (from, to) => new THREE.Vector3().subVectors(to.userData.restWorldP, from.userData.restWorldP).normalize();
const deltaQ = (b, out) => b.getWorldQuaternion(out).multiply(_q2.copy(b.userData.restWorldQ).invert());

let cache = null;
function setup(rig) {
  const m = rig.map, J = [];
  // directions are taken in the rest pose, whatever pose the rig is in when this first runs
  const saved = rig.bones.map((b) => b.quaternion.clone());
  rig.bones.forEach((b) => b.quaternion.copy(b.userData.restLocalQ)); rig.group.updateMatrixWorld(true);
  for (const side of ['Left', 'Right']) {
    // palm side: where a finger goes when it curls (measured on the rig), radial: from the little finger to the index
    let palm = null, radial = null;
    const mid1 = m[side + 'HandMiddle1'], mid2 = m[side + 'HandMiddle2'];
    if (mid1 && mid2) {
      const q0 = mid1.quaternion.clone();
      const d0 = restDir(mid1, mid2);
      setBodyRotation(mid1, eulerToQ([0, 0, side === 'Left' ? -30 : 30])); mid1.updateMatrixWorld(true);
      const d1 = new THREE.Vector3().subVectors(mid2.getWorldPosition(_v), mid1.getWorldPosition(_v2)).normalize();
      mid1.quaternion.copy(q0); mid1.updateMatrixWorld(true);
      palm = d1.sub(d0).normalize();
      if (m[side + 'HandIndex1'] && m[side + 'HandPinky1']) radial = restDir(m[side + 'HandPinky1'], m[side + 'HandIndex1']);
    }
    const curlDir = (b, e) => {   // where this joint takes its segment when it curls
      const q0 = b.quaternion.clone(), d0 = new THREE.Vector3().subVectors(e.getWorldPosition(_v), b.getWorldPosition(_v2)).normalize();
      setBodyRotation(b, eulerToQ([0, 0, side === 'Left' ? -30 : 30])); b.updateMatrixWorld(true);
      const d1 = new THREE.Vector3().subVectors(e.getWorldPosition(_v), b.getWorldPosition(_v2)).normalize();
      b.quaternion.copy(q0); b.updateMatrixWorld(true);
      return d1.sub(d0).normalize();
    };
    let lastCurl = null;
    for (const d0 of defs(side)) {
      const d = PROFILE === 'record' ? recordOf(d0) : d0;
      if (d.A === 'palm') {
        if (!palm) continue;
        d.A = palm; d.B = radial;
        if (/(Index|Middle|Ring|Pinky)/.test(d.bone)) {
          if (d.end && m[d.end]) { lastCurl = curlDir(m[d.bone], m[d.end]); }
          if (lastCurl) d.A = lastCurl.clone();
        }
      }
      J.push(d);
    }
  }
  for (const d0 of SPINE) { const d = PROFILE === 'record' ? recordOf(d0) : d0; J.push({ ...d, B: d.B === 'left' ? new THREE.Vector3(1, 0, 0) : d.B }); }
  const out = [];
  for (const d of J) {
    const bone = m[d.bone]; if (!bone) continue;
    const frame = d.frame ? m[d.frame] : bone.parent;
    if (d.twistOnly) {
      out.push({ ...d, b: bone, frame, r0: restDir(m[d.axisFrom], m[d.axisTo]), tb: bone });
      continue;
    }
    const end = d.end ? m[d.end] : null;
    // leaf joints (fingertip, head, toes) point the way of their parent segment
    let r0 = end ? restDir(bone, end) : restDir(bone.parent.isBone ? bone.parent : bone, bone);
    if (d.axis === 'footFwd') { const f = restDir(m[d.bone.replace('ToeBase', 'Foot')], bone); f.y = 0; r0 = f.normalize(); }
    const n = d.neutral ? d.neutral.clone() : r0.clone();
    const A = d.A.clone().addScaledVector(n, -d.A.dot(n)).normalize();
    const B = d.B.clone().addScaledVector(n, -d.B.dot(n)).addScaledVector(A, -d.B.dot(A)).normalize();
    const Q0 = new THREE.Quaternion().setFromUnitVectors(n, r0);   // neutral (hanging) -> rest, shortest arc
    out.push({ ...d, Q0, b: bone, e: end, frame, r0, n, A, B, tb: d.twistBone && m[d.twistBone] ? m[d.twistBone] : bone, knee: d.kneeDependent && m[d.kneeDependent] });
  }
  rig.bones.forEach((b, i) => b.quaternion.copy(saved[i])); rig.group.updateMatrixWorld(true);
  cache = { rig, J: out };
  return cache;
}

function segDir(j, out) {
  if (j.e) return out.subVectors(j.e.getWorldPosition(_v), j.b.getWorldPosition(_v2)).normalize();
  return out.copy(j.r0).applyQuaternion(deltaQ(j.b, _q));
}
function twistAbout(q, axis) {
  const p = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  let a = 2 * Math.atan2(p, q.w) / DEG;
  if (a > 180) a -= 360; if (a < -180) a += 360;
  return a;
}
// axial rotation of a ball joint as ISB recommends (Y-X-Y: plane of elevation a, elevation b, axial rotation c),
// counted as a + c so that raising the arm / leg in any plane without turning it reads 0. Undefined straight up
// (b near 180), where it is not checked.
const _m = new THREE.Matrix4();
function axialISB(rel, j) {
  const Q = rel.clone().multiply(j.Q0);
  // frame whose Y is the neutral axis pointing up the limb (n is DOWN for shoulder / hip: Y = up)
  _m.makeRotationFromQuaternion(Q); const e = _m.elements;   // column-major: M[r][c] = e[c*4+r]
  const M = (r, c) => e[c * 4 + r];
  const b = Math.acos(Math.max(-1, Math.min(1, M(1, 1)))) / DEG;
  const a = Math.atan2(M(0, 1), M(2, 1)), c = Math.atan2(M(1, 0), -M(1, 2));
  let ax = (a + c) / DEG; while (ax > 180) ax -= 360; while (ax < -180) ax += 360;
  return { axial: ax, elev: b };
}
const OVERHEAD = 158;   // shoulder: within ~22 deg of straight up is allowed whatever the plane
function limitAt(j, x, y) {
  let lim = j.lim.slice();
  if (j.knee) {   // hamstrings: hip flexion 90 with a straight knee, 125 once the knee is bent ~90
    const th = segDir(j, new THREE.Vector3()), sh = new THREE.Vector3().subVectors(j.knee.children.find((c) => c.isBone) ? j.knee.children.find((c) => c.isBone).getWorldPosition(new THREE.Vector3()) : j.knee.getWorldPosition(new THREE.Vector3()), j.knee.getWorldPosition(_v)).normalize();
    const k = th.angleTo(sh) / DEG;
    lim[0] = 90 + 35 * Math.min(1, Math.max(0, k / 90));
  }
  const r = Math.hypot(x, y) || 1, c = x / r, s = y / r;
  if (j.table) {   // piecewise-linear in the plane of elevation
    const ph = Math.atan2(s, c) / DEG, T = j.table;
    for (let i = 0; i < T.length - 1; i++) if (ph >= T[i][0] && ph <= T[i + 1][0]) return T[i][1] + (T[i + 1][1] - T[i][1]) * (ph - T[i][0]) / (T[i + 1][0] - T[i][0]);
    return T[T.length - 1][1];
  }
  // superellipse (p = 4) through the four limits: combined directions keep most of both ranges, as measured
  // circumduction cones do (a plain ellipse would make e.g. hip flexion with a little abduction far too short)
  const cx = x >= 0 ? lim[0] : lim[2], cy = y >= 0 ? lim[1] : lim[3];
  return 1 / Math.pow((Math.abs(c) / cx) ** 4 + (Math.abs(s) / cy) ** 4, 0.25);
}

/** Measure every joint: [{name, swing, swingMax, dir, twist, twistLim, over}] (degrees; over > 0 = past the range). */
export function romMeasure(rig) {
  const C = cache && cache.rig === rig ? cache : setup(rig);
  const res = [];
  const pq = new THREE.Quaternion(), bq = new THREE.Quaternion(), a = new THREE.Vector3();
  for (const j of C.J) {
    deltaQ(j.frame, pq); const pInv = pq.clone().invert();
    const r = { name: j.name, bone: j.bone, over: 0 };
    if (!j.twistOnly) {
      segDir(j, a); const v = a.clone().applyQuaternion(pInv);
      const th = v.angleTo(j.n) / DEG, x = v.dot(j.A), y = v.dot(j.B);
      r.swing = th; r.swingMax = limitAt(j, x, y); r.dir = Math.atan2(y, x) / DEG;
      if (j.table && th >= OVERHEAD) r.swingMax = Math.max(r.swingMax, th);
      r.over = Math.max(r.over, th - r.swingMax);
    }
    if (j.twist) {
      const rel = pInv.multiply(deltaQ(j.tb, bq));
      if (j.isb) { const t = axialISB(rel, j); r.twist = t.axial; if (t.elev > 150) { r.twistLim = j.twist; res.push(r); continue; } }
      else r.twist = twistAbout(rel, j.r0);
      r.twistLim = j.twist;
      r.over = Math.max(r.over, j.twist[0] - r.twist, r.twist - j.twist[1]);
    }
    res.push(r);
  }
  return res;
}

function setWorldQ(b, wq) { b.parent.getWorldQuaternion(_q2); b.quaternion.copy(_q2.invert().multiply(wq)); b.updateMatrixWorld(true); }

/** Pull every joint that is past its human range back to the edge of it. Returns {bone: savedQuaternion} for undo. */
export function romClamp(rig, saved = new Map()) {
  const C = cache && cache.rig === rig ? cache : setup(rig);
  const keep = (b) => { if (!saved.has(b)) saved.set(b, b.quaternion.clone()); };
  const pq = new THREE.Quaternion(), bq = new THREE.Quaternion(), a = new THREE.Vector3();
  for (const j of C.J) {
    deltaQ(j.frame, pq); const pInv = pq.clone().invert();
    if (!j.twistOnly) {
      segDir(j, a); const v = a.clone().applyQuaternion(pInv);
      const th = v.angleTo(j.n) / DEG, x = v.dot(j.A), y = v.dot(j.B);
      let mx = limitAt(j, x, y);
      // near straight up the plane of elevation means little: the raised arm may lean a little past the top in any
      // direction. Past the plane's limit, go to whichever is nearer: the plane's limit or that overhead cone.
      if (j.table && th >= OVERHEAD) mx = th;
      else if (j.table && th > mx && OVERHEAD - th < th - mx) mx = OVERHEAD;
      if (th > mx + 0.5 || (j.table && mx === OVERHEAD && th < mx)) {
        const side = new THREE.Vector3().copy(v).addScaledVector(j.n, -v.dot(j.n));
        if (side.lengthSq() > 1e-8) {
          side.normalize();
          const v2 = j.n.clone().multiplyScalar(Math.cos(mx * DEG)).addScaledVector(side, Math.sin(mx * DEG)).applyQuaternion(pq);
          keep(j.b);
          const R = new THREE.Quaternion().setFromUnitVectors(a, v2.normalize());
          j.b.getWorldQuaternion(bq); setWorldQ(j.b, bq.premultiply(R));
        }
      }
    }
    if (j.twist) {
      const rel = pInv.clone().multiply(deltaQ(j.tb, bq));
      let tw;
      if (j.isb) { const t = axialISB(rel, j); if (t.elev > 150) continue; tw = t.axial; } else tw = twistAbout(rel, j.r0);
      const tc = Math.min(j.twist[1], Math.max(j.twist[0], tw));
      if (Math.abs(tc - tw) > 0.5) {
        const axis = j.twistOnly ? j.r0.clone().applyQuaternion(pq) : segDir(j, a).clone();
        keep(j.b);
        j.b.getWorldQuaternion(bq); setWorldQ(j.b, bq.premultiply(_q.setFromAxisAngle(axis.normalize(), (tc - tw) * DEG)));
      }
    }
  }
  rig.group.updateMatrixWorld(true);
  return saved;
}
