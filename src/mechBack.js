// Back deployment (viewer only, not exported). The skin over the shoulder blades parts down the spine and the two
// halves swing open sideways like doors on hinges along their outer edges, each held by two hydraulic arms. Inside
// is a steel tub with the spine column running down it; a carriage rides out of the tub on two rails, and the two
// thruster pods on it slide down and out along slanted guides and tilt back, their nozzles and the recesses lighting
// up blue. All of it is metal: blued steel, gunmetal, brushed and polished steel.
// The motions run in order on a sequence controller (インターロック, mechSeq.js), each started by the end switch of the
// one before: the lock solenoids pull their plungers out of the door eyes, the doors swing open (fast, past and back),
// the latch solenoid lets the carriage go, the ball screw drives the carriage out, the pods slide down their guides
// (outboard rails, the pod on a trunnion in its shoe) and, once 70 % down, tilt back; the lights come up from when the carriage is half out. Lamps on the carriage show
// each step: red waiting, amber moving, green done.
// The doors are the body's own skin triangles (copied, skinned to the same bones); the body mesh is not changed, its
// copy of those triangles is hidden by the shader (mback) while the back is open.
import * as THREE from 'three';
import { cbox } from './mechHardware.js';
import { Ram, registerDrive, sizeRams } from './mechDrive.js';
import { Sequence } from './mechSeq.js';
import { buildFlaps, SkinParts, nearIdx, CYL, HEX, along, spanMid, spanTo, UNIT_CYL, ensureUV } from './mechCannon.js';

// the opening, in bind space: a rounded rectangle (superellipse) centred on the spine, back half of the body only
const BK = { w: 0.074, y: 1.215, h: 0.122, z: 0.04 };
export const BACK_GLSL = /* glsl */`
uniform float uBack;
float mbackF(vec3 p) {
  vec2 q = vec2(p.x / ${BK.w.toFixed(4)}, (p.y - ${BK.y.toFixed(4)}) / ${BK.h.toFixed(4)});
  return max(pow(abs(q.x), 4.0) + pow(abs(q.y), 4.0) - 1.0, p.z - ${BK.z.toFixed(4)});
}
bool mback(vec3 p, float flap) { return uBack > 0.0 && flap < 0.5 && mbackF(p) < 0.0; }
`;
const fBack = (p) => Math.max(Math.abs(p.x / BK.w) ** 4 + Math.abs((p.y - BK.y) / BK.h) ** 4 - 1, p.z - BK.z);

const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// a quick stroke that overshoots a little and settles
const snap = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))), c = 1.6; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };
const mesh = (geo, m, pos, rot) => { const o = new THREE.Mesh(geo, m); if (pos) o.position.set(...pos); if (rot) o.rotation.set(...rot); return o; };
const DOOR_MAX = 1.75;                 // about 100 degrees

// the region for buildFlaps: which vertices, the cut, the split down the spine, the hinge lines along the outer edges
function backSlot(skin) {
  const P = skin.geometry.attributes.position, n = P.count, own = new Float32Array(n), verts = [];
  const p = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    p.fromBufferAttribute(P, i);
    if (p.z < 0.1 && Math.abs(p.x) < 0.2 && p.y > 0.9 && p.y < 1.5) own[i] = 1;
    if (fBack(p) < 0) verts.push(i);
  }
  if (verts.length < 20) return null;
  // back surface near a bind point (mean of the region vertices around it)
  const surf = (x, y, r) => { const a = new THREE.Vector3(); let k = 0; for (const i of verts) { p.fromBufferAttribute(P, i); if (Math.abs(p.x - x) < r && Math.abs(p.y - y) < r) { a.add(p); k++; } } return k ? a.divideScalar(k) : null; };
  const hx = BK.w * 0.93, top = BK.y + BK.h * 0.8, bot = BK.y - BK.h * 0.8;
  const H = [1, -1].map((h) => surf(h * hx, top, 0.02) || new THREE.Vector3(h * hx, top, -0.04));
  const Hb = [1, -1].map((h) => surf(h * hx, bot, 0.02) || new THREE.Vector3(h * hx, bot, -0.02));
  // one shared axis (top to bottom): turning by +phi about it swings the x > 0 door back and out, -phi the other
  const a = Hb[0].clone().sub(H[0]).add(Hb[1].clone().sub(H[1])).normalize();
  const mid = surf(0, BK.y, 0.03) || new THREE.Vector3(0, BK.y, -0.05);
  return { name: 'MechBackDoors_', own, verts, fn: fBack, split: (q) => q.x, H, a, mid, hlen: Hb[0].distanceTo(H[0]) };
}

// skin: the body mesh; M: the mech materials; kitGeos: the CAD part library if loaded
export function buildBack(skin, M, MECH) {
  const S = backSlot(skin); if (!S) return null;
  const flaps = buildFlaps(skin, { b: S }), F = flaps.out.b; if (!F) return null;
  // the doors are drawn with the body's material: mark them so its cut (mback) passes them
  F.f.geometry.setAttribute('mechFlap', new THREE.BufferAttribute(new Float32Array(F.f.geometry.attributes.position.count).fill(1), 1));
  const bones = skin.skeleton.bones, bi = bones.findIndex((b) => b.name === 'chestUpper');
  const bone = bones[bi], P = skin.geometry.attributes.position;
  const blue = new THREE.MeshStandardMaterial({ name: 'MechBackBlue', color: 0x02060c, emissive: new THREE.Color(0x2a8cff), emissiveIntensity: 0 });
  const steel = new THREE.MeshPhysicalMaterial({ name: 'MechDarkSteel', color: 0x3a3e45, metalness: 1, roughness: 0.36, clearcoat: 0.35, clearcoatRoughness: 0.3 });
  // brushed steel without the anisotropic lobe: on the small curved parts in here it blooms into white blots
  const brushedB = new THREE.MeshPhysicalMaterial({ name: 'MechBrushedSteel', color: 0x9aa1aa, metalness: 1, roughness: 0.34, clearcoat: 0.2, clearcoatRoughness: 0.4 });
  const tubM = steel.clone(); tubM.name = 'MechSteelTub'; tubM.side = THREE.DoubleSide; tubM.color.setHex(0x24272c);

  // --- the cut edge: polished frame, black gasket under it, hex screws; the tub walls down to the floor plane
  const zFloor = S.mid.z + 0.05;                 // bind z of the tub floor (into the body)
  const sp = new SkinParts(skin), gk = new SkinParts(skin);
  const WP = [], WN = [], WI = [], WW = [];
  const sg = skin.geometry, wv = (q, i) => { WP.push(q.x, q.y, q.z); for (let j = 0; j < 4; j++) { WI.push(sg.attributes.skinIndex.getComponent(i, j)); WW.push(sg.attributes.skinWeight.getComponent(i, j)); } };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0); let acc = 0;
  for (const [A, B] of F.rim) {
    a.copy(A.p).addScaledVector(A.n, -0.0006); b.copy(B.p).addScaledVector(B.n, -0.0006);
    const na = nearIdx(A), L = a.distanceTo(b); if (L < 1e-5) continue;
    sp.add(CYL, along(a, b, 0.0019), na);
    gk.add(CYL, along(a.clone().addScaledVector(A.n, -0.0026), b.clone().addScaledVector(B.n, -0.0026), 0.0014), na);
    acc += L;
    if (acc > 0.02) { acc = 0; const nn = A.n.clone().add(B.n).normalize(), c = a.clone().lerp(b, 0.5).addScaledVector(nn, 0.0012); sp.add(HEX, new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromUnitVectors(Y, nn), new THREE.Vector3(0.0021, 0.0012, 0.0021)), na); }
    // wall quad: the rim (set in by the skin's thickness) to the floor plane, pulled in a little toward the middle
    const a2 = a.clone().addScaledVector(A.n, -0.003), b2 = b.clone().addScaledVector(B.n, -0.003);
    const fa = new THREE.Vector3(a2.x * 0.92, BK.y + (a2.y - BK.y) * 0.92, zFloor), fb = new THREE.Vector3(b2.x * 0.92, BK.y + (b2.y - BK.y) * 0.92, zFloor);
    for (const q of [a2, b2, fb, a2, fb, fa]) wv(q, na);
  }
  const rimM = sp.make(M.chrome, 'MechBackBezel'), gasket = gk.make(M.black, 'MechBackGasket');
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(WP, 3));
  wg.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(WI, 4));
  wg.setAttribute('skinWeight', new THREE.Float32BufferAttribute(WW, 4));
  wg.computeVertexNormals();
  const wall = new THREE.SkinnedMesh(wg, tubM); wall.name = 'MechBackTubWall'; wall.userData.noExport = true; wall.frustumCulled = false; wall.visible = false;
  wall.bind(skin.skeleton, skin.bindMatrix); skin.parent.add(wall); wall.position.copy(skin.position); wall.quaternion.copy(skin.quaternion); wall.scale.copy(skin.scale);

  // --- the rigid works, built in bind space in a frame on the opening: +X across (the character's right), +Y up,
  // +Z out of the back; parented to the upper chest bone
  const O = new THREE.Vector3(0, BK.y, S.mid.z);
  const Gb = new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1)).setPosition(O);
  const G = new THREE.Group(); G.name = 'MechBack'; G.userData.noExport = true; G.visible = false;
  new THREE.Matrix4().multiplyMatrices(skin.skeleton.boneInverses[bi], skin.bindMatrix).multiply(Gb).decompose(G.position, G.quaternion, G.scale);
  bone.add(G);
  const D = zFloor - O.z;                         // depth of the tub: the floor sits at z' = -D (into the body)
  const W = BK.w * 0.9, Hh = BK.h * 0.9;
  // floor plate with lightening slots, lit from below through the slots
  {
    const sh = new THREE.Shape(), m = 48;
    for (let i = 0; i <= m; i++) { const t = i / m * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); const x = W * Math.sign(c) * Math.abs(c) ** 0.5, y = Hh * Math.sign(s) * Math.abs(s) ** 0.5; i ? sh.lineTo(x, y) : sh.moveTo(x, y); }
    const slot = (x, y0, y1, r) => { const p = new THREE.Path(); p.absarc(x, y1 - r, r, 0, Math.PI, false); p.absarc(x, y0 + r, r, Math.PI, Math.PI * 2, false); p.closePath(); return p; };
    for (const x of [-0.052, 0.052]) { sh.holes.push(slot(x, -0.07, -0.01, 0.006)); sh.holes.push(slot(x, 0.01, 0.07, 0.006)); }
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.0008, bevelSize: 0.0008, bevelSegments: 1, curveSegments: 6 });
    G.add(mesh(g, steel, [0, 0, -D]));
    for (const x of [-0.052, 0.052]) for (const y of [-0.04, 0.04]) G.add(mesh(cbox(0.01, 0.058, 0.002), blue, [x, y, -D - 0.002]));
    // ribs across the floor
    for (const y of [-0.085, -0.045, 0, 0.045, 0.085]) G.add(mesh(cbox(2 * W * 0.86, 0.004, 0.006), M.gun, [0, y, -D + 0.007]));
  }
  // spine column: machined vertebra housings with lit gaps, two polished rods either side, a cable bundle
  {
    for (let k = 0; k < 7; k++) {
      const y = -0.1 + k * 0.0333;
      const v = new THREE.Group(); v.position.set(0, y, -D + 0.016); G.add(v);
      v.add(mesh(cbox(0.028, 0.024, 0.02), M.gun));
      v.add(mesh(cbox(0.046, 0.008, 0.012), steel, [0, 0, -0.002]));                    // transverse wings
      v.add(mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.022, 6), brushedB, [0, 0, 0.011], [Math.PI / 2, 0, 0]));   // spinous boss
      for (const s of [-1, 1]) v.add(mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.003, 6), M.chrome, [s * 0.009, 0.006, 0.0102], [Math.PI / 2, 0, 0]));
      if (k < 6) G.add(mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.0095, 14), blue, [0, y + 0.0167, -D + 0.016]));   // fills the gap between housings
    }
    for (const s of [-1, 1]) {
      const r = mesh(new THREE.CylinderGeometry(0.0026, 0.0026, 0.22, 10), M.chrome, [s * 0.021, 0, -D + 0.02]); G.add(r);
      const pts = [new THREE.Vector3(s * 0.033, -0.11, -D + 0.006), new THREE.Vector3(s * 0.035, -0.03, -D + 0.012), new THREE.Vector3(s * 0.031, 0.05, -D + 0.01), new THREE.Vector3(s * 0.02, 0.115, -D + 0.006)];
      G.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, 0.0032, 8), M.rubber || M.gun));
      for (let k = 1; k < 6; k++) { const c = new THREE.CatmullRomCurve3(pts).getPointAt(k / 6); G.add(mesh(new THREE.TorusGeometry(0.0036, 0.0009, 5, 12), M.chrome, c.toArray(), [Math.PI / 2, 0, 0])); }
    }
  }
  // rails (out of the tub) and the carriage that rides them
  const rails = [];
  for (const x of [-0.046, 0.046]) for (const y of [-0.06, 0.06]) { const r = mesh(cbox(0.006, 0.008, D + 0.01), brushedB, [x, y, -D / 2 - 0.004]); G.add(r); rails.push(r); }
  const car = new THREE.Group(); G.add(car);
  const carZ0 = -D + 0.03;
  {
    const sh = new THREE.Shape(); const cw = 0.06, ch = 0.095, r = 0.01;
    sh.moveTo(-cw + r, -ch); sh.lineTo(cw - r, -ch); sh.absarc(cw - r, -ch + r, r, -Math.PI / 2, 0); sh.lineTo(cw, ch - r); sh.absarc(cw - r, ch - r, r, 0, Math.PI / 2); sh.lineTo(-cw + r, ch); sh.absarc(-cw + r, ch - r, r, Math.PI / 2, Math.PI); sh.lineTo(-cw, -ch + r); sh.absarc(-cw + r, -ch + r, r, Math.PI, Math.PI * 1.5);
    // an open frame (the spine stays in sight through it): a window either side of a centre spar that carries the core
    for (const sx of [-1, 1]) { const hw = new THREE.Path(), x0 = sx > 0 ? 0.024 : -cw + 0.011, x1 = sx > 0 ? cw - 0.011 : -0.024, y0 = -ch + 0.012, y1 = ch - 0.012;
      hw.moveTo(x0, y0); hw.lineTo(x0, y1); hw.lineTo(x1, y1); hw.lineTo(x1, y0); hw.closePath(); sh.holes.push(hw); }
    const hole = new THREE.Path(); hole.absarc(0, 0, 0.0115, 0, Math.PI * 2, true); sh.holes.push(hole);
    car.add(mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.005, bevelEnabled: true, bevelThickness: 0.001, bevelSize: 0.001, bevelSegments: 1 }), steel, [0, 0, -0.0025]));
    car.add(mesh(new THREE.TorusGeometry(0.0125, 0.002, 8, 28), M.chrome, [0, 0, 0.003]));
    for (const y of [-0.05, 0.05]) car.add(mesh(cbox(0.096, 0.007, 0.004), M.gun, [0, y, 0.001]));   // cross ties over the windows
    car.add(mesh(new THREE.CylinderGeometry(0.0105, 0.0105, 0.004, 24), blue, [0, 0, 0.0], [Math.PI / 2, 0, 0]));                 // the core behind the hole
    for (const x of [-0.046, 0.046]) for (const y of [-0.06, 0.06]) car.add(mesh(cbox(0.012, 0.014, 0.012), M.gun, [x, y, -0.004]));   // rail shoes
    // slanted guides the pods ride down
    // (one rail outboard of each pod's path, so the pod can tilt back without its top swinging into it)
    for (const s of [-1, 1]) {
      car.add(mesh(cbox(0.005, 0.11, 0.006), M.gun, [s * 0.0575, 0.005, 0.006], [0.0, 0, s * 0.12]));
      car.add(mesh(cbox(0.008, 0.006, 0.008), M.gun, [s * 0.050, 0.0627, 0.012], [0.0, 0, s * 0.12]));   // the slide cylinder's anchor block
    }
  }
  // the carriage is driven out by a ball screw down the middle: a motor on the floor turns the screw, the nut is in the
  // carriage's centre spar (lead 4 mm a turn)
  const LEAD = 0.004, scrLen = D + 0.036;
  const motor = new THREE.Group(); motor.position.set(0, -0.075, -D + 0.012); G.add(motor);
  motor.add(mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.02, 16), steel, null, [Math.PI / 2, 0, 0]));
  motor.add(mesh(cbox(0.022, 0.022, 0.004), M.gun, [0, 0, -0.008]));
  const screw = new THREE.Group(); screw.position.set(0, -0.075, -D + 0.022); G.add(screw);
  screw.add(mesh(new THREE.CylinderGeometry(0.0028, 0.0028, scrLen, 10), M.chrome, [0, 0, scrLen / 2], [Math.PI / 2, 0, 0]));
  for (let k = 0; k < 14; k++) screw.add(mesh(new THREE.TorusGeometry(0.0031, 0.0006, 4, 10), brushedB, [0, 0, 0.003 + k * scrLen / 14]));
  const nut = mesh(cbox(0.014, 0.012, 0.01), M.gun, [0, -0.075, 0]); car.add(nut);
  registerDrive({ name: 'Back carriage ball screw', kind: 'motor → ball screw', part: screw, drives: 'carriage (4 rails)',
    check: () => { const z = car.position.z - (-D + 0.022), ok = z >= 0.004 && z <= scrLen - 0.004; return { ok, msg: `nut at ${(z * 1000).toFixed(1)} / ${(scrLen * 1000).toFixed(0)} mm, screw ${(Math.max(0, z - (carZ0 + D - 0.022)) / LEAD).toFixed(1)} turns` }; } });
  // thruster pods
  const pods = [];
  for (const s of [-1, 1]) {
    const p = new THREE.Group(); p.position.set(s * 0.03, 0.01, 0.018); car.add(p);
    const tilt = new THREE.Group(); p.add(tilt);
    const body = [new THREE.Vector2(0.0004, 0.05), new THREE.Vector2(0.011, 0.05), new THREE.Vector2(0.016, 0.042), new THREE.Vector2(0.017, 0.0), new THREE.Vector2(0.015, -0.038), new THREE.Vector2(0.012, -0.044), new THREE.Vector2(0.0004, -0.044)];
    tilt.add(new THREE.Mesh(new THREE.LatheGeometry(body, 24), M.gun));
    for (const y of [-0.03, -0.018, -0.006, 0.006, 0.018, 0.03]) tilt.add(mesh(new THREE.TorusGeometry(0.0172, 0.0012, 6, 24), brushedB, [0, y, 0], [Math.PI / 2, 0, 0]));   // cooling bands
    for (const y of [-0.024, 0.0, 0.024]) tilt.add(mesh(new THREE.CylinderGeometry(0.0168, 0.0168, 0.003, 24, 1, true), blue, [0, y + 0.006, 0]));
    // intake on top: black throat, polished lip, lit fan
    tilt.add(mesh(new THREE.TorusGeometry(0.011, 0.002, 8, 24), M.chrome, [0, 0.05, 0], [Math.PI / 2, 0, 0]));
    tilt.add(mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.002, 16), M.black, [0, 0.0495, 0]));
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; tilt.add(mesh(cbox(0.0085, 0.0012, 0.0024), brushedB, [Math.cos(a) * 0.005, 0.0505, Math.sin(a) * 0.005], [0, -a, 0.4])); }
    // nozzle: petals round a lit throat
    const noz = new THREE.Group(); noz.position.y = -0.044; tilt.add(noz);
    noz.add(mesh(new THREE.CylinderGeometry(0.012, 0.0105, 0.006, 20), M.chrome, [0, -0.003, 0]));
    const petals = [];
    for (let k = 0; k < 10; k++) {
      const a = k / 10 * Math.PI * 2, pv = new THREE.Group(); pv.position.set(Math.cos(a) * 0.0105, -0.006, Math.sin(a) * 0.0105); pv.rotation.y = -a; noz.add(pv);
      pv.add(mesh(cbox(0.0015, 0.012, 0.0068), steel, [0, -0.006, 0])); petals.push(pv);
    }
    const throat = mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.002, 20), blue, [0, -0.007, 0]); noz.add(throat);
    // a small hydraulic jack that tilts the pod: pinned on the pod's slide shoe, pushing a lug behind the pod
    const sideN = s > 0 ? 'L' : 'R';
    // the shoe rides the outboard rail; the pod turns on a trunnion pin in it
    const shoe = mesh(cbox(0.006, 0.016, 0.018), M.gun, [s * 0.0275, 0, -0.007]); p.add(shoe);
    tilt.add(mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.018, 12), M.chrome, [s * 0.019, 0, 0], [0, 0, Math.PI / 2]));
    const lug = mesh(cbox(0.006, 0.008, 0.008), M.gun, [0, 0.036, -0.016]); tilt.add(lug);
    const jack = new Ram(`Back pod ${sideN} tilt jack`, p, { body: M.gun, rod: M.chrome, ring: brushedB }, 0.0026, 'pod tilt');
    // and a slide cylinder down the guide, from the guide's top to the shoe
    const slide = new Ram(`Back pod ${sideN} drop cylinder`, car, { body: M.gun, rod: M.chrome, ring: brushedB }, 0.003, 'pod drop');
    pods.push({ p, tilt, petals, s, jack, slide, lug });
  }
  // door arms: two per door, a cylinder and a parallel link, from pivots on the floor to brackets on the door
  const arms = [];
  const nearestOf = (q) => { let best = S.verts[0], bd = 1e9; const v = new THREE.Vector3(); for (const i of S.verts) { const d = v.fromBufferAttribute(P, i).distanceToSquared(q); if (d < bd) { bd = d; best = i; } } return best; };
  for (const [k, h] of [[0, 1], [1, -1]]) for (const yo of [-0.07, 0.07]) {
    // door bracket: on the inside face, a little over halfway from the hinge to the spine
    const q = new THREE.Vector3(h * BK.w * 0.38, BK.y + yo, 0), ni = nearestOf(q);
    const pf = new THREE.Vector3().fromBufferAttribute(P, ni).add(new THREE.Vector3().fromBufferAttribute(skin.geometry.attributes.normal, ni).multiplyScalar(-0.0055));
    const base = new THREE.Vector3(-h * 0.055, yo, -D + 0.008);          // frame x' is the character's -x
    const nm = `Back door ${k ? 'R' : 'L'} ${yo > 0 ? 'upper' : 'lower'}`;
    const cyl = new Ram(`${nm} cylinder`, G, { body: M.gun, rod: M.chrome, ring: brushedB }, 0.0045, 'door');
    // the second arm is a gas strut (it holds the door against the cylinder; a rigid link could not, the door turns on its own hinge)
    const strut = new Ram(`${nm} gas strut`, G, { body: steel, rod: M.chrome, ring: brushedB }, 0.0026, 'door hold');
    const eye0 = mesh(new THREE.CylinderGeometry(0.0034, 0.0034, 0.012, 12), M.chrome, base.toArray(), [Math.PI / 2, 0, 0]);
    const eye1 = mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.012, 12), M.chrome);
    const clev = mesh(cbox(0.012, 0.012, 0.006), M.gun, [base.x, base.y, base.z - 0.003]);
    G.add(eye0, eye1, clev);
    arms.push({ k, h, pf, ni, base, cyl, strut, eye0, eye1, clev, kb: null });
  }
  // door hinge knuckles (skinned, on the hinge lines)
  const kp = new SkinParts(skin);
  for (const k of [0, 1]) for (const t of [0.0, 0.5, 1.0]) {
    const c = F.H[k].clone().addScaledVector(F.a, t * S.hlen);
    kp.add(CYL, along(c.clone().addScaledVector(F.a, -0.008), c.clone().addScaledVector(F.a, 0.008), 0.0034), nearestOf(c));
  }
  const knuckles = kp.make(brushedB, 'MechBackHinges');

  // --- インターロック hardware. The doors are held shut by two lock solenoids on the spine (top and bottom): each has a
  // plunger out of either end that runs through an eye (keeper) on the inner face of each door. The carriage is held
  // in the tub by a latch solenoid on the floor whose plunger runs through an eye under the carriage's top bar.
  // A sequence controller runs the steps in order, each on the end switch of the one before (mechSeq.js).
  const xfDoor = (k, ni, q, out) => { out.copy(q).applyMatrix4(F.m4[k]); skin.applyBoneTransform(ni, out); skin.localToWorld(out); return G.worldToLocal(out); };
  const keepers = [];
  flaps.set('b', 0); G.updateWorldMatrix(true, true);
  for (const [k, h] of [[0, 1], [1, -1]]) for (const yy of [-0.103, 0.103]) {
    const ni = nearestOf(new THREE.Vector3(h * 0.014, BK.y + yy, 0));
    const sP = new THREE.Vector3().fromBufferAttribute(P, ni), nN = new THREE.Vector3().fromBufferAttribute(skin.geometry.attributes.normal, ni);
    const c = sP.clone().addScaledVector(nN, -0.0075);                       // the eye's centre, under the skin
    const g = new THREE.Group(); G.add(g);
    g.add(mesh(new THREE.TorusGeometry(0.0028, 0.0012, 8, 16), M.chrome, null, [0, Math.PI / 2, 0]));
    g.add(mesh(cbox(0.004, 0.003, 0.0055), M.gun, [0, 0, 0.0055]));
    // three bind points (centre, across, out) to carry the eye's frame through the door's turn
    const K = { k, ni, g, y: yy, c, cx: c.clone().add(new THREE.Vector3(-0.01, 0, 0)), cn: c.clone().addScaledVector(nN, 0.01) };
    K.p0 = xfDoor(k, ni, c, new THREE.Vector3()); keepers.push(K);
  }
  flaps.set('b', -1);
  const locks = [];
  const lockBody = (len) => { const b = new THREE.Group(); b.add(mesh(cbox(len, 0.006, 0.006), M.gun)); for (const sx of [-1, 1]) b.add(mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.0016, 12), brushedB, [sx * (len / 2 + 0.0008), 0, 0], [0, 0, Math.PI / 2])); return b; };
  const plunger = (len) => { const pl = new THREE.Group(); pl.add(mesh(new THREE.CylinderGeometry(0.0011, 0.0011, len, 10), M.chrome, [-len / 2, 0, 0], [0, 0, Math.PI / 2])); return pl; };   // the tip at the group's origin, the rod along -x
  for (const yy of [-0.103, 0.103]) {
    const ks = keepers.filter((K) => K.y === yy), y = (ks[0].p0.y + ks[1].p0.y) / 2, z = (ks[0].p0.z + ks[1].p0.z) / 2;
    const xk = Math.max(Math.abs(ks[0].p0.x), Math.abs(ks[1].p0.x));
    const body = lockBody(0.012); body.position.set(0, y, z); G.add(body);
    G.add(mesh(cbox(0.006, 0.004, z + D - 0.004), M.gun, [0, y, (z - D + 0.004) / 2 - 0.003]));   // the post down to the floor
    const pls = [1, -1].map((sx) => { const pl = plunger(0.016); pl.scale.x = sx; body.add(pl); return pl; });
    locks.push({ pls, ext: xk + 0.0022, ret: 0.0075 });
  }
  // carriage latch
  const latchY = 0.089, latchZ = carZ0 - 0.0075;
  car.add(mesh(new THREE.TorusGeometry(0.0028, 0.0012, 8, 16), M.chrome, [0.036, latchY, -0.0075], [0, Math.PI / 2, 0]));
  car.add(mesh(cbox(0.004, 0.003, 0.0042), M.gun, [0.036, latchY, -0.0046]));
  const latchB = lockBody(0.012); latchB.position.set(0.054, latchY, latchZ); G.add(latchB);
  G.add(mesh(cbox(0.008, 0.006, latchZ - 0.003 - (-D + 0.004)), M.gun, [0.054, latchY, (latchZ - 0.003 + (-D + 0.004)) / 2]));
  const latchPl = plunger(0.018); latchPl.scale.x = -1; latchB.add(latchPl);        // pointing -x, into the carriage's eye
  const latch = { ext: 0.054 - 0.032, ret: 0.054 - 0.0445 };
  // the sequence and its status lamps (red waiting, amber moving, green done) on the carriage's top bar
  let doorAng = 0, lockReal = 0, latchReal = 0;
  const seq = new Sequence('Back deploy', [
    { key: 'lock', label: 'door unlock', kind: 'solenoid', dur: 0.03, fb: () => lockReal },
    { key: 'door', label: 'doors open', kind: 'snap', c: 1.6, dur: 0.34, fb: () => doorAng / DOOR_MAX },
    { key: 'latch', label: 'latch release', kind: 'solenoid', dur: 0.03, fb: () => latchReal },
    { key: 'car', label: 'carriage out', kind: 'motor', dur: 0.22, fb: () => (car.position.z - carZ0) / (D + 0.018) },
    { key: 'pod', label: 'pod drop', kind: 'hydraulic', dur: 0.24 },
    { key: 'tilt', label: 'pod tilt', kind: 'hydraulic', dur: 0.2, at: { key: 'pod', frac: 0.7 } },
    { key: 'lit', label: 'light up', kind: 'motor', dur: 0.4, at: { key: 'car', frac: 0.5 } },
  ]);
  const LAMP = [new THREE.Color(0xff2a10), new THREE.Color(0xffa000), new THREE.Color(0x20ff50)];
  const lamps = seq.steps.map((st, i) => {
    const m = new THREE.MeshStandardMaterial({ name: 'MechLEDStatus', color: 0x080808, emissive: LAMP[0].clone(), emissiveIntensity: 0, roughness: 0.3 });
    const o = mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.0016, 10), m, [-0.0105 + i * 0.0035, latchY, 0.0042], [Math.PI / 2, 0, 0]); car.add(o); return { o, m, key: st.key };
  });
  car.add(mesh(cbox(0.026, 0.004, 0.0012), M.black, [0, latchY, 0.0036]));

  const tA = new THREE.Vector3(), tB = new THREE.Vector3(), d = new THREE.Vector3(), up = new THREE.Vector3(0, 0, 1);
  let value = 0, kit = null;
  const place = (v, t) => {
    const on = v > 0.001;
    rimM.visible = gasket.visible = wall.visible = knuckles.visible = on; G.visible = on;
    const q = seq.eval(v);
    doorAng = on ? DOOR_MAX * q.door : 0;
    flaps.set('b', on ? doorAng : -1);
    if (!on) return;
    const pCar = q.car, pPod = q.pod, pTilt = q.tilt, pLit = q.lit;
    // lock and latch plungers (a solenoid's stroke may bounce a little past its end: clamp to the stops)
    lockReal = Math.min(1, Math.max(0, q.lock)); latchReal = Math.min(1, Math.max(0, q.latch));
    for (const L of locks) for (const pl of L.pls) pl.position.x = pl.scale.x * (L.ext + (L.ret - L.ext) * lockReal);
    latchPl.position.x = -(latch.ext + (latch.ret - latch.ext) * latchReal);
    for (const K of keepers) {
      xfDoor(K.k, K.ni, K.c, tA); xfDoor(K.k, K.ni, K.cx, tB); xfDoor(K.k, K.ni, K.cn, d);
      const X = tB.sub(tA).normalize(), Z = d.sub(tA); Z.addScaledVector(X, -Z.dot(X)).normalize();
      K.g.position.copy(tA); K.g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, new THREE.Vector3().crossVectors(Z, X), Z));
    }
    for (const Lp of lamps) { const st = seq.state(Lp.key); Lp.m.emissive.copy(LAMP[st]); Lp.m.emissiveIntensity = 5 * MECH.uGlowGain.value; }
    car.position.z = carZ0 + (D + 0.018) * pCar;
    screw.rotation.z = (car.position.z - carZ0) / LEAD * Math.PI * 2;
    for (const P2 of pods) {
      // straight down the slanted guide (the guide leans 0.12 rad), the pod's shoe on it
      const gx = -P2.s * Math.sin(0.12), gy = Math.cos(0.12), tr = -0.05 * pPod;
      P2.p.position.set(P2.s * 0.03 + gx * tr, 0.01 + gy * tr, 0.018);
      P2.tilt.rotation.x = -0.55 * pTilt;
      // slide cylinder: from a block at the guide's top to the shoe
      P2.slide.place(new THREE.Vector3(P2.s * 0.050, 0.0627, 0.012), P2.p.position.clone().add(new THREE.Vector3(P2.s * 0.0275, 0.008, -0.006)));
      // tilt jack: from below the shoe to the lug, which turns with the pod
      P2.lug.updateMatrix(); P2.tilt.updateMatrix();
      const lugP = new THREE.Vector3(0, 0.036, -0.022).applyMatrix4(P2.tilt.matrix);
      P2.jack.place(new THREE.Vector3(0, -0.01, -0.016), lugP);
      for (const pv of P2.petals) pv.rotation.z = 0.35 * pTilt;   // petals open
    }
    blue.emissiveIntensity = (10 * pLit + 4 * pLit * (0.5 + 0.5 * Math.sin(t * 5))) * MECH.uGlowGain.value;
    // the arms: pivot on the floor, bracket on the door (through the door's turn and the skinning)
    for (const A of arms) {
      tB.copy(A.pf).applyMatrix4(F.m4[A.k]); skin.applyBoneTransform(A.ni, tB); skin.localToWorld(tB); G.worldToLocal(tB);
      tA.copy(A.base);
      d.subVectors(tB, tA); const L = Math.max(1e-4, d.length()); d.divideScalar(L);
      A.cyl.place(tA, tB);
      if (A.kb && A.cyl.n) spanMid(A.kb, tA, tA.clone().addScaledVector(d, A.cyl.Ls), 0.009);   // the CAD tie-rod cylinder is its barrel
      const off = new THREE.Vector3(0, A.base.y > 0 ? -0.009 : 0.009, 0);
      A.strut.place(tA.clone().add(off), tB.clone().add(off));
      A.eye1.position.copy(tB); A.eye1.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1));
    }
    seq.verify();
  };
  const addKit = (geos) => {
    if (!geos || kit) return; kit = {};
    const kitMesh = (g, m, sx, sy, sz) => { const e = g.userData.ext, o = new THREE.Mesh(g, m); o.scale.set(sx / (2 * e[0]), sy / (2 * e[1]), sz / (2 * e[2])); o.userData.ext = e; return o; };
    // arm cylinders: the foot's tie-rod hydraulic cylinder
    if (geos.cylinder) for (const A of arms) { A.kb = kitMesh(geos.cylinder, M.gun, 1, 1, 1); A.kb.userData.ram = A.cyl; G.add(A.kb); if (A.cyl.meshes[0]) A.cyl.meshes[0].visible = false; }
    // spine: the foot's chain links between the vertebrae, the valve manifold at the base, a column at the top
    if (geos.chain) for (let k = 0; k < 6; k++) { const o = kitMesh(geos.chain, brushedB, 0.03, 0.03, 0.012); o.position.set(0, -0.1 + (k + 0.5) * 0.0333, -D + 0.03); G.add(o); }
    if (geos.manifold) { const o = kitMesh(geos.manifold, M.gun, 0.05, 0.022, 0.016); o.position.set(0, -0.112, -D + 0.012); G.add(o); }
    // pod mounts: the robot arm's turntable discs under each pod, knuckles on the rail shoes
    if (geos.os10) for (const P2 of pods) { const o = kitMesh(geos.os10, brushedB, 0.026, 0.026, 0.006); o.position.set(0, 0.0, -0.012); P2.p.add(o); }
    if (geos.knuckleHex) for (const x of [-0.046, 0.046]) for (const y of [-0.06, 0.06]) { const o = kitMesh(geos.knuckleHex, M.gun, 0.01, 0.016, 0.008); o.position.set(x, y, 0.004); car.add(o); }
    if (geos.bellows) for (const P2 of pods) { const o = kitMesh(geos.bellows, M.rubber || M.gun, 0.008, 0.03, 0.008); o.position.set(-P2.s * 0.012, 0.02, -0.004); o.rotation.z = P2.s * 0.3; P2.p.add(o); }
  };
  // Where the door cylinders are pinned on the floor. A cylinder works only if its pin-to-pin length changes as the door
  // turns. The first layout kept it at 29 mm through the whole swing, so the cylinder could not have moved the door.
  // So follow each door bracket through the swing and put the floor pin where the length changes most, and keeps
  // changing one way.
  {
    // sampled by door angle, up to the overshoot of the opening move (the door swings 12 % past and settles back)
    const pin = new THREE.Vector3();
    const traj = arms.map(() => []);
    for (let k = 0; k <= 8; k++) {
      flaps.set('b', DOOR_MAX * 1.13 * k / 8); G.updateWorldMatrix(true, true);
      arms.forEach((A, i) => { pin.copy(A.pf).applyMatrix4(F.m4[A.k]); skin.applyBoneTransform(A.ni, pin); skin.localToWorld(pin); G.worldToLocal(pin); traj[i].push(pin.clone()); });
    }
    arms.forEach((A, i) => {
      let best = A.base.clone(), bs = -1;
      for (let x = -W * 0.8; x <= W * 0.8; x += 0.003) for (const z of [-D + 0.008, -D + 0.02]) {
        const b = new THREE.Vector3(x, A.base.y, z), L = traj[i].map((q) => q.distanceTo(b));
        let mono = true; for (let k = 2; k < L.length; k++) if ((L[k] - L[k - 1]) * (L[1] - L[0]) < 0) mono = false;
        const sc = Math.abs(L[L.length - 1] - L[0]) / Math.min(...L);
        if (mono && Math.min(...L) > 0.018 && sc > bs) { bs = sc; best = b; }
      }
      A.base.copy(best); A.eye0.position.copy(best); A.clev.position.set(best.x, best.y, best.z - 0.003);
    });
    flaps.set('b', -1);
  }
  const rams = []; for (const A of arms) rams.push(A.cyl, A.strut); for (const P2 of pods) rams.push(P2.jack, P2.slide);
  sizeRams(rams, () => { for (let k = 0; k <= 50; k++) { G.updateWorldMatrix(true, true); place(k / 50, 0); } });
  place(0, 0); for (const r of rams) r.resetStats(); seq.resetStats();
  return {
    get value() { return value; },
    set(v) { value = Math.max(0, Math.min(1, v)); },
    addKit,
    update() { place(value, MECH.uMechT ? MECH.uMechT.value : 0); },
    // the lit core and the two thruster throats (world) and how bright, for the viewer's glow lights
    glowPoints(ps) { if (value < 0.6) return 0; car.getWorldPosition(ps[0]); pods[0].p.getWorldPosition(ps[1]); pods[1].p.getWorldPosition(ps[2]); return blue.emissiveIntensity; },
  };
}
