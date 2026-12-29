// Supplied tech jacket (assets/jacket_meta.json): the GLB was refitted offline (scratchpad fitjk.py) to this
// character's rest pose: torso scaled onto the chest, T-pose sleeves lowered to the A-pose and lengthened to the
// wrists, skin weights by bone name (extras.bones). Here it only becomes a SkinnedMesh on the shared skeleton.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder as MOD } from 'three/addons/libs/meshopt_decoder.module.js';   // assets are stored meshopt-compressed (lossless)

let GLTF = null;
export async function loadMetaJacket(url = 'assets/jacket_meta.json') {
  const txt = await (await fetch(url)).text();
  GLTF = await new GLTFLoader().setMeshoptDecoder(MOD).parseAsync(txt, '');
  return GLTF;
}
export const hasMetaJacket = () => !!GLTF;

export function buildMetaJacket(boneIndex, skeleton) {
  const names = GLTF.parser.json.extras.bones;
  const remap = names.map((n) => { const i = boneIndex[n]; if (i === undefined) throw new Error(`jacket bone ${n}`); return i; });
  const out = [];
  GLTF.scene.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone();
    const si = g.attributes.skinIndex;
    const arr = new Uint16Array(si.count * 4);
    for (let i = 0; i < si.count * 4; i++) arr[i] = remap[si.array[i]];
    g.setAttribute('skinIndex', new THREE.BufferAttribute(arr, 4));
    const m = o.material;
    if (m.transparent) {   // decals / grid overlay / necklace: drawn after the opaque shell
      m.depthWrite = m.name === 'blinn6SG' ? false : true;
      if (m.name !== 'blinn6SG') { m.alphaTest = 0.08; }
    }
    m.side = THREE.DoubleSide;
    const mesh = new THREE.SkinnedMesh(g, m);
    mesh.name = 'MetaJacket';
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
    mesh.renderOrder = m.transparent ? 1 : 0;
    out.push(mesh);
  });
  return out;
}
