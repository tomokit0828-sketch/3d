// AR-7 internal skeleton, built in Blender (blender/skeleton/build_skeleton.py) from the CloneX body itself and checked
// inside the skin in every test pose there. Each part in assets/ar7_skeleton.glb is in world rest space and carries in its
// extras the bone it rides on and that bone's rest world matrix; here it is hung on that bone with the inverse of it, so
// it moves rigidly with the bone in any pose. It replaces the procedural frame of prosthesis.js (same show/hide switch).
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder as MOD } from 'three/addons/libs/meshopt_decoder.module.js';   // assets are stored meshopt-compressed (lossless)
export async function loadSkeleton(THREE, rig, prost, url = 'assets/ar7_skeleton.glb') {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MOD).loadAsync(url);
  const bones = new Map(); rig.group.traverse((o) => { if (o.isBone && !bones.has(o.name)) bones.set(o.name, o); });
  const old = prost.innerParts.splice(0);   // the procedural frame: hidden for good, the switch now drives these parts
  for (const o of old) { o.visible = false; o.parent && o.parent.remove(o); }
  const parts = []; const meshes = []; gltf.scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const m of meshes) {
    let x = m; while (x && !(x.userData && x.userData.bone)) x = x.parent;
    const ud = x ? x.userData : null, bone = ud && bones.get(ud.bone); if (!bone || !ud.rest) continue;
    if (ud.follow === 'skin') { const sm = skinFollow(THREE, rig, m, ud, atRest); if (sm) { parts.push(sm); skinPlate = skinPlate || sm; } continue; }
    if (ud.follow === 'anchor') { anchored.push([m, ud]); continue; }
    if (ud.follow === 'blend') { const sm = blendFollow(THREE, bones, m, ud); if (sm) { sm.userData.prosInner = true; sm.visible = !!prost.innerOn; prost.innerParts.push(sm); parts.push(sm); } continue; }
    m.updateWorldMatrix(true, false);
    const local = new THREE.Matrix4().fromArray(ud.rest).invert().multiply(m.matrixWorld);
    const obj = new THREE.Mesh(m.geometry, m.material); obj.name = 'AR7_' + (x.name || m.name);
    local.decompose(obj.position, obj.quaternion, obj.scale);
    // exploded view: the Blender-authored rest-world offset, taken into the bone's frame (ud.rest is that frame at rest)
    if (ud.explode) { const rq = new THREE.Quaternion(); new THREE.Matrix4().fromArray(ud.rest).decompose(new THREE.Vector3(), rq, new THREE.Vector3());
      obj.userData.home = obj.position.clone(); obj.userData.explodeL = new THREE.Vector3().fromArray(ud.explode).applyQuaternion(rq.invert()).divide(bone.getWorldScale(new THREE.Vector3())); }
    obj.userData.prosInner = true; obj.visible = !!prost.innerOn; obj.castShadow = true;   // a part loaded while the frame is shown starts shown
    obj.frustumCulled = false;
    bone.add(obj); prost.innerParts.push(obj); parts.push(obj);
  }
  // k 0..1: every rigid part slides out along its offset (skin-following parts stay put)
  const explode = (k) => { for (const o of parts) if (o.userData.explodeL) o.position.copy(o.userData.home).addScaledVector(o.userData.explodeL, k); };
  return { parts, removed: old.length, explode };
}

// Accessories built in Blender (blender/accessory/place_earrings.py): same extras (bone + rest matrix), always shown
// a flexible run (extras.follow === 'blend', the spine cord and cables of blender/skeleton/build_skeleton.py): skinned to
// the bones extras.wb, bone k from the pivot height wy[k-1] up, with the Blender-authored smoothstep blend of half width wh
// round each pivot; the bind inverses are the bones' rest matrices extras.wr, so at weight 1 a vertex moves exactly as a
// rigid part on that bone does. The geometry is the Blender mesh unchanged.
function blendFollow(THREE, bones, m, ud) {
  const bl = ud.wb.map((n) => bones.get(n)); if (bl.some((b) => !b)) return null;
  m.updateWorldMatrix(true, false);
  const g = m.geometry.clone(); g.applyMatrix4(m.matrixWorld);
  const pos = g.attributes.position, n = pos.count, SI = new Uint16Array(n * 4), SW = new Float32Array(n * 4);
  const ss = (t) => { t = Math.min(Math.max(t, 0), 1); return t * t * (3 - 2 * t); };
  for (let i = 0; i < n; i++) {
    // boundaries: planes (wp, wn, per-boundary wh; the layer tendons) or rest heights (wy, one wh; the spine runs)
    const t = ud.wp ? [1, ...ud.wh.map((h, k) => ss(((pos.getX(i) - ud.wp[3 * k]) * ud.wn[3 * k] + (pos.getY(i) - ud.wp[3 * k + 1]) * ud.wn[3 * k + 1]
      + (pos.getZ(i) - ud.wp[3 * k + 2]) * ud.wn[3 * k + 2]) / (2 * h) + 0.5)), 0]
      : [1, ...ud.wy.map((yk) => ss((pos.getY(i) - yk + ud.wh) / (2 * ud.wh))), 0];
    const w = []; for (let k = 0; k < bl.length; k++) { const x = t[k] - t[k + 1]; if (x > 1e-4) w.push([k, x]); }
    w.sort((a, b) => b[1] - a[1]); const top = w.slice(0, 4), tot = top.reduce((a, e) => a + e[1], 0) || 1;
    top.forEach(([k, x], j) => { SI[i * 4 + j] = k; SW[i * 4 + j] = x / tot; });
  }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
  const inv = bl.map((_, k) => new THREE.Matrix4().fromArray(ud.wr.slice(16 * k, 16 * k + 16)).invert());
  const mesh = new THREE.SkinnedMesh(g, m.material); mesh.name = 'AR7_' + m.name; mesh.frustumCulled = false; mesh.castShadow = true;
  let root = bl[0]; while (root.parent) root = root.parent;
  root.add(mesh); mesh.matrixAutoUpdate = false; mesh.matrix.identity(); mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bl, inv), new THREE.Matrix4());
  return mesh;
}

// a part that must follow the skin (extras.follow === 'skin', e.g. the nape socket): rebuilt as a skinned mesh whose
// weights are the inverse-distance blend of the 3 nearest CloneX skin vertices, bound with the skeleton in the rest pose
// (atRest runs the callback with the rig in that pose). The geometry is the Blender mesh unchanged.
function skinFollow(THREE, rig, m, ud, atRest) {
  const bodies = []; rig.group.traverse((o) => { if (o.isSkinnedMesh && /^CloneX_(Male_SuitGeo|HeadGeo001$)/.test(o.name)) bodies.push(o); });
  let mesh = null;
  atRest(() => {
    rig.group.updateMatrixWorld(true);
    const bone = rig.map[ud.bone] || null; m.updateWorldMatrix(true, false);
    const toNow = bone ? bone.matrixWorld.clone().multiply(new THREE.Matrix4().fromArray(ud.rest).invert()) : new THREE.Matrix4();
    const g = m.geometry.clone(); g.applyMatrix4(m.matrixWorld); g.applyMatrix4(toNow);   // world, current (rest) pose
    g.computeBoundingSphere(); const c = g.boundingSphere.center, R = g.boundingSphere.radius + 0.02;
    const cand = []; const w = new THREE.Vector3();
    for (const b of bodies) {
      b.skeleton.update(); const si = b.geometry.attributes.skinIndex, sw = b.geometry.attributes.skinWeight;
      for (let i = 0; i < si.count; i++) {
        b.getVertexPosition(i, w); w.applyMatrix4(b.matrixWorld); if (w.distanceTo(c) > R) continue;
        const ws = []; for (let j = 0; j < 4; j++) { const x = sw.getComponent(i, j); if (x > 0) ws.push([b.skeleton.bones[si.getComponent(i, j)], x]); }
        cand.push([w.clone(), ws]);
      }
    }
    const bones = [], bi = new Map(), id = (b) => { if (!bi.has(b)) { bi.set(b, bones.length); bones.push(b); } return bi.get(b); };
    const pos = g.attributes.position, n = pos.count, SI = new Uint16Array(n * 4), SW = new Float32Array(n * 4), p = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      p.fromBufferAttribute(pos, i);
      const near = cand.map((q) => [q[0].distanceToSquared(p), q[1]]).sort((a, b) => a[0] - b[0]).slice(0, 3);
      const acc = new Map();
      for (const [d2, ws] of near) { const k = 1 / (Math.sqrt(d2) + 1e-4); for (const [b, x] of ws) acc.set(b, (acc.get(b) || 0) + k * x); }
      const top = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4), tot = top.reduce((s, e) => s + e[1], 0) || 1;
      top.forEach(([b, x], j) => { SI[i * 4 + j] = id(b); SW[i * 4 + j] = x / tot; });
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
    mesh = new THREE.SkinnedMesh(g, m.material); mesh.name = 'ACC_' + m.name; mesh.frustumCulled = false; mesh.castShadow = true;
    (rig.group.parent || rig.group).add(mesh); mesh.matrixAutoUpdate = false; mesh.matrix.identity(); mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(bones), new THREE.Matrix4());   // bone inverses from the rest pose now
  });
  return mesh;
}

export async function loadAccessories(THREE, rig, url = 'assets/ar7_earrings.glb', atRest = (f) => f()) {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MOD).loadAsync(url);
  const bones = new Map(); rig.group.traverse((o) => { if (o.isBone && !bones.has(o.name)) bones.set(o.name, o); });
  const parts = []; const swings = []; const meshes = []; gltf.scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
  const udOf = (m) => { let x = m; while (x && !(x.userData && x.userData.bone)) x = x.parent; return x ? x.userData : {}; };
  meshes.sort((a, b) => (udOf(a).follow === 'skin' ? 0 : 1) - (udOf(b).follow === 'skin' ? 0 : 1));   // skinned plate first: anchors read it
  const anchored = []; let skinPlate = null;
  for (const m of meshes) {
    let x = m; while (x && !(x.userData && x.userData.bone)) x = x.parent;
    const ud = x ? x.userData : null, bone = ud && bones.get(ud.bone); if (!bone || !ud.rest) continue;
    if (ud.follow === 'skin') { const sm = skinFollow(THREE, rig, m, ud, atRest); if (sm) { parts.push(sm); skinPlate = skinPlate || sm; } continue; }
    if (ud.follow === 'anchor') { anchored.push([m, ud]); continue; }
    m.updateWorldMatrix(true, false);
    const restInv = new THREE.Matrix4().fromArray(ud.rest).invert();
    const local = restInv.clone().multiply(m.matrixWorld);
    const obj = new THREE.Mesh(m.geometry, m.material); obj.name = 'ACC_' + (x.name || m.name);
    local.decompose(obj.position, obj.quaternion, obj.scale);
    obj.castShadow = true; obj.frustumCulled = false; parts.push(obj);
    if (ud.pivot && ud.length) {
      // the dangle (jump ring + cross) hangs from a pivot in the hoop loop: put a pivot node there, the mesh under it
      const pv = new THREE.Vector3(...ud.pivot).applyMatrix4(restInv);       // pivot in bone space
      const piv = new THREE.Object3D(); piv.name = obj.name + '_pivot'; piv.position.copy(pv); bone.add(piv);
      obj.position.sub(pv); piv.add(obj);
      swings.push({ piv, bone, L: ud.length * 0.6, down: null, p: null, pp: null });
    } else bone.add(obj);
  }
  // swing: a damped spherical pendulum per dangle (Verlet point at the centre of mass, distance-constrained to the pivot),
  // driven by the head's own motion; the dangle is turned so its rest hang direction points at that point.
  const g = new THREE.Vector3(0, -9.81, 0), V = () => new THREE.Vector3(), Q = new THREE.Quaternion();
  function update(dt) {
    dt = Math.min(Math.max(dt || 0, 0), 1 / 30); if (!dt) return;
    for (const s of swings) {
      const { piv, bone } = s;
      piv.quaternion.identity(); piv.updateWorldMatrix(true, false);
      const c = piv.getWorldPosition(V()), qw = piv.getWorldQuaternion(new THREE.Quaternion());
      if (!s.down) s.down = new THREE.Vector3(0, -1, 0).applyQuaternion(qw.clone().invert()).normalize();   // rest hang, pivot space
      if (!s.p) { s.p = c.clone().add(new THREE.Vector3(0, -s.L, 0)); s.pp = s.p.clone(); }
      const vel = s.p.clone().sub(s.pp).multiplyScalar(0.992);                 // air and hinge friction (settles in about 1.5 s)
      s.pp.copy(s.p); s.p.add(vel).addScaledVector(g, dt * dt);
      const d = s.p.clone().sub(c); if (d.lengthSq() < 1e-12) d.set(0, -1, 0);
      d.normalize();
      // stays below the loop: at most 75 deg from straight down (the hoop and the jaw stop it)
      const ang = d.angleTo(new THREE.Vector3(0, -1, 0)), lim = 75 * Math.PI / 180;
      if (ang > lim) { const ax = new THREE.Vector3(0, -1, 0).cross(d).normalize(); d.set(0, -1, 0).applyAxisAngle(ax, lim); }
      s.p.copy(c).addScaledVector(d, s.L);
      const want = d.clone().applyQuaternion(qw.clone().invert());          // in pivot space
      piv.quaternion.copy(Q.setFromUnitVectors(s.down, want));
    }
  }
  const conn = anchored.length && skinPlate ? connector(THREE, rig, anchored, skinPlate) : null;
  if (conn) parts.push(...conn.parts);
  return { parts, swings, update: (dt) => { update(dt); if (conn) conn.update(dt); }, conn };
}

// Nape connector (blender/nape/connector.py): receptacle, plug, coupling ring and cable, all in the connector frame.
// The frame rides on 4 anchor vertices of the skinned emblem plate (so it moves with the neck skin, not a bone);
// plugIn()/unplug() run the bayonet sequence (key aligned, push in, ring turns 60 deg and draws the plug home);
// the cable hangs from the boot as a Verlet rope that stays outside the body.
function connector(THREE, rig, anchored, plate) {
  const V = (...a) => new THREE.Vector3(...a);
  const ud0 = anchored[0][1], Frest = new THREE.Matrix4().fromArray(ud0.frame), Finv = Frest.clone().invert();
  const pos = plate.geometry.attributes.position, near = (w) => { let bi = 0, bd = 1e9; const p = V(); for (let i = 0; i < pos.count; i++) { p.fromBufferAttribute(pos, i); const d = p.distanceToSquared(w); if (d < bd) { bd = d; bi = i; } } return bi; };
  const aIdx = ud0.anchors.map((a) => near(V(...a)));
  const frameOf = (pts) => {
    const c = pts.reduce((s, p) => s.add(p), V()).multiplyScalar(0.25);
    const x = pts[0].clone().sub(pts[1]).normalize(), yt = pts[2].clone().sub(pts[3]), z = x.clone().cross(yt).normalize(), y = z.clone().cross(x);
    return new THREE.Matrix4().makeBasis(x, y, z).setPosition(c);
  };
  const skinned = () => aIdx.map((i) => { const p = V(); plate.getVertexPosition(i, p); return p.applyMatrix4(plate.matrixWorld); });
  const restPts = aIdx.map((i) => V().fromBufferAttribute(pos, i));
  const offset = frameOf(restPts).invert().multiply(Frest);          // anchor frame -> connector frame (rest)
  const root = new THREE.Group(); root.name = 'NapeConnector'; root.matrixAutoUpdate = false; (rig.group.parent || rig.group).add(root);
  const plug = new THREE.Group(), ring = new THREE.Group(); plug.add(ring); root.add(plug); plug.visible = false;
  const parts = []; let cable = null;
  for (const [m, ud] of anchored) {
    m.updateWorldMatrix(true, false);
    const g = m.geometry.clone(); g.applyMatrix4(m.matrixWorld); g.applyMatrix4(Finv);   // connector frame, metres
    const o = new THREE.Mesh(g, m.material); o.name = 'ACC_' + m.name; o.frustumCulled = false; o.castShadow = true; parts.push(o);
    if (/Receptacle/.test(m.name)) root.add(o); else if (/Coupling/.test(m.name)) ring.add(o); else plug.add(o);
    if (/Cable/.test(m.name)) cable = o;
  }
  let link = null, linkK = 0, hangEnd = null; const extra = [];
  const gunPlug = new THREE.Group(); gunPlug.name = 'GunEndPlug'; gunPlug.visible = false; (rig.group.parent || rig.group).add(gunPlug);
  for (const o of [...plug.children]) if (o.isMesh && o !== cable) { const c2 = new THREE.Mesh(o.geometry, o.material); c2.castShadow = true; c2.frustumCulled = false; gunPlug.add(c2); }
  for (const o of ring.children) if (o.isMesh) { const c2 = new THREE.Mesh(o.geometry, o.material); c2.castShadow = true; c2.frustumCulled = false; gunPlug.add(c2); }
  // cable rope: node 0 at the boot end, node 1 held along the plug axis (strain relief), the rest free
  const Z0 = 0.027, cpos = cable.geometry.attributes.position, base = cpos.array.slice(), L = 0.42, N = 30, seg0 = L / N; let seg = seg0;
  const nodes = [], prev = [];
  const capsules = [['Hips', 'Spine', 0.115], ['Spine', 'Spine1', 0.115], ['Spine1', 'Spine2', 0.12], ['Spine2', 'Neck', 0.105], ['Neck', 'Head', 0.05],
    ['LeftShoulder', 'LeftArm', 0.06], ['RightShoulder', 'RightArm', 0.06], ['LeftArm', 'LeftForeArm', 0.045], ['RightArm', 'RightForeArm', 0.045],
    ['LeftUpLeg', 'LeftLeg', 0.075], ['RightUpLeg', 'RightLeg', 0.075]].filter(([a, b]) => rig.map[a] && rig.map[b]);
  const world = (m4, x, y, z) => V(x, y, z).applyMatrix4(m4);
  let state = 'open', t = 0, T = 2.2, label = null;
  // gun link: the free end of the rope is carried to a port on the gun (a second plug, cloned from the Blender plug
  // meshes, seats there). The rope lengthens to the span plus slack so it hangs in a shallow catenary, never taut.
  // (link state and the gun-end plug are declared above, with the plug clones)
  const RING = Math.PI / 3;
  function pose(k) {                       // k 0 (held 50 mm out, ring open) .. 1 (home, locked)
    const a = Math.min(1, k / 0.6), b = Math.max(0, (k - 0.6) / 0.3);
    const ease = (u) => u * u * (3 - 2 * u);
    plug.position.set(0, 0, 0.05 * (1 - ease(a)) + 0.0025 * (1 - Math.min(1, ease(b))));
    ring.rotation.z = -RING * Math.min(1, ease(b));
  }
  function resetRope(F) {
    nodes.length = 0; prev.length = 0;
    for (let i = 0; i <= N; i++) { const p = world(F, 0, 0, Z0 + plug.position.z + i * seg); nodes.push(p); prev.push(p.clone()); }
  }
  const tmp = V(), ab = V();
  function collide(p, r) {
    for (const [a, b, rad] of capsules) {
      const A = rig.map[a].getWorldPosition(V()), B = rig.map[b].getWorldPosition(V());
      ab.subVectors(B, A); const u = Math.max(0, Math.min(1, tmp.subVectors(p, A).dot(ab) / ab.lengthSq()));
      const c = A.addScaledVector(ab, u), d = p.distanceTo(c), R = rad + r;
      if (d < R && d > 1e-6) p.copy(c).addScaledVector(tmp.subVectors(p, c).normalize(), R);
    }
  }
  function update(dt) {
    dt = Math.min(Math.max(dt || 0, 0), 1 / 30);
    plate.skeleton.update();
    const F = frameOf(skinned()).multiply(offset); root.matrix.copy(F); root.matrixWorldNeedsUpdate = true;
    if (state === 'plugging' || state === 'unplugging') {
      t += dt / T; const k = state === 'plugging' ? Math.min(1, t) : Math.max(0, 1 - t); pose(k);
      if (t >= 1) { state = state === 'plugging' ? 'locked' : 'open'; if (state === 'open') plug.visible = false; }
      if (label) label(state);
    }
    if (!plug.visible || !dt) return;
    // rope
    const P = plug.position.z, n0 = world(F, 0, 0, Z0 + P), n1 = world(F, 0, 0, Z0 + P + seg);
    if (!nodes.length) resetRope(F);
    let pin = null; extra.length = 0;
    const L0 = link && state === 'locked' ? link() : null;
    if (L0) {
      if (!hangEnd) hangEnd = nodes[N].clone();
      linkK = Math.min(1, linkK + dt / 0.7); const e = linkK * linkK * (3 - 2 * linkK);
      pin = hangEnd.clone().lerp(L0.p, e);
      seg = Math.max(L, n0.distanceTo(L0.p) * 1.18) / N;
      if (L0.A) extra.push([L0.A, L0.B, L0.r]);
    } else { linkK = Math.max(0, linkK - dt / 0.4); hangEnd = null; if (!linkK) seg = seg0; }
    for (let i = 2; i <= N; i++) { const p = nodes[i], v = p.clone().sub(prev[i]).multiplyScalar(0.97); prev[i].copy(p); p.add(v); p.y -= 9.81 * dt * dt; }
    nodes[0].copy(n0); nodes[1].copy(n1);
    for (let it = 0; it < 10; it++) {
      for (let i = 1; i <= N; i++) {
        const a = nodes[i - 1], b = nodes[i], d = b.clone().sub(a), l = d.length() || 1e-6, k = (l - seg) / l;
        if (i <= 2) b.addScaledVector(d, -k); else { a.addScaledVector(d, 0.5 * k); b.addScaledVector(d, -0.5 * k); }
        if (i === 2) nodes[1].copy(n1);
      }
      for (let i = 3; i <= N; i++) { collide(nodes[i], link ? 0.022 : 0.004); for (const [A, B, rad] of extra) { ab.subVectors(B, A); const u = Math.max(0, Math.min(1, tmp.subVectors(nodes[i], A).dot(ab) / ab.lengthSq())); const c = A.clone().addScaledVector(ab, u), d = nodes[i].distanceTo(c); if (d < rad && d > 1e-6 && i < N - 1) nodes[i].copy(c).addScaledVector(tmp.subVectors(nodes[i], c).normalize(), rad); } }
      nodes[0].copy(n0); nodes[1].copy(n1); if (pin) nodes[N].copy(pin);
    }
    // bend the Blender cable mesh along the rope (parallel-transported frame), in the connector frame
    const inv = F.clone().invert(), loc = nodes.map((p) => p.clone().applyMatrix4(inv));
    const tans = loc.map((p, i) => loc[Math.min(N, i + 1)].clone().sub(loc[Math.max(0, i - 1)]).normalize());
    const nx = [V(1, 0, 0)], ny = [V(0, 1, 0)];
    for (let i = 1; i <= N; i++) {
      const q = new THREE.Quaternion().setFromUnitVectors(tans[i - 1], tans[i]);
      nx.push(nx[i - 1].clone().applyQuaternion(q)); ny.push(ny[i - 1].clone().applyQuaternion(q));
    }
    if (pin && linkK > 0.98) {   // the gun-end plug seats on the port, its axis along the last cable segment
      const z = nodes[N - 1].clone().sub(nodes[N]).normalize(), up = Math.abs(z.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0);
      const x = up.clone().cross(z).normalize(), y = z.clone().cross(x);
      gunPlug.matrix.makeBasis(x, y, z).setPosition(nodes[N].clone().addScaledVector(z, -Z0)); gunPlug.matrixAutoUpdate = false; gunPlug.matrixWorldNeedsUpdate = true; gunPlug.visible = true;
    } else gunPlug.visible = false;
    const a = cpos.array;
    for (let v = 0; v < cpos.count; v++) {
      const x = base[v * 3], y = base[v * 3 + 1], z = base[v * 3 + 2];
      const s = Math.max(0, Math.min(N - 1e-4, (z - Z0) / seg0)), i = Math.floor(s), f = s - i;
      const c = loc[i].clone().lerp(loc[i + 1], f).sub(plug.position);
      const X = nx[i].clone().lerp(nx[i + 1], f), Y = ny[i].clone().lerp(ny[i + 1], f);
      a[v * 3] = c.x + X.x * x + Y.x * y; a[v * 3 + 1] = c.y + X.y * x + Y.y * y; a[v * 3 + 2] = c.z + X.z * x + Y.z * y;
    }
    cpos.needsUpdate = true; cable.geometry.computeVertexNormals();
  }
  return {
    parts, root, plug, ring, update,
    plugIn() { if (state === 'locked' || state === 'plugging') return; plug.visible = true; state = 'plugging'; t = 0; nodes.length = 0; },
    unplug() { if (state === 'open' || state === 'unplugging') return; state = 'unplugging'; t = 0; },
    toggle() { (state === 'locked' || state === 'plugging') ? this.unplug() : this.plugIn(); },
    // link(fn): fn() -> { p: port (world), A, B, r: a capsule the rope stays out of } or null. Plugs in if needed.
    setLink(fn) { link = fn; if (fn) this.plugIn(); },
    get linked() { return !!link && linkK >= 1; },
    onState(f) { label = f; }, get state() { return state; },
  };
}

// Schrödinger (blender/weapon/build_schrodinger.py): the gun with its working mechanism and one-shot "Fire" clip (140 ms,
// authored in real time). It goes in the right hand: the grip's web point sits in the hand's thumb-index web and the grip runs
// along the knuckle line (index -> pinky), the barrel along the hand's pointing direction. Controls: fire(), auto(on), slow(f), xray(on).
// Mass and round of each gun, and the free recoil worked out from them (conservation of momentum, the SAAMI / NATO
// free-recoil method: impulse J = m_bullet v_muzzle + m_charge v_gas, v_gas ~ 1430 m/s for rifle, ~1.5 v_muzzle for
// pistol charges; recoil speed v = J / M_gun, energy E = M v^2 / 2). Masses are of real guns of the same class, loaded:
// compact 5.56 mm bullpup carbine ~3.6 kg, 7.62x51 mm battle rifle ~4.5 kg, full-size 9 mm service pistol ~0.95 kg.
// The handgun and launcher fire "charges" in the scene; they get the nearest real round so the numbers stay physical.
export const GUN_SPEC = {
  Schrodinger: { mass: 3.6, bullet: 0.0040, v: 940, charge: 0.0017, vGas: 1430, round: '5.56x45 mm' },
  Rifle:       { mass: 4.5, bullet: 0.0095, v: 830, charge: 0.0029, vGas: 1250, round: '7.62x51 mm' },
  Handgun:     { mass: 0.95, bullet: 0.0080, v: 360, charge: 0.0004, vGas: 540, round: '9x19 mm' },
  Launcher:    { mass: 6.8, bullet: 0.0300, v: 300, charge: 0.0060, vGas: 900, round: '40 mm low-velocity grenade' },
};
export function recoilOf(sp) {
  const J = sp.bullet * sp.v + sp.charge * sp.vGas, v = J / sp.mass;
  return { J, v, E: 0.5 * sp.mass * v * v };
}
const RECOIL_REF = recoilOf(GUN_SPEC.Schrodinger);   // the 3.2 deg chest kick was set on the carbine

export async function loadGun(THREE, rig, url = 'assets/schrodinger.glb', name = 'Schrodinger') {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MOD).loadAsync(url);
  const root = gltf.scene.getObjectByName(name) || gltf.scene;
  const hand = rig.map.RightHand;
  const w = (n) => { const b = rig.map[n]; const v = new THREE.Vector3(); b.getWorldPosition(v); return v; };
  rig.group.updateMatrixWorld(true);
  const idx = w('RightHandIndex1'), pky = w('RightHandPinky1'), mid = w('RightHandMiddle1'), th = w('RightHandThumb1'), wr = w('RightHand');
  // hand frame: the knuckle line (index -> pinky reversed) runs up the grip, the metacarpals point along the bore
  const up = idx.clone().sub(pky).normalize();
  const fwd = mid.clone().sub(wr); fwd.addScaledVector(up, -fwd.dot(up)).normalize();
  const left = new THREE.Vector3().crossVectors(up, fwd).normalize();
  // the first web space lies between the thumb's MCP (Thumb2) and the index MCP, not at the thumb's CMC (Thumb1, by the
  // wrist): seated by the CMC the hand sat ~15 mm too far forward on the grip, the index MCP level with the trigger, and
  // the trigger finger needed a 117 deg PIP curl to reach back to it
  const th2 = rig.map.RightHandThumb2 ? w('RightHandThumb2') : th;
  const web = th2.clone().lerp(idx, 0.5);
  // gun frame at the grip: its up is the grip's own axis (bottom -> web, it leans), forward the bore squared to it
  const pts0 = root.userData || {};
  // a handgun has no stock: arms-extended two-hand hold (Isosceles; Westmoreland 1989, TC 3-23.35): the stance solver
  // gets a phantom stock from the sight back to the shoulder pocket, which puts the gun an arm's length in front of it
  if (!pts0.butt && pts0.sight) { const sg = pts0.sight; pts0.butt = [0, sg[1] - 0.05, sg[2] - 0.60]; pts0.phantomButt = true; }
  const gB = new THREE.Vector3(...(pts0.grip_bottom || [0, -0.09, 0])), gW = new THREE.Vector3(...(pts0.grip_web || [0, 0, 0]));
  const gUp = gW.clone().sub(gB).normalize(), gF = new THREE.Vector3(0, 0, 1).addScaledVector(gUp, -gUp.z).normalize();
  const gL = new THREE.Vector3().crossVectors(gUp, gF);
  const G0 = new THREE.Matrix4().makeBasis(gL, gUp, gF).setPosition(gW);
  const M = new THREE.Matrix4().makeBasis(left, up, fwd).setPosition(web).multiply(G0.clone().invert());
  const holder = new THREE.Group(); holder.name = 'GunHolder';
  holder.matrix.copy(hand.matrixWorld).invert().multiply(M);            // hand-local placement, fixed from here on
  holder.matrix.decompose(holder.position, holder.quaternion, holder.scale); holder.matrixAutoUpdate = true;
  hand.add(holder); holder.add(gltf.scene);
  gltf.scene.traverse((o) => { if (o.isMesh && o.userData && o.userData.collider) { o.visible = false; o.castShadow = false; } });
  gltf.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  const shell = gltf.scene.getObjectByName('Shell');
  const tracks = gltf.animations.flatMap((a) => a.tracks);
  const clip = new THREE.AnimationClip('Fire', -1, tracks);
  const mixer = new THREE.AnimationMixer(gltf.scene);
  const act = mixer.clipAction(clip); act.setLoop(THREE.LoopOnce, 1); act.clampWhenFinished = true;
  act.play(); act.paused = true; act.time = 0; mixer.update(0);
  let auto = false;
  mixer.addEventListener('finished', () => { if (auto) ctl.fire(); });
  const spec = GUN_SPEC[name] || GUN_SPEC.Schrodinger, rec = recoilOf(spec);
  // the gun's centre of mass: the middle of its bounding box (gun-local), for the body's balance
  const bb = new THREE.Box3().setFromObject(root); root.updateWorldMatrix(true, false);
  const com = bb.isEmpty() ? new THREE.Vector3() : bb.getCenter(new THREE.Vector3()).applyMatrix4(root.matrixWorld.clone().invert());
  rig.carried = (rig.carried || []).filter((c) => c.name !== name);
  rig.carried.push({ name, mass: spec.mass, obj: root, com, get visible() { return holder.visible; } });
  const carriedEntry = rig.carried[rig.carried.length - 1];
  console.log('gun mass', name, spec.mass, 'kg; recoil impulse', rec.J.toFixed(2), 'N s, speed', rec.v.toFixed(2), 'm/s, energy', rec.E.toFixed(1), 'J');
  const ctl = {
    root: holder, clip, mixer, points: root.userData || {}, gunRoot: root, spec, recoil: rec,
    // data port on the stock's left flank, just ahead of the butt, facing the shooter's neck (gun-local +X = left)
    port() {
      const u = root.userData || {}; if (!u.butt || !u.muzzle) return null; root.updateWorldMatrix(true, false);
      const b = new THREE.Vector3(...u.butt), m = new THREE.Vector3(...u.muzzle), f = m.clone().sub(b).normalize();
      const pl = u.port ? new THREE.Vector3(...u.port) : b.clone().addScaledVector(f, 0.015).add(new THREE.Vector3(0.026, -0.035, 0));
      return { p: pl.applyMatrix4(root.matrixWorld), A: b.clone().addScaledVector(f, 0.03).applyMatrix4(root.matrixWorld), B: m.clone().applyMatrix4(root.matrixWorld), r: 0.04 };
    },
    fire() { act.reset(); act.setLoop(THREE.LoopOnce, 1); act.play(); ctl._shotMs = 0; ctl._last = performance.now(); },
    auto(on) { auto = !!on; if (auto) ctl.fire(); },
    slow(f) { mixer.timeScale = f; },
    xray(on) {
      if (!shell) return;
      shell.traverse((o) => { if (!o.isMesh) return; const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) { m.transparent = on; m.opacity = on ? 0.16 : 1; m.depthWrite = !on; m.needsUpdate = true; } });
    },
    show(on) { holder.visible = on; carriedEntry.obj = on ? root : null; },
    shoulder(rig2) {
      const t0 = performance.now(); const r = rig2 || rig; this._hold = shoulderStance(THREE, r, holder, root);
      this._contact = { Right: wrapFingers(THREE, r, 'Right', root), Left: holder.userData.oneHand ? {} : wrapFingers(THREE, r, 'Left', root) };
      console.log('gun contact', JSON.stringify(this._contact));
      // the finger poses are written once here; the pose layer resets every finger each frame, so hold() puts them back
      this._fingers = []; for (const sd of ['Right', 'Left']) for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) for (const k of [1, 2, 3]) {
        const b = r.map[`${sd}Hand${f}${k}`]; if (b) this._fingers.push([b, b.quaternion.clone()]); }
      console.log('gun grip contact', JSON.stringify(this._contact));
      console.log('gun stance time (ms)', Math.round(performance.now() - t0));
      // strict check: every sample of both hands (palm, thumb, all finger segments at full thickness) against the volume
      const vol = holder.userData.inside;
      if (vol) { const strict = {}; for (const sd of ['Right', 'Left']) { const hs = handSamples(THREE, r, sd); strict[sd] = hs.filter((p) => vol(p)).length + '/' + hs.length; }
        this._strict = strict; console.log('grip strict (hand points inside the gun)', JSON.stringify(strict));
        if (window.__gripDbg) { const hs = handSamples(THREE, r, 'Right'), per = {}; { let go = null; holder.traverse((o) => { if (!go && o.userData && o.userData.trigger) go = o; }); const inv = go.matrixWorld.clone().invert(); console.log('gun strict inside pts (gun-local mm)', JSON.stringify(hs.filter((p) => vol(p)).map((p) => p.clone().applyMatrix4(inv).toArray().map((x) => Math.round(x * 1000))))); } hs.forEach((p, i) => { if (vol(p)) { const k = Math.floor(i / 45); per[k] = (per[k] || 0) + 1; } }); console.log('gun strict right by capsule(45 pts each)', JSON.stringify(per)); } }
    },
    // per frame, after the natural-motion and collision layers: put both hands back to the world rotation the stance
    // solved (those layers move the wrist within its human range, which tipped the gun up to 7 deg). Returns an undo.
    // the avatar's part of a shot (gun-clip milliseconds, so it slows with the gun): the trigger finger presses through
    // the first 29 ms and lets go after the shot; the recoil pitches the chest back about the gun's left axis (muzzle
    // rises) as a damped kick peaking ~45 ms after ignition and gone by ~400 ms; the head takes 30 % of it. The hands
    // are held to the gun in the chest's moved frame, so the whole shooting platform moves together.
    hold(rig2) {
      const h = this._hold; if (!h) return null; const r = rig2 || rig; const undo = [];
      const save = (b) => { if (b && !undo.some((u) => u[0] === b)) undo.push([b, b.quaternion.clone()]); };
      let D = new THREE.Quaternion(), press = 0;
      if (this._shotMs != null) {
        const now = performance.now(); this._shotMs += (now - this._last) * mixer.timeScale; this._last = now;
        const ms = this._shotMs, t = ms - 29;
        press = ms < 29 ? ms / 29 : ms < 60 ? 1 : Math.max(0, 1 - (ms - 60) / 50);
        const tau = 45, kick = t > 0 ? (t / tau) * Math.exp(1 - t / tau) : 0;           // 0..1, peak at t = tau
        const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(holder.getWorldQuaternion(new THREE.Quaternion())).normalize();
        // the body takes the gun's momentum: the chest kick scales with the recoil impulse (3.2 deg for the carbine).
        // Without a stock the hands take it first: a light pistol recoils fast (v = J / M), so the wrists add a muzzle
        // flip of 8 deg per 3.4 m/s of recoil speed (a 9 mm service pistol), the chest only a little.
        const kJ = rec.J / RECOIL_REF.J, stockless = !(root.userData || {}).butt || (root.userData || {}).phantomButt;
        D.setFromAxisAngle(axis, -THREE.MathUtils.degToRad(3.2 * kJ * (stockless ? 0.35 : 1)) * kick);
        this._flip = stockless ? THREE.MathUtils.degToRad(8 * rec.v / 3.4) * kick : 0;
        if (ms > 600) this._shotMs = null;
      }
      const chest = r.map.Spine2 || r.map.Spine1 || r.map.Chest, neck = r.map.Neck;
      if (chest && D.w < 0.999999) {
        save(chest); save(neck);
        const nq = neck ? neck.getWorldQuaternion(new THREE.Quaternion()) : null;
        setWorldQ(THREE, chest, D.clone().multiply(chest.getWorldQuaternion(new THREE.Quaternion()))); chest.updateMatrixWorld(true);
        if (neck) { setWorldQ(THREE, neck, new THREE.Quaternion().slerp(D, 0.3).multiply(nq)); neck.updateMatrixWorld(true); }
      }
      const F = this._shotMs != null && this._flip ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0).applyQuaternion(holder.getWorldQuaternion(new THREE.Quaternion())).normalize(), -this._flip) : null;
      for (const [n, q] of h) { const b = r.map[n]; save(b); setWorldQ(THREE, b, (F && /Hand$/.test(n) ? F.clone().multiply(D) : D.clone()).multiply(q)); b.updateMatrixWorld(true); }
      if (this._fingers) for (const [b, q] of this._fingers) { save(b); b.quaternion.copy(q); }
      if (press > 0) for (const [n, deg] of [['RightHandIndex1', 4], ['RightHandIndex2', 16], ['RightHandIndex3', 10]]) {
        const b = r.map[n]; if (!b) continue; save(b); b.rotateZ(THREE.MathUtils.degToRad(deg) * press);
      }
      return () => { for (const [b, q] of undo) b.quaternion.copy(q); };
    },
    // any pose: the gun is fixed in the hand frame, so the right-hand finger grip does not depend on the arm. It is
    // solved once (trigger finger on the trigger, thumb and three fingers closed to contact) and re-applied each frame.
    carry(rig2) {
      const r = rig2 || rig; if (!holder.visible) return null;
      const F = []; for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) for (const k of [1, 2, 3]) { const b = r.map[`RightHand${f}${k}`]; if (b) F.push(b); }
      const hk = holder.matrix.elements.map((x) => x.toFixed(5)).join();
      if (this._carryKey !== hk) { this._carry = null; this._carryKey = hk; }
      if (!this._carry) { const keep = F.map((b) => b.quaternion.clone()); r.group.updateMatrixWorld(true);
        this._carryInfo = wrapFingers(THREE, r, 'Right', root); this._carry = F.map((b) => b.quaternion.clone()); F.forEach((b, i) => b.quaternion.copy(keep[i]));
        console.log('gun carry grip', JSON.stringify(this._carryInfo)); }
      const undo = F.map((b) => [b, b.quaternion.clone()]); F.forEach((b, i) => b.quaternion.copy(this._carry[i]));
      return () => { for (const [b, q] of undo) b.quaternion.copy(q); };
    },
    update(dt) { if (holder.visible) mixer.update(dt); },
  };
  return ctl;
}


// ---- a real shouldered stance for the bullpup: the gun is placed first, the body is fitted to it.
// Butt in the right shoulder pocket, sight line just under the right eye, bore level and straight ahead; the right
// hand is solved to the grip (two-bone IK, elbow down and a little out), the left hand cups the support point under
// the front, palm up. (Rifle marksmanship manuals: stock in the pocket between the collar bone and the deltoid,
// cheek on the stock, firing elbow low, support hand under the handguard.)
function shoulderStance(THREE, rig, holder, root) {
  holder.userData.supportObstacles = null; holder.userData.oneHand = false;
  const V = (a) => new THREE.Vector3(...a);
  const W = (n) => rig.map[n].getWorldPosition(new THREE.Vector3());
  rig.group.updateMatrixWorld(true);
  const P = root.userData || {};
  if (/hand ?gun|pistol/i.test(root.name || '') && P.sight) return pistolStance(THREE, rig, holder, root);
  if ((!P.butt || P.phantomButt) && P.support) return twoGripStance(THREE, rig, holder, root);
  if (!P.butt || !P.sight || !P.support) return;
  const B = V(P.butt), S = V(P.sight);
  const T0 = performance.now(), TM = {}; let Tl = T0; const tick = (k) => { const n = performance.now(); TM[k] = Math.round(n - Tl); Tl = n; };
  // 0. bladed stance: with the butt in the right shoulder pocket a long gun's support point can lie past the left arm's
  //    reach (rifle: 62 cm ahead of the butt, the left shoulder 75 cm from it, the arm 57 cm). Shooters turn the upper
  //    body toward the firing side so the support shoulder comes forward (rifle manuals: body bladed 30-45 deg to the
  //    target line). The twist is shared out over Spine/Spine1/Spine2 and taken back at the neck so the head still
  //    faces the target; the smallest twist (5 deg steps, at most 40) that brings the support point within 95 % of
  //    the arm's length is kept.
  holder.userData.bladeDeg = 0;
  if (P.support && !P.oneHand) {
    const sp = ['Spine', 'Spine1', 'Spine2'].map((n) => rig.map[n]).filter(Boolean), nk = rig.map.Neck;
    // a second solve (the retry, or a gun switch) starts from the twisted answer of the first: if the spine still holds
    // that answer, start from the untwisted pose saved with it, so the twist is not applied twice
    const prev = holder.userData.bladeSave;
    if (prev && prev.after.every((q, i) => sp[i] && sp[i].quaternion.angleTo(q) < 1e-3)) {
      sp.forEach((b, i) => b.quaternion.copy(prev.before[i])); if (nk) nk.quaternion.copy(prev.neckBefore); rig.group.updateMatrixWorld(true);
    }
    const sq0 = sp.map((b) => b.quaternion.clone()), nq0 = nk ? nk.quaternion.clone() : null;
    const armLen = W('LeftArm').distanceTo(W('LeftForeArm')) + W('LeftForeArm').distanceTo(W('LeftHand'));
    const Sp = V(P.support).sub(B);
    const twist = (deg) => {
      sp.forEach((b, i) => b.quaternion.copy(sq0[i])); if (nk) nk.quaternion.copy(nq0); rig.group.updateMatrixWorld(true);
      const per = -deg * Math.PI / 180 / sp.length;
      for (const b of sp) { setWorldQ(THREE, b, new THREE.Quaternion().setFromAxisAngle(V([0, 1, 0]), per).multiply(b.getWorldQuaternion(new THREE.Quaternion()))); b.updateMatrixWorld(true); }
      if (nk) { setWorldQ(THREE, nk, new THREE.Quaternion().setFromAxisAngle(V([0, 1, 0]), deg * Math.PI / 180).multiply(nk.getWorldQuaternion(new THREE.Quaternion()))); }
      rig.group.updateMatrixWorld(true);
      const pocket = W('RightShoulder').lerp(W('RightArm'), 0.6).add(V([0, 0.015, 0.07]));
      return W('LeftArm').distanceTo(pocket.add(Sp)) - 0.05;   // the wrist sits ~5 cm behind the support point
    };
    let deg = 0; for (; deg < 40 && twist(deg) > 0.95 * armLen; deg += 5);
    const need = twist(deg);
    holder.userData.bladeDeg = deg;
    holder.userData.bladeSave = { before: sq0, neckBefore: nq0, after: sp.map((b) => b.quaternion.clone()), neckAfter: nk ? nk.quaternion.clone() : null };
    console.log('gun bladed stance', JSON.stringify({ twistDeg: deg, reachMm: Math.round(need * 1000), armMm: Math.round(armLen * 1000) }));
  }
  // 1. butt pad in the shoulder pocket: between the collar bone and the deltoid, on the front surface of whatever is
  //    worn there. The pad may slide over that surface (dx -3..+4 cm toward the collar bone, dy -1..+3 cm) to meet the head.
  const torso = []; rig.group.traverse((o) => { if (o.isMesh && o.visible && !/hair|hand|eye|lash|brow|teeth|tongue/i.test(o.name) && !o.userData.prosInner) torso.push(o); });
  const ray = new THREE.Raycaster();
  const base = W('RightShoulder').lerp(W('RightArm'), 0.6); base.y = W('RightArm').y + 0.015;
  // cast from inside the shoulder forward: skin, then the garment layers on it (each within 1.5 cm of the last); a
  // larger gap means something else (an arm held in front), which is not the pad's seat
  // the shoulder surface does not move while the neck and head turn, so each (dx, dy) is cast once (raycasts against
  // the skinned body are the slow part of the search)
  const surfMemo = new Map();
  const surf = (dx, dy) => { const key = Math.round(dx * 8000) + ',' + Math.round(dy * 8000), m = surfMemo.get(key); if (m) return m.clone();
    const p = base.clone().add(V([dx, dy, 0])); ray.set(p, V([0, 0, 1])); ray.far = 0.3;
    const hs = ray.intersectObjects(torso, false); let r;
    if (!hs.length) r = p.add(V([0, 0, 0.06]));
    else { let z = hs[0].point.z; for (const h of hs.slice(1)) { if (h.point.z - z > 0.015) break; z = h.point.z; } r = V([p.x, p.y, z - 0.004]); }
    surfMemo.set(key, r); return r.clone(); };
  // 2. cheek weld: neck flexes forward, bends and the head cants onto the stock until the right eye is on the sight
  //    line (manuals: stock to the shoulder, head to the stock, eye behind the sight)
  const neck = rig.map.Neck, head = rig.map.Head, eyeB = rig.map.RightEye || head;
  const eyeW = () => eyeB.getWorldPosition(new THREE.Vector3());   // pose() has already updated the neck's subtree
  const q0 = [neck.quaternion.clone(), head.quaternion.clone()];
  // x: neck flex, neck side bend, head cant (deg), pad dx, dy (cm)
  const x = [0, 0, 0, 0, 0], lim = [[-4, 22], [-14, 6], [-4, 24], [-3, 4], [-1, 3]];
  const pose = () => {
    neck.quaternion.copy(q0[0]); head.quaternion.copy(q0[1]); neck.updateMatrixWorld(true);   // only the neck's subtree moves
    const nq = neck.getWorldQuaternion(new THREE.Quaternion());
    setWorldQ(THREE, neck, new THREE.Quaternion().setFromEuler(new THREE.Euler(x[0] * Math.PI / 180, 0, x[1] * Math.PI / 180)).multiply(nq));
    const hq = head.getWorldQuaternion(new THREE.Quaternion());
    setWorldQ(THREE, head, new THREE.Quaternion().setFromAxisAngle(V([0, 0, 1]), x[2] * Math.PI / 180).multiply(hq));
  };
  const s = S.clone().sub(B);
  const miss = () => { pose(); const e = eyeW(), pk = surf(x[3] / 100, x[4] / 100);
    // level bore, straight ahead: sight line is (pk + s) + t*Z; eye's distance to it in x / y
    // the pad stays near the pocket (2 mm per cm it slides), the head does the rest (0.4 mm per 10 deg)
    return Math.hypot(e.x - (pk.x + s.x), e.y - (pk.y + s.y)) + 0.0004 * (Math.abs(x[0]) + Math.abs(x[1]) + Math.abs(x[2])) / 10
      + 0.002 * Math.abs(x[3]) + 0.001 * Math.abs(x[4]); };
  let best = miss();
  for (let step = 4; step > 0.1; step /= 2) for (let it = 0; it < 12; it++) {
    let moved = false;
    for (let k = 0; k < 5; k++) for (const d of [step, -step]) {
      const old = x[k]; x[k] = THREE.MathUtils.clamp(old + d, lim[k][0], lim[k][1]); const e = miss();
      if (e < best - 1e-7) { best = e; moved = true; } else x[k] = old;
    }
    if (!moved) break;
  }
  pose(); rig.group.updateMatrixWorld(true); tick('cheekSearch');
  const Pk = surf(x[3] / 100, x[4] / 100), E = eyeW();
  // 3. what is left is taken by a small turn of the gun about the pad (yaw, pitch within 4 deg, no cant)
  const rot = (yw, pt) => new THREE.Quaternion().setFromEuler(new THREE.Euler(-pt, yw, 0, 'YXZ'));
  const lineMiss = (q) => { const o = Pk.clone().add(s.clone().applyQuaternion(q)), d = V([0, 0, 1]).applyQuaternion(q);
    const r = E.clone().sub(o); return r.addScaledVector(d, -r.dot(d)).length(); };
  let yw = 0, pt = 0, bm = lineMiss(rot(0, 0)); const L4 = 4 * Math.PI / 180;
  for (let step = 0.02; step > 0.0002; step /= 2) for (let it = 0; it < 20; it++) {
    let moved = false;
    for (const [a, b] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
      const y2 = THREE.MathUtils.clamp(yw + a, -L4, L4), p2 = THREE.MathUtils.clamp(pt + b, -L4, L4), m = lineMiss(rot(y2, p2));
      if (m < bm - 1e-7) { bm = m; yw = y2; pt = p2; moved = true; }
    }
    if (!moved) break;
  }
  const R = rot(yw, pt);
  const Gw = new THREE.Matrix4().makeTranslation(Pk.x, Pk.y, Pk.z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(R)).multiply(new THREE.Matrix4().makeTranslation(-B.x, -B.y, -B.z));
  console.log('gun stance', JSON.stringify({ neckFlex: x[0], neckSide: x[1], headCant: x[2], padDx: x[3], padDy: x[4],
    yaw: +(yw * 180 / Math.PI).toFixed(1), pitch: +(pt * 180 / Math.PI).toFixed(1), eyeOffLineMm: +(bm * 1000).toFixed(1) })); tick('gunTurn');
  // non-penetration rule for the firing hand: the grip sits in the hand, not in the palm. The gun is placed by the web
  // point, which put the palm capsule up to 12 mm inside the grip; slide the gun (fixed in the hand's frame) straight
  // off the palm, 1 mm at a time, until palm and thumb are clear of every gun surface point (at most 25 mm).
  seatRightHand(THREE, rig, holder);
  // right hand: where the hand must be so its holder puts the gun at Gw
  const Hw = Gw.clone().multiply(holder.matrix.clone().invert());
  const hp = new THREE.Vector3(), hq = new THREE.Quaternion(), hs = new THREE.Vector3(); Hw.decompose(hp, hq, hs);
  twoBone(THREE, rig, 'Right', hp, V([-0.7, -1, -0.2]));
  setWorldQ(THREE, rig.map.RightHand, hq);
  // left hand: palm up under the support point, fingers along the bore and a little inward
  const sup = V(P.support).applyMatrix4(Gw);
  const L = rig.map.LeftHand, lw = W('LeftHand');
  const f0 = W('LeftHandMiddle1').sub(lw), s0 = W('LeftHandIndex1').sub(W('LeftHandPinky1'));
  const qL = L.getWorldQuaternion(new THREE.Quaternion()), qLi = qL.clone().invert();
  const fl = f0.applyQuaternion(qLi).normalize(), sl = s0.applyQuaternion(qLi).normalize();   // hand-local finger and knuckle axes
  // support hand as shooters hold a forend: the hand comes from the left, palm up and turned toward the gun, fingers
  // pointing forward-right across the bottom so they curl up the far (right) side, thumb along the near (left) side;
  // the knuckles sit under the right bottom edge. The contact pass then closes the fingers onto the side.
  // palm up under the front body, fingers across the bottom toward the far (right, -X) side and a little forward, index
  // side toward the muzzle; the underside height is measured from the gun's surface points at the support point.
  const gpts = gunPoints(THREE, holder, Gw);
  let yb = Infinity; for (const g of gpts) if (Math.abs(g.x - sup.x) < 0.012 && Math.abs(g.z - sup.z) < 0.02) yb = Math.min(yb, g.y);
  if (!isFinite(yb)) yb = sup.y;
  const fw = V([-0.75, 0.12, 0.45]).normalize(), sw = V([0.45, 0, 0.9]).normalize();          // wanted in the world
  const q = frameToFrame(THREE, fl, sl, fw, sw);
  const palm = W('LeftHandMiddle1').sub(lw).length();
  const palmC = V([sup.x + 0.012, yb - 0.016, sup.z]);                     // palm centre 16 mm under the bottom (hand thickness)
  const wrist = palmC.clone().addScaledVector(fw, -palm * 0.55);
  twoBone(THREE, rig, 'Left', wrist, V([0.7, -1, -0.2]));
  setWorldQ(THREE, L, q);
  // non-penetration rule for the support hand: slide it straight down (away from the underside) until palm and thumb are
  // clear of every gun point, at most 6 cm
  tick('rightPlace+gpts'); const lpBefore = handPen(THREE, rig, 'Left', gpts);
  for (let i = 0; i < 30 && handPen(THREE, rig, 'Left', gpts) > 0; i++) {
    wrist.y -= 0.002; twoBone(THREE, rig, 'Left', wrist, V([0.7, -1, -0.2])); setWorldQ(THREE, L, q);
  }
  // still inside (a forend wider than the strip measured under the support point, e.g. the rifle's magazine well): search
  // the hand's offset in all three directions (coordinate descent, 8 -> 1 mm steps, at most 5 cm each way), cost =
  // depth inside the gun + 0.08 mm per mm moved, so the hand moves only as far as it must
  if (handPen(THREE, rig, 'Left', gpts) > 0) {
    const w0 = wrist.clone(), off = [0, 0, 0];
    const place = () => { twoBone(THREE, rig, 'Left', w0.clone().add(V(off)), V([0.7, -1, -0.2])); setWorldQ(THREE, L, q); };
    const cost = () => { place(); return handPen(THREE, rig, 'Left', gpts) + 0.08 * 1000 * Math.hypot(...off); };
    let bc = cost();
    for (const st of [0.008, 0.004, 0.002, 0.001]) for (let it = 0; it < 8; it++) { let moved = false;
      for (let k = 0; k < 3; k++) for (const d of [st, -st]) { const o = off[k]; off[k] = THREE.MathUtils.clamp(o + d, -0.05, 0.05); const c = cost(); if (c < bc - 1e-6) { bc = c; moved = true; } else off[k] = o; }
      if (!moved) break; }
    place(); wrist.copy(w0.add(V(off)));
    console.log('grip support search', JSON.stringify({ offMm: off.map((v) => Math.round(v * 1000)), pen: +handPen(THREE, rig, 'Left', gpts).toFixed(1) }));
  }
  // the support thumb: if it still reaches into the side of the forend, swing it out about its base (away from the gun)
  { const t1 = rig.map.LeftHandThumb1;
    for (let k = 0; t1 && k < 12 && handPen(THREE, rig, 'Left', gpts) > 0; k++) {
      const b0 = W('LeftHandThumb1'), tip = W(rig.map.LeftHandThumb3 ? 'LeftHandThumb3' : 'LeftHandThumb2');
      let best = gpts[0], bd = Infinity; for (const p of gpts) { const d = p.distanceToSquared(tip); if (d < bd) { bd = d; best = p; } }
      const axis = tip.clone().sub(b0).cross(best.clone().sub(b0)).normalize();
      const wq = t1.getWorldQuaternion(new THREE.Quaternion()), p0 = handPen(THREE, rig, 'Left', gpts);
      let bestQ = null, bestP = p0;                        // try both ways, keep the turn that clears more
      for (const sg of [-1, 1]) {
        const q2 = new THREE.Quaternion().setFromAxisAngle(axis, sg * THREE.MathUtils.degToRad(5)).multiply(wq);
        setWorldQ(THREE, t1, q2); const pp = handPen(THREE, rig, 'Left', gpts); if (pp < bestP) { bestP = pp; bestQ = q2; }
      }
      setWorldQ(THREE, t1, bestQ || wq); if (!bestQ) break;
    }
  }
  tick('leftClear'); const lpA = handPen(THREE, rig, 'Left', gpts), segsL = handPen.last;
  console.log('grip hand penetration (mm)', JSON.stringify({ Left: [lpBefore, lpA], segsL, Right: handPen(THREE, rig, 'Right', gpts), segsR: handPen.last, palmN: (() => { const n = W('LeftHandIndex1').sub(W('LeftHandPinky1')).cross(W('LeftHandMiddle1').sub(W('LeftHand'))).normalize(); return n.toArray().map((v) => +v.toFixed(2)); })() }));
  rig.group.updateMatrixWorld(true);
  console.log('grip support', JSON.stringify({ sup: sup.toArray().map((v) => +(v * 100).toFixed(1)), yb: +(yb * 100).toFixed(1), palm: palmC.toArray().map((v) => +(v * 100).toFixed(1)), hand: W('LeftHand').toArray().map((v) => +(v * 100).toFixed(1)), mid: W('LeftHandMiddle1').toArray().map((v) => +(v * 100).toFixed(1)) }));
  // 4. no arm through the gun: the gun's surface points (placed at Gw) are tested against capsules for the upper arm
  //    and forearm (radius from the CloneX arm girth). Each arm keeps its hand where it is and swings its elbow about
  //    the shoulder-wrist line (the one free degree of a 2-bone arm) to the angle with the least penetration.
  const before = { Right: armPen(THREE, rig, 'Right', gpts), Left: armPen(THREE, rig, 'Left', gpts) };
  for (const [side, hand, hqw] of [['Right', rig.map.RightHand, hq], ['Left', L, q]]) clearArm(THREE, rig, side, gpts, () => setWorldQ(THREE, hand, hqw));
  const after = { Right: armPen(THREE, rig, 'Right', gpts), Left: armPen(THREE, rig, 'Left', gpts) };
  console.log('gun arm clearance (mm, deepest point inside the arm)', JSON.stringify({ before, after })); tick('armClear');
  console.log('gun stance stages (ms)', JSON.stringify(TM), 'total', Math.round(performance.now() - T0));
  rig.group.updateMatrixWorld(true);
  const spineHold = holder.userData.bladeDeg ? ['Spine', 'Spine1', 'Spine2'].filter((n) => rig.map[n]).map((n) => [n, rig.map[n].getWorldQuaternion(new THREE.Quaternion())]) : [];
  return [...spineHold, ['Neck', neck.getWorldQuaternion(new THREE.Quaternion())], ['Head', head.getWorldQuaternion(new THREE.Quaternion())], ['RightHand', hq.clone()], ['LeftHand', q.clone()]];
}
// non-penetration rule for the firing hand (shared by every stance): the grip sits in the hand, not in the palm. The
// gun is placed by the web point, which can put the palm capsule up to 12 mm inside the grip; the gun (fixed in the
// hand's frame) is moved to the offset with no palm or thumb point inside its volume and the palm on its surface.
function seatRightHand(THREE, rig, holder) {
  const W = (n) => rig.map[n].getWorldPosition(new THREE.Vector3());
  rig.group.updateMatrixWorld(true);

    const hand = rig.map.RightHand, rp0 = handPen(THREE, rig, 'Right', gunPoints(THREE, holder, holder.matrixWorld, 0.006));
    // search the gun's offset in the hand for the fewest hand points inside the gun's VOLUME (palm and thumb; palmar
    // normal 0..40 mm, along the grip and the bore -20..20 mm), then the smallest move
    holder.updateMatrixWorld(true);
    const inside = holder.userData.inside || (holder.userData.inside = gunVolume(THREE, holder, holder.getWorldPosition(new THREE.Vector3())));
    // roll first: in a power grip the fingers curl round the grip in the plane square to its axis, so the palm faces the
    // grip's side (Napier 1956). Measured on the Schrodinger: the palm faced 45 deg down and the middle finger, flexed
    // 90 deg at the MCP, went as much down as across, into the lower grip. The gun is turned about its own bore axis
    // through the palm until the palm's normal points across it (gun +X); the stance keeps the gun level and turns
    // the hand instead (the hand is solved from the gun frame).
    let rollDeg = 0;
    { const pc0 = W('RightHand').lerp(W('RightHandMiddle1'), 0.5);
      const np = W('RightHandIndex1').sub(W('RightHandPinky1')).cross(W('RightHandMiddle1').sub(W('RightHand'))).normalize();
      const gc = new THREE.Vector3(0, -0.04, 0).applyMatrix4(holder.matrixWorld); if (np.dot(gc.sub(pc0)) < 0) np.negate();
      const nl = np.clone().transformDirection(holder.matrixWorld.clone().invert());
      const phi = Math.max(-0.7, Math.min(0.7, Math.atan2(nl.y, nl.x))); rollDeg = Math.round(phi * 180 / Math.PI);
      const zw = new THREE.Vector3(0, 0, 1).transformDirection(holder.matrixWorld).normalize();
      const Mr = new THREE.Matrix4().makeTranslation(pc0.x, pc0.y, pc0.z).multiply(new THREE.Matrix4().makeRotationAxis(zw, phi)).multiply(new THREE.Matrix4().makeTranslation(-pc0.x, -pc0.y, -pc0.z)).multiply(holder.matrixWorld);
      holder.matrix.copy(hand.matrixWorld.clone().invert().multiply(Mr)); holder.matrix.decompose(holder.position, holder.quaternion, holder.scale); holder.updateMatrixWorld(true);
      if (window.__gripDbg) console.log('grip right roll', JSON.stringify({ palmNormalGun: nl.toArray().map((v) => +v.toFixed(2)), rollDeg })); }
    const n = W('RightHandIndex1').sub(W('RightHandPinky1')).cross(W('RightHandMiddle1').sub(W('RightHand'))).normalize();
    if (n.dot(W('RightHandMiddle2').sub(W('RightHandMiddle1'))) < 0) n.negate();
    const u = W('RightHandIndex1').sub(W('RightHandPinky1')).normalize(), f = new THREE.Vector3().crossVectors(n, u).normalize();
    // palm only: the thumb is posed after seating (grasp synthesis starts with the digits open and closes them onto the
    // object, Turpin et al. 2022 Grasp'D A.2), so its rest pose must not push the grip out of the palm
    // ... but the thumb's base (its CMC end, the thenar) is fixed in the palm and rotating the thumb cannot move it: its
    // first two rings count with the palm (seated without them it sat 1-2 mm inside the receiver's side: strict 3/585)
    const hAll = handSamples(THREE, rig, 'Right'), hs = hAll.slice(0, 3 * 5 * 9).concat(hAll.slice(3 * 5 * 9, 3 * 5 * 9 + 2 * 9));
    const d = new THREE.Vector3(), t = new THREE.Vector3();
    const count = (off) => { let k = 0; for (const p of hs) if (inside(t.copy(p).sub(off))) k++; return k; };
    const c0 = count(d);
    // strict rule: no hand point inside the gun at all; among those offsets, the one where the palm meets the grip
    // (smallest gap between the palm surface and the gun surface), then the smallest move. Coarse 5 mm, then 1 mm.
    const pc = W('RightHand').lerp(W('RightHandMiddle1'), 0.5);
    const gp = gunPoints(THREE, holder, holder.matrixWorld, 0.003).filter((q) => q.distanceTo(pc) < 0.11);
    const palm = handSamples(THREE, rig, 'Right').slice(0, 3 * 5 * 9);
    const CS = 0.005, hash = new Map(), key = (x, y, z) => x + ',' + y + ',' + z;
    for (const q of gp) { const k = key(Math.floor(q.x / CS), Math.floor(q.y / CS), Math.floor(q.z / CS)); const a = hash.get(k); a ? a.push(q) : hash.set(k, [q]); }
    const gap = (off) => { let g = 0.015 * 0.015; for (const p of palm) { t.copy(p).sub(off); const i = Math.floor(t.x / CS), j = Math.floor(t.y / CS), k = Math.floor(t.z / CS);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (let dk = -1; dk <= 1; dk++) { const a = hash.get(key(i + di, j + dj, k + dk)); if (a) for (const q of a) { const e = t.distanceToSquared(q); if (e < g) g = e; } } }
      return Math.sqrt(g); };
    // the trigger must stay within the trigger finger's reach: the distal pad lies about 45-55 mm from the index MCP
    // with the finger flexed into the guard (CloneX phalanges 26/17/15 mm). Past 50 mm the placement is penalised.
    let trigObj = null; holder.traverse((o) => { if (!trigObj && o.userData && o.userData.trigger) trigObj = o; });
    const Tw = trigObj ? new THREE.Vector3(...trigObj.userData.trigger).applyMatrix4(trigObj.matrixWorld) : null, I1 = W('RightHandIndex1');
    const reachPen = (off) => Tw ? Math.max(0, Tw.clone().add(off).distanceTo(I1) - 0.05) * 1000 * 3 : 0;
    // finger room: a power grip wraps the front strap, so the MCP joints of the middle, ring and little fingers sit just
    // ahead of the strap's right edge (joint centre about one finger radius, 9 mm, in front of it; Napier power grip, and
    // the GraspIt pre-grasp: the object lies in the palm with the finger bases at its edge). Seated behind the strap
    // (measured: middle MCP 11 mm behind it) the fingers can only run along the gun's side and meet the block ahead of
    // the finger window. The strap's front edge zF(y) is read from the gun's volume once, in the gun's own frame, 8 mm
    // inside its right face.
    const hInv = holder.matrixWorld.clone().invert(), hM = holder.matrixWorld, lp = new THREE.Vector3();
    const solidL = (x, y, z) => inside(lp.set(x, y, z).applyMatrix4(hM));
    let halfX = 0.012; for (let x = 0.0; x <= 0.05; x += 0.001) { let any = false; for (let z = -0.1; z <= 0.05 && !any; z += 0.004) if (solidL(-x, -0.045, z)) any = true; if (any) halfX = x; }
    const xs = -(halfX - 0.008), zF = new Map();
    for (let yi = -120; yi <= 0; yi += 2) { const y = yi / 1000; let prev = false, edge = null;
      for (let zi = -60; zi <= 90; zi++) { const sol = solidL(xs, y, zi / 1000);
        if (prev && !sol) { let run = 0; while (run < 10 && !solidL(xs, y, (zi + run) / 1000)) run++; if (run >= 10) { edge = zi / 1000; break; } }
        prev = sol; }
      if (edge !== null) zF.set(yi, edge); }
    const MCPS = ['Middle1', 'Ring1', 'Pinky1'].map((k) => W('RightHand' + k)); const topY = Math.max(...zF.keys()) / 1000;
    const roomPen = (off) => { let e = 0; for (const m of MCPS) { const q = t.copy(m).sub(off).applyMatrix4(hInv); const yi = 2 * Math.round(q.y * 500); const z = zF.get(yi);
      if (z !== undefined) e += Math.abs(q.z - (z + 0.009)) * 1000 * 2; else e += 30;
      // the middle finger runs under the top of the finger window (the index alone lies above it, on the trigger)
      if (m === MCPS[0] && q.y > topY - 0.010) e += (q.y - (topY - 0.010)) * 1000 * 3; } return e; };
    const score = (off) => { const k = count(off); return k > 0 ? 1e3 + k : gap(off) * 1000 + off.length() * 1000 * 0.1 + reachPen(off) + roomPen(off); };
    let best = new THREE.Vector3(), bc = score(best);
    const scan = (c, R, h) => { for (let a = -R; a <= R + 1e-9; a += h) for (let b = -R; b <= R + 1e-9; b += h) for (let e = -R; e <= R + 1e-9; e += h) {
      d.copy(c).addScaledVector(n, a).addScaledVector(u, b).addScaledVector(f, e);
      const sc = score(d); if (sc < bc - 1e-9) { bc = sc; best = d.clone(); } } };
    scan(new THREE.Vector3(), 0.04, 0.005); scan(best.clone(), 0.004, 0.002);
    const gapMm = +(gap(best) * 1000).toFixed(1);
    console.log('grip trigger reach (mm)', Tw ? Math.round(Tw.clone().add(best).distanceTo(I1) * 1000) : null);
    console.log('grip right finger room', JSON.stringify({ halfXmm: Math.round(halfX * 1000), strapRows: zF.size, windowYmm: [Math.min(...zF.keys()), Math.max(...zF.keys())], before: +roomPen(new THREE.Vector3()).toFixed(1), after: +roomPen(best).toFixed(1) }));
    console.log('grip right volume', JSON.stringify({ voxFilled: inside.filled, palmPtsInsideBefore: c0, after: count(best), of: hs.length, palmGapMm: gapMm, moveMm: best.toArray().map((x) => +(x * 1000).toFixed(1)) }));
    const i = Math.round(best.length() * 1000);
    const Mw = new THREE.Matrix4().makeTranslation(best.x, best.y, best.z).multiply(holder.matrixWorld);
    holder.matrix.copy(hand.matrixWorld.clone().invert().multiply(Mw)); holder.matrix.decompose(holder.position, holder.quaternion, holder.scale);
    holder.updateMatrixWorld(true);
    console.log('grip right palm (mm)', JSON.stringify({ before: rp0, after: handPen(THREE, rig, 'Right', gunPoints(THREE, holder, holder.matrixWorld, 0.006)), slidMm: i }));
}
// right-hand capsules (wrist->knuckles, thumb, finger segments) for hand-to-hand contact: the support hand of a pistol
// grip wraps the firing hand, so it must not pass through it. Returns { pen(p) -> depth (m) of p inside, pts }.
function handCapsules(THREE, rig, side) {
  rig.group.updateMatrixWorld(true);
  const W = (n) => rig.map[side + n] && rig.map[side + n].getWorldPosition(new THREE.Vector3());
  const segs = [['Hand', 'HandMiddle1', 0.015], ['Hand', 'HandIndex1', 0.013], ['Hand', 'HandPinky1', 0.013], ['HandThumb1', 'HandThumb2', 0.009], ['HandThumb2', 'HandThumb3', 0.008]];
  for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) { segs.push([`Hand${f}1`, `Hand${f}2`, 0.0085], [`Hand${f}2`, `Hand${f}3`, 0.008]);
    segs.push([`Hand${f}3`, `Hand${f}3`, 0.008]); }
  const caps = []; for (const [a, b, r] of segs) { const A = W(a), B = W(b); if (A && B) caps.push([new THREE.Line3(A, B), r]); }
  const c = new THREE.Vector3();
  const pen = (p) => { let d = 0; for (const [l, r] of caps) { l.closestPointToPoint(p, true, c); d = Math.max(d, r - c.distanceTo(p)); } return d; };
  return { pen, caps };
}
// Handgun: two-handed Isosceles (Westmoreland 1989: 78.6 % of officers end in it under stress; TC 3-23.35): both
// arms pushed out almost straight (elbows a little unlocked), the gun on the line of the right (dominant) eye at eye
// height, head upright (the gun comes to the eye, not the eye to the gun). Support hand in the thumbs-forward grip:
// its palm fills the open left side of the grip, its fingers wrap over the firing hand's fingers under the trigger
// guard, its thumb lies forward along the frame. Solved as: gun frame -> firing hand (seated, 2-bone IK) -> support
// hand searched as a rigid body against the gun AND the firing hand -> its fingers closed onto both (wrapFingers).
function pistolStance(THREE, rig, holder, root) {
  holder.userData.oneHand = false;
  const V = (a) => new THREE.Vector3(...a);
  const W = (n) => rig.map[n].getWorldPosition(new THREE.Vector3());
  const T0 = performance.now(), TM = {}; let Tl = T0; const tick = (k) => { const n = performance.now(); TM[k] = Math.round(n - Tl); Tl = n; };
  rig.group.updateMatrixWorld(true);
  const P = root.userData || {};
  const neck = rig.map.Neck, head = rig.map.Head;
  seatRightHand(THREE, rig, holder); tick('seat');
  // 1. gun frame: level bore straight ahead, sight point on the right eye's horizontal line 2 cm under the eye (the
  //    eye looks along the sights), x on the eye. Distance: the firing wrist at 93 % of the arm's reach from the
  //    shoulder (elbow slightly unlocked), found by bisection along the bore.
  const eye = W(rig.map.RightEye ? 'RightEye' : 'Head'), sh = W('RightArm');
  const sight = V(P.sight);
  const reach = W('RightForeArm').distanceTo(sh) + W('RightHand').distanceTo(W('RightForeArm'));
  const hp = new THREE.Vector3(), hq = new THREE.Quaternion(), hsc = new THREE.Vector3();
  const frameAt = (z) => new THREE.Matrix4().makeTranslation(eye.x - sight.x, eye.y - 0.02 - sight.y, z);
  const handAt = (G) => { G.clone().multiply(holder.matrix.clone().invert()).decompose(hp, hq, hsc); return hp.clone(); };
  let lo = sh.z, hi = sh.z + 1.2;
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (handAt(frameAt(m)).distanceTo(sh) > reach * 0.93) hi = m; else lo = m; }
  const Gw = frameAt(lo); handAt(Gw);
  twoBone(THREE, rig, 'Right', hp, V([-0.5, -1, 0.1]));
  setWorldQ(THREE, rig.map.RightHand, hq);
  rig.group.updateMatrixWorld(true); tick('rightArm');
  // 2. support hand, nominal: palm on the grip's left side, outside the firing hand's fingers
  const gpts = gunPoints(THREE, holder, Gw, 0.003);
  const gB = V(P.grip_bottom || [0, -0.1, 0]).applyMatrix4(Gw), gT = V(P.grip_web || [0, 0, 0]).applyMatrix4(Gw);
  const axis = gT.clone().sub(gB).normalize();
  const C = gB.clone().lerp(gT, 0.45);
  let halfW = 0.012; for (const g of gpts) if (Math.abs(g.y - C.y) < 0.008 && Math.abs(g.z - C.z) < 0.03) halfW = Math.max(halfW, g.x - C.x);
  const L = rig.map.LeftHand, lw = W('LeftHand');
  const f0 = W('LeftHandMiddle1').sub(lw), s0 = W('LeftHandIndex1').sub(W('LeftHandPinky1'));
  const qL = L.getWorldQuaternion(new THREE.Quaternion()), qLi = qL.clone().invert();
  const fl = f0.applyQuaternion(qLi).normalize(), sl = s0.applyQuaternion(qLi).normalize();
  // metacarpals forward-down about 40 deg and a little round to the right; knuckle line (pinky -> index) up the
  // front of the grip; back of the hand out to the left (s x f = +X)
  const fw = V([-0.2, -0.6, 0.78]).normalize(), sw = V([1, 0, 0]).cross(fw).normalize();
  const q = frameToFrame(THREE, fl, sl, fw, sw);
  const palm = W('LeftHandMiddle1').sub(lw).length();
  const palmC = C.clone().add(V([halfW + 0.018 + 0.015, 0, 0.005]));   // grip side + firing fingers + half the palm
  const wrist = palmC.clone().addScaledVector(fw, -palm * 0.5), wrist0 = wrist.clone(), q0L = q.clone();
  const pole = V([0.5, -1, 0.1]);
  const place = () => { twoBone(THREE, rig, 'Left', wrist, pole); setWorldQ(THREE, L, q); };
  const apply = (o, a) => { const Rb = new THREE.Quaternion().setFromAxisAngle(V([1, 0, 0]), a);
    wrist.copy(wrist0).sub(palmC).applyQuaternion(Rb).add(palmC).add(o); q.copy(q0L).premultiply(Rb); place(); };
  place();
  // 3. rigid search: no palm / thumb point inside the gun's volume or the firing hand, then the palm closest to
  //    either surface (it rests on the grip and the firing fingers), then the smallest move. Turn about X (pitch of the
  //    support hand) -20..20 deg.
  rig.group.updateMatrixWorld(true); holder.updateMatrixWorld(true);
  const inside = holder.userData.inside || (holder.userData.inside = gunVolume(THREE, holder, holder.getWorldPosition(new THREE.Vector3())));
  const RH = handCapsules(THREE, rig, 'Right');
  const hsAll = handSamples(THREE, rig, 'Left'), hsPT = hsAll.slice(0, 5 * 5 * 9), hsPalm = hsAll.slice(0, 3 * 5 * 9);
  const surf = gpts.filter((g) => g.distanceToSquared(C) < 0.1 * 0.1).concat(handSamples(THREE, rig, 'Right'));
  const CS = 0.005, hash = new Map(), key = (x, y, z) => x + ',' + y + ',' + z;
  for (const g of surf) { const k = key(Math.floor(g.x / CS), Math.floor(g.y / CS), Math.floor(g.z / CS)); const a = hash.get(k); a ? a.push(g) : hash.set(k, [g]); }
  const t = new THREE.Vector3(), Rq = new THREE.Quaternion(), X = V([1, 0, 0]);
  const xf = (p, off, ang) => t.copy(p).sub(palmC).applyQuaternion(Rq.setFromAxisAngle(X, ang)).add(palmC).add(off);
  const gapOf = (off, ang) => { let g = 0.02 * 0.02; for (const p of hsPalm) { xf(p, off, ang); const i = Math.floor(t.x / CS), j = Math.floor(t.y / CS), k = Math.floor(t.z / CS);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (let dk = -1; dk <= 1; dk++) { const a = hash.get(key(i + di, j + dj, k + dk)); if (a) for (const q2 of a) { const e = t.distanceToSquared(q2); if (e < g) g = e; } } }
    return Math.sqrt(g); };
  const score = (off, ang) => { let k = 0; for (const p of hsPT) { xf(p, off, ang); if (inside(t) || RH.pen(t) > 0.001) k++; }
    return k > 0 ? 1e3 + k : gapOf(off, ang) * 1000 + off.length() * 100 + Math.abs(ang) * 2; };
  let bo = new THREE.Vector3(), ba = 0, bs = score(bo, 0);
  const scan = (c, ca, R, h, A, ha) => { for (let a = -A; a <= A + 1e-9; a += ha) for (let x = -R; x <= R + 1e-9; x += h) for (let y = -R; y <= R + 1e-9; y += h) for (let z = -R; z <= R + 1e-9; z += h) {
    const o = V([c.x + x, c.y + y, c.z + z]); if (o.x < -0.015) continue; const sc = score(o, ca + a); if (sc < bs - 1e-9) { bs = sc; bo = o; ba = ca + a; } } };
  scan(V([0.01, 0, 0]), 0, 0.03, 0.01, 20 * Math.PI / 180, 10 * Math.PI / 180);
  scan(bo.clone(), ba, 0.006, 0.002, 0, 1);
  apply(bo, ba); tick('leftSearch');
  // 4. arms clear of the gun (elbow swing about the shoulder-wrist line)
  const near = (o) => gpts.filter((g) => g.distanceToSquared(o) < 0.5 * 0.5);
  clearArm(THREE, rig, 'Right', near(sh), () => setWorldQ(THREE, rig.map.RightHand, hq));
  clearArm(THREE, rig, 'Left', near(W('LeftArm')), () => setWorldQ(THREE, L, q));
  rig.group.updateMatrixWorld(true); tick('arms');
  holder.userData.supportObstacles = () => handSamples(THREE, rig, 'Right');   // wrapFingers closes the support fingers onto the firing hand too
  console.log('gun pistol stance', JSON.stringify({ eyeCm: eye.toArray().map((v) => +(v * 100).toFixed(1)), sightCm: sight.clone().applyMatrix4(Gw).toArray().map((v) => +(v * 100).toFixed(1)), handCm: W('RightHand').toArray().map((v) => +(v * 100).toFixed(1)), webCm: V([0, 0, 0]).applyMatrix4(Gw).toArray().map((v) => +(v * 100).toFixed(1)),
    wristReachPct: Math.round(hp.distanceTo(sh) / reach * 100), gripHalfWmm: +(halfW * 1000).toFixed(1),
    support: { insidePts: bs >= 1e3 ? bs - 1e3 : 0, palmGapMm: bs < 1e3 ? +(gapOf(bo, ba) * 1000).toFixed(1) : null, moveMm: bo.toArray().map((v) => Math.round(v * 1000)), pitchDeg: Math.round(ba * 180 / Math.PI) },
    arm: { Right: armPen(THREE, rig, 'Right', near(sh)), Left: armPen(THREE, rig, 'Left', near(W('LeftArm'))) }, stagesMs: TM }));
  return [['Neck', neck.getWorldQuaternion(new THREE.Quaternion())], ['Head', head.getWorldQuaternion(new THREE.Quaternion())], ['RightHand', hq.clone()], ['LeftHand', q.clone()]];
}
// Heavy weapon with two pistol-type grips and no stock (the launcher): it is not shouldered. It is carried level at
// chest height in front of the body, the right hand on the rear grip, the left hand round the front grip from the
// gun's left side like a second pistol grip (back of the hand out, fingers round the front of the grip, index on top),
// as heavy-weapon handling manuals show for a forward vertical grip. The fingers are closed afterwards by wrapFingers.
function twoGripStance(THREE, rig, holder, root) {
  holder.userData.supportObstacles = null;
  const T0 = performance.now(), TM = {}; let Tl = T0; const tick = (k) => { const n = performance.now(); TM[k] = Math.round(n - Tl); Tl = n; };
  const V = (a) => new THREE.Vector3(...a);
  const W = (n) => rig.map[n].getWorldPosition(new THREE.Vector3());
  rig.group.updateMatrixWorld(true);
  const P = root.userData || {};
  const neck = rig.map.Neck, head = rig.map.Head;
  // 1. the gun frame: rear grip web 20 cm under the right shoulder, 33 cm in front of it, a little toward the middle;
  //    bore level and straight ahead (gun +Z = world +Z, gun Y up, gun X = the body's left)
  //    The exact spot is searched (sideways 35..85 % of the shoulder's offset, 30..40 cm forward, 17..23 cm down) for
  //    the least right-arm penetration (the firing arm runs along the gun's right side), then nearest the nominal spot.
  seatRightHand(THREE, rig, holder); tick('seat');
  const sh = W('RightArm');
  const hp = new THREE.Vector3(), hq = new THREE.Quaternion(), hsc = new THREE.Vector3();
  const placeR = (w) => { const G = new THREE.Matrix4().makeTranslation(w.x, w.y, w.z);
    G.clone().multiply(holder.matrix.clone().invert()).decompose(hp, hq, hsc);
    twoBone(THREE, rig, 'Right', hp, V([-0.7, -1, -0.2])); setWorldQ(THREE, rig.map.RightHand, hq); return G; };
  // the gun frame is a pure translation, so its points are made once and shifted; only points within reach of the
  // right arm are tested; candidates go nearest-first and the first with no penetration ends the search
  const w0 = V([sh.x * 0.55, sh.y - 0.2, sh.z + 0.33]), g0 = gunPoints(THREE, holder, new THREE.Matrix4().makeTranslation(w0.x, w0.y, w0.z), 0.006)
    .filter((g) => g.distanceToSquared(sh) < 0.75 * 0.75);
  const cand = [];
  for (const fx of [0.35, 0.45, 0.55, 0.65, 0.75, 0.85]) for (const dz of [0.30, 0.33, 0.36, 0.40]) for (const dy of [0.17, 0.2, 0.23]) {
    const w = V([sh.x * fx, sh.y - dy, sh.z + dz]); cand.push([w.distanceTo(w0), w]); }
  cand.sort((a, b) => a[0] - b[0]);
  let web = null, bestArm = Infinity; const sh3 = new THREE.Vector3();
  for (const [dist, w] of cand.slice(0, 24)) {                       // the 24 nearest spots (within about 5 cm)
    placeR(w); sh3.subVectors(w, w0); const pts = g0.map((g) => g.clone().add(sh3));
    const pen = armPen(THREE, rig, 'Right', pts), cost = pen + dist * 5;      // mm, plus 5 mm per metre of move
    if (cost < bestArm - 1e-6) { bestArm = cost; web = w; }
    if (pen <= 0) break;
  }
  // one-handed (the launcher, user direction 2026-12-27): the firing arm raised straight out in front at shoulder
  // height, the hand upright on the rear grip, the bore level. The grip goes on the shoulder's forward line as far out
  // as the arm reaches with the elbow just short of locked (the reach error stays under 6 mm), a little in toward the
  // middle so the hand sits in front of the shoulder rather than outside it
  if (P.oneHand) {
    const hand = rig.map.RightHand, reachErr = (w) => { placeR(w); rig.group.updateMatrixWorld(true);
      const hw = new THREE.Vector3(); hand.getWorldPosition(hw); return hw.distanceTo(hp); };
    // the elbow bend is steep near full reach (2 cm short of straight is already 40 deg), so the reach is found by
    // bisection to 2 mm short of the arm's limit; that leaves the elbow about 10-15 deg off straight
    const at = (dz) => V([sh.x - Math.sign(sh.x || 1) * 0.03, sh.y - 0.02, sh.z + dz]);
    let lo = 0.30, hi = 0.75;
    if (reachErr(at(lo)) < 0.002) { for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; if (reachErr(at(m)) < 0.002) lo = m; else hi = m; }
      web = at(lo - 0.004); sh3.subVectors(web, w0); }
  }
  const Gw = placeR(web); tick('webSearch');
  // one-handed carry (the launcher): the right hand alone on the rear grip, as found above; the left arm hangs
  // relaxed at the side (wrist beside the hip, elbow a little back and out), swung clear of the gun if it touches it
  holder.userData.oneHand = !!P.oneHand;
  if (P.oneHand) {
    const shL = W('LeftArm'), gNear = gunPoints(THREE, holder, Gw).filter((g) => g.distanceToSquared(shL) < 0.8 * 0.8);
    twoBone(THREE, rig, 'Left', V([shL.x + 0.06, shL.y - 0.5, shL.z + 0.04]), V([0.3, 0, -1]));
    rig.group.updateMatrixWorld(true);
    clearArm(THREE, rig, 'Left', gNear, () => {});
    clearArm(THREE, rig, 'Right', g0.map((g) => g.clone().add(sh3.subVectors(web, w0))), () => setWorldQ(THREE, rig.map.RightHand, hq));
    rig.group.updateMatrixWorld(true);
    console.log('gun one-hand stance', JSON.stringify({ web: web.toArray().map((v) => +(v * 100).toFixed(1)),
      arm: { Right: armPen(THREE, rig, 'Right', g0.map((g) => g.clone().add(sh3))), Left: armPen(THREE, rig, 'Left', gNear) }, stagesMs: TM }));
    return [['Neck', neck.getWorldQuaternion(new THREE.Quaternion())], ['Head', head.getWorldQuaternion(new THREE.Quaternion())], ['RightHand', hq.clone()],
      ['LeftHand', rig.map.LeftHand.getWorldQuaternion(new THREE.Quaternion())]];
  }
  // 3. the front grip, measured from the gun's surface: its centre line through two slabs above and below the
  //    support point, and its half width toward the left hand
  const gpts = gunPoints(THREE, holder, Gw);
  const sup = V(P.support).applyMatrix4(Gw);
  const slab = (dy) => { const c = new THREE.Vector3(); let n = 0, wx = 0;
    for (const g of gpts) if (Math.abs(g.y - (sup.y + dy)) < 0.006 && Math.abs(g.z - sup.z) < 0.035 && Math.abs(g.x - sup.x) < 0.035) { c.add(g); n++; }
    if (!n) return null; c.divideScalar(n);
    for (const g of gpts) if (Math.abs(g.y - (sup.y + dy)) < 0.006 && Math.abs(g.z - c.z) < 0.035 && Math.abs(g.x - c.x) < 0.035) wx = Math.max(wx, g.x - c.x);
    return { c, wx }; };
  const top = slab(0.012) || { c: sup.clone(), wx: 0.015 }, bot = slab(-0.025) || { c: sup.clone().add(V([0, -0.037, 0])), wx: 0.015 };
  const axis = top.c.clone().sub(bot.c).normalize();                // up along the grip (it may lean forward)
  const C = top.c.clone().lerp(bot.c, 0.33), halfW = Math.max(top.wx, bot.wx, 0.008);
  // 4. left hand frame: knuckle line (pinky -> index) up the grip, metacarpals forward and a little round to the right
  const L = rig.map.LeftHand, lw = W('LeftHand');
  const f0 = W('LeftHandMiddle1').sub(lw), s0 = W('LeftHandIndex1').sub(W('LeftHandPinky1'));
  const qL = L.getWorldQuaternion(new THREE.Quaternion()), qLi = qL.clone().invert();
  const fl = f0.applyQuaternion(qLi).normalize(), sl = s0.applyQuaternion(qLi).normalize();
  const fw0 = V([-0.3, 0, 1]); const fw = fw0.addScaledVector(axis, -fw0.dot(axis)).normalize();
  const q = frameToFrame(THREE, fl, sl, fw, axis);
  const palm = W('LeftHandMiddle1').sub(lw).length();
  // palm surface on the grip's left face (16 mm: half the CloneX palm thickness), palm centre a little behind the grip
  const palmC = C.clone().add(V([halfW + 0.016, 0, -0.006]));
  const wrist = palmC.clone().addScaledVector(fw, -palm * 0.5);
  const pole = V([0.8, -1, -0.3]);
  const place = () => { twoBone(THREE, rig, 'Left', wrist, pole); setWorldQ(THREE, L, q); };
  place();
  tick('gripMeasure'); const lp0 = handPen(THREE, rig, 'Left', gpts);
  // non-penetration with contact: the hand is moved as a rigid body (offset -2..5 cm out, +-3 cm up and fore-aft, turn
  // -20..20 deg about the grip) and the pose kept is the one with no palm or thumb point inside the gun's volume and the
  // smallest gap between palm and gun surface (the palm rests on the grip), then the smallest move. Coarse, then fine.
  rig.group.updateMatrixWorld(true); holder.updateMatrixWorld(true);
  const inside = holder.userData.inside || (holder.userData.inside = gunVolume(THREE, holder, holder.getWorldPosition(new THREE.Vector3())));
  const hsAll = handSamples(THREE, rig, 'Left'), hsPT = hsAll.slice(0, 5 * 5 * 9), hsPalm = hsAll.slice(0, 3 * 5 * 9);
  const CS = 0.005, hash = new Map(), key = (x, y, z) => x + ',' + y + ',' + z;
  for (const g of gpts) if (g.distanceToSquared(C) < 0.12 * 0.12) { const k = key(Math.floor(g.x / CS), Math.floor(g.y / CS), Math.floor(g.z / CS)); const a = hash.get(k); a ? a.push(g) : hash.set(k, [g]); }
  const t = new THREE.Vector3(), Rq = new THREE.Quaternion();
  const xf = (p, off, ang) => t.copy(p).sub(palmC).applyQuaternion(Rq.setFromAxisAngle(axis, ang)).add(palmC).add(off);
  const gapOf = (off, ang) => { let g = 0.02 * 0.02; for (const p of hsPalm) { xf(p, off, ang); const i = Math.floor(t.x / CS), j = Math.floor(t.y / CS), k = Math.floor(t.z / CS);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (let dk = -1; dk <= 1; dk++) { const a = hash.get(key(i + di, j + dj, k + dk)); if (a) for (const q2 of a) { const e = t.distanceToSquared(q2); if (e < g) g = e; } } }
    return Math.sqrt(g); };
  const score = (off, ang) => { let k = 0; for (const p of hsPT) if (inside(xf(p, off, ang))) k++;
    return k > 0 ? 1e3 + k : gapOf(off, ang) * 1000 + off.length() * 100 + Math.abs(ang) * 2; };
  let bo = new THREE.Vector3(), ba = 0, bs = score(bo, 0); const cands = [];
  const scan = (c, ca, R, h, A, ha) => { for (let a = -A; a <= A + 1e-9; a += ha) for (let x = -R; x <= R + 1e-9; x += h) for (let y = -R; y <= R + 1e-9; y += h) for (let z = -R; z <= R + 1e-9; z += h) {
    const o = V([c.x + x, c.y + y, c.z + z]); if (o.x < -0.02 || o.x > 0.05) continue; const sc = score(o, ca + a);
    if (sc < 1e3) cands.push([sc, o, ca + a]); if (sc < bs - 1e-9) { bs = sc; bo = o; ba = ca + a; } } };
  scan(V([0.015, 0, 0]), 0, 0.03, 0.01, 20 * Math.PI / 180, 10 * Math.PI / 180);
  // the arm must not pass through the gun either: the 12 best clear hand poses are tried with the real arm (2-bone IK
  // and the elbow swing), and the one with the least arm penetration (anything under 3 mm counts as clear) is kept
  const wrist0 = wrist.clone(), q0L = q.clone();
  // only the gun points the left arm can touch: within the arm's length of the point between shoulder and grip
  const lsh = W('LeftArm'), mid = lsh.clone().lerp(C, 0.5), rr = lsh.distanceTo(C) * 0.5 + 0.06;
  const gArm = gunPoints(THREE, holder, Gw, 0.006).filter((g) => g.distanceToSquared(mid) < rr * rr);
  const apply = (o, a) => { const Rb = new THREE.Quaternion().setFromAxisAngle(axis, a);
    wrist.copy(wrist0).sub(palmC).applyQuaternion(Rb).add(palmC).add(o); q.copy(q0L).premultiply(Rb); place(); };
  tick('leftScan'); cands.sort((u, v) => u[0] - v[0]);
  let pick = null, pickCost = Infinity; const tried = [];
  for (const [sc, o, a] of cands) {
    if (tried.length >= 12) break; if (tried.some(([o2, a2]) => o2.distanceTo(o) < 0.006 && Math.abs(a2 - a) < 0.1)) continue; tried.push([o, a]);
    apply(o, a);                                                     // IK pose as placed (the elbow swing runs once, at the end)
    const ap = armPen(THREE, rig, 'Left', gArm), cost = Math.max(0, ap - 3) * 10 + sc;
    if (cost < pickCost) { pickCost = cost; pick = [o, a, sc, ap]; }
    if (ap <= 3) break;                                              // best-scored clear pose: done
  }
  if (pick) { bo = pick[0]; ba = pick[1]; bs = pick[2]; }
  tick('leftArmTry');
  const keep = [bo.clone(), ba, bs];
  scan(bo.clone(), ba, 0.006, 0.002, 0, 1);                           // fine position, same turn
  apply(bo, ba);
  // the fine step only brings the palm onto the grip; if it costs the arm more than 2 mm, the tried pose stays
  if (pick && armPen(THREE, rig, 'Left', gArm) > pick[3] + 2) { [bo, ba, bs] = keep; apply(bo, ba); }
  { const a0 = armPen(THREE, rig, 'Left', gArm), wq = [rig.map.LeftArm, rig.map.LeftForeArm, L].map((b) => b.quaternion.clone());
    clearArm(THREE, rig, 'Left', gArm, () => setWorldQ(THREE, L, q));
    if (armPen(THREE, rig, 'Left', gArm) > a0) { [rig.map.LeftArm, rig.map.LeftForeArm, L].forEach((b, i) => b.quaternion.copy(wq[i])); rig.group.updateMatrixWorld(true); } }
  const leftSearch = { insidePts: bs >= 1e3 ? bs - 1e3 : 0, palmGapMm: bs < 1e3 ? +(gapOf(bo, ba) * 1000).toFixed(1) : null, moveMm: bo.toArray().map((v) => Math.round(v * 1000)), turnDeg: Math.round(ba * 180 / Math.PI), armTriedMm: pick ? +pick[3].toFixed(1) : null };
  // no arm through the gun (each arm swings its elbow about the shoulder-wrist line)
  clearArm(THREE, rig, 'Right', g0.map((g) => g.clone().add(sh3.subVectors(web, w0))), () => setWorldQ(THREE, rig.map.RightHand, hq));
  rig.group.updateMatrixWorld(true);
  console.log('gun two-grip stance', JSON.stringify({ web: web.toArray().map((v) => +(v * 100).toFixed(1)), gripAxis: axis.toArray().map((v) => +v.toFixed(2)),
    gripHalfWmm: +(halfW * 1000).toFixed(1), leftPen: [lp0, handPen(THREE, rig, 'Left', gArm)], leftSearch,
    arm: { Right: armPen(THREE, rig, 'Right', g0.map((g) => g.clone().add(sh3))), Left: armPen(THREE, rig, 'Left', gArm) } })); tick('finish'); console.log('gun two-grip stages (ms)', JSON.stringify(TM));
  return [['Neck', neck.getWorldQuaternion(new THREE.Quaternion())], ['Head', head.getWorldQuaternion(new THREE.Quaternion())], ['RightHand', hq.clone()], ['LeftHand', q.clone()]];
}
// gun surface points in the world for a holder placed at Gw. Vertices alone miss large flat faces (a 10 cm flat
// underside has only its 4 corners), which let hands and arms sink into them unseen, so every triangle is also sampled
// over its area at about one point per 4 x 4 mm (deterministic, low-discrepancy barycentric points).
// The points are sampled once per gun and spacing in the holder's own frame (a flat Float32Array) and only transformed
// on each call: the stance solve asks for them five or six times, and re-sampling 300-400 k points each time cost
// seconds and enough garbage to crash a tab.
const GUN_PTS = new WeakMap();
// a gun exported with a 'Collider' (blender/weapon/build_schrodinger.py: the voxel-remeshed union of the shell, one closed
// manifold) is tested against that alone: the visible shell is overlapping closed masses joined in one mesh, which an
// even-odd inside test reads as outside where they overlap. Hidden; never rendered.
function colliderMeshes(holder) { const c = []; holder.traverse((o) => { if (o.isMesh && o.userData && o.userData.collider) c.push(o); }); return c.length ? c : null; }
function gunPoints(THREE, holder, Gw, spacing = 0.004) {
  holder.updateMatrixWorld(true); const inv = holder.matrixWorld.clone().invert();
  const ms = colliderMeshes(holder) || []; if (!ms.length) holder.traverse((o) => { if (o.isMesh && !o.userData.collider && !/flash|shell_case|casing/i.test(o.name)) ms.push(o); });
  const sig = ms.map((m) => m.uuid).join('|') + '@' + spacing;
  let cache = GUN_PTS.get(holder); if (!cache || cache.sig !== sig) {
    const tmp = []; const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), ab = new THREE.Vector3(), ac = new THREE.Vector3();
    for (const m of ms) {
      const M = inv.clone().multiply(m.matrixWorld), P = m.geometry.attributes.position, I = m.geometry.index;
      const n = I ? I.count : P.count;
      for (let t = 0; t < n; t += 3) {
        const i0 = I ? I.getX(t) : t, i1 = I ? I.getX(t + 1) : t + 1, i2 = I ? I.getX(t + 2) : t + 2;
        a.fromBufferAttribute(P, i0).applyMatrix4(M); b.fromBufferAttribute(P, i1).applyMatrix4(M); c.fromBufferAttribute(P, i2).applyMatrix4(M);
        const area = ab.subVectors(b, a).cross(ac.subVectors(c, a)).length() / 2;
        const k = Math.max(1, Math.round(area / (spacing * spacing)));
        tmp.push(a.x, a.y, a.z);
        ab.subVectors(b, a); ac.subVectors(c, a);
        for (let q = 0; q < k; q++) {
          let u = (q + 0.5) / k, v = ((q * 0.618034) % 1);              // golden-ratio sequence over the triangle
          if (u + v > 1) { u = 1 - u; v = 1 - v; }
          tmp.push(a.x + ab.x * u + ac.x * v, a.y + ab.y * u + ac.y * v, a.z + ab.z * u + ac.z * v);
        }
      }
    }
    cache = { sig, pts: new Float32Array(tmp) }; GUN_PTS.set(holder, cache);
  }
  const e = Gw.elements, f = cache.pts;                                       // holder-local points placed at Gw
  const out = new Array(f.length / 3);
  for (let i = 0, j = 0; i < f.length; i += 3, j++) { const x = f[i], y = f[i + 1], z = f[i + 2];
    out[j] = new THREE.Vector3(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]); }
  return out;
}
// deepest gun point inside the upper-arm / forearm capsules (m). The forearm capsule stops 5 cm short of the wrist:
// there the hand legitimately holds the gun.
const ARM_R = { up: 0.043, fore: 0.034 };
// deepest gun point inside the hand (mm): palm capsule wrist -> middle knuckle (r 15 mm, the CloneX palm is ~30 mm
// thick) and thumb / finger segment capsules (r 8 mm). Fingers are closed onto the surface later by wrapFingers, so here
// only the palm and the thumb are tested; the finger pass tests its own segments.
// Volume test for the gun (the non-penetration rule needs inside/outside, not only distance to the surface: a hand
// wholly inside the receiver is far from every surface point and read as almost clear). The gun is voxelised once in its
// own frame round a centre point: one ray per column along the bore, both faces counted, and per mesh the stretches
// between an odd and the next even crossing are solid (parity). Returns inside(pWorld) -> bool.
function gunVolume(THREE, holder, centreWorld, half = 0.11, h = 0.0025) {
  const tv0 = performance.now();
  holder.updateMatrixWorld(true);
  const ms = colliderMeshes(holder) || []; if (!ms.length) holder.traverse((o) => { if (o.isMesh && o.visible !== false && !/flash|shell_case|casing/i.test(o.name)) ms.push(o); });
  const saved = ms.map((m) => { const mats = Array.isArray(m.material) ? m.material : [m.material]; const sides = mats.map((x) => x.side); mats.forEach((x) => { x.side = THREE.DoubleSide; }); return [mats, sides]; });
  const inv = holder.matrixWorld.clone().invert(), c = centreWorld.clone().applyMatrix4(inv);
  const lx = holder.matrixWorld.elements, sc = Math.hypot(lx[0], lx[1], lx[2]);          // holder world scale
  const H = half / sc, step = h / sc, n = Math.ceil((2 * H) / step);
  const grid = new Uint8Array(n * n * n);
  // one column per (i, j) along the holder's local Z. Each triangle is projected on the XY plane and the depth where
  // it crosses every column centre inside it is recorded (the same crossings a ray down the column would report, but
  // per triangle instead of per ray: about 100x faster). Per mesh, the stretches between an odd and the next even
  // crossing are solid (parity), as before.
  const x0 = c.x - H, y0 = c.y - H, z0 = c.z - H - step;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), e = new THREE.Vector3(), M = new THREE.Matrix4();
  for (const m of ms) {
    const cols = new Map();
    M.copy(inv).multiply(m.matrixWorld);
    const P = m.geometry.attributes.position, I = m.geometry.index, cnt = I ? I.count : P.count;
    for (let t = 0; t < cnt; t += 3) {
      a.fromBufferAttribute(P, I ? I.getX(t) : t).applyMatrix4(M); b.fromBufferAttribute(P, I ? I.getX(t + 1) : t + 1).applyMatrix4(M);
      e.fromBufferAttribute(P, I ? I.getX(t + 2) : t + 2).applyMatrix4(M);
      const den = (b.y - e.y) * (a.x - e.x) + (e.x - b.x) * (a.y - e.y); if (Math.abs(den) < 1e-14) continue;   // edge-on
      const iA = Math.max(0, Math.ceil((Math.min(a.x, b.x, e.x) - x0) / step - 0.5)), iB = Math.min(n - 1, Math.floor((Math.max(a.x, b.x, e.x) - x0) / step - 0.5));
      const jA = Math.max(0, Math.ceil((Math.min(a.y, b.y, e.y) - y0) / step - 0.5)), jB = Math.min(n - 1, Math.floor((Math.max(a.y, b.y, e.y) - y0) / step - 0.5));
      for (let i = iA; i <= iB; i++) { const px = x0 + (i + 0.5) * step;
        for (let j = jA; j <= jB; j++) { const py = y0 + (j + 0.5) * step;
          const w0 = ((b.y - e.y) * (px - e.x) + (e.x - b.x) * (py - e.y)) / den, w1 = ((e.y - a.y) * (px - e.x) + (a.x - e.x) * (py - e.y)) / den, w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          // every crossing counts, also beyond the box: the gun (651 mm) is longer than the box (220 mm), and dropping the
          // crossings outside it flipped the even-odd parity of every column along the bore (windows read solid, the frame empty)
          const z = w0 * a.z + w1 * b.z + w2 * e.z - z0;
          const k = i * n + j, l = cols.get(k); l ? l.push(z) : cols.set(k, [z]); } }
    }
    for (const [k, l] of cols) {
      l.sort((x, y) => x - y); const u = l.filter((x, q) => q === 0 || x - l[q - 1] > 1e-5 / sc);
      for (let q = 0; q + 1 < u.length; q += 2) {
        const k0 = Math.max(0, Math.ceil(u[q] / step - 1.5)), k1 = Math.min(n - 1, Math.floor(u[q + 1] / step - 1.5));
        for (let kk = k0; kk <= k1; kk++) grid[k * n + kk] = 1;
      }
    }
  }
  saved.forEach(([mats, sides]) => mats.forEach((x, k) => { x.side = sides[k]; }));
  const q = new THREE.Vector3(), last = holder.matrixWorld.clone();
  const inside = (p) => { if (!last.equals(holder.matrixWorld)) { last.copy(holder.matrixWorld); inv.copy(last).invert(); }
    q.copy(p).applyMatrix4(inv); const i = Math.floor((q.x - c.x + H) / step), j = Math.floor((q.y - c.y + H) / step), k = Math.floor((q.z - c.z + H) / step);
    return i >= 0 && j >= 0 && k >= 0 && i < n && j < n && k < n && grid[(i * n + j) * n + k] === 1; };
  inside.filled = grid.reduce((a, b) => a + b, 0); inside.cells = n * n * n;
  console.log('gun volume build (ms)', Math.round(performance.now() - tv0));
  return inside;
}
// sample points of one side's hand (palm, thumb and finger capsules: axis points and a ring at the full radius r), world
function handSamples(THREE, rig, side, off = null) {
  rig.group.updateMatrixWorld(true);
  const W = (n) => rig.map[side + n] && rig.map[side + n].getWorldPosition(new THREE.Vector3());
  const segs = [['Hand', 'HandMiddle1', 0.015], ['Hand', 'HandIndex1', 0.013], ['Hand', 'HandPinky1', 0.013], ['HandThumb1', 'HandThumb2', 0.009], ['HandThumb2', 'HandThumb3', 0.008]];
  for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) segs.push([`Hand${f}1`, `Hand${f}2`, 0.0085], [`Hand${f}2`, `Hand${f}3`, 0.008]);
  const out = [], t = new THREE.Vector3(), a1 = new THREE.Vector3(), a2 = new THREE.Vector3();
  for (const [a, b, r] of segs) {
    const A = W(a), B = W(b); if (!A || !B) continue;
    t.subVectors(B, A).normalize(); a1.set(1, 0, 0); if (Math.abs(t.x) > 0.9) a1.set(0, 1, 0); a1.cross(t).normalize(); a2.crossVectors(t, a1);
    for (let k = 0; k <= 4; k++) { const p = A.clone().lerp(B, k / 4); out.push(p.clone());
      for (let m = 0; m < 8; m++) { const th = (m / 8) * Math.PI * 2; out.push(p.clone().addScaledVector(a1, Math.cos(th) * r).addScaledVector(a2, Math.sin(th) * r)); } }
  }
  if (off) for (const p of out) p.sub(off);
  return out;
}
function handPen(THREE, rig, side, pts) {
  rig.group.updateMatrixWorld(true);
  const W = (n) => rig.map[side + n] && rig.map[side + n].getWorldPosition(new THREE.Vector3());
  const segs = [[W('Hand'), W('HandMiddle1'), 0.015], [W('Hand'), W('HandIndex1'), 0.013], [W('Hand'), W('HandPinky1'), 0.013]];
  if (W('HandThumb1') && W('HandThumb2')) segs.push([W('HandThumb1'), W('HandThumb2'), 0.009]);
  if (W('HandThumb2') && W('HandThumb3')) segs.push([W('HandThumb2'), W('HandThumb3'), 0.008]);
  const seg = new THREE.Line3(), c = new THREE.Vector3(); let worst = 0; const per = [];
  for (const [p0, p1, r] of segs) { if (!p0 || !p1) continue; seg.set(p0, p1); let w = 0;
    for (const p of pts) { seg.closestPointToPoint(p, true, c); const d = r - c.distanceTo(p); if (d > w) w = d; }
    per.push(+(w * 1000).toFixed(1)); worst = Math.max(worst, w); }
  handPen.last = per;
  return +(worst * 1000).toFixed(1);
}
function armPen(THREE, rig, side, pts) {
  rig.group.updateMatrixWorld(true);
  const W = (n) => rig.map[side + n].getWorldPosition(new THREE.Vector3());
  const a = W('Arm'), e = W('ForeArm'), h = W('Hand');
  const h2 = e.clone().lerp(h, Math.max(0, 1 - 0.05 / e.distanceTo(h)));
  const seg = new THREE.Line3(), c = new THREE.Vector3(); let worst = 0;
  for (const [p0, p1, r] of [[a, e, ARM_R.up], [e, h2, ARM_R.fore]]) { seg.set(p0, p1);
    for (const p of pts) { seg.closestPointToPoint(p, true, c); const d = r - c.distanceTo(p); if (d > worst) worst = d; } }
  return +(worst * 1000).toFixed(1);
}
function clearArm(THREE, rig, side, pts, fixHand) {
  const A = rig.map[side + 'Arm'], H = rig.map[side + 'Hand'];
  rig.group.updateMatrixWorld(true);
  const s = A.getWorldPosition(new THREE.Vector3()), axis = H.getWorldPosition(new THREE.Vector3()).sub(s).normalize();
  const q0 = A.quaternion.clone(); let best = armPen(THREE, rig, side, pts), bestA = 0;
  // elbow drop below the shoulder from standing-aim kinematics (Din & Rambely, ISBS 2012: firing shoulder flexion
  // about 52 deg, elbow about 118 deg; coaching texts: firing elbow down at about 45 deg, support elbow under the rifle).
  // Penetration (x10) always wins; among clear angles the natural elbow wins.
  const want = side === 'Right' ? 40 : 65;
  const drop = () => { rig.group.updateMatrixWorld(true); const e = rig.map[side + 'ForeArm'].getWorldPosition(new THREE.Vector3());
    const d = e.sub(s); return Math.asin(Math.max(-1, Math.min(1, -d.y / d.length()))) * 180 / Math.PI; };
  best = best * 10 + Math.abs(drop() - want) * 0.3;
  for (let deg = -120; deg <= 120; deg += 5) {
    A.quaternion.copy(q0); rig.group.updateMatrixWorld(true);
    setWorldQ(THREE, A, new THREE.Quaternion().setFromAxisAngle(axis, deg * Math.PI / 180).multiply(A.getWorldQuaternion(new THREE.Quaternion())));
    const p = armPen(THREE, rig, side, pts) * 10 + Math.abs(drop() - want) * 0.3 + Math.abs(deg) * 0.01;
    if (p < best) { best = p; bestA = deg; }
  }
  A.quaternion.copy(q0); rig.group.updateMatrixWorld(true);
  setWorldQ(THREE, A, new THREE.Quaternion().setFromAxisAngle(axis, bestA * Math.PI / 180).multiply(A.getWorldQuaternion(new THREE.Quaternion())));
  fixHand(); rig.group.updateMatrixWorld(true);
}
// Grasp closing: open the four fingers, then flex each joint from the knuckle outward until that segment (with the
// finger's half thickness) reaches the gun's surface, so the fingers rest on the grip / forend instead of a fixed curl.
// Same idea as the "close until contact" grasp of robot hands and of interactive grasp synthesis (Miller & Allen,
// GraspIt! 2004; Kry & Pai 2006). Returns the joints that touched.
// Fingers on the gun. A power grip (Napier's classification: the fingers flexed round the object, the palm against it)
// for the firing hand, a cupped support hand: each finger starts from the grip posture (MCP/PIP/DIP flexion from hand
// grasp studies: about 60/75/40 deg on a ~35 mm handle; the support hand about 35/45/25 deg) and only the joints that
// would go into the gun are opened, 3 deg at a time, distal first. Contact = a segment within 3 mm of the gun's surface.
function wrapFingers(THREE, rig, side, root) {
  const tw0 = performance.now(); try {
  let holder = root; while (holder.parent && holder.name !== 'GunHolder') holder = holder.parent;
  // only gun points a finger can reach matter: within 14 cm of the hand bone (a CloneX finger is under 10 cm)
  const hc = rig.map[side + 'Hand'].getWorldPosition(new THREE.Vector3());
  const pts = gunPoints(THREE, holder, holder.matrixWorld, 0.004).filter((p) => p.distanceToSquared(hc) < 0.21 * 0.21);   // 21 cm: the CloneX hand bone to a fingertip is up to 19 cm, and 14 cm dropped the points the fingertips touch
  if (side === 'Left' && holder.userData.supportObstacles) for (const p of holder.userData.supportObstacles()) if (p.distanceToSquared(hc) < 0.14 * 0.14) pts.push(p);
  const s = side === 'Left' ? -1 : 1, R = 0.0085;          // finger half thickness
  const W = (b) => b.getWorldPosition(new THREE.Vector3());
  // flexion sign, measured instead of assumed: from the bind (restLocalQ) frame a +Z turn of the CloneX middle MCP sends
  // the finger to the BACK of the hand (measured: phalanx . palmar normal 0.03 -> -0.78 over 0..96 deg), so a fixed sign
  // curled the fingers backwards away from the grip. Test 10 deg on the middle MCP and keep the sign that moves the
  // phalanx toward the palm (palmar normal = (index MCP - pinky MCP) x (middle MCP - wrist), mirrored for the left hand).
  let fs = s;
  { const m1 = rig.map[side + 'HandMiddle1'], m2 = rig.map[side + 'HandMiddle2'];
    if (m1 && m2) { const q0 = m1.quaternion.clone(), Wp = (b) => b.getWorldPosition(new THREE.Vector3());
      const nP = Wp(rig.map[side + 'HandIndex1']).sub(Wp(rig.map[side + 'HandPinky1'])).cross(Wp(m1).sub(Wp(rig.map[side + 'Hand']))).normalize().multiplyScalar(s);
      const dirAt = (deg) => { m1.quaternion.copy(m1.userData.restLocalQ || q0).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), deg * Math.PI / 180)); m1.updateMatrixWorld(true); m2.updateMatrixWorld(true); return Wp(m2).sub(Wp(m1)).normalize().dot(nP); };
      const plus = dirAt(s * 20) - dirAt(0); fs = plus >= 0 ? s : -s; m1.quaternion.copy(q0); m1.updateMatrixWorld(true);
      if (window.__gripDbg) console.log('grip flex sign', side, JSON.stringify({ plus: +plus.toFixed(2), fs })); } }
  // the hinge: a finger flexes about the axis square to its own phalanx and to the palm's normal (the MCP/IP flexion
  // axes lie across the finger, Brand & Hollister, Clinical Mechanics of the Hand). The CloneX bones' local Z is skewed
  // from it: 90 deg about it sent the middle finger as much toward the little finger as into the palm (measured:
  // phalanx . palmar normal only 0.78 at 96 deg), so the curled fingers ran down the grip instead of round it. The
  // axis is computed once per bone from the rest hand, in the bone's own frame (the hinge moves with the bone above).
  const AX = new Map();
  { const Wq = (b) => b.getWorldQuaternion(new THREE.Quaternion()), Wp2 = (b) => b.getWorldPosition(new THREE.Vector3());
    const all = []; for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) for (const i of [1, 2, 3]) { const b = rig.map[`${side}Hand${f}${i}`]; if (b) all.push(b); }
    const keepQ = all.map((b) => b.quaternion.clone()); all.forEach((b) => { if (b.userData.restLocalQ) b.quaternion.copy(b.userData.restLocalQ); });
    rig.map[side + 'Hand'].updateMatrixWorld(true);
    const nPm = Wp2(rig.map[side + 'HandIndex1']).sub(Wp2(rig.map[side + 'HandPinky1'])).cross(Wp2(rig.map[side + 'HandMiddle1']).sub(Wp2(rig.map[side + 'Hand']))).normalize();
    // the palmar side: the way the old local-Z flexion (sign fs) moves the middle finger
    { const m1 = rig.map[side + 'HandMiddle1'], m2 = rig.map[side + 'HandMiddle2']; const q0 = m1.quaternion.clone(); const a = Wp2(m2);
      m1.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), fs * 0.35)); m1.updateMatrixWorld(true);
      if (Wp2(m2).sub(a).dot(nPm) < 0) nPm.negate(); m1.quaternion.copy(q0); m1.updateMatrixWorld(true); }
    for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) { const B3 = [1, 2, 3].map((i) => rig.map[`${side}Hand${f}${i}`]); if (B3.some((b) => !b)) continue;
      const P3 = B3.map(Wp2); const dirs = [P3[1].clone().sub(P3[0]), P3[2].clone().sub(P3[1]), P3[2].clone().sub(P3[1])];
      B3.forEach((b, j) => { const axW = dirs[j].normalize().clone().cross(nPm).normalize(); AX.set(b, axW.applyQuaternion(Wq(b).invert()).normalize()); }); }
    all.forEach((b, i) => b.quaternion.copy(keepQ[i])); rig.map[side + 'Hand'].updateMatrixWorld(true); }
  const flex = (b, deg) => { const ax = AX.get(b); b.quaternion.multiply(ax ? new THREE.Quaternion().setFromAxisAngle(ax, deg * Math.PI / 180) : new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), fs * deg * Math.PI / 180)); };
  const seg = new THREE.Line3(), c = new THREE.Vector3();
  const near = (p0, p1, r) => { seg.set(p0, p1); let w = -Infinity; for (const p of pts) { seg.closestPointToPoint(p, true, c); const e = r - c.distanceTo(p); if (e > w) w = e; } return w; };
  const vol = holder.userData.inside || gunVolume(THREE, holder, holder.getWorldPosition(new THREE.Vector3()));
  const inVol = (p0, p1) => { for (let k = 0; k <= 4; k++) if (vol(p0.clone().lerp(p1, k / 4))) return true; return false; };
  // the capsule surface, not just its axis: the strict check samples 8 points round each capsule, so the solves must too
  const ringIn = (p0, p1, r) => { const d = p1.clone().sub(p0).normalize(), u = Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const a1 = u.clone().cross(d).normalize(), a2 = d.clone().cross(a1); let n = 0;
    for (let k = 0; k <= 4; k++) { const cc = p0.clone().lerp(p1, k / 4); for (let m = 0; m < 8; m++) { const th = m * Math.PI / 4; if (vol(cc.clone().addScaledVector(a1, Math.cos(th) * r).addScaledVector(a2, Math.sin(th) * r))) n++; } }
    return n; };
  const GRIP = side === 'Right' ? [60, 75, 40] : [35, 45, 25];
  const out = {};
  const ud = root.userData || {};
  // ---- trigger finger (firing hand): the pad of the distal phalanx on the trigger face, the finger itself clear of
  // the frame (sport-shooting finger-placement study, Technol Health Care thc219005: distal-pad placement; Irwin &
  // Radwin 2008 for per-joint flexion). Search MCP flexion, MCP abduction and PIP flexion with the DIP coupled to the
  // PIP (DIP ~ 2/3 PIP in unloaded flexion, Leijnse 1997 / Rash et al. 1999); cost = pad-to-trigger distance plus a
  // heavy penalty for any segment inside the gun.
  const trigFinger = side === 'Right' && ud.trigger;
  if (trigFinger) {
    const B = [1, 2, 3].map((i) => rig.map[`${side}HandIndex${i}`]);
    if (B.every(Boolean)) {
      for (const b of B) b.quaternion.copy(b.userData.restLocalQ || b.quaternion);
      const rest = B.map((b) => b.quaternion.clone());
      const T = new THREE.Vector3(...ud.trigger).applyMatrix4(root.matrixWorld);
      const loc = pts.filter((p) => p.distanceToSquared(T) < 0.07 * 0.07 && p.distanceToSquared(T) > 0.012 * 0.012);
      const near2 = (p0, p1, r) => { seg.set(p0, p1); let w = -Infinity; for (const p of loc) { seg.closestPointToPoint(p, true, c); const e = r - c.distanceTo(p); if (e > w) w = e; } return w; };
      // analytic: (1) curl PIP/DIP until the knuckle-to-pad distance equals the knuckle-to-trigger distance, (2) swing
      // the MCP (minimal rotation, no twist) so the pad lands on the trigger. Then a small search round that pose
      // pulls the finger out of the guard where it touches.
      // surface samples of a finger segment (centre line plus 4 points round it at radius r) inside the gun volume
      const inVolR = (p0, p1, r) => { const d = p1.clone().sub(p0).normalize(), u = Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
        const a1 = u.clone().cross(d).normalize(), a2 = d.clone().cross(a1); let n = 0;
        for (let k = 0; k <= 4; k++) { const cc = p0.clone().lerp(p1, k / 4); for (const o of [null, a1, a2]) { if (!o) { if (vol(cc)) n++; continue; } if (vol(cc.clone().addScaledVector(o, r))) n++; if (vol(cc.clone().addScaledVector(o, -r))) n++; } }
        return n; };
      const qx = new THREE.Quaternion();
      const padAt = () => { B[0].updateMatrixWorld(true); const P = B.map(W); const d = P[2].clone().sub(P[1]).normalize();
        const tip = P[2].clone().addScaledVector(d, P[2].distanceTo(P[1]) * 0.85); return [P, tip, P[2].clone().lerp(tip, 0.55)]; };
      const K = W(B[0]), want = T.distanceTo(K) - R * 0.5;
      const curl = (pp) => { B.forEach((b, j) => b.quaternion.copy(rest[j])); flex(B[1], pp); flex(B[2], pp * 0.67); return padAt()[2].distanceTo(K); };
      let lo = 0, hi = 110; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (curl(m) > want) lo = m; else hi = m; }
      const pip = (lo + hi) / 2; curl(pip);
      const swingTo = (target) => { const pad = padAt()[2]; const wq = B[0].getWorldQuaternion(new THREE.Quaternion());
        const dq = new THREE.Quaternion().setFromUnitVectors(pad.sub(K).normalize(), target.clone().sub(K).normalize()); setWorldQ(THREE, B[0], dq.multiply(wq)); };
      swingTo(T);
      const base0 = B[0].quaternion.clone();
      const penOf = () => { const [P, tip] = padAt(); let pen = 0; [[P[0], P[1]], [P[1], P[2]], [P[2], tip]].forEach(([x, y], j) => { const e = near2(x, y, R * (j ? 0.9 : 0.9)); if (e > 0) pen += e; if (j <= 1) pen += 0.004 * inVolR(x, y, R * 0.9); }); return pen; };
      let best = [1e9, 0, 0, 0];
      for (let ax = -30; ax <= 30; ax += 5) for (let az = -30; az <= 30; az += 5) for (let dp = -30; dp <= 20; dp += 5) {
        curl(pip + dp); B[0].quaternion.copy(base0).multiply(qx.setFromEuler(new THREE.Euler(ax * Math.PI / 180, 0, az * Math.PI / 180)));
        const k = Math.abs(padAt()[2].distanceTo(T) - R) + penOf() * 3; if (k < best[0]) best = [k, ax, az, dp]; }
      curl(pip + best[3]); B[0].quaternion.copy(base0).multiply(qx.setFromEuler(new THREE.Euler(best[1] * Math.PI / 180, 0, best[2] * Math.PI / 180))); B[0].updateMatrixWorld(true);
      const bt = 0, reach = padAt()[2].distanceTo(T); best = [best[0], 0, 0, pip + best[3]];
      out.Trigger = { pip: Math.round(best[3]), dip: Math.round(best[3] * 0.67), err_mm: Math.round(best[0] * 1000 * 10) / 10, reach_mm: Math.round(reach * 1000), T: T.clone().sub(W(B[0])).toArray().map((x) => Math.round(x * 1000)) };
    }
  }
  // ---- thumb: wraps round the grip to the far side, under the receiver (power grasp: the thumb opposes the fingers
  // round the handle; Napier 1956, Irwin & Radwin 2008). Target = the grip surface point farthest across from the
  // palm, 10-35 mm below the web; the CMC (Thumb1) is searched in 3 axes and the MCP/IP flexed about their own axis,
  // cost = tip-to-target distance plus penetration.
  { const B = [1, 2, 3].map((i) => rig.map[`${side}HandThumb${i}`]), mk = rig.map[`${side}HandMiddle1`];
    if (B.every(Boolean) && mk) {
      for (const b of B) b.quaternion.copy(b.userData.restLocalQ || b.quaternion);
      const rest = B.map((b) => b.quaternion.clone());
      const inv = root.matrixWorld.clone().invert(), palmL = W(mk).applyMatrix4(inv);
      // far side of the grip from the palm (gun-local x sign opposite the palm's)
      // candidate thumb rests, low on the grip to high along the frame (a wrapped power grip or a thumb laid along the
      // frame side are both standard); the reachable, penetration-free one wins
      const cands = [];
      // (firing hand only: the support thumb's bands lie along the near side of the forend, and limiting them by reach
      // sent it up over the rail) only surface points the thumb can reach: within 92 % of its length (CMC to tip) of its base. Without this the
      // "farthest across" point was on the receiver or the magazine well 95-116 mm from the CMC, past a CloneX thumb's
      // reach, so the solve ended with the tip 36-62 mm short in the air
      const tb = W(B[0]), tl = (() => { const P = B.map(W); return (P[0].distanceTo(P[1]) + P[1].distanceTo(P[2]) * 1.9) * 0.92; })();
      const reachOk = () => true;   // round 13, measured and left off: limiting the thumb's candidates to its reach brought
      // the rifle's right thumb 69 -> 20 mm from the grip but 4 mm into the frame (strict 1 -> 6/585); a heavier penetration
      // weight sent it back to 75 mm. The grip sits too far forward in the palm for the thumb alone to close: the fix is
      // the hand's placement on the grip, not the thumb search
      // the support hand on a long gun: its thumb lies along the NEAR side of the forend, beside the support point (the
      // fingers take the far side), not round the pistol grip 10 cm behind, which the firing-hand bands below look at
      const supT = side === 'Left' && ud.support && !/hand ?gun|pistol/i.test(root.name || '');
      let nearSg = 0;
      if (supT) { const S = new THREE.Vector3(...ud.support); nearSg = Math.sign(palmL.x - S.x) || 1;
        for (const [y0, y1] of [[0.0, 0.012], [0.012, 0.025], [0.025, 0.04]]) { let tg = null, bx = -1;
          for (const p of pts) { const q = p.clone().applyMatrix4(inv); if (q.y < S.y + y0 || q.y > S.y + y1 || q.z < S.z - 0.03 || q.z > S.z + 0.05) continue;
            const across = (q.x - S.x) * nearSg; if (across > bx) { bx = across; tg = p.clone(); } }
          if (tg) cands.push(tg); } }
      if (!supT) for (const [y0, y1] of [[-0.04, -0.022], [-0.022, -0.006], [-0.006, 0.012], [0.012, 0.03]]) { let tg = null, bx = -1;
        for (const p of pts) { if (!reachOk(p)) continue; const q = p.clone().applyMatrix4(inv); if (q.y < y0 || q.y > y1 || q.z < -0.03 || q.z > 0.06) continue;
          const across = (q.x - palmL.x) * -Math.sign(palmL.x || 1); if (across > bx) { bx = across; tg = p.clone(); } }
        if (tg) cands.push(tg); }
      let tgt = null;
      if (cands.length && window.__thumbSolve !== false) {   // thumb solve: on since the inside test was fixed (it took the thumb out of the receiver: strict 69 -> 10/585)
        const outN = new THREE.Vector3(supT ? nearSg : -Math.sign(palmL.x || 1), 0, 0).transformDirection(root.matrixWorld);
        for (const t of cands) t.addScaledVector(outN, R); tgt = cands[0];
        const tipOf = () => { B[0].updateMatrixWorld(true); const P = B.map(W); const d = P[2].clone().sub(P[1]).normalize(); return [P, P[2].clone().addScaledVector(d, P[2].distanceTo(P[1]) * 0.9)]; };
        const loc = pts.filter((p) => cands.some((t) => p.distanceToSquared(t) < 0.09 * 0.09));
        const near3 = (p0, p1, r) => { seg.set(p0, p1); let w = -Infinity; for (const p of loc) { seg.closestPointToPoint(p, true, c); const e = r - c.distanceTo(p); if (e > w) w = e; } return w; };
        const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), qa = new THREE.Quaternion();
        const set = (x, y, z, f) => { B.forEach((b, j) => b.quaternion.copy(rest[j]));
          B[0].quaternion.multiply(qa.setFromAxisAngle(X, x * Math.PI / 180)).multiply(qa.setFromAxisAngle(Y, y * Math.PI / 180)).multiply(qa.setFromAxisAngle(Z, z * Math.PI / 180));
          flex(B[1], f); flex(B[2], f * 0.8); };
        const cost = (x, y, z, f) => { set(x, y, z, f); const [P, tip] = tipOf(); let pen = 0;
          for (const [a, b] of [[P[0], P[1]], [P[1], P[2]], [P[2], tip]]) { const e = near3(a, b, R); if (e > 0) pen += e; if (inVol(a, b)) pen += 0.01; pen += ringIn(a, b, R) * 0.004; }
          reachT = Math.min(reachT, tip.distanceTo(tgt)); return tip.distanceTo(tgt) + pen * 3 + (Math.abs(x) + Math.abs(y) + Math.abs(z)) * 0.00005; };
        let reachT = 1, best = [1e9, 0, 0, 0, 0], bi = 0;
        cands.forEach((t, ci) => { tgt = t; for (let x = -80; x <= 80; x += 20) for (let y = -80; y <= 80; y += 20) for (let z = -80; z <= 80; z += 20) for (const f of [0, 30, 60]) { const k = cost(x, y, z, f); if (k < best[0]) { best = [k, x, y, z, f]; bi = ci; } } });
        tgt = cands[bi];
        const b0 = best.slice();
        for (let x = b0[1] - 12; x <= b0[1] + 12; x += 4) for (let y = b0[2] - 12; y <= b0[2] + 12; y += 4) for (let z = b0[3] - 12; z <= b0[3] + 12; z += 4) for (let f = Math.max(-10, b0[4] - 15); f <= b0[4] + 15; f += 5) { const k = cost(x, y, z, f); if (k < best[0]) best = [k, x, y, z, f]; }
        if (false) { const b1 = best.slice();   // a second, finer round (2 deg, 3 deg IP) round the first one's best
          for (let x = b1[1] - 6; x <= b1[1] + 6; x += 2) for (let y = b1[2] - 6; y <= b1[2] + 6; y += 2) for (let z = b1[3] - 6; z <= b1[3] + 6; z += 2) for (let f = Math.max(-10, b1[4] - 9); f <= Math.min(80, b1[4] + 9); f += 3) { const k = cost(x, y, z, f); if (k < best[0]) best = [k, x, y, z, f]; } }
        set(best[1], best[2], best[3], best[4]); B[0].updateMatrixWorld(true);
        out.Thumb = { cand: bi, cmc: best.slice(1, 4), mcp: best[4], err_mm: Math.round(best[0] * 10000) / 10, reach_mm: Math.round(reachT * 1000) };
        if (window.__gripDbg) { const [P, tip] = tipOf(); const inv2 = root.matrixWorld.clone().invert(); const L = (v) => v.clone().applyMatrix4(inv2).toArray().map((x) => Math.round(x * 1000));
          let pen = 0, vin = 0, rin = 0; for (const [a, b] of [[P[0], P[1]], [P[1], P[2]], [P[2], tip]]) { const e = near3(a, b, R); if (e > 0) pen += e; if (inVol(a, b)) vin++; rin += ringIn(a, b, R); }
          out.ThumbDbg = { side, tl: Math.round(tl * 1000), base: L(P[0]), tip: L(tip), cands: cands.map(L), dist_mm: Math.round(tip.distanceTo(tgt) * 1000), pen_mm: Math.round(pen * 1000), vin, rin, palm: L(W(mk)) }; }
      }
    } }
  for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) {
    if (f === 'Index' && out.Trigger) continue;
    const B = [1, 2, 3].map((i) => rig.map[`${side}Hand${f}${i}`]); if (B.some((b) => !b)) continue;
    for (const b of B) b.quaternion.copy(b.userData.restLocalQ || b.quaternion);
    const segs = () => { B[0].updateMatrixWorld(true); /* only this finger moves */ const P = B.map(W); const d = P[2].clone().sub(P[1]).normalize();
      return [[P[0], P[1]], [P[1], P[2]], [P[2], P[2].clone().addScaledVector(d, P[2].distanceTo(P[1]) * 0.85)]]; };
    const rest = B.map((b) => b.quaternion.clone());
    const pose = (t) => { B.forEach((b, j) => { b.quaternion.copy(rest[j]); flex(b, GRIP[j] * t); }); };
    const bad = () => { const S = segs(); return S.some(([a, b]) => inVol(a, b) || near(a, b, R) > 0 || ringIn(a, b, R) > 0); };
    const touch = () => { const S = segs(); return S.some(([a, b]) => near(a, b, R + 0.003) > 0); };
    // close the finger from straight along its grip posture (and past it, to 1.6x) in small steps: stop at the last
    // step that is clear of the gun; that is where the finger meets the surface
    // the grasp is searched as a final posture, not swept from the open hand: a real hand pre-shapes its fingers and then
    // brings the grip into the palm (pre-grasp, then closure: Napier 1956; GraspIt, Miller & Allen 2004), so the path a
    // straight finger would sweep through the gun does not matter. A straight finger is longer than this gun's finger
    // window (35 mm front to back), so every sweep from straight met the block in front of the window at 2-6 deg.
    // MCP 0..1.5x and PIP 0..1.5x of the grip posture; DIP follows PIP by the tendon coupling (DIP ~ 2/3 PIP, Landsmeer)
    // and is then closed on its own until contact. Among the clear postures: most links in contact (within 3 mm), then
    // most closure.
    // the support hand may close to the active range of the finger joints (MCP about 90, PIP about 100-110, DIP about
    // 70-80 deg; AAOS joint-motion tables / Hume et al. 1990 J Hand Surg 15A:240): on a wide forend the fingers have to
    // curl up the far side, which 1.5x the light cup (52/67/38) could not reach, so they ended open in the air
    const MAXA = side === 'Left' ? [90, 100, 70] : GRIP.map((g) => g * 1.5), ang = [0, 0, 0];
    const poseA = () => { B.forEach((b, j) => { b.quaternion.copy(rest[j]); flex(b, ang[j]); }); };
    const contacts = () => { const S = segs(); let k = 0; for (const [a, b] of S) if (near(a, b, R + 0.003) > 0) k++; return k; };
    // the support hand wraps the forend: its fingertips come back round toward the bore line (the fingers curl over the
    // far side), not up past the top of the forend along the receiver. Gun-local radial distance of the tip from the
    // forend's centre line (the mean of the gun points within 2 cm of the support point along the bore).
    const wrapOut = (() => { if (side !== 'Left' || !ud.support || /hand ?gun|pistol/i.test(root.name || '')) return () => 0;   // a pistol's support hand wraps the firing hand, not a forend
      const inv = root.matrixWorld.clone().invert(), S = new THREE.Vector3(...ud.support); let cx = 0, cy = 0, n = 0;
      for (const p of pts) { const q = p.clone().applyMatrix4(inv); if (Math.abs(q.z - S.z) < 0.02) { cx += q.x; cy += q.y; n++; } }
      if (!n) return () => 0; cx /= n; cy /= n;
      return () => { const t = segs()[2][1].clone().applyMatrix4(inv); return Math.hypot(t.x - cx, t.y - cy); }; })();
    // not for a pistol's support hand: it closes over the firing hand's fingers, whose sampled capsules the pad test
    // reads badly (measured: its tips went 36-43 -> 58-84 mm off the gun, the fingers opened)
    const padRank = !(side === 'Left' && /hand ?gun|pistol/i.test(root.name || ''));
    const tipD = () => { const t = segs()[2][1]; let d = 1e9; for (const p of pts) { const e = p.distanceToSquared(t); if (e < d) d = e; } return Math.sqrt(d); };
    let tOk = 0; pose(0);
    if (!bad()) {
      let best = [-1, 0, 0];
      for (let a0 = 0; a0 <= MAXA[0] + 1e-6; a0 += MAXA[0] / 15) for (let a1 = 0; a1 <= MAXA[1] + 1e-6; a1 += MAXA[1] / 14) {
        ang[0] = a0; ang[1] = a1; ang[2] = Math.min(MAXA[2], a1 * 0.67); poseA(); if (bad()) continue;
        // a grip ends with the finger PAD on the surface (power grasp: the distal pads press the handle, Napier 1956);
        // counting touching links alone let a straight finger lying along the forend's side win, its tip standing
        // 3-4 cm clear above the rail. The fingertip's gap to the gun now ranks the postures: pad on the surface
        // first, then contacts, then closure.
        const tipGap = padRank ? tipD() : 0; const sc = (padRank && tipGap < R + 0.004 ? 4000 : 0) + contacts() * 1000 - tipGap * 20000 - wrapOut() * 8000 + a0 + a1; if (sc > best[0]) best = [sc, a0, a1]; }
      ang[0] = best[1]; ang[1] = best[2]; ang[2] = Math.min(MAXA[2], best[2] * 0.67); poseA();
      while (ang[2] + 3 <= Math.min(MAXA[2], 0.9 * ang[1] + 10)) { ang[2] += 3; poseA(); if (bad()) { ang[2] -= 3; poseA(); break; } }
      tOk = (ang[0] / GRIP[0] + ang[1] / GRIP[1] + ang[2] / GRIP[2]) / 3;
      out[f + 'TipMm'] = Math.round(tipD() * 1000);
      out[f + 'Ang'] = ang.map((x) => Math.round(x));
    } else { for (let t = -0.04; t >= -0.6; t -= 0.04) { pose(t); tOk = t; if (!bad()) break; } pose(tOk); }
    const S = segs(); out[f] = [0, 1, 2].filter((j) => near(S[j][0], S[j][1], R + 0.003) > 0).map((j) => j + 1);
    if (window.__gripDbg) { let dm = 1; for (const [x, y] of S) { seg.set(x, y); for (const p of pts) { seg.closestPointToPoint(p, true, c); dm = Math.min(dm, c.distanceTo(p)); } } const why = () => { const S = segs(); return S.map(([a, b], j) => (inVol(a, b) ? 'V' : '') + (near(a, b, R) > 0 ? 'N' + Math.round(near(a, b, R) * 1000) : '') + (ringIn(a, b, R) > 0 ? 'R' + ringIn(a, b, R) : '')).join('|'); };
      if (out[f + 'Ang']) { ang[1] += 3; poseA(); } else pose(tOk + 0.04); const whyNext = why(); const inPts = []; { const inv = holder.matrixWorld.clone().invert(); for (const [a0, b0] of segs()) { const d = b0.clone().sub(a0).normalize(), u = Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0); const a1 = u.clone().cross(d).normalize(), a2 = d.clone().cross(a1); for (let k = 0; k <= 4; k++) { const cc = a0.clone().lerp(b0, k / 4); for (let m = 0; m < 8; m++) { const th = m * Math.PI / 4; const q = cc.clone().addScaledVector(a1, Math.cos(th) * R).addScaledVector(a2, Math.sin(th) * R); if (vol(q) && inPts.length < 6) { let dm = 1; for (const p of pts) dm = Math.min(dm, p.distanceTo(q)); const l = q.clone().applyMatrix4(inv); inPts.push([Math.round(l.x * 1000), Math.round(l.y * 1000), Math.round(l.z * 1000), Math.round(dm * 1000)]); } } } } } if (out[f + 'Ang']) { ang[1] -= 3; poseA(); } const probes = {}; if (out[f + 'Ang']) { const keep = ang.slice(); const inv = holder.matrixWorld.clone().invert(); for (const A of [[30, 0, 0], [60, 0, 0], [90, 0, 0], [60, 60, 40], [90, 45, 30]]) { ang[0] = A[0]; ang[1] = A[1]; ang[2] = A[2]; poseA(); probes[A.join('/')] = why() + ' ' + segs().map(([a, b]) => { const q = b.clone().applyMatrix4(inv); return [q.x, q.y, q.z].map((v) => Math.round(v * 1000)).join(','); }).join(' '); } keep.forEach((v, j) => { ang[j] = v; }); poseA(); } out[f + 'Dbg'] = { t: +tOk.toFixed(2), minMm: Math.round(dm * 1000), n: pts.length, whyNext, bad0: (pose(0), bad()) }; if (out[f + 'Ang']) poseA(); else pose(tOk); }
    out[f + 'Bad'] = bad();
  }
  rig.group.updateMatrixWorld(true);
  if (window.__gripDbg) console.log('grip angles ' + side, JSON.stringify(['Middle', 'Ring', 'Pinky'].map((f) => [f[0], out[f + 'Ang'] || null, out[f] || null, out[f + 'Bad']])));
  return out;
  } finally { console.log('gun fingers ' + side + ' (ms)', Math.round(performance.now() - tw0)); }
}
export function setWorldQ(THREE, b, q) {
  const pq = b.parent.getWorldQuaternion(new THREE.Quaternion());
  b.quaternion.copy(pq.invert().multiply(q)); b.updateMatrixWorld(true);
}
function aimY(THREE, b, target) {            // turn bone b (its +Y runs along the bone) so it points at target
  b.parent.updateWorldMatrix(true, false); b.updateMatrixWorld(true);
  const wq = b.getWorldQuaternion(new THREE.Quaternion()), wp = b.getWorldPosition(new THREE.Vector3());
  const d0 = new THREE.Vector3(0, 1, 0).applyQuaternion(wq).normalize(), d1 = target.clone().sub(wp).normalize();
  setWorldQ(THREE, b, new THREE.Quaternion().setFromUnitVectors(d0, d1).multiply(wq));
}
export function twoBone(THREE, rig, side, target, pole) {
  // The elbow is a hinge (natural.js projects any other elbow rotation away when drawing), so: bend the forearm about
  // its hinge axis only, by the angle that gives the shoulder-to-wrist distance, then turn the whole arm rigidly
  // about the shoulder so the elbow sits toward the pole and the wrist on the target.
  const A = rig.map[side + 'Arm'], F = rig.map[side + 'ForeArm'], H = rig.map[side + 'Hand'];
  const W = (b) => { rig.group.updateMatrixWorld(true); return b.getWorldPosition(new THREE.Vector3()); };
  const R = F.userData.restLocalQ;
  const pF0 = F.userData.restWorldP, pH0 = H.userData.restWorldP;
  const ax = new THREE.Vector3().subVectors(pH0, pF0).normalize();
  const fwdW = new THREE.Vector3(0, 0, 1);
  const hW = new THREE.Vector3().crossVectors(ax, fwdW).normalize();                 // flexes the forearm forward
  const hL = hW.applyQuaternion(F.userData.restWorldQ.clone().invert());
  const setBend = (ang) => { F.quaternion.copy(R).multiply(new THREE.Quaternion().setFromAxisAngle(hL, ang)); };
  const s = W(A), d = target.distanceTo(s);
  let lo = 0, hi = 150 * Math.PI / 180;
  setBend(lo); const dMax = W(H).distanceTo(W(A)); setBend(hi); const dMin = W(H).distanceTo(W(A));
  const want = THREE.MathUtils.clamp(d, dMin, dMax);
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; setBend(m); if (W(H).distanceTo(s) > want) lo = m; else hi = m; }
  setBend((lo + hi) / 2);
  // rigid turn of the arm about the shoulder: (elbow, wrist) now -> (elbow wanted, wrist on target)
  const e = W(F), h = W(H), l1 = e.distanceTo(s), l2 = h.distanceTo(e);
  const dv = target.clone().sub(s); const dd = Math.min(dv.length(), l1 + l2 - 1e-5); dv.normalize();
  const t = s.clone().addScaledVector(dv, dd);
  const a = (l1 * l1 - l2 * l2 + dd * dd) / (2 * dd), hh = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const pn = pole.clone().normalize(); pn.addScaledVector(dv, -pn.dot(dv)).normalize();
  const eW = s.clone().addScaledVector(dv, a).addScaledVector(pn, hh);
  const q = frameToFrame(THREE, e.clone().sub(s), h.clone().sub(s), eW.clone().sub(s), t.clone().sub(s));
  setWorldQ(THREE, A, q.multiply(A.getWorldQuaternion(new THREE.Quaternion())));
  rig.group.updateMatrixWorld(true);
}
function frameToFrame(THREE, a1, b1, a2, b2) {   // rotation taking local (a1, b1) onto world (a2, b2)
  const m = (a, b) => { const x = a.clone().normalize(), z = new THREE.Vector3().crossVectors(x, b).normalize(), y = new THREE.Vector3().crossVectors(z, x);
    return new THREE.Matrix4().makeBasis(x, y, z); };
  return new THREE.Quaternion().setFromRotationMatrix(m(a2, b2).multiply(m(a1, b1).invert()));
}
