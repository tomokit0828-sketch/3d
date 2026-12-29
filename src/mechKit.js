// 部品ライブラリ (mech kit): real machine parts learned from the supplied CAD and placed where they make mechanical
// sense, instead of procedural boxes.
//  Sources (supplied by the user for reuse, assets/mechkit.json):
//   - T-Rex_mechanical_foot.STEP: a mechanical dinosaur foot. Each toe is a chain of knuckle brackets (twin plates,
//     bearings, a cross pin), the joints are spanned by bellows-covered actuators set off the joint axis for leverage,
//     the metatarsals are tie-rod hydraulic cylinders and hoses leave a valve manifold block. Tessellated with gmsh,
//     vertex-clustered and normalised: column, knuckle2, cylinder, knucklePair, knuckleHex, manifold, chain, bellows.
//   - Mechanism.obj: an industrial robot arm (turntable base, parallelogram links, clevis joints). Its parts become the
//     small surface parts of the swarm (os1..os10).
//  Every part is centred, its long side runs along Y and is 1 long (half extents in `ext`).
//  How they are used, by the same logic as the foot:
//   - fingers: each phalanx is a knuckle chain link whose cross pin lies on the finger's real flexion axis (worked out
//     from the palm plane, so the pins turn with the joint), and each metacarpal is a knuckle bracket in the palm;
//   - elbows and knees: a twin-plate knuckle on the upper bone interlocks with a hex knuckle on the lower bone, both on
//     the joint's pin (the procedural clevis plates go);
//   - long bones: a tie-rod cylinder pair in the forearm, a column on the back of the humerus, a column rail on the
//     thigh and a hydraulic cylinder rail on the shin (they replace the box rails), a valve manifold at the elbow;
//   - spine: a stack of chain links from the pelvis to the skull base, a manifold between the shoulder blades and a base
//     plate on the sacrum, a turntable disc at each hip;
//   - bellows actuators span the elbows, wrists, knees and ankles off the joint axis and stretch with them every frame.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

export async function loadKit(url) {
  const t0 = performance.now();
  const d = await (await fetch(url)).json();
  const t1 = performance.now();
  const geos = {};
  for (const [k, p] of Object.entries(d.parts)) {
    const g = new THREE.BufferGeometry();
    const v = new Float32Array(p.v.length); for (let i = 0; i < v.length; i++) v[i] = p.v[i] * d.q;
    g.setAttribute('position', new THREE.BufferAttribute(v, 3)); g.setIndex(p.f);
    const c = toCreasedNormals(g, Math.PI / 6); c.computeBoundingBox(); c.userData.ext = p.ext;
    // degenerate CAD slivers leave zero normals, which the shader turns into NaN (and the bloom spreads over the frame)
    const n = c.attributes.normal.array;
    for (let i = 0; i < n.length; i += 3) if (!(n[i] * n[i] + n[i + 1] * n[i + 1] + n[i + 2] * n[i + 2] > 1e-6)) { n[i] = 0; n[i + 1] = 1; n[i + 2] = 0; }
    // CAD has no UVs; the metal materials' normal maps need them (without, the tangent frame is zero and shades NaN).
    // Box projection per face along its dominant normal axis.
    const ps = c.attributes.position.array, uv = new Float32Array(ps.length / 3 * 2);
    for (let t = 0; t < ps.length; t += 9) {
      const ax = Math.abs(n[t] + n[t + 3] + n[t + 6]), ay = Math.abs(n[t + 1] + n[t + 4] + n[t + 7]), az = Math.abs(n[t + 2] + n[t + 5] + n[t + 8]);
      const [a, b] = ax >= ay && ax >= az ? [1, 2] : ay >= az ? [0, 2] : [0, 1];
      for (let j = 0; j < 3; j++) { const o = t + j * 3, w = (t / 3 + j) * 2; uv[w] = ps[o + a] * 2; uv[w + 1] = ps[o + b] * 2; }
    }
    c.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geos[k] = c;
  }
  if (window.__mechPerf) Object.assign(window.__mechPerf, { kitFetch: t1 - t0, kitDecode: performance.now() - t1 });
  return geos;
}

const V = () => new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);

// placement plan, worked out once in the standing pose the linkage is built in (bone-local, so it holds in any pose)
export function planKit(skel) {
  const B = (n) => skel.bones.find((b) => b.name === n) || null;
  const wp = (b) => b.getWorldPosition(V());
  const parts = [], struts = [];
  const m4 = new THREE.Matrix4(), inv = new THREE.Matrix4(), qb = new THREE.Quaternion(), bx = V(), by = V(), bz = V();
  // name, bone, centre, part Y and a hint for part X (world), full size along part X, Y, Z (m), material, group
  const put = (name, bone, c, yDir, xHint, size, mat, grp, tag) => {
    if (!bone) return;
    by.copy(yDir).normalize(); bx.copy(xHint).addScaledVector(by, -by.dot(xHint));
    if (bx.lengthSq() < 1e-8) bx.set(1, 0, 0).addScaledVector(by, -by.x);
    bx.normalize(); bz.crossVectors(bx, by);
    m4.makeBasis(bx, by, bz); qb.setFromRotationMatrix(m4);
    m4.compose(c, qb, new THREE.Vector3(1, 1, 1));
    bone.updateWorldMatrix(true, false); inv.copy(bone.matrixWorld).invert();
    const L = new THREE.Matrix4().multiplyMatrices(inv, m4);
    const pos = V(), q = new THREE.Quaternion(), s = V(); L.decompose(pos, q, s);
    parts.push({ name, bone, pos, q, size: size.clone ? size.clone() : new THREE.Vector3(...size), ls: s.x, mat, grp, tag });
  };
  const anchor = (bone, p) => { const o = new THREE.Object3D(); bone.updateWorldMatrix(true, false); o.position.copy(bone.worldToLocal(p.clone())); bone.add(o); return o; };
  const strut = (grp, bA, pA, bB, pB, w) => { if (bA && bB) struts.push({ grp, a: anchor(bA, pA), b: anchor(bB, pB), w }); };
  const P = (base, ...t) => { const p = base.clone(); for (let i = 0; i < t.length; i += 2) p.addScaledVector(t[i], t[i + 1]); return p; };
  const perp = (v, ref) => ref.clone().addScaledVector(v, -v.dot(ref)).normalize();
  const fwd = new THREE.Vector3(0, 0, 1), upW = new THREE.Vector3(0, 1, 0);

  // ---------------- arms and hands
  for (const [c, grp] of [['l', 'armL'], ['r', 'armR']]) {
    const sx = c === 'l' ? 1 : -1, lat = new THREE.Vector3(sx, 0, 0);
    const sh = B(c + 'ShldrBend'), st = B(c + 'ShldrTwist') || sh, fa = B(c + 'ForearmBend'), ft = B(c + 'ForearmTwist') || fa, hd = B(c + 'Hand');
    if (!sh || !fa || !hd) continue;
    const S = wp(sh), E = wp(fa), W = wp(hd);
    const ua = E.clone().sub(S), uL = ua.length(); ua.normalize();
    const fd = W.clone().sub(E), fL = fd.length(); fd.normalize();
    // elbow: the linkage's hinge pin is lateral in this pose
    const fF = perp(fd, fwd), uF = perp(ua, fwd);
    put('knucklePair', st, P(E, ua, -0.012), lat, ua, [0.052, 0.04, 0.022], 'gun', grp, 'elbow');
    put('knuckleHex', fa, P(E, fd, 0.016), lat, fd, [0.046, 0.034, 0.02], 'brushed', grp, 'elbow');
    put('manifold', fa, P(E, fd, 0.07, fF, -0.022), fd, lat, [0.022, 0.042, 0.03], 'gun', grp);
    // humerus: a column on the back (triceps side) and one on the outside
    put('column', st, P(S, ua, 0.5 * uL, uF, -0.022), ua, lat, [0.03, 0.5 * uL, 0.014], 'brushed', grp);
    put('column', st, P(S, ua, 0.55 * uL, lat, 0.024), ua, fwd, [0.026, 0.4 * uL, 0.012], 'gun', grp);
    // forearm: radius and ulna as a tie-rod hydraulic pair
    for (const k of [1, -1]) put('cylinder', ft, P(E, fd, 0.5 * fL, fF, k * 0.012, lat, -0.003), fd, lat, [0.017, 0.5 * fL, 0.016], k > 0 ? 'brushed' : 'gun', grp);
    // bellows: lateral elbow (anconeus side) and the wrist, flexor and extensor side
    strut(grp, st, P(S, ua, 0.55 * uL, uF, -0.03, lat, 0.012), fa, P(E, fd, 0.07, fF, -0.026, lat, 0.012), 0.016);
    // the hand: palm normal from the knuckle row, flexion axes from it
    const i1 = B(c + 'Index1'), p1 = B(c + 'Pinky1'), m1 = B(c + 'Mid1');
    let n = null;
    if (i1 && p1 && m1) {
      const across = wp(i1).sub(wp(p1)), along = wp(m1).sub(W);
      n = V().crossVectors(across, along).multiplyScalar(sx).normalize();
      const hdir = along.clone().normalize();
      for (const k of [1, -1]) strut(grp, ft, P(E, fd, 0.62 * fL, n, k * 0.016), hd, P(W, hdir, 0.035, n, k * 0.012), 0.013);
    }
    for (const f of ['Thumb', 'Index', 'Mid', 'Ring', 'Pinky']) {
      const f1 = B(c + f + 1);
      if (f1 && f !== 'Thumb') {
        const a = W.clone(), b = wp(f1), dd = b.clone().sub(a), L = dd.length(); dd.normalize();
        put('knuckle2', hd, P(a, dd, 0.55 * L), dd, n ? V().crossVectors(dd, n) : fwd, [0.0085, 0.7 * L, 0.006], f === 'Mid' ? 'brushed' : 'gun', grp);
      }
      for (let k = 1; k <= 3; k++) {
        const b = B(c + f + k); if (!b) continue;
        const nx = B(c + f + (k + 1)) || b.children.find((o) => o.isBone);
        const p0 = wp(b), pe = nx ? wp(nx) : null;
        const dir = pe ? pe.clone().sub(p0) : p0.clone().sub(wp(b.parent));
        const Lf = pe ? dir.length() : 0.016; dir.normalize();
        let kax = n ? V().crossVectors(dir, n) : V().crossVectors(dir, fwd);
        if (kax.lengthSq() < 1e-6) kax = lat.clone();
        const rf = (k === 1 ? 0.0036 : 0.003) * (f === 'Thumb' ? 1.15 : 1);
        put('chain', b, P(p0, dir, Lf * 0.5), dir, kax, [rf * 3.4, Lf * 1.02, rf * 2.6], k === 2 ? 'brushed' : 'gun', grp, 'finger');
      }
    }
  }
  // ---------------- legs
  const pelvis = B('pelvis');
  for (const c of ['l', 'r']) {
    const sx = c === 'l' ? 1 : -1, lat = new THREE.Vector3(sx, 0, 0);
    const th = B(c + 'ThighBend'), tt = B(c + 'ThighTwist') || th, sn = B(c + 'Shin'), ft = B(c + 'Foot');
    if (!pelvis || !th || !sn || !ft) continue;
    const H = wp(th), K = wp(sn), A = wp(ft);
    const dn = K.clone().sub(H), tL = dn.length(); dn.normalize();
    const sd = A.clone().sub(K), sL = sd.length(); sd.normalize();
    const tF = perp(dn, fwd), sF = perp(sd, fwd);
    put('knucklePair', tt, P(K, dn, -0.018), lat, dn, [0.075, 0.062, 0.03], 'gun', 'legs', 'knee');
    put('knuckleHex', sn, P(K, sd, 0.022), lat, sd, [0.068, 0.052, 0.028], 'brushed', 'legs', 'knee');
    // hip turntable on the outside of the joint, a base plate under it
    put('os10', th, P(H, lat, 0.06), lat, fwd, [0.06, 0.06, 0.026], 'brushed', 'legs');
    // the lateral rails as real parts: a column on the thigh, a tie-rod cylinder on the shin
    const out = (p, k) => p.clone().addScaledVector(lat, k);
    { const a = out(H, 0.075).add(V().set(0, -0.03, 0)), b = out(K, 0.06), d = b.clone().sub(a), l = d.length(); d.normalize();
      put('column', th, P(a, d, 0.5 * l), d, fwd, [0.03, l, 0.016], 'gun', 'legs', 'rail'); }
    { const a = out(K, 0.06), b = out(A, 0.045).add(V().set(0, 0.03, 0)), d = b.clone().sub(a), l = d.length(); d.normalize();
      put('cylinder', sn, P(a, d, 0.5 * l), d, fwd, [0.024, l, 0.022], 'gun', 'legs', 'rail'); }
    // thigh front: a column under the quadriceps; shin front: a cylinder along the tibia
    put('column', tt, P(H, dn, 0.5 * tL, tF, 0.045), dn, lat, [0.04, 0.5 * tL, 0.016], 'brushed', 'legs');
    put('cylinder', sn, P(K, sd, 0.42 * sL, sF, 0.03), sd, lat, [0.026, 0.45 * sL, 0.024], 'brushed', 'legs');
    // bellows over the knee (front, off the axis) and over the ankle (tibialis anterior line)
    strut('legs', tt, P(H, dn, 0.62 * tL, tF, 0.06), sn, P(K, sd, 0.1, sF, 0.05), 0.024);
    strut('legs', sn, P(K, sd, 0.55 * sL, sF, 0.04, lat, -0.012), ft, P(A, fwd, 0.07, upW, -0.01), 0.018);
  }
  // ---------------- trunk: spine of chain links, manifold, sacrum plate
  const sp = [];   // bones that sit on top of each other (pelvis / abdomenLower) count once
  for (const b of ['pelvis', 'abdomenLower', 'abdomenUpper', 'chestLower', 'chestUpper', 'neckLower', 'neckUpper', 'head'].map(B)) if (b && (!sp.length || wp(b).distanceTo(wp(sp[sp.length - 1])) > 0.02)) sp.push(b);
  const depth = { pelvis: 0.075, abdomenLower: 0.07, abdomenUpper: 0.068, chestLower: 0.075, chestUpper: 0.07, neckLower: 0.035, neckUpper: 0.03 };
  for (let i = 0; i + 1 < sp.length; i++) {
    const b = sp[i], a = wp(b), e = wp(sp[i + 1]), d = e.clone().sub(a), L = d.length(); d.normalize();
    const bk = perp(d, fwd).negate(), dp = depth[b.name] ?? 0.05, w = b.name.startsWith('neck') ? 0.022 : 0.032;
    put('chain', b, P(a, d, 0.5 * L, bk, dp), d, new THREE.Vector3(1, 0, 0), [w, L * 1.05, w * 0.75], i % 2 ? 'brushed' : 'gun', 'trunk');
  }
  const chU = B('chestUpper');
  if (chU) put('manifold', chU, P(wp(chU), fwd, -0.085, upW, 0.03), upW, new THREE.Vector3(1, 0, 0), [0.05, 0.08, 0.028], 'gun', 'trunk');
  if (pelvis) put('os1', pelvis, P(wp(pelvis), fwd, -0.09, upW, -0.02), upW, new THREE.Vector3(1, 0, 0), [0.07, 0.09, 0.02], 'brushed', 'trunk');
  return { parts, struts };
}

// materials: M from the mech (gun, brushed, chrome, ...)
export function buildKit(plan, geos, M, groups, world) {
  const root = new THREE.Group(); root.name = 'MechKitStruts'; root.userData.noExport = true; world.add(root);
  const made = [];
  for (const p of plan.parts) {
    const g = geos[p.name]; if (!g) continue;
    const e = g.userData.ext;
    const o = new THREE.Mesh(g, M[p.mat] || M.gun);
    o.name = 'MechKit_' + p.name;
    o.position.copy(p.pos); o.quaternion.copy(p.q);
    o.scale.set(p.size.x / (2 * e[0]), p.size.y / (2 * e[1]), p.size.z / (2 * e[2])).multiplyScalar(p.ls || 1);   // the bone's own world scale is undone
    o.visible = false; o.userData.noExport = true;
    p.bone.add(o); groups[p.grp].push(o); made.push(o);
  }
  const sts = [];
  const bel = geos.bellows;
  if (bel) for (const s of plan.struts) {
    const e = bel.userData.ext;
    const o = new THREE.Mesh(bel, M.rubber || M.gun); o.name = 'MechKit_bellows'; o.visible = false; o.userData.noExport = true;
    root.add(o); groups[s.grp].push(o); sts.push({ o, s, e });
  }
  const a = V(), b = V(), d = V();
  return {
    count: made.length + sts.length,
    // stretch each bellows between its two anchors (pinned at both ends, like the foot's actuators)
    update() {
      for (const { o, s, e } of sts) {
        if (!o.visible) continue;
        s.a.getWorldPosition(a); s.b.getWorldPosition(b); d.subVectors(b, a); const L = d.length(); if (L < 1e-5) continue;
        o.position.addVectors(a, b).multiplyScalar(0.5);
        o.quaternion.setFromUnitVectors(Y, d.multiplyScalar(1 / L));
        o.scale.set(s.w / (2 * e[0]), L / (2 * e[1]), s.w / (2 * e[0]));
      }
    },
  };
}
