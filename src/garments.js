// T-shirt print: the shirt (box-modelled in tools/clonex/blclothes.py) came with a per-face front/back planar UV
// (front 0..0.5 / back 0..1 across 0.4 m, v over 0.9..1.45 m): that sheared the print along a zig-zag at the sides,
// smeared it under the sleeves and stretched it 1.4x vertically. teeUV() lays it out again at load (rest pose):
// the body as one tube unrolled around an elliptical section (arc length, so the density is even all round, one
// seam at the wearer's right side), each sleeve as its own tube below it (seam at the armhole and under the arm),
// in metres -> a canvas sized so a texel is square. Vertices are only split where the corners of faces disagree.
// copies of one vertex (the per-face front/back projection split the shirt along its sides and shoulders) are
// found before the clearance pass, which can push each copy its own way and open teeth along those seams;
// rejoin() then puts every copy back on their mean
export function seamCopies(tee) {
  const pos = tee.geometry.attributes.position, key = new Map();
  for (let i = 0; i < pos.count; i++) { const k = Math.round(pos.getX(i) * 1e5) + ',' + Math.round(pos.getY(i) * 1e5) + ',' + Math.round(pos.getZ(i) * 1e5);
    (key.get(k) || key.set(k, []).get(k)).push(i); }
  const groups = [...key.values()].filter((g) => g.length > 1);
  return { count: groups.length, rejoin() { let moved = 0;
    for (const g of groups) { let x = 0, y = 0, z = 0; for (const i of g) { x += pos.getX(i); y += pos.getY(i); z += pos.getZ(i); }
      x /= g.length; y /= g.length; z /= g.length;
      for (const i of g) { if (Math.hypot(pos.getX(i) - x, pos.getY(i) - y, pos.getZ(i) - z) > 1e-5) moved++; pos.setXYZ(i, x, y, z); } }
    pos.needsUpdate = true; return moved; } };
}
// the neck opening came out saw-toothed (box model + subdivision + the clearance pass): its boundary loop is
// relaxed along itself, and half of each move is passed to the next ring so no crease forms. Rest pose, in place.
export function smoothNeckline(tee, { yMin = 1.25, iters = 24 } = {}) {
  const g = tee.geometry, pos = g.attributes.position, n = pos.count;
  const ix = g.index ? g.index.array : Array.from({ length: n }, (_, i) => i);
  const key = new Map(), wid = new Int32Array(n), groups = [];
  for (let i = 0; i < n; i++) { const k = Math.round(pos.getX(i) * 1e4) + ',' + Math.round(pos.getY(i) * 1e4) + ',' + Math.round(pos.getZ(i) * 1e4);
    let w = key.get(k); if (w === undefined) { w = groups.length; key.set(k, w); groups.push([]); } wid[i] = w; groups[w].push(i); }
  const ec = new Map(), adj = groups.map(() => new Set());
  for (let t = 0; t < ix.length; t += 3) for (let e = 0; e < 3; e++) { const a = wid[ix[t + e]], b = wid[ix[t + (e + 1) % 3]]; if (a === b) continue;
    adj[a].add(b); adj[b].add(a); const k = a < b ? a + '_' + b : b + '_' + a; ec.set(k, (ec.get(k) || 0) + 1); }
  const P = groups.map((gr) => [pos.getX(gr[0]), pos.getY(gr[0]), pos.getZ(gr[0])]), bn = groups.map(() => []);
  for (const [k, c] of ec) if (c === 1) { const [a, b] = k.split('_').map(Number); if (P[a][1] > yMin && P[b][1] > yMin) { bn[a].push(b); bn[b].push(a); } }
  const loop = []; bn.forEach((l, w) => { if (l.length === 2) loop.push(w); });
  if (!loop.length) return 0;
  const orig = loop.map((w) => P[w].slice());
  for (let it = 0; it < iters; it++) { const nx = loop.map((w) => { const [a, b] = bn[w]; return P[w].map((v, d) => v * 0.5 + (P[a][d] + P[b][d]) * 0.25); });
    loop.forEach((w, i) => { P[w] = nx[i]; }); }
  const inLoop = new Set(loop), delta = new Map();
  loop.forEach((w, i) => { const dv = P[w].map((v, d) => v - orig[i][d]);
    for (const nb of adj[w]) if (!inLoop.has(nb)) { const o = delta.get(nb) || [0, 0, 0, 0]; for (let d = 0; d < 3; d++) o[d] += dv[d]; o[3]++; delta.set(nb, o); } });
  for (const [w, o] of delta) for (let d = 0; d < 3; d++) P[w][d] += 0.5 * o[d] / o[3];
  for (const w of [...loop, ...delta.keys()]) for (const i of groups[w]) pos.setXYZ(i, P[w][0], P[w][1], P[w][2]);
  pos.needsUpdate = true;   // normals kept: the moves are a few mm, and a recompute would crease the split seams
  return loop.length;
}
export function teeUV(tee, THREE) {
  const g = tee.geometry, pos = g.attributes.position, n = pos.count;
  const ix = g.index ? Array.from(g.index.array) : Array.from({ length: n }, (_, i) => i);
  const sk = tee.skeleton, joint = (name) => { const i = sk.bones.findIndex((b) => b.name === name); if (i < 0) return null;
    const p = new THREE.Vector3().setFromMatrixPosition(sk.boneInverses[i].clone().invert()).applyMatrix4(tee.bindMatrixInverse);
    return p.y > 10 ? p.multiplyScalar(0.01) : p; };   // the Genesis bind matrices are in cm, the shirt's vertices in m
  const arms = ['l', 'r'].map((side) => { const a = joint(side + 'ShldrBend'), e = joint(side + 'ForearmBend');   // Genesis names if (!a || !e) return null;
    const dir = e.clone().sub(a).normalize(), up = new THREE.Vector3(0, 1, 0).addScaledVector(dir, -dir.y).normalize();
    return { a, dir, up, fr: new THREE.Vector3().crossVectors(dir, up).normalize(), L: 0, r: [] }; });
  const v = new THREE.Vector3(), c = new THREE.Vector3();
  const armBones = new Set(sk.bones.map((b, i) => (/^[lr](ShldrBend|ShldrTwist|ForearmBend)$/.test(b.name) ? i : -1)).filter((i) => i >= 0));
  const si = g.attributes.skinIndex, sw = g.attributes.skinWeight, armW = new Float32Array(n);
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) if (armBones.has(si.getComponent(i, k))) armW[i] += sw.getComponent(i, k);
  const nt = ix.length / 3, sleeveOf = new Int8Array(nt).fill(-1);
  for (let t = 0; t < nt; t++) {
    c.set(0, 0, 0); for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(pos, ix[t * 3 + k])); c.multiplyScalar(1 / 3);
    // a sleeve face is one the upper arm carries (its skin weights), on that arm's side and past the armhole
    let w = 0; for (let k = 0; k < 3; k++) w += armW[ix[t * 3 + k]] / 3;
    arms.forEach((A, s) => { if (A && w > 0.5 && Math.sign(c.x) === Math.sign(A.a.x) && c.clone().sub(A.a).dot(A.dir) > -0.02) sleeveOf[t] = s; });
  }
  // the body's section (chest band, sleeves left out) -> ellipse half-axes and centre depth
  let ax = 0, zMin = 1e9, zMax = -1e9;
  for (let t = 0; t < nt; t++) if (sleeveOf[t] < 0) for (let k = 0; k < 3; k++) { v.fromBufferAttribute(pos, ix[t * 3 + k]);
    if (v.y > 1.1 && v.y < 1.25) { ax = Math.max(ax, Math.abs(v.x)); zMin = Math.min(zMin, v.z); zMax = Math.max(zMax, v.z); } }
  const bz = (zMax - zMin) / 2, cz = (zMax + zMin) / 2;
  const N = 720, arc = new Float64Array(N + 1);   // arc length of the ellipse from the front centre, t in -pi..pi
  for (let i = 1; i <= N; i++) { const t0 = -Math.PI + (i - 1) / N * 2 * Math.PI, t1 = t0 + 2 * Math.PI / N;
    arc[i] = arc[i - 1] + Math.hypot(ax * (Math.sin(t1) - Math.sin(t0)), bz * (Math.cos(t1) - Math.cos(t0))); }
  const P = arc[N], sOf = (t) => { const f = (t + Math.PI) / (2 * Math.PI) * N, i = Math.min(N - 1, Math.floor(f)); return arc[i] + (arc[i + 1] - arc[i]) * (f - i) - P / 2; };
  arms.forEach((A, s) => { if (!A) return; A.d0 = 1e9;
    for (let t = 0; t < nt; t++) if (sleeveOf[t] === s) for (let k = 0; k < 3; k++) { v.fromBufferAttribute(pos, ix[t * 3 + k]); const d = v.clone().sub(A.a).dot(A.dir);
      A.d0 = Math.min(A.d0, d); A.L = Math.max(A.L, d); A.r.push(v.clone().sub(A.a).addScaledVector(A.dir, -d).length()); }
    A.L -= A.d0; A.r.sort((p, q) => p - q); A.R = A.r[A.r.length >> 1] || 0.06; delete A.r; });
  const L = Math.max(...arms.map((A) => (A ? A.L : 0))) + 0.01, H = 0.55;      // metres: torso height, sleeve strip
  const k = L / (H + L);                                                       // v: sleeves 0..k, body k..1
  const uv = new Float32Array(ix.length * 2);
  for (let t = 0; t < nt; t++) {
    const s = sleeveOf[t], cu = [0, 0, 0], cv = [0, 0, 0];
    for (let q = 0; q < 3; q++) { v.fromBufferAttribute(pos, ix[t * 3 + q]);
      if (s < 0) { cu[q] = 0.25 + sOf(Math.atan2(v.x / ax, (v.z - cz) / bz)) / P; cv[q] = k + (v.y - 0.9) / H * (1 - k); }
      else { const A = arms[s], r = v.clone().sub(A.a), d = r.dot(A.dir);
        cu[q] = Math.atan2(r.dot(A.fr), r.dot(A.up)); cv[q] = k - (d - A.d0) / (H + L); } }
    if (s < 0) { const lo = Math.min(...cu); for (let q = 0; q < 3; q++) { cu[q] = ((cu[q] % 1) + 1) % 1; }
      if (Math.max(...cu) - Math.min(...cu) > 0.5) for (let q = 0; q < 3; q++) if (cu[q] < 0.5) cu[q] += 1; void lo; }
    else { if (Math.max(...cu) - Math.min(...cu) > Math.PI) for (let q = 0; q < 3; q++) if (cu[q] < 0) cu[q] += 2 * Math.PI;
      for (let q = 0; q < 3; q++) cu[q] = (s === 0 ? 0.25 : 0.75) + cu[q] * arms[s].R / P; }
    for (let q = 0; q < 3; q++) { uv[(t * 3 + q) * 2] = cu[q]; uv[(t * 3 + q) * 2 + 1] = 1 - cv[q]; }   // canvas row = (1 - v) H, flipY off
  }
  // corners -> vertices: reuse a vertex while its uv agrees, else copy it (all attributes, morphs too)
  const key = new Map(), src = [], nix = new Uint32Array(ix.length), nuv = [];
  for (let i = 0; i < ix.length; i++) { const kk = ix[i] + ':' + Math.round(uv[i * 2] * 1e5) + ':' + Math.round(uv[i * 2 + 1] * 1e5);
    let j = key.get(kk); if (j === undefined) { j = src.length; key.set(kk, j); src.push(ix[i]); nuv.push(uv[i * 2], uv[i * 2 + 1]); } nix[i] = j; }
  const copy = (a) => { const o = new a.array.constructor(src.length * a.itemSize); for (let j = 0; j < src.length; j++) for (let e = 0; e < a.itemSize; e++) o[j * a.itemSize + e] = a.array[src[j] * a.itemSize + e];
    return new THREE.BufferAttribute(o, a.itemSize, a.normalized); };
  for (const name of Object.keys(g.attributes)) if (name !== 'uv') g.setAttribute(name, copy(g.attributes[name]));
  for (const name of Object.keys(g.morphAttributes)) g.morphAttributes[name] = g.morphAttributes[name].map(copy);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(nuv, 2)); g.setIndex(new THREE.BufferAttribute(nix, 1));
  g.computeBoundingBox(); g.computeBoundingSphere();
  const W = 2048;
  tee.userData.layout = { P, H, L, k, W, Hpx: Math.round(W * (H + L) / P) };
  return { verts: [n, src.length], P: +P.toFixed(3), sleeveLen: +L.toFixed(3), sleeveR: arms.map((A) => A && +A.R.toFixed(3)) };
}
export function drawTee(tee, { color = '#f2f2f2', img = null, scale = 0.85, pattern = null } = {}) {
  const c = tee.userData.canvas, g = c.getContext('2d');
  g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
  if (pattern) { g.save(); const s = c.width / tee.userData.layout.P * 0.25 / pattern.width; g.scale(s, s); g.fillStyle = g.createPattern(pattern, 'repeat'); g.fillRect(0, 0, c.width / s, c.height / s); g.restore(); }
  if (img) {
    // chest area on the front: x -0.15..0.15 m round the body (x scale), top at y 1.31 m, 0.26 m tall (x scale)
    const Lo = tee.userData.layout, pxU = c.width / Lo.P, pxV = c.height / (Lo.H + Lo.L), vTop = Lo.k + (1.31 - 0.9) / Lo.H * (1 - Lo.k);
    const box = { x: c.width * 0.25 - 0.15 * scale * pxU, w: 0.3 * scale * pxU, yTop: (1 - vTop) * c.height, h: 0.26 * scale * pxV };
    const r = Math.min(box.w / img.width, box.h / img.height), w = img.width * r, h = img.height * r;
    g.drawImage(img, box.x + (box.w - w) / 2, box.yTop, w, h);
  }
  tee.material.map.needsUpdate = true;
}
