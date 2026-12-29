// Head size/placement shared by rig.js and head.js (kept separate to avoid a circular import).
import * as THREE from 'three';
import { chinBottom } from './headShape.js';
// head scale: 1.30 was the original anime proportion (~6.3 heads). The body is now sized to the supplied jacket and
// sneakers: the jacket's hood must fit completely over the head (with the bob), so the head (with the bob) sits inside the raised hood: face in the hood's front opening, hair under its crown
export const HS = 1.17;
export const HAIR_TOP_L = 0.26746;            // hair top above the chin, in head units (top = CHIN_Y + HAIR_TOP_L * HS)
export const CHIN_Y = 1.4712;                        // chin stays put; the head grows upward from it
export const HC = new THREE.Vector3(0, CHIN_Y - chinBottom() * HS, 0.004); // head centre (world, before GLOBAL_SCALE)
