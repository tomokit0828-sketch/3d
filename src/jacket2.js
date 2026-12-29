// Second jacket (the user's puffer): fitted, weighted and exported in Blender (blender/jacket2/build_jacket2.py ->
// assets/jacket2.glb, the CloneX armature + the skinned jacket). Here it is only loaded when first picked and its skin
// is re-pointed at the character's own bones by name, so it moves with the body. No geometry is made here.
import * as THREE from 'three';

export async function loadJacket2(rig, url = 'assets/jacket2.glb', name = 'Jacket2') {
  const [{ GLTFLoader }, { MeshoptDecoder: MOD }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('three/addons/libs/meshopt_decoder.module.js')]);
  const g = await new GLTFLoader().setMeshoptDecoder(MOD).loadAsync(url);
  g.scene.updateMatrixWorld(true);
  const out = new THREE.Group(); out.name = name;
  const meshes = []; g.scene.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
  for (const m of meshes) {
    const bones = m.skeleton.bones.map((b) => {
      const r = rig.group.getObjectByName(b.name);
      if (!r || !r.isBone) throw new Error(name + ' bone ' + b.name);
      return r;
    });
    const sm = new THREE.SkinnedMesh(m.geometry, m.material);
    sm.name = name + '_' + m.name;
    // the mesh keeps its place relative to the armature, as the body meshes of clonex.glb do in rig.group
    sm.matrixAutoUpdate = false; sm.matrix.copy(m.matrixWorld);
    sm.bind(new THREE.Skeleton(bones, m.skeleton.boneInverses.map((x) => x.clone())), m.bindMatrix.clone());
    for (const mat of [].concat(sm.material)) { mat.side = THREE.DoubleSide; }
    sm.castShadow = true; sm.receiveShadow = true; sm.frustumCulled = false;
    out.add(sm);
  }
  rig.group.add(out);
  return out;
}
