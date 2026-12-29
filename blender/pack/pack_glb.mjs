// Lossless meshopt compression of the exported GLBs (EXT_meshopt_compression, no quantisation: every vertex, weight,
// morph and animation value stays the Blender export's). Run after any Blender export that writes into assets/:
//   node blender/pack/pack_glb.mjs assets/x.glb [more.glb ...]     (in place; already-packed files are re-packed)
// The viewer's GLTFLoaders all carry the meshopt decoder. Blender 4.0 cannot import these; nothing in blender/ reads them.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import fs from 'fs';
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
for (const f of process.argv.slice(2)) {
  const before = fs.statSync(f).size, doc = await io.read(f);
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(f, doc);
  console.log(f, (before / 1e6).toFixed(2), '->', (fs.statSync(f).size / 1e6).toFixed(2), 'MB');
}
