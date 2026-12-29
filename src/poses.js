import { naturalApply, naturalRestore } from './natural.js';
import { romUse } from './rom.js';
// Pose presets. Values are rotations relative to rest, in body axes
// (X = character's left, Y = up, Z = forward), Euler XYZ in degrees.
// {aim:[x,y,z] world point, twist} points the bone's +Y at a target.
import * as THREE from 'three';
import { setBodyRotation, getBodyRotation, eulerToQ, qToEuler } from './rig.js';
import { DEG, mirrorName } from './util.js';
import { centreOfMass as comDeLeva } from './balance.js';

const fingersCurl = (side, c, thumb = [0, 0, 0]) => {
  const s = side === 'Left' ? -1 : 1;
  const o = {};
  const per = { Index: c[0], Middle: c[1], Ring: c[2], Pinky: c[3] };
  for (const [f, k] of Object.entries(per)) {
    o[`${side}Hand${f}1`] = { e: [0, 0, s * k[0]] };
    o[`${side}Hand${f}2`] = { e: [0, 0, s * k[1]] };
    o[`${side}Hand${f}3`] = { e: [0, 0, s * k[2]] };
  }
  o[`${side}HandThumb1`] = { e: [thumb[0], s * thumb[1], s * thumb[2]] };
  return o;
};
// standing: fingers only lightly bent, spread a little
const openHand = (side) => fingersCurl(side, [[4, 6, 4], [6, 8, 5], [8, 9, 6], [10, 10, 7]], [0, -12, -10]);
const relaxed = (side) => fingersCurl(side, [[8, 12, 8], [12, 16, 9], [16, 18, 10], [20, 20, 12]], [0, -5, -5]);

export function mirrorSpec(spec) {
  const out = { ...spec };
  for (const [k, v] of Object.entries(spec)) {
    if (!k.startsWith('Left')) continue;
    const m = mirrorName(k);
    if (out[m]) continue;
    if (v.e) out[m] = { e: [v.e[0], -v.e[1], -v.e[2]] };
    if (v.aim) out[m] = { aim: [-v.aim[0], v.aim[1], v.aim[2]], twist: -(v.twist || 0) };
    if (v.pe) out[m] = { pe: v.pe.slice() };
  }
  return out;
}

// the earlier neutral stand: the base the walk cycle and the acrobatics are layered on
const STAND_BASE = mirrorSpec({
  LeftArm: { e: [-4, 4, -37] }, LeftForeArm: { e: [-10, -8, 0] }, LeftHand: { e: [0, -6, 0] }, ...relaxed('Left'),
  LeftUpLeg: { e: [0, 4, 4.5] }, LeftFoot: { e: [0, 0, -4.5] }, Head: { e: [2, 0, 0] },
});
export const PRESETS = {
  apose: { label: 'A-pose', spec: {} },
  tpose: { label: 'T-pose', spec: mirrorSpec({ LeftArm: { e: [0, 0, 45] } }) },
  stand: {
    // Contrapposto, the stance the attractiveness studies use as the beautiful upright pose: rated more attractive
    // and holding the gaze longer than a plain symmetric stand (Pazhoohi et al. 2020, Biol Psychol 156:107842;
    // 2023, Visual Cognition, online gaze tracking, n = 71), its back profile an S curve close to Hogarth's "line of
    // beauty", which tracks a lumbar curve near the biomechanical optimum (Lewis et al. 2015, Evol Hum Behav 36:345;
    // Hubner et al. 2023, Sci Rep 13:4250). Measured targets, checked with window.postureAudit and the probe in
    // RESEARCH_mech_cg.md: weight on the right leg, which is straight and carries the head (neck within 15 mm of
    // the stance ankle in x); pelvis dropped 7 deg to the free side about the stance hip; shoulder line counter-tilted
    // about 3.5 deg the other way (the chiastic S, spread over the three spine joints); eye line level (within 1 deg);
    // a little anterior pelvic tilt for the lumbar curve; free knee bent ~25 deg, free foot ~9 cm forward and turned
    // out; arms close to the body with soft elbows and the palms toward the thighs.
    label: 'Stand',
    hipsY: 0.005,
    pelvis: [3, 0, -7], stance: 'Right',
    comX: -0.075,
    spec: {
      Hips: { e: [0, -3, 0] },
      Spine: { e: [1, 1.5, 2.5] }, Spine1: { e: [0.5, 1, 3.5] }, Spine2: { e: [-1, 1, 4.5] },
      Neck: { e: [-1, -1, -1.5] }, Head: { e: [3, -4, -1] },
      RightUpLeg: { e: [0, -5, 6] }, RightLeg: { e: [1, 0, 0] }, RightFoot: { e: [-4.5, 0, -6] },
      LeftUpLeg: { e: [-14, 14, -7.5] }, LeftLeg: { e: [18, 0, 0] }, LeftFoot: { e: [-4, 0, 7.5] },
      LeftShoulder: { e: [0, 0, -2] }, RightShoulder: { e: [0, 0, 1.5] },
      LeftArm: { e: [-3, 6, -37] }, LeftForeArm: { e: [-14, 14, 0] }, LeftHand: { e: [0, -8, 9] },
      RightArm: { e: [-5, -4, 29] }, RightForeArm: { e: [-11, -14, 0] }, RightHand: { e: [0, 6, -8] },   // 29: the stance hip rides up, at 38 the forearm sank 2.6 cm into the thigh (selfHit)
      ...openHand('Left'), ...openHand('Right'),
    },
  },
  walk: {
    label: 'Walk',
    spec: {
      Hips: { e: [0, -6, 0] }, Spine: { e: [3, 2, 0] }, Spine2: { e: [0, 7, 0] }, Head: { e: [0, -2, 0] },
      LeftUpLeg: { e: [-24, 0, 1] }, LeftLeg: { e: [8, 0, 0] }, LeftFoot: { e: [-12, 0, 0] },
      RightUpLeg: { e: [16, 0, 0] }, RightLeg: { e: [32, 0, 0] }, RightFoot: { e: [8, 0, 0] }, RightToeBase: { e: [-22, 0, 0] },
      LeftArm: { e: [18, 4, -38] }, LeftForeArm: { e: [-8, -8, 0] },
      RightArm: { e: [-20, -4, 37] }, RightForeArm: { e: [-28, 8, 0] },
      ...relaxed('Left'), ...relaxed('Right'),
    },
  },
  gun: {
    label: 'Aim gun',
    hipsY: -0.035,
    spec: {
      Hips: { e: [0, 0, 0] },
      LeftUpLeg: { e: [-14, 0, 7] }, RightUpLeg: { e: [-12, 0, -7] },
      LeftLeg: { e: [20, 0, 0] }, RightLeg: { e: [20, 0, 0] },
      LeftFoot: { e: [-6, 0, 0] }, RightFoot: { e: [-8, 0, 0] },
      Spine: { e: [8, 0, 0] }, Spine1: { e: [5, 0, 0] }, Spine2: { e: [0, 0, 0] },
      Neck: { e: [-5, 0, 0] }, Head: { e: [-6, 0, 0] },
      LeftShoulder: { e: [0, 8, 0] }, RightShoulder: { e: [0, -8, 0] },
      RightArm: { aim: [-0.015, 1.33, 0.56], twist: 0 },
      RightForeArm: { aim: [-0.005, 1.335, 0.62], up: [0, 1, 0] },
      RightHand: { aim: [-0.005, 1.345, 0.75], up: [0, 1, 0] },
      LeftArm: { aim: [0.06, 1.31, 0.5], twist: 0 },
      LeftForeArm: { aim: [0.03, 1.315, 0.56], up: [0, 1, 0] },
      LeftHand: { aim: [-0.02, 1.32, 0.66], up: [0.3, 1, 0] },
      ...fingersCurl('Right', [[15, 20, 10], [75, 85, 45], [78, 85, 45], [80, 80, 45]], [10, -10, 25]),
      ...fingersCurl('Left', [[55, 60, 30], [60, 65, 35], [62, 65, 35], [65, 60, 35]], [5, -10, 15]),
    },
  },

  ride: {
    // riding the hoverboard sideways, regular stance (left foot toward the nose, which is on the body's left): feet
    // about shoulder width and a half apart along the deck, both knees bent and pressed a little forward, the hips
    // low and over the middle of the board, the trunk upright with a slight forward lean, the shoulders opened toward
    // the nose, the head turned to look down the line; the arms held out low and loose for balance (lead arm toward
    // the nose, rear arm back). ground: the soles go on the deck (the floor of the body's own frame while riding).
    label: 'Ride (hoverboard)', ground: true,
    spec: {
      Hips: { e: [14, 8, 0] },
      LeftUpLeg: { e: [-42, -6, 16] }, RightUpLeg: { e: [-42, 6, -16] },
      LeftLeg: { e: [72, 0, 0] }, RightLeg: { e: [72, 0, 0] },
      LeftFoot: { e: [-30, 4, -16] }, RightFoot: { e: [-30, -4, 16] },
      Spine: { e: [4, 4, 0] }, Spine1: { e: [0, 4, 0] }, Spine2: { e: [-4, 6, 0] },
      Neck: { e: [4, 28, 0] }, Head: { e: [6, 32, 0] },
      LeftArm: { e: [10, 16, -8] }, LeftForeArm: { e: [-18, -10, 0] }, LeftHand: { e: [0, -6, 6] },
      RightArm: { e: [-4, -12, 14] }, RightForeArm: { e: [-16, 10, 0] }, RightHand: { e: [0, 6, -6] },
      ...relaxed('Left'), ...relaxed('Right'),
    },
  },

  // hoverboard trick phases (cued from the GLB's trick table): all keep the soles on the deck (ground: true), so a
  // deeper knee bend lowers the hips instead of lifting the feet
  rideCrouch: {
    // load before the pop / absorb the landing: deep knees, trunk forward over the board, arms low and forward
    label: 'Ride: crouch', ground: true, hidden: true,
    spec: {
      Hips: { e: [26, 8, 0] },
      LeftUpLeg: { e: [-70, -6, 16] }, RightUpLeg: { e: [-70, 6, -16] },
      LeftLeg: { e: [112, 0, 0] }, RightLeg: { e: [112, 0, 0] },
      LeftFoot: { e: [-38, 4, -16] }, RightFoot: { e: [-38, -4, 16] },
      Spine: { e: [10, 4, 0] }, Spine1: { e: [6, 4, 0] }, Spine2: { e: [2, 6, 0] },
      Neck: { e: [-6, 28, 0] }, Head: { e: [-8, 32, 0] },
      LeftArm: { e: [30, 20, -24] }, LeftForeArm: { e: [-30, -10, 0] }, LeftHand: { e: [0, -6, 6] },
      RightArm: { e: [24, -16, 26] }, RightForeArm: { e: [-28, 10, 0] }, RightHand: { e: [0, 6, -6] },
      ...relaxed('Left'), ...relaxed('Right'),
    },
  },
  rideAir: {
    // in the air: legs extended a little, trunk tall, arms spread for balance
    label: 'Ride: air', ground: true, hidden: true,
    spec: {
      Hips: { e: [8, 8, 0] },
      LeftUpLeg: { e: [-30, -6, 17] }, RightUpLeg: { e: [-30, 6, -17] },
      LeftLeg: { e: [52, 0, 0] }, RightLeg: { e: [52, 0, 0] },
      LeftFoot: { e: [-22, 4, -16] }, RightFoot: { e: [-22, -4, 16] },
      Spine: { e: [2, 4, 0] }, Spine1: { e: [0, 4, 0] }, Spine2: { e: [-4, 6, 0] },
      Neck: { e: [4, 28, 0] }, Head: { e: [6, 32, 0] },
      LeftArm: { e: [6, 12, 14] }, LeftForeArm: { e: [-12, -8, 0] }, LeftHand: { e: [0, -6, 6] },
      RightArm: { e: [-2, -10, -12] }, RightForeArm: { e: [-12, 8, 0] }, RightHand: { e: [0, 6, -6] },
      ...relaxed('Left'), ...relaxed('Right'),
    },
  },
  rideTuck: {
    // tucked: knees pulled up to the chest (the hips come down to the board), arms wrapped forward
    label: 'Ride: tuck', ground: true, hidden: true,
    spec: {
      Hips: { e: [30, 8, 0] },
      LeftUpLeg: { e: [-96, -6, 18] }, RightUpLeg: { e: [-96, 6, -18] },
      LeftLeg: { e: [128, 0, 0] }, RightLeg: { e: [128, 0, 0] },
      LeftFoot: { e: [-30, 4, -16] }, RightFoot: { e: [-30, -4, 16] },
      Spine: { e: [16, 4, 0] }, Spine1: { e: [12, 4, 0] }, Spine2: { e: [8, 6, 0] },
      Neck: { e: [-14, 26, 0] }, Head: { e: [-12, 30, 0] },
      LeftArm: { e: [52, 26, -30] }, LeftForeArm: { e: [-58, -10, 0] }, LeftHand: { e: [0, -6, 6] },
      RightArm: { e: [48, -22, 30] }, RightForeArm: { e: [-56, 10, 0] }, RightHand: { e: [0, 6, -6] },
      ...relaxed('Left'), ...relaxed('Right'),
    },
  },

  // --- poses after reference pictures (the body's pose only). ground: the lowest contact (soles, toes, knees, hands)
  // is put on the floor after the spec; gun: shows the handgun prop in the right hand.
  lunge: {
    label: 'Low lunge (hand down)', ground: true,
    // a wide side lunge: the left leg folded deep under the body with the knee out, the right leg stretched straight
    // out to the side; the trunk bent forward over the bent knee, the right hand planted on the floor in front, the left
    // fist up by the shoulder as a guard, the head up to look ahead
    spec: {
      Hips: { e: [28, 16, 0] },
      Spine: { e: [16, -4, 0] }, Spine1: { e: [12, -4, 0] }, Spine2: { e: [6, -2, 0] }, Neck: { e: [-24, -4, 0] }, Head: { e: [-34, -8, 0] },
      LeftUpLeg: { e: [-82, 0, 34] }, LeftLeg: { e: [126, 0, 0] }, LeftFoot: { e: [-28, 0, -10] },
      RightUpLeg: { e: [8, 0, -70] }, RightLeg: { e: [2, 0, 0] }, RightFoot: { e: [6, 0, 26] },
      RightArm: { pe: [-15, 52, 0] }, RightForeArm: { e: [-4, 0, 0] }, RightHand: { e: [-60, 0, 0] }, ...openHand('Right'),
      LeftArm: { pe: [80, 118, 90] }, LeftForeArm: { e: [-118, -10, 0] }, LeftHand: { e: [0, 0, 0] },
      ...fingersCurl('Left', [[70, 90, 60], [75, 95, 60], [78, 95, 60], [80, 95, 60]], [15, -20, 30]),
    },
  },
  seiza: {
    label: 'Seiza (head bowed)', ground: true,
    // sitting back on the heels, the tops of the feet on the floor; the back rounded a little, the head bowed, the eyes
    // down; the hands resting on the thighs
    spec: {
      Spine: { e: [8, 0, 0] }, Spine1: { e: [8, 0, 0] }, Spine2: { e: [4, 0, 0] }, Neck: { e: [18, 0, 0] }, Head: { e: [22, 4, 0] },
      LeftUpLeg: { e: [-92, 2, 6] }, LeftLeg: { e: [148, 0, 0] }, LeftFoot: { e: [42, 0, 0] }, LeftToeBase: { e: [10, 0, 0] },
      RightUpLeg: { e: [-92, -2, -6] }, RightLeg: { e: [148, 0, 0] }, RightFoot: { e: [42, 0, 0] }, RightToeBase: { e: [10, 0, 0] },
      LeftArm: { pe: [20, 34, 0] }, LeftForeArm: { e: [-62, -8, 0] }, LeftHand: { e: [10, -6, 0] }, ...relaxed('Left'),
      RightArm: { pe: [20, 26, 0] }, RightForeArm: { e: [-70, 8, 0] }, RightHand: { e: [10, 6, 0] }, ...relaxed('Right'),
    },
  },
  leapAim: {
    label: 'Leap and aim', hipsY: 0.32, gun: true,
    // in the air: the left knee drawn up high, the right leg trailing down and back; the trunk turned toward the gun,
    // the right arm straight out and up to the side with the handgun, the left hand open out low for balance
    spec: {
      Hips: { e: [-4, -12, 4] },
      Spine: { e: [-2, -8, 4] }, Spine1: { e: [-2, -8, 2] }, Spine2: { e: [0, -4, 0] }, Neck: { e: [0, -14, 0] }, Head: { e: [-6, -22, -6] },
      LeftUpLeg: { e: [-98, 8, 10] }, LeftLeg: { e: [112, 0, 0] }, LeftFoot: { e: [20, 0, 0] },
      RightUpLeg: { e: [14, -4, -8] }, RightLeg: { e: [38, 0, 0] }, RightFoot: { e: [34, 0, 0] }, RightToeBase: { e: [-10, 0, 0] },
      RightArm: { pe: [55, 108, 0] }, RightForeArm: { e: [-4, 0, 0] }, RightHand: { e: [0, 0, 0] },
      ...fingersCurl('Right', [[15, 20, 10], [75, 85, 45], [78, 85, 45], [80, 80, 45]], [10, -10, 25]),
      LeftArm: { pe: [100, 42, 20] }, LeftForeArm: { e: [-28, -10, 0] }, LeftHand: { e: [0, -10, -20] }, ...openHand('Left'),
    },
  },
  handHip: {
    label: 'Hand on hip', comX: -0.05,
    // standing with the weight on the right leg, the left leg eased out; the right hand on the hip with the elbow out,
    // the left arm hanging; the head tilted a touch, a level look
    spec: {
      Hips: { e: [0, -4, 3] },
      Spine: { e: [1, 2, -3] }, Spine1: { e: [0, 1, -2] }, Spine2: { e: [0, 1, 1.5] },
      Neck: { e: [-1, -2, 1] }, Head: { e: [2, -4, 4] },
      RightUpLeg: { e: [0, -5, 5] }, RightLeg: { e: [1, 0, 0] }, RightFoot: { e: [-4, 0, -5] },
      LeftUpLeg: { e: [-6, 10, -12] }, LeftLeg: { e: [9, 0, 0] }, LeftFoot: { e: [-6, 0, 12] },
      RightShoulder: { e: [0, 0, 3] },
      RightArm: { pe: [100, 55, -71] }, RightForeArm: { e: [-112, 0, 0] }, RightHand: { e: [0, 0, 0] },
      ...fingersCurl('Right', [[20, 30, 15], [22, 32, 15], [25, 32, 15], [28, 32, 15]], [0, -10, 10]),
      LeftShoulder: { e: [0, 0, -2] },
      LeftArm: { e: [-3, 6, -30] }, LeftForeArm: { e: [-12, -10, 0] }, LeftHand: { e: [0, -8, 9] }, ...relaxed('Left'),
    },
  },

  // ---- two poses from the user's reference pictures (the body positions only)
  kneelDraw: {
    label: 'Kneel, gun low', ground: true, gun: true, view: [[1.2, 0.7, 2.4], [0, 0.6, 0]],
    // down on the left knee, the right foot planted ahead; the right forearm across the raised knee with the pistol
    // hanging low; the left arm straight down to the floor, palm flat; the trunk leant in, the head up
    spec: {
      Hips: { e: [22, -10, -12] }, Spine: { e: [14, -4, -14] }, Spine1: { e: [8, -2, -12] }, Spine2: { e: [4, 0, -8] }, Neck: { e: [-24, 6, 18] }, Head: { e: [-26, 8, 16] },
      RightUpLeg: { e: [-112, 0, -16] }, RightLeg: { e: [132, 0, 0] }, RightFoot: { e: [-20, 0, 0] },
      LeftUpLeg: { e: [-48, 0, 12] }, LeftLeg: { e: [138, 0, 0] }, LeftFoot: { e: [30, 0, 0] }, LeftToeBase: { e: [-40, 0, 0] },
      RightShoulder: { e: [0, -4, 0] }, RightArm: { pe: [10, 40, 0] }, RightForeArm: { e: [-50, -25, 0] }, RightHand: { e: [30, 0, 0] },
      LeftShoulder: { e: [0, 0, -10] }, LeftArm: { pe: [35, 72, 0] }, LeftForeArm: { e: [-2, 0, 0] }, LeftHand: { e: [-80, 0, 0] }, ...openHand('Left'),
    },
  },
  floatKnee: {
    label: 'Floating, knee up', hipsY: 0.32, view: [[1.9, 0.9, 2.2], [0, 1.15, 0]],
    // in the air, leaning back: the right knee drawn up high and across, the left leg hanging with the shin folded
    // back; both arms down and out from the body, hands open; the chin lifted, the head tilted
    spec: {
      Hips: { e: [-16, 10, 0] }, Spine: { e: [-6, 4, 4] }, Spine1: { e: [-4, 2, 3] }, Spine2: { e: [-2, 0, 2] }, Neck: { e: [-10, -4, -4] }, Head: { e: [-16, -6, -8] },
      RightUpLeg: { e: [-96, -6, 14] }, RightLeg: { e: [104, 0, 0] }, RightFoot: { e: [24, 0, 0] },
      LeftUpLeg: { e: [-18, 4, 4] }, LeftLeg: { e: [96, 0, 0] }, LeftFoot: { e: [32, 0, 0] }, LeftToeBase: { e: [10, 0, 0] },
      RightArm: { pe: [80, 32, 0] }, RightForeArm: { e: [-20, 0, 0] }, RightHand: { e: [-10, 0, 25] }, ...openHand('Right'),
      LeftArm: { pe: [70, 38, 0] }, LeftForeArm: { e: [-24, 0, 0] }, LeftHand: { e: [-10, 0, -25] }, ...openHand('Left'),
    },
  },
  ascend: {
    label: 'Ascending, arched', hipsY: 0.45, view: [[-2.0, 0.5, -2.0], [0, 1.3, 0]],
    // rising through the air: the back arched and the head thrown back; the left arm reaching straight up with the
    // wrist bent back, the right arm trailing down and behind with the fingers spread; the left knee drawn up and
    // out with the foot tucked against the right shin, the right leg long with the foot pointed
    spec: {
      Hips: { e: [-10, -14, 0] }, Spine: { e: [-14, -4, 0] }, Spine1: { e: [-12, -4, 0] }, Spine2: { e: [-10, -2, 0] }, Neck: { e: [-24, 10, 0] }, Head: { e: [-30, 14, 6] },
      LeftUpLeg: { e: [-58, -10, 22] }, LeftLeg: { e: [122, 0, 0] }, LeftFoot: { e: [40, 0, 0] }, LeftToeBase: { e: [20, 0, 0] },
      RightUpLeg: { e: [10, 0, -4] }, RightLeg: { e: [8, 0, 0] }, RightFoot: { e: [52, 0, 0] }, RightToeBase: { e: [20, 0, 0] },
      LeftShoulder: { e: [0, 0, 14] }, LeftArm: { pe: [30, 162, 0] }, LeftForeArm: { e: [-18, 0, 0] }, LeftHand: { e: [-40, 0, 0] }, ...openHand('Left'),
      RightArm: { pe: [125, 42, 0] }, RightForeArm: { e: [-24, 0, 0] }, RightHand: { e: [24, 0, 0] }, ...openHand('Right'),
    },
  },

  // ---- ten poses from the user's second set of reference pictures (the body positions only; labels are our own)
  leapPasse: {
    label: 'Leap, knee drawn', hipsY: 0.5, view: [[6.32, 1.98, -0.23], [0, 1.0, 0]],
    // mid-air, the trunk tall: the right knee drawn high with the foot pointed under it, the left leg long behind;
    // both arms swept up and back, wrists soft; the head turned down over the shoulder
    spec: {
      ChestUpper: { e: [-1, -2, -2] },
      RightShoulder: { e: [-8, -6, -3] },
      LeftShoulder: { e: [4, 14, 6] },
      Hips: { e: [-5, -4, 4] }, Spine: { e: [23, 1, 0] }, Spine1: { e: [20, 5, 5] }, Spine2: { e: [-6, 16, 4] }, Neck: { e: [10, 14, -5] }, Head: { e: [19, 15, -5] },
      RightUpLeg: { e: [-112, 34, -5] }, RightLeg: { e: [117, 0, 0] }, RightFoot: { e: [53, -21, 35] }, RightToeBase: { e: [32, -16, -4] },
      LeftUpLeg: { e: [-11, -23, 32] }, LeftLeg: { e: [-2, 0, 0] }, LeftFoot: { e: [58, -13, 15] }, LeftToeBase: { e: [37, -8, -6] },
      RightArm: { pe: [145, 91, 4] }, RightForeArm: { e: [-4, -11, 1] }, RightHand: { e: [-30, 0, -17] }, ...openHand('Right'),
      LeftArm: { pe: [144, 104, 6] }, LeftForeArm: { e: [-27, -7, 8] }, LeftHand: { e: [-29, -3, -1] }, ...openHand('Left'),
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
      LeftHandIndex1: { e: [0, 0, -4] },
      LeftHandIndex2: { e: [0, 0, -6] },
      LeftHandIndex3: { e: [0, 0, -4] },
      LeftHandMiddle1: { e: [0, 0, -6] },
      LeftHandMiddle2: { e: [0, 0, -8] },
      LeftHandMiddle3: { e: [0, 0, -5] },
      LeftHandRing1: { e: [0, 0, -8] },
      LeftHandRing2: { e: [0, 0, -9] },
      LeftHandRing3: { e: [0, 0, -6] },
      LeftHandPinky1: { e: [0, 0, -10] },
      LeftHandPinky2: { e: [0, 0, -10] },
      LeftHandPinky3: { e: [0, 0, -7] },
      LeftHandThumb1: { e: [0, 12, 10] },
    },
  },
  archJump: {
    label: 'Arched jump, heels up', hipsY: 0.55, view: [[-5.82, 0.67, 2.63], [0, 1.0, 0]],
    // in the air with the chest thrown up and the head back; both knees folded so the heels come up behind; the
    // arms hanging back and down with the fingers open
    spec: {
      RightToeBase: { e: [10, -21, -16] },
      LeftToeBase: { e: [3, 0, -1] },
      ChestUpper: { e: [0, -11, 1] },
      RightShoulder: { e: [9, -9, -6] },
      LeftShoulder: { e: [7, 19, -8] },
      Hips: { e: [-16, 7, -5] }, Spine: { e: [-14, 2, 7] }, Spine1: { e: [-6, 5, 4] }, Spine2: { e: [10, -5, 2] }, Neck: { e: [-32, 7, -5] }, Head: { e: [-23, 5, 1] },
      RightUpLeg: { e: [-14, 6, -38] }, RightLeg: { e: [138, 0, 0] }, RightFoot: { e: [20, -33, 23] },
      LeftUpLeg: { e: [20, -14, 34] }, LeftLeg: { e: [111, 0, 0] }, LeftFoot: { e: [40, -14, -5] },
      RightArm: { pe: [120, 67, 9] }, RightForeArm: { e: [-17, 4, -10] }, RightHand: { e: [-7, -6, 4] }, ...openHand('Right'),
      LeftArm: { pe: [132, 56, 18] }, LeftForeArm: { e: [-11, -4, 32] }, LeftHand: { e: [-15, -1, 34] }, ...openHand('Left'),
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
      LeftHandIndex1: { e: [0, 0, -4] },
      LeftHandIndex2: { e: [0, 0, -6] },
      LeftHandIndex3: { e: [0, 0, -4] },
      LeftHandMiddle1: { e: [0, 0, -6] },
      LeftHandMiddle2: { e: [0, 0, -8] },
      LeftHandMiddle3: { e: [0, 0, -5] },
      LeftHandRing1: { e: [0, 0, -8] },
      LeftHandRing2: { e: [0, 0, -9] },
      LeftHandRing3: { e: [0, 0, -6] },
      LeftHandPinky1: { e: [0, 0, -10] },
      LeftHandPinky2: { e: [0, 0, -10] },
      LeftHandPinky3: { e: [0, 0, -7] },
      LeftHandThumb1: { e: [0, 12, 10] },
    },
  },
  handSplit: {
    label: 'One-hand split', ground: true, view: [[-5.21, 4.43, 1.45], [0, 1.0, 0]],
    // upside down on the right hand, the body tipped sideways; the legs split wide; the left hand catches the
    // left ankle up top; the head turned to look out
    spec: {
      RightToeBase: { e: [5, -1, 1] },
      LeftToeBase: { e: [1, -3, -2] },
      ChestUpper: { e: [-2, -14, -5] },
      RightShoulder: { e: [-4, -3, -2] },
      LeftShoulder: { e: [-3, -1, -6] },
      Hips: { e: [195, 50, -23] }, Spine: { e: [-12, 0, -13] }, Spine1: { e: [-6, -4, -12] }, Spine2: { e: [-4, 5, -16] }, Neck: { e: [11, -2, -23] }, Head: { e: [-7, 20, -7] },
      RightUpLeg: { e: [19, 26, -26] }, RightLeg: { e: [-2, 0, 0] }, RightFoot: { e: [46, 15, -3] },
      LeftUpLeg: { e: [2, 20, 40] }, LeftLeg: { e: [9, 0, 0] }, LeftFoot: { e: [27, -35, 4] },
      RightArm: { pe: [86, 129, -1] }, RightForeArm: { e: [1, -1, 1] }, RightHand: { e: [-83, 12, -31] }, ...openHand('Right'),
      LeftArm: { pe: [99, 113, 1] }, LeftForeArm: { e: [-30, 9, 5] }, LeftHand: { e: [-22, -4, -2] },
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
    },
  },
  handFreeze: {
    label: 'One-hand freeze', ground: true, view: [[5.72, 0.20, -2.11], [0, 1.0, 0]],
    // balanced on the right hand with the body inverted, the knees folded and pulled over; the left arm reaching
    // up past the feet; the face toward the camera
    spec: {
      RightToeBase: { e: [40, -1, 7] },
      LeftToeBase: { e: [4, 2, 0] },
      ChestUpper: { e: [-2, -17, -4] },
      RightShoulder: { e: [-8, 10, 8] },
      LeftShoulder: { e: [10, -15, 5] },
      Hips: { e: [194, 24, -29] }, Spine: { e: [1, 0, -16] }, Spine1: { e: [-1, -4, -15] }, Spine2: { e: [-4, 9, -15] }, Neck: { e: [-17, -9, -9] }, Head: { e: [-19, -9, -2] },
      RightUpLeg: { e: [-35, -32, -22] }, RightLeg: { e: [39, 0, 0] }, RightFoot: { e: [48, 5, 36] },
      LeftUpLeg: { e: [-29, 29, 53] }, LeftLeg: { e: [46, 0, 0] }, LeftFoot: { e: [41, 0, -2] },
      RightArm: { pe: [79, 131, -12] }, RightForeArm: { e: [-1, 0, -8] }, RightHand: { e: [-63, -28, -9] }, ...openHand('Right'),
      LeftArm: { pe: [109, 116, 4] }, LeftForeArm: { e: [0, 8, 20] }, LeftHand: { e: [-48, -10, 31] }, ...openHand('Left'),
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
      LeftHandIndex1: { e: [0, 0, -4] },
      LeftHandIndex2: { e: [0, 0, -6] },
      LeftHandIndex3: { e: [0, 0, -4] },
      LeftHandMiddle1: { e: [0, 0, -6] },
      LeftHandMiddle2: { e: [0, 0, -8] },
      LeftHandMiddle3: { e: [0, 0, -5] },
      LeftHandRing1: { e: [0, 0, -8] },
      LeftHandRing2: { e: [0, 0, -9] },
      LeftHandRing3: { e: [0, 0, -6] },
      LeftHandPinky1: { e: [0, 0, -10] },
      LeftHandPinky2: { e: [0, 0, -10] },
      LeftHandPinky3: { e: [0, 0, -7] },
      LeftHandThumb1: { e: [0, 12, 10] },
    },
  },
  palmsOut: {
    label: 'Palms to the lens', ground: true, view: [[-0.23, 4.28, 0.85], [0, 1.0, 0]],
    // standing, both arms pushed up and out at the camera above, palms open and fingers spread; the chin lifted
    spec: {
      RightToeBase: { e: [0, 0, 0] },
      LeftToeBase: { e: [0, 0, 0] },
      ChestUpper: { e: [13, -17, 0] },
      RightShoulder: { e: [0, 15, 3] },
      LeftShoulder: { e: [6, -15, 0] },
      Spine: { e: [25, -1, -5] }, Spine1: { e: [-3, 4, 5] }, Neck: { e: [-11, 7, 4] }, Head: { e: [-22, 0, 1] },
      RightUpLeg: { e: [15, 21, 10] }, LeftUpLeg: { e: [11, 16, -13] },
      RightArm: { pe: [18, 120, 11] }, RightForeArm: { e: [-53, 63, 21] }, RightHand: { e: [-95, 5, -28] }, ...openHand('Right'),
      LeftArm: { pe: [3, 145, -5] }, LeftForeArm: { e: [-43, -19, -20] }, LeftHand: { e: [-42, 36, -13] }, ...openHand('Left'),
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
      LeftHandIndex1: { e: [0, 0, -4] },
      LeftHandIndex2: { e: [0, 0, -6] },
      LeftHandIndex3: { e: [0, 0, -4] },
      LeftHandMiddle1: { e: [0, 0, -6] },
      LeftHandMiddle2: { e: [0, 0, -8] },
      LeftHandMiddle3: { e: [0, 0, -5] },
      LeftHandRing1: { e: [0, 0, -8] },
      LeftHandRing2: { e: [0, 0, -9] },
      LeftHandRing3: { e: [0, 0, -6] },
      LeftHandPinky1: { e: [0, 0, -10] },
      LeftHandPinky2: { e: [0, 0, -10] },
      LeftHandPinky3: { e: [0, 0, -7] },
      LeftHandThumb1: { e: [0, 12, 10] },
      Hips: { e: [-23, -24, -5] },
      Spine2: { e: [-8, 17, -2] },
      RightLeg: { e: [21, 0, 0] },
      RightFoot: { e: [0, 0, 0] },
      LeftLeg: { e: [25, 0, 0] },
      LeftFoot: { e: [1, 0, 0] },
    },
  },
  sideBend: {
    label: 'Wide stance, side bend', ground: true, view: [[5.54, 2.59, 2.78], [0, 1.0, 0]],
    // legs straight and set wide, the trunk tipped hard to the right; the right hand on the right thigh, the left
    // arm curled over the head with the hand by the face
    spec: {
      RightToeBase: { e: [-12, 2, -2] },
      LeftToeBase: { e: [-11, 0, 3] },
      ChestUpper: { e: [-1, -3, 0] },
      RightShoulder: { e: [6, -1, -6] },
      LeftShoulder: { e: [-6, -7, -13] },
      Hips: { e: [-3, 14, -13] }, Spine: { e: [-5, 1, -15] }, Spine1: { e: [12, -6, -14] }, Spine2: { e: [5, -5, -8] }, Neck: { e: [-13, -25, 18] }, Head: { e: [-8, -21, -4] },
      RightUpLeg: { e: [-7, 5, 1] }, RightLeg: { e: [10, 0, 0] }, RightFoot: { e: [6, 19, 25] },
      LeftUpLeg: { e: [11, 30, 24] }, LeftLeg: { e: [10, 0, 0] }, LeftFoot: { e: [16, 25, -22] },
      RightArm: { pe: [-36, -57, -4] }, RightForeArm: { e: [-7, -57, 14] }, RightHand: { e: [24, -11, 25] }, ...openHand('Right'),
      LeftArm: { pe: [106, 98, -4] }, LeftForeArm: { e: [-59, 20, 38] }, LeftHand: { e: [27, -18, 48] }, ...relaxed('Left'),
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
      LeftHandIndex1: { e: [0, 0, -8] },
      LeftHandIndex2: { e: [0, 0, -12] },
      LeftHandIndex3: { e: [0, 0, -8] },
      LeftHandMiddle1: { e: [0, 0, -12] },
      LeftHandMiddle2: { e: [0, 0, -16] },
      LeftHandMiddle3: { e: [0, 0, -9] },
      LeftHandRing1: { e: [0, 0, -16] },
      LeftHandRing2: { e: [0, 0, -18] },
      LeftHandRing3: { e: [0, 0, -10] },
      LeftHandPinky1: { e: [0, 0, -20] },
      LeftHandPinky2: { e: [0, 0, -20] },
      LeftHandPinky3: { e: [0, 0, -12] },
      LeftHandThumb1: { e: [0, 5, 5] },
    },
  },
  whirlKick: {
    label: 'Whirl, heel kicked back', ground: true, view: [[-1.05, 1.14, 3.23], [0, 1.0, 0]],
    // on the bent left leg, the right heel kicked up behind; the trunk curled forward and twisted; the right arm
    // flung forward and low, the left arm folded over the head behind
    spec: {
      RightToeBase: { e: [1, -1, 1] },
      LeftToeBase: { e: [6, -3, -2] },
      ChestUpper: { e: [0, -1, 11] },
      RightShoulder: { e: [-13, -1, 13] },
      LeftShoulder: { e: [9, 4, 26] },
      Hips: { e: [8, 16, -21] }, Spine: { e: [13, 2, 13] }, Spine1: { e: [-4, 4, 14] }, Spine2: { e: [-2, -12, 18] }, Neck: { e: [22, -6, 17] }, Head: { e: [14, 1, 11] },
      LeftUpLeg: { e: [-47, 9, -28] }, LeftLeg: { e: [-1, 0, 0] }, LeftFoot: { e: [3, 18, 5] },
      RightUpLeg: { e: [-31, 39, -38] }, RightLeg: { e: [156, 0, 0] }, RightFoot: { e: [16, 7, 7] },
      RightArm: { pe: [54, 104, 21] }, RightForeArm: { e: [-29, 8, -19] }, RightHand: { e: [-42, -2, -12] }, ...openHand('Right'),
      LeftArm: { pe: [114, 135, 1] }, LeftForeArm: { e: [-111, -2, -17] }, LeftHand: { e: [-23, -6, 27] }, ...relaxed('Left'),
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
      LeftHandIndex1: { e: [0, 0, -8] },
      LeftHandIndex2: { e: [0, 0, -12] },
      LeftHandIndex3: { e: [0, 0, -8] },
      LeftHandMiddle1: { e: [0, 0, -12] },
      LeftHandMiddle2: { e: [0, 0, -16] },
      LeftHandMiddle3: { e: [0, 0, -9] },
      LeftHandRing1: { e: [0, 0, -16] },
      LeftHandRing2: { e: [0, 0, -18] },
      LeftHandRing3: { e: [0, 0, -10] },
      LeftHandPinky1: { e: [0, 0, -20] },
      LeftHandPinky2: { e: [0, 0, -20] },
      LeftHandPinky3: { e: [0, 0, -12] },
      LeftHandThumb1: { e: [0, 5, 5] },
    },
  },
  lowStride: {
    label: 'Low stride, arms open', ground: true, view: [[-0.94, 0.20, 1.42], [0, 1.0, 0]],
    // a deep step forward on the right foot, the left leg trailing behind; the trunk leant over the front knee;
    // both arms bent and held out low at the sides; the head down
    spec: {
      RightToeBase: { e: [12, 15, 8] },
      ChestUpper: { e: [8, -10, 11] },
      RightShoulder: { e: [9, -1, -6] },
      LeftShoulder: { e: [17, 15, 19] },
      Hips: { e: [22, 16, -4] }, Spine: { e: [-12, 0, -12] }, Spine1: { e: [-6, -2, 10] }, Spine2: { e: [9, 2, -9] }, Neck: { e: [3, 12, -13] }, Head: { e: [10, -4, -3] },
      RightUpLeg: { e: [-51, -8, -3] }, RightLeg: { e: [48, 0, 0] }, RightFoot: { e: [41, 20, 14] },
      LeftUpLeg: { e: [25, 0, 6] }, LeftLeg: { e: [50, 0, 0] }, LeftFoot: { e: [30, 0, 0] }, LeftToeBase: { e: [-30, 0, 0] },
      RightArm: { pe: [98, 48, -42] }, RightForeArm: { e: [-48, -6, 18] }, RightHand: { e: [-13, 1, 0] }, ...openHand('Right'),
      LeftArm: { pe: [126, 93, 53] }, LeftForeArm: { e: [-79, -10, 56] }, LeftHand: { e: [-8, -3, 2] }, ...openHand('Left'),
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
      LeftHandIndex1: { e: [0, 0, -4] },
      LeftHandIndex2: { e: [0, 0, -6] },
      LeftHandIndex3: { e: [0, 0, -4] },
      LeftHandMiddle1: { e: [0, 0, -6] },
      LeftHandMiddle2: { e: [0, 0, -8] },
      LeftHandMiddle3: { e: [0, 0, -5] },
      LeftHandRing1: { e: [0, 0, -8] },
      LeftHandRing2: { e: [0, 0, -9] },
      LeftHandRing3: { e: [0, 0, -6] },
      LeftHandPinky1: { e: [0, 0, -10] },
      LeftHandPinky2: { e: [0, 0, -10] },
      LeftHandPinky3: { e: [0, 0, -7] },
      LeftHandThumb1: { e: [0, 12, 10] },
    },
  },
  fallBack: {
    label: 'Falling back, arms wide', hipsY: 0.55, view: [[1.29, 4.03, 0.85], [0, 1.0, 0]],
    // dropping backward through the air: the trunk tipped back, the right knee lifted and bent, the left leg
    // hanging; both arms thrown out wide with the hands open
    spec: {
      RightToeBase: { e: [-1, 3, 2] },
      LeftToeBase: { e: [4, 2, 0] },
      ChestUpper: { e: [0, 0, -1] },
      RightShoulder: { e: [0, 7, 5] },
      LeftShoulder: { e: [1, 0, 2] },
      Hips: { e: [-14, 5, 1] }, Spine: { e: [-1, 4, -12] }, Spine1: { e: [-10, 1, 11] }, Neck: { e: [7, 8, -7] }, Head: { e: [6, 4, -2] },
      RightUpLeg: { e: [-29, -26, -17] }, RightLeg: { e: [35, 0, 0] }, RightFoot: { e: [-15, 15, 4] },
      LeftUpLeg: { e: [-21, 16, -1] }, LeftLeg: { e: [19, 0, 0] }, LeftFoot: { e: [39, 13, 1] },
      RightArm: { pe: [48, 98, 0] }, RightForeArm: { e: [-34, 17, 13] }, RightHand: { e: [-10, -7, -8] }, ...openHand('Right'),
      LeftArm: { pe: [60, 64, -5] }, LeftForeArm: { e: [-39, -16, -10] }, LeftHand: { e: [-21, -11, 2] }, ...openHand('Left'),
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
      LeftHandIndex1: { e: [0, 0, -4] },
      LeftHandIndex2: { e: [0, 0, -6] },
      LeftHandIndex3: { e: [0, 0, -4] },
      LeftHandMiddle1: { e: [0, 0, -6] },
      LeftHandMiddle2: { e: [0, 0, -8] },
      LeftHandMiddle3: { e: [0, 0, -5] },
      LeftHandRing1: { e: [0, 0, -8] },
      LeftHandRing2: { e: [0, 0, -9] },
      LeftHandRing3: { e: [0, 0, -6] },
      LeftHandPinky1: { e: [0, 0, -10] },
      LeftHandPinky2: { e: [0, 0, -10] },
      LeftHandPinky3: { e: [0, 0, -7] },
      LeftHandThumb1: { e: [0, 12, 10] },
      Spine2: { e: [-7, 17, 0] },
    },
  },
  tuckLeap: {
    label: 'Tuck leap, hands back', hipsY: 0.6, view: [[-4.37, 0.20, -3.19], [0, 1.0, 0]],
    // flying forward with the knees pulled up to the chest and the trunk pitched over them; both arms swept back
    // behind with the fingers spread; the chin up, looking ahead
    spec: {
      RightToeBase: { e: [0, -2, -1] },
      LeftToeBase: { e: [9, 10, 1] },
      ChestUpper: { e: [7, -2, 11] },
      RightShoulder: { e: [-2, -21, 8] },
      LeftShoulder: { e: [-6, 23, 21] },
      Hips: { e: [17, -6, -9] }, Spine: { e: [-1, -1, -12] }, Spine1: { e: [11, -5, 3] }, Spine2: { e: [21, -11, 14] }, Neck: { e: [-11, 2, -15] }, Head: { e: [-20, 6, -2] },
      RightUpLeg: { e: [-78, 12, 14] }, RightLeg: { e: [111, 0, 0] }, RightFoot: { e: [5, -19, -12] },
      LeftUpLeg: { e: [-86, -10, 21] }, LeftLeg: { e: [123, 0, 0] }, LeftFoot: { e: [44, 8, 6] },
      RightArm: { pe: [152, 57, 14] }, RightForeArm: { e: [-27, 9, -13] }, RightHand: { e: [-38, -2, -8] }, ...openHand('Right'),
      LeftArm: { pe: [183, 46, -31] }, LeftForeArm: { e: [-19, -5, -15] }, LeftHand: { e: [-20, 5, -34] }, ...openHand('Left'),
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
      LeftHandIndex1: { e: [0, 0, -4] },
      LeftHandIndex2: { e: [0, 0, -6] },
      LeftHandIndex3: { e: [0, 0, -4] },
      LeftHandMiddle1: { e: [0, 0, -6] },
      LeftHandMiddle2: { e: [0, 0, -8] },
      LeftHandMiddle3: { e: [0, 0, -5] },
      LeftHandRing1: { e: [0, 0, -8] },
      LeftHandRing2: { e: [0, 0, -9] },
      LeftHandRing3: { e: [0, 0, -6] },
      LeftHandPinky1: { e: [0, 0, -10] },
      LeftHandPinky2: { e: [0, 0, -10] },
      LeftHandPinky3: { e: [0, 0, -7] },
      LeftHandThumb1: { e: [0, 12, 10] },
    },
  },

  // ---- four more from the third set of reference pictures (fitted to marked joints, see README)
  highKick: {
    label: 'High side kick', ground: true, view: [[1.01, 0.20, 2.40], [0, 1.0, 0]],
    // on the straight left leg, the right leg kicked straight up past the head; the trunk tipped away from it; the left fist guarding by the chin, the right arm trailing low behind
    spec: {
      RightToeBase: { e: [5, -11, -4] },
      LeftToeBase: { e: [9, 3, 0] },
      ChestUpper: { e: [-2, -7, 0] },
      RightShoulder: { e: [0, 0, -1] },
      LeftShoulder: { e: [3, 2, 6] },
      Hips: { e: [-10, 37, -13] }, Spine: { e: [3, 4, -11] }, Spine1: { e: [13, 4, -12] }, Spine2: { e: [5, -1, 0] }, Neck: { e: [-16, 7, 1] }, Head: { e: [5, 15, 11] },
      RightUpLeg: { e: [-107, 16, -6] }, RightLeg: { e: [34, 0, 0] }, RightFoot: { e: [12, -9, -33] }, LeftUpLeg: { e: [-14, 7, 4] }, LeftLeg: { e: [-1, 0, 0] }, LeftFoot: { e: [36, 10, 12] },
      LeftArm: { pe: [64, 44, -7] }, LeftForeArm: { e: [-118, 12, 0] }, LeftHand: { e: [-1, 3, 10] }, RightArm: { pe: [134, 58, -5] }, RightForeArm: { e: [-1, -13, -7] }, RightHand: { e: [20, -15, -6] },
      ...fingersCurl('Left', [[30, 50, 30], [40, 60, 30], [45, 60, 30], [50, 60, 30]], [10, -10, 20]), ...openHand('Right'),
    },
  },
  floatOpen: {
    label: 'Floating, arms open', hipsY: 0.3, view: [[0.15, 4.85, 5.11], [0, 1.0, 0]],
    // hanging in the air, legs together with the feet pointed; both arms open and low at the sides, palms up
    spec: {
      RightToeBase: { e: [6, 2, 2] },
      LeftToeBase: { e: [13, 1, -2] },
      ChestUpper: { e: [-5, 2, 0] },
      RightShoulder: { e: [-1, 1, 5] },
      LeftShoulder: { e: [-1, -4, -4] },
      Spine: { e: [-1, -1, 2] }, Neck: { e: [9, -1, 1] }, Head: { e: [9, 1, -1] }, RightArm: { pe: [65, 54, 5] }, RightForeArm: { e: [-29, 15, -1] }, RightHand: { e: [-14, 15, -14] },
      LeftArm: { pe: [68, 50, 5] }, LeftForeArm: { e: [-29, -15, 3] }, LeftHand: { e: [-14, -14, 17] }, RightUpLeg: { e: [-1, -1, 16] }, RightLeg: { e: [-2, 0, 0] }, RightFoot: { e: [51, -2, 3] },
      LeftUpLeg: { e: [6, 15, -7] }, LeftLeg: { e: [0, 0, 0] }, LeftFoot: { e: [55, 0, 4] }, Hips: { e: [-2, 3, -3] }, Spine1: { e: [-10, 0, 4] }, Spine2: { e: [-8, -2, -2] },
      ...openHand('Right'), ...openHand('Left'),
    },
  },
  hangSlump: {
    label: 'Hanging, slumped', hipsY: 0.25, view: [[1.35, 3.51, 5.73], [0, 1.0, 0]],
    // suspended and limp: the head dropped forward, the shoulders rounded, the arms hanging slightly bent, the feet dangling
    spec: {
      RightToeBase: { e: [11, 4, 4] },
      LeftToeBase: { e: [13, -4, -4] },
      ChestUpper: { e: [8, 1, -2] },
      RightShoulder: { e: [-8, 4, -1] },
      LeftShoulder: { e: [-7, -4, 2] },
      Hips: { e: [-34, 5, 2] }, Spine: { e: [25, 4, 5] }, Spine1: { e: [27, 3, -4] }, Spine2: { e: [23, 0, 4] }, Neck: { e: [-14, 0, -1] }, Head: { e: [9, 0, 3] },
      RightArm: { pe: [51, 67, -2] }, RightForeArm: { e: [-38, 12, 4] }, RightHand: { e: [-5, 2, 2] }, LeftArm: { pe: [40, 59, -7] }, LeftForeArm: { e: [-37, -4, -2] }, LeftHand: { e: [-21, -8, -10] },
      RightUpLeg: { e: [-49, -10, 16] }, RightLeg: { e: [0, 0, 0] }, RightFoot: { e: [54, 3, 0] }, LeftUpLeg: { e: [-57, 13, 5] }, LeftLeg: { e: [11, 0, 0] }, LeftFoot: { e: [55, -3, 1] },
      ...relaxed('Right'), ...relaxed('Left'),
    },
  },
  fallReach: {
    label: 'Falling, reaching out', hipsY: 0.5, view: [[-0.70, 2.70, 2.86], [0, 1.0, 0]],
    // falling with the head thrown back: the right hand reaching out at the lens, the left arm flung up behind; the right knee folded under, the left leg trailing
    spec: {
      RightToeBase: { e: [22, -6, 2] },
      LeftToeBase: { e: [2, 2, 0] },
      ChestUpper: { e: [6, -6, 9] },
      RightShoulder: { e: [-9, -4, 12] },
      LeftShoulder: { e: [16, -3, 2] },
      Hips: { e: [-20, 12, 23] }, Spine: { e: [-7, 0, 13] }, Spine1: { e: [-5, -2, 12] }, Spine2: { e: [11, -10, 16] }, Neck: { e: [-19, 3, -7] }, Head: { e: [-20, 25, -2] },
      RightArm: { pe: [31, 92, 22] }, RightForeArm: { e: [-54, 45, -24] }, RightHand: { e: [-16, 15, 3] }, LeftArm: { pe: [48, 111, -15] }, LeftForeArm: { e: [-15, 0, -21] }, LeftHand: { e: [-1, 2, 5] },
      RightUpLeg: { e: [-72, 59, -30] }, RightLeg: { e: [156, 0, 0] }, RightFoot: { e: [51, -17, 25] }, LeftUpLeg: { e: [26, 42, -29] }, LeftLeg: { e: [39, 0, 0] }, LeftFoot: { e: [43, 17, -9] },
      ...openHand('Right'), ...openHand('Left'),
    },
  },

  // ---- more from the fourth set of reference pictures (fitted to marked joints, see README)
  kneelSpread: {
    label: 'Crouch, one knee down', ground: true, view: [[0.50, 0.20, 3.21], [0, 1.0, 0]],
    // down on the right knee, the left knee up and out, the trunk leaning in; both arms spread low to the sides, fingers open
    spec: {
      RightToeBase: { e: [1, 1, 0] },
      LeftToeBase: { e: [-5, 2, 1] },
      ChestUpper: { e: [1, -12, 4] },
      RightShoulder: { e: [-5, 3, -2] },
      LeftShoulder: { e: [-10, -10, -7] },
      Hips: { e: [5, 31, 11] }, Spine: { e: [25, 2, 12] }, Spine1: { e: [23, 1, 10] }, Spine2: { e: [14, -10, 0] }, Neck: { e: [-7, 9, -12] }, Head: { e: [-11, 5, -3] },
      RightArm: { pe: [75, 86, 7] }, RightForeArm: { e: [-26, -2, 7] }, RightHand: { e: [-19, 14, 5] }, LeftArm: { pe: [56, 99, 18] }, LeftForeArm: { e: [-19, -2, 12] }, LeftHand: { e: [-13, -14, 0] },
      RightUpLeg: { e: [-14, -16, 7] }, RightLeg: { e: [138, 0, 0] }, RightFoot: { e: [-16, -13, -4] }, LeftUpLeg: { e: [-88, -8, 22] }, LeftLeg: { e: [129, 0, 0] }, LeftFoot: { e: [-24, -6, -1] },
      ...openHand('Right'), ...openHand('Left'),
    },
  },
  flyKick: {
    label: 'Flying side kick', hipsY: 0.6, view: [[-1.04, 3.65, 1.86], [0, 1.0, 0]],
    // in the air: the right leg kicks out long and high, the left leg tucked under; the right arm trails along the kick, the left fist guards the chin
    spec: {
      RightToeBase: { e: [-1, -21, -12] },
      LeftToeBase: { e: [-49, 11, 21] },
      ChestUpper: { e: [-1, -13, 12] },
      RightShoulder: { e: [-8, -8, 7] },
      LeftShoulder: { e: [1, 1, 6] },
      Hips: { e: [10, -15, -65] }, Spine: { e: [12, 2, 14] }, Spine1: { e: [4, 3, 15] }, Spine2: { e: [0, -12, 17] }, Neck: { e: [-9, -12, 18] }, Head: { e: [5, 12, 13] },
      RightArm: { pe: [56, 85, 12] }, RightForeArm: { e: [-22, -3, -13] }, RightHand: { e: [-23, 10, -12] }, LeftArm: { pe: [78, 124, 3] }, LeftForeArm: { e: [-146, -3, -51] }, LeftHand: { e: [-2, 3, 6] },
      RightUpLeg: { e: [-22, -34, -50] }, RightLeg: { e: [12, 0, 0] }, RightFoot: { e: [-15, -17, -12] }, LeftUpLeg: { e: [-97, -67, 18] }, LeftLeg: { e: [142, 0, 0] }, LeftFoot: { e: [-27, 27, -4] },
      ...fingersCurl('Right', [[30, 50, 30], [40, 60, 30], [45, 60, 30], [50, 60, 30]], [10, -10, 20]), ...fingersCurl('Left', [[30, 50, 30], [40, 60, 30], [45, 60, 30], [50, 60, 30]], [10, -10, 20]),
    },
  },
  flyKickHigh: {
    label: 'Flying kick, fist raised', hipsY: 0.6, view: [[-5.77, 1.78, 2.65], [0, 1.0, 0]],
    // in the air, turned to the camera: one leg driven back long, the other knee tucked; one fist cocked high overhead, the other hand open low in front
    spec: {
      RightToeBase: { e: [-10, 5, 0] },
      LeftToeBase: { e: [7, 14, 5] },
      ChestUpper: { e: [-4, 5, -7] },
      RightShoulder: { e: [11, -20, -12] },
      LeftShoulder: { e: [-4, 20, 5] },
      Hips: { e: [24, -40, -21] }, Spine: { e: [-15, 9, -7] }, Spine1: { e: [-10, 6, -5] }, Spine2: { e: [-5, 14, -14] }, Neck: { e: [3, 7, -11] }, Head: { e: [-1, 7, -4] },
      RightArm: { pe: [101, 48, 20] }, RightForeArm: { e: [-50, -15, -28] }, RightHand: { e: [-4, -5, 2] }, LeftArm: { pe: [-12, 288, -20] }, LeftForeArm: { e: [-72, 4, -13] }, LeftHand: { e: [4, 1, -21] },
      RightUpLeg: { e: [-25, -14, -43] }, RightLeg: { e: [21, 0, 0] }, RightFoot: { e: [35, 6, 15] }, LeftUpLeg: { e: [-9, 14, 42] }, LeftLeg: { e: [114, 0, 0] }, LeftFoot: { e: [26, 15, 7] },
      ...fingersCurl('Right', [[30, 50, 30], [40, 60, 30], [45, 60, 30], [50, 60, 30]], [10, -10, 20]), ...openHand('Left'),
    },
  },
  lungeReach: {
    label: 'Lunge, hand thrust at the lens', ground: true, view: [[0.63, 2.06, 3.17], [0, 1.0, 0]],
    // a deep lunge toward the camera: the hand thrust straight at the lens, fingers spread; the other fist cocked high behind the head
    spec: {
      RightToeBase: { e: [8, -2, 1] },
      LeftToeBase: { e: [0, 0, 0] },
      ChestUpper: { e: [1, -14, 10] },
      RightShoulder: { e: [-19, -9, -7] },
      LeftShoulder: { e: [-12, 11, 12] },
      Hips: { e: [25, -3, -18] }, Spine: { e: [17, 4, 6] }, Spine1: { e: [19, 2, 13] }, Spine2: { e: [-7, -1, -5] }, Neck: { e: [-15, 4, -3] }, Head: { e: [-13, 1, 0] },
      RightArm: { pe: [93, 169, 29] }, RightForeArm: { e: [-112, 16, 6] }, RightHand: { e: [-18, 13, -36] }, LeftArm: { pe: [56, 107, 20] }, LeftForeArm: { e: [-4, 32, 2] }, LeftHand: { e: [4, 27, 44] },
      RightUpLeg: { e: [-2, -11, -2] }, RightLeg: { e: [-2, 0, 0] }, RightFoot: { e: [32, -15, -1] }, LeftUpLeg: { e: [-80, 0, 10] }, LeftLeg: { e: [90, 0, 0] }, LeftFoot: { e: [0, 0, 0] },
      ...fingersCurl('Right', [[30, 50, 30], [40, 60, 30], [45, 60, 30], [50, 60, 30]], [10, -10, 20]), ...openHand('Left'),
    },
  },
  toeOpen: {
    label: 'On one toe, palms up', ground: true, view: [[2.69, 4.81, 4.38], [0, 1.0, 0]],
    // balanced on the left toes, the right knee bent out with the foot tucked behind the standing knee; both arms open, palms turned up
    spec: {
      RightToeBase: { e: [-2, -4, -2] },
      LeftToeBase: { e: [5, -3, -2] },
      ChestUpper: { e: [2, 4, 0] },
      RightShoulder: { e: [-7, 0, 8] },
      LeftShoulder: { e: [2, 6, 1] },
      Hips: { e: [-11, -15, 1] }, Spine: { e: [-17, 4, 0] }, Neck: { e: [11, 5, -6] }, Head: { e: [14, 4, -3] }, RightArm: { pe: [77, 38, 10] }, RightForeArm: { e: [-47, 21, -3] },
      RightHand: { e: [-7, 8, 2] }, LeftArm: { pe: [79, 60, -26] }, LeftForeArm: { e: [-67, 8, -15] }, LeftHand: { e: [-14, -9, -4] }, RightUpLeg: { e: [-39, -30, -35] }, RightLeg: { e: [82, 0, 0] },
      RightFoot: { e: [22, -15, -12] }, LeftUpLeg: { e: [4, 9, -6] }, LeftLeg: { e: [5, 0, 0] }, LeftFoot: { e: [54, 2, 0] }, Spine1: { e: [-10, 1, 5] }, Spine2: { e: [2, 5, 9] },
      ...openHand('Right'), ...openHand('Left'),
    },
  },
  backHook: {
    label: 'Hook kick over the shoulder', ground: true, view: [[6.13, 1.89, -1.60], [0, 1.0, 0]],
    // seen from behind: up on the toes of one foot, the other leg swung high over the shoulder; the trunk twisted, both fists pulled back
    spec: {
      RightToeBase: { e: [-4, 2, 0] },
      LeftToeBase: { e: [0, -1, -1] },
      ChestUpper: { e: [15, 6, 3] },
      RightShoulder: { e: [-9, -20, 7] },
      LeftShoulder: { e: [6, 24, 10] },
      Hips: { e: [-45, 18, -35] }, Spine: { e: [22, 3, 10] }, Spine1: { e: [21, 6, 10] }, Spine2: { e: [18, 0, 11] }, Neck: { e: [26, 3, -5] }, Head: { e: [17, 2, -2] },
      RightArm: { pe: [110, 52, 8] }, RightForeArm: { e: [-47, -10, -20] }, RightHand: { e: [-12, 6, -24] }, LeftArm: { pe: [152, 71, -8] }, LeftForeArm: { e: [-53, 12, -11] }, LeftHand: { e: [-11, -6, 18] },
      RightUpLeg: { e: [-119, -8, -8] }, RightLeg: { e: [52, 0, 0] }, RightFoot: { e: [-8, 8, -8] }, LeftUpLeg: { e: [20, -14, 8] }, LeftLeg: { e: [31, 0, 0] }, LeftFoot: { e: [39, -7, 18] },
      ...fingersCurl('Right', [[30, 50, 30], [40, 60, 30], [45, 60, 30], [50, 60, 30]], [10, -10, 20]), ...fingersCurl('Left', [[30, 50, 30], [40, 60, 30], [45, 60, 30], [50, 60, 30]], [10, -10, 20]),
    },
  },

  // ---- from the fifth set of reference pictures (fitted to marked joints, see README)
  skyTuck: {
    label: 'Tuck jump, reach up', ground: false, view: [[-0.14, 3.78, 1.98], [0.00, 0.98, 0.00]],
    // fitted to the marked joints of reference picture 22
    spec: {
      RightToeBase: { e: [1, -12, -6] },
      LeftToeBase: { e: [-2, 21, 9] },
      ChestUpper: { e: [10, 11, 7] },
      RightShoulder: { e: [-15, 10, 13] },
      LeftShoulder: { e: [3, 18, 33] },
      Hips: { e: [37, 5, 2] },
      Spine: { e: [9, 7, -13] },
      Spine1: { e: [-5, 5, -13] },
      Spine2: { e: [-2, -8, 15] },
      Neck: { e: [-25, 2, -6] },
      Head: { e: [-20, 4, 1] },
      RightUpLeg: { e: [-49, -36, -18] },
      RightLeg: { e: [125, 0, 0] },
      RightFoot: { e: [6, -16, -11] },
      LeftUpLeg: { e: [-23, -6, 2] },
      LeftLeg: { e: [139, 0, -6] },
      LeftFoot: { e: [-2, 8, 33] },
      RightArm: { pe: [159, 50, 12] },
      RightForeArm: { e: [-17, -12, -20] },
      RightHand: { e: [-9, -21, -15] },
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
      LeftArm: { pe: [160, 29, -20] },
      LeftForeArm: { e: [-17, -8, -15] },
      LeftHand: { e: [-5, 13, 2] },
      LeftHandIndex1: { e: [0, 0, -4] },
      LeftHandIndex2: { e: [0, 0, -6] },
      LeftHandIndex3: { e: [0, 0, -4] },
      LeftHandMiddle1: { e: [0, 0, -6] },
      LeftHandMiddle2: { e: [0, 0, -8] },
      LeftHandMiddle3: { e: [0, 0, -5] },
      LeftHandRing1: { e: [0, 0, -8] },
      LeftHandRing2: { e: [0, 0, -9] },
      LeftHandRing3: { e: [0, 0, -6] },
      LeftHandPinky1: { e: [0, 0, -10] },
      LeftHandPinky2: { e: [0, 0, -10] },
      LeftHandPinky3: { e: [0, 0, -7] },
      LeftHandThumb1: { e: [0, 12, 10] },
    },
  },
  ropeLeap: {
    label: 'Knee-up leap, arms wide', ground: false, view: [[2.37, 2.03, 2.26], [0.00, 0.98, 0.00]],
    // fitted to the marked joints of reference picture 25
    spec: {
      ChestUpper: { e: [1, 8, -11] },
      RightShoulder: { e: [-3, 22, -11] },
      LeftShoulder: { e: [-18, 1, -8] },
      Hips: { e: [-9, -25, -20] },
      Spine: { e: [24, 6, -10] },
      Spine1: { e: [25, 4, -6] },
      Spine2: { e: [5, 21, 2] },
      Neck: { e: [-14, 12, 7] },
      Head: { e: [5, 15, -4] },
      RightUpLeg: { e: [-98, 40, -14] },
      RightLeg: { e: [137, 0, 0] },
      RightFoot: { e: [48, -26, 31] },
      RightToeBase: { e: [29, -20, -9] },
      LeftUpLeg: { e: [-45, -27, 25] },
      LeftLeg: { e: [1, 0, 0] },
      LeftFoot: { e: [2, 5, 7] },
      LeftToeBase: { e: [36, -2, -3] },
      RightArm: { pe: [128, 107, 11] },
      RightForeArm: { e: [-9, -18, 1] },
      RightHand: { e: [-15, -26, -25] },
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
      LeftArm: { pe: [99, 92, 27] },
      LeftForeArm: { e: [-37, -16, 7] },
      LeftHand: { e: [-31, -3, 9] },
      LeftHandIndex1: { e: [0, 0, -4] },
      LeftHandIndex2: { e: [0, 0, -6] },
      LeftHandIndex3: { e: [0, 0, -4] },
      LeftHandMiddle1: { e: [0, 0, -6] },
      LeftHandMiddle2: { e: [0, 0, -8] },
      LeftHandMiddle3: { e: [0, 0, -5] },
      LeftHandRing1: { e: [0, 0, -8] },
      LeftHandRing2: { e: [0, 0, -9] },
      LeftHandRing3: { e: [0, 0, -6] },
      LeftHandPinky1: { e: [0, 0, -10] },
      LeftHandPinky2: { e: [0, 0, -10] },
      LeftHandPinky3: { e: [0, 0, -7] },
      LeftHandThumb1: { e: [0, 12, 10] },
    },
  },
  flipInvert: {
    label: 'Backflip, upside down', ground: false, view: [[1.46, 3.97, -0.62], [0.00, 0.98, 0.00]],
    // fitted to the marked joints of reference picture 26
    spec: {
      RightToeBase: { e: [1, -5, -1] },
      LeftToeBase: { e: [10, 3, 0] },
      ChestUpper: { e: [-7, -16, 0] },
      RightShoulder: { e: [8, 7, 12] },
      LeftShoulder: { e: [-5, -10, 10] },
      Hips: { e: [-51, 5, -41] },
      Spine: { e: [-11, 1, -11] },
      Spine1: { e: [-10, -3, -4] },
      Neck: { e: [-2, 10, -7] },
      Head: { e: [-1, 5, -2] },
      RightUpLeg: { e: [-22, -24, -31] },
      RightLeg: { e: [78, 0, 0] },
      RightFoot: { e: [-9, -5, -3] },
      LeftUpLeg: { e: [-8, 12, -28] },
      LeftLeg: { e: [20, 0, 0] },
      LeftFoot: { e: [48, 8, -3] },
      RightArm: { pe: [62, 92, 16] },
      RightForeArm: { e: [-23, 13, 11] },
      RightHand: { e: [-18, 3, -1] },
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
      LeftArm: { pe: [51, 92, -4] },
      LeftForeArm: { e: [-20, -5, -10] },
      LeftHand: { e: [-8, 1, 3] },
      LeftHandIndex1: { e: [0, 0, -4] },
      LeftHandIndex2: { e: [0, 0, -6] },
      LeftHandIndex3: { e: [0, 0, -4] },
      LeftHandMiddle1: { e: [0, 0, -6] },
      LeftHandMiddle2: { e: [0, 0, -8] },
      LeftHandMiddle3: { e: [0, 0, -5] },
      LeftHandRing1: { e: [0, 0, -8] },
      LeftHandRing2: { e: [0, 0, -9] },
      LeftHandRing3: { e: [0, 0, -6] },
      LeftHandPinky1: { e: [0, 0, -10] },
      LeftHandPinky2: { e: [0, 0, -10] },
      LeftHandPinky3: { e: [0, 0, -7] },
      LeftHandThumb1: { e: [0, 12, 10] },
      Spine2: { e: [-8, -5, 0] },
    },
  },
  crawlKneel: {
    label: 'Crawl crouch, knee down', ground: true, view: [[1.00, 1.99, 3.15], [0.00, 0.98, 0.00]],
    // fitted to the marked joints of reference picture 27
    spec: {
      RightToeBase: { e: [11, -1, 2] },
      LeftToeBase: { e: [-21, 2, 7] },
      ChestUpper: { e: [10, -18, -5] },
      RightShoulder: { e: [-12, -13, -5] },
      LeftShoulder: { e: [-15, -17, -14] },
      Hips: { e: [-1, 45, 3] },
      Spine: { e: [18, 5, -5] },
      Spine1: { e: [14, -4, -10] },
      Spine2: { e: [14, -15, -3] },
      Neck: { e: [-14, 3, 5] },
      Head: { e: [-14, -2, 3] },
      RightArm: { pe: [91, 92, 11] },
      RightForeArm: { e: [-60, 6, 30] },
      RightHand: { e: [-20, 8, 5] },
      LeftArm: { pe: [50, 112, 24] },
      LeftForeArm: { e: [-22, -5, 12] },
      LeftHand: { e: [-12, -18, -10] },
      RightUpLeg: { e: [26, 3, 16] },
      RightLeg: { e: [56, 0, 0] },
      RightFoot: { e: [12, -17, 2] },
      LeftUpLeg: { e: [-122, -46, -12] },
      LeftLeg: { e: [117, 0, 0] },
      LeftFoot: { e: [-25, 15, -20] },
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
      LeftHandIndex1: { e: [0, 0, -4] },
      LeftHandIndex2: { e: [0, 0, -6] },
      LeftHandIndex3: { e: [0, 0, -4] },
      LeftHandMiddle1: { e: [0, 0, -6] },
      LeftHandMiddle2: { e: [0, 0, -8] },
      LeftHandMiddle3: { e: [0, 0, -5] },
      LeftHandRing1: { e: [0, 0, -8] },
      LeftHandRing2: { e: [0, 0, -9] },
      LeftHandRing3: { e: [0, 0, -6] },
      LeftHandPinky1: { e: [0, 0, -10] },
      LeftHandPinky2: { e: [0, 0, -10] },
      LeftHandPinky3: { e: [0, 0, -7] },
      LeftHandThumb1: { e: [0, 12, 10] },
    },
  },
  stalk: {
    label: 'Stalking lean', ground: true, view: [[3.13, 1.28, -1.22], [0.00, 0.98, 0.00]],
    // fitted to the marked joints of reference picture 28
    spec: {
      RightToeBase: { e: [9, -10, -2] },
      ChestUpper: { e: [-7, 2, 3] },
      RightShoulder: { e: [-19, 26, 7] },
      LeftShoulder: { e: [21, -27, 14] },
      Hips: { e: [26, -6, 7] },
      Spine: { e: [28, 3, -6] },
      Spine1: { e: [25, 2, -7] },
      Spine2: { e: [7, 6, -16] },
      Neck: { e: [-27, 37, -2] },
      Head: { e: [-17, 18, -9] },
      RightUpLeg: { e: [-68, 1, -28] },
      RightLeg: { e: [34, 0, 0] },
      RightFoot: { e: [49, -24, 34] },
      LeftUpLeg: { e: [-50, -29, 28] },
      LeftLeg: { e: [45, 0, 0] },
      LeftFoot: { e: [9, -6, 4] },
      LeftToeBase: { e: [-31, -3, 0] },
      RightArm: { pe: [50, 61, -47] },
      RightForeArm: { e: [-31, -14, 4] },
      RightHand: { e: [-5, -3, 6] },
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
      LeftArm: { pe: [75, 95, 61] },
      LeftForeArm: { e: [-79, -11, 56] },
      LeftHand: { e: [-22, -12, 22] },
      LeftHandIndex1: { e: [0, 0, -4] },
      LeftHandIndex2: { e: [0, 0, -6] },
      LeftHandIndex3: { e: [0, 0, -4] },
      LeftHandMiddle1: { e: [0, 0, -6] },
      LeftHandMiddle2: { e: [0, 0, -8] },
      LeftHandMiddle3: { e: [0, 0, -5] },
      LeftHandRing1: { e: [0, 0, -8] },
      LeftHandRing2: { e: [0, 0, -9] },
      LeftHandRing3: { e: [0, 0, -6] },
      LeftHandPinky1: { e: [0, 0, -10] },
      LeftHandPinky2: { e: [0, 0, -10] },
      LeftHandPinky3: { e: [0, 0, -7] },
      LeftHandThumb1: { e: [0, 12, 10] },
    },
  },
  lungeArch: {
    label: 'Deep lunge, arched reach', ground: true, view: [[2.36, 2.20, 2.19], [0.00, 0.98, 0.00]],
    // fitted to the marked joints of reference picture 29
    spec: {
      RightToeBase: { e: [8, 7, 5] },
      LeftToeBase: { e: [20, -5, -6] },
      ChestUpper: { e: [7, 19, 3] },
      RightShoulder: { e: [-12, 21, 13] },
      LeftShoulder: { e: [-13, 18, 4] },
      Hips: { e: [31, 27, -18] },
      Spine: { e: [14, 3, 12] },
      Spine1: { e: [15, 6, 12] },
      Spine2: { e: [12, 22, 2] },
      Neck: { e: [-13, 3, -2] },
      Head: { e: [-12, 0, 1] },
      RightArm: { pe: [68, 147, 41] },
      RightForeArm: { e: [-105, 20, 3] },
      RightHand: { e: [-16, 16, -24] },
      LeftArm: { pe: [52, 81, 33] },
      LeftForeArm: { e: [-18, 52, -4] },
      LeftHand: { e: [-3, 62, -9] },
      RightUpLeg: { e: [-12, 2, -32] },
      RightLeg: { e: [-2, 0, 0] },
      RightFoot: { e: [-16, -11, 19] },
      LeftUpLeg: { e: [-30, -48, 1] },
      LeftLeg: { e: [89, 0, 0] },
      LeftFoot: { e: [16, -26, 21] },
      RightHandIndex1: { e: [0, 0, 30] },
      RightHandIndex2: { e: [0, 0, 50] },
      RightHandIndex3: { e: [0, 0, 30] },
      RightHandMiddle1: { e: [0, 0, 40] },
      RightHandMiddle2: { e: [0, 0, 60] },
      RightHandMiddle3: { e: [0, 0, 30] },
      RightHandRing1: { e: [0, 0, 45] },
      RightHandRing2: { e: [0, 0, 60] },
      RightHandRing3: { e: [0, 0, 30] },
      RightHandPinky1: { e: [0, 0, 50] },
      RightHandPinky2: { e: [0, 0, 60] },
      RightHandPinky3: { e: [0, 0, 30] },
      RightHandThumb1: { e: [10, -10, 20] },
      LeftHandIndex1: { e: [0, 0, -4] },
      LeftHandIndex2: { e: [0, 0, -6] },
      LeftHandIndex3: { e: [0, 0, -4] },
      LeftHandMiddle1: { e: [0, 0, -6] },
      LeftHandMiddle2: { e: [0, 0, -8] },
      LeftHandMiddle3: { e: [0, 0, -5] },
      LeftHandRing1: { e: [0, 0, -8] },
      LeftHandRing2: { e: [0, 0, -9] },
      LeftHandRing3: { e: [0, 0, -6] },
      LeftHandPinky1: { e: [0, 0, -10] },
      LeftHandPinky2: { e: [0, 0, -10] },
      LeftHandPinky3: { e: [0, 0, -7] },
      LeftHandThumb1: { e: [0, 12, 10] },
    },
  },
  wingLeap: {
    label: 'Wide-arm leap, head down', ground: false, view: [[0.87, 1.38, 3.33], [0.00, 0.98, 0.00]],
    // fitted to the marked joints of reference picture 30
    spec: {
      RightToeBase: { e: [31, 9, 9] },
      LeftToeBase: { e: [37, 14, -3] },
      ChestUpper: { e: [-5, -5, 3] },
      RightShoulder: { e: [-18, 22, -5] },
      LeftShoulder: { e: [-16, -18, 25] },
      Hips: { e: [21, 7, 2] },
      Spine: { e: [24, -4, -11] },
      Spine1: { e: [18, -6, -11] },
      Spine2: { e: [10, -10, -1] },
      Neck: { e: [-23, 3, -9] },
      Head: { e: [-19, 3, 0] },
      RightUpLeg: { e: [-95, -23, 25] },
      RightLeg: { e: [140, 0, 0] },
      RightFoot: { e: [50, 1, 8] },
      LeftUpLeg: { e: [-94, -18, 15] },
      LeftLeg: { e: [144, 0, 0] },
      LeftFoot: { e: [51, 2, -3] },
      RightArm: { pe: [118, 50, -4] },
      RightForeArm: { e: [-12, 5, -15] },
      RightHand: { e: [-17, -13, 9] },
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
      LeftArm: { pe: [144, 31, -32] },
      LeftForeArm: { e: [2, -4, -19] },
      LeftHand: { e: [2, 8, -13] },
      LeftHandIndex1: { e: [0, 0, -4] },
      LeftHandIndex2: { e: [0, 0, -6] },
      LeftHandIndex3: { e: [0, 0, -4] },
      LeftHandMiddle1: { e: [0, 0, -6] },
      LeftHandMiddle2: { e: [0, 0, -8] },
      LeftHandMiddle3: { e: [0, 0, -5] },
      LeftHandRing1: { e: [0, 0, -8] },
      LeftHandRing2: { e: [0, 0, -9] },
      LeftHandRing3: { e: [0, 0, -6] },
      LeftHandPinky1: { e: [0, 0, -10] },
      LeftHandPinky2: { e: [0, 0, -10] },
      LeftHandPinky3: { e: [0, 0, -7] },
      LeftHandThumb1: { e: [0, 12, 10] },
    },
  },
  arcLeap: {
    label: 'Arched split leap', ground: false, view: [[1.57, 0.83, 3.08], [0.00, 0.98, 0.00]],
    // fitted to the marked joints of reference picture 31
    spec: {
      RightToeBase: { e: [20, -20, -12] },
      LeftToeBase: { e: [12, 5, -1] },
      ChestUpper: { e: [5, -19, -4] },
      RightShoulder: { e: [-12, 6, -13] },
      LeftShoulder: { e: [-25, -21, -13] },
      Hips: { e: [-25, 26, 23] },
      Spine: { e: [-7, -10, 12] },
      Spine1: { e: [-1, -6, 12] },
      Spine2: { e: [17, -21, 1] },
      Neck: { e: [-29, 0, 14] },
      Head: { e: [-20, -3, 7] },
      RightUpLeg: { e: [-15, 43, -44] },
      RightLeg: { e: [83, 0, 0] },
      RightFoot: { e: [50, -19, 34] },
      LeftUpLeg: { e: [18, 31, -9] },
      LeftLeg: { e: [118, 0, 0] },
      LeftFoot: { e: [52, -2, -1] },
      RightArm: { pe: [95, 56, 16] },
      RightForeArm: { e: [-20, 7, -9] },
      RightHand: { e: [-12, -2, -8] },
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
      LeftArm: { pe: [99, 23, -6] },
      LeftForeArm: { e: [-16, -18, 34] },
      LeftHand: { e: [-15, 2, 26] },
      LeftHandIndex1: { e: [0, 0, -4] },
      LeftHandIndex2: { e: [0, 0, -6] },
      LeftHandIndex3: { e: [0, 0, -4] },
      LeftHandMiddle1: { e: [0, 0, -6] },
      LeftHandMiddle2: { e: [0, 0, -8] },
      LeftHandMiddle3: { e: [0, 0, -5] },
      LeftHandRing1: { e: [0, 0, -8] },
      LeftHandRing2: { e: [0, 0, -9] },
      LeftHandRing3: { e: [0, 0, -6] },
      LeftHandPinky1: { e: [0, 0, -10] },
      LeftHandPinky2: { e: [0, 0, -10] },
      LeftHandPinky3: { e: [0, 0, -7] },
      LeftHandThumb1: { e: [0, 12, 10] },
    },
  },
  wallCrawl: {
    label: 'Wide crawl crouch', ground: true, view: [[-1.28, 2.76, 2.67], [0.00, 0.98, 0.00]],
    // fitted to the marked joints of reference picture 32
    spec: {
      RightToeBase: { e: [-42, -2, -12] },
      LeftToeBase: { e: [-4, 3, 1] },
      ChestUpper: { e: [2, -13, 13] },
      RightShoulder: { e: [-19, -4, -11] },
      LeftShoulder: { e: [-19, 8, 12] },
      Hips: { e: [23, 42, -3] },
      Spine: { e: [-17, -5, -1] },
      Spine1: { e: [2, 3, 15] },
      Spine2: { e: [19, -1, -7] },
      Neck: { e: [18, 1, 9] },
      Head: { e: [-3, -4, 4] },
      RightArm: { pe: [53, 102, 25] },
      RightForeArm: { e: [-34, -4, 8] },
      RightHand: { e: [-13, 6, -12] },
      LeftArm: { pe: [86, 138, 16] },
      LeftForeArm: { e: [-35, -21, 11] },
      LeftHand: { e: [-10, -12, 4] },
      RightUpLeg: { e: [20, 45, 19] },
      RightLeg: { e: [112, 0, 0] },
      RightFoot: { e: [-41, -8, -8] },
      LeftUpLeg: { e: [-122, -18, -3] },
      LeftLeg: { e: [75, 0, 0] },
      LeftFoot: { e: [-20, -3, -1] },
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
      LeftHandIndex1: { e: [0, 0, -4] },
      LeftHandIndex2: { e: [0, 0, -6] },
      LeftHandIndex3: { e: [0, 0, -4] },
      LeftHandMiddle1: { e: [0, 0, -6] },
      LeftHandMiddle2: { e: [0, 0, -8] },
      LeftHandMiddle3: { e: [0, 0, -5] },
      LeftHandRing1: { e: [0, 0, -8] },
      LeftHandRing2: { e: [0, 0, -9] },
      LeftHandRing3: { e: [0, 0, -6] },
      LeftHandPinky1: { e: [0, 0, -10] },
      LeftHandPinky2: { e: [0, 0, -10] },
      LeftHandPinky3: { e: [0, 0, -7] },
      LeftHandThumb1: { e: [0, 12, 10] },
    },
  },
  tuckReach: {
    label: 'Tuck jump, one arm up', ground: false, view: [[-0.93, 0.92, 3.34], [0.00, 0.98, 0.00]],
    // fitted to the marked joints of reference picture 33
    spec: {
      RightToeBase: { e: [3, 8, 4] },
      LeftToeBase: { e: [40, 3, -8] },
      ChestUpper: { e: [9, -19, -3] },
      RightShoulder: { e: [15, -19, -13] },
      LeftShoulder: { e: [-18, 0, 22] },
      Hips: { e: [-3, 0, 12] },
      Spine: { e: [23, -4, -10] },
      Spine1: { e: [23, -7, -9] },
      Spine2: { e: [18, -20, 2] },
      Neck: { e: [-19, 4, -13] },
      Head: { e: [-20, 4, -1] },
      RightUpLeg: { e: [-130, -21, -7] },
      RightLeg: { e: [74, 0, 0] },
      RightFoot: { e: [22, 10, 6] },
      LeftUpLeg: { e: [-77, -28, 22] },
      LeftLeg: { e: [159, 0, 0] },
      LeftFoot: { e: [49, -2, -11] },
      RightArm: { pe: [119, 72, 6] },
      RightForeArm: { e: [-16, 1, -18] },
      RightHand: { e: [-16, -18, 11] },
      RightHandIndex1: { e: [0, 0, 4] },
      RightHandIndex2: { e: [0, 0, 6] },
      RightHandIndex3: { e: [0, 0, 4] },
      RightHandMiddle1: { e: [0, 0, 6] },
      RightHandMiddle2: { e: [0, 0, 8] },
      RightHandMiddle3: { e: [0, 0, 5] },
      RightHandRing1: { e: [0, 0, 8] },
      RightHandRing2: { e: [0, 0, 9] },
      RightHandRing3: { e: [0, 0, 6] },
      RightHandPinky1: { e: [0, 0, 10] },
      RightHandPinky2: { e: [0, 0, 10] },
      RightHandPinky3: { e: [0, 0, 7] },
      RightHandThumb1: { e: [0, -12, -10] },
      LeftArm: { pe: [214, -33, 41] },
      LeftForeArm: { e: [-40, -1, -17] },
      LeftHand: { e: [-23, -3, -6] },
      LeftHandIndex1: { e: [0, 0, -4] },
      LeftHandIndex2: { e: [0, 0, -6] },
      LeftHandIndex3: { e: [0, 0, -4] },
      LeftHandMiddle1: { e: [0, 0, -6] },
      LeftHandMiddle2: { e: [0, 0, -8] },
      LeftHandMiddle3: { e: [0, 0, -5] },
      LeftHandRing1: { e: [0, 0, -8] },
      LeftHandRing2: { e: [0, 0, -9] },
      LeftHandRing3: { e: [0, 0, -6] },
      LeftHandPinky1: { e: [0, 0, -10] },
      LeftHandPinky2: { e: [0, 0, -10] },
      LeftHandPinky3: { e: [0, 0, -7] },
      LeftHandThumb1: { e: [0, 12, 10] },
    },
  },
  // ---- SF homage poses, built on the angles (see README): the shoulders tilt against the hips, one line of action
  // runs from the head to the foot that bears the weight, no two big masses are parallel, the silhouette leaves open
  // triangles between the limbs, and each pose has its own camera angle (view: a low angle for power, a high one for
  // a fall, side-on for a profile that reads). sf: listed in the SF row. cannon: the arm cannon comes out with it.
  sfLanding: {
    label: 'Three-point landing', sf: true, ground: true, view: [[1.5, 0.35, 2.1], [0, 0.55, 0]],
    // right foot, left knee, left hand on the floor; the right arm thrown back behind; the head up from under the brow
    spec: {
      Hips: { e: [22, -8, 0] }, Spine: { e: [24, 4, 0] }, Spine1: { e: [16, 4, 0] }, Spine2: { e: [8, 2, 0] }, Neck: { e: [-22, 0, 0] }, Head: { e: [-26, 4, 0] },
      RightUpLeg: { e: [-104, 0, -14] }, RightLeg: { e: [118, 0, 0] }, RightFoot: { e: [-22, 0, 0] },
      LeftUpLeg: { e: [-6, 0, 8] }, LeftLeg: { e: [112, 0, 0] }, LeftFoot: { e: [12, 0, 0] }, LeftToeBase: { e: [-40, 0, 0] },
      LeftArm: { pe: [-12, 42, 0] }, LeftForeArm: { e: [-4, 0, 0] }, LeftHand: { e: [-60, 0, 0] }, ...openHand('Left'),
      RightArm: { pe: [150, 62, 0] }, RightForeArm: { e: [-12, 0, 0] }, RightHand: { e: [0, 0, 0] }, ...openHand('Right'),
    },
  },
  sfArmFold: {
    label: 'Arms-crossed stance', sf: true, ground: true, view: [[0.5, 0.12, 2.3], [0, 1.1, 0]],
    // feet wide, arms folded high on the chest, chin up: the triangle of the legs under the block of the arms
    spec: {
      Spine: { e: [-4, 0, 0] }, Spine1: { e: [-3, 0, 0] }, Spine2: { e: [-2, 0, 0] }, Neck: { e: [-4, 0, 0] }, Head: { e: [-10, 0, 0] },
      LeftUpLeg: { e: [0, 8, 15] }, RightUpLeg: { e: [0, -8, -15] }, LeftLeg: { e: [2, 0, 0] }, RightLeg: { e: [2, 0, 0] },
      LeftFoot: { e: [0, 0, -15] }, RightFoot: { e: [0, 0, 15] },
      LeftArm: { pe: [-20, 46, -71] }, LeftForeArm: { e: [-115, 0, 0] }, LeftHand: { e: [0, 0, 0] }, ...relaxed('Left'),
      RightArm: { pe: [-20, 40, -71] }, RightForeArm: { e: [-112, 0, 0] }, RightHand: { e: [0, 0, 0] }, ...relaxed('Right'),
    },
  },
  sfDodge: {
    label: 'Bullet-dodge lean', sf: true, ground: true, view: [[3.0, 0.9, 0.6], [0, 0.75, 0]],
    // knees driven forward and the trunk thrown back past 45 degrees, the arms flung out wide for balance
    spec: {
      Hips: { e: [-38, 0, 0] }, Spine: { e: [-14, 0, 0] }, Spine1: { e: [-12, 0, 0] }, Spine2: { e: [-6, 0, 0] }, Neck: { e: [8, 0, 0] }, Head: { e: [14, 0, 0] },
      LeftUpLeg: { e: [-6, 4, 8] }, LeftLeg: { e: [92, 0, 0] }, LeftFoot: { e: [-24, 0, 0] },
      RightUpLeg: { e: [12, -4, -8] }, RightLeg: { e: [80, 0, 0] }, RightFoot: { e: [-10, 0, 0] }, RightToeBase: { e: [-30, 0, 0] },
      RightArm: { pe: [85, 75, 0] }, RightForeArm: { e: [-35, 0, 0] }, ...openHand('Right'),
      LeftArm: { pe: [100, 55, 0] }, LeftForeArm: { e: [-20, 0, 0] }, ...openHand('Left'),
    },
  },
  sfBackDive: {
    label: 'Rooftop back dive', sf: true, hipsY: 0.6, view: [[1.1, 3.4, 1.5], [0, 1.2, 0]],
    // falling backwards off a roof: the back arched, the arms spread wide, one knee drawn up; seen from above
    spec: {
      Hips: { e: [-62, 0, 6] }, Spine: { e: [-12, 0, 0] }, Spine1: { e: [-10, 0, 0] }, Spine2: { e: [-6, 0, 0] }, Neck: { e: [-10, 0, 0] }, Head: { e: [-18, 10, 0] },
      LeftUpLeg: { e: [-48, 4, 6] }, LeftLeg: { e: [70, 0, 0] }, LeftFoot: { e: [30, 0, 0] },
      RightUpLeg: { e: [6, -4, -6] }, RightLeg: { e: [10, 0, 0] }, RightFoot: { e: [35, 0, 0] },
      RightArm: { pe: [90, 105, 0] }, RightForeArm: { e: [-10, 0, 0] }, ...openHand('Right'),
      LeftArm: { pe: [95, 95, 0] }, LeftForeArm: { e: [-16, 0, 0] }, ...openHand('Left'),
    },
  },
  sfCrossBeam: {
    label: 'Cross-beam stance', sf: true, ground: true, view: [[0.6, 0.7, 2.6], [0, 1.2, 0]],
    // the right forearm upright, the left one laid flat across it at the wrist: a plus sign held square to the camera
    spec: {
      Hips: { e: [0, 12, 0] }, Spine: { e: [2, -6, 0] }, Spine1: { e: [2, -6, 0] }, Neck: { e: [0, 0, 0] }, Head: { e: [-2, 0, 0] },
      LeftUpLeg: { e: [-14, 8, 10] }, LeftLeg: { e: [14, 0, 0] }, RightUpLeg: { e: [4, -6, -8] }, RightLeg: { e: [6, 0, 0] },
      RightArm: { pe: [20, 48, 0] }, RightForeArm: { e: [-98, 0, 0] }, RightHand: { e: [0, 0, 0] }, ...openHand('Right'),
      LeftArm: { pe: [8, 52, -71] }, LeftForeArm: { e: [-96, 0, 0] }, LeftHand: { e: [0, 0, 6] }, ...openHand('Left'),
    },
  },
  sfHenshin: {
    label: 'Transform pose', sf: true, ground: true, view: [[0.7, 0.45, 2.6], [0, 1.15, 0]],
    // the right arm drawn diagonally up across the body, the left fist pulled back to the hip; a wide stance and the
    // head turned up along the raised arm: one diagonal from the left foot to the right fingertips
    spec: {
      Hips: { e: [0, 10, -4] }, Spine: { e: [-2, 6, 4] }, Spine1: { e: [-2, 6, 3] }, Spine2: { e: [0, 2, 2] }, Neck: { e: [-6, 10, -4] }, Head: { e: [-10, 14, 0] },
      LeftUpLeg: { e: [-10, 8, 16] }, LeftLeg: { e: [16, 0, 0] }, LeftFoot: { e: [-6, 0, -12] },
      RightUpLeg: { e: [-4, -8, -16] }, RightLeg: { e: [12, 0, 0] }, RightFoot: { e: [-4, 0, 12] },
      RightArm: { pe: [-26, 138, 0] }, RightForeArm: { e: [-4, 0, 0] }, RightHand: { e: [0, 0, 0] }, ...openHand('Right'),
      LeftArm: { pe: [100, 54, -71] }, LeftForeArm: { e: [-118, 0, 0] }, LeftHand: { e: [0, 0, 0] }, ...fingersCurl('Left', [[70, 90, 60], [75, 95, 60], [78, 95, 60], [80, 95, 60]], [15, -20, 30]),
    },
  },
  sfSlide: {
    label: 'Slide stop', sf: true, ground: true, view: [[0.9, 0.35, 3.0], [0, 0.5, 0]],
    // a low sideways skid: the lead leg straight out ahead, the other folded under, the trunk leaning back against the
    // slide, the trailing hand dragging on the floor and the free arm out front
    spec: {
      Hips: { e: [-10, 40, 14] }, Spine: { e: [-4, -10, -6] }, Spine1: { e: [-2, -8, -4] }, Neck: { e: [-4, -10, 0] }, Head: { e: [-8, -16, 0] },
      LeftUpLeg: { e: [-62, 4, 14] }, LeftLeg: { e: [8, 0, 0] }, LeftFoot: { e: [-20, 0, 0] },
      RightUpLeg: { e: [0, -10, -30] }, RightLeg: { e: [130, 0, 0] }, RightFoot: { e: [40, 0, 0] },
      RightArm: { pe: [150, 45, 0] }, RightForeArm: { e: [-6, 0, 0] }, RightHand: { e: [-50, 0, 0] }, ...openHand('Right'),
      LeftArm: { pe: [20, 80, 0] }, LeftForeArm: { e: [-20, 0, 0] }, ...relaxed('Left'),
    },
  },
  sfStance: {
    label: 'Martial guard', sf: true, ground: true, view: [[1.9, 1.25, 2.2], [0, 1.0, 0]],
    // side-on: the strong side forward, the lead hand loose and out at chest height, the rear hand by the chin, the
    // knees soft and the heel of the rear foot up; the head turned square to the opponent
    spec: {
      Hips: { e: [0, 58, 0] }, Spine: { e: [6, -8, 0] }, Spine1: { e: [4, -8, 0] }, Spine2: { e: [2, -4, 0] }, Neck: { e: [0, -16, 0] }, Head: { e: [2, -26, 0] },
      RightUpLeg: { e: [-22, -4, -6] }, RightLeg: { e: [24, 0, 0] }, RightFoot: { e: [-4, 0, 0] },
      LeftUpLeg: { e: [12, 6, 8] }, LeftLeg: { e: [26, 0, 0] }, LeftFoot: { e: [6, 0, 0] }, LeftToeBase: { e: [-25, 0, 0] },
      RightArm: { pe: [-50, 72, -30] }, RightForeArm: { e: [-38, 0, 0] }, RightHand: { e: [0, 0, 0] }, ...relaxed('Right'),
      LeftArm: { pe: [-30, 48, -71] }, LeftForeArm: { e: [-125, 0, 0] }, LeftHand: { e: [0, 0, 0] }, ...fingersCurl('Left', [[70, 90, 60], [75, 95, 60], [78, 95, 60], [80, 95, 60]], [15, -20, 30]),
    },
  },
  sfLaunch: {
    label: 'Launch crouch', sf: true, ground: true, view: [[2.5, 0.45, 1.1], [0, 0.5, 0]],
    // a sprinter's set position: the hips above the shoulders, the hands on the floor, the front knee under the
    // chest and the rear leg loaded behind; a wedge pointing along the floor
    spec: {
      Hips: { e: [78, 0, 0] }, Spine: { e: [4, 0, 0] }, Spine1: { e: [2, 0, 0] }, Neck: { e: [-10, 0, 0] }, Head: { e: [-18, 0, 0] },
      LeftUpLeg: { e: [-128, 2, 6] }, LeftLeg: { e: [100, 0, 0] }, LeftFoot: { e: [-10, 0, 0] }, LeftToeBase: { e: [-30, 0, 0] },
      RightUpLeg: { e: [-62, -2, -6] }, RightLeg: { e: [118, 0, 0] }, RightFoot: { e: [10, 0, 0] }, RightToeBase: { e: [-40, 0, 0] },
      LeftArm: { pe: [0, 84, 0] }, LeftForeArm: { e: [-2, 0, 0] }, LeftHand: { e: [-70, 0, 0] }, ...openHand('Left'),
      RightArm: { pe: [0, 84, 0] }, RightForeArm: { e: [-2, 0, 0] }, RightHand: { e: [-70, 0, 0] }, ...openHand('Right'),
    },
  },
  sfKneelCannon: {
    label: 'Kneeling cannon', sf: true, ground: true, cannon: 'right', view: [[1.5, 0.55, 2.3], [0, 0.85, 0.2]],
    // down on the left knee, the right foot planted ahead; the cannon arm straight out at the shoulder line, the left
    // hand bracing the forearm; the trunk upright and turned to bring the right shoulder in
    spec: {
      Hips: { e: [4, 10, 0] }, Spine: { e: [2, 10, 0] }, Spine1: { e: [2, 10, 0] }, Spine2: { e: [0, 4, 0] }, Neck: { e: [-2, -10, 0] }, Head: { e: [-4, -12, 0] },
      RightUpLeg: { e: [-88, 0, -10] }, RightLeg: { e: [92, 0, 0] }, RightFoot: { e: [-4, 0, 0] },
      LeftUpLeg: { e: [4, 0, 6] }, LeftLeg: { e: [96, 0, 0] }, LeftFoot: { e: [18, 0, 0] }, LeftToeBase: { e: [-40, 0, 0] },
      RightShoulder: { e: [0, -6, 0] }, RightArm: { pe: [-10, 88, 0] }, RightForeArm: { e: [0, 0, 0] }, RightHand: { e: [0, 0, 0] },
      LeftShoulder: { e: [0, 10, 0] }, LeftArm: { pe: [-12, 66, -85] }, LeftForeArm: { e: [-100, -15, 0] }, LeftHand: { e: [0, -10, 0] },
      ...fingersCurl('Left', [[45, 55, 30], [55, 65, 35], [58, 65, 35], [62, 60, 35]], [5, -10, 15]),
    },
  },
};

const _v = new THREE.Vector3(), _q = new THREE.Quaternion();

// Limb direction as [plane of elevation, elevation, axial rotation] (degrees; plane 0 = forward, 90 = out to the
// side, 180 = back; a negative elevation in plane 0 is a backward swing). The rotation is built the ISB way from
// the hanging limb: turn into the plane, raise in it, turn back, so the limb is raised along a great circle with no
// twist of its own; axial rotation is added on purpose only. Used for the shoulders in the acrobatics.
const _Y = new THREE.Vector3(0, 1, 0), _X = new THREE.Vector3(1, 0, 0);
function peToQ(b, pe) {
  const key = b.userData.key || '', side = key.startsWith('Right') ? -1 : 1;
  if (!b.userData.Q0inv) {
    const child = b.children.find((c) => c.isBone && c.userData.restWorldP && !/Twist/.test(c.name)) || b.children.find((c) => c.isBone);
    let tip = child; while (tip && /Twist/.test(tip.name)) tip = tip.children.find((c) => c.isBone);
    const r0 = new THREE.Vector3().subVectors((tip || child).userData.restWorldP, b.userData.restWorldP).normalize();
    b.userData.Q0inv = new THREE.Quaternion().setFromUnitVectors(r0, new THREE.Vector3(0, -1, 0));
  }
  const a = pe[0] * side * Math.PI / 180, e = pe[1] * Math.PI / 180, ax = (pe[2] || 0) * side * Math.PI / 180;
  return new THREE.Quaternion().setFromAxisAngle(_Y, a).multiply(new THREE.Quaternion().setFromAxisAngle(_X, -e))
    .multiply(new THREE.Quaternion().setFromAxisAngle(_Y, -a + ax)).multiply(b.userData.Q0inv);
}

/** Reset to rest and apply a preset spec. Returns {key: [x,y,z]} of resulting body eulers. */
export function applySpec(rig, spec, hipsY = 0) {
  resetAll(rig);
  rig.map.Hips.position.y += hipsY * (rig.hipsUnit || 1);
  rig.group.updateMatrixWorld(true);
  for (const b of rig.bones) {
    const s = spec[b.userData.key];
    if (!s) { if (b.userData.O) { setBodyRotation(b, _q.identity()); b.updateMatrixWorld(true); } continue; }
    if (s.e) setBodyRotation(b, eulerToQ(s.e));
    else if (s.pe) setBodyRotation(b, peToQ(b, s.pe));
    else if (s.aim) {
      b.parent.updateWorldMatrix(true, false);
      b.updateMatrixWorld(true);
      const wq = b.getWorldQuaternion(new THREE.Quaternion());
      const wp = b.getWorldPosition(new THREE.Vector3());
      const dir0 = _v.set(0, 1, 0).applyQuaternion(wq).normalize();
      const target = new THREE.Vector3(...s.aim).sub(wp).normalize();
      const delta = new THREE.Quaternion().setFromUnitVectors(dir0, target);
      const newWq = delta.multiply(wq);
      if (s.up) {
        const y = new THREE.Vector3(0, 1, 0).applyQuaternion(newWq);
        const z = new THREE.Vector3(0, 0, 1).applyQuaternion(newWq);
        const u = new THREE.Vector3(...s.up); u.addScaledVector(y, -u.dot(y)).normalize();
        const ang = Math.atan2(new THREE.Vector3().crossVectors(z, u).dot(y), z.dot(u));
        newWq.premultiply(_q.setFromAxisAngle(y, ang));
      }
      if (s.twist) newWq.multiply(_q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.twist * DEG));
      const pq = b.parent.getWorldQuaternion(new THREE.Quaternion());
      b.quaternion.copy(pq.invert().multiply(newWq));
    }
    b.updateMatrixWorld(true);
  }
  rig.group.updateMatrixWorld(true);
}

export function resetAll(rig) {
  for (const b of rig.bones) {
    b.quaternion.copy(b.userData.restLocalQ);
    b.position.copy(b.userData.restLocalP);
  }
}

export function snapshot(rig) {
  return rig.bones.map((b) => [b.quaternion.clone(), b.position.clone()]);
}
export function restore(rig, snap) {
  rig.bones.forEach((b, i) => { b.quaternion.copy(snap[i][0]); b.position.copy(snap[i][1]); });
  rig.group.updateMatrixWorld(true);
}

// ---------------------------------------------------------------- walk cycle from normative gait data
// Sagittal joint angles over one gait cycle (0 = this foot's heel strike, 0.6 = toe off), after the averaged adult
// curves in Winter, "Biomechanics and Motor Control of Human Movement" and Perry, "Gait Analysis": hip flexion,
// knee flexion with the loading-response dip and the swing peak, ankle (plantarflexion after heel strike, slow
// dorsiflexion in stance, push-off) and the toe joint bending up under the heel rise. Degrees, + = flexion /
// dorsiflexion. Pelvis and trunk: transverse rotation of the pelvis with the stepping leg and the thorax turning
// against it, pelvic drop on the swing side, a sideways shift over the stance foot, arms swinging against the legs
// with more elbow bend in front. The stance foot is laid flat from foot-flat to heel rise and the hips are
// lowered / raised so the lowest point of either sole is on the ground: the body's up-down path then comes out of
// the leg geometry (two highs at mid-stance, two lows at double support) instead of being a sine wave.
const GAIT = {
  hip:   [[0, 30], [10, 27], [20, 20], [30, 12], [40, 3], [50, -7], [56, -10], [62, -4], [68, 8], [75, 21], [82, 29], [90, 32], [96, 31]],
  knee:  [[0, 4], [6, 13], [13, 18], [22, 13], [32, 7], [40, 5], [46, 8], [52, 17], [58, 33], [64, 50], [71, 61], [76, 58], [83, 42], [90, 20], [96, 6]],
  ankle: [[0, 0], [6, -6], [12, -2], [22, 5], [32, 8], [42, 11], [48, 8], [54, -3], [60, -16], [64, -17], [70, -8], [78, -1], [88, 2], [95, 1]],
  toe:   [[0, 0], [36, 0], [46, 12], [54, 30], [60, 38], [66, 15], [74, 0]],
};
function curve(keys) {   // periodic Catmull-Rom through [percent, value]
  const K = keys.map(([x, v]) => [x / 100, v]);
  return (p) => {
    p = ((p % 1) + 1) % 1;
    let i = K.length - 1; for (let k = 0; k < K.length; k++) if (K[k][0] <= p) i = k;
    const at = (k) => { const n = K.length, w = Math.floor(k / n); const e = K[((k % n) + n) % n]; return [e[0] + w, e[1]]; };
    const [x0, v0] = at(i - 1), [x1, v1] = at(i), [x2, v2] = at(i + 1), [x3, v3] = at(i + 2);
    const t = (p - x1) / (x2 - x1);
    const m1 = (v2 - v0) / (x2 - x0) * (x2 - x1), m2 = (v3 - v1) / (x3 - x1) * (x2 - x1);
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * v1 + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * v2 + (t3 - t2) * m2;
  };
}
const G = Object.fromEntries(Object.entries(GAIT).map(([k, v]) => [k, curve(v)]));
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const C2 = (p) => Math.cos(2 * Math.PI * p), S2 = (p) => Math.sin(2 * Math.PI * p);

export function soleSetup(rig) {
  if (rig.userData && rig.userData.sole) return rig.userData.sole;
  const out = {};
  for (const s of ['Left', 'Right']) {
    const f = rig.map[s + 'Foot'], t = rig.map[s + 'ToeBase'];
    const fp = f.userData.restWorldP, tp = t.userData.restWorldP;
    const fwd = new THREE.Vector3(tp.x - fp.x, 0, tp.z - fp.z).normalize();
    const toLocal = (bone, w) => w.clone().sub(bone.userData.restWorldP).applyQuaternion(bone.userData.restWorldQ.clone().invert()).divideScalar(bone.getWorldScale(new THREE.Vector3()).x);
    // heel under and behind the ankle, the ball under the toe joint, the tip in front of it; all on the ground (y 0)
    const heel = new THREE.Vector3(fp.x, 0, fp.z).addScaledVector(fwd, -0.055);
    const ball = new THREE.Vector3(tp.x, 0, tp.z);
    const tip = new THREE.Vector3(tp.x, 0, tp.z).addScaledVector(fwd, 0.07);
    out[s] = { f, t, heel: toLocal(f, heel), ball: toLocal(f, ball), tip: toLocal(t, tip) };
  }
  rig.userData = rig.userData || {}; rig.userData.sole = out;
  return out;
}
const _w = new THREE.Vector3(), _w2 = new THREE.Vector3(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
export const worldPt = (bone, local, out) => out.copy(local).applyMatrix4(bone.matrixWorld);

/** Gait parameters for a walking speed v (m/s) and an amplitude a (0 = standing, 1 = full stride: gait start / stop).
 * Stride length grows about as the square root of speed (Grieve & Gear 1966), so the stride time falls as v^-0.5;
 * the joint excursions grow with speed (Lelas et al. 2003; Bovi et al. 2011): hip range most (it sets the stride),
 * knee swing peak and push-off less; arm swing grows roughly in proportion to speed (Collins et al. 2009 model the
 * arms as passive pendulums driven by the trunk); pelvic rotation, vertical excursion and trunk lean grow with it. */
export const GAIT_V0 = 1.25, GAIT_T0 = 1.05;
export function gaitParams(v = GAIT_V0, a = 1) {
  v = Math.min(1.9, Math.max(0.5, v));
  const r = v / GAIT_V0;
  return {
    v, a, T: GAIT_T0 * Math.pow(r, -0.5),
    hip: Math.pow(r, 0.5), knee: Math.pow(r, 0.22), ank: Math.pow(r, 0.35), arm: Math.pow(r, 1.0),
    pel: Math.pow(r, 0.6), bob: Math.pow(r, 0.8), lean: 3 * (r - 1),
  };
}
const HIP_MEAN = 11;
// thigh adduction (deg): the rest pose is an A-pose with the feet ~20 cm out; in walking the feet land nearly under
// the hip joints (step width ~8-12 cm, Donelan et al. 2001), so the thighs come in and the foot rolls back flat
export let WALK_ADD = 9;
const TOE_OUT = 7;
export function setWalkAdd(v) { WALK_ADD = v; }
function walkFK(rig, phase, P = gaitParams()) {
  const a = P.a;
  const side = (s, p) => {          // p: this leg's gait phase; values in the Left-side convention of the presets
    const q = ((p % 1) + 1) % 1, sw = smooth(0.62, 0.72, q) * (1 - smooth(0.86, 0.97, q));   // mid-swing bump
    const hip = a * (HIP_MEAN + P.hip * (G.hip(p) + 3 * sw - HIP_MEAN)), knee = a * P.knee * (G.knee(p) + 8 * sw);
    const ank = a * P.ank * (G.ankle(p) + 8 * sw), toe = a * G.toe(p);
    const up = a * P.pel * 4 * S2(p + 0.07);    // pelvis on this side: up while this leg is in stance, dropping in swing
    // arm: a passive double pendulum hung from the shoulder (Collins et al. 2009): the upper arm swings forward when
    // the other leg is forward, a little behind the legs; the forearm lags the upper arm (elbow bends most just after
    // the arm's forward peak) and the hand lags the forearm in turn
    const ka = a * P.arm, fl = -5 - 13 * ka * C2(p - 0.04), fl2 = -5 - 13 * ka * C2(p - 0.10);
    const e = {
      UpLeg: [-hip, 3, -WALK_ADD - 0.8 * up], Leg: [knee, 0, 0], Foot: [-ank, 0, 0.9 * WALK_ADD - 0.2 * up], ToeBase: [-toe, 0, 0],
      Arm: [-fl, 4, -37], ForeArm: [-(14 + 0.9 * Math.max(0, fl2 + 5) * Math.min(1, ka + 0.3)), -8, 0],
      Hand: [-4 * ka * C2(p - 0.17), -6, 0],
    };
    const o = {};
    for (const [k, v] of Object.entries(e)) o[s + k] = { e: s === 'Left' ? v : [v[0], -v[1], -v[2]] };
    return o;
  };
  const pL = phase, pR = phase + 0.5;
  const kp = a * P.pel, pelvisY = -4 * kp * C2(pL), pelvisZ = 4 * kp * S2(pL + 0.07), kt = a * P.arm;
  const lean = a * (3.5 + P.lean);   // a little more forward lean than standing: the trunk leads the step
  const spec = {
    ...STAND_BASE,
    ...side('Left', pL), ...side('Right', pR),
    Hips: { e: [1.5 * kp * C2(2 * pL + 0.1), pelvisY, pelvisZ] },
    Spine: { e: [lean, 2.5 * kt * C2(pL), -0.5 * pelvisZ] },
    Spine1: { e: [a + 0.3 * (lean - 2 * a), 2.5 * kt * C2(pL), -0.3 * pelvisZ] },
    Spine2: { e: [0, 3 * kt * C2(pL), -0.2 * pelvisZ] },
    Neck: { e: [0, -1.5 * kt * C2(pL), 0] },
    Head: { e: [2, -2.5 * kt * C2(pL), 0] },
  };
  applySpec(rig, spec, 0);
  const sole = soleSetup(rig);
  const hips = rig.map.Hips;
  // stance foot flat on the floor between foot-flat and heel rise
  for (const [s, p] of [['Left', pL], ['Right', pR]]) {
    const q = ((p % 1) + 1) % 1, w = smooth(0.06, 0.13, q) * (1 - smooth(0.36, 0.46, q));
    if (w <= 0) continue;
    const S = sole[s];
    worldPt(S.f, S.heel, _w); worldPt(S.f, S.ball, _w2);
    const dz = Math.hypot(_w2.x - _w.x, _w2.z - _w.z) || 1e-6;
    const ang = Math.atan2(_w2.y - _w.y, dz) * w;
    const axis = new THREE.Vector3(_w2.z - _w.z, 0, -(_w2.x - _w.x)).normalize();   // lateral axis: + lowers the toes
    S.f.getWorldQuaternion(_qa); _qa.premultiply(_qb.setFromAxisAngle(axis, ang));
    S.f.parent.getWorldQuaternion(_qb); S.f.quaternion.copy(_qb.invert().multiply(_qa));
    S.f.updateMatrixWorld(true);
  }
  // sideways shift over the stance foot, then the hips height that puts the lowest sole point on the ground
  const par = hips.parent; par.updateWorldMatrix(true, false);
  const hw = hips.getWorldPosition(new THREE.Vector3());
  hw.x += 0.018 * a * S2(pL - 0.02);
  hips.position.copy(par.worldToLocal(hw.clone())); rig.group.updateMatrixWorld(true);
  let low = Infinity;
  for (const s of ['Left', 'Right']) {
    const S = sole[s];
    low = Math.min(low, worldPt(S.f, S.heel, _w).y, worldPt(S.f, S.ball, _w).y, worldPt(S.t, S.tip, _w).y);
  }
  hw.y -= low;
  hips.position.copy(par.worldToLocal(hw)); rig.group.updateMatrixWorld(true);
  return sole;
}

// two-bone IK: move the ankle of (thigh, shin, foot) to `target` (world), knee bending in its own plane; the foot keeps
// its world orientation
const _H = new THREE.Vector3(), _K = new THREE.Vector3(), _A = new THREE.Vector3(), _n = new THREE.Vector3(), _d = new THREE.Vector3();
export function setWorldQ(b, wq) { b.parent.getWorldQuaternion(_qb); b.quaternion.copy(_qb.invert().multiply(wq)); b.updateMatrixWorld(true); }
export function legIK(thigh, shin, foot, target, w, footQ) {
  if (w <= 0) return;
  const fq = footQ ? foot.getWorldQuaternion(new THREE.Quaternion()).slerp(footQ, w) : foot.getWorldQuaternion(new THREE.Quaternion());
  thigh.getWorldPosition(_H); shin.getWorldPosition(_K); foot.getWorldPosition(_A);
  const goal = _A.clone().lerp(target, w);
  const L1 = _H.distanceTo(_K), L2 = _K.distanceTo(_A);
  const d = Math.min(_H.distanceTo(goal), (L1 + L2) * 0.9995);
  const cur = new THREE.Vector3().subVectors(_H, _K).angleTo(_d.subVectors(_A, _K));
  const want = Math.acos(Math.min(1, Math.max(-1, (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2))));
  _n.crossVectors(_d.subVectors(_K, _H), new THREE.Vector3().subVectors(_A, _K));
  if (_n.lengthSq() < 1e-10) { _n.set(1, 0, 0).applyQuaternion(thigh.getWorldQuaternion(_qa)); }   // straight leg
  _n.normalize();
  // bending the knee shrinks the interior angle: rotate the shin about the knee axis by (cur - want), sign by test
  const sq = shin.getWorldQuaternion(new THREE.Quaternion());
  const tryAng = (a) => { setWorldQ(shin, _qa.setFromAxisAngle(_n, a).multiply(sq.clone())); foot.getWorldPosition(_A); return Math.abs(_H.distanceTo(_A) - d); };
  const da = cur - want, e1 = tryAng(da), e2 = tryAng(-da);
  if (e1 < e2) tryAng(da);
  foot.getWorldPosition(_A);
  const rot = new THREE.Quaternion().setFromUnitVectors(_d.subVectors(_A, _H).normalize(), new THREE.Vector3().subVectors(goal, _H).normalize());
  setWorldQ(thigh, rot.multiply(thigh.getWorldQuaternion(new THREE.Quaternion())));
  setWorldQ(foot, fq);
}

// the toes bend up at the ball when the heel rises, so their tip rests on the floor instead of going through it
function toeClear(rig, sole) {
  for (const s of ['Left', 'Right']) {
    const S = sole[s], floor = 0.002;
    const P = worldPt(S.t, S.tip, new THREE.Vector3()), T = S.t.getWorldPosition(new THREE.Vector3());
    if (P.y >= floor || T.y <= floor) continue;
    // bend the toes about the foot's own side-to-side axis (a hinge), just enough to bring the tip onto the floor
    const fq = S.f.getWorldQuaternion(new THREE.Quaternion()).multiply(S.f.userData.restWorldQ.clone().invert());
    const axis = new THREE.Vector3(s === 'Left' ? -1 : -1, 0, 0).applyQuaternion(fq).normalize();
    const q0 = S.t.getWorldQuaternion(new THREE.Quaternion());
    const tipAt = (a) => { setWorldQ(S.t, _qa.setFromAxisAngle(axis, a).multiply(q0)); return worldPt(S.t, S.tip, _w).y; };
    let lo = 0, hi = 1.4;
    if (tipAt(hi) < floor) { tipAt(hi); continue; }
    for (let it = 0; it < 16; it++) { const m = (lo + hi) / 2; if (tipAt(m) < floor) lo = m; else hi = m; }
    tipAt(hi);
  }
  rig.group.updateMatrixWorld(true);
}
/** Walk cycle, phase 0..1 (0 = left heel strike, 0.5 = right heel strike). In place: the stance foot is carried back
 * at a constant speed (a treadmill), so it never slides on the floor; knee and hip follow from leg IK. */
const STANCE_END = 0.6, HEEL_OFF = 0.40;
function walkSetupAt(rig, P) {
  const C = (rig.userData = rig.userData || {}).walkC || (rig.userData.walkC = new Map());
  const key = P.v.toFixed(2) + '_' + P.a.toFixed(2);
  if (C.has(key)) return C.get(key);
  const snap = snapshot(rig);
  const sole = walkFK(rig, 0, P);
  const heel0 = worldPt(sole.Left.f, sole.Left.heel, new THREE.Vector3());
  let ys = 0; for (let i = 0; i < 16; i++) { walkFK(rig, i / 16, P); ys += rig.map.Hips.getWorldPosition(_w).y; }
  walkFK(rig, HEEL_OFF, P);
  const hb = worldPt(sole.Left.f, sole.Left.heel, new THREE.Vector3()), bb = worldPt(sole.Left.f, sole.Left.ball, new THREE.Vector3());
  const footL = Math.hypot(bb.x - hb.x, bb.z - hb.z);
  walkFK(rig, STANCE_END, P);
  const ballTO = worldPt(sole.Left.f, sole.Left.ball, new THREE.Vector3());
  // the heel lands at heel0.z and, a stance later, the ball leaves at ballTO.z: constant speed in between
  const v = (heel0.z + footL - ballTO.z) / STANCE_END;
  restore(rig, snap);
  const W = { z0: heel0.z, v, footL, hipsY: ys / 16 - 0.018 * P.a };
  C.set(key, W); return W;
}
// set-up values on a grid of speeds (0.1 m/s) and amplitudes (0.25), blended in between, so a gait start / stop or a
// speed change moves them smoothly
function walkSetup(rig, P = gaitParams()) {
  const gv = (x, st) => { const lo = Math.floor(x / st + 1e-9) * st; return [lo, Math.min(1, (x - lo) / st)]; };
  const [v0, fv] = gv(P.v, 0.1), [a0, fa] = gv(P.a, 0.25);
  const at = (v, a) => walkSetupAt(rig, gaitParams(Math.round(v * 100) / 100, Math.min(1, Math.round(a * 100) / 100)));
  const lerp = (A, B, f) => (f < 1e-6 ? A : Object.fromEntries(Object.keys(A).map((k) => [k, A[k] + (B[k] - A[k]) * f])));
  const A = lerp(at(v0, a0), fa > 1e-6 ? at(v0, a0 + 0.25) : null, fa);
  return fv < 1e-6 ? A : lerp(A, lerp(at(v0 + 0.1, a0), fa > 1e-6 ? at(v0 + 0.1, a0 + 0.25) : null, fa), fv);
}
// how far the body travels per unit of gait phase (m): the speed at which the stance foot is carried back under it.
// Moving the body forward by this keeps the planted foot fixed on the floor. Measured with the body at the origin.
export function walkAdvance(rig, P = gaitParams()) { return walkSetup(rig, P).v; }
/** Walk cycle, phase 0..1. P: gaitParams(speed, amplitude) (defaults: 1.25 m/s, full stride). */
export function walkCycle(rig, phase, P = gaitParams()) {
  const W = walkSetup(rig, P);
  const sole = walkFK(rig, phase, P);
  const hips = rig.map.Hips, par = hips.parent;
  // pelvis height: highs over mid-stance (25 / 75 %), lows at double support, ~3 cm peak to peak
  const hw = hips.getWorldPosition(new THREE.Vector3());
  hw.y = W.hipsY + 0.014 * P.a * P.bob * Math.cos(4 * Math.PI * (phase - 0.27));
  hips.position.copy(par.worldToLocal(hw.clone())); rig.group.updateMatrixWorld(true);
  // stance legs: the contact point rides the floor backwards at constant speed. If the leg cannot reach the ankle
  // that keeps the heel down (knee kept off its lock), the heel comes up around the ball (heel rise) instead.
  for (const [s, p0] of [['Left', phase], ['Right', phase + 0.5]]) {
    const p = ((p0 % 1) + 1) % 1, S = sole[s];
    const w = Math.min(1, (1 - smooth(STANCE_END - 0.03, STANCE_END + 0.07, p)) + smooth(0.985, 1.0, p));
    if (w <= 0) continue;
    const zH = p > 0.9 ? W.z0 + W.v * (1 - p) : W.z0 - W.v * p;
    const useHeel = p < HEEL_OFF;
    const cur = worldPt(S.f, useHeel ? S.heel : S.ball, new THREE.Vector3());
    const ank = S.f.getWorldPosition(new THREE.Vector3());
    let target = ank.clone().add(new THREE.Vector3(0, -cur.y, zH + (useHeel ? 0 : W.footL) - cur.z));
    const thigh = rig.map[s + 'UpLeg'], shin = rig.map[s + 'Leg'];
    const H = thigh.getWorldPosition(new THREE.Vector3());
    const L = H.distanceTo(shin.getWorldPosition(_w)) + shin.getWorldPosition(_w).distanceTo(ank), reach = 0.996 * L;
    let footQ = null;
    if (p > 0.05 && H.distanceTo(target) > reach) {
      // pivot about the ball: ball where it belongs on the floor, the heel lifted just enough
      const ball = worldPt(S.f, S.ball, new THREE.Vector3()); const off = new THREE.Vector3(0, -ball.y, zH + W.footL - ball.z);
      const B = ball.clone().add(off), A0 = ank.clone().add(off);
      const axis = new THREE.Vector3(1, 0, 0);
      let lo = 0, hi = 0.5, R = new THREE.Quaternion();   // heel rise at most ~29 deg: past that the foot leaves the floor (toe-off)
      for (let it = 0; it < 18; it++) {
        const m = (lo + hi) / 2; R.setFromAxisAngle(axis, m);
        const A = A0.clone().sub(B).applyQuaternion(R).add(B);
        if (H.distanceTo(A) > reach) lo = m; else hi = m;
      }
      R.setFromAxisAngle(axis, hi);
      target = A0.clone().sub(B).applyQuaternion(R).add(B);
      footQ = R.clone().multiply(S.f.getWorldQuaternion(new THREE.Quaternion()));
    }
    legIK(thigh, shin, S.f, target, w, footQ);
  }
  rig.group.updateMatrixWorld(true);
  // a planted foot does not twist on the floor: the pelvis turns over it, so the leg rotates about its hip-ankle axis
  // (the knee swings, the ankle stays put) to hold the foot at a constant small toe-out (~7 deg, Seber et al. 1990)
  for (const [s, p0] of [['Left', phase], ['Right', phase + 0.5]]) {
    const p = ((p0 % 1) + 1) % 1, S = sole[s];
    const w = Math.min(1, (1 - smooth(STANCE_END - 0.03, STANCE_END + 0.07, p)) + smooth(0.985, 1.0, p));
    if (w <= 0) continue;
    const thigh = rig.map[s + 'UpLeg'], want = (s === 'Left' ? 1 : -1) * TOE_OUT * DEG;
    for (let it = 0; it < 2; it++) {
      const h = worldPt(S.f, S.heel, new THREE.Vector3()), b = worldPt(S.f, S.ball, new THREE.Vector3());
      const d = (want - Math.atan2(b.x - h.x, b.z - h.z)) * w;
      const axis = thigh.getWorldPosition(new THREE.Vector3()).sub(S.f.getWorldPosition(new THREE.Vector3())).normalize();
      thigh.getWorldQuaternion(_qa); _qa.premultiply(_qb.setFromAxisAngle(axis, d));
      thigh.parent.getWorldQuaternion(_qb); thigh.quaternion.copy(_qb.invert().multiply(_qa));
      thigh.updateMatrixWorld(true);
    }
  }
  // a swinging foot never dips through the floor (late swing, just before the heel lands)
  for (const [s, p0] of [['Left', phase], ['Right', phase + 0.5]]) {
    const p = ((p0 % 1) + 1) % 1, S = sole[s];
    if (p < STANCE_END + 0.02 || p > 0.985) continue;
    const low = Math.min(worldPt(S.f, S.heel, _w).y, worldPt(S.f, S.ball, _w).y);
    if (low >= 0.003) continue;
    const ank = S.f.getWorldPosition(new THREE.Vector3());
    legIK(rig.map[s + 'UpLeg'], rig.map[s + 'Leg'], S.f, ank.add(new THREE.Vector3(0, 0.003 - low, 0)), 1);
  }
  rig.group.updateMatrixWorld(true);
  toeClear(rig, sole);
  rig.group.updateMatrixWorld(true);
  stabiliseHead(rig, hw.y - W.hipsY);
}
// Head stabilisation in walking (Pozzo et al. 1990; Hirasaki et al. 1999): the head is held near level in space
// against the trunk's turning and rocking, and it pitches against the vertical bob, so that the naso-occipital axis
// keeps pointing at about the same spot ~1 m ahead: down while the body is high, up while it is low. What is left of
// the trunk's yaw / roll at the head is a small fraction.
const _hq = new THREE.Quaternion(), _gq = new THREE.Quaternion(), _he = new THREE.Euler();
function stabiliseHead(rig, dy, fix = 1.0) {
  const h = rig.map.Head; if (!h || !h.userData.restWorldQ) return;
  rig.group.getWorldQuaternion(_gq);
  h.getWorldQuaternion(_hq);
  const Rw = h.userData.restWorldQ;
  const d = _gq.clone().invert().multiply(_hq).multiply(Rw.clone().invert());   // rotation from rest, rig axes
  _he.setFromQuaternion(d, 'YXZ');
  const pitch = 2 * DEG + Math.atan2(dy, fix);
  const want = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.25 * _he.x + 0.75 * pitch, 0.3 * _he.y, 0.2 * _he.z, 'YXZ'));
  setWorldQ(h, _gq.clone().multiply(want).multiply(Rw));
}


// ---------------------------------------------------------------- acrobatics
// Keyframed joint angles (Left-side convention, mirrored unless both sides are given) on a physical skeleton of the
// motion: on the ground the feet are held on the floor by leg IK while the pelvis crouches / extends; between take-off
// and landing the centre of mass flies a parabola under gravity (9.81 m/s^2) from the take-off pose to the landing
// pose, and the whole body turns about it. The turn is fast while the body is tucked and slow when it is open, as
// angular momentum is kept (I*w = const): the angle follows the tuck through the inertia-weighted profile below.
const GRAV = 9.81;
const easeKey = (a, b, t) => { const u = t * t * (3 - 2 * t); return a + (b - a) * u; };
function lerpSpec(keys, t) {
  let i = 0; while (i < keys.length - 2 && keys[i + 1].t <= t) i++;
  const A = keys[i], B = keys[i + 1], u = Math.min(1, Math.max(0, (t - A.t) / (B.t - A.t)));
  const base = { ...STAND_BASE, LeftArm: { pe: [55, 8, 0] }, RightArm: { pe: [55, 8, 0] } };
  const As = { ...base, ...A.spec }, Bs = { ...base, ...B.spec };
  const out = {}, names = new Set([...Object.keys(As), ...Object.keys(Bs)]);
  for (const n of names) {
    if ((As[n] && As[n].pe) || (Bs[n] && Bs[n].pe)) {
      const a = (As[n] && As[n].pe) || [55, 8, 0], b = (Bs[n] && Bs[n].pe) || [55, 8, 0];
      out[n] = { pe: [0, 1, 2].map((k) => easeKey(a[k] || 0, b[k] || 0, u)) }; continue;
    }
    const a = (As[n] && As[n].e) || [0, 0, 0], b = (Bs[n] && Bs[n].e) || [0, 0, 0];
    out[n] = { e: [0, 1, 2].map((k) => easeKey(a[k], b[k], u)) };
  }
  const num = (k) => easeKey(A[k] || 0, B[k] || 0, u);
  return { spec: out, crouch: num('crouch'), hz: num('hz'), hx: num('hx') };
}
const sym = (o) => mirrorSpec(o);
const STAND = () => ({ ...STAND_BASE, LeftArm: { pe: [60, 13, 0] }, RightArm: { pe: [60, 13, 0] } });
const tuck = (extra = {}) => sym({
  Spine: { e: [22, 0, 0] }, Spine1: { e: [18, 0, 0] }, Spine2: { e: [14, 0, 0] }, Neck: { e: [6, 0, 0] }, Head: { e: [0, 0, 0] },
  LeftUpLeg: { e: [-112, 2, 10] }, LeftLeg: { e: [128, 0, 0] }, LeftFoot: { e: [22, 0, 0] }, LeftToeBase: { e: [10, 0, 0] },
  LeftArm: { pe: [10, 55, 0] }, LeftForeArm: { e: [-82, -25, 0] }, LeftHand: { e: [0, -10, 0] }, ...extra,
});
// a backward swing ([0, -x]) is taken a little out from the side (plane 160), so the hands pass outside the thighs
const crouchPose = (arm) => sym({
  Spine: { e: [20, 0, 0] }, Spine1: { e: [10, 0, 0] }, Spine2: { e: [6, 0, 0] }, Neck: { e: [-8, 0, 0] }, Head: { e: [-10, 0, 0] },
  LeftUpLeg: { e: [-78, 3, 5] }, LeftLeg: { e: [100, 0, 0] }, LeftFoot: { e: [-22, 0, 0] },
  LeftArm: { pe: arm[0] === 0 && arm[1] < 0 ? [160, -arm[1], arm[2]] : arm }, LeftForeArm: { e: [-18, -8, 0] },
});
const extendPose = (arm, spine = -8, foot = 30) => sym({
  Spine: { e: [spine, 0, 0] }, Spine1: { e: [spine * 0.7, 0, 0] }, Spine2: { e: [-4, 0, 0] }, Neck: { e: [-6, 0, 0] }, Head: { e: [-12, 0, 0] },
  LeftUpLeg: { e: [6, 3, 3] }, LeftLeg: { e: [4, 0, 0] }, LeftFoot: { e: [foot, 0, 0] }, LeftToeBase: { e: [-25, 0, 0] },
  LeftArm: { pe: arm }, LeftForeArm: { e: [-8, -5, 0] },
});
const landPose = (arm, deep) => sym({
  Spine: { e: [deep ? 24 : 14, 0, 0] }, Spine1: { e: [deep ? 12 : 8, 0, 0] }, Spine2: { e: [5, 0, 0] }, Neck: { e: [-6, 0, 0] }, Head: { e: [-6, 0, 0] },
  LeftUpLeg: { e: [deep ? -72 : -32, 3, 6] }, LeftLeg: { e: [deep ? 96 : 38, 0, 0] }, LeftFoot: { e: [deep ? -24 : -8, 0, 0] },
  LeftArm: { pe: arm }, LeftForeArm: { e: [-20, -8, 0] },
});
export const ACRO = {
  backflip: {
    label: 'Backflip', dur: 2.1, takeoff: 0.52, land: 1.14, axis: [1, 0, 0], turn: -360, land_dz: -0.22,
    keys: [
      { t: 0, spec: STAND(), crouch: 0 },
      { t: 0.32, spec: crouchPose([0, -55, 0]), crouch: 0.28, hz: -0.09 },
      { t: 0.52, spec: extendPose([0, 170, 0]), crouch: -0.07, hz: 0 },
      { t: 0.68, spec: tuck() },
      { t: 0.92, spec: tuck() },
      { t: 1.07, spec: landPose([25, 95, 0], false) },
      { t: 1.14, spec: landPose([25, 85, 0], false), crouch: 0.07, hz: -0.02 },
      { t: 1.36, spec: landPose([20, 50, 0], true), crouch: 0.25, hz: -0.1 },
      { t: 2.1, spec: STAND(), crouch: 0, hz: 0 },
    ],
  },
  sideflip: {
    label: 'Side flip', dur: 2.1, takeoff: 0.52, land: 1.13, axis: [0, 0, 1], turn: 360, land_dx: -0.28,
    keys: [
      { t: 0, spec: STAND(), crouch: 0 },
      { t: 0.32, spec: { ...crouchPose([0, -30, 0]), Spine: { e: [16, 0, 10] }, Head: { e: [-8, 0, 8] } }, crouch: 0.24, hz: -0.08, hx: 0.03 },
      { t: 0.52, spec: { ...extendPose([80, 165, 0]), Spine: { e: [-4, 0, -10] }, Spine1: { e: [-2, 0, -6] } }, crouch: -0.07, hx: 0 },
      { t: 0.68, spec: tuck({ Head: { e: [0, 0, -6] } }) },
      { t: 0.9, spec: tuck() },
      { t: 1.06, spec: landPose([75, 105, 0], false) },
      { t: 1.13, spec: landPose([70, 100, 0], false), crouch: 0.07 },
      { t: 1.35, spec: landPose([60, 70, 0], true), crouch: 0.24, hz: -0.09 },
      { t: 2.1, spec: STAND(), crouch: 0, hz: 0 },
    ],
  },
  tornado: {
    label: 'Tornado kick', dur: 2.0, takeoff: 0.5, land: 1.05, axis: [0, 1, 0], turn: 360, land_dz: 0,
    keys: [
      { t: 0, spec: STAND(), crouch: 0 },
      { t: 0.3, spec: { ...crouchPose([45, 36, 0]), Hips: { e: [0, 25, 0] }, Spine: { e: [16, 4, 0] }, Spine1: { e: [8, 4, 0] }, Spine2: { e: [5, 15, 0] }, ChestUpper: { e: [0, 12, 0] },
        Neck: { e: [-6, -18, 0] }, NeckUpper: { e: [0, -8, 0] }, Head: { e: [-6, -14, 0] },
        LeftArm: { pe: [20, 60, 0] }, RightArm: { pe: [160, 34, 0] } }, crouch: 0.18, hz: -0.08 },
      { t: 0.5, spec: { ...extendPose([30, 150, 0]), Hips: { e: [0, -15, 0] }, Spine2: { e: [0, -12, 0] }, ChestUpper: { e: [0, -8, 0] }, Neck: { e: [-6, 10, 0] }, Head: { e: [-8, 10, 0] } }, crouch: -0.07 },
      { t: 0.66, spec: { Spine: { e: [-6, -4, 0] }, Spine2: { e: [0, -12, 0] }, ChestUpper: { e: [0, -6, 0] }, Neck: { e: [0, 12, 0] }, Head: { e: [-4, 12, 0] },
        LeftUpLeg: { e: [-95, 5, 8] }, LeftLeg: { e: [115, 0, 0] }, LeftFoot: { e: [20, 0, 0] },
        RightUpLeg: { e: [-60, -4, -25] }, RightLeg: { e: [60, 0, 0] }, RightFoot: { e: [25, 0, 0] },
        LeftArm: { pe: [80, 100, 0] }, LeftForeArm: { e: [-60, -10, 0] }, RightArm: { pe: [-10, 42, 0] }, RightForeArm: { e: [-62, 10, 0] } } },
      { t: 0.8, spec: { Spine: { e: [-10, -4, 0] }, Spine1: { e: [-4, -4, 0] }, Spine2: { e: [-4, -12, 0] }, ChestUpper: { e: [0, -6, 0] }, Neck: { e: [4, 15, 0] }, Head: { e: [4, 14, 0] },
        LeftUpLeg: { e: [-90, 5, 8] }, LeftLeg: { e: [110, 0, 0] }, LeftFoot: { e: [20, 0, 0] },
        RightUpLeg: { e: [-80, -4, -22] }, RightLeg: { e: [6, 0, 0] }, RightFoot: { e: [30, 0, 0] },
        LeftArm: { pe: [85, 115, 0] }, LeftForeArm: { e: [-30, -10, 0] }, RightArm: { pe: [-45, 40, 0] }, RightForeArm: { e: [-30, 10, 0] } } },
      { t: 0.97, spec: landPose([50, 85, 0], false) },
      { t: 1.05, spec: landPose([50, 80, 0], false), crouch: 0.06 },
      { t: 1.27, spec: landPose([50, 60, 0], true), crouch: 0.22, hz: -0.09 },
      { t: 2.0, spec: STAND(), crouch: 0, hz: 0 },
    ],
  },
  // ---- showpieces (the viewer plays the mech deployment and the gun fire on top of these: see SHOWS in main.js)
  // 落下変形: dropped from 6.5 m. Spread to steady the fall, a front somersault tucked, then the legs come down, the back
  // thrusters brake the last metre (the fall's own curve below), and a deep three-point landing.
  dropDeploy: {
    label: 'Drop deploy', dur: 4.6, takeoff: 0, land: 2.0, axis: [1, 0, 0], turn: 360, land_dz: 0, drop: 6.5,
    keys: [
      { t: 0, spec: sym({ Spine: { e: [-14, 0, 0] }, Spine1: { e: [-8, 0, 0] }, Neck: { e: [-10, 0, 0] }, Head: { e: [-14, 0, 0] },
        LeftUpLeg: { e: [-18, 4, 14] }, LeftLeg: { e: [38, 0, 0] }, LeftFoot: { e: [20, 0, 0] }, LeftArm: { pe: [95, 30, 0] }, LeftForeArm: { e: [-25, -5, 0] } }) },
      { t: 0.55, spec: sym({ Spine: { e: [-18, 0, 0] }, Spine1: { e: [-10, 0, 0] }, Neck: { e: [-12, 0, 0] }, Head: { e: [-16, 0, 0] },
        LeftUpLeg: { e: [-22, 4, 18] }, LeftLeg: { e: [45, 0, 0] }, LeftFoot: { e: [20, 0, 0] }, LeftArm: { pe: [100, 20, 0] }, LeftForeArm: { e: [-30, -5, 0] } }) },
      { t: 0.82, spec: tuck() },
      { t: 1.3, spec: tuck() },
      { t: 1.62, spec: extendPose([70, 40, 0], -2, 10) },
      { t: 1.9, spec: landPose([40, 60, 0], false) },
      { t: 2.0, spec: landPose([40, 60, 0], false), crouch: 0.1, hz: -0.03 },
      { t: 2.22, spec: { ...landPose([30, 30, 0], true), Spine: { e: [36, 0, 0] }, Spine1: { e: [16, 0, 0] }, Head: { e: [-26, 0, 0] }, Neck: { e: [-16, 0, 0] },
        RightArm: { pe: [62, 12, 0] }, RightForeArm: { e: [-8, -5, 0] } }, crouch: 0.36, hz: -0.06 },
      { t: 3.05, spec: { ...landPose([30, 30, 0], true), Spine: { e: [34, 0, 0] }, Spine1: { e: [15, 0, 0] }, Head: { e: [-30, 0, 0] }, Neck: { e: [-16, 0, 0] },
        RightArm: { pe: [62, 12, 0] }, RightForeArm: { e: [-8, -5, 0] } }, crouch: 0.35, hz: -0.06 },
      { t: 3.75, spec: landPose([35, 45, 0], false), crouch: 0.08, hz: -0.02 },
      { t: 4.6, spec: STAND(), crouch: 0, hz: 0 },
    ],
  },
  // 宙返り砲撃: a high back somersault that opens out at the top, upside down, with the right arm straight up over the
  // head, i.e. pointing at the floor: the arm cannon fires three shots there, then the body tucks again to land.
  // 砲を構える: on the ground (no flight). The right arm comes up straight to the shoulder line while the forearm
  // opens and the cannon comes out of it; the left hand comes across to brace the right forearm, the torso turns the
  // right shoulder in, the knees give a little. Three shots, each kicking the arm up and the chest back, then it lowers.
  cannonAim: {
    label: 'Raise cannon', dur: 4.6, takeoff: 0, land: 0, axis: [1, 0, 0], turn: 0, ground: true,
    keys: (() => {
      const AIM = (kick = 0) => ({
        ...STAND_BASE,
        Spine: { e: [2 - 4 * kick, 10, 0] }, Spine1: { e: [2 - 4 * kick, 10, 0] }, Spine2: { e: [-2 * kick, 4, 0] },
        Neck: { e: [-2, -10, 0] }, Head: { e: [-4 + 3 * kick, -12, 0] },
        RightShoulder: { e: [0, -6, 0] },
        RightArm: { pe: [-10, 88 + 9 * kick, 0] }, RightForeArm: { e: [0, 0, 0] }, RightHand: { e: [0, 0, 0] },
        LeftShoulder: { e: [0, 10, 0] },
        LeftArm: { pe: [-12, 66 + 4 * kick, -85] }, LeftForeArm: { e: [-100, -15, 0] }, LeftHand: { e: [0, -10, 0] },
        ...fingersCurl('Left', [[45, 55, 30], [55, 65, 35], [58, 65, 35], [62, 60, 35]], [5, -10, 15]),
        LeftUpLeg: { e: [-10, 6, 4] }, RightUpLeg: { e: [-6, 10, -4] }, LeftLeg: { e: [16, 0, 0] }, RightLeg: { e: [14, 0, 0] },
      });
      const k = [
        { t: 0, spec: STAND(), crouch: 0 },
        { t: 0.45, spec: { ...AIM(), RightArm: { pe: [-6, 55, 0] }, LeftArm: { pe: [-20, 30, -10] }, LeftForeArm: { e: [-10, -60, 0] } }, crouch: 0.03 },
        { t: 0.85, spec: AIM(), crouch: 0.055 },
      ];
      for (const s of [1.6, 2.15, 2.7]) k.push({ t: s, spec: AIM(), crouch: 0.055 }, { t: s + 0.06, spec: AIM(1), crouch: 0.065, hz: -0.025 }, { t: s + 0.32, spec: AIM(), crouch: 0.055, hz: 0 });
      k.push({ t: 3.35, spec: AIM(), crouch: 0.055 },
        { t: 3.95, spec: { ...AIM(), RightArm: { pe: [-6, 35, 0] }, LeftArm: { pe: [45, 30, 0] }, LeftForeArm: { e: [-10, -30, 0] } }, crouch: 0.025 },
        { t: 4.6, spec: STAND(), crouch: 0 });
      return k;
    })(),
  },
  flipShot: {
    label: 'Flip shot', dur: 3.0, takeoff: 0.55, land: 1.62, axis: [1, 0, 0], turn: -360, land_dz: -0.3,
    keys: [
      { t: 0, spec: STAND(), crouch: 0 },
      { t: 0.34, spec: crouchPose([0, -55, 0]), crouch: 0.3, hz: -0.1 },
      { t: 0.55, spec: extendPose([0, 170, 0]), crouch: -0.07, hz: 0 },
      { t: 0.7, spec: tuck() },
      { t: 0.86, spec: { ...extendPose([40, 60, 0], -14, 30), RightArm: { pe: [0, 178, 0] }, RightForeArm: { e: [0, 0, 0] }, RightHand: { e: [0, 0, 0] },
        Head: { e: [-30, 0, 0] }, Neck: { e: [-14, 0, 0] } } },
      { t: 1.16, spec: { ...extendPose([40, 70, 0], -16, 30), RightArm: { pe: [0, 178, 0] }, RightForeArm: { e: [0, 0, 0] }, RightHand: { e: [0, 0, 0] },
        Head: { e: [-34, 0, 0] }, Neck: { e: [-14, 0, 0] } } },
      { t: 1.32, spec: tuck() },
      { t: 1.52, spec: landPose([25, 95, 0], false) },
      { t: 1.62, spec: landPose([25, 85, 0], false), crouch: 0.07, hz: -0.02 },
      { t: 1.86, spec: landPose([20, 50, 0], true), crouch: 0.27, hz: -0.1 },
      { t: 3.0, spec: STAND(), crouch: 0, hz: 0 },
    ],
  },
};

const COM_SEG = [['Hips', 0.14], ['Spine1', 0.16], ['Spine2', 0.16], ['Neck', 0.03], ['Head', 0.07]];
const LIMB = [['UpLeg', 'Leg', 0.1], ['Leg', 'Foot', 0.047], ['Foot', 'ToeBase', 0.015], ['Arm', 'ForeArm', 0.028], ['ForeArm', 'Hand', 0.017], ['Hand', null, 0.006]];
function centreOfMass(rig, out = new THREE.Vector3()) {
  out.set(0, 0, 0); let W = 0; const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (const [n, w] of COM_SEG) if (rig.map[n]) { out.addScaledVector(rig.map[n].getWorldPosition(a), w); W += w; }
  for (const s of ['Left', 'Right']) for (const [p, c, w] of LIMB) {
    const P = rig.map[s + p]; if (!P) continue; P.getWorldPosition(a);
    if (c && rig.map[s + c]) a.add(rig.map[s + c].getWorldPosition(b)).multiplyScalar(0.5);
    out.addScaledVector(a, w); W += w;
  }
  return out.divideScalar(W);
}
// spread of the body about its centre (a stand-in for the moment of inertia)
function spread(rig, c) {
  let r = 0, n = 0; const a = new THREE.Vector3();
  for (const k of ['Head', 'LeftHand', 'RightHand', 'LeftFoot', 'RightFoot', 'LeftLeg', 'RightLeg']) if (rig.map[k]) { r += rig.map[k].getWorldPosition(a).distanceToSquared(c); n++; }
  return r / n;
}
export function moveHipsWorld(rig, fn) {
  const h = rig.map.Hips, par = h.parent; par.updateWorldMatrix(true, false);
  const p = h.getWorldPosition(new THREE.Vector3()); fn(p); h.position.copy(par.worldToLocal(p)); rig.group.updateMatrixWorld(true);
}
function flattenFoot(S, w) {
  if (w <= 0) return;
  worldPt(S.f, S.heel, _w); worldPt(S.f, S.ball, _w2);
  const d = Math.hypot(_w2.x - _w.x, _w2.z - _w.z) || 1e-6;
  const ang = Math.atan2(_w2.y - _w.y, d) * w;
  const axis = new THREE.Vector3(_w2.z - _w.z, 0, -(_w2.x - _w.x)).normalize();
  S.f.getWorldQuaternion(_qa); setWorldQ(S.f, _qa.premultiply(_qb.setFromAxisAngle(axis, ang)));
}
function acroSetup(rig, name) {
  rig.userData = rig.userData || {}; rig.userData.acro = rig.userData.acro || {};
  if (rig.userData.acro[name]) return rig.userData.acro[name];
  const M = ACRO[name], snap = snapshot(rig);
  applySpec(rig, STAND_BASE, 0);
  const sole = soleSetup(rig);
  const hips0 = rig.map.Hips.getWorldPosition(new THREE.Vector3());
  const balls = {}; for (const s of ['Left', 'Right']) balls[s] = worldPt(sole[s].f, sole[s].ball, new THREE.Vector3()).setY(0);
  const C = { M, sole, hips0, balls, landOff: new THREE.Vector3(M.land_dx || 0, 0, M.land_dz || 0) };
  rig.userData.acro[name] = C;
  groundPose(rig, C, M.takeoff - 1e-4); C.cTO = centreOfMass(rig);
  groundPose(rig, C, M.land + 1e-4); C.cLD = centreOfMass(rig);
  const T = (M.land - M.takeoff) || 1;
  C.v0 = C.cLD.clone().sub(C.cTO).add(new THREE.Vector3(0, 0.5 * GRAV * T * T, 0)).divideScalar(T);
  // angle profile from the inertia: d(theta)/dt ~ 1 / I(t), normalised to the full turn
  const N = 48, inv = []; let acc = 0;
  for (let i = 0; i <= N; i++) {
    const t = M.takeoff + T * i / N; applySpec(rig, lerpSpec(M.keys, t).spec, 0);
    const c = centreOfMass(rig); inv.push(1 / Math.max(0.02, spread(rig, c)));
  }
  const cum = [0]; for (let i = 1; i <= N; i++) { acc += (inv[i - 1] + inv[i]) / 2; cum.push(acc); }
  C.turnProfile = cum.map((x) => x / acc);
  restore(rig, snap);
  return C;
}
function feetIK(rig, C, spot, w, flat) {
  for (const s of ['Left', 'Right']) {
    const S = C.sole[s];
    flattenFoot(S, flat);
    const ball = worldPt(S.f, S.ball, new THREE.Vector3());
    const goal = C.balls[s].clone().add(spot);
    const target = S.f.getWorldPosition(new THREE.Vector3()).add(goal.sub(ball));
    legIK(rig.map[s + 'UpLeg'], rig.map[s + 'Leg'], S.f, target, w);
  }
  rig.group.updateMatrixWorld(true);
}
function groundPose(rig, C, t) {
  const M = C.M, k = lerpSpec(M.keys, t), landed = t >= M.land;
  applySpec(rig, k.spec, 0);
  const spot = landed ? C.landOff : new THREE.Vector3();
  moveHipsWorld(rig, (p) => p.copy(C.hips0).add(spot).add(new THREE.Vector3(k.hx, -k.crouch, k.hz)));
  // the foot is flat on the floor except while pushing off onto the toes
  const flat = landed ? 1 : 1 - smooth(M.takeoff - 0.14, M.takeoff - 0.04, t);
  feetIK(rig, C, spot, 1, flat);
  toeClear(rig, C.sole);
}
/** Pose an acrobatic move `name` at time t (seconds). */
export function acroPose(rig, name, t) {
  const C = acroSetup(rig, name), M = C.M;
  if ((!M.drop && t <= M.takeoff) || t >= M.land) { groundPose(rig, C, t); return; }
  const T = M.land - M.takeoff, tau = t - M.takeoff, s = tau / T;
  applySpec(rig, lerpSpec(M.keys, t).spec, 0);
  const N = C.turnProfile.length - 1, fi = s * N, i0 = Math.min(N - 1, Math.floor(fi));
  const frac = C.turnProfile[i0] + (C.turnProfile[i0 + 1] - C.turnProfile[i0]) * (fi - i0);
  const R = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...M.axis).normalize(), M.turn * frac * DEG);
  const c0 = centreOfMass(rig);
  const h = rig.map.Hips;
  h.getWorldQuaternion(_qa); setWorldQ(h, _qa.premultiply(R));
  moveHipsWorld(rig, (p) => p.sub(c0).applyQuaternion(R).add(c0));
  // a drop: from rest at the top; the curve s^2 (1.6 - 0.6 s) falls faster and faster, then the thrusters brake it in
  // the last tenth (the vertical speed at touch-down is 1.4 h / T, a hard landing but not a free fall's)
  const target = M.drop ? C.cLD.clone().add(new THREE.Vector3(0, M.drop * (1 - s * s * (1.6 - 0.6 * s)), 0))
    : C.cTO.clone().addScaledVector(C.v0, tau).add(new THREE.Vector3(0, -0.5 * GRAV * tau * tau, 0));
  const c1 = centreOfMass(rig);
  moveHipsWorld(rig, (p) => p.add(target.sub(c1)));
  // the feet reach for the floor in the last instant before touch-down
  const wl = smooth(T - 0.08, T, tau);
  if (wl > 0) feetIK(rig, C, C.landOff, wl, wl);
  toeClear(rig, C.sole);
}

export function bodyEuler(bone) { return qToEuler(getBodyRotation(bone)); }

/** Build glTF animation clips (one per preset + walk cycle). Track names use uuids. */
export function buildClips(rig, faceHook = null, userPoses = [], extras = []) {
  const snap = snapshot(rig);
  const clips = [];
  // faceHook(kind, t): sets the face (blendshapes + eye bones) for that motion frame, so the clips carry the face too
  const shown = (o) => { let v = true; o.traverseAncestors((a) => { if (!a.visible) v = false; }); return v && o.visible; };
  const fm = faceHook ? (rig.morphMeshes || []).filter(shown) : [];
  const sample = (times, poseFn, name, kind = null, nopt = {}) => {
    const qs = rig.bones.map(() => []), hp = [], mv = fm.map(() => []), XB = rig.rigPlus ? rig.rigPlus.bones : [], xq = XB.map(() => []);
    for (const t of times) {
      poseFn(t);
      if (faceHook) { faceHook(kind, t); fm.forEach((m, i) => mv[i].push(...m.morphTargetInfluences)); }
      const nat = naturalApply(rig, nopt);
      rig.bones.forEach((b, i) => { const q = b.quaternion.clone().normalize(); qs[i].push(...q.toArray().map((v) => Math.max(-1, Math.min(1, v)))); });
      XB.forEach((b, i) => { const q = b.quaternion.clone().normalize(); xq[i].push(...q.toArray().map((v) => Math.max(-1, Math.min(1, v)))); });   // extra deformation bones (rigPlus.js), set by naturalApply
      hp.push(...rig.map.Hips.position.toArray());
      naturalRestore(nat);
    }
    const tracks = rig.bones.map((b, i) => new THREE.QuaternionKeyframeTrack(`${b.uuid}.quaternion`, times, qs[i]));
    tracks.push(new THREE.VectorKeyframeTrack(`${rig.map.Hips.uuid}.position`, times, hp));
    XB.forEach((b, i) => tracks.push(new THREE.QuaternionKeyframeTrack(`${b.uuid}.quaternion`, times, xq[i])));
    fm.forEach((m, i) => tracks.push(new THREE.NumberKeyframeTrack(`${m.uuid}.morphTargetInfluences`, times, mv[i])));
    clips.push(new THREE.AnimationClip(name, times[times.length - 1], tracks));
  };
  const names = { apose: 'Pose_APose', tpose: 'Pose_TPose', stand: 'Pose_Stand', walk: 'Pose_Walk', gun: 'Pose_GunAim' };
  romUse('built-in');
  for (const [k, p] of Object.entries(PRESETS)) sample([0, 1 / 30], () => applyPreset(rig, p, comDeLeva), names[k], k, { shr: k !== 'tpose' && k !== 'apose' });   // reference poses stay textbook
  // poses made in the pose editor go into the file as one-frame clips too
  romUse('user');   // poses made by hand use the selected range of motion; everything built in uses the typical one
  for (const u of userPoses) sample([0, 1 / 30], () => applyUserPose(rig, u), 'Pose_User_' + u.name.replace(/[^\p{L}\p{N}_\-]+/gu, '_'), null);
  romUse('built-in');
  const times = []; for (let f = 0; f <= 32; f++) times.push(f / 32);
  sample(times, (t) => walkCycle(rig, t), 'Walk_Cycle', 'walk');
  const acroNames = { backflip: 'Acro_BackFlip', sideflip: 'Acro_SideFlip', tornado: 'Acro_TornadoKick', dropDeploy: 'Show_DropDeploy', flipShot: 'Show_FlipShot', cannonAim: 'Show_CannonAim' };
  for (const [k, M] of Object.entries(ACRO)) {
    const ts = []; for (let f = 0; f <= Math.round(M.dur * 30); f++) ts.push(f / 30);
    sample(ts, (t) => acroPose(rig, k, t), acroNames[k], k);
  }
  // extra motions from other modules (walking speeds / start / stop, mannerisms): { name, times, fn, kind }
  for (const X of extras) sample(X.times, X.fn, X.name, X.kind || null);
  restore(rig, snap);
  return clips;
}

// ---------------------------------------------------------------- user poses (pose editor)
// A pose is stored as body-axis eulers (the same convention as the presets) of every bone that is off its rest
// rotation, plus the hips' world offset from rest. Hair bones are left out (they are driven by the hair physics).
export function captureUserPose(rig, name) {
  const bones = {};
  for (const b of rig.bones) {
    const k = b.userData.key; if (!k || /^Hair/.test(k)) continue;
    const e = qToEuler(getBodyRotation(b));
    if (Math.abs(e[0]) + Math.abs(e[1]) + Math.abs(e[2]) > 0.05) bones[k] = e.map((v) => Math.round(v * 100) / 100);
  }
  const h = rig.map.Hips, rest = h.parent.localToWorld(h.userData.restLocalP.clone());
  const off = h.getWorldPosition(new THREE.Vector3()).sub(rest);
  return { name, hips: off.toArray().map((v) => Math.round(v * 1e5) / 1e5), bones };
}
export function userSpec(u) {
  const spec = {}; for (const [k, e] of Object.entries(u.bones || {})) spec[k] = { e };
  return spec;
}
export function applyUserPose(rig, u) {
  applySpec(rig, userSpec(u), 0);
  if (u.hips) moveHipsWorld(rig, (p) => p.add(new THREE.Vector3(...u.hips)));
}
/** Mirror the current pose left <-> right (body eulers: x kept, y and z negated; the hips' x offset negated). */
export function mirrorPose(rig, mode = 'swap') {
  const u = captureUserPose(rig, 'm'), out = { name: 'm', hips: [-u.hips[0], u.hips[1], u.hips[2]], bones: {} };
  const keys = new Set(rig.bones.map((b) => b.userData.key).filter((k) => k && !/^Hair/.test(k)));
  const get = (k) => u.bones[k] || [0, 0, 0];
  for (const k of keys) {
    const L = k.startsWith('Left'), R = k.startsWith('Right');
    let src = k;
    if (mode === 'swap' && (L || R)) src = mirrorName(k);
    else if (mode === 'LtoR' && R) src = mirrorName(k);
    else if (mode === 'RtoL' && L) src = mirrorName(k);
    const e = get(src);
    const flip = mode === 'swap' || src !== k;
    out.bones[k] = flip ? [e[0], -e[1], -e[2]] : e.slice();
    if (mode !== 'swap' && !L && !R) out.bones[k] = e.slice();
  }
  if (mode !== 'swap') out.hips = u.hips;
  applyUserPose(rig, out);
}

/** Apply a preset: its spec and hips height, then (comX) slide the body sideways over the feet, legs re-solved by IK
 * so the feet keep their place, until the centre of mass is at that x. */
// put the lowest point that can bear weight on the floor: the soles (heel, ball, toe tip), the top of a pointed foot,
// the knees (the front of the kneecap) and the hands (the palm)
export function groundContacts(rig) {
  const S = soleSetup(rig), w = new THREE.Vector3(); let lo = Infinity;
  rig.group.updateMatrixWorld(true);
  for (const s of ['Left', 'Right']) {
    lo = Math.min(lo, worldPt(S[s].f, S[s].heel, w).y, worldPt(S[s].f, S[s].ball, w).y, worldPt(S[s].t, S[s].tip, w).y);
    lo = Math.min(lo, rig.map[s + 'Foot'].getWorldPosition(w).y - 0.045, rig.map[s + 'ToeBase'].getWorldPosition(w).y - 0.025);
    lo = Math.min(lo, rig.map[s + 'Leg'].getWorldPosition(w).y - 0.05);
    lo = Math.min(lo, rig.map[s + 'Hand'].getWorldPosition(w).y - 0.02);
  }
  // the skinned body itself, where it is known (main.js): its lowest point goes on the floor (a hand laid flat, a
  // foot on its edge or a fingertip can reach lower than the joint estimates above, which can also undershoot)
  if (rig.lowestBody) lo = rig.lowestBody() + 0.004;
  moveHipsWorld(rig, (q) => { q.y -= lo; });
}
export function applyPreset(rig, p, com) {
  applySpec(rig, p.spec, p.hipsY || 0);
  if (p.ground) groundContacts(rig);
  // pelvis: [anterior tilt, -, obliquity] in degrees, turned about the hip joint centre after the spec with the feet
  // kept where the spec put them (legs re-solved): the free-leg side of the pelvis drops in a relaxed one-leg stance
  if (p.pelvis) {
    rig.group.updateMatrixWorld(true);
    const pins = ['Left', 'Right'].map((s) => ({ s, p: rig.map[s + 'Foot'].getWorldPosition(new THREE.Vector3()), q: rig.map[s + 'Foot'].getWorldQuaternion(new THREE.Quaternion()) }));
    // pivot: the weight-bearing hip (p.stance) stays put, so the straight stance leg keeps its foot on the floor and only
    // the free side drops (its knee takes up the difference)
    const H = rig.map.Hips, c = p.stance ? rig.map[p.stance + 'UpLeg'].getWorldPosition(new THREE.Vector3())
      : rig.map.LeftUpLeg.getWorldPosition(new THREE.Vector3()).add(rig.map.RightUpLeg.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(p.pelvis[0] * DEG, (p.pelvis[1] || 0) * DEG, p.pelvis[2] * DEG, 'XYZ'));
    const hp = H.getWorldPosition(new THREE.Vector3()), off = hp.clone().sub(c).applyQuaternion(q);
    const pq = H.parent.getWorldQuaternion(new THREE.Quaternion()), wq = H.getWorldQuaternion(new THREE.Quaternion()).premultiply(q);
    H.quaternion.copy(pq.invert().multiply(wq));
    moveHipsWorld(rig, (pos) => { pos.copy(c).add(off); });
    rig.group.updateMatrixWorld(true);
    for (const k of pins) legIK(rig.map[k.s + 'UpLeg'], rig.map[k.s + 'Leg'], rig.map[k.s + 'Foot'], k.p, 1, k.q);
    rig.group.updateMatrixWorld(true);
  }
  if (p.comX === undefined || !com) return;
  const pins = ['Left', 'Right'].map((s) => ({ s, p: rig.map[s + 'Foot'].getWorldPosition(new THREE.Vector3()), q: rig.map[s + 'Foot'].getWorldQuaternion(new THREE.Quaternion()) }));
  for (let it = 0; it < 4; it++) {
    const dx = p.comX - com(rig).x;
    if (Math.abs(dx) < 2e-4) break;
    moveHipsWorld(rig, (q) => { q.x += dx * 1.1; });
    for (const k of pins) legIK(rig.map[k.s + 'UpLeg'], rig.map[k.s + 'Leg'], rig.map[k.s + 'Foot'], k.p, 1, k.q);
    rig.group.updateMatrixWorld(true);
  }
}
