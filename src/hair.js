// Round bob made of thick tufts radiating from the crown, with clump bone chains.
import * as THREE from 'three';
import { V, smooth, table, chain, mixW, lerp, clamp, rng, DEG } from './util.js';
import { Part } from './builder.js';
import { HC, HS, headSDF, headRadius } from './head.js';
import { HAIR } from './hairShape.js';

const RED = new THREE.Color('#e3102a');   // colours read off the reference turnaround: red crown -> crimson -> magenta ends
const MID = new THREE.Color('#b80c3a');
const MAG = new THREE.Color('#9c0c72');
const DEEP = new THREE.Color('#860c70');   // reference lower hair is magenta (#830b5c..#8c0a62 rendered), not violet
const FR_DEEP = new THREE.Color('#6e0a32');   // fringe tips (reference #6d063e rendered)
const CAP = new THREE.Color('#5a0a3a');

const K = V(0, 1, -0.32).normalize();
const F = V(0, 0, 1).addScaledVector(K, -K.z).normalize();
const S = new THREE.Vector3().crossVectors(K, F).normalize(); // +X
const dirAt = (psi, phi) => K.clone().multiplyScalar(Math.cos(psi))
  .addScaledVector(F, Math.cos(phi) * Math.sin(psi)).addScaledVector(S, Math.sin(phi) * Math.sin(psi));

// hem height (head-local y, already in head-scaled metres) by angle from the front
const FRINGE = 58; // degrees: fringe sector half-width
function hemY(fa) { return hemY0(fa) * HS / 1.08; }
function hemY0(fa) {
  if (fa < FRINGE + 2) return table([[0, 0.002], [20, 0.004], [34, 0.0], [48, -0.012], [60, -0.03]], fa);
  return table([[56, -0.11], [66, -0.118], [75, -0.108], [105, -0.094], [140, -0.078], [165, -0.07], [180, -0.074]], fa);
}
const faOf = (phi) => Math.abs(((((phi / DEG) + 180) % 360) + 360) % 360 - 180);

// ---- fitted bob surface (hairShape.js, from the 4-view hair silhouettes) ----
const HG = (() => { const b = atob(HAIR.data), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Int16Array(u.buffer); })();
function hairR(th, ph) {
  const { nt, np, scale } = HAIR;
  const t = Math.min(Math.max(th / Math.PI * nt, 0), nt - 1e-6), u = (((ph / (2 * Math.PI)) % 1 + 1) % 1) * np;
  const i = Math.floor(t), j = Math.floor(u) % np, ft = t - i, fu = u - Math.floor(u), j2 = (j + 1) % np;
  const g = (a, b) => HG[a * np + b];
  return ((g(i, j) * (1 - fu) + g(i, j2) * fu) * (1 - ft) + (g(i + 1, j) * (1 - fu) + g(i + 1, j2) * fu) * ft) * scale;
}
export function hairEnd(ph) {
  const u = (((ph / (2 * Math.PI)) % 1 + 1) % 1) * HAIR.ne, j = Math.floor(u) % HAIR.ne, f = u - Math.floor(u);
  return HAIR.end[j] * (1 - f) + HAIR.end[(j + 1) % HAIR.ne] * f;
}
const sdir = (th, ph) => V(Math.sin(th) * Math.sin(ph), Math.cos(th), Math.sin(th) * Math.cos(ph));
// +INFL: the shell is made a little fuller than the fit; the projection carve (bake.js) trims it back to the sheet's outline
const INFL = 0.0028;
export let TRACE_FRINGE = true;
export let USE_GROOVES = false;
export function setTraceFringe(v) { TRACE_FRINGE = v; }
export let HEM_EXT = 0.008;
export let FRONT_EXT = 0.015, FRONT_C = 1.3, FRONT_W = 0.15;
export function setHemExt(v) { HEM_EXT = v; }
export function setFrontExt(v, c = FRONT_C, w = FRONT_W) { FRONT_EXT = v; FRONT_C = c; FRONT_W = w; }
// ---- hairstyle parameters (the viewer's hairstyle editor). Defaults reproduce the reference bob.
//   hem: extra length of the sides / back (m), fringe: extra length of the fringe (m), flip: ends turned out (+) or
//   curled in (-), volume: fullness of the lower half (+ = fuller), split: locks per traced lock, root / tip: colours
export const HAIR_STYLE = { hem: 0.008, fringe: 0, flip: 0, volume: 0, split: 2, root: '#e3102a', tip: '#860c70' };
const COL0 = { RED: '#e3102a', MID: '#b80c3a', MAG: '#9c0c72', DEEP: '#860c70', FR_DEEP: '#6e0a32', CAP: '#5a0a3a' };
export function setHairStyle(o) {
  Object.assign(HAIR_STYLE, o);
  HEM_EXT = HAIR_STYLE.hem; LOCK_SPLIT = HAIR_STYLE.split;
  // colour ramp from the two picked colours, keeping the reference's steps (crimson middle, darker fringe tips, cap)
  const r = new THREE.Color(HAIR_STYLE.root), t = new THREE.Color(HAIR_STYLE.tip);
  const r0 = new THREE.Color(COL0.RED), t0 = new THREE.Color(COL0.DEEP);
  const same = r.equals(r0) && t.equals(t0);
  RED.copy(r); DEEP.copy(t);
  if (same) { MID.set(COL0.MID); MAG.set(COL0.MAG); FR_DEEP.set(COL0.FR_DEEP); CAP.set(COL0.CAP); }
  else { MID.copy(r).lerp(t, 0.3); MAG.copy(r).lerp(t, 0.7); FR_DEEP.copy(t).multiplyScalar(0.8); CAP.copy(r).lerp(t, 0.5).multiplyScalar(0.55); }
}
const surfP0 = (th, ph, off = 0) => sdir(th, ph).multiplyScalar((hairR(th, ph) + INFL) * HS + off);
// optional volume adjustment of the traced shell (identity: the traced shell already matches the reference turnaround
// within a few % in eye-to-chin units: crown 3.04 vs 2.97, half width 1.60 vs 1.49)
// front-silhouette trace (reference close-up 16ccf6ab vs the same framing of the model): the crown sits lower and the bob
// is widest at eye level, its sides curving in toward the hem. wx: [head-local y (unscaled), x scale]
export const HAIR_VOL = { sx: 1.0, sy: 0.952, sz: 1.0, eyeY: -0.0322, zb: [[0.35, 1], [0.6, 0.89], [0.8, 0.85], [1.0, 0.78], [1.3, 0.74]], wx: [[-0.14, 0.83], [-0.1183, 0.852], [-0.1014, 0.87], [-0.0845, 0.916], [-0.0677, 0.936], [-0.0508, 0.943], [-0.0255, 0.952], [-0.0002, 0.958], [0.0167, 0.962], [0.042, 0.97], [0.0588, 0.986], [0.0841, 1], [0.1, 1], [0.14, 1]] };
function volXf(p) {
  const V0 = HAIR_VOL, ye = V0.eyeY * HS;
  if (p.y > ye) p.y = ye + (p.y - ye) * V0.sy;
  p.x *= V0.sx;
  if (p.z < 0) p.z *= V0.sz;
  return p;
}
const surfP = (th, ph, off = 0) => volXf(surfP0(th, ph, off));

// fringe fan (reference close-up): the front locks leave the crown bunched toward the middle and spread outward
// on the way down, so from the front they run diagonally out instead of straight down. Applied as a monotonic
// re-parametrisation of the column angle on the upper head; the hem (th >= ~1.35) is untouched.
export const FAN = { k: 0.42, th0: 0.2, th1: 1.35 };
function fanPhi(phi, th) {
  const a = Math.atan2(Math.sin(phi), Math.cos(phi));
  const w = 1 - smooth(55 * DEG, 115 * DEG, Math.abs(a));
  const g = 1 - smooth(FAN.th0, FAN.th1, th);
  return phi - a * FAN.k * w * g;
}

/**
 * Centre-line of the hair for one column phi: the fitted outer surface from the crown down to where the strand
 * ends (hem, or the fringe line above the face). lenAdj lengthens/shortens it (metres), extraOff lifts it.
 * Returns {pts:[{p,out,s}], sFree, total, fa, bang}.
 */
export function tuftPath(phi, { lenAdj = 0, extraOff = 0 } = {}) {
  const fa = faOf(phi);
  const th1 = hairEnd(phi);
  // the front-side locks end in front of the jacket on the sheet (inside the silhouette, so the silhouette fit
  // could not see them): they hang ~2.5 cm lower, down to the collar
  const ap = Math.abs(Math.atan2(Math.sin(phi), Math.cos(phi)));
  lenAdj += FRONT_EXT * Math.exp(-(((ap - FRONT_C) / FRONT_W) ** 2));
  // bob hem: the turnaround shows it ~0.08 eye-to-chin lower than the silhouette fit reached (the fit saturated at its theta limit)
  lenAdj += HEM_EXT * smooth(FRINGE, FRINGE + 14, fa);
  lenAdj += HAIR_STYLE.fringe * (1 - smooth(FRINGE - 8, FRINGE + 6, fa));
  const pts = [];
  const N = 70;
  const r1 = hairR(th1, phi) * HS;
  const thEnd = th1 + lenAdj / Math.max(0.05, r1);
  for (let k = 0; k <= N; k++) {
    const th = 0.03 + (thEnd - 0.03) * k / N;
    const pf = fanPhi(phi, Math.min(th, th1));
    const p = surfP(Math.min(th, 2.9), pf, extraOff);
    // past the fitted end (pointed tips) keep falling straight down instead of curling under
    if (th > th1) { const q = surfP(th1, fanPhi(phi, th1), extraOff); p.set(q.x, q.y - (th - th1) * r1, q.z); }
    pts.push({ p, out: sdir(Math.min(th, th1), pf) });
  }
  // bob ends hang (slight A-line tuck) instead of curling under the radial shell
  for (let k = 1; k <= N; k++) {
    const a = pts[k - 1].p, p = pts[k].p;
    if (p.y > -0.02 * HS || p.y >= a.y) continue;
    const ra = Math.hypot(a.x, a.z), rp = Math.hypot(p.x, p.z), lim = ra - 0.28 * (a.y - p.y);
    if (rp < lim) { const f = lim / rp; p.x *= f; p.z *= f; }
  }
  // traced front silhouette: x scale by height (applied after the hang/tuck so the hem can curve in like the reference)
  if (HAIR_VOL.wx) for (const q of pts) q.p.x *= table(HAIR_VOL.wx, q.p.y / HS);
  // traced side silhouette (turnaround profile): the back of the bob tucks in toward the nape below the chin line
  if (HAIR_VOL.zb) for (const q of pts) if (q.p.z < 0) q.p.z *= table(HAIR_VOL.zb, (HAIR_VOL.eyeY - q.p.y / HS) / 0.0818);
  // hairstyle: fullness of the lower half, and the ends turned out (flip) or curled in, below the cheekbones only
  if (HAIR_STYLE.volume || HAIR_STYLE.flip) {
    const yTop = pts[0].p.y;
    for (let k = 0; k <= N; k++) {
      const q = pts[k].p; if (q.y > -0.005 * HS) continue;
      const u = k / N, rr = Math.hypot(q.x, q.z) || 1, dx = q.x / rr, dz = q.z / rr;
      // eased in by height below the cheekbone line (a hard start made a step across the locks)
      const side = smooth(FRINGE + 6, FRINGE + 30, fa) * (1 - smooth(-0.035 * HS, -0.005 * HS, q.y));   // sides and back only
      const vol = HAIR_STYLE.volume * smooth(0.25, 0.8, u) * 0.06 * side;
      const fl = smooth(0.7, 1, u) * side, out = HAIR_STYLE.flip * fl * fl * 0.035;
      q.x += dx * (vol + out); q.z += dz * (vol + out);
      if (HAIR_STYLE.flip > 0) q.y += HAIR_STYLE.flip * fl * fl * fl * 0.022;   // flicked-out ends lift
      else q.y -= HAIR_STYLE.flip * fl * fl * 0.004;
    }
  }
  // outward direction = surface normal (approx.) so ridges and thickness follow the real shell
  for (let k = 0; k <= N; k++) {
    const a = pts[Math.max(0, k - 1)].p, b = pts[Math.min(N, k + 1)].p;
    const T = b.clone().sub(a).normalize();
    const th = Math.min(0.03 + (thEnd - 0.03) * k / N, th1), e = 0.01;
    const B = surfP(th, fanPhi(phi + e, th), extraOff).sub(surfP(th, fanPhi(phi - e, th), extraOff)).normalize();
    const n = new THREE.Vector3().crossVectors(B, T).normalize();
    if (n.dot(pts[k].out) < 0) n.negate();
    pts[k].out = n;
  }
  let s = 0; pts[0].s = 0;
  for (let i = 1; i < pts.length; i++) { s += pts[i].p.distanceTo(pts[i - 1].p); pts[i].s = s; }
  const bang = pts[pts.length - 1].p.y > -0.02 * HS;
  let fi = pts.findIndex((q) => q.p.y < (bang ? 0.045 : 0.02) * HS);
  if (fi < 0) fi = pts.length - 2;
  return { pts, sFree: pts[fi].s, total: s, fa, bang };
}

// resample a path at arc-length fraction t (0..1)
function sampleAt(path, t) {
  const P = path.pts, s = t * path.total;
  for (let i = 1; i < P.length; i++) if (P[i].s >= s || i === P.length - 1) {
    const f = clamp((s - P[i - 1].s) / Math.max(1e-9, P[i].s - P[i - 1].s), 0, 1);
    const p = P[i - 1].p.clone().lerp(P[i].p, f);
    const out = P[i - 1].out.clone().lerp(P[i].out, f).normalize();
    const T = P[i].p.clone().sub(P[i - 1].p).normalize();
    return { p, out: out.addScaledVector(T, -out.dot(T)).normalize(), T, s };
  }
}

const CLUMPS = [
  ['Hair_F', 0], ['Hair_F1L', 17], ['Hair_FL', 36], ['Hair_SFL', 56], ['Hair_SL', 80], ['Hair_BL', 105], ['Hair_BML', 130], ['Hair_BBL', 155], ['Hair_B', 180],
  ['Hair_BBR', -155], ['Hair_BMR', -130], ['Hair_BR', -105], ['Hair_SR', -80], ['Hair_SFR', -56], ['Hair_FR', -36], ['Hair_F1R', -17],
].map(([n, d]) => ({ n, phi: d * DEG })).sort((a, b) => a.phi - b.phi);

export function hairBoneDefs() {
  const defs = [];
  for (const c of CLUMPS) {
    const path = tuftPath(c.phi);
    const at = (s) => {
      const P = path.pts;
      for (let i = 1; i < P.length; i++) if (P[i].s >= s) {
        const t = (s - P[i - 1].s) / (P[i].s - P[i - 1].s);
        return P[i - 1].p.clone().lerp(P[i].p, t).add(HC);
      }
      return P[P.length - 1].p.clone().add(HC);
    };
    const L = path.total - path.sFree;
    const names = [`${c.n}_1`, `${c.n}_2`, `${c.n}_3`, `${c.n}_End`];
    names.forEach((n, k) => defs.push({ n, p: k === 0 ? 'Head' : names[k - 1], c: names[k + 1] || null, pos: at(path.sFree + L * k / 3) }));
  }
  return defs;
}

function clumpPair(phi) {
  const n = CLUMPS.length;
  for (let i = 0; i < n; i++) {
    const a = CLUMPS[i], b = CLUMPS[(i + 1) % n];
    let pa = a.phi, pb = b.phi, p = phi;
    if (pb <= pa) pb += Math.PI * 2;
    if (p < pa) p += Math.PI * 2;
    if (p >= pa && p <= pb) return [a.n, b.n, (p - pa) / (pb - pa)];
    if (p + Math.PI * 2 >= pa && p + Math.PI * 2 <= pb) return [a.n, b.n, (p + Math.PI * 2 - pa) / (pb - pa)];
  }
  return [CLUMPS[0].n, CLUMPS[0].n, 0];
}

function tuftWeights(phi, s, path) {
  const [ca, cb, f] = clumpPair(phi);
  const t = (s - path.sFree) / Math.max(1e-4, path.total - path.sFree);
  const wc = chain(t, [{ bone: 'H' }, { bone: '1', start: 0 }, { bone: '2', start: 1 / 3 }, { bone: '3', start: 2 / 3 }], [0.07, 0.12, 0.12]);
  const out = {};
  for (const k in wc) {
    if (k === 'H') { out.Head = (out.Head || 0) + wc[k]; continue; }
    out[`${ca}_${k}`] = (out[`${ca}_${k}`] || 0) + wc[k] * (1 - f);
    out[`${cb}_${k}`] = (out[`${cb}_${k}`] || 0) + wc[k] * f;
  }
  return out;
}

const RIDGES = 40;   // broad locks: the reference close-up shows ~12 locks across the fringe (groove spacing 35-50 px = 1.5-2 cm)                       // ridges around the full head (fallback spacing)
// ---- traced from the reference sheet (scratchpad trace.py -> hairTrace.json): lock grooves and fringe tip line ----
import TRACE from './hairTrace.js';
const BAND = { front: 0.035, right: -0.04, left: -0.04, back: -0.04 };
function surfAtY(phi, y) {           // point on the fitted hair surface at height y (head-local, unscaled)
  let lo = 0.03, hi = hairEnd(phi);
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (surfP(m, phi).y / HS > y) lo = m; else hi = m; }
  return surfP((lo + hi) / 2, phi).divideScalar(HS);
}
const GROOVES = (() => {
  const g = [];
  const sector = { front: [-Math.PI / 4, Math.PI / 4], left: [Math.PI / 4, 3 * Math.PI / 4], right: [-3 * Math.PI / 4, -Math.PI / 4], back: null };
  for (const k of ['front', 'right', 'left', 'back']) {
    const N = 720, tab = [];
    for (let i = 0; i < N; i++) {
      const phi = -Math.PI + 2 * Math.PI * i / N, q = surfAtY(phi, BAND[k]);
      // the view's horizontal coordinate and whether the point faces that view
      const a = k === 'front' ? q.x : k === 'back' ? -q.x : k === 'right' ? q.z : -q.z;
      const vis = k === 'front' ? q.z > 0 : k === 'back' ? q.z < 0 : k === 'right' ? q.x < 0 : q.x > 0;
      if (vis) tab.push([phi, a]);
    }
    for (const a of TRACE.grooves[k]) {
      let best = null, bd = 1e9;
      for (const [phi, b] of tab) if (Math.abs(b - a) < bd) { bd = Math.abs(b - a); best = phi; }
      if (best === null || bd > 0.004) continue;
      const sc = sector[k];
      const inSec = sc ? best >= sc[0] && best <= sc[1] : Math.abs(best) >= 3 * Math.PI / 4;
      if (inSec) g.push(best);
    }
  }
  g.sort((a, b) => a - b);
  // drop near-duplicates, fill large gaps with even spacing
  const out = [];
  for (const x of g) if (!out.length || x - out[out.length - 1] > 0.035) out.push(x);
  const full = [];
  for (let i = 0; i < out.length; i++) {
    const a = out[i], b = i + 1 < out.length ? out[i + 1] : out[0] + 2 * Math.PI;
    full.push(a);
    const n = Math.floor((b - a) / 0.16);
    for (let k = 1; k <= n; k++) full.push(a + (b - a) * k / (n + 1));
  }
  return full.map((x) => ((x + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI).sort((a, b) => a - b);
})();
const ridgeX = (phi) => {
  if (!USE_GROOVES || GROOVES.length < 8) { const x = (phi / (Math.PI * 2)) * RIDGES; return x - Math.floor(x); }
  const G = GROOVES, n = G.length;
  let i = 0; while (i < n && G[i] <= phi) i++;
  const a = i === 0 ? G[n - 1] - 2 * Math.PI : G[i - 1], b = i === n ? G[0] + 2 * Math.PI : G[i];
  const t = ((phi - a) / (b - a)) * LOCK_SPLIT;   // each traced lock split into finer locks (sheet shows thin strands)
  return t - Math.floor(t);
};
export let LOCK_SPLIT = 2;
export function setLockSplit(v) { LOCK_SPLIT = v; }
function skinFront(x, y) {          // the front view shows skin at head-local (x, y)
  const S = TRACE.skin; if (!S) return false;
  const i = Math.round((x - S.x0) / S.step), j = Math.round((S.y0 - y) / S.step);
  if (i < 0 || j < 0 || i >= S.w || j >= S.h) return false;
  return S.bits.charCodeAt(j * S.w + i) === 49;
}
// traced fringe tip height (head-local y) at front-view x; null where no fringe edge was found
function fringeTipY(x) {
  const X = TRACE.fringe.x, Y = TRACE.fringe.y;
  if (x <= X[0] || x >= X[X.length - 1]) return null;
  const f = (x - X[0]) / (X[1] - X[0]), i = Math.floor(f), t = f - i;
  const a = Y[i], b = Y[i + 1];
  if (a == null || b == null) return a ?? b;
  return a + (b - a) * t;
}
const ridgeShape = (x) => Math.sqrt(Math.max(0, 1 - (2 * x - 1) ** 2)); // 1 at the ridge, 0 in the groove

function hairColor(y, u, groove, under, phi = 0) {
  // turnaround: on the sides and back the red reaches ~4 cm lower than over the fringe
  const sd = 0.04 * HS * smooth(50, 100, faOf(phi));
  const hf = smooth(0.085 * HS - sd, -0.012 * HS - sd, y);    // sampled off the reference close-up: red above the brow line, crimson at 4 cm, magenta from the fringe tips down
  const m = clamp(0.8 * hf + 0.2 * u, 0, 1);
  // fringe centre (sampled on the lock tops only): red -> dark crimson, no magenta; the sides go magenta
  const wf = 1 - smooth(30, 70, faOf(phi));
  const grad = (stops) => {
    for (let i = 1; i < stops.length; i++) if (m <= stops[i][0]) return stops[i - 1][1].clone().lerp(stops[i][1], (m - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]));
    return stops[stops.length - 1][1].clone();
  };
  const col = grad([[0, RED], [0.35, MID], [0.72, MAG], [1, DEEP]]).lerp(grad([[0, RED], [0.45, MID], [1, FR_DEEP]]), wf);
  // grooves between locks go dark and purple (reference close-up)
  col.lerp(DEEP.clone().lerp(FR_DEEP, wf), 0.35 * groove).multiplyScalar(1 - 0.45 * groove * groove);
  if (under) col.multiplyScalar(0.55);
  return [col.r, col.g, col.b];
}

/**
 * One shell piece over columns phi0..phi1: outer surface (crown -> hem), rounded rim, inner surface back up.
 * opts: mode, tip (pointed tip length at each ridge), edgeTaper (deg), extraOff
 */
function addShell(part, phi0, phi1, opts) {
  const NC = Math.max(8, Math.round(Math.abs(phi1 - phi0) / (Math.PI * 2) * RIDGES * 16));
  const NV = 64, NRIM = 6;
  const cols = [];
  for (let j = 0; j <= NC; j++) {
    const phi = lerp(phi0, phi1, j / NC);
    const x = ridgeX(phi), rs = ridgeShape(x);
    // pointed (fringe) / gently scalloped (bob) hem per ridge
    let bang = surfP(hairEnd(phi), phi).y > -0.02 * HS;
    // fringe: broad pointed locks (one per 4 ridges, varied length); bob hem: small scallop per ridge
    const xl = (phi / (Math.PI * 2)) * RIDGES / 4, li = Math.floor(xl), fl = xl - li;
    const hsh = Math.abs(Math.sin(li * 12.9898) * 43758.5453) % 1;
    const lock = Math.pow(1 - Math.abs(2 * fl - 1), 1.6);
    let lenAdj = (opts.len || 0) + (bang ? opts.tipF * lock * (0.55 + 0.6 * hsh) + (opts.lenF || 0) - 0.004 : opts.tip * (1 - rs) ** 1.4);
    let traced = false;
    if (TRACE_FRINGE) {
      // hair in front of the face: the strand ends exactly on the drawn hair/skin line (front view).
      // Fringe columns are set to it; longer side columns that would hang over the face are shortened to it.
      const P0 = tuftPath(phi).pts, e = P0.at(-1).p.clone().divideScalar(HS);
      let cross = null;   // where this column passes over the face region of the front view
      for (const q of P0) { const l = q.p.clone().divideScalar(HS); if (l.z > -0.01 && l.y < 0.03 && skinFront(l.x, l.y)) { cross = l.y; break; } }
      if (bang) {
        const ty = e.z > 0 ? fringeTipY(e.x) : null;
        if (ty != null && ty > -0.035) { lenAdj = (opts.len || 0) + (e.y - ty) * HS + 0.0015; traced = true; }
      } else if (cross != null) { lenAdj = (opts.len || 0) + (e.y - cross) * HS + 0.0015; traced = true; bang = true; }
    }
    const path = tuftPath(phi, { lenAdj, extraOff: opts.extraOff || 0 });
    const ef = opts.wrap ? 99 : Math.min(Math.abs(phi - phi0), Math.abs(phi1 - phi0) - Math.abs(phi - phi0)) / (opts.edgeTaper * DEG);
    cols.push({ phi, rs, path, edge: smooth(0, 1, ef), bang, traced });
  }
  const rows = NV + NRIM + NV;
  part.grid(rows, NC + 1, (i, j) => {
    const c = cols[j];
    const P = c.path;
    let t, side;                     // side: 0 outer, 1 inner, rim in between
    if (i < NV) { t = i / (NV - 1); side = 0; } else if (i < NV + NRIM) { t = 1; side = (i - NV + 1) / (NRIM + 1); } else { t = 1 - (i - NV - NRIM) / (NV - 1); side = 1; }
    const q = sampleAt(P, Math.min(t, 1));
    const u = t;
    // ridge relief fades out toward the crown (ridges converge there)
    const relief = smooth(0.0, 0.3, u) * (c.bang ? 0.0026 : 0.0024);
    const groove = (1 - c.rs) * smooth(0.0, 0.25, u);
    const thick = (c.bang ? 0.0065 : 0.011) * (0.6 + 0.4 * smooth(0.5, 1, u)) * (0.25 + 0.75 * c.edge);
    // fine strands inside each lock (the reference shows 5-7 strand lines per lock)
    const xs = ridgeX(c.phi), strand = 0.00028 * Math.abs(Math.sin(xs * Math.PI * 6)) * smooth(0.08, 0.35, u);
    const outerOff = relief * (c.rs - 1) - strand - (1 - c.edge) * 0.004;
    const B = new THREE.Vector3().crossVectors(q.T, q.out).normalize();
    let p;
    if (side === 0) p = q.p.clone().addScaledVector(q.out, outerOff);
    else if (side === 1) p = q.p.clone().addScaledVector(q.out, outerOff - thick);
    else {
      const a = side * Math.PI;      // rounded rim
      const r = thick / 2;
      p = q.p.clone().addScaledVector(q.out, outerOff - r + Math.cos(a) * r).addScaledVector(q.T, Math.sin(a) * r * 0.9);
    }
    // pointed fringe tips taper sideways to the ridge centre
    if (c.bang && !c.traced && u > 0.85) {
      const pull = smooth(0.85, 1, u) * 0.35 * (1 - c.rs);
      p.addScaledVector(B, (ridgeX(c.phi) - 0.5) * -pull * 0.012);
    }
    const col = hairColor(q.p.y, u, groove, side > 0.5, c.phi).map((v) => v * (opts.dark || 1));
    return { p: p.add(HC), w: tuftWeights(c.phi, q.s, P), uv: [j / NC, i / (rows - 1)], col };
  }, { flip: (opts.flipSign || 1) * (phi1 - phi0) > 0 });
}

// one thick lock: lens-shaped cross-section (rounded top, flatter underside), tapered pointed tip
function addTuft(part, phi, spacing, opts, rnd) {
  const path = tuftPath(phi, { lenAdj: opts.lenAdj || 0, extraOff: opts.extraOff || 0 });
  const NV = 56, N = 28;
  const varC = (rnd() - 0.5) * 0.08;
  const tipStart = path.bang ? 0.5 : 0.88;
  const blunt = path.bang ? 0.04 : 0.35;   // bob ends are rounded, fringe ends are pointed
  part.grid(NV + 1, N + 1, (i, j) => {
    const tip = i === NV;
    const u = Math.min(i / (NV - 1), 1);
    const q = sampleAt(path, u);
    const B = new THREE.Vector3().crossVectors(q.T, q.out).normalize();
    const rh = Math.hypot(q.p.x, q.p.z);
    let w = Math.max(0.0035, rh * spacing * 0.5 * (opts.wMul || 1)) * (0.75 + 0.25 * smooth(0, 0.2, u));
    const taper = (1 - smooth(tipStart, 1.0, u)) ** 0.85;
    w *= taper * (1 - blunt) + blunt;
    const th = (opts.th || 0.011) * (0.55 + 0.45 * smooth(0.0, 0.25, u)) * (taper * 0.8 + 0.2);
    const g = (j / N) * Math.PI * 2;
    const sg = Math.sin(g), cg = Math.cos(g);
    // slight sideways sweep of the fringe locks toward the tip
    const sweep = path.bang ? (opts.sweep || 0) * smooth(0.4, 1, u) ** 2 : 0;
    let p = q.p.clone().addScaledVector(B, sweep);
    if (tip) p.addScaledVector(q.T, path.bang ? 0.006 : 0.0015);
    else {
      const ridge = sg >= 0 ? Math.pow(sg, 0.7) : -Math.pow(-sg, 1.3) * 0.45;
      const stri = sg > 0 ? 0.0012 * Math.abs(Math.sin(g * 4.5 + phi * 37)) * smooth(0.05, 0.3, u) : 0;
      p.addScaledVector(B, Math.sign(cg) * Math.pow(Math.abs(cg), 0.8) * w).addScaledVector(q.out, ridge * th - stri);
    }
    const edge = Math.pow(Math.abs(cg), 2.5);
    const col = hairColor(q.p.y + varC * 0.05, u, 0, sg < -0.25, phi).map((v) => v * (1 - 0.42 * edge * (sg > -0.25 ? 1 : 0)));
    return { p: p.add(HC), w: tuftWeights(phi, q.s, path), uv: [j / N, u], col };
  }, { flip: true });
}

export function buildHair() {
  const hair = new Part('Hair');
  const rnd = rng(7);
  // one continuous shell on the fitted bob surface: ridged outer face, rounded rim, inner face.
  // Fringe columns end in long points, the bob hem in short scallops (as on the reference sheet).
  addShell(hair, -Math.PI, Math.PI, { wrap: true, tip: 0.0055, tipF: 0.013, lenF: 0.002, edgeTaper: 1 });
  // a few loose fringe locks on top for layering
  const FR = [[-40, 0.004], [-22, -0.002], [-6, 0.006], [9, -0.003], [25, 0.005], [41, 0.0]];
  // (traced mode: the drawn fringe locks come from the shell's traced tip line; random extra locks would not match)
  if (!TRACE_FRINGE) for (const [d, L] of FR) {
    addTuft(hair, (d + (rnd() - 0.5) * 3) * DEG, 8 * DEG, { lenAdj: L, wMul: 1.4, th: 0.0055, extraOff: 0.0012, sweep: -Math.sign(d) * 0.003 * Math.min(1, Math.abs(d) / 30) }, rnd);
  }
  // side/back locks lying on the shell break up the outline a little
  for (let d = 70; d <= 290.1; d += 14.5) {
    const dd = d + (rnd() - 0.5) * 4;
    addTuft(hair, (dd > 180 ? dd - 360 : dd) * DEG, 9 * DEG, { lenAdj: 0.002 + rnd() * 0.006, wMul: 1.2, th: 0.005, extraOff: 0.0008 }, rnd);
  }

  // inner cap hides the scalp
  const NPH = 96, NPS = 26;
  const capY = (fa) => table([[0, 0.05], [35, 0.04], [55, -0.01], [90, -0.02], [140, -0.05], [180, -0.06]], fa) * HS / 1.08;
  hair.grid(NPS, NPH, (i, j) => {
    const phi = (j / NPH) * Math.PI * 2;
    const fa = faOf(phi);
    let lo = 0.02, hi = 2.6;
    for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; const d = dirAt(m, phi); if (d.multiplyScalar(headRadius(d)).y > capY(fa)) lo = m; else hi = m; }
    const psi = 0.01 + (lo - 0.01) * (i / (NPS - 1));
    const d = dirAt(psi, phi);
    const p = d.clone().multiplyScalar(headRadius(d) + 0.0035);
    return { p: p.add(HC), w: { Head: 1 }, uv: [j / NPH, i / NPS], col: [CAP.r, CAP.g, CAP.b] };
  }, { wrapCols: true, flip: false });
  return hair;
}

// ======================================================================================================
// Lock-card bob: the hair is built from separate, overlapping locks in layers instead of one ridged shell.
//   base   : a thin dark under-layer (gives depth in the gaps, hides the scalp)
//   mid    : 24 locks, blunt ends            outer : 18 locks on top, offset half a step, a little shorter
//   fringe : 9 pointed front locks + 8 behind them (the forehead shows through the gaps)
// Every lock is a closed, lens-shaped card that follows the fitted bob surface across its width (sub-paths at
// phi +- width/2), so it hugs the volume instead of being a flat plank, and its tip is shaped inside the lock
// (no length jumps between neighbouring vertices).
// ======================================================================================================
export const CARDS = { seed: 11, mid: 38, outer: 30, fringe: 15, fringeBack: 12, th: 0.006, lift: 0.0035, curl: 0.011, strandTex: true, fringeLen: 0.022 };
function addLock(part, o) {
  const NW = 7, NL = 40;
  const ws = [], subs = [];
  for (let k = 0; k < NW; k++) {
    const w = -1 + 2 * k / (NW - 1); ws.push(w);
    subs.push(tuftPath(o.phi + w * o.width / 2, { lenAdj: o.lenAdj || 0, extraOff: o.extraOff || 0 }));
  }
  const C = subs[(NW - 1) >> 1];
  const ring = [];   // closed cross-section: top surface -1 -> 1, then underside back
  for (let k = 0; k < NW; k++) ring.push([k, 1]);
  for (let k = NW - 2; k >= 1; k--) ring.push([k, -1]);
  const tipLen = o.tipLen ?? 0.06, point = o.point ?? 0.2, pw = o.pointPow ?? 1.6;
  part.grid(NL + 1, ring.length, (i, j) => {
    const [k, sd] = ring[j], w = ws[k];
    const u = i / NL;
    const uEnd = 1 - tipLen * Math.pow(Math.abs(w), pw);          // tip outline inside the lock (rounded / pointed)
    const ua = u * uEnd;
    const qs = sampleAt(subs[k], ua);
    // narrow toward the tip (pointed fringe locks) and slightly at the crown (locks converge at the whorl)
    const taper = (1 - (1 - point) * smooth(o.tipStart ?? 0.7, 1, u)) * (0.55 + 0.45 * smooth(0, 0.12, u));
    const qcs = sampleAt(C, ua);
    const p = qcs.p.clone().lerp(qs.p, taper);
    const out = qcs.out.clone().lerp(qs.out, taper).normalize();
    const T = qs.T.clone().lerp(qcs.T, 0.5).normalize();
    const B = new THREE.Vector3().crossVectors(T, out).normalize();
    // lens cross-section, thicker in the middle, thinning to the tip
    const th = o.th * Math.pow(Math.max(0, 1 - w * w), 0.55) * (0.35 + 0.65 * (1 - smooth(0.75, 1, u))) * (0.5 + 0.5 * smooth(0, 0.15, u));
    const lift = (o.lift || 0) * u * u;                             // layered ends stand off a little
    p.addScaledVector(out, lift + (sd > 0 ? th * 0.75 : -th * 0.25));
    if (o.sweep) p.addScaledVector(B, o.sweep * Math.pow(smooth(0.3, 1, u), 2));
    if (o.curl) p.addScaledVector(out, -o.curl * Math.pow(smooth(0.8, 1, u), 2));   // ends curl in under
    const under = sd < 0;
    const edge = Math.pow(Math.abs(w), 3);
    const col = hairColor(qs.p.y, u, 0.3 * edge + (o.groove || 0), under, o.phi + w * o.width / 2)
      .map((v) => v * (o.dark || 1) * (1 + (o.tone || 0)));
    return { p: p.add(HC), w: tuftWeights(o.phi + w * o.width / 2, qs.s, subs[k]), uv: [(w + 1) / 2 * (o.uvW || 1) + (o.uvO || 0), u], col };
  }, { wrapCols: true, flip: false });
}

// thin continuous under-layer (no ridges, no tips): outer face, rim, inner face
function addBase(part, opts) {
  const NC = 180, NV = 40, NR = 4;
  const cols = [];
  for (let j = 0; j < NC; j++) {
    const phi = -Math.PI + (j / NC) * Math.PI * 2, fa = faOf(phi);
    // in front of the forehead the base stops high, so the forehead shows between the fringe locks
    const front = 1 - smooth(FRINGE - 6, FRINGE + 10, fa);
    cols.push({ phi, path: tuftPath(phi, { lenAdj: opts.lenAdj - front * 0.02, extraOff: opts.extraOff }) });
  }
  const rows = NV * 2 + NR;
  part.grid(rows, NC, (i, j) => {
    const c = cols[j];
    let t, side;
    if (i < NV) { t = i / (NV - 1); side = 0; } else if (i < NV + NR) { t = 1; side = (i - NV + 1) / (NR + 1); } else { t = 1 - (i - NV - NR) / (NV - 1); side = 1; }
    const q = sampleAt(c.path, t);
    const th = opts.th * (0.5 + 0.5 * smooth(0, 0.3, t));
    const a = side * Math.PI;
    const p = q.p.clone().addScaledVector(q.out, -th / 2 + Math.cos(a) * th / 2);
    if (side > 0 && side < 1) p.addScaledVector(q.T, Math.sin(a) * th / 2);
    const col = hairColor(q.p.y, t, 0.6, side > 0.5, c.phi).map((v) => v * opts.dark);
    return { p: p.add(HC), w: tuftWeights(c.phi, q.s, c.path), uv: [j / NC, t * 0.5], col };
  }, { wrapCols: true, flip: true });
}

function addCap(hair) {
  const NPH = 96, NPS = 26;
  const capY = (fa) => table([[0, 0.05], [35, 0.04], [55, -0.01], [90, -0.02], [140, -0.05], [180, -0.06]], fa) * HS / 1.08;
  hair.grid(NPS, NPH, (i, j) => {
    const phi = (j / NPH) * Math.PI * 2;
    const fa = faOf(phi);
    let lo = 0.02, hi = 2.6;
    for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; const d = dirAt(m, phi); if (d.multiplyScalar(headRadius(d)).y > capY(fa)) lo = m; else hi = m; }
    const psi = 0.01 + (lo - 0.01) * (i / (NPS - 1));
    const d = dirAt(psi, phi);
    const p = d.clone().multiplyScalar(headRadius(d) + 0.0035);
    return { p: p.add(HC), w: { Head: 1 }, uv: [j / NPH, 0.02], col: [CAP.r, CAP.g, CAP.b] };
  }, { wrapCols: true, flip: false });
}

export function buildHairCards() {
  const hair = new Part('Hair');
  const rnd = rng(CARDS.seed);
  const J = (a) => (rnd() - 0.5) * 2 * a;
  addCap(hair);
  addBase(hair, { lenAdj: -0.006, extraOff: -0.0045, th: 0.004, dark: 0.72 });
  const isFringe = (phi) => faOf(phi) < FRINGE - 4;
  // hairstyle editor "lock count" (1..4): fewer, broader locks or more, finer ones
  const dens = [0.75, 1, 1.3, 1.6][Math.min(4, Math.max(1, LOCK_SPLIT)) - 1];
  const nMid = Math.round(CARDS.mid * dens), nOut = Math.round(CARDS.outer * dens);
  // A bob reads as ONE rounded volume with a clean, blunt, inward-curling hem; the locks only break its surface softly.
  // So: broad, flat, heavily overlapping locks (no tubes), near-equal lengths (no ragged spikes), every end turned
  // under toward the neck, and the outer layer only a touch shorter than the one beneath (a bevelled cut).
  // mid layer: the hem itself
  for (let i = 0; i < nMid; i++) {
    const phi = Math.PI + (i + 0.5) / nMid * Math.PI * 2 + J(1.5 * DEG);
    if (isFringe(phi)) continue;
    const step = Math.PI * 2 / nMid;
    addLock(hair, { phi, width: step * 2.0, th: CARDS.th * 0.8, lenAdj: J(0.0012), extraOff: 0.0005, tipLen: 0.02, point: 0.85, pointPow: 3,
      tipStart: 0.8, curl: CARDS.curl, lift: CARDS.lift * 0.2, tone: J(0.035), uvW: 0.5, uvO: (i % 2) * 0.5 });
  }
  // outer layer: offset half a step, 3 mm shorter, softly rounded ends (bevel), curling in a little less
  for (let i = 0; i < nOut; i++) {
    const step = Math.PI * 2 / nOut, phi = Math.PI + i * step + J(2 * DEG);
    if (isFringe(phi)) continue;
    addLock(hair, { phi, width: step * 1.75, th: CARDS.th * 0.7, lenAdj: -0.003 + J(0.0015), extraOff: 0.0038, tipLen: 0.035, point: 0.7, pointPow: 2.2,
      tipStart: 0.78, curl: CARDS.curl * 0.8, lift: CARDS.lift * 0.5, tone: 0.03 + J(0.035), sweep: J(0.0012), uvW: 0.5, uvO: 0.25 });
  }
  // face-framing side locks (both sides, in front of the ears): a little longer than the hem, narrowing to a soft
  // point and turning in toward the jaw; they cover the cut edge where the bob meets the fringe
  for (const sg of [-1, 1]) for (const [fa, L, wd, off] of [[FRINGE + 1, 0.006, 13, 0.0048], [FRINGE + 9, 0.003, 15, 0.0042]]) {
    addLock(hair, { phi: sg * fa * DEG, width: wd * DEG, th: 0.0055, lenAdj: L + J(0.001), extraOff: off, tipLen: 0.12, point: 0.3, pointPow: 1.4,
      tipStart: 0.6, curl: 0.006, sweep: sg * 0.002, tone: 0.02, uvW: 0.5, uvO: 0.25 });
  }
  // fringe: an even, slightly see-through cut with soft points; the length arcs down a little toward the temples
  const FW = (FRINGE + 4) * DEG;
  for (let i = 0; i < CARDS.fringeBack; i++) {
    const phi = -FW + (i + 0.5) / CARDS.fringeBack * 2 * FW + J(1 * DEG);
    addLock(hair, { phi, width: 2 * FW / CARDS.fringeBack * 1.9, th: 0.0045, lenAdj: CARDS.fringeLen - 0.003 + J(0.0012), extraOff: 0.0005, tipLen: 0.05, point: 0.5,
      pointPow: 1.6, tipStart: 0.75, curl: 0.002, dark: 0.85, uvW: 0.5 });
  }
  for (let i = 0; i < CARDS.fringe; i++) {
    const f = (i + 0.5) / CARDS.fringe, phi = -FW + f * 2 * FW + J(1 * DEG);
    const side = Math.sign(phi) * Math.min(1, Math.abs(phi) / FW);
    addLock(hair, { phi, width: 2 * FW / CARDS.fringe * 1.8, th: 0.005, lenAdj: CARDS.fringeLen + 0.0025 * (i % 2 ? -1 : 1) + J(0.001), extraOff: 0.0026,
      tipLen: 0.055 + 0.02 * rnd(), point: 0.42, pointPow: 1.5, tipStart: 0.72, curl: 0.0025, sweep: -side * 0.003, tone: 0.03 + J(0.03), uvW: 0.5, uvO: 0.5 * (i % 2) });
  }
  return hair;
}
