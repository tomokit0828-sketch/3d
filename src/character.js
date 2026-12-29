// Assemble the full rigged character.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { boneDefs, buildSkeleton, ARM_CHAIN, armOffset } from './rig.js';
import { Part } from './builder.js';
import { bakeReference, patchBaked } from './bake.js';
import { buildHead, buildEars, buildNeck, buildHand, buildDecal, buildFaceLines, buildEyeSockets, buildEyeballs, eyeBoneDefs, faceBoneDefs, faceRigWeights, buildLashDecal, MOUTH_Y, HS } from './head.js';
import { buildHair, hairBoneDefs } from './hair.js';
import { buildJacket } from './jacket.js';
import { buildPants } from './pants.js';
import { buildShoes, buildModelShoes, hasShoeData } from './shoes.js';
import * as TX from './textures.js';
import { hasMetaJacket, buildMetaJacket } from './metaJacket.js';
import { buildExpressions } from './expressions.js';

function std(opts) { return new THREE.MeshStandardMaterial(opts); }
// fabric: physical sheen gives the soft grazing highlight that reads as volume on black cloth
function cloth(opts) { return new THREE.MeshPhysicalMaterial({ sheen: 1, sheenColor: new THREE.Color(0x8c8ca6), sheenRoughness: 0.4, ...opts }); }

export function buildCharacter(patternImg, refSheet = null) {
  const t0 = performance.now();
  const defs = boneDefs([...hairBoneDefs(), ...eyeBoneDefs(), ...faceBoneDefs()]);
  const { bones, map, root } = buildSkeleton(defs);
  const boneIndex = {};
  bones.forEach((b, i) => { boneIndex[b.userData.key] = i; });
  // bound in the T-pose; poses are written for the A-pose template -> rest offset on the arm chains
  for (const b of bones) if (ARM_CHAIN(b.userData.key)) b.userData.O = armOffset(b.userData.key);

  // ---- body (skin): head, neck, hands
  const body = new Part('Body');
  const { fullIdx } = buildHead(body);
  buildEars(body);
  const headCount = body.count, headIdx = body.idx.length;
  // raycast proxy of the head for decals
  const hg = new THREE.BufferGeometry();
  hg.setAttribute('position', new THREE.Float32BufferAttribute(body.pos.flatMap((p) => [p.x, p.y, p.z]), 3));
  hg.setIndex(body.idx.concat(fullIdx));   // closed surface (eye openings filled) for raycasts
  hg.computeVertexNormals();
  const headProxy = new THREE.Mesh(hg, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  headProxy.updateMatrixWorld();
  // CloneX-style eye construction: openings in the face, socket walls, separate eyeballs + shine shell
  buildEyeSockets(body);
  const eyeParts = buildEyeballs();
  buildNeck(body);
  const hs = body.count, hi = body.idx.length;
  buildHand(body);
  body.mirrorAppend(hs, hi);

  // ---- face decals
  const lines = buildFaceLines(headProxy);
  const lashTex = TX.lashTexture();
  const lashes = lashTex ? buildLashDecal(headProxy) : null;
  // traced mouth (reference close-up) covers a wider patch than the drawn fallback line
  const mouth = TX.hasMouthTrace()
    ? buildDecal('Mouth', headProxy, 0, MOUTH_Y, TX.MOUTH_TRACE_SIZE[0] * HS, TX.MOUTH_TRACE_SIZE[1] * HS, 28, 12, { Head: 1 }, 0.0005)
    : buildDecal('Mouth', headProxy, 0, MOUTH_Y + 0.0005, 0.018, 0.009, 10, 6, { Head: 1 }, 0.0007);

  const hair = buildHair();
  // pixel match: project the reference sheet onto the head and hair (bake.js)
  const jk = buildJacket();
  // pixel match: per-vertex view weights for projecting the reference sheet (bake.js)
  if (refSheet) {
    // jacket: occluder only (the sheet's plain jacket would hide the chest pattern); neck: not projected (collar differs)
    // (the procedural blouson takes part only when it is worn: with the supplied jacket it would hide the chin)
    const jkT = hasMetaJacket() ? [] : [{ part: jk.torso, fullY: -0.185 }, { part: jk.sleeve, fullY: -0.185 }, { part: jk.zip, fullY: -0.185 }];
    const jkO = hasMetaJacket() ? [] : [{ part: jk.torso }, { part: jk.sleeve }, { part: jk.zip }];
    bakeReference(refSheet, [{ part: body, from: 0, to: hs, minY: -0.2 }, { part: eyeParts.ball }, { part: hair }, ...jkT],
      [{ part: body, to: hs }, { part: eyeParts.ball }, { part: hair }, ...jkO]);
  }
  const pt = buildPants();
  const useModelShoes = hasShoeData();
  const sh = useModelShoes ? buildModelShoes() : buildShoes();

  // ---- materials
  const jt = TX.jacketTextures(patternImg);
  const st = TX.sleeveTextures(jk.cuffV);
  const ptx = TX.pantsTextures();
  const shoeTx = TX.shoeUpperTextures();
  const M = {
    skin: std({ name: 'Skin', vertexColors: true, roughness: 0.55, color: 0xffffff, emissive: 0x3c1f1a, emissiveIntensity: 1 }),   // warm lift: anime skin keeps its shadows peach, not grey
    eyeball: std({ name: 'Eyeball', map: TX.eyeTexture({ ball: true }), roughness: 0.35, emissive: 0x2a2a2a }),
    shine: new THREE.MeshBasicMaterial({ name: 'Eye_Shine', map: TX.eyeTexture({ shine: true }), transparent: true, depthWrite: false }),
    lines: new THREE.MeshBasicMaterial({ name: 'Face_Lines', vertexColors: true }),
    // the traced mouth carries the reference's colour relative to the skin albedo -> lit like the skin
    mouth: TX.hasMouthTrace()
      ? std({ name: 'Mouth', map: TX.mouthTexture(), transparent: true, depthWrite: false, roughness: 0.55, emissive: 0x3c1f1a, emissiveIntensity: 1 })
      : new THREE.MeshBasicMaterial({ name: 'Mouth', map: TX.mouthTexture(), transparent: true, depthWrite: false }),
    hair: new THREE.MeshPhysicalMaterial({ name: 'Hair', vertexColors: true, roughness: 0.48, metalness: 0.0, sheen: 0.3, sheenColor: new THREE.Color(0xff3a48), sheenRoughness: 0.4, clearcoat: 0.08, clearcoatRoughness: 0.5 }),
    jacket: cloth({ name: 'Jacket', map: jt.map, normalMap: jt.normalMap, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.72 }),
    sleeve: cloth({ name: 'Jacket_Sleeve', map: st.map, normalMap: st.normalMap, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.72 }),
    zipper: std({ name: 'Zipper', color: 0x35353c, metalness: 0.85, roughness: 0.32 }),
    pants: cloth({ name: 'Pants', map: ptx.map, color: 0x4a4a4e, normalMap: ptx.normalMap, roughness: 0.85, sheenColor: new THREE.Color(0x3a3a48) }),
    pocket: cloth({ name: 'Pants_Pocket', color: 0x161619, normalMap: ptx.normalMap, roughness: 0.82 }),
    tag: std({ name: 'Tag_Pink', color: 0xff4fa3, roughness: 0.5 }),
    sole: std({ name: 'Shoe_Sole', color: 0x2a2a30, roughness: 0.72 }),
    upper: std({ name: 'Shoe_Upper', map: shoeTx.map, roughnessMap: shoeTx.roughnessMap, roughness: 1.0 }),
    mech: std({ name: 'Shoe_Mech', color: 0x2c2c33, metalness: 0.3, roughness: 0.42 }),
    glow: std({ name: 'Shoe_Glow', color: 0xd21cff, emissive: 0xe01bff, emissiveIntensity: 4.5, roughness: 0.2, metalness: 0.1 }),
    lace: std({ name: 'Shoe_Lace', color: 0x1d1d22, roughness: 0.8 }),
    plate: std({ name: 'Shoe_Plate', map: TX.solePlateTexture(), roughness: 0.6 }),
    bolt: std({ name: 'Shoe_Bolt', map: TX.boltTexture(), roughness: 0.6 }),
    screen: std({ name: 'Shoe_Screen', color: 0x6050ff, emissive: 0x7a5cff, emissiveIntensity: 5 }),
  };
  if (refSheet) {
    const st = new THREE.Texture(refSheet); st.colorSpace = THREE.SRGBColorSpace; st.anisotropy = 8; st.needsUpdate = true;
    patchBaked(M.skin, st, GLOBAL_SCALE, false, false, 1);
    patchBaked(M.eyeball, st, GLOBAL_SCALE, false, false, 2);
    // jacket: optional (off by default) - the sheet's jacket is plain, the design has the chest pattern
    for (const m of [M.jacket, M.sleeve, M.zipper]) { m.userData.jacketMix = m.userData.partMix = { value: 1 }; patchBaked(m, st, GLOBAL_SCALE, false, m !== M.zipper); }   // chest print kept on top
    patchBaked(M.hair, st, GLOBAL_SCALE, true);
  }
  M.lines.polygonOffset = M.mouth.polygonOffset = true;
  M.mouth.polygonOffsetFactor = -2; M.lines.polygonOffsetFactor = -3;

  const group = new THREE.Group();
  group.name = 'Character';
  const armature = new THREE.Group();
  armature.name = 'Armature';
  armature.add(root);
  group.add(armature);
  group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);

  const meshes = {};
  const make = (name, parts, mats, opts = {}) => {
    const geos = parts.map((p) => p.toGeometry(boneIndex, opts));
    const geo = geos.length === 1 ? geos[0] : mergeGeometries(geos, true);
    if (opts.tangents) {
      geo.computeTangents();
      const t = geo.attributes.tangent, n = geo.attributes.normal;
      const tv = new THREE.Vector3(), nv = new THREE.Vector3();
      for (let i = 0; i < t.count; i++) {
        tv.set(t.getX(i), t.getY(i), t.getZ(i)); nv.fromBufferAttribute(n, i);
        tv.addScaledVector(nv, -tv.dot(nv));
        if (!(tv.lengthSq() > 1e-12)) { tv.set(1, 0, 0).addScaledVector(nv, -nv.x); if (tv.lengthSq() < 1e-6) tv.set(0, 1, 0).addScaledVector(nv, -nv.y); }
        tv.normalize();
        t.setXYZW(i, tv.x, tv.y, tv.z, t.getW(i) < 0 ? -1 : 1);
      }
    }
    const mesh = new THREE.SkinnedMesh(geo, mats.length === 1 ? mats[0] : mats);
    mesh.name = name;
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    mesh.updateMatrixWorld(true);
    mesh.bind(skeleton, new THREE.Matrix4());
    meshes[name] = mesh;
    return mesh;
  };
  make('Body', [body], [M.skin]);
  make('Eyeballs', [eyeParts.ball], [M.eyeball]);
  const shine = make('EyeShine', [eyeParts.shine], [M.shine]);
  shine.renderOrder = 2; shine.castShadow = false;
  const face = make('Face', [mouth], [M.mouth], { weld: false });
  face.renderOrder = 2; face.castShadow = false;
  if (lashes) {
    // unlit: the traced lash band already carries the reference's shading (lit, it read grey next to the reference's black)
    M.lashes = new THREE.MeshBasicMaterial({ name: 'EyeLashes', map: lashTex, transparent: true, alphaTest: 0.03, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
    const lm = make('EyeLashes', [lashes], [M.lashes], { weld: false });
    lm.renderOrder = 3; lm.castShadow = false;
  }
  const fl = make('FaceLines', [lines], [M.lines]);
  fl.renderOrder = 3; fl.castShadow = false;
  // no cast shadow: the reference face is lit without hard hair shadows (they drew grey patches on the forehead and temples)
  make('Hair', [hair], [M.hair]).castShadow = false;
  if (hasMetaJacket()) {
    // supplied tech jacket replaces the procedural blouson (which is still built: it occludes the projection bake)
    const parts = buildMetaJacket(boneIndex, skeleton);
    const geo = mergeGeometries(parts.map((m) => m.geometry), true);
    const mesh = new THREE.SkinnedMesh(geo, parts.map((m) => m.material));
    mesh.name = 'MetaJacket'; mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    group.add(mesh); mesh.updateMatrixWorld(true); mesh.bind(skeleton, new THREE.Matrix4());
    meshes.MetaJacket = mesh;
    parts.forEach((m, k) => { M['metaJacket' + k] = m.material; });
  } else {
    make('Jacket', [jk.torso, jk.sleeve, jk.zip], [M.jacket, M.sleeve, M.zipper], { tangents: true });
  }
  make('Pants', [pt.pants, pt.pockets, pt.tag], [M.pants, M.pocket, M.tag], { tangents: true });
  if (useModelShoes) {
    // supplied sneaker (RTFKT CREATOR ONE, CC-BY-4.0): all black, side logo purple
    const ds = THREE.DoubleSide;
    M.shoeSole = std({ name: 'Shoe_Sole', color: 0x0e0e11, roughness: 0.78, side: ds });
    M.shoeUpper = std({ name: 'Shoe_Upper', color: 0x16161a, roughness: 0.5, side: ds });
    M.shoeLace = std({ name: 'Shoe_Lace', color: 0x121215, roughness: 0.85, side: ds });
    M.shoeLogo = std({ name: 'Shoe_Logo', color: 0x8a2cff, emissive: 0x6a1ee0, emissiveIntensity: 0.9, roughness: 0.3, side: ds });
    const shoes = make('Shoes', [sh.sole, sh.upper, sh.lace, sh.logo], [M.shoeSole, M.shoeUpper, M.shoeLace, M.shoeLogo]);
    shoes.userData.credit = 'RTFKT CREATOR ONE by RTFKT Studios (https://sketchfab.com/3d-models/rtfkt-creator-one-9b8d69cfcd1b4addb770a4768bef6a6d), CC-BY-4.0; placed, mirrored and recoloured';
  } else {
    make('Shoes', [sh.sole, sh.upper, sh.mech, sh.glow, sh.lace, sh.plate, sh.bolt, sh.screen],
      [M.sole, M.upper, M.mech, M.glow, M.lace, M.plate, M.bolt, M.screen]);
  }

  splitGenesisWeights(Object.values(meshes), boneIndex, map);
  faceWeights(['Body', 'Face', 'FaceLines', 'EyeLashes'].map((k) => meshes[k]).filter(Boolean), boneIndex);
  const rigOut = { group, bones, map, meshes };
  buildExpressions(rigOut);
  let tris = 0;
  for (const m of Object.values(meshes)) tris += m.geometry.index.count / 3;
  console.log(`character built in ${(performance.now() - t0).toFixed(0)} ms, ${bones.length} bones, ${tris} tris`);
  return { group, armature, skeleton, bones, map, meshes, materials: M, tris };
}

// face rig: nearby Head / Jaw weight goes to the face bones (gaussian falloff, at most 85 % of it)
function faceWeights(meshes, boneIndex) {
  const G = map0GS();
  const rules = faceRigWeights().map((r) => ({ ...r, c: r.c.clone().multiplyScalar(G), r: r.r * G, bi: boneIndex[r.bone], fi: boneIndex[r.from] }));
  const v = new THREE.Vector3();
  for (const mesh of meshes) {
    const g = mesh.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const I = [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)], W = [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)];
      let ch = false;
      for (const fi of new Set(rules.map((r) => r.fi))) {
        const k = I.findIndex((x, q) => x === fi && W[q] > 0);
        if (k < 0) continue;
        const cand = rules.filter((r) => r.fi === fi).map((r) => ({ r, g: Math.exp(-v.distanceToSquared(r.c) / (r.r * r.r)) })).filter((o) => o.g > 0.02);
        if (!cand.length) continue;
        cand.sort((a, b) => b.g - a.g);
        const top = cand.slice(0, 2), tot = top.reduce((s, o) => s + o.g, 0), take = W[k] * Math.min(0.85, tot);
        W[k] -= take;
        for (const o of top) {
          let s = W.findIndex((w) => w === 0);
          if (s < 0) { let m = 0; for (let q = 1; q < 4; q++) if (W[q] < W[m]) m = q; s = m; W[s] = 0; }
          I[s] = o.r.bi; W[s] += take * o.g / tot;
        }
        ch = true;
      }
      if (!ch) continue;
      const t = W[0] + W[1] + W[2] + W[3];
      si.setXYZW(i, I[0], I[1], I[2], I[3]); sw.setXYZW(i, W[0] / t, W[1] / t, W[2] / t, W[3] / t);
    }
    si.needsUpdate = sw.needsUpdate = true;
  }
}
function map0GS() { return GLOBAL_SCALE; }

// Genesis 8 style weights: the extra bones (upper chest, upper neck, pelvis, limb twist bones) take over the part of
// their parent's weight that lies past them, so twisting a forearm or bending the upper chest deforms like the reference rig.
function splitGenesisWeights(meshes, boneIndex, map) {
  const P = (k) => map[k].userData.restWorldP;
  const sm = (e0, e1, x) => { const u = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return u * u * (3 - 2 * u); };
  const g = map.Hips.userData.restWorldP.y / 0.935;       // metres -> scaled units
  const rules = [
    ['Spine2', 'ChestUpper', (p) => sm(P('ChestUpper').y - 0.04 * g, P('ChestUpper').y + 0.04 * g, p.y)],
    ['Neck', 'NeckUpper', (p) => sm(P('NeckUpper').y - 0.02 * g, P('NeckUpper').y + 0.02 * g, p.y)],
    ['Hips', 'Pelvis', (p) => sm(P('Pelvis').y + 0.02 * g, P('Pelvis').y - 0.06 * g, p.y)],
  ];
  for (const S of ['Left', 'Right']) {
    for (const [a, tw, b] of [['Arm', 'ShldrTwist', 'ForeArm'], ['ForeArm', 'ForearmTwist', 'Hand'], ['UpLeg', 'ThighTwist', 'Leg']]) {
      const A = P(S + a), T = P(S + tw), B = P(S + b), d = B.clone().sub(A).normalize(), L = B.distanceTo(A);
      rules.push([S + a, S + tw, (p) => sm(-0.2 * L, 0.2 * L, p.clone().sub(T).dot(d))]);
    }
  }
  const v = new THREE.Vector3();
  for (const mesh of meshes) {
    const g2 = mesh.geometry, si = g2.attributes.skinIndex, sw = g2.attributes.skinWeight, pos = g2.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const I = [si.getX(i), si.getY(i), si.getZ(i), si.getW(i)], W = [sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)];
      let ch = false;
      for (const [from, to, fn] of rules) {
        const fi = boneIndex[from], ti = boneIndex[to];
        const k = I.findIndex((x, q) => x === fi && W[q] > 0);
        if (k < 0) continue;
        const t = fn(v); if (t <= 0) continue;
        const mv = W[k] * t; W[k] -= mv;
        let s = I.findIndex((x, q) => x === ti && W[q] > 0);
        if (s < 0) s = W.findIndex((w) => w === 0);
        if (s < 0) { let m = 0; for (let q = 1; q < 4; q++) if (W[q] < W[m]) m = q; s = m; W[s] = 0; }
        I[s] = ti; W[s] += mv; ch = true;
      }
      if (!ch) continue;
      const tot = W[0] + W[1] + W[2] + W[3];
      si.setXYZW(i, I[0], I[1], I[2], I[3]); sw.setXYZW(i, W[0] / tot, W[1] / tot, W[2] / tot, W[3] / tot);
    }
    si.needsUpdate = sw.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// Character from the supplied reference model (assets/ref): the mesh is used as-is (exact shape), the skeleton
// above is fitted onto it and the skin weights come from the offline rig pipeline (see README).
import { GLOBAL_SCALE } from './rig.js';
export async function loadRefCharacter(base = 'assets/ref/') {
  const t0 = performance.now();
  const [meta, buf] = await Promise.all([
    fetch(base + 'body.json').then((r) => r.json()),
    fetch(base + 'body.bin').then((r) => r.arrayBuffer()),
  ]);
  const texLoader = new THREE.TextureLoader();
  const [baseTex, mrTex] = await Promise.all(['basecolor.webp', 'mr.webp'].map((f) => texLoader.loadAsync(base + f)));
  baseTex.flipY = mrTex.flipY = false;
  baseTex.colorSpace = THREE.SRGBColorSpace;
  baseTex.anisotropy = mrTex.anisotropy = 8;

  // template (A-pose) rest frames, then the fitted skeleton with frames O * template
  const tmpl = buildSkeleton(boneDefs(hairBoneDefs()));
  const defs = boneDefs(hairBoneDefs());
  const O = {};
  for (const d of defs) {
    // Genesis extra bones are not in the reference data: they inherit the parent's offset and sit between its joints
    const q = meta.offsets[d.n];
    O[d.n] = q ? new THREE.Quaternion(q[0], q[1], q[2], q[3]) : (O[d.p] || new THREE.Quaternion()).clone();
    const p = meta.joints[d.n];
    const mid = { ShldrTwist: ['Arm', 'ForeArm'], ForearmTwist: ['ForeArm', 'Hand'], ThighTwist: ['UpLeg', 'Leg'] };
    const sk = /^(Left|Right)(ShldrTwist|ForearmTwist|ThighTwist)$/.exec(d.n);
    if (p) d.pos = new THREE.Vector3(p[0], p[1], p[2]).divideScalar(GLOBAL_SCALE);
    else if (sk) { const [a0, a1] = mid[sk[2]].map((x) => meta.joints[sk[1] + x]); d.pos = new THREE.Vector3((a0[0] + a1[0]) / 2, (a0[1] + a1[1]) / 2, (a0[2] + a1[2]) / 2).divideScalar(GLOBAL_SCALE); }
    // offsets were measured against the A-pose template; the template skeleton is now bound in the T-pose
    const A2T = ARM_CHAIN(d.n) ? armOffset(d.n).invert() : new THREE.Quaternion();
    d.forceQ = O[d.n].clone().multiply(A2T).multiply(tmpl.map[d.n].userData.restWorldQ);
  }
  const { bones, map, root } = buildSkeleton(defs);
  for (const b of bones) {
    const o = O[b.userData.key];
    if (1 - Math.abs(o.w) > 1e-7) b.userData.O = o;
  }
  const boneIndex = {};
  bones.forEach((b, i) => { boneIndex[b.userData.key] = i; });

  const part = (name, Ctor) => { const p = meta.parts[name]; return new Ctor(buf, p.offset, (name === 'index' ? meta.indexCount : meta.count * p.n)); };
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(part('position', Float32Array), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(part('normal', Int16Array), 3, true));
  geo.setAttribute('uv', new THREE.BufferAttribute(part('uv', Float32Array), 2));
  const si = part('skinIndex', Uint16Array);
  const remap = meta.keys.map((k) => boneIndex[k]);
  for (let i = 0; i < si.length; i++) si[i] = remap[si[i]];
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(part('skinWeight', Uint8Array), 4, true));
  geo.setIndex(new THREE.BufferAttribute(part('index', Uint32Array), 1));
  geo.computeBoundingSphere();

  const group = new THREE.Group(); group.name = 'Character';
  const armature = new THREE.Group(); armature.name = 'Armature';
  armature.add(root); group.add(armature);
  group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const mat = new THREE.MeshStandardMaterial({ name: 'Character', map: baseTex, metalnessMap: mrTex, roughnessMap: mrTex, metalness: 1.0, roughness: 1.0 });
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = 'Body';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  group.add(mesh);
  mesh.updateMatrixWorld(true);
  mesh.bind(skeleton, new THREE.Matrix4());
  const tris = meta.indexCount / 3;
  console.log(`reference character loaded in ${(performance.now() - t0).toFixed(0)} ms, ${bones.length} bones, ${tris} tris`);
  return { group, armature, skeleton, bones, map, meshes: { Body: mesh }, materials: { Character: mat }, tris, reference: true };
}
