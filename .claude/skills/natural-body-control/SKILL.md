---
name: natural-body-control
description: Use for any change to the AR-7 avatar's poses, motion, fingers, face or worn equipment (guns, earrings, boards). Measure first, fix the cause, measure again. Covers posture comfort, balance, finger grasps, blinks/expressions, equipment penetration and texel density.
---

# Natural body control: the measure → cause → fix loop

Why the avatar looked broken (analysis, 2026-12-23):
1. **Poses were hand-typed Euler angles** (`src/poses.js`, 60+ presets) with no measure of how natural they are.
   A pose was "checked" by looking at a screenshot.
2. **The joint limiter used the record (contortionist) range** (`rom.js` default `record`), so a strained pose was never
   pulled back. Natural posture lives well inside the clinical range. Perceived discomfort climbs steeply with the
   fraction of range used (Kee & Karwowski 2001, *Ergonomics* 44:614; LUBA 2004).
3. **Layers patch each other** (pose → natural.js → balance → life → ride lean → gun IK → finger close). Each fixes the
   previous output, and there is no shared objective, so they can fight.
4. **Fingers were one-axis curls**: no thumb opposition, no trigger-finger role, no abduction.
5. **The face mixes sources** (CloneX ARKit blink + traced lash decal) that do not move together.
6. **Equipment is built at whatever resolution its source had**, so its pixel grain differs from the body (texel audit).

## Measure (every change, before and after)

Run in the viewer (scratchpad Playwright, one Chromium at a time):
- `window.postureAudit()`: per preset, `worstFrac` (joint deviation / clinical range), `strained` (joints > 0.5),
  `past` (> 1.0), `balance_mm` (COM margin inside the feet; floor poses only. Hands and knees are not yet counted as
  support, so kneeling and crawling read negative).
- `window.romAudit()`, `window.selfHit()`: range excess and body self-penetration.
- `blender -b --factory-startup -P blender/check/texel_audit.py -- out.json assets/*.glb`: px/mm per mesh. Target 3.5
  near the head and 2.0 elsewhere, with 0 % untextured.
- `blender/cycle.sh`: skeleton and accessories against the skin in 10 poses.

## Targets

| Measure | Standing / idle | Action poses |
|---|---|---|
| `worstFrac` | ≤ 0.5 | ≤ 0.85 (record range only for stunts, labelled as such) |
| `strained` | 0 | ≤ 4 |
| `balance_mm` (feet on floor) | ≥ +20 | ≥ 0, or dynamic (stepping) |
| Texel density | 2.0 ± 0.3 px/mm (3.5 near head) | same |
| Equipment–hand penetration | 0 points | 0 points |

## Fix rules

- Fix the cause in its own layer: angles in the preset, ranges in `rom.js`, grasps in the finger solver, geometry and
  maps in Blender. Never cover a fault with a later layer.
- New poses come from a source: a measured posture study, a reference photo, or a mocap-derived prior (pose-conditioned
  limits, Akhter & Black 2015 CVPR). Not invented numbers.
- Asymmetric weight-bearing stance for idles (Duarte & Zatsiorsky 1999, *Motor Control* 3:12: weight shifts between legs).
- Hands: per-joint MCP/PIP/DIP and thumb CMC/MCP/IP. A power grip closes until contact. The trigger finger's distal
  pad goes on the trigger and stays clear of the frame.
- Every result goes into `blender/RESEARCH_mech_cg.md` with sources. Report before/after numbers to the user in Japanese.

## Goal (user, 2026-12-23)
No breakage from any viewing angle, at a finish usable as a final visual. So every check ends with a turntable:
8 views (every 45°) plus a top and a low view for each changed pose or asset. Look at every image before reporting.
