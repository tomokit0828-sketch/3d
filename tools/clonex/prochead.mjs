import { Part } from '/home/user/character/src/builder.js';
import { buildHead, eyeBoneDefs } from '/home/user/character/src/head.js';
import { GLOBAL_SCALE } from '/home/user/character/src/rig.js';
const b = new Part('B'); buildHead(b);
const G = GLOBAL_SCALE; const e = eyeBoneDefs()[0].pos.clone().multiplyScalar(G);
const P = b.pos.map(p => [p.x*G, p.y*G, p.z*G]);
const out = { eye: [e.x, e.y, e.z], pts: [] };
// keep a subsample
for (let i = 0; i < P.length; i += 3) out.pts.push(P[i].map(v => +v.toFixed(5)));
require_fs();
function require_fs(){}
import('fs').then(fs => fs.writeFileSync('/tmp/claude-0/s/486377581251/scratchpad/prochead.json', JSON.stringify(out)));
console.log('eye', e, P.length);
