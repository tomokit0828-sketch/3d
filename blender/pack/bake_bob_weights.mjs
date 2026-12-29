// Stores the bob's hair-bone skin weights in assets/ar7_bob.glb (JOINTS_0 / WEIGHTS_0 + extras.ar7_skin_sig) and the
// list of foot vertices hidden inside the shoes in assets/shoe_hide.json, so the viewer does not recompute them on
// every load (about 6 s on a laptop). Both are the viewer's own results, read from a load with ?bakeskin.
// Run after re-exporting the bob or changing the hair skeleton / shoes:  node blender/pack/bake_bob_weights.mjs
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)('playwright');   // the machine's global Playwright (NODE_PATH)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.css': 'text/css' };
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
await page.route('http://app.local/**', (r) => { const u = new URL(r.request().url()); let f = path.join(ROOT, decodeURIComponent(u.pathname));
  if (u.pathname.endsWith('/shoe_hide.json')) return r.fulfill({ status: 404, body: '' });   // force the computation
  if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: '' }); r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': T[path.extname(f)] || 'application/octet-stream' } }); });
// a bob without stored weights is served so the viewer computes them
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const bobPath = path.join(ROOT, 'assets/ar7_bob.glb'), doc = await io.read(bobPath);
const prims = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives());
const plain = await io.read(bobPath); for (const p of plain.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) { for (const a of ['JOINTS_0', 'WEIGHTS_0']) if (p.getAttribute(a)) p.setAttribute(a, null); }
const plainBytes = await io.writeBinary(plain);
await page.route('http://app.local/assets/ar7_bob.glb', (r) => r.fulfill({ status: 200, body: Buffer.from(plainBytes), headers: { 'content-type': 'model/gltf-binary' } }));
await page.goto('http://app.local/index.html');
await page.waitForFunction(() => window.__bobSkin && window.__shoeHideIdx, null, { timeout: 300000 });
const R = await page.evaluate(() => ({ SI: Array.from(window.__bobSkin.SI), SW: Array.from(window.__bobSkin.SW), sig: window.__hairSig, shoe: window.__shoeHideIdx }));
await browser.close();
const prim = prims[0], n = prim.getAttribute('POSITION').getCount();
if (R.SI.length !== n * 4) throw new Error(`weights for ${R.SI.length / 4} vertices, bob has ${n}`);
const buf = doc.getRoot().listBuffers()[0];
prim.setAttribute('JOINTS_0', doc.createAccessor('joints').setType('VEC4').setArray(new Uint16Array(R.SI)).setBuffer(buf));
prim.setAttribute('WEIGHTS_0', doc.createAccessor('weights').setType('VEC4').setArray(new Float32Array(R.SW)).setBuffer(buf));
for (const node of doc.getRoot().listNodes()) if (node.getMesh()) node.setExtras({ ...node.getExtras(), ar7_skin_sig: R.sig });
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(bobPath, doc);
fs.writeFileSync(path.join(ROOT, 'assets/shoe_hide.json'), JSON.stringify(R.shoe));
console.log('bob weights stored:', n, 'verts, sig', R.sig, '| shoe hide:', R.shoe.idx.length, 'of', R.shoe.nBody);
