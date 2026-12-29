// 描画の軽量化: the machine is thousands of small parts, each drawn on its own (and drawn again by the ambient-occlusion
// pass), which is what makes the full deployment heavy. Parts that never move against their carrier (the nearest
// thing that does move: a bone, a hinge group, a cylinder) are merged into one mesh per carrier and material. Which
// parts move is measured, not guessed: every object's local transform and visibility are recorded, the machine is run
// through its motions (exercise), and anything that changed is kept separate.
// The originals stay in the scene on a layer the cameras do not draw, so the drive / interference check and the fault
// display still see every single part.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const HIDDEN_LAYER = 31;

// roots: groups to batch. exercise(sample): run the machine through its motions, calling sample() at each state.
export function batchStatic(roots, exercise, keep) {
  const objs = [];
  for (const r of roots) r.traverse((o) => objs.push(o));
  const s0 = objs.map((o) => [o.position.clone(), o.quaternion.clone(), o.scale.clone(), o.visible]);
  const moved = new Set();
  const sample = () => objs.forEach((o, i) => {
    if (moved.has(o)) return;
    const [p, q, s, v] = s0[i];
    if (o.visible !== v || o.position.distanceToSquared(p) > 1e-14 || Math.abs(o.quaternion.dot(q)) < 1 - 1e-9 || o.scale.distanceToSquared(s) > 1e-14) moved.add(o);
  });
  exercise(sample);
  // objects added while exercising (lazy parts) are new to the record: leave them alone
  const known = new Set(objs);
  const rootSet = new Set(roots);
  const groups = new Map();
  const rel = new THREE.Matrix4();
  for (const m of objs) {
    if (!m.isMesh || m.isSkinnedMesh || m.isInstancedMesh || moved.has(m) || m.children.length || !m.visible) continue;
    if (m.userData.ram || m.userData.noBatch || m.morphTargetInfluences || Array.isArray(m.material) || m.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) continue;
    if (keep && keep(m)) continue;
    const g = m.geometry; if (!g || !g.attributes.position || g.attributes.position.count === 0) continue;
    // a part drawn from a range of a shared buffer (the part library) would bring the whole buffer with it
    if (g.groups.length || g.drawRange.start > 0 || g.drawRange.count !== Infinity || (g.index ? g.index.count : g.attributes.position.count) > 60000) continue;
    // the carrier: up the parents until one that moves, a bone, or a root
    rel.identity(); m.updateMatrix(); rel.copy(m.matrix);
    let p = m.parent, ok = true;
    while (p) {
      if (moved.has(p) || p.isBone || rootSet.has(p) || !known.has(p)) break;
      if (!p.visible) { ok = false; break; }
      p.updateMatrix(); rel.premultiply(p.matrix); p = p.parent;
    }
    if (!ok || !p) continue;
    const sig = Object.keys(g.attributes).sort().join(',') + (g.index ? '|i' : '|n');
    const key = p.uuid + '|' + m.material.uuid + '|' + sig + '|' + (m.castShadow ? 1 : 0) + (m.receiveShadow ? 1 : 0) + (m.frustumCulled ? 1 : 0);
    if (!groups.has(key)) groups.set(key, { carrier: p, mat: m.material, list: [] });
    groups.get(key).list.push({ m, mx: rel.clone() });
  }
  let merged = 0, made = 0;
  for (const { carrier, mat, list } of groups.values()) {
    if (list.length < 2) continue;
    const geos = list.map(({ m, mx }) => { const g = m.geometry.clone(); for (const k of Object.keys(g.morphAttributes)) delete g.morphAttributes[k]; g.applyMatrix4(mx); return g; });
    let G = null; try { G = mergeGeometries(geos, false); } catch (e) { G = null; }
    geos.forEach((g) => g.dispose());
    if (!G) continue;
    const o = new THREE.Mesh(G, mat); const f = list[0].m;
    o.name = 'MechBatch:' + (carrier.name || 'part'); o.castShadow = f.castShadow; o.receiveShadow = f.receiveShadow; o.frustumCulled = f.frustumCulled;
    o.userData.noExport = true; o.userData.batch = true; o.renderOrder = f.renderOrder;
    carrier.add(o);
    for (const { m } of list) { m.layers.set(HIDDEN_LAYER); m.userData.batchedInto = o; }
    merged += list.length; made++;
  }
  for (const r of roots) r.userData.batched = true;
  return { merged, made, moved: moved.size };
}
