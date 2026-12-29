import * as THREE from 'three';
import { patchBaked } from './bake.js';
import { bakeForExport, applySwaps } from './bakeExport.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { buildCharacter, loadRefCharacter } from './character.js';
import { loadClonexCharacter, CLONEX_EXPRESSIONS, setClonexExpression, HOOD_UNIFORM, fitShoes, SHOE_FIT, crotchWeights } from './clonexModel.js';
import { createFace, ARKIT_GROUPS } from './face.js';
import { actionFace } from './faceAct.js';
import { createSpringHair, SPRING } from './springHair.js';
import { drawTee } from './garments.js';
import { buildProsthesis, FRAME_SPEC } from './prosthesis.js';
import { loadFrameMaterials } from './frameMaterials.js';
import { loadSkeleton, loadAccessories, loadGun } from './skeletonGLB.js';
import { loadWatch } from './watch.js';
import { loadArmCannon } from './armCannon.js';
import { buildMech, MECH } from './mech.js';
import { buildColliders, bodyCollide, bodyRestore, collideMesh, updateColliders } from './collide.js';
import { buildSelfHit, selfHit, region } from './selfHit.js';
import { naturalApply, naturalRestore, hingeAngles } from './natural.js';
import { buildRigPlus } from './rigPlus.js';
import { loadC26A } from './c26a.js';
import { loadHoverboard } from './hoverboard.js';
import * as TX from './textures.js';
import { EXPRESSIONS, setExpression } from './expressions.js';
import { setShoeData } from './shoes.js';
import { loadMetaJacket } from './metaJacket.js';
import { loadJacket2 } from './jacket2.js';
import { HC, HS } from './headDims.js';
import { GLOBAL_SCALE } from './rig.js';
import { setBodyRotation, getBodyRotation, eulerToQ, qToEuler } from './rig.js';
import { romMeasure, setRomProfile, romSelected, romUse } from './rom.js';
import { Walker } from './locomotion.js';
import { Gestures, GESTURES } from './gestures.js';
import { gaitParams } from './poses.js';
import { createShows } from './shows.js';
import { PRESETS, applyPreset, applySpec, resetAll, walkCycle, buildClips, snapshot, restore, ACRO, acroPose, captureUserPose, applyUserPose, mirrorPose, legIK, moveHipsWorld } from './poses.js';
import { IdleStand, restore as restoreIdle, forwardBend, standUp, centreOfMass, support, plantFeet, replant, minJerk, insidePoly } from './balance.js';

const $ = (id) => document.getElementById(id);
const view = $('view');

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
view.appendChild(renderer.domElement);

const scene = new THREE.Scene();
// backdrop (the equip screen look): a deep violet glow behind the figure fading to near black at the edges
const bgTex = (() => {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 640; const g = c.getContext('2d');
  const r = g.createRadialGradient(512, 300, 20, 512, 330, 640);
  r.addColorStop(0, '#4a33a8'); r.addColorStop(0.28, '#2c1d6e'); r.addColorStop(0.62, '#130c33'); r.addColorStop(1, '#05040b');
  g.fillStyle = r; g.fillRect(0, 0, 1024, 640);
  const v = g.createLinearGradient(0, 0, 0, 640); v.addColorStop(0, 'rgba(0,0,0,0.35)'); v.addColorStop(0.45, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.25)');
  g.fillStyle = v; g.fillRect(0, 0, 1024, 640);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
scene.background = bgTex;
const setBg = (hex) => { scene.background = hex === null ? bgTex : new THREE.Color(hex); };
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.2;

const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
camera.position.set(0.9, 1.25, 3.2);
const orbit = new OrbitControls(camera, renderer.domElement);
window.__orbit = orbit;
orbit.target.set(0, 0.92, 0);
orbit.enableDamping = true;
orbit.update();

// studio lighting: strong soft key (upper front-right), weak fill, two coloured rims, contact AO
const hemi = new THREE.HemisphereLight(0xe6e8ff, 0x1a1216, 0.05); scene.add(hemi);
const key = new THREE.DirectionalLight(0xfff4ee, 3.4);
key.position.set(1.4, 3.1, 2.3);
key.castShadow = true;
key.shadow.mapSize.set(...(matchMedia('(pointer: coarse)').matches ? [2048, 2048] : [4096, 4096]));   // phones: a lighter shadow map
Object.assign(key.shadow.camera, { left: -0.9, right: 0.9, top: 1.95, bottom: -0.1, near: 0.5, far: 8 });
key.shadow.bias = -0.0002;
key.shadow.normalBias = 0.012;
key.shadow.radius = 4;
scene.add(key);
const rim = new THREE.DirectionalLight(0xff7ad6, 0.9); rim.position.set(-2.2, 2.0, -2.4); scene.add(rim);
const rim2 = new THREE.DirectionalLight(0xc8d4ff, 1.4); rim2.position.set(2.4, 1.8, -2.2); scene.add(rim2);
const fill = new THREE.DirectionalLight(0xb8c4ff, 0.25); fill.position.set(-2.5, 1.0, 1.8); scene.add(fill);

// floor: a faint 50 cm grid fading out at the edge, so walking reads as travel over the ground. It goes with the
// body (root motion) while its grid stays fixed to the ground (texture offset = distance walked)
const GRID = 0.5, FLOOR = 8;
function canvasTex(n, draw) { const c = document.createElement('canvas'); c.width = c.height = n; draw(c.getContext('2d'), n); const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t; }
const gridTex = canvasTex(256, (g, n) => {
  g.fillStyle = '#100c20'; g.fillRect(0, 0, n, n);
  g.strokeStyle = '#2a2252'; g.lineWidth = 3; g.strokeRect(0, 0, n, n);
  g.strokeStyle = '#1a1536'; g.lineWidth = 2; g.beginPath(); g.moveTo(n / 2, 0); g.lineTo(n / 2, n); g.moveTo(0, n / 2); g.lineTo(n, n / 2); g.stroke();
});
gridTex.colorSpace = THREE.SRGBColorSpace; gridTex.wrapS = gridTex.wrapT = THREE.RepeatWrapping; gridTex.repeat.set(FLOOR / GRID, FLOOR / GRID);
const fadeTex = canvasTex(256, (g, n) => {
  const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  r.addColorStop(0, '#fff'); r.addColorStop(0.3, '#fff'); r.addColorStop(1, '#000');
  g.fillStyle = r; g.fillRect(0, 0, n, n);
});
const floor = new THREE.Mesh(new THREE.PlaneGeometry(FLOOR, FLOOR), new THREE.MeshStandardMaterial({ map: gridTex, alphaMap: fadeTex, transparent: true, depthWrite: false, roughness: 0.9 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; floor.renderOrder = -1;
scene.add(floor);
// the platform under the figure: a soft violet pool and thin glowing rings (children of the floor, so they travel with it)
{
  const pool = canvasTex(256, (g, n) => {
    const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    r.addColorStop(0, 'rgba(150,120,255,0.28)'); r.addColorStop(0.55, 'rgba(110,80,240,0.1)'); r.addColorStop(1, 'rgba(60,40,160,0)');
    g.fillStyle = r; g.fillRect(0, 0, n, n);
  });
  const add = (geo, mat, z) => { const m = new THREE.Mesh(geo, mat); m.position.z = z; m.renderOrder = 0; floor.add(m); return m; };
  const glow = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  add(new THREE.PlaneGeometry(1.9, 1.9), new THREE.MeshBasicMaterial({ map: pool, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), 0.001);
  add(new THREE.RingGeometry(0.5, 0.512, 128), glow(0xb9a8ff, 0.9), 0.002);
  add(new THREE.RingGeometry(0.62, 0.626, 128), glow(0x8c74ff, 0.55), 0.002);
  add(new THREE.RingGeometry(0.78, 0.783, 128), glow(0x6a52e0, 0.35), 0.002);
}
// mirror floor (Display > Mirror floor): a planar reflection under the grid. The scene is drawn a second time
// from the camera mirrored in the floor, at half resolution, then shown slightly blurred, tinted and faded out
// toward the edge like the grid. Off by default (it doubles the draw cost)
const mirror = (() => {
  const shader = {
    name: 'MirrorFloor',
    uniforms: { color: { value: new THREE.Color(0xe6e2f4) }, tDiffuse: { value: null }, textureMatrix: { value: null }, fade: { value: fadeTex }, texel: { value: new THREE.Vector2(1 / 1024, 1 / 1024) }, gain: { value: 1.5 } },
    vertexShader: /* glsl */`
      uniform mat4 textureMatrix; varying vec4 vUv; varying vec2 vUv0;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main() { vUv = textureMatrix * vec4(position, 1.0); vUv0 = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 color; uniform sampler2D tDiffuse, fade; uniform vec2 texel; uniform float gain;
      varying vec4 vUv; varying vec2 vUv0;
      #include <logdepthbuf_pars_fragment>
      void main() {
        #include <logdepthbuf_fragment>
        vec2 p = vUv.xy / vUv.w;
        vec3 c = texture2D(tDiffuse, p).rgb * 0.36;
        c += (texture2D(tDiffuse, p + vec2(texel.x, 0.)).rgb + texture2D(tDiffuse, p - vec2(texel.x, 0.)).rgb
            + texture2D(tDiffuse, p + vec2(0., texel.y)).rgb + texture2D(tDiffuse, p - vec2(0., texel.y)).rgb) * 0.16;
        float f = texture2D(fade, vUv0).r;
        gl_FragColor = vec4(c * color * gain * f + vec3(0.012, 0.010, 0.022) * f, f);
      }`,
  };
  const r = new Reflector(new THREE.PlaneGeometry(FLOOR, FLOOR), { shader, textureWidth: 768, textureHeight: 768, clipBias: 0.002, multisample: 0 });
  r.material.transparent = true; r.material.depthWrite = false;
  r.position.z = -0.0004; r.renderOrder = -2; r.visible = false; r.userData.noExport = true;
  floor.add(r);
  // one reflection per frame, and only from the main colour pass (not the AO pass's normal / depth renders)
  const draw = r.onBeforeRender; let done = -1;
  r.onBeforeRender = function (rd, sc, cam) {
    if (sc.overrideMaterial || cam !== camera || done === frameNo) return;
    done = frameNo; draw.call(this, rd, sc, cam);
  };
  const res = () => { const s = renderer.getDrawingBufferSize(new THREE.Vector2()); const w = Math.min(1536, Math.round(s.x / 2)), h = Math.min(1536, Math.round(s.y / 2));
    r.getRenderTarget().setSize(w, h); shader.uniforms.texel.value.set(1 / w, 1 / h); };
  return {
    r,
    set(on) {
      r.visible = !!on;
      // the grid goes see-through over the reflection; the rings and the violet pool stay as they are
      floor.material.opacity = on ? 0.2 : 1; floor.material.roughness = on ? 0.4 : 0.9; floor.material.needsUpdate = true;
      if (on) res();
    },
    resize() { if (r.visible) res(); },
  };
})();
let frameNo = 0;
scene.add(key.target);
const KEY0 = key.position.clone();
// root motion (locomotion.js gives the distance walked each frame): the body, the camera, the key light with its
// shadow and the floor all move together; the grid stays on the ground
let rootZ = 0, travel = 0;
function setRoot(z, carryCamera = true) {
  const d = z - rootZ; if (!d) return;
  rootZ = z; rig.group.position.z = z; rig.group.updateMatrixWorld(true);
  if (carryCamera) { camera.position.z += d; orbit.target.z += d; orbit.update(); }
  key.position.copy(KEY0).setZ(KEY0.z + z); key.target.position.set(0, 0, z); key.target.updateMatrixWorld();
  floor.position.z = z; gridTex.offset.y = -((travel / GRID) % 1);
  if (spring) spring.shift(new THREE.Vector3(0, 0, d));
}
window.rootZ = () => rootZ;

const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);
const gtao = new GTAOPass(scene, camera, 512, 512);
gtao.updateGtaoMaterial({ radius: 0.12, distanceExponent: 1.4, thickness: 1.5, scale: 1.4, samples: 16 });
gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
gtao.blendIntensity = 1.0;
composer.addPass(gtao);
const bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.45, 0.3, 2.6);
composer.addPass(bloom);
composer.addPass(new OutputPass());

function resize() {
  const w = view.clientWidth, h = view.clientHeight;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  gtao.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', () => { resize(); mirror.resize(); });
resize();

// ---------- character ----------
// default: the supplied CloneX avatar used as-is (src/clonexModel.js) with the character's bob, green eyes, 170 cm.
// ?model=proc: the earlier procedural character; ?model=reference: the supplied full-body model on the procedural skeleton
const MODEL = new URLSearchParams(location.search).get('model') || 'clonex';
const useProc = MODEL === 'proc';
// the CloneX model starts downloading at once, alongside the small trace images (it is most of the page's weight)
const clonexP = MODEL === 'clonex' ? loadClonexCharacter().catch((e) => { console.error(e); return null; }) : null;
// the chest pattern and the reference sheet are only used by the procedural / reference characters: not fetched otherwise
const img = new Image(), sheet = new Image();
if (MODEL !== 'clonex') {
  img.src = 'assets/chest_pattern.webp'; sheet.src = 'assets/ref_sheet.jpg';
  await Promise.all([img.decode().catch(() => console.warn('pattern image failed to load')), sheet.decode().catch(() => console.warn('reference sheet failed to load'))]);
}
const sheetOk = sheet.complete && sheet.naturalWidth > 0 && new URLSearchParams(location.search).get('project') === '1';   // projection of the sheet: opt-in only (the model itself is built from the references)
// supplied tech jacket (assets/jacket_meta.json, refitted to this body); falls back to the procedural blouson
if (MODEL !== 'clonex' && new URLSearchParams(location.search).get('jacket') !== 'blouson') await loadMetaJacket().catch((e) => console.warn('jacket model not loaded', e));
// supplied sneaker model (src/shoeData.js, converted from RTFKT CREATOR ONE); falls back to the procedural shoe
if (MODEL !== 'clonex') await import('./shoeData.js').then((m) => { const b = atob(m.default), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); setShoeData(u.buffer); }).catch((e) => console.warn('shoe model not loaded', e));
// traced eye and mouth (assets/trace, made from the reference close-up): eyeball texture, lash and mouth decals
{
  const ld = (f) => { const i = new Image(); i.src = 'assets/trace/' + f; return i.decode().then(() => i).catch(() => null); };
  const [ball, lash, mouth] = await Promise.all([ld('eye_ball.webp'), ld('eye_lash.webp'), ld('mouth.webp')]);
  if (ball && lash) TX.setTraceImages({ ball, lash, mouth });
}
const rig = MODEL === 'clonex' ? (await clonexP) || buildCharacter(null)
  : useProc ? buildCharacter(img.complete && img.naturalWidth ? img : null, sheetOk ? sheet : null) : await loadRefCharacter().catch((e) => { console.error(e); return buildCharacter(img.complete && img.naturalWidth ? img : null); });
scene.add(rig.group);
$('stats').textContent = `${rig.bones.length} bones / ${rig.tris.toLocaleString()} triangles`;
window.rig = rig;
// collision layer (collide.js): capsules fitted to the body in the rest pose; arms kept out of the trunk, clothes and
// hair pushed out of the body on the GPU in every pose
globalThis.__noColShader = new URLSearchParams(location.search).has('nocol');
const collider = (() => {
  const bodies = []; rig.group.traverse((o) => { if (o.isSkinnedMesh && /^CloneX_(Male_SuitGeo|HeadGeo)/.test(o.name)) bodies.push(o); });
  if (!bodies.length) return null;
  try {
    const col = buildColliders(rig, bodies);
    const G = rig.garments || {}, gs = [G.jacket, G.tee, G.pants, G.vest, rig.meshes.Hair].filter(Boolean);
    let n = 0; for (const g of gs) n += collideMesh(col, g, rig);
    console.log(`collide: ${col.list.length} capsules, ${gs.length} meshes, ${n} verts already overlapping at rest (kept)`);
    return col;
  } catch (e) { console.warn('colliders not built', e); return null; }
})();
let collideOn = true;
window.setCollide = (on) => { collideOn = !!on; if (collider) collider.uniforms.uColOn.value = on ? 1 : 0; };
window.collider = collider;
// extended deformation rig (mid-joint and twist-ladder bones) after the colliders, which fit to the original weights
rig.rigPlus = (() => { try { return buildRigPlus(rig); } catch (e) { console.warn('rigPlus not built', e); return null; } })();
// the pants' crotch takes the body's extended-rig weights too (the body's crotch skin now follows the mid-joint bones of
// the hip; the pants kept a blend that lagged, and the skin came through with a thigh raised high, fallReach)
if (rig.rigPlus) { let body = null, pants = null; rig.group.traverse((o) => { if (o.isSkinnedMesh && o.name === 'CloneX_Male_SuitGeo') body = o; if (o.isSkinnedMesh && o.name === 'Pants') pants = o; });
  if (body && pants) { console.log('pants crotch weights (extended rig):', crotchWeights(pants, body), 'verts'); rig.rigPlus.recapture(pants); } }
if (rig.rigPlus) console.log(`rigPlus: +${rig.rigPlus.stats.added} bones (${rig.rigPlus.stats.mid} mid-joint, ${rig.rigPlus.stats.twist} twist), ${rig.rigPlus.stats.verts} verts reweighted`);
window.setRigPlus = (on) => { if (rig.rigPlus) rig.rigPlus.set(!!on); };
window.rigPlus = () => rig.rigPlus;
$('stats').textContent = `${rig.bones.length + (rig.rigPlus ? rig.rigPlus.stats.added : 0)} bones / ${rig.tris.toLocaleString()} triangles`;
window.setRomProfile = (p) => { setRomProfile(p); try { localStorage.setItem('romProfile', romSelected()); } catch (_) {} };
window.romProfile = romSelected;
try { const p = localStorage.getItem('romProfile'); if (p) setRomProfile(p); } catch (_) {}
// posed by hand (gizmo, sliders, bend control, user poses) -> the selected range; a built-in pose or motion -> typical
let userPosed = false;
const syncRom = () => romUse(userPosed ? 'user' : 'built-in');
window.__userPosed = (v) => { if (v !== undefined) userPosed = !!v; return userPosed; };
// lowest point of the skinned body (every 3rd vertex), for putting the ground poses on the floor
{
  const bs = []; rig.group.traverse((o) => { if (o.isSkinnedMesh && /^CloneX_(Male_SuitGeo|HeadGeo)/.test(o.name)) bs.push(o); });
  const v = new THREE.Vector3();
  // measured as drawn: with the natural-motion layer on (it can clamp a joint past the human range, which moves a limb)
  if (bs.length) rig.lowestBody = () => {
    syncRom();
    const nat = naturalOn !== false ? naturalApply(rig, { shr: true }) : null;
    rig.group.updateMatrixWorld(true);
    let lo = Infinity;
    for (const o of bs) { const n = o.geometry.attributes.position.count; for (let i = 0; i < n; i += 3) { o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld); if (v.y < lo) lo = v.y; } }
    naturalRestore(nat); rig.group.updateMatrixWorld(true);
    return lo;
  };
  // floor guard for every frame (walk, acrobatics, edited poses): the vertices that can reach the floor (feet, hands,
  // knees, head) every 2nd one; if any is below the ground the whole body is lifted for this frame
  const cand = [];
  for (const o of bs) {
    const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
    for (let i = 0; i < si.count; i += 2) {
      let bi = 0, bw = -1; for (let j = 0; j < 4; j++) { const w = sw.getComponent(i, j); if (w > bw) { bw = w; bi = si.getComponent(i, j); } }
      if (/Foot|Hand|Shin|head/.test(region(o.skeleton.bones[bi].name))) cand.push(o, i);
    }
  }
  rig.floorGuard = () => {
    let lo = Infinity;
    for (let k = 0; k < cand.length; k += 2) { cand[k].getVertexPosition(cand[k + 1], v); v.applyMatrix4(cand[k].matrixWorld); if (v.y < lo) lo = v.y; }
    if (!(lo < -0.006)) return null;
    const h = rig.map.Hips, saved = h.position.clone();
    moveHipsWorld(rig, (q) => { q.y -= lo + 0.004; });
    return () => { h.position.copy(saved); rig.group.updateMatrixWorld(true); };
  };
}
// self-intersection audit of the pose as drawn (natural layer + arm collision on): window.selfHit()
let selfH = null;
window.selfHit = (tol) => {
  if (!collider) return null;
  if (!selfH) { const bs = []; rig.group.traverse((o) => { if (o.isSkinnedMesh && /^CloneX_(Male_SuitGeo|HeadGeo)/.test(o.name)) bs.push(o); }); const snap = snapshot(rig); resetAll(rig); rig.group.updateMatrixWorld(true); selfH = buildSelfHit(collider, bs); restore(rig, snap); }
  syncRom();
  const nat = naturalOn ? naturalApply(rig, { shr: currentPreset !== 'tpose' && currentPreset !== 'apose' }) : null;
  const bc = collideOn ? bodyCollide(collider, rig) : null;
  if (rig.rigPlus) rig.rigPlus.update();
  const fu = rig.floorGuard ? rig.floorGuard() : null;
  rig.group.updateMatrixWorld(true);
  const r = selfHit(selfH, rig, tol, floor.getWorldPosition(new THREE.Vector3()).y);
  if (fu) fu(); bodyRestore(bc); naturalRestore(nat); rig.group.updateMatrixWorld(true);
  return r;
};
// 機械化の演出 (mech.js): skin panels open over a mechanical interior; viewer only
const mech = (() => {
  const bodies = []; rig.group.traverse((o) => { if (o.isSkinnedMesh && /^CloneX_(Male_SuitGeo|HeadGeo)/.test(o.name)) bodies.push(o); });
  if (!bodies.length) return null;
  try { return buildMech(bodies); } catch (e) { console.warn('mech not built', e); return null; }
})();
let mechPlay = null;   // {t}: open (2.6 s) -> hold (1.6 s) -> close (2.2 s)
const MECH_SEQ = [2.6, 1.6, 2.2];
let armPlay = null;    // arm breakdown: break up (3.2 s) -> hold (1.4 s) -> reassemble (2.8 s)
const ARM_SEQ = [3.2, 1.4, 2.8];
let fcPlay = null;     // face crack: crack (3.4 s) -> hold (1.6 s) -> mend (2.2 s)
const FC_SEQ = [3.4, 1.6, 2.2];
let backPlay = null;
let cannonPlay = null; // {from, to, t, dur}: deploy 1.3 s / stow 1.1 s
// 全身展開: one timeline for the whole body (mech.setDeploy); {t, cycle} plays deploy -> hold -> stow, {from, to, t, dur} runs one way
let dpPlay = null;
const DP_SEQ = [4.6, 2.0, 3.6];
// glow lights: a fixed pool in the scene from the start (adding lights later would recompile every material)
const glowPool = [0, 1, 2, 3, 4].map(() => { const L = new THREE.PointLight(0x2a8cff, 0, 0.6, 2); scene.add(L); return L; });
if (mech) mech.setLights(glowPool);
window.mech = mech;
if (mech) { const G = rig.garments || {}; mech.addGarments([G.pants, G.tee]); }   // the trousers and T-shirt open with the leg shells and lumbar vents
window.gtao = gtao;
window.eyeView = (dz = 0.12, side = 1, rot = [0, 0]) => {
  const b = rig.map[side > 0 ? "LeftEye" : "RightEye"], p = new THREE.Vector3();
  for (const n of ["LeftEye", "RightEye"]) { const e = rig.map[n]; e.quaternion.copy(e.userData.restLocalQ).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], 0))); }
  rig.group.updateMatrixWorld(true); b.getWorldPosition(p);
  setView([p.x + dz * 0.25 * side, p.y, p.z + dz], [p.x, p.y, p.z]);
};

// the gun: Schrödinger, built and animated in Blender (assets/schrodinger.glb), held in the right hand on gun poses
let gunCtl = null;
const gun = { _v: false, get visible() { return this._v; }, set visible(v) { this._v = v; if (gunCtl) gunCtl.show(v);
  else if (v && window.pickGun && !window.__gunReq) { window.__gunReq = true; window.pickGun(($('gunSel') && $('gunSel').value) || 'carbine').catch((e) => console.warn('gun not loaded', e)); } } };   // fetched on first use

// ---------- joint markers & picking ----------
const markers = new THREE.Group();
scene.add(markers);
const mkGeo = new THREE.SphereGeometry(1, 12, 8);
const mkMat = new THREE.MeshBasicMaterial({ color: 0x7ee7ff, depthTest: false, transparent: true, opacity: 0.85 });
const mkMatHair = new THREE.MeshBasicMaterial({ color: 0xffd36b, depthTest: false, transparent: true, opacity: 0.85 });
const mkMatSel = new THREE.MeshBasicMaterial({ color: 0xff3fa8, depthTest: false });
const markerOf = new Map();
for (const b of rig.bones) {
  const k = b.userData.key;
  if (k.endsWith('_End') || k === 'JawEnd' || /Hand(Thumb|Index|Middle|Ring|Pinky)4$/.test(k)) continue;
  const small = k.includes('Hand') && k !== 'LeftHand' && k !== 'RightHand';
  const r = k.startsWith('Hair') ? 0.006 : small ? 0.0045 : 0.011;
  const m = new THREE.Mesh(mkGeo, k.startsWith('Hair') ? mkMatHair : mkMat);
  m.scale.setScalar(r);
  m.renderOrder = 10;
  m.userData.bone = b;
  markerOf.set(b, m);
  markers.add(m);
}
const skelHelper = new THREE.SkeletonHelper(rig.group);
skelHelper.visible = false;
scene.add(skelHelper);

const tc = new TransformControls(camera, renderer.domElement);
tc.setMode('rotate');
tc.setSpace('local');
tc.setSize(0.55);
scene.add(tc.getHelper());
tc.addEventListener('dragging-changed', (e) => {
  orbit.enabled = !e.value;
  if (e.value) beginEdit(); else endEdit();
});
tc.addEventListener('objectChange', () => { stopWalk(); userPosed = true; if (ikLimb) solveIK(); afterEdit(); syncSliders(); markModified(); if (selected?.userData.key.startsWith('Hair')) captureHairBase(); });

let selected = null;
const ndc = new THREE.Vector2();
let downAt = null;
renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4 || tc.dragging) return;
  if (!markers.visible) return;
  const r = renderer.domElement.getBoundingClientRect();
  // pick the marker closest to the cursor in screen space
  let best = null, bestD = 14;
  const p = new THREE.Vector3();
  for (const m of markers.children) {
    p.copy(m.position).project(camera);
    const sx = (p.x * 0.5 + 0.5) * r.width, sy = (-p.y * 0.5 + 0.5) * r.height;
    const d = Math.hypot(sx - (e.clientX - r.left), sy - (e.clientY - r.top));
    if (d < bestD && p.z < 1) { bestD = d; best = m; }
  }
  if (best) select(best.userData.bone); else if (selected) deselect();   // a click on empty space lets go of the bone
});

// ---------- bone tree ----------
const tree = $('tree');
const rowOf = new Map();
function depth(b) { let d = 0; while (b.parent && b.parent.isBone) { d++; b = b.parent; } return d; }
for (const b of rig.bones) {
  const div = document.createElement('div');
  div.textContent = b.name;
  div.style.paddingLeft = `${4 + depth(b) * 10}px`;
  div.onclick = () => select(b);
  tree.appendChild(div);
  rowOf.set(b, div);
}
$('filter').addEventListener('input', (e) => {
  const q = e.target.value.toLowerCase();
  for (const [b, div] of rowOf) div.style.display = !q || b.name.toLowerCase().includes(q) ? '' : 'none';
});

function select(b) {
  if (selected) {
    rowOf.get(selected).classList.remove('active');
    const m = markerOf.get(selected);
    if (m) m.material = selected.userData.key.startsWith('Hair') ? mkMatHair : mkMat;
  }
  selected = b;
  rowOf.get(b).classList.add('active');
  rowOf.get(b).scrollIntoView({ block: 'nearest' });
  const m = markerOf.get(b); if (m) m.material = mkMatSel;
  $('selName').textContent = b.name;
  attachGizmo(b);
  syncSliders();
  if ($('weightView').checked) showWeights(true);
}

// let go of the bone: the gizmo goes away, the pose stays as it is
function deselect() {
  if (!selected) return;
  rowOf.get(selected).classList.remove('active');
  const m = markerOf.get(selected);
  if (m) m.material = selected.userData.key.startsWith('Hair') ? mkMatHair : mkMat;
  selected = null; ikLimb = null;
  tc.detach();
  $('selName').textContent = '—';
  if ($('weightView').checked) showWeights(true);
}
window.deselectBone = deselect;
$('deselectBone').onclick = deselect;
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) deselect(); });

// ---------- rotation sliders ----------
const ranges = [...document.querySelectorAll('#rotSliders input[type=range]')];
const nums = [...document.querySelectorAll('#rotSliders input[type=number]')];
function syncSliders() {
  if (!selected) return;
  const e = qToEuler(getBodyRotation(selected));
  e.forEach((v, i) => { ranges[i].value = v.toFixed(1); nums[i].value = v.toFixed(1); });
  showROM();
}
function fromSliders(src) {
  if (!selected) return;
  const e = src.map((el) => parseFloat(el.value) || 0);
  stopWalk();
  if (!editPins) beginEdit();
  setBodyRotation(selected, eulerToQ(e));
  afterEdit(); clearTimeout(fromSliders.t); fromSliders.t = setTimeout(endEdit, 400);
  markModified();
  if (selected.userData.key.startsWith('Hair')) captureHairBase();
}
ranges.forEach((r) => r.addEventListener('input', () => { userPosed = true; nums.forEach((n, i) => (n.value = ranges[i].value)); fromSliders(ranges); }));
nums.forEach((n) => n.addEventListener('change', () => { ranges.forEach((r, i) => (r.value = nums[i].value)); fromSliders(nums); }));
function markModified() {
  for (const [b, div] of rowOf) div.classList.toggle('mod', b.quaternion.angleTo(b.userData.restLocalQ) > 1e-3);
}
$('resetBone').onclick = () => { if (!selected) return; selected.quaternion.copy(selected.userData.restLocalQ); syncSliders(); markModified(); captureHairBase(); };
$('resetAll').onclick = () => { userPosed = false; stopWalk(); resetAll(rig); currentPreset = 'apose'; gun.visible = false; refreshPresetButtons(); syncSliders(); markModified(); captureHairBase(); };
$('gizmoSpace').onclick = (e) => { const l = tc.space === 'local'; tc.setSpace(l ? 'world' : 'local'); e.target.textContent = `Gizmo: ${l ? 'World' : 'Local'}`; };

// ---------- presets ----------
let currentPreset = 'apose';
const presetBox = $('presets');
const presetBtn = {};
for (const [k, p] of Object.entries(PRESETS)) {
  if (p.hidden) continue;     // trick phases, cued by the hoverboard
  const b = document.createElement('button');
  b.textContent = p.label; b.dataset.preset = k;
  b.onclick = () => { stopWalk(); setPreset(k); };
  (p.sf && $('sfPresets') ? $('sfPresets') : presetBox).appendChild(b);
  presetBtn[k] = b;
}
function refreshPresetButtons() { for (const k in presetBtn) presetBtn[k].classList.toggle('on', k === currentPreset); }
let cannonByPreset = null;
let c26a = null;
// the stance solver takes a few seconds: say so on screen first, then solve once the message has been drawn
function solveGunStance(g) {
  const el = document.getElementById('gunBusy'); if (el) el.hidden = false;
  // The stance is solved on the pose the preset ends in, and the result becomes where the pose blend goes: before,
  // a blend still running when the solve finished put the preset's own arms back at its end (restore(trans.to)), so
  // the solved arms never showed.
  let retry = false;
  requestAnimationFrame(() => setTimeout(() => { try {
    const cur = snapshot(rig);
    rig.group.updateMatrixWorld(true);
    // the solve depends on where it starts: when either hand still has points inside the gun, solve once more from
    // the first answer and keep whichever has fewer
    const bad = () => { const s = g._strict || {}; return Math.max(...['Right', 'Left'].map((k) => parseInt(s[k]) || 0)); };
    g.shoulder(rig); rig.group.updateMatrixWorld(true);
    const solved = snapshot(rig), b0 = bad();
    // the solve depends on where it starts (the gun holder follows the hand only after a rendered frame): when a hand
    // still has points inside the gun, let two frames pass on the answer, solve again from it, keep whichever is better
    if (b0 > 10) {
      retry = true; trans = null; restore(rig, solved); rig.group.updateMatrixWorld(true);
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => { try {
        const keep = [g._hold, g._fingers, g._strict];
        g.shoulder(rig); rig.group.updateMatrixWorld(true);
        const b1 = bad(); console.log('gun stance retry', b0, '->', b1);
        if (b1 >= b0) { [g._hold, g._fingers, g._strict] = keep; restore(rig, solved); rig.group.updateMatrixWorld(true); }
      } finally { if (el) el.hidden = true; } }, 30)));
      return;
    }
    if (trans || ($('smoothPose') && $('smoothPose').checked)) { restore(rig, cur); rig.group.updateMatrixWorld(true); trans = { from: cur, to: solved, t: 0, T: 0.6 }; }
  } finally { if (el && !retry) el.hidden = true; } }, 30));
}
function setPreset(k) {
  acro = null; heldAct = null;
  currentPreset = k; userPosed = false;
  const p = PRESETS[k];
  transitionTo(() => { groundFrame(() => applyPreset(rig, p, centreOfMass)); if (gunCtl && k === 'gun' && $('gunProp').checked) solveGunStance(gunCtl); });
  refreshPresetButtons(); syncSliders(); markModified(); captureHairBase();
  gun.visible = (k === 'gun' || !!p.gun) && $('gunProp').checked;
  // the SF poses: each comes with its camera angle, and the kneeling shot with the arm cannon out
  if (p.view && $('sfView') && $('sfView').checked) window.setView(p.view[0], p.view[1]);
  if (p.cannon) mech.setCannon(1, p.cannon);
  else if (cannonByPreset) mech.setCannon(0, cannonByPreset);
  cannonByPreset = p.cannon || null;
}
$('gunProp').onchange = () => { gun.visible = (currentPreset === 'gun' || !!(PRESETS[currentPreset] || {}).gun) && $('gunProp').checked; };


// ---------- pose editor: IK handles, feet kept on the floor, balance, mirror, saved poses ----------
// state is 'var' so select() can run before this block has been reached
var trans = null, ikLimb = null, editPins = null, editKey = null;
var idle = new IdleStand();
const ikTarget = new THREE.Object3D(); ikTarget.name = 'IKTarget'; scene.add(ikTarget);
const LEG_CHAIN = /^(Left|Right)(UpLeg|ThighTwist|Leg|Foot|ToeBase|Toe)/;
const ikOn = () => $('poseMode') && $('poseMode').value === 'ik';
const pinOn = () => !$('pinFeet') || $('pinFeet').checked;
/** Blend to the pose apply() makes along a minimum-jerk path (Flash & Hogan 1985): duration grows with the turn. */
function resetBend() { bendBase = null; if ($('poseBend')) { $('poseBend').value = 0; $('poseBendOut').textContent = '0°'; } }
function transitionTo(apply, dur) {
  resetBend();
  const from = snapshot(rig); apply(); rig.group.updateMatrixWorld(true);
  const to = snapshot(rig);
  if (!$('smoothPose') || !$('smoothPose').checked) { trans = null; return; }
  let mx = 0; rig.bones.forEach((b, i) => { mx = Math.max(mx, from[i][0].angleTo(to[i][0])); });
  const dp = from[0] ? Math.max(...rig.bones.map((b, i) => from[i][1].distanceTo(to[i][1]))) : 0;
  if (mx < 1e-3 && dp < 1e-6) return;
  restore(rig, from);
  trans = { from, to, t: 0, T: dur || THREE.MathUtils.clamp(0.45 + mx * 0.45, 0.5, 1.4) };
}
function attachGizmo(b) {
  const k = b.userData.key || '';
  tc.detach();
  if (ikOn() && /^(Left|Right)(Hand|Foot)$/.test(k)) {
    ikLimb = k; b.getWorldPosition(ikTarget.position); ikTarget.updateMatrixWorld(true);
    tc.setMode('translate'); tc.setSpace('world'); tc.attach(ikTarget);
  } else if (ikOn() && k === 'Hips') {
    ikLimb = 'Hips'; tc.setMode('translate'); tc.setSpace('world'); tc.attach(b);
  } else {
    ikLimb = null; tc.setMode('rotate'); tc.setSpace($('gizmoSpace') && /World/.test($('gizmoSpace').textContent) ? 'world' : 'local'); tc.attach(b);
  }
}
// feet that stay planted while editing: both, minus a foot being moved by IK, minus a leg whose own joint is turned
function beginEdit() {
  trans = null; resetBend();
  editKey = selected ? selected.userData.key : null;
  if (!pinOn()) { editPins = []; return; }
  rig.group.updateMatrixWorld(true);
  const S = support(rig, 0.02);
  editPins = plantFeet(rig, S.feet).filter((p) => !(editKey && (editKey === p.s + 'Foot' || (LEG_CHAIN.test(editKey) && editKey.startsWith(p.s)))));
}
function afterEdit() { if (editPins && editPins.length) replant(rig, editPins); }
function endEdit() {
  if (editPins && $('autoBalance') && $('autoBalance').checked) { const r = standUp(rig, 0.015); if (r.moved > 1e-4) setPoseInfo(`Moved the centre of mass ${(r.moved * 100).toFixed(1)} cm back over the feet`); }
  editPins = null; editKey = null;
  if (ikLimb && ikLimb !== 'Hips' && selected) selected.getWorldPosition(ikTarget.position);
  syncSliders(); markModified(); captureHairBase();
}
function solveIK() {
  if (ikLimb === 'Hips') return;   // the gizmo moves the hips itself; the pins re-plant the feet
  const s = ikLimb.startsWith('Left') ? 'Left' : 'Right', hand = ikLimb.endsWith('Hand');
  const [a, b, c] = hand ? [s + 'Arm', s + 'ForeArm', s + 'Hand'] : [s + 'UpLeg', s + 'Leg', s + 'Foot'];
  const A = rig.map[a], B = rig.map[b], C = rig.map[c];
  // a straight limb has no bending plane: give elbow / knee the start of their natural bend first
  const pa = A.getWorldPosition(new THREE.Vector3()), pb = B.getWorldPosition(new THREE.Vector3()), pc = C.getWorldPosition(new THREE.Vector3());
  if (new THREE.Vector3().subVectors(pb, pa).angleTo(new THREE.Vector3().subVectors(pc, pb)) < 0.09) {
    const e = qToEuler(getBodyRotation(B));
    setBodyRotation(B, eulerToQ(hand ? [e[0] - 12, e[1] + (s === 'Left' ? -6 : 6), e[2]] : [e[0] + 8, e[1], e[2]]));
    rig.group.updateMatrixWorld(true);
  }
  legIK(A, B, C, ikTarget.position, 1);
  rig.group.updateMatrixWorld(true);
}
// joint range readout for the selected bone (AAOS / Norkin & White ranges, rom.js)
function showROM() {
  const el = $('romInfo'); if (!el || !selected) return;
  const k = selected.userData.key;
  const rows = romMeasure(rig).filter((r) => r.bone === k);
  if (!rows.length) { el.textContent = 'Range of motion: not checked for this bone (elbows and knees are limited as hinges)'; el.className = 'hint'; return; }
  el.innerHTML = rows.map((r) => {
    const sw = r.swing !== undefined ? `bend ${r.swing.toFixed(0)}° / max ${r.swingMax.toFixed(0)}°` : '';
    const tw = r.twist !== undefined && r.twistLim ? `twist ${r.twist.toFixed(0)}° (${r.twistLim[0]} to ${r.twistLim[1]}°)` : '';
    return `<span style="color:${r.over > 0.5 ? '#ff6b6b' : '#8fd18f'}">${r.name}: ${[sw, tw].filter(Boolean).join('  ')}${r.over > 0.5 ? ' ← beyond human range (clamped back when shown)' : ''}</span>`;
  }).join('<br>');
  el.className = 'hint';
}
function setPoseInfo(t) { const el = $('poseInfo'); if (el) el.textContent = t; }

// centre of mass and base of support on the floor
const comViz = new THREE.Group(); comViz.visible = false; comViz.renderOrder = 20; scene.add(comViz);
const comDot = new THREE.Mesh(new THREE.RingGeometry(0.012, 0.02, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x55ff88, depthTest: false, transparent: true }));
const comLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0x55ff88, depthTest: false, transparent: true, opacity: 0.6 }));
const polyGeo = new THREE.BufferGeometry(); polyGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 32), 3));
const polyLine = new THREE.LineLoop(polyGeo, new THREE.LineBasicMaterial({ color: 0xffcc44, depthTest: false, transparent: true }));
const comBall = new THREE.Mesh(new THREE.SphereGeometry(0.014, 16, 12), new THREE.MeshBasicMaterial({ color: 0x55ff88, depthTest: false, transparent: true }));
for (const o of [comDot, comLine, polyLine, comBall]) { o.renderOrder = 20; comViz.add(o); }
function updateComViz() {
  comViz.visible = !!($('showCom') && $('showCom').checked);
  if (!comViz.visible) return;
  rig.group.updateMatrixWorld(true);
  const c = centreOfMass(rig), S = support(rig, 0.02), r = insidePoly(S.poly, c.x, c.z, 0);
  const col = r.d >= 0 ? 0x55ff88 : 0xff5555;
  for (const o of [comDot, comLine, comBall]) o.material.color.setHex(col);
  comBall.position.copy(c); comDot.position.set(c.x, S.floor + 0.002, c.z);
  comLine.geometry.attributes.position.setXYZ(0, c.x, c.y, c.z); comLine.geometry.attributes.position.setXYZ(1, c.x, S.floor + 0.002, c.z); comLine.geometry.attributes.position.needsUpdate = true;
  const a = polyGeo.attributes.position; const n = Math.min(32, S.poly.length);
  for (let i = 0; i < n; i++) a.setXYZ(i, S.poly[i][0], S.floor + 0.003, S.poly[i][1]);
  a.needsUpdate = true; polyGeo.setDrawRange(0, n);
  const el = $('comInfo');
  if (el) el.textContent = `Centre of mass height ${(c.y * 100).toFixed(1)} cm, ${(r.d * 100).toFixed(1)} cm to the edge of support${r.d < 0 ? ' (outside: it would fall)' : ''}` + (idle.info.standing && lifeOnNow() ? `, sway front-back ${(idle.info.sway[1] * 1000).toFixed(1)} mm / side-side ${(idle.info.sway[0] * 1000).toFixed(1)} mm` : '');
}
const lifeOnNow = () => $('breathe') && $('breathe').checked && !acro && !walking;

// saved poses (browser storage) and JSON files
const POSE_KEY = 'clonex.poses.v1';
function loadPoses() { try { return JSON.parse(localStorage.getItem(POSE_KEY) || '[]'); } catch (e) { return []; } }
function savePoses(a) { localStorage.setItem(POSE_KEY, JSON.stringify(a)); renderPoseList(); }
function usePose(u) { userPosed = true; stopWalk(); acro = null; heldAct = null; currentPreset = null; refreshPresetButtons(); gun.visible = false; transitionTo(() => applyUserPose(rig, u)); captureHairBase(); setPoseInfo(`Applied "${u.name}"`); }
function renderPoseList() {
  const box = $('poseList'); if (!box) return;
  box.innerHTML = '';
  for (const u of loadPoses()) {
    const row = document.createElement('div'); row.className = 'btns';
    const b = document.createElement('button'); b.textContent = u.name; b.onclick = () => usePose(u);
    const x = document.createElement('button'); x.textContent = '✕'; x.title = 'Delete';
    x.onclick = () => { savePoses(loadPoses().filter((v) => v.name !== u.name)); };
    row.append(b, x); box.appendChild(row);
  }
}
window.poseEditor = { loadPoses, savePoses, usePose, captureUserPose: (n) => captureUserPose(rig, n), standUp: () => standUp(rig), centreOfMass: () => centreOfMass(rig), support: () => support(rig), idle: () => idle, moveHips: (d) => { select(rig.map.Hips); beginEdit(); const h = rig.map.Hips, par = h.parent; const w = h.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(...d)); h.position.copy(par.worldToLocal(w)); rig.group.updateMatrixWorld(true); afterEdit(); endEdit(); }, ik: (k, p) => { select(rig.map[k]); ikTarget.position.set(...p); beginEdit(); solveIK(); afterEdit(); endEdit(); } };
if ($('poseMode')) {
  $('poseMode').onchange = () => { if (selected) attachGizmo(selected); $('ikHint').style.display = ikOn() ? '' : 'none'; };
  $('poseSave').onclick = () => {
    const name = ($('poseName').value || '').trim() || `Pose ${loadPoses().length + 1}`;
    const u = captureUserPose(rig, name);
    savePoses(loadPoses().filter((v) => v.name !== name).concat([u]));
    setPoseInfo(`Saved "${name}" (${Object.keys(u.bones).length} bones)`);
  };
  $('poseExport').onclick = () => {
    const blob = new Blob([JSON.stringify(loadPoses(), null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'poses.json'; a.click();
  };
  $('poseImport').onclick = () => $('poseFile').click();
  $('poseFile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      let a = JSON.parse(await f.text()); if (!Array.isArray(a)) a = [a];
      const ok = a.filter((u) => u && typeof u.name === 'string' && u.bones && typeof u.bones === 'object');
      const names = new Set(ok.map((u) => u.name));
      savePoses(loadPoses().filter((v) => !names.has(v.name)).concat(ok));
      setPoseInfo(`Imported ${ok.length} poses`);
    } catch (err) { setPoseInfo('Could not import (check the JSON format)'); }
    e.target.value = '';
  };
  const mir = (mode) => () => { stopWalk(); transitionTo(() => { mirrorPose(rig, mode); }); captureHairBase(); };
  $('poseMirror').onclick = mir('swap'); $('poseLtoR').onclick = mir('LtoR'); $('poseRtoL').onclick = mir('RtoL');
  // forward bend with the lumbopelvic rhythm, relative to the pose when the slider was at 0
  var bendBase = null;
  $('poseBend').addEventListener('input', (e) => { userPosed = true;
    const v = +e.target.value; stopWalk(); trans = null;
    if (!bendBase) bendBase = snapshot(rig);
    restore(rig, bendBase);
    const r = v > 0 ? forwardBend(rig, v) : null;
    $('poseBendOut').textContent = v + '°';
    if (r) $('bendInfo').textContent = `Bend ${v}°: lumbar ${r.lumbar.toFixed(1)}° + hip ${r.hip.toFixed(1)}°, pelvis ${(r.moved * 100).toFixed(1)} cm back (centre of mass ${(r.edge * 100).toFixed(1)} cm inside the support)`;
    syncSliders(); markModified(); captureHairBase();
  });
  window.poseEditor.bend = (v) => { $('poseBend').value = v; $('poseBend').dispatchEvent(new Event('input')); };
  $('poseStand').onclick = () => {
    stopWalk(); let r;
    transitionTo(() => { r = standUp(rig, 0.02); });
    setPoseInfo(r.inside ? `Grounded. Centre of mass is over the feet (${(r.edge * 100).toFixed(1)} cm to the edge)` : 'Could not bring the centre of mass over the feet (e.g. standing on one leg)');
    captureHairBase();
  };
  renderPoseList();
}

let walking = false, walkT = 0;
let faceFade = 0, lastAct = null, heldAct = null;   // face layer: last action (fades out), a motion frame posed from the console
const walker = new Walker(), gest = new Gestures(); window.__walker = walker;
window.walker = walker; window.gestures = gest;
$('walkPlay').onchange = (e) => {
  // set off with an anticipatory adjustment and a growing first stride; stop over the next step, then settle
  if (e.target.checked) { userPosed = false; acro = null; heldAct = null; trans = null; walking = true; walker.start(rig); currentPreset = 'walk'; refreshPresetButtons(); gun.visible = false; }
  else walker.stop();
};
$('walkSpeed').oninput = (e) => {
  walker.speed = +e.target.value;
  const P = gaitParams(walker.speed);
  $('walkSpeedOut').textContent = `${walker.speed.toFixed(2)} m/s`;
  $('walkInfo').textContent = `Step ${(P.v * P.T / 2 * 100).toFixed(0)} cm, cadence ${(120 / P.T).toFixed(0)} steps/min (anticipation step on start, slows on the next step when stopping)`;
};
$('walkSpeed').oninput({ target: $('walkSpeed') });
for (const [k, G] of Object.entries(GESTURES)) {
  const b = document.createElement('button'); b.textContent = G.label; b.dataset.g = k;
  b.onclick = () => {
    if (walking) stopWalk();
    acro = null; heldAct = null;
    if (currentPreset === 'gun' || currentPreset === 'tpose' || currentPreset === 'walk') setPreset('stand');
    gest.play(k);
  };
  $('gestBtns').appendChild(b);
}
window.playGesture = (k) => gest.play(k);
function stopWalk() { if (walking) { walking = false; walker.state = 'idle'; $('walkPlay').checked = false; } goHome(); }
// back to the origin with the camera, light and floor (the view does not change; the grid stays put)
function goHome() { setRoot(0); }

// ---------- acrobatics ----------
var acro = null;   // { name, t }
for (const [k, M] of Object.entries(ACRO)) {
  const b = document.createElement('button'); b.textContent = M.label; b.dataset.acro = k;
  b.onclick = () => playAcro(k);
  $(M.drop || M.ground || k === 'flipShot' ? 'showBtns' : 'acroBtns').appendChild(b);
}
// showpieces (落下変形 / 宙返り砲撃): the acrobatic move plus the mech and the effects (src/shows.js)
let shows = null;
function playAcro(k) {
  stopWalk(); userPosed = false; gun.visible = false; heldAct = null; acro = { name: k, t: 0 };
  if (!shows) shows = createShows({ scene, camera, orbit, mech, rig });
  if (shows.has(k)) shows.start(k); else shows.stop();
}
window.playAcro = playAcro;
window.setAcro = (k, t) => { userPosed = false; acro = null; heldAct = { kind: k, t }; acroPose(rig, k, t); captureHairBase(); };

// ---------- jaw ----------
let jawDeg = 0;
$('jaw').addEventListener('input', (e) => { jawDeg = parseFloat(e.target.value); $('jawOut').textContent = `${jawDeg}°`; });

// ---------- hair secondary motion ----------
const hairChains = [];
for (const b of rig.bones) {
  const k = b.userData.key;
  if (k.startsWith('Hair') && k.endsWith('_1')) {
    const c = [b]; let cur = b;
    for (;;) {
      const nx = cur.children.find((x) => x.isBone);
      if (!nx || nx.userData.key.endsWith('_End')) break;
      c.push(nx); cur = nx;
    }
    hairChains.push({ bones: c, o: new THREE.Vector3(), v: new THREE.Vector3(), prevP: null, prevVel: new THREE.Vector3(), base: c.map((x) => x.quaternion.clone()) });
  }
}
function captureHairBase() { for (const ch of hairChains) ch.base = ch.bones.map((x) => x.quaternion.clone()); }
const _p = new THREE.Vector3(), _a = new THREE.Vector3(), _d = new THREE.Vector3(), _ax = new THREE.Vector3();
const _qq = new THREE.Quaternion(), _wq = new THREE.Quaternion(), _pq = new THREE.Quaternion();
function simulateHair(dt) {
  for (const ch of hairChains) ch.bones.forEach((b, i) => b.quaternion.copy(ch.base[i]));
  if (!$('hairSim').checked || dt <= 0) { if (spring) spring.reset(); return; }
  if (!spring) spring = createSpringHair(rig, hairChains);
  spring.update(dt);
}
let spring = null;
window.hairSpring = () => spring;

// ---------- weight visualisation ----------
const savedMats = new Map();
const heat = (t) => new THREE.Color().setHSL(0.66 * (1 - t), 0.9, 0.12 + 0.45 * Math.sqrt(t));
function showWeights(on) {
  for (const m of Object.values(rig.meshes)) {
    if (!savedMats.has(m)) savedMats.set(m, { mat: m.material, col: m.geometry.getAttribute('color') });
    const sv = savedMats.get(m);
    if (!on || !selected) {
      m.material = sv.mat;
      if (sv.col) m.geometry.setAttribute('color', sv.col); else m.geometry.deleteAttribute('color');
      continue;
    }
    // the selected bone and the extra bones that share its work (rigPlus.js), by this mesh's own skeleton
    const sb = m.skeleton ? m.skeleton.bones : rig.bones, BI = new Set();
    sb.forEach((b, i) => { if (b === selected || b.userData.helperOf === selected) BI.add(i); });
    const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight;
    const arr = new Float32Array(si.count * 3);
    for (let i = 0; i < si.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (BI.has(si.getComponent(i, k))) w += sw.getComponent(i, k);
      const c = heat(w); arr.set([c.r, c.g, c.b], i * 3);
    }
    m.geometry.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    m.material = new THREE.MeshBasicMaterial({ vertexColors: true, wireframe: $('wire').checked });
  }
}
$('weightView').onchange = (e) => showWeights(e.target.checked);

// ---------- display toggles ----------
markers.visible = $('showJoints').checked;   // hidden from the start (the checkbox turns them on)
$('showJoints').onchange = (e) => { markers.visible = e.target.checked; };
$('showSkel').onchange = (e) => { skelHelper.visible = e.target.checked; };
$('mirrorFloor').onchange = (e) => { mirror.set(e.target.checked); try { localStorage.setItem('mirrorFloor', e.target.checked ? '1' : '0'); } catch (_) {} };
try { if (localStorage.getItem('mirrorFloor') === '1') { $('mirrorFloor').checked = true; mirror.set(true); } } catch (_) {}
window.setMirror = (on) => { $('mirrorFloor').checked = !!on; mirror.set(on); };
$('wire').onchange = (e) => {
  for (const m of Object.values(rig.meshes)) {
    const ms = Array.isArray(m.material) ? m.material : [m.material];
    ms.forEach((x) => { x.wireframe = e.target.checked; });
  }
};

// ---------- export ----------
// motions for the file beyond the presets: walks at other speeds, setting off and stopping, the mannerisms
function motionExtras() {
  const X = [], fps = 30, span = (T) => { const ts = []; for (let f = 0; f <= Math.round(T * fps); f++) ts.push(f / fps); return ts; };
  for (const [name, v] of [['Walk_Slow', 0.9], ['Walk_Fast', 1.6]]) {
    const P = gaitParams(v);
    X.push({ name, kind: 'walk', times: span(P.T), fn: (t) => walkCycle(rig, Math.min(1, t / P.T), P) });
  }
  // start: from the standing pose, the anticipatory lean, the growing first stride and two strides on
  const P0 = gaitParams(1.25);
  {
    let w = null, last = 0;
    X.push({ name: 'Walk_Start', kind: null, times: span(0.45 + 2.2 * P0.T), fn: (t) => {
      if (t === 0 || !w) { applyPreset(rig, PRESETS.stand, centreOfMass); w = new Walker(); w.noise = false; w.start(rig); last = 0; }
      const dt = t - last; last = t; if (dt > 0) w.update(rig, dt);
    } });
  }
  {
    let w = null, last = 0;
    X.push({ name: 'Walk_Stop', kind: null, times: span(0.7 * P0.T), fn: (t) => {
      if (t === 0 || !w) { w = new Walker(); w.noise = false; w.state = 'walk'; w.a = 1; w.phase = 0.0; w.stop(); last = 0; walkCycle(rig, 0); }
      const dt = t - last; last = t; if (dt > 0) w.update(rig, dt);
    } });
  }
  const g2 = new Gestures();
  for (const [k, G] of Object.entries(GESTURES)) {
    X.push({ name: 'Gesture_' + k[0].toUpperCase() + k.slice(1), kind: null, times: span(G.dur), fn: (t) => { applyPreset(rig, PRESETS.stand, centreOfMass); g2.apply(rig, t, k); } });
  }
  return X;
}
let bakeCache = null;
async function exportGLB(withAnims = true, withBake = true) {
  stopWalk();   // exported at the origin
  const mech0 = mech ? mech.value : 0, arm0 = mech ? mech.arm : 0, can0 = mech ? mech.cannon : 0, bk0 = mech ? mech.back : 0, fc0 = mech ? mech.faceCrack : 0; if (mech) { mech.setCannon(0); mech.setBack(0); mech.setFaceCrack(0); mech.set(0); mech.setArm(0); }
  const snap = snapshot(rig);
  const wasGun = gun.visible;
  if (gunCtl) rig.map.RightHand.remove(gunCtl.root);
  const faceHook = rig.face ? (kind, t) => { rig.face.st.action = kind ? actionFace(kind, t, rig.exprPresets) : null; rig.face.apply(0, null, true); } : null;
  const clips = withAnims ? buildClips(rig, faceHook, loadPoses(), motionExtras()) : [];
  resetAll(rig);
  rig.group.updateMatrixWorld(true);
  const exporter = new GLTFExporter();
  // baked: the reference-sheet projection goes into UV textures (bakeExport.js); it already carries the eyes,
  // lashes and mouth, so the procedural face decals are left out. Not baked: the decals are exported instead.
  const baked = withBake && sheetOk && useProc;
  let restoreSwaps = null;
  if (baked) {
    if (!bakeCache) {
      const st = new THREE.Texture(sheet); st.colorSpace = THREE.SRGBColorSpace; st.needsUpdate = true;
      bakeCache = bakeForExport(renderer, rig, st);
    }
    if (bakeCache) restoreSwaps = applySwaps(bakeCache);
  }
  const decals = ['Face', 'FaceLines', 'EyeShine'].map((k) => rig.meshes[k]).filter(Boolean);
  // hands always go into the file (the viewer hides them under the MetaJacket's long sleeves)
  const hands = []; rig.group.traverse((o) => { if (o.isMesh && /^Hands/.test(o.name)) hands.push(o); });
  decals.push(...hands);
  const vis0 = decals.map((x) => x.visible);
  decals.forEach((x) => { x.visible = hands.includes(x) ? true : !restoreSwaps; });
  // name the jacket's primitives after their part, so the file reads MetaJacket_*
  const mj = rig.group.getObjectByName('MetaJacket');
  if (mj) mj.traverse((o) => { if (o.isMesh && o !== mj) o.name = 'MetaJacket_' + ([].concat(o.material)[0].name || 'part'); });
  // what the viewer hides in its shaders (hair under the hood, the collar in front of the face) is left out of
  // the file too: triangles whose corners are all hidden are dropped from the index while exporting
  const idx0 = [];
  const trim = (mesh, attr, hidden) => {
    const g = mesh.geometry, a = g.attributes[attr]; if (!a) return;
    const ix = g.index ? g.index.array : Array.from({ length: g.attributes.position.count }, (_, i) => i);
    const keep = [];
    for (let t = 0; t < ix.length; t += 3) if (!(hidden(a.getX(ix[t])) && hidden(a.getX(ix[t + 1])) && hidden(a.getX(ix[t + 2])))) keep.push(ix[t], ix[t + 1], ix[t + 2]);
    idx0.push([g, g.index]); g.setIndex(keep);
  };
  if (mj && mj.visible) {
    if (rig.meshes.Hair) trim(rig.meshes.Hair, 'hoodHide', (x) => x > 0.5);
    mj.traverse((o) => { if (o.isMesh) trim(o, 'faceCut', (x) => x > 0); });
  }
  let buf;
  try { buf = await exporter.parseAsync(rig.group, { binary: true, animations: clips, onlyVisible: true }); }
  finally { decals.forEach((x, i) => { x.visible = vis0[i]; }); if (restoreSwaps) restoreSwaps(); for (const [g, ix] of idx0) g.setIndex(ix); }
  restore(rig, snap);
  if (gunCtl) rig.map.RightHand.add(gunCtl.root); gun.visible = wasGun;
  if (mech) { mech.set(mech0); mech.setArm(arm0); if (can0) mech.setCannon(can0); if (bk0) mech.setBack(bk0); if (fc0) mech.setFaceCrack(fc0); }
  return buf;
}
window.exportGLB = exportGLB;
$('export').onclick = async () => {
  const btn = $('export');
  btn.disabled = true; btn.textContent = 'Exporting…';
  try {
    if ($('weightView').checked) { $('weightView').checked = false; showWeights(false); }
    const buf = await exportGLB($('expAnims').checked, !$('expBake') || $('expBake').checked);
    const dl = window.claude?.use ? await window.claude.use('downloads').catch(() => null) : null;
    if (dl) {
      // inside a Claude artifact: .glb is not an allowed download type, so wrap it in a zip
      try { await dl.save({ filename: 'character_glb.zip', data: zipStore('character.glb', new Uint8Array(buf)) }); }
      catch (e) { if (e?.code !== 'declined') alertMsg(`Could not save (${e?.code || e})`); }
    } else {
      const url = URL.createObjectURL(new Blob([buf], { type: 'model/gltf-binary' }));
      const a = document.createElement('a'); a.href = url; a.download = 'character.glb'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
  } finally { btn.disabled = false; btn.textContent = 'Export GLB'; }
};

function alertMsg(t) { $('stats').textContent = t; }
// minimal store-only zip (one file)
function zipStore(name, data) {
  const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  let crc = 0xffffffff; for (let i = 0; i < data.length; i++) crc = crcT[(crc ^ data[i]) & 0xff] ^ (crc >>> 8); crc = (crc ^ 0xffffffff) >>> 0;
  const nm = new TextEncoder().encode(name);
  const lh = new DataView(new ArrayBuffer(30)); const ch = new DataView(new ArrayBuffer(46)); const ed = new DataView(new ArrayBuffer(22));
  lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, nm.length, true);
  ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, nm.length, true);
  const cdOff = 30 + nm.length + data.length;
  ed.setUint32(0, 0x06054b50, true); ed.setUint16(8, 1, true); ed.setUint16(10, 1, true); ed.setUint32(12, 46 + nm.length, true); ed.setUint32(16, cdOff, true);
  return new Blob([lh, nm, data, ch, nm, ed]);
}

// ---------- loop ----------
const clock = new THREE.Clock();
setPreset('stand');
// hooks for automated checks
window.setPreset = setPreset; window.__PRESETS = PRESETS; window.__applyPreset = (p) => applyPreset(rig, p, centreOfMass);
window.setView = (pos, target) => { camera.position.set(...pos); orbit.target.set(...target); orbit.update(); };
window.camera = camera;
window.selectBone = (name) => { const b = rig.bones.find((x) => x.userData.key === name || x.name === name); if (b) select(b); };
window.setJaw = (d) => { jawDeg = d; };
// ---------- expressions (blendshapes) ----------
const EXPR_JA = { Blink: 'Blink', Blink_L: 'Blink (left)', Blink_R: 'Blink (right)', A: 'Vowel A', I: 'Vowel I', U: 'Vowel U', E: 'Vowel E', O: 'Vowel O', Joy: 'Joy', Angry: 'Angry', Sorrow: 'Sorrow', Fun: 'Fun', Surprised: 'Surprised',
  Wink_L: 'Wink (left)', Wink_R: 'Wink (right)', Smirk: 'Smirk', Pout: 'Pout', Kiss: 'Kiss', Tongue: 'Tongue out', Disgust: 'Disgust', Fear: 'Fear', Sleepy: 'Sleepy', Determined: 'Determined', Puff: 'Cheek puff' };
if (rig.clonex) rig.face = createFace(rig);
if (mech && rig.face) mech.setFaceSource(rig.face);
{
  const sel = $('exprSel'), wIn = $('exprW');
  const EXS = rig.clonex ? CLONEX_EXPRESSIONS : EXPRESSIONS, setEx = rig.clonex ? setClonexExpression : setExpression;
  for (const n of EXS) { const o = document.createElement('option'); o.value = n; o.textContent = EXPR_JA[n] || n; sel.appendChild(o); }
  const apply = () => { for (const n of EXS) setEx(rig, n, n === sel.value ? parseFloat(wIn.value) : 0); $('exprOut').textContent = (+wIn.value).toFixed(2); };
  sel.addEventListener('change', apply); wIn.addEventListener('input', apply);
}
window.setExpr = (n, w) => (rig.clonex ? setClonexExpression : setExpression)(rig, n, w);
// every ARKit shape on its own slider, gaze, idle blinking / saccades (src/face.js)
if (rig.face) {
  const F = rig.face, box = $('arkitSliders'), ins = {};
  for (const [grp, names] of Object.entries(ARKIT_GROUPS)) {
    const h = document.createElement('div'); h.className = 'sub'; h.textContent = grp; box.appendChild(h);
    for (const n of names) {
      if (!F.present.has(n)) continue;
      const l = document.createElement('label'); l.className = 'slider';
      l.innerHTML = `<span style="font-size:11px">${n}</span><input type="range" min="0" max="1" step="0.01" value="0"><output>0</output>`;
      const inp = l.querySelector('input'), out = l.querySelector('output'); ins[n] = inp;
      inp.addEventListener('input', () => { F.setManual(n, +inp.value); out.textContent = (+inp.value).toFixed(2); });
      box.appendChild(l);
    }
  }
  $('arkitReset').addEventListener('click', () => { F.reset(); for (const n in ins) { ins[n].value = 0; ins[n].nextElementSibling.textContent = '0'; } });
  $('faceIdle').addEventListener('change', (e) => { F.st.idle = e.target.checked; });
  $('faceLink').addEventListener('change', (e) => { F.st.linked = e.target.checked; });
  window.setFaceLink = (v) => { F.st.linked = v; $('faceLink').checked = v; };
  for (const a of ['X', 'Y']) $('gaze' + a).addEventListener('input', (e) => { F.st.gaze[a.toLowerCase()] = +e.target.value; $('gaze' + a + 'Out').textContent = Math.round(+e.target.value * (a === 'X' ? 50 : 35)) + '°'; });
  window.setShape = (n, v) => F.setManual(n, v);
  window.setGaze = (x, y) => { F.st.gaze.x = x; F.st.gaze.y = y; };
  window.setIdle = (v) => { F.st.idle = v; $('faceIdle').checked = v; };
} else for (const id of ['faceIdle', 'gazeX', 'gazeY']) $(id).disabled = true;
window.setMarkers = (v) => { markers.visible = v; tc.getHelper().visible = v; };
window.setWalk = (t) => { walking = false; goHome(); heldAct = { kind: 'walk', t }; walkCycle(rig, t); captureHairBase(); };
window.showWeights = (v) => { $('weightView').checked = v; showWeights(v); };
window.renderOnce = () => tick(0);
window.tickOnce = (dt) => tick(dt);
window.stepTime = (sec, fps = 30) => { for (let i = 0; i < sec * fps; i++) tick(1 / fps); };
window.tickN = (n, dt = 1 / 60) => { for (let i = 0; i < n; i++) tick(dt); };
window.poseBone = (k, e) => { userPosed = true; const b = rig.bones.find((x) => x.userData.key === k); setBodyRotation(b, eulerToQ(e)); captureHairBase(); };

// ---------- reference match view: orthographic camera aligned to one panel of the 4-view sheet ----------
const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 50);
let matchV = -1;
let stripped = false;   // clothes taken off while the mechanism is deployed
const overlayTex = sheetOk ? new THREE.Texture(sheet) : null;
if (overlayTex) { overlayTex.colorSpace = THREE.SRGBColorSpace; overlayTex.needsUpdate = true; }
const overlay = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: overlayTex, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false }));
overlay.renderOrder = 999; overlay.visible = false; overlay.frustumCulled = false;
ortho.add(overlay); scene.add(ortho);
function setMatchView(v) {
  matchV = v;
  const on = v >= 0;
  renderPass.camera = gtao.camera = on ? ortho : camera;
  gtao.enabled = bloom.enabled = !on;
  const keepTM = !!window.__matchKeepTM;   // debug: match view through the normal tone mapping / AO / bloom
  renderer.toneMapping = on && !keepTM ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  if (keepTM) gtao.enabled = bloom.enabled = true;
  patchBaked.tmInv.value = renderer.toneMapping === THREE.NoToneMapping ? 0 : 1;
  floor.visible = !on;
  setBg(on ? 0x000000 : null);
  overlay.visible = on && !!overlayTex;
  orbit.enabled = !on;
  if (!on) return;
  // sheet geometry (bake.js): bald-sheet px -> head-local, hair-sheet px = centre + (bald - centre) / 1.26
  const S = 1420, OY = 235, OX = [168, 172, 164, 168], K = 1.26, CEN = [[190.5, 167], [300, 304], [35, 31], [145.5, 168]];
  const u = K / S * HS * GLOBAL_SCALE;                       // world metres per sheet pixel
  const colB = CEN[v][1] + (168 - CEN[v][0]) * K, rowB = 284 + (378 - 295) * K;   // panel centre in bald px
  const l = (colB - OX[v]) / S, ly = (OY - rowB) / S;
  const c = new THREE.Vector3(...(v === 0 ? [l, ly, 0] : v === 1 ? [0, ly, l] : v === 2 ? [0, ly, -l] : [-l, ly, 0]));
  c.multiplyScalar(HS).add(HC).multiplyScalar(GLOBAL_SCALE);
  const d = [[0, 0, 1], [-1, 0, 0], [1, 0, 0], [0, 0, -1]][v];
  ortho.position.set(c.x + d[0] * 10, c.y, c.z + d[2] * 10);
  ortho.up.set(0, 1, 0); ortho.lookAt(c);
  const hh = 378 * u, hw = Math.max(168 * u, hh * view.clientWidth / view.clientHeight);
  Object.assign(ortho, { left: -hw, right: hw, top: hh, bottom: -hh }); ortho.updateProjectionMatrix();
  overlay.position.set(0, 0, -1); overlay.scale.set(336 * u, 756 * u, 1);
  if (overlayTex) { overlayTex.repeat.set(336 / 1344, 1); overlayTex.offset.set(v * 336 / 1344, 0); }
  ortho.updateMatrixWorld(true);
}
window.setMatchView = setMatchView;
window.setOverlay = (a) => { overlay.material.opacity = a; };
window.setBakeMix = (a) => {
  for (const m of Object.values(rig.materials)) if (m.userData && m.userData.bakeMix) m.userData.bakeMix.value = a;
  // the projected sheet already carries the eyes/brows/mouth: hide the procedural face decals while it is on
  for (const k of ['Face', 'FaceLines', 'EyeShine']) if (rig.meshes[k]) rig.meshes[k].visible = !(a > 0);
};
if (sheetOk && useProc) window.setBakeMix(1);
window.setJacketProj = (a) => { for (const m of Object.values(rig.materials)) if (m.userData && m.userData.jacketMix) m.userData.jacketMix.value = a; };
if ($('jacketProj')) $('jacketProj').onchange = (e) => window.setJacketProj(e.target.checked ? 1 : 0);
for (const [id, v] of [['mvOff', -1], ['mvFront', 0], ['mvRight', 1], ['mvLeft', 2], ['mvBack', 3]]) { const el = $(id); if (el) el.onclick = () => setMatchView(v); }
if ($('ovAlpha')) $('ovAlpha').oninput = (e) => window.setOverlay(+e.target.value);
if ($('bakeOn')) $('bakeOn').onchange = (e) => window.setBakeMix(e.target.checked ? 1 : 0);
addEventListener('resize', () => { if (matchV >= 0) setMatchView(matchV); });

var naturalOn = true;
window.setNatural = (v) => { naturalOn = v; };
// ROM audit over every preset, the walk cycle and the acrobatics: worst excess past the human range per joint
window.romAudit = (withClamp = false) => {
  const snap = snapshot(rig), worst = {}, frames = [];
  for (const [k, p] of Object.entries(PRESETS)) frames.push(['preset:' + k, () => applyPreset(rig, p)]);
  for (let f = 0; f < 32; f++) frames.push(['walk ' + (f / 32).toFixed(2), () => walkCycle(rig, f / 32)]);
  for (const v of [0.6, 1.8]) for (let f = 0; f < 16; f++) frames.push([`walk ${v}m/s ` + (f / 16).toFixed(2), () => walkCycle(rig, f / 16, gaitParams(v))]);
  { const g2 = new Gestures(); for (const [k, G] of Object.entries(GESTURES)) for (let f = 0; f <= 12; f++) frames.push([`${k} ${(f / 12 * G.dur).toFixed(1)}s`, () => { applyPreset(rig, PRESETS.stand, centreOfMass); g2.apply(rig, f / 12 * G.dur, k); }]); }
  for (const [k, M] of Object.entries(ACRO)) for (let f = 0; f <= Math.round(M.dur * 30); f++) frames.push([k + ' ' + (f / 30).toFixed(2) + 's', () => acroPose(rig, k, f / 30)]);
  const hinge = {};
  for (const [label, fn] of frames) {
    fn(); rig.group.updateMatrixWorld(true);
    let meas = [];
    syncRom();
    const nat = naturalApply(rig, { rom: withClamp, measure: (m) => { meas = m; } }); rig.group.updateMatrixWorld(true);
    for (const r of meas) {
      const w = worst[r.name] || (worst[r.name] = { over: -1e9, at: '', swingMax: 0, swing: 0, twistMin: 1e9, twistMaxSeen: -1e9, swingSeen: 0, twistLim: r.twistLim });
      if (r.swing !== undefined) w.swingSeen = Math.max(w.swingSeen, r.swing);
      if (r.twist !== undefined) { w.twistMin = Math.min(w.twistMin, r.twist); w.twistMaxSeen = Math.max(w.twistMaxSeen, r.twist); }
      if (r.over > w.over) Object.assign(w, { over: r.over, at: label, swing: r.swing, swingMax: r.swingMax, twist: r.twist, dir: r.dir });
    }
    for (const [n, a] of hingeAngles(rig)) { const h = hinge[n] || (hinge[n] = { min: 1e9, max: -1e9 }); h.min = Math.min(h.min, a); h.max = Math.max(h.max, a); }
    naturalRestore(nat);
  }
  restore(rig, snap);
  return { worst, hinge, frames: frames.length };
};
// Posture audit (the measuring step of the natural-pose cycle, .claude/skills/natural-body-control): every preset is
// scored against the CLINICAL range (not the record range the limiter allows), as comfort research does:
//  * comfort: deviation of each joint from neutral as a fraction of its typical active range. Perceived discomfort of a
//    held posture rises steeply with that fraction (Kee & Karwowski 2001, Ergonomics 44:614, joint angles of
//    isocomfort; LUBA, Appl Ergon 35:357, 2004); > 0.5 is counted as a strained joint, > 1.0 as past the typical range.
//  * balance: centre of mass (de Leva 1996) over the base of support, signed margin in mm (negative = would fall);
//    only for poses with a foot on the floor.
// Returns one row per preset; nothing is changed.
window.postureAudit = (names) => {
  const snap = snapshot(rig), prof = romSelected(), rows = [];
  setRomProfile('typical');
  for (const [k, p] of Object.entries(PRESETS)) {
    if (names && !names.includes(k)) continue;
    applyPreset(rig, p, centreOfMass); rig.group.updateMatrixWorld(true);
    let meas = []; romUse('built-in');
    const nat = naturalApply(rig, { measure: (m) => { meas = m; } }); rig.group.updateMatrixWorld(true);
    let worst = 0, at = '', strained = 0, past = 0;
    for (const r of meas) {
      let f = 0;
      if (r.swing !== undefined && r.swingMax > 0) f = Math.max(f, r.swing / r.swingMax);
      if (r.twist !== undefined && r.twistLim) { const [lo, hi] = r.twistLim; f = Math.max(f, r.twist > 0 ? r.twist / Math.max(1, hi) : r.twist / Math.min(-1, lo)); }
      if (f > worst) { worst = f; at = r.name; }
      if (f > 0.5) strained++; if (f > 1.0) past++;
    }
    const hinge = hingeAngles(rig).map(([n, a]) => [n, Math.round(a)]);
    const S = support(rig), c = centreOfMass(rig);
    const onFloor = S.feet.length && S.floor < 0.06;
    const bal = onFloor && S.poly.length > 2 ? Math.round(insidePoly(S.poly, c.x, c.z).d * 1000) : null;
    naturalRestore(nat);
    rows.push({ pose: k, worstFrac: +worst.toFixed(2), worstJoint: at, strained, past, balance_mm: bal, hinge });
  }
  setRomProfile(prof); restore(rig, snap); rig.group.updateMatrixWorld(true);
  return rows;
};
window.hingeAngles = () => { const n = naturalApply(rig); const r = hingeAngles(rig); naturalRestore(n); return r; };
// 全身展開: apply the master amount to the chosen parts and keep the per-part sliders in step
const pct = (v) => Math.round(v * 100) + '%';
const DP_CLOTH = 0.1;   // first 10 % of the deploy timeline: the clothes dissolve; the armour moves over the rest
function dpApply(u) {
  if (!mech) return;
  if (window.__clothFade) window.__clothFade(Math.max(0, 1 - u / DP_CLOTH));
  mech.setDeploy(Math.max(0, (u - DP_CLOTH) / (1 - DP_CLOTH)), { panels: $('dpPanels').checked, face: $('dpFace').checked, arm: $('dpArm').checked, legs: $('dpLegs').checked, back: $('dpBack').checked, vents: $('dpVents').checked, cannon: $('dpCannon').checked }, $('dpSide').value);
  $('dpAmt').value = u; $('dpAmtOut').textContent = pct(u);
  for (const [id, v] of [['mechAmt', mech.value], ['armAmt', mech.arm], ['fcAmt', mech.faceCrack], ['cannonAmt', mech.cannon], ['backAmt', mech.back]]) { $(id).value = v; $(id + 'Out').textContent = pct(v); }
}
// 暗転モード: the studio lights and the room reflection go down, the bloom opens up and the glow is turned up
const LIT = { key: key.intensity, rim: rim.intensity, rim2: rim2.intensity, fill: fill.intensity, hemi: hemi.intensity, env: scene.environmentIntensity, bs: bloom.strength, br: bloom.radius, bt: bloom.threshold };
function setDark(on) {
  key.intensity = LIT.key * (on ? 0.05 : 1); rim.intensity = LIT.rim * (on ? 0.12 : 1); rim2.intensity = LIT.rim2 * (on ? 0.1 : 1);
  fill.intensity = LIT.fill * (on ? 0.1 : 1); hemi.intensity = LIT.hemi * (on ? 0.3 : 1);
  scene.environmentIntensity = on ? 0.03 : LIT.env;
  setBg(on ? 0x030305 : null);
  bloom.strength = on ? 0.7 : LIT.bs; bloom.radius = on ? 0.42 : LIT.br; bloom.threshold = on ? 1.8 : LIT.bt;
  if (mech) mech.setGlowGain(on ? 1.25 : 1);
}
$('mechDark').addEventListener('change', (e) => setDark(e.target.checked));
$('mechWear').addEventListener('change', (e) => { if (mech) mech.setWear(e.target.checked ? 1 : 0); });
// 駆動・干渉チェック: sweeps the deployment over the parts ticked above and lists what fails (the deployment is put back afterwards)
let checkRep = null;
const dpParts = () => ({ panels: $('dpPanels').checked, face: $('dpFace').checked, arm: $('dpArm').checked, legs: $('dpLegs').checked, back: $('dpBack').checked, vents: $('dpVents').checked, cannon: $('dpCannon').checked });
$('mechCheck').addEventListener('click', () => {
  if (!mech) return;
  const out = $('mechCheckOut'); out.textContent = 'Checking…';
  setTimeout(() => {
    if (checkRep) mech.showFaults(checkRep, false);
    const t = performance.now(); const r = mech.check(dpParts()); checkRep = r;
    const okN = r.drives.filter((d) => d.ok).length;
    const L = [`Checked ${r.parts} parts over 0–100% deploy (${Math.round(performance.now() - t)} ms)`,
      `Unsupported parts: ${r.floating.length}`, `Part-to-part interference: ${r.interference.length}`, `Penetration into the body: ${r.limb.length}`,
      `Drives: ${okN}/${r.drives.length} OK`];
    for (const d of r.drives) L.push(`${d.ok ? '○' : '×'} ${d.name}: ${d.msg}`);
    if (r.swarm) {
      const s = r.swarm, mm = (v) => (v * 1000).toFixed(1);
      L.push(`Two-stage arm pistons: ${s.arm.bad} of ${s.arm.n} out of range` + (s.arm.bad ? ` (worst ${mm(s.arm.worst)} mm)` : ''));
      L.push(`Small pistons: ${s.mini.bad} of ${s.mini.n} out of range` + (s.mini.bad ? ` (worst ${mm(s.mini.worst)} mm)` : ''));
    }
    if (r.interference.length) { L.push('Largest interference:'); for (const f of r.interference.slice(0, 8)) L.push(`  ${f.a} × ${f.b} ${(f.d * 1000).toFixed(1)} mm (at ${Math.round(f.u * 100)}% deploy)`); }
    out.textContent = L.join('\n');
    if ($('mechFaults').checked) mech.showFaults(r, true);
  }, 30);
});
$('mechFaults').addEventListener('change', (e) => { if (mech && checkRep) mech.showFaults(checkRep, e.target.checked); else if (e.target.checked) $('mechCheck').click(); });
window.setDark = setDark;
let prost = null;
// hoverboard (src/hoverboard.js, the GLB from blender/hoverboard/export_glb.py): loaded on first use
var hover = null, hoverLoading = null;
const HOVER_CRUISE = 6.0;   // m/s, the grid streams past when the board hovers in place (about 22 km/h)
function scrollGrid(dx, dz) {   // floor plane: u follows +x, v follows -z (PlaneGeometry turned -90 deg about X)
  gridTex.offset.x = (gridTex.offset.x + dx / GRID) % 1; gridTex.offset.y = (gridTex.offset.y - dz / GRID) % 1;
}
// riding: the body lines up with the support force it feels (baked per frame in blender/hoverboard/export_glb.py):
// the hips move over the feet toward the lean, the trunk bends on into it, the knees sag under extra load and
// extend when unloaded, the head is held toward the world vertical; the feet stay where they are on the deck
// (two-bone leg IK). Added for this frame only, restored after drawing, so the pose itself stays as it is.
const RL_BONES = ['Hips', 'Spine', 'Neck', 'Head', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot'];
function rideLean(L) {
  const m = rig.map; if (!L || !m.Hips) return null;
  const saved = { hp: m.Hips.position.clone(), q: RL_BONES.map((n) => m[n] && m[n].quaternion.clone()) };
  rig.group.updateMatrixWorld(true);
  const pins = plantFeet(rig);
  const gq = rig.group.getWorldQuaternion(new THREE.Quaternion());
  const ln = THREE.MathUtils.clamp(L[0], -0.35, 0.35), ls = THREE.MathUtils.clamp(L[1], -0.35, 0.35);   // toward the nose (body +X) / toe side (body +Z)
  const load = L[2];
  // hips: about 60 % of the lean is the whole body tipping over the ankles; the knees take the load (sag 5 cm per g)
  const hipH = 0.8, sag = THREE.MathUtils.clamp(-0.05 * (load - 1), -0.07, 0.03);
  const dl = new THREE.Vector3(hipH * 0.6 * Math.tan(ln), sag, hipH * 0.6 * Math.tan(ls)).applyQuaternion(gq);
  moveHipsWorld(rig, (p) => p.add(dl));
  // the trunk goes on into the lean (the other 40 %), rotated in the body's own frame
  const rot = (bone, ax, az) => {   // ax: about the body's X (toward +Z), az: about Z (toward -X)
    const d = new THREE.Quaternion().setFromEuler(new THREE.Euler(ax, 0, az, 'XYZ'));
    const dw = gq.clone().multiply(d).multiply(gq.clone().invert());
    const wq = bone.getWorldQuaternion(new THREE.Quaternion()); const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(pq.invert().multiply(dw.multiply(wq))); bone.updateMatrixWorld(true);
  };
  rot(m.Spine, 0.4 * ls, -0.4 * ln);
  // head: undo the trunk's extra lean and turn half way toward the world vertical (only while it is near: not upside down)
  const un = L[3], us = L[4], hw = THREE.MathUtils.clamp((0.6 - Math.hypot(un, us)) / 0.3, 0, 1);
  rot(m.Head, -0.4 * ls + 0.5 * hw * us, 0.4 * ln - 0.5 * hw * un);
  replant(rig, pins);
  return saved;
}
window.__rideLeanProbe = (L) => {   // check: how far the soles move on the deck with the layer on (should be ~0)
  const m = rig.map, f0 = ['LeftFoot', 'RightFoot'].map((n) => m[n].getWorldPosition(new THREE.Vector3()));
  const h0 = m.Head.getWorldPosition(new THREE.Vector3()); const s = rideLean(L);
  const r = { feet: ['LeftFoot', 'RightFoot'].map((n, i) => +(m[n].getWorldPosition(new THREE.Vector3()).distanceTo(f0[i]) * 1000).toFixed(1)),
    head_cm: +(m.Head.getWorldPosition(new THREE.Vector3()).distanceTo(h0) * 100).toFixed(1) };
  rideLeanRestore(s); return r;
};
function rideLeanRestore(s) {
  if (!s) return; const m = rig.map; m.Hips.position.copy(s.hp);
  RL_BONES.forEach((n, i) => { if (s.q[i]) m[n].quaternion.copy(s.q[i]); }); rig.group.updateMatrixWorld(true);
}
// relative wind while riding: the air streams past at the rider's speed (the course's real travel; hovering in place,
// the cruise along the nose; plus the board's own climb / fall in the tricks). Hair: the spring bones get the wind
// term (springHair.js, drag ~ v^2); clothes: loose cloth is blown downwind in the collision shader (collide.js).
const windV = new THREE.Vector3(), windP = new THREE.Vector3(); let windHave = false;
function updateWind(dt) {
  const U = collider && collider.uniforms;
  if (!(hover && hover.mode) || dt <= 0) {
    SPRING.wind = 0; if (U) U.uWind.value.w = 0; windHave = false; return;
  }
  const p = new THREE.Vector3().setFromMatrixPosition(hover.rider());
  const v = windHave ? p.clone().sub(windP).divideScalar(dt) : new THREE.Vector3(); windP.copy(p); windHave = true;
  if (v.length() > 25) v.set(0, 0, 0);                                      // a loop's jump back, not a motion
  if (hover.mode !== 'course') v.addScaledVector(hover.noseWorld(), HOVER_CRUISE);
  windV.lerp(v, Math.min(1, dt * 6));
  const sp = windV.length(), dir = sp > 0.05 ? windV.clone().multiplyScalar(-1 / sp) : new THREE.Vector3(0, 0, 1);
  SPRING.windDir.copy(dir); SPRING.wind = Math.min(4, 0.07 * sp * sp);
  if (U) { U.uWind.value.set(dir.x, dir.y, dir.z, 0.022 * Math.min(1, sp * sp / 49)); U.uWindT.value += dt * (0.4 + sp / 7); }
}
function groundFrame(fn) {   // poses are grounded on the floor of the body's own frame: the deck when riding
  if (!hover || !hover.mode) return fn();
  const g = rig.group, p0 = g.position.clone(), q0 = g.quaternion.clone();
  g.position.set(0, 0, 0); g.quaternion.identity(); g.updateMatrixWorld(true);
  try { return fn(); } finally { g.position.copy(p0); g.quaternion.copy(q0); g.updateMatrixWorld(true); }
}
window.hover = {
  get mode() { return hover ? hover.mode : null; },
  async start(mode) {
    if (!hover) hover = await (hoverLoading || (hoverLoading = loadHoverboard(THREE, scene)));
    if ($('walkPlay') && $('walkPlay').checked) { $('walkPlay').checked = false; $('walkPlay').dispatchEvent(new Event('change')); }
    hover.start(mode, rootZ); hover.carry(rig.group); window.__hoverCtl = hover;
    // trick pose cues from the GLB: each blends in over the time to the next cue, the feet kept on the deck
    hover.onCue = (name, dur) => { const p = PRESETS[name]; if (!p) return; currentPreset = name;
      transitionTo(() => groundFrame(() => applyPreset(rig, p, centreOfMass)), dur); };
    setPreset('ride');
    const r = hover.rider(), o = new THREE.Vector3().setFromMatrixPosition(r);
    const cp = [o.x + 3.0, o.y + 1.7, o.z + 5.4], ct = [o.x, o.y + 0.85, o.z];
    if (window.__equip) window.__equip.moveCam(cp, ct); else window.setView(cp, ct);
    if (window.__equip) window.__equip.refresh();
  },
  stop() {
    if (!hover || !hover.mode) return;
    hover.stop();
    rig.group.position.set(0, 0, rootZ); rig.group.quaternion.identity(); rig.group.updateMatrixWorld(true);
    floor.position.x = 0; floor.position.z = rootZ;
    key.position.copy(KEY0).setZ(KEY0.z + rootZ); key.target.position.set(0, 0, rootZ); key.target.updateMatrixWorld();
    setPreset('stand');
    if (window.__equip) { window.__equip.moveCam([0.8, 1.05, 3.9 + rootZ], [0, 0.86, rootZ]); window.__equip.refresh(); }
    else window.setView([0.8, 1.05, 3.9 + rootZ], [0, 0.86, rootZ]);
  },
  set follow(v) { if (hover) hover.follow = !!v; },
  /** one trick (ollie, shove360, spin360, barrel): mounts the board first if needed */
  async trick(key) {
    if (!hover || !hover.mode) await window.hover.start('idle');
    hover.trick(key);
  },
};
$('hbGo').onclick = () => window.hover.trick($('hbTrick').value);
$('hbIdle').onclick = () => window.hover.start('idle');
$('hbCourse').onclick = () => window.hover.start('course');
$('hbOff').onclick = () => window.hover.stop();
$('hbFollow').onchange = (e) => { window.hover.follow = e.target.checked; };
function tick(dtOverride) {
  const dt = dtOverride ?? Math.min(clock.getDelta(), 1 / 20);
  if (hover && hover.mode) {
    // on the hoverboard: the board's Blender motion runs, the body is carried on the deck (rider frame); in the course
    // the camera, the key light with its shadow, the floor and the hair simulation travel with it
    const d = hover.update(dt); hover.carry(rig.group);
    if (d && hover.mode === 'course' && hover.follow) {
      camera.position.add(d); orbit.target.add(d); orbit.update();
      key.position.add(d); key.target.position.add(d); key.target.updateMatrixWorld();
      floor.position.x += d.x; floor.position.z += d.z;
      if (spring) spring.shift(d);
    }
    // speed cue: the floor travels with the camera, so its grid is scrolled back by the distance covered (the lines stay
    // put in the world and stream past). Hovering in place / tricks: a steady cruise along the nose instead
    if (d && hover.mode === 'course') scrollGrid(d.x, d.z);
    else if (dt > 0) { const n = hover.noseWorld(); scrollGrid(n.x * HOVER_CRUISE * dt, n.z * HOVER_CRUISE * dt); }
    if (hover.mode !== 'course' && hover.follow) {
      // tricks: the camera rises and falls with the rider (smoothed) so the air time stays in frame
      const ry = new THREE.Vector3().setFromMatrixPosition(hover.rider()).y + 0.85;
      const dy = (ry - orbit.target.y) * Math.min(1, dt * 4);
      if (Math.abs(dy) > 1e-5) { orbit.target.y += dy; camera.position.y += dy; orbit.update(); }
    }
  }
  updateWind(dt);
  if (prost) prost.update(dt);
  if (gunCtl) gunCtl.update(dt);
  if (mech) {
    MECH.uMechT.value += dt;
    if (dpPlay) {
      dpPlay.t += dt; let u;
      if (dpPlay.cycle) {
        const [a, h, c] = DP_SEQ, t = dpPlay.t;
        u = t < a ? t / a : t < a + h ? 1 : t < a + h + c ? 1 - (t - a - h) / c : 0;
        if (t >= a + h + c) dpPlay = $('mechLoop').checked ? { t: 0, cycle: true } : null;
      } else { const k = Math.min(1, dpPlay.t / dpPlay.dur); u = dpPlay.from + (dpPlay.to - dpPlay.from) * k; if (k >= 1) dpPlay = null; }
      dpApply(u);
    }
    if (mechPlay) {
      mechPlay.t += dt; const [a, h, c] = MECH_SEQ, t = mechPlay.t;
      const v = t < a ? t / a : t < a + h ? 1 : t < a + h + c ? 1 - (t - a - h) / c : 0;
      mech.set(v < 0.5 ? 2 * v * v : 1 - 2 * (1 - v) * (1 - v));
      if (t >= a + h + c) mechPlay = $('mechLoop').checked ? { t: 0 } : null;
      $('mechAmt').value = mech.value; $('mechAmtOut').textContent = Math.round(mech.value * 100) + '%';
    }
    if (armPlay) {
      armPlay.t += dt; const [a, h, c] = ARM_SEQ, t = armPlay.t;
      const v = t < a ? t / a : t < a + h ? 1 : t < a + h + c ? 1 - (t - a - h) / c : 0;
      mech.setArm(v < 0.5 ? 2 * v * v : 1 - 2 * (1 - v) * (1 - v));
      if (t >= a + h + c) armPlay = $('mechLoop').checked ? { t: 0 } : null;
      $('armAmt').value = mech.arm; $('armAmtOut').textContent = Math.round(mech.arm * 100) + '%';
    }
    if (fcPlay) {
      fcPlay.t += dt; const [a, h, c] = FC_SEQ, t = fcPlay.t;
      const v = t < a ? t / a : t < a + h ? 1 : t < a + h + c ? 1 - (t - a - h) / c : 0;
      mech.setFaceCrack(v);
      if (t >= a + h + c) fcPlay = $('mechLoop').checked ? { t: 0 } : null;
      $('fcAmt').value = mech.faceCrack; $('fcAmtOut').textContent = Math.round(mech.faceCrack * 100) + '%';
    }
    if (backPlay) {
      backPlay.t += dt; const k = Math.min(1, backPlay.t / backPlay.dur);
      mech.setBack(backPlay.from + (backPlay.to - backPlay.from) * k);
      if (k >= 1) backPlay = null;
      $('backAmt').value = mech.back; $('backAmtOut').textContent = Math.round(mech.back * 100) + '%';
    }
    if (cannonPlay) {
      cannonPlay.t += dt; const k = Math.min(1, cannonPlay.t / cannonPlay.dur);
      mech.setCannon(cannonPlay.from + (cannonPlay.to - cannonPlay.from) * k, $('armSide').value);
      if (k >= 1) cannonPlay = null;
      $('cannonAmt').value = mech.cannon; $('cannonAmtOut').textContent = Math.round(mech.cannon * 100) + '%';
      $('armAmt').value = mech.arm; $('armAmtOut').textContent = Math.round(mech.arm * 100) + '%';
    }
  }
  if (shows) { if (!acro && shows.active) shows.stop(); shows.tick(dt * ($('acroSlow') && $('acroSlow').checked ? 0.35 : 1)); }
  if (acro) {
    acro.t += dt * ($('acroSlow') && $('acroSlow').checked ? 0.35 : 1);
    const M = ACRO[acro.name];
    const sdt = dt * ($('acroSlow') && $('acroSlow').checked ? 0.35 : 1);
    if (acro.t >= M.dur) {
      acroPose(rig, acro.name, M.dur);
      if (shows && shows.has(acro.name)) { shows.update(M.dur, sdt); shows.stop(); }
      if ($('acroLoop') && $('acroLoop').checked) playAcro(acro.name); else acro = null;
    } else { acroPose(rig, acro.name, acro.t); if (shows && shows.has(acro.name)) shows.update(acro.t, sdt); }
    captureHairBase();
  }
  if (trans) {
    trans.t = dt > 0 ? trans.t + dt / trans.T : 1;   // a single still frame (renderOnce) finishes it
    const s = minJerk(trans.t);
    rig.bones.forEach((b, i) => { b.quaternion.slerpQuaternions(trans.from[i][0], trans.to[i][0], s); b.position.lerpVectors(trans.from[i][1], trans.to[i][1], s); });
    rig.group.updateMatrixWorld(true);
    if (trans.t >= 1) { restore(rig, trans.to); trans = null; syncSliders(); markModified(); }
    captureHairBase();
  }
  if (walking) {
    // walkCycle plants the stance foot in the body's own frame: compute with the root at home, then carry it forward
    const z = rootZ; rig.group.position.z = 0; rig.group.updateMatrixWorld(true);
    const r = walker.update(rig, dt);
    rig.group.position.z = z; rig.group.updateMatrixWorld(true);
    travel += walker.advance; setRoot(z + walker.advance);
    walkT = walker.phase;
    captureHairBase();
    if (r === 'done') { walking = false; goHome(); setPreset('stand'); }
  }
  // mannerisms while standing (gestures.js): only on a standing body that is not being moved otherwise
  const gestOk = !acro && !walking && !heldAct && !trans && !tc.dragging && !editPins && dt > 0 && currentPreset !== 'gun' && currentPreset !== 'tpose';
  gest.auto = !!($('gestAuto') && $('gestAuto').checked);
  gest.step(dt, gestOk, !!(acro || walking || tc.dragging || editPins || currentPreset === 'gun'));
  setBodyRotation(rig.map.Jaw, eulerToQ([jawDeg, 0, 0]));
  if (rig.face) {
    // action -> face: the running motion picks its facial track (expression + where the eyes hold), fading out after
    if (acro || walking) heldAct = null;
    const kind = acro ? acro.name : walking ? 'walk' : heldAct ? heldAct.kind : currentPreset === 'gun' ? 'gun' : null;
    const tt = acro ? acro.t : walking ? walkT : heldAct ? heldAct.t : 0;
    let A = kind ? actionFace(kind, tt, rig.exprPresets) : null;
    if (A && kind === 'walk' && walking) { A.target = walker.gz.target.clone(); A.spot = 0.95; }   // where a walker looks (locomotion.js)
    if (!A && gest.active) A = gest.face();
    if (A) { faceFade = 1; lastAct = A; }
    else if (lastAct && faceFade > 0) { faceFade = Math.max(0, faceFade - dt / 0.6); }
    const F = A || (lastAct && faceFade > 0 ? { ...lastAct, spot: lastAct.spot * faceFade, shapes: Object.fromEntries(Object.entries(lastAct.shapes).map(([k, v]) => [k, v * faceFade])) } : null);
    rig.face.st.action = F;
    rig.face.update(dt);
  }
  // idle life while standing still: breathing (about 15 breaths a minute) and a slow sway of the weight; added on
  // top of the pose for this frame only (restored after drawing), so the pose stays editable
  const lifeOn = !acro && !walking && !heldAct && !trans && !tc.dragging && !editPins && $('breathe') && $('breathe').checked && dt > 0;
  const life = lifeOn ? idle.update(rig, dt, { breathe: true, sway: true, head: true, shift: $('weightShift').checked }) : null;
  const rideL = hover && hover.mode && hover.lean ? rideLean(hover.lean()) : null;     // body follows the board's forces
  updateComViz();
  const headTurn = rig.face && rig.face.headApply ? rig.face.headApply() : null;   // eye-head coordination (face.js)
  const gestSaved = gest.active ? gest.apply(rig) : null;                           // the hand goes to the head after it has turned
  if (c26a && c26a.active) c26a.update(dt);                                        // the kit's motion clip drives the whole body
  rig.group.updateMatrixWorld(true);
  simulateHair(dt);
  rig.group.updateMatrixWorld(true);
  for (const [b, m] of markerOf) b.getWorldPosition(m.position);
  orbit.update();
  // natural-motion layer (twist bones, elbow / knee hinges) only while drawing: the raw pose stays editable
  syncRom();
  // (not under the kit's clips: its hinge pass re-projected their knee / elbow bends onto other axes and straightened the kneel)
  const nat = naturalOn && !(c26a && c26a.active) ? naturalApply(rig, { shr: currentPreset !== 'tpose' && currentPreset !== 'apose' }) : null;
  // (not while a long gun is held in the bladed stance: the stance solver keeps the support arm clear of the gun and the
  // trunk itself, and the push moved the arm the stance had placed, so the hands left the gun)
  const gunBladed = gunCtl && gun.visible && currentPreset === 'gun' && !trans && gunCtl.root && gunCtl.root.userData.bladeDeg;
  const bodyCol = collider && collideOn && !gunBladed ? bodyCollide(collider, rig) : null;   // arms out of the trunk
  if (rig.rigPlus) rig.rigPlus.update();                                       // extra deformation bones follow the final joints
  const floorUndo = rig.floorGuard ? rig.floorGuard() : null;                  // nothing below the ground
  const holdUndo = gunCtl && gun.visible && currentPreset === 'gun' && !trans ? gunCtl.hold(rig)
    : gunCtl && gun.visible && gunCtl.carry ? gunCtl.carry(rig) : null;   // hands stay on the gun; in any other pose the right hand keeps its grip
  // hold / carry set the hand, arm and finger joints after the extra deformation bones were driven above: drive them
  // again, or the skin keeps the pre-hold fingers and wrists (open hands hanging under the gun while the gun, parented
  // to the real hand bone, sat where the solve put it)
  if (holdUndo) { rig.group.updateMatrixWorld(true); if (rig.rigPlus) rig.rigPlus.update(); }
  if (collider) updateColliders(collider, rig);                                 // capsules for the clothes / hair shader
  // deployed (any part of the mechanism out) = no clothes at all; dressed again once everything is closed
  if (mech) {
    const out = mech.value > 0.01 || mech.arm > 0.01 || mech.cannon > 0.01 || mech.back > 0.01 || mech.faceCrack > 0.01 || mech.legs > 0.01 || mech.vents > 0.01 || mech.hatch > 0.01 || mech.weapons > 0.01;
    if (out !== stripped && window.__applyVis) { stripped = out; window.__applyVis(); }
  }
  if (mech) mech.animate(dt);   // the mechanism follows the final pose of this frame
  // the ambient-occlusion pass draws every object a second time: with the mechanism open (thousands of small
  // parts, which carry their own metal shading) it is left off, so the frame costs about half as many draw calls
  if (matchV < 0) gtao.enabled = QL[qa.lv].ao && !(mech && mech.deploy > 0.02);
  if (window.__watch) window.__watch.update();
  if (window.__armCannon) window.__armCannon.update(dt);           // forearm cannon rides the final left forearm pose                      // wristwatch rides the final left forearm pose
  if (window.__acc && window.__acc.update) window.__acc.update(dt);   // earrings swing with the final head motion
  // Schrödinger raised (gun pose, carbine in hand): the nape cable plugs in and its far end seats in the gun's port
  if (window.__nape && window.__nape.conn) { const want = !!(gunCtl && gunCtl === window.__guns?.carbine && gun.visible && currentPreset === 'gun' && !trans);
    if (want !== !!window.__napeLinked) { window.__napeLinked = want; const c = window.__nape.conn; if (want) c.setLink(() => gunCtl.port()); else { c.setLink(null); c.unplug(); } } }
  if (window.__nape && window.__nape.update) window.__nape.update(dt); // nape connector follows the neck skin; cable rope
  frameNo++;
  composer.render();
  if (mech) mech.afterRender();
  if (holdUndo) holdUndo();
  if (floorUndo) floorUndo();
  bodyRestore(bodyCol);
  naturalRestore(nat);
  gest.restore(rig, gestSaved);
  if (headTurn) rig.face.headRestore(headTurn);
  if (life) restoreIdle(rig, life);
  rideLeanRestore(rideL);
}
// adaptive quality: if frames run slow, lower the drawing resolution, then drop the ambient-occlusion pass
const QL = [{ dpr: Math.min(devicePixelRatio, 2), ao: true }, { dpr: Math.min(devicePixelRatio, 1.5), ao: true }, { dpr: 1, ao: false }, { dpr: 0.75, ao: false }];
const qa = { auto: true, lv: 0, ema: 16.7, last: 0, since: 0 };
const setQuality = (lv) => {
  qa.lv = lv; qa.since = 0; qa.ema = 16.7;
  const q = QL[lv]; renderer.setPixelRatio(q.dpr); composer.setPixelRatio(q.dpr); gtao.enabled = q.ao; resize();
  const o = $('qualityOut'); if (o) o.textContent = ['High', 'Medium', 'Low', 'Lowest'][lv];
};
renderer.setAnimationLoop(() => {
  const now = performance.now(), ms = qa.last ? now - qa.last : 16.7; qa.last = now;
  { const m = Math.min(ms, 250); qa.ema += (m - qa.ema) * 0.08; qa.since += m; }   // a very slow frame counts too (it was skipped, so slow phones never stepped down)
  if (qa.auto && qa.since > 1500) {
    if (qa.ema > 30 && qa.lv < QL.length - 1) setQuality(qa.lv + 1);
    else if (qa.ema < 19 && qa.lv > 0 && qa.since > 12000) setQuality(qa.lv - 1);
  }
  if (!window.__hold) tick();
});
window.setQuality = setQuality;
const Q0 = matchMedia('(pointer: coarse)').matches ? 2 : 0;   // phones start light (no AO, 1x resolution) and step up if fast
$('quality').addEventListener('change', (e) => { const v = e.target.value; qa.auto = v === 'auto'; setQuality(qa.auto ? Q0 : +v); });
setQuality(Q0);
window.__dbg = { THREE, scene, renderer, camera, orbit, composer, gtao, bloom, floor, mirror, key, rim, rim2, fill };
window.__ready = true;
// debug: bake the export textures and return them as data URLs
window.bakeTextures = () => {
  const st = new THREE.Texture(sheet); st.colorSpace = THREE.SRGBColorSpace; st.needsUpdate = true;
  const sw = bakeForExport(renderer, rig, st);
  return sw.map((s) => { const m = Array.isArray(s.material) ? s.material[0] : s.material; return { name: s.mesh.name, map: m.map?.image.toDataURL('image/png'), emi: m.emissiveMap?.image.toDataURL('image/png') }; });
};
// ---------- clothes: jacket on/off, T-shirt colour and print (preset or user image) ----------
{
  const G = rig.garments || {};
  const teePrints = {
    none: () => null,
    void: () => { const c = document.createElement('canvas'); c.width = 512; c.height = 320; const g = c.getContext('2d');
      const gr = g.createLinearGradient(0, 0, 512, 0); gr.addColorStop(0, '#ff2d55'); gr.addColorStop(0.5, '#d81b9a'); gr.addColorStop(1, '#7a2cff');
      g.fillStyle = gr; g.font = '900 200px "Arial Black", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('VOID', 256, 150);
      g.font = '700 34px sans-serif'; g.fillStyle = '#1a1a1a'; g.fillText('— 170 —', 256, 285); return c; },
    ring: () => { const c = document.createElement('canvas'); c.width = c.height = 400; const g = c.getContext('2d');
      g.lineWidth = 22; g.strokeStyle = '#c21fd0'; g.beginPath(); g.arc(200, 200, 160, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 8; g.strokeStyle = '#ff2d55'; g.beginPath(); g.arc(200, 200, 120, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#111'; for (let i = 0; i < 6; i++) { g.save(); g.translate(200, 200); g.rotate(i * Math.PI / 3); g.fillRect(-9, -100, 18, 70); g.restore(); }
      g.fillStyle = '#7a2cff'; g.beginPath(); g.arc(200, 200, 26, 0, Math.PI * 2); g.fill(); return c; },
    hawaiian: () => null,
    ref: () => new Promise((res) => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = 304; c.height = 256;
      c.getContext('2d').drawImage(im, 166, 245, 152, 128, 0, 0, 304, 256); res(c); }; im.onerror = () => res(null); im.src = './assets/ref_sheet2.webp'; }),
  };
  let userImg = null;
  const imgCache = {};
  const loadImg = (u) => imgCache[u] || (imgCache[u] = new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = u; }));
  const st = { jacket: true, jacket2: false, pants2: false, tee: false, vest: false, mask: false, chain: false, hair: 'bob', skin: 'human', naked: false };
  // what the hood hides is taken out of the index too (not only discarded in the colour shader), so passes that draw
  // with their own material (ambient occlusion, shadows) do not see it either
  const trimIndex = (g, attr, hidden) => {
    const a = g.attributes[attr]; if (!a) return null;
    const ix = g.index ? g.index.array : Array.from({ length: g.attributes.position.count }, (_, i) => i);
    const keep = [];
    for (let t = 0; t < ix.length; t += 3) if (!(hidden(a.getX(ix[t])) && hidden(a.getX(ix[t + 1])) && hidden(a.getX(ix[t + 2])))) keep.push(ix[t], ix[t + 1], ix[t + 2]);
    return keep;
  };
  let hairG = rig.meshes.Hair && rig.meshes.Hair.geometry;
  let hairFull = hairG ? hairG.index : null, hairCut = hairG ? trimIndex(hairG, 'hoodHide', (x) => x > 0.5) : null;
  // the hairstyle editor swaps in a new hair geometry: the hood trim is taken again from it
  window.__hairGeoChanged = () => { hairG = rig.meshes.Hair.geometry; hairFull = hairG.index; hairCut = trimIndex(hairG, 'hoodHide', (x) => x > 0.5); applyVis(); };
  if (G.jacket) G.jacket.traverse((o) => { if (o.isMesh) { const k = trimIndex(o.geometry, 'faceCut', (x) => x > 0); if (k) o.geometry.setIndex(k); } });
  // the feet inside the shoes are left out of the body's index while the shoes are worn (they poked through)
  const bodyG = rig.group.getObjectByName('CloneX_Male_SuitGeo')?.geometry;
  const bodyFull = bodyG ? bodyG.index : null, bodyShod = bodyG ? trimIndex(bodyG, 'shoeHide', (x) => x > 0.5) : null;
  // shoe choice: the Dunk (default) or the user's CryptoKicks (blender/shoes/build_kicks.py -> assets/kicks/kicks.glb,
  // fetched the first time it is picked). Both are fitted by the same code; rig.shoes always holds the pair worn now.
  const shoeSets = { dunk: rig.shoes || [] }; let shoeKind = 'dunk';
  const KICKS_FIT = { ...SHOE_FIT, len: 1.16, wide: 1.0, dz: 0.004, keepMaterials: true };
  async function setShoes(kind) {
    if (kind === 'kicks' && !shoeSets.kicks) {
      const [{ GLTFLoader }, { MeshoptDecoder: MOD }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/libs/meshopt_decoder.module.js')]);
      const g = await new GLTFLoader().setMeshoptDecoder(MOD).loadAsync('assets/kicks/kicks.glb');
      const proto = new THREE.Group(); for (const c of [...g.scene.children]) proto.add(c);
      shoeSets.kicks = fitShoes(proto, rig.map, rig.group, rig.materials, KICKS_FIT, 'Kicks');
    }
    shoeKind = shoeSets[kind] ? kind : 'dunk'; rig.shoes = shoeSets[shoeKind]; applyVis();
  }
  window.setShoes = setShoes;
  const applyVis = () => {
    // while the mechanism is out every garment, shoe and accessory comes off (the setting itself is kept)
    const nk = st.naked || stripped;
    if (G.jacket) G.jacket.visible = st.jacket;
    if (G.jacket2) G.jacket2.visible = st.jacket2 && !nk;
    gest.jacket = !!st.jacket && !nk;
    HOOD_UNIFORM.value = st.jacket ? 1 : 0;
    if (hairCut) { if (st.jacket) hairG.setIndex(hairCut); else hairG.setIndex(hairFull); }
    // arms and hands always shown: the MetaJacket's sleeves are centred on the arm bones and skinned to them
    rig.group.traverse((o) => { if (o.isMesh && /^Hands/.test(o.name)) o.visible = true; });
    if (G.tee) G.tee.visible = st.tee || !st.jacket;
    if (G.upperArms) G.upperArms.visible = true;
    $('teeOn').checked = !!(G.tee && G.tee.visible);
    if (G.vest) G.vest.visible = st.vest && !st.jacket && !st.jacket2;
    if (G.mask) G.mask.visible = st.mask;
    if (G.chain) G.chain.visible = st.chain;
    // nothing worn: the bare CloneX body (the body mesh has its own feet), hair stays
    if (G.pants) G.pants.visible = !nk && !(st.pants2 && G.pants2);
    if (G.pants2) G.pants2.visible = !nk && st.pants2;
    for (const [k, set] of Object.entries(shoeSets)) for (const s of set) s.visible = !nk && k === shoeKind;
    if (bodyShod) bodyG.setIndex(nk ? bodyFull : bodyShod);
    if (nk) {
      for (const k of ['jacket', 'jacket2', 'tee', 'vest', 'mask', 'chain']) if (G[k]) G[k].visible = false;
      HOOD_UNIFORM.value = 0; if (hairCut) hairG.setIndex(hairFull);
      $('teeOn').checked = false;
    }
    $('nakedOn').checked = st.naked;
    for (const id of ['jacketOn', 'teeOn', 'vestOn', 'maskOn', 'chainOn']) $(id).disabled = nk || (id !== 'jacketOn' && id !== 'teeOn' && !G[{ vestOn: 'vest', maskOn: 'mask', chainOn: 'chain' }[id]]);
    if (G.shapeUp) G.shapeUp.visible = st.hair === 'shapeup';
    if (rig.meshes.Hair) rig.meshes.Hair.visible = st.hair !== 'shapeup';
    $('vestOn').checked = st.vest && !st.jacket;
  };
  window.__applyVis = applyVis;
  // 装甲展開 step 1: the clothes dissolve (dithered alpha, no sorting problems) before any armour part moves, and
  // come back the same way after everything is closed, so nothing pops and no part cuts through a garment.
  const fadeMats = new Map();
  window.__clothFade = (k) => {
    if (!fadeMats.size) for (const g of [G.jacket, G.tee, G.vest, G.mask, G.chain, G.pants, ...(rig.shoes || [])]) if (g) g.traverse((o) => {
      if (!o.isMesh) return; for (const m of (Array.isArray(o.material) ? o.material : [o.material])) if (m && !fadeMats.has(m)) fadeMats.set(m, m.opacity); });
    for (const [m, o0] of fadeMats) { const on = k < 0.999; if (m.alphaHash !== on) { m.alphaHash = on; m.needsUpdate = true; } m.opacity = o0 * k; }
    // fully dissolved: the meshes are taken out of the render (the AO pass draws depth with its own material and left
    // the invisible jacket as a dark ghost on the background)
    const gone = k < 0.002; let restored = false;
    for (const g of [G.jacket, G.jacket2, G.tee, G.vest, G.mask, G.chain, G.pants, G.pants2, ...(rig.shoes || [])]) if (g) g.traverse((o) => {
      if (!o.isMesh) return; if (gone && o.visible) { o.visible = false; o.userData.__fadeHid = true; } else if (!gone && o.userData.__fadeHid) { o.visible = true; o.userData.__fadeHid = false; restored = true; } });
    if (restored) applyVis();   // put the outfit's own on/off state back over the restored meshes
    // the hood's hair trim goes with the hood: past half-way the full bob is drawn (seen through the dithered hood)
    if (hairCut && st.jacket && !stripped) { const full = k < 0.5; hairG.setIndex(full ? hairFull : hairCut); HOOD_UNIFORM.value = full ? 0 : 1; }
  };
  // skin: the blend's unused robot head texture shares the head's UV layout, so it is a straight texture swap
  const headMat = Object.values(rig.materials).find((m) => /^Head/.test(m.name));
  const skinOrig = headMat ? { map: headMat.map, normalMap: headMat.normalMap } : null;
  const loader = new THREE.TextureLoader();
  let robotTex = null;
  const applySkin = async () => {
    if (!headMat) return;
    if (st.skin === 'robot') {
      robotTex = robotTex || await Promise.all(['skin_robot_d', 'skin_robot_n'].map((n) => loader.loadAsync('./assets/' + n + '.webp').then((t) => { t.flipY = false; return t; })));
      robotTex[0].colorSpace = THREE.SRGBColorSpace;
      headMat.map = robotTex[0]; headMat.normalMap = robotTex[1];
    } else { headMat.map = skinOrig.map; headMat.normalMap = skinOrig.normalMap; }
    headMat.needsUpdate = true;
  };
  $('vestOn').addEventListener('change', (e) => { st.vest = e.target.checked; if (st.vest) { st.jacket = false; $('jacketOn').checked = false; } applyVis(); });
  $('maskOn').addEventListener('change', (e) => { st.mask = e.target.checked; applyVis(); });
  $('chainOn').addEventListener('change', (e) => { st.chain = e.target.checked; applyVis(); });
  $('hairStyle').addEventListener('change', (e) => { st.hair = e.target.value; applyVis(); });
  $('skinSel').addEventListener('change', (e) => { st.skin = e.target.value; applySkin(); });
  // original prosthesis frame: nape ports, optical camouflage, spec card
  try {
    window.__mechOpen = () => mech ? Math.max(mech.value || 0, mech.deploy || 0) : 0;
    prost = buildProsthesis(THREE, rig, scene, { atRest: (f) => { const snap = snapshot(rig); resetAll(rig); try { f(); } finally { restore(rig, snap); rig.group.updateMatrixWorld(true); } } }); window.__prost = prost;
    $('napeOn').addEventListener('change', (e) => prost.setPorts(e.target.checked));
    $('camoOn').addEventListener('change', (e) => prost.setCamo(e.target.checked));
    $('xrayOn').addEventListener('change', (e) => prost.setXray(e.target.checked));
    // endoskeleton only: the camera (and the shadow cameras) draw layer 1, which holds everything but the outer body:
    // skin, clothes, hair, shoes, accessories and the nape connector are left on layer 0 only. Nothing is hidden or
    // changed, so turning it off puts back exactly what was there.
    const isSkel = (o) => { for (let p = o; p; p = p.parent) if (p.userData && p.userData.prosInner) return true; return false; };
    const setEndo = (on) => {
      window.__endoOn = on;
      scene.traverse((o) => o.layers.enable(1));
      if (on) {
        rig.group.traverse((o) => { if (o.isMesh && !isSkel(o)) o.layers.disable(1); });
        for (const n of ['ACC_NapeSocket', 'NapeConnector']) { const g = scene.getObjectByName(n); if (g) g.traverse((o) => o.layers.disable(1)); }
        scene.traverse((o) => { if (o.isSkinnedMesh && !isSkel(o)) o.layers.disable(1); });
      }
      camera.layers.set(on ? 1 : 0);
      scene.traverse((o) => { if (o.isLight && o.shadow && o.shadow.camera) o.shadow.camera.layers.set(on ? 1 : 0); });
      if (on && $('xrayOn').checked) { $('xrayOn').checked = false; prost.setXray(false); }
    };
    $('endoOn').addEventListener('change', (e) => setEndo(e.target.checked));
    window.setEndo = (v) => { $('endoOn').checked = v; setEndo(v); };
    // exploded view of the endoskeleton (offsets authored in blender/skeleton/build_skeleton.py): turns the
    // endoskeleton-only view on when it leaves 0, so the parts are not hidden under the skin
    const setExplode = (pct) => { $('endoExplodeOut').textContent = pct + '%'; if (pct > 0 && !window.__endoOn) window.setEndo(true);
      if (window.__skel && window.__skel.explode) window.__skel.explode(pct / 100); };
    $('endoExplode').addEventListener('input', (e) => setExplode(+e.target.value));
    window.setExplode = (pct) => { $('endoExplode').value = pct; setExplode(pct); };
    $('sheathOn').addEventListener('change', (e) => prost.setSheath(e.target.checked));
    // frame materials authored in Blender (blender/mat/*.py): Principled BSDF table + Blender-rendered maps + studio HDR
    // the Blender-built skeleton replaces the procedural frame, then the Blender material table goes on everything
    // fetched after the first frames are on screen (the body shows first; nothing here is visible at the start)
    const afterFirst = (f) => new Promise((res) => setTimeout(() => res(f()), window.__ready ? 600 : 1500));
    const skel = afterFirst(() => loadSkeleton(THREE, rig, prost)).then((r) => { window.__skel = r; if (window.__endoOn) setEndo(true); /* parts that arrive after the endoskeleton view was turned on get its layer too */ console.log('Blender skeleton:', r.parts.length, 'parts, procedural frame removed:', r.removed); })
      .catch((e) => console.warn('Blender skeleton not loaded', e));
    // two guns, both built in Blender: the compact carbine (Schrödinger, with its working action) and the rifle the user
    // supplied (blender/weapon/build_rifle.py). One is in the hand at a time; the other's holder is taken off the hand.
    const guns = {}, GUN_FILES = { carbine: ['assets/schrodinger.glb', 'Schrodinger'], rifle: ['assets/rifle.glb', 'Rifle'], handgun: ['assets/handgun.glb', 'Handgun'], launcher: ['assets/launcher.glb', 'Launcher'] };
    window.__guns = guns;
    // one load per gun however many callers ask at once (the gun menu's change and the gun pose's first show both ask
    // when a gun is equipped from the UI: two loads hung two copies on the hand, and only one was fitted to the stance),
    // and only the gun asked for last goes in the hand
    const gunLoads = {}; let gunWanted = null;
    const pickGun = async (kind) => {
      gunWanted = kind;
      if (!guns[kind]) guns[kind] = await (gunLoads[kind] || (gunLoads[kind] = loadGun(THREE, rig, ...GUN_FILES[kind])));
      if (kind !== gunWanted) { guns[kind].show(false); guns[kind].root.parent && guns[kind].root.parent.remove(guns[kind].root); return; }
      if (kind === 'launcher') guns[kind].points.oneHand = true;   // the launcher is carried in the right hand alone
      for (const [k, g] of Object.entries(guns)) { if (k !== kind) { g.show(false); g.root.parent && g.root.parent.remove(g.root); } }
      const g = guns[kind]; if (!g.root.parent) rig.map.RightHand.add(g.root);
      gunCtl = g; window.__gun = g; g.show(gun.visible); g.slow(+$('gunSlow').value);
      if (currentPreset === 'gun' && $('gunProp').checked) solveGunStance(g);
      console.log('gun in hand:', kind, g.clip.tracks.length, 'tracks');
    };
    window.pickGun = pickGun;
    // C-26A kit: ten shooting motions retargeted onto this rig, with the kit's own gun (src/c26a.js)
    let c26aReq = null;   // the motion kit (1 MB) is fetched the first time its menu is opened
    const loadKit = () => c26aReq || (c26aReq = (($('c26aSel').options[0].textContent = 'Loading…'), loadC26A(THREE, rig).then((k) => { $('c26aSel').options[0].textContent = 'Off';
      c26a = k; window.c26a = k;
      const sel = $('c26aSel'); for (const c of k.clips) { const o = document.createElement('option'); o.value = c; o.textContent = c.replace(/_/g, ' '); sel.appendChild(o); }
      sel.onchange = (e) => {
        if (!e.target.value) { k.stop(); return; }
        gun.visible = false; if (gunCtl) gunCtl.show(false);
        k.play(e.target.value);
      };
      console.log('c26a motions:', k.clips.length);
    }).catch((e) => console.warn('c26a not loaded', e))));
    $('c26aSel').addEventListener('pointerdown', loadKit); $('c26aSel').addEventListener('focus', loadKit); window.loadKit = loadKit;
    if (gun.visible) { window.__gunReq = true; pickGun('carbine').catch((e) => console.warn('gun not loaded', e)); }   // else fetched when a gun pose first shows it
    $('gunSel').onchange = (e) => pickGun(e.target.value).catch((err) => console.warn('gun not loaded', err));
    $('gunFire').onclick = () => gunCtl && gunCtl.fire();
    $('gunAuto').onchange = (e) => gunCtl && gunCtl.auto(e.target.checked);
    $('gunSlow').onchange = (e) => gunCtl && gunCtl.slow(+e.target.value);
    $('gunXray').onchange = (e) => gunCtl && gunCtl.xray(e.target.checked);
    { // two watches (analog, digital), one worn at a time on the left wrist; the digital one loads when first chosen
      const atRest = (f) => { const snap = snapshot(rig); resetAll(rig); try { f(); } finally { restore(rig, snap); rig.group.updateMatrixWorld(true); } };
      const URL_ = { analog: 'assets/watch.glb', digital: 'assets/watch_digital.glb' }, got = {};
      const pick = () => { const on = !$('watchOn') || $('watchOn').checked, kind = ($('watchKind') && $('watchKind').value) || 'analog';
        for (const k in got) if (got[k] && k !== kind) got[k].show(false);
        if (!on) { if (got[kind]) got[kind].show(false); window.__watch = null; return; }
        if (got[kind]) { got[kind].show(true); window.__watch = got[kind]; return; }
        if (got[kind] === null) return; got[kind] = null;   // loading
        loadWatch(rig, scene, atRest, URL_[kind]).then((w) => { got[kind] = w; pick(); }).catch((e) => console.warn('watch not loaded', e)); };
      window.__watchPick = pick;
      if ($('watchOn')) $('watchOn').onchange = pick; if ($('watchKind')) $('watchKind').onchange = pick;
      setTimeout(pick, 1500);   // after the first frames
    }
    { // left forearm cannon prosthesis (blender/armcannon): loads when first switched on, worn over the forearm
      const atRest = (f) => { const snap = snapshot(rig); resetAll(rig); try { f(); } finally { restore(rig, snap); rig.group.updateMatrixWorld(true); } };
      let ac = null, loading = false;
      const pick = () => { const on = $('armCannonOn') && $('armCannonOn').checked;
        if (on && $('watchOn') && $('watchOn').checked) { $('watchOn').checked = false; window.__watchPick && window.__watchPick(); }   // both sit on the left forearm
        if (ac) { ac.show(on); window.__armCannon = on ? ac : null; return; }
        if (!on || loading) return; loading = true;
        loadArmCannon(rig, scene, atRest).then((a) => { ac = a; loading = false; pick(); }).catch((e) => { loading = false; console.warn('arm cannon not loaded', e); }); };
      window.__armCannonPick = pick;
      if ($('armCannonOn')) $('armCannonOn').onchange = pick;
      if ($('armCannonGo')) $('armCannonGo').onclick = () => { if (!$('armCannonOn').checked) { $('armCannonOn').checked = true; pick(); }
        const go = () => (ac ? ac.toggle() : setTimeout(go, 200)); go(); };
    }
    afterFirst(() => loadAccessories(THREE, rig)).then((r) => { window.__acc = r; console.log('Blender earrings:', r.parts.length); }).catch((e) => console.warn('earrings not loaded', e));
    const atRest = (f) => { const snap = snapshot(rig); resetAll(rig); try { f(); } finally { restore(rig, snap); rig.group.updateMatrixWorld(true); } };
    afterFirst(() => loadAccessories(THREE, rig, 'assets/ar7_nape.glb', atRest)).then((r) => {
      window.__nape = r; console.log('Blender nape socket:', r.parts.length, 'connector', !!r.conn);
      if (r.conn) {
        const names = { open: 'open', plugging: 'plugging in…', locked: 'cable locked', unplugging: 'releasing…' };
        r.conn.onState((st) => { $('napeState').textContent = 'Nape port: ' + names[st]; $('napePlug').textContent = st === 'locked' || st === 'plugging' ? 'Unplug nape cable' : 'Plug in nape cable'; });
        $('napePlug').onclick = () => r.conn.toggle();
      }
    }).catch((e) => console.warn('nape socket not loaded', e));
    // the user's neckband device (blender/necklace/build_necklace.py): the device rides chestUpper, its cord follows the skin
    afterFirst(() => loadAccessories(THREE, rig, 'assets/necklace.glb', atRest)).then((r) => {
      window.__neck = r; console.log('Blender necklace:', r.parts.length);
      const show = () => { const on = !$('neckOn') || $('neckOn').checked; r.parts.forEach((m) => { m.visible = on; }); };
      if ($('neckOn')) $('neckOn').onchange = show; show();
    }).catch((e) => console.warn('necklace not loaded', e));
    Promise.all([loadFrameMaterials(THREE, renderer, scene), skel]).then(([fm]) => { window.__frameMats = fm; console.log('frame materials (Blender) applied to', fm.apply([...prost.innerParts, ...prost.sheaths]), 'meshes'); })
      .catch((e) => console.warn('frame materials not loaded', e));
    $('frameSpec').innerHTML = FRAME_SPEC.map(([k, v]) => '<div><b>' + k + '</b>: ' + v + '</div>').join('');
  } catch (e) { console.warn('prosthesis not built', e); }
  if (mech) {
    $('mechAmt').addEventListener('input', (e) => { mechPlay = null; mech.set(+e.target.value); $('mechAmtOut').textContent = Math.round(mech.value * 100) + '%'; });
    $('mechPlay').addEventListener('click', () => { mechPlay = { t: 0 }; });
    $('dpPlay').addEventListener('click', () => { dpPlay = { t: 0, cycle: true }; });
    $('dpToggle').addEventListener('click', () => { const u = +$('dpAmt').value, to = u > 0.5 ? 0 : 1; dpPlay = { from: u, to, t: 0, dur: (to ? DP_SEQ[0] : DP_SEQ[2]) * Math.abs(to - u) + 0.01 }; });
    $('dpAmt').addEventListener('input', (e) => { dpPlay = null; dpApply(+e.target.value); });
    for (const id of ['dpPanels', 'dpFace', 'dpArm', 'dpLegs', 'dpBack', 'dpVents', 'dpCannon', 'dpSide']) $(id).addEventListener('change', () => dpApply(+$('dpAmt').value));
    $('mechGlow').addEventListener('input', (e) => { MECH.uMechGlow.value.set(e.target.value); mech.setArm(mech.arm); });
    $('armPlay').addEventListener('click', () => { mech.setArm(mech.arm, $('armSide').value); armPlay = { t: 0 }; });
    $('armSide').addEventListener('change', (e) => mech.setArm(mech.arm, e.target.value));
    $('cannonPlay').addEventListener('click', () => { const v = mech.cannon, to = v > 0.5 ? 0 : 1; cannonPlay = { from: v, to, t: 0, dur: (to ? 1.3 : 1.1) * Math.abs(to - v) + 0.01 }; });
    $('cannonAmt').addEventListener('input', (e) => { cannonPlay = null; mech.setCannon(+e.target.value, $('armSide').value); $('cannonAmtOut').textContent = Math.round(mech.cannon * 100) + '%'; $('armAmt').value = mech.arm; $('armAmtOut').textContent = Math.round(mech.arm * 100) + '%'; });
    $('backPlay').addEventListener('click', () => { const v = mech.back, to = v > 0.5 ? 0 : 1; backPlay = { from: v, to, t: 0, dur: (to ? 1.5 : 1.2) * Math.abs(to - v) + 0.01 }; });
    $('backAmt').addEventListener('input', (e) => { backPlay = null; mech.setBack(+e.target.value); $('backAmtOut').textContent = Math.round(mech.back * 100) + '%'; });
    $('fcPlay').addEventListener('click', () => { mech.setFaceCrack(mech.faceCrack, $('fcSide').value); fcPlay = { t: 0 }; });
    $('fcSide').addEventListener('change', (e) => mech.setFaceCrack(mech.faceCrack, e.target.value));
    $('fcAmt').addEventListener('input', (e) => { fcPlay = null; mech.setFaceCrack(+e.target.value, $('fcSide').value); $('fcAmtOut').textContent = Math.round(mech.faceCrack * 100) + '%'; });
    $('mechMetal').addEventListener('change', (e) => { MECH.uMetalSkin.value = e.target.checked ? 1 : 0; });
    {
      const coarse = matchMedia('(pointer: coarse)').matches;
      mech.setDetail(coarse ? 0 : 1); $('mechDetail').value = String(mech.detail);
      $('mechDetail').addEventListener('change', (e) => mech.setDetail(+e.target.value));
    }
    $('armAmt').addEventListener('input', (e) => { armPlay = null; mech.setArm(+e.target.value, $('armSide').value); $('armAmtOut').textContent = Math.round(mech.arm * 100) + '%'; });
  } else for (const id of ['dpPlay', 'dpToggle', 'dpAmt', 'dpPanels', 'dpFace', 'dpArm', 'dpLegs', 'dpBack', 'dpVents', 'dpCannon', 'dpSide', 'mechAmt', 'mechPlay', 'mechLoop', 'mechGlow', 'armPlay', 'armSide', 'armAmt', 'cannonPlay', 'cannonAmt', 'backPlay', 'backAmt', 'mechMetal', 'fcPlay', 'fcSide', 'fcAmt', 'mechDetail', 'mechCheck', 'mechFaults', 'mechWear']) $(id).disabled = true;
  for (const [id, k] of [['vestOn', 'vest'], ['maskOn', 'mask'], ['chainOn', 'chain'], ['hairStyle', 'shapeUp']]) if (!G[k]) $(id).disabled = true;
  const redraw = async () => {
    if (!G.tee) return;
    const k = $('teePrint').value, img = k === 'file' ? userImg : await teePrints[k]();
    $('teeScaleOut').textContent = (+$('teeScale').value).toFixed(2);
    const pattern = k === 'hawaiian' ? await loadImg('./assets/print_hawaiian.webp') : null;
    drawTee(G.tee, { color: $('teeColor').value, img, scale: +$('teeScale').value, pattern });
  };
  $('jacketOn').addEventListener('change', (e) => { st.jacket = e.target.checked; if (st.jacket) { st.jacket2 = false; $('jacket2On').checked = false; } applyVis(); });
  // the second jacket (the user's puffer, blender/jacket2/build_jacket2.py): fetched the first time it is picked; the
  // two jackets are worn one at a time, the T-shirt stays on under the puffer
  let j2Loading = null;
  const wearJacket2 = async (on) => {
    st.jacket2 = !!on; $('jacket2On').checked = st.jacket2;
    if (st.jacket2) {
      st.jacket = false; $('jacketOn').checked = false; st.vest = false; $('vestOn').checked = false;
      if (!G.jacket2) {
        j2Loading = j2Loading || loadJacket2(rig).then((g) => {
          G.jacket2 = g; fadeMats.clear();
          if (collider) g.traverse((o) => { if (o.isSkinnedMesh) collideMesh(collider, o, rig); });
          return g;
        }).catch((e) => { console.warn('jacket2 not loaded', e); return null; });
        await j2Loading;
      }
    }
    applyVis();
  };
  window.wearJacket2 = wearJacket2;
  // the cargo pants (the user's, blender/pants2/build_pants2.py -> assets/pants2.glb): fetched the first time they are
  // picked, worn in place of the default pants
  let p2Loading = null;
  const wearPants2 = async (on) => {
    st.pants2 = !!on; $('pants2On').checked = st.pants2;
    if (st.pants2 && !G.pants2) {
      p2Loading = p2Loading || loadJacket2(rig, 'assets/pants2.glb', 'Pants2').then((g) => {
        G.pants2 = g; fadeMats.clear();
        if (collider) g.traverse((o) => { if (o.isSkinnedMesh) collideMesh(collider, o, rig); });
        return g;
      }).catch((e) => { console.warn('pants2 not loaded', e); return null; });
      await p2Loading;
    }
    applyVis();
  };
  window.wearPants2 = wearPants2;
  $('pants2On').addEventListener('change', (e) => { wearPants2(e.target.checked); });
  $('jacket2On').addEventListener('change', (e) => { wearJacket2(e.target.checked); });
  $('nakedOn').addEventListener('change', (e) => { st.naked = e.target.checked; applyVis(); });
  $('shoeSel').addEventListener('change', (e) => { e.target.disabled = true; setShoes(e.target.value).catch((er) => console.warn('shoes', er)).finally(() => { e.target.disabled = false; }); });
  $('teeOn').addEventListener('change', (e) => { st.tee = e.target.checked; if (!st.tee && !st.jacket) { st.jacket = true; $('jacketOn').checked = true; } applyVis(); });
  $('teeColor').addEventListener('input', redraw);
  $('teeScale').addEventListener('input', redraw);
  $('teePrint').addEventListener('change', () => { if ($('teePrint').value === 'file') $('teeFile').click(); redraw(); });
  $('teeFile').addEventListener('change', (e) => { const f = e.target.files[0]; if (!f) return; const im = new Image();
    im.onload = () => { userImg = im; $('teePrint').value = 'file'; redraw(); }; im.src = URL.createObjectURL(f); });
  if (!G.tee) for (const id of ['jacketOn', 'teeOn', 'teeColor', 'teePrint', 'teeScale']) $(id).disabled = true;
  applyVis(); redraw();
  window.setOutfit = (o = {}) => { if ('jacket' in o) { st.jacket = o.jacket; $('jacketOn').checked = o.jacket; } if ('tee' in o) st.tee = o.tee;
    for (const k of ['vest', 'mask', 'chain', 'hair', 'naked']) if (k in o) st[k] = o[k];
    if ('skin' in o) { st.skin = o.skin; applySkin(); }
    if (o.print) $('teePrint').value = o.print; if (o.color) $('teeColor').value = o.color; applyVis(); return redraw(); };
}
$('natural').addEventListener('change', (e) => window.setNatural(e.target.checked));
$('rigPlus').addEventListener('change', (e) => window.setRigPlus(e.target.checked));
$('romProfile').addEventListener('change', (e) => window.setRomProfile(e.target.value));
$('romProfile').value = romSelected();
// ---------- hairstyle editor: the bob is generated from parameters, so a new style is a rebuild (mesh + hair bones)
if (rig.rebuildHair) {
  const HSP = {
    base: { hem: 0.02, fringe: 0, flip: 0, volume: 0, split: 2, root: '#e3102a', tip: '#860c70' },
    short: { hem: -0.035, fringe: -0.01, flip: 0.1, volume: 0.1, split: 2, root: '#e3102a', tip: '#860c70' },
    long: { hem: 0.075, fringe: 0.005, flip: -0.2, volume: 0.05, split: 3, root: '#e3102a', tip: '#860c70' },
    flipout: { hem: 0.03, fringe: 0, flip: 0.9, volume: 0.15, split: 2, root: '#e3102a', tip: '#860c70' },
    curlin: { hem: 0.035, fringe: 0.01, flip: -0.8, volume: 0.25, split: 2, root: '#e3102a', tip: '#860c70' },
    heavy: { hem: 0.02, fringe: 0.03, flip: 0, volume: 0.1, split: 1, root: '#e3102a', tip: '#860c70' },
    black: { hem: 0.02, fringe: 0.005, flip: -0.2, volume: 0, split: 3, root: '#1a1418', tip: '#2a1830' },
    silver: { hem: 0.04, fringe: 0, flip: 0.3, volume: 0.1, split: 3, root: '#d8dce6', tip: '#8a7ab8' },
  };
  const ids = { hem: 'hsHem', fringe: 'hsFringe', flip: 'hsFlip', volume: 'hsVol', split: 'hsSplit', root: 'hsRoot', tip: 'hsTip' };
  const read = () => { const o = {}; for (const [k, id] of Object.entries(ids)) o[k] = $(id).type === 'color' ? $(id).value : +$(id).value; return o; };
  const show = () => { for (const [k, id] of Object.entries(ids)) { const out = $(id + 'Out'); if (out) out.textContent = k === 'hem' || k === 'fringe' ? (Math.round(+$(id).value * 1000) / 10).toFixed(1) + ' cm' : (+$(id).value).toFixed(k === 'split' ? 0 : 2); } };
  const rebuild = (style) => {
    const t0 = performance.now();
    const snap = snapshot(rig); resetAll(rig); rig.group.updateMatrixWorld(true);
    rig.rebuildHair(style);
    if (rig.materials.Hair && rig.materials.Hair.sheenColor) rig.materials.Hair.sheenColor.set(style.root).lerp(new THREE.Color(0xffffff), 0.25);
    restore(rig, snap);
    for (const b of rig.bones) if (b.userData.key.startsWith("Hair") && b.userData.restLocalP) { b.position.copy(b.userData.restLocalP); b.quaternion.copy(b.userData.restLocalQ); }   // the rebuilt rest (new lengths and directions)
    rig.group.updateMatrixWorld(true);
    captureHairBase(); spring = null;
    window.__hairGeoChanged && window.__hairGeoChanged();
    $('hsInfo').textContent = `Rebuilt in ${Math.round(performance.now() - t0)} ms`;
  };
  let timer = null;
  const schedule = () => { show(); clearTimeout(timer); timer = setTimeout(() => rebuild(read()), 250); };
  for (const id of Object.values(ids)) $(id).addEventListener('input', schedule);
  $('hsPreset').addEventListener('change', (e) => { const p = HSP[e.target.value]; if (!p) return;
    for (const [k, id] of Object.entries(ids)) $(id).value = p[k]; show(); rebuild(read()); });
  show();
  window.setHairStyle = (o) => { for (const [k, v] of Object.entries(o)) if (ids[k]) $(ids[k]).value = v; show(); rebuild(read()); };
  window.HAIR_PRESETS = HSP;
}
