// Standing balance after the human posture-control literature. Everything here works on the Genesis 8 / CloneX rig
// (body axes: +x = the character's left, +y up, +z forward) and never edits the meshes.
//
//  * Centre of mass (COM) from the segment masses and COM locations of de Leva (1996, J Biomech 29:1223,
//    "Adjustments to Zatsiorsky-Seluyanov's segment inertia parameters"), male table, 15 segments.
//  * Base of support: the soles of the feet that touch the floor (heel, ball, tip; +-4.5 cm across), as a convex
//    polygon. standUp() puts the lowest sole point on the floor and, if the COM falls outside the support, moves the
//    whole body over the feet the way the ankle strategy does (Winter 1995, Gait Posture 3:193: in quiet stance the
//    body is an inverted pendulum about the ankles, AP balance by the plantar/dorsiflexors, ML balance by hip
//    load / unload); the feet stay where they are (two-bone leg IK).
//  * Quiet-standing sway (IdleStand): the COM is an inverted pendulum (Gage, Winter et al. 2004, Gait Posture
//    19:124) whose intrinsic ankle stiffness is below the "gravitational spring" (about 90 %, Loram & Lakie 2002,
//    J Physiol 545:1041), so it falls slowly and is caught by intermittent, ballistic-like corrections ("throw and
//    catch", Loram & Lakie 2002; Gawthrop, Loram, Gollee & Lakie 2014, Biol Cybern 108:159): an open-loop hold,
//    a new correction only when the predicted error leaves a dead zone and no sooner than a refractory 0.3 s
//    after the last one, sensed with a 0.15 s delay. The reference it is held to drifts slowly ("rambling", the
//    COM migrating reference; Zatsiorsky & Duarte 2000, Motor Control 4:185), so the sway is a random walk at short
//    intervals and bounded at long ones (Collins & De Luca 1993, Exp Brain Res 95:308). The trunk moves a little
//    against the legs (hip strategy in anti-phase with the ankles; Morasso 2022, Front Comput Neurosci 16:956932).
//  * Weight shifting: in prolonged unconstrained standing people move their weight from one leg to the other now
//    and then, a step-like shift of the centre of pressure (Duarte & Zatsiorsky 1999, Motor Control 3:12, "shifting");
//    here every 15-45 s the pose blends to its own mirror image (the contrapposto changes sides) with the feet kept
//    where they are, along a minimum-jerk profile (Flash & Hogan 1985, J Neurosci 5:1688).
//  * Respiration: quiet breathing (Tobin et al. 1983, Chest 84:202: about 16-17 breaths a minute, inspiration 42 % of
//    the cycle, the breath-to-breath timing varying by roughly a fifth) with active inspiration and passive,
//    exponentially slowing expiration, and a sigh (about twice the depth, then a pause) every few minutes (Li et al.
//    2016, Nature 530:293). The breathing moves the ribcage and the spine; the body compensates in the
//    legs and pelvis so the centre of pressure hardly moves (about 0.5 deg of trunk / leg motion; Hodges, Gurfinkel
//    et al. 2002, Exp Brain Res 144:293). Here the breathing is laid on and the COM is held where the pendulum puts it.
//  * Head stabilisation: the head is held steady in space against the body's motion, gaze level (Pozzo, Berthoz &
//    Lefort 1990, Exp Brain Res 82:97): 75 % of the pitch / roll the sway and breathing give the head is taken out.
import * as THREE from 'three';
import { soleSetup, worldPt, legIK, setWorldQ, moveHipsWorld } from './poses.js';
import { getBodyRotation, setBodyRotation, eulerToQ, qToEuler } from './rig.js';
import { mirrorName } from './util.js';

const V = () => new THREE.Vector3();
const _a = V(), _b = V(), _c = V();

// ---------------------------------------------------------------- centre of mass (de Leva 1996, males)
// [mass fraction, from, to, COM position from 'from' as a fraction of the segment length]
const SEG = [
  // head + neck: vertex to cervicale (C7), COM 50.02 % from the vertex
  [0.0694, 'vertex', 'Neck', 0.5002],
  // trunk in three parts: upper (cervicale -> xiphion), middle (xiphion -> omphalion), lower (omphalion -> hip centres)
  [0.1596, 'Neck', 'Spine2', 0.5066],
  [0.1633, 'Spine2', 'Spine1', 0.4502],
  [0.1117, 'Spine1', 'hipMid', 0.6115],
];
const LIMBS = [
  [0.0271, 'Arm', 'ForeArm', 0.5772],        // upper arm: shoulder -> elbow
  [0.0162, 'ForeArm', 'Hand', 0.4574],       // forearm: elbow -> wrist
  [0.0061, 'Hand', 'HandMiddle1', 0.7900],   // hand: wrist -> 3rd metacarpal head
  [0.1416, 'UpLeg', 'Leg', 0.4095],          // thigh: hip -> knee
  [0.0433, 'Leg', 'Foot', 0.4459],           // shank: knee -> ankle
  [0.0137, 'heel', 'tip', 0.4415],           // foot: heel -> toe tip
];
let vertexLocal = null;
function pt(rig, name, side, out) {
  const m = rig.map;
  if (name === 'vertex') {
    const h = m.Head;
    if (!vertexLocal) {   // top of the skull in the Head bone's frame, from the rest pose (170 cm figure)
      const top = h.userData.restWorldP.clone(); top.y = Math.max(top.y + 0.11, 1.62);
      vertexLocal = top.sub(h.userData.restWorldP).applyQuaternion(h.userData.restWorldQ.clone().invert()).divideScalar(h.getWorldScale(V()).x);
    }
    return out.copy(vertexLocal).applyMatrix4(h.matrixWorld);
  }
  if (name === 'hipMid') return out.copy(m.LeftUpLeg.getWorldPosition(_c)).add(m.RightUpLeg.getWorldPosition(V())).multiplyScalar(0.5);
  if (name === 'heel' || name === 'tip') { const S = soleSetup(rig)[side]; return name === 'heel' ? worldPt(S.f, S.heel, out) : worldPt(S.t, S.tip, out); }
  const b = m[(side || '') + name] || m[name];
  return b.getWorldPosition(out);
}
/** Whole-body centre of mass (world). */
export function centreOfMass(rig, out = V()) {
  out.set(0, 0, 0);
  const p = V(), q = V();
  for (const [w, f, t, k] of SEG) { pt(rig, f, null, p); pt(rig, t, null, q); out.addScaledVector(p.lerp(q, k), w); }
  for (const s of ['Left', 'Right']) for (const [w, f, t, k] of LIMBS) { pt(rig, f, s, p); pt(rig, t, s, q); out.addScaledVector(p.lerp(q, k), w); }
  // carried objects (a gun in the hands): each adds its mass at its own centre of mass, so the balance layer moves
  // the hips back under a heavy weapon held out in front (body mass from the frame spec, 92 kg)
  const car = (rig.carried || []).filter((c) => c.obj && c.visible !== false && c.mass > 0);
  if (car.length) {
    const M = rig.bodyMass || 92; let tot = M; out.multiplyScalar(M);
    for (const c of car) { c.obj.updateWorldMatrix(true, false); const w = (c.com ? q.copy(c.com) : q.set(0, 0, 0)).applyMatrix4(c.obj.matrixWorld); out.addScaledVector(w, c.mass); tot += c.mass; }
    out.multiplyScalar(1 / tot);
  }
  return out;   // the fractions add up to 1
}

// ---------------------------------------------------------------- base of support
const HALF_W = 0.045;
function soleLow(rig, s) {
  const S = soleSetup(rig)[s];
  return Math.min(worldPt(S.f, S.heel, _a).y, worldPt(S.f, S.ball, _a).y, worldPt(S.t, S.tip, _a).y);
}
/** Grounded feet and the convex support polygon (xz, counter-clockwise) of their soles. */
export function support(rig, tol = 0.02) {
  const sole = soleSetup(rig);
  const low = { Left: soleLow(rig, 'Left'), Right: soleLow(rig, 'Right') };
  const floor = Math.min(low.Left, low.Right);
  const feet = ['Left', 'Right'].filter((s) => low[s] < floor + tol);
  const pts = [];
  for (const s of feet) {
    const S = sole[s];
    const h = worldPt(S.f, S.heel, V()), b = worldPt(S.f, S.ball, V()), t = worldPt(S.t, S.tip, V());
    const fwd = V().subVectors(t, h).setY(0).normalize(), lat = V(fwd.z, 0, -fwd.x).multiplyScalar(HALF_W);
    for (const p of [h, b, t]) { pts.push([p.x + lat.x, p.z + lat.z]); pts.push([p.x - lat.x, p.z - lat.z]); }
  }
  return { feet, floor, poly: hull(pts) };
}
function hull(P) {
  P = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (P.length < 3) return P;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
/** Signed distance of (x, z) to the polygon edge (> 0 inside) and the nearest point at least `margin` inside. */
export function insidePoly(poly, x, z, margin = 0) {
  let dMin = Infinity, best = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ex = b[0] - a[0], ez = b[1] - a[1], L = Math.hypot(ex, ez) || 1e-9;
    const d = ((x - a[0]) * -ez + (z - a[1]) * ex) / L;   // CCW polygon: left of each edge = inside
    // a counter-clockwise hull in (x, z) has the inside on the left; (x,z) -> left normal is (-ez, ex)
    if (d < dMin) { dMin = d; best = [-ez / L, ex / L]; }
  }
  if (!best) return { d: -1, to: [x, z] };
  if (dMin >= margin) return { d: dMin, to: [x, z] };
  // step inward along the worst edge's normal; repeat a few times for corners
  let px = x, pz = z;
  for (let it = 0; it < 6; it++) {
    let dm = Infinity, nb = null;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], ex = b[0] - a[0], ez = b[1] - a[1], L = Math.hypot(ex, ez) || 1e-9;
      const d = ((px - a[0]) * -ez + (pz - a[1]) * ex) / L;
      if (d < dm) { dm = d; nb = [-ez / L, ex / L]; }
    }
    if (dm >= margin - 1e-4) break;
    px += nb[0] * (margin - dm); pz += nb[1] * (margin - dm);
  }
  return { d: dMin, to: [px, pz] };
}
function polyCentroid(poly) {
  let x = 0, z = 0; for (const p of poly) { x += p[0]; z += p[1]; } return [x / poly.length, z / poly.length];
}

// ---------------------------------------------------------------- feet planted while the body moves
export function plantFeet(rig, feet = ['Left', 'Right']) {
  return feet.map((s) => ({ s, p: rig.map[s + 'Foot'].getWorldPosition(V()), q: rig.map[s + 'Foot'].getWorldQuaternion(new THREE.Quaternion()) }));
}
export function replant(rig, pins) {
  for (const k of pins) legIK(rig.map[k.s + 'UpLeg'], rig.map[k.s + 'Leg'], rig.map[k.s + 'Foot'], k.p, 1, k.q);
  rig.group.updateMatrixWorld(true);
}

/** Make the current pose stand: lowest sole on the floor, the COM over the base of support (at least `margin`
 * inside its edge), feet kept where they are. Returns { inside, margin, moved }. */
export function standUp(rig, margin = 0.02) {
  rig.group.updateMatrixWorld(true);
  let S = support(rig);
  moveHipsWorld(rig, (p) => { p.y -= S.floor; });
  S = support(rig);
  const pins = plantFeet(rig, S.feet);
  let moved = 0;
  for (let it = 0; it < 8; it++) {
    const c = centreOfMass(rig);
    const r = insidePoly(S.poly, c.x, c.z, margin);
    if (r.d >= margin - 1e-3) break;
    const dx = r.to[0] - c.x, dz = r.to[1] - c.z;
    moveHipsWorld(rig, (p) => { p.x += dx * 1.08; p.z += dz * 1.08; });
    replant(rig, pins);
    moved += Math.hypot(dx, dz);
    // a leg that cannot reach its pin any more (straight) lifts the foot: lower the body until it reaches
    let lift = 0; for (const k of pins) lift = Math.max(lift, rig.map[k.s + 'Foot'].getWorldPosition(_a).distanceTo(k.p));
    if (lift > 0.002) { moveHipsWorld(rig, (p) => { p.y -= lift; }); replant(rig, pins); }
  }
  const c = centreOfMass(rig), r = insidePoly(support(rig).poly, c.x, c.z, 0);
  return { inside: r.d >= 0, edge: r.d, moved };
}

// ---------------------------------------------------------------- quiet-standing sway (intermittent control)
const G = 9.81;
const minJerk = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * t * (10 - 15 * t + 6 * t * t); };
// Gaussian noise
function gauss() { let u = 0, v = 0; while (u === 0) u = Math.random(); while (v === 0) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

/** One horizontal axis of the COM pendulum, displacement x (m) from the drifting reference. */
class Pendulum {
  constructor(o) {
    Object.assign(this, { h: 0.93, kappa: 0.9, kp: 4.0, kd: 2.6, dead: 0.0006, refr: 0.3, delay: 0.15, noise: 0.012, ramb: 0.0025, rambTau: 8 }, o);
    this.x = 0; this.v = 0; this.u = 0; this.ref = 0; this.last = -1; this.t = 0; this.hist = []; this.queue = []; this.acc = 0;
  }
  step(dt) {
    const w2 = G / this.h;
    // rambling: the reference point the body is held to wanders (Ornstein-Uhlenbeck, long correlation)
    this.ref += (-this.ref / this.rambTau) * dt + this.ramb * Math.sqrt(2 * dt / this.rambTau) * gauss();
    // sensed state is 'delay' old: keep a short history
    this.hist.push([this.t, this.x, this.v]);
    while (this.hist.length > 2 && this.hist[1][0] <= this.t - this.delay) this.hist.shift();
    const [ts, xs, vs] = this.hist[0];
    // predict the delayed state forward to now (the internal model) and to where the open-loop hold would take it
    const lag = this.t - ts, xp = xs + vs * lag, vp = vs;
    const err = xp + vp * 0.3 - this.ref;
    if (Math.abs(err) > this.dead && this.t - this.last >= this.refr) {
      // a ballistic correction, held open-loop until the next one ("throw and catch")
      this.u = -this.kp * (xp - this.ref) - this.kd * vp;
      this.last = this.t;
    }
    // falls with the unbalanced part of gravity (stiffness kappa of the load), pushed by the hold and by noise
    const drive = w2 * (1 - this.kappa) * this.x + this.u;
    this.acc = drive + this.noise * gauss() / Math.sqrt(Math.max(dt, 1e-3));
    // what the trunk answers (hip strategy): the deterministic drive, smoothed by the muscles' ~0.25 s response; the
    // white noise only reaches the body through the double integration above, never frame by frame
    this.accF = (this.accF || 0) + (drive - (this.accF || 0)) * (1 - Math.exp(-dt / 0.25));
    this.v += this.acc * dt; this.x += this.v * dt;
    this.v *= Math.exp(-0.4 * dt);   // tissue damping
    this.t += dt;
    return this.x;
  }
}

const SKIP = /^Hair/;
/**
 * Idle standing layer. Call update(rig, dt, opts) once a frame on top of the user's pose; it returns an undo record
 * for restore() (the pose stays editable). opts: { breathe, sway, shift, head } booleans.
 */
export class IdleStand {
  constructor() {
    this.ap = new Pendulum({ kappa: 0.9, ramb: 0.0025, noise: 0.005 });
    this.ml = new Pendulum({ kappa: 0.94, ramb: 0.0015, noise: 0.0035, kp: 5, kd: 3 });
    this.resp = new Breath();
    this.t = 0; this.w = 0; this.w0 = 0; this.w1 = 0; this.shiftT = -1; this.nextShift = 15 + Math.random() * 20; this.info = {};
  }
  hold() { this.held = true; }
  update(rig, dt, opts) {
    dt = Math.min(dt, 0.05);
    this.t += dt;
    const bones = rig.bones, saved = { q: [], hips: rig.map.Hips.position.clone() };
    for (const b of bones) saved.q.push(b.quaternion.clone());
    rig.group.updateMatrixWorld(true);
    const S0 = support(rig, 0.015);
    // only for a standing body: both feet down and the hips well above them
    const standing = S0.feet.length === 2 && rig.map.Hips.getWorldPosition(_a).y - S0.floor > 0.75;
    if (!standing) { this.info = { standing: false }; return saved; }
    const pins = plantFeet(rig, S0.feet);
    // 1. weight shift: blend toward the mirrored pose along a minimum-jerk path
    if (opts.shift) {
      if (this.shiftT < 0 && this.t > this.nextShift) { this.shiftT = 0; this.w0 = this.w; this.w1 = this.w > 0.5 ? 0 : 1; }
      if (this.shiftT >= 0) {
        this.shiftT += dt / 1.8;
        this.w = this.w0 + (this.w1 - this.w0) * minJerk(this.shiftT);
        if (this.shiftT >= 1) { this.shiftT = -1; this.nextShift = this.t + 15 + Math.random() * 30; }
      }
    } else if (this.w > 0) this.w = Math.max(0, this.w - dt / 1.8);
    const cRaw = centreOfMass(rig);
    if (this.w > 1e-3) {
      const m = this.mirrorQs(rig);
      bones.forEach((b, i) => { if (m[i]) b.quaternion.slerp(m[i], this.w); });
      rig.group.updateMatrixWorld(true);
      replant(rig, pins);
    }
    // where the COM is held: the authored pose's, its sideways offset from between the feet mirrored as the weight
    // goes over to the other leg
    const cA = centreOfMass(rig), mid = (pins[0].p.x + pins[1].p.x) / 2;
    cA.x = mid + (cRaw.x - mid) * (1 - 2 * this.w); cA.z = cRaw.z;
    const headRef = rig.map.Head.getWorldQuaternion(new THREE.Quaternion());
    // 2. breathing: ribcage / spine extension with the inhale, shoulders rise
    if (opts.breathe) breathe(rig, this.resp.step(dt));
    // 3. sway: the COM goes where the pendulum is; the ankles carry the body (whole body shift, feet planted)
    let sx = 0, sz = 0;
    if (opts.sway) { sz = this.ap.step(dt); sx = this.ml.step(dt); }
    for (let it = 0; it < 2; it++) {
      const c = centreOfMass(rig);
      const dx = cA.x + sx - c.x, dz = cA.z + sz - c.z;
      moveHipsWorld(rig, (p) => { p.x += dx * 1.1; p.z += dz * 1.1; });
      replant(rig, pins);
    }
    // hip strategy: the trunk tips a little against the ankle sway (anti-phase), about 0.1-0.3 deg
    if (opts.sway) addBody(rig, 'Spine', [-THREE.MathUtils.clamp(this.ap.accF * 6, -0.6, 0.6), 0, THREE.MathUtils.clamp(this.ml.accF * 4, -0.4, 0.4)]);
    // 4. head held level in space: take out most of the pitch / roll it picked up
    if (opts.head) {
      const h = rig.map.Head, hq = h.getWorldQuaternion(new THREE.Quaternion());
      const d = hq.clone().multiply(headRef.clone().invert());          // world rotation the head picked up
      const yaw = new THREE.Quaternion(0, d.y, 0, d.w).normalize();       // the turn about the vertical stays
      const swing = d.clone().multiply(yaw.invert());                      // pitch / roll
      const back = new THREE.Quaternion().slerp(swing.invert(), 0.75);
      setWorldQ(h, back.multiply(hq));
    }
    rig.group.updateMatrixWorld(true);
    const c = centreOfMass(rig), r = insidePoly(S0.poly, c.x, c.z, 0);
    this.info = { standing: true, com: c.clone(), poly: S0.poly, edge: r.d, w: this.w, sway: [sx, sz] };
    return saved;
  }
  mirrorQs(rig) {
    // per bone: the body rotation of the mirror bone, mirrored (x kept, y and z negated)
    const out = [];
    for (const b of rig.bones) {
      const k = b.userData.key;
      if (!k || SKIP.test(k)) { out.push(null); continue; }
      const src = (k.startsWith('Left') || k.startsWith('Right')) ? rig.map[mirrorName(k)] : b;
      if (!src) { out.push(null); continue; }
      const e = qToEuler(getBodyRotation(src));
      const q0 = b.quaternion.clone();
      setBodyRotation(b, eulerToQ([e[0], -e[1], -e[2]]));
      out.push(b.quaternion.clone()); b.quaternion.copy(q0);
    }
    return out;
  }
}
export function restore(rig, saved) {
  if (!saved) return;
  rig.bones.forEach((b, i) => b.quaternion.copy(saved.q[i]));
  rig.map.Hips.position.copy(saved.hips);
  rig.group.updateMatrixWorld(true);
}

// add a body-axis rotation (degrees: x flex, y turn, z side bend) on top of a bone's current rotation
const _bw = new THREE.Quaternion(), _bp = new THREE.Quaternion(), _bq = new THREE.Quaternion();
function addBody(rig, k, e) {
  const b = rig.map[k]; if (!b) return;
  const D = THREE.MathUtils.degToRad;
  rig.group.getWorldQuaternion(_bw); b.parent.getWorldQuaternion(_bp);
  _bq.setFromEuler(new THREE.Euler(D(e[0]), D(e[1]), D(e[2]), 'XYZ'));
  const r = _bw.clone().multiply(_bq).multiply(_bw.clone().invert());
  b.quaternion.premultiply(_bp.clone().invert().multiply(r).multiply(_bp));
  b.updateMatrixWorld(true);
}
// Respiratory volume generator (0 = end of a quiet expiration, 1 = a quiet tidal breath in, ~2 in a sigh).
// Inspiration is driven (a smooth rise over Ti); expiration is passive recoil, an exponential fall over Te.
export class Breath {
  constructor() { this.v = 0; this.ph = 'in'; this.t = 0; this.nextSigh = 150 + Math.random() * 150; this.clock = 0; this.next(); }
  next() {
    const g = () => { let s = 0; for (let i = 0; i < 4; i++) s += Math.random(); return (s - 2) / Math.sqrt(4 / 12); };   // ~N(0,1)
    const Ttot = Math.max(2.4, 3.6 * (1 + 0.2 * g()));                    // 16.7 a minute, ~20 % breath-to-breath variation
    this.sigh = this.clock > this.nextSigh;
    if (this.sigh) this.nextSigh = this.clock + 150 + Math.random() * 150;
    this.Ti = (this.sigh ? 1.7 : 1) * 0.42 * Ttot; this.Te = (this.sigh ? 1.6 : 1) * 0.58 * Ttot;
    this.pause = this.sigh ? 1.5 + Math.random() : 0;                        // post-sigh pause
    this.depth = (this.sigh ? 2.2 : 1) * Math.max(0.6, 1 + 0.15 * g()); this.v0 = this.v;
  }
  step(dt) {
    this.clock += dt; this.t += dt;
    if (this.ph === 'in') {
      const u = Math.min(1, this.t / this.Ti);
      this.v = this.v0 + (this.depth - this.v0) * (0.5 - 0.5 * Math.cos(Math.PI * u));
      if (u >= 1) { this.ph = 'ex'; this.t = 0; this.vTop = this.v; }
    } else {
      // passive recoil: v = vTop * exp(-t / tau), tau a quarter of Te; the last bit is the end-expiratory pause
      this.v = this.vTop * Math.exp(-this.t / (this.Te / 4));
      if (this.t >= this.Te + this.pause) { this.ph = 'in'; this.t = 0; this.next(); }
    }
    return this.v;
  }
}
function breathe(rig, br) {
  const add = [
    ['Spine1', [-0.6 * br, 0, 0]], ['Spine2', [-1.2 * br, 0, 0]], ['ChestUpper', [-0.8 * br, 0, 0]],
    ['Neck', [1.2 * br, 0, 0]], ['Head', [0.6 * br, 0, 0]],
    ['LeftShoulder', [0, 0, 1.4 * br]], ['RightShoulder', [0, 0, -1.4 * br]],
    ['LeftArm', [0, 0, -0.6 * br]], ['RightArm', [0, 0, 0.6 * br]],
  ];
  for (const [k, e] of add) addBody(rig, k, e);
}
export { minJerk };

// Forward bending with the lumbopelvic rhythm (Esola et al. 1996, Spine 21:71: of a 111 deg forward bend, 41.6 deg
// come from the lumbar spine and 69.4 deg from the hips; the lumbar spine leads early in the bend and the hips take
// over toward the end). bendDeg is the trunk's total forward inclination added to the pose; the pelvis tips forward
// over the thighs (the legs keep their direction, the feet stay planted) and standUp() then moves the hips back so
// the body stays over the feet, as a person does when touching their toes.
export function lumbopelvic(total) {
  const T = Math.max(0, Math.min(111, total));
  const lumbar = 41.6 * (1 - Math.pow(1 - T / 111, 1.6));
  return { lumbar, hip: T - lumbar };
}
export function forwardBend(rig, bendDeg, margin = 0.015) {
  rig.group.updateMatrixWorld(true);
  const pins = plantFeet(rig, support(rig, 0.02).feet);
  const { lumbar, hip } = lumbopelvic(bendDeg);
  const thighs = ['LeftUpLeg', 'RightUpLeg'].map((k) => rig.map[k]).filter(Boolean);
  const tq = thighs.map((b) => b.getWorldQuaternion(new THREE.Quaternion()));
  addBody(rig, 'Hips', [hip, 0, 0]);
  thighs.forEach((b, i) => setWorldQ(b, tq[i]));
  addBody(rig, 'Spine', [0.55 * lumbar, 0, 0]);       // L4-S1 move most
  addBody(rig, 'Spine1', [0.45 * lumbar, 0, 0]);
  addBody(rig, 'Neck', [-0.15 * bendDeg, 0, 0]);       // the head comes up a little to keep looking ahead
  rig.group.updateMatrixWorld(true);
  if (pins.length) replant(rig, pins);
  return { lumbar, hip, ...standUp(rig, margin) };
}
