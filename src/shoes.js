// Chunky low-top mech sneaker (built for the left foot, mirrored for the right).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { V, smooth, table, chain, lerp, clamp, DEG } from './util.js';
import { Part, placed } from './builder.js';

const XC = 0.10;          // shoe centre line (x)
const Z0 = -0.092, Z1 = 0.205;
const OUT = [[-0.092, 0.0], [-0.089, 0.022], [-0.08, 0.038], [-0.06, 0.046], [-0.02, 0.048], [0.03, 0.046], [0.08, 0.051], [0.13, 0.053], [0.165, 0.048], [0.188, 0.034], [0.2, 0.018], [0.205, 0.0]];
const halfW = (z) => table(OUT, z);
const latK = 1.0, medK = 0.94;           // lateral / medial width factors
const soleBot = (z) => 0.026 * smooth(0.12, 0.205, z) ** 1.4;
const soleTop = (z) => table([[-0.092, 0.052], [0.0, 0.05], [0.08, 0.042], [0.15, 0.038], [0.205, 0.04]], z) + soleBot(z) * 0.6;
const upH = (z) => table([[-0.092, 0.0], [-0.088, 0.05], [-0.075, 0.07], [-0.04, 0.072], [0.0, 0.075], [0.04, 0.074], [0.08, 0.062], [0.12, 0.05], [0.16, 0.038], [0.19, 0.024], [0.205, 0.0]], z);

export const shoeWeights = (p) => {
  const S = p.x >= 0 ? 'Left' : 'Right';
  return chain(p.z, [{ bone: `${S}Foot` }, { bone: `${S}ToeBase`, start: 0.112 }], 0.03);
};

// upper surface point: beta 0 = lateral bottom, pi/2 = top, pi = medial bottom
export function upperPoint(z, beta, off = 0) {
  const w = halfW(z) * 0.93;
  const y0 = soleTop(z) - 0.004;
  const h = upH(z);
  const c = Math.cos(beta), s = Math.sin(beta);
  const k = c >= 0 ? latK : medK;
  const x = XC + (w * k + off) * Math.sign(c) * Math.abs(c) ** 0.75;
  const y = y0 + (h + off) * Math.abs(s) ** 0.55;
  return V(x, y, z);
}
// inverse: (z, y) on the side -> point on the upper, side = +1 lateral, -1 medial
function sidePoint(z, y, side, off = 0) {
  const y0 = soleTop(z) - 0.004, h = upH(z);
  const s = clamp((y - y0) / h, 0, 1) ** (1 / 0.55);
  const beta = side > 0 ? Math.asin(s) : Math.PI - Math.asin(s);
  const p = upperPoint(z, beta, 0);
  // approximate outward normal
  const p2 = upperPoint(z, beta + (side > 0 ? -0.05 : 0.05), 0);
  const n = p2.sub(p).normalize().multiplyScalar(side > 0 ? 1 : 1);
  const nz = V(0, 0, 1);
  const out = new THREE.Vector3().crossVectors(n, nz).normalize();
  if (out.x * side < 0) out.negate();
  return p.addScaledVector(out, off);
}

function ribbon(part, side, zs, topFn, botFn, th, nAcross = 6) {
  // raised panel with vertical walls (first/last columns at offset 0)
  const cols = nAcross + 3;
  part.grid(zs.length, cols, (i, j) => {
    const z = zs[i];
    const t = clamp((j - 1) / nAcross, 0, 1);
    const wall = j === 0 || j === cols - 1 || i === 0 || i === zs.length - 1;
    const y = lerp(botFn(z), topFn(z), t);
    const p = sidePoint(z, y, side, wall ? 0.0004 : th);
    return { p, w: shoeWeights(p), uv: [t, i / (zs.length - 1)] };
  }, { flip: side < 0 });
}

function box(part, size, pos, rot = [0, 0, 0], r = 0.003) {
  const g = new RoundedBoxGeometry(size[0], size[1], size[2], 2, Math.min(r, Math.min(...size) / 2.05));
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0] * DEG, rot[1] * DEG, rot[2] * DEG));
  part.addGeometry(placed(g, V(...pos), q), shoeWeights);
}
function quad(part, center, ax, ay, uv = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
  const c = V(...center);
  const p = [c.clone().sub(ax).sub(ay), c.clone().add(ax).sub(ay), c.clone().add(ax).add(ay), c.clone().sub(ax).add(ay)];
  const ids = p.map((q, i) => part.add(q, shoeWeights(q), uv[i]));
  part.quad(ids[0], ids[1], ids[2], ids[3]);
}

export function buildShoes() {
  const sole = new Part('Shoe_Sole'), upper = new Part('Shoe_Upper'), mech = new Part('Shoe_Mech');
  const glow = new Part('Shoe_Glow'), lace = new Part('Shoe_Laces'), plate = new Part('Shoe_Plate'), bolt = new Part('Shoe_Bolt'), screen = new Part('Shoe_Screen');

  // ---- sole: rounded box loft with lugs and segment grooves
  const zs = [];
  for (let z = Z0; z <= Z1 + 1e-6; z += 0.0018) zs.push(z);
  const NS = 44;
  const lug = (z) => (((z - Z0) / 0.017) % 1 < 0.5 ? 1 : 0);
  const seg = (z) => Math.max(...[-0.005, 0.07].map((zc) => Math.exp(-(((z - zc) / 0.0035) ** 2)))); // deep cut lines
  sole.grid(zs.length, NS, (i, j) => {
    const z = zs[i];
    const g = (j / NS) * Math.PI * 2;
    const c = Math.cos(g), s = Math.sin(g);
    const w = halfW(z) * (c >= 0 ? latK : medK);
    const yb = soleBot(z), yt = soleTop(z);
    const hh = (yt - yb) / 2, yc = (yt + yb) / 2;
    let x = w * Math.sign(c) * Math.abs(c) ** 0.4;
    let y = yc + hh * Math.sign(s) * Math.abs(s) ** 0.4;
    // side lugs on the lower half, cut lines through the side wall
    const lower = smooth(-0.1, -0.6, s);
    x *= 1 - 0.07 * lug(z) * lower - 0.08 * seg(z) * smooth(0.6, 0.0, Math.abs(s)) * (Math.abs(c) > 0.3 ? 1 : 0);
    if (s < -0.85) y += 0.0055 * lug(z);           // tread blocks on the bottom
    if (s > 0.9) y -= 0.002;
    const p = V(XC + x, Math.max(y, yb - 0.001), z);
    return { p, w: shoeWeights(p), uv: [j / NS, i / zs.length] };
  }, { wrapCols: true, flip: false });

  // ---- upper
  const NU = 40, uz = [];
  for (let z = Z0 + 0.002; z <= Z1 - 0.002; z += 0.003) uz.push(z);
  upper.grid(uz.length, NU + 1, (i, j) => {
    const z = uz[i], beta = (j / NU) * Math.PI;
    const p = upperPoint(z, beta);
    return { p, w: shoeWeights(p), uv: [j / NU, (z - Z0) / (Z1 - Z0)] };
  }, { flip: false });
  // collar padding ring around the ankle opening (visible below the pants at the back)
  box(upper, [0.08, 0.02, 0.05], [XC, 0.118, -0.06], [-10, 0, 0], 0.009);

  // ---- heel mech module (big box wrapping the heel top + side wings)
  box(mech, [0.088, 0.042, 0.04], [XC, 0.104, -0.079], [-8, 0, 0], 0.008);
  box(mech, [0.008, 0.04, 0.075], [XC + 0.046, 0.098, -0.052], [-6, 4, 0], 0.003);
  box(mech, [0.008, 0.04, 0.075], [XC - 0.044, 0.098, -0.052], [-6, -4, 0], 0.003);
  box(mech, [0.07, 0.012, 0.03], [XC, 0.126, -0.075], [-14, 0, 0], 0.004); // top ridge
  // heel clip on the sole back
  box(mech, [0.013, 0.04, 0.01], [XC, 0.028, -0.093], [0, 0, 0], 0.003);
  // sole side armour plates (lateral heel with text, medial, forefoot)
  box(mech, [0.007, 0.03, 0.085], [XC + halfW(-0.03) * latK + 0.002, 0.028, -0.032], [0, 0, 0], 0.003);
  box(mech, [0.007, 0.03, 0.085], [XC - halfW(-0.03) * medK - 0.002, 0.028, -0.032], [0, 0, 0], 0.003);
  box(mech, [0.007, 0.022, 0.06], [XC + halfW(0.11) * latK + 0.001, 0.026, 0.105], [0, 4, 0], 0.003);
  box(mech, [0.007, 0.022, 0.06], [XC - halfW(0.11) * medK - 0.001, 0.026, 0.105], [0, -4, 0], 0.003);
  // text plate (lateral heel) + small one on the heel back
  quad(plate, [XC + halfW(-0.03) * latK + 0.0059, 0.028, -0.032], V(0, 0, -0.038), V(0, 0.0125, 0));
  quad(plate, [XC - halfW(-0.03) * medK - 0.0059, 0.028, -0.032], V(0, 0, 0.038), V(0, 0.0125, 0));
  quad(plate, [XC, 0.104, -0.1005], V(-0.028, 0, 0), V(0, 0.011, 0.0015));
  // embossed bolts: heel top & forefoot plates
  quad(bolt, [XC + halfW(0.11) * latK + 0.0046, 0.026, 0.105], V(0, 0, -0.024), V(0, 0.0095, 0));
  quad(bolt, [XC - halfW(0.11) * medK - 0.0046, 0.026, 0.105], V(0, 0, 0.024), V(0, 0.0095, 0));
  quad(bolt, [XC, 0.1325, -0.074], V(-0.02, 0, 0), V(0, 0.0035, 0.012));

  // ---- instep mech module with dial + screen, straps down to the midsole
  const inst = [XC, 0.138, 0.012];
  box(mech, [0.064, 0.034, 0.052], inst, [-22, 0, 0], 0.008);
  box(mech, [0.05, 0.014, 0.036], [XC, 0.157, 0.01], [-22, 0, 0], 0.005);
  const dial = placed(new THREE.CylinderGeometry(0.012, 0.012, 0.009, 24), V(XC + 0.035, 0.14, 0.014), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)));
  mech.addGeometry(dial, shoeWeights);
  quad(screen, [XC, 0.1645, 0.0125], V(0.012, 0, 0), V(0, 0.0025, -0.0062));
  for (const side of [1, -1]) {
    const k = side > 0 ? latK : medK;
    box(mech, [0.005, 0.052, 0.018], [XC + side * (halfW(0.035) * 0.93 * k + 0.001), 0.088, 0.035], [-12, 0, side * -14], 0.0022);
  }
  // tongue
  box(upper, [0.05, 0.055, 0.018], [XC, 0.135, -0.01], [-25, 0, 0], 0.008);

  // ---- laces across the instep
  for (let k = 0; k < 5; k++) {
    const z = 0.045 + k * 0.022;
    const pts = [];
    for (let t = 0; t <= 1.0001; t += 0.1) {
      const beta = lerp(Math.PI * 0.32, Math.PI * 0.68, t);
      const p = upperPoint(z + (t - 0.5) * 0.006 * (k % 2 ? 1 : -1), beta, 0.004);
      pts.push(p);
    }
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.0026, 6, false);
    lace.addGeometry(tube, shoeWeights);
  }

  // ---- glow panels
  const gz = [];
  for (let z = -0.062; z <= 0.082; z += 0.0025) gz.push(z);
  // lateral: tapered curved blade, thin at the heel, hooked at the front
  ribbon(glow, 1, gz,
    (z) => table([[-0.062, 0.096], [-0.02, 0.092], [0.03, 0.086], [0.06, 0.088], [0.074, 0.094], [0.082, 0.096]], z),
    (z) => table([[-0.062, 0.093], [-0.02, 0.081], [0.03, 0.068], [0.055, 0.064], [0.07, 0.07], [0.082, 0.094]], z), 0.003);
  // medial: lightning bolt (zig-zag lower edge), pointed at the heel
  const bz = [];
  for (let z = -0.058; z <= 0.07; z += 0.0016) bz.push(z);
  ribbon(glow, -1, bz,
    (z) => table([[-0.058, 0.094], [-0.03, 0.096], [0.02, 0.099], [0.06, 0.1], [0.07, 0.1]], z),
    (z) => {
      if (z < -0.005) return lerp(0.093, 0.084, (z + 0.058) / 0.053);
      if (z < 0.0) return lerp(0.084, 0.09, (z + 0.005) / 0.005);   // notch up
      if (z < 0.045) return lerp(0.09, 0.072, z / 0.045);
      if (z < 0.05) return lerp(0.072, 0.08, (z - 0.045) / 0.005);
      return lerp(0.08, 0.1, (z - 0.05) / 0.02);
    }, 0.003, 8);

  // mirror everything for the right foot
  for (const p of [sole, upper, mech, glow, lace, screen]) p.mirrorAppend();
  plate.mirrorAppend(0, 0, true); bolt.mirrorAppend(0, 0, true);
  return { sole, upper, mech, glow, lace, plate, bolt, screen };
}

// ---------------------------------------------------------------------------
// Supplied sneaker model ("RTFKT CREATOR ONE" by RTFKT Studios, CC-BY-4.0, via Sketchfab).
// src/shoeData.js is produced offline from the GLB (already placed on the left foot in character units):
// 'SHOE', uint32 groups, then per group: name[8], uint32 nVert, uint32 nIdx, f32 pos[n*3], i8 normal[n*4], u32 idx[nIdx]
import { GLOBAL_SCALE } from './rig.js';
let SHOE = null;
export function setShoeData(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x454f4853) throw new Error('shoe.bin: bad magic');
  const n = dv.getUint32(4, true); let o = 8; SHOE = {};
  for (let g = 0; g < n; g++) {
    const name = new TextDecoder().decode(new Uint8Array(buf, o, 8)).replace(/\0+$/, ''); o += 8;
    const nv = dv.getUint32(o, true), ni = dv.getUint32(o + 4, true); o += 8;
    const pos = new Float32Array(buf.slice(o, o + nv * 12)); o += nv * 12;
    const nor = new Int8Array(buf.slice(o, o + nv * 4)); o += nv * 4;
    const idx = new Uint32Array(buf.slice(o, o + ni * 4)); o += ni * 4;
    SHOE[name] = { pos, nor, idx };
  }
}
export const hasShoeData = () => !!SHOE;

// one group as a "part" for character.make(): both feet (right = mirrored), Foot/ToeBase skinning, original normals
class ShoeMeshPart {
  constructor(name, d) { this.name = name; this.d = d; }
  toGeometry(boneIndex) {
    const { pos, nor, idx } = this.d, nv = pos.length / 3, N = nv * 2;
    const P = new Float32Array(N * 3), Nn = new Float32Array(N * 3), UV = new Float32Array(N * 2);
    const si = new Uint16Array(N * 4), sw = new Float32Array(N * 4);
    const I = new Uint32Array(idx.length * 2);
    const v = new THREE.Vector3();
    // the supplied shoe is a right shoe: each foot gets it mirrored about its own centre line (x = CX), so the
    // inner (arch) side faces the other foot on both sides
    const CX = shoeCX();
    for (let side = 0; side < 2; side++) {
      const sx = side ? -1 : 1, b = side * nv;
      for (let i = 0; i < nv; i++) {
        const k = b + i;
        v.set((2 * CX - pos[i * 3]) * sx, pos[i * 3 + 1], pos[i * 3 + 2]);
        P.set([v.x * GLOBAL_SCALE, v.y * GLOBAL_SCALE, v.z * GLOBAL_SCALE], k * 3);
        Nn.set([-sx * nor[i * 4] / 127, nor[i * 4 + 1] / 127, nor[i * 4 + 2] / 127], k * 3);
        UV.set([pos[i * 3 + 2], pos[i * 3 + 1]], k * 2);
        const ent = Object.entries(shoeWeights(v)).filter(([, w]) => w > 1e-4).sort((a, c) => c[1] - a[1]).slice(0, 4);
        const s = ent.reduce((a, [, w]) => a + w, 0);
        ent.forEach(([bn, w], j) => { si[k * 4 + j] = boneIndex[bn]; sw[k * 4 + j] = w / s; });
      }
      for (let t = 0; t < idx.length; t += 3) {
        const o = side * idx.length + t;
        if (!side) { I[o] = idx[t] + b; I[o + 1] = idx[t + 2] + b; I[o + 2] = idx[t + 1] + b; }
        else { I[o] = idx[t]; I[o + 1] = idx[t + 1]; I[o + 2] = idx[t + 2]; }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Nn, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    g.setIndex(new THREE.BufferAttribute(I, 1));
    return g;
  }
}
// the shoe's centre line (middle of its width, all parts)
let CX_ = null;
function shoeCX() {
  if (CX_ != null) return CX_;
  let lo = Infinity, hi = -Infinity;
  for (const g of Object.values(SHOE)) for (let i = 0; i < g.pos.length; i += 3) { lo = Math.min(lo, g.pos[i]); hi = Math.max(hi, g.pos[i]); }
  return (CX_ = (lo + hi) / 2);
}
export function buildModelShoes() {
  return Object.fromEntries(['sole', 'upper', 'lace', 'logo'].map((k) => [k, new ShoeMeshPart(`Shoe_${k}`, SHOE[k])]));
}

// height field of the supplied shoe (left foot, character units): highest shoe point near (x, z), 0 off the shoe
let HF = null;
const HF_X0 = 0.0, HF_Z0 = -0.12, HF_D = 0.002, HF_NX = 110, HF_NZ = 175;
export function shoeHeightAt(x, z, r = 0.006) {
  if (!SHOE) return 0;
  if (!HF) {
    HF = new Float32Array(HF_NX * HF_NZ);
    for (const g of Object.values(SHOE)) {
      const p = g.pos;
      for (let i = 0; i < p.length; i += 3) {
        const ix = Math.round((2 * shoeCX() - p[i] - HF_X0) / HF_D), iz = Math.round((p[i + 2] - HF_Z0) / HF_D);
        if (ix < 0 || iz < 0 || ix >= HF_NX || iz >= HF_NZ) continue;
        const k = iz * HF_NX + ix; if (p[i + 1] > HF[k]) HF[k] = p[i + 1];
      }
    }
  }
  const ax = Math.abs(x), R = Math.ceil(r / HF_D);
  const cx = Math.round((ax - HF_X0) / HF_D), cz = Math.round((z - HF_Z0) / HF_D);
  let m = 0;
  for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
    const ix = cx + dx, iz = cz + dz;
    if (ix < 0 || iz < 0 || ix >= HF_NX || iz >= HF_NZ) continue;
    m = Math.max(m, HF[iz * HF_NX + ix]);
  }
  return m;
}
