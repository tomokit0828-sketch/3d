// Hair secondary motion as spring bones (the scheme VRM SpringBone uses), per joint of every hair chain:
//   next tail = tail + (tail - prev tail) * (1 - drag)          inertia, with air drag
//             + rest direction * stiffness * dt                 the lock springs back to its styled shape
//             + gravity * dt                                    hair hangs
//   then the tail is kept at the bone's length from its head and outside the colliders (head, neck, shoulders,
//   chest), and the bone is turned from its rest direction onto the new one. Fixed 1/120 s substeps.
// Colliders follow their bones. A tail never gets closer to a collider centre than it sits at rest, so the styled
// shape is never pushed, while swings into the head, face or shoulders are stopped.
import * as THREE from 'three';

export const SPRING = { stiffness: 2.4, tipSoft: 0.4, drag: 0.5, gravity: 0.3, maxAngle: 50, wind: 0, windDir: new THREE.Vector3(0, 0, -1) };

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _h = new THREE.Vector3(), _q = new THREE.Quaternion(), _pq = new THREE.Quaternion();
const _m = new THREE.Matrix4();

export function createSpringHair(rig, chains) {
  // colliders: sphere centres taken at rest in world space, stored in their bone's frame
  const mk = (key, off, r) => {
    const b = rig.map[key]; if (!b) return null;
    b.updateWorldMatrix(true, false);
    const cw = b.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(...off));
    return { b, local: cw.clone().applyMatrix4(_m.copy(b.matrixWorld).invert()), r, w: cw.clone() };
  };
  const hp = rig.map.Head.getWorldPosition(new THREE.Vector3());
  const eye = rig.map.LeftEye ? rig.map.LeftEye.getWorldPosition(new THREE.Vector3()) : hp.clone().add(new THREE.Vector3(0, 0.08, 0.05));
  const cols = [
    mk('Head', [0, eye.y - hp.y + 0.005, eye.z - hp.z - 0.045], 0.098),     // skull
    mk('Head', [0, eye.y - hp.y - 0.06, eye.z - hp.z - 0.01], 0.07),       // jaw and cheeks
    mk('Neck', [0, 0.02, 0], 0.055),
    mk('LeftShoulder', [0.05, 0.02, 0], 0.075), mk('RightShoulder', [-0.05, 0.02, 0], 0.075),
    mk('Spine2', [0, 0.06, 0.0], 0.12),
  ].filter(Boolean);
  const st = chains.map((ch) => {
    const segs = ch.bones.map((b) => {
      const child = b.children.find((x) => x.isBone);
      const tailLocal = child.position.clone();
      b.updateWorldMatrix(true, false); child.updateWorldMatrix(true, false);
      const tail = child.getWorldPosition(new THREE.Vector3()), head = b.getWorldPosition(new THREE.Vector3());
      const minD = cols.map((c) => Math.max(0, Math.min(c.r, tail.distanceTo(c.w) - 0.004)));
      return { b, child, axis: tailLocal.clone().normalize(), len: head.distanceTo(tail), tail: tail.clone(), prev: tail.clone(), minD };
    });
    return { ch, segs };
  });
  let acc = 0, t = 0;
  function reset() { for (const s of st) for (const g of s.segs) { g.child.updateWorldMatrix(true, false); g.child.getWorldPosition(g.tail); g.prev.copy(g.tail); } }
  function step(dt) {
    t += dt;
    for (const c of cols) { c.b.updateWorldMatrix(true, false); c.w.copy(c.local).applyMatrix4(c.b.matrixWorld); }
    const gust = SPRING.wind * (0.6 + 0.4 * Math.sin(t * 1.7) * Math.sin(t * 0.61 + 1));
    for (const s of st) {
      const n = s.segs.length;
      s.segs.forEach((g, i) => {
        const b = g.b;
        b.parent.updateWorldMatrix(true, false);
        b.parent.getWorldQuaternion(_pq);
        _q.copy(_pq).multiply(b.quaternion);                        // the bone as animated (its styled / posed rotation)
        const rest = _v.copy(g.axis).applyQuaternion(_q);           // where its tail points without dynamics
        b.updateWorldMatrix(false, false); b.getWorldPosition(_h);
        const k = SPRING.stiffness * (1 - SPRING.tipSoft * i / Math.max(1, n - 1));
        const next = _w.copy(g.tail).addScaledVector(_w.clone().copy(g.tail).sub(g.prev), 1 - SPRING.drag)
          .addScaledVector(rest, k * dt).add(new THREE.Vector3(0, -SPRING.gravity * dt, 0))
          .addScaledVector(SPRING.windDir, gust * dt);
        // length, a cone round the rest direction (a lock bends, it does not fold over), colliders, length again
        next.sub(_h).setLength(g.len);
        const rn = rest.clone().normalize(), ang = next.angleTo(rn), lim = THREE.MathUtils.degToRad(SPRING.maxAngle) * (0.7 + 0.3 * i / Math.max(1, n - 1));
        if (ang > lim) { const ax = new THREE.Vector3().crossVectors(rn, next).normalize(); next.copy(rn).applyAxisAngle(ax, lim).multiplyScalar(g.len); }
        next.add(_h);
        cols.forEach((c, j) => {
          const R = g.minD[j]; if (R <= 0) return;
          const d = next.distanceTo(c.w);
          if (d < R) next.sub(c.w).setLength(R).add(c.w);
        });
        next.sub(_h).setLength(g.len).add(_h);
        g.prev.copy(g.tail); g.tail.copy(next);
        // turn the bone: rest direction -> new direction, in world, then back into the parent's frame
        const nd = next.clone().sub(_h).normalize();
        const turn = new THREE.Quaternion().setFromUnitVectors(rest.clone().normalize(), nd);
        const wq = turn.multiply(_q);
        b.quaternion.copy(_pq.invert().multiply(wq));
        b.updateMatrixWorld(true);
      });
    }
  }
  // the whole body was carried by d (root motion, or the root put back home with the camera): the hair keeps its
  // momentum relative to the head, so a jump of the frame is not felt as a jerk
  function shift(d) { for (const s of st) for (const g of s.segs) { g.tail.add(d); g.prev.add(d); } }
  return {
    st, cols, reset, shift,
    update(dt) {
      if (dt <= 0) return;
      acc = Math.min(acc + dt, 0.1);
      const h = 1 / 120;
      // each substep starts from the animated pose (the bones' own rotations are the spring's rest)
      const base = st.map((s) => s.segs.map((g) => g.b.quaternion.clone()));
      while (acc >= h) {
        st.forEach((s, i) => s.segs.forEach((g, j) => g.b.quaternion.copy(base[i][j])));
        step(h); acc -= h;
      }
    },
  };
}
