// Head (SDF-sculpted, jaw-split mouth), face decals, neck, hands.
import * as THREE from 'three';
import { V, clamp, lerp, smooth, table, chain, mixW, one } from './util.js';
import { Part } from './builder.js';
import { J, ARM_DIR, PALM_N, THUMB_T, HK, GLOBAL_SCALE } from './rig.js';
import { EYE_C, EYE_RECT, UPPER, LOWER, IRIS, EYE_K, SOCKET, LASH_RECT, bez, bezT } from './eyeShape.js';

import { HC, HS } from './headDims.js';
export { HC, HS };
export const SKIN = new THREE.Color('#f8e4dc');
const SKIN_SHADE = new THREE.Color('#d8968e');
const MOUTH_IN = new THREE.Color('#5a1822');
const BLUSH = new THREE.Color('#f2aab3');
const lin = (c) => [c.r, c.g, c.b];

// ---------- head SDF (head-local coordinates, unscaled then * HS) ----------
import { headSDF as baseSDF, sdEll, smin, smax, HEAD } from './headShape.js';

function frontZ(x, y) {
  let lo = -0.05, hi = 0.2;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (baseSDF(V(x, y, m), HEAD, false) < 0) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
const SOCKET_Z = frontZ(EYE_C.x + SOCKET.dx, EYE_C.y + SOCKET.dy);
// optional lower-face shortening (f < 1 pulls everything below the mouth up with a smooth ramp); identity by default:
// measured on the mesh, the traced head already matches the reference turnaround's proportions
export const CHIN_WARP = { f: 1.0, w: 0.012 };
function warpY(p) {
  const ym = MOUTH_Y / HS, d = ym - p.y;
  if (d <= 0) return p;
  const { f, w } = CHIN_WARP, r = d < w ? d * d / (2 * w) : d - w / 2;
  return V(p.x, p.y - (1 / f - 1) * r, p.z);
}
// midline profile traced off the reference turnaround's side view (assets/ref_sheet.jpg): how far (metres, unscaled)
// the reference profile stands in front of the fitted head, sampled every 0.05 eye-to-chin below the eye centre
export const PROFILE_TRACE = { on: true, k: 1.0, tab: [[-0.1, 0], [0, 0], [0.05, 0.0014], [0.1, 0.0031], [0.15, 0.0064], [0.2, 0.0105], [0.25, 0.0170], [0.3, 0.0107], [0.35, 0.0043], [0.4, 0.0013], [0.46, 0]] };
const EYE_BALL_Y0 = -0.0322, EC_LEN = 0.0818;
function profileOff(p) {
  if (!PROFILE_TRACE.on || p.z < 0.015) return 0;
  const yec = (EYE_BALL_Y0 - p.y) / EC_LEN;
  if (yec < -0.1 || yec > 0.46) return 0;
  const o = table(PROFILE_TRACE.tab, yec) * PROFILE_TRACE.k;
  const w = 0.0095;   // nose only: lips and chin stay on the fitted head (offsetting them read as a pout in the front view)
  return o * Math.exp(-((p.x / w) ** 2)) * smooth(0.015, 0.045, p.z);
}
function rawSDF(p0) {
  const p = warpY(p0);
  let d = baseSDF(p, HEAD, false) - profileOff(p);
  // shallow almond eye sockets
  for (const s of [-1, 1]) {
    d = smax(d, -sdEll(p0, [s * (EYE_C.x + SOCKET.dx), EYE_C.y + SOCKET.dy, SOCKET_Z + 0.0042], [SOCKET.rx, SOCKET.ry, 0.0045]), 0.005);   // socket around the traced opening
  }
  return d;
}
export function headSDF(q) {
  const p = q.clone().divideScalar(HS);
  return rawSDF(p) * HS;
}
// front surface z of the head (head-local, unscaled) at (x, y)
export function surfZ(x, y) {
  let lo = -0.02, hi = 0.2;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (rawSDF(V(x, y, m)) < 0) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
// almond outline as two functions of eye-space x (left eye; x grows to the outer corner)
const ALM = (() => {
  const s = (P) => { const a = []; for (let i = 0; i <= 200; i++) a.push(bez(P, i / 200)); return a; };
  return { up: s(UPPER), lo: s(LOWER), x0: UPPER[0][0], x1: UPPER[3][0] };
})();
function curveY(arr, x) {
  for (let i = 1; i < arr.length; i++) if (arr[i][0] >= x) { const t = (x - arr[i - 1][0]) / ((arr[i][0] - arr[i - 1][0]) || 1); return arr[i - 1][1] + t * (arr[i][1] - arr[i - 1][1]); }
  return arr[arr.length - 1][1];
}
export function almondIn(x, y, m = 0) {
  if (x <= ALM.x0 + m || x >= ALM.x1 - m) return false;
  return y < curveY(ALM.up, x) - m && y > curveY(ALM.lo, x) + m;
}
export function almondSnap(x, y) {
  // nearest point on the closed outline
  const L = ALM.loop || (ALM.loop = almondLoop(400));
  let best = 1e9, bx = 0, by = 0;
  for (let i = 0; i < L.length; i++) {
    const [ax, ay] = L[i], [cx, cy] = L[(i + 1) % L.length];
    const dx = cx - ax, dy = cy - ay, t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    const px = ax + t * dx, py = ay + t * dy, d = (px - x) ** 2 + (py - y) ** 2;
    if (d < best) { best = d; bx = px; by = py; }
  }
  return [bx, by];
}
export function almondLoop(n = 96) {
  // closed loop: upper inner->outer, lower outer->inner
  const out = [];
  for (let i = 0; i <= n / 2; i++) out.push(bez(UPPER, i / (n / 2)));
  for (let i = n / 2 - 1; i >= 1; i--) out.push(bez(LOWER, i / (n / 2)));
  return out;
}
// eyeball (left): a flattened sphere behind the opening (CloneX: separate eye meshes on LeftEye/RightEye),
// its axis tilted toward the face normal at the eye so the outer side stays inside the temple
// tuned (scratchpad ballsearch): nothing pokes through the temple, mean socket depth 3.5 mm
export const EYEBALL = { rx: 0.031, ry: 0.028, rz: 0.016, tilt: 1.2, gap: 0.0012, dx: -0.004, dy: 0 };
export function eyeFrameCompute() { eyeFrame.F = null; return eyeFrame(); }
export const eyeFrame = (() => {
  const f = () => {
    if (f.F) return f.F;
    let F;
    const zf = surfZ(EYE_C.x, EYE_C.y), p = V(EYE_C.x, EYE_C.y, zf);
    const e = 0.0005, d = (q) => rawSDF(q);
    const n0 = V(d(V(p.x + e, p.y, p.z)) - d(V(p.x - e, p.y, p.z)), d(V(p.x, p.y + e, p.z)) - d(V(p.x, p.y - e, p.z)), d(V(p.x, p.y, p.z + e)) - d(V(p.x, p.y, p.z - e))).normalize();
    const n = V(0, 0, 1).lerp(n0, EYEBALL.tilt).normalize();
    const xa = V(0, 1, 0).cross(n).normalize(), ya = n.clone().cross(xa);
    const c = p.clone().addScaledVector(n, -(EYEBALL.gap + EYEBALL.rz)).addScaledVector(xa, EYEBALL.dx).addScaledVector(ya, EYEBALL.dy);
    F = { c, n, xa, ya };
    f.F = F;
    return F;
  };
  return f;
})();
export function eyeballCenter() { return eyeFrame().c.clone(); }
// point on the ball reached from head-local point p by moving along -n
export function ballHitX(p) { return ballHit(p); }
function ballHit(p) {
  const { c, n, xa, ya } = eyeFrame(), q = p.clone().sub(c);
  const a = q.dot(xa), b = q.dot(ya);
  const z = EYEBALL.rz * Math.sqrt(Math.max(0, 1 - (a / EYEBALL.rx) ** 2 - (b / EYEBALL.ry) ** 2));
  return c.clone().addScaledVector(xa, a).addScaledVector(ya, b).addScaledVector(n, z);
}

/** Socket walls: from the opening outline straight back onto the eyeball, so no gap shows. */
export function buildEyeSockets(body) {
  const loop = almondLoop(96), n = loop.length;
  const start = body.count, startIdx = body.idx.length;
  const col = lin(SKIN_SHADE.clone().lerp(new THREE.Color('#3a1f24'), 0.55));
  body.grid(3, n, (i, j) => {
    const [ex, ey] = loop[j];
    const x = EYE_C.x + ex, y = EYE_C.y + ey, ps = V(x, y, surfZ(x, y));
    const pb = ballHit(ps).addScaledVector(eyeFrame().n, -0.0006);
    const q = i === 0 ? ps : ps.clone().lerp(pb, i === 1 ? 0.45 : 1);
    return { p: q.multiplyScalar(HS).add(HC), w: one('Head'), col: i === 0 ? lin(SKIN) : col };
  }, { wrapCols: true, flip: true });
  body.mirrorAppend(start, startIdx);
}

/** Eye bones (Mixamo LeftEye / RightEye) at the eyeball centres. */
export function eyeBoneDefs() {
  const c = eyeballCenter().multiplyScalar(HS).add(HC);
  return [
    { n: 'LeftEye', p: 'Head', c: null, pos: c.clone() },
    { n: 'RightEye', p: 'Head', c: null, pos: V(-c.x, c.y, c.z) },
  ];
}

/** Eyeballs (rotate with the eye bones) and the shine shell (follows the head), both eyes. */
export function buildEyeballs() {
  const { c, n, xa, ya } = eyeFrame(), R = EYE_RECT;
  const ball = new Part('Eyeballs'), shine = new Part('EyeShine');
  const NT = 40, NPh = 64;
  const sphere = (part, grow, w) => {
    const start = part.count;
    const at = (d) => {
      const q = c.clone().addScaledVector(xa, d.x * (EYEBALL.rx + grow)).addScaledVector(ya, d.y * (EYEBALL.ry + grow)).addScaledVector(n, d.z * (EYEBALL.rz + grow));
      // planar projection along the eye axis, in eye space (iris texture drawn in EYE_RECT space)
      // front planar projection: the eye texture was traced from the front view
      const a = q.x - EYE_C.x, b = q.y - EYE_C.y;
      return { p: q.multiplyScalar(HS).add(HC), w, uv: [(a - R.x0) / (R.x1 - R.x0), (b - R.y0) / (R.y1 - R.y0)] };
    };
    part.grid(NT, NPh, (i, j) => {
      // front cap only (theta from the axis); the back is never visible
      const th = 0.5 * Math.PI * 1.1 * (i + 1) / NT, ph = 2 * Math.PI * j / NPh;
      return at(V(Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)));
    }, { wrapCols: true, flip: true });
    const P = at(V(0, 0, 1));
    part.cap([...Array(NPh).keys()].map((j) => start + j), P.p, w, false, P.uv);
  };
  sphere(ball, 0, one('LeftEye'));
  sphere(shine, 0.0008, one('Head'));
  ball.mirrorAppend(); shine.mirrorAppend();
  return { ball, shine };
}
export function headRadius(dir) {
  let lo = 0, hi = 0.25;
  const p = V();
  for (let i = 0; i < 32; i++) {
    const m = (lo + hi) / 2;
    p.copy(dir).multiplyScalar(m);
    if (headSDF(p) < 0) lo = m; else hi = m;
  }
  return (lo + hi) / 2;
}
function sdfNormal(p) {
  const e = 0.0005;
  return V(
    headSDF(V(p.x + e, p.y, p.z)) - headSDF(V(p.x - e, p.y, p.z)),
    headSDF(V(p.x, p.y + e, p.z)) - headSDF(V(p.x, p.y - e, p.z)),
    headSDF(V(p.x, p.y, p.z + e)) - headSDF(V(p.x, p.y, p.z - e))).normalize();
}
// cheap ambient occlusion from the SDF
function sdfAO(p) {
  const n = sdfNormal(p);
  let occ = 0, w = 1;
  for (const d of [0.002, 0.004, 0.008, 0.014]) {
    occ += w * Math.max(0, d - headSDF(p.clone().addScaledVector(n, d))) / d;
    w *= 0.6;
  }
  return clamp(1 - occ * 0.55, 0, 1);
}
const dirOf = (th, ph) => V(Math.sin(th) * Math.sin(ph), Math.cos(th), Math.sin(th) * Math.cos(ph));
const headPt = (th, ph) => { const d = dirOf(th, ph); return d.multiplyScalar(headRadius(d)); };

export const MOUTH_Y = -0.0873 * HS;

export function buildHead(body) {
  const NC = 128, NR = 110;
  let a = Math.PI / 2, b = Math.PI;
  for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (headPt(m, 0).y > MOUTH_Y) a = m; else b = m; }
  const thM = (a + b) / 2;
  const rows = [];
  // denser rows around the face (theta 1.2 .. 2.3)
  for (let i = 0; i < NR; i++) {
    const t = i / (NR - 1);
    const th = 0.02 + (Math.PI - 0.04) * (t + 0.08 * Math.sin(2 * Math.PI * t) * -1);
    rows.push({ th, type: 'n' });
  }
  rows.sort((x, y) => x.th - y.th);
  let k = 0, best = 9;
  rows.forEach((r, i) => { if (Math.abs(r.th - thM) < best) { best = Math.abs(r.th - thM); k = i; } });
  rows.splice(k, 1, { th: thM, type: 'UL' }, { th: thM, type: 'UI' }, { th: thM, type: 'LI' }, { th: thM, type: 'LL' });
  // columns denser at the front
  const cols = [];
  for (let j = 0; j < NC; j++) { const t = j / NC; cols.push(Math.PI * 2 * (t - 0.06 * Math.sin(2 * Math.PI * t))); }

  const mouthW = 0.012 * HS;
  const mask = (x) => 1 - smooth(0.45 * mouthW, mouthW, Math.abs(x));
  const yl = cols.map((ph) => headPt(thM, ph).y);
  const jawW = (p, j, type) => {
    const front = smooth(-0.03, 0.012, p.z);
    if (type === 'UL' || type === 'UI') return 0;
    if (type === 'LI' || type === 'LL') return mask(p.x) * front;
    const vert = smooth(0.0, 0.032, yl[j] - p.y) * 0.95;
    const side = 1 - smooth(0.05, 0.075, Math.abs(p.x)) * smooth(-0.07, -0.03, p.y);
    return clamp(Math.max(mask(p.x), vert) * front * side, 0, 1);
  };
  const base = body.count;
  rows.forEach((r, i) => {
    cols.forEach((ph, j) => {
      const pl = headPt(r.th, ph);
      const jw = r.th < thM ? 0 : jawW(pl, j, r.type);
      const ao = sdfAO(pl);
      // baked AO stays off the front of the face: the reference face is shaded flat (anime style), AO there drew muzzle lines
      const faceF = smooth(0.02 * HS, 0.05 * HS, pl.z) * (1 - smooth(0.035 * HS, 0.055 * HS, Math.abs(pl.x))) * smooth(-0.125 * HS, -0.1 * HS, pl.y) * smooth(0.0, -0.02 * HS, pl.y);
      let col = SKIN.clone().lerp(SKIN_SHADE, (1 - ao) * 0.6 * (1 - 0.85 * faceF));
      for (const sx of [-1, 1]) {
        const g = Math.exp(-(((pl.x - sx * 0.05 * HS) / 0.016) ** 2 + ((pl.y + 0.056 * HS) / 0.009) ** 2)) * smooth(0.0, 0.03, pl.z);
        col.lerp(BLUSH, g * 0.45);
      }
      // faint lip tint
      const lip = Math.exp(-((pl.x / 0.009) ** 2 + ((pl.y + 0.0888 * HS) / 0.003) ** 2)) * smooth(0.05, 0.07, pl.z);
      col.lerp(new THREE.Color('#e9a9ab'), lip * 0.5);
      if (r.type === 'UI' || r.type === 'LI') col.lerp(MOUTH_IN, mask(pl.x));
      const w = mixW([[one('Head'), 1 - jw], [one('Jaw'), jw]]);
      body.add(pl.clone().add(HC), w, [j / NC, i / rows.length], lin(col));
    });
  });
  const R = rows.length;
  // ---- eye openings (CloneX-style construction: the face has real openings, eyeballs sit behind them) ----
  // vertices inside the almond are flagged; those on kept quads are snapped onto the outline
  const inside = new Uint8Array(R * NC);
  for (let k = 0; k < R * NC; k++) {
    const p = body.pos[base + k], lx = (p.x - HC.x) / HS, ly = (p.y - HC.y) / HS, lz = (p.z - HC.z) / HS;
    if (lz > 0.02 && almondIn(Math.abs(lx) - EYE_C.x, ly - EYE_C.y, 0)) inside[k] = 1;
  }
  const fullIdx = [];
  const keep = (k) => !inside[k];
  const usedByKept = new Uint8Array(R * NC);
  const quads = [];
  for (let i = 0; i < R - 1; i++) for (let j = 0; j < NC; j++) {
    const j1 = (j + 1) % NC;
    const q = [i * NC + j, (i + 1) * NC + j, (i + 1) * NC + j1, i * NC + j1];
    fullIdx.push(base + q[0], base + q[1], base + q[2], base + q[0], base + q[2], base + q[3]);
    if (q.every((k) => inside[k])) continue;
    q.forEach((k) => { usedByKept[k] = 1; });
    quads.push(q);
  }
  for (let k = 0; k < R * NC; k++) if (inside[k] && usedByKept[k]) {
    const p = body.pos[base + k], sx = Math.sign(p.x - HC.x) || 1;
    const lx = Math.abs((p.x - HC.x) / HS) - EYE_C.x, ly = (p.y - HC.y) / HS - EYE_C.y;
    const [ex, ey] = almondSnap(lx, ly);
    const X = sx * (EYE_C.x + ex), Y = EYE_C.y + ey;
    p.set(HC.x + X * HS, HC.y + Y * HS, HC.z + surfZ(X, Y) * HS);
  }
  for (const q of quads) body.quad(base + q[0], base + q[1], base + q[2], base + q[3]);
  const topRing = [...Array(NC).keys()].map((j) => base + j);
  body.cap(topRing.slice().reverse(), headPt(0, 0).add(HC), one('Head'), false, [0, 0], lin(SKIN));
  const botRing = [...Array(NC).keys()].map((j) => base + (R - 1) * NC + j);
  body.cap(botRing, headPt(Math.PI, 0).add(HC), one('Head'), false, [0, 1], lin(SKIN));
  // Anime-style face shading: blend the face's normals toward a smooth proxy ellipsoid (the usual
  // "normal transfer from a sphere" trick), so small relief lumps don't break the cel-like shading.
  const end = body.count;
  (body.normalHooks ||= []).push((nor, pos) => {
    const PC = V(0, -0.03, -0.035), PR = V(0.088, 0.1, 0.105);
    const p = V(), g = V(), n = V();
    for (let i = base; i < end; i++) {
      p.fromBufferAttribute(pos, i).divideScalar(GLOBAL_SCALE).sub(HC).divideScalar(HS);   // built positions are already scaled
      const w = 0.95 * smooth(0.015, 0.05, p.z) * smooth(0.01, -0.012, p.y) * smooth(-0.135, -0.112, p.y) * (1 - smooth(0.055, 0.075, Math.abs(p.x)))
        * (1 - 0.6 * Math.exp(-((p.x / 0.0075) ** 2) - (((p.y + 0.051) / 0.011) ** 2)));   // keep part of the (traced) nose
      if (w <= 0.001) continue;
      g.set((p.x - PC.x) / (PR.x * PR.x), (p.y - PC.y) / (PR.y * PR.y), (p.z - PC.z) / (PR.z * PR.z)).normalize();
      n.fromBufferAttribute(nor, i).lerp(g, w).normalize();
      nor.setXYZ(i, n.x, n.y, n.z);
    }
  });
  return { thM, fullIdx };
}

// ---------- ears (measured on the bald side reference: rows 258-333, cols 113-160) ----------
export function buildEars(body) {
  const C0 = [0.0852, -0.0426, -0.0255], HA = 0.0268, HB = 0.0166, TILT = 0.21, YAW = 0.28;
  const NRo = 22, NPs = 56;
  for (const sx of [1, -1]) {
    const A = V(0, Math.cos(TILT), -Math.sin(TILT));                     // up along the ear, top leans back
    const B = V(-Math.sin(YAW), Math.sin(TILT) * Math.cos(YAW), Math.cos(TILT) * Math.cos(YAW)); // toward the face; back edge flares out
    const N = new THREE.Vector3().crossVectors(B, A); if (N.x < 0) N.negate();
    const rows = [];
    for (let i = 0; i <= NRo; i++) rows.push({ rho: i / NRo, side: 1 });
    for (let i = NRo; i >= 0; i--) rows.push({ rho: i / NRo, side: -1 });
    body.grid(rows.length, NPs, (i, j) => {
      const { rho, side } = rows[i];
      const psi = (j / NPs) * Math.PI * 2;
      const an = rho * Math.sin(psi), bn = rho * Math.cos(psi);
      const hb = HB * (0.84 + 0.16 * an);                                // wide top, narrower lobe
      const a = an * HA, b = bn * hb + 0.0025 * (1 - an) * 0.5;
      const close = Math.pow(Math.max(0, 1 - rho * rho), 0.45);
      const rim = Math.exp(-(((rho - 0.82) / 0.13) ** 2));
      const bowl = Math.exp(-(((an + 0.12) / 0.5) ** 2) - (((bn - 0.18) / 0.45) ** 2)) * (1 - smooth(0.0, 0.25, an - 0.55));
      const lobe = smooth(-0.45, -0.85, an);
      let h = side > 0 ? (0.0042 + 0.0032 * rim - 0.0046 * bowl * (1 - lobe)) * close : -0.0022 * close;
      const q = V(C0[0], C0[1], C0[2]).addScaledVector(A, a).addScaledVector(B, b).addScaledVector(N, h);
      q.x *= sx;
      const shade = side > 0 ? bowl * (1 - lobe) * 0.55 + rim * 0.0 : 0.25;
      const col = SKIN.clone().lerp(SKIN_SHADE, shade);
      return { p: q.multiplyScalar(HS).add(HC), w: one('Head'), col: lin(col) };
    }, { wrapCols: true, flip: sx < 0 });
  }
}

// ---------- face pieces ----------
function hitFront(mesh, x, y) {
  const rc = new THREE.Raycaster(V(HC.x + x, HC.y + y, HC.z + 0.4), V(0, 0, -1));
  let h = rc.intersectObject(mesh, false)[0];
  // tiny cracks in the iso-surface can let a ray through: retry at nearby offsets
  for (let k = 1; !h && k <= 12; k++) {
    const a = k * 2.4, r = 0.0004 * k;
    rc.set(V(HC.x + x + r * Math.cos(a), HC.y + y + r * Math.sin(a), HC.z + 0.4), V(0, 0, -1));
    h = rc.intersectObject(mesh, false)[0];
  }
  if (!h) throw new Error('face raycast miss');
  return { p: h.point.clone(), n: h.face.normal.clone() };
}
export function buildDecal(name, headMesh, cx, cy, w, h, nx = 20, ny = 16, weights = one('Head'), lift = 0.0006) {
  const part = new Part(name);
  const pts = [];
  for (let i = 0; i < ny; i++) for (let j = 0; j < nx; j++) {
    const u = j / (nx - 1), v = i / (ny - 1);
    const { p, n } = hitFront(headMesh, cx + (u - 0.5) * w, cy + (v - 0.5) * h);
    pts.push(p.addScaledVector(n, lift));
  }
  part.grid(ny, nx, (i, j) => ({ p: pts[i * nx + j], w: weights, uv: [j / (nx - 1), i / (ny - 1)] }));
  return part;
}

// eye surface patch (texture drawn in EYE_RECT space)
export function buildEyePatch(headMesh) {
  const R = EYE_RECT, nx = 28, ny = 24;
  const part = new Part('Eyes');
  part.grid(ny, nx, (i, j) => {
    const u = j / (nx - 1), v = i / (ny - 1);
    const x = (EYE_C.x + R.x0 + (R.x1 - R.x0) * u) * HS, y = (EYE_C.y + R.y0 + (R.y1 - R.y0) * v) * HS;
    const { p, n } = hitFront(headMesh, x, y);
    return { p: p.addScaledVector(n, 0.00035), w: one('Head'), uv: [u, v] };
  });
  part.mirrorAppend();
  return part;
}

/** Lash band, crease and lower lashes: the traced reference pixels as a decal on the skin around each eye. */
export let HAS_LASH_TRACE = true;
export function buildLashDecal(headMesh) {
  const R = LASH_RECT, nx = 40, ny = 36;
  const part = new Part('EyeLashes');
  part.grid(ny, nx, (i, j) => {
    const u = j / (nx - 1), v = i / (ny - 1);
    const x = (EYE_C.x + R.x0 + (R.x1 - R.x0) * u) * HS, y = (EYE_C.y + R.y0 + (R.y1 - R.y0) * v) * HS;
    const { p, n } = hitFront(headMesh, x, y);
    return { p: p.addScaledVector(n, 0.0004 * HS), w: one('Head'), uv: [u, v] };
  });
  part.mirrorAppend();
  return part;
}

const LASH = new THREE.Color('#1c1014'), LASH_LO = new THREE.Color('#5c2a33'), CREASE = new THREE.Color('#c98d8c'), BROW = new THREE.Color('#2a1418');

// ribbon along a 2D curve on the face: pts [{x,y,w,h}] (x,y unscaled eye-space or head-local), dir 'up' | 'down'
function faceRibbon(part, headMesh, samples, col) {
  const ring = 4;
  part.grid(samples.length, ring, (i, j) => {
    const s = samples[i];
    const ox = s.x + s.nx * (j === 2 || j === 3 ? s.w : 0);
    const oy = s.y + s.ny * (j === 2 || j === 3 ? s.w : 0);
    const { p, n } = hitFront(headMesh, ox * HS, oy * HS);
    const lift = j === 1 || j === 2 ? s.h + 0.00025 : 0.00012;
    return { p: p.addScaledVector(n, lift * HS), w: one('Head'), col: lin(col) };
  }, { wrapCols: true, flip: false });
}

export function buildFaceLines(headMesh) {
  const part = new Part('FaceLines');
  const E = (x, y) => [EYE_C.x + x, EYE_C.y + y];
  // the lash band, wing, crease and lower lashes come from the traced reference decal (buildLashDecal);
  // the procedural ribbons below are kept only as a fallback without the trace
  if (!HAS_LASH_TRACE) {
  // upper lash line with a wing at the outer corner
  const up = [];
  const N = 48;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const [x, y] = bez(UPPER, t);
    const [tx, ty] = bezT(UPPER, t);
    // reference: a heavy black lash band (about a sixth of the eye height), thickest toward the outer corner
    const w = 0.0016 + 0.0036 * smooth(0.0, 0.35, t) + 0.0012 * smooth(0.7, 1.0, t);
    const h = 0.0006 + 0.0008 * smooth(0.5, 1.0, t);
    const [ex, ey] = E(x, y - 0.0005);
    up.push({ x: ex, y: ey, nx: -ty, ny: tx, w, h });
  }
  // wing
  const [lx, ly] = bez(UPPER, 1);
  for (let k = 1; k <= 6; k++) {
    const t = k / 6;
    const [ex, ey] = E(lx + 0.0072 * t, ly + 0.0006 + 0.0019 * t);
    up.push({ x: ex, y: ey, nx: -0.25, ny: 0.97, w: 0.0048 * (1 - t) ** 0.8 + 0.0002, h: 0.0012 * (1 - t) + 0.0002 });
  }
  faceRibbon(part, headMesh, up, LASH);
  // a few lash spikes at the outer end
  for (const [t, dx, dy, w] of [[0.72, 0.0012, 0.0042, 0.0011], [0.84, 0.0026, 0.0038, 0.001], [0.94, 0.0036, 0.0026, 0.0009]]) {
    const [x, y] = bez(UPPER, t);
    const s = [];
    for (let k = 0; k <= 6; k++) {
      const u = k / 6;
      const [ex, ey] = E(x + dx * u, y + 0.0015 + dy * u);
      s.push({ x: ex, y: ey, nx: -dy, ny: dx, w: w * (1 - u) + 0.0001, h: 0.0006 * (1 - u) + 0.0001 });
    }
    s.forEach((q) => { const l = Math.hypot(q.nx, q.ny); q.nx /= l; q.ny /= l; q.x -= q.nx * q.w / 2; q.y -= q.ny * q.w / 2; });
    faceRibbon(part, headMesh, s, LASH);
  }
  // lower lash (outer part)
  const lo = [];
  for (let i = 0; i <= 30; i++) {
    const t = 0.38 + 0.62 * i / 30;
    const [x, y] = bez(LOWER, t);
    const [tx, ty] = bezT(LOWER, t);
    const [ex, ey] = E(x, y + 0.0002);
    lo.push({ x: ex, y: ey, nx: ty, ny: -tx, w: 0.0004 + 0.0007 * smooth(0.5, 0.95, t) * (1 - smooth(0.97, 1, t)), h: 0.00025 });
  }
  faceRibbon(part, headMesh, lo, LASH_LO);
  // double-eyelid crease
  const cr = [];
  for (let i = 0; i <= 30; i++) {
    const t = 0.18 + 0.7 * i / 30;
    const [x, y] = bez(UPPER, t);
    const [tx, ty] = bezT(UPPER, t);
    const [ex, ey] = E(x - 0.0006, y + 0.0047 + 0.0008 * Math.sin(Math.PI * t));
    cr.push({ x: ex, y: ey, nx: -ty, ny: tx, w: 0.00045 * Math.sin(Math.PI * (t - 0.18) / 0.7) + 0.0001, h: 0.00008 });
  }
  faceRibbon(part, headMesh, cr, CREASE);
  }
  // thin eyebrows (show through the gaps in the fringe, as in the reference)
  const br = [];
  // traced off the reference close-up (tools/trace/trace_brow.py + the visible stroke ends): a long, nearly flat thin stroke
  const BC = [[0.0205, 0.0115], [0.035, 0.0145], [0.058, 0.0148], [0.0745, 0.0085]];
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    const [x, y] = bez(BC, t);
    const [tx, ty] = bezT(BC, t);
    const w = 0.0004 + 0.0013 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.08)), 0.6);
    br.push({ x, y: y - w / 2, nx: -ty, ny: tx, w, h: 0.0002 });
  }
  faceRibbon(part, headMesh, br, BROW);
  part.mirrorAppend();
  return part;
}
// ---------- neck ----------
export function buildNeck(body) {
  const N = 28, rowsY = [];
  for (let y = 1.37; y <= 1.545; y += 0.0075) rowsY.push(y);
  body.grid(rowsY.length, N, (i, j) => {
    const y = rowsY[i], a = (j / N) * Math.PI * 2;
    const N_ = HEAD.neck, rx = N_.rx, rz = N_.rz + 0.002 * Math.cos(a);
    const p = V(Math.sin(a) * rx, y, N_.cz + N_.lean * (y - 1.45) + Math.cos(a) * rz);
    const w = chain(y, [{ bone: 'Spine2' }, { bone: 'Neck', start: 1.41 }, { bone: 'Head', start: 1.495 }], [0.025, 0.03]);
    return { p, w, col: lin(SKIN) };
  }, { wrapCols: true, flip: false });
}

// ---------- hands (left built, mirrored later) ----------
const HP = (a, b, c) => J.LeftHand.clone().addScaledVector(ARM_DIR, a * HK).addScaledVector(THUMB_T, b * HK).addScaledVector(PALM_N, c * HK);
const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'];
const FB = { Index: 0.026, Middle: 0.008, Ring: -0.010, Pinky: -0.027 };

export function buildHand(body) {
  const N = 24;
  const as = [];
  for (let a = -0.04; a <= 0.0861; a += 0.006) as.push(a);
  as.push(0.091, 0.094);
  const bwT = [[-0.04, 0.022], [0, 0.0235], [0.03, 0.032], [0.06, 0.0375], [0.082, 0.038], [0.091, 0.033], [0.094, 0.02]];
  const ctT = [[-0.04, 0.019], [0, 0.0165], [0.03, 0.0155], [0.06, 0.014], [0.082, 0.012], [0.091, 0.009], [0.094, 0.005]];
  const start = body.count;
  body.grid(as.length, N, (i, j) => {
    const a = as[i], g = (j / N) * Math.PI * 2;
    const cs = Math.cos(g), sn = Math.sin(g), e = 2 / 3.2;
    const bw = table(bwT, a), ct = table(ctT, a);
    // palm slightly cupped: palm side flatter
    const b = bw * Math.sign(cs) * Math.abs(cs) ** e;
    const c = ct * Math.sign(sn) * Math.abs(sn) ** e - 0.001;
    const p = HP(a, b, c);
    let w = chain(a, [{ bone: 'LeftForeArm' }, { bone: 'LeftHand', start: 0.0 }], 0.018);
    const kn = smooth(0.068, 0.094, a) * 0.55;
    if (kn > 0) {
      // nearest two fingers by b
      const fs = FINGERS.map((f) => [f, Math.abs(FB[f] - b)]).sort((x, y) => x[1] - y[1]);
      const [f0, d0] = fs[0], [f1, d1] = fs[1];
      const t = d0 / (d0 + d1 + 1e-6);
      w = mixW([[w, 1 - kn], [one(`LeftHand${f0}1`), kn * (1 - t)], [one(`LeftHand${f1}1`), kn * t]]);
    }
    return { p, w, col: lin(SKIN) };
  }, { wrapCols: true, flip: false });
  // close wrist end (hidden in cuff) and knuckle end
  const firstRing = [...Array(N).keys()].map((j) => start + j);
  body.cap(firstRing, HP(-0.04, 0, 0), one('LeftForeArm'), false, [0, 0], lin(SKIN));
  const lastRing = [...Array(N).keys()].map((j) => start + (as.length - 1) * N + j);
  body.cap(lastRing, HP(0.095, 0, -0.001), mixW([[one('LeftHand'), 0.5], [one('LeftHandMiddle1'), 0.5]]), true, [0, 0], lin(SKIN));

  for (const f of FINGERS) {
    const r0 = { Index: 0.0086, Middle: 0.0089, Ring: 0.0084, Pinky: 0.0074 }[f];
    finger(body, f, [J[`LeftHand${f}1`].clone().addScaledVector(ARM_DIR, -0.016 * HK), J[`LeftHand${f}1`], J[`LeftHand${f}2`], J[`LeftHand${f}3`], J[`LeftHand${f}4`]],
      [r0, r0, r0 * 0.9, r0 * 0.82, r0 * 0.74].map((r) => r * HK), ['LeftHand', `LeftHand${f}1`, `LeftHand${f}2`, `LeftHand${f}3`]);
  }
  const t1 = J.LeftHandThumb1;
  finger(body, 'Thumb', [t1.clone().addScaledVector(ARM_DIR, -0.012 * HK).addScaledVector(THUMB_T, -0.006 * HK), t1, J.LeftHandThumb2, J.LeftHandThumb3, J.LeftHandThumb4],
    [0.012, 0.0135, 0.0108, 0.0095, 0.0084].map((r) => r * HK), ['LeftHand', 'LeftHandThumb1', 'LeftHandThumb2', 'LeftHandThumb3'], 0.012);
}

function finger(body, f, pts, radii, bones, firstBlend = 0.006) {
  const N = 14;
  // arc-length samples
  const segL = [];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) { const l = pts[i].distanceTo(pts[i + 1]); segL.push(l); total += l; }
  const jointS = [0]; for (const l of segL) jointS.push(jointS[jointS.length - 1] + l);
  const samples = [];
  const step = 0.0028;
  for (let s = 0; s <= total - 0.004; s += step) samples.push(s);
  // rounded tip
  const tipStart = total - 0.004;
  const capN = 5;
  const posAt = (s) => {
    let i = 0; while (i < segL.length - 1 && s > jointS[i + 1]) i++;
    const t = clamp((s - jointS[i]) / segL[i], 0, 1.2);
    return { p: pts[i].clone().lerp(pts[i + 1], t), d: pts[i + 1].clone().sub(pts[i]).normalize(), i, t };
  };
  const radAt = (s) => {
    let i = 0; while (i < segL.length - 1 && s > jointS[i + 1]) i++;
    const t = clamp((s - jointS[i]) / segL[i], 0, 1);
    let r = lerp(radii[i], radii[i + 1], t);
    // slight knuckle bulge and joint crease
    for (let k = 1; k < jointS.length - 1; k++) r *= 1 + 0.06 * Math.exp(-(((s - jointS[k]) / 0.004) ** 2));
    return r;
  };
  const segs = bones.map((b, k) => ({ bone: b, start: jointS[k] }));
  const blends = [firstBlend, 0.0045, 0.0038];
  const rings = [];
  for (const s of samples) rings.push({ s, r: radAt(s), off: 0 });
  for (let k = 1; k <= capN; k++) {
    const a = (k / capN) * Math.PI / 2;
    rings.push({ s: tipStart, r: radAt(tipStart) * Math.cos(a) + 0.0002, off: radAt(tipStart) * Math.sin(a) * 0.9 });
  }
  const start = body.count;
  body.grid(rings.length, N, (i, j) => {
    const R = rings[i];
    const { p, d } = posAt(R.s);
    const bAx = THUMB_T.clone().addScaledVector(d, -THUMB_T.dot(d)).normalize();
    const cAx = new THREE.Vector3().crossVectors(d, bAx).normalize();
    // orient so cAx points to the palm side
    if (cAx.dot(PALM_N) < 0) cAx.negate();
    const g = (j / N) * Math.PI * 2;
    const q = p.clone().addScaledVector(d, R.off)
      .addScaledVector(bAx, Math.cos(g) * R.r)
      .addScaledVector(cAx, Math.sin(g) * R.r * 0.86);
    const w = chain(R.s + R.off, segs, blends);
    return { p: q, w, col: lin(SKIN) };
  }, { wrapCols: true, flip: f !== 'Thumb' ? false : false });
  // tip cap point
  const last = [...Array(N).keys()].map((j) => start + (rings.length - 1) * N + j);
  const { p, d } = posAt(tipStart);
  body.cap(last, p.clone().addScaledVector(d, radAt(tipStart) * 0.95), one(bones[bones.length - 1]), true, [0, 0], lin(SKIN));
}

// ---------- Genesis 8 style face rig (upperFaceRig / lowerFaceRig groups, brows, lids, cheeks, nose, lips) ----------
// Bones sit on the face surface at the landmarks; faceRigWeights() moves part of the Head / Jaw weight of nearby
// vertices onto them (gaussian falloff), so the face can be posed like the reference avatar's facial rig.
function faceLandmarks() {
  const c = eyeballCenter(), my = MOUTH_Y / HS;
  const S = (x, y, dz = 0.002) => V(x, y, surfZ(x, y) + dz);
  const L = {
    CenterBrow: S(0, c.y + 0.045), Nose: S(0, (c.y + my) / 2 - 0.006, 0.004),
    LipUpperMiddle: S(0, my + 0.006), LipLowerMiddle: S(0, my - 0.008),
    LeftBrowInner: S(c.x - 0.018, c.y + 0.045), LeftBrowMid: S(c.x + 0.004, c.y + 0.052), LeftBrowOuter: S(c.x + 0.026, c.y + 0.044),
    LeftEyelidUpper: S(c.x, c.y + 0.016, 0.003), LeftEyelidLower: S(c.x, c.y - 0.018, 0.003),
    LeftCheekUpper: S(c.x + 0.004, c.y - 0.045), LeftLipCorner: S(0.024, my + 0.001),
  };
  return L;
}
const FACE_R = { CenterBrow: 0.016, Nose: 0.012, LipUpperMiddle: 0.009, LipLowerMiddle: 0.009, BrowInner: 0.013, BrowMid: 0.013, BrowOuter: 0.013,
  EyelidUpper: 0.011, EyelidLower: 0.010, CheekUpper: 0.02, LipCorner: 0.01 };
const FACE_LOWER = new Set(['LipLowerMiddle']);
export function faceBoneDefs() {
  const L = faceLandmarks(), w = (p) => p.clone().multiplyScalar(HS).add(HC);
  const defs = [
    { n: 'UpperFaceRig', p: 'Head', c: null, pos: w(V(0, 0, 0.02)) },
    { n: 'LowerFaceRig', p: 'Head', c: null, pos: w(V(0, MOUTH_Y / HS, 0.02)) },
  ];
  for (const [k, p] of Object.entries(L)) {
    const par = FACE_LOWER.has(k) ? 'Jaw' : (k.includes('Lip') || k.includes('Cheek') ? 'LowerFaceRig' : 'UpperFaceRig');
    defs.push({ n: k, p: par, c: null, pos: w(p) });
    if (k.startsWith('Left')) defs.push({ n: k.replace('Left', 'Right'), p: par, c: null, pos: w(V(-p.x, p.y, p.z)) });
  }
  return defs;
}
/** [{bone, center (world, before GLOBAL_SCALE), radius (world)}] for the weight transfer. */
export function faceRigWeights() {
  const out = [];
  for (const d of faceBoneDefs()) {
    if (d.n.endsWith('FaceRig')) continue;
    const k = d.n.replace(/^(Left|Right)/, '');
    out.push({ bone: d.n, from: FACE_LOWER.has(d.n) ? 'Jaw' : 'Head', c: d.pos.clone(), r: FACE_R[k] * HS });
  }
  return out;
}
