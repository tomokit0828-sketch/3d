// Leg shells and lumbar vents (viewer only, not exported). Three more openings in the whole-body deployment, each a
// layered build-up: the outer shell (the skin, and the trousers / T-shirt over it) opens on its own hinges, a second
// layer under it moves (a plate, louvres) and the working machine is underneath. The mechanisms are original; the
// supplied references were read only for the general ideas of how armour opens (shells on hinges and hubs, layered
// plating, coolant and wiring under the shell, louvres that fan open).
//  - Calf shells: the back of each calf parts down the middle and the two halves swing out sideways on hinge lines
//    along the shin, each pushed by a small cylinder. Inside: a gunmetal spine plate, two calf cylinders that really
//    work the ankle (pinned on the shin, the rods go down to the heel and follow the foot as it flexes), a three-colour
//    wiring harness in clips, two control boards with chips and status lights, and a coolant loop.
//  - Thigh plate: a blade of the outer thigh lifts off on a telescoping hub shaft and turns on that hub (driven by a
//    pinion on a ring gear), uncovering a cavity with the knee cylinder (pinned on the thigh, working the shin).
//  - Lumbar vents: two covers over the small of the back lift up on top hinges (gas struts); behind them four
//    perforated louvres a side fan open one after another (each on its own rotary actuator), and a radiator with a
//    lit centrifugal fan spins up behind the louvres.
// The covers are the body's own triangles (and the clothes' triangles over them), copied and skinned to the same
// bones as for the back doors; the body and the clothes are not changed, the shader only hides the copied area while
// a part is open (mshell).
import * as THREE from 'three';
import { cbox, boltCircle } from './mechHardware.js';
import { Ram, registerDrive, sizeRams } from './mechDrive.js';
import { Sequence } from './mechSeq.js';
import { buildFlaps, SkinParts, nearIdx, CYL, HEX, along } from './mechCannon.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
// bind-space joint centres of the left leg (the right is the mirror image in x)
const HIP = V3(0.0693, 0.9031, 0.0502), KNEE = V3(0.1348, 0.4912, 0.0176), ANK = V3(0.1968, 0.1023, -0.0308);
// calf frame: D down the shin, B out of the back of the calf, E lateral
const cD = ANK.clone().sub(KNEE).normalize();
const cB = V3(0, 0, -1).addScaledVector(cD, cD.z).normalize();
const cE = new THREE.Vector3().crossVectors(cD, cB).normalize();
const CALF = { T0: 0.175, TH: 0.115, U0: 0.004, W: 0.03, V0: 0.012 };
// thigh frame: D2 down the thigh, E2 lateral, F2 forward
const tD = KNEE.clone().sub(HIP).normalize();
const tE = V3(1, 0, 0).addScaledVector(tD, -tD.x).normalize();
const tF = new THREE.Vector3().crossVectors(tD, tE).normalize();
const THIGH = { TA: 0.2, TB: 0.31, W0: 0.004, R: 0.024, UMIN: 0.025, UMAX: 0.14 };
// lumbar: a rounded rectangle on the small of the back
const LUMB = { W: 0.066, Y: 1.04, H: 0.033, Z: 0.03 };

const g3 = (v) => `vec3(${v.x.toFixed(5)}, ${v.y.toFixed(5)}, ${v.z.toFixed(5)})`;
export const SHELL_GLSL = /* glsl */`
uniform float uLegs;
uniform float uVents;
float mcalfF(vec3 p) {
  vec3 q = vec3(abs(p.x), p.y, p.z) - ${g3(KNEE)};
  float t = dot(q, ${g3(cD)}), u = dot(q, ${g3(cE)}), v = dot(q, ${g3(cB)});
  vec2 r = vec2((u - ${CALF.U0.toFixed(4)}) / ${CALF.W.toFixed(4)}, (t - ${CALF.T0.toFixed(4)}) / ${CALF.TH.toFixed(4)});
  return max(pow(abs(r.x), 4.0) + pow(abs(r.y), 4.0) - 1.0, ${CALF.V0.toFixed(4)} - v);
}
float mthighF(vec3 p) {
  vec3 q = vec3(abs(p.x), p.y, p.z) - ${g3(HIP)};
  float t = dot(q, ${g3(tD)}), u = dot(q, ${g3(tE)}), w = dot(q, ${g3(tF)});
  float tt = clamp(t, ${THIGH.TA.toFixed(4)}, ${THIGH.TB.toFixed(4)});
  float d = length(vec2(t - tt, w - ${THIGH.W0.toFixed(4)})) - ${THIGH.R.toFixed(4)};
  return max(d, max(${THIGH.UMIN.toFixed(4)} - u, u - ${THIGH.UMAX.toFixed(4)}));
}
float mlumbF(vec3 p) {
  vec2 q = vec2(p.x / ${LUMB.W.toFixed(4)}, (p.y - ${LUMB.Y.toFixed(4)}) / ${LUMB.H.toFixed(4)});
  return max(pow(abs(q.x), 4.0) + pow(abs(q.y), 4.0) - 1.0, p.z - ${LUMB.Z.toFixed(4)});
}
// the hatches (mechHatch.js): up to 16 superellipse patches, each in its own frame on the skin (set from the CPU)
uniform float uHatch;
uniform vec3 uHO[16];
uniform vec3 uHU[16];
uniform vec3 uHV[16];
uniform vec3 uHW[16];
uniform vec4 uHS[16];
bool mhatch(vec3 p) {
  for (int i = 0; i < 16; i++) {
    if (uHS[i].x <= 0.0) continue;
    vec3 q = p - uHO[i];
    float w = dot(q, uHW[i]);
    if (w < uHS[i].z || w > uHS[i].w) continue;
    vec2 r = vec2(dot(q, uHU[i]) / uHS[i].x, dot(q, uHV[i]) / uHS[i].y);
    if (pow(abs(r.x), 4.0) + pow(abs(r.y), 4.0) < 1.0) return true;
  }
  return false;
}
bool mshell(vec3 p, float flap) {
  if (flap > 0.5) return false;
  if (uHatch > 0.0 && mhatch(p)) return true;
  if (uLegs > 0.0 && (mcalfF(p) < 0.0 || mthighF(p) < 0.0)) return true;
  return uVents > 0.0 && mlumbF(p) < 0.0;
}
`;
// the same regions on the CPU (left-leg space: x already mirrored)
const calfLoc = (m) => { const q = m.clone().sub(KNEE); return { t: q.dot(cD), u: q.dot(cE), v: q.dot(cB) }; };
const fCalf = (m) => { const { t, u, v } = calfLoc(m); return Math.max(Math.abs((u - CALF.U0) / CALF.W) ** 4 + Math.abs((t - CALF.T0) / CALF.TH) ** 4 - 1, CALF.V0 - v); };
const thighLoc = (m) => { const q = m.clone().sub(HIP); return { t: q.dot(tD), u: q.dot(tE), w: q.dot(tF) }; };
const fThigh = (m) => { const { t, u, w } = thighLoc(m); const tt = Math.min(THIGH.TB, Math.max(THIGH.TA, t)); return Math.max(Math.hypot(t - tt, w - THIGH.W0) - THIGH.R, Math.max(THIGH.UMIN - u, u - THIGH.UMAX)); };
const fLumb = (p) => Math.max(Math.abs(p.x / LUMB.W) ** 4 + Math.abs((p.y - LUMB.Y) / LUMB.H) ** 4 - 1, p.z - LUMB.Z);
const mir = (v, s) => V3(v.x * s, v.y, v.z);

const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const mesh = (geo, m, pos, rot) => { const o = new THREE.Mesh(geo, m); if (pos) o.position.set(...pos); if (rot) o.rotation.set(...rot); return o; };
const tube = (pts, r, m) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.max(8, pts.length * 8), r, 7), m);
const isShown = (o) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };

// a frame in bind space (origin, up, out) -> a group on a bone that carries it through the pose
export function boneFrame(skin, boneName, O, Yv, Zv, name) {
  const bones = skin.skeleton.bones, bi = bones.findIndex((b) => b.name === boneName);
  if (bi < 0) return null;
  const Z = Zv.clone().normalize(), Y = Yv.clone().addScaledVector(Z, -Yv.dot(Z)).normalize(), X = new THREE.Vector3().crossVectors(Y, Z);
  const Gb = new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(O);
  const G = new THREE.Group(); G.name = name; G.userData.noExport = true; G.visible = false;
  new THREE.Matrix4().multiplyMatrices(skin.skeleton.boneInverses[bi], skin.bindMatrix).multiply(Gb).decompose(G.position, G.quaternion, G.scale);
  bones[bi].add(G);
  G.userData.Gb = Gb; G.userData.GbI = Gb.clone().invert(); G.userData.X = X; G.userData.Y = Y; G.userData.Z = Z;
  return G;
}
// a marker on a bone at a bind point (the far pin of a cylinder on the next limb)
export function boneMarker(skin, boneName, p, name) { const G = boneFrame(skin, boneName, p, V3(0, 1, 0), V3(0, 0, 1), name); if (G) G.visible = true; return G; }

// pose the copied cover: every vertex of half k by matrix m[k] (bind space)
const _v = new THREE.Vector3(), _n3 = new THREE.Matrix3();
export function poseFlap(F, m, key) {
  if (key !== undefined && F._key === key) return; F._key = key;
  const pa = F.f.geometry.attributes.position, na = F.f.geometry.attributes.normal;
  const n0 = new THREE.Matrix3().getNormalMatrix(m[0]), n1 = new THREE.Matrix3().getNormalMatrix(m[1]);
  for (let i = 0; i < F.half.length; i++) {
    const k = F.half[i] > 0 ? 0 : 1;
    _v.fromArray(F.base, i * 3).applyMatrix4(m[k]).toArray(pa.array, i * 3);
    _v.fromArray(F.baseN, i * 3).applyMatrix3(k ? n1 : n0).normalize().toArray(na.array, i * 3);
  }
  pa.needsUpdate = true; na.needsUpdate = true;
  F.m4[0].copy(m[0]); F.m4[1].copy(m[1]);
}
export const hingeM = (H, a, ang, lift) => { const m = new THREE.Matrix4().makeTranslation(H.x + (lift ? lift.x : 0), H.y + (lift ? lift.y : 0), H.z + (lift ? lift.z : 0)); return m.multiply(new THREE.Matrix4().makeRotationAxis(a, ang)).multiply(new THREE.Matrix4().makeTranslation(-H.x, -H.y, -H.z)); };

// a slot for buildFlaps on any skinned mesh of the figure (the body or a garment over it)
export function makeSlot(mesh, name, test, fn, split, hinge) {
  const P = mesh.geometry.attributes.position, n = P.count, own = new Float32Array(n), verts = [], p = new THREE.Vector3();
  for (let i = 0; i < n; i++) { p.fromBufferAttribute(P, i); if (test(p)) own[i] = 1; if (own[i] && fn(p) < 0) verts.push(i); }
  if (verts.length < 12) return null;
  const surf = (pred) => { const a = new THREE.Vector3(); let k = 0; for (const i of verts) { p.fromBufferAttribute(P, i); if (pred(p)) { a.add(p); k++; } } return k ? a.divideScalar(k) : null; };
  const S = { name, own, verts, fn, split, surf };
  Object.assign(S, hinge(S));
  return S;
}
export function nearestIn(mesh, verts, q) { const P = mesh.geometry.attributes.position, v = new THREE.Vector3(); let best = verts[0], bd = 1e9; for (const i of verts) { const d = v.fromBufferAttribute(P, i).distanceToSquared(q); if (d < bd) { bd = d; best = i; } } return best; }

// the cut edge of a body opening: polished frame, black gasket, and the cavity walls from the rim down to the floor
// (in the frame G: the floor at z' = -D, the walls drawn in toward (0, yc'))
export function cavity(skin, F, G, D, yc, M, tubM, name) {
  const sp = new SkinParts(skin), gk = new SkinParts(skin), sg = skin.geometry;
  const WP = [], WI = [], WW = [];
  const wv = (q, i) => { WP.push(q.x, q.y, q.z); for (let j = 0; j < 4; j++) { WI.push(sg.attributes.skinIndex.getComponent(i, j)); WW.push(sg.attributes.skinWeight.getComponent(i, j)); } };
  const { Gb, GbI } = G.userData, a = new THREE.Vector3(), b = new THREE.Vector3(), Yu = V3(0, 1, 0); let acc = 0;
  const floorOf = (q) => { const l = q.clone().applyMatrix4(GbI); l.set(l.x * 0.9, yc + (l.y - yc) * 0.92, -D); return l.applyMatrix4(Gb); };
  for (const [A, B] of F.rim) {
    a.copy(A.p).addScaledVector(A.n, -0.0006); b.copy(B.p).addScaledVector(B.n, -0.0006);
    const na = nearIdx(A), L = a.distanceTo(b); if (L < 1e-5) continue;
    sp.add(CYL, along(a, b, 0.0015), na);
    gk.add(CYL, along(a.clone().addScaledVector(A.n, -0.0022), b.clone().addScaledVector(B.n, -0.0022), 0.0011), na);
    acc += L;
    if (acc > 0.016) { acc = 0; const nn = A.n.clone().add(B.n).normalize(), c = a.clone().lerp(b, 0.5).addScaledVector(nn, 0.001); sp.add(HEX, new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromUnitVectors(Yu, nn), new THREE.Vector3(0.0017, 0.001, 0.0017)), na); }
    const a2 = a.clone().addScaledVector(A.n, -0.0028), b2 = b.clone().addScaledVector(B.n, -0.0028), fa = floorOf(a2), fb = floorOf(b2);
    for (const q of [a2, b2, fb, a2, fb, fa]) wv(q, na);
  }
  const rim = sp.make(M.chrome, name + 'Bezel'), gasket = gk.make(M.black, name + 'Gasket');
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(WP, 3));
  wg.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(WI, 4));
  wg.setAttribute('skinWeight', new THREE.Float32BufferAttribute(WW, 4));
  wg.computeVertexNormals();
  const wall = new THREE.SkinnedMesh(wg, tubM); wall.name = name + 'Wall'; wall.userData.noExport = true; wall.frustumCulled = false; wall.visible = false;
  wall.bind(skin.skeleton, skin.bindMatrix); skin.parent.add(wall); wall.position.copy(skin.position); wall.quaternion.copy(skin.quaternion); wall.scale.copy(skin.scale);
  return [rim, gasket, wall];
}
// the garment's cut edge: a piped (bound) edge, so the cloth reads as cloth with a hem, not a cut-away surface
export function piping(mesh, F, M, name) {
  const sp = new SkinParts(mesh), a = new THREE.Vector3(), b = new THREE.Vector3();
  for (const [A, B] of F.rim) { a.copy(A.p).addScaledVector(A.n, -0.0008); b.copy(B.p).addScaledVector(B.n, -0.0008); if (a.distanceTo(b) > 1e-5) sp.add(CYL, along(a, b, 0.0017), nearIdx(A)); }
  return sp.make(M.black, name);
}
// hinge knuckles along a hinge line (skinned to the body)
export function knuckles(skin, verts, H, a, len, M, name) {
  const kp = new SkinParts(skin);
  for (const Hk of H) for (const t of [-0.45, 0, 0.45]) { const c = Hk.clone().addScaledVector(a, t * len); kp.add(CYL, along(c.clone().addScaledVector(a, -0.006), c.clone().addScaledVector(a, 0.006), 0.0026), nearestIn(skin, verts, c)); }
  return kp.make(M, name);
}
// a perforated plate texture (round holes on a staggered pitch) for the louvres
let perfTex = null;
export function perforation() {
  if (perfTex) return perfTex;
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#000';
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.beginPath(); g.arc(8 + x * 16 + (y % 2) * 8, 8 + y * 16, 5, 0, Math.PI * 2); g.fill(); }
  perfTex = new THREE.CanvasTexture(c); perfTex.wrapS = perfTex.wrapT = THREE.RepeatWrapping; perfTex.repeat.set(6, 1.5);
  return perfTex;
}
// a control board: solder-mask green, black chips with gold leads, a row of status lights, on four standoffs
export function board(w, h, M, mats, n) {
  const g = new THREE.Group();
  g.add(mesh(cbox(w, h, 0.0012), mats.pcb));
  for (let k = 0; k < n; k++) {
    const x = -w * 0.3 + (k % 2) * w * 0.42, y = h * 0.28 - Math.floor(k / 2) * h * 0.4;
    g.add(mesh(cbox(w * 0.3, h * 0.24, 0.0012), M.black, [x, y, 0.0011]));
    for (let j = 0; j < 5; j++) for (const sx of [-1, 1]) g.add(mesh(cbox(0.0006, 0.0011, 0.0004), mats.gold, [x + sx * w * 0.17, y - h * 0.09 + j * h * 0.045, 0.0008]));
  }
  for (let k = 0; k < 4; k++) g.add(mesh(cbox(0.0012, 0.0012, 0.0008), mats.lamp, [w * 0.38, -h * 0.35 + k * 0.0022, 0.001]));
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) g.add(mesh(new THREE.CylinderGeometry(0.0008, 0.0008, 0.004, 6), M.chrome, [sx * w * 0.44, sy * h * 0.42, -0.002], [Math.PI / 2, 0, 0]));
  return g;
}

export function buildShell(skin, garments, M, MECH) {
  const P = skin.geometry.attributes.position, N = skin.geometry.attributes.normal;
  const mats = {
    tub: new THREE.MeshPhysicalMaterial({ name: 'MechShellTub', color: 0x24272c, metalness: 1, roughness: 0.4, clearcoat: 0.3, side: THREE.DoubleSide }),
    steel: new THREE.MeshPhysicalMaterial({ name: 'MechDarkSteel', color: 0x3a3e45, metalness: 1, roughness: 0.36, clearcoat: 0.35, clearcoatRoughness: 0.3 }),
    brushed: new THREE.MeshPhysicalMaterial({ name: 'MechBrushedSteel', color: 0x9aa1aa, metalness: 1, roughness: 0.34, clearcoat: 0.2, clearcoatRoughness: 0.4 }),
    pcb: new THREE.MeshPhysicalMaterial({ name: 'MechBoard', color: 0x0f3a26, metalness: 0.2, roughness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.15 }),
    gold: new THREE.MeshStandardMaterial({ name: 'MechGoldLead', color: 0xd9a646, metalness: 1, roughness: 0.25 }),
    copper: new THREE.MeshStandardMaterial({ name: 'MechCopperLine', color: 0xb8673c, metalness: 1, roughness: 0.3 }),
    amber: new THREE.MeshStandardMaterial({ name: 'MechWireAmber', color: 0xc8861a, metalness: 0.6, roughness: 0.35 }),
    lamp: new THREE.MeshStandardMaterial({ name: 'MechShellLamp', color: 0x050505, emissive: new THREE.Color(0x6dff5a), emissiveIntensity: 0 }),
    blue: new THREE.MeshStandardMaterial({ name: 'MechShellBlue', color: 0x02060c, emissive: new THREE.Color(0x2a8cff), emissiveIntensity: 0 }),
  };
  mats.perf = new THREE.MeshPhysicalMaterial({ name: 'MechPerforated', color: 0x50555d, metalness: 1, roughness: 0.46, clearcoat: 0.15, alphaMap: perforation(), alphaTest: 0.5, side: THREE.DoubleSide });
  const ramM = { body: M.gun, rod: M.chrome, ring: mats.brushed };
  const wear = garments.filter((g) => g && g.isSkinnedMesh && g.skeleton && g.skeleton.bones.length === skin.skeleton.bones.length);
  const all = [], parts = { legs: [], vents: [] }, rams = [];
  const markFlap = (F) => F.f.geometry.setAttribute('mechFlap', new THREE.BufferAttribute(new Float32Array(F.f.geometry.attributes.position.count).fill(1), 1));
  // the cover's copies: one for the body, one for each garment that covers the opening (shown while that garment is)
  function covers(key, test, fn, split, hinge) {
    const out = [];
    for (const m of [skin, ...wear]) {
      const S = makeSlot(m, 'MechShell' + key + '_' + (m === skin ? 'Body' : m.name), test, fn, split, hinge); if (!S) continue;
      const F = buildFlaps(m, { k: S }).out.k; if (!F) continue;
      markFlap(F); F.S = S; F.src = m; out.push(F);
    }
    return out;
  }
  const legs = [];
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R', pre = s > 0 ? 'l' : 'r';
    const Dv = mir(cD, s), Bv = mir(cB, s), Ev = mir(cE, s);
    const onSide = (p) => p.x * s > 0.02 && p.y < 0.62 && p.y > 0.12;
    const fn = (p) => (p.x * s <= 0 ? 1 : fCalf(mir(p, s)));
    // calf shells: split down the middle of the calf, hinged on both long edges
    const calf = covers('Calf' + side, onSide, fn, (q) => calfLoc(mir(q, s)).u - CALF.U0, (S) => {
      const at = (uu) => S.surf((p) => { const l = calfLoc(mir(p, s)); return Math.abs(l.u - uu) < 0.008 && Math.abs(l.t - CALF.T0) < 0.03; });
      const H = [1, -1].map((h) => at(CALF.U0 + h * CALF.W * 0.86) || KNEE.clone());
      const mid = at(CALF.U0) || KNEE.clone();
      return { H, a: Dv, mid };
    });
    // thigh plate: one piece (hub and blade), turned on the hub
    const onThigh = (p) => p.x * s > 0.03 && p.y > 0.45 && p.y < 0.95;
    const fnT = (p) => (p.x * s <= 0 ? 1 : fThigh(mir(p, s)));
    const plate = covers('Thigh' + side, onThigh, fnT, () => 1, (S) => {
      const hub = S.surf((p) => { const l = thighLoc(mir(p, s)); return Math.abs(l.t - THIGH.TA) < 0.01 && Math.abs(l.w - THIGH.W0) < 0.01; }) || HIP.clone();
      return { H: [hub, hub], a: mir(tE, s), mid: hub };
    });
    if (!calf.length || !plate.length) continue;
    const Cb = calf[0], Pb = plate[0];
    // --- calf works: frame on the shin, origin on the calf surface at the middle of the opening, +Z' out of the calf
    const Dc = 0.03;
    const Gc = boneFrame(skin, pre + 'Shin', Cb.S.mid, Dv.clone().negate(), Bv, 'MechShell_Calf' + side); if (!Gc) continue;
    const latC = Math.sign(Gc.userData.X.dot(Ev));               // +1: local +X' is lateral
    const cav = cavity(skin, Cb, Gc, Dc, 0, M, mats.tub, 'MechShellCalf' + side);
    const knC = knuckles(skin, Cb.S.verts, Cb.S.H, Dv, CALF.TH * 1.6, mats.brushed, 'MechShellCalfHinge' + side);
    const pipes = calf.slice(1).concat(plate.slice(1)).map((F) => ({ F, o: piping(F.src, F, M, 'MechShellPiping' + side) }));
    {
      // floor plate with ribs, a gunmetal spine plate down the middle
      const sh = new THREE.Shape(), m = 40, w = CALF.W * 0.86, h = CALF.TH * 0.93;
      for (let i = 0; i <= m; i++) { const t = i / m * Math.PI * 2, c = Math.cos(t), si = Math.sin(t), x = w * Math.sign(c) * Math.abs(c) ** 0.5, y = h * Math.sign(si) * Math.abs(si) ** 0.5; i ? sh.lineTo(x, y) : sh.moveTo(x, y); }
      Gc.add(mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.003, bevelEnabled: false, curveSegments: 4 }), mats.steel, [0, 0, -Dc]));
      Gc.add(mesh(cbox(0.012, 0.21, 0.006), M.gun, [0, 0, -Dc + 0.005]));
      for (let k = 0; k < 9; k++) Gc.add(mesh(cbox(0.016, 0.0025, 0.004), mats.brushed, [0, -0.096 + k * 0.024, -Dc + 0.009]));
      for (let k = 0; k < 6; k++) Gc.add(mesh(new THREE.CylinderGeometry(0.0013, 0.0013, 0.002, 6), M.chrome, [0, -0.085 + k * 0.034, -Dc + 0.0085], [Math.PI / 2, 0, 0]));
    }
    // two calf cylinders: pinned high on the shin frame, rods down to the heel (on the foot bone): they follow the ankle
    const heel = [];
    const calfRams = [-1, 1].map((sx) => {
      const top = V3(sx * 0.013, 0.085, -Dc + 0.013);
      const heelB = mir(V3(0.1968 + sx * latC * 0.012 * 0, 0.07, -0.072), s).add(mir(cE, s).multiplyScalar(sx * latC * 0.012));
      const mk = boneMarker(skin, pre + 'Foot', heelB, 'MechShellHeel' + side); heel.push(mk);
      Gc.add(mesh(cbox(0.01, 0.008, 0.008), M.gun, [top.x, top.y + 0.004, top.z - 0.003]));
      const r = new Ram(`Calf ${side} ${sx * latC > 0 ? 'lateral' : 'medial'} cylinder`, Gc, ramM, 0.0042, 'ankle (plantar flexion)');
      return { r, top, mk, heelB };
    });
    // wiring harness: amber, red and blue, in clips down each side; a coolant loop in copper on the floor
    for (const [k, mat] of [[0, mats.amber], [1, M.red], [2, M.blue]]) {
      const x = latC * (0.019 + k * 0.0032);
      const pts = [V3(x, 0.11, -Dc + 0.006), V3(x + latC * 0.002, 0.05, -Dc + 0.008 + k * 0.001), V3(x, -0.01, -Dc + 0.007), V3(x - latC * 0.002, -0.06, -Dc + 0.008), V3(x, -0.11, -Dc + 0.006)];
      Gc.add(tube(pts, 0.0014, mat));
    }
    for (const y of [-0.08, -0.03, 0.02, 0.07]) Gc.add(mesh(cbox(0.012, 0.003, 0.004), M.black, [latC * 0.0222, y, -Dc + 0.0095]));
    {
      const x0 = -latC * 0.021, pts = [];
      for (let k = 0; k <= 6; k++) pts.push(V3(x0 + (k % 2 ? -latC * 0.004 : 0), 0.1 - k * 0.033, -Dc + 0.006));
      Gc.add(tube(pts, 0.0011, mats.copper));
      Gc.add(tube(pts.map((p) => p.clone().add(V3(-latC * 0.0032, 0, 0))), 0.0011, mats.copper));
    }
    // two control boards on standoffs, one high, one low (behind the cylinders)
    const b1 = board(0.016, 0.026, M, mats, 2); b1.position.set(0, 0.045, -Dc + 0.011); Gc.add(b1);
    const b2 = board(0.016, 0.022, M, mats, 2); b2.position.set(0, -0.055, -Dc + 0.011); Gc.add(b2);
    // door cylinders: one per half, from the floor to a bracket on the inside of the door
    const doorRams = [0, 1].map((k) => {
      const h = k ? -1 : 1, q = KNEE.clone().addScaledVector(cD, CALF.T0).addScaledVector(cE, CALF.U0 + h * CALF.W * 0.35).addScaledVector(cB, 0.08);
      const ni = nearestIn(skin, Cb.S.verts, mir(q, s)), pf = new THREE.Vector3().fromBufferAttribute(P, ni).addScaledVector(new THREE.Vector3().fromBufferAttribute(N, ni), -0.0045);
      const r = new Ram(`Calf ${side} shell ${h * latC > 0 ? 'lateral' : 'medial'} cylinder`, Gc, ramM, 0.0026, 'calf shell');
      const base = V3(-h * latC * 0.0, h * 0.0 + (k ? -0.03 : 0.03), -Dc + 0.012);
      return { k, ni, pf, r, base };
    });
    // --- thigh works: frame on the thigh (twist bone), origin on the hub, +Z' out of the side of the thigh
    const Dt = 0.022, Ev2 = mir(tE, s), Dv2 = mir(tD, s);
    const Gt = boneFrame(skin, pre + 'ThighTwist', Pb.S.mid, Dv2.clone().negate(), Ev2, 'MechShell_Thigh' + side); if (!Gt) continue;
    const ycT = -(THIGH.TB - THIGH.TA) / 2;
    const cavT = cavity(skin, Pb, Gt, Dt, ycT, M, mats.tub, 'MechShellThigh' + side);
    {
      const sh = new THREE.Shape(), r = THIGH.R * 0.86, L = THIGH.TB - THIGH.TA;
      sh.absarc(0, 0, r, 0, Math.PI, false); sh.absarc(0, -L, r, Math.PI, Math.PI * 2, false); sh.closePath();
      Gt.add(mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.003, bevelEnabled: false, curveSegments: 10 }), mats.steel, [0, 0, -Dt]));
    }
    // the hub: a ring gear on the floor that the plate turns with, the pinion and its motor below it, the telescoping
    // shaft that lifts the plate, a polished cap with a bolt circle on the plate
    const ring = new THREE.Group(); ring.position.set(0, 0, -Dt + 0.005); Gt.add(ring);
    ring.add(mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.004, 32), mats.brushed, null, [Math.PI / 2, 0, 0]));
    for (let k = 0; k < 28; k++) { const a = k / 28 * Math.PI * 2; ring.add(mesh(cbox(0.0024, 0.002, 0.0036), mats.brushed, [Math.cos(a) * 0.0178, Math.sin(a) * 0.0178, 0], [0, 0, a])); }
    ring.add(mesh(boltCircle(0.011, 6, 0.0012, 0.0022), M.chrome, null, [Math.PI / 2, 0, 0]));
    const pinion = new THREE.Group(); pinion.position.set(0, -0.0245, -Dt + 0.005); Gt.add(pinion);
    pinion.add(mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.004, 16), M.chrome, null, [Math.PI / 2, 0, 0]));
    for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; pinion.add(mesh(cbox(0.0016, 0.0016, 0.0036), M.chrome, [Math.cos(a) * 0.0055, Math.sin(a) * 0.0055, 0], [0, 0, a])); }
    Gt.add(mesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.008, 18), mats.steel, [0, -0.0245, -Dt + 0.0005], [Math.PI / 2, 0, 0]));   // the motor
    const shaft = [0, 1, 2].map((k) => { const o = mesh(new THREE.CylinderGeometry(0.0062 - k * 0.0013, 0.0062 - k * 0.0013, 1, 18), k ? M.chrome : M.gun, null, [Math.PI / 2, 0, 0]); Gt.add(o); return o; });
    const cap = new THREE.Group(); Gt.add(cap);
    cap.add(mesh(new THREE.CylinderGeometry(0.0105, 0.0115, 0.0025, 28), M.chrome, null, [Math.PI / 2, 0, 0]));
    cap.add(mesh(boltCircle(0.0078, 6, 0.0011, 0.0014), mats.brushed, null, [Math.PI / 2, 0, 0]));
    cap.add(mesh(new THREE.TorusGeometry(0.004, 0.0009, 8, 20), mats.blue));
    // the knee cylinder: pinned on the thigh above the hub, the rod to the front of the shin below the knee
    const kneeB = mir(KNEE.clone().addScaledVector(cD, 0.05).addScaledVector(cE, 0.035).add(V3(0, 0, 0.02)), s);
    const kneeMk = boneMarker(skin, pre + 'Shin', kneeB, 'MechShellKnee' + side);
    const kTop = V3(0, 0.03, -Dt + 0.012);
    Gt.add(mesh(cbox(0.012, 0.01, 0.008), M.gun, [kTop.x, kTop.y + 0.004, kTop.z - 0.003]));
    const kneeRam = new Ram(`Thigh ${side} knee cylinder`, Gt, ramM, 0.005, 'knee (extension)');
    for (const [k, mat] of [[0, M.red], [1, mats.amber]]) Gt.add(tube([V3(-0.014 + k * 0.003, 0.02, -Dt + 0.006), V3(-0.016 + k * 0.003, -0.05, -Dt + 0.008), V3(-0.012 + k * 0.003, -0.12, -Dt + 0.006)], 0.0012, mat));
    const b3 = board(0.012, 0.02, M, mats, 1); b3.position.set(0.013, -0.075, -Dt + 0.01); Gt.add(b3);
    legs.push({ s, side, Gc, Gt, calf, plate, cav: [...cav, ...cavT, knC], pipes, calfRams, doorRams, latC, kneeRam, kneeMk, kTop, ring, pinion, shaft, cap, Dt, Dc, Dv, Ev2, hub: Pb.S.mid });
    rams.push(...calfRams.map((c) => c.r), ...doorRams.map((d) => d.r), kneeRam);
  }

  // --- lumbar vents
  let vent = null;
  {
    const test = (p) => p.z < 0.08 && Math.abs(p.x) < 0.15 && p.y > 0.96 && p.y < 1.12;
    const lum = covers('Lumbar', test, fLumb, (q) => q.x, (S) => {
      const top = (h) => S.surf((p) => Math.abs(p.x - h * 0.03) < 0.01 && Math.abs(p.y - (LUMB.Y + LUMB.H * 0.82)) < 0.008);
      const H = [1, -1].map((h) => top(h) || V3(h * 0.03, LUMB.Y + LUMB.H, -0.03));
      const mid = S.surf((p) => Math.abs(p.x) < 0.015 && Math.abs(p.y - LUMB.Y) < 0.012) || V3(0, LUMB.Y, -0.03);
      return { H, a: V3(1, 0, 0), mid };
    });
    const Gv = lum.length && boneFrame(skin, 'abdomenLower', lum[0].S.mid, V3(0, 1, 0), V3(0, 0, -1), 'MechShell_Vents');
    if (Gv) {
      const Lb = lum[0], Dv = 0.032;
      const cav = cavity(skin, Lb, Gv, Dv, 0, M, mats.tub, 'MechShellVent');
      const knV = knuckles(skin, Lb.S.verts, Lb.S.H, V3(1, 0, 0), 0.04, mats.brushed, 'MechShellVentHinge');
      const pipes = lum.slice(1).map((F) => ({ F, o: piping(F.src, F, M, 'MechShellVentPiping') }));
      // radiator: a stack of thin fins across the floor, a coolant U-loop through it, and the fan in the middle
      for (let k = 0; k < 22; k++) { const x = -0.05 + k * (0.1 / 21); if (Math.abs(x) < 0.014) continue; Gv.add(mesh(cbox(0.0007, 0.05, 0.012), mats.brushed, [x, 0, -Dv + 0.008])); }
      for (const y of [-0.018, 0.018]) Gv.add(mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 0.104, 10), mats.copper, [0, y, -Dv + 0.008], [0, 0, Math.PI / 2]));
      for (const sx of [-1, 1]) Gv.add(mesh(new THREE.TorusGeometry(0.018, 0.0018, 8, 16, Math.PI), mats.copper, [sx * 0.052, 0, -Dv + 0.008], [0, 0, sx > 0 ? -Math.PI / 2 : Math.PI / 2]));
      Gv.add(mesh(new THREE.CylinderGeometry(0.0125, 0.0125, 0.003, 28), mats.blue, [0, 0, -Dv + 0.002], [Math.PI / 2, 0, 0]));
      Gv.add(mesh(new THREE.TorusGeometry(0.013, 0.0016, 8, 28), M.chrome, [0, 0, -Dv + 0.006]));
      const fan = new THREE.Group(); fan.position.set(0, 0, -Dv + 0.007); Gv.add(fan);
      for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2; fan.add(mesh(cbox(0.0105, 0.0016, 0.004), mats.brushed, [Math.cos(a) * 0.006, Math.sin(a) * 0.006, 0], [0.5, 0, a])); }
      fan.add(mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.005, 16), M.chrome, null, [Math.PI / 2, 0, 0]));
      // louvres: four a side, each a perforated plate on a pivot rod in two bearing rails, turned by its own small
      // rotary actuator (the box on the inboard end) so they can open one after another
      const louv = [];
      for (const sx of [-1, 1]) {
        for (const x of [0.012, 0.058]) Gv.add(mesh(cbox(0.003, 0.064, 0.008), M.gun, [sx * x, 0, -0.011]));
        for (let i = 0; i < 4; i++) {
          const y = 0.022 - i * 0.0147, pv = new THREE.Group(); pv.position.set(sx * 0.035, y, -0.009); Gv.add(pv);
          const blade = mesh(new THREE.PlaneGeometry(0.043, 0.0135), mats.perf, [0, -0.0065, 0]);
          blade.geometry.attributes.uv && (blade.geometry = blade.geometry.clone());
          pv.add(blade);
          pv.add(mesh(cbox(0.044, 0.0012, 0.0016), M.gun, [0, -0.0132, 0]));   // the stiffened lower lip
          pv.add(mesh(new THREE.CylinderGeometry(0.0011, 0.0011, 0.046, 8), M.chrome, null, [0, 0, Math.PI / 2]));
          Gv.add(mesh(cbox(0.0055, 0.0055, 0.006), mats.steel, [sx * 0.0095, y, -0.009]));
          const led = new THREE.MeshStandardMaterial({ name: 'MechLEDStatus', color: 0x080808, emissive: new THREE.Color(0xff2a10), emissiveIntensity: 0 });
          Gv.add(mesh(new THREE.CylinderGeometry(0.0008, 0.0008, 0.001, 8), led, [sx * 0.0095, y + 0.0018, -0.0058], [Math.PI / 2, 0, 0]));
          louv.push({ pv, i, led });
        }
      }
      // cover struts: one gas strut a side from the floor to the inside of the cover
      const struts = [0, 1].map((k) => {
        const h = k ? -1 : 1, ni = nearestIn(skin, Lb.S.verts, V3(h * 0.032, LUMB.Y - LUMB.H * 0.35, -0.03));
        const pf = new THREE.Vector3().fromBufferAttribute(P, ni).addScaledVector(new THREE.Vector3().fromBufferAttribute(N, ni), -0.004);
        const r = new Ram(`Lumbar cover ${h > 0 ? 'L' : 'R'} gas strut`, Gv, { body: mats.steel, rod: M.chrome, ring: mats.brushed }, 0.0022, 'vent cover');
        return { k, ni, pf, r, base: V3(-h * 0.052, -0.024, -Dv + 0.006) };
      });
      vent = { Gv, lum, cav: [...cav, knV], pipes, fan, louv, struts, Dv };
      rams.push(...struts.map((t) => t.r));
    }
  }
  if (!legs.length && !vent) return null;

  // --- the order of the motions (インターロック)
  let calfReal = 0, lockReal = 0, liftReal = 0;
  const seqL = new Sequence('Leg shells', [
    { key: 'lock', label: 'shell locks', kind: 'solenoid', dur: 0.03, fb: () => lockReal },
    { key: 'calf', label: 'calf shells open', kind: 'snap', c: 1.3, dur: 0.3, fb: () => calfReal },
    { key: 'lift', label: 'thigh plate lift', kind: 'hydraulic', dur: 0.14, at: { key: 'calf', frac: 0.4 }, fb: () => liftReal },
    { key: 'turn', label: 'thigh plate turn', kind: 'motor', dur: 0.3 },
    { key: 'lit', label: 'light up', kind: 'motor', dur: 0.3, at: { key: 'calf', frac: 0.6 } },
  ]);
  let flapReal = 0;
  const seqV = new Sequence('Lumbar vents', [
    { key: 'flap', label: 'vent covers up', kind: 'hydraulic', dur: 0.26, fb: () => flapReal },
    { key: 'louv', label: 'louvres fan out', kind: 'linear', dur: 0.36, at: { key: 'flap', frac: 0.7 } },
    { key: 'fan', label: 'fan spin-up', kind: 'motor', dur: 0.4, at: { key: 'louv', frac: 0.3 } },
  ]);
  const CALF_MAX = 1.65, PLATE_TURN = 1.95, PLATE_LIFT = 0.012, COVER_MAX = 1.2, LOUV_MAX = 1.05;
  const I4 = new THREE.Matrix4();
  const tA = new THREE.Vector3(), tB = new THREE.Vector3();
  const xf = (src, F, k, ni, q, G, out) => { out.copy(q).applyMatrix4(F.m4[k]); src.applyBoneTransform(ni, out); src.localToWorld(out); return G.worldToLocal(out); };
  let legV = 0, ventV = 0, fanA = 0;
  const poseLegs = (v, dt) => {
    const on = v > 0.001, q = seqL.eval(v);
    lockReal = clamp01(q.lock);
    const ang = CALF_MAX * q.calf; calfReal = ang / CALF_MAX;
    const lift = PLATE_LIFT * clamp01(q.lift); liftReal = clamp01(q.lift);
    const turn = PLATE_TURN * clamp01(q.turn);
    for (const L of legs) {
      L.Gc.visible = L.Gt.visible = on;
      for (const o of L.cav) o.visible = on;
      for (const F of [...L.calf, ...L.plate]) F.f.visible = on && isShown(F.src);
      for (const p of L.pipes) p.o.visible = on && isShown(p.F.src);
      if (!on) continue;
      for (const F of L.calf) if (F._key !== ang) poseFlap(F, [0, 1].map((k) => hingeM(F.S.H[k], L.Dv, L.s * (k ? -1 : 1) * ang)), ang);
      const liftV = L.Ev2.clone().multiplyScalar(lift);
      for (const F of L.plate) { const kk = turn * 1000 + lift; if (F._key === kk) continue; const m = hingeM(F.S.H[0], L.Ev2, L.s * turn, liftV); poseFlap(F, [m, m], kk); }
      // hub: the ring gear turns with the plate, the pinion the other way (ratio 28:10), the shaft telescopes
      L.ring.rotation.z = turn * Math.sign(L.Gt.userData.Z.dot(L.Ev2)) * L.s * 1;
      L.pinion.rotation.z = -L.ring.rotation.z * 2.8;
      const zTop = lift + 0.0005, z0 = -L.Dt + 0.003, len = zTop - z0;
      L.shaft.forEach((o, k) => { const l = len * (0.36 + 0.32 * k) ; o.scale.set(1, Math.max(0.001, Math.min(len, l)), 1); o.position.set(0, 0, z0 + Math.min(len, l) / 2 + (k ? len - Math.min(len, l) : 0)); });
      L.cap.position.set(0, 0, zTop + 0.0012); L.cap.rotation.z = L.ring.rotation.z;
      // the working cylinders: calf to heel, thigh to shin (live, so walking works them)
      for (const C of L.calfRams) { C.mk.getWorldPosition(tB); L.Gc.worldToLocal(tB); C.r.place(C.top, tB); }
      L.kneeMk.getWorldPosition(tB); L.Gt.worldToLocal(tB); L.kneeRam.place(L.kTop, tB);
      for (const R of L.doorRams) { xf(skin, L.calf[0], R.k, R.ni, R.pf, L.Gc, tB); R.r.place(R.base, tB); }
    }
    mats.lamp.emissiveIntensity = 4 * clamp01(q.lit) * MECH.uGlowGain.value;
    seqL.verify();
  };
  const poseVents = (v, dt) => {
    if (!vent) return;
    const on = v > 0.001, q = seqV.eval(v);
    vent.Gv.visible = on;
    for (const o of vent.cav) o.visible = on;
    for (const F of vent.lum) F.f.visible = on && isShown(F.src);
    for (const p of vent.pipes) p.o.visible = on && isShown(p.F.src);
    if (!on) return;
    const ang = COVER_MAX * clamp01(q.flap); flapReal = clamp01(q.flap);
    for (const F of vent.lum) if (F._key !== ang) poseFlap(F, [0, 1].map((k) => hingeM(F.S.H[k], V3(1, 0, 0), ang * (1 + (k ? -0.04 : 0.04)))), ang);
    const lv = clamp01(q.louv);
    for (const Lv of vent.louv) {
      const k = sstep(0, 1, clamp01(lv * 1.54 - Lv.i * 0.18));
      Lv.pv.rotation.x = -LOUV_MAX * k;
      Lv.led.emissive.setHex(k >= 0.98 ? 0x20ff50 : k > 0.002 ? 0xffa000 : 0xff2a10); Lv.led.emissiveIntensity = 5 * MECH.uGlowGain.value;
    }
    fanA += (dt || 0) * 40 * clamp01(q.fan); vent.fan.rotation.z = fanA;
    mats.blue.emissiveIntensity = Math.max(mats.blue.emissiveIntensity, 9 * clamp01(q.fan) * MECH.uGlowGain.value);
    for (const S of vent.struts) { xf(skin, vent.lum[0], S.k, S.ni, S.pf, vent.Gv, tB); S.r.place(S.base, tB); }
    seqV.verify();
  };
  const place = (dt) => {
    mats.blue.emissiveIntensity = 0;
    poseLegs(legV, dt);
    if (legV > 0.001) mats.blue.emissiveIntensity = 7 * clamp01(seqL.p.lit) * MECH.uGlowGain.value;
    poseVents(ventV, dt);
  };
  // sizing: the door cylinders and struts over the deployment (bind pose); the calf and knee cylinders over the joints'
  // range (ankle -35..+45 deg, knee 0..135 deg), turned in bind space, so they stay inside their stroke when the figure walks
  const doorRams = []; for (const L of legs) doorRams.push(...L.doorRams.map((d) => d.r)); if (vent) doorRams.push(...vent.struts.map((t) => t.r));
  const g0 = (G) => { const o = G.userData; return o; };
  for (const L of legs) { L.Gc.visible = L.Gt.visible = true; }
  sizeRams(doorRams, () => { for (let k = 0; k <= 40; k++) { legV = ventV = k / 40; for (const L of legs) L.Gc.parent.updateWorldMatrix(true, true); if (vent) vent.Gv.parent.updateWorldMatrix(true, true); place(0); } });
  for (const L of legs) {
    const bindLocal = (G, p) => p.clone().applyMatrix4(g0(G).GbI);
    const sA = mir(ANK, L.s), sK = mir(KNEE, L.s), aE = mir(cE, L.s);
    for (const C of L.calfRams) {
      C.r.measuring = true; C.r.Lmin = Infinity; C.r.Lmax = 0;
      for (let k = 0; k <= 16; k++) { const ph = (-0.61 + 1.4 * k / 16) * L.s; const hp = C.heelB.clone().sub(sA).applyAxisAngle(aE, ph).add(sA); C.r.place(C.top, bindLocal(L.Gc, hp)); }
      C.r.measuring = false; C.r.size(C.r.Lmin, C.r.Lmax);
    }
    const R = L.kneeRam, kb = mir(KNEE.clone().addScaledVector(cD, 0.05).addScaledVector(cE, 0.035).add(V3(0, 0, 0.02)), L.s);
    R.measuring = true; R.Lmin = Infinity; R.Lmax = 0;
    for (let k = 0; k <= 16; k++) { const th = 2.36 * k / 16 * L.s; const kp = kb.clone().sub(sK).applyAxisAngle(aE, th).add(sK); R.place(L.kTop, bindLocal(L.Gt, kp)); }
    R.measuring = false; R.size(R.Lmin, R.Lmax);
  }
  legV = ventV = 0; place(0);
  for (const r of rams) r.resetStats(); seqL.resetStats(); seqV.resetStats();
  registerDrive({ name: 'Thigh plate ring gear', kind: 'motor → pinion → ring gear (28:10)', part: legs[0] ? legs[0].ring : null, drives: 'thigh plate turn',
    check: () => ({ ok: true, msg: `plate ${(PLATE_TURN * 180 / Math.PI).toFixed(0)}° = pinion ${(PLATE_TURN * 2.8 / (2 * Math.PI)).toFixed(2)} turns, lift ${(PLATE_LIFT * 1000).toFixed(0)} mm` }) });
  return {
    get legs() { return legV; },
    get vents() { return ventV; },
    setLegs(v) { legV = clamp01(v); },
    setVents(v) { ventV = clamp01(v); },
    update(dt) { place(dt); },
  };
}

// the garments: cut by the same regions while a part is open (their copies stand in, like the body's)
export function patchGarment(m, U) {
  if (!m || m.userData.mechShell) return; m.userData.mechShell = true;
  const pv = m.onBeforeCompile, pk = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : () => '';
  m.onBeforeCompile = (sh, r) => {
    if (pv) pv(sh, r);
    sh.uniforms.uLegs = U.uLegs; sh.uniforms.uVents = U.uVents; for (const k of ['uHatch', 'uHO', 'uHU', 'uHV', 'uHW', 'uHS']) sh.uniforms[k] = U[k];
    sh.vertexShader = 'attribute float mechFlap;\nvarying vec3 vSRest;\nvarying float vSFlap;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSRest = position; vSFlap = mechFlap;');
    sh.fragmentShader = SHELL_GLSL + 'varying vec3 vSRest;\nvarying float vSFlap;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\nif (mshell(vSRest, vSFlap)) discard;');
  };
  m.customProgramCacheKey = () => pk() + '|shell2';
  m.needsUpdate = true;
}
