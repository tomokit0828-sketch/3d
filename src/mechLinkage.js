// 機械の連動: the mechanism under the skin is driven by the skeleton, like a working machine, not decoration.
//  - Linear actuators (hydraulic cylinders) span real joints between anatomical attachment points, so they lengthen
//    and shorten as the joint moves: the barrel is pinned at the origin, the rod at the insertion, and the rod slides in
//    the barrel. Their glow ring brightens with the rate of extension (the "load").
//      elbow : biceps (shoulder front -> radial tuberosity ~3.5 cm below the joint), brachialis (lower humerus front ->
//              ulna 3 cm below), triceps (back of the upper humerus -> olecranon, 2 cm behind the joint)
//      shoulder: three deltoid heads (acromion front / side / back -> deltoid tuberosity at ~45 % of the humerus)
//      wrist : flexor and extensor (forearm 30 % front/back -> base of the hand)
//      hip / knee / ankle: rectus femoris (pelvis front -> tibial tuberosity ~7 cm below the knee), hamstring (ischium
//              -> back of the shin), gluteus (pelvis back -> upper femur side), calf (back of the femur end -> heel
//              ~5 cm behind the ankle)
//      trunk : erector pairs (pelvis back -> upper chest back), rectus abdominis pair, sternocleidomastoid pair
//  - Joints are built like implants: ball-and-socket shoulders and hips (humeral head ~46 mm, femoral head ~32 mm, as in
//    total shoulder / hip arthroplasty), linked hinges at the elbows and knees (pin through a clevis, as in a linked
//    total-elbow or hinged knee), a universal joint (cross and two yokes) at the wrists.
//  - Shins carry a coil-over shock (damper + spring that is compressed to the real seat distance every frame), the
//    arms carry cable bundles re-laid along a curve through the shoulder, elbow and hand each frame, and every finger
//    has phalanx links, knuckle pins and a tendon wire on its own bones (mechanical hand).
//  - Gear trains are driven by joint angles: the elbow and knee spur gears turn with the flexion angle and mesh with a
//    pinion that turns the other way at the gear ratio.
import * as THREE from 'three';
import { cbox, clevisEnd, port, boltCircle } from './mechHardware.js';

const V = () => new THREE.Vector3();
const sstep01 = (t) => t * t * (3 - 2 * t);
const Y = new THREE.Vector3(0, 1, 0);

export function buildLinkage(skel, world, M, gear) {
  const B = (n) => skel.bones.find((b) => b.name === n) || null;
  const root = new THREE.Group(); root.name = 'MechLinkage'; root.userData.noExport = true; world.add(root);
  const wp = (b) => b.getWorldPosition(V());
  const missing = [];
  // an attachment point rigidly carried by a bone, placed at a world point in the current (standing) pose
  const anchor = (bone, p) => { const o = new THREE.Object3D(); o.position.copy(bone.worldToLocal(p.clone())); bone.add(o); return o; };
  const groups = { armL: [], armR: [], trunk: [], legs: [] };
  const acts = [], gears = [], joints = [], mounts = [];
  // mounting bracket: an end of an actuator or a cable is bolted to the bone, the frame everything rides on. A strut
  // from the attachment point to the nearest point on the bone's axis, with a clamp collar round the axis there.
  const UC = new THREE.CylinderGeometry(1, 1, 1, 10); UC.translate(0, 0.5, 0);
  const UK = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true);   // open band
  const BOLTS = boltCircle(1, 4, 0.22, 0, Math.PI / 4);   // the strut's foot flange bolts, heads out
  const _q = V(), _d = V();
  // 'l' / 'r' for the parts that run in the forearm, where the arm cannon lives
  const foreOf = (...bs) => { for (const b of bs) { const m = /^([lr])(Forearm|Hand)/.exec(b.name); if (m) return m[1]; } return null; };
  function clear(bone, p, r) {
    if (!/Shldr|Forearm/.test(bone.name)) return p;
    const kid = bone.children.find((o) => o.isBone); if (!kid) return p;
    const a = wp(bone), e = wp(kid), ab = e.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq()));
    const q = a.addScaledVector(ab, t), off = p.clone().sub(q), d = off.length(), need = 0.0125 + r;
    return d >= need || d < 1e-6 ? p : q.addScaledVector(off, need / d);
  }
  function mount(grp, anc, r) {
    const bone = anc.parent, kid = bone.children.find((o) => o.isBone), p = anc.position;
    _q.set(0, 0, 0);
    if (kid) { const e = kid.position, t = Math.max(0, Math.min(1, p.dot(e) / Math.max(1e-9, e.lengthSq()))); _q.copy(e).multiplyScalar(t); }
    const L = _d.subVectors(p, _q).length();
    if (L * bone.getWorldScale(V()).x < 0.004) return;
    const g = new THREE.Group(); g.name = 'MechLinkageMount'; bone.add(g);
    const k = 1 / bone.getWorldScale(V()).x;   // the bones carry the rig's 1/100 scale
    // the clamp is a band round the limb's core (r 8.5 mm), so the strut starts on its outside
    const RC = 0.0105 * k, w = Math.max(0.0016, r * 0.5) * k;
    if (L <= RC + w) return;
    const st = new THREE.Mesh(UC, M.brushed); st.quaternion.setFromUnitVectors(Y, _d.normalize()); st.position.copy(_q).addScaledVector(_d, RC);
    st.scale.set(w, L - RC, w); g.add(st);
    const ax = kid ? kid.position.clone().normalize() : Y;
    const cl = new THREE.Mesh(UK, M.gun); cl.position.copy(_q); cl.quaternion.setFromUnitVectors(Y, ax); cl.scale.set(RC, 0.01 * k, RC); g.add(cl);
    // a split clamp: two bolts across the split on the strut's side, and the strut's foot bolted on
    const bf = new THREE.Mesh(BOLTS, M.brushed); bf.position.copy(st.position); bf.quaternion.copy(st.quaternion); bf.scale.setScalar(Math.max(w * 1.4, 0.0022 * k)); g.add(bf);
    groups[grp].push(g); mounts.push({ g, fore: foreOf(bone) });
  }

  // ---- linear actuator
  function actuator(grp, boneA, pA, boneB, pB, r = 0.0045, opt = {}) {
    if (!boneA || !boneB) { missing.push(grp); return; }
    // the arm's own core (r 8.5 mm round the bone, with 11 mm collars) runs down the middle of the limb: an attachment
    // point is kept clear of it
    pA = clear(boneB, clear(boneA, pA, r), r); pB = clear(boneA, clear(boneB, pB, r), r);
    const a = anchor(boneA, pA), b = anchor(boneB, pB), L0 = pA.distanceTo(pB);
    mount(grp, a, r); mount(grp, b, r);
    const glow = M.glow.clone();
    const barrel = new THREE.Group(), rod = new THREE.Group();
    const lb = L0 * (opt.spring ? 0.5 : 0.62), lr = L0 * 0.62;
    barrel.add(mesh(new THREE.CylinderGeometry(r, r, lb, 14), M.gun, [0, lb / 2, 0]));
    barrel.add(mesh(new THREE.CylinderGeometry(r * 1.25, r * 1.25, lb * 0.06, 14), M.chrome, [0, lb, 0]));        // gland
    barrel.add(mesh(new THREE.CylinderGeometry(r * 1.05, r * 1.05, lb * 0.08, 14), glow, [0, lb * 0.55, 0]));     // load ring
    { const e = clevisEnd(M, { fork: true }); e.scale.setScalar(r); barrel.add(e); }                              // fork, pin, circlip
    for (const t of [0.14, 0.86]) { const pt = port(M); pt.position.set(r * 0.92, lb * t, 0); pt.rotation.z = -Math.PI / 2; pt.scale.setScalar(r); barrel.add(pt); }
    rod.add(mesh(new THREE.CylinderGeometry(r * 0.45, r * 0.45, lr, 10), M.chrome, [0, lr / 2, 0]));
    { const e = clevisEnd(M, { ball: true }); e.scale.setScalar(r * 0.8); rod.add(e); }                         // rod end with a spherical bearing
    root.add(barrel, rod);
    const A = { grp, a, b, barrel, rod, glow, L0, L: L0, load: 0, spring: null, fore: foreOf(boneA, boneB) };
    if (opt.spring) {
      // coil-over shock: a spring between a seat on the barrel and a seat on the rod; it is compressed / stretched to the
      // actual distance between the seats every frame (a damper inside, a spring outside, as in a prosthetic shin)
      barrel.add(mesh(new THREE.CylinderGeometry(r * 2.3, r * 2.3, r * 0.5, 20), M.brushed, [0, lb * 0.3, 0]));
      rod.add(mesh(new THREE.CylinderGeometry(r * 2.3, r * 2.3, r * 0.5, 20), M.brushed, [0, r * 2.2, 0]));
      rod.add(mesh(new THREE.CylinderGeometry(r * 0.9, r * 0.9, r * 3.2, 12), M.gun, [0, r * 1.2, 0]));
      const turns = 7, pts = [];
      for (let i = 0; i <= turns * 24; i++) { const t = i / (turns * 24), a2 = t * turns * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a2) * r * 2.0, t, Math.sin(a2) * r * 2.0)); }
      const spring = new THREE.Group();
      spring.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), turns * 24, r * 0.32, 6), opt.springMat || M.red));
      root.add(spring); groups[grp].push(spring);
      A.spring = { obj: spring, y0: lb * 0.3 + r * 0.25, y1: r * 2.2 + r * 0.25 };
    }
    acts.push(A); groups[grp].push(barrel, rod);
  }
  // ---- cable bundle: a chain of short segments along a curve through three anchors (shoulder, elbow, hand). It is
  // re-laid every frame, so the cables bend round the elbow and slide as the arm moves.
  const cables = [];
  function cable(grp, bA, pA, bM, pM, bB, pB, r, m, n = 14) {
    if (!bA || !bM || !bB) { missing.push(grp); return; }
    const segs = [];
    const geo = new THREE.CylinderGeometry(r, r, 1, 6, 1, true); geo.translate(0, 0.5, 0);
    for (let i = 0; i < n; i++) { const o = new THREE.Mesh(geo, m); root.add(o); segs.push(o); groups[grp].push(o); }
    const C = { grp, a: anchor(bA, pA), m: anchor(bM, pM), b: anchor(bB, pB), segs, fore: foreOf(bM, bB) }; cables.push(C);
    if (r > 0.001) { mount(grp, C.a, r * 1.5); mount(grp, C.b, r * 1.5); }
  }
  // ---- ball-and-socket (head on the child bone, cup on the parent)
  function ballJoint(grp, parent, child, r, openDir) {
    if (!parent || !child) { missing.push(grp); return; }
    const c = wp(child);
    const ball = mesh(new THREE.SphereGeometry(r, 24, 18), M.chrome); ball.position.copy(c);
    const neck = mesh(new THREE.CylinderGeometry(r * 0.45, r * 0.55, r * 1.6, 14), M.brushed);
    neck.position.copy(c).addScaledVector(openDir, r * 1.2); neck.quaternion.setFromUnitVectors(Y, openDir);
    const cup = mesh(new THREE.SphereGeometry(r * 1.18, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), M.gun);
    cup.material = M.gun; cup.position.copy(c); cup.quaternion.setFromUnitVectors(Y, openDir.clone().negate());
    const ring = mesh(new THREE.TorusGeometry(r * 1.08, r * 0.08, 6, 28), M.glow);
    ring.position.copy(c).addScaledVector(openDir, -r * 0.42); ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), openDir);
    for (const o of [ball, neck]) { child.attach(o); groups[grp].push(o); }
    for (const o of [cup, ring]) { parent.attach(o); groups[grp].push(o); }
  }
  // ---- linked hinge with a driven gear pair: clevis plates on the parent, pin + tongue + gear on the child,
  // pinion on the parent turning the other way at the gear ratio
  function hinge(grp, parent, child, axis, r, upDir) {
    if (!parent || !child) { missing.push(grp); return; }
    const c = wp(child), ax = axis.clone().normalize();
    const pin = mesh(new THREE.CylinderGeometry(r * 0.32, r * 0.32, r * 3.2, 16), M.chrome); pin.position.copy(c); pin.quaternion.setFromUnitVectors(Y, ax);
    const tongue = mesh(new THREE.CylinderGeometry(r, r, r * 0.9, 24), M.gun); tongue.position.copy(c); tongue.quaternion.copy(pin.quaternion);
    child.attach(pin); child.attach(tongue);
    for (const s of [1, -1]) {
      const plate = mesh(cbox(r * 2.1, r * 0.3, r * 2.6), M.brushed);
      plate.position.copy(c).addScaledVector(ax, s * r * 0.75).addScaledVector(upDir, r * 0.7); plate.quaternion.setFromUnitVectors(Y, ax);
      plate.userData.kitHide = 'hinge'; parent.attach(plate); groups[grp].push(plate);
    }
    // gear on the child side of the hinge, coaxial with the pin
    const G = gear(r * 1.25, r * 0.32, 20, M); G.position.copy(c).addScaledVector(ax, r * 1.25); G.quaternion.setFromUnitVectors(Y, ax);
    child.attach(G);
    // pinion on the parent, meshing with it (centre distance = sum of the pitch radii)
    const rp = r * 0.62, P = gear(rp, r * 0.32, 10, M);
    P.position.copy(c).addScaledVector(ax, r * 1.25).addScaledVector(upDir, r * 1.25 + rp + r * 0.12); P.quaternion.setFromUnitVectors(Y, ax);
    const holder = new THREE.Group(); holder.position.copy(P.position); holder.quaternion.copy(P.quaternion); parent.attach(holder);
    P.position.set(0, 0, 0); P.quaternion.identity(); holder.add(P);
    groups[grp].push(pin, tongue, G, holder);
    // flexion angle: between the parent's and the child's long axes
    const gc = child.children.find((o) => o.isBone);
    gears.push({ P, ratio: (r * 1.25) / rp, parent, child, gc, a0: null });
  }
  // ---- universal joint at the wrist
  function ujoint(grp, parent, child, r) {
    if (!parent || !child) { missing.push(grp); return; }
    const c = wp(child);
    const cross = new THREE.Group(); cross.position.copy(c);
    cross.add(mesh(new THREE.CylinderGeometry(r * 0.25, r * 0.25, r * 2.4, 10), M.chrome, null, [0, 0, Math.PI / 2]));
    cross.add(mesh(new THREE.CylinderGeometry(r * 0.25, r * 0.25, r * 2.4, 10), M.chrome, null, [Math.PI / 2, 0, 0]));
    cross.add(mesh(cbox(r * 0.7, r * 0.7, r * 0.7), M.gun));
    child.attach(cross);
    const yoke = mesh(new THREE.TorusGeometry(r * 1.2, r * 0.22, 6, 20, Math.PI), M.brushed); yoke.position.copy(c); parent.attach(yoke);
    groups[grp].push(cross, yoke);
  }

  // ---------------- arms
  const fwd = new THREE.Vector3(0, 0, 1);
  for (const [c, grp] of [['l', 'armL'], ['r', 'armR']]) {
    const sx = c === 'l' ? 1 : -1;
    const col = B(c + 'Collar'), sh = B(c + 'ShldrBend'), fa = B(c + 'ForearmBend'), ft = B(c + 'ForearmTwist') || fa, hd = B(c + 'Hand'), chest = B('chestUpper');
    if (!sh || !fa || !hd) { missing.push(grp); continue; }
    const S = wp(sh), E = wp(fa), W = wp(hd), up = S.clone().sub(E), uL = up.length(); up.normalize();
    const fd = W.clone().sub(E), fL = fd.length(); fd.normalize();
    const lat = new THREE.Vector3(sx, 0, 0);
    const P = (base, ...terms) => { const p = base.clone(); for (let i = 0; i < terms.length; i += 2) p.addScaledVector(terms[i], terms[i + 1]); return p; };
    // shoulder: ball-and-socket (humeral head ~46 mm), deltoid heads from the acromion
    ballJoint(grp, col || chest, sh, 0.023, up.clone().negate());
    const acro = P(S, up, 0.03, lat, 0.01);
    actuator(grp, col || chest, P(acro, fwd, 0.025), sh, P(S, up, -0.45 * uL, fwd, 0.016), 0.004);
    actuator(grp, col || chest, P(acro, lat, 0.012), sh, P(S, up, -0.45 * uL, lat, 0.018), 0.0045);
    actuator(grp, col || chest, P(acro, fwd, -0.025), sh, P(S, up, -0.45 * uL, fwd, -0.016), 0.004);
    // elbow: linked hinge about the lateral axis, biceps / brachialis / triceps
    hinge(grp, B(c + 'ShldrTwist') || sh, fa, lat, 0.011, up);
    actuator(grp, col || chest, P(S, fwd, 0.022, up, 0.01), fa, P(E, fd, 0.035, fwd, 0.014), 0.005);
    actuator(grp, B(c + 'ShldrTwist') || sh, P(E, up, 0.45 * uL, fwd, 0.015), fa, P(E, fd, 0.03, fwd, 0.01), 0.0042);
    actuator(grp, sh, P(S, up, -0.25 * uL, fwd, -0.018), fa, P(E, fd, -0.012, fwd, -0.02), 0.005);
    // wrist: universal joint, flexor and extensor
    ujoint(grp, ft, hd, 0.008);
    actuator(grp, ft, P(E, fd, 0.3 * fL, fwd, 0.012), hd, P(W, fd, 0.025, fwd, 0.01), 0.003);
    actuator(grp, ft, P(E, fd, 0.3 * fL, fwd, -0.012), hd, P(W, fd, 0.025, fwd, -0.01), 0.003);
    // cable bundles: power / signal lines from the shoulder, round the elbow, into the hand
    const cbl = [[0.012, 0.006, M.rubber, 0.0022], [-0.006, 0.012, M.red, 0.0013], [0.004, -0.012, M.blue, 0.0013], [-0.012, -0.004, M.rubber, 0.0018]];
    for (const [f, l, m, r] of cbl) cable(grp, sh, P(S, up, -0.12 * uL, fwd, f, lat, l), fa, P(E, fwd, f * 1.1 - 0.004, lat, l * 0.9, fd, 0.01), hd, P(W, fd, 0.012, fwd, f * 0.5, lat, l * 0.5), r, m);
    // forearm: a row of electrode blocks (neural interface) on the back of the forearm, each with a fan of coloured
    // wires that gather into a loom running to the wrist; a brushed housing plate rides beside them on the ulna side
    const wcol = [M.red, M.blue, M.led, M.chrome];
    for (let i = 0; i < 5; i++) {
      const t = 0.3 + i * 0.12, pe = P(E, fd, t * fL, fwd, -0.012, lat, 0.004);
      const blk = mesh(cbox(0.009, 0.007, 0.004), M.gun); blk.position.copy(pe); blk.quaternion.setFromUnitVectors(Y, fd);
      ft.attach(blk); groups[grp].push(blk);
      for (let k = 0; k < 3; k++) cable(grp, ft, P(pe, lat, (k - 1) * 0.0025, fwd, -0.002), ft, P(E, fd, (t + 0.9) / 2 * fL, fwd, -0.018, lat, -0.008 + k * 0.002), hd, P(W, fd, 0.005, fwd, -0.012, lat, -0.006 + k * 0.002), 0.0006, wcol[(i + k) % 4], 6);
    }
    const hous = mesh(cbox(0.004, fL * 0.5, 0.014), M.brushed); hous.position.copy(P(E, fd, 0.5 * fL, lat, 0.02, fwd, -0.006)); hous.quaternion.setFromUnitVectors(Y, fd);
    ft.attach(hous); groups[grp].push(hous);
    // palm core: a round hub in the middle of the palm (ring, spokes, glowing centre) that the finger tendons leave from
    {
      const pc = new THREE.Group(); pc.position.copy(P(W, fd, 0.045, lat, -0.008)); pc.quaternion.setFromUnitVectors(Y, lat.clone().negate());
      pc.add(mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.004, 28), M.gun));
      pc.add(mesh(new THREE.TorusGeometry(0.012, 0.0016, 8, 28), M.chrome, [0, 0.002, 0], [Math.PI / 2, 0, 0]));
      pc.add(mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.006, 18), M.glow));
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; pc.add(mesh(cbox(0.0016, 0.0035, 0.008), M.brushed, [Math.cos(a) * 0.008, 0.001, Math.sin(a) * 0.008], [0, -a, 0])); }
      hd.attach(pc); groups[grp].push(pc);
    }
    // fingers: phalanx links between the joints, knuckle pins at each joint, and a tendon wire along the back
    for (const f of ['Thumb', 'Index', 'Mid', 'Ring', 'Pinky']) {
      for (let k = 1; k <= 3; k++) {
        const b = B(c + f + k); if (!b) continue;
        const nx = B(c + f + (k + 1)) || b.children.find((o) => o.isBone);
        const p0 = wp(b), p1 = nx ? wp(nx) : null;
        const dirF = p1 ? p1.clone().sub(p0) : null; const Lf = dirF ? dirF.length() : 0.012; if (dirF) dirF.normalize();
        const dir = dirF || wp(b).sub(wp(b.parent)).normalize();
        const rf = k === 1 ? 0.0034 : 0.0028;
        const link = mesh(cbox(rf * 1.5, Lf * 0.72, rf * 1.2), k === 2 ? M.brushed : M.gun);
        link.position.copy(p0).addScaledVector(dir, Lf * 0.5); link.quaternion.setFromUnitVectors(Y, dir);
        link.userData.kitHide = 'finger'; b.attach(link); groups[grp].push(link);
        const kn = mesh(new THREE.CylinderGeometry(rf * 0.75, rf * 0.75, rf * 2.0, 12), M.chrome);
        kn.position.copy(p0); const kax = new THREE.Vector3().crossVectors(dir, fwd); if (kax.lengthSq() < 1e-6) kax.copy(lat); kn.quaternion.setFromUnitVectors(Y, kax.normalize());
        kn.userData.kitHide = 'finger'; b.attach(kn); groups[grp].push(kn);
      }
      const b1 = B(c + f + 1), b3 = B(c + f + 3);
      if (b1 && b3) { const t3 = wp(b3); cable(grp, hd, P(W, fd, 0.02, fwd, 0.006), b1, wp(b1).add(new THREE.Vector3(0, 0.003, 0)), b3, t3.add(new THREE.Vector3(0, 0.002, 0)), 0.0007, M.chrome, 6); }
    }
  }
  // ---------------- legs
  const pelvis = B('pelvis');
  for (const c of ['l', 'r']) {
    const sx = c === 'l' ? 1 : -1;
    const th = B(c + 'ThighBend'), sn = B(c + 'Shin'), ft = B(c + 'Foot');
    if (!pelvis || !th || !sn || !ft) { missing.push('legs'); continue; }
    const H = wp(th), K = wp(sn), A = wp(ft), dn = K.clone().sub(H).normalize(), tL = H.distanceTo(K);
    const lat = new THREE.Vector3(sx, 0, 0);
    ballJoint('legs', pelvis, th, 0.016, dn);
    hinge('legs', B(c + 'ThighTwist') || th, sn, lat, 0.014, dn.clone().negate());
    actuator('legs', pelvis, H.clone().add(new THREE.Vector3(sx * 0.01, 0.03, 0.05)), sn, K.clone().add(new THREE.Vector3(0, -0.07, 0.035)), 0.006);
    actuator('legs', pelvis, H.clone().add(new THREE.Vector3(-sx * 0.01, -0.04, -0.05)), sn, K.clone().add(new THREE.Vector3(0, -0.04, -0.03)), 0.0055);
    actuator('legs', pelvis, H.clone().add(new THREE.Vector3(sx * 0.02, 0.06, -0.07)), th, H.clone().addScaledVector(dn, 0.2 * tL).add(new THREE.Vector3(sx * 0.03, 0, -0.01)), 0.006);
    // lateral exoskeleton rails: a thigh rail and a shin rail meeting at a round knee hub on the outside of the knee,
    // and an ankle hub where the shin rail meets the foot plate (the rails ride on their own bones, so the hubs turn)
    const rail = (bone, a, b, w, m) => { const dl = b.clone().sub(a), l = dl.length(); const o = mesh(cbox(w, l, w * 0.45), m); o.position.copy(a).addScaledVector(dl, 0.5); o.quaternion.setFromUnitVectors(Y, dl.normalize()); if (m === M.black) o.userData.kitHide = 'rail'; bone.attach(o); groups.legs.push(o); };
    const out = (p, k) => p.clone().add(new THREE.Vector3(sx * k, 0, 0));
    rail(th, out(H, 0.075).add(new THREE.Vector3(0, -0.03, 0)), out(K, 0.06), 0.014, M.black);
    rail(sn, out(K, 0.06), out(A, 0.045).add(new THREE.Vector3(0, 0.03, 0)), 0.012, M.black);
    rail(sn, out(K, 0.063).add(new THREE.Vector3(0, -0.04, 0.004)), out(A, 0.048).add(new THREE.Vector3(0, 0.08, 0.004)), 0.003, M.glow);
    for (const [bone, p, r] of [[sn, out(K, 0.066), 0.022], [ft, out(A, 0.048), 0.016]]) {
      const hub = new THREE.Group(); hub.position.copy(p); hub.quaternion.setFromUnitVectors(Y, new THREE.Vector3(sx, 0, 0));
      hub.add(mesh(new THREE.CylinderGeometry(r, r, r * 0.5, 28), M.gun));
      hub.add(mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.62, r * 0.62, 24), M.chrome));
      hub.add(mesh(new THREE.TorusGeometry(r * 0.82, r * 0.07, 6, 28), M.glow, [0, r * 0.26, 0], [Math.PI / 2, 0, 0]));
      bone.attach(hub); groups.legs.push(hub);
    }
    // shin: coil-over shock from the back of the knee to the heel (like a running-blade / prosthetic shin damper)
    actuator('legs', sn, K.clone().add(new THREE.Vector3(0, -0.03, -0.035)), ft, A.clone().add(new THREE.Vector3(0, -0.015, -0.045)), 0.0055, { spring: true });
    // hamstring-side support link from the thigh to the knee
    actuator('legs', th, K.clone().addScaledVector(dn, -0.12).add(new THREE.Vector3(sx * 0.02, 0, -0.03)), sn, K.clone().add(new THREE.Vector3(sx * 0.025, -0.05, -0.015)), 0.004);
  }
  // ---------------- trunk
  const chestL = B('chestLower'), chestU = B('chestUpper'), head = B('head');
  if (pelvis && chestU) {
    const Pp = wp(pelvis), Cu = wp(chestU);
    for (const sx of [1, -1]) {
      actuator('trunk', pelvis, Pp.clone().add(new THREE.Vector3(sx * 0.035, 0.03, -0.06)), chestU, Cu.clone().add(new THREE.Vector3(sx * 0.04, 0, -0.07)), 0.006);
      if (chestL) actuator('trunk', pelvis, Pp.clone().add(new THREE.Vector3(sx * 0.03, 0.0, 0.07)), chestL, wp(chestL).add(new THREE.Vector3(sx * 0.035, -0.02, 0.08)), 0.005);
      if (head) actuator('trunk', chestU, Cu.clone().add(new THREE.Vector3(sx * 0.03, 0.05, 0.05)), head, wp(head).add(new THREE.Vector3(sx * 0.045, 0.0, -0.01)), 0.0035);
    }
    // neck: cable bundles from the top of the chest, past the neck, into the base of the skull (front and both sides)
    const nk = B('neckUpper') || B('neckLower');
    if (head && nk) {
      const Hd = wp(head), Nk = wp(nk);
      for (const [x, z, m, r] of [[0.022, 0.02, M.rubber, 0.0028], [-0.022, 0.02, M.rubber, 0.0028], [0.03, -0.01, M.red, 0.0018], [-0.03, -0.01, M.blue, 0.0018], [0.012, -0.03, M.rubber, 0.0022], [-0.012, -0.03, M.rubber, 0.0022]])
        cable('trunk', chestU, Cu.clone().add(new THREE.Vector3(x * 1.4, 0.04, z)), nk, Nk.clone().add(new THREE.Vector3(x, 0, z * 0.8)), head, Hd.clone().add(new THREE.Vector3(x * 0.8, 0.005, z * 0.6)), r, m, 10);
    }
    // shoulder-blade linkage: two-bar struts from the upper spine out to each scapula (collar bone), with pivot eyes
    for (const c of ['l', 'r']) {
      const col = B(c + 'Collar'), sx = c === 'l' ? 1 : -1; if (!col) continue;
      const S = wp(col);
      actuator('trunk', chestU, Cu.clone().add(new THREE.Vector3(sx * 0.012, 0.02, -0.085)), col, S.clone().add(new THREE.Vector3(sx * 0.07, -0.03, -0.075)), 0.0035);
      if (chestL) actuator('trunk', chestL, wp(chestL).add(new THREE.Vector3(sx * 0.012, 0.0, -0.09)), col, S.clone().add(new THREE.Vector3(sx * 0.06, -0.09, -0.07)), 0.0035);
    }
  } else missing.push('trunk');

  for (const k in groups) for (const o of groups[k]) { o.visible = false; o.userData.noExport = true; }

  const tmpA = V(), tmpB = V(), d = V(), q = new THREE.Quaternion(), c0 = V(), p0 = V(), p1 = V();
  const bez = (a, c, b, t, out) => out.copy(a).multiplyScalar((1 - t) * (1 - t)).addScaledVector(c, 2 * t * (1 - t)).addScaledVector(b, t * t);
  const segDir = (bone, toward) => wp(toward).sub(wp(bone)).normalize();
  return {
    missing,
    groups,
    // replaced by real parts (mechKit): taken out of the scene and out of the visibility groups
    drop(tag) {
      for (const k in groups) groups[k] = groups[k].filter((o) => { if (o.userData.kitHide !== tag) return true; o.removeFromParent(); return false; });
    },
    // vis: {armL, armR, trunk, legs} in 0..1
    update(dt, vis) {
      for (const k in groups) { const on = vis[k] > 0; for (const o of groups[k]) o.visible = on; }
      // with that side's arm cannon out, the forearm's actuators and cables fold back into their mounts (the gun
      // takes the forearm)
      const fold = (f) => (f ? 1 - sstep01(Math.min(1, (vis[f === 'l' ? 'canL' : 'canR'] || 0) / 0.2)) : 1);
      for (const m of mounts) if (m.fore && m.g.visible) { const fk = fold(m.fore); m.g.visible = fk > 0.01; m.g.scale.setScalar(Math.max(0.001, fk)); }
      for (const A of acts) {
        const fk = fold(A.fore), on = vis[A.grp] > 0 && fk > 0.01;
        A.barrel.visible = A.rod.visible = on;
        if (A.spring) A.spring.obj.visible = on;
        if (!on) continue;
        A.a.getWorldPosition(tmpA); A.b.getWorldPosition(tmpB);
        root.parent.worldToLocal(tmpA); root.parent.worldToLocal(tmpB);
        d.subVectors(tmpB, tmpA); const L = d.length(); d.normalize();
        A.barrel.position.copy(tmpA); A.barrel.quaternion.setFromUnitVectors(Y, d);
        A.rod.position.copy(tmpB); A.rod.quaternion.setFromUnitVectors(Y, q.set(0, 0, 0, 1) && d.clone().negate());
        const k = vis[A.grp], s = (0.35 + 0.65 * k) * fk;
        A.barrel.scale.setScalar(s); A.rod.scale.setScalar(s);
        // load: rate of extension, smoothed
        const rate = dt > 0 ? Math.abs(L - A.L) / dt / A.L0 : 0; A.L = L;
        A.load += (Math.min(1, rate * 4) - A.load) * Math.min(1, dt * 8);
        A.glow.emissiveIntensity = (0.6 + 2.5 * A.load) * 2.5;
        if (A.spring) {
          // seats: on the barrel (y0 from A) and on the rod (y1 from B)
          const sp = A.spring.obj, y0 = A.spring.y0 * s, y1 = A.spring.y1 * s;
          sp.position.copy(tmpA).addScaledVector(d, y0); sp.quaternion.copy(A.barrel.quaternion);
          sp.scale.set(s, Math.max(0.001, L - y0 - y1), s);
        }
      }
      for (const C of cables) {
        const fk = fold(C.fore), on = vis[C.grp] > 0 && fk > 0.01;
        for (const o of C.segs) o.visible = on;
        if (!on) continue;
        C.a.getWorldPosition(tmpA); C.b.getWorldPosition(tmpB); C.m.getWorldPosition(c0);
        root.parent.worldToLocal(tmpA); root.parent.worldToLocal(tmpB); root.parent.worldToLocal(c0);
        // quadratic Bezier passing through the elbow anchor at t = 0.5
        c0.multiplyScalar(2).addScaledVector(tmpA, -0.5).addScaledVector(tmpB, -0.5);
        const n = C.segs.length, s = (0.35 + 0.65 * vis[C.grp]) * fk;
        bez(tmpA, c0, tmpB, 0, p0);
        for (let i = 0; i < n; i++) {
          bez(tmpA, c0, tmpB, (i + 1) / n, p1);
          d.subVectors(p1, p0); const l = d.length(); d.normalize();
          const o = C.segs[i]; o.position.copy(p0); o.quaternion.setFromUnitVectors(Y, d); o.scale.set(s, l * 1.04, s);
          p0.copy(p1);
        }
      }
      for (const G of gears) {
        if (!G.gc) continue;
        const a = segDir(G.parent, G.child).angleTo(segDir(G.child, G.gc));   // flexion angle
        G.P.rotation.y = -a * G.ratio;
      }
    },
    setGlow(c) { for (const A of acts) A.glow.emissive.copy(c); },
  };
}
function mesh(geo, m, pos, rot) { const o = new THREE.Mesh(geo, m); if (pos) o.position.set(...pos); if (rot) o.rotation.set(...rot); return o; }
