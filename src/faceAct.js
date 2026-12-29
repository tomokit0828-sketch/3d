// Facial action tracks: what the face and eyes do during each motion, keyed in the motion's own time.
// Keys mix the face presets (Joy, Determined ...) and raw ARKit shapes; between keys the values ease (smoothstep).
// Gaze: every track names a world target the eyes hold onto (a gymnast "spots" the landing, a fighter keeps the
// opponent in view through the spin, a walker looks ahead); `spot` blends from free gaze (0) to the target (1).
import * as THREE from 'three';
import { ACRO } from './poses.js';

const E = (o) => o;
export const FACE_ACTIONS = {
  backflip: {
    target: (M) => [M.land_dx || 0, 0, M.land_dz || 0],
    keys: [
      [0.0, E({ spot: 0 })],
      [0.3, E({ Determined: 0.8, spot: 0.2 })],                                   // crouch: set the jaw, eyes on the floor ahead
      [0.5, E({ Determined: 0.6, jawOpen: 0.25, mouthStretchLeft: 0.7, mouthStretchRight: 0.7, mouthLowerDownLeft: 0.3, mouthLowerDownRight: 0.3, eyeSquintLeft: 0.5, eyeSquintRight: 0.5, spot: 0 })],   // take-off exertion
      [0.72, E({ eyeWideLeft: 0.85, eyeWideRight: 0.85, browInnerUp: 0.6, browOuterUpLeft: 0.5, browOuterUpRight: 0.5, mouthFunnel: 0.3, jawOpen: 0.08, spot: 0.3 })],   // inverted: wide-eyed focus
      [0.95, E({ eyeWideLeft: 0.3, eyeWideRight: 0.3, mouthPressLeft: 0.4, mouthPressRight: 0.4, spot: 1 })],    // spotting the landing
      [1.14, E({ eyeSquintLeft: 0.6, eyeSquintRight: 0.6, cheekSquintLeft: 0.3, cheekSquintRight: 0.3, mouthPressLeft: 0.6, mouthPressRight: 0.6, jawOpen: 0.06, spot: 1 })],   // impact
      [1.5, E({ Joy: 0.85, spot: 0.2 })],
      [2.1, E({ Joy: 0.35, spot: 0 })],
    ],
  },
  sideflip: {
    target: (M) => [M.land_dx || 0, 0, M.land_dz || 0],
    keys: [
      [0.0, E({ spot: 0 })],
      [0.3, E({ Determined: 0.7, spot: 0.3 })],
      [0.5, E({ jawOpen: 0.2, mouthStretchLeft: 0.4, mouthStretchRight: 0.4, browDownLeft: 0.5, browDownRight: 0.5, spot: 0.2 })],
      [0.75, E({ eyeWideLeft: 0.4, eyeWideRight: 0.4, mouthPucker: 0.3, spot: 0.6 })],
      [1.13, E({ eyeSquintLeft: 0.5, eyeSquintRight: 0.5, mouthPressLeft: 0.5, mouthPressRight: 0.5, spot: 1 })],
      [1.5, E({ Fun: 0.9, spot: 0.1 })],
      [2.1, E({ Fun: 0.4, spot: 0 })],
    ],
  },
  tornado: {
    target: () => [0, 1.5, 3],                                                    // the opponent in front: held through the spin
    keys: [
      [0.0, E({ Determined: 0.3, spot: 1 })],
      [0.3, E({ Determined: 0.9, spot: 1 })],
      [0.55, E({ Determined: 0.6, jawOpen: 0.15, spot: 1 })],
      [0.78, E({ jawOpen: 0.42, mouthStretchLeft: 1, mouthStretchRight: 1, mouthLowerDownLeft: 0.6, mouthLowerDownRight: 0.6, mouthUpperUpLeft: 0.6, mouthUpperUpRight: 0.6, browDownLeft: 1, browDownRight: 1, eyeSquintLeft: 0.8, eyeSquintRight: 0.8, cheekSquintLeft: 0.5, cheekSquintRight: 0.5, noseSneerLeft: 0.7, noseSneerRight: 0.7, spot: 1 })],   // the kick: kiai
      [0.95, E({ jawOpen: 0.25, browDownLeft: 0.7, browDownRight: 0.7, spot: 1 })],
      [1.1, E({ Determined: 0.8, spot: 1 })],
      [2.0, E({ Smirk: 0.7, spot: 1 })],
    ],
  },
  // walk: phase 0..1 of a stride pair. Relaxed, a light smile, eyes ahead with a slight downward glance on each step
  walk: {
    target: () => [0, 1.2, 6], cyclic: true,
    keys: [
      [0.0, E({ Fun: 0.25, spot: 0.8 })],
      [0.25, E({ Fun: 0.25, jawOpen: 0.03, spot: 0.7 })],
      [0.5, E({ Fun: 0.25, spot: 0.8 })],
      [0.75, E({ Fun: 0.25, jawOpen: 0.03, spot: 0.7 })],
      [1.0, E({ Fun: 0.25, spot: 0.8 })],
    ],
  },
  // aiming down the sights: the left eye shut, the right squinted along the barrel
  gun: {
    target: () => [-0.25, 1.45, 5],
    keys: [[0, E({ eyeBlinkLeft: 0.9, eyeSquintLeft: 0.6, eyeSquintRight: 0.35, browDownLeft: 0.6, browDownRight: 0.4, mouthPressLeft: 0.5, mouthPressRight: 0.5, cheekSquintLeft: 0.4, spot: 1 })]],
  },
};

const sm = (x) => x * x * (3 - 2 * x);
/** Face action at time t (seconds for acrobatics, phase for walk): { shapes, spot, target: Vector3 (rig space) } */
export function actionFace(kind, t, presets) {
  const A = FACE_ACTIONS[kind]; if (!A) return null;
  const K = A.keys;
  let a = K[0], b = K[K.length - 1], u = 0;
  if (t <= K[0][0]) { a = b = K[0]; }
  else if (t >= K[K.length - 1][0]) { a = b = K[K.length - 1]; }
  else for (let i = 0; i < K.length - 1; i++) if (t >= K[i][0] && t <= K[i + 1][0]) { a = K[i]; b = K[i + 1]; u = sm((t - a[0]) / Math.max(1e-6, b[0] - a[0])); break; }
  const expand = (o) => {                       // presets -> ARKit shapes
    const r = {};
    for (const [k, v] of Object.entries(o)) {
      if (k === 'spot') continue;
      if (presets[k]) for (const [s, w] of Object.entries(presets[k])) r[s] = (r[s] || 0) + w * v;
      else r[k] = (r[k] || 0) + v;
    }
    return r;
  };
  const ea = expand(a[1]), eb = expand(b[1]), shapes = {};
  for (const k of new Set([...Object.keys(ea), ...Object.keys(eb)])) shapes[k] = (ea[k] || 0) * (1 - u) + (eb[k] || 0) * u;
  const spot = (a[1].spot || 0) * (1 - u) + (b[1].spot || 0) * u;
  return { shapes, spot, target: new THREE.Vector3(...A.target(ACRO[kind] || {})) };
}
