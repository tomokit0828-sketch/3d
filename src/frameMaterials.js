// AR-7 frame materials, authored in Blender (blender/mat/frame_render.py builds them as Principled BSDF and writes
// assets/tex/ar7_materials.json). Here the same table becomes MeshPhysicalMaterials with the same maps (rendered in
// Blender, assets/tex/*.webp), the same metre-scale box (triplanar) projection on each part's own coordinates, and the
// studio HDR (rendered in Blender, assets/env/studio.hdr) for reflections.
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export async function loadFrameMaterials(THREE, renderer, scene) {
  const spec = await (await fetch('assets/tex/ar7_materials.json')).json();
  const tl = new THREE.TextureLoader(), tex = {};
  const T = (n) => tex[n] || (tex[n] = (() => { const t = tl.load('assets/tex/' + n + '.webp'); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; return t; })());
  const hdr = await new HDRLoader().loadAsync('assets/env/studio.hdr'); hdr.mapping = THREE.EquirectangularReflectionMapping;
  const pm = new THREE.PMREMGenerator(renderer), envMap = pm.fromEquirectangular(hdr).texture;

  const mats = {};
  // upm: geometry units per metre (1 for the frame parts, which are in metres; the skinned body is not), shell: push the
  // surface this far (m) in along the normal after skinning (the muscle sheath sits under the skin)
  const make = (name, s, upm = 1, shell = 0) => {
    const m = new THREE.MeshPhysicalMaterial({
      name: 'AR7_' + name, color: new THREE.Color().setRGB(...s.base, THREE.LinearSRGBColorSpace), metalness: s.metal, roughness: s.rough,
      clearcoat: s.coat || 0, clearcoatRoughness: s.coat_rough || 0, anisotropy: s.aniso || 0, envMap, envMapIntensity: 0.42,
    });
    if (s.emit) { m.emissive = new THREE.Color().setRGB(...s.emit, THREE.LinearSRGBColorSpace); m.emissiveIntensity = s.emit_str * 0.22; }
    if (s.sss) m.sheen = s.sss, m.sheenRoughness = 0.6, m.sheenColor = new THREE.Color(0.9, 0.86, 0.8);
    const texs = s.tex || [], rough = texs.find((t) => t[2] === 'rough'), coatR = texs.find((t) => t[2] === 'coat_rough'), nrm = texs.find((t) => t[2] === 'normal'), alp = texs.find((t) => t[2] === 'alpha');
    if (alp) m.side = THREE.DoubleSide;
    const U = {};
    if (rough) { U.tR = { value: T(rough[0]) }; U.sR = { value: 1 / (rough[1] * upm) }; U.rR = { value: new THREE.Vector2(rough[3], rough[4]) }; }
    if (coatR) { U.tC = { value: T(coatR[0]) }; U.sC = { value: 1 / (coatR[1] * upm) }; U.rC = { value: new THREE.Vector2(coatR[3], coatR[4]) }; }
    if (nrm) { U.tN = { value: T(nrm[0]) }; U.sN = { value: 1 / (nrm[1] * upm) }; U.kN = { value: nrm[3] }; }
    if (alp) { U.tA = { value: T(alp[0]) }; U.sA = { value: 1 / (alp[1] * upm) }; }
    if (shell) U.uOff = { value: shell * upm };
    if (Object.keys(U).length || s.aniso) {
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, U);
        sh.vertexShader = 'varying vec3 vTP; varying vec3 vTN;\n' + (shell ? 'uniform float uOff;\n' : '') + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vTP = position; vTN = normal;')
          .replace('#include <skinning_vertex>', '#include <skinning_vertex>\n' + (shell ? ' transformed -= normalize(objectNormal) * uOff;' : ''));
        let f = 'varying vec3 vTP; varying vec3 vTN; uniform mat3 normalMatrix;\n' +
          (rough ? 'uniform sampler2D tR; uniform float sR; uniform vec2 rR;\n' : '') + (coatR ? 'uniform sampler2D tC; uniform float sC; uniform vec2 rC;\n' : '') + (nrm ? 'uniform sampler2D tN; uniform float sN; uniform float kN;\n' : '') + (alp ? 'uniform sampler2D tA; uniform float sA;\n' : '') +
          `vec3 triW(vec3 n){ vec3 w = pow(abs(n), vec3(4.0)); return w / (w.x + w.y + w.z); }
           float tri1(sampler2D t, vec3 p, vec3 n){ vec3 w = triW(n); return texture2D(t, p.zy).r * w.x + texture2D(t, p.xz).r * w.y + texture2D(t, p.xy).r * w.z; }\n` + sh.fragmentShader;
        // anisotropic metal without UVs (the parts are textured by box projection): three.js builds the tangent frame from
        // the UV derivatives, which are zero here, so the frame came out NaN and the bloom pass spread the NaN pixels over
        // the whole frame. The brushing direction is taken instead as the part's own Y axis (along its bone) projected
        // onto the surface, falling back to its X axis where the surface faces along Y.
        if (s.aniso) f = f.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace(
          /mat3 tbn = getTangentFrame\([^;]*;/, `vec3 aY = normalize(normalMatrix * vec3(0.0, 1.0, 0.0)), aX = normalize(normalMatrix * vec3(1.0, 0.0, 0.0));
            vec3 tAx = abs(dot(aY, normal)) < 0.95 ? aY : aX; vec3 tT = normalize(tAx - normal * dot(tAx, normal));
            mat3 tbn = mat3(tT, cross(normal, tT), normal);`));
        if (rough) f = f.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(rR.x, rR.y, tri1(tR, vTP * sR, normalize(vTN)));');
        if (nrm) f = f.replace('#include <normal_fragment_maps>', `
          { vec3 N0 = normalize(vTN), w = triW(N0), p = vTP * sN;
            vec3 a = texture2D(tN, p.zy).xyz * 2.0 - 1.0, b = texture2D(tN, p.xz).xyz * 2.0 - 1.0, c = texture2D(tN, p.xy).xyz * 2.0 - 1.0;
            a.xy *= kN; b.xy *= kN; c.xy *= kN;
            a = vec3(a.xy + N0.zy, abs(a.z) * N0.x); b = vec3(b.xy + N0.xz, abs(b.z) * N0.y); c = vec3(c.xy + N0.xy, abs(c.z) * N0.z);   // whiteout blend
            vec3 nO = normalize(a.zyx * w.x + b.xzy * w.y + c.xyz * w.z);
            normal = normalize(normalMatrix * nO); if (!gl_FrontFacing && false) normal = -normal; }`);
        if (coatR) f = f.replace('#include <lights_physical_fragment>', THREE.ShaderChunk.lights_physical_fragment.replace('material.clearcoatRoughness = clearcoatRoughness;', 'material.clearcoatRoughness = mix(rC.x, rC.y, tri1(tC, vTP * sC, normalize(vTN)));'));
        if (alp) f = f.replace('#include <alphatest_fragment>', 'if (tri1(tA, vTP * sA, normalize(vTN)) < 0.5) discard;');
        sh.fragmentShader = f;
      };
      m.customProgramCacheKey = () => 'ar7tri_' + name + (shell ? '_shell' : '');
    }
    return m;
  };
  for (const [name, s] of Object.entries(spec)) if (name !== 'SKIN') mats['AR7_' + name] = make(name, s);
  return { mats, envMap, hdr, apply(parts) { let n = 0; for (const root of parts) root.traverse((o) => { if (!o.isMesh || !o.material) return; const k = o.material.name;
      if (o.userData.upm && spec[k.replace('AR7_', '')]) { o.material = make(k.replace('AR7_', ''), spec[k.replace('AR7_', '')], o.userData.upm, o.isSkinnedMesh ? 0.003 : 0); n++; }
      else if (mats[k]) { o.material = mats[k]; n++; } }); return n; },
    setStudio(on, fallbackEnv) { scene.environment = on ? envMap : fallbackEnv; } };
}
