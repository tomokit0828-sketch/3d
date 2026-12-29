// Wide cargo pants (two D-shaped legs meeting at the centre seam), cargo pockets, pink tags.
import { V, smooth, table, chain, mixW, one, lerp, clamp } from './util.js';
import { Part } from './builder.js';
import { hasShoeData } from './shoes.js';

let hemY = (a) => 0.128 + 0.016 * Math.cos(a);
// with the supplied high-top sneaker: the leg tapers into a ribbed cuff that closes around the shoe collar
// (jogger-style cargo), so the chunky sole and the purple side logo stay visible; the extra length bunches above it
let TP = null;
const CUFF_H = 0.03;
function fitCuffToShoe() {
  // reference look: straight cargo leg, open hem that breaks over the sneaker (front sits higher on the tongue, back lower)
  TP = { cx: 0.098, cz: -0.004, rx: 0.080, rzf: 0.094, rzb: 0.090, y1: 0.42, straight: true };
  hemY = (a) => 0.122 + 0.024 * Math.cos(a);
}
const TOP = 1.0;
const RXl = [[0.1, 0.084], [0.3, 0.086], [0.5, 0.088], [0.7, 0.098]];
const WH = [[0.86, 0.158], [0.92, 0.149], [1.0, 0.14]];

// left-leg surface point; a: 0 front, pi/2 outer(+x), pi back, 3pi/2 inner
export function pantsPoint(a, y, inset = 0, folds = true) {
  let cxT = 0, czT = 0;
  const s = smooth(0.87, 0.70, y);
  const cx = lerp(0, lerp(0.104, 0.108, smooth(0.7, 0.1, y)), s);
  const rLeg = table(RXl, y);
  const wh = table(WH, Math.max(y, 0.86));
  let rx = lerp(wh, rLeg, s);
  let rzf = lerp(0.112, rLeg + 0.004, s), rzb = lerp(0.124, rLeg + 0.006, s);
  const cz = table([[0.12, -0.022], [0.48, 0.0], [0.9, 0.0]], y);
  let k = 1, tc = 0;
  if (TP) {
    const t = smooth(TP.y1, 0.2, y) ** 1.4;           // 0 above the taper, 1 at the cuff
    rx = lerp(rx, TP.rx, t); rzf = lerp(rzf, TP.rzf, t); rzb = lerp(rzb, TP.rzb, t);
    tc = t; cxT = TP.cx; czT = TP.cz;
  }
  const inCuff = TP && !TP.straight ? smooth(hemY(a) + CUFF_H + 0.006, hemY(a) + CUFF_H, y) : 0;
  if (folds) {
    // stacked folds at the hem and soft creases behind the knee
    k += (TP ? (TP.straight ? 0.05 : 0.075) * smooth(0.36, 0.2, y) * (1 - inCuff) : 0.045 * smooth(0.34, 0.16, y)) * Math.sin(y * 95 + a * 2.0 + (TP ? 1.3 * Math.sin(a * 3 + y * 20) : 0));
    k += 0.018 * Math.sin(a * 5 + y * 30) * Math.exp(-(((y - 0.47) / 0.06) ** 2));
    const cr = (x) => Math.pow(Math.abs(Math.sin(x)), 0.65) - 0.62;
    const pocketZone = 1 - smooth(0.25, 0.45, Math.abs(a - 1.25)) * smooth(0.40, 0.46, y) * (1 - smooth(0.72, 0.78, y));
    // long vertical drape folds hanging from the hips
    k += 0.05 * cr(a * 3.5 + 1.2 * Math.sin(y * 7 + a) + 0.4) * smooth(0.95, 0.75, y) * smooth(0.12, 0.3, y) * pocketZone;
    // knee creases (front) and pull folds toward the crotch (inner thigh)
    k += 0.035 * Math.exp(-(((y - 0.5) / 0.05) ** 2)) * Math.max(0, Math.cos(a)) * cr(y * 75 + a * 4 + Math.sin(a * 3));
    k += 0.035 * smooth(0.6, 0.8, y) * (1 - smooth(0.82, 0.88, y)) * Math.max(0, -Math.sin(a)) * cr((y - 0.4 * Math.cos(a)) * 90);
  }
  if (inCuff > 0) k = lerp(k, 1 + 0.012 * Math.abs(Math.sin(a * 70)), inCuff);   // ribbed cuff
  rx = rx * k - inset; rzf = rzf * k - inset; rzb = rzb * k - inset;
  const sa = Math.sin(a), ca = Math.cos(a);
  let x = lerp(cx, cxT, tc) + rx * Math.sign(sa) * Math.abs(sa) ** 0.9;
  const z = lerp(cz, czT, tc) + (ca >= 0 ? rzf : rzb) * Math.sign(ca) * Math.abs(ca) ** 0.9;
  x = Math.max(x, 0.0008);
  return V(x, y, z);
}

export function pantsWeights(p) {
  const x = Math.abs(p.x), y = p.y;
  const S = p.x >= 0 ? 'Left' : 'Right';
  const yb = 0.835 + 0.05 * smooth(0.04, 0.17, x);
  let w = chain(-y, [{ bone: 'Hips' }, { bone: `${S}UpLeg`, start: -yb }, { bone: `${S}Leg`, start: -0.485 }, { bone: `${S}Foot`, start: -0.17 }], [0.06, 0.07, 0.05]);
  // only part of the hem follows the foot
  if (w[`${S}Foot`]) { const f = w[`${S}Foot`]; w[`${S}Foot`] = f * 0.35; w[`${S}Leg`] = (w[`${S}Leg`] || 0) + f * 0.65; }
  // centre seam stays with the hips so the legs don't tear apart
  const hb = (1 - smooth(0.0, 0.05, x)) * smooth(0.68, 0.78, y) * 0.7;
  return hb > 0 ? mixW([[w, 1 - hb], [one('Hips'), hb]]) : w;
}

function surfNormal(a, y) {
  const e = 1e-3;
  const p0 = pantsPoint(a, y), pa = pantsPoint(a + e, y), py = pantsPoint(a, y + e);
  return pa.sub(p0).cross(py.sub(p0)).normalize().negate();
}

// pillow panel conforming to the pants surface
function panel(part, a0, a1, y0, y1, th, edge = 0.12, nu = 16, nv = 14) {
  part.grid(nv + 3, nu + 3, (i, j) => {
    // first/last row/col are the base (offset 0) => vertical walls
    const u = clamp((j - 1) / nu, 0, 1), v = clamp((i - 1) / nv, 0, 1);
    const wall = i === 0 || j === 0 || i === nv + 2 || j === nu + 2;
    const a = lerp(a0, a1, u), y = lerp(y0, y1, v);
    const p = pantsPoint(a, y, 0, false);
    const n = surfNormal(a, y);
    const h = wall ? 0.0005 : th * (0.55 + 0.45 * smooth(0, edge, u) * smooth(1, 1 - edge, u) * smooth(0, edge, v) * smooth(1, 1 - edge, v));
    return { p: p.addScaledVector(n, h), w: pantsWeights(p), uv: [u, v] };
  }, { flip: true });
}

export function buildPants() {
  if (hasShoeData()) fitCuffToShoe();
  const pants = new Part('Pants');
  const NA = 88, rows = [];
  for (let s = 0; s <= 1.0001; s += 1 / 180) rows.push({ s, inset: 0 });
  rows.push({ s: 1, inset: 0.004, dy: 0.002 });
  rows.push({ s: 1, inset: 0.008, dy: 0.02 }); // inner hem fold
  pants.grid(rows.length, NA + 1, (i, j) => {
    const a = (j / NA) * Math.PI * 2;
    const r = rows[i];
    const y = lerp(TOP, hemY(a), r.s) + (r.dy || 0);
    const p = pantsPoint(a, y, r.inset);
    return { p, w: pantsWeights(p), uv: [j / NA, 1 - r.s] };
  }, { flip: true });

  const pockets = new Part('Pants_Pockets');
  const D = Math.PI / 180;
  panel(pockets, 46 * D, 98 * D, 0.50, 0.665, 0.012);         // cargo pocket
  panel(pockets, 43 * D, 101 * D, 0.628, 0.68, 0.019, 0.25);  // flap
  panel(pockets, 25 * D, 40 * D, 0.86, 0.9, 0.004, 0.2, 6, 6); // small slash-pocket hint near the hip (hidden by jacket mostly)
  const tag = new Part('Pants_Tag');
  panel(tag, 38 * D, 43 * D, 0.525, 0.575, 0.016, 0.2, 4, 8);
  pants.mirrorAppend(); pockets.mirrorAppend(); tag.mirrorAppend();
  return { pants, pockets, tag };
}
