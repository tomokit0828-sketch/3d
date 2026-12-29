// The swarm of small machinery that rides on the skin (viewer only, not exported):
//  - every skin panel and arm shard that opens is carried out on its own articulated arm (base block, two links, knuckle,
//    a telescoping piston and a pad under the panel). The CPU knows exactly where each panel goes because the cell
//    layout and the per-cell hash below are the same integer hash and Voronoi the shader uses (mech.js: mih, mcell).
//  - thousands of small parts (blocks, bosses, gears) on the interior surface;
//  - hundreds of mini pistons spanning pairs of skin points: each end is skinned by its own vertex, so they stretch and
//    compress as the body bends, and a gear at one end turns with the piston's travel.
// Each item is placed in the rest pose of the body and moved by the blended bone matrices of one body vertex, exactly as
// the GPU skins that vertex. The body mesh is read, never changed.
import * as THREE from 'three';
import { cbox } from './mechHardware.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---- the shader's hash and cells, in JS
const f32 = Math.fround;
function mih(cx, cy, cz) {
  let x = (Math.imul(cx | 0, 1664525) + 1013904223) >>> 0;
  let y = (Math.imul(cy | 0, 1664525) + 1013904223) >>> 0;
  let z = (Math.imul(cz | 0, 1664525) + 1013904223) >>> 0;
  x = (x + Math.imul(y, z)) >>> 0; y = (y + Math.imul(z, x)) >>> 0; z = (z + Math.imul(x, y)) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0; y = (y ^ (y >>> 16)) >>> 0; z = (z ^ (z >>> 16)) >>> 0;
  x = (x + Math.imul(y, z)) >>> 0; y = (y + Math.imul(z, x)) >>> 0; z = (z + Math.imul(x, y)) >>> 0;
  return [f32(f32(x) / 4294967295), f32(f32(y) / 4294967295), f32(f32(z) / 4294967295)];
}
// out: [f1, f2, seedx, seedy, seedz]
function mcell(px, py, pz, box, out) {
  const ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz), fx = px - ix, fy = py - iy, fz = pz - iz;
  let f1 = 8, f2 = 8, sx = 0, sy = 0, sz = 0;
  const a = box ? 0.8 : 0.85, b = box ? 0.1 : 0.075;
  for (let z = -1; z <= 1; z++) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
    const h = mih(ix + x, iy + y, iz + z);
    const ox = h[0] * a + b, oy = h[1] * a + b, oz = h[2] * a + b;
    const rx = x + ox - fx, ry = y + oy - fy, rz = z + oz - fz;
    let d;
    if (box) { const ax = Math.abs(rx), ay = Math.abs(ry), az = Math.abs(rz); d = Math.max(ax, ay, az) + 0.35 * (ax + ay + az); }
    else d = rx * rx + ry * ry + rz * rz;
    if (d < f1) { f2 = f1; f1 = d; sx = ix + x + ox; sy = iy + y + oy; sz = iz + z + oz; } else if (d < f2) f2 = d;
  }
  if (!box) { f1 = Math.sqrt(f1); f2 = Math.sqrt(f2); }
  out[0] = f1; out[1] = f2; out[2] = sx; out[3] = sy; out[4] = sz;
  return out;
}
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const FINGER = /^[lr](Thumb|Index|Mid|Ring|Pinky|Carpal)/;
const v3 = () => new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);

export function buildSwarm(bodies, MECH, M, kit) {
  const meshes = bodies.filter((b) => !/Mouth/i.test([].concat(b.material)[0].name));
  const suit = meshes.find((b) => /Suit/.test(b.name)) || meshes[0];
  const root = new THREE.Group();
  root.name = 'MechSwarm'; root.userData.noExport = true;
  let top = suit; while (top.parent) top = top.parent;
  top.add(root);   // skinned positions come out in world space; the root sits at the scene origin

  // ---- per-mesh data
  const MD = meshes.map((m) => {
    const g = m.geometry;
    return { m, P: g.attributes.position, N: g.attributes.normal, A: g.attributes.mechArm, F: g.attributes.mechFace,
      SI: g.attributes.skinIndex, SW: g.attributes.skinWeight, bones: m.skeleton.bones };
  });
  const domBone = (d, i) => { let bw = -1, bi = 0; for (let k = 0; k < 4; k++) { const w = d.SW.getComponent(i, k); if (w > bw) { bw = w; bi = d.SI.getComponent(i, k); } } return bi; };
  const isFinger = (d, i) => FINGER.test(d.bones[domBone(d, i)].name);

  // ---- 1. panels: one representative vertex per opened cell (the vertex nearest the cell's seed)
  const cellOut = [0, 0, 0, 0, 0];
  const panels = [];
  MD.forEach((d, mi) => {
    const best = new Map();
    const n = d.P.count;
    for (let i = 0; i < n; i++) {
      if (d.F && d.F.getX(i) > 0.5) continue;
      const x = d.P.getX(i), y = d.P.getY(i), z = d.P.getZ(i), sx = x < 0 ? -1 : 1, ax = Math.abs(x);
      const sc = y > 1.45 ? 9 : 7.5;
      mcell(ax * sc, y * sc, z * sc, false, cellOut);
      let k = 'B' + sx + ',' + Math.floor(cellOut[2]) + ',' + Math.floor(cellOut[3]) + ',' + Math.floor(cellOut[4]);
      let e = best.get(k);
      if (!e) best.set(k, e = { kind: 0, mi, vi: i, f1: cellOut[0], cnt: 0, sc, seed: [cellOut[2], cellOut[3], cellOut[4]] });
      e.cnt++; if (cellOut[0] < e.f1) { e.f1 = cellOut[0]; e.vi = i; }
      if (d.A && d.A.getX(i) > 0.05) {
        mcell(ax * 18, y * 18, z * 18, true, cellOut);
        k = 'A' + sx + ',' + Math.floor(cellOut[2]) + ',' + Math.floor(cellOut[3]) + ',' + Math.floor(cellOut[4]);
        e = best.get(k);
        if (!e) best.set(k, e = { kind: 1, mi, vi: i, f1: cellOut[0], cnt: 0, sc: 18, seed: [cellOut[2], cellOut[3], cellOut[4]] });
        e.cnt++; if (cellOut[0] < e.f1) { e.f1 = cellOut[0]; e.vi = i; }
      }
    }
    for (const e of best.values()) {
      if (e.cnt < 3) continue;                                   // slivers at the cell edges have no room for an arm
      const ix = Math.floor(e.seed[0]), iy = Math.floor(e.seed[1]), iz = Math.floor(e.seed[2]);
      e.h = e.kind ? mih(ix + 7, iy + 3, iz + 2) : mih(ix + 4, iy + 1, iz + 9);
      if (e.kind === 1 && d.A.getX(e.vi) < 0.15) continue;
      if (e.kind === 0) { const y = d.P.getY(e.vi), ax = Math.abs(d.P.getX(e.vi)); if (d.P.getZ(e.vi) < 0 && y > 0.95 && y < 1.44 && ax < 0.03) continue; }
      panels.push(e);
    }
  });

  // ---- 2. greebles: picked by a hash of the mirrored, quantised rest position so both sides match
  const greebles = [];
  const pistons = [];
  {
    const cand = [];
    MD.forEach((d, mi) => {
      for (let i = 0; i < d.P.count; i++) {
        if (d.F && d.F.getX(i) > 0.02) continue;
        const x = d.P.getX(i), y = d.P.getY(i), z = d.P.getZ(i);
        const q = Math.floor(Math.abs(x) * 160), r = Math.floor(y * 160), s = Math.floor(z * 160);
        const h = mih(q + 11, r + 5, s + 3);
        if (h[0] < 0.1) cand.push({ mi, vi: i, h });
      }
    });
    // thin the picks: one per 6 mm voxel (mirrored), so the parts do not pile up where the mesh is dense
    const seen = new Set();
    for (const c of cand) {
      const d = MD[c.mi], x = d.P.getX(c.vi), y = d.P.getY(c.vi), z = d.P.getZ(c.vi);
      const k = (x < 0 ? '-' : '+') + Math.floor(Math.abs(x) / 0.0045) + ',' + Math.floor(y / 0.0045) + ',' + Math.floor(z / 0.0045);
      if (seen.has(k)) continue; seen.add(k);
      const fin = isFinger(d, c.vi);
      if (fin && c.h[1] > 0.3) continue;
      // interior windows (mech.js IN_FRAG_START): a part never floats over a hole
      const ax = Math.abs(x);
      mcell(ax * 7, y * 7, z * 7, false, cellOut);
      const wh = mih(Math.floor(cellOut[2]) + 9, Math.floor(cellOut[3]) + 2, Math.floor(cellOut[4]) + 5)[0];
      const win = y < 1.42 && cellOut[1] - cellOut[0] > 0.12 ? wh : 2;
      greebles.push({ mi: c.mi, vi: c.vi, h: c.h, win, fin, type: c.h[1] < 0.42 ? 0 : c.h[1] < 0.66 ? 1 : c.h[1] < 0.84 ? 2 : 3 });
    }
    // ---- 3. linked mini pistons: pairs 25-60 mm apart, similar normals, preferably across two bones (so they work)
    const grid = new Map(), G = 0.03;
    const gk = (x, y, z) => Math.floor(x / G) + ',' + Math.floor(y / G) + ',' + Math.floor(z / G);
    const pts = [];
    MD.forEach((d, mi) => {
      for (let i = 0; i < d.P.count; i++) {
        if (d.F && d.F.getX(i) > 0.02) continue;
        const x = d.P.getX(i), y = d.P.getY(i), z = d.P.getZ(i);
        const h = mih(Math.floor(Math.abs(x) * 120) + 21, Math.floor(y * 120) + 8, Math.floor(z * 120) + 1);
        if (h[0] > 0.08) continue;
        if (isFinger(d, i)) continue;
        const p = { mi, vi: i, p: new THREE.Vector3(x, y, z), n: new THREE.Vector3(d.N.getX(i), d.N.getY(i), d.N.getZ(i)).normalize(), b: domBone(d, i), h };
        pts.push(p);
        const k = gk(x, y, z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(p);
      }
    });
    const used = new Set(), dv = v3();
    for (const a of pts) {
      if (used.has(a)) continue;
      let best = null, bs = -1;
      const cx = Math.floor(a.p.x / G), cy = Math.floor(a.p.y / G), cz = Math.floor(a.p.z / G);
      for (let z = -2; z <= 2; z++) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
        const L = grid.get((cx + x) + ',' + (cy + y) + ',' + (cz + z)); if (!L) continue;
        for (const b of L) {
          if (b === a || used.has(b) || b.mi !== a.mi) continue;
          dv.subVectors(b.p, a.p); const l = dv.length();
          if (l < 0.025 || l > 0.06) continue;
          if (a.n.dot(b.n) < 0.82) continue;
          if (dv.dot(a.n) > 0.0015 || -dv.dot(b.n) > 0.0015) continue;   // the chord stays under the skin
          if (Math.sign(a.p.x) !== Math.sign(b.p.x) && Math.abs(a.p.x) > 0.004) continue;
          const s = (a.b !== b.b ? 1 : 0) + 1 - Math.abs(l - 0.04) * 20 + b.h[1] * 0.1;
          if (s > bs) { bs = s; best = b; }
        }
      }
      if (!best) continue;
      used.add(a); used.add(best);
      pistons.push({ a, b: best, L0: a.p.distanceTo(best.p), gear: a.h[2] < 0.45, gr: 0.0045 + 0.002 * a.h[1] });
    }
  }

  // ---- geometry and instanced meshes
  const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 10).translate(0, 0.5, 0);
  const unitBox = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const unitBoss = mergeGeometries([new THREE.CylinderGeometry(0.5, 0.5, 0.6, 12).translate(0, 0.3, 0), new THREE.CylinderGeometry(0.28, 0.28, 0.4, 8).translate(0, 0.8, 0)]);
  const gearParts = [new THREE.CylinderGeometry(0.42, 0.42, 1, 16).translate(0, 0.5, 0), new THREE.CylinderGeometry(0.14, 0.14, 1.5, 8).translate(0, 0.5, 0)];
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; gearParts.push(new THREE.BoxGeometry(0.14, 1, 0.14).rotateY(-a).translate(Math.cos(a) * 0.46, 0.5, Math.sin(a) * 0.46)); }
  const unitGear = mergeGeometries(gearParts);
  const unitRing = new THREE.TorusGeometry(0.5, 0.16, 6, 16).rotateX(Math.PI / 2);
  const unitBall = new THREE.SphereGeometry(0.5, 10, 8);
  const unitPad = new THREE.CylinderGeometry(0.5, 0.42, 1, 8).translate(0, 0.5, 0);
  const IM = (geo, mat, n, name) => {
    const o = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
    o.name = 'MechSwarm_' + name; o.frustumCulled = false; o.userData.noExport = true;
    o.instanceMatrix.setUsage(THREE.DynamicDrawUsage); o.count = n; root.add(o);
    return o;
  };
  const NP = panels.length, NG = greebles.length, NS = pistons.length;
  // darker, satin finishes than the big mechanism: thousands of small parts in polished chrome would flare under bloom.
  // Black gunmetal, satin steel, a bronze-gold trim and red hydraulic hoses.
  const SM = {
    dark: new THREE.MeshStandardMaterial({ name: 'SwarmGunmetal', color: 0x1b1d21, metalness: 0.9, roughness: 0.42 }),
    satin: new THREE.MeshStandardMaterial({ name: 'SwarmSatinSteel', color: 0x6c727b, metalness: 1, roughness: 0.38 }),
    rod: new THREE.MeshStandardMaterial({ name: 'SwarmRod', color: 0x8d939c, metalness: 1, roughness: 0.3 }),
    gold: new THREE.MeshStandardMaterial({ name: 'SwarmBronzeGold', color: 0x9c7634, metalness: 1, roughness: 0.36 }),
    hose: new THREE.MeshStandardMaterial({ name: 'SwarmHose', color: 0x8e1710, metalness: 0.35, roughness: 0.45 }),
  };
  const I = {
    pBase: IM(unitBox, SM.dark, NP, 'panelBase'), pPivot: IM(unitBall, SM.gold, NP * 2, 'panelPivot'),
    pLink1: IM(unitBox, SM.dark, NP, 'panelLink1'), pLink2: IM(unitBox, SM.satin, NP, 'panelLink2'),
    pBarrel: IM(unitCyl, SM.dark, NP, 'panelBarrel'), pMid: IM(unitCyl, SM.rod, NP, 'panelMidStage'), pRod: IM(unitCyl, SM.rod, NP, 'panelRod'),
    pRing: IM(unitRing, SM.gold, NP, 'panelRing'), pPad: IM(unitPad, SM.dark, NP, 'panelPad'),
    gBox: IM(unitBox, SM.dark, NG, 'greebleBlock'), gBox2: IM(unitBox, SM.satin, NG, 'greebleBlock2'),
    gBoss: IM(unitBoss, SM.gold, NG, 'greebleBoss'), gGear: IM(unitGear, SM.satin, NG, 'greebleGear'),
    sBarrel: IM(unitCyl, SM.dark, NS, 'pistonBarrel'), sRod: IM(unitCyl, SM.rod, NS, 'pistonRod'),
    sEnd: IM(unitBall, SM.gold, NS * 2, 'pistonEnd'), sRing: IM(unitRing, M.glow, NS, 'pistonRing'),
    sGear: IM(unitGear, SM.satin, NS, 'pistonGear'), sHose: IM(unitCyl, SM.hose, NS, 'pistonHose'),
  };
  // small parts: with the part library (mechKit: real parts from the supplied industrial-arm CAD, Mechanism.obj) the
  // blocks become base plates, clevis frames, fork links, ball-end rods, perforated links, double forks and turntable
  // discs, chosen per spot; the library is re-oriented so its long axis runs along the limb and it sits on the surface
  const gMesh = [I.gBox, I.gBox2, I.gBoss, I.gGear];
  const hsh = (i, k) => (Math.imul(i + k * 7919, 2654435761) >>> 0) / 4294967296;
  const kitL = kit ? [['os1', 'os3', 'os8', 'os9'], ['os2', 'os4', 'os7', 'os10']].map((L) => L.filter((n) => kit[n])) : null;
  const kitBase = [4, 4 + (kitL ? kitL[0].length : 0)];
  if (kitL && kitL[0].length && kitL[1].length) {
    const perm = new THREE.Matrix4().set(0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1);
    kitL.forEach((L, t) => L.forEach((n) => {
      const g = kit[n].clone().applyMatrix4(perm); g.computeBoundingBox(); g.translate(0, -g.boundingBox.min.y, 0);
      gMesh.push(IM(g, t ? SM.satin : SM.dark, NG, 'greeble_' + n));
    }));
    I.gBox.removeFromParent(); I.gBox2.removeFromParent();
  }
  greebles.forEach((g, i) => { g.m = g.type; if (gMesh.length > 4 && g.type < 2) g.m = kitBase[g.type] + Math.floor(hsh(i, 5) * kitL[g.type].length); });
  const gCount = gMesh.map(() => 0);
  const gSlot = greebles.map((g) => gCount[g.m]++);
  gMesh.forEach((o, t) => { o.count = gCount[t]; });
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  console.info(`mech swarm: ${NP} panel arms, ${NG} parts, ${NS} linked pistons`);

  // ---- skinning on the CPU: matrix of one vertex = bindInv * sum(w * boneMatrix) * bind, then into root space
  const pre = MD.map(() => new THREE.Matrix4());
  const preId = MD.map(() => true);
  const tmpInv = new THREE.Matrix4();
  const skinCache = new Map();
  const skinMat = (mi, vi) => {
    const key = mi * 1e7 + vi; let o = skinCache.get(key);
    if (o && o.f === frame) return o.m;
    const d = MD[mi];
    if (!o) {
      skinCache.set(key, o = { m: new THREE.Matrix4(), f: -1, w: [], b: [] });
      for (let k = 0; k < 4; k++) { const w = d.SW.getComponent(vi, k); if (w) { o.w.push(w); o.b.push(d.SI.getComponent(vi, k) * 16); } }
    }
    o.f = frame;
    const bm = d.m.skeleton.boneMatrices, e = o.m.elements;
    e.fill(0);
    for (let k = 0; k < o.w.length; k++) {
      const w = o.w[k], b = o.b[k];
      for (let j = 0; j < 16; j++) e[j] += w * bm[b + j];
    }
    if (!d.bindId) o.m.multiply(d.m.bindMatrix);   // = world position of the vertex (attached bind mode)
    if (!preId[mi]) o.m.premultiply(pre[mi]);
    return o.m;
  };
  MD.forEach((d) => { d.bindId = d.m.bindMatrix.equals(new THREE.Matrix4()); });
  let frame = 0;

  // ---- helpers to write an instance
  const mA = new THREE.Matrix4(), qA = new THREE.Quaternion(), sA = v3(), dA = v3();
  // while the open amounts hold still, each rigid part is just (its vertex's skin matrix) x (a fixed local matrix):
  // the slow pass records those pairs and later frames replay them
  let rec = null; const recs = [];
  const put = (im, i, S, local) => {
    mA.multiplyMatrices(S, local); mA.toArray(im.instanceMatrix.array, i * 16);
    if (rec) rec.push(im, i, S, local.clone());
  };
  const replay = () => {
    for (let k = 0; k < recs.length; k += 4) { mA.multiplyMatrices(recs[k + 2], recs[k + 3]); mA.toArray(recs[k].instanceMatrix.array, recs[k + 1] * 16); }
  };
  const hide = (im, i) => ZERO.toArray(im.instanceMatrix.array, i * 16);
  const loc = new THREE.Matrix4();
  const _xa = v3(), _want = v3(), _cr = v3(), _qr = new THREE.Quaternion();
  const T = [v3(), v3(), v3(), v3(), v3(), v3()];   // scratch points
  // segment from a to b (unit geometry along +Y from the origin), thickness tx, tz
  const seg = (a, b, tx, tz, up) => {
    dA.subVectors(b, a); const L = dA.length();
    if (L < 1e-6) return loc.makeScale(0, 0, 0);
    dA.divideScalar(L);
    qA.setFromUnitVectors(Y, dA);
    if (up) { // roll so the box's X follows up x dir (keeps flat links flat)
      _xa.set(1, 0, 0).applyQuaternion(qA); _want.crossVectors(dA, up);
      if (_want.lengthSq() > 1e-8) { _want.normalize(); const ang = Math.atan2(_cr.crossVectors(_xa, _want).dot(dA), _xa.dot(_want)); qA.premultiply(_qr.setFromAxisAngle(dA, ang)); }
    }
    return loc.compose(a, qA, sA.set(tx, L, tz));
  };
  const at = (p, n, s, sy, ang) => {
    qA.setFromUnitVectors(Y, n);
    if (ang) qA.multiply(_qr.setFromAxisAngle(Y, ang));
    return loc.compose(p, qA, sA.set(s, sy, s));
  };

  // ---- panel displacement, the same as the vertex shader (mech.js SKIN_BEGIN), in mirrored rest space
  const armOpen = (ma, h) => {
    if (ma[0] <= 0) return 0;
    const u = MECH.uArm.value * (ma[2] > 0 ? MECH.uArmSide.value.x : MECH.uArmSide.value.y);
    const s = (1 - ma[1]) * 0.5 + h * 0.3;
    return sm(s, s + 0.2, u) * ma[0];
  };
  const bodyOpen = (sr, h) => {
    const dx = sr[0] * 0.9, dy = sr[1] - 1.2, dz = sr[2] * 1.6;
    const s = 0.42 * Math.min(1, Math.sqrt(dx * dx + dy * dy + dz * dz) / 0.9) + 0.3 * h;
    return sm(s, s + 0.28, MECH.uMech.value);
  };
  // displaced position of vertex (mirrored space) given its open amounts; writes into out, returns out
  const mp = v3(), mn = v3(), hd = v3(), tq = v3();
  const vertData = (d, vi) => {
    const x = d.P.getX(vi), sx = x < 0 ? -1 : 1;
    mp.set(Math.abs(x), d.P.getY(vi), d.P.getZ(vi));
    mn.set(d.N.getX(vi) * sx, d.N.getY(vi), d.N.getZ(vi)).normalize();
    return sx;
  };
  const cellInfo = new Map();   // vertex -> its two cells' data (arm shard, body panel)
  const infoOf = (mi, vi) => {
    const key = mi * 1e7 + vi; let o = cellInfo.get(key); if (o) return o;
    const d = MD[mi]; vertData(d, vi);
    o = { ma: d.A ? [d.A.getX(vi), d.A.getY(vi), d.A.getZ(vi)] : [0, 0, 0] };
    if (o.ma[0] > 0) {
      mcell(mp.x * 18, mp.y * 18, mp.z * 18, true, cellOut);
      o.ah = mih(Math.floor(cellOut[2]) + 7, Math.floor(cellOut[3]) + 3, Math.floor(cellOut[4]) + 2);
      o.asr = [cellOut[2] / 18, cellOut[3] / 18, cellOut[4] / 18];
    }
    const sc = mp.y > 1.45 ? 9 : 7.5;
    mcell(mp.x * sc, mp.y * sc, mp.z * sc, false, cellOut);
    o.bh = mih(Math.floor(cellOut[2]) + 4, Math.floor(cellOut[3]) + 1, Math.floor(cellOut[4]) + 9);
    o.bsr = [cellOut[2] / sc, cellOut[3] / sc, cellOut[4] / sc]; o.sc = sc;
    cellInfo.set(key, o); return o;
  };
  // full skin displacement of a vertex (arm shards, then body panels); opA/opB override the open amounts when given
  const displaced = (mi, vi, out, opA, opB) => {
    const d = MD[mi], o = infoOf(mi, vi); vertData(d, vi);
    out.copy(mp);
    // hand and fingers keep their panels small and close (mech.js mHand / mFing)
    const hx = mp.x - 0.435, hy = mp.y - 1.006, along = hx * 0.687 - hy * 0.727, perp = Math.abs(hx * 0.727 + hy * 0.687);
    const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const mHand = ss(-0.005, 0.03, along) * (1 - ss(0.07, 0.1, perp)), mFing = ss(0.04, 0.07, along) * mHand;
    if (o.ah) {
      const op = (opA ?? (MECH.uArm.value > 0 ? armOpen(o.ma, o.ah[0]) : 0)) * (1 - 0.75 * mHand - 0.2 * mFing);
      if (op > 0) {
        const k = op * (0.06 + 0.06 * o.ah[2]);
        out.x += (o.asr[0] - out.x) * k; out.y += (o.asr[1] - out.y) * k; out.z += (o.asr[2] - out.z) * k;
        out.addScaledVector(mn, op * (0.012 + 0.012 * o.ah[1]));
      }
    }
    const op = (opB ?? (MECH.uMech.value > 0 ? bodyOpen(o.bsr, o.bh[0]) : 0)) * (1 - 0.7 * mHand - 0.3 * mFing);
    if (op > 0) {
      tq.set(o.bh[0] - 0.5 + 1e-3, o.bh[1] - 0.5 + 1e-3, o.bh[2] - 0.5 + 1e-3).normalize();
      hd.crossVectors(mn, tq).normalize();
      const lever = Math.max(0, (mp.x - o.bsr[0]) * hd.x + (mp.y - o.bsr[1]) * hd.y + (mp.z - o.bsr[2]) * hd.z + 0.45 / o.sc);
      out.addScaledVector(mn, op * (0.003 + Math.min(lever, 1 + (0.01 - 1) * mHand) * (0.07 + 0.05 * o.bh[2]) + (0.008 + (0.002 - 0.008) * mHand) * (0.6 + 0.4 * o.bh[2])));
      out.addScaledVector(hd, op * 0.002);
    }
    return out;
  };
  // depth of the interior surface under a vertex (mech.js IN_BEGIN)
  const innerDepth = (o) => {
    const u = o.ma[0] > 0 ? MECH.uArm.value * (o.ma[2] > 0 ? MECH.uArmSide.value.x : MECH.uArmSide.value.y) * o.ma[0] : 0;
    return 0.011 + (u > 0.001 ? 0.012 * o.ma[0] : 0);
  };

  // panel arm reach (fully open), for the link lengths
  const tip = v3(), base = v3(), elb = v3(), bend = v3(), Dv = v3(), pm = v3(), pn = v3();
  for (const p of panels) {
    const d = MD[p.mi]; displaced(p.mi, p.vi, tip, p.kind ? 1 : 0, p.kind ? 0 : 1);
    vertData(d, p.vi);
    const depth = p.kind ? 0.026 : 0.016;
    base.copy(mp).addScaledVector(mn, -depth);
    p.reach = tip.distanceTo(base) + 0.004;
    p.l = 0.56 * p.reach;
    p.s = p.kind ? 0.62 : 1;
    // bend direction: body panels fold toward their hinge, shards to a fixed tangent from their hash
    tq.set(p.h[0] - 0.5 + 1e-3, p.h[1] - 0.5 + 1e-3, p.h[2] - 0.5 + 1e-3).normalize();
    p.bend = v3().crossVectors(mn, tq).normalize();
    if (!p.kind) p.bend.negate();
  }

  const mir = (v, sx) => { v.x *= sx; return v; };
  const tmpU = v3();
  const updatePanels = () => {
    const um = MECH.uMech.value, ua = MECH.uArm.value;
    panels.forEach((p, i) => {
      const d = MD[p.mi], o = infoOf(p.mi, p.vi);
      const op = p.kind ? (ua > 0 ? armOpen(o.ma, o.ah[0]) : 0) : (um > 0 ? bodyOpen(o.bsr, o.bh[0]) : 0);
      if (op < 0.02) { for (const im of [I.pBase, I.pLink1, I.pLink2, I.pBarrel, I.pMid, I.pRod, I.pRing, I.pPad]) hide(im, i); hide(I.pPivot, 2 * i); hide(I.pPivot, 2 * i + 1); return; }
      const sx = vertData(d, p.vi);
      pn.copy(mn);
      displaced(p.mi, p.vi, tip, undefined, undefined).addScaledVector(pn, -0.0025 * p.s);
      const depth = innerDepth(o) + (p.kind ? 0.003 : 0.005);
      base.copy(mp).addScaledVector(pn, -depth);
      // two-link IK: elbow on the bend side, links of fixed length
      Dv.subVectors(tip, base); let dl = Dv.length();
      const l = p.l; if (dl > 2 * l * 0.999) { Dv.multiplyScalar(2 * l * 0.999 / dl); tip.copy(base).add(Dv); dl = 2 * l * 0.999; }
      const dn = T[4].copy(Dv).divideScalar(Math.max(dl, 1e-6));
      bend.copy(p.bend).addScaledVector(dn, -p.bend.dot(dn));
      if (bend.lengthSq() < 1e-8) bend.crossVectors(dn, pn); bend.normalize();
      const hgt = Math.sqrt(Math.max(0, l * l - dl * dl / 4));
      elb.copy(base).addScaledVector(Dv, 0.5).addScaledVector(bend, hgt);
      // back to the real side, then skin by the panel's own vertex
      mir(tip, sx); mir(base, sx); mir(elb, sx); mir(pn, sx); mir(tmpU.copy(bend), sx);
      const S = skinMat(p.mi, p.vi), s = p.s;
      put(I.pBase, i, S, at(T[0].copy(base).addScaledVector(pn, -0.002 * s), pn, 0.008 * s, 0.004 * s));
      put(I.pPivot, 2 * i, S, at(T[0].copy(base).addScaledVector(pn, 0.002 * s), pn, 0.005 * s, 0.005 * s));
      put(I.pPivot, 2 * i + 1, S, at(elb, pn, 0.0048 * s, 0.0048 * s));
      put(I.pLink1, i, S, seg(base, elb, 0.0034 * s, 0.002 * s, tmpU));
      put(I.pLink2, i, S, seg(elb, tip, 0.003 * s, 0.0018 * s, tmpU));
      // piston: barrel from the base block, rod from the middle of the outer link; it telescopes as the arm unfolds
      const A = T[1].copy(base).addScaledVector(pn, 0.003 * s).addScaledVector(tmpU, -0.003 * s), B = pm.copy(elb).lerp(tip, 0.55);
      // two-stage telescopic piston of fixed parts (barrel, middle stage, rod; nothing stretches). Over the unfolding
      // its pin-to-pin length runs from 0.58 to 1.22 link lengths (measured), a ratio of 2.1: one stage gives at most
      // 1.78, two give 2.45. Stage length Ls = 0.485 l, each stage out by e = (L - Ls) / 2, kept in [0.08, 0.92] Ls.
      const L = A.distanceTo(B), Ls = 0.485 * p.l, e = (L - Ls) / 2;
      armStroke.n++; if (e < 0.08 * Ls || e > 0.92 * Ls) { armStroke.bad++; armStroke.worst = Math.max(armStroke.worst, e < 0.08 * Ls ? 0.08 * Ls - e : e - 0.92 * Ls); }
      const dir = T[2].subVectors(B, A).divideScalar(Math.max(L, 1e-6));
      put(I.pBarrel, i, S, seg(A, T[3].copy(A).addScaledVector(dir, Ls), 0.0034 * s, 0.0034 * s));
      put(I.pMid, i, S, seg(T[4].copy(A).addScaledVector(dir, e), T[3].copy(A).addScaledVector(dir, e + Ls), 0.0025 * s, 0.0025 * s));
      put(I.pRod, i, S, seg(B, T[3].copy(B).addScaledVector(dir, -Ls), 0.0016 * s, 0.0016 * s));
      qA.setFromUnitVectors(Y, dir); put(I.pRing, i, S, loc.compose(T[3].copy(A).addScaledVector(dir, Ls), qA, sA.set(0.0042 * s, 0.0042 * s, 0.0042 * s)));
      put(I.pPad, i, S, at(tip, pn, 0.009 * s, 0.0016 * s));
    });
    for (const k of ['pBase', 'pPivot', 'pLink1', 'pLink2', 'pBarrel', 'pMid', 'pRod', 'pRing', 'pPad']) I[k].instanceMatrix.needsUpdate = true;
  };

  // greebles: rest frame (tangent follows the limb), size from the hash
  const gRest = greebles.map((g) => {
    const d = MD[g.mi]; const sx = vertData(d, g.vi);
    const t = v3().copy(Y).addScaledVector(mn, -mn.y); if (t.lengthSq() < 1e-6) t.set(1, 0, 0).addScaledVector(mn, -mn.x); t.normalize();
    const h = g.h, sz = g.fin ? 0.45 : 1;
    return { sx, n: mn.clone(), p: mp.clone(), t, w: (0.003 + 0.005 * h[2]) * sz, len: (0.004 + 0.009 * h[0] / 0.2) * sz, hgt: (0.0015 + 0.003 * h[2]) * sz, qr: new THREE.Quaternion().setFromAxisAngle(Y, Math.floor(h[2] * 4) * Math.PI / 8) };
  });
  const gq = new THREE.Quaternion(), gm = new THREE.Matrix4(), xb = v3(), zb = v3(), gp = v3(), gn = v3();
  // detail level: 0 light (1/2 of the small parts, 1/3 of the pistons), 1 standard (3/4, 2/3), 2 max (all)
  const rnd = (i, k) => (Math.imul(i + k * 7919, 2654435761) >>> 0) / 4294967296;
  let actG = greebles.map((_, i) => i), actS = pistons.map((_, i) => i), detail = 2;
  const setDetail = (lv) => {
    detail = lv;
    const keepG = [0.5, 0.75, 1][lv], keepS = [1 / 3, 2 / 3, 1][lv];
    // a stable, spatially even subset: by the hash the part already has
    actG = []; greebles.forEach((g, i) => { if (lv === 2 || rnd(i, 1) < keepG) actG.push(i); else hide(gMesh[g.m], gSlot[i]); });
    actS = []; pistons.forEach((s, i) => { if (lv === 2 || rnd(i, 2) < keepS) actS.push(i); else { for (const k of ['sBarrel', 'sRod', 'sRing', 'sGear', 'sHose']) hide(I[k], i); hide(I.sEnd, 2 * i); hide(I.sEnd, 2 * i + 1); } });
    for (const o of all) o.instanceMatrix.needsUpdate = true;
  };
  const updateGreebles = () => {
    const um = MECH.uMech.value, win = 0.45 * sm(0.35, 0.8, um);
    actG.forEach((i) => { const g = greebles[i];
      const im = gMesh[g.m], slot = gSlot[i], o = infoOf(g.mi, g.vi), r = gRest[i];
      const armU = o.ma[0] > 0 ? MECH.uArm.value * (o.ma[2] > 0 ? MECH.uArmSide.value.x : MECH.uArmSide.value.y) * o.ma[0] : 0;
      const show = (um > 0.001 || armU > 0.001) && !(armU <= 0.001 && g.win < win);
      if (!show) { hide(im, slot); return; }
      const depth = innerDepth(o);
      gp.copy(r.p).addScaledVector(r.n, -depth - 0.0004); gn.copy(r.n);
      xb.copy(r.t); zb.crossVectors(xb, gn);
      mir(gp, r.sx); mir(gn, r.sx); mir(xb, r.sx); mir(zb, r.sx);
      // basis: X along the limb, Y out of the surface, Z across (handedness fixed after mirroring)
      zb.crossVectors(xb, gn);
      gm.makeBasis(xb, gn, zb);
      gq.setFromRotationMatrix(gm); gq.multiply(r.qr);
      const grow = Math.max(sm(0, 0.35, um), sm(0, 0.2, armU));
      if (g.type === 2) sA.set(r.w, r.hgt * 1.4 * grow, r.w);
      else if (g.type === 3) sA.set(r.w * 1.3, r.hgt * 0.6 * grow, r.w * 1.3);
      else if (g.m >= 4) { const k = Math.max(r.len, r.w * 1.6) * 1.35; sA.set(k, k * grow, k); }
      else sA.set(r.len, r.hgt * grow, r.w);
      loc.compose(gp, gq, sA);
      put(im, slot, skinMat(g.mi, g.vi), loc);
    });
    for (const o of gMesh) o.instanceMatrix.needsUpdate = true;
  };

  // mini pistons: each end is skinned by its own vertex, so the length is the real distance on the moving body
  const sa = v3(), sb = v3(), na = v3(), nb = v3(), sd = v3();
  const pistonState = pistons.map(() => ({ ang: 0 }));
  const miniStroke = { n: 0, bad: 0, worst: 0 }, armStroke = { n: 0, bad: 0, worst: 0 };
  const updatePistons = () => {
    const um = MECH.uMech.value;
    actS.forEach((i) => { const s = pistons[i];
      const oa = infoOf(s.a.mi, s.a.vi), ob = infoOf(s.b.mi, s.b.vi);
      const ua = oa.ma[0] > 0 ? MECH.uArm.value * (oa.ma[2] > 0 ? MECH.uArmSide.value.x : MECH.uArmSide.value.y) * oa.ma[0] : 0;
      if (!(um > 0.001 || ua > 0.001)) { hide(I.sBarrel, i); hide(I.sRod, i); hide(I.sEnd, 2 * i); hide(I.sEnd, 2 * i + 1); hide(I.sRing, i); hide(I.sGear, i); hide(I.sHose, i); return; }
      const grow = Math.max(sm(0.05, 0.4, um), sm(0, 0.25, ua));
      const ra = 0.0021 * grow;
      sa.copy(s.a.p).addScaledVector(s.a.n, -innerDepth(oa) + 0.0026); na.copy(s.a.n);
      sb.copy(s.b.p).addScaledVector(s.b.n, -innerDepth(ob) + 0.0026); nb.copy(s.b.n);
      sa.applyMatrix4(skinMat(s.a.mi, s.a.vi)); sb.applyMatrix4(skinMat(s.b.mi, s.b.vi));
      na.transformDirection(skinMat(s.a.mi, s.a.vi)); nb.transformDirection(skinMat(s.b.mi, s.b.vi));
      sd.subVectors(sb, sa); const L = sd.length(); sd.divideScalar(Math.max(L, 1e-6));
      // fixed barrel and rod: the rod's tail stays inside the barrel. A long barrel (0.75 L0) gives +-31 % travel
      // sized on the real pin-to-pin length (its ends sit deeper than the rest-pose estimate L0 assumed)
      if (s.Lc === undefined) s.Lc = L;
      const bl = 0.75 * s.Lc, rl = s.Lc - 0.5 * bl;
      miniStroke.n++; if (L - rl < 0.08 * bl || L - rl > 0.92 * bl) { miniStroke.bad++; miniStroke.worst = Math.max(miniStroke.worst, L - rl < 0.08 * bl ? 0.08 * bl - (L - rl) : L - rl - 0.92 * bl); }
      seg(sa, T[0].copy(sa).addScaledVector(sd, bl), ra * 2, ra * 2); I.sBarrel.setMatrixAt(i, loc);
      seg(sb, T[0].copy(sb).addScaledVector(sd, -rl), ra * 0.9, ra * 0.9); I.sRod.setMatrixAt(i, loc);
      I.sEnd.setMatrixAt(2 * i, at(sa, na, ra * 2.6, ra * 2.6));
      I.sEnd.setMatrixAt(2 * i + 1, at(sb, nb, ra * 2.2, ra * 2.2));
      qA.setFromUnitVectors(Y, sd); I.sRing.setMatrixAt(i, loc.compose(T[0].copy(sa).addScaledVector(sd, Math.min(bl, L * 0.95)), qA, sA.set(ra * 2.5, ra * 2.5, ra * 2.5)));
      if (s.gear) {
        // the gear at end A is meshed to the rod by a rack: it turns by travel / radius
        const ang = (L - s.Lc) / s.gr * 1.0;
        I.sGear.setMatrixAt(i, at(T[0].copy(sa).addScaledVector(na, -0.0012), na, s.gr * 2 * grow, 0.0016, ang));
        I.sHose.setMatrixAt(i, ZERO);
      } else {
        I.sGear.setMatrixAt(i, ZERO);
        // hydraulic hose: alongside the cylinder, from the barrel's port to the rod end fitting
        I.sHose.setMatrixAt(i, seg(T[0].copy(sa).addScaledVector(na, ra * 1.9).addScaledVector(sd, 0.004), T[1].copy(sb).addScaledVector(nb, ra * 1.5).addScaledVector(sd, -0.003), ra * 0.75, ra * 0.75));
      }
      // only some rings glow: the rest are dark bands
      if (s.a.h[1] > 0.35) I.sRing.setMatrixAt(i, ZERO);
    });
    for (const k of ['sBarrel', 'sRod', 'sEnd', 'sRing', 'sGear', 'sHose']) I[k].instanceMatrix.needsUpdate = true;
  };

  let visible = false, lastKey = '';
  const all = Object.values(I);
  return {
    root,
    counts: { panels: NP, parts: NG, pistons: NS },
    update(world) {
      const on = MECH.uMech.value > 0 || MECH.uArm.value > 0;
      if (on !== visible) { visible = on; root.visible = on; }
      if (!on) return;
      frame++;
      // the root's space vs each skinned mesh (they normally share a parent and transform)
      root.updateMatrixWorld(); tmpInv.copy(root.matrixWorld).invert();
      preId.fill(tmpInv.equals(new THREE.Matrix4())); pre.forEach((m) => m.copy(tmpInv));
      MD.forEach((d) => { d.m.skeleton.update(); });
      const key = MECH.uMech.value + ',' + MECH.uArm.value + ',' + MECH.uArmSide.value.x + ',' + MECH.uArmSide.value.y + ',' + detail;
      if (key === lastKey) {
        replay();
        for (const k of ['pBase', 'pPivot', 'pLink1', 'pLink2', 'pBarrel', 'pMid', 'pRod', 'pRing', 'pPad']) I[k].instanceMatrix.needsUpdate = true;
        for (const o of gMesh) o.instanceMatrix.needsUpdate = true;
      } else {
        recs.length = 0; rec = recs;
        updatePanels(); updateGreebles();
        rec = null; lastKey = key;
      }
      updatePistons();
    },
    _all: all,
    setDetail(lv) { setDetail(Math.max(0, Math.min(2, lv | 0))); },
    get detail() { return detail; },
    stroke: { mini: miniStroke, arm: armStroke },
    resetStroke() { for (const o of [miniStroke, armStroke]) { o.n = 0; o.bad = 0; o.worst = 0; } },
    get active() { return { parts: actG.length, pistons: actS.length }; },
  };
}
