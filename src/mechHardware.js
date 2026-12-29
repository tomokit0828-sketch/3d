// 機能部品 (viewer only): the small hardware every working joint needs, built to one set of proportions.
//  - cbox: a box with its edges chamfered (a real machined or folded part never has a knife edge; the chamfer also
//    catches the light and takes the edge wear of mechWear.js).
//  - clevisEnd: the end of a cylinder: the eye on the cylinder, a pin through it, a retaining ring (circlip) in a groove
//    at each end of the pin, and on the fixed side a fork of two cheek plates the pin runs through. A rod end has a
//    spherical bearing in its eye so the ram can take a little misalignment.
//  - port: a hydraulic port on a barrel: a boss, a hex fitting and a short hose tail.
//  - boltCircle: hex-head bolts on a pitch circle, as one merged mesh.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const boxCache = new Map();
// chamfered box; reported to the checker as a box (its oriented box is the same)
export function cbox(w, h, d) {
  const k = `${w.toPrecision(4)}|${h.toPrecision(4)}|${d.toPrecision(4)}`;
  let g = boxCache.get(k);
  if (!g) {
    g = new RoundedBoxGeometry(w, h, d, 1, Math.min(w, h, d) * 0.16);
    g.type = 'BoxGeometry'; g.parameters = { width: w, height: h, depth: d };
    g.computeBoundingBox(); g.computeBoundingSphere();
    boxCache.set(k, g);
  }
  return g;
}

const tagBox = (g) => { g.type = 'BoxGeometry'; return g; };
// unit parts, sized for a barrel of radius 1 (scale the group by the real radius)
let U = null;
function unit() {
  if (U) return U;
  const rotX = (g) => g.rotateZ(Math.PI / 2);   // Y axis -> X axis
  U = {
    eye: new THREE.TorusGeometry(0.72, 0.28, 10, 24).rotateY(Math.PI / 2),
    pin: rotX(new THREE.CylinderGeometry(0.3, 0.3, 2.5, 14)),
    pinHead: rotX(new THREE.CylinderGeometry(0.46, 0.46, 0.14, 6)),
    clip: new THREE.TorusGeometry(0.33, 0.06, 5, 16).rotateY(Math.PI / 2),
    ball: new THREE.SphereGeometry(0.46, 16, 10),
    cheek: tagBox(cbox(0.18, 1.3, 1.3).clone().translate(0, -0.15, 0)),
    yoke: tagBox(cbox(1.4, 0.26, 1.3).clone().translate(0, -0.75, 0)),
    boss: new THREE.CylinderGeometry(0.34, 0.34, 0.3, 12).translate(0, 0.15, 0),
    hex: new THREE.CylinderGeometry(0.3, 0.3, 0.28, 6).translate(0, 0.44, 0),
    tail: new THREE.CylinderGeometry(0.17, 0.17, 0.5, 8).translate(0, 0.8, 0),
  };
  return U;
}
const mk = (g, m, name) => { const o = new THREE.Mesh(g, m); o.name = name; return o; };
// the end of a ram at its pin: local Y along the ram, X along the pin. fork: the cheek plates of the fixed side.
export function clevisEnd(M, opt = {}) {
  const u = unit(), g = new THREE.Group(); g.name = 'clevis';
  g.add(mk(u.eye, M.brushed || M.body, 'eye'));
  g.add(mk(u.pin, M.chrome || M.rod, 'pin'));
  const hd = mk(u.pinHead, M.gun || M.body, 'pinHead'); hd.position.x = 1.25; g.add(hd);
  const clip = mk(u.clip, M.chrome || M.rod, 'circlip'); clip.position.x = -1.08; g.add(clip);   // head on one side, a circlip in a groove on the other
  if (opt.ball) g.add(mk(u.ball, M.chrome || M.rod, 'sphericalBearing'));
  if (opt.fork) {
    for (const s of [-1, 1]) { const c = mk(u.cheek, M.gun || M.body, 'forkCheek'); c.position.x = s * 0.62; g.add(c); }
    g.add(mk(u.yoke, M.gun || M.body, 'forkYoke'));
  }
  return g;
}
// a hydraulic port pointing along local +Y, standing on a barrel surface at y = 0
export function port(M) {
  const u = unit(), g = new THREE.Group(); g.name = 'port';
  g.add(mk(u.boss, M.gun || M.body, 'portBoss'), mk(u.hex, M.brushed || M.ring || M.body, 'portHex'), mk(u.tail, M.rubber || M.body, 'hoseTail'));
  return g;
}
// basis from the pin axis and the ram axis
const _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _z = new THREE.Vector3();
export function orientEnd(o, dir, pin) {
  _x.copy(pin).addScaledVector(dir, -pin.dot(dir));
  if (_x.lengthSq() < 1e-10) _x.set(1, 0, 0).addScaledVector(dir, -dir.x);
  if (_x.lengthSq() < 1e-10) _x.set(0, 0, 1);
  _x.normalize(); _z.crossVectors(_x, dir);
  o.quaternion.setFromRotationMatrix(_m.makeBasis(_x, dir, _z));
}
// hex bolt heads with washers round a circle in the XZ plane at height y, facing +Y
export function boltCircle(R, n, rb, y = 0, phase = 0) {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const a = phase + i / n * Math.PI * 2, x = Math.cos(a) * R, z = Math.sin(a) * R;
    parts.push(new THREE.CylinderGeometry(rb * 1.35, rb * 1.35, rb * 0.25, 12).translate(x, y + rb * 0.125, z));
    parts.push(new THREE.CylinderGeometry(rb, rb, rb * 0.7, 6).rotateY(a).translate(x, y + rb * 0.6, z));
  }
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  g.type = 'BufferGeometry';
  return g;
}
