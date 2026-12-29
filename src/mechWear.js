// 金属の使用感 (viewer only): a shader patch put on every machine metal. It adds no textures and no geometry.
//  - Roughness that varies over the surface: polishing and handling leave a metal neither evenly glossy nor evenly
//    matt. Large patches about 2 cm across, with a fine grain on top.
//  - Edge wear: where the surface curves sharply (chamfers, small pins, rims), the coating or the blueing is rubbed
//    through to bright bare metal, in broken chips. The curvature is measured per pixel from how fast the normal turns
//    (normal change / position change), so it is the same at every distance and needs no data on the mesh.
//  - Oil and grime: dark, slightly glossier blotches with streaks run along the part, few and faint.
//  - Micro relief: a bump from noise, 0.5 mm grain (brushed: drawn out along one axis, like machining marks). It fades
//    out when a pixel covers more than the grain, so it does not shimmer far away.
// The pattern is fixed to each part (taken from its own coordinates, in metres), so it moves with the part.
import * as THREE from 'three';

export const WEAR = { uWear: { value: 1 } };
const done = new WeakSet();

const V = /* glsl */`
varying vec3 vWearP;
`;
const V_BEGIN = /* glsl */`
{
  vec3 wp0 = transformed;
#ifdef USE_INSTANCING
  wp0 = (instanceMatrix * vec4(wp0, 1.0)).xyz;
#endif
  vWearP = wp0 * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
}
`;
const F = /* glsl */`
varying vec3 vWearP;
uniform float uWear;
float wH(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float wN(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wH(i), wH(i + vec3(1, 0, 0)), f.x), mix(wH(i + vec3(0, 1, 0)), wH(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(wH(i + vec3(0, 0, 1)), wH(i + vec3(1, 0, 1)), f.x), mix(wH(i + vec3(0, 1, 1)), wH(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float wF(vec3 p) { return (0.5 * wN(p) + 0.25 * wN(p * 2.03 + 17.0) + 0.125 * wN(p * 4.01 + 31.0)) / 0.875; }
`;
// after the roughness is read: colour and roughness
const F_ROUGH = (o) => /* glsl */`
if (uWear > 0.0) {
  vec3 P = vWearP;
  float big = wF(P * 55.0), fine = wN(P * 700.0);
  roughnessFactor = clamp(roughnessFactor + uWear * ((big - 0.5) * ${o.rv.toFixed(3)} + (fine - 0.5) * 0.05), 0.05, 1.0);
  // curvature (1/m) from the interpolated normal
  float curv = length(fwidth(normalize(vNormal))) / max(length(fwidth(vViewPosition)), 1e-6);
  float chip = smoothstep(0.38, 0.62, wF(P * 260.0 + 5.0));
  float edge = uWear * smoothstep(150.0, 700.0, curv) * chip * 0.65 * ${o.edge.toFixed(3)};
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.80, 0.82), edge);
  roughnessFactor = mix(roughnessFactor, 0.18, edge * 0.8);
  // oil: blotches with a run along the part's long axis
  float run = wF(vec3(P.x * 90.0, P.y * 9.0, P.z * 90.0) + 11.0);
  float oil = uWear * smoothstep(0.66, 0.8, wF(P * 22.0 + 3.0) * 0.6 + run * 0.5) * ${o.oil.toFixed(3)};
  diffuseColor.rgb *= 1.0 - 0.45 * oil;
  roughnessFactor = mix(roughnessFactor, max(0.08, roughnessFactor - 0.12), oil);
}
`;
// after the normal is set up: micro relief
const F_NORMAL = (o) => /* glsl */`
if (uWear > 0.0) {
  vec3 Q = vWearP * ${o.brush ? 'vec3(150.0, 1800.0, 1800.0)' : 'vec3(1800.0)'};
  float px = length(fwidth(Q));
  float fade = 1.0 - smoothstep(0.25, 0.7, px);
  if (fade > 0.0) {
    float h = (wN(Q) * 0.65 + wN(Q * 2.7 + 9.0) * 0.35) * ${o.bump.toExponential(2)} * fade * uWear;
    vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
    vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
    float det = dot(sx, r1);
    if (abs(det) > 1e-24) {
      vec3 nb = normal - (dFdx(h) * r1 + dFdy(h) * r2) / det;
      if (dot(nb, nb) > 1e-8) normal = normalize(nb);
    }
  }
}
`;
// how much of each effect a finish gets
function finish(m) {
  const n = m.name || '';
  if (/Chrome|Rod/.test(n)) return { rv: 0.06, edge: 0.0, oil: 0.5, bump: 4e-6, brush: false };       // hard chrome: polished, oily
  if (/Brushed|Satin|Wire/.test(n)) return { rv: 0.12, edge: 0.35, oil: 0.4, bump: 9e-6, brush: true };
  if (/Cable|Hose/.test(n)) return { rv: 0.1, edge: 0.0, oil: 0.3, bump: 1.4e-5, brush: false };
  if (/Copper|Gold|Bronze/.test(n)) return { rv: 0.14, edge: 0.5, oil: 0.5, bump: 8e-6, brush: false };
  return { rv: 0.16, edge: 1.0, oil: 0.8, bump: 1e-5, brush: false };                                 // gunmetal, blued, anodised, painted
}
export function wearMaterial(m) {
  if (!m || done.has(m) || !(m.isMeshStandardMaterial)) return;
  if (!/^(Mech|Swarm)/.test(m.name || '') || /Glow|LED|Blue$|Amber|Interior/.test(m.name)) return;
  if (m.metalness < 0.3) return;
  done.add(m);
  const o = finish(m), prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = function (sh, r) {
    if (prev) prev.call(this, sh, r);
    sh.uniforms.uWear = WEAR.uWear;
    sh.vertexShader = V + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + V_BEGIN);
    sh.fragmentShader = F + sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + F_ROUGH(o))
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + F_NORMAL(o));
  };
  const key = 'wear' + JSON.stringify(o);
  m.customProgramCacheKey = function () { return (prevKey ? prevKey.call(this) : '') + key; };
  m.needsUpdate = true;
}
export function wearAll(root) {
  root.traverse((x) => { if (x.isMesh) for (const m of [].concat(x.material)) wearMaterial(m); });
}
export function setWear(v) { WEAR.uWear.value = v; }
