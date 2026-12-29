// 駆動と干渉チェック (viewer only, not exported).
//
// 1. Ram: a hydraulic cylinder built from parts of FIXED length, a barrel and one or more telescoping stages ending in
//    the rod, sized from the pin-to-pin range it has to cover. Each stage keeps a minimum overlap with the one it
//    slides in: a gland at the mouth and a piston head at the tail, 8 % of the stage length each. A plain cylinder
//    reaches about 1.8 times its closed length. Past that it needs more stages: 2 stages reach about 2.4 times, and
//    3 stages about 2.9 times (as on a dump truck's telescopic ram). The drawing never stretches a part. If the motion
//    asks for more than the ram can give, the stages stop at their limit and the ram records a stroke fault.
// 2. DRIVES: every actuator registers what drives it and what it drives (the drive diagram), with a check of its own
//    limits.
// 3. runCheck: sweeps the whole-body deployment and reports three kinds of fault.
//    - Parts with no support: a part that touches nothing anchored to the body. The contact graph is built from the
//      parts' oriented boxes plus the skinned body and its skinned machine parts.
//    - Interference: two parts of different rigid bodies that move into each other during the sweep. Rigid bodies
//      are found from the motion itself: parts whose transforms change identically belong to one body. Pairs that
//      overlap at every sample are taken to be joints (a pin in its eye).
//    - Parts that enter another limb: a part pushes into skin weighted to bones other than the limb it is mounted on.
import * as THREE from 'three';
import { clevisEnd, port, orientEnd } from './mechHardware.js';

const UNIT = new THREE.CylinderGeometry(0.5, 0.5, 1, 16).translate(0, 0.5, 0);
const Y = new THREE.Vector3(0, 1, 0);
const G_FRAC = 0.08;
const _side = new THREE.Vector3();                 // gland / piston-head overlap, as a fraction of a stage's length

export const DRIVES = [];             // { name, kind, part, drives, check() -> { ok, msg } }
export function registerDrive(d) { DRIVES.push(d); return d; }

function setSpan(o, a, dir, len, r) {
  o.position.copy(a); o.quaternion.setFromUnitVectors(Y, dir); o.scale.set(r * 2, Math.max(1e-5, len), r * 2);
}

export class Ram {
  // name: shown in the report. parent: the Object3D the pins are given in. mats: { body, rod, ring }.
  // r: the barrel's radius. stages are sized by size() from the range of pin-to-pin lengths.
  constructor(name, parent, mats, r, drives) {
    this.name = name; this.parent = parent; this.mats = mats; this.r = r;
    this.meshes = []; this.n = 0; this.Ls = 0; this.Lmin = Infinity; this.Lmax = 0;
    this.seenMin = Infinity; this.seenMax = 0; this.faults = 0; this.worst = 0; this.L = 0;
    this.a = new THREE.Vector3(); this.b = new THREE.Vector3(); this.d = new THREE.Vector3();
    this.measuring = false; this.dir0 = null; this.axisW = 1e-4; this.pin = null; this.ends = []; this.ports = [];
    this.group = new THREE.Group(); this.group.name = 'Ram:' + name; parent.add(this.group);
    this.group.userData.drive = this;
    registerDrive({ name, kind: 'hydraulic cylinder', part: this.group, drives: drives || '', check: () => this.report() });
  }
  // stages from the range: the fewest that cover it; the stage length from the closed length
  size(Lmin, Lmax) {
    const mg = this.margin ?? 0.03; Lmin *= 1 - mg; Lmax *= 1 + mg;   // a margin for the pose of the body changing the pins
    this.Lmin = Lmin; this.Lmax = Lmax;
    let n = 1; while (n < 4 && Lmax / Lmin > (1 + (1 - G_FRAC) * n) / (1 + G_FRAC * n)) n++;
    this.n = n; this.Ls = Lmin / (1 + G_FRAC * n);
    for (const m of this.meshes) m.removeFromParent(); this.meshes = [];
    const { body, rod, ring } = this.mats;
    for (let k = 0; k <= n; k++) {
      const m = new THREE.Mesh(UNIT, k === 0 ? body : rod); m.name = `${this.name}/${k === 0 ? 'barrel' : k === n ? 'rod' : 'stage' + k}`;
      m.userData.ram = this; this.group.add(m); this.meshes.push(m);
    }
    // a gland ring at each stage's mouth
    for (let k = 0; k < n; k++) { const m = new THREE.Mesh(UNIT, ring || body); m.userData.ram = this; m.name = `${this.name}/gland${k}`; this.group.add(m); this.meshes.push(m); }
    // the pin ends: a fork on the fixed side round the barrel's eye, a rod end with a spherical bearing on the moving side;
    // each pin has a head and a circlip. Two hydraulic ports on the barrel, one at each end of the piston's travel.
    if (!this.pin) { const d0 = this.dir0 || Y; this.pin = new THREE.Vector3(1, 0, 0).cross(d0); if (this.pin.lengthSq() < 1e-6) this.pin.set(0, 0, 1).cross(d0); this.pin.normalize(); }
    for (const e of this.ends) e.removeFromParent(); for (const e of this.ports) e.removeFromParent();
    const hw = { body, rod, gun: body, brushed: ring || body, chrome: rod, rubber: this.mats.hose || body };
    this.ends = [clevisEnd(hw, { fork: true }), clevisEnd(hw, { ball: true })];
    this.ports = [port(hw), port(hw)];
    for (const o of [...this.ends, ...this.ports]) { o.traverse((x) => { if (x.isMesh) { x.userData.ram = this; x.name = `${this.name}/${x.name}`; this.meshes.push(x); } }); this.group.add(o); }
  }
  get stroke() { return this.n * (1 - 2 * G_FRAC) * this.Ls; }
  // pins A and B in the parent's frame
  place(A, B) {
    this.a.copy(A); this.b.copy(B);
    const L = this.d.subVectors(B, A).length(); this.L = L;
    if (this.measuring) {
      this.Lmin = Math.min(this.Lmin, L); this.Lmax = Math.max(this.Lmax, L);
      // the pins' axis: normal to the plane the ram swings in
      if (L > 1e-6) {
        const u = this.d.clone().divideScalar(L);
        if (!this.dir0) this.dir0 = u;
        else { const c = new THREE.Vector3().crossVectors(this.dir0, u), l = c.length(); if (l > this.axisW) { this.axisW = l; this.pin = c.divideScalar(l); } }
      }
      return;
    }
    if (!this.n) return;
    if (L > 1e-6) this.d.divideScalar(L); else this.d.copy(Y);
    this.seenMin = Math.min(this.seenMin, L); this.seenMax = Math.max(this.seenMax, L);
    // each stage takes an equal share of the extension, within its own limits
    const Ls = this.Ls, n = this.n, g = G_FRAC * Ls;
    const want = (L - Ls) / n, x = Math.min(Ls - g, Math.max(g, want));
    const miss = Math.abs(want - x) * n;
    if (miss > 1e-4) { this.faults++; this.worst = Math.max(this.worst, miss); }
    const p = new THREE.Vector3();
    for (let k = 0; k <= n; k++) {
      const r = this.r * (1 - 0.2 * k) * (k === n ? 0.85 : 1);
      p.copy(A).addScaledVector(this.d, k * x);
      setSpan(this.meshes[k], p, this.d, Ls, r);
      if (k < n) setSpan(this.meshes[n + 1 + k], p.clone().addScaledVector(this.d, Ls - 0.06 * Ls), this.d, 0.06 * Ls, r * 1.12);
    }
    // the rod's end lands on B when the motion is within the stroke
    const end = A.clone().addScaledVector(this.d, n * x + Ls);
    const [e0, e1] = this.ends, [p0, p1] = this.ports;
    e0.position.copy(A); orientEnd(e0, this.d, this.pin); e0.scale.setScalar(this.r);
    e1.position.copy(end); orientEnd(e1, this.d.clone().negate(), this.pin); e1.scale.setScalar(this.r * 0.8);
    // ports stand out of the barrel on the side away from the pin heads
    const side = _side.crossVectors(this.pin, this.d).normalize();
    for (const [pp, t] of [[p0, 0.16], [p1, 0.84]]) {
      pp.position.copy(A).addScaledVector(this.d, t * Ls).addScaledVector(side, this.r * 0.92);
      pp.quaternion.setFromUnitVectors(Y, side); pp.scale.setScalar(this.r);
    }
  }
  set visible(v) { this.group.visible = v; }
  resetStats() { this.seenMin = Infinity; this.seenMax = 0; this.faults = 0; this.worst = 0; }
  report() {
    const ok = this.faults === 0;
    const mm = (v) => (v * 1000).toFixed(1);
    return { ok, msg: `${this.n}-stage, stroke ${mm(this.stroke)} mm (used ${mm(this.seenMin)}–${mm(this.seenMax)} mm)` + (ok ? '' : ` / short by ${mm(this.worst)} mm`) };
  }
}

// a sweep that measures every ram's range, then sizes them (called once when a module is built)
export function sizeRams(rams, sweep) {
  for (const r of rams) { r.measuring = true; r.Lmin = Infinity; r.Lmax = 0; }
  sweep();
  for (const r of rams) { r.measuring = false; if (r.Lmax > 0) r.size(r.Lmin, r.Lmax); }
}

// ------------------------------------------------------------------ the checks
const _m = new THREE.Matrix4();
function obbOf(o) {
  const g = o.geometry; if (!g.boundingBox) g.computeBoundingBox();
  const bb = g.boundingBox, e = o.matrixWorld.elements;
  const c = bb.getCenter(new THREE.Vector3()).applyMatrix4(o.matrixWorld);
  const ax = [new THREE.Vector3(e[0], e[1], e[2]), new THREE.Vector3(e[4], e[5], e[6]), new THREE.Vector3(e[8], e[9], e[10])];
  const s = ax.map((a) => a.length());
  const h = [(bb.max.x - bb.min.x) / 2 * s[0], (bb.max.y - bb.min.y) / 2 * s[1], (bb.max.z - bb.min.z) / 2 * s[2]];
  ax.forEach((a, i) => a.divideScalar(s[i] || 1));
  const r = [0, 1, 2].map((i) => Math.abs(ax[0].getComponent(i)) * h[0] + Math.abs(ax[1].getComponent(i)) * h[1] + Math.abs(ax[2].getComponent(i)) * h[2]);
  return { c, ax, h, min: [c.x - r[0], c.y - r[1], c.z - r[2]], max: [c.x + r[0], c.y + r[1], c.z + r[2]], thin: 2 * Math.min(...h) };
}
// separating-axis test: the depth along the least-overlap axis (<= 0: apart by that much)
const _t = new THREE.Vector3(), _ax = new THREE.Vector3();
function depth(A, B) {
  _t.subVectors(B.c, A.c);
  let best = Infinity;
  const test = (L) => {
    const l = L.length(); if (l < 1e-8) return true; _ax.copy(L).divideScalar(l);
    const ra = A.h[0] * Math.abs(A.ax[0].dot(_ax)) + A.h[1] * Math.abs(A.ax[1].dot(_ax)) + A.h[2] * Math.abs(A.ax[2].dot(_ax));
    const rb = B.h[0] * Math.abs(B.ax[0].dot(_ax)) + B.h[1] * Math.abs(B.ax[1].dot(_ax)) + B.h[2] * Math.abs(B.ax[2].dot(_ax));
    const o = ra + rb - Math.abs(_t.dot(_ax)); if (o < best) best = o; return o > 0;
  };
  for (let i = 0; i < 3; i++) test(A.ax[i]);
  for (let i = 0; i < 3; i++) test(B.ax[i]);
  const cr = new THREE.Vector3();
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) test(cr.crossVectors(A.ax[i], B.ax[j]));
  return best;
}
// how deep the deepest vertex of mesh m is inside box B (<= 0: none inside)
const _w = new THREE.Vector3();
function vdepth(m, B) {
  const P = m.geometry.attributes.position, n = P.count, step = Math.max(1, Math.floor(n / 600));
  let best = -Infinity;
  for (let i = 0; i < n; i += step) {
    _w.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld).sub(B.c);
    let d = Infinity; for (let k = 0; k < 3; k++) d = Math.min(d, B.h[k] - Math.abs(_w.dot(B.ax[k])));
    if (d > best) best = d;
  }
  return best;
}
function inOBB(o, p, shrink) {
  _t.subVectors(p, o.c);
  for (let i = 0; i < 3; i++) if (Math.abs(_t.dot(o.ax[i])) > o.h[i] - shrink) return false;
  return true;
}
const _ws = new THREE.Vector3();
const shown = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
// stowed: hidden, or shrunk to (almost) nothing
const present = (o) => { if (!shown(o)) return false; const b = o.geometry.boundingBox, sc = o.getWorldScale(_ws); return Math.max((b.max.x - b.min.x) * Math.abs(sc.x), (b.max.y - b.min.y) * Math.abs(sc.y), (b.max.z - b.min.z) * Math.abs(sc.z)) > 0.0015; };
const GEO_JA = { Box: 'plate', Cylinder: 'cylinder', Torus: 'ring', Sphere: 'sphere', Extrude: 'profile plate', Lathe: 'turned part', Tube: 'tube', Buffer: 'CAD part' };
const labelOf = (o, root) => {
  let n = o.name; for (let q = o.parent; !n && q && q !== root.parent; q = q.parent) if (q !== root) n = q.name;
  const g = o.geometry.type.replace('Geometry', ''), m = [].concat(o.material)[0];
  const sz = o.geometry.boundingBox ? o.geometry.boundingBox.getSize(new THREE.Vector3()).multiply(o.getWorldScale(new THREE.Vector3())) : null;
  return `${root.name || 'root'} › ${n ? n + ' › ' : ''}${GEO_JA[g] || g}${m && m.name ? '(' + m.name.replace(/^Mech/, '') + ')' : ''}${sz ? ' ' + [sz.x, sz.y, sz.z].map((x) => (x * 1000).toFixed(0)).join('×') + 'mm' : ''}`;
};
// parts with holes or open sides: a box is not their shape, so their contacts are judged by their own vertices
const hollow = (g) => {
  const t = g.type, P = g.parameters || {};
  if (/Torus|Tube|Ring|Lathe/.test(t)) return true;
  if (t === 'SphereGeometry') return (P.phiLength !== undefined && P.phiLength < Math.PI * 2 - 1e-3) || (P.thetaLength !== undefined && P.thetaLength < Math.PI - 1e-3);
  if (t === 'CylinderGeometry') return !!P.openEnded;
  if (t === 'ExtrudeGeometry') return [].concat(P.shapes || []).some((sh) => sh.holes && sh.holes.length);
  return t === 'BufferGeometry';
};
const dominantBone = (sk, i) => { let b = 0, w = -1; for (let j = 0; j < 4; j++) { const ww = sk.geometry.attributes.skinWeight.getComponent(i, j); if (ww > w) { w = ww; b = sk.geometry.attributes.skinIndex.getComponent(i, j); } } return sk.skeleton.bones[b]; };

// opts: roots (machine groups), skins (SkinnedMeshes: the body and the skinned machine parts), body (the body skin,
// for the limb test), setU(u) (pose the deployment), us (samples), onProgress
export function runCheck(opts) {
  const { roots, skins, body, setU, us } = opts;
  const parts = [];
  for (const root of roots) root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.isPoints || !o.geometry || !o.geometry.attributes.position || o.userData.batch) return;   // merged draw copies (mechBatch.js): the originals are checked
    o.geometry.computeBoundingBox(); parts.push({ o, root, ram: o.userData.ram || null, sig: [], hollow: hollow(o.geometry), label: labelOf(o, root), mount: mountBone(root) });
  });
  const P = parts.length;
  const floating = new Map(), interf = new Map(), limb = new Map();
  const v = new THREE.Vector3();
  const base = new Map();   // the first visible relative transform of each part
  const dmin = new Map(), dmax = new Map();
  for (const u of us) {
    setU(u);
    for (const r of roots) r.updateWorldMatrix(true, true);
    // the anchor cloud: skinned body + skinned machine parts, hashed in 1 cm cells
    const cell = 0.01, H = new Map(), key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    for (const sk of skins) {
      if (!shown(sk)) continue;
      const n = sk.geometry.attributes.position.count, step = sk === body ? 2 : 1;
      for (let i = 0; i < n; i += step) {
        sk.getVertexPosition(i, v); sk.localToWorld(v);
        const k = key(v.x, v.y, v.z); let a = H.get(k); if (!a) H.set(k, (a = [])); a.push(v.x, v.y, v.z, sk === body ? i : -1);
      }
    }
    // the skeleton is the frame the inner works are bolted to: points along every bone (a 9 mm radius round them)
    if (body) for (const b of body.skeleton.bones) {
      const c = b.children.find((q) => q.isBone); if (!c) continue;
      const a = b.getWorldPosition(new THREE.Vector3()), e = c.getWorldPosition(new THREE.Vector3()), L = a.distanceTo(e);
      for (let t = 0; t <= L; t += 0.004) { v.lerpVectors(a, e, L ? t / L : 0); const k = key(v.x, v.y, v.z); let q = H.get(k); if (!q) H.set(k, (q = [])); q.push(v.x, v.y, v.z, -2); }
    }
    const near = (ob, shrink, fn) => {
      for (let x = Math.floor(ob.min[0] / cell); x <= Math.floor(ob.max[0] / cell); x++)
        for (let y = Math.floor(ob.min[1] / cell); y <= Math.floor(ob.max[1] / cell); y++)
          for (let z = Math.floor(ob.min[2] / cell); z <= Math.floor(ob.max[2] / cell); z++) {
            const a = H.get(`${x},${y},${z}`); if (!a) continue;
            for (let k = 0; k < a.length; k += 4) { v.set(a[k], a[k + 1], a[k + 2]); if (inOBB(ob, v, shrink) && fn(a[k + 3]) === false) return; }
          }
    };
    const live = [];
    for (let i = 0; i < P; i++) {
      const p = parts[i]; p.cur = null;
      if (!present(p.o)) continue;
      p.cur = obbOf(p.o); live.push(i);
      // the part's transform relative to its mount, for finding the rigid bodies
      _m.copy(p.root.parent ? p.root.parent.matrixWorld : new THREE.Matrix4()).invert().multiply(p.o.matrixWorld);
      if (!base.has(i)) base.set(i, _m.clone().invert());
      const rel = _m.clone().multiply(base.get(i));
      p.sig.push(rel.elements.map((e) => Math.round(e * 2000)).join(','));
    }
    // contact graph (0.8 mm tolerance) and anchors
    const ex = 0.0008, adj = new Map(), anchored = new Set();
    live.sort((a, b) => parts[a].cur.min[0] - parts[b].cur.min[0]);
    for (let s = 0; s < live.length; s++) {
      const A = parts[live[s]].cur;
      for (let t = s + 1; t < live.length; t++) {
        const B = parts[live[t]].cur; if (B.min[0] > A.max[0] + ex) break;
        if (B.min[1] > A.max[1] + ex || A.min[1] > B.max[1] + ex || B.min[2] > A.max[2] + ex || A.min[2] > B.max[2] + ex) continue;
        const dd = depth(A, B), ia = live[s], ib = live[t];
        if (dd > -ex) { (adj.get(ia) || adj.set(ia, []).get(ia)).push(ib); (adj.get(ib) || adj.set(ib, []).get(ib)).push(ia); }
        const kk = ia < ib ? ia + ':' + ib : ib + ':' + ia;
        // a hollow part (a ring, a plate with a hole, a CAD part) touches only where its own vertices are
        let de = dd;
        if (dd > 0 && (parts[ia].hollow || parts[ib].hollow)) de = Math.min(parts[ia].hollow ? vdepth(parts[ia].o, B) : dd, parts[ib].hollow ? vdepth(parts[ib].o, A) : dd);
        dmin.set(kk, Math.min(dmin.has(kk) ? dmin.get(kk) : Infinity, de));
        if (de > (dmax.has(kk) ? dmax.get(kk).d : -Infinity)) dmax.set(kk, { d: de, u });
      }
    }
    for (const i of live) {
      const p = parts[i];
      let hit = false;
      near({ ...p.cur, h: p.cur.h.map((h) => h + 0.0015) }, 0, (vi) => { if (vi !== -2) { hit = true; return false; } });
      if (!hit) near({ ...p.cur, h: p.cur.h.map((h) => h + 0.009) }, 0, (vi) => { if (vi === -2) { hit = true; return false; } });
      if (hit) anchored.add(i);
      // into another limb: body vertices of other bones, deep inside the part
      if (body && p.mount && !p.ram && !p.hollow && p.cur.thin > 0.002) {
        let cnt = 0;
        near(p.cur, 0.0008, (vi) => { if (vi < 0) return; const b = dominantBone(body, vi); if (!related(b, p.mount)) cnt++; });
        if (cnt >= 3) { const e = limb.get(i); if (!e || cnt > e.n) limb.set(i, { n: cnt, u }); }
      }
    }
    // components with no anchor: their parts float
    const seen = new Set();
    for (const i of live) {
      if (seen.has(i)) continue;
      const comp = [i], q = [i]; seen.add(i); let ok = false;
      while (q.length) { const j = q.pop(); if (anchored.has(j)) ok = true; for (const k of adj.get(j) || []) if (!seen.has(k)) { seen.add(k); comp.push(k); q.push(k); } }
      if (!ok) for (const j of comp) { const e = floating.get(j); if (e) e.us.push(u); else floating.set(j, { u, us: [u], n: comp.length }); }
    }
    if (opts.onProgress) opts.onProgress(u);
  }
  // interference: different rigid bodies, apart at some sample, deep in each other at another
  for (const [kk, mx] of dmax) {
    const [ia, ib] = kk.split(':').map(Number), A = parts[ia], B = parts[ib];
    if (A.ram || B.ram) continue;
    if (A.sig.join('|') === B.sig.join('|')) continue;               // the same rigid body
    if (dmin.get(kk) > 0.0002) continue;                              // always in contact: a joint
    const thr = Math.max(0.0015, 0.35 * Math.min(A.cur ? A.cur.thin : 1, B.cur ? B.cur.thin : 1));
    if (mx.d > thr) interf.set(kk, { a: A.label, b: B.label, d: mx.d, u: mx.u, ia, ib });
  }
  const rams = DRIVES.filter((d) => d.part && shown(d.part.parent || d.part)).map((d) => ({ name: d.name, kind: d.kind, drives: d.drives, ...d.check() }));
  return {
    parts: P,
    floating: [...floating].map(([i, e]) => ({ i, label: parts[i].label, u: e.u, us: e.us })),
    interference: [...interf.values()].sort((a, b) => b.d - a.d),
    limb: [...limb].map(([i, e]) => ({ i, label: parts[i].label, n: e.n, u: e.u })).sort((a, b) => b.n - a.n),
    drives: DRIVES.map((d) => ({ name: d.name, kind: d.kind, drives: d.drives, ...d.check() })),
    meshes: parts.map((p) => p.o),
    activeRams: rams.length,
  };
}
function mountBone(root) { for (let q = root.parent; q; q = q.parent) if (q.isBone) return q; return null; }
// the mount bone, its parent and its children (and the twist/bend pairs Genesis splits a limb into)
function related(b, m) {
  if (!b || !m) return true;
  for (let q = b; q; q = q.parent) if (q === m) return true;          // the limb's own skin, down to the fingers
  let q = m; for (let k = 0; k < 3 && q; k++, q = q.parent) if (q === b) return true;   // the joint it hangs from
  return !!(b.parent && b.parent === m.parent);
}

// colour the faults in the scene (and back)
const FLAG = {
  float: new THREE.MeshBasicMaterial({ color: 0xff2040 }),
  hit: new THREE.MeshBasicMaterial({ color: 0xffa000 }),
  limb: new THREE.MeshBasicMaterial({ color: 0xff00ff }),
  ram: new THREE.MeshBasicMaterial({ color: 0x20ff60 }),
  ramBad: new THREE.MeshBasicMaterial({ color: 0xff2040 }),
};
const saved = new Map();
export function showFaults(rep, on) {
  for (const [o, m] of saved) o.material = m; saved.clear();
  if (!on || !rep) return;
  const paint = (o, m) => { if (!saved.has(o)) saved.set(o, o.material); o.material = m; };
  for (const f of rep.floating) paint(rep.meshes[f.i], FLAG.float);
  for (const f of rep.interference) { paint(rep.meshes[f.ia], FLAG.hit); paint(rep.meshes[f.ib], FLAG.hit); }
  for (const f of rep.limb) paint(rep.meshes[f.i], FLAG.limb);
  for (const d of DRIVES) if (d.part) d.part.traverse((o) => { if (o.isMesh && !saved.has(o)) paint(o, d.check().ok ? FLAG.ram : FLAG.ramBad); });
}
