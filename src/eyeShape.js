// Shared anime-eye outline (head-local, unscaled metres, relative to the eye centre).
// x grows toward the outer corner (character's left eye); the right eye is mirrored.
export const EYE_C = { x: 0.0475, y: -0.0335 }; // eye-local origin (the traced outline is placed relative to it)
import { TRACE } from './eyeTrace.js';
const K = 1.37;
// outline, iris and texture rectangle traced off the reference close-up (trace_eye.py -> eyeTrace.js)
export const UPPER = TRACE.upper;
export const LOWER = TRACE.lower;
export const IRIS = TRACE.iris;
export const EYE_K = K;
export const LASH_RECT = TRACE.lashRect;
export function bez(P, t) {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return [a * P[0][0] + b * P[1][0] + c * P[2][0] + d * P[3][0], a * P[0][1] + b * P[1][1] + c * P[2][1] + d * P[3][1]];
}
export function bezT(P, t) {
  const e = 1e-3;
  const p0 = bez(P, Math.max(0, t - e)), p1 = bez(P, Math.min(1, t + e));
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1], l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
}

// bounding box of the traced opening (sampled curves) -> texture rectangle and socket placement
const _pts = []; for (let i = 0; i <= 64; i++) { _pts.push(bez(UPPER, i / 64), bez(LOWER, i / 64)); }
const _bx = { x0: Math.min(..._pts.map((p) => p[0])), x1: Math.max(..._pts.map((p) => p[0])), y0: Math.min(..._pts.map((p) => p[1])), y1: Math.max(..._pts.map((p) => p[1])) };
export const EYE_RECT = TRACE.rect;
export const SOCKET = { dx: (_bx.x0 + _bx.x1) / 2, dy: (_bx.y0 + _bx.y1) / 2, rx: (_bx.x1 - _bx.x0) / 2 * 0.98, ry: (_bx.y1 - _bx.y0) / 2 * 0.98 };
