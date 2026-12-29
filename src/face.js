// Face layer for the CloneX body: every one of its ARKit blendshapes (51 on the head, lashes and brow lines, plus
// tongueOut on the inner mouth, and the rebuilt safety mask), driven from four sources that add up each frame:
//   presets (rig.exprW, set by setClonexExpression) + manual per-shape sliders + gaze + idle life (blink, saccades).
// The eyeballs are bones, not blendshapes: eyeLook* values also turn the LeftEye / RightEye bones, so the lids
// (blendshapes) and the eyeballs (bones) always move together, as ARKit face capture expects.
import * as THREE from 'three';

export const ARKIT_GROUPS = {
  'Eyes': ['eyeBlinkLeft', 'eyeBlinkRight', 'eyeSquintLeft', 'eyeSquintRight', 'eyeWideLeft', 'eyeWideRight',
    'eyeLookUpLeft', 'eyeLookUpRight', 'eyeLookDownLeft', 'eyeLookDownRight', 'eyeLookInLeft', 'eyeLookInRight', 'eyeLookOutLeft', 'eyeLookOutRight'],
  'Brows': ['browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight'],
  'Jaw': ['jawOpen', 'jawForward', 'jawLeft', 'jawRight'],
  'Mouth': ['mouthClose', 'mouthFunnel', 'mouthPucker', 'mouthLeft', 'mouthRight', 'mouthSmileLeft', 'mouthSmileRight',
    'mouthFrownLeft', 'mouthFrownRight', 'mouthDimpleLeft', 'mouthDimpleRight', 'mouthStretchLeft', 'mouthStretchRight',
    'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper', 'mouthPressLeft', 'mouthPressRight',
    'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthUpperUpLeft', 'mouthUpperUpRight'],
  'Cheeks, nose, tongue': ['cheekPuff', 'cheekSquintLeft', 'cheekSquintRight', 'noseSneerLeft', 'noseSneerRight', 'tongueOut'],
};
export const ARKIT_NAMES = Object.values(ARKIT_GROUPS).flat();

const EYE_YAW = THREE.MathUtils.degToRad(28), EYE_PITCH = THREE.MathUtils.degToRad(22);
// The CloneX eye is a flat anime lens set in a shallow socket, not a round eyeball: turned past ~10 deg its white
// rim comes out through the lids (measured: 19.7 deg at an idle glance pushed the sclera out at the temple side).
// The gaze still uses the full human range for where the eyes look (and for the eyeLook lid shapes); the bone
// turns by this fraction of it, so the iris shifts inside the opening and the lens stays under the lids.
const BALL_K = 0.36;

export function createFace(rig) {
  const targets = rig.morphMeshes.map((m) => ({ m, idx: Object.entries(m.morphTargetDictionary).map(([full, i]) => [full.slice(full.lastIndexOf('.') + 1), i]) }));
  const present = new Set(targets.flatMap((t) => t.idx.map(([n]) => n)));
  const st = {
    manual: {}, idle: true, gaze: { x: 0, y: 0 }, total: {}, action: null, linked: true, gazeOut: { x: 0, y: 0 },
    t: 0, blinkT: -1, nextSac: 0.8, jump: false, eyeLock: 0,
  };
  // eye bones: yaw about the head's up axis, pitch about its side axis, both taken in the parent's rest frame
  const eyes = ['LeftEye', 'RightEye'].map((k) => rig.map[k]).filter(Boolean).map((b) => {
    const pq = new THREE.Quaternion(); b.parent.getWorldQuaternion(pq);
    if (b.parent.userData.restWorldQ) pq.copy(b.parent.userData.restWorldQ);
    const inv = pq.clone().invert();
    return { b, rest: b.userData.restLocalQ.clone(), up: new THREE.Vector3(0, 1, 0).applyQuaternion(inv), side: new THREE.Vector3(1, 0, 0).applyQuaternion(inv) };
  });
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  const head = rig.map.Head, tw = new THREE.Vector3(), ep = new THREE.Vector3(), hq = new THREE.Quaternion();
  // gaze (normalised -1..1, +x to the character's left, +y up) that points both eyes at a target in rig space
  function gazeAt(target) {
    rig.group.localToWorld(tw.copy(target));
    ep.set(0, 0, 0); for (const e of eyes) ep.add(e.b.getWorldPosition(new THREE.Vector3())); ep.multiplyScalar(1 / Math.max(1, eyes.length));
    const d = tw.sub(ep);
    head.getWorldQuaternion(hq);
    d.applyQuaternion(hq.invert()).applyQuaternion(head.userData.restWorldQ || qa.identity());
    const yaw = Math.atan2(d.x, Math.max(1e-3, d.z)), up = Math.atan2(d.y, Math.hypot(d.x, d.z));
    return { x: THREE.MathUtils.clamp(yaw / EYE_YAW, -1, 1), y: THREE.MathUtils.clamp(up / EYE_PITCH, -1, 1) };
  }

  // ---- eyes, lids and head, after the oculomotor literature (all angles in degrees, +x = to the character's left)
  //  * blink rate: 17 a minute at rest (Bentivoglio et al. 1997, Mov Disord 12:1028; 26 in conversation, 4.5 reading);
  //    intervals drawn from a gamma(2) distribution with that mean.
  //  * blink kinematics: the lid falls fast and rises about twice as slowly (Evinger et al. 1991, IOVS 32:387;
  //    Caffier et al. 2003, Eur J Appl Physiol 89:319: ~0.25 s in all for an alert person); some spontaneous blinks
  //    are incomplete.
  //  * saccades follow the main sequence: duration ~ 21 ms + 2.2 ms per degree (Carpenter 1988; Bahill et al. 1975),
  //    with a smooth bell-shaped velocity profile; slow target motion is followed by pursuit instead.
  //  * fixational microsaccades, about 1-2 a second and well under a degree (Engbert & Kliegl 2003, Vision Res 43:1035).
  //  * lid saccades: the upper lid follows the vertical eye position (Becker & Fuchs 1988, J Neurophysiol 60:1227).
  //  * gaze-evoked blinks: a blink goes with nearly every gaze shift over ~33 deg (Evinger et al. 1994, Exp Brain Res
  //    100:337).
  //  * eye-head coordination: the head joins in only when the eye would end up past its customary range, about
  //    +-18 deg horizontally, and then takes ~0.77 of the excess (Stahl 1999, Exp Brain Res 126:41); the head is
  //    slower than the eyes, and the eyes counter-rotate (vestibulo-ocular reflex) so the gaze stays on target.
  const GX = 50, GY = 35;                                     // gaze slider +-1 -> degrees of gaze
  const EYE_ONLY = { x: 18, y: 10 }, HEAD_SLOPE = { x: 0.77, y: 0.6 };
  const gamma2 = (mean) => -0.5 * mean * (Math.log(1 - Math.random()) + Math.log(1 - Math.random()));
  Object.assign(st, { eye: { x: 0, y: 0 }, sacc: null, fix: { x: 0, y: 0 }, micro: { x: 0, y: 0 }, nextMicro: 0.5,
    head: { x: 0, y: 0 }, headV: { x: 0, y: 0 }, blinkAmp: 1, nextBlink: gamma2(60 / 17), blinkRate: 14 });   // + the gaze-evoked blinks below = ~17 a minute in all
  const mj = (u) => u * u * u * (10 - 15 * u + 6 * u * u);
  function startBlink(amp = 1) { if (st.blinkT < 0) { st.blinkT = 0; st.blinkAmp = amp; } }
  // where the eyes should look (degrees, in head-rest space), from the gaze sliders, the action and idle fixations
  function gazeTarget() {
    const act = st.linked ? st.action : null, spot = act ? act.spot || 0 : 0;
    let x = st.gaze.x * GX + (st.idle ? (st.fix.x + st.micro.x) * (1 - 0.7 * spot) : 0);
    let y = st.gaze.y * GY + (st.idle ? (st.fix.y + st.micro.y) * (1 - 0.7 * spot) : 0);
    if (act && spot > 0 && act.target) { const g = gazeAt(act.target); x = x * (1 - spot) + g.x * EYE_YAW_D * spot; y = y * (1 - spot) + g.y * EYE_PITCH_D * spot; }
    return { x: THREE.MathUtils.clamp(x, -70, 70), y: THREE.MathUtils.clamp(y, -45, 45) };
  }
  function update(dt) {
    dt = Math.min(dt, 0.1);
    st.t += dt;
    let blink = 0;
    if (st.idle) {
      st.nextBlink -= dt;
      if (st.nextBlink <= 0) { startBlink(Math.random() < 0.2 ? 0.75 + 0.2 * Math.random() : 1); st.nextBlink = Math.max(0.4, gamma2(60 / st.blinkRate)); }
      // idle fixations: small shifts held 0.6-2.5 s, now and then a look further away (which brings the head along)
      st.nextSac -= dt;
      if (st.nextSac <= 0) {
        st.nextSac = 0.6 + Math.random() * 1.9;
        const far = Math.random() < 0.12;
        st.fix = far ? { x: (Math.random() < 0.5 ? -1 : 1) * (20 + Math.random() * 18), y: (Math.random() - 0.5) * 10 }
          : { x: (Math.random() - 0.5) * 10, y: (Math.random() - 0.5) * 4.4 };
        if (far) st.nextSac = 1.2 + Math.random() * 1.5;
        st.jump = true;
      }
      st.nextMicro -= dt;
      if (st.nextMicro <= 0) { st.nextMicro = 0.3 + Math.random() * 0.9; const a = Math.random() * 2 * Math.PI, r = 0.25 + Math.random() * 0.5; st.micro = { x: r * Math.cos(a), y: r * Math.sin(a) }; st.jump = true; }
    } else { st.fix = { x: 0, y: 0 }; st.micro = { x: 0, y: 0 }; }
    if (st.blinkT >= 0) {
      st.blinkT += dt;
      const tc = 0.085, th = 0.02, to = 0.17, u = st.blinkT;           // close, hold, reopen (s)
      blink = u < tc ? mj(u / tc) : u < tc + th ? 1 : 1 - mj(Math.min(1, (u - tc - th) / to));
      blink *= st.blinkAmp;
      if (u >= tc + th + to) st.blinkT = -1;
    }
    // saccade / pursuit toward the target
    const T = gazeTarget(), E = st.eye;
    if (st.sacc) {
      const S = st.sacc; S.t += dt; const k = mj(Math.min(1, S.t / S.d));
      E.x = S.x0 + (S.x1 - S.x0) * k; E.y = S.y0 + (S.y1 - S.y0) * k;
      if (S.t >= S.d) st.sacc = null;
    } else {
      const A = Math.hypot(T.x - E.x, T.y - E.y);
      if (A > 1.5 || (st.jump && A > 0.1)) {
        st.jump = false;
        st.sacc = { t: 0, d: (21 + 2.2 * A) / 1000, x0: E.x, y0: E.y, x1: T.x, y1: T.y };
        // a large gaze shift brings a blink with it (Evinger 1994): none below 15 deg, nearly always above 33
        if (st.idle && Math.random() < THREE.MathUtils.clamp((A - 15) / 18, 0, 0.97)) startBlink(1);
      } else { const k = 1 - Math.exp(-dt * 14); E.x += (T.x - E.x) * k; E.y += (T.y - E.y) * k; }   // pursuit
    }
    // head: takes part of whatever the eye would hold past its customary range; a slower, critically damped move
    const want = (g, ax) => { const ex = Math.abs(g) - EYE_ONLY[ax]; return ex > 0 ? Math.sign(g) * HEAD_SLOPE[ax] * ex : 0; };
    const H = st.head, V = st.headV, w = 12;
    for (const ax of ['x', 'y']) {
      const tgt = want(T[ax], ax);
      // exact step of a critically damped spring: stable and smooth at any frame time (no per-frame overshoot)
      const e = H[ax] - tgt, c = V[ax] + w * e, ex = Math.exp(-w * dt);
      H[ax] = tgt + (e + c * dt) * ex; V[ax] = (V[ax] - w * c * dt) * ex;
    }
    apply(blink, { x: E.x - H.x, y: E.y - H.y });
  }
  const EYE_YAW_D = THREE.MathUtils.radToDeg(EYE_YAW), EYE_PITCH_D = THREE.MathUtils.radToDeg(EYE_PITCH);
  // one frame of the face from all layers. eyeDeg: where the eyes point in the head (degrees); without it (clip
  // baking) the eyes look ahead, or at the action's target
  function apply(blink = 0, eyeDeg = null, bake = false) {
    const act = st.linked || bake ? st.action : null, spot = act ? act.spot || 0 : 0;
    let gx, gy;
    if (eyeDeg) { gx = eyeDeg.x / EYE_YAW_D; gy = eyeDeg.y / EYE_PITCH_D; }
    else {
      gx = 0; gy = 0;
      if (act && spot > 0 && act.target) { const g = gazeAt(act.target); gx = g.x * spot; gy = g.y * spot; }
    }
    gx = THREE.MathUtils.clamp(gx, -1, 1); gy = THREE.MathUtils.clamp(gy, -1, 1); st.gazeOut = { x: gx, y: gy };
    // lid saccades: the upper lid rides with the eye when it looks down (Becker & Fuchs 1988)
    const lid = Math.max(0, -gy) * 0.12;   // the eyeLookDown shapes already lower the lid most of the way
    blink = Math.min(1, blink + lid * (1 - blink));
    const tot = {};
    const add = (n, v) => { if (v) tot[n] = (tot[n] || 0) + v; };
    if (!bake) for (const [n, w] of Object.entries(rig.exprW)) for (const [k, v] of Object.entries((rig.exprPresets || {})[n] || {})) add(k, v * w);
    if (!bake) for (const [n, v] of Object.entries(st.manual)) add(n, v);
    if (act) for (const [n, v] of Object.entries(act.shapes)) add(n, v);
    // gaze: +x = to the character's left. Left eye looks out to its left, right eye looks in.
    add(gx > 0 ? 'eyeLookOutLeft' : 'eyeLookInLeft', Math.abs(gx)); add(gx > 0 ? 'eyeLookInRight' : 'eyeLookOutRight', Math.abs(gx));
    add(gy > 0 ? 'eyeLookUpLeft' : 'eyeLookDownLeft', Math.abs(gy)); add(gy > 0 ? 'eyeLookUpRight' : 'eyeLookDownRight', Math.abs(gy));
    add('eyeBlinkLeft', blink); add('eyeBlinkRight', blink);
    for (const k in tot) tot[k] = THREE.MathUtils.clamp(tot[k], 0, 1);
    st.total = tot;
    for (const { m, idx } of targets) for (const [n, i] of idx) m.morphTargetInfluences[i] = tot[n] || 0;
    // eyeballs from the eyeLook values (so manual eyeLook sliders and presets turn the eyes too)
    const v = (n) => tot[n] || 0;
    const yawL = (v('eyeLookOutLeft') - v('eyeLookInLeft')) * EYE_YAW, yawR = (v('eyeLookInRight') - v('eyeLookOutRight')) * EYE_YAW;
    const pL = (v('eyeLookDownLeft') - v('eyeLookUpLeft')) * EYE_PITCH, pR = (v('eyeLookDownRight') - v('eyeLookUpRight')) * EYE_PITCH;
    // eyeLock: while the mech face cover is open the eyeballs ride on the cover, which is moved in rest space; a turned
    // eye bone would swing them about their old centre and off the cover, so they are held straight
    const fr = 1 - st.eyeLock;
    eyes.forEach((e, i) => {
      qa.setFromAxisAngle(e.up, (i === 0 ? yawL : yawR) * fr * BALL_K); qb.setFromAxisAngle(e.side, (i === 0 ? pL : pR) * fr * BALL_K);
      e.b.quaternion.copy(qa).multiply(qb).multiply(e.rest);
    });
  }
  // the head's share of the gaze shift, put on the neck and head for this frame only (headRestore takes it off)
  const _gq = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _eq = new THREE.Quaternion(), _eu = new THREE.Euler();
  const NECK = [['Neck', 0.3], ['NeckUpper', 0.2], ['Head', 0.5]].filter(([k]) => rig.map[k]);
  function headApply() {
    const H = st.head; if (Math.abs(H.x) < 0.05 && Math.abs(H.y) < 0.05) return null;
    const saved = NECK.map(([k]) => [rig.map[k], rig.map[k].quaternion.clone()]);
    rig.group.getWorldQuaternion(_gq);
    for (const [k, f] of NECK) {
      const b = rig.map[k]; b.parent.updateWorldMatrix(true, false); b.parent.getWorldQuaternion(_pq);
      _eq.setFromEuler(_eu.set(THREE.MathUtils.degToRad(-H.y * f), THREE.MathUtils.degToRad(H.x * f), 0, 'YXZ'));
      const r = _gq.clone().multiply(_eq).multiply(_gq.clone().invert());
      b.quaternion.premultiply(_pq.clone().invert().multiply(r).multiply(_pq));
      b.updateMatrixWorld(true);
    }
    return saved;
  }
  const headRestore = (saved) => { if (saved) for (const [b, q] of saved) b.quaternion.copy(q); };
  return { st, update, apply, present, headApply, headRestore, setManual: (n, v) => { st.manual[n] = v; }, reset: () => { st.manual = {}; } };
}
