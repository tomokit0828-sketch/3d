// Bake the reference-sheet projection (bake.js) into UV textures, so the exported GLB carries the sheet's
// colours in any viewer, not only in this app's shader.
//  - every mesh gets its own atlas UV: one square cell per quad (two triangles sharing an edge), one per lone triangle
//  - the projection is evaluated per texel in UV space with view-independent weights (rest normal facing each view)
//  - projected colour goes to the emissive texture, the procedural base colour (where nothing is projected) to the
//    base-colour texture; hair and eyeballs are exported unlit (the sheet already carries their shading)
import * as THREE from 'three';
import { HC, HS } from './headDims.js';
import { GLOBAL_SCALE } from './rig.js';
import { bakeReference } from './bake.js';

/** Re-mesh an indexed geometry into atlas cells. Returns a new indexed geometry with attribute 'auv' (atlas). */
function atlasize(geo, TEX) {
  const idx = geo.index.array, nt = idx.length / 3;
  const cells = [];   // [kind, t]
  for (let t = 0; t < nt; t++) {
    if (t + 1 < nt) {
      const A = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]], B = [idx[t * 3 + 3], idx[t * 3 + 4], idx[t * 3 + 5]];
      const sh = A.filter((x) => B.includes(x));
      if (sh.length === 2) { cells.push([2, t, A, B, sh]); t++; continue; }
    }
    cells.push([1, t, [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]]]);
  }
  const g = Math.ceil(Math.sqrt(cells.length)), s = TEX / g, pad = Math.min(1.5, s * 0.2);
  const src = [], auv = [], newIdx = [];
  const cellUV = (k, fx, fy) => {
    const cx = k % g, cy = Math.floor(k / g);
    return [(cx * s + pad + fx * (s - 2 * pad)) / TEX, (cy * s + pad + fy * (s - 2 * pad)) / TEX];
  };
  const put = (v, uv) => { src.push(v); auv.push(uv[0], uv[1]); return src.length - 1; };
  cells.forEach((c, k) => {
    if (c[0] === 2) {
      const [, , A, B, sh] = c;
      // A = (s1, u1, s2) in winding order with s1 -> s2 the shared diagonal
      let i = A.findIndex((x) => !sh.includes(x));
      const u1 = A[i], s2 = A[(i + 1) % 3], s1 = A[(i + 2) % 3], u2 = B.find((x) => !sh.includes(x));
      const a = put(s1, cellUV(k, 0, 0)), b = put(u1, cellUV(k, 1, 0)), cc = put(s2, cellUV(k, 1, 1)), d = put(u2, cellUV(k, 0, 1));
      newIdx.push(a, b, cc);
      // keep B's original winding
      const ord = B.map((x) => (x === s1 ? a : x === s2 ? cc : d));
      newIdx.push(...ord);
    } else {
      const [, , A] = c;
      const a = put(A[0], cellUV(k, 0, 0)), b = put(A[1], cellUV(k, 1, 0)), cc = put(A[2], cellUV(k, 1, 1));
      newIdx.push(a, b, cc);
    }
  });
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(geo.attributes)) {
    if (name === 'tangent') continue;
    const n = attr.itemSize, arr = new attr.array.constructor(src.length * n);
    for (let i = 0; i < src.length; i++) for (let k = 0; k < n; k++) arr[i * n + k] = attr.array[src[i] * n + k];
    out.setAttribute(name, new THREE.BufferAttribute(arr, n, attr.normalized));
  }
  // blendshapes follow the re-meshed vertices
  for (const [name, list] of Object.entries(geo.morphAttributes)) {
    out.morphAttributes[name] = list.map((attr) => {
      const n = attr.itemSize, arr = new Float32Array(src.length * n);
      for (let i = 0; i < src.length; i++) for (let k = 0; k < n; k++) arr[i * n + k] = attr.array[src[i] * n + k];
      return new THREE.Float32BufferAttribute(arr, n);
    });
  }
  out.morphTargetsRelative = geo.morphTargetsRelative;
  out.setAttribute('auv', new THREE.Float32BufferAttribute(auv, 2));
  out.setIndex(newIdx);
  // keep material groups (remapped: cells keep triangle order, so group ranges stay valid)
  for (const gr of geo.groups) out.addGroup(gr.start, gr.count, gr.materialIndex);
  return out;
}

const VS = /* glsl */`
attribute vec2 auv;
attribute vec4 bakeW;
#ifdef HAS_COLOR
attribute vec3 color;
#endif
uniform vec4 hcGS; uniform float hs;
varying vec3 vRest; varying vec3 vN; varying vec3 vCol; varying vec2 vOuv; varying float vPm;
void main() {
  vRest = (position / hcGS.w - hcGS.xyz) / hs;
  vN = normal; vOuv = uv;
#ifdef HAS_COLOR
  vCol = color;
#else
  vCol = vec3(1.0);
#endif
  vPm = bakeW.x + bakeW.y + bakeW.z + bakeW.w;
  gl_Position = vec4(auv * 2.0 - 1.0, 0.0, 1.0);
}`;

const FS = /* glsl */`
uniform sampler2D sheet, dep0, dep1, dep2, dep3, baseMap;
uniform int outMode;     // 0 base colour, 1 emissive (projection), 2 unlit (projection, carve -> alpha)
uniform int baseMode;    // 0 vertex colour, 1 jacket map (darkened, chest print kept), 2 none
uniform float carve;
uniform float EXPO;
uniform float HULL;
uniform float RMIX;
varying vec3 vRest; varying vec3 vN; varying vec3 vCol; varying vec2 vOuv; varying float vPm;
vec2 sheetUV(int v, vec3 p) {
  float col = v == 0 ? 168.0 + p.x * 1420.0 : v == 1 ? 172.0 + p.z * 1420.0 : v == 2 ? 164.0 - p.z * 1420.0 : 168.0 - p.x * 1420.0;
  float row = 235.0 - p.y * 1420.0;
  vec2 ch = v == 0 ? vec2(190.5, 167.0) : v == 1 ? vec2(300.0, 304.0) : v == 2 ? vec2(35.0, 31.0) : vec2(145.5, 168.0);
  float x = ch.x + (col - ch.y) / 1.26 + float(v) * 336.0;
  x = clamp(x, float(v) * 336.0 + 0.5, float(v) * 336.0 + 335.5);
  float y = 295.0 + (row - 284.0) / 1.26;
  return vec2(x / 1344.0, 1.0 - y / 756.0);
}
vec3 VD(int v) { return v == 0 ? vec3(0., 0., 1.) : v == 1 ? vec3(-1., 0., 0.) : v == 2 ? vec3(1., 0., 0.) : vec3(0., 0., -1.); }
float vis(int v, vec3 p, float f) {
  vec3 d = VD(v);
  float col = v == 0 ? 168.0 + p.x * 1420.0 : v == 1 ? 172.0 + p.z * 1420.0 : v == 2 ? 164.0 - p.z * 1420.0 : 168.0 - p.x * 1420.0;
  vec2 uv = vec2((col + 112.0) * 2.0 / 1120.0, (235.0 - p.y * 1420.0) * 2.0 / 1512.0);
  if (295.0 + ((235.0 - p.y * 1420.0) - 284.0) / 1.26 > 640.0) return 0.0;
  float zb = v == 0 ? texture2D(dep0, uv).r : v == 1 ? texture2D(dep1, uv).r : v == 2 ? texture2D(dep2, uv).r : texture2D(dep3, uv).r;
  return dot(p, d) < zb - (0.0012 + 0.002 * (1.0 - abs(f))) ? 0.0 : 1.0;
}
vec3 toSRGB(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec3 n = normalize(vN);
  if (carve > 0.5) n = normalize(mix(n, normalize(vRest - vec3(0.0, -0.01, 0.0)), RMIX));
  vec4 W; vec4 F;
  for (int v = 0; v < 4; v++) { float f = dot(n, VD(v)); F[v] = f; W[v] = f > -0.2 ? vis(v, vRest, f) * pow(max(f, 0.02), EXPO) : 0.0; }
  float ws = W.x + W.y + W.z + W.w;
  vec3 c; float a = 1.0;
  if (ws > 1e-9) {
    // consensus pick: each view that sees this texel proposes its own sheet colour; take the proposal that is
    // within the match threshold of the most screen area summed over all views (area ~ visibility x facing)
    vec3 C[4]; vec4 A;
    for (int v = 0; v < 4; v++) { C[v] = toSRGB(texture2D(sheet, sheetUV(v, vRest)).rgb); A[v] = W[v] > 0.0 ? max(F[v], 0.0) : 0.0; }
    int best = 0; float bs = -1.0;
    for (int k = 0; k < 4; k++) {
      if (A[k] <= 0.0) continue;
      if (max(C[k].r, max(C[k].g, C[k].b)) < 0.08 && C[k].r - C[k].g < 0.03) continue;   // background: never a colour candidate
      float sc = 0.0;
      for (int v = 0; v < 4; v++) { vec3 dd = abs(C[k] - C[v]); if ((dd.r + dd.g + dd.b) / 3.0 < 9.0 / 255.0) sc += A[v]; }
      sc += 0.05 * A[k];
      if (sc > bs) { bs = sc; best = k; }
    }
    if (bs < 0.0) { vec3 rd = normalize(vRest - vec3(0.0, -0.01, 0.0)); float bf = -9.0; for (int v = 0; v < 4; v++) { float q = dot(rd, VD(v)); if (q > bf) { bf = q; best = v; } } }
    c = texture2D(sheet, sheetUV(best, vRest)).rgb;
  } else {
    // seen by no view: take the view the surface faces most (gaps under the fringe get the drawn colour)
    // pick by position around the head, not by the normal (inner layers face inward)
    vec3 rd = normalize(vRest - vec3(0.0, -0.01, 0.0));
    int best = 0; float bf = dot(rd, VD(0));
    for (int v = 1; v < 4; v++) { float q = dot(rd, VD(v)); if (q > bf) { bf = q; best = v; } }
    c = texture2D(sheet, sheetUV(best, vRest)).rgb;
    // (no carve here: texels no view sees are crevices between strands, cutting them opens slits)
  }
  if (carve > 0.5) {
    // static texture: no view-dependent carve is possible, so trim the hair to the sheet's visual hull
    // (a hair point must fall inside the drawn silhouette in every view)
    for (int v = 0; v < 4; v++) {
      // background test with a ~2 px margin (the shell is slightly inflated; ridge crests at another view's
      // silhouette must not be punched out as dots)
      vec2 su = sheetUV(v, vRest); float bgc = 1.0;
      for (int k = 0; k < 5; k++) {
        vec2 o = k == 0 ? vec2(0.0) : k == 1 ? vec2(2.0, 0.0) : k == 2 ? vec2(-2.0, 0.0) : k == 3 ? vec2(0.0, 2.0) : vec2(0.0, -2.0);
        vec3 sv = texture2D(sheet, su + o / vec2(1344.0, 756.0)).rgb;
        if (!(max(sv.r, max(sv.g, sv.b)) < 0.02 && sv.r - sv.g < 0.006)) bgc = 0.0;
      }
      if (HULL > 0.5 && bgc > 0.5) a = 0.0;   // background: dark AND unsaturated (hair shadows are deep red)
    }
  }
  float pm = clamp(vPm * 2.0, 0.0, 1.0) * smoothstep(640.0, 590.0, 295.0 + ((235.0 - vRest.y * 1420.0) - 284.0) / 1.26);
  vec3 base = vCol; float keep = 0.0;
  if (baseMode == 1) {
    vec3 m = texture2D(baseMap, vOuv).rgb;
    keep = smoothstep(0.05, 0.18, max(m.r, max(m.g, m.b)) - min(m.r, min(m.g, m.b)));
    base = mix(m * 0.42, m, keep);
  }
  vec3 o;
  if (outMode == 0) o = mix(base * (1.0 - pm), base, keep);
  else if (outMode == 1) o = c * pm * (1.0 - keep);
  else o = mix(mix(base, c, pm), base, keep);
  // alpha: 1/255 marks "covered but carved" so dilation can tell it from empty texels
  gl_FragColor = vec4(toSRGB(o), outMode == 2 ? max(a, 1.0 / 255.0) : 1.0);
}`;

function renderPass(renderer, geo, uniforms, defines, TEX) {
  const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms, defines, side: THREE.DoubleSide, depthTest: false, depthWrite: false });
  const rt = new THREE.WebGLRenderTarget(TEX, TEX, { type: THREE.UnsignedByteType, colorSpace: THREE.NoColorSpace });
  const scene = new THREE.Scene(), cam = new THREE.Camera();
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; scene.add(mesh);
  const prevRT = renderer.getRenderTarget(), prevTM = renderer.toneMapping, prevCol = new THREE.Color(), prevA = renderer.getClearAlpha();
  renderer.getClearColor(prevCol);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, cam);
  const px = new Uint8Array(TEX * TEX * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, TEX, TEX, px);
  renderer.setRenderTarget(prevRT); renderer.toneMapping = prevTM; renderer.setClearColor(prevCol, prevA);
  rt.dispose(); mat.dispose();
  return px;
}

// grow covered texels into the padding so bilinear filtering never reads the empty background
function dilate(px, TEX, iters = 4) {
  for (let it = 0; it < iters; it++) {
    const src = px.slice();
    for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) {
      const i = (y * TEX + x) * 4;
      if (src[i + 3] !== 0) continue;
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= TEX || Y >= TEX) continue;
        const j = (Y * TEX + X) * 4;
        if (src[j + 3] === 0) continue;
        r += src[j]; g += src[j + 1]; b += src[j + 2]; a += src[j + 3]; n++;
      }
      if (n) { px[i] = r / n; px[i + 1] = g / n; px[i + 2] = b / n; px[i + 3] = Math.max(1, a / n); }
    }
  }
  return px;
}

function toTexture(px, TEX, alpha, mime) {
  const c = document.createElement('canvas'); c.width = c.height = TEX;
  const ctx = c.getContext('2d'), im = ctx.createImageData(TEX, TEX);
  for (let i = 0; i < px.length; i += 4) {
    im.data[i] = px[i]; im.data[i + 1] = px[i + 1]; im.data[i + 2] = px[i + 2];
    im.data[i + 3] = alpha ? (px[i + 3] >= 128 ? 255 : 0) : 255;
  }
  ctx.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.userData.mimeType = mime;
  t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;   // cells are tightly packed: no mip bleeding
  return t;
}

/**
 * Build baked replacements for the projected meshes. Returns a list of {mesh, geometry, material} to swap in
 * while exporting (restore() puts the originals back).
 */
bakeForExport.EXPO = 40;
bakeForExport.HULL = 1;
bakeForExport.RMIX = 0;
bakeForExport.NOALPHA = false;
export function bakeForExport(renderer, rig, sheetTex) {
  const dep = bakeReference.depthTex;
  if (!dep || !sheetTex) return null;
  const jt = rig.materials.jacket.map;
  const plan = [
    { name: 'Body', TEX: 4096, mode: 'unlit', baseMode: 0 },
    { name: 'Eyeballs', TEX: 1024, mode: 'unlit', baseMode: 2 },
    { name: 'Hair', TEX: 4096, mode: 'unlit', baseMode: 0, carve: true },
    { name: 'Jacket', TEX: 4096, mode: 'unlit', baseMode: 1 },
  ];
  const swaps = [];
  for (const p of plan) {
    const mesh = rig.meshes[p.name];
    if (!mesh) continue;
    const geo = atlasize(mesh.geometry, p.TEX);
    if (!geo.attributes.bakeW) geo.setAttribute('bakeW', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 4), 4));
    const uniforms = {
      sheet: { value: sheetTex }, dep0: { value: dep[0] }, dep1: { value: dep[1] }, dep2: { value: dep[2] }, dep3: { value: dep[3] },
      baseMap: { value: jt }, hcGS: { value: new THREE.Vector4(HC.x, HC.y, HC.z, GLOBAL_SCALE) }, hs: { value: HS },
      outMode: { value: 0 }, EXPO: { value: bakeForExport.EXPO }, HULL: { value: bakeForExport.HULL }, RMIX: { value: bakeForExport.RMIX }, baseMode: { value: p.baseMode }, carve: { value: p.carve ? 1 : 0 },
    };
    const defines = geo.attributes.color ? { HAS_COLOR: '' } : {};
    const exportGeo = geo.clone();
    for (const k of ['bakeW', 'color', 'uv']) exportGeo.deleteAttribute(k);
    exportGeo.setAttribute('uv', exportGeo.attributes.auv); exportGeo.deleteAttribute('auv');
    let material;
    if (p.mode === 'unlit') {
      uniforms.outMode.value = 2;
      const px = dilate(renderPass(renderer, geo, uniforms, defines, p.TEX), p.TEX);
      const map = toTexture(px, p.TEX, !!p.carve && !bakeForExport.NOALPHA, p.carve ? 'image/png' : 'image/jpeg');
      const src = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const mats = src.map((m) => new THREE.MeshBasicMaterial({ name: m.name + '_Baked', map, alphaTest: p.carve ? 0.5 : 0 }));
      material = Array.isArray(mesh.material) ? mats : mats[0];
    } else {
      uniforms.outMode.value = 0;
      const base = toTexture(dilate(renderPass(renderer, geo, uniforms, defines, p.TEX), p.TEX), p.TEX, false, 'image/jpeg');
      uniforms.outMode.value = 1;
      const emi = toTexture(dilate(renderPass(renderer, geo, uniforms, defines, p.TEX), p.TEX), p.TEX, false, 'image/jpeg');
      const src = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const mats = src.map((m) => new THREE.MeshStandardMaterial({
        name: m.name + '_Baked', map: base, emissiveMap: emi, emissive: 0xffffff,
        roughness: m.roughness ?? 0.6, metalness: m.metalness ?? 0,
      }));
      material = Array.isArray(mesh.material) ? mats : mats[0];
    }
    geo.dispose();
    swaps.push({ mesh, geometry: exportGeo, material });
  }
  return swaps;
}

/** Swap baked geometry/material in; returns a function that restores the originals. */
export function applySwaps(swaps) {
  const old = swaps.map((s) => ({ mesh: s.mesh, geometry: s.mesh.geometry, material: s.mesh.material }));
  for (const s of swaps) { s.mesh.geometry = s.geometry; s.mesh.material = s.material; }
  return () => { for (const o of old) { o.mesh.geometry = o.geometry; o.mesh.material = o.material; } };
}
