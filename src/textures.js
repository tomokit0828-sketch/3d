// Procedural canvas textures.
import * as THREE from 'three';
import { rng } from './util.js';
import { EYE_RECT, UPPER, LOWER, IRIS } from './eyeShape.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function tex(c, { srgb = true, repeat = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

// height field -> tangent-space normal map canvas
function normalCanvas(w, h, heightFn, strength = 2) {
  const H = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) H[y * w + x] = heightFn(x, y);
  const c = canvas(w, h), ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const xl = H[y * w + ((x - 1 + w) % w)], xr = H[y * w + ((x + 1) % w)];
    const yu = H[((y - 1 + h) % h) * w + x], yd = H[((y + 1) % h) * w + x];
    let nx = (xl - xr) * strength, ny = (yd - yu) * strength, nz = 1;
    const l = Math.hypot(nx, ny, nz);
    const i = (y * w + x) * 4;
    img.data[i] = (nx / l * 0.5 + 0.5) * 255;
    img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (nz / l * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// tileable value noise
function noise2(seed, size) {
  const r = rng(seed);
  const g = new Float32Array(size * size).map(() => r());
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    const s = (t) => t * t * (3 - 2 * t);
    const at = (a, b) => g[((b % size + size) % size) * size + ((a % size + size) % size)];
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * s(fx) + (c - a) * s(fy) + (a - b - c + d) * s(fx) * s(fy);
  };
}
function fabricHeight(seed, w, h) {
  const n1 = noise2(seed, 64), n2 = noise2(seed + 7, 128);
  return (x, y) => {
    // fine twill weave + soft cloth noise
    const weave = Math.sin((x + y) * 1.6) * 0.18 + Math.sin((x - y) * 1.6) * 0.06;
    return weave + n1(x / w * 64, y / h * 64) * 0.5 + n2(x / w * 128, y / h * 128) * 0.25;
  };
}

// ---------- Jacket -------------------------------------------------------
// Torso UV: front half u in [0,.5] (x from -0.25..0.25), back half [.5,1]; v = (y-0.88)/0.66
export const TORSO_UV = { x0: -0.25, xw: 0.5, y0: 0.88, yh: 0.66 };
export const HEM = { y0: 0.895, y1: 0.945 };

export function jacketTextures(patternImg) {
  const W = 2048, Hh = 1024;
  const c = canvas(W, Hh), ctx = c.getContext('2d');
  ctx.fillStyle = '#151519';
  ctx.fillRect(0, 0, W, Hh);
  // subtle tonal variation
  const r = rng(3);
  for (let i = 0; i < 4000; i++) {
    ctx.fillStyle = `rgba(255,255,255,${r() * 0.015})`;
    ctx.fillRect(r() * W, r() * Hh, 2 + r() * 6, 1 + r() * 3);
  }
  // pattern on the front panel only
  const toPx = (x, y) => [((x - TORSO_UV.x0) / TORSO_UV.xw) * 0.5 * W, (1 - (y - TORSO_UV.y0) / TORSO_UV.yh) * Hh];
  const [px0, py0] = toPx(-0.2, 1.425);
  const [px1, py1] = toPx(0.2, 1.055);
  if (patternImg) {
    // tint the white line-art violet -> magenta like the reference renders (black stays black)
    const pw = Math.round(px1 - px0), ph = Math.round(py1 - py0);
    const pc = canvas(pw, ph), pctx = pc.getContext('2d');
    pctx.drawImage(patternImg, 0, 0, pw, ph);
    pctx.globalCompositeOperation = 'multiply';
    const tg = pctx.createLinearGradient(0, 0, pw, ph);
    tg.addColorStop(0, '#d65cff'); tg.addColorStop(0.5, '#b040f0'); tg.addColorStop(1, '#ff5cd6');
    pctx.fillStyle = tg; pctx.fillRect(0, 0, pw, ph);
    pctx.globalCompositeOperation = 'destination-in';   // keep the original alpha
    pctx.drawImage(patternImg, 0, 0, pw, ph);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.filter = 'blur(6px)'; ctx.globalAlpha = 0.45;      // soft glow
    ctx.drawImage(pc, px0, py0, pw, ph);
    ctx.filter = 'none'; ctx.globalAlpha = 0.95;
    ctx.drawImage(pc, px0, py0, pw, ph);
    ctx.restore();
  }
  // seam lines (back yoke & side seams) - dark
  ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 3;
  const [, yy] = toPx(0, 1.30);
  ctx.beginPath(); ctx.moveTo(W * 0.5, yy); ctx.lineTo(W, yy); ctx.stroke();

  // normal map: fabric + ribs at hem
  const nW = 1024, nH = 512;
  const fab = fabricHeight(11, nW, nH);
  const [, hy0] = toPx(0, HEM.y1); const [, hy1] = toPx(0, HEM.y0);
  const ry0 = hy0 / Hh * nH, ry1 = hy1 / Hh * nH;
  const nc = normalCanvas(nW, nH, (x, y) => {
    let h = fab(x, y) * 0.35;
    if (y > ry0 && y < ry1) h = Math.abs(Math.sin(x * Math.PI / 3.2)) * 1.5 + fab(x, y) * 0.1;
    // seam groove near the yoke
    return h;
  }, 1.4);
  return { map: tex(c), normalMap: tex(nc, { srgb: false }) };
}

// sleeve UV: u around, v along arm (0 shoulder .. 1 cuff end)
export function sleeveTextures(cuffV0) {
  const c = canvas(512, 1024), ctx = c.getContext('2d');
  ctx.fillStyle = '#151519'; ctx.fillRect(0, 0, 512, 1024);
  const nW = 512, nH = 1024;
  const fab = fabricHeight(21, nW, nH);
  const cy = (1 - cuffV0) * nH;
  const nc = normalCanvas(nW, nH, (x, y) => {
    if (y > cy) return Math.abs(Math.sin(x * Math.PI / 6)) * 1.6 + fab(x, y) * 0.1;
    return fab(x, y) * 0.18;
  }, 1.4);
  return { map: tex(c), normalMap: tex(nc, { srgb: false }) };
}

export function pantsTextures() {
  const c = canvas(1024, 1024), ctx = c.getContext('2d');
  ctx.fillStyle = '#16161a'; ctx.fillRect(0, 0, 1024, 1024);
  const r = rng(5);
  for (let i = 0; i < 3000; i++) {
    ctx.fillStyle = `rgba(255,255,255,${r() * 0.012})`;
    ctx.fillRect(r() * 1024, r() * 1024, 1 + r() * 3, 3 + r() * 8);
  }
  // side seam (u = 0.25 outer) with stitching
  ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 3;
  for (const u of [0.25, 0.75]) { ctx.beginPath(); ctx.moveTo(u * 1024, 0); ctx.lineTo(u * 1024, 1024); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(80,80,90,0.5)'; ctx.lineWidth = 1.2; ctx.setLineDash([5, 4]);
  for (const u of [0.25, 0.75]) for (const d of [-7, 7]) { ctx.beginPath(); ctx.moveTo(u * 1024 + d, 0); ctx.lineTo(u * 1024 + d, 1024); ctx.stroke(); }
  const fab = fabricHeight(31, 512, 512);
  const nc = normalCanvas(512, 512, (x, y) => fab(x, y) * 0.4, 1.4);
  const n = tex(nc, { srgb: false, repeat: true });
  return { map: tex(c), normalMap: n };
}

// ---------- Hair -------------------------------------------------------------
export function hairNormal() {
  const n = noise2(9, 64);
  const nc = normalCanvas(256, 256, (x, y) => {
    const u = x / 256;
    return Math.sin(u * Math.PI * 2 * 9 + n(u * 16, y / 256 * 2) * 3) * 0.5 + n(u * 40, y / 256 * 4) * 0.4;
  }, 2.2);
  return tex(nc, { srgb: false, repeat: true });
}

// ---------- Face decals ------------------------------------------------------
// Eye texture in EYE_RECT space (see eyeShape.js). Lashes are 3D (head.js); this draws the eyeball.
// traced reference images (assets/trace, made by trace_eye.py); set before the character is built
let TRACE_IMG = null;
export function setTraceImages(imgs) { TRACE_IMG = imgs; }
export function lashTexture() {
  if (!TRACE_IMG || !TRACE_IMG.lash) return null;
  const t = new THREE.Texture(TRACE_IMG.lash); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.needsUpdate = true; return t;
}
export function eyeTexture({ ball = false, shine = false } = {}) {
  if (TRACE_IMG && TRACE_IMG.ball && (ball || shine)) {
    // the traced eye already carries iris, pupil, the lash shadow and the highlights: shine shell stays empty
    if (shine) { const c = canvas(4, 4); return tex(c); }
    const t = new THREE.Texture(TRACE_IMG.ball); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.needsUpdate = true; return t;
  }
  const R = EYE_RECT;
  const W = 640, H = Math.round(W * (R.y1 - R.y0) / (R.x1 - R.x0));
  const c = canvas(W, H), ctx = c.getContext('2d');
  const X = (x) => (x - R.x0) / (R.x1 - R.x0) * W;
  const Y = (y) => (R.y1 - y) / (R.y1 - R.y0) * H;
  const S = W / (R.x1 - R.x0);
  ctx.clearRect(0, 0, W, H);
  const lid = () => {
    ctx.beginPath();
    ctx.moveTo(X(UPPER[0][0]), Y(UPPER[0][1]));
    ctx.bezierCurveTo(X(UPPER[1][0]), Y(UPPER[1][1]), X(UPPER[2][0]), Y(UPPER[2][1]), X(UPPER[3][0]), Y(UPPER[3][1]));
    ctx.bezierCurveTo(X(LOWER[2][0]), Y(LOWER[2][1]), X(LOWER[1][0]), Y(LOWER[1][1]), X(LOWER[0][0]), Y(LOWER[0][1]));
    ctx.closePath();
  };
  const ix = X(IRIS.x), iy = Y(IRIS.y), irx = IRIS.rx * S, iry = IRIS.ry * S;
  ctx.save();
  if (!ball && !shine) { lid(); ctx.clip(); }
  if (shine) { drawShine(); ctx.restore(); return tex(c); }
  // sclera (slightly cool, shaded under the lid)
  const sg = ctx.createLinearGradient(0, Y(0.016), 0, Y(-0.015));
  sg.addColorStop(0, '#b9b3cc'); sg.addColorStop(0.4, '#eeecf4'); sg.addColorStop(1, '#ffffff');
  ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H);
  // iris
  const iris = () => { ctx.beginPath(); ctx.ellipse(ix, iy, irx, iry, 0, 0, Math.PI * 2); };
  iris();
  const ig = ctx.createLinearGradient(0, iy - iry, 0, iy + iry);
  ig.addColorStop(0, '#0d1813'); ig.addColorStop(0.28, '#20402f'); ig.addColorStop(0.58, '#4b9168'); ig.addColorStop(0.84, '#8ccfa2'); ig.addColorStop(1, '#bdeac9');   // reference: dark top under the lash, bright mint bottom
  ctx.fillStyle = ig; ctx.fill();
  ctx.save(); iris(); ctx.clip();
  const r = rng(4);
  for (let k = 0; k < 90; k++) {
    const a = r() * Math.PI * 2;
    ctx.strokeStyle = `rgba(${r() < 0.5 ? '15,35,28' : '200,235,215'},${0.06 + r() * 0.1})`;
    ctx.lineWidth = 1.5 + r() * 3;
    ctx.beginPath();
    ctx.moveTo(ix + Math.cos(a) * irx * 0.4, iy + Math.sin(a) * iry * 0.4);
    ctx.lineTo(ix + Math.cos(a) * irx, iy + Math.sin(a) * iry);
    ctx.stroke();
  }
  // inner glow ring at the bottom of the iris
  const gg = ctx.createRadialGradient(ix, iy + iry * 0.55, 0, ix, iy + iry * 0.55, irx * 0.9);
  gg.addColorStop(0, 'rgba(205,240,220,0.4)'); gg.addColorStop(1, 'rgba(205,240,220,0)');
  ctx.fillStyle = gg; ctx.fillRect(0, 0, W, H);
  ctx.restore();
  // pupil
  ctx.beginPath(); ctx.ellipse(ix, iy - iry * 0.02, irx * 0.30, iry * 0.38, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(10,20,18,0.55)'; ctx.fill();   // soft pupil: barely separate from the dark upper iris
  // iris rim
  iris(); ctx.lineWidth = W * 0.007; ctx.strokeStyle = 'rgba(5,20,11,0.8)'; ctx.stroke();
  if (ball) { ctx.restore(); return tex(c); }
  // shadow cast by the upper lid
  const shg = ctx.createLinearGradient(0, Y(0.019), 0, Y(-0.001));
  shg.addColorStop(0, 'rgba(20,8,16,0.92)'); shg.addColorStop(0.45, 'rgba(25,10,22,0.55)'); shg.addColorStop(1, 'rgba(30,10,30,0)');
  ctx.fillStyle = shg; ctx.fillRect(0, 0, W, H);
  drawShine();
  function drawShine() {
  // highlights
  ctx.fillStyle = 'rgba(255,255,255,0.97)';
  // reference: a large oval highlight upper left with a small round one just under it
  ctx.beginPath(); ctx.ellipse(ix - irx * 0.2, iy - iry * 0.42, irx * 0.24, iry * 0.2, -0.3, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(ix - irx * 0.12, iy - iry * 0.06, irx * 0.12, irx * 0.12, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(ix + irx * 0.45, iy + iry * 0.5, irx * 0.08, iry * 0.05, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath(); ctx.ellipse(ix + irx * 0.25, iy - iry * 0.55, irx * 0.09, iry * 0.06, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  // soft dark edge along the whole outline (blends into 3D lash ribbons)
  lid(); ctx.lineWidth = W * 0.012; ctx.strokeStyle = 'rgba(60,25,35,0.85)'; ctx.stroke();
  return tex(c);
}
export function browTexture() {
  const c = canvas(256, 64), ctx = c.getContext('2d');
  ctx.strokeStyle = '#7a2a35'; ctx.lineCap = 'round';
  ctx.lineWidth = 9;
  ctx.beginPath(); ctx.moveTo(20, 46); ctx.quadraticCurveTo(120, 8, 236, 30); ctx.stroke();
  return tex(c);
}

export const MOUTH_TRACE_SIZE = [0.031, 0.0115];   // unscaled head-local metres covered by assets/trace/mouth.webp
export function hasMouthTrace() { return !!(TRACE_IMG && TRACE_IMG.mouth); }
export function mouthTexture() {
  if (hasMouthTrace()) { const t = new THREE.Texture(TRACE_IMG.mouth); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.needsUpdate = true; return t; }
  const c = canvas(128, 64), ctx = c.getContext('2d');
  ctx.strokeStyle = 'rgba(150,70,80,0.9)'; ctx.lineCap = 'round'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(18, 30); ctx.quadraticCurveTo(64, 38, 110, 30); ctx.stroke();
  return tex(c);
}

// ---------- Shoes ------------------------------------------------------------
// Upper UV: u = 0 lateral bottom .. 0.5 top centre .. 1 medial bottom, v = 0 heel .. 1 toe
export function shoeUpperTextures() {
  const W = 1024, H = 1024;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const rc = canvas(W, H), rx = rc.getContext('2d'); // roughness (G channel)
  // textile base
  ctx.fillStyle = '#2a2a30'; ctx.fillRect(0, 0, W, H);
  rx.fillStyle = 'rgb(0,235,0)'; rx.fillRect(0, 0, W, H);
  const r = rng(8);
  for (let i = 0; i < 26000; i++) {
    const g = 30 + r() * 40;
    ctx.fillStyle = `rgba(${g},${g},${g + 6},0.5)`;
    ctx.fillRect(r() * W, r() * H, 1.5, 1.5);
  }
  // side mapping: z (0 heel..1 toe), h (0 bottom..1 top centre)
  const P = (side, z, h) => [side === 'L' ? h * 0.5 * W : (1 - h * 0.5) * W, (1 - z) * H];
  const poly = (side, pts) => {
    ctx.beginPath();
    pts.forEach(([z, h], i) => { const [x, y] = P(side, z, h); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.closePath();
  };
  const polyR = (side, pts) => {
    rx.beginPath();
    pts.forEach(([z, h], i) => { const [x, y] = P(side, z, h); i ? rx.lineTo(x, y) : rx.moveTo(x, y); });
    rx.closePath();
  };
  for (const side of ['L', 'M']) {
    // grid on the mid panel (behind the glow panel)
    ctx.save(); poly(side, [[0.2, 0.05], [0.72, 0.05], [0.66, 0.85], [0.25, 0.9]]); ctx.clip();
    ctx.strokeStyle = 'rgba(120,120,140,0.55)'; ctx.lineWidth = 1.6;
    for (let k = 0; k <= 24; k++) { const [x0, y0] = P(side, 0.15 + k * 0.025, 0); const [x1, y1] = P(side, 0.15 + k * 0.025, 1); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
    for (let k = 0; k <= 14; k++) { const [x0, y0] = P(side, 0, k / 14); const [x1, y1] = P(side, 1, k / 14); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
    ctx.restore();
    // leather overlays: toe cap, eyestay/front quarter, heel
    const leather = [
      [[0.66, 0.0], [1.0, 0.0], [1.0, 1.0], [0.78, 1.0], [0.72, 0.62], [0.62, 0.42]], // toe + vamp
      [[0.52, 0.88], [0.6, 0.62], [0.68, 0.6], [0.8, 1.0], [0.55, 1.0]],               // eyestay
      [[0.0, 0.0], [0.17, 0.0], [0.2, 0.55], [0.12, 1.0], [0.0, 1.0]],                 // heel
    ];
    for (const L of leather) {
      poly(side, L); ctx.fillStyle = '#141417'; ctx.fill();
      polyR(side, L); rx.fillStyle = 'rgb(0,140,0)'; rx.fill();
      poly(side, L); ctx.strokeStyle = '#9b9ba8'; ctx.lineWidth = 7; ctx.stroke(); // silver piping
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 2; ctx.stroke();
    }
    // perforations on the toe box
    ctx.fillStyle = '#050506';
    for (let a = 0; a < 6; a++) for (let b = 0; b < 5; b++) {
      const [x, y] = P(side, 0.84 + a * 0.022, 0.62 + b * 0.075 + (a % 2) * 0.035);
      ctx.beginPath(); ctx.arc(x, y, 3.2, 0, Math.PI * 2); ctx.fill();
    }
    // small embossed icons (circles) on quarter like the reference
    ctx.strokeStyle = 'rgba(150,150,165,0.6)'; ctx.lineWidth = 2;
    for (const [z, h] of [[0.62, 0.25], [0.24, 0.72]]) { const [x, y] = P(side, z, h); ctx.beginPath(); ctx.arc(x, y, 12, 0, Math.PI * 2); ctx.stroke(); }
    // lower recessed frame (where the glow panel sits) with notched bottom edge
    const frame = [];
    const z0 = 0.1, z1 = 0.62;
    for (let k = 0; k <= 10; k++) frame.push([z0 + (z1 - z0) * k / 10, 0.2 + ((k % 2) ? 0.0 : 0.05)]);
    frame.push([0.62, 0.42], [0.1, 0.42]);
    poly(side, frame); ctx.fillStyle = 'rgba(8,8,10,0.75)'; ctx.fill();
  }
  // top (tongue) area slightly different
  ctx.fillStyle = 'rgba(10,10,12,0.5)'; ctx.fillRect(0.47 * W, 0, 0.06 * W, H);
  return { map: tex(c), roughnessMap: tex(rc, { srgb: false }) };
}

export function solePlateTexture(text = 'RTFKT') {
  const c = canvas(512, 256), ctx = c.getContext('2d');
  ctx.fillStyle = '#2b2b31'; ctx.fillRect(0, 0, 512, 256);
  // bevel
  ctx.strokeStyle = '#3c3c44'; ctx.lineWidth = 10; ctx.strokeRect(8, 8, 496, 240);
  ctx.font = 'bold 86px "Arial Black", Arial, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#17171b'; ctx.fillText(text, 258, 152);
  ctx.fillStyle = '#4a4a54'; ctx.fillText(text, 254, 148);
  ctx.font = 'bold 22px Arial, sans-serif';
  ctx.fillStyle = '#4a4a54'; ctx.fillText('ENGINEERED BY', 256, 72);
  return tex(c);
}

export function boltTexture() {
  // embossed lightning icon used on midsole and heel
  const c = canvas(256, 256), ctx = c.getContext('2d');
  ctx.fillStyle = '#2b2b31'; ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#4c4c56'; ctx.lineWidth = 10; ctx.lineJoin = 'miter';
  ctx.beginPath(); ctx.moveTo(40, 150); ctx.lineTo(190, 70); ctx.lineTo(150, 128); ctx.lineTo(220, 110); ctx.lineTo(70, 200); ctx.lineTo(110, 140); ctx.closePath(); ctx.stroke();
  return tex(c);
}
