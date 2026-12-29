// One collision layer for every pose (walk, gestures, acrobatics, the pose editor): the body is approximated by
// elliptic capsules fitted to its own mesh in the rest pose (the mesh itself is never changed).
//  1. body vs body: an upper arm or forearm that sinks into the trunk is swung out at the shoulder (pose layer,
//     applied for drawing and restored after, like natural.js)
//  2. clothes / hair vs body: after skinning, every garment and hair vertex is pushed out of the capsules on the
//     GPU (vertex shader). Each vertex keeps the overlap it already had in the rest pose (its "slack"), so the rest
//     pose looks exactly as before and only overlap the pose adds is removed.
import * as THREE from 'three';

const V3 = THREE.Vector3;
const MAXC = 16;
// capsules: the segment runs between two rig points; the radii are fitted to the body vertices of `fit` (Genesis
// bones by dominant skin weight); `bone` carries it
const DEFS = (P) => [
  { n: 'pelvis', bone: 'pelvis', a: P.mid('LeftUpLeg', 'RightUpLeg'), b: P.p('Spine1'), fit: ['pelvis', 'abdomenLower'], trunk: true },
  { n: 'belly', bone: 'abdomenUpper', a: P.p('Spine1'), b: P.p('Spine2'), fit: ['abdomenUpper'], trunk: true },
  { n: 'chest', bone: 'chestLower', a: P.p('Spine2'), b: P.lerp('Spine2', 'Neck', 0.72), fit: ['chestLower', 'chestUpper', 'lPectoral', 'rPectoral'], trunk: true },
  { n: 'neck', bone: 'neckLower', a: P.p('Neck'), b: P.p('Head'), fit: ['neckLower', 'neckUpper'] },
  { n: 'head', bone: 'head', a: P.off('Head', 0.035), b: P.off('Head', 0.115), fit: ['head'], head: true },
  ...['l', 'r'].flatMap((s) => {
    const S = s === 'l' ? 'Left' : 'Right';
    return [
      { n: s + 'UpperArm', bone: s + 'ShldrBend', a: P.p(S + 'Arm'), b: P.p(S + 'ForeArm'), fit: [s + 'ShldrBend', s + 'ShldrTwist'], arm: S, seg: 0 },
      { n: s + 'Forearm', bone: s + 'ForearmBend', a: P.p(S + 'ForeArm'), b: P.p(S + 'Hand'), fit: [s + 'ForearmBend', s + 'ForearmTwist'], arm: S, seg: 1 },
      { n: s + 'Thigh', bone: s + 'ThighBend', a: P.p(S + 'UpLeg'), b: P.p(S + 'Leg'), fit: [s + 'ThighBend', s + 'ThighTwist'] },
      { n: s + 'Shin', bone: s + 'Shin', a: P.p(S + 'Leg'), b: P.p(S + 'Foot'), fit: [s + 'Shin'] },
    ];
  }),
];

// signed overlap of a world point with a capsule: returns the push (world) needed to bring it to the surface + margin
export function pushOut(C, w, grow = 0, out = new V3(), side = false, shrink = 1) {
  const l = w.clone().applyMatrix4(C.inv);
  if (side && (l.y < 0 || l.y > C.L)) { out.set(0, 0, 0); return 0; }   // body vs body: the trunk's sides only, no end caps
  const t = Math.max(0, Math.min(C.L, l.y));
  const rx = C.rx * shrink + grow, rz = C.rz * shrink + grow, rc = Math.min(rx, rz);
  const q = new V3(l.x / rx, (l.y - t) / rc, l.z / rz), e = q.length();
  out.set(0, 0, 0);
  if (e >= 1 || e < 1e-6) return 0;
  const d = new V3(l.x, l.y - t, l.z), depth = d.length() * (1 / e - 1);
  out.copy(d).multiplyScalar(1 / e - 1).applyMatrix3(new THREE.Matrix3().setFromMatrix4(C.world));
  return depth;
}

export function buildColliders(rig, bodies) {
  const g = rig.group; g.updateMatrixWorld(true);
  const m = rig.map, wp = (k) => m[k].getWorldPosition(new V3());
  const P = { p: wp, mid: (a, b) => wp(a).add(wp(b)).multiplyScalar(0.5), lerp: (a, b, k) => wp(a).lerp(wp(b), k), off: (a, y) => wp(a).add(new V3(0, y, 0)) };
  const skel = bodies[0].skeleton, byName = {};
  for (const b of skel.bones) byName[b.name] = b;
  // body vertices by dominant bone
  const groups = {}, v = new V3();
  for (const o of bodies) {
    o.skeleton.update();
    const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
    for (let i = 0; i < si.count; i++) {
      let bi = 0, bw = -1; for (let j = 0; j < 4; j++) { const w = sw.getComponent(i, j); if (w > bw) { bw = w; bi = si.getComponent(i, j); } }
      const n = o.skeleton.bones[bi].name;
      o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld);
      (groups[n] || (groups[n] = [])).push(v.clone());
    }
  }
  const out = [];
  for (const D of DEFS(P)) {
    const bone = byName[D.bone]; if (!bone) continue;
    const y = D.b.clone().sub(D.a), L = y.length(); y.normalize();
    let x = new V3(1, 0, 0).addScaledVector(y, -y.x); if (x.lengthSq() < 1e-4) x = new V3(0, 0, 1).addScaledVector(y, -y.z); x.normalize();
    const z = new V3().crossVectors(x, y);
    const world0 = new THREE.Matrix4().makeBasis(x, y, z).setPosition(D.a), inv0 = world0.clone().invert();
    // radii: the median extent across and front-back of the fitted vertices in the middle of the segment
    const ax = [], az = [];
    for (const n of D.fit) for (const p of groups[n] || []) {
      const l = p.clone().applyMatrix4(inv0);
      if (!D.head && (l.y < 0.1 * L || l.y > 0.9 * L)) continue;
      if (Math.abs(l.x) > Math.abs(l.z)) ax.push(Math.abs(l.x)); else az.push(Math.abs(l.z));
    }
    if (ax.length < 8 || az.length < 8) continue;
    const med = (a) => { a.sort((p, q) => p - q); return a[Math.floor(a.length * 0.5)]; };
    const C = { n: D.n, bone, L, rx: med(ax) * 0.97, rz: med(az) * 0.97, trunk: !!D.trunk, arm: D.arm, seg: D.seg,
      // the capsule's frame relative to its bone, fixed from the rest pose
      local: new THREE.Matrix4().copy(bone.matrixWorld).invert().multiply(world0), world: world0.clone(), inv: inv0.clone() };
    out.push(C);
  }
  const col = { list: out.slice(0, MAXC), uniforms: { uColInv: { value: [] }, uColR: { value: [] }, uColN: { value: 0 }, uColOn: { value: 1 },
    uWind: { value: new THREE.Vector4(0, 0, -1, 0) }, uWindT: { value: 0 } } };   // wind: direction (world) + amplitude (m)
  for (let i = 0; i < MAXC; i++) { col.uniforms.uColInv.value.push(new THREE.Matrix4()); col.uniforms.uColR.value.push(new THREE.Vector4()); }
  updateColliders(col, rig);
  console.log('colliders:', col.list.map((c) => `${c.n} ${(c.rx * 100).toFixed(1)}x${(c.rz * 100).toFixed(1)}cm`).join(', '));
  return col;
}

export function updateColliders(col, rig) {
  rig.group.updateMatrixWorld(true);
  col.list.forEach((C, i) => {
    C.world.multiplyMatrices(C.bone.matrixWorld, C.local);
    // keep the frame rigid (bones carry no scale here, but be safe)
    C.inv.copy(C.world).invert();
    col.uniforms.uColInv.value[i].copy(C.inv);
    col.uniforms.uColR.value[i].set(C.rx, C.rz, C.L, 1);
  });
  col.uniforms.uColN.value = col.list.length;
}

// ---- 1. body vs body: arms out of the trunk (pose layer)
export function bodyCollide(col, rig) {
  if (!col) return null;
  const saved = [];
  updateColliders(col, rig);
  // what an arm is kept out of: the trunk (its sides), and for the forearm and hand also the head, the neck and
  // both thighs (a hand laid on the thigh rests on it, a forearm framing the face stays outside the head)
  const trunk = col.list.filter((c) => c.trunk);
  const far = col.list.filter((c) => c.n === 'head' || c.n === 'neck' || /Thigh$/.test(c.n));
  const push = new V3(), tip = new V3();
  for (const S of ['Left', 'Right']) {
    const arm = rig.map[S + 'Arm'], segs = col.list.filter((c) => c.arm === S);
    if (!arm || !segs.length) continue;
    const handBones = [S + 'Hand', S + 'HandMiddle1', S + 'HandMiddle2', S + 'HandMiddle3'].map((k) => rig.map[k]).filter(Boolean);
    const tips = ['Index', 'Pinky', 'Thumb'].map((f) => [rig.map[S + 'Hand' + f + '2'], rig.map[S + 'Hand' + f + '3']]).filter((t) => t[0] && t[1]);
    let touched = false;
    for (let it = 0; it < 6; it++) {
      let worst = 0, wp = null, wd = null;
      const test = (p, r, upper) => {
        for (const T of trunk) { const d = pushOut(T, p, r, push, true, 0.95); if (d > worst) { worst = d; wp = p; wd = push.clone(); } }
        if (upper) return;
        for (const T of far) {
          const d = pushOut(T, p, r, push, T.n !== 'head', T.n === 'head' ? 0.95 : 0.97);
          if (d > worst) { worst = d; wp = p; wd = push.clone(); }
        }
      };
      for (const A of segs) {
        const r = Math.min(A.rx, A.rz) * 0.92;   // the arm's own thickness (a little less: skin contact is allowed)
        const a = new V3().setFromMatrixPosition(A.world), y = new V3().setFromMatrixColumn(A.world, 1);
        // the upper arm's top half sits against the chest at the shoulder by build: only its lower half and the
        // forearm can sink into the trunk
        for (let k = 0; k <= 4; k++) {
          const p = a.clone().addScaledVector(y, A.L * ((A.seg === 0 ? 0.5 : 0.1) + (A.seg === 0 ? 0.45 : 0.8) * k / 4));
          test(p, r, A.seg === 0 && k < 3);
        }
      }
      // the hand: wrist, knuckles, finger joints and the fingertip (past the last joint)
      handBones.forEach((b, i) => {
        const p = b.getWorldPosition(new V3());
        test(p, i === 0 ? 0.022 : 0.016, false);   // half the hand's thickness (palm, knuckles)
        if (i === handBones.length - 1 && i > 0) { tip.copy(p).sub(handBones[i - 1].getWorldPosition(new V3())).multiplyScalar(0.9).add(p); test(tip.clone(), 0.008, false); }
      });
      for (const [b2, b3] of tips) { const p = b3.getWorldPosition(new V3()); test(p, 0.009, false); tip.copy(p).sub(b2.getWorldPosition(new V3())).multiplyScalar(0.8).add(p); test(tip.clone(), 0.007, false); }
      if (worst < 0.002 || !wp) break;
      if (!touched) { saved.push([arm, arm.quaternion.clone()]); touched = true; }
      // swing the arm at the shoulder so that point moves out by the overlap
      const sh = arm.getWorldPosition(new V3()), r0 = wp.clone().sub(sh), r1 = r0.clone().add(wd);
      const q = new THREE.Quaternion().setFromUnitVectors(r0.normalize(), r1.normalize());
      const pw = arm.parent.getWorldQuaternion(new THREE.Quaternion()), aw = arm.getWorldQuaternion(new THREE.Quaternion());
      arm.quaternion.copy(pw.invert().multiply(q.multiply(aw)));
      arm.updateMatrixWorld(true);
      updateColliders(col, rig);
    }
  }
  return saved;
}
export function bodyRestore(saved) { if (saved) for (let i = saved.length - 1; i >= 0; i--) { saved[i][0].quaternion.copy(saved[i][1]); saved[i][0].updateMatrixWorld(true); } }

// ---- 2. clothes / hair vs body (vertex shader)
export function collideMesh(col, mesh, rig) {
  if (!col || !mesh || globalThis.__noColShader) return 0;
  let n = 0;
  mesh.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.skeleton.update();
    // rest-pose slack: how far each vertex is already inside the capsules (kept, so the rest pose is unchanged)
    const p = o.geometry.attributes.position, slack = new Float32Array(p.count), loose = new Float32Array(p.count), v = new V3(), tmp = new V3();
    for (let i = 0; i < p.count; i++) {
      o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld);
      let s = 0; for (const C of col.list) s = Math.max(s, pushOut(C, v, 0.004, tmp));
      slack[i] = s; if (s > 0) n++;
      // how loose the cloth is here: its gap to the nearest body capsule at rest (skin-tight 0 .. 5 cm and more 1);
      // only loose cloth (hem, hood, cuffs, hair) is moved by the wind
      let gap = Infinity;
      for (const C of col.list) {
        const l = v.clone().applyMatrix4(C.inv), t = Math.max(0, Math.min(C.L, l.y)), rc = Math.min(C.rx, C.rz);
        const d = new V3(l.x, l.y - t, l.z), e = new V3(l.x / C.rx, (l.y - t) / rc, l.z / C.rz).length();
        gap = Math.min(gap, e > 1e-6 ? d.length() * (1 - 1 / e) : 0);
      }
      loose[i] = Math.max(0, Math.min(1, (gap - 0.008) / 0.045));
    }
    o.geometry.setAttribute('colSlack', new THREE.BufferAttribute(slack, 1));
    o.geometry.setAttribute('windLoose', new THREE.BufferAttribute(loose, 1));
    for (const m of [].concat(o.material)) {
      if (m.userData.collide) continue; m.userData.collide = true;
      const pv = m.onBeforeCompile, pk = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : () => '';
      m.onBeforeCompile = (sh, r) => {
        if (pv) pv(sh, r);
        Object.assign(sh.uniforms, col.uniforms);
        sh.vertexShader = `attribute float colSlack;
attribute float windLoose;
uniform vec4 uWind;
uniform float uWindT;
uniform mat4 uColInv[${MAXC}];
uniform vec4 uColR[${MAXC}];
uniform int uColN;
uniform float uColOn;
` + sh.vertexShader.replace('#include <skinning_vertex>', `#include <skinning_vertex>
if (uColOn > 0.5 || uWind.w > 0.0) {
  vec4 cw = modelMatrix * vec4(transformed, 1.0);
  if (uWind.w > 0.0 && windLoose > 0.0) {
    // relative wind: loose cloth is blown downwind and ripples, the ripples running downstream (travelling wave
    // along the wind; a second, slower wave across breaks the regularity)
    vec3 wd = uWind.xyz;
    float ph = dot(cw.xyz, wd) * 16.0 - uWindT * 21.0;
    float fl = 0.6 + 0.4 * sin(ph) * sin(ph * 0.47 + cw.y * 13.0 + uWindT * 5.0);
    cw.xyz += wd * (uWind.w * windLoose * fl);
    cw.y += uWind.w * windLoose * 0.3 * sin(ph * 1.31 + cw.x * 9.0);
  }
  vec3 acc = vec3(0.0);
  if (uColOn > 0.5)
  for (int i = 0; i < ${MAXC}; i++) {
    if (i >= uColN) break;
    vec3 l = (uColInv[i] * vec4(cw.xyz + acc, 1.0)).xyz;
    float rx = uColR[i].x + 0.004, rz = uColR[i].y + 0.004, L = uColR[i].z, rc = min(rx, rz);
    float t = clamp(l.y, 0.0, L);
    vec3 d = vec3(l.x, l.y - t, l.z);
    float e = length(vec3(d.x / rx, d.y / rc, d.z / rz));
    if (e < 1.0 && e > 1e-4) {
      float depth = length(d) * (1.0 / e - 1.0);
      float extra = depth - colSlack;
      if (extra > 0.0) {
        vec3 dirL = normalize(d);
        acc += transpose(mat3(uColInv[i])) * dirL * extra;
      }
    }
  }
  cw.xyz += acc;
  transformed = (inverse(modelMatrix) * cw).xyz;
}`);
      };
      m.customProgramCacheKey = () => pk() + '|collide';
      m.needsUpdate = true;
    }
  });
  return n;
}
