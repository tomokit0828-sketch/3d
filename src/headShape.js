// Head shape parameters (head-local, unscaled metres; multiplied by HS in head.js) and the
// signed-distance function built from them. Pure math, no three.js, so it can also be run by the
// silhouette-fitting script that matches these numbers to the reference images.
// fitted to the bald 4-view reference (silhouette IoU 0.9843)
export const HEAD = {
  base: { c: [0, -0.012, 0.0], r: [0.084, 0.112, 0.09] }, // single smooth core; the fitted correction field does the shaping
  cranium: { c: [0, 0.014, -0.012], r: [0.0844, 0.0882, 0.0838] },
  forehead: { c: [0, 0.0236, 0.0212], r: [0.0685, 0.0614, 0.0588], k: 0.05 },
  cheeks: { c: [0, -0.03, 0.0067], r: [0.0652, 0.0576, 0.0654], k: 0.07 },
  jaw: { a: [0.056, -0.0388, -0.0024], b: [0.0196, -0.082, 0.0366], r: 0.023, k: 0.065 },
  ear: { c: [0.0762, -0.0336, -0.004], r: [0.0149, 0.02, 0.0062], k: 0.01 },
  muzzle: { c: [0, -0.0688, 0.0496], r: [0.0395, 0.0201, 0.0371], k: 0.06 },
  chin: { c: [0, -0.0945, 0.0435], r: [0.0185, 0.0252, 0.024], k: 0.05 },
  bridge: { c: [0, -0.044, 0.0815], r: [0.003, 0.017, 0.004], k: 0.012 },
  tip: { c: [0, -0.0605, 0.0893], r: [0.0038, 0.0036, 0.0044], k: 0.006 },
  neck: { rx: 0.0385, rz: 0.034, cz: -0.003, lean: 0 },
};

export function sdEll(p, c, r) {
  const qx = (p.x - c[0]) / r[0], qy = (p.y - c[1]) / r[1], qz = (p.z - c[2]) / r[2];
  const k0 = Math.hypot(qx, qy, qz);
  const k1 = Math.hypot(qx / r[0], qy / r[1], qz / r[2]);
  return k0 * (k0 - 1) / (k1 || 1e-9);
}
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a, b, k) => -smin(-a, -b, k);
export function sdCap(p, a, b, r) {
  const pa = [p.x - a[0], p.y - a[1], p.z - a[2]], ba = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  let h = (pa[0] * ba[0] + pa[1] * ba[1] + pa[2] * ba[2]) / (ba[0] ** 2 + ba[1] ** 2 + ba[2] ** 2);
  h = Math.min(1, Math.max(0, h));
  return Math.hypot(pa[0] - ba[0] * h, pa[1] - ba[1] * h, pa[2] - ba[2] * h) - r;
}
const mx = (v, s) => [s * v[0], v[1], v[2]];

export function baseSDF(p, H = HEAD, ear = true) {
  // smooth core + nose; everything else comes from the correction field (headCorr.js)
  let d = sdEll(p, H.base.c, H.base.r);
  if (ear) for (const s of [-1, 1]) d = smin(d, sdEll(p, mx(H.ear.c, s), H.ear.r), H.ear.k); // silhouette proxy only; the mesh uses buildEars
  d = smin(d, sdEll(p, H.bridge.c, H.bridge.r), H.bridge.k);
  d = smin(d, sdEll(p, H.tip.c, H.tip.r), H.tip.k);
  return d;
}
// the earlier multi-ellipsoid head (kept for reference / the parametric silhouette fit)
export function partsSDF(p, H = HEAD) {
  let d = sdEll(p, H.cranium.c, H.cranium.r);
  d = smin(d, sdEll(p, H.forehead.c, H.forehead.r), H.forehead.k);
  d = smin(d, sdEll(p, H.cheeks.c, H.cheeks.r), H.cheeks.k);
  for (const s of [-1, 1]) {
    d = smin(d, sdCap(p, mx(H.jaw.a, s), mx(H.jaw.b, s), H.jaw.r), H.jaw.k);
    d = smin(d, sdEll(p, mx(H.ear.c, s), H.ear.r), H.ear.k);
  }
  d = smin(d, sdEll(p, H.muzzle.c, H.muzzle.r), H.muzzle.k);
  d = smin(d, sdEll(p, H.chin.c, H.chin.r), H.chin.k);
  d = smin(d, sdEll(p, H.bridge.c, H.bridge.r), H.bridge.k);
  d = smin(d, sdEll(p, H.tip.c, H.tip.r), H.tip.k);
  return d;
}
// lowest point of the head (chin), used to keep the chin at a fixed height when the head is resized
export function chinBottom(H = HEAD) {
  let lo = -0.2, hi = 0;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    let inside = false;
    for (let z = -0.02; z < 0.1 && !inside; z += 0.002) if (partsSDF({ x: 0, y: m, z }, H) < 0) inside = true;
    if (inside) hi = m; else lo = m;
  }
  return hi;
}

// ---- silhouette correction ----
// A smooth radial offset field (lat-long grid around the head origin) fitted so that the head's outline matches the
// four bald reference views (see README: silhouette fit). Positive = surface pushed outward.
import { CORR } from './headCorr.js';
const CG = (() => { const b = atob(CORR.data), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Int16Array(u.buffer); })();
export function corrAt(th, ph) {
  const { nt, np, scale } = CORR;
  const t = Math.min(Math.max(th / Math.PI * nt, 0), nt - 1e-6), u = (((ph / (2 * Math.PI)) % 1 + 1) % 1) * np;
  const i = Math.floor(t), j = Math.floor(u) % np, ft = t - i, fu = u - Math.floor(u), j2 = (j + 1) % np, i2 = Math.min(i + 1, nt);
  const g = (a, b) => CG[a * np + b];
  return ((g(i, j) * (1 - fu) + g(i, j2) * fu) * (1 - ft) + (g(i2, j) * (1 - fu) + g(i2, j2) * fu) * ft) * scale;
}
export function headSDF(p, H = HEAD, ear = true) {
  const r = Math.hypot(p.x, p.y, p.z) || 1e-9;
  return baseSDF(p, H, ear) - corrAt(Math.acos(Math.max(-1, Math.min(1, p.y / r))), Math.atan2(p.x, p.z));
}
