// Showpieces: the acrobatic moves 落下変形 (dropDeploy) and 宙返り砲撃 (flipShot) from poses.js, with the mech played on
// top of them and the effects that sell them: muzzle flash, the shot (a bolt with a trail), the blast ring, sparks
// where it hits the floor, the back thrusters burning to brake the fall, the landing's shock ring and dust, a light
// flash and a camera shake. Viewer only (nothing here is exported to the GLB).
import * as THREE from 'three';

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,0.75)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function createShows({ scene, camera, orbit, mech, rig }) {
  const root = new THREE.Group(); root.name = 'ShowFX'; root.userData.noExport = true; scene.add(root);
  const tex = glowTex();
  const add = (o) => { o.frustumCulled = false; o.userData.noExport = true; root.add(o); return o; };
  const addMat = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const spriteMat = (color) => new THREE.SpriteMaterial({ map: tex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const UP = new THREE.Vector3(0, 1, 0);
  const live = [];   // effects in flight: { o, t, life, step(k, e) }
  const spawn = (o, life, step) => { add(o); const e = { o, t: 0, life, step }; live.push(e); step(0, e); return e; };
  const light = add(new THREE.PointLight(0x66bbff, 0, 6, 2));
  let lightE = 0, shake = 0;

  // --- effects
  function muzzleFlash(p, d) {
    const s = spawn(new THREE.Sprite(spriteMat(0xbfe6ff)), 0.12, (k, e) => { e.o.position.copy(p); e.o.scale.setScalar(0.35 * (1 - k) + 0.1); e.o.material.opacity = 1 - k; });
    // cone of fire out of the brake
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.42, 16, 1, true), addMat(0x7fd0ff, 0.9));
    cone.geometry.translate(0, 0.21, 0);
    spawn(cone, 0.1, (k, e) => { e.o.position.copy(p); e.o.quaternion.setFromUnitVectors(UP, d); e.o.scale.set(1 + k, 1 + 1.5 * k, 1 + k); e.o.material.opacity = 0.9 * (1 - k); });
    // the blast ring, square to the bore
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 8, 40), addMat(0xa8dcff, 0.9));
    spawn(ring, 0.28, (k, e) => { e.o.position.copy(p).addScaledVector(d, 0.04 + 0.1 * k); e.o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d); e.o.scale.setScalar(1 + 7 * k); e.o.material.opacity = 0.9 * (1 - k) * (1 - k); });
    lightE = Math.max(lightE, 1); light.position.copy(p); shake = Math.max(shake, 0.35);
    void s;
  }
  // the bolt: a hot core with a stretched trail, 70 m/s; it stops where it meets the floor (y = 0) and throws sparks
  function bolt(p, d) {
    const speed = 70, hitT = d.y < -0.05 ? -p.y / (d.y * speed) : 0.35;
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1, 10), addMat(0xe8f6ff, 1));
    const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 12), addMat(0x3aa0ff, 0.5));
    const hit = new THREE.Vector3().copy(p).addScaledVector(d, speed * hitT);
    let done = false;
    for (const [m, w] of [[core, 1], [glow, 0.6]]) spawn(m, hitT + 0.12, (k, e) => {
      const t = e.t, head = Math.min(t, hitT) * speed, len = Math.max(0.02, Math.min(head, 1.4));
      const a = new THREE.Vector3().copy(p).addScaledVector(d, head - len);
      e.o.position.copy(a).addScaledVector(d, len / 2); e.o.quaternion.setFromUnitVectors(UP, d); e.o.scale.set(1, len, 1);
      e.o.material.opacity = w * (t > hitT ? Math.max(0, 1 - (t - hitT) / 0.12) : 1);
      if (!done && t >= hitT && d.y < -0.05 && w === 1) { done = true; impactSparks(hit); }
    });
  }
  function impactSparks(p) {
    spawn(new THREE.Sprite(spriteMat(0x9fd8ff)), 0.25, (k, e) => { e.o.position.copy(p).setY(0.05); e.o.scale.setScalar(0.6 + 0.6 * k); e.o.material.opacity = 1 - k; });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.1, 40), addMat(0x7fc8ff, 0.8)); ring.rotation.x = -Math.PI / 2;
    spawn(ring, 0.4, (k, e) => { e.o.position.set(p.x, 0.004, p.z); e.o.scale.setScalar(1 + 9 * k); e.o.material.opacity = 0.8 * (1 - k); });
    const n = 26, geo = new THREE.BufferGeometry(), pos = new Float32Array(n * 6), vel = [];
    for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, s = 1.5 + Math.random() * 3; vel.push(new THREE.Vector3(Math.cos(a) * s, 1 + Math.random() * 3.5, Math.sin(a) * s)); }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    spawn(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xcfeeff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })), 0.5, (k, e) => {
      const t = e.t;
      vel.forEach((v, i) => {
        const x = p.x + v.x * t, y = Math.max(0.005, v.y * t - 4.9 * t * t), z = p.z + v.z * t;
        pos.set([x, y, z, x - v.x * 0.025, Math.max(0.005, y - (v.y - 9.8 * t) * 0.025), z - v.z * 0.025], i * 6);
      });
      geo.attributes.position.needsUpdate = true; e.o.material.opacity = 1 - k;
    });
    lightE = Math.max(lightE, 0.7); light.position.copy(p).setY(0.2);
  }
  // landing: a shock ring and a dust ring on the floor, a flash, a hard shake
  function landing(p) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.26, 64), addMat(0x8fd0ff, 0.9)); ring.rotation.x = -Math.PI / 2;
    spawn(ring, 0.55, (k, e) => { e.o.position.set(p.x, 0.006, p.z); e.o.scale.setScalar(1 + 9 * Math.sqrt(k)); e.o.material.opacity = 0.9 * (1 - k); });
    const dust = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.5, 48), new THREE.MeshBasicMaterial({ color: 0x9a96a6, transparent: true, opacity: 0.5, depthWrite: false }));
    dust.rotation.x = -Math.PI / 2;
    spawn(dust, 1.2, (k, e) => { e.o.position.set(p.x, 0.012 + 0.08 * k, p.z); e.o.scale.setScalar(1 + 4 * Math.sqrt(k)); e.o.material.opacity = 0.45 * (1 - k) * (1 - k); });
    // cracks: short dark streaks outward that fade slowly
    const n = 14, cg = new THREE.BufferGeometry(), cp = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + Math.random() * 0.3, r0 = 0.18, r1 = 0.45 + Math.random() * 0.5; cp.set([p.x + Math.cos(a) * r0, 0.003, p.z + Math.sin(a) * r0, p.x + Math.cos(a) * r1, 0.003, p.z + Math.sin(a) * r1], i * 6); }
    cg.setAttribute('position', new THREE.BufferAttribute(cp, 3));
    spawn(new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: 0x5fb8ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })), 2.2, (k, e) => { e.o.material.opacity = (1 - k) * 0.9; });
    lightE = Math.max(lightE, 1.6); light.position.set(p.x, 0.3, p.z); shake = Math.max(shake, 1);
  }
  // thruster flames: a cone and a glow per throat, pointing down; strength 0..1
  const flames = [0, 1].map(() => {
    const cone = add(new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.5, 14, 1, true), addMat(0x6fc4ff, 0.85)));
    cone.geometry.rotateX(Math.PI); cone.geometry.translate(0, -0.25, 0);   // tip down, base at the throat
    const inner = add(new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.3, 10, 1, true), addMat(0xffffff, 0.9)));
    inner.geometry.rotateX(Math.PI); inner.geometry.translate(0, -0.15, 0);
    const sp = add(new THREE.Sprite(spriteMat(0x8fd4ff)));
    cone.visible = inner.visible = sp.visible = false;
    return { cone, inner, sp };
  });
  const tp = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  function thrust(k, t) {
    const on = k > 0.01 && mech && mech.thrusters(tp) > 0;
    flames.forEach((f, i) => {
      f.cone.visible = f.inner.visible = f.sp.visible = on;
      if (!on) return;
      const p = tp[i + 1], fl = 1 + 0.12 * Math.sin(t * 70 + i * 2);
      for (const m of [f.cone, f.inner]) { m.position.copy(p); m.quaternion.identity(); m.scale.set(1, k * fl * (0.6 + 0.8 * k), 1); }
      f.cone.material.opacity = 0.85 * k; f.inner.material.opacity = 0.9 * k;
      f.sp.position.copy(p).y -= 0.03; f.sp.scale.setScalar(0.25 * k * fl); f.sp.material.opacity = k;
    });
    if (on) { lightE = Math.max(lightE, 0.5 * k); light.position.copy(tp[1]).add(tp[2]).multiplyScalar(0.5).y -= 0.15; }
  }

  // --- camera: follow the body up and down (a drop starts 6.5 m up), and shake
  const cam = { on: false, base: null, tgt: null, y0: 0, fy: 0, off: new THREE.Vector3() };
  // the middle of the body (between the hips and the head), so a flip upside down stays in the frame
  const hipsY = () => 0.5 * (rig.map.Hips.getWorldPosition(new THREE.Vector3()).y + rig.map.Head.getWorldPosition(new THREE.Vector3()).y);
  function camStart() { cam.on = true; cam.base = camera.position.clone(); cam.tgt = orbit.target.clone(); cam.y0 = 1.25; cam.fy = Math.max(0, hipsY() - cam.y0); }
  function camStep(dt, follow) {
    if (!cam.on) return;
    camera.position.sub(cam.off); cam.off.set(0, 0, 0);
    const want = follow ? Math.max(0, hipsY() - cam.y0) : 0;
    cam.fy += (want - cam.fy) * Math.min(1, dt * 9);
    camera.position.y = cam.base.y + cam.fy; orbit.target.y = cam.tgt.y + cam.fy;
    if (shake > 0.001) { cam.off.set((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).multiplyScalar(0.03 * shake); camera.position.add(cam.off); }
    shake *= Math.exp(-dt * 9);
  }
  function camEnd() {
    if (!cam.on) return;
    camera.position.sub(cam.off); cam.off.set(0, 0, 0);
    camera.position.y = cam.base.y; orbit.target.y = cam.tgt.y; cam.on = false;
  }

  // --- the pieces. update(t, dt) is called right after the pose for time t is set.
  const P = new THREE.Vector3(), D = new THREE.Vector3();
  const SHOWS = {
    // 落下変形: the whole body deploys on the way down (panels, face cover, arms, back, both cannons), the thrusters
    // light as the pods come out and burn hard over the last metre, then the landing
    dropDeploy: {
      start() { if (mech) mech.setDeploy(0); camStart(); this.landed = false; },
      update(t, dt) {
        if (mech) mech.setDeploy(smooth(0.12, 1.75, t));
        thrust(Math.max(0.25 * smooth(1.0, 1.3, t), smooth(1.55, 1.75, t)) * (1 - smooth(1.98, 2.1, t)), t);
        if (!this.landed && t >= 2.0) { this.landed = true; const h = rig.map.Hips.getWorldPosition(new THREE.Vector3()); landing(h); }
        camStep(dt, true);
      },
      end() { thrust(0, 0); camEnd(); },
    },
    // 宙返り砲撃: the right cannon comes out in the crouch, three shots at the top of the flip (upside down, pointing at
    // the floor), and it goes back in after the landing
    // 砲を構える: the right cannon comes out as the arm comes up, three aimed shots straight ahead (each one kicks the
    // arm and shakes the camera), then it goes back in as the arm comes down
    cannonAim: {
      shots: [1.6, 2.15, 2.7],
      start() { if (mech) { mech.setDeploy(0); mech.setCannon(0, 'right'); } camStart(); this.fired = 0; this.kick = 0; },
      update(t, dt) {
        if (!mech) return;
        mech.setCannon(smooth(0.2, 1.3, t) * (1 - smooth(3.3, 3.95, t)), 'right');
        while (this.fired < this.shots.length && t >= this.shots[this.fired]) {
          this.fired++;
          rig.group.updateMatrixWorld(true);
          if (mech.muzzle('r', P, D)) { muzzleFlash(P.clone(), D.clone()); bolt(P.clone(), D.clone()); this.kick = 1; }
        }
        this.kick *= Math.exp(-dt * 14); mech.kick('r', this.kick);
        camStep(dt, false);
      },
      end() { if (mech) mech.kick('r', 0); camEnd(); },
    },
    flipShot: {
      shots: [0.9, 0.99, 1.08],
      start() { if (mech) { mech.setDeploy(0); mech.setCannon(0, 'right'); } camStart(); this.fired = 0; this.kick = 0; },
      update(t, dt) {
        if (!mech) return;
        const v = t < 2 ? smooth(0, 0.5, t) : 1 - smooth(2.05, 2.9, t);
        mech.setCannon(v, 'right');
        while (this.fired < this.shots.length && t >= this.shots[this.fired]) {
          this.fired++;
          rig.group.updateMatrixWorld(true);
          if (mech.muzzle('r', P, D)) { muzzleFlash(P.clone(), D.clone()); bolt(P.clone(), D.clone()); this.kick = 1; }
        }
        this.kick *= Math.exp(-dt * 14); mech.kick('r', this.kick);
        camStep(dt, true);
      },
      end() { if (mech) mech.kick('r', 0); camEnd(); },
    },
  };

  let cur = null;
  return {
    has: (name) => !!SHOWS[name],
    get active() { return !!cur; },
    start(name) { if (cur) cur.end(); cur = SHOWS[name] || null; if (cur) cur.start(); },
    update(t, dt) { if (cur) cur.update(t, dt); },
    stop() { if (cur) { cur.end(); cur = null; } },
    // the effects in flight age every frame, whether a piece is running or not
    tick(dt) {
      for (let i = live.length - 1; i >= 0; i--) {
        const e = live[i]; e.t += dt; const k = Math.min(1, e.t / e.life); e.step(k, e);
        if (e.t >= e.life) { root.remove(e.o); if (!e.o.isSprite) e.o.geometry.dispose(); e.o.material.dispose(); live.splice(i, 1); }
      }
      light.intensity = 0.06 * lightE; lightE *= Math.exp(-dt * 12);
    },
  };
}
