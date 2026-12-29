// Small math + skin-weight helpers shared by all part builders.
import * as THREE from 'three';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
export const DEG = Math.PI / 180;

// Piecewise-linear interpolation through a table [[x, y], ...] (x ascending).
export function table(tab, x) {
  if (x <= tab[0][0]) return tab[0][1];
  for (let i = 1; i < tab.length; i++) {
    if (x <= tab[i][0]) {
      const [x0, y0] = tab[i - 1], [x1, y1] = tab[i];
      const t = (x - x0) / (x1 - x0);
      // smoothstep inside each span keeps silhouettes free of kinks
      const s = t * t * (3 - 2 * t);
      return lerp(y0, y1, lerp(t, s, 0.5));
    }
  }
  return tab[tab.length - 1][1];
}

// Deterministic pseudo random
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Blend weights along a chain of bones.
 * segs: [{bone, start}] sorted by start (first start ignored),
 * t: coordinate along the chain, blend: half width of the blend zone
 * (number or per-boundary array).
 */
export function chain(t, segs, blend) {
  const n = segs.length;
  const f = new Array(n + 1);
  f[0] = 1; f[n] = 0;
  for (let k = 1; k < n; k++) {
    const b = segs[k].start;
    const bl = Array.isArray(blend) ? blend[k - 1] : blend;
    f[k] = smooth(b - bl, b + bl, t);
  }
  const w = {};
  for (let k = 0; k < n; k++) {
    const v = f[k] - f[k + 1];
    if (v > 1e-5) w[segs[k].bone] = (w[segs[k].bone] || 0) + v;
  }
  return w;
}

// Linear combination of weight maps: mix([[w1, a], [w2, b], ...])
export function mixW(list) {
  const out = {};
  for (const [w, a] of list) {
    if (a <= 0) continue;
    for (const k in w) out[k] = (out[k] || 0) + w[k] * a;
  }
  return out;
}

export const one = (bone) => ({ [bone]: 1 });

// Mirror a bone name Left<->Right (also hair suffixes L/R)
export function mirrorName(n) {
  if (n.includes('Left')) return n.replace('Left', 'Right');
  if (n.includes('Right')) return n.replace('Right', 'Left');
  return n;
}
export function mirrorW(w) {
  const o = {};
  for (const k in w) o[mirrorName(k)] = w[k];
  return o;
}
