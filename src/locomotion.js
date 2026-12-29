// Walking as a person does it, around the normative gait cycle of poses.js (walkCycle):
//  - speed: stride length, stride time and the joint excursions follow the walking speed (gaitParams);
//  - gait initiation (Crenna & Frigo 1991, J Physiol 437:635): before the first step the centre of pressure moves
//    back and toward the stepping leg, which tips the body forward and over the stance leg; the first stride then
//    grows to full length over about a step and a half;
//  - gait termination: a stop is made over the next step, the stride shrinking to nothing, then the body settles into
//    the standing pose;
//  - stride-to-stride fluctuation: stride time varies by ~2 % with long-range (fractal) correlations
//    (Hausdorff et al. 1995 J Appl Physiol 78:349, 1996 80:1448: DFA alpha ~0.76), and stride length with it;
//  - gaze (Patla & Vickers 2003 Exp Brain Res 148:133): most of the time a "travel fixation" carried along with the
//    body on the path ahead, now and then a fixation on the ground where the foot will land about two steps later
//    (~0.8-1 s before it does), and an occasional glance aside;
//  - root motion: the body travels forward by exactly the distance the stance foot is carried back (advance), so the
//    planted foot does not slide on the floor (the cycle itself is computed in place, the viewer moves the body);
//  - body lean follows the motion: the trunk tips by the angle the inverted-pendulum balance asks for,
//    theta = atan(a / g), a = the body's forward acceleration (Winter 1995 Gait & Posture 3:193; Hof 2008 J Biomech
//    41:2324 for the CoM leading the base when speeding up, lagging it when braking). Measured from the root motion
//    itself, so a start, a stop and a speed change on the slider all show: forward while speeding up, back while
//    braking, nothing at a steady speed (the steady-speed lean stays in gaitParams). Spread down the spine, the
//    head held level (vestibular head stabilisation, Pozzo et al. 1990 Exp Brain Res 82:97).
import * as THREE from 'three';
import { walkCycle, gaitParams, GAIT_V0, snapshot, walkAdvance } from './poses.js';

const mj = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * t * (10 - 15 * t + 6 * t * t); };
function gauss() { let u = 0, v = 0; while (u === 0) u = Math.random(); while (v === 0) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
// 1/f^beta noise from AR(1) processes with time constants 1..256 strides; variance weights tau^(beta-1) give the
// spectrum's slope. beta = 2*alpha - 1 = 0.52 for alpha 0.76. Unit variance.
class FractalNoise {
  constructor(alpha = 0.76) {
    const beta = 2 * alpha - 1;
    this.tau = [1, 4, 16, 64, 256];
    const w = this.tau.map((t) => Math.pow(t, (beta - 1) / 2)); const n = Math.sqrt(w.reduce((s, x) => s + x * x, 0));
    this.w = w.map((x) => x / n); this.x = this.tau.map(() => gauss());
  }
  step() {
    let s = 0;
    this.tau.forEach((T, i) => { const a = Math.exp(-1 / T); this.x[i] = a * this.x[i] + Math.sqrt(1 - a * a) * gauss(); s += this.w[i] * this.x[i]; });
    return s;
  }
}
const APA = 0.45;          // s, anticipatory postural adjustment before the first step

export class Walker {
  constructor() {
    this.state = 'idle'; this.phase = 0; this.a = 0; this.speed = GAIT_V0; this.t = 0;
    this.nT = new FractalNoise(); this.nL = new FractalNoise(); this.kT = 1; this.kL = 1; this.kLs = 1; this.noise = true;
    this.gz = { mode: 'travel', t: 0, until: 0, target: new THREE.Vector3(0, 0.5, 4.5) };
    this.from = null; this.blend = 1; this.advance = 0;
    this.vS = 0; this.aS = 0; this.leanDeg = 0;
  }
  get active() { return this.state !== 'idle'; }
  get walking() { return this.state === 'start' || this.state === 'walk' || this.state === 'apa'; }
  start(rig) {
    if (this.state === 'walk' || this.state === 'start' || this.state === 'apa') return;
    if (this.state === 'stop') { this.state = 'walk'; this.a0 = this.a; this.t = 0; this.state = 'start'; this.ramp0 = this.a; return; }
    this.state = 'apa'; this.t = 0; this.phase = 0.5; this.a = 0; this.ramp0 = 0;
    this.from = snapshot(rig); this.blend = 0;
  }
  stop() { if (this.state === 'walk' || this.state === 'start' || this.state === 'apa') { this.state = 'stop'; this.a0 = this.a; this.t = 0; } }
  params() { return gaitParams(this.speed * this.kLs, this.a); }
  /** advance and pose the body; returns 'done' when a stop has finished */
  update(rig, dt) {
    if (this.state === 'idle') return null;
    dt = Math.min(dt, 0.1);
    this.t += dt;
    const P0 = gaitParams(this.speed);
    const T = P0.T * this.kT;
    let done = null;
    if (this.state === 'apa') { this.a = 0; if (this.t >= APA) { this.state = 'start'; this.t = 0; } }
    else if (this.state === 'start') { this.a = this.ramp0 + (1 - this.ramp0) * mj(this.t / (0.75 * T)); if (this.t >= 0.75 * T) { this.state = 'walk'; this.a = 1; } }
    else if (this.state === 'stop') { this.a = this.a0 * (1 - mj(this.t / (0.55 * T))); if (this.t >= 0.55 * T) { this.a = 0; done = 'done'; } }
    this.advance = 0;
    if (this.state !== 'apa') {
      const before = this.phase;
      this.phase = (this.phase + dt / T) % 1;
      this.advance = walkAdvance(rig, this.params()) * dt / T;   // root motion: the planted foot stays put on the floor
      // a new step (heel strike at 0 or 0.5): draw the next stride's time and length
      if ((before < 0.5 && this.phase >= 0.5) || this.phase < before) {
        if (this.noise) {
          this.kT = 1 + 0.02 * this.nT.step();
          this.kL = 1 + 0.025 * (0.6 * this.nL.step() - 0.5 * (this.kT - 1) / 0.02);   // a longer stride takes a little less time per metre
        }
        this.onStep();
      }
    }
    this.kLs += (this.kL - this.kLs) * (1 - Math.exp(-dt / 0.35));   // eased, so the planted foot does not jump
    walkCycle(rig, this.phase, this.params());
    this.motionLean(rig, dt);
    // anticipatory adjustment: the body tips forward and over the stance (right) leg before the left leg steps off
    const e = this.state === 'apa' ? Math.sin(Math.PI * 0.5 * Math.min(1, this.t / APA)) : this.state === 'start' ? 1 - mj(this.t / (0.4 * T)) : 0;
    if (e > 0) {
      const h = rig.map.Hips, par = h.parent, w = h.getWorldPosition(new THREE.Vector3());
      w.x -= 0.022 * e; w.z += 0.012 * e;
      h.position.copy(par.worldToLocal(w)); rig.group.updateMatrixWorld(true);
    }
    // blend in from the pose the body had when it set off
    if (this.from && this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / 0.5);
      const s = mj(this.blend);
      rig.bones.forEach((b, i) => { b.quaternion.slerpQuaternions(this.from[i][0], b.quaternion.clone(), s); b.position.lerpVectors(this.from[i][1], b.position.clone(), s); });
      rig.group.updateMatrixWorld(true);
      if (this.blend >= 1) this.from = null;
    }
    this.gaze(dt);
    if (done) { this.state = 'idle'; return 'done'; }
    return null;
  }
  /** trunk lean from the body's forward acceleration (see the header); applied in world space about the body's left-right axis */
  motionLean(rig, dt) {
    if (dt <= 0) return;
    const v = this.advance / dt, vPrev = this.vS;
    this.vS += (v - this.vS) * (1 - Math.exp(-dt / 0.12));
    const acc = (this.vS - vPrev) / dt;
    this.aS += (acc - this.aS) * (1 - Math.exp(-dt / 0.25));
    // braking is taken mostly by the leading leg while the trunk's own inertia carries it on (gait termination:
    // Jaeger & Vanitchatchavan 1992 J Biomech 25:1233), so the backward lean is kept small
    const th = Math.atan2(this.aS, 9.81) * 180 / Math.PI;
    const target = Math.max(-4, Math.min(12, th * (th >= 0 ? 0.85 : 0.4)));
    this.leanDeg += (target - this.leanDeg) * (1 - Math.exp(-dt / 0.15));
    leanTrunk(rig, this.leanDeg);
  }
  // per step: maybe a look at the ground where a foot lands two steps on, or a glance aside
  onStep() {
    const g = this.gz; if (g.mode !== 'travel') return;
    const r = Math.random(), P = gaitParams(this.speed);
    if (r < 0.3) {
      const step = P.v * P.T / 2;   // m
      g.mode = 'foot'; g.t = 0; g.until = 0.5 + Math.random() * 0.35;
      g.target.set((this.phase < 0.5 ? 1 : -1) * 0.1, 0, 0.12 + 2 * step);
    } else if (r < 0.36) {
      g.mode = 'aside'; g.t = 0; g.until = 0.7 + Math.random() * 0.5;
      g.target.set((Math.random() < 0.5 ? -1 : 1) * (2 + Math.random()), 1.2 + Math.random() * 0.6, 2.2);
    }
  }
  gaze(dt) {
    const g = this.gz, P = gaitParams(this.speed);
    g.t += dt;
    if (g.mode === 'foot') g.target.z -= P.v * this.a * dt;           // the spot on the floor comes closer as we walk
    if (g.mode !== 'travel' && g.t >= g.until) { g.mode = 'travel'; g.t = 0; }
    if (g.mode === 'travel') g.target.set(0, 0.55, 4.5);                // path ahead, carried along with the body
  }
}

// tip the trunk forward (deg > 0) about the world left-right axis of the body (the body walks along its +Z):
// shared over the three spine bones, the neck and head turned back so the eyes stay level
const _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _ax = new THREE.Vector3();
export function leanTrunk(rig, deg) {
  if (Math.abs(deg) < 0.05) return;
  rig.group.updateMatrixWorld(true);
  _ax.set(1, 0, 0).transformDirection(rig.group.matrixWorld).normalize();
  const rotW = (b, d) => { if (!b) return; b.parent.getWorldQuaternion(_p);
    _q.setFromAxisAngle(_ax, d * Math.PI / 180); b.quaternion.premultiply(_p.clone().invert().multiply(_q).multiply(_p)); b.updateMatrixWorld(true); };
  const m = rig.map;
  rotW(m.Spine, deg * 0.45); rotW(m.Spine1, deg * 0.3); rotW(m.Spine2, deg * 0.25);
  rotW(m.Neck, -deg * 0.5); rotW(m.Head, -deg * 0.4);
}
