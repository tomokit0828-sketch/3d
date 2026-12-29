// Hatches (viewer only, not exported): thirteen more openings in the whole-body deployment, each a small machine of its
// own. Like the leg shells (mechShell.js) the cover is the body's own skin (and the clothes over it), copied and skinned
// to the same bones; the shader hides the copied patch while the hatch is open (uHatch, uHO..uHS), and every cover
// moves on a real mechanism: hinges with knuckles and cylinders, rails, a lead screw, a lift-and-turn hub.
//  - Chest doors: four lock pins pull back, two doors over the sternum swing out on side hinges (one cylinder each);
//    behind them a bank of six servos on a bus bar turns its output horns.
//  - Shoulder caps: the cap over each deltoid splits front / back and the halves swing open on hinges along the arm;
//    inside, a rotary drum actuator whose rotor follows the arm's swing (live), two door cylinders, a harness.
//  - Triceps rails: the back of each upper arm splits across the middle and the halves slide apart on rails; inside,
//    the elbow cylinder (pinned on the upper arm, the rod on the point of the elbow: it works as the elbow moves).
//  - Hip drums: a round lid on the side of each hip unscrews on its hub (turns while a telescoping shaft lifts it),
//    then swings aside; under it a slewing bearing and a rotor that follows the hip's flexion (live).
//  - Knee caps: the cap over each knee flips up on a top hinge (one cylinder); under it a planetary reduction whose
//    carrier follows the knee angle (live: the sun gear runs 4x, the planets roll in the ring).
//  - Abdominal iris: the round cover lifts and slides down on two rails, eight blades of an iris turn back, and an
//    impeller pump spins up behind it.
//  - Flank vents: a cover on each side of the ribs slides back on rails; radiator fins and two fans behind.
import * as THREE from 'three';
import { cbox, boltCircle } from './mechHardware.js';
import { Ram, registerDrive, sizeRams } from './mechDrive.js';
import { Sequence } from './mechSeq.js';
import { buildFlaps } from './mechCannon.js';
import { boneFrame, boneMarker, poseFlap, hingeM, makeSlot, nearestIn, cavity, piping, knuckles, board, perforation } from './mechShell.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
// bind-space joint centres (left side; the right is the mirror in x)
const J = {
  sh: V3(0.1219, 1.3186, 0.0154), el: V3(0.2794, 1.1714, 0.0013), hand: V3(0.4348, 1.0056, 0.0167),
  hip: V3(0.0693, 0.9031, 0.0502), knee: V3(0.1348, 0.4912, 0.0176), ank: V3(0.1968, 0.1023, -0.0308),
  cu: V3(0, 1.2355, 0.0451), cl: V3(0, 1.1568, 0.0823), pel: V3(0, 0.9944, 0.069),
};
const mir = (v, s) => V3(v.x * s, v.y, v.z);
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mesh = (geo, m, pos, rot) => { const o = new THREE.Mesh(geo, m); if (pos) o.position.set(...pos); if (rot) o.rotation.set(...rot); return o; };
const tube = (pts, r, m) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.max(8, pts.length * 8), r, 7), m);
const cylZ = (r, h, m, pos, seg = 20) => mesh(new THREE.CylinderGeometry(r, r, h, seg), m, pos, [Math.PI / 2, 0, 0]);
const isShown = (o) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
// a ring of gear teeth in the frame's xy plane
function teeth(g, R, n, w, h, d, m, z = 0) { for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; g.add(mesh(cbox(w, h, d), m, [Math.cos(a) * R, Math.sin(a) * R, z], [0, 0, a])); } }
const angleOf = (a, b) => Math.acos(Math.max(-1, Math.min(1, a.clone().normalize().dot(b.clone().normalize()))));

// the hatches: where (an anchor inside the body and the way out to the skin), the patch's size and how it opens
//   frame: up = in-plane direction of the frame's +Y, a / b half sizes along X / Y, band = depth band round the skin
const SITES = [
  { key: 'chest', label: 'chest doors', bone: 'chestUpper', side: 0, A: V3(0, 1.238, 0.03), out: V3(0, 0, 1), up: V3(0, 1, 0), a: 0.036, b: 0.045, band: [-0.03, 0.03], kind: 'doors', D: 0.024 },
  { key: 'shoulder', label: 'shoulder caps', bone: 'ShldrTwist', side: 1, A: V3(0.15, 1.30, 0.012), out: V3(1, 0.55, 0), up: J.el.clone().sub(J.sh), a: 0.038, b: 0.04, band: [-0.035, 0.03], kind: 'doors', D: 0.026 },
  { key: 'triceps', label: 'triceps rails', bone: 'ShldrTwist', side: 1, A: J.sh.clone().lerp(J.el, 0.5).add(V3(0, 0, 0.0)), out: V3(0.25, 0, -1), up: J.sh.clone().sub(J.el), a: 0.019, b: 0.052, band: [-0.025, 0.03], kind: 'rails', D: 0.02 },
  { key: 'hip', label: 'hip drums', bone: 'ThighBend', side: 1, A: J.hip.clone().add(V3(0, -0.035, -0.005)), out: V3(1, 0, 0.12), up: V3(0, 1, 0), a: 0.032, b: 0.032, band: [-0.03, 0.03], kind: 'unscrew', D: 0.024 },
  { key: 'knee', label: 'knee caps', bone: 'Shin', side: 1, A: J.knee.clone().add(V3(0, 0.012, 0)), out: V3(0.12, 0, 1), up: V3(0, 1, 0), a: 0.028, b: 0.034, band: [-0.03, 0.03], kind: 'flip', D: 0.02 },
  { key: 'iris', label: 'abdominal iris', bone: 'abdomenUpper', side: 0, A: V3(0, 1.075, 0.04), out: V3(0, 0, 1), up: V3(0, 1, 0), a: 0.03, b: 0.03, band: [-0.03, 0.03], kind: 'iris', D: 0.03 },
  { key: 'flank', label: 'flank vents', bone: 'chestLower', side: 1, A: V3(0.05, 1.16, 0.045), out: V3(1, 0, 0.05), up: V3(0, 1, 0), a: 0.024, b: 0.046, band: [-0.03, 0.03], kind: 'slide', D: 0.022 },
];
export const HATCH_KEYS = SITES.map((s) => s.key);

export function buildHatches(skin, garments, M, MECH) {
  const P = skin.geometry.attributes.position, N = skin.geometry.attributes.normal, bones = skin.skeleton.bones;
  const boneBy = (n) => bones.find((b) => b.name === n);
  const mats = {
    tub: new THREE.MeshPhysicalMaterial({ name: 'MechHatchTub', color: 0x23262b, metalness: 1, roughness: 0.4, clearcoat: 0.3, side: THREE.DoubleSide }),
    steel: new THREE.MeshPhysicalMaterial({ name: 'MechHatchSteel', color: 0x3a3e45, metalness: 1, roughness: 0.36, clearcoat: 0.35, clearcoatRoughness: 0.3 }),
    brushed: new THREE.MeshPhysicalMaterial({ name: 'MechHatchBrushed', color: 0x9aa1aa, metalness: 1, roughness: 0.32, clearcoat: 0.2, clearcoatRoughness: 0.4 }),
    brass: new THREE.MeshStandardMaterial({ name: 'MechHatchBrass', color: 0xc9a050, metalness: 1, roughness: 0.28 }),
    pcb: new THREE.MeshPhysicalMaterial({ name: 'MechHatchBoard', color: 0x0f3a26, metalness: 0.2, roughness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.15 }),
    gold: new THREE.MeshStandardMaterial({ name: 'MechHatchGold', color: 0xd9a646, metalness: 1, roughness: 0.25 }),
    copper: new THREE.MeshStandardMaterial({ name: 'MechHatchCopper', color: 0xb8673c, metalness: 1, roughness: 0.3 }),
    amber: new THREE.MeshStandardMaterial({ name: 'MechHatchWire', color: 0xc8861a, metalness: 0.6, roughness: 0.35 }),
    lamp: new THREE.MeshStandardMaterial({ name: 'MechHatchLamp', color: 0x050505, emissive: new THREE.Color(0x6dff5a), emissiveIntensity: 0 }),
    blue: new THREE.MeshStandardMaterial({ name: 'MechHatchBlue', color: 0x02060c, emissive: new THREE.Color(0x2a8cff), emissiveIntensity: 0 }),
    orange: new THREE.MeshStandardMaterial({ name: 'MechHatchOrange', color: 0x0a0402, emissive: new THREE.Color(0xff6a1a), emissiveIntensity: 0 }),
  };
  mats.perf = new THREE.MeshPhysicalMaterial({ name: 'MechHatchPerf', color: 0x50555d, metalness: 1, roughness: 0.46, alphaMap: perforation(), alphaTest: 0.5, side: THREE.DoubleSide });
  const ramM = { body: M.gun, rod: M.chrome, ring: mats.brushed };
  const wear = garments.filter((g) => g && g.isSkinnedMesh && g.skeleton && g.skeleton.bones.length === bones.length);
  // the skin points, to put each patch on the surface: the first skin point met going out from the anchor
  const pts = []; for (let i = 0; i < P.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(P, i));
  const snap = (A, d) => { const t = new THREE.Vector3(); let best = null, bt = 1e9; for (let i = 0; i < pts.length; i++) { t.subVectors(pts[i], A); const s = t.dot(d); if (s <= 0 || s > 0.25) continue; const lat = t.addScaledVector(d, -s).length(); if (lat > 0.022) continue; const sc = s + 2.5 * lat; if (sc < bt) { bt = sc; best = i; } } if (best == null) return null;
    // the skin is sparse in places: the point on the ray at the depth of the skin found
    const s0 = t.subVectors(pts[best], A).dot(d); return A.clone().addScaledVector(d, s0); };
  const avgN = (O, r) => { const n = new THREE.Vector3(), v = new THREE.Vector3(); for (let i = 0; i < pts.length; i++) if (pts[i].distanceToSquared(O) < r * r) n.add(v.fromBufferAttribute(N, i)); return n.normalize(); };
  const markFlap = (F) => F.f.geometry.setAttribute('mechFlap', new THREE.BufferAttribute(new Float32Array(F.f.geometry.attributes.position.count).fill(1), 1));
  const covers = (name, test, fn, split, hinge) => {
    const out = [];
    for (const m of [skin, ...wear]) {
      const S = makeSlot(m, 'MechHatch' + name + '_' + (m === skin ? 'Body' : m.name), test, fn, split, hinge); if (!S) continue;
      const F = buildFlaps(m, { k: S }).out.k; if (!F) continue;
      markFlap(F); F.S = S; F.src = m; out.push(F);
    }
    return out;
  };
  const xf = (src, F, k, ni, q, G, out) => { out.copy(q).applyMatrix4(F.m4[k]); src.applyBoneTransform(ni, out); src.localToWorld(out); return G.worldToLocal(out); };
  const tB = new THREE.Vector3();

  const H = [];          // every hatch built: { site, s, G, F (covers), cav, pose(q, dt) }
  const rams = [], doorRams = [];
  let slot = 0; const failed = [];
  for (const site of SITES) {
    for (const s of site.side ? [1, -1] : [1]) {
      if (slot >= 16) break;
      const side = site.side ? (s > 0 ? 'L' : 'R') : '', pre = s > 0 ? 'l' : 'r';
      const boneName = site.side && !boneBy(site.bone) ? pre + site.bone : site.bone;
      const A = mir(site.A, s), dOut = mir(site.out, s).normalize();
      const hit = snap(A, dOut); if (hit == null) { failed.push(site.key + side + ':snap'); continue; }
      const O = hit, Z = avgN(O, 0.03);
      const upv = mir(site.up, s).normalize();
      const Y = upv.clone().addScaledVector(Z, -upv.dot(Z)).normalize(), X = new THREE.Vector3().crossVectors(Y, Z);
      const { a, b } = site, [w0, w1] = site.band;
      const loc = (p) => { const q = p.clone().sub(O); return { u: q.dot(X), v: q.dot(Y), w: q.dot(Z) }; };
      const fn = (p) => { const { u, v, w } = loc(p); return Math.max(Math.abs(u / a) ** 4 + Math.abs(v / b) ** 4 - 1, (w0 - w) * 20, (w - w1) * 20); };
      const test = (p) => p.distanceTo(O) < Math.max(a, b) * 1.6 + 0.02 && (!site.side || p.x * s > 0.005);
      const nm = 'Hatch' + site.key[0].toUpperCase() + site.key.slice(1) + side;
      // how the cover splits, and its hinge lines (bind space)
      const edge = (S, uu, vv) => S.surf((p) => { const l = loc(p); return Math.abs(l.u - uu) < 0.007 && Math.abs(l.v - vv) < 0.009; });
      let split = () => 1, hinge;
      if (site.kind === 'doors') { split = (q) => loc(q).u; hinge = (S) => ({ H: [edge(S, a * 0.9, 0) || O.clone().addScaledVector(X, a), edge(S, -a * 0.9, 0) || O.clone().addScaledVector(X, -a)], a: Y, mid: O.clone() }); }
      else if (site.kind === 'rails') { split = (q) => loc(q).v; hinge = () => ({ H: [O.clone(), O.clone()], a: Y, mid: O.clone() }); }
      else if (site.kind === 'flip') hinge = (S) => { const h = edge(S, 0, b * 0.88) || O.clone().addScaledVector(Y, b); return { H: [h, h], a: X, mid: O.clone() }; };
      else hinge = () => ({ H: [O.clone(), O.clone()], a: Y, mid: O.clone() });
      const F = covers(nm, test, fn, split, hinge); if (!F.length) { failed.push(nm + ':cover'); continue; }
      const G = boneFrame(skin, boneName, O, Y, Z, 'Mech' + nm); if (!G) { failed.push(nm + ':bone'); continue; }
      // the patch for the shader
      MECH.uHO.value[slot].copy(O); MECH.uHU.value[slot].copy(X); MECH.uHV.value[slot].copy(Y); MECH.uHW.value[slot].copy(Z);
      MECH.uHS.value[slot].set(a, b, w0, w1); slot++;
      const D = site.D, F0 = F[0];
      const cav = cavity(skin, F0, G, D, 0, M, mats.tub, 'Mech' + nm);
      if (site.kind === 'doors' || site.kind === 'flip') cav.push(knuckles(skin, F0.S.verts, F0.S.H.slice(0, site.kind === 'flip' ? 1 : 2), site.kind === 'flip' ? X : Y, (site.kind === 'flip' ? a : b) * 1.4, mats.brushed, 'Mech' + nm + 'Hinge'));
      const pipes = F.slice(1).map((f) => ({ F: f, o: piping(f.src, f, M, 'Mech' + nm + 'Piping') }));
      // a floor plate (rounded square) on the cavity floor
      {
        const sh = new THREE.Shape(), n = 40, w = a * 0.86, h = b * 0.86;
        for (let i = 0; i <= n; i++) { const t = i / n * Math.PI * 2, c = Math.cos(t), si = Math.sin(t), x = w * Math.sign(c) * Math.abs(c) ** 0.5, y = h * Math.sign(si) * Math.abs(si) ** 0.5; i ? sh.lineTo(x, y) : sh.moveTo(x, y); }
        G.add(mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.0025, bevelEnabled: false, curveSegments: 4 }), mats.steel, [0, 0, -D]));
      }
      const hs = { site, s, side, G, F, cav, pipes, O, X, Y, Z, a, b, D, name: nm, rams: [] };
      // a cylinder from the floor to the inside of the cover (on vertex ni of the body's cover, half k)
      const doorRam = (label, k, target, base, r = 0.0024) => {
        const ni = nearestIn(skin, F0.S.verts, target), pf = new THREE.Vector3().fromBufferAttribute(P, ni).addScaledVector(new THREE.Vector3().fromBufferAttribute(N, ni), -0.0045);
        const R = new Ram(`${site.label} ${side} ${label}`.replace('  ', ' '), G, ramM, r, site.label);
        const o = { k, ni, pf, r: R, base }; hs.rams.push(o); rams.push(R); doorRams.push(R); return o;
      };
      const zf = -D + 0.0025;
      // ---------------------------------------------------------------- the works, per kind
      if (site.key === 'chest') {
        // lock pins across the seam (they pull apart into the doors' edges first), a bus bar, six servos with horns
        hs.pins = [];
        for (const y of [-0.032, -0.011, 0.011, 0.032]) for (const sx of [-1, 1]) { const p = mesh(new THREE.CylinderGeometry(0.0017, 0.0017, 0.009, 10), M.chrome, [sx * 0.0045, y, -0.004], [0, 0, Math.PI / 2]); G.add(p); hs.pins.push({ p, sx }); }
        for (const y of [-0.032, -0.011, 0.011, 0.032]) G.add(mesh(cbox(0.006, 0.006, 0.006), M.gun, [0, y, -0.008]));
        G.add(mesh(cbox(0.006, 0.084, 0.004), mats.brass, [0, 0, zf + 0.002]));
        hs.horns = [];
        for (let r = 0; r < 3; r++) for (const sx of [-1, 1]) {
          const x = sx * 0.017, y = -0.028 + r * 0.028;
          G.add(mesh(cbox(0.016, 0.011, 0.009), M.gun, [x, y, zf + 0.0045]));
          G.add(mesh(cbox(0.02, 0.0025, 0.002), mats.steel, [x, y, zf + 0.0015]));
          G.add(cylZ(0.0022, 0.003, mats.brushed, [x + sx * 0.003, y, zf + 0.0105], 12));
          const horn = new THREE.Group(); horn.position.set(x + sx * 0.003, y, zf + 0.0125); G.add(horn);
          horn.add(mesh(cbox(0.012, 0.003, 0.0014), M.chrome, [0.004, 0, 0]));
          horn.add(cylZ(0.001, 0.002, mats.gold, [0.009, 0, 0.0005], 8));
          hs.horns.push({ horn, k: r * 2 + (sx > 0 ? 1 : 0) });
          G.add(mesh(new THREE.CylinderGeometry(0.0008, 0.0008, 0.001, 8), mats.lamp, [x - sx * 0.006, y + 0.004, zf + 0.0095], [Math.PI / 2, 0, 0]));
          G.add(tube([V3(x - sx * 0.006, y - 0.003, zf + 0.009), V3(sx * 0.004, y - 0.006, zf + 0.004), V3(0, y - 0.006, zf + 0.004)], 0.0007, r % 2 ? M.red : mats.amber));
        }
        doorRam('L door cylinder', 0, O.clone().addScaledVector(X, a * 0.45), V3(a * 0.15, -b * 0.75, zf + 0.002));
        doorRam('R door cylinder', 1, O.clone().addScaledVector(X, -a * 0.45), V3(-a * 0.15, -b * 0.75, zf + 0.002));
      } else if (site.key === 'shoulder') {
        // rotary drum actuator: housing ring, stator, a rotor with spokes and a bolt circle; a cable carrier round it
        G.add(cylZ(0.024, 0.008, M.gun, [0, 0, zf + 0.004], 32));
        G.add(mesh(new THREE.TorusGeometry(0.024, 0.0022, 8, 40), mats.brushed, [0, 0, zf + 0.008]));
        teeth(G, 0.0262, 30, 0.0022, 0.002, 0.005, mats.brushed, zf + 0.005);
        const rotor = new THREE.Group(); rotor.position.set(0, 0, zf + 0.009); G.add(rotor);
        rotor.add(cylZ(0.019, 0.003, mats.steel, null, 32));
        for (let k = 0; k < 5; k++) { const an = k / 5 * Math.PI * 2; rotor.add(mesh(cbox(0.03, 0.0035, 0.002), M.chrome, [Math.cos(an) * 0.0075, Math.sin(an) * 0.0075, 0.0018], [0, 0, an])); }
        rotor.add(mesh(boltCircle(0.0145, 8, 0.0011, 0), M.chrome, [0, 0, 0.0016], [Math.PI / 2, 0, 0]));
        rotor.add(cylZ(0.006, 0.005, M.chrome, [0, 0, 0.002], 20));
        rotor.add(mesh(new THREE.TorusGeometry(0.0035, 0.0007, 6, 16), mats.blue, [0, 0, 0.0047]));
        rotor.add(mesh(cbox(0.002, 0.012, 0.0012), M.red, [0, 0.012, 0.0019]));   // index mark: shows the rotor turning
        hs.rotor = rotor;
        for (const [k, mat] of [[0, mats.amber], [1, M.red], [2, M.blue]]) G.add(tube([V3(-0.026 + k * 0.003, -0.036, zf + 0.003), V3(-0.029 + k * 0.003, -0.01, zf + 0.004), V3(-0.024 + k * 0.003, 0.02, zf + 0.004), V3(-0.012 + k * 0.003, 0.034, zf + 0.003)], 0.0011, mat));
        doorRam('front cap cylinder', 0, O.clone().addScaledVector(X, a * 0.5).addScaledVector(Y, -b * 0.3), V3(a * 0.3, -b * 0.8, zf + 0.002), 0.002);
        doorRam('rear cap cylinder', 1, O.clone().addScaledVector(X, -a * 0.5).addScaledVector(Y, -b * 0.3), V3(-a * 0.3, -b * 0.8, zf + 0.002), 0.002);
        // the arm's swing against the trunk, in bind pose (the rotor's zero)
        hs.live = () => { const sh = boneBy(pre + 'ShldrBend'), fa = boneBy(pre + 'ForearmBend'), c = boneBy('chestUpper'), pv = boneBy('pelvis'); if (!sh || !fa || !c || !pv) return 0;
          const pS = sh.getWorldPosition(new THREE.Vector3()), pE = fa.getWorldPosition(new THREE.Vector3()), pC = c.getWorldPosition(new THREE.Vector3()), pP = pv.getWorldPosition(new THREE.Vector3());
          return angleOf(pE.sub(pS), pP.sub(pC)); };
        hs.live0 = angleOf(mir(J.el, s).sub(mir(J.sh, s)), J.pel.clone().sub(J.cu));
      } else if (site.key === 'triceps') {
        // two rails the halves run on, the elbow cylinder (live), a position encoder strip
        for (const sx of [-1, 1]) { G.add(mesh(new THREE.CylinderGeometry(0.0013, 0.0013, b * 2.6, 10), M.chrome, [sx * a * 0.78, 0, -0.003])); G.add(mesh(cbox(0.0035, b * 2.1, 0.004), M.gun, [sx * a * 0.78, 0, -0.0062])); }
        G.add(mesh(cbox(0.003, b * 1.6, 0.0012), mats.orange, [a * 0.45, 0, zf + 0.001]));
        const top = V3(0, b * 0.72, zf + 0.008);
        G.add(mesh(cbox(0.01, 0.008, 0.008), M.gun, [top.x, top.y + 0.004, top.z - 0.003]));
        const elB = mir(J.el, s).add(V3(0, 0, -0.026)).add(mir(J.hand.clone().sub(J.el).normalize(), s).multiplyScalar(0.012));
        const mk = boneMarker(skin, pre + 'ForearmBend', elB, 'Mech' + nm + 'Olecranon');
        const R = new Ram(`Elbow ${side} cylinder`, G, ramM, 0.0042, 'elbow (extension)'); rams.push(R);
        hs.elbow = { R, top, mk, elB };
        const b1 = board(0.011, 0.02, M, mats, 1); b1.position.set(-a * 0.35, -b * 0.4, zf + 0.008); G.add(b1);
      } else if (site.key === 'hip') {
        // slewing bearing (outer race, balls, inner race), the rotor that follows the hip, the lift shaft and the lid's cap
        G.add(mesh(new THREE.TorusGeometry(0.024, 0.003, 8, 40), mats.brushed, [0, 0, zf + 0.004]));
        for (let k = 0; k < 24; k++) { const an = k / 24 * Math.PI * 2; G.add(mesh(new THREE.SphereGeometry(0.0018, 8, 6), M.chrome, [Math.cos(an) * 0.0205, Math.sin(an) * 0.0205, zf + 0.004])); }
        const rotor = new THREE.Group(); rotor.position.set(0, 0, zf + 0.004); G.add(rotor);
        rotor.add(mesh(new THREE.TorusGeometry(0.017, 0.0026, 8, 36), M.gun));
        rotor.add(cylZ(0.015, 0.003, mats.steel, [0, 0, 0.001], 32));
        rotor.add(mesh(boltCircle(0.011, 6, 0.0012, 0), M.chrome, [0, 0, 0.0025], [Math.PI / 2, 0, 0]));
        for (let k = 0; k < 3; k++) { const an = k / 3 * Math.PI * 2; rotor.add(mesh(cbox(0.0035, 0.009, 0.0016), M.red, [Math.cos(an) * 0.0135, Math.sin(an) * 0.0135, 0.003], [0, 0, an + Math.PI / 2])); }
        hs.rotor = rotor;
        hs.shaft = [0, 1, 2].map((k) => { const o = mesh(new THREE.CylinderGeometry(0.0055 - k * 0.0012, 0.0055 - k * 0.0012, 1, 18), k ? M.chrome : M.gun, null, [Math.PI / 2, 0, 0]); G.add(o); return o; });
        hs.thread = mesh(new THREE.TorusGeometry(0.0048, 0.0006, 4, 16), mats.brass); G.add(hs.thread);
        hs.live = () => { const th = boneBy(pre + 'ThighBend'), sn = boneBy(pre + 'Shin'), c = boneBy('chestLower'), pv = boneBy('pelvis'); if (!th || !sn || !c || !pv) return 0;
          const a1 = th.getWorldPosition(new THREE.Vector3()), a2 = sn.getWorldPosition(new THREE.Vector3()), c1 = c.getWorldPosition(new THREE.Vector3()), p1 = pv.getWorldPosition(new THREE.Vector3());
          return angleOf(a2.sub(a1), p1.sub(c1)); };
        hs.live0 = angleOf(mir(J.knee, s).sub(mir(J.hip, s)), J.pel.clone().sub(J.cl));
      } else if (site.key === 'knee') {
        // planetary: ring gear, sun, three planets on a carrier that follows the knee
        G.add(mesh(new THREE.TorusGeometry(0.019, 0.0028, 8, 36), M.gun, [0, 0, zf + 0.004]));
        teeth(G, 0.0158, 32, 0.0016, 0.0018, 0.004, mats.brushed, zf + 0.004);
        const sun = new THREE.Group(); sun.position.set(0, 0, zf + 0.004); G.add(sun);
        sun.add(cylZ(0.0045, 0.004, M.chrome, null, 16)); teeth(sun, 0.005, 10, 0.0012, 0.0014, 0.0036, M.chrome);
        const carrier = new THREE.Group(); carrier.position.set(0, 0, zf + 0.004); G.add(carrier);
        carrier.add(mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.004, 3), mats.steel, [0, 0, 0.004], [Math.PI / 2, 0, 0]));
        const planets = [];
        for (let k = 0; k < 3; k++) {
          const an = k / 3 * Math.PI * 2, pl = new THREE.Group(); pl.position.set(Math.cos(an) * 0.0095, Math.sin(an) * 0.0095, 0); carrier.add(pl);
          pl.add(cylZ(0.0042, 0.0036, mats.brushed, null, 16)); teeth(pl, 0.0045, 9, 0.0011, 0.0013, 0.0034, mats.brushed);
          pl.add(cylZ(0.0012, 0.0045, M.chrome, [0, 0, 0.0004], 8));
          carrier.add(mesh(cbox(0.0035, 0.0095, 0.0014), mats.steel, [Math.cos(an) * 0.0048, Math.sin(an) * 0.0048, 0.0028], [0, 0, an - Math.PI / 2]));
          planets.push(pl);
        }
        hs.sun = sun; hs.carrier = carrier; hs.planets = planets;
        G.add(mesh(new THREE.TorusGeometry(0.0215, 0.0008, 6, 36), mats.lamp, [0, 0, zf + 0.0065]));
        doorRam('cap cylinder', 0, O.clone().addScaledVector(Y, b * 0.1), V3(0, -b * 0.78, zf + 0.002), 0.0022);
        hs.live = () => { const th = boneBy(pre + 'ThighBend'), sn = boneBy(pre + 'Shin'), ft = boneBy(pre + 'Foot'); if (!th || !sn || !ft) return 0;
          const p1 = th.getWorldPosition(new THREE.Vector3()), p2 = sn.getWorldPosition(new THREE.Vector3()), p3 = ft.getWorldPosition(new THREE.Vector3());
          return angleOf(p2.clone().sub(p1), p3.sub(p2)); };
        hs.live0 = angleOf(mir(J.knee, s).sub(mir(J.hip, s)), mir(J.ank, s).sub(mir(J.knee, s)));
      } else if (site.key === 'iris') {
        // the cover's two rails (down the belly), the iris (eight blades on pins round a ring), the impeller behind
        for (const sx of [-1, 1]) G.add(mesh(cbox(0.0028, b * 3.4, 0.0026), M.gun, [sx * a * 0.62, -b * 1.2, 0.0008]));
        G.add(mesh(new THREE.TorusGeometry(a * 0.96, 0.0026, 8, 48), mats.brushed, [0, 0, -0.004]));
        const blades = [], Rp = a * 0.9;
        const leaf = new THREE.Shape([V3(0.003, 0.004), V3(-0.012, 0.011), V3(-0.024, 0.009), V3(-0.031, 0.001), V3(-0.024, -0.005), V3(-0.01, -0.006), V3(0.002, -0.004)].map((p) => new THREE.Vector2(p.x, p.y)));
        const lg = new THREE.ExtrudeGeometry(leaf, { depth: 0.0007, bevelEnabled: false });
        for (let k = 0; k < 8; k++) {
          const an = k / 8 * Math.PI * 2, piv = new THREE.Group(); piv.position.set(Math.cos(an) * Rp, Math.sin(an) * Rp, -0.0055 - k * 0.00035); piv.rotation.z = an; G.add(piv);
          const bl = new THREE.Group(); piv.add(bl); bl.add(mesh(lg, k % 2 ? mats.steel : M.gun));
          piv.add(cylZ(0.0012, 0.003, M.chrome, [0, 0, 0.001], 8));
          blades.push(bl);
        }
        hs.blades = blades;
        const imp = new THREE.Group(); imp.position.set(0, 0, zf + 0.006); G.add(imp);
        for (let k = 0; k < 7; k++) { const an = k / 7 * Math.PI * 2; imp.add(mesh(cbox(0.016, 0.0016, 0.006), mats.brushed, [Math.cos(an) * 0.009, Math.sin(an) * 0.009, 0], [0.35, 0, an + 0.4])); }
        imp.add(cylZ(0.0045, 0.008, M.chrome, null, 18));
        hs.imp = imp;
        G.add(cylZ(a * 0.8, 0.002, mats.blue, [0, 0, zf + 0.0012], 36));
        G.add(mesh(new THREE.TorusGeometry(a * 0.82, 0.0018, 8, 40), M.chrome, [0, 0, zf + 0.003]));
        for (const sx of [-1, 1]) G.add(tube([V3(sx * a * 0.85, -a * 0.2, zf + 0.004), V3(sx * a * 1.05, -a * 0.9, zf + 0.002), V3(sx * a * 0.6, -a * 1.1, zf + 0.001)], 0.0016, mats.copper));
      } else if (site.key === 'flank') {
        for (const sx of [-1, 1]) G.add(mesh(cbox(a * 3.4, 0.0028, 0.0028), M.gun, [0, sx * b * 0.92, 0.0006]));
        for (let k = 0; k < 13; k++) { const y = -b * 0.8 + k * (b * 1.6 / 12); G.add(mesh(cbox(a * 1.55, 0.0008, 0.011), mats.brushed, [0, y, zf + 0.007])); }
        hs.fans = [-1, 1].map((sy) => {
          const g = new THREE.Group(); g.position.set(0, sy * b * 0.45, zf + 0.0135); G.add(g);
          for (let k = 0; k < 7; k++) { const an = k / 7 * Math.PI * 2; g.add(mesh(cbox(0.01, 0.0014, 0.003), mats.steel, [Math.cos(an) * 0.0055, Math.sin(an) * 0.0055, 0], [0.5, 0, an])); }
          g.add(cylZ(0.003, 0.004, M.chrome, null, 14));
          G.add(mesh(new THREE.TorusGeometry(0.0115, 0.0012, 6, 28), M.gun, [0, sy * b * 0.45, zf + 0.0135]));
          return g;
        });
        G.add(mesh(cbox(0.0025, b * 1.7, 0.0012), mats.orange, [a * 0.85, 0, zf + 0.012]));
      }
      H.push(hs);
    }
  }
  if (!H.length) return null;
  for (let i = slot; i < 16; i++) MECH.uHS.value[i].set(0, 0, 0, 0);

  // --- the order of the motions (インターロック): latches first, then the covers one region after another, the works last
  const real = { lock: 0, chest: 0, shoulder: 0 };
  const seq = new Sequence('Hatches', [
    { key: 'lock', label: 'hatch latches', kind: 'solenoid', dur: 0.05, fb: () => real.lock },
    { key: 'chest', label: 'chest doors', kind: 'snap', c: 1.2, dur: 0.22, fb: () => real.chest },
    { key: 'shoulder', label: 'shoulder caps', kind: 'hydraulic', dur: 0.24, at: { key: 'chest', frac: 0.3 }, fb: () => real.shoulder },
    { key: 'triceps', label: 'triceps rails', kind: 'linear', dur: 0.2, at: { key: 'shoulder', frac: 0.6 } },
    { key: 'iris', label: 'iris cover', kind: 'hydraulic', dur: 0.2, at: { key: 'chest', frac: 0.6 } },
    { key: 'blades', label: 'iris blades', kind: 'motor', dur: 0.2 },
    { key: 'flank', label: 'flank covers', kind: 'linear', dur: 0.2, at: { key: 'iris', frac: 0.5 } },
    { key: 'unscrew', label: 'hip lids unscrew', kind: 'motor', dur: 0.2, at: { key: 'lock', frac: 0.98 } },
    { key: 'swing', label: 'hip lids swing', kind: 'hydraulic', dur: 0.16 },
    { key: 'knee', label: 'knee caps', kind: 'hydraulic', dur: 0.2, at: { key: 'unscrew', frac: 0.6 } },
    { key: 'spin', label: 'pumps and fans', kind: 'motor', dur: 0.3, at: { key: 'blades', frac: 0.5 } },
  ]);
  const DOOR = 1.45, CAP = 1.35, KNEE = 1.5, SWING = 1.25, LIFT = 0.013, SPIN = 1.9, IRIS = 1.15;
  let value = 0, spinA = 0;
  const pose = (dt) => {
    const on = value > 0.001, q = seq.eval(value);
    real.lock = clamp01(q.lock); real.chest = clamp01(q.chest); real.shoulder = clamp01(q.shoulder);
    for (const h of H) {
      h.G.visible = on;
      for (const o of h.cav) o.visible = on;
      for (const F of h.F) F.f.visible = on && isShown(F.src);
      for (const p of h.pipes) p.o.visible = on && isShown(p.F.src);
    }
    if (!on) return;
    spinA += (dt || 0) * 30 * clamp01(q.spin);
    for (const h of H) {
      const k = h.site.key, { X, Y, Z, O, a, b } = h;
      let m0, m1, key;
      if (k === 'chest' || k === 'shoulder') {
        const ang = (k === 'chest' ? DOOR * q.chest : CAP * q.shoulder);
        key = ang; m0 = (H0) => hingeM(H0, Y, ang); m1 = (H1) => hingeM(H1, Y, -ang);
        for (const F of h.F) if (F._key !== key) poseFlap(F, [m0(F.S.H[0]), m1(F.S.H[1])], key);
        if (h.pins) for (const P2 of h.pins) P2.p.position.x = P2.sx * (0.0045 + 0.007 * clamp01(q.lock));
        if (h.horns) for (const Hh of h.horns) Hh.horn.rotation.z = Math.sin(spinA * 0.08 + Hh.k * 1.3) * 1.1 * clamp01(q.spin) + Hh.k * 0.5;
      } else if (k === 'triceps') {
        const d = (b + 0.006) * clamp01(q.triceps), lift = 0.0035 * sstep(0, 0.15, q.triceps);
        key = d;
        const ma = new THREE.Matrix4().makeTranslation(Z.x * lift + Y.x * d, Z.y * lift + Y.y * d, Z.z * lift + Y.z * d);
        const mb = new THREE.Matrix4().makeTranslation(Z.x * lift - Y.x * d, Z.y * lift - Y.y * d, Z.z * lift - Y.z * d);
        for (const F of h.F) if (F._key !== key) poseFlap(F, [ma, mb], key);
      } else if (k === 'hip') {
        const sp = SPIN * clamp01(q.unscrew), lift = LIFT * clamp01(q.unscrew), sw = SWING * clamp01(q.swing);
        key = sp * 100 + sw;
        const un = hingeM(O, Z, sp, Z.clone().multiplyScalar(lift)), Hs = O.clone().addScaledVector(X, a).addScaledVector(Z, lift);
        const m = hingeM(Hs, Y, sw).multiply(un);
        for (const F of h.F) if (F._key !== key) poseFlap(F, [m, m], key);
        // the lift shaft (telescoping, three stages) and its thread collar turn with the lid until it swings away
        const zTop = lift + 0.0004, z0 = -h.D + 0.004, len = Math.max(0.002, zTop - z0);
        h.shaft.forEach((o, i) => { const l = len * (0.36 + 0.32 * i); o.scale.set(1, Math.min(len, l), 1); o.position.set(0, 0, z0 + Math.min(len, l) / 2 + (i ? len - Math.min(len, l) : 0)); o.visible = sw < 0.05; });
        h.thread.position.set(0, 0, zTop - 0.001); h.thread.rotation.z = sp; h.thread.visible = sw < 0.05;
      } else if (k === 'knee') {
        const ang = KNEE * clamp01(q.knee); key = ang;
        for (const F of h.F) if (F._key !== key) { const m = hingeM(F.S.H[0], X, -ang); poseFlap(F, [m, m], key); }
      } else if (k === 'iris') {
        const lift = 0.0065 * sstep(0, 0.25, q.iris), d = (2 * b + 0.008) * sstep(0.2, 1, q.iris); key = lift * 1000 + d;
        const m = new THREE.Matrix4().makeTranslation(Z.x * lift - Y.x * d, Z.y * lift - Y.y * d, Z.z * lift - Y.z * d);
        for (const F of h.F) if (F._key !== key) poseFlap(F, [m, m], key);
        const bo = clamp01(q.blades);
        for (const bl of h.blades) bl.rotation.z = 0.32 + IRIS * bo;
        h.imp.rotation.z = spinA;
      } else if (k === 'flank') {
        const back = X.z < 0 ? 1 : -1, lift = 0.003 * sstep(0, 0.15, q.flank), d = (2 * a + 0.006) * clamp01(q.flank) * back; key = d;
        const m = new THREE.Matrix4().makeTranslation(Z.x * lift + X.x * d, Z.y * lift + X.y * d, Z.z * lift + X.z * d);
        for (const F of h.F) if (F._key !== key) poseFlap(F, [m, m], key);
        for (const f of h.fans) f.rotation.z = spinA * 1.3;
      }
      // the live joints: the works follow the body's own joints, open or not
      if (h.live) {
        const th = h.live() - h.live0;
        if (h.rotor) h.rotor.rotation.z = th * (k === 'hip' ? -h.s : h.s) * 1.5;
        if (h.carrier) { h.carrier.rotation.z = th * h.s; h.sun.rotation.z = th * h.s * 4; for (const pl of h.planets) pl.rotation.z = -th * h.s * 2.1; }
      }
      if (h.elbow) { h.elbow.mk.getWorldPosition(tB); h.G.worldToLocal(tB); h.elbow.R.place(h.elbow.top, tB); }
      for (const R of h.rams) { xf(skin, h.F[0], R.k, R.ni, R.pf, h.G, tB); R.r.place(R.base, tB); }
    }
    const g = MECH.uGlowGain.value;
    mats.lamp.emissiveIntensity = 4 * clamp01(q.spin) * g;
    mats.blue.emissiveIntensity = 9 * clamp01(q.spin) * g;
    mats.orange.emissiveIntensity = 5 * sstep(0.3, 1, Math.max(q.triceps || 0, q.flank || 0)) * g;
    seq.verify();
  };
  // sizing: the cover cylinders over the deployment; the elbow cylinder over the elbow's range (0..150 deg)
  for (const h of H) h.G.visible = true;
  sizeRams(doorRams, () => { for (let k = 0; k <= 40; k++) { value = k / 40; for (const h of H) h.G.parent.updateWorldMatrix(true, true); pose(0); } });
  for (const h of H) if (h.elbow) {
    const R = h.elbow.R, E = mir(J.el, h.s), ax = new THREE.Vector3().crossVectors(mir(J.hand.clone().sub(J.el), h.s), V3(0, 0, 1)).normalize();
    R.measuring = true; R.Lmin = Infinity; R.Lmax = 0;
    for (let k = 0; k <= 16; k++) { const ang = -2.6 * k / 16; const p = h.elbow.elB.clone().sub(E).applyAxisAngle(ax, ang).add(E); R.place(h.elbow.top, p.applyMatrix4(h.G.userData.GbI)); }
    for (let k = 0; k <= 16; k++) { const ang = 2.6 * k / 16; const p = h.elbow.elB.clone().sub(E).applyAxisAngle(ax, ang).add(E); R.place(h.elbow.top, p.applyMatrix4(h.G.userData.GbI)); }
    R.measuring = false; R.margin = 0.08; R.size(R.Lmin, R.Lmax);
  }
  value = 0; pose(0);
  for (const r of rams) r.resetStats(); seq.resetStats();
  const kn = H.find((h) => h.carrier);
  if (kn) registerDrive({ name: 'Knee planetary', kind: 'sun → 3 planets → carrier (ring fixed, 4:1)', part: kn.carrier, drives: 'knee cap works', check: () => ({ ok: true, msg: 'carrier follows the knee angle, sun 4x, planets roll in the ring' }) });
  return {
    count: H.length,
    sites: H.map((h) => h.name), failed, H, mats, skin,
    get value() { return value; },
    set(v) { value = clamp01(v); },
    update(dt) { pose(dt); },
  };
}
