// Original full-body prosthesis frame "AR-7 / LUMEN" (this project's own spec, not taken from any existing work).
// Genre ideas only: a data-port plate at the nape, and an optical camouflage mode.
// - Nape plate: a rounded hex plate with three jacks and a status LED, parented to the upper neck bone so it follows the head.
// - Camouflage: swaps every visible material for a refractive, near-clear physical material (transmission), with a thin
//   cyan edge glow; turning it off restores the originals. A short shimmer sweep runs on the way in and out.
export const FRAME_SPEC = [
  ['Designation', 'AR-7 "LUMEN" full-body prosthesis (original)'],
  ['Organic parts', 'Brain and upper spinal cord in a sealed shock-mounted case; everything else synthetic'],
  ['Height / mass', '170 cm / 92 kg (carbon-ceramic frame, artificial muscle bundles)'],
  ['Interface', '3 nape jacks: data (wired dive), power, maintenance; status LED'],
  ['Skin', 'Replaceable polymer skin over modular panels; seams open for service'],
  ['Strength', 'Grip 1.8 kN, sustained lift 250 kg (limited to 40% in civilian mode)'],
  ['Joints', 'Human range of motion, with record-flexibility limits (see ROM)'],
  ['Senses', 'Optic: 12× zoom, low-light, thermal; audio 10 Hz–60 kHz'],
  ['Optical camo', 'Refractive skin film; best when still; seams and edges still visible in motion'],
  ['Power', 'Solid-state cell, 72 h; heat vents at the lumbar panels'],
];

export function buildProsthesis(THREE, rig, scene, opts = {}) {
  const skel = []; rig.group.traverse((o) => { if (o.isSkinnedMesh) skel.push(o.skeleton); });
  const B = (n) => { for (const s of skel) { const b = s.bones.find((x) => x.name === n); if (b) return b; } return null; };
  const neck = B('neckUpper') || B('neckLower'), head = B('head');
  rig.group.updateMatrixWorld(true);

  // ---------------- nape plate
  const plate = new THREE.Group(); plate.name = 'ProsthesisNape'; plate.userData.noExport = false;
  const metal = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 1, roughness: 0.28 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x15171b, metalness: 0.6, roughness: 0.5 });
  const led = new THREE.MeshStandardMaterial({ color: 0x062026, emissive: 0x38e8ff, emissiveIntensity: 3 });
  const hex = new THREE.CylinderGeometry(0.019, 0.019, 0.003, 6); hex.rotateX(Math.PI / 2); hex.rotateZ(Math.PI / 6); hex.scale(1, 1.45, 1);
  plate.add(new THREE.Mesh(hex, metal));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0062, 0.0012, 8, 20), metal);
  const jack = new THREE.CylinderGeometry(0.0048, 0.0048, 0.004, 16); jack.rotateX(Math.PI / 2);
  for (const y of [0.013, 0, -0.013]) {
    const j = new THREE.Mesh(jack, dark); j.position.set(0, y, 0.0005); plate.add(j);
    const r = rim.clone(); r.position.set(0, y, 0.0022); plate.add(r);
  }
  const ledM = new THREE.Mesh(new THREE.SphereGeometry(0.0017, 10, 8), led); ledM.position.set(0.011, 0.019, 0.0018); plate.add(ledM);
  const dbg = {};
  const placeNape = () => { if (!(neck && head)) return;
    // sit on the back of the neck surface, facing backwards (-z), between the two neck bones
    const N = neck.getWorldPosition(new THREE.Vector3()), H = head.getWorldPosition(new THREE.Vector3());
    const at = N.clone().lerp(H, 0.35).add(new THREE.Vector3(0, 0, -0.052));
    const hit = surf(at.clone().add(new THREE.Vector3(0, 0, -0.3)), new THREE.Vector3(0, 0, 1)); dbg.nape = hit && hit.toArray(); dbg.N = N.toArray(); if (hit) at.z = hit.z - 0.0015;
    plate.position.copy(neck.worldToLocal(at.clone()));
    const q = neck.getWorldQuaternion(new THREE.Quaternion()).invert();
    plate.quaternion.copy(q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, Math.PI, 0))));
    const ws = neck.getWorldScale(new THREE.Vector3()); plate.scale.set(1 / ws.x, 1 / ws.y, 1 / ws.z); dbg.ws = ws.toArray();
    neck.add(plate);
  };
  plate.visible = false;

  // ---------------- internal frame (shown only while the body is opened)
  // Generic mechanical ideas from the user's reference sheets, built in this frame's own shapes:
  //  spine: 9 shingled vertebra plates, each with a pair of outrigger arms ending in pivot eyes (where the back panels hinge)
  //  shins: three coil-over shock struts per shin between a knee yoke and an ankle yoke
  //  hands: tendon rods from the wrist to each knuckle with roller guides
  const inner = new THREE.Group(); inner.name = 'ProsthesisInner';
  const gun = new THREE.MeshStandardMaterial({ color: 0x2b3036, metalness: 1, roughness: 0.32 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xb8bec6, metalness: 1, roughness: 0.18 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xb08a4a, metalness: 1, roughness: 0.3 });
  const glow = new THREE.MeshStandardMaterial({ color: 0x041418, emissive: 0x38e8ff, emissiveIntensity: 2.5 });
  const attach = (bone, obj, worldPos, worldQuat) => {
    if (!bone) return; bone.updateMatrixWorld(true);
    obj.position.copy(bone.worldToLocal(worldPos.clone()));
    obj.quaternion.copy(bone.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(worldQuat || new THREE.Quaternion()));
    const ws = bone.getWorldScale(new THREE.Vector3()); obj.scale.set(1 / ws.x, 1 / ws.y, 1 / ws.z);
    bone.add(obj); obj.userData.prosInner = true; innerParts.push(obj);
  };
  const innerParts = [];
  const skinMeshes = []; rig.group.traverse((o) => { if (o.isSkinnedMesh && /^CloneX_(Male_SuitGeo|HeadGeo)/.test(o.name) && o.geometry) skinMeshes.push(o); });
  // skin points in the current (rest) pose, from the skinned vertices themselves (raycasting a SkinnedMesh misses here)
  const skinPts = [];
  for (const m of skinMeshes) { const n = m.geometry.attributes.position.count, v = new THREE.Vector3(); for (let i = 0; i < n; i += 2) { m.getVertexPosition(i, v); skinPts.push(v.clone().applyMatrix4(m.matrixWorld)); } }
  // first skin point met going from `from` along `dir`, within 1.2 cm of that line
  const surf = (from, dir, rad = 0.012) => { const d = dir.clone().normalize(), t = new THREE.Vector3(); let best = null, bt = 1e9; for (const q of skinPts) { t.subVectors(q, from); const a = t.dot(d); if (a < 0 || a > bt) continue; if (t.addScaledVector(d, -a).lengthSq() < rad * rad) { bt = a; best = q; } } return best; };
  const W = (b) => b.getWorldPosition(new THREE.Vector3());
  const coil = (len, r) => { const pts = []; for (let k = 0; k <= 160; k++) { const a = k / 160 * Math.PI * 2 * 9; pts.push(new THREE.Vector3(Math.cos(a) * r, k / 160 * len - len / 2, Math.sin(a) * r)); } return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 320, 0.0013, 5, false); };
  const carbon = new THREE.MeshStandardMaterial({ color: 0x1b1d21, metalness: 0.35, roughness: 0.42 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x0e0f11, metalness: 0, roughness: 0.85 });
  const ti = new THREE.MeshStandardMaterial({ color: 0x8f969e, metalness: 1, roughness: 0.3 });
  const Y = new THREE.Vector3(0, 1, 0);
  const qAlong = (d) => new THREE.Quaternion().setFromUnitVectors(Y, d.clone().normalize());
  const nearest = (bones, p) => { let bb = bones[0], bd = 1e9; for (const b of bones) { const d = W(b).distanceTo(p); if (d < bd) { bd = d; bb = b; } } return bb; };
  const rodBetween = (a, b, r, mat, seg = 8) => { const d = b.clone().sub(a), m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), seg), mat); return { m, at: a.clone().lerp(b, 0.5), q: qAlong(d) }; };

  // ---------- vertebral column: the real count and proportions (7 cervical, 12 thoracic, 5 lumbar)
  // Heights run from the skull base to L5/S1 and are shared out by typical segment heights (cervical < thoracic < lumbar).
  // Each level is placed at its depth under the back skin, so the column takes the body's own lordosis / kyphosis.
  // A vertebra here is a titanium body with an elastomer disc below it, a neural arch carrying the data trunk (the cord),
  // a spinous process reaching back toward the skin (steeply down-angled in the thoracic region, level in the lumbar),
  // and two transverse processes; T1–T12 carry ribs.
  const spineP = [], ribPaths = [];
  const colB = ['pelvis', 'abdomenLower', 'abdomenUpper', 'chestLower', 'chestUpper', 'neckLower', 'neckUpper'].map(B).filter(Boolean);
  if (colB.length > 3 && head) {
    const yTop = W(head).y - 0.005, yBot = W(B('pelvis')).y + 0.055;
    const lv = []; for (let i = 0; i < 7; i++) lv.push(['C', i + 1, 1]); for (let i = 0; i < 12; i++) lv.push(['T', i + 1, 1.25 + i * 0.03]); for (let i = 0; i < 5; i++) lv.push(['L', i + 1, 1.7 + i * 0.05]);
    const tot = lv.reduce((a, l) => a + l[2], 0);
    let acc = 0; const pts = [];
    for (const l of lv) {
      const y = yTop - (yTop - yBot) * (acc + l[2] / 2) / tot, sp = (yTop - yBot) * l[2] / tot; acc += l[2];
      // the back skin along the midline: the most rearward skin within 2.5 cm of this height
      let bz = null; for (const q of skinPts) if (Math.abs(q.y - y) < 0.012 && Math.abs(q.x) < 0.025 && q.z < 0.02 && (bz === null || q.z < bz)) bz = q.z;
      const depth = l[0] === 'C' ? 0.034 : l[0] === 'T' ? 0.05 + l[1] * 0.001 : 0.062;
      pts.push({ l, sp, y, skinZ: bz === null ? NaN : bz, depth });
    }
    // fill gaps and smooth the skin line so the column has the body's curve without level-to-level jitter
    for (let i = 0; i < pts.length; i++) if (isNaN(pts[i].skinZ)) { const a = pts.slice(0, i).reverse().find((q) => !isNaN(q.skinZ)), b = pts.slice(i + 1).find((q) => !isNaN(q.skinZ)); pts[i].skinZ = a && b ? (a.skinZ + b.skinZ) / 2 : (a || b || { skinZ: -0.08 }).skinZ; }
    for (let it = 0; it < 3; it++) { const z = pts.map((q) => q.skinZ); for (let i = 1; i < pts.length - 1; i++) pts[i].skinZ = (z[i - 1] + 2 * z[i] + z[i + 1]) / 4; }
    for (const q of pts) q.p = new THREE.Vector3(0, q.y, q.skinZ + q.depth);
    const cordMat = glow;
    pts.forEach((v, i) => {
      const [k, n] = v.l, up = (pts[i - 1] || v).p.clone().sub((pts[i + 1] || v).p).normalize();
      const r = k === 'C' ? 0.0075 + n * 0.0004 : k === 'T' ? 0.0105 + n * 0.0004 : 0.0165 + n * 0.0007;
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.05, v.sp * 0.7, 16), ti); body.position.y = v.sp * 0.08; g.add(body);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.96, r * 0.96, v.sp * 0.22, 16), rubber); disc.position.y = -v.sp * 0.38; g.add(disc);
      // neural arch around the canal, behind the body
      const canal = r * 0.55 + 0.002;
      const arch = new THREE.Mesh(new THREE.TorusGeometry(canal + 0.0016, 0.0018, 6, 16), ti); arch.rotation.x = Math.PI / 2; arch.position.set(0, v.sp * 0.05, -(r + canal + 0.001)); g.add(arch);
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(canal * 0.55, canal * 0.55, v.sp * 1.02, 10), cordMat); cord.position.set(0, 0, -(r + canal + 0.001)); g.add(cord);
      // spinous process to ~1 cm under the skin; angle: cervical ~level (bifid tip), thoracic down 40–60°, lumbar level and tall
      const reach = Math.max(0.008, (v.p.z - v.skinZ) - r - 0.012);
      const ang = k === 'C' ? 0.25 : k === 'T' ? (n < 10 ? 0.95 : 0.6) : 0.1;
      const spn = new THREE.Mesh(new THREE.BoxGeometry(k === 'L' ? 0.005 : 0.0035, k === 'L' ? 0.014 : 0.007, reach), ti);
      spn.geometry.translate(0, 0, -reach / 2); spn.position.set(0, v.sp * 0.05, -(r + 2 * canal)); spn.rotation.x = ang; g.add(spn);
      // transverse processes (long in the thoracic region where the ribs articulate)
      const tl = k === 'C' ? r * 1.2 : k === 'T' ? r * 1.9 : r * 1.6;
      for (const sx of [1, -1]) {
        const tp = new THREE.Mesh(new THREE.BoxGeometry(tl, 0.004, 0.005), ti); tp.geometry.translate(sx * tl / 2, 0, 0); tp.position.set(sx * canal * 0.8, v.sp * 0.05, -(r + canal)); tp.rotation.y = sx * 0.35; g.add(tp);
      }
      attach(nearest(colB, v.p), g, v.p, qAlong(up));
      v.r = r; v.tl = tl; v.canal = canal; spineP.push(v);
    });
    // ---------- ribs T1–T12: from the transverse process, around under the skin, dropping toward the front.
    // 1–7 reach the sternum through a flexible costal strip, 8–10 join the one above, 11–12 float.
    const chest = ['abdomenUpper', 'chestLower', 'chestUpper'].map(B).filter(Boolean);
    const stern = [];
    pts.filter((v) => v.l[0] === 'T').forEach((v) => {
      const n = v.l[1], len = n <= 7 ? 1 : n <= 10 ? 0.86 - (n - 8) * 0.05 : 0.55 - (n - 11) * 0.12;
      for (const sx of [1, -1]) {
        // torso section at this height as an ellipse (width from the flanks inside the arms, depth from front and back)
        const cy = v.p.y, path = [];
        const fz = surf(new THREE.Vector3(0, cy - 0.03, 0.5), new THREE.Vector3(0, 0, -1)), bz = v.skinZ;
        const side = surf(new THREE.Vector3(sx * 0.185, cy, (bz + (fz ? fz.z : bz + 0.22)) / 2), new THREE.Vector3(-sx, 0, 0));
        const zc = ((fz ? fz.z : bz + 0.22) + bz) / 2, ez = ((fz ? fz.z : bz + 0.22) - bz) / 2 - 0.012, ex = Math.min((side ? Math.abs(side.x) : 0.14) - 0.012, n <= 4 ? 0.088 + n * 0.008 : n <= 8 ? 0.112 : 0.15);   // the upper ribcage is narrow, and at that height the side ray meets the arm
        for (let j = 0; j <= 16; j++) {
          const t = j / 16 * len, th = Math.PI - t * Math.PI * 0.97;
          const yy = cy - Math.sin(t * Math.PI / 2) * (0.025 + n * 0.0035);
          path.push(new THREE.Vector3(sx * Math.sin(th) * ex * (0.75 + 0.25 * Math.sin(Math.min(1, t * 2) * Math.PI / 2)), yy, zc + Math.cos(th) * ez));
        }
        if (path.length < 4) continue;
        path[0] = v.p.clone().add(new THREE.Vector3(sx * (v.tl * 0.9), 0, -(v.r * 0.6)));
        const curve = new THREE.CatmullRomCurve3(path), mid = curve.getPoint(0.5);
        const thick = n <= 2 ? 0.0028 : 0.0034;
        const geo = new THREE.TubeGeometry(curve, 40, thick, 6, false), m = new THREE.Mesh(geo, ti);
        // a rib is one rigid part: bake it relative to its carrier so attach() places it as is
        const carrier = nearest(chest.length ? chest : colB, mid); carrier.updateMatrixWorld(true);
        const g = new THREE.Group(); m.position.copy(mid).negate(); g.add(m); attach(carrier, g, mid, new THREE.Quaternion());
        ribPaths.push({ path, carrier, n, sx });
        if (n <= 7) stern.push(path[path.length - 1]);
      }
    });
    // sternum: a flat bar down the front between the costal ends
    if (stern.length >= 4) {
      const ys = stern.map((p) => p.y), zs = stern.map((p) => p.z);
      const top = new THREE.Vector3(0, Math.max(...ys) + 0.012, Math.max(...zs) - 0.002), bot = new THREE.Vector3(0, Math.min(...ys) - 0.03, Math.max(...zs) - 0.004);
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.022, top.distanceTo(bot), 0.006), ti);
      const g = new THREE.Group(); g.add(st); attach(nearest(chest.length ? chest : colB, top), g, top.clone().lerp(bot, 0.5), qAlong(top.clone().sub(bot)));
    }
  }

  // ---------- lower leg: laid out like a powered ankle prosthesis
  // tibia pylon (carbon tube) on the inner front, a thin fibula strut on the outer back, and behind them a ball-screw
  // actuator in series with a spring (in place of the calf muscles and the Achilles tendon), whose rod ends in a clevis on the heel.
  for (const c of ['l', 'r']) {
    const shin = B(c + 'Shin'), foot = B(c + 'Foot'); if (!shin || !foot) continue;
    const K = W(shin), A = W(foot), ax = A.clone().sub(K).normalize(), sx = c === 'l' ? 1 : -1;
    const fr = new THREE.Vector3(0, 0, 1), lat = new THREE.Vector3(sx, 0, 0);
    const parts = [
      rodBetween(K.clone().addScaledVector(fr, 0.012).addScaledVector(lat, -0.006).addScaledVector(ax, 0.03), A.clone().addScaledVector(fr, 0.006).addScaledVector(ax, -0.04), 0.011, carbon, 14),
      rodBetween(K.clone().addScaledVector(fr, -0.012).addScaledVector(lat, 0.022).addScaledVector(ax, 0.045), A.clone().addScaledVector(fr, -0.01).addScaledVector(lat, 0.02).addScaledVector(ax, -0.03), 0.0045, ti),
    ];
    // knee and ankle bearing housings on the pylon ends
    for (const [p, r] of [[K.clone().addScaledVector(ax, 0.03).addScaledVector(fr, 0.008), 0.017], [A.clone().addScaledVector(ax, -0.035).addScaledVector(fr, 0.004), 0.014]]) {
      const h = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.022, 18), gun); h.rotation.z = Math.PI / 2; const g = new THREE.Group(); g.add(h); attach(shin, g, p, qAlong(ax));
    }
    // actuator: motor + gearbox housing high on the calf, ball-screw nut, then the series spring down to the heel
    const back = K.clone().addScaledVector(fr, -0.04).addScaledVector(ax, 0.07), low = A.clone().addScaledVector(fr, -0.045).addScaledVector(ax, -0.05);
    const L = back.distanceTo(low), d = low.clone().sub(back).normalize();
    const act = new THREE.Group();
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.075, 18), gun); motor.position.y = L / 2 - 0.04; act.add(motor);
    for (let k = 0; k < 6; k++) { const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.0175, 0.0175, 0.0025, 18), ti); fin.position.y = L / 2 - 0.012 - k * 0.009; act.add(fin); }
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.02, 12), brass); nut.position.y = L / 2 - 0.09; act.add(nut);
    const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, L * 0.55, 10), steel); screw.position.y = L / 2 - 0.08 - L * 0.2; act.add(screw);
    const sp = new THREE.Mesh(coil(L * 0.34, 0.0085), steel); sp.position.y = -L * 0.22; act.add(sp);
    attach(shin, act, back.clone().lerp(low, 0.5), qAlong(d.clone().negate()));
    for (const p of parts) { const g = new THREE.Group(); g.add(p.m); attach(shin, g, p.at, p.q); }
    // heel clevis on the foot (moves with the ankle)
    const cl = new THREE.Group(); const cb = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.018, 0.01), gun); cl.add(cb);
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.028, 8), steel); pin.rotation.z = Math.PI / 2; cl.add(pin);
    attach(foot, cl, A.clone().addScaledVector(fr, -0.05).addScaledVector(ax, -0.02), new THREE.Quaternion());
  }

  // ---------- hand: anatomical tendon routing
  // flexors run from the forearm through a carpal-tunnel bracket on the palm side, under each finger, held to the bone by
  // annular pulleys (A2 on the proximal phalanx, A4 on the middle one) so they do not bowstring; extensors run on the back
  // of the hand. Each segment rides its own phalanx, so the tendons bend with the fingers.
  for (const c of ['l', 'r']) {
    const hand = B(c + 'Hand'); if (!hand) continue;
    const H0 = W(hand), m1 = B(c + 'Mid1'), i1 = B(c + 'Index1'), p1 = B(c + 'Pinky1'); if (!m1 || !i1 || !p1) continue;
    const along = W(m1).sub(H0).normalize(), across = W(i1).sub(W(p1)).normalize();
    let palm = new THREE.Vector3().crossVectors(along, across).normalize();
    const th = B(c + 'Thumb2'); if (th && W(th).sub(H0).dot(palm) < 0) palm.negate();   // the thumb sits toward the palm
    const tun = new THREE.Group(); const tb = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.004, 0.012), gun); tun.add(tb);
    attach(hand, tun, H0.clone().addScaledVector(palm, 0.012).addScaledVector(along, 0.012), new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, palm, along)));
    for (const f of ['Index', 'Mid', 'Ring', 'Pinky', 'Thumb']) {
      const bones = [1, 2, 3].map((k) => B(c + f + k)).filter(Boolean); if (bones.length < 2) continue;
      const J = bones.map(W); const tip = J[2] ? J[2].clone().addScaledVector(J[2].clone().sub(J[1]).normalize(), 0.012) : J[1];
      const chain = [H0.clone().addScaledVector(along, 0.012), ...J, tip];
      const owner = [hand, ...bones];
      for (let k = 0; k < chain.length - 1; k++) {
        const a = chain[k], b = chain[k + 1], bone = owner[k]; if (!bone) continue;
        const off = f === 'Thumb' ? 0.006 : 0.007 - k * 0.001;
        const fl = rodBetween(a.clone().addScaledVector(palm, off), b.clone().addScaledVector(palm, off * 0.9), 0.0011, steel, 6);
        const g = new THREE.Group(); g.add(fl.m);
        if (f !== 'Thumb' && (k === 1 || k === 2)) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0032, 0.0011, 5, 12), gun); ring.rotation.x = Math.PI / 2; g.add(ring); }
        attach(bone, g, fl.at, fl.q);
        if (k < 3) {
          const ex = rodBetween(a.clone().addScaledVector(palm, -0.006), b.clone().addScaledVector(palm, -0.0055), 0.0009, ti, 6);
          const g2 = new THREE.Group(); g2.add(ex.m); attach(bone, g2, ex.at, ex.q);
        }
      }
    }
  }

  // ---------- traced from the user's licensed reference sheets (shapes and layout; no names, text or marks):
  // glossy black anatomical long bones, pelvis and shoulder girdle; red and yellow cable bundles down the spine and along
  // the ribs; a crossed lattice sheath round the neck and an orange lattice either side of the lumbar spine; a faceted
  // black chest shell with red-lit triangular windows and a round service port; white foot tendons with gold collars.
  const black = new THREE.MeshPhysicalMaterial({ color: 0x0a0b0d, metalness: 0.55, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.06 });
  const redC = new THREE.MeshStandardMaterial({ color: 0x8a0f16, metalness: 0.2, roughness: 0.35, emissive: 0x2a0204 });
  const yelC = new THREE.MeshStandardMaterial({ color: 0xcdb66c, metalness: 0.35, roughness: 0.32 });
  const orng = new THREE.MeshStandardMaterial({ color: 0xc87a2c, metalness: 0.45, roughness: 0.45 });
  const whiteT = new THREE.MeshStandardMaterial({ color: 0xdcdcd6, metalness: 0.05, roughness: 0.42 });
  const goldC = new THREE.MeshStandardMaterial({ color: 0xcaa24a, metalness: 1, roughness: 0.22 });
  const redWin = new THREE.MeshStandardMaterial({ color: 0x200204, emissive: 0xff2234, emissiveIntensity: 1.8, side: THREE.DoubleSide });
  const tube = (pts, r, mat, seg = 40) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, 6, false), mat);
  // a mesh built in world coordinates, re-centred and hung on a bone as it stands
  const hang = (bone, mesh) => { if (!bone) return; mesh.geometry.computeBoundingBox(); const c = mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
    mesh.geometry.translate(-c.x, -c.y, -c.z); const g = new THREE.Group(); g.add(mesh); attach(bone, g, c, new THREE.Quaternion()); };
  // long bone: lathe profile with a thin shaft and flared ends, plus paired condyles at the far end
  const longBone = (bone, a, b, r, condyle = true) => {
    if (!bone) return; const L = a.distanceTo(b), prof = [];
    for (let k = 0; k <= 20; k++) { const t = k / 20, e = Math.abs(t - 0.5) * 2; prof.push(new THREE.Vector2(r * (0.75 + 0.9 * Math.pow(e, 5)), (t - 0.5) * L)); }
    const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 18), black));
    if (condyle) for (const s of [1, -1]) { const k = new THREE.Mesh(new THREE.SphereGeometry(r * 1.15, 14, 10), black); k.position.set(s * r * 0.9, -L / 2 + r * 0.4, 0); g.add(k); }
    const hd = new THREE.Mesh(new THREE.SphereGeometry(r * 1.35, 14, 10), black); hd.position.y = L / 2; g.add(hd);
    attach(bone, g, a.clone().lerp(b, 0.5), qAlong(a.clone().sub(b)));
  };
  for (const c of ['l', 'r']) {
    const sx = c === 'l' ? 1 : -1;
    const th = B(c + 'ThighBend'), sh = B(c + 'Shin'), ft = B(c + 'Foot'), ua = B(c + 'ShldrBend'), fa = B(c + 'ForearmBend'), hd = B(c + 'Hand'), col = B(c + 'Collar');
    if (th && sh) longBone(th, W(th), W(sh), 0.011);                                     // femur
    if (ua && fa) longBone(ua, W(ua), W(fa), 0.0085);                                    // humerus
    if (fa && hd) { const E = W(fa), Hn = W(hd), ax = Hn.clone().sub(E).normalize(), off = new THREE.Vector3(0, 0, 1).cross(ax).normalize().multiplyScalar(0.0065);
      longBone(fa, E.clone().add(off), Hn.clone().add(off), 0.0042, false); longBone(fa, E.clone().sub(off), Hn.clone().sub(off), 0.0038, false); }   // radius + ulna
    if (col && ua) { const A0 = W(col), A1 = W(ua); hang(col, tube([A0.clone().add(new THREE.Vector3(-sx * 0.01, 0, 0.03)), A0.clone().lerp(A1, 0.5).add(new THREE.Vector3(0, 0.008, 0.018)), A1.clone().add(new THREE.Vector3(0, 0.012, 0.004))], 0.0055, black, 20)); }  // clavicle
    if (col && ua) { // scapula: a flat triangular blade behind the ribs
      const A1 = W(ua), sh2 = new THREE.Shape(); sh2.moveTo(0, 0); sh2.lineTo(-sx * 0.07, -0.01); sh2.lineTo(-sx * 0.045, -0.12); sh2.closePath();
      const m = new THREE.Mesh(new THREE.ExtrudeGeometry(sh2, { depth: 0.004, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.002, bevelSegments: 2 }), black);
      m.geometry.translate(A1.x - sx * 0.012, A1.y + 0.005, A1.z - 0.06); hang(col, m);
    }
    // foot: white tendons from the ankle front to each toe, gold collars where they pass the retinaculum and the metatarsals
    if (sh && ft) {
      const A = W(ft), toes = ['BigToe', 'SmallToe1', 'SmallToe2', 'SmallToe3', 'SmallToe4'].map((n) => B(c + n)).filter(Boolean);
      toes.forEach((tb, i) => {
        const T = W(tb), P = [A.clone().add(new THREE.Vector3(sx * (0.004 + i * 0.004), 0.06, 0.03)), A.clone().add(new THREE.Vector3(sx * (0.003 + i * 0.006), 0.01, 0.045)), A.clone().lerp(T, 0.6).add(new THREE.Vector3(0, 0.012, 0)), T.clone().add(new THREE.Vector3(0, 0.006, 0.02))];
        const g = tube(P, 0.0016, whiteT, 24); hang(ft, g);
        const cur = new THREE.CatmullRomCurve3(P);
        for (const u of [0.32, 0.62]) { const q = cur.getPoint(u), d = cur.getTangent(u); const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.0024, 0.0024, 0.004, 10), goldC); const gg = new THREE.Group(); gg.add(ring); attach(ft, gg, q, qAlong(d)); }
      });
    }
  }
  // pelvis (traced): thick curved ilium blades with a rolled crest, the ischium/pubis ring round the obturator foramen,
  // the hip socket, and a tapered sacrum with its four pairs of foramina
  const shellPatch = (fn, nu, nv, th) => {   // a thin solid from a parametric patch fn(u,v) -> Vector3
    const P = [], N = [], cols = nu + 1, rows = nv + 1, a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const u = i / nu, v = j / nv;
      a.subVectors(fn(Math.min(u + 1e-3, 1), v), fn(Math.max(u - 1e-3, 0), v)); b.subVectors(fn(u, Math.min(v + 1e-3, 1)), fn(u, Math.max(v - 1e-3, 0)));
      P.push(fn(u, v)); N.push(a.clone().cross(b).normalize()); }
    const pos = [], idx = [], add = (p) => { pos.push(p.x, p.y, p.z); return pos.length / 3 - 1; };
    const F = P.map((p, k) => add(p.clone().addScaledVector(N[k], th / 2))), Bk = P.map((p, k) => add(p.clone().addScaledVector(N[k], -th / 2)));
    const q = (A, B2, C, D) => idx.push(A, B2, C, A, C, D);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = j * cols + i; q(F[k], F[k + 1], F[k + cols + 1], F[k + cols]); q(Bk[k], Bk[k + cols], Bk[k + cols + 1], Bk[k + 1]); }
    const ring = []; for (let i = 0; i < nu; i++) ring.push([i, i + 1]); for (let j = 0; j < nv; j++) ring.push([j * cols + nu, (j + 1) * cols + nu]);
    for (let i = nu; i > 0; i--) ring.push([nv * cols + i, nv * cols + i - 1]); for (let j = nv; j > 0; j--) ring.push([j * cols, (j - 1) * cols]);
    for (const [s0, s1] of ring) q(F[s0], Bk[s0], Bk[s1], F[s1]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  };
  { const pv = B('pelvis'); if (pv) { const P = W(pv);
    for (const sx of [1, -1]) {
      const th = B((sx > 0 ? 'l' : 'r') + 'ThighBend'), H = th ? W(th) : P.clone().add(new THREE.Vector3(sx * 0.085, -0.05, 0.01));
      // ilium: a fan that rises from the socket, flares outward and curls forward (the wing)
      const il = (u, v) => { const span = 0.35 + 0.65 * Math.pow(v, 0.7), a = (-1.05 + 1.55 * u) * span + 0.25, r = 0.035 + 0.07 * v;
        return new THREE.Vector3(P.x + sx * (0.035 + r * Math.cos(a)), H.y + 0.02 + 0.085 * v + 0.01 * Math.sin(u * Math.PI) * v, P.z - 0.012 + r * Math.sin(a) * 0.9); };
      hang(pv, new THREE.Mesh(shellPatch(il, 18, 10, 0.006), black));
      hang(pv, tube([0, 1, 2, 3, 4, 5, 6].map((k) => il(k / 6, 1)), 0.0045, black, 28));               // rolled iliac crest
      // socket rim and the obturator ring (ischium below, pubis to the front)
      const so = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.006, 10, 24), black); so.geometry.rotateY(Math.PI / 2 - sx * 0.35); so.geometry.translate(H.x - sx * 0.006, H.y, H.z); hang(pv, so);
      const O = H.clone().add(new THREE.Vector3(-sx * 0.03, -0.04, 0.012));
      hang(pv, tube([0, 1, 2, 3, 4, 5, 6, 7].map((k) => { const t = k / 8 * Math.PI * 2; return O.clone().add(new THREE.Vector3(-sx * 0.012 * Math.cos(t), 0.022 * Math.sin(t), 0.016 * Math.cos(t))); }).concat([]), 0.0055, black, 40));
      hang(pv, tube([O.clone().add(new THREE.Vector3(-sx * 0.012, 0, 0.016)), new THREE.Vector3(P.x + sx * 0.012, O.y + 0.004, O.z + 0.03), new THREE.Vector3(P.x + sx * 0.004, O.y + 0.008, O.z + 0.032)], 0.006, black, 16));  // pubic ramus to the symphysis
      hang(pv, tube([il(0, 0), H.clone().add(new THREE.Vector3(-sx * 0.004, 0.012, -0.012))], 0.009, black, 8));   // blade to socket
    }
    // sacrum: a curved tapered plate with four pairs of foramina, plus the coccyx
    const H = { y: B('lThighBend') ? W(B('lThighBend')).y : P.y - 0.05 };
    const sh = new THREE.Shape(); sh.moveTo(-0.045, 0); sh.lineTo(0.045, 0); sh.lineTo(0.012, -0.095); sh.lineTo(-0.012, -0.095); sh.closePath();
    for (let k = 0; k < 4; k++) for (const sx of [1, -1]) { const h = new THREE.Path(), y = -0.016 - k * 0.019, x = sx * (0.022 - k * 0.0035); h.absarc(x, y, 0.0045 - k * 0.0006, 0, Math.PI * 2, true); sh.holes.push(h); }
    const sg = new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 2, curveSegments: 10 });
    const pa = sg.attributes.position; for (let k = 0; k < pa.count; k++) { const y = pa.getY(k); pa.setZ(k, pa.getZ(k) - 0.006 + 0.25 * y * y * 10 * 0.6); }   // curl the lower end forward
    sg.computeVertexNormals(); sg.translate(P.x, H.y + 0.065, P.z - 0.07); hang(pv, new THREE.Mesh(sg, black));
    hang(pv, tube([new THREE.Vector3(P.x, H.y - 0.03, P.z - 0.064), new THREE.Vector3(P.x, H.y - 0.045, P.z - 0.05), new THREE.Vector3(P.x, H.y - 0.052, P.z - 0.036)], 0.004, black, 10));
  } }
  if (spineP.length) {
    // cable bundles behind the vertebral bodies: red pair inside, yellow pair outside, cut at each carrier bone
    const segs = []; let cur = null;
    for (const v of spineP) { const car = nearest(colB, v.p); if (!cur || cur.bone !== car) { if (cur) cur.pts.push(v); cur = { bone: car, pts: cur ? [cur.pts[cur.pts.length - 1], v] : [v] }; segs.push(cur); } else cur.pts.push(v); }
    for (const sg of segs) { if (sg.pts.length < 2) continue;
      for (const [dx, mat, r] of [[0.006, redC, 0.0017], [-0.006, redC, 0.0017], [0.013, yelC, 0.0015], [-0.013, yelC, 0.0015], [0.019, redC, 0.0012], [-0.019, redC, 0.0012]]) {
        const P = sg.pts.map((v) => v.p.clone().add(new THREE.Vector3(dx, 0, -(v.r + v.canal * 2 + 0.002))));
        hang(sg.bone, tube(P, r, mat, Math.max(6, P.length * 6)));
      } }
    // neck: crossed lattice sheath round the cervical column
    const C = spineP.filter((v) => v.l[0] === 'C'), nb = B('neckLower') || neck;
    if (C.length > 3 && nb) for (let h = 0; h < 8; h++) for (const dir of [1, -1]) {
      const P = C.map((v, i) => { const a = h / 8 * Math.PI * 2 + dir * i / (C.length - 1) * Math.PI * 0.9; return v.p.clone().add(new THREE.Vector3(Math.cos(a) * 0.017, 0, Math.sin(a) * 0.014 + 0.004)); });
      hang(nb, tube(P, 0.0011, h % 2 ? gun : black, 24));
    }
    // lumbar: orange lattice bands either side (two out-of-phase zigzags = diamond lattice), deep-muscle actuators
    const Lv = spineP.filter((v) => v.l[0] === 'L' || (v.l[0] === 'T' && v.l[1] >= 11)), lb = B('abdomenLower') || colB[0];
    if (Lv.length > 3 && lb) for (const sx of [1, -1]) for (const ph of [0, 1]) {
      const P = []; Lv.forEach((v, i) => { for (const f of [0, 0.5]) { const nx = Lv[Math.min(i + 1, Lv.length - 1)].p, p = v.p.clone().lerp(nx, f); const z = ((i * 2 + f * 2 + ph) % 2) < 1 ? 0.006 : -0.006; P.push(p.add(new THREE.Vector3(sx * (v.r + 0.012 + ((i * 2 + f * 2 + ph) % 2 < 1 ? 0.004 : -0.002)), 0, z - v.r * 0.6))); } });
      hang(lb, tube(P, 0.0019, orng, P.length * 4));
    }
  }
  // yellow cables along ribs 2–10, just above each rib
  for (const rp of ribPaths) if (rp.n >= 2 && rp.n <= 10) hang(rp.carrier, tube(rp.path.map((q, j) => q.clone().add(new THREE.Vector3(0, 0.0045, 0)).multiplyScalar(1).lerp(q, j === 0 ? 1 : 0)), 0.0011, rp.n % 3 ? yelC : redC, 40));
  // thoracic organs (traced from the reference sheets, replacing the old faceted core): a pump heart in a ribbed housing,
  // the aortic arch and its branches, the descending aorta clamped along the vertebral bodies, the pulmonary trunk, a
  // ring-ribbed trachea branching into bronchial trees inside two hex-mesh lungs, and a domed diaphragm.
  const meshM = new THREE.MeshStandardMaterial({ name: 'AR7_muscle_mesh', color: 0x101114, metalness: 0.8, roughness: 0.35, side: THREE.DoubleSide });
  const latM = (name, color) => new THREE.MeshStandardMaterial({ name, color, metalness: 0.35, roughness: 0.4, side: THREE.DoubleSide });
  const latY = latM('AR7_lattice_yellow', 0xb89a2a), latR = latM('AR7_lattice_red', 0x5a0810), latA = latM('AR7_lattice_amber', 0xb5561a), latD = latM('AR7_lattice_dark', 0x15161a);
  const chainTube = (pts, r, mat, seg = 6) => {   // a tube that crosses several spine bones, cut so each piece rides its own bone
    let cur = null; const segs = [];
    for (const q of pts) { const car = nearest(colB, q); if (!cur || cur.bone !== car) { const prev = cur && cur.pts[cur.pts.length - 1]; cur = { bone: car, pts: prev ? [prev] : [] }; segs.push(cur); } cur.pts.push(q); }
    for (const sg of segs) if (sg.pts.length >= 2) hang(sg.bone, tube(sg.pts, r, mat, Math.max(8, sg.pts.length * seg)));
  };
  { const cu = B('chestUpper'), cl = B('chestLower') || cu, nk = B('neckLower'); if (cu) {
    const CU = W(cu), fz = surf(new THREE.Vector3(0, CU.y, 0.5), new THREE.Vector3(0, 0, -1)), front = fz ? fz.z : CU.z + 0.1;
    const spAt = (y) => { let b = spineP[0], bd = 1e9; for (const v of spineP) { const d = Math.abs(v.p.y - y); if (d < bd) { bd = d; b = v; } } return b; };
    const sv = spAt(CU.y), back = sv.p.z + sv.r, zc = (front + back) / 2;
    // heart: teardrop pump, apex down, forward and to the left; ribbed housing; atrial domes; valve plane ring
    const H = new THREE.Vector3(0.012, CU.y - 0.045, zc + 0.012);
    const prof = []; for (let k = 0; k <= 16; k++) { const t = k / 16; prof.push(new THREE.Vector2(0.034 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.15)), 0.75) * (1 - 0.35 * t) + 0.0005, -0.05 + 0.09 * t)); }
    const heart = new THREE.Group(), hq = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.45, 0, 0.5));
    heart.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 28), black));
    for (let k = 0; k < 6; k++) { const y = -0.034 + k * 0.012, t = (y + 0.05) / 0.09, r = 0.034 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.15)), 0.75) * (1 - 0.35 * t);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r + 0.0012, 0.0016, 6, 28), k % 2 ? gun : ti); ring.rotation.x = Math.PI / 2; ring.position.y = y; heart.add(ring); }
    for (const [x, z, r] of [[-0.013, -0.004, 0.016], [0.014, -0.008, 0.013]]) { const d = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), black); d.position.set(x, 0.036, z); heart.add(d); }
    const vp = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0022, 8, 32), goldC); vp.rotation.x = Math.PI / 2; vp.position.y = 0.03; heart.add(vp);
    const seam = new THREE.Mesh(new THREE.TorusGeometry(0.0235, 0.0009, 6, 32), redWin); seam.rotation.x = Math.PI / 2; seam.position.y = 0.027; heart.add(seam);
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2, bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0016, 0.004, 8), steel); bolt.position.set(Math.cos(a) * 0.024, 0.033, Math.sin(a) * 0.024); heart.add(bolt); }
    attach(cu, heart, H, hq);
    const top = H.clone().add(new THREE.Vector3(0, 0.045, 0).applyQuaternion(hq));
    // aortic arch: up from the valve, over to the left and back, then down the front-left of the vertebral bodies
    const arch = [top, top.clone().add(new THREE.Vector3(-0.004, 0.03, -0.006)), new THREE.Vector3(0.004, CU.y + 0.03, zc - 0.012), new THREE.Vector3(0.016, CU.y + 0.02, back + 0.012)];
    const desc = spineP.filter((v) => v.p.y < CU.y + 0.0 && v.p.y > CU.y - 0.32).map((v) => v.p.clone().add(new THREE.Vector3(0.015, 0, v.r + 0.009)));
    chainTube(arch.concat(desc), 0.0075, redC);
    for (const q of desc.filter((_, k) => k % 3 === 1)) { const c = new THREE.Mesh(new THREE.TorusGeometry(0.0088, 0.0016, 6, 18), goldC); c.rotation.x = Math.PI / 2; attach(nearest(colB, q), (() => { const g = new THREE.Group(); g.add(c); return g; })(), q, new THREE.Quaternion()); }
    // arch branches: two carotids up the neck, a subclavian to each shoulder
    const A0 = arch[2];
    for (const sx of [1, -1]) {
      const sh = B((sx > 0 ? 'l' : 'r') + 'ShldrBend'), S = sh ? W(sh) : A0.clone().add(new THREE.Vector3(sx * 0.15, 0.04, 0));
      hang(cu, tube([A0.clone().add(new THREE.Vector3(sx * 0.006, 0.006, 0)), A0.clone().add(new THREE.Vector3(sx * 0.012, 0.05, 0.004)), A0.clone().add(new THREE.Vector3(sx * 0.016, 0.09, 0.0))], 0.003, redC, 16));
      hang(cu, tube([A0.clone().add(new THREE.Vector3(sx * 0.008, 0.004, -0.004)), A0.clone().add(new THREE.Vector3(sx * 0.05, 0.03, -0.004)), S.clone().add(new THREE.Vector3(-sx * 0.025, -0.012, 0))], 0.0032, redC, 18));
    }
    // superior vena cava (braided, dark) into the right atrium
    hang(cu, tube([top.clone().add(new THREE.Vector3(-0.018, -0.004, -0.006)), new THREE.Vector3(-0.022, CU.y + 0.02, zc), new THREE.Vector3(-0.012, CU.y + 0.085, zc - 0.004)], 0.0055, carbon, 16));
    // trachea with cartilage rings, the carina just behind the arch, and branching bronchial trees
    const N0 = nk ? W(nk) : CU.clone().add(new THREE.Vector3(0, 0.12, 0)), tz = zc - 0.004;
    const T0 = new THREE.Vector3(0, N0.y + 0.03, tz + 0.012), car = new THREE.Vector3(0, CU.y + 0.005, tz - 0.004);
    hang(cu, tube([T0, car], 0.0062, ti, 12));
    for (let k = 0; k < 9; k++) { const q = T0.clone().lerp(car, (k + 0.5) / 9), r = new THREE.Mesh(new THREE.TorusGeometry(0.0068, 0.0014, 6, 16), gun); r.geometry.rotateX(Math.PI / 2); r.geometry.translate(q.x, q.y, q.z); hang(q.y > CU.y + 0.06 && nk ? nk : cu, r); }
    const lungC = (sx) => new THREE.Vector3(sx * 0.068, CU.y - 0.03, zc - 0.006);
    const branch = (p, d, len, r, lvl, sx) => { const e = p.clone().addScaledVector(d, len); hang(cu, tube([p, p.clone().lerp(e, 0.5).add(new THREE.Vector3(0, 0.002, 0)), e], r, ti, 8));
      if (lvl >= 3) return; for (const t of [-0.55, 0.55]) { const nd = d.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), t * sx).applyAxisAngle(new THREE.Vector3(0, 1, 0), t * 0.6).normalize(); branch(e, nd, len * 0.68, r * 0.7, lvl + 1, sx); } };
    for (const sx of [1, -1]) {
      branch(car, lungC(sx).sub(car).add(new THREE.Vector3(0, 0.01, 0)).normalize(), 0.035, 0.0042, 0, sx);
      // the lung itself: a red Voronoi lattice cage (as on the sheet), flattened against the heart
      const lg = new THREE.SphereGeometry(1, 28, 20); const pa = lg.attributes.position;
      for (let k = 0; k < pa.count; k++) { let x = pa.getX(k), y = pa.getY(k), z = pa.getZ(k); const taper = 1 - 0.45 * Math.max(0, y);
        if (x * sx < 0) x *= 0.45; pa.setXYZ(k, x * 0.05 * taper, y * 0.095 - 0.01 * x * x, z * 0.068 * taper); }
      lg.computeVertexNormals(); const C = lungC(sx); lg.translate(C.x, C.y, C.z); hang(cu, new THREE.Mesh(lg, latR));
    }
    // pulmonary trunk: forward-left of the arch, splitting under it to both lungs
    const pt0 = top.clone().add(new THREE.Vector3(0.012, -0.004, 0.012)), pt1 = new THREE.Vector3(0.004, CU.y + 0.005, zc + 0.006);
    hang(cu, tube([pt0, pt0.clone().lerp(pt1, 0.5).add(new THREE.Vector3(0.006, 0.004, 0.004)), pt1], 0.006, yelC, 14));
    for (const sx of [1, -1]) hang(cu, tube([pt1, pt1.clone().add(new THREE.Vector3(sx * 0.025, -0.002, -0.006)), lungC(sx).add(new THREE.Vector3(-sx * 0.02, 0.01, 0))], 0.0038, yelC, 14));
    // diaphragm: a carbon dome under the heart and lungs, open at the back for the aorta and spine
    const dg = new THREE.SphereGeometry(0.11, 32, 10, Math.PI * 0.15, Math.PI * 1.7, 0, Math.PI * 0.32); dg.scale(1, 0.45, 0.75); dg.rotateY(Math.PI);
    dg.translate(0, CU.y - 0.135, zc + 0.004); hang(cl, new THREE.Mesh(dg, carbon));
    // ---- traced from the chest and abdomen sheets: yellow polymer bridges over the costal cartilage, a red lattice cage
    // round each lung, the diagnostics port under the sternum between two faceted chevron plates, a dark lattice sleeve
    // round the lumbar spine with an amber deep-muscle actuator either side, white service lines, and looping nerve cables.
    // the front skin as a smooth height field z(x, y), so panels can follow it without the nearest-vertex steps of surf()
    const FX0 = -0.13, FY0 = CU.y - 0.36, FS = 0.01, FNX = 27, FNY = 44, FZ = [];
    for (let j = 0; j < FNY; j++) for (let i = 0; i < FNX; i++) { const h = surf(new THREE.Vector3(FX0 + i * FS, FY0 + j * FS, 0.5), new THREE.Vector3(0, 0, -1), 0.026); FZ.push(h && h.z > zc - 0.03 ? h.z : NaN); }   // wide: the chest skin is sampled sparsely
    for (let it = 0; it < 6; it++) for (let k = 0; k < FZ.length; k++) if (isNaN(FZ[k])) { const nb = [k - 1, k + 1, k - FNX, k + FNX].filter((q) => q >= 0 && q < FZ.length && !isNaN(FZ[q])).map((q) => FZ[q]); if (nb.length) FZ[k] = nb.reduce((a, b) => a + b) / nb.length; }
    for (let k = 0; k < FZ.length; k++) if (isNaN(FZ[k])) FZ[k] = zc + 0.06;
    for (let it = 0; it < 3; it++) { const z = FZ.slice(); for (let j = 1; j < FNY - 1; j++) for (let i = 1; i < FNX - 1; i++) { const k = j * FNX + i; FZ[k] = (4 * z[k] + z[k - 1] + z[k + 1] + z[k - FNX] + z[k + FNX]) / 8; } }
    const frontZ = (x, y) => { const fi = Math.min(FNX - 1.001, Math.max(0, (x - FX0) / FS)), fj = Math.min(FNY - 1.001, Math.max(0, (y - FY0) / FS)), i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j, k = j * FNX + i;
      return (FZ[k] * (1 - u) + FZ[k + 1] * u) * (1 - v) + (FZ[k + FNX] * (1 - u) + FZ[k + FNX + 1] * u) * v; };
    const onFront = (x, y, inset) => new THREE.Vector3(x, y, frontZ(x, y) - inset);
    // costal bridges: from the sternum edge out and down along the cartilage, widening toward the lower ribs
    for (const sx of [1, -1]) {
      const fn = (u, v) => { const y = CU.y + 0.065 - v * 0.17, x = sx * (0.016 + u * (0.028 + 0.035 * v) + 0.014 * v * v); return onFront(x, y, 0.008 + 0.003 * u); };
      const g = shellPatch(fn, 10, 22, 0.0045); hang(cu, new THREE.Mesh(g, latY));
      // a gloss-black frame bar along the sternal edge, bolted at each rib level
      const edge = []; for (let k = 0; k <= 10; k++) edge.push(fn(0, k / 10).add(new THREE.Vector3(0, 0, 0.0015)));
      hang(cu, tube(edge, 0.0028, black, 30));
      for (let k = 1; k < 10; k += 2) { const q = edge[k], bt = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.003, 10), goldC); bt.geometry.rotateX(Math.PI / 2); bt.geometry.translate(q.x, q.y, q.z + 0.0025); hang(cu, bt); }
    }
    // diagnostics port: gunmetal housing, gold bezel, recessed black face, steel inner ring and key slot
    const CLw = W(cl), yp = CU.y - 0.085, P0 = onFront(0, yp, 0.012);   // just under the sternum, as on the sheet
    const port = new THREE.Group();
    const hs = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.029, 0.016, 32), gun); hs.rotation.x = Math.PI / 2; hs.position.z = -0.004; port.add(hs);
    const bz = new THREE.Mesh(new THREE.TorusGeometry(0.0215, 0.0032, 10, 40), goldC); bz.position.z = 0.004; port.add(bz);
    const face = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.004, 32), black); face.rotation.x = Math.PI / 2; face.position.z = 0.002; port.add(face);
    const ir = new THREE.Mesh(new THREE.TorusGeometry(0.0125, 0.0014, 8, 32), steel); ir.position.z = 0.0045; port.add(ir);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.014, 0.003), steel); slot.position.set(0, -0.001, 0.005); port.add(slot);
    for (let k = 0; k < 6; k++) { const an = k / 6 * Math.PI * 2 + 0.26, bt = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0016, 0.003, 8), steel); bt.rotation.x = Math.PI / 2; bt.position.set(Math.cos(an) * 0.0255, Math.sin(an) * 0.0255, 0.004); port.add(bt); }
    attach(cl, port, P0, new THREE.Quaternion());
    // chevron plates: faceted gloss-black wings from the port up and out under the chest, each with two red-lit windows
    for (const sx of [1, -1]) {
      const pts2 = [[0.024, 0.0], [0.06, 0.03], [0.105, 0.042], [0.112, 0.008], [0.085, -0.032], [0.05, -0.06], [0.026, -0.042]];
      const fn = (u, v) => { const x = sx * (0.02 + u * 0.095), y = yp - 0.04 + v * 0.105; return onFront(x, y, 0.012); };
      const sh = new THREE.Shape(); pts2.forEach(([x, y], k) => (k ? sh.lineTo(x, y) : sh.moveTo(x, y))); sh.closePath();
      for (const [cx, cy, r] of [[0.062, 0.002, 0.011], [0.088, 0.01, 0.008]]) { const h = new THREE.Path(); h.moveTo(cx - r, cy - r * 0.6); h.lineTo(cx + r, cy - r * 0.6); h.lineTo(cx, cy + r); h.closePath(); sh.holes.push(h); }
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.0015, bevelSegments: 1, curveSegments: 4 });
      const pa = g.attributes.position;
      for (let k = 0; k < pa.count; k++) { const x = pa.getX(k), y = pa.getY(k), z = pa.getZ(k), wx = sx * x, wy = yp + y, ridge = 0.006 * Math.max(0, 1 - Math.abs(y + 0.008 - 0.35 * (x - 0.024)) / 0.03); pa.setXYZ(k, wx, wy, frontZ(wx, wy) - 0.012 + z + ridge); }
      g.computeVertexNormals(); hang(cl, new THREE.Mesh(g, black));
      // the windows' red glow sits just behind the plate
      for (const [cx, cy, r] of [[0.062, 0.002, 0.011], [0.088, 0.01, 0.008]]) { const t = new THREE.Shape(); t.moveTo(cx - r, cy - r * 0.6); t.lineTo(cx + r, cy - r * 0.6); t.lineTo(cx, cy + r); t.closePath();
        const tg = new THREE.ShapeGeometry(t); const ta = tg.attributes.position; for (let k = 0; k < ta.count; k++) { const wx = sx * ta.getX(k), wy = yp + ta.getY(k); ta.setXYZ(k, wx, wy, frontZ(wx, wy) - 0.016); } hang(cl, new THREE.Mesh(tg, redWin)); }
    }
    // lumbar: a dark lattice sleeve round the vertebral bodies, amber actuators either side from the lower ribs to the iliac crest
    const pv0 = B('pelvis'), PV = pv0 ? W(pv0) : CLw.clone().add(new THREE.Vector3(0, -0.25, 0));
    const lum = spineP.filter((v) => v.l[0] === 'L' || (v.l[0] === 'T' && v.l[1] >= 11));
    if (lum.length > 3) {
      chainTube(lum.map((v) => v.p.clone().add(new THREE.Vector3(0, 0, 0.003))), 0.024, latD, 8);
      for (const sx of [1, -1]) {
        const ap = [new THREE.Vector3(sx * 0.055, lum[0].p.y + 0.03, lum[0].p.z + 0.03)];
        lum.forEach((v, k) => ap.push(v.p.clone().add(new THREE.Vector3(sx * (v.r + 0.03 + 0.01 * Math.sin(k * 1.4 + 0.5)), 0, 0.006 + 0.004 * Math.cos(k * 1.1)))));
        ap.push(new THREE.Vector3(sx * 0.07, PV.y + 0.045, lum[lum.length - 1].p.z + 0.01));
        chainTube(ap, 0.0085, latA, 8);
        // black clamps at both ends and mid-way, each a short collar on the actuator
        for (const q of [ap[1], ap[Math.floor(ap.length / 2)], ap[ap.length - 2]]) { const c = new THREE.Mesh(new THREE.TorusGeometry(0.0095, 0.0022, 6, 18), black); c.rotation.x = Math.PI / 2; const gg = new THREE.Group(); gg.add(c); attach(nearest(colB, q), gg, q, new THREE.Quaternion()); }
      }
      // white service lines: from behind the port, down the front of the lumbar sleeve, splitting to the hips in a Y
      for (const sx of [1, -1]) {
        const wl = [P0.clone().add(new THREE.Vector3(sx * 0.006, -0.01, -0.03))];
        lum.forEach((v) => wl.push(v.p.clone().add(new THREE.Vector3(sx * 0.005, 0, v.r + 0.027))));
        wl.push(new THREE.Vector3(sx * 0.05, PV.y + 0.01, lum[lum.length - 1].p.z + 0.05));
        chainTube(wl, 0.0019, whiteT, 8);
      }
      // nerve cables: pale loops hanging from the lower ribs and returning to the lattice sleeve
      for (const sx of [1, -1]) for (let k = 0; k < 3; k++) {
        const y0 = CLw.y - 0.015 - k * 0.018, lo = lum[Math.min(lum.length - 1, 2 + k)].p;
        const S = new THREE.Vector3(sx * (0.08 + k * 0.008), y0, frontZ(sx * 0.08, y0) - 0.035 - k * 0.006);
        const M = new THREE.Vector3(sx * (0.07 + k * 0.006), lo.y - 0.03 - k * 0.01, zc + 0.03);
        chainTube([S, S.clone().lerp(M, 0.5).add(new THREE.Vector3(sx * 0.012, 0, 0.004)), M, new THREE.Vector3(sx * 0.04, lo.y + 0.01, lo.z + 0.02), lo.clone().add(new THREE.Vector3(sx * 0.026, 0.02, 0.012))], 0.0014, k === 1 ? whiteT : yelC, 10);
      }
    }
  } }
  metal.name = 'AR7_titanium'; dark.name = 'AR7_gunmetal'; led.name = 'AR7_glow_cyan';
  gun.name = 'AR7_gunmetal';
  steel.name = 'AR7_steel';
  brass.name = 'AR7_brass';
  glow.name = 'AR7_glow_cyan';
  carbon.name = 'AR7_carbon';
  rubber.name = 'AR7_rubber';
  ti.name = 'AR7_titanium';
  black.name = 'AR7_gloss_black';
  redC.name = 'AR7_cable_red';
  yelC.name = 'AR7_cable_yellow';
  orng.name = 'AR7_lattice_orange';
  whiteT.name = 'AR7_tendon_white';
  goldC.name = 'AR7_gold';
  redWin.name = 'AR7_window_red';
  // the ribs, vertebrae and sternum take the same glossy black as the long bones
  for (const o of innerParts) o.traverse((m) => { if (m.isMesh && m.material === ti) m.material = black; });

  // ---------- containment: every vertex of every internal part stays at least `margin` inside the skin.
  // The skin is taken in the current (rest) pose: skinned positions with normals recomputed from them. Each part vertex
  // finds its nearest skin vertex (grid lookup); if it is not far enough behind that point along the skin normal it is
  // pulled inward by the shortfall. Parts are rigid on their bones, so this is done once, on each part's own geometry copy.
  // contain(margin) works in whatever pose the body is in now, so it can be run over several poses (main.js does, at
  // load): a part rigid on its bone is then inside the skin in all of them, round the bending joints too.
  const contain = (margin = 0.004) => {
    const cell = 0.02, grid = new Map(), SP = [], SN = [], SR = [];
    // body region of a bone: a part is only kept inside the skin of its own region (a rib must not count the arm as cover)
    const region = (name) => /Hand|Thumb|Index|Mid|Ring|Pinky|Carpal/.test(name) ? 'hand' : /Shldr|Forearm/.test(name) ? 'arm' : /Thigh|Shin|Foot|Toe|Metatarsal|Heel/.test(name) ? 'leg' : 'trunk';
    for (const m of skinMeshes) {
      const g0 = m.geometry, n = g0.attributes.position.count, pos = new Float32Array(n * 3), v = new THREE.Vector3();
      for (let i = 0; i < n; i++) { m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld); pos.set([v.x, v.y, v.z], i * 3); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); if (g0.index) g.setIndex(g0.index.clone());
      // weld split seams by position so the normals are continuous
      const merged = g.index ? g : g;
      merged.computeVertexNormals(); const nr = merged.attributes.normal.array;
      const si = g0.attributes.skinIndex, sw = g0.attributes.skinWeight, bones = m.skeleton.bones;
      for (let i = 0; i < n; i++) { const p = new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]), q = new THREE.Vector3(nr[i * 3], nr[i * 3 + 1], nr[i * 3 + 2]); if (q.lengthSq() < 0.5) continue;
        let bk = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; bk = si.getComponent(i, k); } }
        SP.push(p); SN.push(q); SR.push(region(bones[bk] ? bones[bk].name : '')); }
    }
    const key = (x, y, z) => ((x + 1024) * 2048 + (y + 1024)) * 2048 + (z + 1024);   // numeric cell key (string keys cost about 1 s at load)
    SP.forEach((p, i) => { const k = key(Math.floor(p.x / cell), Math.floor(p.y / cell), Math.floor(p.z / cell)); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(i); });
    const nearestSkin = (p, reg) => { const cx = Math.floor(p.x / cell), cy = Math.floor(p.y / cell), cz = Math.floor(p.z / cell); let bi = -1, bd = 1e9;
      for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) { const a = grid.get(key(cx + dx, cy + dy, cz + dz)); if (a) for (const i of a) { if (SR[i] !== reg && !(reg === 'hip' && (SR[i] === 'trunk' || SR[i] === 'leg'))) continue; const d = SP[i].distanceToSquared(p); if (d < bd) { bd = d; bi = i; } } }
      return bi; };
    rig.group.updateMatrixWorld(true);
    const v = new THREE.Vector3(), inv = new THREE.Matrix4(); let moved = 0, total = 0;
    for (const root of innerParts) { const pn = root.parent ? root.parent.name : '', reg = pn === 'pelvis' ? 'hip' : region(pn);   // the hip skin is weighted to the thighs
      root.traverse((o) => {
      if (!o.isMesh) return;
      if (!o.userData.ownGeo) { o.geometry = o.geometry.clone(); o.userData.ownGeo = true; } o.updateMatrixWorld(true); inv.copy(o.matrixWorld).invert();
      const pa = o.geometry.attributes.position;
      for (let i = 0; i < pa.count; i++) {
        v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld); total++;
        // a few rounds: after a push the nearest skin point can change (thin limbs, the hand)
        for (let r = 0; r < 3; r++) {
          const k = nearestSkin(v, reg); if (k < 0) break;
          const out = v.clone().sub(SP[k]).dot(SN[k]) + margin; if (out <= 0) break;
          v.addScaledVector(SN[k], -out); if (r === 0) moved++;
        }
        v.applyMatrix4(inv); pa.setXYZ(i, v.x, v.y, v.z);
      }
      pa.needsUpdate = true; o.geometry.computeVertexNormals(); o.geometry.computeBoundingSphere();
    }); }
    dbg.contain = { moved, total }; return { moved, total };
  };
  // the containment pass costs about 4 s of main thread on a phone (2026-12-28 profile), and the inner parts start hidden:
  // run it the first time they are shown, with the rig put in the rest pose for the call (opts.atRest)
  // skeletonGLB.js replaces innerParts with the Blender skeleton (already contained in Blender): then nothing is left to do
  let contained = false; const proc0 = innerParts.slice();
  const ensureContained = () => { if (contained) return; contained = true; if (!proc0.length || !innerParts.includes(proc0[0])) return; (opts.atRest || ((f) => f()))(() => contain(0.004)); };
  for (const o of innerParts) o.visible = false;
  dbg.skinN = skinPts.length; if (skinPts.length) { const b = new THREE.Box3().setFromPoints(skinPts); dbg.box = [b.min.toArray(), b.max.toArray()]; }
  placeNape();
  let innerOn = false, sheathOn = true;

  // ---------------- mesh muscle sheath (traced from the reference sheets): a perforated hex membrane that wraps the body
  // just under the skin, over the frame. It is the body's own geometry, skinned to the same skeleton (so it follows every
  // pose), pushed 3 mm in along the normal in the vertex shader; the hex pattern is projected on the rest-pose positions so
  // it stays put on the muscles. Its material comes from the Blender table (AR7_muscle_mesh, frameMaterials.js).
  const sheaths = [];
  for (const m of skinMeshes) {
    if (!/SuitGeo/.test(m.name)) continue;        // the body only: the face keeps its own cover mechanism
    const g = m.geometry; if (!g.boundingBox) g.computeBoundingBox();
    const upm = (g.boundingBox.max.y - g.boundingBox.min.y) / 1.7;   // geometry units per metre (the body is 1.70 m)
    const sm = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial({ name: 'AR7_muscle_mesh', color: 0x101114, metalness: 0.8, roughness: 0.35 }));
    sm.name = 'AR7_muscleSheath'; sm.userData.upm = upm; sm.frustumCulled = false; sm.renderOrder = 1;
    sm.morphTargetInfluences = m.morphTargetInfluences; sm.morphTargetDictionary = m.morphTargetDictionary;
    m.parent.add(sm); sm.position.copy(m.position); sm.quaternion.copy(m.quaternion); sm.scale.copy(m.scale);
    sm.bind(m.skeleton, m.bindMatrix); sm.visible = false; sheaths.push(sm);
  }

  // ---------------- see-through synthetic skin: smoked glass over the frame, the frame shown
  let xray = false; const xsaved = new Map();
  const xMat = new THREE.MeshPhysicalMaterial({ color: 0x1c2633, metalness: 0.2, roughness: 0.1, transparent: true, opacity: 0.1, depthWrite: false, clearcoat: 1, side: THREE.FrontSide });
  xMat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
       float fr = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.5);
       gl_FragColor.rgb += vec3(0.5, 0.68, 0.85) * fr * 0.55; gl_FragColor.a = clamp(gl_FragColor.a + fr * 0.45, 0.0, 0.7);`); };
  xMat.customProgramCacheKey = () => 'xrayK';
  const setXray = (on) => { if (on === xray) return; xray = on; for (const o of sheaths) o.visible = on && sheathOn;
    if (on) for (const m of skinMeshes) { xsaved.set(m, m.material); m.material = Array.isArray(m.material) ? m.material.map(() => xMat) : xMat; m.renderOrder = 2; }
    else { for (const [m, mt] of xsaved) { m.material = mt; m.renderOrder = 0; } xsaved.clear(); } };

  // ---------------- optical camouflage
  const saved = new Map();
  const camoMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.06, transmission: 1, thickness: 0.25, ior: 1.12, envMapIntensity: 0.6, side: THREE.FrontSide });
  camoMat.onBeforeCompile = (sh) => {
    sh.uniforms.uSweep = camoU.uSweep;
    sh.fragmentShader = 'uniform float uSweep;\n' + sh.fragmentShader.replace('#include <dithering_fragment>',
      `#include <dithering_fragment>
       float fr = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 3.0);
       gl_FragColor.rgb += vec3(0.25, 0.9, 1.0) * fr * 0.35;
       float band = 1.0 - smoothstep(0.0, 0.06, abs(gl_FragCoord.y / 1200.0 - uSweep));
       gl_FragColor.rgb += vec3(0.3, 1.0, 1.0) * band * 0.8;`);
  };
  const camoU = { uSweep: { value: -1 } };
  camoMat.customProgramCacheKey = () => 'camoK';
  let camo = false, sweep = null;
  const setCamo = (on) => {
    if (on === camo) return; camo = on; sweep = { t: 0, on };
    if (on) rig.group.traverse((o) => { if (o.isMesh && !saved.has(o)) { saved.set(o, o.material); o.material = Array.isArray(o.material) ? o.material.map(() => camoMat) : camoMat; } });
  };
  const update = (dt) => {
    const open = xray || !!window.__endoOn || (window.__mechOpen ? window.__mechOpen() : 0) > 0.2;
    if (open !== innerOn) { if (open) ensureContained(); innerOn = open; for (const o of innerParts) o.visible = open; for (const o of sheaths) o.visible = xray && sheathOn; }
    ledM.material.emissiveIntensity = 2 + Math.sin(performance.now() / 300) * 1.2;
    if (!sweep) return;
    sweep.t += dt / 0.7; camoU.uSweep.value = sweep.on ? 1.1 - sweep.t * 1.2 : sweep.t * 1.2 - 0.1;
    if (sweep.t >= 1) {
      if (!sweep.on) { for (const [o, m] of saved) o.material = m; saved.clear(); }
      camoU.uSweep.value = -1; sweep = null;
    }
  };
  return { plate, contain, ensureContained, setCamo, update, get camo() { return camo; }, get innerOn() { return innerOn; }, innerParts, dbg, setXray, sheaths, setSheath: (v) => { sheathOn = v; for (const o of sheaths) o.visible = xray && v; }, setPorts: (v) => { plate.visible = v; } };
}
