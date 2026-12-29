// インターロック (viewer only): the order of a mechanism's motions, as a sequence controller would run it.
//  - Each step is one actuator's motion. It starts only on a signal from another step: its end switch (the step before
//    has finished: 98 % of its travel) or a position switch part-way along it (e.g. the straps may start once the
//    receiver has lifted 40 %). A short delay follows each signal (switch, relay, valve).
//  - Each kind of actuator moves in its own way:
//      solenoid   very fast, a small bounce at the end of the plunger's stroke
//      hydraulic  accelerates, runs at the speed the pump's flow allows, is cushioned to a stop at the end
//      motor      speed limited and smooth start/stop (an S-curve)
//      snap       a spring or a heavy part that swings past and settles (the overshoot of a hinged door)
//  - The schedule is computed once from the step lengths, then laid over the module's 0..1 amount, so scrubbing the
//    amount backwards runs the motions backwards in reverse order (closing is the opening reversed).
//  - The check: while the deployment is swept, each step's real position (fb: read back from the mechanism, not the
//    command) is compared with its signal. A step that moves before its signal has come is an interlock fault.
import { registerDrive } from './mechDrive.js';

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const PROFILE = {
  linear: (t) => t,
  motor: (t) => t * t * t * (t * (t * 6 - 15) + 10),
  hydraulic: (t) => { const a = 0.22, v = 1 / (1 - a); return t < a ? 0.5 * v / a * t * t : t < 1 - a ? v * (t - a / 2) : 1 - 0.5 * v / a * (1 - t) * (1 - t); },
  solenoid: (t, c = 1.1) => { if (t >= 1) return 1; const s = Math.min(1, t / 0.7); return t < 0.7 ? 1 + (c + 1) * (s - 1) ** 3 + c * (s - 1) ** 2 : 1 + 0.06 * Math.sin((t - 0.7) / 0.3 * Math.PI) * (1 - t) / 0.3; },
  snap: (t, c = 1.6) => 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2,
};
export const DONE = 0.98;

export class Sequence {
  // steps: [{ key, label, kind, dur, after: [keys] | at: { key, frac }, delay, c, fb }]
  //   after: start on these steps' end switches (default: the step before). at: start on a position switch.
  constructor(name, steps, opt = {}) {
    this.name = name; this.steps = steps; this.map = {};
    for (const s of steps) { s.kind = s.kind || 'hydraulic'; s.delay = s.delay ?? 0.012; this.map[s.key] = s; }
    steps.forEach((s, i) => { if (!s.after && !s.at) s.after = i ? [steps[i - 1].key] : []; });
    // when each step's own end switch closes (fraction of its time)
    const reach = (s, frac) => { const f = PROFILE[s.kind]; for (let k = 0; k <= 400; k++) if (f(k / 400, s.c) >= frac) return k / 400; return 1; };
    let T = 0;
    for (const s of steps) {
      if (s.at) { const p = this.map[s.at.key]; s.start = p.start + p.dur * reach(p, s.at.frac) + s.delay; }
      else s.start = s.after.length ? Math.max(...s.after.map((k) => this.map[k].start + this.map[k].dur * reach(this.map[k], DONE))) + s.delay : 0;
      s.end = s.start + s.dur; T = Math.max(T, s.end);
    }
    this.total = T;
    this.p = {}; this.faults = 0; this.worst = 0; this.where = ''; this.measuring = false;
    if (opt.register !== false) registerDrive({ name: `${name} interlock`, kind: 'interlock', part: null, drives: 'order of motions', check: () => this.report(), reset: () => this.resetStats() });
  }
  // the module's amount 0..1 -> every step's commanded position (0..1, a snap / solenoid may pass 1 a little)
  eval(v) {
    const T = clamp01(v) * this.total;
    for (const s of this.steps) this.p[s.key] = PROFILE[s.kind](clamp01((T - s.start) / s.dur), s.c);
    return this.p;
  }
  // 0 waiting, 1 moving, 2 done (for the status lamps)
  state(key) { const x = this.p[key] ?? 0; return x >= DONE ? 2 : x > 0.002 ? 1 : 0; }
  // the interlock check from the mechanism's real positions
  verify() {
    const real = (s) => (s.fb ? s.fb() : this.p[s.key]);
    for (const s of this.steps) {
      if (real(s) <= 0.003) continue;
      const need = s.at ? [[this.map[s.at.key], s.at.frac]] : s.after.map((k) => [this.map[k], DONE]);
      for (const [q, f] of need) {
        const miss = f - real(q);
        if (miss > 0.004) { this.faults++; if (miss > this.worst) { this.worst = miss; this.where = `${s.label} (started with ${q.label} at ${Math.round(real(q) * 100)}%)`; } }
      }
    }
  }
  resetStats() { this.faults = 0; this.worst = 0; this.where = ''; }
  report() {
    const chain = this.steps.map((s) => s.label).join('→');
    return { ok: this.faults === 0, msg: `${this.steps.length} steps ${chain}` + (this.faults ? ` / ${this.faults} order violations: ${this.where}` : '') };
  }
}
