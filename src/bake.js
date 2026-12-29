// Projection bake: colours from the supplied 4-view reference sheet are projected onto the head and hair
// (orthographic views, occlusion-tested with software depth buffers) so that the model seen from those four
// directions reproduces the sheet pixel for pixel. Vertices no view can see keep their procedural colour.
import * as THREE from 'three';
import { HC, HS } from './headDims.js';

// view mapping in "bald sheet" pixels (head-local unscaled coordinates, see headShape.js)
const S = 1420, OY = 235, OX = [168, 172, 164, 168];
export const VIEW_DIR = [[0, 0, 1], [-1, 0, 0], [1, 0, 0], [0, 0, -1]];   // towards each camera
const colOf = (v, x, z) => (v === 0 ? OX[0] + x * S : v === 1 ? OX[1] + z * S : v === 2 ? OX[2] - z * S : OX[3] - x * S);
// hair sheet <- bald sheet: uniform scale and a per-view centre (measured on eyes, nose tip and chin)
const K = 1.26, CY_H = 295, CY_B = 284;
const CEN = [[190.5, 167], [300, 304], [35, 31], [145.5, 168]];
export function sheetPixel(v, lx, ly, lz) {
  const col = colOf(v, lx, lz), row = OY - ly * S;
  return [CEN[v][0] + (col - CEN[v][1]) / K + v * 336, CY_H + (row - CY_B) / K];
}

const RES = 2, OFF = 112, W = 560 * RES, H = 756 * RES;
function rasterDepth(v, P, idx) {
  const D = new Float32Array(W * H).fill(-1e9);
  const n = P.length / 3, X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n);
  const d = VIEW_DIR[v];
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    X[i] = (colOf(v, x, z) + OFF) * RES; Y[i] = (OY - y * S) * RES; Z[i] = x * d[0] + y * d[1] + z * d[2];
  }
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const x0 = Math.max(0, Math.floor(Math.min(X[a], X[b], X[c]))), x1 = Math.min(W - 1, Math.ceil(Math.max(X[a], X[b], X[c])));
    const y0 = Math.max(0, Math.floor(Math.min(Y[a], Y[b], Y[c]))), y1 = Math.min(H - 1, Math.ceil(Math.max(Y[a], Y[b], Y[c])));
    if (x0 > x1 || y0 > y1) continue;
    const den = (Y[b] - Y[c]) * (X[a] - X[c]) + (X[c] - X[b]) * (Y[a] - Y[c]);
    if (Math.abs(den) < 1e-9) continue;
    for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
      const qx = px + 0.5, qy = py + 0.5;
      const l0 = ((Y[b] - Y[c]) * (qx - X[c]) + (X[c] - X[b]) * (qy - Y[c])) / den;
      const l1 = ((Y[c] - Y[a]) * (qx - X[c]) + (X[a] - X[c]) * (qy - Y[c])) / den;
      const l2 = 1 - l0 - l1;
      if (l0 < -1e-4 || l1 < -1e-4 || l2 < -1e-4) continue;
      const z = l0 * Z[a] + l1 * Z[b] + l2 * Z[c], k = py * W + px;
      if (z > D[k]) D[k] = z;
    }
  }
  return D;
}

/**
 * Per-vertex view weights for runtime projection (patchBaked): for each of the 4 sheet views,
 * visibility (software depth test) x facing^3. targets: [{part, from, to, maxRow}], occluders: [{part, to}].
 * Writes part.bakeW (Float32Array, 4 per vertex). Vertices no view sees get 0 and stay procedurally lit.
 */
export function bakeReference(img, targets, occluders) {
  const t0 = performance.now();
  const P = [], I = [];
  for (const o of occluders) {
    const base = P.length / 3;
    for (const p of o.part.pos) P.push((p.x - HC.x) / HS, (p.y - HC.y) / HS, (p.z - HC.z) / HS);
    for (let t = 0; t < o.part.idx.length; t += 3) {
      const a = o.part.idx[t], b = o.part.idx[t + 1], c = o.part.idx[t + 2];
      if (o.to !== undefined && (a >= o.to || b >= o.to || c >= o.to)) continue;
      I.push(base + a, base + b, base + c);
    }
  }
  const depth = [0, 1, 2, 3].map((v) => rasterDepth(v, P, I));
  // fragment-level visibility: the depth buffers go to the GPU (dilated by one texel = max of 3x3)
  bakeReference.depthTex = depth.map((D) => {
    const E = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let m = -1e9;
      for (let oy = 0; oy <= 0; oy++) for (let ox = 0; ox <= 0; ox++) { const xx = x + ox, yy = y + oy; if (xx >= 0 && yy >= 0 && xx < W && yy < H) { const v = D[yy * W + xx]; if (v > m) m = v; } }
      E[y * W + x] = m;
    }
    const t = new THREE.DataTexture(E, W, H, THREE.RedFormat, THREE.FloatType);
    t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
    return t;
  });
  let baked = 0;
  for (const { part, from = 0, to = part.count, maxRow = 640, minY = -1, fullY = -1 } of targets) {
    const N = new Float32Array(part.count * 3);
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
    for (let t = 0; t < part.idx.length; t += 3) {
      const a = part.idx[t], b = part.idx[t + 1], c = part.idx[t + 2];
      e1.subVectors(part.pos[b], part.pos[a]); e2.subVectors(part.pos[c], part.pos[a]); fn.crossVectors(e1, e2);
      for (const i of [a, b, c]) { N[i * 3] += fn.x; N[i * 3 + 1] += fn.y; N[i * 3 + 2] += fn.z; }
    }
    if (!part.bakeW) part.bakeW = new Float32Array(part.count * 4);
    for (let i = from; i < to; i++) {
      const p = part.pos[i], lx = (p.x - HC.x) / HS, ly = (p.y - HC.y) / HS, lz = (p.z - HC.z) / HS;
      const nl = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1;
      let any = false;
      if (ly < minY) continue;
      // projection mask (fragment shader does the real per-view visibility)
      // below fullY the mask is 'partial' (sum 0.5): projected only when the material's partMix is on (jacket body)
      part.bakeW[i * 4] = part.bakeW[i * 4 + 1] = part.bakeW[i * 4 + 2] = part.bakeW[i * 4 + 3] = ly >= fullY ? 0.25 : 0.125;
      for (let v = 0; v < 4; v++) {
        const d = VIEW_DIR[v];
        const f = (N[i * 3] * d[0] + N[i * 3 + 1] * d[1] + N[i * 3 + 2] * d[2]) / nl;
        if (f <= -0.35) continue;
        if (sheetPixel(v, lx, ly, lz)[1] > maxRow) continue;
        const X = (colOf(v, lx, lz) + OFF) * RES, Y = (OY - ly * S) * RES;
        const zi = lx * d[0] + ly * d[1] + lz * d[2];
        let vis = false;
        const xi = Math.floor(X), yi = Math.floor(Y);
        for (let oy = -1; oy <= 1 && !vis; oy++) for (let ox = -1; ox <= 1 && !vis; ox++) {
          const xx = xi + ox, yy = yi + oy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          if (zi >= depth[v][yy * W + xx] - 0.0025) vis = true;
        }
        if (!vis) continue;
        any = true;
      }
      if (any) baked++;
    }
  }
  console.log(`reference bake: ${baked} vertices in ${(performance.now() - t0).toFixed(0)} ms`);
}

// Runtime projection: the fragment samples the sheet at full resolution in every view that sees its vertex
// (rest-pose position, so the paint stays attached when posed) and shows it unlit; elsewhere normal lighting.
patchBaked.tmInv = { value: 1 };
export function patchBaked(mat, sheetTex, GS, carve = false, keepSat = false, face = 0) {
  // face 1: skin of the head (front-facing face locked to the front sheet view, other views only where they show skin)
  // face 2: eyeballs (front view only)
  if (face) mat.defines = { ...(mat.defines || {}), BAKE_FACE: face };
  if (carve) mat.defines = { ...(mat.defines || {}), BAKE_CARVE: '' };
  if (keepSat) mat.defines = { ...(mat.defines || {}), BAKE_KEEPSAT: '' };
  mat.userData.bakeMix = mat.userData.bakeMix || { value: 1 };
  mat.userData.partMix = mat.userData.partMix || { value: 1 };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.bakeMix = mat.userData.bakeMix;
    sh.uniforms.partMix = mat.userData.partMix;
    sh.uniforms.tmInv = patchBaked.tmInv;
    sh.uniforms.sheet = { value: sheetTex };
    sh.uniforms.hcGS = { value: new THREE.Vector4(HC.x, HC.y, HC.z, GS) };
    sh.uniforms.hs = { value: HS };
    sh.uniforms.dep0 = { value: bakeReference.depthTex[0] }; sh.uniforms.dep1 = { value: bakeReference.depthTex[1] };
    sh.uniforms.dep2 = { value: bakeReference.depthTex[2] }; sh.uniforms.dep3 = { value: bakeReference.depthTex[3] };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 bakeW;\nvarying vec4 vBakeW;\nvarying vec3 vRest;\nvarying vec3 vRestN;\nvarying vec3 vWPos;\nuniform vec4 hcGS;\nuniform float hs;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBakeW = bakeW;\nvRest = (position / hcGS.w - hcGS.xyz) / hs;\nvRestN = normal;')
      .replace('#include <skinning_vertex>', '#include <skinning_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec4 vBakeW;
varying vec3 vRest;
varying vec3 vRestN;
varying vec3 vWPos;
uniform float bakeMix;
uniform sampler2D dep0, dep1, dep2, dep3;
float viewW(int v, vec3 p, vec3 n, vec3 toCam) {
  vec3 d = v == 0 ? vec3(0., 0., 1.) : v == 1 ? vec3(-1., 0., 0.) : v == 2 ? vec3(1., 0., 0.) : vec3(0., 0., -1.);
  float f = dot(n, d);
  if (f <= -0.85) return 0.0;
  float col = v == 0 ? 168.0 + p.x * 1420.0 : v == 1 ? 172.0 + p.z * 1420.0 : v == 2 ? 164.0 - p.z * 1420.0 : 168.0 - p.x * 1420.0;
  vec2 uv = vec2((col + 112.0) * 2.0 / 1120.0, (235.0 - p.y * 1420.0) * 2.0 / 1512.0);
  if (295.0 + ((235.0 - p.y * 1420.0) - 284.0) / 1.26 > 640.0) return 0.0;   // below the sheet's content
  float z = dot(p, d);
  float tol = 0.002 + 3.0 * fwidth(z);   // slope-scaled: silhouette edges are seen at grazing angles
  float zb = v == 0 ? texture2D(dep0, uv).r : v == 1 ? texture2D(dep1, uv).r : v == 2 ? texture2D(dep2, uv).r : texture2D(dep3, uv).r;
  if (z < zb - tol) return 0.0;
  // view-dependent blend: reference views close to the current camera dominate (exact in the 4 sheet views);
  // a small facing term keeps a fallback for cameras far from every sheet view
  return pow(max(dot(toCam, d), 0.0), 24.0) + 2e-3 * pow(max(f, 0.02), 8.0);
}
uniform sampler2D sheet;
uniform float partMix;
uniform float tmInv;
// the viewer tone-maps with ACES after this shader (OutputPass): pre-invert it so the projected sheet comes out
// with the sheet's own colours, not washed out (fixed-point iteration on three's ACES fit)
vec3 bakeACES(vec3 color) {   // copy of three's ACESFilmicToneMapping (exposure 1)
  const mat3 IM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 OM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  color = IM * (color / 0.6);
  vec3 a = color * (color + 0.0245786) - 0.000090537;
  vec3 b = color * (0.983729 * color + 0.4329510) + 0.238081;
  return clamp(OM * (a / b), 0.0, 1.0);
}
vec3 bakeOut(vec3 t) {
  if (tmInv < 0.5) return t;
  t = min(t, vec3(0.975));
  vec3 x = t * 0.7;
  for (int i = 0; i < 24; i++) x = max(x + (t - bakeACES(x)) * 0.7, vec3(0.0));
  return x;
}
vec2 sheetUV(int v, vec3 p) {
  float col = v == 0 ? 168.0 + p.x * 1420.0 : v == 1 ? 172.0 + p.z * 1420.0 : v == 2 ? 164.0 - p.z * 1420.0 : 168.0 - p.x * 1420.0;
  float row = 235.0 - p.y * 1420.0;
  vec2 ch = v == 0 ? vec2(190.5, 167.0) : v == 1 ? vec2(300.0, 304.0) : v == 2 ? vec2(35.0, 31.0) : vec2(145.5, 168.0);
  float x = ch.x + (col - ch.y) / 1.26 + float(v) * 336.0;
  x = clamp(x, float(v) * 336.0 + 0.5, float(v) * 336.0 + 335.5);
  float y = 295.0 + (row - 284.0) / 1.26;
  return vec2(x / 1344.0, 1.0 - y / 756.0);
}`).replace('#include <opaque_fragment>', `{
  vec3 rn = normalize(vRestN);
#ifdef BAKE_CARVE
  // hair: choose views by the smooth overall volume direction, not by each strand's local normal
  rn = normalize(mix(rn, normalize(vRest - vec3(0.0, -0.01, 0.0)), 0.5));
#endif
  vec3 toCam = isOrthographic ? normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])) : normalize(cameraPosition - vWPos);
  vec4 W4 = vec4(viewW(0, vRest, rn, toCam), viewW(1, vRest, rn, toCam), viewW(2, vRest, rn, toCam), viewW(3, vRest, rn, toCam));
  float ws = W4.x + W4.y + W4.z + W4.w;
  bool faceSkip = false;
#ifdef BAKE_FACE
  {
    // anime face = a front-projected decal: the side/back drawings must not paint over the face
    // (their hair, background and differently-drawn eyes land on the cheek at in-between angles)
    vec4 F = W4;
    for (int v = 0; v < 4; v++) {
      if (F[v] <= 0.0) continue;
      vec3 s = texture2D(sheet, sheetUV(v, vRest)).rgb;
      bool skin = s.r > 0.35 && s.g > 0.62 * s.r && s.b > 0.5 * s.r;
      float fv = dot(rn, v == 0 ? vec3(0., 0., 1.) : v == 1 ? vec3(-1., 0., 0.) : v == 2 ? vec3(1., 0., 0.) : vec3(0., 0., -1.));
      if (!skin && (v != 0 || fv < 0.3)) F[v] = 0.0;
    }
    float fs = F.x + F.y + F.z + F.w;
    float lock = W4.x > 0.0 ? (BAKE_FACE == 2 ? 1.0 : smoothstep(0.28, 0.5, rn.z)) : 0.0;
    if (BAKE_FACE == 2 && W4.x > 0.0) F = vec4(1.0, 0.0, 0.0, 0.0);
    W4 = fs > 0.0 ? mix(F / fs, vec4(1.0, 0.0, 0.0, 0.0), lock) : lock * vec4(1.0, 0.0, 0.0, 0.0);
    ws = W4.x + W4.y + W4.z + W4.w;
    // hidden in every view but facing front (forehead under the fringe): the front drawing's under-fringe colour
    if (ws <= 0.0 && rn.z > 0.3 && BAKE_FACE == 1) { W4 = vec4(1.0, 0.0, 0.0, 0.0); ws = 1.0; }
    faceSkip = true;   // no hidden-view fallback on the face: unprojected skin stays the lit procedural skin
  }
#endif
  float pmv = vBakeW.x + vBakeW.y + vBakeW.z + vBakeW.w;
  float pfull = smoothstep(0.5, 1.0, pmv);
  float pm = pmv > 0.0 ? clamp(pfull + (1.0 - pfull) * partMix * min(pmv * 2.0, 1.0), 0.0, 1.0) : 0.0;
  // fade out toward the bottom of the sheet's content (row 640) instead of a hard seam
  pm *= smoothstep(640.0, 590.0, 295.0 + ((235.0 - vRest.y * 1420.0) - 284.0) / 1.26);
  vec3 origL = outgoingLight;
#ifdef BAKE_KEEPSAT
  float keep = smoothstep(0.05, 0.18, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)));
  // below the sheet the procedural cloth continues: darken it to the sheet's near-black jacket so the fade has no seam
  outgoingLight = mix(outgoingLight * 0.42, outgoingLight, keep);
#endif
  if (ws > 1e-30 && bakeMix > 0.0 && pm > 0.0) {
    vec3 c = (texture2D(sheet, sheetUV(0, vRest)).rgb * W4.x + texture2D(sheet, sheetUV(1, vRest)).rgb * W4.y
            + texture2D(sheet, sheetUV(2, vRest)).rgb * W4.z + texture2D(sheet, sheetUV(3, vRest)).rgb * W4.w) / ws;
    #ifdef BAKE_CARVE
    if (bakeMix > 0.5 && max(c.r, max(c.g, c.b)) < 0.012) discard;   // outside the sheet's hair outline
    float wmax = max(max(W4.x, W4.y), max(W4.z, W4.w));
    if (bakeMix > 0.5 && wmax < 0.9 * ws) {   // between sheet views only: on a sheet view the projection is already exact
      // hair the sheet does not draw: a view that sees this fragment shows skin there (fringe tips longer than drawn)
      for (int v = 0; v < 4; v++) {
        if (W4[v] <= 0.0) continue;
        vec3 s = texture2D(sheet, sheetUV(v, vRest)).rgb;
        if (s.g > 0.55 * s.r && s.r > 0.04 && W4[v] > 0.05 * ws) discard;
      }
    }
#endif
    outgoingLight = mix(outgoingLight, bakeOut(c), bakeMix * pm);
  }
#ifndef BAKE_CARVE
  else if (bakeMix > 0.0 && pm > 0.0 && !faceSkip) {
    // hidden in every sheet view (forehead under the fringe): take the sheet view nearest the camera, so gaps
    // between strands show the drawn under-fringe colour instead of bright unprojected skin
    vec4 V4 = vec4(pow(max(toCam.z, 0.0), 8.0), pow(max(-toCam.x, 0.0), 8.0), pow(max(toCam.x, 0.0), 8.0), pow(max(-toCam.z, 0.0), 8.0));
    float vs = V4.x + V4.y + V4.z + V4.w;
    if (vs > 1e-6) {
      vec3 c0 = (texture2D(sheet, sheetUV(0, vRest)).rgb * V4.x + texture2D(sheet, sheetUV(1, vRest)).rgb * V4.y
               + texture2D(sheet, sheetUV(2, vRest)).rgb * V4.z + texture2D(sheet, sheetUV(3, vRest)).rgb * V4.w) / vs;
      outgoingLight = mix(outgoingLight, bakeOut(c0), bakeMix * pm);
    }
  }
#endif
#ifdef BAKE_CARVE
  else if (bakeMix > 0.5 && pm > 0.0) {
    // hidden in every sheet view (e.g. behind a carved-away layer): carve by the sheet view nearest the camera
    vec4 V4 = vec4(pow(max(toCam.z, 0.0), 24.0), pow(max(-toCam.x, 0.0), 24.0), pow(max(toCam.x, 0.0), 24.0), pow(max(-toCam.z, 0.0), 24.0));
    float vs = V4.x + V4.y + V4.z + V4.w;
    if (vs > 1e-6) {
      vec3 c0 = (texture2D(sheet, sheetUV(0, vRest)).rgb * V4.x + texture2D(sheet, sheetUV(1, vRest)).rgb * V4.y
               + texture2D(sheet, sheetUV(2, vRest)).rgb * V4.z + texture2D(sheet, sheetUV(3, vRest)).rgb * V4.w) / vs;
      if (max(c0.r, max(c0.g, c0.b)) < 0.012) discard;
      if (c0.g > 0.55 * c0.r && c0.r > 0.04) discard;   // the nearest view shows skin here: no hair
    }
  }
#endif
#ifdef BAKE_KEEPSAT
  // jacket: the sheet's jacket is plain; keep the design's saturated chest print on top of the projection
  outgoingLight = mix(outgoingLight, origL, keep);
#endif
}
#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'baked-proj' + (carve ? '-c' : '') + (keepSat ? '-k' : '') + (face ? '-f' + face : '');
}
