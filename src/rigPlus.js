// Extended deformation rig for the CloneX body: many more bones, the same look at rest.
// The body's mesh, UVs and shape are untouched; only which bones move each vertex (skin weights) is redistributed,
// and only among bones that sit exactly where the original bones were in the bind pose, so the rest pose is
// identical to the last bit. In a pose, the extra bones take over where linear blend skinning loses volume:
//  1. Mid-joint bones. Wherever a vertex is blended between a bone and its parent (elbow, knee, wrist, ankle,
//     shoulder, hip, every spine and neck joint, every finger and toe knuckle), three bones that turn a quarter,
//     half and three quarters as far as the joint are put in between. A vertex that was 50/50 now follows the
//     half-turned bone alone; one that was 30/70 blends two bones a quarter turn apart instead of two bones a whole
//     bend apart. The skin keeps its thickness round the outside of the bend instead of pinching (the collapsing
//     elbow / knee of plain skinning); on the inside of the fold the old blend is mostly kept (see CREASE).
//  2. Twist ladders. Genesis twists the upper arm, forearm and thigh with one Twist bone blended against its Bend
//     bone. Four more bones between them carry 20/40/60/80 % of the twist, and every vertex is moved to the two
//     rungs that bracket its own twist share, so a forearm turned 90 deg twists along its length like a real one
//     and does not thin out in the middle.
// The extra bones are driven (they follow the joints the poses, the natural layer and the pose editor set), so no
// pose needs to know about them; they are written into the GLB with their skin, so the export keeps the deformation.
import * as THREE from 'three';

const RUNGS = [0.2, 0.4, 0.6, 0.8], MIDS = [0.25, 0.5, 0.75];
const _q = new THREE.Quaternion(), _r = new THREE.Quaternion(), _i = new THREE.Quaternion();

// The inside of a fold (back of the knee, crook of the elbow, palm side of a finger, armpit, front of the hip and
// trunk) is where flesh is pressed together, not where it keeps its round shape. There a half-turned bone would push
// the skin out between the two segments, so on that side the vertex keeps mostly its original blend (which pulls in,
// like flesh being squashed) and the extra bone acts in full only on the outside of the bend. Directions are in the
// bind pose (T-pose, facing +Z, palms down).
const CREASE = [
  [/^[lr]ForearmBend$/, [0, 0, 1]], [/^[lr]Shin$/, [0, 0, -1]], [/^[lr]ThighBend$/, [0, 0, 1]], [/^[lr]ShldrBend$/, [0, -1, 0]],
  [/^[lr]Hand$/, [0, -1, 0]], [/^[lr](Carpal\d|Index\d|Mid\d|Ring\d|Pinky\d)$/, [0, -1, 0]],
  [/^[lr](BigToe|SmallToe\d)(_2)?$|^[lr]Toe$/, [0, -1, 0]], [/^(abdomenLower|abdomenUpper|chestLower|chestUpper|neckLower|neckUpper|head)$/, [0, 0, 1]],
];
const creaseOf = (n) => { for (const [re, d] of CREASE) if (re.test(n)) return new THREE.Vector3(...d); return null; };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function buildRigPlus(rig) {
  let body = null; rig.group.traverse((o) => { if (o.isSkinnedMesh && o.name === 'CloneX_Male_SuitGeo') body = o; });
  if (!body) return null;
  const sk = body.skeleton;
  const meshes = []; rig.group.traverse((o) => { if (o.isSkinnedMesh && o.skeleton === sk) meshes.push(o); });
  const nB = sk.bones.length, index = new Map(sk.bones.map((b, i) => [b, i]));
  // bones that move the body itself: the joints get helpers only between these (not in the face rig)
  const used = new Set();
  { const si = body.geometry.attributes.skinIndex, sw = body.geometry.attributes.skinWeight;
    for (let i = 0; i < si.count; i++) for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > 0) used.add(si.getComponent(i, k)); }
  const isTwist = (b) => /(ShldrTwist|ForearmTwist|ThighTwist)$/.test(b.name);
  const helpers = [], inverses = [], pairs = new Map();   // key "p,c" -> {kind, ...}
  const add = (name, parent, like, likeIdx, drive) => {
    const h = new THREE.Bone(); h.name = name;
    h.position.copy(like.userData.restLocalP || like.position); h.quaternion.copy(like.userData.restLocalQ || like.quaternion); h.scale.copy(like.scale);
    parent.add(h); h.updateMatrixWorld(true);
    h.userData.key = name; h.userData.helper = true; h.userData.helperOf = like; h.userData.drive = drive;
    h.userData.restLocalQ = h.quaternion.clone(); h.userData.restLocalP = h.position.clone();
    helpers.push(h); inverses.push(sk.boneInverses[likeIdx].clone());
    return nB + helpers.length - 1;
  };
  for (const ci of used) {
    const C = sk.bones[ci], P = C.parent;
    if (!P || !P.isBone || !index.has(P) || !used.has(index.get(P))) continue;
    const pi = index.get(P);
    if (isTwist(C)) {
      // twist ladder: rungs are siblings of the Twist bone under the Bend bone, each with a share of its turn
      const ids = RUNGS.map((f, k) => add(`${C.name}_${k + 1}`, P, C, ci, { kind: 'twist', src: C, f }));
      pairs.set(`${pi},${ci}`, { kind: 'twist', ladder: [pi, ...ids, ci], f: [0, ...RUNGS, 1] });
    } else {
      // three in-between bones at a quarter, half and three quarters of the joint's turn
      const ids = MIDS.map((f) => add(`${C.name}_m${Math.round(f * 100)}`, P, C, ci, { kind: 'mid', src: C, f }));
      const J = new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(sk.boneInverses[ci]).invert());
      pairs.set(`${pi},${ci}`, { kind: 'mid', ladder: [pi, ...ids, ci], f: [0, ...MIDS, 1], J, crease: creaseOf(C.name) });
    }
  }
  // the skeleton grows in place, so every mesh bound to it (body, clothes, mechanism skins) sees the new bones
  sk.bones.push(...helpers); sk.boneInverses.push(...inverses);
  sk.boneMatrices = new Float32Array(sk.bones.length * 16);
  if (sk.boneTexture) { sk.boneTexture.dispose(); sk.boneTexture = null; }
  // weights: for each vertex, the strongest parent/child blend is rewritten (others as well when they share no bone)
  const orig = [], plus = [];
  let moved = 0;
  const parentOf = new Map(); for (const k of pairs.keys()) { const [p, c] = k.split(',').map(Number); parentOf.set(c, p); }
  for (const o of meshes) {
    // the skeleton now has more than 255 bones: an 8-bit bone index would wrap, so widen it to 16 bits
    { const a = o.geometry.attributes.skinIndex;
      if (a.isInterleavedBufferAttribute || !(a.array instanceof Uint16Array || a.array instanceof Uint32Array)) {
        const w = new Uint16Array(a.count * 4); for (let v = 0; v < a.count; v++) for (let k = 0; k < 4; k++) w[v * 4 + k] = a.getComponent(v, k);
        o.geometry.setAttribute('skinIndex', new THREE.BufferAttribute(w, 4));
      } }
    { const a = o.geometry.attributes.skinWeight;
      if (a.isInterleavedBufferAttribute || a.normalized || !(a.array instanceof Float32Array)) {
        const w = new Float32Array(a.count * 4); for (let v = 0; v < a.count; v++) for (let k = 0; k < 4; k++) w[v * 4 + k] = a.getComponent(v, k);
        o.geometry.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
      } }
    const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
    orig.push([si.array.slice(), sw.array.slice()]);
    const X = new THREE.Vector3(), pos = o.geometry.attributes.position;
    for (let v = 0; v < si.count; v++) {
      // the vertex's blend as bone -> weight; every change below is a smooth mix of the old and new blend, so
      // neighbouring vertices never jump between two different sets of bones (no seams or folds)
      const B = new Map();
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(v, k); if (w > 0) B.set(si.getComponent(v, k), (B.get(si.getComponent(v, k)) || 0) + w); }
      const cand = [];
      for (const [c, wc] of B) { const p = parentOf.get(c); if (p !== undefined && B.has(p)) cand.push([Math.min(wc, B.get(p)), p, c]); }
      if (!cand.length) continue;
      cand.sort((x, y) => y[0] - x[0]);
      let changed = false;
      for (const [, p, c] of cand) {
        const wp = B.get(p) || 0, wc = B.get(c) || 0, tot = wp + wc; if (tot <= 1e-6) continue;
        const pr = pairs.get(`${p},${c}`), s = wc / tot, R = new Map();   // R: the pair's rewritten blend (sums to 1)
        let a = 1;
        if (pr.kind === 'mid') {
          // a: how far this vertex goes over to the new bone (1 outside the bend, 0.15 deep in the crease)
          if (pr.crease) { X.fromBufferAttribute(pos, v).applyMatrix4(o.bindMatrix).sub(pr.J); const l = X.length(); if (l > 1e-6) a = 1 - 0.85 * smooth(0.15, 0.65, X.dot(pr.crease) / l); }
        } else {
          // near the hip / shoulder the vertex also follows the pelvis or collar: there a full twist folds the skin
          // over the joint (gluteal fold, armpit), so the ladder fades in only where the vertex is wholly in the limb
          a = smooth(0.5, 1.0, tot);
        }
        // the vertex's share of the joint's turn (s) goes to the two ladder bones that bracket it
        { let k = 0; while (k < pr.f.length - 2 && s > pr.f[k + 1]) k++;
          const t = (s - pr.f[k]) / (pr.f[k + 1] - pr.f[k]);
          R.set(pr.ladder[k], 1 - t); R.set(pr.ladder[k + 1], (R.get(pr.ladder[k + 1]) || 0) + t); }
        if (a <= 1e-4) continue;
        B.set(p, wp * (1 - a)); B.set(c, wc * (1 - a));
        for (const [b, w] of R) B.set(b, (B.get(b) || 0) + w * tot * a);
        changed = true;
      }
      if (!changed) continue;
      moved++;
      // back to four influences: the four largest, renormalised
      const top = [...B].filter(([, w]) => w > 1e-6).sort((x, y) => y[1] - x[1]).slice(0, 4);
      const sum = top.reduce((q, [, w]) => q + w, 0);
      for (let k = 0; k < 4; k++) { const e = top[k]; si.setComponent(v, k, e ? e[0] : 0); sw.setComponent(v, k, e ? e[1] / sum : 0); }
    }
    si.needsUpdate = sw.needsUpdate = true;
    plus.push([si.array.slice(), sw.array.slice()]);
  }
  // drive: after everything that sets the joints (poses, natural layer, arm collision), before skinning
  const update = () => {
    for (const h of helpers) {
      const d = h.userData.drive, C = d.src, R = C.userData.restLocalQ;
      if (d.kind === 'mid') {
        h.quaternion.slerpQuaternions(R, C.quaternion, d.f);
        h.position.copy(C.position); h.scale.copy(C.scale);
      } else {
        _r.copy(R).invert().multiply(C.quaternion);   // the Twist bone's turn in its own frame
        h.quaternion.copy(R).multiply(_q.slerpQuaternions(_i, _r, d.f));
        h.position.copy(C.position);
      }
      h.updateMatrixWorld(true);   // from the parent's current matrix, so CPU skinning (floor guard, audits) sees it now
    }
  };
  let on = true;
  const set = (v) => {
    on = !!v;
    meshes.forEach((o, i) => { const s = on ? plus[i] : orig[i]; const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight; si.array.set(s[0]); sw.array.set(s[1]); si.needsUpdate = sw.needsUpdate = true; });
  };
  const nMid = helpers.filter((h) => h.userData.drive.kind === 'mid').length;
  // after a mesh's weights were edited with the extended rig on (garment weight transfer): keep that as its 'on' state
  const recapture = (o) => { const i = meshes.indexOf(o); if (i < 0 || !on) return; const g = o.geometry.attributes; plus[i] = [g.skinIndex.array.slice(), g.skinWeight.array.slice()]; };
  const R = { bones: helpers, meshes, update, set, recapture, get on() { return on; }, stats: { added: helpers.length, mid: nMid, twist: helpers.length - nMid, total: sk.bones.length, verts: moved, meshes: meshes.length } };
  update();
  return R;
}
