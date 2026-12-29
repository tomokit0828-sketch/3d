// Natural-motion layer for the Genesis 8 body rig, applied on top of whatever pose the user / presets / walk set.
// It never changes where the hands, feet or head end up except where a joint goes past what a human joint can do:
//  1. Twist goes to the twist bones. Genesis skins the upper arm, forearm and thigh with a Bend bone (bending only)
//     and a Twist bone (rotation along the limb). A twist put on the Bend bone wrings the skin like a candy wrapper at
//     the shoulder / hip, so the twist part of a Bend rotation is moved onto its Twist child. Rotating the hand about
//     the forearm (pronation / supination) happens in the forearm, so that twist moves to ForearmTwist too. Both moves
//     are exact: every child bone keeps its world transform.
//  2. Elbows and knees are hinges. Their bend is projected onto the hinge axis and kept within the human range
//     (elbow 0..150 deg, knee 0..155 deg, a few degrees of hyper-extension), so they cannot bend sideways or backwards.
//  0. Scapulohumeral rhythm: the arm is not raised at the shoulder joint alone. Past the first ~25 deg the shoulder
//     girdle joins in: the clavicle elevates and retracts (Inman, Saunders & Abbott 1944, JBJS 26:1; Ludewig et al.
//     2009, JBJS Am 91:378: clavicular elevation and retraction, scapular upward rotation, roughly one part
//     scapulothoracic to two parts glenohumeral). Here the collar bone takes up to ~12 deg elevation and ~16 deg
//     retraction at full elevation and the upper arm is turned back by the same amount, so the arm keeps its
//     direction and only the shoulder joint rides up and back, as it does in a person.
// The layer is non-destructive: naturalApply() rewrites the bone quaternions for rendering / export and returns what
// it changed; naturalRestore() puts the user's values back, so sliders and the gizmo keep editing the raw pose.
import * as THREE from 'three';
import { romClamp, romMeasure, romProfile, HINGES } from './rom.js';

const Y = new THREE.Vector3(0, 1, 0);
const DEG = Math.PI / 180;
const _a = new THREE.Quaternion(), _b = new THREE.Quaternion(), _c = new THREE.Quaternion(), _gq = new THREE.Quaternion(), _tq = new THREE.Quaternion();

// q (rotation in the bone's own frame) -> twist about the bone axis (+Y); the swing is q * twist^-1 or twist^-1 * q.
function twistOf(q, out) {
  out.set(0, q.y, 0, q.w);
  const l = Math.hypot(out.y, out.w);
  return l < 1e-9 ? out.identity() : out.set(0, out.y / l, 0, out.w / l);
}

let cache = null;
function setup(rig) {
  const m = rig.map;
  const fwd = new THREE.Vector3(0, 0, 1);
  if (m.LeftFoot && m.LeftToeBase) {
    fwd.subVectors(m.LeftToeBase.userData.restWorldP, m.LeftFoot.userData.restWorldP); fwd.y = 0;
    if (fwd.lengthSq() < 1e-8) fwd.set(0, 0, 1); fwd.normalize();
  }
  const hinge = (bone, child, flexToward, lo, hi) => {
    if (!bone || !child) return null;
    const a = new THREE.Vector3().subVectors(child.userData.restWorldP, bone.userData.restWorldP).normalize();
    const h = new THREE.Vector3().crossVectors(a, flexToward).normalize();        // +angle moves the limb toward flexToward
    const local = h.applyQuaternion(bone.userData.restWorldQ.clone().invert()); // hinge axis in the bone's own frame
    return { bone, local, lo: lo * DEG, hi: hi * DEG };
  };
  const back = fwd.clone().negate();
  const L = [], H = [], SH = [];
  for (const s of ['Left', 'Right']) if (m[s + 'Shoulder'] && m[s + 'Arm'] && m[s + 'ForeArm']) SH.push({ s, col: m[s + 'Shoulder'], arm: m[s + 'Arm'], fa: m[s + 'ForeArm'], sign: s === 'Left' ? 1 : -1 });
  for (const s of ['Left', 'Right']) {
    for (const [bend, tw] of [['Arm', 'ShldrTwist'], ['ForeArm', 'ForearmTwist'], ['UpLeg', 'ThighTwist']])
      if (m[s + bend] && m[s + tw] && m[s + tw].parent === m[s + bend]) L.push({ bend: m[s + bend], tw: m[s + tw], mode: 'down' });
    if (m[s + 'Hand'] && m[s + 'ForearmTwist'] && m[s + 'Hand'].parent === m[s + 'ForearmTwist'])
      L.push({ bend: m[s + 'Hand'], tw: m[s + 'ForearmTwist'], mode: 'up', share: 0.85 });
    const HL = HINGES[romProfile()];
    H.push(hinge(m[s + 'ForeArm'], m[s + 'Hand'], fwd, HL.elbow[0], HL.elbow[1]));
    H.push(hinge(m[s + 'Leg'], m[s + 'Foot'], back, HL.knee[0], HL.knee[1]));
  }
  cache = { rig, twists: L, hinges: H.filter(Boolean), shr: SH, profile: romProfile() };
  return cache;
}

export function naturalApply(rig, opts = {}) {
  if (!rig.clonex && !rig.map.LeftShldrTwist) return null;
  const C = cache && cache.rig === rig && cache.profile === romProfile() ? cache : setup(rig);
  const saved = new Map();
  const keep = (b) => { if (!saved.has(b)) saved.set(b, b.quaternion.clone()); };
  // 0. scapulohumeral rhythm (before the range-of-motion pass, which then also checks the clavicle)
  if (opts.shr !== false) {
    rig.group.updateMatrixWorld(true);
    rig.group.getWorldQuaternion(_gq);
    for (const S of C.shr) {
      const th = S.col.parent;                                             // thorax (upper chest)
      th.getWorldQuaternion(_tq); _tq.multiply(th.userData.restWorldQ.clone().invert());   // thorax turn from rest
      const d = S.fa.getWorldPosition(new THREE.Vector3()).sub(S.arm.getWorldPosition(new THREE.Vector3()));
      d.applyQuaternion(_tq.clone().invert()).applyQuaternion(_gq.clone().invert()).normalize();   // in the thorax's rest frame
      const elev = Math.acos(THREE.MathUtils.clamp(-d.y, -1, 1)) / DEG;   // humerothoracic elevation, 0 = hanging
      const k = THREE.MathUtils.clamp((elev - 25) / 125, 0, 1);
      if (k <= 0) continue;
      keep(S.col); keep(S.arm);
      const armW = S.arm.getWorldQuaternion(new THREE.Quaternion());
      // elevation: about the forward axis; retraction: about the vertical axis (both in the thorax frame)
      const r = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, S.sign * 16 * k * DEG, S.sign * 12 * k * DEG, 'YXZ'));
      const rw = _tq.clone().multiply(_gq).multiply(r).multiply(_gq.clone().invert()).multiply(_tq.clone().invert());
      const colW = S.col.getWorldQuaternion(new THREE.Quaternion());
      const pw = S.col.parent.getWorldQuaternion(new THREE.Quaternion());
      S.col.quaternion.copy(pw.invert().multiply(rw.multiply(colW)));
      S.col.updateMatrixWorld(true);
      const cw = S.col.getWorldQuaternion(new THREE.Quaternion());
      S.arm.quaternion.copy(cw.invert().multiply(armW));                   // the arm keeps its direction in space
      S.arm.updateMatrixWorld(true);
    }
  }
  // hinges first (on the raw pose), then the twist hand-off
  for (const h of C.hinges) {
    const b = h.bone, R = b.userData.restLocalQ;
    const D = _a.copy(R).invert().multiply(b.quaternion);       // rotation in the bone's frame
    const tw = twistOf(D, _b);                                    // keep the along-limb twist (handed off below)
    const sw = _c.copy(D).multiply(tw.clone().invert());          // D = swing * twist
    const v = new THREE.Vector3(sw.x, sw.y, sw.z);
    let ang = 2 * Math.atan2(v.dot(h.local), sw.w);              // swing component about the hinge
    if (ang > Math.PI) ang -= 2 * Math.PI;
    ang = Math.min(h.hi, Math.max(h.lo, ang));
    keep(b);
    b.quaternion.copy(R).multiply(new THREE.Quaternion().setFromAxisAngle(h.local, ang)).multiply(tw);
  }
  // 3. every other joint is kept inside the human range of motion (rom.js); opts.rom === false skips it (audits)
  if (opts.rom !== false) { rig.group.updateMatrixWorld(true); romClamp(rig, saved); }
  if (opts.measure) { rig.group.updateMatrixWorld(true); opts.measure(romMeasure(rig)); }
  for (const t of C.twists) {
    const b = t.bend, R = b.userData.restLocalQ;
    const D = _a.copy(R).invert().multiply(b.quaternion);
    const T = twistOf(D, _b);
    if (Math.abs(T.y) < 1e-5) continue;
    keep(b); keep(t.tw);
    if (t.mode === 'down') {
      // bend = R * S * T  ->  bend' = R * S,  twist' = T * twist   (children unchanged)
      b.quaternion.copy(R).multiply(D.multiply(T.clone().invert()));
      t.tw.quaternion.premultiply(T);
    } else {
      // hand = R * T * S  ->  hand' = R * S,  forearmTwist' = forearmTwist * (R T R^-1)   (hand world unchanged)
      const Tp = new THREE.Quaternion().slerpQuaternions(new THREE.Quaternion(), T, t.share);
      const S = Tp.clone().invert().multiply(D);
      b.quaternion.copy(R).multiply(S);
      t.tw.quaternion.multiply(R.clone().multiply(Tp).multiply(R.clone().invert()));
    }
  }
  if (rig.rigPlus) rig.rigPlus.update();   // the extra deformation bones follow the final joints (rigPlus.js)
  return saved;
}

export function naturalRestore(saved) {
  if (saved) for (const [b, q] of saved) b.quaternion.copy(q);
}

// Exposed for checks: the bend of each elbow / knee in degrees after the layer.
export function hingeAngles(rig) {
  const C = cache && cache.rig === rig ? cache : setup(rig);
  return C.hinges.map((h) => {
    const D = _a.copy(h.bone.userData.restLocalQ).invert().multiply(h.bone.quaternion);
    return [h.bone.name, +(2 * Math.atan2(new THREE.Vector3(D.x, D.y, D.z).dot(h.local), D.w) / DEG).toFixed(1)];
  });
}
