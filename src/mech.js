// 機械化の演出: skin splits into Voronoi panels that lift on a hinge, slide and (some) drop away, showing a
// mechanical layer underneath with glowing seams. Viewer only. The body geometry is not touched: everything is done in
// the shader on top of the body's own material (uMech = 0 compiles to the original look), and the interior is a second
// SkinnedMesh that shares the body's geometry and skeleton and is pulled in along the normals on the GPU.
import * as THREE from 'three';
import { buildLinkage } from './mechLinkage.js';
import { buildSwarm } from './mechSwarm.js';
import { buildCannon, canSlot, CAN_GLSL, ensureUV } from './mechCannon.js';
import { buildBack, BACK_GLSL } from './mechBack.js';
import { buildShell, SHELL_GLSL, patchGarment } from './mechShell.js';
import { batchStatic } from './mechBatch.js';
import { runCheck, showFaults, DRIVES } from './mechDrive.js';
import { wearAll, setWear } from './mechWear.js';
import { cbox, clevisEnd, port, boltCircle } from './mechHardware.js';
// 全身展開の時間割 (start, end on one 0..1 timeline): outer panels, face, arm break-up, back, arm cannon
export const DEPLOY = { panels: [0, 0.5], face: [0.06, 0.52], arm: [0.14, 0.58], legs: [0.1, 0.6], back: [0.3, 0.8], vents: [0.45, 0.85], cannon: [0.5, 1] };
const DEPLOY_ALL = { panels: 1, face: 1, arm: 1, legs: 1, back: 1, vents: 1, cannon: 1 };
import { loadKit, planKit, buildKit } from './mechKit.js';
import { buildHatches } from './mechHatch.js';
import { buildArmament } from './mechArmament.js';
import { Sequence } from './mechSeq.js';
// 全身展開のインターロック: each part starts on a position switch of the part it needs, not on a clock.
//   顔カバー   when the body panels are 12 % open (the cover's latches round the face have let go)
//   腕の崩れ   when the panels are 30 % open (the shoulder seams are free)
//   背中       when the panels are 60 % open (the back plates are out of the doors' way)
//   キャノン   when the arm break-up is 85 % (the forearm is open round the barrel); without the arm: panels 90 %
// A part switched off is left out and the ones that needed it fall back to the next switch on the list.
const DEPLOY_STEPS = [
  { key: 'panels', label: 'skin panels', dur: 0.5, need: [] },
  { key: 'face', label: 'face cover', dur: 0.46, need: [['panels', 0.12]] },
  { key: 'arm', label: 'arm breakdown', dur: 0.44, need: [['panels', 0.3]] },
  { key: 'legs', label: 'leg shells', dur: 0.5, need: [['panels', 0.15]] },
  { key: 'back', label: 'back', dur: 0.5, need: [['panels', 0.6]] },
  { key: 'vents', label: 'lumbar vents', dur: 0.4, need: [['back', 0.5], ['panels', 0.6]] },
  { key: 'cannon', label: 'cannon', dur: 0.5, need: [['arm', 0.85], ['panels', 0.9]] },
];

export const MECH = {
  uMech: { value: 0 },        // 0 closed .. 1 fully open
  uMechT: { value: 0 },       // seconds, for the glow pulse
  uMechGlow: { value: new THREE.Color(0x29b8ff) },
  uArm: { value: 0 },                                   // arm breakdown: 0 intact .. 1 fully broken open
  uArmSide: { value: new THREE.Vector2(1, 1) },         // which arm(s): (left, right)
  uMetalSkin: { value: 1 },                             // the opened panels turn into machined metal (0 keeps the skin look)
  uFace: { value: 0 },                                  // face cover: 0 closed .. 1 slid out and lifted up on its forehead hinge
  uFacePivot: { value: new THREE.Vector3(0, 1.603, 0.072) },   // forehead hinge, rest (mesh) space: the cover slides out, then lifts
  uFCrack: { value: 0 },                                // face crack: cracks run over the face, the skin flakes off, the robot face shows
  uFCrackSide: { value: new THREE.Vector2(1, 1) },      // (left, right) halves of the face
  uCan: { value: new THREE.Vector2(0, 0) },             // arm cannon out (left, right): the forearm skin over it opens as flaps
  uCanE: { value: [new THREE.Vector3(), new THREE.Vector3()] },   // its slot, bind space (elbow, forearm axis, middle of the opening, length)
  uCanA: { value: [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0)] },
  uCanD: { value: [new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0)] },
  uCanL: { value: [1, 1] },
  uCanW: { value: new THREE.Vector2(0, 0) },
  uGlowGain: { value: 1 },                              // glow strength (the dark-room mode turns it up)
  uLegs: { value: 0 },                                  // leg shells: calf shells and thigh plates open (mechShell.js)
  uVents: { value: 0 },                                 // lumbar vents open
  uHatch: { value: 0 },                                 // the hatches (mechHatch.js): any open
  uHO: { value: Array.from({ length: 16 }, () => new THREE.Vector3()) },   // each hatch's patch: origin and frame (bind space)
  uHU: { value: Array.from({ length: 16 }, () => new THREE.Vector3(1, 0, 0)) },
  uHV: { value: Array.from({ length: 16 }, () => new THREE.Vector3(0, 1, 0)) },
  uHW: { value: Array.from({ length: 16 }, () => new THREE.Vector3(0, 0, 1)) },
  uHS: { value: Array.from({ length: 16 }, () => new THREE.Vector4(0, 0, 0, 0)) },   // half sizes a, b and the depth band (x <= 0: unused)
  uBack: { value: 0 },                                  // back deployment: the doors over the shoulder blades open            // the wrist folded up and cut open (left, right)
};

// shared GLSL: 3D cellular noise on the rest position (object space; 1 unit ~ 0.88 m on this rig)
const CELL = /* glsl */`
uniform float uMech;
uniform float uMechT;
uniform vec3 uMechGlow;
uniform float uGlowGain;
uniform float uArm;
uniform vec2 uArmSide;
uniform float uFace;
uniform float uMetalSkin;
uniform vec3 uFacePivot;
uniform float uFCrack;
uniform vec2 uFCrackSide;
uniform vec2 uCan;
${CAN_GLSL}
${BACK_GLSL}
${SHELL_GLSL}
// integer hash (pcg3d) of a cell id: exact in GLSL and in JS (mechSwarm.js), so the CPU knows every panel the GPU draws
vec3 mih(vec3 c) {
  uvec3 v = uvec3(ivec3(c)) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3(v) / 4294967295.0;
}
vec3 mfaceRot(vec3 q) { float a = -1.3 * smoothstep(0.25, 1.0, uFace), c = cos(a), s = sin(a); return vec3(q.x, c * q.y - s * q.z, s * q.y + c * q.z); }
// face crack: amount on this half, crack front radius, and how far a shard (seed in mirrored rest space) has come off.
// The fracture starts on the cheekbone and runs out over the face; shards lift, sag and drop a moment later.
float mfcK(float x) { return uFCrack * (x >= 0.0 ? uFCrackSide.x : uFCrackSide.y); }
float mfcDist(vec3 mp) { return length((mp - vec3(0.045, 1.5, 0.1)) * vec3(1.0, 1.0, 0.6)); }
float mfcLift(float k, vec3 sr, float h) { float R = 0.2 * smoothstep(0.3, 1.0, k); return clamp((R - mfcDist(sr)) / 0.04 - h * 0.6, 0.0, 1.0); }
// back strip along the spine that opens so the spine implant shows
bool mspine(vec3 p) { float k = smoothstep(0.25, 0.6, uMech); return k > 0.0 && p.z < 0.0 && p.y > 0.95 && p.y < 1.44 && abs(p.x) < 0.03 * k; }
vec3 mhash3(vec3 p) { p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6))); return fract(sin(p) * 43758.5453); }
// returns F1, F2 (cell units), and the nearest seed in world-of-rest coordinates (cell units)
void mcell(vec3 p, out float f1, out float f2, out vec3 seed) {
  vec3 i = floor(p), f = fract(p); f1 = 8.0; f2 = 8.0; seed = vec3(0.0);
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z)), o = mih(i + g) * 0.85 + 0.075, r = g + o - f;
    float d = dot(r, r);
    if (d < f1) { f2 = f1; f1 = d; seed = i + g + o; } else if (d < f2) f2 = d;
  }
  f1 = sqrt(f1); f2 = sqrt(f2);
}
void mcellBox(vec3 p, out float f1, out float f2, out vec3 seed) {
  vec3 i = floor(p), f = fract(p); f1 = 8.0; f2 = 8.0; seed = vec3(0.0);
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z)), o = mih(i + g) * 0.8 + 0.1, r = g + o - f;
    vec3 a = abs(r); float d = max(a.x, max(a.y, a.z)) + 0.35 * (a.x + a.y + a.z);
    if (d < f1) { f2 = f1; f1 = d; seed = i + g + o; } else if (d < f2) f2 = d;
  }
}
// arm break-up of one vertex: amount open (0..1), from its arm attribute (weight, 0 shoulder..1 hand, side)
float marmU(vec3 ma) { return ma.x <= 0.0 ? 0.0 : uArm * (ma.z > 0.0 ? uArmSide.x : uArmSide.y); }
float marmOpen(vec3 ma, float h) {
  float s = (1.0 - ma.y) * 0.5 + h * 0.3;            // starts at the wrist and climbs to the shoulder
  return smoothstep(s, s + 0.2, marmU(ma)) * ma.x;
}
// cell scale: finer on hands and face, larger on the trunk
float mscale(vec3 p) { return p.y > 1.45 ? 9.0 : 7.5; }
// how far a cell is open: a wave that starts at the sternum and back, spreads to the limbs, plus a per-cell jitter
float mopen(vec3 seedRest, float h) {
  float d = length((seedRest - vec3(0.0, 1.2, 0.0)) * vec3(0.9, 1.0, 1.6));
  float s = 0.42 * clamp(d / 0.9, 0.0, 1.0) + 0.3 * h;
  return smoothstep(s, s + 0.28, uMech);
}
`;

const SKIN_V = /* glsl */`
varying float vMCanS;
varying float vMFlap;
attribute vec3 mechArm;
attribute float mechFace;
attribute float mechFlap;
varying float vMFace;
varying vec3 vMArm;
varying vec3 vMRest;
varying float vMOpen;
`;
// before skinning. Everything is computed on the mirrored position (|x|), so the left and right halves break and open
// as mirror images; vectors are mirrored back with sx.
const SKIN_BEGIN = /* glsl */`
vMRest = position; vMFlap = mechFlap; vMOpen = 0.0; vMArm = mechArm; vMFace = mechFace; vMCanS = mechArm.x > 0.0 ? sign(mechArm.z) : 0.0;
if (uFCrack > 0.0 && mechFace > 0.5) {
  float k = mfcK(position.x);
  if (k > 0.0) {
    float f1, f2; vec3 seed; float fsx = position.x < 0.0 ? -1.0 : 1.0;
    mcellBox(vec3(abs(position.x), position.yz) * 70.0, f1, f2, seed);
    vec3 h = mih(floor(seed) + vec3(3.0, 8.0, 1.0)); vec3 sr = seed / 70.0;
    float lift = mfcLift(k, sr, h.x);
    vec3 srw = vec3(sr.x * fsx, sr.y, sr.z);
    transformed = mix(transformed, srw, lift * 0.12) + normalize(normal) * lift * 0.012 * (0.4 + h.z) + vec3(0.0, -0.012 * lift * lift, 0.0);
  }
}
float sx = position.x < 0.0 ? -1.0 : 1.0;
vec3 mpos = vec3(abs(position.x), position.y, position.z);
vec3 mn = normalize(normal) * vec3(sx, 1.0, 1.0);
// hand and fingers (bind A-pose: past the wrist along the forearm axis, near it): panels there stay small and close,
// or a finger only a centimetre thick swells into a ball of plates
vec3 mhq = mpos - vec3(0.435, 1.006, 0.017);
float mhAlong = dot(mhq.xy, vec2(0.687, -0.727)), mhPerp = abs(dot(mhq.xy, vec2(0.727, 0.687)));
float mHand = smoothstep(-0.005, 0.03, mhAlong) * (1.0 - smoothstep(0.07, 0.1, mhPerp));
float mFing = smoothstep(0.04, 0.07, mhAlong) * mHand;
if (uArm > 0.0 && mechArm.x > 0.0) {
  float f1, f2; vec3 seed;
  mcellBox(mpos * 18.0, f1, f2, seed);
  vec3 h3 = mih(floor(seed) + vec3(7.0, 3.0, 2.0));
  float op = marmOpen(mechArm, h3.x) * (1.0 - 0.75 * mHand - 0.2 * mFing);
  vec3 sr = seed / 18.0;
  // shards burst out along the normal, scatter and tumble (squash toward their own centre)
  // shards are pushed out on their arms (mechSwarm.js) and tilt a little toward their own centre
  vec3 m = mix(mpos, sr, op * (0.06 + 0.06 * h3.z)) + op * mn * (0.012 + 0.012 * h3.y);   // plates stand off in layers, no scatter
  transformed = vec3(m.x * sx, m.y, m.z);
}
if (uMech > 0.0 && mechFace < 0.5) {
  float sc = mscale(mpos), f1, f2; vec3 seed;
  mcell(mpos * sc, f1, f2, seed);
  vec3 h3 = mih(floor(seed) + vec3(4.0, 1.0, 9.0));
  vec3 seedRest = seed / sc;
  float op = mopen(seedRest, h3.x) * (1.0 - 0.7 * mHand - 0.3 * mFing);
  vMOpen = op;
  vec3 hd = normalize(cross(mn, normalize(h3 - 0.5 + vec3(1e-3))));   // hinge-normal direction in the tangent plane
  float lever = max(0.0, dot(mpos - seedRest, hd) + 0.45 / sc);      // distance from the hinge edge
  // every panel is held on an arm (mechSwarm.js): pushed out, then tilted on its hinge
  vec3 d = mn * op * (0.003 + min(lever, mix(1.0, 0.01, mHand)) * (0.07 + 0.05 * h3.z) + mix(0.008, 0.002, mHand) * (0.6 + 0.4 * h3.z)) + hd * op * 0.002;
  transformed += vec3(d.x * sx, d.y, d.z);
}
`;
const SKIN_F = /* glsl */`
varying float vMCanS;
varying float vMFlap;
varying float vMFace;
varying vec3 vMArm;
varying vec3 vMRest;
varying float vMOpen;
`;
const SKIN_FRAG_START = /* glsl */`
float mEdge = 0.0, mOp = 0.0, mLine = 0.0; vec3 mLed = vec3(0.0);
vec3 mposF = vec3(abs(vMRest.x), vMRest.yz);
if (uFace > 0.0 && vMFace > 0.02 && vMFace < 0.98) discard;   // the face plate's cut line
if (mspine(vMRest)) discard;
if (mcan(vMRest, vMCanS)) discard;
if (mback(vMRest, vMFlap)) discard;   // the back doors stand in here
if (mshell(vMRest, vMFlap)) discard;   // the leg shells and lumbar covers stand in here
float mCrack = 0.0;
if (uFCrack > 0.0 && vMFace > 0.5) {
  float k = mfcK(vMRest.x);
  if (k > 0.0) {
    float f1, f2; vec3 seed; mcellBox(mposF * 70.0, f1, f2, seed);
    vec3 h = mih(floor(seed) + vec3(3.0, 8.0, 1.0));
    float lift = mfcLift(k, seed / 70.0, h.x);
    if (lift > 0.8 && h.y < 0.86) discard;                 // the shard has come off (a few stay stuck on)
    if (f2 - f1 < 0.16 * lift) discard;                    // gaps open round a loosening shard
    float Rc = 0.17 * smoothstep(0.0, 0.55, k);            // the crack lines run ahead of the flaking
    float line = 1.0 - smoothstep(0.025, 0.07, f2 - f1);
    mCrack = line * smoothstep(Rc, Rc - 0.012, mfcDist(mposF));
  }
}
if (uArm > 0.0 && vMArm.x > 0.0) {
  float f1, f2; vec3 seed;
  mcellBox(mposF * 18.0, f1, f2, seed);
  vec3 h3 = mih(floor(seed) + vec3(7.0, 3.0, 2.0));
  float op = marmOpen(vMArm, h3.x);
  if (f2 - f1 < 0.2 * op) discard;                        // cracks
  mEdge = max(mEdge, (1.0 - smoothstep(0.2 * op, 0.2 * op + 0.08, f2 - f1)) * op);
  mOp = max(mOp, op);
}
if (uMech > 0.0 && vMFace < 0.5) {
  float sc = mscale(mposF), f1, f2; vec3 seed;
  mcell(mposF * sc, f1, f2, seed);
  vec3 h3 = mih(floor(seed) + vec3(4.0, 1.0, 9.0));
  float op = mopen(seed / sc, h3.x);
  float gap = f2 - f1;                                   // ~ twice the distance to the seam, in cell units
  if (gap < 0.17 * op) discard;                          // the seams open up
  if (mposF.x < 0.005 * op) discard;                     // centre seam: the halves part down the middle
  mEdge = max(mEdge, (1.0 - smoothstep(0.17 * op, 0.17 * op + 0.07, gap)) * op);
  mOp = max(mOp, op);
  // hard-surface detail on the opened plate: an engraved inset line, and a status LED on some plates (green / amber)
  float gi = gap - 0.17 * op;
  mLine = op * (smoothstep(0.13, 0.145, gi) - smoothstep(0.16, 0.175, gi));
  if (h3.y > 0.5 && f1 < 0.1) mLed = (h3.z < 0.62 ? vec3(0.25, 1.0, 0.3) : vec3(1.0, 0.55, 0.12)) * (1.0 - smoothstep(0.06, 0.1, f1)) * op * 2.2 * (0.75 + 0.25 * sin(uMechT * (2.0 + 4.0 * h3.x) + h3.z * 30.0));
}
`;
const SKIN_COLOR = /* glsl */`
float mMet = 0.0;
diffuseColor.rgb *= 1.0 - 0.85 * mCrack;   // hairline cracks
if (uMech > 0.0 || uArm > 0.0 || uFCrack > 0.0) {
  // opened panels become machined metal: the texture stays faintly as an etched pattern on a steel plate
  mMet = uMetalSkin * smoothstep(0.0, 0.35, mOp);
  float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.21, 0.235) * (0.75 + 0.35 * lum), mMet);   // dark gunmetal plate
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.55, 0.26), mEdge * mMet * 0.85);   // bronze-gold machined rim
  diffuseColor.rgb *= 1.0 - 0.55 * mEdge * (1.0 - mMet);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6, 0.45, 0.2), 0.8 * mLine * mMet); diffuseColor.rgb *= 1.0 - 0.6 * mLine * (1.0 - mMet);   // inset trim line
  if (dot(mLed, mLed) > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02), min(1.0, length(mLed)));
  if (!gl_FrontFacing) { diffuseColor.rgb = mix(vec3(0.10, 0.10, 0.11), vec3(0.14, 0.145, 0.16), uMetalSkin); mMet = max(mMet, uMetalSkin); }
}
`;
const SKIN_METAL = /* glsl */`
if (mMet > 0.0) { metalnessFactor = mix(metalnessFactor, 0.92, mMet); roughnessFactor = mix(roughnessFactor, 0.42 - 0.1 * mEdge, mMet); }
`;

// the mech shader code is only compiled once mech is first used: the body opens with its own plain shader
const KIT_URL = 'assets/mechkit.json';
let mechShaders = false, shaderAge = 0;   // frames drawn since the mech shaders were switched on
function patchSkin(m) {
  if (m.userData.mech) return; m.userData.mech = true;
  const pv = m.onBeforeCompile, pk = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : () => '';
  m.onBeforeCompile = (sh, r) => {
    if (pv) pv(sh, r);
    if (!mechShaders) return;
    Object.assign(sh.uniforms, MECH);
    sh.vertexShader = CELL + SKIN_V + sh.vertexShader
      .replace('#include <skinnormal_vertex>', 'if (uFace > 0.0 && mechFace > 0.5) objectNormal = mfaceRot(objectNormal);\n#include <skinnormal_vertex>')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + SKIN_BEGIN)
      // face cover: after the blend shapes (blink, mouth) so their offsets turn with the cover, before the skinning
      .replace('#include <skinning_vertex>', 'if (uFace > 0.0 && mechFace > 0.5) transformed = uFacePivot + mfaceRot(transformed - uFacePivot) + vec3(0.0, 0.012, 0.055) * smoothstep(0.0, 0.3, uFace);\n#include <skinning_vertex>');
    sh.fragmentShader = CELL + SKIN_F + sh.fragmentShader
      .replace('void main() {', 'void main() {\n' + SKIN_FRAG_START)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + SKIN_COLOR)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + SKIN_METAL.replace('roughnessFactor = mix(roughnessFactor, 0.42 - 0.1 * mEdge, mMet);', ''))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (gl_FrontFacing) totalEmissiveRadiance += mLed;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (mMet > 0.0) roughnessFactor = mix(roughnessFactor, 0.42 - 0.1 * mEdge, mMet);');
  };
  m.customProgramCacheKey = () => pk() + (mechShaders ? '|mech4' : '');
  m.needsUpdate = true;
}

// interior: a mirrored layout of machined plates in three finishes (polished chrome, brushed steel, dark gunmetal), with
// bevels, bolts, cable grooves and glowing channels faked with a height field; windows in it show the 3D mechanism below
const IN_V = /* glsl */`
varying float vMCanS;
varying float vMFlap;
attribute vec3 mechArm;
attribute float mechFace;
attribute float mechFlap;
varying float vMFace;
varying vec3 vMRest;
varying float vMArmVis;
`;
const IN_BEGIN = /* glsl */`
vMRest = position; vMFlap = mechFlap; vMFace = mechFace; vMCanS = mechArm.x > 0.0 ? sign(mechArm.z) : 0.0;
vMArmVis = marmU(mechArm) * mechArm.x;
transformed -= normalize(normal) * (0.011 + 0.012 * step(0.001, vMArmVis) * mechArm.x);
`;
const IN_F = /* glsl */`
varying float vMCanS;
varying float vMFlap;
varying float vMFace;
varying vec3 vMRest;
varying float vMArmVis;
float mTrim = 0.0, mGrill = 0.0;
float mbox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
// height, glowing channels, finish (0 chrome, 1 brushed, 2 gunmetal) and brushing streaks
float mheight(vec3 p, out float glow, out float fin, out float brush) {
  mGrill = 0.0;
  vec3 q = p * vec3(37.0, 48.0, 37.0);   // finer plating (x2.2); the 3D greebles add the rest
  vec2 uv = vec2(q.x + q.z * 0.7, q.y);
  vec2 id = floor(uv); uv.x += mod(id.y, 2.0) * 0.5; id = floor(uv);
  vec2 f = fract(uv) - 0.5;
  vec3 r = mhash3(vec3(id, 3.0));
  fin = floor(r.y * 2.999);
  float sd = mbox(f, vec2(0.38, 0.34)) - 0.04;
  float plate = 1.0 - smoothstep(-0.07, 0.0, sd);                         // bevelled edge
  // sub-panels: a recessed inset on some plates
  float inset = step(0.5, r.x) * (1.0 - smoothstep(-0.02, 0.0, mbox(f, vec2(0.22, 0.18)))) * 0.25;
  // bolts in the four corners
  vec2 c = abs(f) - vec2(0.31, 0.27);
  float bolt = 1.0 - smoothstep(0.03, 0.045, length(c));
  // cable grooves running along the limb on some plates
  float groove = step(0.62, r.z) * smoothstep(0.25, 0.45, abs(fract(f.x * 5.0) - 0.5)) * plate;
  // pistons: a raised cylinder along some plates
  float px = abs(f.x - (r.z - 0.5) * 0.4);
  float pist = sqrt(max(0.0, 1.0 - px * px / 0.012)) * step(0.72, r.x) * step(abs(f.y), 0.3);
  float ch = 1.0 - smoothstep(0.0, 0.05, abs(mbox(f, vec2(0.46, 0.43))));
  glow = ch * step(0.72, r.z) + bolt * step(0.9, r.y) * 0.6;
  brush = mhash3(vec3(floor(uv.y * 160.0 + r.x * 40.0), id)).x;
  // bronze-gold trim along the bevel of some plates; a hex mesh grille in the inset of some dark plates
  mTrim = (smoothstep(-0.075, -0.05, sd) - smoothstep(-0.03, -0.01, sd)) * step(0.4, r.z);
  float grill = 0.0;
  if (fin > 1.5 && r.x < 0.55) {
    vec2 hp = f * vec2(26.0, 30.0); vec2 hq = vec2(hp.x + 0.5 * mod(floor(hp.y), 2.0), hp.y);
    vec2 hf = fract(hq) - 0.5;
    float hex = max(abs(hf.x), abs(hf.y) * 0.87 + abs(hf.x) * 0.5);
    float inside = 1.0 - smoothstep(-0.03, 0.0, mbox(f, vec2(0.3, 0.26)));
    grill = inside * smoothstep(0.36, 0.42, hex);
    mGrill = inside;
  }
  return - 0.3 * mGrill + 0.3 * grill + plate * (0.55 + 0.3 * r.y) - inset - 0.25 * groove + 0.35 * bolt * plate + 0.6 * pist;
}
vec3 mperturb(vec3 surf, vec3 n, float h, float k) {
  vec3 dx = dFdx(surf), dy = dFdy(surf);
  float hx = dFdx(h), hy = dFdy(h);
  vec3 r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 g = sign(det) * (hx * r1 + hy * r2) * k;
  return normalize(abs(det) * n - g);
}
`;
const IN_FRAG_START = /* glsl */`
if (uMech <= 0.001 && vMArmVis <= 0.001) discard;
if ((uFace > 0.0 || uFCrack > 0.0) && vMFace > 0.02) discard;   // the robot face sits here
if (mspine(vMRest)) discard;
if (mcan(vMRest, vMCanS)) discard;
if (mback(vMRest, vMFlap)) discard;   // the back doors stand in here
if (mshell(vMRest, vMFlap)) discard;
vec3 mp = vec3(abs(vMRest.x), vMRest.yz);
// windows down to the 3D mechanism (trunk only, and only once the skin is well open)
{
  float f1, f2; vec3 seed; mcell(mp * 7.0, f1, f2, seed);
  vec3 h = mih(floor(seed) + vec3(9.0, 2.0, 5.0));   // same hash in mechSwarm.js: no greebles float over a window
  if (vMArmVis <= 0.001 && vMRest.y < 1.42 && h.x < 0.45 * smoothstep(0.35, 0.8, uMech) && f2 - f1 > 0.12) discard;
}
float mGlow, mFin, mBrush; float mH = mheight(mp, mGlow, mFin, mBrush);
`;
const IN_COLOR = /* glsl */`
{
  vec3 base = mFin < 0.5 ? vec3(0.56, 0.58, 0.62) : mFin < 1.5 ? vec3(0.4, 0.42, 0.45) : vec3(0.1, 0.105, 0.12);
  diffuseColor.rgb = base * (0.8 + 0.25 * mH) * (mFin > 0.5 && mFin < 1.5 ? 0.88 + 0.24 * mBrush : 1.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03), mGrill * (1.0 - smoothstep(-0.1, 0.25, mH)));   // dark behind the grille
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.58, 0.27), mTrim);
  if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.05, 0.055, 0.06);
}
`;
const IN_ROUGH = /* glsl */`
roughnessFactor = mix(mFin < 0.5 ? 0.14 : mFin < 1.5 ? 0.26 + 0.14 * mBrush : 0.42, 0.3, mTrim);
`;
const IN_METAL = /* glsl */`
metalnessFactor = mix(mFin < 1.5 ? 1.0 : 0.85, 1.0, mTrim);
`;
const IN_NORMAL = /* glsl */`
normal = mperturb(-vViewPosition, normal, mH, 1.6);
`;
const IN_EMIT = /* glsl */`
{
  float pulse = 0.55 + 0.45 * sin(uMechT * 3.0 - vMRest.y * 9.0);
  totalEmissiveRadiance += uMechGlow * mGlow * (1.4 + 2.2 * pulse) * 2.6 * uGlowGain * max(smoothstep(0.1, 0.6, uMech), smoothstep(0.05, 0.4, vMArmVis));
}
`;

function interiorMaterial() {
  const m = new THREE.MeshStandardMaterial({ name: 'MechInterior', color: 0xffffff, metalness: 0.9, roughness: 0.3, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, MECH);
    sh.vertexShader = CELL + IN_V + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + IN_BEGIN);
    sh.fragmentShader = CELL + IN_F + sh.fragmentShader
      .replace('void main() {', 'void main() {\n' + IN_FRAG_START)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + IN_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + IN_ROUGH)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + IN_METAL)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + IN_NORMAL)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + IN_EMIT);
  };
  m.customProgramCacheKey = () => 'mechInterior';
  return m;
}

// per-vertex arm attribute (weight on the arm, 0 at the shoulder .. 1 at the wrist, side +1 left / -1 right). Extra
// data only: positions, normals and weights of the body are left as they are.
const ARM_BONE = /^([lr])(Shldr|Forearm|Hand|Carpal|Thumb|Index|Mid|Ring|Pinky)/;
function armAttribute(mesh) {
  const g = mesh.geometry;
  if (g.attributes.mechArm) return;
  const n = g.attributes.position.count, out = new Float32Array(n * 3);
  const bones = mesh.skeleton.bones, inv = mesh.skeleton.boneInverses;
  const bindPos = (name) => { const i = bones.findIndex((b) => b.name === name); return i < 0 ? null : new THREE.Vector3().setFromMatrixPosition(inv[i].clone().invert()); };
  const seg = {};
  for (const c of ['l', 'r']) { const a = bindPos(c + 'ShldrBend'), h = bindPos(c + 'Hand'); if (a && h) seg[c] = [a, h]; }
  if (seg.l && seg.r) {
    const P = g.attributes.position, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      let w = 0, c = null, hand = 0;
      for (let k = 0; k < 4; k++) {
        const wk = SW.getComponent(i, k); if (!wk) continue;
        const m = ARM_BONE.exec(bones[SI.getComponent(i, k)].name); if (!m) continue;
        w += wk; c = m[1]; if (!/Shldr|Forearm/.test(m[2])) hand += wk;
      }
      if (!c || w < 0.05) continue;
      const [a, h] = seg[c]; v.fromBufferAttribute(P, i);
      const ah = h.clone().sub(a), t = THREE.MathUtils.clamp(v.clone().sub(a).dot(ah) / ah.lengthSq(), 0, 1);
      // fade out toward the shoulder seam and keep the hand mostly whole
      w = Math.min(1, w) * THREE.MathUtils.smoothstep(t, 0.06, 0.22) * (1 - 0.3 * hand);
      out[i * 3] = w; out[i * 3 + 1] = Math.min(1, t); out[i * 3 + 2] = c === 'l' ? 1 : -1;
    }
  }
  g.setAttribute('mechArm', new THREE.BufferAttribute(out, 3));
}

// face plate: the front of the head (brow to chin, cheek to cheek) as one piece. The head mesh is weighted to the head
// bone only, so the region is picked geometrically in rest space: an ellipse on the front of the face, front-facing.
function faceAttribute(mesh) {
  const g = mesh.geometry;
  if (g.attributes.mechFace) return;
  const n = g.attributes.position.count, out = new Float32Array(n);
  if (/HeadGeo001$/.test(mesh.name)) {
    const P = g.attributes.position, N = g.attributes.normal;
    for (let i = 0; i < n; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      const e = (x / 0.098) ** 2 + ((y - 1.507) / 0.094) ** 2;
      if (e < 1 && z > 0.035 && (!N || N.getZ(i) > 0.2)) out[i] = 1;
    }
  }
  g.setAttribute('mechFace', new THREE.BufferAttribute(out, 1));
}

// the fringe and the face cover: the bangs hang 3.5 cm in front of the eyes, right where the cover slides out, so the
// cover would pass through them. Real bangs lie on the forehead, so here they ride on the cover: below y 1.60 (the
// cover's top edge) a fringe vertex takes the cover's own transform (slide 5.5 cm out, then turn 1.3 rad up about the
// forehead hinge), fading to none at the hairline (y 1.655), where the roots stay on the scalp. Only the fringe sector
// (full to 34 deg around the head, none past 48 deg; wider drags the side locks into a stretched sheet) and nothing below y 1.45 (the bob's tips), so the side locks stay.
// Checked by counting cover vertices within 4 mm of a hair vertex at u = 0.05 .. 1: worst step 159 before, 22 now (grazes where the cover's side rim passes the temple locks).
const FRINGE_GLSL = /* glsl */`
uniform float uFace;
vec3 fringeLift(vec3 p, out float w) {
  w = smoothstep(0.03, 0.07, p.z) * (1.0 - smoothstep(0.60, 0.84, abs(atan(p.x, p.z - 0.004)))) * smoothstep(1.45, 1.49, p.y)
    * (1.0 - smoothstep(1.60, 1.655, p.y));   // (GLSL smoothstep is undefined with edge0 > edge1)
  float a = -1.3 * smoothstep(0.25, 1.0, uFace) * w, c = cos(a), s = sin(a), k = smoothstep(0.0, 0.3, uFace) * w;
  vec2 d = p.yz - vec2(1.603, 0.072);
  return vec3(p.x, 1.603 + c * d.x - s * d.y + 0.012 * k, 0.072 + s * d.x + c * d.y + 0.055 * k);
}
vec3 fringeRotN(vec3 n, float w) {
  float a = -1.3 * smoothstep(0.25, 1.0, uFace) * w, c = cos(a), s = sin(a);
  return vec3(n.x, c * n.y - s * n.z, s * n.y + c * n.z);
}
`;
function patchHairFringe(m) {
  if (m.userData.mechFringe) return; m.userData.mechFringe = true;
  const pv = m.onBeforeCompile, pk = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : () => '';
  m.onBeforeCompile = (sh, r) => {
    if (pv) pv(sh, r);
    sh.uniforms.uFace = MECH.uFace;
    sh.vertexShader = FRINGE_GLSL + sh.vertexShader
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nfloat mFrW = 0.0; vec3 mFrP = position;\nif (uFace > 0.0) { mFrP = fringeLift(position, mFrW); objectNormal = fringeRotN(objectNormal, mFrW); }')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nif (uFace > 0.0) transformed = mFrP;');
  };
  m.customProgramCacheKey = () => pk() + '|fringe6';
  m.needsUpdate = true;
}

// the eyes, lashes and line art are separate meshes on the same skeleton and rest space: they ride on the plate
function patchFaceOverlay(m, cutBack) {
  if (m.userData.mechFace) return; m.userData.mechFace = true;
  const pv = m.onBeforeCompile, pk = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : () => '';
  m.onBeforeCompile = (sh, r) => {
    if (pv) pv(sh, r);
    if (!mechShaders) return;
    sh.uniforms.uGlowGain = MECH.uGlowGain; sh.uniforms.uFace = MECH.uFace; sh.uniforms.uFacePivot = MECH.uFacePivot; sh.uniforms.uFCrack = MECH.uFCrack; sh.uniforms.uFCrackSide = MECH.uFCrackSide;
    sh.vertexShader = `uniform float uFace;\nuniform vec3 uFacePivot;\nvec3 mfaceRot(vec3 q) { float a = -1.3 * smoothstep(0.25, 1.0, uFace), c = cos(a), s = sin(a); return vec3(q.x, c * q.y - s * q.z, s * q.y + c * q.z); }\n` + sh.vertexShader
      .replace('#include <skinnormal_vertex>', 'if (uFace > 0.0) objectNormal = mfaceRot(objectNormal);\n#include <skinnormal_vertex>')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMFz = position.z; vMFx = position.x;')
      .replace('#include <skinning_vertex>', 'if (uFace > 0.0) transformed = uFacePivot + mfaceRot(transformed - uFacePivot) + vec3(0.0, 0.012, 0.055) * smoothstep(0.0, 0.3, uFace);\n#include <skinning_vertex>');
    sh.vertexShader = 'varying float vMFz;\nvarying float vMFx;\n' + sh.vertexShader;
    // the back of the eyeballs sits inside the head: cut it off once the plate is open
    sh.fragmentShader = 'uniform float uFace;\nuniform float uFCrack;\nuniform vec2 uFCrackSide;\nvarying float vMFz;\nvarying float vMFx;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\n' + (cutBack ? 'if ((uFace > 0.0 || uFCrack * (vMFx >= 0.0 ? uFCrackSide.x : uFCrackSide.y) > 0.45) && vMFz < 0.088) discard;\n' : ''))
      // face crack: once the skin round the eye has come off, the white of the eyeball goes too and the iris stays
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + (cutBack ? 'if (uFCrack * (vMFx >= 0.0 ? uFCrackSide.x : uFCrackSide.y) > 0.45) { vec3 mc = diffuseColor.rgb; float mx = max(mc.r, max(mc.g, mc.b)), mn = min(mc.r, min(mc.g, mc.b)); if (mx > 0.55 && mx - mn < 0.18 * mx) discard; }\n' : ''));
  };
  m.customProgramCacheKey = () => pk() + (mechShaders ? '|mechface4' + (cutBack ? 'c' : '') : '');
  m.needsUpdate = true;
}

// robot face under the plate (inspired by the references: radial-fin eye sockets with lens irises, chrome teeth, a
// nasal block, cheek plates and a forehead module). Built in the head mesh's rest units and carried by the head bone;
// the irises turn with the gaze and the lower teeth with jawOpen.
function faceRig(h, M) {
  const sk = h.skeleton, hi = sk.bones.findIndex((b) => b.name === 'head');
  if (hi < 0) return null;
  const head = sk.bones[hi];
  h.updateMatrixWorld(true);
  // rest (mesh space) -> world in the current pose, exactly as the skinning does it for a vertex bound to the head
  const T = new THREE.Matrix4().copy(h.matrixWorld).multiply(h.bindMatrixInverse).multiply(head.matrixWorld).multiply(sk.boneInverses[hi]).multiply(h.bindMatrix);
  const G = new THREE.Group(); G.name = 'MechFace'; G.userData.noExport = true;
  T.decompose(G.position, G.quaternion, G.scale);
  const add = (o, par = G) => { par.add(o); return o; };
  // skull front: a dark glossy shell with a gunmetal brow ridge
  // (phi is measured from -x: a front shell is centred on phi = pi/2)
  const shell = add(mesh(new THREE.SphereGeometry(1, 32, 20, Math.PI * 0.08, Math.PI * 0.84, Math.PI * 0.22, Math.PI * 0.56), M.black));
  shell.scale.set(0.092, 0.1, 0.066); shell.position.set(0, 1.505, 0.02);
  shell.material = M.black;
  const brow = add(mesh(cbox(0.17, 0.014, 0.024), M.gun, [0, 1.578, 0.075]));
  brow.rotation.x = 0.25;
  // forehead module: brushed plate, two bolts and a glow slit
  // (it sits on the brow ridge)
  add(mesh(cbox(0.07, 0.024, 0.006), M.brushed, [0, 1.595, 0.07], [-0.45, 0, 0]));
  add(mesh(cbox(0.044, 0.003, 0.004), M.glow, [0, 1.595, 0.0735], [-0.45, 0, 0]));
  for (const x of [-0.028, 0.028]) add(mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.004, 10), M.chrome, [x, 1.595, 0.073], [Math.PI / 2 - 0.45, 0, 0]));
  // eyes: chrome bezel, a ring of radial fins (aperture), dark glass lens with a glowing iris; the eye group turns
  const eyes = [];
  for (const sx of [1, -1]) {
    const c = new THREE.Vector3(sx * 0.043, 1.524, 0.062);
    const sock = add(new THREE.Group()); sock.position.copy(c).add(new THREE.Vector3(0, 0, 0.024)); sock.scale.setScalar(1.55);
    sock.add(mesh(new THREE.TorusGeometry(0.0175, 0.0028, 10, 36), M.chrome));
    sock.add(mesh(new THREE.CylinderGeometry(0.019, 0.017, 0.01, 36, 1, true), M.gun, [0, 0, -0.005], [Math.PI / 2, 0, 0]));
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2, f = mesh(cbox(0.0085, 0.0016, 0.006), i % 2 ? M.brushed : M.gun);
      f.position.set(Math.cos(a) * 0.0115, Math.sin(a) * 0.0115, -0.002); f.rotation.z = a; f.rotation.y = 0.35;
      sock.add(f);
    }
    const eye = add(new THREE.Group()); eye.position.copy(c); eye.scale.setScalar(1.45);
    eye.add(mesh(new THREE.SphereGeometry(0.0185, 24, 16), M.black));
    eye.add(mesh(new THREE.CylinderGeometry(0.0072, 0.0072, 0.004, 24), M.glow, [0, 0, 0.0175], [Math.PI / 2, 0, 0]));
    eye.add(mesh(new THREE.CylinderGeometry(0.0034, 0.0034, 0.0045, 18), M.black, [0, 0, 0.0185], [Math.PI / 2, 0, 0]));
    eye.add(mesh(new THREE.TorusGeometry(0.0078, 0.0012, 6, 24), M.chrome, [0, 0, 0.0185]));
    eyes.push(eye);
  }
  // nasal block with vents
  const nose = add(new THREE.Group()); nose.position.set(0, 1.48, 0.094); nose.scale.setScalar(0.75);
  nose.add(mesh(cbox(0.016, 0.03, 0.014), M.brushed, [0, 0, 0], [0.3, 0, 0]));
  for (let i = 0; i < 4; i++) nose.add(mesh(cbox(0.012, 0.0016, 0.002), M.black, [0, -0.008 + i * 0.005, 0.0047 + i * 0.0015], [0.3, 0, 0]));   // on the block's slanted face
  // endoskeleton, built once and fixed to the skull: it is there under the skin from the start and the cover only uncovers it
  const bar = (a, b, r, m) => {   // a round strut from a to b
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
    const o = mesh(new THREE.CylinderGeometry(r, r, d.length(), 10), m);
    o.position.copy(A).addScaledVector(d, 0.5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return add(o);
  };
  // forehead hinge: the cover's two knuckles on a pin through the brow, at the pivot the shader turns it about
  bar([-0.05, 1.603, 0.074], [0.05, 1.603, 0.074], 0.0022, M.chrome);
  for (const sx of [1, -1]) {
    add(mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.012, 16), M.gun, [sx * 0.036, 1.603, 0.074], [0, 0, Math.PI / 2]));
    // the lift actuator: a small piston from the temple up to the knuckle
    bar([sx * 0.07, 1.555, 0.045], [sx * 0.045, 1.598, 0.07], 0.0032, M.gun);
    bar([sx * 0.058, 1.576, 0.057], [sx * 0.042, 1.6, 0.072], 0.0018, M.chrome);
    // zygomatic arch: cheekbone bar from below the eye socket back to the temple, and the cheek plate on it
    bar([sx * 0.034, 1.492, 0.082], [sx * 0.074, 1.5, 0.042], 0.0035, M.brushed);
    bar([sx * 0.074, 1.5, 0.042], [sx * 0.08, 1.54, 0.02], 0.003, M.gun);
    const ck = add(mesh(cbox(0.03, 0.026, 0.005), M.gun, [sx * 0.064, 1.47, 0.066])); ck.rotation.set(0.1, sx * 0.7, sx * -0.18);
    // socket frame: struts from the brow ridge down round each eye
    bar([sx * 0.016, 1.572, 0.08], [sx * 0.024, 1.5, 0.088], 0.0022, M.chrome);
    bar([sx * 0.07, 1.57, 0.062], [sx * 0.072, 1.505, 0.06], 0.0022, M.chrome);
    // maxilla: plate from the nasal block out to the cheekbone, carrying the upper teeth
    const mx = add(mesh(cbox(0.034, 0.012, 0.004), M.brushed, [sx * 0.022, 1.468, 0.094])); mx.rotation.set(0.15, sx * 0.35, 0);
    // temporomandibular joint: pin and housing the jaw turns on
    add(mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.01, 16), M.gun, [sx * 0.068, 1.466, 0.04], [0, 0, Math.PI / 2]));
    add(mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.016, 10), M.chrome, [sx * 0.068, 1.466, 0.04], [0, 0, Math.PI / 2]));
  }
  // neck column: vertebra discs on a central spine under the jaw
  for (let i = 0; i < 4; i++) add(mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.005, 18), i % 2 ? M.gun : M.brushed, [0, 1.415 - i * 0.014, 0.005]));
  bar([0, 1.43, 0.005], [0, 1.36, 0.0], 0.004, M.chrome);
  // teeth: upper row fixed to the skull, lower row on a jaw that turns with jawOpen
  const row = (par, y, z0, up) => {
    for (let i = 0; i < 12; i++) {
      const a = (i - 5.5) / 5.5 * 1.05, w = 0.0058 - Math.abs(i - 5.5) * 0.00025;
      const t = mesh(cbox(w, 0.0085, 0.0045), M.chrome);
      t.position.set(Math.sin(a) * 0.03, y, z0 + (Math.cos(a) - 1) * 0.024); t.rotation.y = a;
      par.add(t);
    }
    par.add(mesh(new THREE.TorusGeometry(0.03, 0.0035, 8, 28, Math.PI * 0.72), M.gun, [0, y + (up ? 0.006 : -0.006), z0 - 0.024], [Math.PI / 2, 0, Math.PI * 0.14 + Math.PI / 2 - Math.PI * 0.36]));
  };
  row(G, 1.458, 0.098, true);
  const jaw = add(new THREE.Group()); jaw.position.set(0, 1.466, 0.04);
  const jw = add(new THREE.Group(), jaw); jw.position.set(0, -1.466, -0.04);
  row(jw, 1.4485, 0.096, false);
  const chin = mesh(cbox(0.05, 0.012, 0.03), M.gun, [0, 1.434, 0.08]); jw.add(chin);
  for (const sx of [1, -1]) {
    jw.add(mesh(cbox(0.006, 0.03, 0.05), M.brushed, [sx * 0.04, 1.452, 0.068], [0.2, 0, 0]));
    // mandible arm: from the joint pin forward and down to the chin block
    const A = new THREE.Vector3(sx * 0.068, 1.466, 0.04), B = new THREE.Vector3(sx * 0.03, 1.436, 0.082), d = B.clone().sub(A);
    const arm = mesh(cbox(0.005, d.length(), 0.008), M.gun); arm.position.copy(A).addScaledVector(d, 0.5);
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); jw.add(arm);
  }
  // ---- working parts. Each moving part is driven by something that already moves: the lids by the blink, the jaw
  // muscles and cables by jawOpen. Links between a fixed and a moving point are re-aimed every frame (live()).
  const toG = (obj, p, out) => { out.copy(p); for (let o = obj; o && o !== G; o = o.parent) { o.updateMatrix(); out.applyMatrix4(o.matrix); } return out; };
  const UC = new THREE.CylinderGeometry(1, 1, 1, 10);
  const links = [], _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), YA = new THREE.Vector3(0, 1, 0);
  const aim = (o, a, b, len) => { _d.subVectors(b, a); const L = _d.length(); o.quaternion.setFromUnitVectors(YA, _d.divideScalar(L)); o.position.copy(a).addScaledVector(_d, (len ?? L) / 2); o.scale.y = len ?? L; };
  // a cable or rod from A (on objA) to B (on objB)
  const cable = (r, m, objA, A, objB, B) => { const o = add(mesh(UC, m)); o.scale.set(r, 1, r); links.push({ kind: 0, o, objA, A: new THREE.Vector3(...A), objB, B: new THREE.Vector3(...B) }); };
  // a telescopic cylinder: the barrel hangs on A, the rod on B, each its share of the closed length
  const ram = (r, objA, A, objB, B) => {
    const bo = add(mesh(UC, M.gun)), ro = add(mesh(UC, M.chrome)), cap = add(mesh(UC, M.brushed));
    bo.scale.set(r, 1, r); ro.scale.set(r * 0.55, 1, r * 0.55); cap.scale.set(r * 1.25, 1, r * 1.25);
    const L0 = new THREE.Vector3(...A).distanceTo(new THREE.Vector3(...B));
    links.push({ kind: 1, bo, ro, cap, L0, objA, A: new THREE.Vector3(...A), objB, B: new THREE.Vector3(...B) });
  };
  for (const sx of [1, -1]) {
    // jaw closers (masseter): from the cheekbone bar down to the mandible arm
    ram(0.0034, G, [sx * 0.074, 1.5, 0.044], jw, [sx * 0.052, 1.446, 0.058]);
    // jaw openers (digastric): two cables from under the chin back to the neck column
    cable(0.0012, M.rubber, jw, [sx * 0.016, 1.432, 0.07], G, [sx * 0.012, 1.4, 0.012]);
    // mouth-corner tendons (zygomaticus): from the cheekbone to the corner of the lower teeth
    cable(0.0011, M.rubber, G, [sx * 0.05, 1.497, 0.084], jw, [sx * 0.03, 1.447, 0.088]);
    cable(0.0011, M.rubber, G, [sx * 0.06, 1.49, 0.07], jw, [sx * 0.034, 1.44, 0.084]);
    // temple plate with a ring of bolts, where the skull shell meets the side of the head
    const tp = add(new THREE.Group()); tp.position.set(sx * 0.083, 1.535, 0.03); tp.rotation.y = sx * 1.15;
    tp.add(mesh(new THREE.CylinderGeometry(0.016, 0.017, 0.004, 24), M.brushed, [0, 0, 0], [Math.PI / 2, 0, 0]));
    tp.add(mesh(new THREE.TorusGeometry(0.0165, 0.0012, 6, 28), M.gun, [0, 0, 0.002]));
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; tp.add(mesh(new THREE.CylinderGeometry(0.0016, 0.0016, 0.003, 8), M.chrome, [Math.cos(a) * 0.0125, Math.sin(a) * 0.0125, 0.0025], [Math.PI / 2, 0, 0])); }
    tp.add(mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.005, 16), M.gun, [0, 0, 0.003], [Math.PI / 2, 0, 0]));
    // brow servo: a small motor block above each eye, its shaft to the lid hinge
    add(mesh(cbox(0.014, 0.009, 0.01), M.gun, [sx * 0.043, 1.566, 0.07]));
    add(mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.012, 10), M.chrome, [sx * 0.043, 1.566, 0.07], [0, 0, Math.PI / 2]));
  }
  // eyelid shutters: two curved leaves per eye that close over the lens with the blink, hinged across the eye centre
  const lids = [];
  for (const [i, sx] of [[0, 1], [1, -1]]) {
    const c = new THREE.Vector3(sx * 0.043, 1.524, 0.062), r = 0.0305;
    const mk = (up) => {
      const g = add(new THREE.Group()); g.position.copy(c);
      const leaf = mesh(new THREE.SphereGeometry(r, 28, 8, 0, Math.PI * 2, up ? 0 : Math.PI / 2, Math.PI / 2), M.brushed);
      g.add(leaf);
      g.add(mesh(new THREE.TorusGeometry(r, 0.0011, 6, 36, Math.PI), M.chrome, [0, 0, 0], [up ? -Math.PI / 2 : Math.PI / 2, 0, 0]));   // the leaf's lip
      for (const s2 of [1, -1]) g.add(mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.004, 12), M.chrome, [s2 * (r + 0.0015), 0, 0], [0, 0, Math.PI / 2]));   // hinge pins
      return g;
    };
    lids.push({ i, up: mk(true), lo: mk(false) });
  }
  const live = (F, jo) => {
    jaw.updateMatrix();
    for (const L of links) {
      toG(L.objA, L.A, _a); toG(L.objB, L.B, _b);
      if (L.kind === 0) { aim(L.o, _a, _b); continue; }
      const sh = 0.55 * L.L0;
      aim(L.bo, _a, _b, sh); aim(L.cap, _a, _b, 0.12 * L.L0); aim(L.ro, _b, _a, sh);
    }
    // lids: open = leaves folded back over the top and under the bottom; shut = they meet in front of the lens
    const t = F && F.total ? F.total : {};
    for (const l of lids) {
      const b = Math.min(1, t[l.i === 0 ? 'eyeBlinkLeft' : 'eyeBlinkRight'] || 0), sq = 0.25 * (t[l.i === 0 ? 'eyeSquintLeft' : 'eyeSquintRight'] || 0);
      const k = Math.min(1, b + sq);
      l.up.rotation.x = -0.55 + (Math.PI / 2 + 0.55) * k * 0.98;
      l.lo.rotation.x = 0.75 - (Math.PI / 2 + 0.75) * k * 0.98;
    }
  };
  G.traverse((o) => { o.userData.noExport = true; if (o.isMesh) o.frustumCulled = false; });
  head.attach(G);
  G.userData.s0 = G.scale.clone();
  G.visible = false;
  live(null, 0);
  return { G, eyes, jaw, live };
}

// ---- 3D mechanism (viewer only). Materials: polished chrome, brushed steel (anisotropic), dark gunmetal with a
// clear coat, black rubber for cables, and the glow.
let MAT = null;
function mats() {
  if (MAT) return MAT;
  MAT = {
    chrome: new THREE.MeshPhysicalMaterial({ name: 'MechChrome', color: 0xa7adb5, metalness: 1, roughness: 0.26 }),
    brushed: new THREE.MeshPhysicalMaterial({ name: 'MechBrushed', color: 0x9ea5ae, metalness: 1, roughness: 0.3, anisotropy: 0.85 }),
    gun: new THREE.MeshPhysicalMaterial({ name: 'MechGunmetal', color: 0x3a3f47, metalness: 1, roughness: 0.34, clearcoat: 0.5, clearcoatRoughness: 0.2 }),
    rubber: new THREE.MeshStandardMaterial({ name: 'MechCable', color: 0x45484e, metalness: 0.9, roughness: 0.42 }),   // braided steel sleeve
    glow: new THREE.MeshStandardMaterial({ name: 'MechGlow', color: 0x000000, emissive: MECH.uMechGlow.value.clone(), emissiveIntensity: 6.0 }),
    led: new THREE.MeshStandardMaterial({ name: 'MechLED', color: 0x000000, emissive: new THREE.Color(0x6dff5a), emissiveIntensity: 4.0 }),
    black: new THREE.MeshPhysicalMaterial({ name: 'MechBlackGloss', color: 0x16171a, metalness: 0.95, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.12 }),   // black anodised
    red: new THREE.MeshStandardMaterial({ name: 'MechWireRed', color: 0xb02a1a, metalness: 0.75, roughness: 0.32 }),   // anodised copper-red
    blue: new THREE.MeshStandardMaterial({ name: 'MechWireBlue', color: 0x2a4f9a, metalness: 0.75, roughness: 0.32 }),
  };
  return MAT;
}
const mesh = (geo, m, pos, rot) => { const o = new THREE.Mesh(geo, m); if (pos) o.position.set(...pos); if (rot) o.rotation.set(...rot); o.castShadow = false; return o; };
// a toothed gear lying in the XZ plane
function gear(r, h, teeth, M) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(r, r, h, 28), M.brushed));
  g.add(mesh(new THREE.CylinderGeometry(r * 0.35, r * 0.35, h * 1.6, 16), M.chrome));
  g.add(mesh(new THREE.TorusGeometry(r * 0.62, h * 0.18, 6, 24), M.gun, null, [Math.PI / 2, 0, 0]));
  g.add(mesh(boltCircle(r * 0.5, 6, r * 0.06, h * 0.5), M.chrome));   // hub bolts on the web
  const tg = cbox(r * 0.22, h, r * 0.22);
  for (let i = 0; i < teeth; i++) { const a = i / teeth * Math.PI * 2; g.add(mesh(tg, M.brushed, [Math.cos(a) * r * 1.06, 0, Math.sin(a) * r * 1.06], [0, -a, 0])); }
  return g;
}
// a hydraulic cylinder along +Y: barrel and a rod that slides out (rod.userData.ext = travel)
function piston(len, r, M) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(r, r, len * 0.58, 12), M.gun, [0, len * 0.29, 0]));
  g.add(mesh(new THREE.CylinderGeometry(r * 1.25, r * 1.25, len * 0.06, 12), M.chrome, [0, len * 0.58, 0]));
  g.add(mesh(new THREE.CylinderGeometry(r * 1.3, r * 1.3, len * 0.05, 12), M.chrome, [0, len * 0.025, 0]));
  const rod = mesh(new THREE.CylinderGeometry(r * 0.45, r * 0.45, len * 0.5, 10), M.chrome, [0, len * 0.6, 0]);
  rod.userData.y0 = len * 0.6; rod.userData.ext = len * 0.22; g.add(rod);
  // pin ends (fork and pin at the base, a rod end with a spherical bearing at the tip) and the two oil ports
  const e0 = clevisEnd(M, { fork: true }); e0.scale.setScalar(r); g.add(e0);
  const e1 = clevisEnd(M, { ball: true }); e1.position.y = len * 0.25 + r * 0.6; e1.scale.setScalar(r * 0.8); rod.add(e1);
  for (const t of [0.1, 0.5]) { const pt = port(M); pt.position.set(r * 0.92, len * t, 0); pt.rotation.z = -Math.PI / 2; pt.scale.setScalar(r); g.add(pt); }
  g.userData.rod = rod;
  return g;
}

// the mechanism inside each arm: a segmented core with collars, gears, three hydraulic cylinders, cables wound round it,
// glowing rings, and hinged two-link struts that unfold out of it. Both arms use the same random layout mirrored.
function armRig(skel, c) {
  const B = (n) => skel.bones.find((b) => b.name === n);
  const segs = [[B(c + 'ShldrBend'), B(c + 'ForearmBend'), 0.06, 0.5], [B(c + 'ForearmBend'), B(c + 'Hand'), 0.5, 1.0]];
  if (segs.some(([a, b]) => !a || !b)) return null;
  const M = mats(), mir = c === 'l' ? 1 : -1;
  const parts = [], groups = [], spin = [], rods = [];
  let seed = 17; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const [bone, child, t0, t1] of segs) {
    const wp = bone.getWorldPosition(new THREE.Vector3()), cp = child.getWorldPosition(new THREE.Vector3());
    const L = wp.distanceTo(cp), ws = bone.getWorldScale(new THREE.Vector3()).x;
    const axis = bone.worldToLocal(cp.clone()).normalize();
    const g = new THREE.Group(); g.name = 'MechArm_' + bone.name; g.userData.noExport = true; g.visible = false;
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
    g.scale.set(mir / ws, 1 / ws, 1 / ws);           // children below are in metres; the right arm is the mirror image
    bone.add(g); groups.push(g);
    const inner = new THREE.Group(); g.add(inner);   // grows out with the break-up
    // core: alternating gunmetal sleeves and chrome collars
    const n = 6;
    for (let k = 0; k < n; k++) {
      const y0 = L * (0.04 + 0.92 * k / n), h = L * 0.92 / n;
      inner.add(mesh(new THREE.CylinderGeometry(0.0085, 0.0085, h * 0.8, 14), k % 2 ? M.gun : M.brushed, [0, y0 + h / 2, 0]));
      inner.add(mesh(new THREE.CylinderGeometry(0.011, 0.011, h * 0.18, 16), M.chrome, [0, y0 + h * 0.95, 0]));
    }
    // gears near both joints, spinning in opposite directions
    // gears driven by the axial twist of the segment (the twist bone), meshing in opposite directions
    const tw = child.parent && child.parent !== bone && /Twist/.test(child.parent.name) ? child.parent : null;
    for (const [f, d] of [[0.14, 1], [0.8, -1]]) { const gr = gear(0.014, 0.004, 14, M); gr.position.y = L * f; inner.add(gr); spin.push([gr, d * 3, tw, tw ? tw.quaternion.clone() : null, tw ? tw.worldToLocal(cp.clone()).normalize() : null]); }
    // glowing rings
    for (let k = 0; k < 3; k++) inner.add(mesh(new THREE.TorusGeometry(0.0125, 0.0018, 6, 20), M.glow, [0, L * (0.3 + 0.22 * k), 0], [Math.PI / 2, 0, 0]));
    // cables wound round the core
    for (let k = 0; k < 4; k++) {
      const pts = []; for (let i = 0; i <= 24; i++) { const t = i / 24, a = k * 1.571 + t * 2.2; pts.push(new THREE.Vector3(Math.cos(a) * 0.0125, L * (0.06 + 0.88 * t), Math.sin(a) * 0.0125)); }
      inner.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.0013, 5), M.rubber));
    }
    inner.scale.setScalar(0.001);
    parts.push({ kind: 'core', obj: inner, t: (t0 + t1) / 2, g });
    // hinged two-link struts
    const N = 3;
    for (let k = 0; k < N; k++) {
      const f = (k + 0.5) / N, phi = k * 2.4 + rnd() * 0.6, len = L * (0.18 + 0.12 * rnd());
      const pivot = new THREE.Group(); pivot.position.y = L * (0.05 + f * 0.9); pivot.rotation.y = phi; g.add(pivot);
      // the hinge sits on a lug outside the collars and gears (r 18 mm), so the folded links never pass through the core
      const lug = mesh(cbox(0.018, 0.006, 0.007), M.gun, [0.0145, 0, 0]); lug.scale.setScalar(0.001); pivot.add(lug);
      const arm = new THREE.Group(); arm.position.x = 0.021; arm.userData.lug = lug; pivot.add(arm);              // swings about local Z: 0 = along the core, 1 = out
      arm.add(mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.008, 12), M.chrome, null, [Math.PI / 2, 0, 0]));
      arm.add(mesh(cbox(0.005, len, 0.0035), M.gun, [0.004, len / 2, 0]));
      arm.add(mesh(cbox(0.0012, len * 0.8, 0.0038), M.chrome, [0.0068, len / 2, 0]));
      const pi = piston(len * 0.9, 0.0022, M); pi.position.set(-0.002, len * 0.04, 0.004); arm.add(pi); rods.push(pi.userData.rod);
      const elbow = new THREE.Group(); elbow.position.set(0.004, len, 0); arm.add(elbow);
      elbow.add(mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.007, 12), M.brushed, null, [Math.PI / 2, 0, 0]));
      const l2 = len * 0.55;
      elbow.add(mesh(cbox(0.0035, l2, 0.003), M.brushed, [0, l2 / 2, 0]));
      elbow.add(mesh(new THREE.SphereGeometry(0.0028, 10, 8), M.glow, [0, l2, 0]));
      arm.scale.setScalar(0.001);
      parts.push({ kind: 'strut', g, arm, elbow, t: t0 + (t1 - t0) * f, h: rnd(), open: 0.9 + 0.5 * rnd(), lean: rnd() - 0.5, bend: 0.6 + 0.8 * rnd() });
    }
  }
  return { groups, parts, spin, rods };
}

// the mechanism inside the trunk, seen through the opened panels and the windows in the plate layer: a spine of
// vertebrae, a ribcage of chrome bars, a glowing reactor behind the sternum, shoulder actuators and a gear stack in
// the abdomen. Built in world space around the current bones and attached to them (so it follows every pose).
function trunkRig(skel) {
  const B = (n) => skel.bones.find((b) => b.name === n);
  const chain = ['pelvis', 'abdomenLower', 'abdomenUpper', 'chestLower', 'chestUpper', 'neckLower'].map(B);
  if (chain.some((b) => !b)) return null;
  const M = mats(), P = chain.map((b) => b.getWorldPosition(new THREE.Vector3()));
  const items = [], spin = [], rods = [], flex = [];
  const add = (bone, obj, when) => { obj.userData.noExport = true; obj.visible = false; bone.attach(obj); obj.userData.s0 = obj.scale.clone(); items.push({ obj, when }); return obj; };
  const Y = new THREE.Vector3(0, 1, 0);
  // spine implant: a column of modular units (glossy black housings with side wings, a status LED, bolt knobs on
  // short rods either side) with a long neck module on top and a brushed sacral block at the bottom. Each unit rides on
  // its own spine bone, so the column bends segment by segment with the trunk.
  for (let i = 0; i < chain.length - 1; i++) {
    const a = P[i], b = P[i + 1], d = b.clone().sub(a), L = d.length(), q = new THREE.Quaternion().setFromUnitVectors(Y, d.clone().normalize());
    const g = new THREE.Group(); g.position.copy(a).add(new THREE.Vector3(0, 0, -0.05)); g.quaternion.copy(q);
    if (i === chain.length - 2) {                       // neck module
      g.add(mesh(cbox(0.02, L * 0.95, 0.014), M.black, [0, L / 2, 0]));
      g.add(mesh(cbox(0.01, L * 0.55, 0.004), M.glow, [0, L * 0.5, -0.0075]));
      g.add(mesh(cbox(0.026, 0.008, 0.016), M.brushed, [0, L * 0.12, 0]));
      g.add(mesh(cbox(0.026, 0.008, 0.016), M.brushed, [0, L * 0.9, 0]));
    } else {
      const nv = Math.max(1, Math.round(L / 0.045));
      for (let k = 0; k < nv; k++) {
        const y = L * (k + 0.5) / nv, u = new THREE.Group(); u.position.y = y; g.add(u);
        u.add(mesh(cbox(0.03, 0.022, 0.018), M.black));                                // housing
        u.add(mesh(cbox(0.018, 0.012, 0.012), M.black, [0, -0.015, -0.002]));           // lower step
        for (const sx of [1, -1]) {
          u.add(mesh(cbox(0.016, 0.012, 0.012), M.black, [sx * 0.019, -0.004, 0.002], [0, 0, sx * 0.5]));   // wing
          u.add(mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 0.022, 8), M.chrome, [sx * 0.03, 0.012, 0.002], [0, 0, sx * 1.0])); // rod
          const knob = mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.006, 20), M.black, [sx * 0.04, 0.02, -0.004], [Math.PI / 2, 0, 0]);
          knob.add(mesh(cbox(0.009, 0.0072, 0.0015), M.chrome));                         // slotted screw head
          u.add(knob);
        }
        u.add(mesh(cbox(0.008, 0.004, 0.002), M.led, [0, 0.002, -0.0095]));            // status LED
        u.add(mesh(cbox(0.012, 0.005, 0.0015), M.brushed, [0, -0.007, -0.0095]));     // label plate
        u.add(mesh(new THREE.CylinderGeometry(0.006, 0.006, L / nv - 0.02, 10), M.gun, [0, L / nv / 2, 0])); // link to the next unit
      }
      if (i === 0) {                                     // sacral block
        g.add(mesh(cbox(0.05, 0.04, 0.02), M.brushed, [0, -0.01, 0]));
        g.add(mesh(new THREE.CylinderGeometry(0.004, 0.02, 0.025, 4), M.brushed, [0, -0.04, 0], [0, Math.PI / 4, 0]));
        for (const sx of [1, -1]) g.add(mesh(cbox(0.012, 0.035, 0.024), M.black, [sx * 0.03, -0.008, 0]));
      }
    }
    add(chain[i], g, 0.1);
  }
  // ribcage: chrome bars curving round from the spine
  const chestC = P[3].clone().lerp(P[4], 0.5);
  for (let k = 0; k < 5; k++) {
    const y = P[3].y - 0.02 + k * 0.03, R = 0.085 - Math.abs(k - 2) * 0.006;
    for (const sx of [1, -1]) {
      const rib = mesh(new THREE.TorusGeometry(R, 0.0042, 8, 32, Math.PI * 0.78), k % 2 ? M.chrome : M.brushed);
      rib.position.set(chestC.x, y, chestC.z - 0.005);
      rib.rotation.set(Math.PI / 2, 0, sx > 0 ? -Math.PI * 0.5 : Math.PI * 0.5 - Math.PI * 0.78);
      rib.scale.set(1, 0.72, 1);
      add(chain[k < 3 ? 3 : 4], rib, 0.25);
    }
  }
  // sternum reactor
  {
    const g = new THREE.Group(); g.position.set(chestC.x, chestC.y, chestC.z + 0.02); g.scale.setScalar(0.8);
    g.add(mesh(new THREE.CylinderGeometry(0.03, 0.032, 0.012, 32), M.gun, null, [Math.PI / 2, 0, 0]));
    g.add(mesh(new THREE.TorusGeometry(0.024, 0.004, 10, 32), M.chrome));
    g.add(mesh(new THREE.TorusGeometry(0.016, 0.0025, 8, 32), M.glow, [0, 0, 0.003]));
    g.add(mesh(new THREE.SphereGeometry(0.009, 16, 12), M.black, [0, 0, 0.004]));   // dark lens (the bare glow sphere bloomed out)
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; g.add(mesh(cbox(0.004, 0.012, 0.006), M.brushed, [Math.cos(a) * 0.033, Math.sin(a) * 0.033, 0.002], [0, 0, a])); }
    add(chain[4], g, 0.2); spin.push([g.children[1], 0.5, 'z']);
  }
  // abdomen: a stack of gears with pistons either side
  for (let k = 0; k < 3; k++) {
    const gr = gear(0.03 - k * 0.004, 0.006, 18, M); gr.position.copy(P[1]).lerp(P[2], k / 2).add(new THREE.Vector3(0, 0, 0.005));
    add(chain[1 + (k > 1 ? 1 : 0)], gr, 0.15); flex.push([gr, k % 2 ? -2.2 : 3.1]);
  }
  return { items, spin, rods, flex, spineBone: chain[1], spineQ0: chain[1].quaternion.clone(), spineBone2: chain[2], spineQ02: chain[2].quaternion.clone() };
}
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// bodies: the CloneX body and head skins
export function buildMech(bodies) {
  const mat = interiorMaterial(), inner = [];
  for (const b of bodies) {
    armAttribute(b); faceAttribute(b); canSlot(b, MECH);
    for (const m of [].concat(b.material)) if (!/Mouth/i.test(m.name)) patchSkin(m);
    if (/Mouth/i.test([].concat(b.material)[0].name)) continue;
    const s = new THREE.SkinnedMesh(b.geometry, mat);
    s.name = b.name + '_MechInterior';
    s.bind(b.skeleton, b.bindMatrix);
    s.frustumCulled = false; s.visible = false;
    s.userData.noExport = true;
    b.parent.add(s); s.position.copy(b.position); s.quaternion.copy(b.quaternion); s.scale.copy(b.scale);
    inner.push(s);
  }
  const skins = bodies.flatMap((b) => [].concat(b.material)).filter((m) => !/Mouth/i.test(m.name));
  const side0 = skins.map((m) => m.side);
  let on = false;
  const suit = bodies.find((b) => /Suit/.test(b.name)) || bodies[0];
  // one skeleton only: the fitted internal frame (prosthesis.js) is the bone structure under the skin. The old arm cores and
  // trunk column here duplicated it (two spines, a rod through the humerus) and ran through it, so they are not built.
  const arms = { l: null, r: null };
  const trunk = null;
  const headMesh = bodies.find((b) => /HeadGeo001$/.test(b.name));
  const mouthMesh = bodies.find((b) => /Mouth/i.test([].concat(b.material)[0].name));
  const overlays = [], hideOnFace = [];
  let top = suit; while (top.parent) top = top.parent;
  top.traverse((o) => {
    if (!o.isMesh) return;
    if (/^Clonex_Eyes|Eyelashes|^M_LINES_GEO/i.test(o.name)) { overlays.push(o); for (const m of [].concat(o.material)) patchFaceOverlay(m, /Eyes/i.test(o.name)); }
    if (/InnerMouth/i.test(o.name)) hideOnFace.push(o);
    if (o.name === 'Hair') for (const m of [].concat(o.material)) patchHairFringe(m);
  });
  if (mouthMesh) hideOnFace.push(mouthMesh);
  const vis0 = new Map();
  let face = null; try { face = headMesh ? faceRig(headMesh, mats()) : null; } catch (e) { console.warn('mech face not built', e); }
  let faceSrc = null;
  // face cover (顔カバー): the front of the face is one cover on a hinge at the top of the forehead. It slides out
  // 3 cm (clear of the fringe), then lifts ~100 deg like a visor. The machine face behind it is built once, fixed to
  // the skull at its working size and place: it is simply there when the cover comes up (nothing rises or grows).
  let faceLift = 0;
  const updateFace = () => {
    const u = faceLift;
    MECH.uFace.value = u; MECH.uFCrack.value = 0;
    for (const o of hideOnFace) { if (!vis0.has(o)) vis0.set(o, o.visible); if (u >= 0.02) o.visible = false; else if (!o.visible && vis0.get(o)) o.visible = true; }
    if (!face) return;
    if (faceSrc && faceSrc.st) faceSrc.st.eyeLock = Math.min(1, u / 0.02);
    // the machine face shows only once the skin is drawn with the cover shader: in the frame the shaders are switched
    // on the skin is still the plain one and the face's parts would poke through the closed face
    face.G.visible = u > 0 && shaderAge >= 2;
    face.G.scale.copy(face.G.userData.s0);
  };
  let world = suit; while (world.parent) world = world.parent;
  let linkage = null;
  try { linkage = buildLinkage(suit.skeleton, world, mats(), gear); if (linkage.missing.length) console.warn('mech linkage: missing bones for', [...new Set(linkage.missing)]); } catch (e) { console.warn('mech linkage not built', e); }
  // the swarm (panel arms, small parts, pistons) and the arm cannon are built the first time they are needed, so
  // the page opens without them (lighter start-up and memory on phones)
  let deployU = 0, glowLights = [];
  const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x));
  const unEase = (y) => (y < 0.5 ? Math.sqrt(y / 2) : 1 - Math.sqrt((1 - y) / 2));
  // real positions read back from the parts (not the command): the interlock check compares these with the switches
  const FB = { panels: () => unEase(MECH.uMech.value), face: () => faceLift, arm: () => unEase(MECH.uArm.value),
    back: () => (back ? back.value : 0), cannon: () => (cannon ? cannon.value : 0), legs: () => shellLegs, vents: () => shellVents, hatch: () => (hatch ? hatch.value : 0), weapons: () => (weap ? weap.value : 0) };
  const seqs = new Map();
  function deploySeq(parts) {
    const on = DEPLOY_STEPS.filter((d) => parts[d.key]);
    if (!on.length) return null;
    const id = on.map((d) => d.key).join('+');
    if (seqs.has(id)) return seqs.get(id);
    const steps = on.map((d) => {
      const n = d.need.find(([k]) => parts[k]);
      return { key: d.key, label: d.label, kind: 'linear', dur: d.dur, fb: FB[d.key], ...(n ? { at: { key: n[0], frac: n[1] } } : { after: [] }) };
    });
    // only the full deployment is listed in the drive check (the part selections are its subsets)
    const q = new Sequence('Full deploy', steps, { register: id === DEPLOY_STEPS.map((d) => d.key).join('+') });
    seqs.set(id, q); return q;
  }
  const gp = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let swarm = null, cannon = null, swarmTried = false, cannonTried = false, detail = 1, back = null, backTried = false, shell = null, shellTried = false, shellLegs = 0, shellVents = 0, hatch = null, hatchTried = false, weap = null, weapTried = false;
  const garments = [];
  window.__mechPerf = {};
  // the part library (assets/mechkit.json, real parts from the supplied CAD): placed now in this pose (cheap), fetched
  // and built the first time the machine shows; the swarm waits for it so its small parts are real parts too
  let kitPlan = null, kitGeo = null, kit = null, kitState = 0;
  try { kitPlan = planKit(suit.skeleton); } catch (e) { console.warn('mech kit plan failed', e); }
  // anisotropic (brushed) metal shades NaN on a mesh without UVs, and bloom then spreads it over the whole frame
  const uvGuard = () => { world.traverse((o) => { if (o.isMesh && o.geometry && !o.geometry.attributes.uv && [].concat(o.material).some((m) => m && m.anisotropy > 0)) ensureUV(o); }); wearAll(world); };
  wearAll(world);
  const needKit = () => {
    if (kitState) return; kitState = 1;
    const t = performance.now();
    loadKit(KIT_URL).then((g) => {
      kitGeo = g;
      if (cannon) try { cannon.addKit(g); } catch (e) { console.warn('cannon kit parts not added', e); }
      if (back) try { back.addKit(g); } catch (e) { console.warn('back kit parts not added', e); }
      const t1 = performance.now();
      if (kitPlan && linkage) {
        try {
          kit = buildKit(kitPlan, g, mats(), linkage.groups, world);
          for (const tag of ['finger', 'hinge', 'rail']) linkage.drop(tag);
        } catch (e) { console.warn('mech kit not built', e); }
      }
      window.__mechPerf.kitLoad = t1 - t; window.__mechPerf.kitBuild = performance.now() - t1; window.__mechPerf.kitParts = kit ? kit.count : 0;
    }).catch((e) => { console.warn('mech kit not loaded', e); }).finally(() => { kitState = 2; uvGuard(); animate(0); scheduleBatch(true); });
  };
  const needSwarm = () => {
    if (swarmTried) return swarm; swarmTried = true;
    const t = performance.now();
    try { swarm = buildSwarm(bodies, MECH, mats(), kitGeo); swarm.setDetail(detail); } catch (e) { console.warn('mech swarm not built', e); }
    uvGuard(); window.__mechPerf.swarmBuild = performance.now() - t;
    return swarm;
  };
  const needCannon = () => {
    if (cannonTried) return cannon; cannonTried = true;
    const t = performance.now();
    try { cannon = buildCannon(suit.skeleton, mats(), MECH, suit, canSlot(suit, MECH)); } catch (e) { console.warn('mech cannon not built', e); }
    if (cannon) { if (kitGeo) cannon.addKit(kitGeo); else needKit(); }   // its CAD parts come with the part library
    uvGuard(); window.__mechPerf.cannonBuild = performance.now() - t; scheduleBatch(true);
    return cannon;
  };
  const needBack = () => {
    if (backTried) return back; backTried = true;
    const t = performance.now();
    try { back = buildBack(suit, mats(), MECH); } catch (e) { console.warn('mech back not built', e); }
    if (back) { if (kitGeo) back.addKit(kitGeo); else needKit(); }
    uvGuard(); window.__mechPerf.backBuild = performance.now() - t; scheduleBatch(true);
    return back;
  };
  const needShell = () => {
    if (shellTried) return shell; shellTried = true;
    const t = performance.now();
    try { shell = buildShell(suit, garments, mats(), MECH); } catch (e) { console.warn('mech shell not built', e); }
    uvGuard(); window.__mechPerf.shellBuild = performance.now() - t; scheduleBatch(true);
    return shell;
  };
  const needHatch = () => {
    if (hatchTried) return hatch; hatchTried = true;
    const t = performance.now();
    try { hatch = buildHatches(suit, garments, mats(), MECH); } catch (e) { console.warn('mech hatches not built', e); }
    uvGuard(); window.__mechPerf.hatchBuild = performance.now() - t; scheduleBatch(true);
    return hatch;
  };
  const setHatch = (v) => {
    if (!hatch && (v <= 0 || !needHatch())) return;
    hatch.set(v); hatch.update(0); MECH.uHatch.value = hatch.value > 0.001 ? 1 : 0;
  };
  const needArms = () => {
    if (weapTried) return weap; if (!needHatch()) return null; weapTried = true;
    try { weap = buildArmament(hatch, mats(), MECH); } catch (e) { console.warn('mech armament not built', e); }
    uvGuard(); scheduleBatch(true);
    return weap;
  };
  const setArms = (v) => {
    if (!weap && (v <= 0 || !needArms())) return;
    weap.set(v); weap.update(0);
  };
  const setShell = (vl, vv) => {
    if (!shell && ((vl <= 0 && vv <= 0) || !needShell())) return;
    shellLegs = vl; shellVents = vv; shell.setLegs(vl); shell.setVents(vv); if (vl <= 0.001 || vv <= 0.001) shell.update(0);   // hides what closed
    MECH.uLegs.value = vl > 0.001 ? 1 : 0; MECH.uVents.value = vv > 0.001 ? 1 : 0;
  };
  // 軽量化: merge the parts that never move against their carrier into one draw per carrier and material (mechBatch.js).
  // Run once the machine has been shown, and again after a part built later (cannon, back, leg shells, part library).
  let batchBusy = false, batchTimer = 0, batchApi = null, batchDirty = true;
  const isMechMat = (m) => m && /^Mech/.test(m.name || '');
  const batchRoots = () => {
    const out = [], seen = new Set();
    const ok = (o) => { let mesh = 0, bad = 0; o.traverse((x) => { if (x.isMesh) { if (x.isSkinnedMesh || x.isInstancedMesh || ![].concat(x.material).every(isMechMat)) bad++; else mesh++; } }); return mesh > 0 && !bad; };
    world.traverse((o) => {
      if (seen.has(o) || o.isBone || o.isMesh || o === world || o.userData.batched || /^(MechFace|MechSwarm)/.test(o.name)) return;
      if (o.parent && (o.parent.isBone || o.parent === world || /^Character|Genesis/.test(o.parent.name)) && (/^Mech/.test(o.name) || o.name === '') && ok(o)) { out.push(o); o.traverse((x) => seen.add(x)); }
    });
    return out;
  };
  const batchAll = () => {
    if (batchBusy || !batchApi || !batchDirty) return; batchDirty = false; const roots = batchRoots(); if (!roots.length) return;
    batchBusy = true; const t = performance.now();
    const st = { u: deployU, um: MECH.uMech.value, ua: MECH.uArm.value, side: MECH.uArmSide.value.clone(), face: faceLift,
      can: cannon ? [cannon.value, cannon.side] : null, back: back ? back.value : 0, legs: shellLegs, vents: shellVents, hatch: hatch ? hatch.value : 0, weapons: weap ? weap.value : 0 };
    const bones = suit.skeleton.bones, q0 = bones.map((b) => b.quaternion.clone());
    const parts = { panels: 1, face: 1, arm: 1, legs: shell ? 1 : 0, back: back ? 1 : 0, vents: shell ? 1 : 0, hatch: hatch ? 1 : 0, weapons: weap ? 1 : 0, cannon: cannon ? 1 : 0 };
    const jig = new THREE.Quaternion(), ax = new THREE.Vector3();
    let rep = null;
    try {
      rep = batchStatic(roots, (sample) => {
        for (const side of ['both', 'left', 'right']) for (let k = 0; k <= 12; k++) {
          batchApi.setDeploy(k / 20, parts, side);
          for (let j = 0; j < 2; j++) {
            bones.forEach((b, i) => { ax.set(Math.sin(i * 1.7 + k + j), Math.cos(i * 2.3 + j), Math.sin(i * 0.9 + k * 0.5)).normalize(); b.quaternion.copy(q0[i]).multiply(jig.setFromAxisAngle(ax, 0.06 + 0.05 * j)); });
            world.updateMatrixWorld(true); animate(0.05, true); if (cannon) cannon.unpose(); world.updateMatrixWorld(true); sample();
          }
          bones.forEach((b, i) => b.quaternion.copy(q0[i]));
          if (side !== 'both' && k > 2) k += 3;
        }
      });
    } catch (e) { console.warn('mech batch failed', e); }
    bones.forEach((b, i) => b.quaternion.copy(q0[i]));
    MECH.uMech.value = st.um; MECH.uArm.value = st.ua; MECH.uArmSide.value.copy(st.side); faceLift = st.face; deployU = st.u;
    if (cannon && st.can) { cannon.set(st.can[0], st.can[1]); MECH.uCan.value.set(cannon.sideAmount('l'), cannon.sideAmount('r')); }
    if (back) { back.set(st.back); MECH.uBack.value = back.value; }
    setShell(st.legs, st.vents); setHatch(st.hatch); setArms(st.weapons);
    for (const sq of seqs.values()) sq.resetStats();
    for (const d of DRIVES) { if (d.part && d.part.userData.drive) d.part.userData.drive.resetStats(); if (d.reset) d.reset(); }
    world.updateMatrixWorld(true);
    refresh(); updateTrunk(); updateFace(); updateArms(); animate(0);
    (window.__mechPerf.batches = window.__mechPerf.batches || []).push({ ms: Math.round(performance.now() - t), roots: roots.length, ...(rep || {}) });
    batchBusy = false;
  };
  // merging measured ~200 draw calls saved of ~8000 for a 1.4 s freeze: off unless asked for (window.__mechBatch = true)
  const scheduleBatch = (dirty) => { if (!window.__mechBatch) return; if (dirty) batchDirty = true; if (batchBusy || !batchDirty) return; clearTimeout(batchTimer); batchTimer = setTimeout(batchAll, 400); };
  const updateTrunk = () => {
    if (!trunk) return;
    const u = MECH.uMech.value;
    for (const it of trunk.items) {
      const k = sstep(it.when, it.when + 0.35, u);
      it.obj.visible = k > 0;
      it.obj.scale.copy(it.obj.userData.s0).multiplyScalar(Math.max(0.001, 0.6 + 0.4 * k));
    }
  };
  const refresh = () => {
    const now = MECH.uMech.value > 0 || MECH.uArm.value > 0 || MECH.uFace.value > 0 || MECH.uCan.value.x > 0 || MECH.uCan.value.y > 0 || MECH.uBack.value > 0 || MECH.uLegs.value > 0 || MECH.uVents.value > 0 || MECH.uHatch.value > 0;
    if (now) scheduleBatch();
    if (now && !mechShaders) {
      mechShaders = true; shaderAge = 0;
      for (const o of overlays) for (const m of [].concat(o.material)) m.needsUpdate = true;
      skins.forEach((m) => { m.needsUpdate = true; });
    }
    if (now !== on) {
      on = now;
      for (const s of inner) s.visible = on;
      skins.forEach((m, i) => { m.side = on ? THREE.DoubleSide : side0[i]; m.needsUpdate = true; });
    }
  };
  const updateArms = () => {
    for (const [c, sideW] of [['l', MECH.uArmSide.value.x], ['r', MECH.uArmSide.value.y]]) {
      const A = arms[c]; if (!A) continue;
      const u = MECH.uArm.value * sideW, ub = sstep(0.3, 0.8, MECH.uMech.value);
      for (const g of A.groups) g.visible = u > 0 || ub > 0;
      if (!(u > 0 || ub > 0)) continue;
      // the arm cannon takes the forearm: the forearm core telescopes back into the elbow and its struts fold away
      // before the gun lifts out of its tub, so the two never occupy the same space
      const cs = cannon ? sstep(0, 0.22, cannon.sideAmount(c)) : 0;
      for (const p of A.parts) {
        // same timing as the skin shards: the mechanism comes out just behind the skin breaking up
        const s0 = (1 - p.t) * 0.5 + 0.15, fc = /Forearm/.test(p.g.name) ? 1 - cs : 1;
        if (p.kind === 'core') {
          const k = Math.max(sstep(0, 0.15, u), ub); p.obj.scale.set(0.6 + 0.4 * k, Math.max(0.001, k * (0.1 + 0.9 * fc)), 0.6 + 0.4 * k);
          p.obj.visible = fc > 0.02;
        } else {
          const k = sstep(s0 + p.h * 0.2, s0 + p.h * 0.2 + 0.25, u) * fc;
          { const sc = Math.max(0.001, sstep(0, 0.3, k)); p.arm.scale.setScalar(sc); p.arm.userData.lug.scale.setScalar(sc); }
          p.arm.rotation.z = -k * p.open;                 // swing out of the core
          p.arm.rotation.x = k * p.lean * 0.6;
          p.elbow.rotation.z = k * p.bend;                // second link folds back
        }
      }
    }
    if (MAT) MAT.glow.emissive.copy(MECH.uMechGlow.value);
    if (linkage) linkage.setGlow(MECH.uMechGlow.value);
  };
  // the machine runs off the skeleton: gears follow joint twist and flexion, actuators follow the joints (linkage)
  const qa = new THREE.Quaternion(), va = new THREE.Vector3();
  const twistAngle = (bone, q0, axis) => {
    qa.copy(q0).invert().multiply(bone.quaternion);
    va.set(qa.x, qa.y, qa.z); const p = axis.dot(va);
    return 2 * Math.atan2(p, qa.w);
  };
  const animate = (dt, posed) => {
    if (mechShaders && shaderAge < 2 && posed !== undefined) { shaderAge++; if (face) face.G.visible = MECH.uFace.value > 0 && shaderAge >= 2; }
    if (cannon && posed) cannon.pose();   // the wrist folds up before anything reads the hand (only in the frame's own pass)
    const ua = MECH.uArm.value, um = MECH.uMech.value, side = MECH.uArmSide.value;
    for (const A of [arms.l, arms.r]) if (A && (ua > 0 || um > 0)) {
      for (const [g, w, tw, q0, ax] of A.spin) if (tw) g.rotation.y = twistAngle(tw, q0, ax) * w;
    }
    if (trunk && um > 0) {
      for (const [g, w, ax] of trunk.spin) g.rotation[ax || 'y'] += dt * w * 1.5;   // the reactor's turbine idles
      const f = twistAngle(trunk.spineBone, trunk.spineQ0, new THREE.Vector3(1, 0, 0)) + twistAngle(trunk.spineBone2, trunk.spineQ02, new THREE.Vector3(1, 0, 0));
      for (const [g, w] of trunk.flex) g.rotation.y = f * w;                          // the gear stack follows spine flexion
    }
    if (face && MECH.uFace.value > 0) {
      const F = faceSrc && faceSrc.st, g = F && F.gazeOut ? F.gazeOut : { x: 0, y: 0 }, jo = F && F.total ? F.total.jawOpen || 0 : 0;
      for (const e of face.eyes) { e.rotation.y = g.x * 0.6; e.rotation.x = -g.y * 0.45; }
      face.jaw.rotation.x = jo * 0.35;   // the jaw follows the mouth only
      face.live(F, jo);
    }
    // one full matrix pass per frame where possible (each pass walks every node of the character and the mechanism):
    // after the linkage and the kit move their parts the swarm reads them, so one more; the cannon, back and shells read bones only
    let fresh = false; const sync = () => { if (!fresh) { world.updateMatrixWorld(true); fresh = true; } };
    if (linkage) {
      const mt = sstep(0.3, 0.8, um);
      const vis = { armL: Math.max(ua * side.x, mt), armR: Math.max(ua * side.y, mt), trunk: mt, legs: mt, canL: cannon ? cannon.sideAmount('l') : 0, canR: cannon ? cannon.sideAmount('r') : 0 };
      if (vis.armL > 0 || vis.armR > 0 || mt > 0) { sync(); linkage.update(dt, vis); fresh = false; }
      else linkage.update(dt, vis);
      if (kit && (vis.armL > 0 || vis.armR > 0 || mt > 0)) { kit.update(); fresh = false; }
    }
    if (um > 0 || ua > 0) needKit();
    if ((um > 0 || ua > 0) && !swarmTried && kitState === 2) needSwarm();
    if (swarm) { if (um > 0 || ua > 0) sync(); swarm.update(); }
    if (cannon) { if (cannon.value > 0) sync(); cannon.update(dt); }
    if (back) { if (back.value > 0) sync(); back.update(dt); }   // its flap dampers read the skinned pose
    if (shell && (shellLegs > 0 || shellVents > 0)) { sync(); shell.update(dt || 0); }
    if (hatch && hatch.value > 0) { sync(); hatch.update(dt || 0); }
    if (weap && weap.value > 0) weap.update(dt || 0);
    // glow lights: small blue point lights at the muzzles and in the back, so the glow lights the metal round it
    if (glowLights.length) {
      let k = 0; const put = (p, ei) => { if (k < glowLights.length && ei > 0.05) { const L = glowLights[k++]; L.position.copy(p); L.intensity = 0.004 * ei; } };
      if (cannon && cannon.value > 0) { for (const c of ['l', 'r']) put(gp[0], cannon.glowPoint(c, gp[0])); }
      if (back && back.value > 0) { const ei = back.glowPoints(gp); put(gp[0], ei * 1.4); put(gp[1], ei * 0.6); put(gp[2], ei * 0.6); }
      for (; k < glowLights.length; k++) glowLights[k].intensity = 0;
    }
  };
  const api = {
    inner,
    arms,
    trunk,
    animate: (dt) => animate(dt, true),
    // after the frame is drawn: take the wrist fold off again
    afterRender() { if (cannon) cannon.unpose(); },
    // for the viewer's showpieces: the arm cannon's muzzle (world point and direction; false if it is not out) and its
    // recoil, and the back thrusters' throats
    muzzle(c, p, d) { return cannon ? cannon.muzzle(c, p, d) : false; },
    kick(c, k) { if (cannon) cannon.kick(c, k); },
    thrusters(ps) { return back ? back.glowPoints(ps) : 0; },
    setArm(v, side) {
      MECH.uArm.value = Math.max(0, Math.min(1, v));
      if (side) MECH.uArmSide.value.set(side === 'right' ? 0 : 1, side === 'left' ? 0 : 1);
      refresh(); updateArms(); animate(0);
    },
    get arm() { return MECH.uArm.value; },
    set(v) {
      MECH.uMech.value = Math.max(0, Math.min(1, v));
      refresh(); updateTrunk(); updateFace(); updateArms(); animate(0);
    },
    get value() { return MECH.uMech.value; },
    setFaceSource(f) { faceSrc = f; },
    // 駆動・干渉チェック: sweeps the whole-body deployment over the chosen parts and reports parts with no support,
    // parts moving into each other, parts entering another limb and every actuator's stroke (see mechDrive.js)
    check(parts, us) {
      const u0 = deployU, roots = [], skins = [suit];
      world.traverse((o) => { if (o.isSkinnedMesh && /^Mech/.test(o.name)) skins.push(o); });
      world.traverse((o) => { if (o.isGroup && /^Mech(Cannon_|Arm_|Face$|Back$|Linkage|Shell_)/.test(o.name)) roots.push(o); });
      if (!swarm && !swarmTried && kitState === 2) needSwarm();
      if (swarm) swarm.resetStroke();
      for (const d of DRIVES) { if (d.part && d.part.userData.drive) d.part.userData.drive.resetStats(); if (d.reset) d.reset(); }
      // the drives first, finely: a cylinder's whole travel happens between the coarse samples of the geometry check
      for (let k = 0; k <= 80; k++) { this.setDeploy(k / 80, parts); world.updateMatrixWorld(true); }
      const rep = runCheck({ roots, skins, body: suit, us: us || [0.15, 0.3, 0.45, 0.55, 0.65, 0.75, 0.85, 0.93, 1], setU: (u) => { this.setDeploy(u, parts); world.updateMatrixWorld(true); } });
      rep.swarm = swarm ? { mini: { ...swarm.stroke.mini }, arm: { ...swarm.stroke.arm } } : null;
      this.setDeploy(u0, parts);
      return rep;
    },
    showFaults,
    setWear,
    // arm cannon: 0 stowed .. 1 deployed and spinning. The forearm opens first (the cannon comes out of it).
    setCannon(v, side) {
      if (!cannon && (v <= 0 || !needCannon())) return;
      const k = Math.max(0, Math.min(1, v));
      cannon.set(k, side || cannon.side);
      // only the forearm skin over the gun opens (as two flaps); the rest of the arm stays whole
      MECH.uCan.value.set(cannon.sideAmount('l'), cannon.sideAmount('r'));
      refresh(); updateArms(); animate(0);
    },
    get cannon() { return cannon ? cannon.value : 0; },
    // back deployment: 0 closed .. 1 doors open, carriage out, pods down and lit
    setBack(v) {
      if (!back && (v <= 0 || !needBack())) return;
      back.set(v); MECH.uBack.value = back.value;
      refresh(); animate(0);
    },
    get back() { return back ? back.value : 0; },
    // leg shells (calf shells, thigh plates) and lumbar vents on their own, 0..1
    setLegs(v) { setShell(Math.max(0, Math.min(1, v)), shellVents); refresh(); animate(0); },
    setVents(v) { setShell(shellLegs, Math.max(0, Math.min(1, v))); refresh(); animate(0); },
    get legs() { return shellLegs; },
    get vents() { return shellVents; },
    // the body hatches on their own (chest doors, shoulder caps, triceps rails, hip drums, knee caps, iris, flank vents), 0..1
    setHatch(v) { setHatch(Math.max(0, Math.min(1, v))); refresh(); animate(0); },
    get hatch() { return hatch ? hatch.value : 0; },
    get hatchSites() { return hatch ? hatch.sites : []; },
    get hatchFailed() { return hatch ? hatch.failed : []; },
    // the hatch weapons on their own (the hatches open with them), 0..1
    setWeapons(v) { v = Math.max(0, Math.min(1, v)); setHatch(v > 0 ? 1 : 0); setArms(v); refresh(); animate(0); },
    get weapons() { return weap ? weap.value : 0; },
    // the clothes over the openings (trousers, T-shirt): cut with the body and copied onto the covers
    addGarments(gs) { for (const g of gs) if (g && g.isSkinnedMesh && !garments.includes(g)) { garments.push(g); for (const m of [].concat(g.material)) patchGarment(m, MECH); } },
    // 顔カバー: 0 closed .. 1 the cover is lifted (the name is kept for the viewer's controls and saved scenes)
    setFaceCrack(v) {
      faceLift = Math.max(0, Math.min(1, v));
      refresh(); updateFace(); animate(0);
    },
    get faceCrack() { return faceLift; },
    // 全身展開: one deployment of the whole body, u 0..1. Each part has its slot on one timeline (panels first, then the
    // face, the arms, the back, the cannons last); parts switched off stay shut and the others close up over the time
    // they leave, so a single part plays its own full motion. side (both / right / left) applies to face, arms, cannon.
    setDeploy(u, parts, side) {
      parts = parts || DEPLOY_ALL; side = side || 'both';
      const seq = deploySeq(parts);
      u = Math.max(0, Math.min(1, u)); deployU = u;
      const P = seq ? seq.eval(u) : {};
      const w = (k) => (parts[k] && P[k] != null ? Math.max(0, Math.min(1, P[k])) : 0);
      const sl = side === 'right' ? 0 : 1, sr = side === 'left' ? 0 : 1;
      MECH.uMech.value = ease(w('panels'));
      faceLift = w('face');
      MECH.uArm.value = ease(w('arm')); MECH.uArmSide.value.set(sl, sr);
      const vc = w('cannon');
      if (cannon || (vc > 0 && needCannon())) { cannon.set(vc, side); MECH.uCan.value.set(cannon.sideAmount('l'), cannon.sideAmount('r')); }
      const vb = w('back');
      if (back || (vb > 0 && needBack())) { back.set(vb); MECH.uBack.value = back.value; }
      setShell(w('legs'), w('vents'));
      setHatch(w('hatch')); setArms(w('weapons'));
      if (seq) seq.verify();
      refresh(); updateTrunk(); updateFace(); updateArms(); animate(0);
    },
    // the whole-body interlock for the chosen parts (its steps, their state, the order check)
    deploySequence(parts) { return deploySeq(parts || DEPLOY_ALL); },
    get deploy() { return deployU; },
    // the viewer's pool of glow lights (added to the scene up front, so lighting them never recompiles a shader)
    setLights(ls) { glowLights = ls || []; },
    // glow strength (1 normal; the dark-room mode turns it up)
    setGlowGain(g) { MECH.uGlowGain.value = g; if (MAT) { MAT.glow.emissiveIntensity = 6 * g; MAT.led.emissiveIntensity = 4 * g; } animate(0); },
    get swarm() { return swarm; },
    // 機械ディテール 0 light / 1 standard / 2 max (kept until the swarm is built)
    setDetail(lv) { detail = lv; if (swarm) swarm.setDetail(lv); },
    get detail() { return swarm ? swarm.detail : detail; },
  };
  batchApi = api;
  return api;
}
