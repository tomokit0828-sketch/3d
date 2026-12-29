// Equip screen: EQUIP / GALLERY / OVERVIEW tabs on the left, the picked item's card on the right, and the camera
// moving to the body part of the category. It drives the original controls (still in the SETTINGS drawer) by
// setting their values and firing their events, so every behaviour stays in main.js.
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));
const setCheck = (id, v) => { const el = $(id); if (!el || el.disabled || el.checked === v) return; el.checked = v; fire(el, 'change'); };
const setSel = (id, v) => { const el = $(id); if (!el || el.value === v) return; el.value = v; fire(el, 'change'); };
const clothed = () => setCheck('nakedOn', false);
const M = () => window.mech;

// camera framings per body part: [camera position], [target]
const FOCUS = {
  full: [[0.8, 1.05, 3.9], [0, 0.86, 0]],
  torso: [[0.6, 1.32, 2.2], [0, 1.18, 0]],
  legs: [[0.6, 0.72, 2.05], [0, 0.58, 0]],
  feet: [[0.55, 0.32, 1.05], [0, 0.1, 0]],
  head: [[0.4, 1.6, 1.35], [0, 1.5, 0]],
  neck: [[0.42, 1.45, 1.25], [0, 1.4, 0]],
};

const ICON = {
  outer: '<path d="M8 3l4 2 4-2 4 4-2.5 3-1.5-1v12H6V9l-1.5 1L2 7z"/><path d="M12 5v15"/>',
  tops: '<path d="M8 3c1 1.6 2.3 2.4 4 2.4S15 4.6 16 3l5 3-2 4-2-1v12H7V9l-2 1-2-4z"/>',
  pants: '<path d="M6 3h12l1 18h-5l-2-11-2 11H5z"/><path d="M6 6h12"/>',
  shoes: '<path d="M3 15c0-2 1-5 2-7l4 2 3-1c2 3 5 4 9 5v3H3z"/><path d="M3 18h18"/>',
  hair: '<path d="M4 16c0-7 3-12 8-12s8 5 8 12c-1 2-2 3-3 3V11c-2 1-6 1-10 0v8c-1 0-2-1-3-3z"/>',
  acc: '<circle cx="12" cy="13" r="6"/><path d="M8 4l4 3 4-3"/>',
  skin: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.5 3.6-7 8-7s8 2.5 8 7"/>',
  ride: '<path d="M3 13.5c0-1 .8-1.5 2-1.5h14c1.2 0 2 .5 2 1.5S20.2 15 19 15H5c-1.2 0-2-.5-2-1.5z"/><path d="M7 15v2M17 15v2M5 19h3M16 19h3"/><circle cx="12" cy="7" r="2.5"/>',
  weapon: '<path d="M2 8h17l1.5-1.5H22V11h-9l-1 2h-2.5L8 18H4.5l2-6H2z"/><path d="M9.5 13l1 2"/>',
  mech: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
};

const HAIR = { base: ['CLASSIC BOB', 'Classic bob'], short: ['SHORT BOB', 'Short bob'], long: ['LONG BOB', 'Long bob, shoulder length'], flipout: ['FLIP-OUT BOB', 'Flip-out bob'],
  curlin: ['CURL-IN BOB', 'Curl-in bob'], heavy: ['HEAVY FRINGE', 'Bob with heavy fringe'], black: ['BLACK STRAIGHT', 'Black straight bob'], silver: ['SILVER LAVENDER', 'Silver to lavender bob'] };
const TEE = { none: ['PLAIN TEE', 'Plain T-shirt', 'common'], void: ['LOGO TEE', 'T-shirt with logo print', 'uncommon'], ring: ['EMBLEM TEE', 'T-shirt with circle emblem', 'uncommon'],
  ref: ['SHEET PATTERN TEE', 'T-shirt with the reference sheet chest print', 'rare'], hawaiian: ['HAWAIIAN TEE', 'All-over Hawaiian print T-shirt', 'legendary'] };

const teeOn = () => !$('nakedOn').checked && !$('jacketOn').checked && !$('vestOn').checked && !$('jacket2On').checked;
const wearTee = (print) => { clothed(); setSel('teePrint', print); setCheck('vestOn', false); setCheck('jacketOn', false); setCheck('jacket2On', false); setCheck('teeOn', true); };
const teeOpts = [
  ['color', 'teeColor', 'Fabric colour'],
  ['range', 'teeScale', 'Print size'],
];
// mech parts are hidden under clothes: take the jacket off and wear the T-shirt
const forMech = () => { clothed(); setCheck('vestOn', false); setCheck('jacketOn', false); setCheck('jacket2On', false); setCheck('teeOn', true); };

const ITEMS = [
  { id: 'jacket', cat: 'outer', en: 'ZIP-UP SHELL JACKET', jp: 'Hooded zip-up jacket', tier: 'rare', src: 'BUNDLED ASSET',
    desc: 'A black hooded zip-up. The sleeves are skinned to the arm bones so they do not cut into the body when the arms move. The hood goes on over the hair.',
    on: () => !$('nakedOn').checked && $('jacketOn').checked, equip: () => { clothed(); setCheck('jacketOn', true); } },
  { id: 'jacket2', cat: 'outer', en: 'QUILTED PUFFER JACKET', jp: 'Down puffer jacket', tier: 'rare', src: 'BUNDLED ASSET',
    desc: 'A quilted blue down jacket with a funnel collar. Fitted and skinned in Blender to the arms at rest; the lining is dark so the underarm reads as shade.',
    on: () => !$('nakedOn').checked && $('jacket2On').checked, equip: () => { clothed(); setCheck('jacket2On', true); } },
  { id: 'vest', cat: 'outer', en: 'PATTERN VEST', jp: 'Vest rebuilt from the pattern', tier: 'uncommon', src: 'FROM THE PATTERN',
    desc: 'A vest shaped from the sewing pattern left in the texture. Worn with the jacket off.',
    on: () => !$('nakedOn').checked && $('vestOn').checked, equip: () => { clothed(); setCheck('vestOn', true); }, ok: () => !$('vestOn').disabled || $('vestOn').checked },
  { id: 'noOuter', cat: 'outer', en: 'NO OUTER', jp: 'T-shirt only', tier: 'common', src: 'ORIGINAL',
    desc: 'Take off the outerwear and wear just the T-shirt. Pick the print under TOPS.', on: teeOn, equip: () => wearTee($('teePrint').value) },
  ...Object.entries(TEE).map(([k, [en, jp, tier]]) => ({ id: 'tee_' + k, cat: 'tops', en, jp, tier, src: 'ORIGINAL', opts: teeOpts,
    desc: `${jp}. Change the colour and print size below. Wearing it takes off the outerwear.`,
    on: () => teeOn() && $('teePrint').value === k, equip: () => wearTee(k) })),
  { id: 'tee_file', cat: 'tops', en: 'CUSTOM PRINT', jp: 'Print any image', tier: 'legendary', src: 'YOUR IMAGE', opts: teeOpts, thumb: 'tee_none',
    desc: 'Choose an image file and it is printed on the chest.',
    on: () => teeOn() && $('teePrint').value === 'file', equip: () => { wearTee('none'); $('teeFile').click(); } },
  { id: 'cargo', cat: 'pants', en: 'WIDE CARGO PANTS', jp: 'Wide cargo pants', tier: 'uncommon', src: 'ORIGINAL',
    desc: 'Loose-fit cargo pants. The cloth moves out of the way as the knees bend.',
    on: () => !$('nakedOn').checked && !$('pants2On').checked, equip: () => { clothed(); setCheck('pants2On', false); } },
  { id: 'pants2', cat: 'pants', en: 'BELTED CARGO PANTS', jp: 'Cargo pants with webbing belt', tier: 'rare', src: 'BUNDLED ASSET', thumb: 'cargo',
    desc: 'Black cargo pants with zipped thigh pockets, a webbing belt and a carabiner. Fitted and skinned to the legs in Blender.',
    on: () => !$('nakedOn').checked && $('pants2On').checked, equip: () => { clothed(); setCheck('pants2On', true); } },
  { id: 'sneakers', cat: 'shoes', en: 'CREATOR SNEAKERS', jp: 'Sneakers with glowing soles', tier: 'legendary', src: 'CC BY 4.0',
    desc: 'RTFKT CREATOR ONE (RTFKT Studios, CC BY 4.0), placed and recoloured. The feet are hidden inside so they never poke through.',
    on: () => !$('nakedOn').checked, equip: clothed },
  ...Object.entries(HAIR).map(([k, [en, jp]]) => ({ id: 'hair_' + k, cat: 'hair', en, jp, tier: k === 'base' ? 'legendary' : k === 'silver' ? 'rare' : 'uncommon', src: 'ORIGINAL',
    desc: `${jp}. Built from hair cards lock by lock; it swings with the head.`,
    opts: [['color', 'hsRoot', 'Root colour'], ['color', 'hsTip', 'Tip colour'], ['range', 'hsHem', 'Length'], ['range', 'hsVol', 'Volume']],
    on: () => $('hairStyle').value === 'bob' && $('hsPreset').value === k, equip: () => { setSel('hairStyle', 'bob'); setSel('hsPreset', k); } })),
  { id: 'hair_shapeup', cat: 'hair', en: 'SHAPE UP', jp: 'Bundled short hair', tier: 'common', src: 'BUNDLED ASSET',
    desc: 'The short hair that came with the model.', on: () => $('hairStyle').value === 'shapeup', equip: () => setSel('hairStyle', 'shapeup'), ok: () => !$('hairStyle').disabled },
  { id: 'mask', cat: 'acc', en: 'SAFETY MASK', jp: 'Safety mask', tier: 'rare', src: 'FROM VERTEX DATA', toggle: true, focus: 'head',
    desc: 'A mask restored from leftover vertex data. Press again to take it off.',
    on: () => $('maskOn').checked && !$('nakedOn').checked, equip: (on) => { clothed(); setCheck('maskOn', !on); }, ok: () => !$('maskOn').disabled },
  { id: 'chain', cat: 'acc', en: 'GOLD CHAIN', jp: 'Gold chain', tier: 'legendary', src: 'BUNDLED ASSET', toggle: true,
    desc: 'A gold chain at the neck. Press again to take it off.',
    on: () => $('chainOn').checked && !$('nakedOn').checked, equip: (on) => { clothed(); setCheck('chainOn', !on); }, ok: () => !$('chainOn').disabled },
  { id: 'skin_human', cat: 'skin', focus: 'head', en: 'HUMAN', jp: 'Human skin', tier: 'common', src: 'ORIGINAL', desc: 'The original skin texture.',
    on: () => $('skinSel').value === 'human', equip: () => setSel('skinSel', 'human') },
  { id: 'skin_robot', cat: 'skin', focus: 'head', en: 'ROBOT', jp: 'Robot skin', tier: 'rare', src: 'BUNDLED TEXTURE', desc: 'Swaps in the unused robot texture that came with the model.',
    on: () => $('skinSel').value === 'robot', equip: () => setSel('skinSel', 'robot') },
  { id: 'bare', cat: 'skin', en: 'BARE FRAME', jp: 'Bare body', tier: 'uncommon', src: 'ORIGINAL', toggle: true,
    desc: 'The body with all clothes, shoes and accessories removed. Press again to dress.', on: () => $('nakedOn').checked, equip: (on) => setCheck('nakedOn', !on) },
  ...[['carbine', 'SCHRÖDINGER', 'Compact carbine with a working action', 'legendary', 'Shouldered rifle hold: the stock in the shoulder pocket, the sight brought to the eye, the support hand on the fore-end.'],
    ['rifle', 'RIFLE', 'Rifle', 'rare', 'Shouldered rifle hold: the stock in the shoulder pocket, the sight brought to the eye, the support hand on the fore-end.'],
    ['handgun', 'HANDGUN', 'Charge handgun', 'uncommon', 'Two-handed Isosceles hold: both arms pushed out, the sights on the eye line, the support hand wrapped over the firing hand.'],
    ['launcher', 'LAUNCHER', 'Heavy launcher, one hand', 'rare', 'Carried in the right hand alone on the rear grip, at hip height; the left arm hangs free.']]
    .map(([k, en, jp, tier, desc]) => ({ id: 'gun_' + k, cat: 'weapon', en, jp, tier, src: 'BLENDER', toggle: true, view: [[0.9, 1.3, 1.9], [0, 1.12, 0.25]],
      desc: desc + ' The hands are fitted to the gun when it is equipped (a few seconds).',
      opts: [['button', 'gunFire', 'FIRE'], ['check', 'gunAuto', 'Full auto'], ['check', 'gunXray', 'See-through body']],
      on: () => $('gunSel').value === k && !!window.__gun && window.__gun.root.visible,
      equip: (on) => { if (on) { window.setPreset('stand'); return; } setCheck('gunProp', true); setSel('gunSel', k); window.setPreset('gun'); } })),
  { id: 'ride_hoverboard', cat: 'ride', en: 'HOVERBOARD', jp: 'Hoverboard', tier: 'legendary', src: 'BLENDER', toggle: true, focus: 'full',
    desc: 'Rides the board sideways, left foot to the nose, knees bent. HOVER floats in place; RIDE plays the whole Blender run: kick-offs, turbine boost, right and left carves, a hard stop. The body follows the board\'s bob and lean. 15 tricks, hardest first: double cork 1080, double backflip, double barrel roll, backflip 360, front and back flips, barrel roll, 720, 360 flip, impossible, kick- and heelflip, 360 spin, 360 shove-it, ollie. Pick one and press DO TRICK.',
    opts: [['button', 'hbIdle', 'HOVER'], ['button', 'hbCourse', 'RIDE'], ['select', 'hbTrick', 'Trick (hardest first)'], ['button', 'hbGo', 'DO TRICK'], ['check', 'hbFollow', 'Camera follows']],
    on: () => !!window.hover && !!window.hover.mode,
    equip: (on) => { if (on) window.hover.stop(); else window.hover.start('idle'); } },
  { id: 'mech_all', cat: 'mech', en: 'FULL DEPLOY', jp: 'Full-body deploy', tier: 'legendary', src: 'ORIGINAL', toggle: true, opts: [['check', 'mechDark', 'Dark mode'], ['color', 'mechGlow', 'Glow colour']],
    desc: 'The skin panels split open, the face cover lifts, the leg shells and lumbar vents open, and the back thrusters and arm cannon come out. Each stage waits for the one before. Press again to stow.',
    on: () => M() && M().deploy > 0.5, equip: () => { forMech(); $('dpToggle').click(); } },
  { id: 'mech_face', cat: 'mech', en: 'FACE COVER', jp: 'Face cover', tier: 'rare', src: 'ORIGINAL', toggle: true, focus: 'head', opts: [['check', 'mechDark', 'Dark mode']],
    desc: 'The face cover flips up on its forehead hinge to reveal the machine face built in underneath.',
    on: () => M() && M().faceCrack > 0.5, equip: () => { const v = M().faceCrack, to = v > 0.5 ? 0 : 1; window.__fcTo = to; $('fcPlay').click(); } },
  { id: 'mech_back', cat: 'mech', en: 'BACK THRUSTERS', jp: 'Back thrusters', tier: 'rare', src: 'ORIGINAL', toggle: true, view: [[-0.9, 1.35, -2.3], [0, 1.15, 0]], opts: [['check', 'mechDark', 'Dark mode']],
    desc: 'Doors split at the spine open on hydraulic arms, and two thrusters slide out along guides and glow blue.',
    on: () => M() && M().back > 0.5, equip: () => { forMech(); $('backPlay').click(); } },
  { id: 'mech_cannon', cat: 'mech', en: 'ARM CANNON', jp: 'Arm cannon', tier: 'legendary', src: 'ORIGINAL', toggle: true, view: [[1.2, 1.25, 1.9], [0, 1.05, 0]], opts: [['check', 'mechDark', 'Dark mode']],
    desc: 'The forearm covers fold back, the wrist folds up, and the barrel extends from the open section.',
    on: () => M() && M().cannon > 0.5, equip: () => { forMech(); $('cannonPlay').click(); } },
  { id: 'mech_legs', cat: 'mech', en: 'LEG ACTUATORS', jp: 'Leg shells', tier: 'rare', src: 'ORIGINAL', toggle: true, view: [[-1.6, 0.75, -3.6], [0, 0.6, 0]], opts: [['check', 'mechDark', 'Dark mode']],
    desc: 'The calf shells part down the middle and swing out, the thigh plates lift and turn on their hubs, and the lumbar vents lift with their louvres fanning open. The cylinders inside work the ankles and knees.',
    on: () => M() && M().legs > 0.5, equip: () => { forMech(); const m = M(); if (!m) return; const to = m.legs > 0.5 ? 0 : 1, f0 = m.legs, t0 = performance.now();
      const step = () => { const k = Math.min(1, (performance.now() - t0) / 2200), v = f0 + (to - f0) * k; m.setLegs(v); m.setVents(Math.max(0, Math.min(1, v * 1.25 - 0.25))); if (k < 1) requestAnimationFrame(step); }; step(); } },
  { id: 'mech_endo', cat: 'mech', en: 'ENDOSKELETON', jp: 'Endoskeleton only', tier: 'legendary', src: 'BLENDER', toggle: true, focus: 'full',
    opts: [['range', 'endoExplode', 'Exploded view']],
    desc: 'Hides the skin, clothes and hair and shows the internal frame alone. Drag the slider to pull the parts apart. Press again to put the body back.',
    on: () => !!window.__endoOn, equip: (on) => { window.setEndo(!on); if (on) window.setExplode(0); } },
  { id: 'mech_arm', cat: 'mech', en: 'ARM BREAKDOWN', jp: 'Arm breakdown', tier: 'uncommon', src: 'ORIGINAL', view: [[1.2, 1.25, 1.9], [0, 1.05, 0]],
    desc: 'The arm skin breaks into floating shards, the core and arms inside open, then it all goes back (play only).',
    on: () => false, equip: () => { forMech(); $('armPlay').click(); } },
];
const CATS = [
  { k: 'outer', en: 'JACKETS / HOODIES', jp: 'Outerwear', focus: 'torso' },
  { k: 'tops', en: 'TOPS', jp: 'T-shirts', focus: 'torso' },
  { k: 'pants', en: 'PANTS', jp: 'Bottoms', focus: 'legs' },
  { k: 'shoes', en: 'SNEAKERS', jp: 'Footwear', focus: 'feet' },
  { k: 'hair', en: 'HAIR', jp: 'Hairstyles', focus: 'head' },
  { k: 'acc', en: 'ACCESSORIES', jp: 'Extras', focus: 'neck' },
  { k: 'skin', en: 'BODY', jp: 'Skin & body', focus: 'full' },
  { k: 'weapon', en: 'WEAPONS', jp: 'Guns', focus: 'torso' },
  { k: 'ride', en: 'RIDE', jp: 'Hoverboard', focus: 'full' },
  { k: 'mech', en: 'MECH', jp: 'Mechanisation', focus: 'full' },
];
const TIER_COL = { legendary: '#d6b343', rare: '#7d5cff', uncommon: '#3ddc74', common: '#5d5880' };
const thumb = (id) => `assets/ui/${id}.webp`;

// ---------- camera moves ----------
let tween = null;
function moveCam(pos, tgt, dur = 0.85) {
  const D = window.__dbg; if (!D || !D.orbit) return;
  // portrait screens see less sideways: back the camera off along the same line
  const k = D.camera.aspect < 1 ? 1.32 : 1;
  pos = pos.map((x, i) => tgt[i] + (x - tgt[i]) * k);
  tween = { a: D.camera.position.toArray(), at: D.orbit.target.toArray(), b: pos, bt: tgt, t: 0, dur };
}
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (tween) {
    tween.t += dt / tween.dur;
    const u = Math.min(1, tween.t), e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    const L = (a, b) => a.map((x, i) => x + (b[i] - x) * e);
    window.setView(L(tween.a, tween.b), L(tween.at, tween.bt));
    if (u >= 1) tween = null;
  }
  requestAnimationFrame(frame);
}
const focusOn = (k, it) => { const f = (it && it.view) || FOCUS[(it && it.focus) || k] || FOCUS.full; moveCam(f[0], f[1]); };
window.__focusView = (k) => FOCUS[k];

// ---------- building the panels ----------
let tab = 'equip', cat = 'outer', picked = null, pickedPose = null;
function card(it, onClick) {
  const b = document.createElement('button'); b.className = 'card'; b.dataset.id = it.id;
  b.style.setProperty('--tier', TIER_COL[it.tier] || 'transparent');
  const img = document.createElement('img'); img.alt = ''; img.loading = 'lazy'; img.src = thumb(it.thumb || it.id);
  img.onerror = () => { img.style.visibility = 'hidden'; };
  const n = document.createElement('div'); n.className = 'cn'; n.textContent = it.en;
  b.append(img, n); b.onclick = onClick; return b;
}
function buildRail() {
  const r = $('rail'); r.innerHTML = '';
  for (const c of CATS) {
    const b = document.createElement('button'); b.title = c.jp; b.dataset.cat = c.k; b.setAttribute('role', 'tab');
    b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">${ICON[c.k]}</svg>`;
    b.onclick = () => selectCat(c.k);
    r.appendChild(b);
  }
}
function selectCat(k, keepPick) {
  cat = k; const c = CATS.find((x) => x.k === k);
  $('catName').textContent = c.en; $('catJp').textContent = c.jp;
  for (const b of $('rail').children) b.classList.toggle('on', b.dataset.cat === k);
  const g = $('grid'); g.innerHTML = '';
  const list = ITEMS.filter((it) => it.cat === k && (!it.ok || it.ok()));
  for (const it of list) g.appendChild(card(it, () => pick(it)));
  if (!keepPick) pick(list.find((it) => it.on()) || list[0], true);
  focusOn(c.focus);
  refresh();
}
function pick(it, fromCat) {
  picked = it; if (!fromCat && it.focus) focusOn(it.focus, it); else if (!fromCat && it.view) focusOn(null, it);
  showItem(it); refresh();
}
function chips(tierTxt, tierCls, l1, srcTxt, l2) {
  $('itLab1').textContent = l1; $('itLab2').textContent = l2;
  const t = $('itTier'); t.className = 'chip ' + (tierCls ? 't-' + tierCls : ''); t.textContent = tierTxt;
  $('itSrc').querySelector('b').textContent = srcTxt;
}
function setDesc(txt) {
  const p = $('itDesc'); p.textContent = txt;
}
function showItem(it) {
  $('itTitle').innerHTML = ''; $('itTitle').append(it.en, Object.assign(document.createElement('small'), { textContent: it.jp }));
  chips(it.tier, it.tier, 'RARITY', it.src, 'CREATORS');
  setDesc(it.desc);
  $('itProps').innerHTML = '';
  $('itPrevWrap').hidden = false; $('itPrev').src = thumb(it.thumb || it.id);
  const o = $('itOpts'); o.innerHTML = '';
  for (const [type, id, label] of it.opts || []) {
    const src = $(id); if (!src) continue;
    if (type === 'button') { const bt = document.createElement('button'); bt.className = 'optBtn'; bt.textContent = label; bt.onclick = () => src.click(); o.appendChild(bt); continue; }
    const l = document.createElement('label'); l.append(label);
    const el = type === 'select' ? document.createElement('select') : document.createElement('input');
    if (type === 'select') el.innerHTML = src.innerHTML; else el.type = type === 'check' ? 'checkbox' : type;
    if (type === 'range') { el.min = src.min; el.max = src.max; el.step = src.step; }
    if (type === 'check') el.checked = src.checked; else el.value = src.value;
    el.oninput = el.onchange = () => { if (type === 'check') { src.checked = el.checked; fire(src, 'change'); } else { src.value = el.value; fire(src, 'input'); fire(src, 'change'); } };
    if (type === 'check') l.prepend(el); else l.append(el);
    o.appendChild(l);
  }
  $('itEquip').hidden = false;
  updateButton();
}
function updateButton() {
  const b = $('itEquip');
  if (tab === 'gallery') { b.textContent = 'POSE APPLIED'; b.classList.add('done'); return; }
  if (tab === 'overview') return;
  if (!picked) return;
  const on = picked.on();
  b.classList.toggle('done', on && !picked.toggle);
  b.textContent = on ? (picked.toggle ? 'REMOVE ITEM' : 'ITEM EQUIPPED') : 'EQUIP THIS ITEM';
}
$('itEquip').onclick = () => {
  if (tab !== 'equip' || !picked) return;
  const on = picked.on();
  if (on && !picked.toggle) return;
  picked.equip(on);
  setTimeout(refresh, 60); setTimeout(refresh, 1800);
};
function refresh() {
  for (const b of document.querySelectorAll('#grid .card, #eqGrid .card')) {
    const it = ITEMS.find((x) => x.id === b.dataset.id); if (!it) continue;
    b.classList.toggle('sel', tab === 'equip' && picked && picked.id === it.id);
    let badge = b.querySelector('.badge');
    if (it.on()) { if (!badge) { badge = document.createElement('span'); badge.className = 'badge'; badge.textContent = 'EQUIPPED'; b.appendChild(badge); } }
    else if (badge) badge.remove();
  }
  updateButton();
  if (tab === 'overview') showOverview(true);
}

// ---------- overview: what is worn, and the character's profile ----------
function showOverview(onlyProps) {
  const worn = ITEMS.filter((it) => it.on() && it.cat !== 'skin' || (it.id === 'skin_robot' && it.on()));
  if (!onlyProps) {
    const g = $('eqGrid'); g.innerHTML = '';
    for (const it of worn) g.appendChild(card(it, () => { setTab('equip'); selectCat(it.cat, true); pick(it); }));
    $('itTitle').innerHTML = ''; $('itTitle').append('UNIT #0170', Object.assign(document.createElement('small'), { textContent: 'Red-to-magenta bob, green eyes, 170 cm' }));
    setDesc('');
    $('itPrevWrap').hidden = true; $('itOpts').innerHTML = ''; $('itEquip').hidden = true;
    focusOn('full');
  }
  const robot = $('skinSel').value === 'robot';
  chips(robot ? 'ROBOT' : 'HUMAN', robot ? 'rare' : 'uncommon', 'DNA', '170 CM', 'HEIGHT');
  const hairIt = ITEMS.find((it) => it.cat === 'hair' && it.on());
  const d = M() ? M().deploy : 0;
  const props = [['HAIR', hairIt ? hairIt.jp : '—', 1], ['EYES', 'Green', 1], ['SKIN', robot ? 'Robot' : 'Human', 1], ['MECH', 'Deployed', d], ['OUTFIT', `${worn.length} items equipped`, Math.min(1, worn.length / 6)]];
  $('itProps').innerHTML = '<div class="lab">PHYSICAL PROPERTIES (' + props.length + ')</div>' + props.map(([k, v, f]) =>
    `<div class="pp"><div class="k">${k}</div><div class="v"><span>${v}</span><small>${Math.round(f * 100)}%</small></div><div class="b"><i style="width:${(f * 100).toFixed(0)}%"></i></div></div>`).join('');
}

// ---------- gallery: the pose section moved into the tab, its buttons as image cards ----------
const SF_NOTE = {
  sfLanding: ['the three-point superhero landing from 80s anime', 'low front three-quarter'], sfArmFold: ['the arms-crossed power stance of giant-robot anime', 'extreme low angle'], sfDodge: ['the lean-back bullet dodge of SF film', 'side on'],
  sfBackDive: ['the rooftop dive of cyberpunk anime', 'high angle'], sfCrossBeam: ['the crossed-arm beam stance of tokusatsu heroes', 'front'], sfHenshin: ['the tokusatsu transformation pose', 'low, near front'],
  sfSlide: ['the sideways slide stop of cyberpunk film', 'low front'], sfStance: ['the half-turned guard of a martial artist', 'high three-quarter'], sfLaunch: ['the low crouch just before launch', 'side'], sfKneelCannon: ['kneeling on one knee with the arm cannon raised', 'front three-quarter'],
};
function decoratePoses() {
  for (const b of document.querySelectorAll('#poseSec button[data-preset]')) {
    if (b.dataset.dec) continue; b.dataset.dec = 1;
    const k = b.dataset.preset, txt = b.textContent; b.textContent = '';
    b.appendChild(Object.assign(document.createElement('span'), { textContent: txt }));
    const im = new Image(); im.onload = () => { b.style.backgroundImage = `url(${im.src})`; }; im.src = thumb('pose_' + k);
  }
  $('poseSec').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !b.closest('.btns')) return;
    const k = b.dataset.preset, label = b.textContent.trim();
    pickedPose = { k, label };
    if (tab !== 'gallery') return;
    showPose(b);
  });
}
function showPose(b) {
  const k = b.dataset.preset, label = b.textContent.trim();
  const kind = k ? (k.startsWith('sf') ? ['SF HOMAGE', 'legendary'] : ['POSE', 'uncommon']) : b.dataset.acro ? ['ACRO', 'rare'] : b.dataset.g ? ['GESTURE', 'common'] : ['MOTION', 'common'];
  $('itTitle').innerHTML = ''; $('itTitle').append(Object.assign(document.createElement('small'), { textContent: kind[0] }), label);
  const n = SF_NOTE[k];
  chips(kind[0], kind[1], 'TYPE', n ? n[1] : 'ORIGINAL', n ? 'CAMERA' : 'CREATORS');
  setDesc(n ? `Homage to ${n[0]} (a common archetype). Composed with shoulders and hips tilted against each other, one line from head to standing foot, and triangles between the limbs.` : '');
  $('itProps').innerHTML = ''; $('itOpts').innerHTML = '';
  $('itPrevWrap').hidden = !k; if (k) $('itPrev').src = thumb('pose_' + k);
  $('itEquip').hidden = false; updateButton();
}

function setTab(t) {
  tab = t;
  for (const b of $('tabs').children) b.classList.toggle('on', b.dataset.tab === t);
  $('tabEquip').hidden = t !== 'equip'; $('tabGallery').hidden = t !== 'gallery'; $('tabOverview').hidden = t !== 'overview';
  if (t === 'equip') { if (picked) showItem(picked); focusOn((CATS.find((c) => c.k === cat) || {}).focus || 'full', picked && (picked.view ? picked : null)); }
  if (t === 'overview') showOverview();
  if (t === 'gallery') {
    const on = document.querySelector('#poseSec .btns button.on') || document.querySelector('#poseSec button[data-preset]');
    if (on) showPose(on);
    focusOn('full');
  }
  refresh();
}

// ---------- start once main.js has built the scene ----------
(async () => {
  for (let i = 0; i < 600 && !(window.__dbg && window.setView && document.querySelector('#presets button')); i++) await sleep(100);
  buildRail();
  for (const b of $('tabs').children) b.onclick = () => setTab(b.dataset.tab);
  const adv = () => { const o = $('panel').classList.toggle('open'); $('advBtn').setAttribute('aria-expanded', o); };
  $('advBtn').onclick = adv; $('advClose').onclick = adv;
  decoratePoses();
  // the camera stops following a framing as soon as the user drags it
  window.__dbg.orbit.addEventListener('start', () => { tween = null; });
  // the face cover button in main.js always opens then closes; to make it a toggle, drive its slider instead
  const fcBtn = $('fcPlay');
  fcBtn.addEventListener('click', (e) => {
    if (window.__fcTo === undefined) return;
    const to = window.__fcTo; window.__fcTo = undefined; e.stopImmediatePropagation();
    const s = $('fcAmt'), from = +s.value, t0 = performance.now();
    const step = (now) => { const u = Math.min(1, (now - t0) / 1100), e2 = u * u * (3 - 2 * u); s.value = from + (to - from) * e2; fire(s, 'input'); if (u < 1) requestAnimationFrame(step); else refresh(); };
    requestAnimationFrame(step);
  }, true);
  selectCat('outer');
  // header: live deployment and avatar
  setInterval(() => {
    const d = M() ? M().deploy : 0;
    $('hudDeploy').textContent = (d * 100).toFixed(0) + '%'; $('hudBar').style.width = (d * 100).toFixed(1) + '%';
    if (tab === 'equip' && cat === 'mech') updateButton();
  }, 250);
  for (const id of ['nakedOn', 'jacketOn', 'jacket2On', 'pants2On', 'vestOn', 'teeOn', 'maskOn', 'chainOn', 'skinSel', 'hairStyle', 'hsPreset', 'teePrint']) $(id).addEventListener('change', () => setTimeout(refresh, 0));
  requestAnimationFrame(frame);
  window.__equip = { setTab, selectCat, pick, ITEMS, CATS, FOCUS, moveCam, refresh };
})();
