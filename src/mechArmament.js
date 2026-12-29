// Hatch armament (viewer only, not exported): the hatches (mechHatch.js) are not only service openings; each holds a
// weapon or a combat device of its own, stowed flat in the cavity and brought out on a real mechanism once its hatch is
// open. Original designs for the AR-7 LUMEN frame:
//  - Shoulder missile pods (L/R): a 2x3 tube pod lies flat in the shoulder cavity; a three-stage column lifts it out,
//    a rotary joint turns it to aim forward, and the muzzle caps flip open.
//  - Chest rotary emitter: a six-barrel cluster on a telescoping boom swings up out of the chest doors, aims forward and
//    spins up (the barrels turn, the muzzle ring glows).
//  - Hip sidearm (L/R): a compact pistol in the hip drum, pushed out on a scissor arm and turned grip-up, at hand height.
//  - Elbow blades (L/R): a blade on the triceps rails slides past the elbow along the forearm, its edge lit.
//  - Knee launchers (L/R): a four-tube flechette block rises from the knee and tilts forward.
//  - Flank drones (L/R): a folded micro-drone pops out of each flank vent, unfolds its four arms, spins up and hovers
//    beside the body.
//  - Abdominal lens: a beam emitter rises through the open iris; its coils and the lens charge up.
import * as THREE from 'three';
import { cbox } from './mechHardware.js';
import { Sequence } from './mechSeq.js';
import { registerDrive } from './mechDrive.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mesh = (geo, m, pos, rot) => { const o = new THREE.Mesh(geo, m); if (pos) o.position.set(...pos); if (rot) o.rotation.set(...rot); return o; };
const cylY = (r, h, m, pos, seg = 16) => mesh(new THREE.CylinderGeometry(r, r, h, seg), m, pos);
const cylZ = (r, h, m, pos, seg = 16) => mesh(new THREE.CylinderGeometry(r, r, h, seg), m, pos, [Math.PI / 2, 0, 0]);
const cylX = (r, h, m, pos, seg = 16) => mesh(new THREE.CylinderGeometry(r, r, h, seg), m, pos, [0, 0, Math.PI / 2]);
// a quaternion that turns local +Y onto `fwd` and local +X as near `up` as it can go
const _b = new THREE.Matrix4();
function aimQ(fwd, up) {
  const Yv = fwd.clone().normalize(), Xv = up.clone().addScaledVector(Yv, -up.dot(Yv)).normalize(), Zv = new THREE.Vector3().crossVectors(Xv, Yv);
  return new THREE.Quaternion().setFromRotationMatrix(_b.makeBasis(Xv, Yv, Zv));
}

export function buildArmament(hatch, M, MECH) {
  if (!hatch || !hatch.H || !hatch.H.length) return null;
  const hm = hatch.mats;
  const mats = {
    armor: new THREE.MeshPhysicalMaterial({ name: 'MechArmArmor', color: 0x2b2e34, metalness: 1, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.2 }),
    plate: new THREE.MeshPhysicalMaterial({ name: 'MechArmPlate', color: 0xc9ccd1, metalness: 0.9, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 }),
    blade: new THREE.MeshPhysicalMaterial({ name: 'MechArmBlade', color: 0xd8dde4, metalness: 1, roughness: 0.12, clearcoat: 1 }),
    red: new THREE.MeshStandardMaterial({ name: 'MechArmRed', color: 0x0a0202, emissive: new THREE.Color(0xff2a1a), emissiveIntensity: 0 }),
    edge: new THREE.MeshStandardMaterial({ name: 'MechArmEdge', color: 0x0a0402, emissive: new THREE.Color(0xff7a2a), emissiveIntensity: 0 }),
    beam: new THREE.MeshStandardMaterial({ name: 'MechArmLens', color: 0x02060c, emissive: new THREE.Color(0x7fd4ff), emissiveIntensity: 0 }),
    stripe: new THREE.MeshStandardMaterial({ name: 'MechArmStripe', color: 0xc9a020, metalness: 0.6, roughness: 0.35 }),
  };
  const W = [];   // weapons: { h, root, pose(q, t) }
  // bind-space directions in a hatch frame's own axes
  const inFrame = (h, d) => d.clone().transformDirection(h.G.userData.GbI);
  const FWD = V3(0, 0, 1), UP = V3(0, 1, 0);
  // a three-stage telescoping column on the cavity floor, along the frame's Z (returns its update)
  const column = (G, x, y, z0, r) => {
    const st = [0, 1, 2].map((k) => { const o = cylZ(r * (1 - 0.18 * k), 1, k ? M.chrome : M.gun, null, 14); G.add(o); return o; });
    G.add(cylZ(r * 1.5, 0.003, mats.armor, [x, y, z0 + 0.0015], 18));
    return (top) => { const L = Math.max(0.004, top - z0); st.forEach((o, k) => { const l = L * (0.45 + 0.27 * k); o.scale.set(1, Math.min(L, l), 1); o.position.set(x, y, z0 + (k ? L - Math.min(L, l) : 0) + Math.min(L, l) / 2); }); };
  };

  for (const h of hatch.H) {
    const k = h.site.key, G = h.G, zf = -h.D + 0.003, fwd = inFrame(h, FWD), up = inFrame(h, UP);
    const root = new THREE.Group(); root.name = 'MechArm' + h.name.replace('Hatch', ''); root.visible = false; G.add(root);
    const w = { h, k, root };
    if (k === 'shoulder') {
      // the pod: armoured box, 2x3 launch tubes along its +Y, a hinged cap row at the muzzle end
      const pod = new THREE.Group(); root.add(pod);
      pod.add(mesh(cbox(0.03, 0.05, 0.02), mats.armor));
      pod.add(mesh(cbox(0.031, 0.006, 0.021), mats.stripe, [0, -0.012, 0]));
      const tubes = [];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
        const x = -0.0095 + i * 0.0095, z = -0.0048 + j * 0.0096;
        pod.add(cylY(0.0041, 0.052, M.gun, [x, 0.001, z], 12));
        pod.add(mesh(new THREE.CircleGeometry(0.0033, 12), mats.red, [x, 0.0272, z], [-Math.PI / 2, 0, 0]));
        tubes.push([x, z]);
      }
      const caps = [0, 1].map((j) => { const c = new THREE.Group(); c.position.set(0, 0.027, -0.0098 + j * 0.0196); pod.add(c); c.add(mesh(cbox(0.03, 0.0016, 0.0098), mats.plate, [0, 0.0008, (j ? -1 : 1) * 0.0049])); c.add(cylX(0.0012, 0.031, M.chrome, [0, 0, 0], 8)); c.userData.j = j; return c; });
      pod.add(mesh(cbox(0.012, 0.01, 0.006), M.gun, [0, -0.02, -0.013]));   // the yoke on the column
      const col = column(root, 0, -0.008, zf, 0.004);
      const q0 = aimQ(V3(0, 1, 0), V3(0, 0, 1)), q1 = aimQ(fwd.clone().addScaledVector(up, 0.15), up);
      w.pose = (q) => {
        const lift = 0.006 + 0.05 * sstep(0, 1, q.podLift);
        col(lift); pod.position.set(0, -0.008, lift + 0.013);
        pod.quaternion.copy(q0).slerp(q1, sstep(0, 1, q.podAim));
        for (const c of caps) c.rotation.x = (c.userData.j ? 1 : -1) * 1.9 * sstep(0, 1, q.caps);
      };
    } else if (k === 'chest') {
      // the rotary emitter: housing, six barrels on a spinning carrier, a muzzle ring; on a two-stage boom from the top edge
      const boom = new THREE.Group(); boom.position.set(0, h.b * 0.55, zf + 0.006); root.add(boom);
      boom.add(cylX(0.004, 0.03, M.chrome, [0, 0, 0], 12));
      const arm = new THREE.Group(); boom.add(arm);
      arm.add(mesh(cbox(0.007, 0.04, 0.005), mats.armor, [0, -0.02, 0]));
      const gun = new THREE.Group(); gun.position.set(0, -0.04, 0); arm.add(gun);
      gun.add(cylY(0.0105, 0.026, mats.armor, [0, 0, 0], 20));
      gun.add(mesh(new THREE.TorusGeometry(0.0108, 0.0012, 6, 24), mats.stripe, [0, 0.006, 0], [Math.PI / 2, 0, 0]));
      const rot = new THREE.Group(); rot.position.y = 0.013; gun.add(rot);
      for (let i = 0; i < 6; i++) { const an = i / 6 * Math.PI * 2; rot.add(cylY(0.0022, 0.05, M.gun, [Math.cos(an) * 0.0062, 0.025, Math.sin(an) * 0.0062], 10)); }
      rot.add(cylY(0.0028, 0.05, M.chrome, [0, 0.025, 0], 10));
      for (const y of [0.018, 0.04]) rot.add(cylY(0.0092, 0.0025, mats.plate, [0, y, 0], 18));
      const ring = mesh(new THREE.TorusGeometry(0.0062, 0.0012, 6, 20), mats.red, [0, 0.051, 0], [Math.PI / 2, 0, 0]); rot.add(ring);
      // stowed: arm lies down the cavity, barrels pointing down; out: the arm swings up and out, the gun aims forward
      const gq1 = aimQ(fwd, up);
      w.pose = (q, t) => {
        const sw = sstep(0, 1, q.boom);
        boom.rotation.x = -Math.PI * 0.62 * sw; boom.position.z = zf + 0.006 + 0.012 * sw;
        boom.updateMatrix(); arm.updateMatrix();
        // the gun's own turn: from along the arm to forward in the frame (undo the boom's turn)
        const qArm = new THREE.Quaternion().setFromEuler(boom.rotation);
        const qWant = new THREE.Quaternion().copy(qArm).invert().multiply(gq1);
        gun.quaternion.identity().slerp(qWant, sstep(0.3, 1, q.boom));
        rot.rotation.y = t * 40 * sstep(0, 1, q.spin);
      };
      w.spinMat = true;
    } else if (k === 'hip') {
      // the sidearm: slide, frame, barrel, grip (with a magazine base), on a scissor arm that pushes it out
      const gunG = new THREE.Group(); root.add(gunG);
      gunG.add(mesh(cbox(0.012, 0.052, 0.016), mats.armor, [0, 0.004, 0]));                  // slide
      gunG.add(mesh(cbox(0.0125, 0.03, 0.004), mats.stripe, [0, -0.006, 0.0085]));
      gunG.add(cylY(0.0028, 0.012, M.chrome, [0, 0.034, 0.002], 10));                        // muzzle
      gunG.add(mesh(new THREE.CircleGeometry(0.002, 10), mats.red, [0, 0.0402, 0.002], [-Math.PI / 2, 0, 0]));
      gunG.add(mesh(cbox(0.011, 0.016, 0.03), M.gun, [-0.0, -0.016, -0.02], [0.25, 0, 0]));   // grip (toward local -Z)
      gunG.add(mesh(cbox(0.012, 0.018, 0.004), mats.plate, [0, -0.02, -0.036], [0.25, 0, 0]));
      gunG.add(mesh(new THREE.TorusGeometry(0.006, 0.001, 6, 14, Math.PI), M.chrome, [0, -0.004, -0.01], [0, Math.PI / 2, 0]));   // trigger guard
      const links = [0, 1].map((i) => { const l = mesh(cbox(0.003, 0.003, 1), M.chrome); root.add(l); return l; });
      // stowed: lying flat, barrel down, grip inward; out: barrel forward, grip down (-Z local of the gun = world down)
      const q0 = aimQ(V3(0, -1, 0), V3(0, 0, 1)), q1 = aimQ(fwd, up.clone().negate());
      w.pose = (q) => {
        const e = sstep(0, 1, q.draw), out = 0.004 + 0.05 * e;
        gunG.position.set(0, 0, zf + 0.012 + out);
        gunG.quaternion.copy(q0).slerp(q1, sstep(0.35, 1, q.draw));
        links.forEach((l, i) => { const x = (i ? 1 : -1) * 0.009 * (1 - e * 0.6); l.scale.z = out + 0.008; l.position.set(x, 0, zf + (out + 0.008) / 2 + 0.002); l.rotation.y = (i ? -1 : 1) * 0.35 * (1 - e); });
      };
      gunG.userData.grip = true;
    } else if (k === 'triceps') {
      // the blade: a tapered plate with a lit edge, on a carriage running on the rails
      const car = new THREE.Group(); root.add(car);
      const sh = new THREE.Shape(); sh.moveTo(-0.006, 0.04); sh.lineTo(0.006, 0.04); sh.lineTo(0.0075, -0.03); sh.lineTo(0, -0.062); sh.lineTo(-0.004, -0.035); sh.lineTo(-0.006, 0.04);
      const bl = mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.0018, bevelEnabled: true, bevelThickness: 0.0006, bevelSize: 0.0006, bevelSegments: 1 }), mats.blade, [0, 0, -0.0009]);
      car.add(bl);
      const ed = new THREE.Shape(); ed.moveTo(0.0068, -0.003); ed.lineTo(0.0082, -0.031); ed.lineTo(0.0004, -0.064); ed.lineTo(0, -0.061); ed.lineTo(0.0072, -0.03); ed.lineTo(0.0058, -0.003);
      car.add(mesh(new THREE.ExtrudeGeometry(ed, { depth: 0.0022, bevelEnabled: false }), mats.edge, [0, 0, -0.0011]));
      car.add(mesh(cbox(0.016, 0.016, 0.006), mats.armor, [0, 0.045, 0])); car.add(mesh(cbox(0.017, 0.004, 0.0065), mats.stripe, [0, 0.04, 0]));
      w.pose = (q) => {
        const e = sstep(0, 1, q.blade);
        car.position.set(0, h.b * 0.2 - 0.085 * e, -0.008 + 0.012 * sstep(0, 0.2, q.blade));
      };
    } else if (k === 'knee') {
      const blk = new THREE.Group(); root.add(blk);
      blk.add(mesh(cbox(0.026, 0.03, 0.014), mats.armor));
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { blk.add(cylY(0.0042, 0.032, M.gun, [-0.0062 + i * 0.0124, 0.001, -0.0018 + j * 0.0036 * 0], 12)); }
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) blk.add(mesh(new THREE.CircleGeometry(0.0034, 12), mats.red, [-0.0062 + i * 0.0124, 0.0172, -0.0035 + j * 0.007], [-Math.PI / 2, 0, 0]));
      blk.add(mesh(cbox(0.027, 0.005, 0.015), mats.stripe, [0, -0.008, 0]));
      const col = column(root, 0, -0.004, zf, 0.0035);
      const q0 = aimQ(V3(0, 1, 0), V3(0, 0, 1)), q1 = aimQ(fwd.clone().addScaledVector(up, 0.35), up);
      w.pose = (q) => { const lift = 0.004 + 0.026 * sstep(0, 1, q.knee); col(lift); blk.position.set(0, -0.004, lift + 0.009); blk.quaternion.copy(q0).slerp(q1, sstep(0.3, 1, q.knee)); };
    } else if (k === 'flank') {
      // the drone: a hub with a sensor eye, four folding arms, rotors that spin; it flies out beside the body
      const dr = new THREE.Group(); root.add(dr);
      dr.add(cylZ(0.011, 0.007, mats.armor, null, 20));
      dr.add(mesh(new THREE.SphereGeometry(0.0042, 12, 8), mats.beam, [0, 0, 0.004]));
      dr.add(mesh(new THREE.TorusGeometry(0.0111, 0.0012, 6, 24), mats.stripe));
      const arms = [];
      for (let i = 0; i < 4; i++) {
        const an = i / 4 * Math.PI * 2 + Math.PI / 4, piv = new THREE.Group(); piv.position.set(Math.cos(an) * 0.009, Math.sin(an) * 0.009, 0); piv.rotation.z = an; dr.add(piv);
        const arm = new THREE.Group(); piv.add(arm);
        arm.add(mesh(cbox(0.018, 0.003, 0.003), M.gun, [0.009, 0, 0]));
        arm.add(cylZ(0.003, 0.005, M.chrome, [0.018, 0, 0.002], 10));
        const rotor = new THREE.Group(); rotor.position.set(0.018, 0, 0.005); arm.add(rotor);
        for (let b = 0; b < 2; b++) rotor.add(mesh(cbox(0.016, 0.0024, 0.0005), mats.plate, null, [0.2, 0, b * Math.PI]));
        arms.push({ arm, rotor });
      }
      w.pose = (q, t) => {
        const pop = sstep(0, 1, q.pop), fold = sstep(0, 1, q.unfold), fly = sstep(0, 1, q.fly);
        for (const A of arms) { A.arm.rotation.z = (1 - fold) * 1.25; A.rotor.rotation.z = t * 90 * fold; }
        const bob = Math.sin(t * 3.1 + h.s) * 0.004 * fly;
        dr.position.set(-0.03 * fly, 0.02 * fly + bob, zf + 0.006 + 0.02 * pop + 0.085 * fly);
        dr.rotation.set(0.15 * Math.sin(t * 2.3) * fly, 0, 0);
      };
    } else if (k === 'iris') {
      const em = new THREE.Group(); root.add(em);
      em.add(cylZ(0.012, 0.022, mats.armor, [0, 0, 0.011], 24));
      for (let i = 0; i < 4; i++) em.add(mesh(new THREE.TorusGeometry(0.0128, 0.0016, 6, 24), i % 2 ? hm.copper : mats.stripe, [0, 0, 0.004 + i * 0.005]));
      em.add(cylZ(0.0085, 0.004, M.chrome, [0, 0, 0.023], 24));
      em.add(mesh(new THREE.CircleGeometry(0.0075, 24), mats.beam, [0, 0, 0.0252]));
      const pr = []; for (let i = 0; i < 3; i++) { const an = i / 3 * Math.PI * 2 + 0.5, p = cylZ(0.0012, 0.012, M.chrome, [Math.cos(an) * 0.0095, Math.sin(an) * 0.0095, 0.03], 8); em.add(p); pr.push(p); }
      w.pose = (q) => { const e = sstep(0, 1, q.lens); em.position.set(0, 0, zf - 0.02 + 0.032 * e); for (const p of pr) p.position.z = 0.022 + 0.01 * sstep(0.5, 1, q.lens); };
    } else { root.parent.remove(root); continue; }
    W.push(w);
  }
  if (!W.length) return null;
  const seq = new Sequence('Hatch armament', [
    { key: 'unlock', label: 'weapon clamps', kind: 'solenoid', dur: 0.04 },
    { key: 'podLift', label: 'missile pods rise', kind: 'hydraulic', dur: 0.28 },
    { key: 'podAim', label: 'missile pods aim', kind: 'motor', dur: 0.2 },
    { key: 'caps', label: 'muzzle caps', kind: 'snap', c: 1.2, dur: 0.12 },
    { key: 'boom', label: 'chest emitter out', kind: 'hydraulic', dur: 0.34, at: { key: 'unlock', frac: 0.98 } },
    { key: 'spin', label: 'emitter spin-up', kind: 'motor', dur: 0.25 },
    { key: 'draw', label: 'sidearms presented', kind: 'linear', dur: 0.3, at: { key: 'unlock', frac: 0.98 } },
    { key: 'blade', label: 'elbow blades', kind: 'linear', dur: 0.24, at: { key: 'podLift', frac: 0.5 } },
    { key: 'knee', label: 'knee launchers', kind: 'hydraulic', dur: 0.26, at: { key: 'draw', frac: 0.4 } },
    { key: 'pop', label: 'drones eject', kind: 'snap', c: 1.3, dur: 0.12, at: { key: 'unlock', frac: 0.98 } },
    { key: 'unfold', label: 'drone arms unfold', kind: 'motor', dur: 0.18 },
    { key: 'fly', label: 'drones fly out', kind: 'hydraulic', dur: 0.35 },
    { key: 'lens', label: 'beam lens rises', kind: 'hydraulic', dur: 0.3, at: { key: 'unlock', frac: 0.98 } },
    { key: 'charge', label: 'weapons armed', kind: 'motor', dur: 0.3, at: { key: 'caps', frac: 0.5 } },
  ]);
  let value = 0, t = 0;
  const pose = (dt) => {
    t += dt || 0;
    const on = value > 0.001, q = seq.eval(value);
    for (const w of W) { w.root.visible = on; if (on) w.pose(q, t); }
    const g = MECH.uGlowGain.value, ch = clamp01(q.charge);
    mats.red.emissiveIntensity = (3 + 2 * Math.sin(t * 6) * ch) * ch * g;
    mats.edge.emissiveIntensity = 6 * sstep(0.2, 1, q.blade) * g;
    mats.beam.emissiveIntensity = (2 + 10 * ch * (0.8 + 0.2 * Math.sin(t * 9))) * sstep(0, 0.5, q.lens) * g;
    seq.verify();
  };
  registerDrive({ name: 'Armament interlock', kind: 'interlock', part: null, drives: 'weapons after their hatches', check: () => ({ ok: hatch.value >= 0.999 || value <= 0.001, msg: hatch.value >= 0.999 || value <= 0.001 ? 'every weapon moves only with its hatch fully open' : 'a weapon is out while its hatch is not fully open' }) });
  return {
    names: W.map((w) => w.root.name),
    get value() { return value; },
    set(v) { value = clamp01(v); },
    update(dt) { pose(dt); },
  };
}
