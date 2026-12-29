// Self-intersection audit: how far the skinned body surface of one part sinks into the collision capsules of
// another part (collide.js) in the pose being drawn. Every vertex keeps the overlap it already has in the rest
// pose ("slack"), and capsules of the part itself and its joint neighbours are skipped (a bent elbow or knee
// presses flesh together by nature); the floor is checked too (no vertex below the ground).
import * as THREE from 'three';
import { pushOut, updateColliders } from './collide.js';

// body part of a Genesis bone (dominant skin weight)
export function region(n) {
  const s = /^l[A-Z]/.test(n) ? 'l' : /^r[A-Z]/.test(n) ? 'r' : '';
  if (/Shldr/.test(n)) return s + 'UpperArm';
  if (/Forearm/.test(n)) return s + 'Forearm';
  if (/Hand|Carpal|Thumb|Index|Mid|Ring|Pinky/.test(n)) return s + 'Hand';
  if (/Thigh/.test(n)) return s + 'Thigh';
  if (/Shin/.test(n)) return s + 'Shin';
  if (/Foot|Metatarsal|Toe|Heel/.test(n)) return s + 'Foot';
  if (/neck/i.test(n)) return 'neck';
  if (/head|Eye|Brow|Lip|Jaw|Tongue|Cheek|Nose|Ear|Lid|Teeth|Mouth|Chin|Nasolabial|Squint|Forehead|Temple|Cranium|Center/i.test(n)) return 'head';
  return 'trunk';
}
// capsules a part may touch (itself and its joint neighbours)
const NEAR = {
  UpperArm: (s) => [s + 'UpperArm', s + 'Forearm', 'chest', 'neck'],
  Forearm: (s) => [s + 'Forearm', s + 'UpperArm'],
  Hand: (s) => [s + 'Forearm'],
  Thigh: (s) => [s + 'Thigh', s + 'Shin', 'pelvis', 'belly'],
  Shin: (s) => [s + 'Shin', s + 'Thigh'],
  Foot: (s) => [s + 'Shin'],
};
const NEAR_C = { trunk: ['pelvis', 'belly', 'chest', 'neck', 'lUpperArm', 'rUpperArm', 'lThigh', 'rThigh'], neck: ['neck', 'head', 'chest', 'belly', 'lUpperArm', 'rUpperArm'], head: ['head', 'neck', 'chest'] };

export function buildSelfHit(col, bodies, step = 2) {
  const caps = col.list, samples = [], v = new THREE.Vector3(), tmp = new THREE.Vector3();
  for (const o of bodies) {
    o.skeleton.update();
    const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
    for (let i = 0; i < si.count; i += step) {
      let bi = 0, bw = -1; for (let j = 0; j < 4; j++) { const w = sw.getComponent(i, j); if (w > bw) { bw = w; bi = si.getComponent(i, j); } }
      const r = region(o.skeleton.bones[bi].name);
      const m = /^([lr])(.*)$/.exec(r), near = m && NEAR[m[2]] ? NEAR[m[2]](m[1]) : NEAR_C[r] || [];
      const test = [];
      o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld);
      caps.forEach((C, ci) => { if (!near.includes(C.n)) test.push(ci, pushOut(C, v, 0, tmp)); });
      samples.push({ o, i, r, test });
    }
  }
  return { col, samples };
}

// worst overlap per pair (part -> capsule), in metres; floor: the lowest body point relative to the ground
export function selfHit(H, rig, tol = 0.006, groundY = 0) {
  updateColliders(H.col, rig);
  const caps = H.col.list, v = new THREE.Vector3(), tmp = new THREE.Vector3(), pairs = {};
  let low = Infinity, lowR = '';
  const seen = new Set();
  for (const s of H.samples) { if (!seen.has(s.o)) { s.o.skeleton.update(); seen.add(s.o); } }
  for (const s of H.samples) {
    s.o.getVertexPosition(s.i, v); v.applyMatrix4(s.o.matrixWorld);
    if (v.y < low) { low = v.y; lowR = s.r; }
    for (let k = 0; k < s.test.length; k += 2) {
      const d = pushOut(caps[s.test[k]], v, 0, tmp) - s.test[k + 1];
      if (d > tol) { const key = s.r + '>' + caps[s.test[k]].n; const p = pairs[key] || (pairs[key] = { d: 0, n: 0 }); p.n++; if (d > p.d) p.d = d; }
    }
  }
  const list = Object.entries(pairs).map(([k, p]) => ({ pair: k, cm: +(p.d * 100).toFixed(1), n: p.n })).sort((a, b) => b.cm - a.cm);
  return { worst: list.length ? list[0].cm : 0, pairs: list, floorCm: +((low - groundY) * 100).toFixed(1), lowest: lowR };
}
