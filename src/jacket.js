// Oversized zip-up blouson: torso (high neck, rib hem), sleeves (rib cuffs), zipper.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { V, smooth, table, chain, mixW, one, lerp } from './util.js';
import { Part, placed } from './builder.js';
import { J, ARM_DIR, PALM_N, armA } from './rig.js';
import { TORSO_UV } from './textures.js';

const Wt = [[0.895, 0.163], [0.945, 0.166], [0.962, 0.186], [1.02, 0.194], [1.15, 0.194], [1.26, 0.197], [1.31, 0.202], [1.35, 0.196], [1.38, 0.18], [1.40, 0.158], [1.418, 0.128], [1.432, 0.098], [1.442, 0.074], [1.455, 0.066], [1.53, 0.066]];
const DFt = [[0.895, 0.113], [0.945, 0.116], [0.962, 0.134], [1.05, 0.138], [1.2, 0.14], [1.3, 0.128], [1.37, 0.108], [1.4, 0.088], [1.425, 0.068], [1.45, 0.058], [1.53, 0.054]];
const DBt = [[0.895, 0.108], [0.945, 0.111], [0.962, 0.127], [1.1, 0.13], [1.25, 0.134], [1.33, 0.127], [1.38, 0.11], [1.41, 0.088], [1.435, 0.07], [1.455, 0.064], [1.53, 0.063]];
const ZCt = [[0.9, 0.0], [1.2, 0.0], [1.42, -0.008], [1.53, -0.012]];
const collarTop = (a) => 1.453 + 0.031 * (1 - Math.cos(a)) / 2 + 0.016 * (1 + Math.cos(a)) / 2; // bald sheet (front row 429, back 395), front raised to the hair sheet
const COLLAR0 = 1.428;

export function torsoPoint(a, y, inset = 0) {
  const e = y > 1.44 ? 2.05 : 2.6;
  const W = table(Wt, y) * lerp(0.95, 0.87, smooth(0.96, 1.1, y)) * lerp(1, 1 / 0.87, smooth(1.38, 1.43, y) * smooth(0.96, 1.1, y)) - inset, df = table(DFt, y) - inset, db = table(DBt, y) - inset;
  const s = Math.sin(a), c = Math.cos(a);
  const x = W * Math.sign(s) * Math.abs(s) ** (2 / e);
  const z = table(ZCt, y) + (c >= 0 ? df : db) * Math.sign(c) * Math.abs(c) ** (2 / e);
  return V(x, y, z);
}

// cloth folds: soft crest, sharper valley
const crest = (x) => Math.pow(Math.abs(Math.sin(x)), 0.65) - 0.62;
// blouson gathering above the hem rib, side drape from the armpits, slack across the back
function torsoFold(p, a, y) {
  const zc = table(ZCt, y);
  const n = V(p.x, 0, p.z - zc).normalize();
  const s = Math.sin(a), c = Math.cos(a);
  const nearZip = smooth(0.05, 0.16, Math.abs(Math.atan2(s, c)));      // keep the zipper line clean
  let d = 0;
  // puff over the rib + gathered vertical folds that die out upward
  const gather = 1 - smooth(0.955, 1.13, y);
  d += 0.010 * Math.exp(-(((y - 0.985) / 0.035) ** 2)) * smooth(0.95, 0.965, y);
  d += 0.0065 * gather * smooth(0.948, 0.962, y) * crest(a * 11 + 0.35 * Math.sin(a * 3 + 1.0) + 9 * (y - 0.95));
  // diagonal folds from the armpits toward the centre (front & back)
  const side = smooth(0.35, 0.85, Math.abs(s));
  const diag = Math.exp(-(((y - 1.2) / 0.11) ** 2));
  d += 0.0045 * side * diag * crest((y + 0.55 * Math.abs(p.x)) * 70);
  // long soft drape on the back
  d += 0.003 * smooth(0, -0.6, c) * smooth(1.0, 1.15, y) * (1 - smooth(1.25, 1.36, y)) * crest(a * 5 + y * 8);
  p.addScaledVector(n, d * nearZip);
}

export function torsoWeights(p) {
  const y = p.y, ax = Math.abs(p.x);
  const S = p.x >= 0 ? 'Left' : 'Right';
  const base = chain(y, [{ bone: 'Hips' }, { bone: 'Spine', start: 0.985 }, { bone: 'Spine1', start: 1.10 }, { bone: 'Spine2', start: 1.215 }], 0.045);
  const nk = 0.6 * smooth(1.43, 1.5, y);
  const sh = smooth(0.08, 0.18, ax) * smooth(1.22, 1.36, y);
  const armPart = smooth(0.15, 0.205, ax) * 0.65;
  const ap = smooth(0.15, 0.195, ax) * smooth(1.13, 1.25, y) * (1 - smooth(1.3, 1.36, y)) * 0.35;
  const rest = Math.max(0, 1 - sh - ap);
  return mixW([
    [base, rest * (1 - nk)], [one('Neck'), rest * nk],
    [one(`${S}Shoulder`), sh * (1 - armPart)],
    [one(`${S}Arm`), sh * armPart + ap],
  ]);
}

function torsoUV(p, back) {
  const v = (p.y - TORSO_UV.y0) / TORSO_UV.yh;
  const x = back ? -p.x : p.x;
  return [(back ? 0.5 : 0) + ((x - TORSO_UV.x0) / TORSO_UV.xw) * 0.5, v];
}

export function buildJacket() {
  const torso = new Part('Jacket_Body');
  // rows: [y-param fn(a), inset]
  const rows = [];
  rows.push({ f: () => 0.912, inset: 0.008 });           // inner hem fold
  rows.push({ f: () => 0.897, inset: 0.004 });
  for (let y = 0.895; y < COLLAR0 - 1e-4; y += 0.005) rows.push({ f: () => y, inset: 0, folds: true });
  const NCOL = 9;
  for (let k = 0; k <= NCOL; k++) rows.push({ f: (a) => lerp(COLLAR0, collarTop(a), k / NCOL), inset: 0 });
  rows.push({ f: (a) => collarTop(a) + 0.002, inset: 0.003 });
  rows.push({ f: (a) => collarTop(a) - 0.012, inset: 0.006 }); // inner lip
  const M = 72;
  for (const back of [false, true]) {
    torso.grid(rows.length, M + 1, (i, j) => {
      const a = (back ? Math.PI / 2 : -Math.PI / 2) + (j / M) * Math.PI;
      const r = rows[i];
      const y = r.f(a);
      const p = torsoPoint(a, y, r.inset);
      if (r.folds) torsoFold(p, a, y);
      return { p, w: torsoWeights(p), uv: torsoUV(p, back) };
    }, { flip: false });
  }

  // zipper strip along the front centre
  const zip = new Part('Jacket_Zipper');
  const zr = [];
  for (let y = 0.9; y <= collarTop(0) - 0.002; y += 0.006) zr.push(y);
  const prof = [[-0.0045, -0.001], [-0.0045, 0.0022], [-0.0015, 0.0032], [0.0015, 0.0032], [0.0045, 0.0022], [0.0045, -0.001]];
  zip.grid(zr.length, prof.length, (i, j) => {
    const c = torsoPoint(0, zr[i]);
    const p = V(c.x + prof[j][0], c.y, c.z + prof[j][1]);
    return { p, w: torsoWeights(c) };
  });
  // zipper pull at the collar
  const top = torsoPoint(0, collarTop(0) - 0.012);
  const pull = placed(new RoundedBoxGeometry(0.011, 0.026, 0.004, 2, 0.0015), top.clone().add(V(0, -0.013, 0.006)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.15, 0, 0)));
  zip.addGeometry(pull, () => torsoWeights(top));
  const slider = placed(new RoundedBoxGeometry(0.012, 0.012, 0.006, 2, 0.002), top.clone().add(V(0, 0.001, 0.004)));
  zip.addGeometry(slider, () => torsoWeights(top));

  // sleeves
  const sleeve = new Part('Jacket_Sleeves');
  const RT = [[-0.045, 0.05], [-0.01, 0.06], [0.04, 0.067], [0.09, 0.068], [0.2, 0.063], [0.27, 0.059], [0.36, 0.061], [0.42, 0.059], [0.455, 0.054], [0.475, 0.045], [0.487, 0.041], [0.535, 0.040]];
  const CUFF0 = 0.487, END = 0.535;
  const as = [];
  for (let a = -0.045; a < END; a += 0.0035) as.push({ a, r: null });
  as.push({ a: END, r: null });
  as.push({ a: END + 0.002, r: 0.04 });
  as.push({ a: END - 0.012, r: 0.037 }); // inner lip
  const e1 = V(0, 0, 1), e2 = PALM_N.clone(); // perpendicular frame
  const N = 56;
  const sleeveV = (a) => (a + 0.045) / (END + 0.045);
  sleeve.grid(as.length, N + 1, (i, j) => {
    const { a, r: rr } = as[i];
    let r = rr ?? table(RT, a);
    const g = (j / N) * Math.PI * 2;
    // a few soft folds on the forearm / elbow
    if (rr == null) {
      // forearm bunching: stacked, slightly spiralling rings above the cuff
      const bunch = smooth(0.27, 0.36, a) * (1 - smooth(0.455, 0.478, a));
      r *= 1 + 0.085 * bunch * crest(a * 62 + 2.4 * Math.sin(g + a * 9) + 0.9 * Math.sin(2 * g + 1.3)) * (0.55 + 0.45 * Math.sin(g * 2 + a * 40));
      r *= 1 + 0.04 * bunch * crest(g * 2.5 - a * 70 + 0.8);
      // elbow creases (inner side) and drape folds under the upper arm
      const inner = Math.max(0, Math.sin(g));
      r *= 1 + 0.06 * Math.exp(-(((a - 0.245) / 0.04) ** 2)) * inner * crest(a * 80 + 3 * Math.cos(g));
      r *= 1 + 0.055 * smooth(0.02, 0.06, a) * (1 - smooth(0.16, 0.24, a)) * crest(g * 4 + a * 10 + 0.5);
      r *= 1 + 0.03 * smooth(0.1, 0.2, a) * (1 - smooth(0.4, 0.46, a)) * crest(g * 3 - a * 25);
    }
    // flatten the top near the shoulder to merge into the torso line
    const up = -Math.sin(g); // e2 points down/in, so -sin = up/out
    const squash = 1 - 0.3 * smooth(0.06, -0.04, a) * Math.max(0, up);
    const p = J.LeftArm.clone().addScaledVector(ARM_DIR, armA(a))
      .addScaledVector(e1, Math.cos(g) * r).addScaledVector(e2, Math.sin(g) * r * squash);
    const w = chain(a, [{ bone: 'LeftShoulder' }, { bone: 'LeftArm', start: 0.005 }, { bone: 'LeftForeArm', start: 0.27 }, { bone: 'LeftHand', start: 0.525 }], [0.05, 0.055, 0.02]);
    // top of the root shares the torso's shoulder weighting
    const root = smooth(0.03, -0.04, a);
    const w2 = root > 0 ? mixW([[w, 1 - root], [torsoWeights(p), root]]) : w;
    return { p, w: w2, uv: [j / N, 1 - sleeveV(Math.min(a, END))] };
  }, { flip: false });
  // mirror sleeves
  sleeve.mirrorAppend();
  return { torso, zip, sleeve, cuffV: 1 - sleeveV(CUFF0) };
}
