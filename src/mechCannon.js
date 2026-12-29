// Arm cannon (viewer only, not exported): a folding-barrel gun built into the forearm, after the user's reference photo
// of a prosthetic forearm opened up (the skin splits lengthwise and opens like a clamshell; inside sits a flat black
// receiver of machined plates with lightening cut-outs, a hammer disc, a bolt carrier, cartridges, retention straps and
// a wire bundle at the elbow end; the barrel, with a ribbed shroud and a slotted flash hider, leaves past the wrist).
// Deploying runs as a sequence of linked mechanisms:
//   1. the forearm skin splits along the back of the forearm and the two halves swing open on their long edges
//      (the flaps are copies of the body's own skin triangles, skinned to the same bones: the body mesh itself is not
//      changed, its copy of those triangles is hidden by the shader while the gun is out);
//   2. the receiver lifts a little out of its tub and the two retention straps fold down into the tub;
//   3. the hand folds up at the wrist (back of the hand toward the forearm) on a hinge strip of skin along the back
//      of the wrist; the rest of the wrist ring parts, and the two cross-sections show as machined end plates;
//   4. the barrel, lying along the receiver, is pushed straight out through the forearm's end plate by a hydraulic
//      ram behind it (a tie-rod cylinder from the supplied CAD), past where the hand was;
//   5. the inner barrel telescopes out of the shroud, the bolt is racked once (the hammer cocks with it), the bore
//      charges.
import * as THREE from 'three';
import { cbox } from './mechHardware.js';
import { Ram, registerDrive, sizeRams } from './mechDrive.js';
import { Sequence } from './mechSeq.js';

const Y = new THREE.Vector3(0, 1, 0);
// a fast stroke that overshoots a little and settles, like a spring-loaded slide
const snap = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))), c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mesh = (geo, m, pos, rot) => { const o = new THREE.Mesh(geo, m); if (pos) o.position.set(...pos); if (rot) o.rotation.set(...rot); return o; };
export const UNIT_CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 14).translate(0, 0.5, 0);
// a part centred on its own middle, its long (Y) side from a to b, width w (kit parts keep their ext in userData)
export function spanMid(o, a, b, w) {
  const d = new THREE.Vector3().subVectors(b, a), L = d.length(), e = o.userData.ext;
  o.position.addVectors(a, b).multiplyScalar(0.5);
  if (L > 1e-6) o.quaternion.setFromUnitVectors(Y, d.divideScalar(L));
  o.scale.set(w / (2 * e[0]), Math.max(1e-5, L) / (2 * e[1]), w / (2 * e[2]));
}
export function spanTo(o, a, b, r) {
  const d = new THREE.Vector3().subVectors(b, a), L = d.length();
  o.position.copy(a);
  if (L > 1e-6) o.quaternion.setFromUnitVectors(Y, d.divideScalar(L));
  o.scale.set(r, Math.max(1e-5, L), r);
}

// ---------------------------------------------------------------- the skin that opens
// A leaf-shaped region on the back of each forearm, as a signed function of the bind-space position (negative inside).
// The shader evaluates the same function per pixel (smooth cut line, uniforms uCanE/A/D/L); the flaps are the body's
// own triangles there, clipped to the same line (exactly along every triangle edge, by bisection), so the cut and the
// flaps match.
const SLOT = { t0: 0.1, t1: 0.94, hw: 1.12 };      // along the forearm (elbow 0 .. wrist 1), half width (rad) at the middle
const DSIGN = 1;                                     // which way the palm normal points (+1: out of the back of the hand)
// the wrist: when the gun comes out the hand folds up (back of the hand toward the forearm) on a hinge strip of skin
// along the back of the wrist; the rest of the wrist ring is cut open between these two cross-sections
const WR = { t0: 0.935, t1: 1.045, keep: 0.84 };   // along the forearm, and the half angle of the hinge strip
export const CAN_GLSL = /* glsl */`
uniform vec3 uCanE[2];
uniform vec3 uCanA[2];
uniform vec3 uCanD[2];
uniform float uCanL[2];
float mcanF(vec3 p, int i) {
  vec3 q = p - uCanE[i]; float al = dot(q, uCanA[i]), t = al / uCanL[i];
  vec3 r = q - uCanA[i] * al;
  if (length(r) > 0.08) return 1.0;
  float ang = atan(dot(r, cross(uCanA[i], uCanD[i])), dot(r, uCanD[i]));
  float tt = clamp((t - ${SLOT.t0.toFixed(3)}) / ${(SLOT.t1 - SLOT.t0).toFixed(3)}, 0.0, 1.0);
  return max(max(abs(ang) - ${SLOT.hw.toFixed(3)} * pow(sin(3.14159265 * tt), 0.5), ${SLOT.t0.toFixed(3)} - t), t - ${SLOT.t1.toFixed(3)});
}
uniform vec2 uCanW;
float mwrF(vec3 p, int i) {
  vec3 q = p - uCanE[i]; float al = dot(q, uCanA[i]), t = al / uCanL[i];
  vec3 r = q - uCanA[i] * al;
  if (length(r) > 0.07) return 1.0;
  float ang = atan(dot(r, cross(uCanA[i], uCanD[i])), dot(r, uCanD[i]));
  return max(max(${WR.t0.toFixed(3)} - t, t - ${WR.t1.toFixed(3)}), ${WR.keep.toFixed(3)} - abs(ang));
}
bool mcan(vec3 p, float side) {
  if (side > 0.5) return (uCan.x > 0.0 && mcanF(p, 0) < 0.0) || (uCanW.x > 0.0 && mwrF(p, 0) < 0.0);
  if (side < -0.5) return (uCan.y > 0.0 && mcanF(p, 1) < 0.0) || (uCanW.y > 0.0 && mwrF(p, 1) < 0.0);
  return false;
}
`;
const _q = new THREE.Vector3();
function fSlot(S, p) {
  _q.copy(p).sub(S.E); const al = _q.dot(S.a), t = al / S.l;
  _q.addScaledVector(S.a, -al);
  if (_q.length() > 0.08) return 1;
  const ang = Math.atan2(_q.dot(S.C), _q.dot(S.D)), tt = Math.min(1, Math.max(0, (t - SLOT.t0) / (SLOT.t1 - SLOT.t0)));
  return Math.max(Math.abs(ang) - SLOT.hw * Math.pow(Math.sin(Math.PI * tt), 0.5), SLOT.t0 - t, t - SLOT.t1);
}
const slotInfo = new WeakMap();
// works out the slot for each forearm of this skin and fills the shader uniforms (U: MECH)
export function canSlot(skin, U) {
  const g = skin.geometry;
  if (slotInfo.has(g)) return slotInfo.get(g);
  const info = {};
  const P = g.attributes.position, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight;
  const bones = skin.skeleton ? skin.skeleton.bones : [], inv = skin.skeleton ? skin.skeleton.boneInverses : [];
  const bp = (nm) => { const i = bones.findIndex((b) => b.name === nm); return i < 0 ? null : new THREE.Vector3().setFromMatrixPosition(inv[i].clone().invert()); };
  const p = new THREE.Vector3();
  if (SI && SW) for (const [ci, c] of [[0, 'l'], [1, 'r']]) {
    const sx = c === 'l' ? 1 : -1;
    const E = bp(c + 'ForearmBend'), W = bp(c + 'Hand'), i1 = bp(c + 'Index1'), p1 = bp(c + 'Pinky1'), m1 = bp(c + 'Mid1');
    if (!E || !W || !i1 || !p1 || !m1) continue;
    const a = W.clone().sub(E), l = a.length(); a.divideScalar(l);
    const D = new THREE.Vector3().crossVectors(i1.clone().sub(p1), m1.clone().sub(W)).multiplyScalar(sx * DSIGN);
    D.addScaledVector(a, -a.dot(D)).normalize();
    const C = new THREE.Vector3().crossVectors(a, D);
    const S = { ci, E, a, l, D, C, R: 0, verts: [], own: new Float32Array(P.count) };
    const own = new Set(); bones.forEach((b, i) => { if (new RegExp('^' + c + '(Forearm|Hand|ShldrTwist)').test(b.name)) own.add(i); });
    let rs = 0;
    for (let i = 0; i < P.count; i++) {
      let w = 0; for (let k = 0; k < 4; k++) { const wk = SW.getComponent(i, k); if (wk && own.has(SI.getComponent(i, k))) w += wk; }
      S.own[i] = w;
      if (w < 0.5) continue;
      p.fromBufferAttribute(P, i);
      if (fSlot(S, p) >= 0) continue;
      p.sub(E); p.addScaledVector(a, -p.dot(a));
      S.verts.push(i); rs += p.length();
    }
    if (!S.verts.length) continue;
    S.R = rs / S.verts.length;
    info[c] = S;
    if (U && U.uCanE) { U.uCanE.value[ci].copy(E); U.uCanA.value[ci].copy(a); U.uCanD.value[ci].copy(D); U.uCanL.value[ci] = l; }
  }
  slotInfo.set(g, info);
  return info;
}

// the two flaps of each forearm: the slot's own skin (outer face, an inner face set in by the skin's thickness, and the
// cut walls between them), split down the middle and hinged on the slot's long edges. Drawn with the body's own
// material, so they look exactly like the skin they stand in for.
export function buildFlaps(skin, info) {
  const g = skin.geometry, P = g.attributes.position, N = g.attributes.normal;
  const idx = g.index ? g.index.array : null, tri = (k) => (idx ? idx[k] : k);
  const total = idx ? idx.length : P.count;
  const groups = g.groups.length ? g.groups : [{ start: 0, count: total, materialIndex: 0 }];
  const skip = new Set(['position', 'normal', 'tangent', 'mechArm', 'mechFace']);
  const names = Object.keys(g.attributes).filter((k) => !skip.has(k) && !g.attributes[k].isInterleavedBufferAttribute);
  const nearOnly = new Set(['skinIndex', 'skinWeight']);
  const TH = 0.0035, CUT = 1, MID = 2;
  const out = {};
  const vtx = (i) => ({ p: new THREE.Vector3().fromBufferAttribute(P, i), n: new THREE.Vector3().fromBufferAttribute(N, i), src: i, w: 0, src2: i, fl: 0 });
  // a vertex on edge AB at s: position and normal interpolated; other attributes are read later from src/src2 with w
  const mix = (A, B, s, fl) => ({ p: A.p.clone().lerp(B.p, s), n: A.n.clone().lerp(B.n, s).normalize(), src: A, src2: B, w: s, fl: fl | (A.fl & B.fl) });
  const clip = (poly, fn, fl) => {
    const o = [];
    for (let i = 0; i < poly.length; i++) {
      const A = poly[i], B = poly[(i + 1) % poly.length], fa = fn(A.p), fb = fn(B.p);
      if (fa <= 0) o.push(A);
      if ((fa <= 0) !== (fb <= 0)) {
        let lo = 0, hi = 1; const m = new THREE.Vector3();
        for (let k = 0; k < 14; k++) { const s = (lo + hi) / 2; m.copy(A.p).lerp(B.p, s); if ((fn(m) <= 0) === (fa <= 0)) lo = s; else hi = s; }
        o.push(mix(A, B, (lo + hi) / 2, fl));
      }
    }
    return o;
  };
  // attribute value of a (possibly interpolated) vertex
  const attr = (v, A, j, near) => {
    if (typeof v.src === 'number') return A.array[v.src * A.itemSize + j];
    if (near) return attr(v.w < 0.5 ? v.src : v.src2, A, j, near);
    return attr(v.src, A, j, near) * (1 - v.w) + attr(v.src2, A, j, near) * v.w;
  };
  for (const c of Object.keys(info)) {
    const S = info[c]; if (!S) continue;
    // the region and how it splits: the forearm slot by default, or given by the caller (the back)
    const fn = S.fn || ((q) => fSlot(S, q)), split = S.split || ((q) => _q.copy(q).sub(S.E).dot(S.C));
    const pieces = new Map();   // material index -> [{poly, h}]
    for (const gr of groups) for (let k = gr.start; k < gr.start + gr.count; k += 3) {
      const ids = [tri(k), tri(k + 1), tri(k + 2)];
      if (!ids.every((i) => S.own[i] > 0.3)) continue;
      let poly = ids.map(vtx);
      if (poly.every((v) => fn(v.p) >= 0)) continue;
      poly = clip(poly, fn, CUT);
      if (poly.length < 3) continue;
      for (const h of [1, -1]) {
        const half = clip(poly, (q) => -h * split(q), MID);
        if (half.length < 3) continue;
        if (!pieces.has(gr.materialIndex)) pieces.set(gr.materialIndex, []);
        pieces.get(gr.materialIndex).push({ poly: half, h });
      }
    }
    // output vertex list: {v, layer (0 outer / 1 inner), h, wn (wall normal)}
    const V = [], geoGroups = [], rim = [];
    const e = new THREE.Vector3(), na = new THREE.Vector3();
    for (const [mi, list] of pieces) {
      const start = V.length;
      const tag = () => { for (let i = start; i < V.length; i++) V[i].mi = mi; };
      for (const { poly, h } of list) {
        for (let i = 1; i + 1 < poly.length; i++) {
          for (const v of [poly[0], poly[i], poly[i + 1]]) V.push({ v, layer: 0, h });
          for (const v of [poly[0], poly[i + 1], poly[i]]) V.push({ v, layer: 1, h, back: true });
        }
        for (let i = 0; i < poly.length; i++) {
          const A = poly[i], B = poly[(i + 1) % poly.length];
          if (!(A.fl & B.fl)) continue;
          if (A.fl & B.fl & CUT) rim.push([A, B]);
          na.copy(A.n).add(B.n).normalize(); e.subVectors(B.p, A.p);
          const wn = new THREE.Vector3().crossVectors(e, na).normalize();
          for (const [v, layer] of [[A, 0], [A, 1], [B, 1], [A, 0], [B, 1], [B, 0]]) V.push({ v, layer, h, wn });
        }
      }
      tag(); geoGroups.push({ start, count: V.length - start, mi });
    }
    // the inner faces become a metal backing plate under the skin (own draw group)
    { const skinPart = V.filter((x) => !x.back), back = V.filter((x) => x.back); let o = 0; geoGroups.length = 0;
      for (const [mi] of pieces) { const k = skinPart.filter((x) => x.mi === mi).length; geoGroups.push({ start: o, count: k, mi }); o += k; }
      geoGroups.push({ start: o, count: back.length, mi: -1 });
      V.length = 0; V.push(...skinPart, ...back); }
    if (!V.length) continue;
    const n = V.length, geo = new THREE.BufferGeometry();
    const base = new Float32Array(n * 3), baseN = new Float32Array(n * 3), half = new Int8Array(n);
    V.forEach((x, i) => {
      const d = x.layer === 1 ? TH : 0, s = x.layer === 1 ? -1 : 1, { p, n: vn } = x.v;
      base[i * 3] = p.x - vn.x * d; base[i * 3 + 1] = p.y - vn.y * d; base[i * 3 + 2] = p.z - vn.z * d;
      const nn = x.wn || vn;
      baseN[i * 3] = nn.x * (x.wn ? 1 : s); baseN[i * 3 + 1] = nn.y * (x.wn ? 1 : s); baseN[i * 3 + 2] = nn.z * (x.wn ? 1 : s);
      half[i] = x.h;
    });
    geo.setAttribute('position', new THREE.BufferAttribute(base.slice(), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(baseN.slice(), 3));
    for (const k of names) {
      const A = g.attributes[k], sz = A.itemSize, arr = new A.array.constructor(n * sz), near = nearOnly.has(k);
      V.forEach((x, i) => { for (let j = 0; j < sz; j++) arr[i * sz + j] = attr(x.v, A, j, near); });
      geo.setAttribute(k, new THREE.BufferAttribute(arr, sz, A.normalized));
    }
    const smats = [].concat(skin.material);
    for (const gg of geoGroups) geo.addGroup(gg.start, gg.count, gg.mi < 0 ? smats.length : gg.mi);
    const backing = new THREE.MeshPhysicalMaterial({ name: 'MechFlapBacking', color: 0x5a5f67, metalness: 1, roughness: 0.34, clearcoat: 0.4, clearcoatRoughness: 0.25 });
    const f = new THREE.SkinnedMesh(geo, [...smats, backing]);
    f.name = (S.name || 'MechCannonFlaps_') + c; f.userData.noExport = true; f.frustumCulled = false; f.visible = false;
    f.bind(skin.skeleton, skin.bindMatrix);
    skin.parent.add(f); f.position.copy(skin.position); f.quaternion.copy(skin.quaternion); f.scale.copy(skin.scale);
    // hinge lines: parallel to the forearm, on each long edge of the slot
    const H = S.H || [1, -1].map((h) => S.E.clone().addScaledVector(S.D, S.R * Math.cos(SLOT.hw)).addScaledVector(S.C, h * S.R * Math.sin(SLOT.hw)));
    out[c] = { f, base, baseN, half, H, a: S.a, phi: -1, rim, m4: [new THREE.Matrix4(), new THREE.Matrix4()] };
  }
  const r3 = [new THREE.Matrix3(), new THREE.Matrix3()], t = new THREE.Matrix4(), t2 = new THREE.Matrix4(), v = new THREE.Vector3();
  return {
    out,
    set(c, phi) {
      const F = out[c]; if (!F) return;
      F.f.visible = phi >= 0;
      if (phi < 0 || Math.abs(phi - F.phi) < 1e-5) return;
      F.phi = phi;
      [1, -1].forEach((h, k) => {
        t.makeRotationAxis(F.a, h * phi); r3[k].setFromMatrix4(t);
        F.m4[k].makeTranslation(F.H[k].x, F.H[k].y, F.H[k].z).multiply(t).multiply(t2.makeTranslation(-F.H[k].x, -F.H[k].y, -F.H[k].z));
      });
      const pa = F.f.geometry.attributes.position, na = F.f.geometry.attributes.normal;
      for (let i = 0; i < F.half.length; i++) {
        const k = F.half[i] > 0 ? 0 : 1;
        v.fromArray(F.base, i * 3).applyMatrix4(F.m4[k]).toArray(pa.array, i * 3);
        v.fromArray(F.baseN, i * 3).applyMatrix3(r3[k]).toArray(na.array, i * 3);
      }
      pa.needsUpdate = true; na.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------- the gun
// a flat plate in the forearm frame: profile drawn along the forearm (u) and across it (v), thickness out of the arm (x)
const TO_FRAME = new THREE.Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1);
function plate(outline, holes, depth, m) {
  const s = new THREE.Shape(outline.map(([u, v]) => new THREE.Vector2(u, v)));
  for (const h of holes) s.holes.push(h);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: depth * 0.18, bevelSize: depth * 0.18, bevelSegments: 2, curveSegments: 10 });
  g.applyMatrix4(TO_FRAME);
  return new THREE.Mesh(g, m);
}
const slotHole = (u0, u1, v, w) => { const p = new THREE.Path(), r = w / 2; p.absarc(u0 + r, v, r, Math.PI / 2, Math.PI * 1.5, false); p.absarc(u1 - r, v, r, -Math.PI / 2, Math.PI / 2, false); p.closePath(); return p; };
const roundHole = (u, v, r) => { const p = new THREE.Path(); p.absarc(u, v, r, 0, Math.PI * 2, true); return p; };

function flashHider(M, R, glow) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.21 * R, 0.21 * R, 0.008, 18), M.gun, [0, 0.004, 0]));
  const pr = cbox(0.075 * R, 0.022, 0.06 * R);
  for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; g.add(mesh(pr, M.gun, [Math.cos(a) * 0.19 * R, 0.019, Math.sin(a) * 0.19 * R], [0, -a, 0])); }
  g.add(mesh(new THREE.TorusGeometry(0.19 * R, 0.03 * R, 6, 20), M.gun, [0, 0.03, 0], [Math.PI / 2, 0, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.12 * R, 0.12 * R, 0.026, 14, 1, true), M.black, [0, 0.017, 0]));
  g.add(mesh(new THREE.CylinderGeometry(0.1 * R, 0.1 * R, 0.002, 12), glow, [0, 0.009, 0]));
  return g;
}
function ribbedShroud(R, len, ribs, m) {
  const pts = [], n = ribs * 6;
  pts.push(new THREE.Vector2(0.13 * R, 0));
  for (let i = 0; i <= n; i++) { const t = i / n; pts.push(new THREE.Vector2(0.26 * R + 0.04 * R * Math.cos(t * ribs * Math.PI * 2), 0.004 + t * (len - 0.008))); }
  pts.push(new THREE.Vector2(0.13 * R, len));
  return new THREE.Mesh(new THREE.LatheGeometry(pts, 20), m);
}


// parts that ride on the skin itself: built in bind space and skinned with the weights of the nearest body vertex, so
// they sit exactly on the cut whatever the pose
const _nonIdx = new WeakMap();
export class SkinParts {
  constructor(skin) { this.skin = skin; this.P = []; this.N = []; this.UV = []; this.SI = []; this.SW = []; }
  add(tpl, m, near) {
    let g = _nonIdx.get(tpl); if (!g) { g = tpl.index ? tpl.toNonIndexed() : tpl; _nonIdx.set(tpl, g); }
    const nm = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3(), sg = this.skin.geometry;
    const si = [0, 1, 2, 3].map((j) => sg.attributes.skinIndex.getComponent(near, j)), sw = [0, 1, 2, 3].map((j) => sg.attributes.skinWeight.getComponent(near, j));
    for (let i = 0; i < g.attributes.position.count; i++) {
      v.fromBufferAttribute(g.attributes.position, i).applyMatrix4(m); this.P.push(v.x, v.y, v.z);
      v.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(nm).normalize(); this.N.push(v.x, v.y, v.z);
      if (g.attributes.uv) this.UV.push(g.attributes.uv.getX(i), g.attributes.uv.getY(i)); else { const k = this.P.length - 3; this.UV.push(this.P[k] * 7 + this.P[k + 2] * 5, this.P[k + 1] * 7 - this.P[k + 2] * 3); }
      this.SI.push(...si); this.SW.push(...sw);
    }
  }
  make(mat, name) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.UV, 2)); // the brushed (anisotropic) finish needs UVs for its tangent frame, or it shades NaN
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.SI, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.SW, 4));
    const o = new THREE.SkinnedMesh(g, mat); o.name = name; o.userData.noExport = true; o.frustumCulled = false; o.visible = false;
    const sk = this.skin; o.bind(sk.skeleton, sk.bindMatrix);
    sk.parent.add(o); o.position.copy(sk.position); o.quaternion.copy(sk.quaternion); o.scale.copy(sk.scale);
    return o;
  }
}
// any mesh without UVs gets planar ones: anisotropic materials derive tangents from UV derivatives
export function ensureUV(root) {
  root.traverse((o) => { const g = o.geometry; if (!(o.isMesh && g && g.attributes.position) || g.attributes.uv) return;
    const P = g.attributes.position, uv = new Float32Array(P.count * 2);
    for (let i = 0; i < P.count; i++) { uv[2 * i] = P.getX(i) * 7 + P.getZ(i) * 5; uv[2 * i + 1] = P.getY(i) * 7 - P.getZ(i) * 3; }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); });
}
export const nearIdx = (v) => (typeof v.src === 'number' ? v.src : nearIdx(v.w < 0.5 ? v.src : v.src2));
export const CYL = new THREE.CylinderGeometry(1, 1, 1, 10), HEX = new THREE.CylinderGeometry(1, 1, 1, 6);
export const along = (a, b, r) => { const d = b.clone().sub(a), L = d.length(); return new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(Y, d.divideScalar(L || 1)), new THREE.Vector3(r, L, r)); };
// the bezel round the opening (a polished frame sunk into the cut, a black gasket under it, screws), the hinge
// knuckles on the long edges, and the anchors of the flap dampers
function buildBezel(skin, S, F, M) {
  const sp = new SkinParts(skin), gk = new SkinParts(skin);
  const a = new THREE.Vector3(), b = new THREE.Vector3(); let acc = 0;
  for (const [A, B] of F.rim) {
    a.copy(A.p).addScaledVector(A.n, -0.0006); b.copy(B.p).addScaledVector(B.n, -0.0006);
    const na = nearIdx(A), L = a.distanceTo(b); if (L < 1e-5) continue;
    sp.add(CYL, along(a, b, 0.0017), na);
    gk.add(CYL, along(a.clone().addScaledVector(A.n, -0.0024), b.clone().addScaledVector(B.n, -0.0024), 0.0012), na);
    acc += L;
    if (acc > 0.017) { acc = 0;           // a hex screw on the frame
      const n = A.n.clone().add(B.n).normalize(), c = a.clone().lerp(b, 0.5).addScaledVector(n, 0.0012);
      sp.add(HEX, new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromUnitVectors(Y, n), new THREE.Vector3(0.0019, 0.0012, 0.0019)), na);
    }
  }
  const nearest = (p) => { let bi = S.verts[0], bd = 1e9; const q = new THREE.Vector3(), P = skin.geometry.attributes.position; for (const i of S.verts) { const d = q.fromBufferAttribute(P, i).distanceToSquared(p); if (d < bd) { bd = d; bi = i; } } return bi; };
  // knuckles on the hinge lines
  for (const k of [0, 1]) for (const t of [0.3, 0.5, 0.7]) {
    const p = F.H[k].clone().addScaledVector(S.a, S.l * t);
    sp.add(CYL, along(p.clone().addScaledVector(S.a, -0.007), p.clone().addScaledVector(S.a, 0.007), 0.0028), nearest(p));
  }
  // damper anchors: body side deep under the hinge, flap side on the backing plate
  const dampers = [];
  for (const [k, h] of [[0, 1], [1, -1]]) for (const t of [0.36, 0.64]) {
    const c = S.E.clone().addScaledVector(S.a, S.l * t);
    const rh = F.H[k].clone().sub(S.E); rh.addScaledVector(S.a, -rh.dot(S.a)).normalize();
    const pb = c.clone().addScaledVector(rh, S.R * 0.5);
    const ang = h * 0.42, pf = c.clone().addScaledVector(S.D, Math.cos(ang) * (S.R - 0.006)).addScaledVector(S.C, Math.sin(ang) * (S.R - 0.006));
    dampers.push({ k, pb, pf, nb: nearest(pb), nf: nearest(pf) });
  }
  return { rim: sp.make(M.chrome, 'MechCannonBezel'), gasket: gk.make(M.black, 'MechCannonGasket'), dampers };
}

// skin: the body mesh holding the forearms; slots: canSlot(skin)
export function buildCannon(skel, M, MECH, skin, slots) {
  const B = (n) => skel.bones.find((b) => b.name === n) || null;
  const flaps = skin && slots ? buildFlaps(skin, slots) : { out: {}, set() {} };
  const poly = new THREE.MeshPhysicalMaterial({ name: 'MechDarkSteel', color: 0x3a3e45, metalness: 1, roughness: 0.36, clearcoat: 0.35, clearcoatRoughness: 0.3 });   // blued / parkerised steel
  const tubM = poly.clone(); tubM.name = 'MechSteelTub'; tubM.side = THREE.DoubleSide; tubM.color.setHex(0x1b1c1f);
  const copper = new THREE.MeshPhysicalMaterial({ name: 'MechCopper', color: 0xc07a45, metalness: 1, roughness: 0.32 });
  const wireW = new THREE.MeshStandardMaterial({ name: 'MechWireSteel', color: 0xc9ccd0, metalness: 1, roughness: 0.3 });   // stainless braid
  const out = { l: null, r: null };
  const sv = new THREE.Vector3();
  for (const c of ['l', 'r']) {
    const fa = B(c + 'ForearmBend'), ft = B(c + 'ForearmTwist') || fa, hd = B(c + 'Hand');
    if (!fa || !hd) continue;
    fa.updateWorldMatrix(true, false); hd.updateWorldMatrix(true, false);
    const E = fa.getWorldPosition(new THREE.Vector3()), W = hd.getWorldPosition(new THREE.Vector3());
    const fd = W.clone().sub(E), fL = fd.length(); fd.normalize();
    const sx = c === 'l' ? 1 : -1;
    // the frame: +X out through the middle of the opening, +Y elbow to wrist. From the skinned slot vertices in the
    // current pose (their centroid off the axis is the opening's direction; their distance is the forearm radius).
    let dors = null, R = 0.03, R0 = 0.03, R1 = 0.025;
    const S = slots && slots[c];
    if (S && skin) {
      skin.updateMatrixWorld(true); skin.skeleton.update();
      const acc = new THREE.Vector3(); let rs = 0, n = 0, a0 = 0, n0 = 0, a1 = 0, n1 = 0;
      for (let k = 0; k < S.verts.length; k += 3) {
        const i = S.verts[k];
        sv.fromBufferAttribute(skin.geometry.attributes.position, i); skin.applyBoneTransform(i, sv); skin.localToWorld(sv);
        sv.sub(E); const t = sv.dot(fd) / fL; sv.addScaledVector(fd, -sv.dot(fd));
        acc.add(sv); const r = sv.length(); rs += r; n++;
        if (t < 0.45) { a0 += r; n0++; } else if (t > 0.6) { a1 += r; n1++; }
      }
      if (n) { dors = acc.normalize(); R = rs / n; R0 = n0 ? a0 / n0 : R; R1 = n1 ? a1 / n1 : R; }
    }
    if (!dors) dors = new THREE.Vector3(sx, 0, 0).addScaledVector(fd, -sx * fd.x).normalize();
    const zz = new THREE.Vector3().crossVectors(dors, fd).normalize();
    const G = new THREE.Group(); G.name = 'MechCannon_' + c; G.userData.noExport = true;
    G.position.copy(E);
    G.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(dors, fd, zz));
    const glow = M.glow.clone(); glow.name = 'MechCannonGlow';
    const yA = (SLOT.t0 + 0.07) * fL, yB = (SLOT.t1 - 0.08) * fL, Lr = yB - yA;
    const Rat = (u) => R0 + (R1 - R0) * u;          // forearm radius along the receiver (u 0 rear .. 1 front)

    // --- tub: the cavity liner, open toward the slot, tapering with the forearm
    G.add(mesh(new THREE.CylinderGeometry(0.86 * R1, 0.86 * R0, Lr + 0.03, 28, 1, true, Math.PI / 2 + 1.25, Math.PI * 2 - 2.5), tubM, [0, (yA + yB) / 2, 0]));

    // --- receiver (lifts slightly when deploying)
    const rcv = new THREE.Group(); G.add(rcv);
    const W0 = (u) => 0.62 * Rat(u), W1 = (u) => 0.46 * Rat(u);
    {
      // lower frame: tapered plate with lightening slots and holes
      const o = [], m = 10;
      for (let i = 0; i <= m; i++) { const u = i / m; o.push([yA + u * Lr, -W0(u)]); }
      for (let i = m; i >= 0; i--) { const u = i / m; o.push([yA + u * Lr, W0(u)]); }
      const holes = [slotHole(yA + 0.08 * Lr, yA + 0.3 * Lr, 0.3 * R, 0.16 * R), slotHole(yA + 0.36 * Lr, yA + 0.6 * Lr, 0.3 * R, 0.16 * R), roundHole(yA + 0.72 * Lr, 0.3 * R, 0.08 * R), roundHole(yA + 0.82 * Lr, 0.3 * R, 0.06 * R)];
      const p = plate(o, holes, 0.2 * R, poly); p.position.x = -0.38 * R; rcv.add(p);
      // cartridges seen through the slots (copper cases lying along the forearm)
      for (const u of [0.19, 0.48]) { const cs = mesh(new THREE.CylinderGeometry(0.075 * R, 0.075 * R, 0.17 * Lr, 12), copper, [-0.26 * R, yA + u * Lr, 0.3 * R]); rcv.add(cs); cs.add(mesh(new THREE.CylinderGeometry(0.045 * R, 0.075 * R, 0.03 * Lr, 10), copper, [0, 0.1 * Lr, 0])); }
    }
    {
      // upper receiver: narrower plate with an ejection window, a hammer bore and a magazine-well step
      const o = [], m = 10, u0 = 0.1;
      for (let i = 0; i <= m; i++) { const u = u0 + (1 - u0) * i / m; o.push([yA + u * Lr, -W1(u)]); }
      o.push([yB + 0.004, -0.2 * R], [yB + 0.004, 0.2 * R]);
      for (let i = m; i >= 0; i--) { const u = u0 + (1 - u0) * i / m; o.push([yA + u * Lr, W1(u) * (u > 0.62 && u < 0.8 ? 0.7 : 1)]); }
      const holes = [slotHole(yA + 0.42 * Lr, yA + 0.66 * Lr, 0.05 * R, 0.26 * R), roundHole(yA + 0.27 * Lr, -0.2 * R, 0.07 * R), roundHole(yA + 0.85 * Lr, 0.18 * R, 0.05 * R)];
      const p = plate(o, holes, 0.15 * R, poly); p.position.x = -0.15 * R; rcv.add(p);
      // side rails between the plates
      for (const s of [1, -1]) rcv.add(mesh(cbox(0.1 * R, 0.8 * Lr, 0.06 * R), M.gun, [-0.17 * R, yA + 0.5 * Lr, s * 0.4 * R]));
    }
    // hammer: a disc with a slotted pivot screw and a lever that cocks with the bolt
    const ham = new THREE.Group(); ham.position.set(0.03 * R, yA + 0.27 * Lr, -0.2 * R); rcv.add(ham);
    ham.add(mesh(new THREE.CylinderGeometry(0.24 * R, 0.24 * R, 0.07 * R, 26), poly, null, [0, 0, Math.PI / 2]));
    ham.add(mesh(new THREE.TorusGeometry(0.2 * R, 0.025 * R, 6, 24), M.gun, [0.04 * R, 0, 0], [0, Math.PI / 2, 0]));
    ham.add(mesh(new THREE.CylinderGeometry(0.09 * R, 0.09 * R, 0.1 * R, 16), M.brushed, null, [0, 0, Math.PI / 2]));
    ham.add(mesh(cbox(0.03 * R, 0.13 * R, 0.025 * R), M.black, [0.055 * R, 0, 0]));
    const lever = new THREE.Group(); ham.add(lever);
    lever.add(mesh(cbox(0.06 * R, 0.2 * Lr, 0.09 * R), M.gun, [0.05 * R, 0.1 * Lr, 0]));
    lever.add(mesh(new THREE.CylinderGeometry(0.045 * R, 0.045 * R, 0.1 * R, 10), M.chrome, [0.05 * R, 0.2 * Lr, 0], [0, 0, Math.PI / 2]));
    // latch hook and its spring at the rear
    rcv.add(mesh(new THREE.TorusGeometry(0.09 * R, 0.03 * R, 6, 14, Math.PI * 1.2), M.chrome, [0.06 * R, yA + 0.1 * Lr, 0.18 * R], [0, Math.PI / 2, 0]));
    {
      const pts = []; for (let i = 0; i <= 60; i++) { const t = i / 60, a = t * Math.PI * 2 * 7; pts.push(new THREE.Vector3(0.04 * R + Math.cos(a) * 0.035 * R, yA + 0.12 * Lr + t * 0.12 * Lr, 0.3 * R + Math.sin(a) * 0.035 * R)); }
      rcv.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.007 * R, 5), M.chrome));
    }
    // bolt carrier in the ejection window, and the charging handle on top of it
    const bolt = new THREE.Group(); bolt.position.set(0.02 * R, yA + 0.54 * Lr, 0.05 * R); rcv.add(bolt);
    bolt.add(mesh(cbox(0.12 * R, 0.2 * Lr, 0.22 * R), M.brushed));
    bolt.add(mesh(cbox(0.03 * R, 0.16 * Lr, 0.12 * R), copper, [0.065 * R, 0, 0]));
    bolt.add(mesh(new THREE.CylinderGeometry(0.05 * R, 0.05 * R, 0.05 * Lr, 10), M.chrome, [0, 0.12 * Lr, 0]));
    bolt.add(mesh(cbox(0.1 * R, 0.035 * Lr, 0.46 * R), M.gun, [0.08 * R, -0.07 * Lr, -0.05 * R]));
    // screw heads over the plates
    const scr = new THREE.CylinderGeometry(0.045 * R, 0.045 * R, 0.03 * R, 10), slotG = cbox(0.012 * R, 0.07 * R, 0.02 * R);
    for (const [u, v] of [[0.14, -0.3], [0.4, -0.32], [0.75, -0.28], [0.92, 0.1], [0.35, 0.33], [0.8, 0.3], [0.62, -0.32]]) {
      const s = mesh(scr, M.chrome, [0.01 * R, yA + u * Lr, v * R], [0, 0, Math.PI / 2]); s.add(mesh(slotG, M.black, [0, 0.016 * R, 0], [0, 0.7, 0])); rcv.add(s);
    }
    // wire bundle spilling out of the rear into the elbow
    const wmats = [M.rubber, copper, wireW, M.red || copper, wireW, M.blue || M.rubber, M.rubber, wireW];
    rcv.add(mesh(cbox(0.22 * R, 0.05 * Lr, 0.6 * R), M.gun, [-0.15 * R, yA - 0.01, 0]));
    for (let k = 0; k < wmats.length; k++) {
      const z = (k / (wmats.length - 1) - 0.5) * 0.55 * R, j = Math.sin(k * 2.3);
      const pts = [new THREE.Vector3(-0.12 * R, yA - 0.01, z), new THREE.Vector3((0.15 + 0.2 * j) * R, yA - 0.035 - 0.01 * j, z * 1.2 + 0.08 * R * j), new THREE.Vector3((0.05 + 0.15 * j) * R, yA - 0.07, z * 1.4), new THREE.Vector3(-0.45 * R, yA - 0.085, z * 0.9)];
      rcv.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, (k % 3 ? 0.022 : 0.032) * R, 6), wmats[k]));
    }

    // --- retention straps across the opening (hinged on one side, fold down into the tub before the barrel moves)
    const straps = [], strapPins = [];
    for (const [u, skew] of [[0.4, 0.22], [0.56, 0.22]]) {
      const outer = new THREE.Group(); outer.position.set(0.66 * R, yA + u * Lr, -0.62 * R); outer.rotation.x = skew; G.add(outer);
      const piv = new THREE.Group(); outer.add(piv);
      piv.add(mesh(cbox(0.07 * R, 0.075 * Lr, 1.24 * R), poly, [0, 0, 0.62 * R]));
      piv.add(mesh(cbox(0.11 * R, 0.09 * Lr, 0.14 * R), M.gun, [0, 0, 1.2 * R]));
      const pin = mesh(new THREE.CylinderGeometry(0.06 * R, 0.06 * R, 0.1 * Lr, 10), M.chrome); outer.add(pin); strapPins.push(pin);
      straps.push(piv);
    }

    // --- the two cross-sections at the wrist: an end plate on the forearm (the barrel leaves through its port) and
    // one on the hand. Their outlines are the skin's own sections there, in this pose, set in a little.
    G.updateMatrix();
    const ginv = G.matrix.clone().invert();
    const section = (tc) => {
      const NB = 40, bins = new Float32Array(NB); let ys = 0, ny = 0;
      if (S && skin) {
        const P = skin.geometry.attributes.position, q = new THREE.Vector3();
        for (let i = 0; i < P.count; i++) {
          if (S.own[i] < 0.5) continue;
          q.fromBufferAttribute(P, i).sub(S.E); const al = q.dot(S.a), t = al / S.l;
          if (Math.abs(t - tc) > 0.012) continue;
          q.addScaledVector(S.a, -al); if (q.length() > 0.07) continue;
          sv.fromBufferAttribute(P, i); skin.applyBoneTransform(i, sv); skin.localToWorld(sv); sv.applyMatrix4(ginv);
          const r = Math.hypot(sv.x, sv.z), k = Math.floor(((Math.atan2(sv.z, sv.x) / (Math.PI * 2)) + 1) % 1 * NB) % NB;
          if (r > bins[k]) bins[k] = r; ys += sv.y; ny++;
        }
      }
      for (let k = 0; k < NB; k++) if (!bins[k]) bins[k] = R * 0.8;
      const sm = bins.map((_, k) => (bins[(k + NB - 1) % NB] + 2 * bins[k] + bins[(k + 1) % NB]) / 4);
      return { y: ny ? ys / ny : tc * fL, r: (a) => { const f = ((a / (Math.PI * 2)) + 1) % 1 * NB, k = Math.floor(f) % NB, w = f - Math.floor(f); return sm[k] * (1 - w) + sm[(k + 1) % NB] * w; } };
    };
    const outline = (sec, sc, path) => { const n = 40; for (let k = 0; k <= n; k++) { const a = k / n * Math.PI * 2, r = sec.r(a) * sc; path[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } return path; };
    const SWAP = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1);   // shape (x, y), extruded z  ->  frame (x, z), along y
    const capGeo = (sec, sc, holes, depth) => {
      const sh = outline(sec, sc, new THREE.Shape()); for (const h of holes) sh.holes.push(h);
      const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: depth * 0.25, bevelSize: depth * 0.25, bevelSegments: 2, curveSegments: 12 });
      g.applyMatrix4(SWAP); return g;
    };
    const ringGeo = (sec, s0, s1, depth) => { const sh = outline(sec, s0, new THREE.Shape()); sh.holes.push(outline(sec, s1, new THREE.Path())); const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 12 }); g.applyMatrix4(SWAP); return g; };
    const capM = poly.clone(); capM.name = 'MechCannonEndPlate'; capM.side = THREE.DoubleSide; capM.color.setHex(0x26282c);
    const s0 = section(WR.t0 - 0.01), s1 = section(WR.t1 + 0.012);
    const bx = 0.36 * R, portR = 0.37 * R;                 // the barrel's line, off the axis toward the opening
    const cap0 = new THREE.Group(); cap0.name = 'MechCannonPort'; cap0.position.y = s0.y - 0.0045; G.add(cap0);
    cap0.add(new THREE.Mesh(capGeo(s0, 0.93, [roundHole(bx, 0, portR)], 0.0035), capM));
    cap0.add(mesh(ringGeo(s0, 0.97, 0.86, 0.0012), M.chrome, [0, 0.0035, 0]));
    cap0.add(mesh(new THREE.TorusGeometry(portR, 0.05 * R, 8, 24), M.chrome, [bx, 0.0042, 0], [Math.PI / 2, 0, 0]));
    cap0.add(mesh(new THREE.TorusGeometry(portR * 0.92, 0.035 * R, 6, 24), M.black, [bx, 0.0046, 0], [Math.PI / 2, 0, 0]));
    for (let k = 0; k < 6; k++) { const a = Math.PI * 0.6 + k / 5 * Math.PI * 0.8, r = s0.r(a) * 0.78; cap0.add(mesh(new THREE.CylinderGeometry(0.045 * R, 0.045 * R, 0.0012, 6), M.chrome, [Math.cos(a) * r, 0.0041, Math.sin(a) * r])); }
    const hcap = new THREE.Group(); hcap.position.y = s1.y + 0.0012; G.add(hcap);       // goes to the hand bone below
    hcap.add(new THREE.Mesh(capGeo(s1, 0.93, [], 0.0035), capM));
    hcap.add(mesh(ringGeo(s1, 0.97, 0.86, 0.0012), M.chrome, [0, -0.0008, 0]));
    hcap.add(mesh(new THREE.CylinderGeometry(0.34 * R, 0.34 * R, 0.0012, 20), M.black, [bx * 0.6, -0.0004, 0]));
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + 0.3, r = Math.min(s1.r(a) * 0.72, 0.6 * R); hcap.add(mesh(new THREE.CylinderGeometry(0.045 * R, 0.045 * R, 0.0012, 6), M.chrome, [Math.cos(a) * r, -0.0006, Math.sin(a) * r])); }
    hcap.visible = false;

    // --- barrel: lies along the receiver, slides straight out through the end plate's port
    const bl = Math.min(0.13, 0.5 * Lr);
    const bar = new THREE.Group(); bar.name = 'MechCannonBarrel'; G.add(bar);
    const blue = new THREE.MeshStandardMaterial({ name: 'MechCannonBlue', color: 0x02060c, emissive: new THREE.Color(0x2a8cff), emissiveIntensity: 0 });
    cap0.add(mesh(new THREE.TorusGeometry(portR * 0.8, 0.025 * R, 6, 24), blue, [bx, 0.0047, 0], [Math.PI / 2, 0, 0]));   // the port's lit lip
    const telL = 0.07, tel2L = 0.055;
    const btLen = 0.025 + 0.6 * bl + telL + 0.02;        // tail to muzzle with both sleeves in
    bar.add(mesh(cbox(0.46 * R, 0.03, 0.5 * R), poly, [0, 0.008, 0]));                  // carrier block
    bar.add(mesh(cbox(0.54 * R, 0.006, 0.32 * R), M.gun, [0, -0.008, 0]));               // tail plate (the ram pushes here)
    const shroud = ribbedShroud(R * 1.18, 0.45 * bl, 10, poly); shroud.position.y = 0.025; bar.add(shroud);
    for (let k = 1; k < 10; k += 2) bar.add(mesh(new THREE.CylinderGeometry(0.3 * R, 0.3 * R, 0.0025, 18, 1, true), blue, [0, 0.025 + k / 10 * 0.45 * bl, 0]));   // lit grooves
    // the barrel is a tube: its bore (0.29R) takes the first sleeve (0.28R) and its tail
    bar.add(mesh(new THREE.CylinderGeometry(0.29 * R, 0.29 * R, 0.62 * bl, 18, 1, true), M.brushed, [0, 0.025 + 0.31 * bl, 0]));
    for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2 + Math.PI / 4; bar.add(mesh(cbox(0.03 * R, 0.14 * bl, 0.03 * R), blue, [Math.cos(a) * 0.25 * R, 0.025 + 0.53 * bl, Math.sin(a) * 0.25 * R])); }   // lit flutes past the shroud
    bar.add(mesh(new THREE.CylinderGeometry(0.31 * R, 0.31 * R, 0.008, 18, 1, true), M.chrome, [0, 0.025 + 0.6 * bl, 0]));   // gland ring at the mouth
    // first sleeve: rides out of the barrel's mouth; the second out of the first, with the slotted muzzle on it
    const tel = new THREE.Group(); tel.name = 'MechCannonSleeve'; tel.position.y = 0.025 + 0.6 * bl; bar.add(tel);
    tel.add(mesh(new THREE.CylinderGeometry(0.215 * R, 0.215 * R, telL + 0.075, 16, 1, true), M.brushed, [0, (telL - 0.075) / 2, 0]));   // its tail stays in the barrel at full stroke
    for (const y of [0.15, 0.4, 0.65]) {
      tel.add(mesh(new THREE.CylinderGeometry(0.25 * R, 0.25 * R, 0.003, 16, 1, true), M.brushed, [0, y * telL, 0]));   // cooling rings
      tel.add(mesh(new THREE.CylinderGeometry(0.222 * R, 0.222 * R, 0.004, 16, 1, true), blue, [0, y * telL + 0.006, 0]));
    }
    tel.add(mesh(new THREE.CylinderGeometry(0.245 * R, 0.245 * R, 0.005, 16, 1, true), M.chrome, [0, telL - 0.002, 0]));
    const tel2 = new THREE.Group(); tel2.position.y = telL - tel2L; tel.add(tel2);
    tel2.add(mesh(new THREE.CylinderGeometry(0.2 * R, 0.2 * R, tel2L, 16), M.gun, [0, tel2L / 2, 0]));
    for (const y of [0.25, 0.55, 0.85]) { tel2.add(mesh(new THREE.CylinderGeometry(0.212 * R, 0.212 * R, 0.003, 16), M.chrome, [0, y * tel2L, 0])); tel2.add(mesh(new THREE.CylinderGeometry(0.205 * R, 0.205 * R, 0.0025, 16), blue, [0, y * tel2L + 0.004, 0])); }
    const brake = new THREE.Group(); brake.position.y = tel2L; brake.scale.set(1.3, 1, 1.3); tel2.add(brake);
    brake.add(mesh(new THREE.CylinderGeometry(0.21 * R, 0.21 * R, 0.004, 18), M.gun, [0, 0.002, 0]));
    for (let k = 0; k < 3; k++) {                   // slotted muzzle brake: bars round lit ports
      const y = 0.007 + k * 0.007;
      brake.add(mesh(new THREE.CylinderGeometry(0.15 * R, 0.15 * R, 0.0055, 14), blue, [0, y, 0]));
      for (let j = 0; j < 6; j++) { const a = j / 6 * Math.PI * 2; brake.add(mesh(cbox(0.07 * R, 0.0058, 0.06 * R), M.gun, [Math.cos(a) * 0.19 * R, y, Math.sin(a) * 0.19 * R], [0, -a, 0])); }
      brake.add(mesh(new THREE.CylinderGeometry(0.22 * R, 0.22 * R, 0.0014, 18), M.gun, [0, y + 0.0035, 0]));
    }
    // heavier bore (after the references: the gun is nearly as thick as the forearm it comes out of): a third,
    // widest stage — a segmented jacket that slides forward over the sleeves — and a ring of armour petals round the
    // port that open like an iris as the barrel clears it
    tel.scale.set(1.3, 1, 1.3);
    const jak = new THREE.Group(); jak.name = 'MechCannonJacket'; jak.position.y = 0.025 + 0.45 * bl; bar.add(jak);
    for (let k = 0; k < 4; k++) {
      const y = k * 0.016, r = (0.4 - k * 0.022) * R;
      jak.add(mesh(new THREE.CylinderGeometry(r, r + 0.012 * R, 0.013, 20, 1, true), poly, [0, y + 0.0065, 0]));
      jak.add(mesh(new THREE.CylinderGeometry(r * 0.94, r * 0.94, 0.003, 20), blue, [0, y + 0.0145, 0]));
    }
    for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2 + 0.5; jak.add(mesh(cbox(0.05 * R, 0.066, 0.05 * R), M.gun, [Math.cos(a) * 0.4 * R, 0.033, Math.sin(a) * 0.4 * R])); }   // guide rails
    const petals = [];
    // the petals are worked by a ring gear round the port (a pin on the ring rides a slot in each petal's heel), the
    // ring by a pinion on a small motor beside the port
    const ringR = portR * 1.32, pinR = 0.09 * R;
    const iring = new THREE.Group(); iring.position.set(bx, 0.0035, 0); cap0.add(iring);
    iring.add(mesh(new THREE.TorusGeometry(ringR, 0.035 * R, 6, 40), M.brushed, null, [Math.PI / 2, 0, 0]));
    for (let k = 0; k < 28; k++) { const a = k / 28 * Math.PI * 2; iring.add(mesh(cbox(0.035 * R, 0.0022, 0.03 * R), M.gun, [Math.cos(a) * (ringR + 0.045 * R), 0, Math.sin(a) * (ringR + 0.045 * R)], [0, -a, 0])); }
    for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * Math.PI * 2; iring.add(mesh(new THREE.CylinderGeometry(0.02 * R, 0.02 * R, 0.004, 8), M.chrome, [Math.cos(a) * ringR, 0.002, Math.sin(a) * ringR])); }
    const pinA = Math.PI * 0.62, pinC = new THREE.Vector3(bx + Math.cos(pinA) * (ringR + 0.045 * R + pinR + 0.02 * R), 0.0035, Math.sin(pinA) * (ringR + 0.045 * R + pinR + 0.02 * R));
    const pinion = new THREE.Group(); pinion.position.copy(pinC); cap0.add(pinion);
    pinion.add(mesh(new THREE.CylinderGeometry(pinR, pinR, 0.0026, 12), M.brushed));
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; pinion.add(mesh(cbox(0.03 * R, 0.0026, 0.03 * R), M.gun, [Math.cos(a) * (pinR + 0.01 * R), 0, Math.sin(a) * (pinR + 0.01 * R)], [0, -a, 0])); }
    const imotor = mesh(new THREE.CylinderGeometry(0.9 * pinR, 0.9 * pinR, 0.014, 14), poly, [pinC.x, pinC.y - 0.0085, pinC.z]); cap0.add(imotor);
    imotor.add(mesh(cbox(0.2 * R, 0.004, 0.2 * R), M.gun, [0, -0.005, 0]));
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * Math.PI * 2, hp = new THREE.Group(); hp.position.set(bx + Math.cos(a) * portR * 1.02, 0.0046, Math.sin(a) * portR * 1.02); hp.rotation.y = -a; cap0.add(hp);
      const leaf = new THREE.Group(); hp.add(leaf);
      leaf.add(mesh(cbox(0.004, 0.018, 0.3 * R), poly, [-0.002, 0.009, 0]));
      leaf.add(mesh(cbox(0.0012, 0.012, 0.06 * R), blue, [-0.0042, 0.008, 0]));
      petals.push(leaf);
    }
    const hider = flashHider(M, R, glow); hider.position.y = 0.026; brake.add(hider);
    const tip = mesh(new THREE.SphereGeometry(0.11 * R, 12, 8), blue, [0, 0.03, 0]); tip.scale.y = 0.35; brake.add(tip);
    // sparks thrown from the port when the barrel bangs home
    const SPK = 26, spkDir = [], spkGeo = new THREE.BufferGeometry();
    for (let k = 0; k < SPK; k++) { const a = Math.random() * Math.PI * 2, u = 0.3 + Math.random() * 0.9; spkDir.push(new THREE.Vector3(Math.cos(a) * u, 0.2 + Math.random() * 0.8, Math.sin(a) * u).multiplyScalar(0.035 + Math.random() * 0.04)); }
    spkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPK * 3), 3));
    const sparks = new THREE.Points(spkGeo, new THREE.PointsMaterial({ name: 'MechCannonSparks', color: 0xbfe4ff, size: 0.0035, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    sparks.frustumCulled = false; G.add(sparks);
    const yIn = Math.max(yA + 0.12 * Lr, cap0.position.y - btLen - 0.004), yOut = cap0.position.y - 0.03;
    // the ram: from the rear of the receiver to the barrel's tail plate
    // the ram: a cylinder of fixed parts (barrel + telescoping stages), sized below from the barrel's travel
    // The barrel is driven by rack and pinion, not by a ram: its travel is close to the whole receiver, about ten times
    // the room behind it, which no cylinder pinned at the rear could cover (the check found a 4-stage ram 77 mm short).
    // A motor on the barrel's carrier turns a pinion on a rack fixed along the receiver's wall.
    const rackX = 0.3 * R, pnR = 0.075 * R;
    const rack = new THREE.Group(); rack.name = 'MechCannonRack'; G.add(rack);
    const yOut0 = cap0.position.y - 0.03, rkY0 = yIn + 0.002, rkY1 = Math.min(cap0.position.y - 0.004, yOut0 + 0.006 + 0.125 * (yOut0 - yIn) + 0.003);   // the seating overshoot included
    rack.add(mesh(cbox(0.06 * R, rkY1 - rkY0, 0.12 * R), M.gun, [bx + rackX + pnR + 0.05 * R, (rkY0 + rkY1) / 2, 0]));
    for (let y = rkY0 + 0.002; y < rkY1; y += 0.0032) rack.add(mesh(cbox(0.03 * R, 0.0016, 0.1 * R), M.brushed, [bx + rackX + pnR + 0.012 * R, y, 0]));
    const pinionB = new THREE.Group(); pinionB.position.set(rackX, 0.006, 0); bar.add(pinionB);
    pinionB.add(mesh(new THREE.CylinderGeometry(pnR, pnR, 0.1 * R, 14), M.brushed, null, [Math.PI / 2, 0, 0]));
    for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; pinionB.add(mesh(cbox(0.03 * R, 0.0016, 0.1 * R), M.gun, [Math.cos(a) * pnR, Math.sin(a) * pnR, 0], [0, 0, a])); }
    bar.add(mesh(new THREE.CylinderGeometry(0.12 * R, 0.12 * R, 0.012, 14), poly, [rackX - 0.05 * R, 0.006, -0.2 * R], [Math.PI / 2, 0, 0]));   // the motor on the carrier
    const ram = null, ramB = null, ramR = null;
    const pivot = new THREE.Group(); rcv.add(pivot); pivot.position.set(-0.05 * R, yA + 0.08 * Lr, -0.32 * R);   // the cooling grille block at the rear
    pivot.add(mesh(cbox(0.22 * R, 0.08 * Lr, 0.2 * R), poly));
    // --- details after the references: a red braided feed cable along the receiver to the barrel pivot, a recoil
    // buffer on the other side, a status window glowing orange, a red cooling grille on the pivot block, a label plate
    {
      const pts = [new THREE.Vector3(-0.15 * R, yA - 0.004, 0.42 * R), new THREE.Vector3(-0.02 * R, yA + 0.3 * Lr, 0.5 * R), new THREE.Vector3(-0.04 * R, yA + 0.7 * Lr, 0.48 * R), new THREE.Vector3(0.1 * R, yB - 0.03, 0.3 * R)];
      rcv.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.045 * R, 8), M.red || copper));
      for (let k = 1; k < 8; k++) { const p = new THREE.CatmullRomCurve3(pts).getPointAt(k / 8); rcv.add(mesh(new THREE.TorusGeometry(0.05 * R, 0.012 * R, 5, 12), M.chrome, p.toArray(), [Math.PI / 2, 0, 0])); }
      const buf = new THREE.Group(); buf.position.set(-0.03 * R, yA + 0.62 * Lr, -0.46 * R); rcv.add(buf);
      buf.add(mesh(new THREE.CylinderGeometry(0.075 * R, 0.075 * R, 0.2 * Lr, 12), M.gun, [0, 0, 0]));
      buf.add(mesh(new THREE.CylinderGeometry(0.035 * R, 0.035 * R, 0.14 * Lr, 10), M.chrome, [0, 0.16 * Lr, 0]));
      for (const y of [-0.1, 0.1]) buf.add(mesh(new THREE.CylinderGeometry(0.09 * R, 0.09 * R, 0.012 * Lr, 12), M.brushed, [0, y * Lr, 0]));
      const amber = new THREE.MeshStandardMaterial({ name: 'MechAmber', color: 0x110500, emissive: new THREE.Color(0xff5a12), emissiveIntensity: 4 });
      const win = new THREE.Group(); win.position.set(0.035 * R, yA + 0.17 * Lr, 0.22 * R); rcv.add(win);
      win.add(mesh(cbox(0.04 * R, 0.07 * Lr, 0.2 * R), M.black));
      for (const z of [-0.05, 0.05]) win.add(mesh(cbox(0.02 * R, 0.05 * Lr, 0.07 * R), amber, [0.012 * R, 0, z * R]));
      for (let k = 0; k < 5; k++) pivot.add(mesh(cbox(0.02 * R, 0.008 * Lr, 0.18 * R), M.red || copper, [0.115 * R, (k - 2) * 0.012 * Lr, 0]));
      const lab = new THREE.Group(); lab.position.set(0.012 * R, yA + 0.8 * Lr, -0.12 * R); rcv.add(lab);
      lab.add(mesh(cbox(0.012 * R, 0.09 * Lr, 0.16 * R), M.brushed));
      for (let k = 0; k < 7; k++) lab.add(mesh(cbox(0.004 * R, 0.07 * Lr, (k % 3 ? 0.006 : 0.012) * R), M.black, [0.008 * R, 0, (-0.06 + k * 0.02) * R]));
    }
    // --- the skin's edge: bezel, gasket, hinge knuckles, and two dampers per flap
    const bez = S && skin && flaps.out[c] ? buildBezel(skin, S, flaps.out[c], M) : null;
    const dampers = bez ? bez.dampers.map((d, i) => ({ ...d, ram: new Ram(`Cannon ${c === 'l' ? 'L' : 'R'} skin-flap cylinder ${i + 1}`, G, { body: M.gun, rod: M.chrome, ring: M.brushed }, 0.0028, 'skin flap') })) : [];
    for (const d of dampers) d.ram.margin = 0.07;   // the forearm's skin also crumbles round these pins when the arm breakdown runs at the same time

    G.visible = false;
    ft.attach(G);
    // the hand's end plate rides on the hand; the wrist folds about the hand's own flexion axis (the forearm's axis
    // crossed with the direction of the opening, which is the back of the hand), kept in the hand bone's frame
    G.updateMatrixWorld(true); hd.attach(hcap);
    const hq = hd.getWorldQuaternion(new THREE.Quaternion()).invert();
    const fold = new THREE.Vector3().crossVectors(fd, dors).normalize().applyQuaternion(hq);
    out[c] = { pinionB, pnR, rkY0, rkY1, ram, iring, pinion, ringR, pinR, jak, petals, G, rcv, straps, strapPins, pivot, bar, tel, tel2, brake, telL, tel2L, blue, sparks, spkDir, bolt, lever, glow, ramB, ramR, fL, R, yA, yB, bl, bez, dampers, c, hd, hcap, cap0, fold, bx, yIn, yOut, qB: new THREE.Quaternion(), qW: null, kit: null };
  }

  // インターロック: each side's deployment as a sequence, every motion started by the end switch (or a position switch)
  // of the one before it; the real positions are read back from the parts for the check (mechSeq.js)
  const FLAP_MAX = 2.85;
  const seqOf = {};
  const mkSeq = (C, nm) => new Sequence(nm, [
    { key: 'flap', label: 'covers open', kind: 'hydraulic', dur: 0.26, fb: C ? () => (C.flapA || 0) / FLAP_MAX : null },
    { key: 'lift', label: 'receiver lift', kind: 'hydraulic', dur: 0.14, at: { key: 'flap', frac: 0.5 }, fb: C ? () => (C.rcv.position.x + 0.22 * C.R) / (0.22 * C.R) : null },
    { key: 'strap', label: 'straps stow', kind: 'motor', dur: 0.14, at: { key: 'lift', frac: 0.4 }, fb: C ? () => C.straps.length ? C.straps[0].rotation.y / -1.45 : 1 : null },
    { key: 'wrist', label: 'wrist fold', kind: 'motor', dur: 0.2, after: ['flap', 'strap'] },
    { key: 'iris', label: 'iris open', kind: 'motor', dur: 0.14, fb: C ? () => -C.iring.rotation.y / 0.6 : null },
    { key: 'glow', label: 'charge glow', kind: 'motor', dur: 0.2, at: { key: 'iris', frac: 0.5 } },
    { key: 'slide', label: 'barrel feed', kind: 'snap', c: 1.6, dur: 0.15, after: ['iris'], fb: C ? () => (C.bar.position.y - C.yIn) / (C.yOut - C.yIn) : null },
    { key: 'spark', label: 'seating sparks', kind: 'linear', dur: 0.16, after: ['slide'], delay: 0 },
    { key: 'ext', label: 'barrel stage 1', kind: 'snap', c: 1.6, dur: 0.09, after: ['slide'] },
    { key: 'ext2', label: 'barrel stage 2', kind: 'snap', c: 1.6, dur: 0.09 },
    { key: 'rack', label: 'bolt rack', kind: 'motor', dur: 0.1 },
    { key: 'lock', label: 'ready to fire', kind: 'motor', dur: 0.1 },
  ], { register: !!C });
  for (const c of ['l', 'r']) if (out[c]) seqOf[c] = mkSeq(out[c], `Cannon ${c === 'l' ? 'L' : 'R'} deploy`);
  const seqT = mkSeq(null, 'Cannon');                // the timing alone (for the wrist and the flaps without a gun)
  const flapAt = (c, v) => (v > 0.001 ? FLAP_MAX * (seqOf[c] || seqT).eval(v).flap : -1);
  const tA = new THREE.Vector3(), tB = new THREE.Vector3(), d = new THREE.Vector3();
  const place = (C, v, t) => {
    if (C.bez) { C.bez.rim.visible = C.bez.gasket.visible = v > 0.001; }
    C.G.visible = v > 0.03;             // the gun stays down in its tub until the flaps have parted
    if (!C.G.visible) return;
    // dampers: body anchor to the flap anchor (the flap point turned with its flap), both through the skinning
    const F = flaps.out[C.c];
    if (F) for (const d of C.dampers) {
      tA.copy(d.pb); skin.applyBoneTransform(d.nb, tA); skin.localToWorld(tA); C.G.worldToLocal(tA);
      tB.copy(d.pf).applyMatrix4(F.m4[d.k]); skin.applyBoneTransform(d.nf, tB); skin.localToWorld(tB); C.G.worldToLocal(tB);
      d.ram.place(tA, tB);
      // the CAD bellows: a dust boot over the rod, from the barrel's mouth to the rod's eye (it folds as the rod goes in)
      if (d.kb && d.ram.n) { const dd = tB.clone().sub(tA).normalize(); spanMid(d.kb, tA.clone().addScaledVector(dd, d.ram.Ls * 0.95), tB, 0.0062); }
    }
    const R = C.R;
    const q = seqOf[C.c].eval(v);
    const pLift = q.lift, pStrap = q.strap, pSlide = q.slide, pExt = q.ext, pExt2 = q.ext2, pRack = Math.min(1, q.rack), pLock = Math.min(1, q.lock);
    C.rcv.position.x = -0.22 * R * (1 - pLift);
    for (const s of C.straps) s.rotation.y = -1.45 * pStrap;         // down into the tub, along its wall
    // the barrel bangs straight out along the forearm through the end plate's port, the sleeves after it
    const by = C.yIn + (C.yOut - C.yIn) * pSlide;
    C.bar.position.set(C.bx, by, 0);
    C.tel.position.y = 0.025 + 0.6 * C.bl + 0.062 * pExt;
    C.tel2.position.y = C.telL - C.tel2L + 0.045 * pExt2;
    C.jak.position.y = 0.025 + 0.45 * C.bl + 0.03 * pExt;
    { const e1 = (0.025 + 0.6 * C.bl) - (C.tel.position.y - 0.075), e2 = C.telL - C.tel2.position.y; C.engage = Math.min(C.engage ?? 1, e1, e2); }
    if (C.kick) { C.tel.position.y -= 0.03 * C.kick; C.tel2.position.y -= 0.02 * C.kick; }   // recoil: the sleeves run back into the barrel on a shot (the recoil buffer takes it)
    // each petal's angle follows the ring (its heel slot is a straight cam: angle linear in the ring's turn)
    { const ringA = 0.6 * q.iris, k = q.iris; for (const L of C.petals) { L.rotation.z = 1.45 * (1 - k) - 0.4 * k; L.visible = k > 0.01; } }
    C.blue.emissiveIntensity = (9 * q.glow + 5 * pLock * (0.5 + 0.5 * Math.sin(t * 5))) * MECH.uGlowGain.value;
    // sparks: a burst as the barrel seats, falling away
    const b = q.spark, P = C.sparks.geometry.attributes.position;
    C.sparks.visible = b > 0 && b < 1;
    if (C.sparks.visible) {
      const py = C.cap0.position.y + 0.006;
      for (let k = 0; k < C.spkDir.length; k++) { const q = C.spkDir[k]; P.setXYZ(k, C.bx + q.x * b, py + q.y * b, q.z * b); }
      P.needsUpdate = true; C.sparks.material.opacity = (1 - b) * Math.min(1, b * 8);
    }
    // ram: from the rear of the receiver to the tail plate
    tA.set(C.bx, C.yA + 0.02, 0); tB.set(C.bx, by - 0.011, 0);
    d.subVectors(tB, tA); const L = Math.max(1e-4, d.length()); d.divideScalar(L);
    C.pinionB.rotation.z = -(by - C.yIn) / C.pnR;          // rolls along the rack: angle = travel / radius
    C.rackPos = by + 0.006;
    // the iris: motor → pinion → ring gear → petals (pin in slot); the ring turns 0.6 rad over the opening
    const ringA = 0.6 * q.iris;
    C.iring.rotation.y = -ringA; C.pinion.rotation.y = ringA * C.ringR / C.pinR;
    // racking the bolt once cocks the hammer
    const rk = Math.sin(Math.PI * pRack);
    C.bolt.position.y = C.yA + 0.54 * (C.yB - C.yA) - 0.035 * rk;
    C.lever.rotation.x = -0.5 * rk - 0.25 * pRack;
    C.glow.emissive.copy(MECH.uMechGlow.value);
    C.glow.emissiveIntensity = pLock * (6 + 2 * Math.sin(t * 6)) * MECH.uGlowGain.value;
    seqOf[C.c].verify();
  };
  // how far the wrist is folded (0..1) at a deploy amount
  const wristAt = (v, c) => (seqOf[c] || seqT).eval(v).wrist;
  const WRIST_MAX = 1.4;               // about 80 degrees, within the wrist's own range of extension
  const qf = new THREE.Quaternion();
  // the parts made from the supplied CAD (assets/mechkit.json), added when the library has loaded
  const kitMesh = (g, m, sx, sy, sz) => { const e = g.userData.ext, o = new THREE.Mesh(g, m); o.scale.set(sx / (2 * e[0]), sy / (2 * e[1]), sz / (2 * e[2])); o.userData.ext = e; return o; };
  const addKit = (geos) => {
    if (!geos) return;
    for (const C of Object.values(out)) {
      if (!C || C.kit) continue;
      const R = C.R, Lr = C.yB - C.yA, K = (C.kit = {});
      // ram: the foot's tie-rod hydraulic cylinder (its rod stays the chrome piston)
      if (geos.cylinder) { const k = kitMesh(geos.cylinder, M.gun, 0.26 * R, 0.6 * (C.yB - C.yA), 0.26 * R); k.position.set(-0.3 * R, C.yA + 0.45 * (C.yB - C.yA), 0.36 * R); C.rcv.add(k); }   // the CAD tie-rod cylinder: the recoil buffer beside the receiver
      // flap dampers: the foot's bellows actuators, stretched between their pins every frame
      if (geos.bellows) for (const dm of C.dampers) { dm.kb = kitMesh(geos.bellows, M.rubber || M.gun, 1, 1, 1); dm.kb.userData.ram = dm.ram; C.G.add(dm.kb); }
      // strap hinges: hex knuckles (their pin is the strap's own axis)
      if (geos.knuckleHex) for (const p of C.strapPins) { p.visible = false; const k = kitMesh(geos.knuckleHex, M.gun, 0.26 * R, 0.11 * Lr, 0.16 * R); k.rotation.y = Math.PI / 2; p.parent.add(k); }
      // the wire bundle leaves through the foot's valve manifold at the elbow end
      if (geos.manifold) { const k = kitMesh(geos.manifold, M.gun, 0.3 * R, 0.62 * R, 0.07 * Lr); k.rotation.x = Math.PI / 2; k.position.set(-0.15 * R, C.yA - 0.01, 0); C.rcv.add(k); }
      // hammer: the robot arm's turntable disc
      if (geos.os10) { const k = kitMesh(geos.os10, M.brushed, 0.5 * R, 0.5 * R, 0.09 * R); k.rotation.y = Math.PI / 2; k.position.x = 0.02 * R; C.lever.parent.add(k); }
      // recoil buffer: a column from the foot
      if (geos.column) { const k = kitMesh(geos.column, M.gun, 0.2 * R, 0.24 * Lr, 0.16 * R); k.position.set(-0.03 * R, C.yA + 0.62 * Lr, -0.46 * R); C.rcv.add(k); }
      // barrel carrier: the foot's chain link straddles the barrel (two plates and a cross pin), and the robot arm's
      // clevis frame holds the inner barrel
      if (geos.chain) { const k = kitMesh(geos.chain, M.gun, 0.62 * R, 0.05, 0.4 * R); k.position.y = 0.02; C.bar.add(k); }
      if (geos.os4) { const k = kitMesh(geos.os4, M.brushed, 0.36 * R, 0.03, 0.3 * R); k.position.y = -0.012; C.tel.add(k); }
      // the charging handle on the bolt: the robot arm's ball-end rod
      if (geos.os9) { const k = kitMesh(geos.os9, M.chrome, 0.12 * R, 0.1 * Lr, 0.42 * R); k.position.set(0.1 * R, -0.07 * Lr, -0.05 * R); C.bolt.add(k); }
      // the forearm's end plate: knuckle brackets either side of the port; the hand's plate: a twin-plate knuckle
      if (geos.knuckle2) for (const z of [-1, 1]) { const k = kitMesh(geos.knuckle2, M.gun, 0.16 * R, 0.012, 0.22 * R); k.position.set(C.bx - 0.05 * R, 0.009, z * 0.5 * R); C.cap0.add(k); }
      if (geos.knucklePair) { const k = kitMesh(geos.knucklePair, M.gun, 0.6 * R, 0.01, 0.34 * R); k.position.set(0, -0.006, 0); C.hcap.add(k); }
    }
  };
  let value = 0, side = 'both';
  const api = {
    out,
    flaps,
    get value() { return value; },
    get side() { return side; },
    set(v, s) { value = Math.max(0, Math.min(1, v)); if (s) side = s; },
    // per side amount (also drives the shader cut)
    sideAmount(c) { const on = side === 'both' || (side === 'left' && c === 'l') || (side === 'right' && c === 'r'); return on ? value : 0; },
    addKit,
    // the wrist: fold the hand up on top of whatever pose this frame has (undone before the next frame's pose)
    pose() {
      const W = MECH.uCanW && MECH.uCanW.value;
      for (const c of ['l', 'r']) {
        const C = out[c]; if (!C) continue;
        const H = C.hd;
        if (C.qW) H.quaternion.copy(C.qB);   // still folded from a call this frame: start again from the pose
        C.qW = null;
        const w = wristAt(this.sideAmount(c), c);
        if (W) W.setComponent(c === 'l' ? 0 : 1, w > 0.002 ? 1 : 0);
        C.hcap.visible = w > 0.002;
        if (w <= 0.002) continue;
        C.qB.copy(H.quaternion);
        H.quaternion.multiply(qf.setFromAxisAngle(C.fold, WRIST_MAX * w));
        C.qW = H.quaternion.clone();
      }
    },
    // where the muzzle glows (world) and how bright, for the viewer's glow lights
    // a shot: where the muzzle is and which way it points (world), and the recoil (0..1) to put on the sleeves
    muzzle(c, p, d) { const C = out[c]; if (!C || this.sideAmount(c) < 0.95) return false; C.brake.updateWorldMatrix(true, false); C.brake.localToWorld(p.set(0, 0.026, 0)); d.set(0, 1, 0).transformDirection(C.brake.matrixWorld); return true; },
    kick(c, k) { if (out[c]) out[c].kick = k; },
    glowPoint(c, p) { const C = out[c]; if (!C || this.sideAmount(c) < 0.55) return 0; C.brake.getWorldPosition(p); return C.blue.emissiveIntensity; },
    // undo the fold right after the frame is drawn (called by the viewer), so no pose layer ever saves a folded hand
    unpose() {
      for (const C of Object.values(out)) if (C && C.qW) { C.hd.quaternion.copy(C.qB); C.qW = null; }
    },
    update() {
      const t = MECH.uMechT.value;
      for (const c of ['l', 'r']) {
        const v = this.sideAmount(c);
        const fa = flapAt(c, v); flaps.set(c, fa);
        const C = out[c]; if (C) { C.flapA = Math.max(0, fa); place(C, v, t); }
      }
    },
  };
  // size every ram from the travel it has to make over the whole deployment (in the pose the gun is first built in)
  const rams = []; for (const C of Object.values(out)) if (C) { for (const dm of C.dampers) rams.push(dm.ram); }
  sizeRams(rams, () => {
    for (let k = 0; k <= 50; k++) { const v = k / 50; for (const c of ['l', 'r']) { const fa = flapAt(c, v); flaps.set(c, fa); const C = out[c]; if (C) { C.flapA = Math.max(0, fa); C.G.updateWorldMatrix(true, true); place(C, v, 0); } } }
  });
  for (const c of ['l', 'r']) { flaps.set(c, -1); if (out[c]) place(out[c], 0, 0); }
  for (const r of rams) r.resetStats();
  for (const S of Object.values(seqOf)) S.resetStats();
  // the telescoping barrel: each sleeve must stay engaged in the one it slides from (driven by the bore pressure)
  for (const C of Object.values(out)) if (C) registerDrive({ name: `Cannon ${C.c === 'l' ? 'L' : 'R'} telescopic barrel (2 stages)`, kind: 'telescopic (internal pressure)', part: C.tel, drives: 'muzzle brake',
    check: () => { const e = C.engage; return { ok: e >= 0.004, msg: `min. engagement ${(e * 1000).toFixed(1)} mm` }; } });
  for (const C of Object.values(out)) if (C) registerDrive({ name: `Cannon ${C.c === 'l' ? 'L' : 'R'} barrel feed`, kind: 'motor → pinion → rack', part: C.pinionB, drives: 'barrel carrier',
    check: () => { const y = C.rackPos ?? C.yIn, ok = y >= C.rkY0 && y <= C.rkY1; return { ok, msg: `rack ${((C.rkY1 - C.rkY0) * 1000).toFixed(0)} mm, pinion at ${((y - C.rkY0) * 1000).toFixed(1)} mm` }; } });
  for (const C of Object.values(out)) if (C) registerDrive({ name: `Cannon ${C.c === 'l' ? 'L' : 'R'} iris shutter`, kind: 'motor → pinion → ring gear', part: C.iring, drives: '8 armour leaves (pin and slot)',
    check: () => ({ ok: true, msg: `reduction ${(C.ringR / C.pinR).toFixed(1)}:1` }) });
  return api;
}
