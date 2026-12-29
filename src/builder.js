// Geometry accumulation with per-vertex skin weights (bone-name maps).
import * as THREE from 'three';
import { V, mirrorW } from './util.js';
import { GLOBAL_SCALE } from './rig.js';

export class Part {
  constructor(name) {
    this.name = name;
    this.pos = []; this.uv = []; this.col = []; this.w = []; this.idx = [];
    this.hasColor = false;
  }
  get count() { return this.pos.length; }
  add(p, w, uv = [0, 0], col = null) {
    this.pos.push(p.clone());
    this.w.push(w);
    this.uv.push(uv);
    this.col.push(col);
    if (col) this.hasColor = true;
    return this.pos.length - 1;
  }
  tri(a, b, c) { this.idx.push(a, b, c); }
  quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }

  /**
   * Grid of rows x cols vertices given by fn(i, j) -> {p, w, uv, col}.
   * wrapCols: connect last column to the first (no seam duplicate).
   * flip: reverse winding.
   */
  grid(rows, cols, fn, { wrapCols = false, flip = false } = {}) {
    const base = this.count;
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const v = fn(i, j);
      this.add(v.p, v.w, v.uv || [j / (cols - 1), i / (rows - 1)], v.col || null);
    }
    const cmax = wrapCols ? cols : cols - 1;
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cmax; j++) {
      const j1 = (j + 1) % cols;
      const a = base + i * cols + j, b = base + i * cols + j1;
      const c = base + (i + 1) * cols + j1, d = base + (i + 1) * cols + j;
      if (flip) this.quad(a, d, c, b); else this.quad(a, b, c, d);
    }
    return base;
  }

  /** Close a ring (indices) with a fan to a centre vertex. */
  cap(ring, center, w, flip = false, uv = [0.5, 0.5], col = null) {
    const c = this.add(center, w, uv, col);
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k], b = ring[(k + 1) % ring.length];
      if (flip) this.tri(c, b, a); else this.tri(c, a, b);
    }
  }

  /** Append an existing BufferGeometry (already in world space) with a weight fn. */
  addGeometry(geo, wfn, colFn = null) {
    const g = geo.index ? geo : geo;
    const pa = g.attributes.position, ua = g.attributes.uv;
    const base = this.count;
    for (let i = 0; i < pa.count; i++) {
      const p = V(pa.getX(i), pa.getY(i), pa.getZ(i));
      this.add(p, wfn(p), ua ? [ua.getX(i), ua.getY(i)] : [0, 0], colFn ? colFn(p) : null);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.idx.push(base + g.index.getX(i));
    else for (let i = 0; i < pa.count; i++) this.idx.push(base + i);
  }

  /** Append a mirrored copy (x -> -x, L<->R weights, winding reversed). */
  mirrorAppend(from = 0, idxFrom = 0, flipU = false) {
    const n = this.count;
    const map = new Map();
    for (let i = from; i < n; i++) {
      const p = this.pos[i];
      const uv = flipU ? [1 - this.uv[i][0], this.uv[i][1]] : this.uv[i];
      map.set(i, this.add(V(-p.x, p.y, p.z), mirrorW(this.w[i]), uv, this.col[i]));
    }
    const ni = this.idx.length;
    for (let k = idxFrom; k < ni; k += 3) {
      this.idx.push(map.get(this.idx[k]), map.get(this.idx[k + 2]), map.get(this.idx[k + 1]));
    }
  }

  merge(other) {
    const base = this.count;
    for (let i = 0; i < other.count; i++) this.add(other.pos[i], other.w[i], other.uv[i], other.col[i]);
    for (const i of other.idx) this.idx.push(base + i);
  }

  toGeometry(boneIndex, { weld = true, defaultColor = [1, 1, 1] } = {}) {
    const n = this.count;
    const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    const col = this.hasColor ? new Float32Array(n * 3) : null;
    for (let i = 0; i < n; i++) {
      const p = this.pos[i];
      pos.set([p.x * GLOBAL_SCALE, p.y * GLOBAL_SCALE, p.z * GLOBAL_SCALE], i * 3);
      uv.set(this.uv[i], i * 2);
      if (col) col.set(this.col[i] || defaultColor, i * 3);
      const ent = Object.entries(this.w[i]).filter(([, v]) => v > 1e-4);
      ent.sort((a, b) => b[1] - a[1]);
      const top = ent.slice(0, 4);
      let s = top.reduce((a, [, v]) => a + v, 0);
      if (s <= 0) throw new Error(`${this.name}: vertex ${i} has no weights`);
      top.forEach(([name, v], k) => {
        const bi = boneIndex[name];
        if (bi === undefined) throw new Error(`${this.name}: unknown bone ${name}`);
        si[i * 4 + k] = bi; sw[i * 4 + k] = v / s;
      });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (this.bakeW) { const bk = new Float32Array(n * 4); bk.set(this.bakeW.subarray(0, Math.min(n * 4, this.bakeW.length))); g.setAttribute('bakeW', new THREE.BufferAttribute(bk, 4)); }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    computeNormals(g, weld);
    // post-normal hooks: (normalAttr, positionAttr) -> void (e.g. anime proxy-normal transfer on the face)
    for (const f of this.normalHooks || []) f(g.attributes.normal, g.attributes.position);
    return g;
  }
}

/** Area-weighted normals, optionally welded across vertices that share a position. */
export function computeNormals(g, weld = true) {
  const pa = g.attributes.position;
  const n = pa.count;
  const idx = g.index.array;
  const keyOf = new Int32Array(n);
  if (weld) {
    const m = new Map();
    for (let i = 0; i < n; i++) {
      const k = `${Math.round(pa.getX(i) * 2e4)},${Math.round(pa.getY(i) * 2e4)},${Math.round(pa.getZ(i) * 2e4)}`;
      let id = m.get(k);
      if (id === undefined) { id = i; m.set(k, i); }
      keyOf[i] = id;
    }
  } else for (let i = 0; i < n; i++) keyOf[i] = i;
  const acc = new Float32Array(n * 3);
  const a = V(), b = V(), c = V(), e1 = V(), e2 = V(), fn = V();
  for (let t = 0; t < idx.length; t += 3) {
    const i0 = idx[t], i1 = idx[t + 1], i2 = idx[t + 2];
    a.fromBufferAttribute(pa, i0); b.fromBufferAttribute(pa, i1); c.fromBufferAttribute(pa, i2);
    e1.subVectors(b, a); e2.subVectors(c, a); fn.crossVectors(e1, e2);
    for (const i of [i0, i1, i2]) {
      const k = keyOf[i] * 3;
      acc[k] += fn.x; acc[k + 1] += fn.y; acc[k + 2] += fn.z;
    }
  }
  const nor = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const k = keyOf[i] * 3;
    let x = acc[k], y = acc[k + 1], z = acc[k + 2];
    const l = Math.hypot(x, y, z) || 1;
    nor[i * 3] = x / l; nor[i * 3 + 1] = y / l; nor[i * 3 + 2] = z / l;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
}

/** Transform a BufferGeometry (non-skinned helper geometry) to a world matrix. */
export function placed(geo, pos, quat = new THREE.Quaternion(), scale = V(1, 1, 1)) {
  const m = new THREE.Matrix4().compose(pos, quat, scale);
  const g = geo.clone();
  g.applyMatrix4(m);
  return g;
}
