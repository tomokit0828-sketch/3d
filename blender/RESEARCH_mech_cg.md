# Mechanical and robotics CG: research notes and how they are applied (AR-7)

## 1. Hard-surface modelling (Blender)
- Order: primary forms, then cuts (booleans), then bevels, then normals. Modifier stack: Boolean, then Bevel (angle limited
  or weighted), Mirror late, Weighted Normal at the bottom.
- Bevel width must stay under half the thinnest groove or wall, or it clamps. Keep bevel width the same across the model.
- Turn on Bevel > Harden Normals together with Weighted Normal > Face Influence, so large flat panels shade flat.
  If either changes nothing, the face is not really flat.
- Panel lines only after the primary forms are stable, and only at real boundaries: access hatches, material changes,
  manufacturing seams. Same width and depth everywhere.
- Applied: the skeleton parts get Bevel (Harden Normals) + Weighted Normal in build_skeleton.py before export, so their
  edges catch a highlight like machined parts instead of reading as smooth CG blobs.

## 2. Mechanical rigging
- Pistons: aim each half at the other half's pivot (Damped Track), never at the other half itself, to avoid a constraint loop.
- Mechanical parts do not stretch: use Damped Track or Locked Track for the cylinder and rod, not Stretch To. Only the
  overlap between them changes.
- Hinges: one axis plus Limit Rotation. Check bone roll when axes flip.
- For a game engine or viewer, bake what the constraints produce into keys or rigid per-bone parts. This is why the skeleton
  GLB carries rest matrices and is hung rigidly on bones.

## 3. Real humanoid robot layouts (for believable internals)
- Rotary joints are usually a motor plus a harmonic drive: shoulder, elbow, hip rotation.
- The knee and ankle usually use a linear actuator (motor plus ball screw) through a linkage. The ankle often uses
  two parallel linear actuators: stiff, and it holds a standing pose cheaply.
- To keep the limb end light, put actuators close to the body (near the hip or thigh) and run the force down through links.
- Applied: the next step is knee and ankle drives as thigh-mounted ball-screw actuators and a twin parallel ankle link
  inside the shin skin, instead of many small struts.

## 4. Mech design language
- The silhouette must read as a thumbnail. Check detail density at 50% zoom and keep it even, with calm areas between
  dense ones.
- Every detail needs a functional reason (seam, cooling, fastener, drive). Repeat the same angles and parts across the
  body for cohesion, like one manufacturer's standard components.
- Each joint should show how it moves and where its range ends.
- Applied: fewer, larger parts. One set of joint housings (titanium bearing ring), one set of cable colours, used
  everywhere.

## 5. Materials (PBR)
- Polished steel has roughness 0.1-0.2. Brushed or worn metal is 0.3-0.5. Brushed metal uses anisotropy of about 0.3-0.9,
  rotated along the machining.
- Lacquered or painted parts use a clear coat (glTF KHR_materials_clearcoat).
- Edge wear: mask with Pointiness or AO, then bake it. glTF cannot carry procedural nodes, so wear must be baked to a
  texture for the viewer.
- Applied: the frame uses gloss black with a clear coat, titanium with anisotropy, and elastomer. These come from
  assets/tex/ar7_materials.json.

## 6. Transformation and deployment in production
- Transformers (ILM, MPC): every visible piece is its own rigged part. The tools let animators split, regroup and hide
  geometry per shot. Interpenetration is fixed per part, and the parts that are hidden while folded are modelled as the
  cavity behind each moving panel.
- Pleroma: the unfolding sections were designed so they fit back perfectly, with real hinge and piston research.
- Applied: one rule for AR-7. A panel only opens if there is a modelled cavity and a hinge behind it, and nothing passes
  through the skin in any test pose (checked in Blender against 10 poses).


## 7. Baking for glTF (round 2)
- Procedural nodes do not survive glTF export, so bake them to images in Cycles first.
- A baked AO map exports only when it is wired into the Occlusion input of a "glTF Material Output" node group.
  It sits in the R channel, so one ORM image can carry it: R = occlusion, G = roughness, B = metallic, set to Non-Color.
- Wire roughness and metallic through Separate RGB, with G to Roughness and B to Metallic. The exporter then copies the
  image as it is.
- Applied next: bake AO plus a curvature-driven edge wear into an ORM image and a base colour per part atlas, in Cycles.

## 8. Opening the skin over the interior (round 2)
- Cutaway: discard skin fragments by a mask. Use the post-skinning position or a per-vertex region attribute, so the hole
  follows the pose. Shade back faces (gl_FrontFacing false) as the cavity wall, which gives the inner hull for free.
- Discarded fragments still cast shadows. Patch customDepthMaterial / customDistanceMaterial with the same discard.
- A seam should be part of the design: put it at a structural boundary, not as a random cut (GITS 2017 panel lines).
- Applied next: the skin gets a per-vertex panel id from Blender. Each panel is a rigid Blender part (skin outside,
  machined inside, hinge barrel on one edge) that opens on its hinge, while that skin region is discarded and the cavity
  wall shows.

### Sources (round 2)
- Blender manual, glTF 2.0: https://docs.blender.org/manual/en/5.2/addons/scene_gltf2.html
- three.js: clipped objects as solid: https://discourse.threejs.org/t/how-to-render-clipped-objects-as-solid-objects-with-predefined-color/47280
- three.js: discarded fragments still cast shadows: https://discourse.threejs.org/t/discarded-fragments-still-cast-shadows/60249
- GLSL cutaways (Wikibooks): https://en.wikibooks.org/wiki/GLSL_Programming/Blender/Cutaways
- Cyborg movies, body augmentation design: https://room3000.com/articles/cyborg-movies-body-augmentation-design/


## 9. Manufacturing order of a full-body prosthetic shell (round 3, requested: follow the shelling build sequence)
- Each step in the anime opening makes the body more human: a mechanical skeleton with muscle attachments, then
  muscle, then skin, then hair.
- In the 2017 live-action film, Weta Workshop built it physically in layers: the internal skeleton (1:1, scaled to the
  actress), a muscle layer round it, and a ballistic-gel layer that gives the final form. Separately there was a
  1:1 white dummy for the liquid dip. MPC built matching digital skeleton and muscle layers and mixed practical and CG.
- Real artificial muscle: a multifilament muscle is a bundle of many thin McKibben actuators (braided sleeve round a
  tube, about 18 degree braid angle). It contracts axially when it expands radially. Kengoro and Musashi are
  tendon-driven, with more than 70 muscles.
- How this is used here: the build order and layer structure (a manufacturing process, which is generic), not the
  film's shots, character or designs. The AR-7 body is built in Blender in the same order, each layer fitted inside the
  next and checked in every pose:
  1. endoskeleton (done: build_skeleton.py, checked with the winding number in 10 poses)
  2. artificial muscle layer: multifilament bundles with a braided-sleeve surface, from origin to insertion, wrapping the
     skeleton and filling the space up to the skin, skinned like the body so it bends with it
  3. gel / subdermal layer: a thin translucent layer just under the skin
  4. skin: the CloneX body, unchanged
  Deployment then reveals the layers in the same order in reverse: skin, then gel, then muscle, then skeleton.

### Sources (round 3)
- Anime review describing the opening's steps: https://medium.com/anitay-official/mamoru-oshiis-ghost-in-the-shell-1995-anime-movie-review-3f66565acf60
- fxphd, MPC on Ghost in the Shell: https://www.fxphd.com/fxblog/mpc-ghost-in-the-shell/
- Digital Media World, MPC: https://www.digitalmediaworld.tv/in-depth/mpc-looks-inside-the-ghost-in-the-shell
- Scoop NZ, Weta builds: https://www.scoop.co.nz/stories/CU1703/S00541/wellingtons-ghost-in-the-shell-transformation.htm
- Art of VFX, Guillaume Rocheron: https://www.artofvfx.com/ghost-in-the-shell-guillaume-rocheron-overall-vfx-supervisor-mpc/
- Multifilament muscles (ROBOMECH J.): https://link.springer.com/article/10.1186/s40648-016-0061-3
- Patterned structure muscle (Kengoro / Musashi): https://arxiv.org/pdf/2410.07682

## 10. Lighting gloss black for judging it (round 3)
- A grey world and large soft boxes make a black clearcoat mirror its surroundings, so it reads as chrome. That was the
  "silver" in the first look render; the material values themselves were right (base 0.006, coat 1.0).
- Use a near-black world, long thin strip lights with hard edges for the highlight lines, and black cards that show only
  in the reflections to define the edges.
- Sources: https://foxrenderfarm.com/news/realistic-product-lighting-in-blender ,
  https://novedge.com/blogs/design-news/cinema-4d-tip-cinema-4d-product-visualization-lighting-workflow ,
  https://visualeducation.com/?p=49256 , https://xo3d.co.uk/resources/3d-rendering/product-rendering/lighting-guide/

## Sources
- Hard surface e-book (Gambrell / Ryuurui): https://s3.amazonaws.com/kajabi-storefronts-production/sites/173317/themes/3514268/downloads/v3FxcT4WSKylD9bD5A3h_The_Hard_Surface_E-book.pdf
- Blender Base Camp, custom normals: https://www.blenderbasecamp.com/custom-normals-blender-hard-surface-tip/
- Blender manual (old), rigging mechanics: https://download.blender.org/documentation/htmlI/ch16s10.html
- Blender Artists, sliding actuators: https://blenderartists.org/t/mechanical-rigs-with-sliding-actuators/1280906
- Bipedal humanoid hardware review: https://arxiv.org/pdf/2103.04675
- RH5 humanoid: https://arxiv.org/pdf/2101.10591
- Industrial vs humanoid joints: https://zanerobotics.substack.com/p/industrial-vs-humanoid-robot-joints
- Khronos glTF PBR: https://www.khronos.org/gltf/pbr/
- Transformers VFX (JPR): https://www.jonpeddie.com/news/big-parts-and-a-vfx-transformation-for-the-characters-in-the-latest-transformers-film/
- Digital Production, "Thousands of parts": https://digitalproduction.com/2022/02/23/tausende-teile/
- Pleroma (AWN): https://www.awn.com/vfxworld/pleroma-can-robot-prototype-save-workers-unleashed-ai
- CGWORLD, mech designer meets 3DCG: https://cgworld.jp/feature/mchdsgn01-yns.html
- How to draw mechs (density check): https://manga.jpn.org/mekanoegakihoukassoumadekanzengaido.html
- Mech concept art guide: https://picozu.com/mech-concept-art/

## Baked texture grain and exact silhouettes (Schrödinger, 2026-12)
- Problem: baked AO at 48 samples left texel-to-texel speckle (measured: mean |texel - 3x3 mean| up to 0.033 on the
  spring, 0.026 on bolt/trigger). On flat dark panels that speckle reads as "pixelated" at the suit density (2 px/mm).
- Fix applied in common/texel.py: AO limited to a local distance (World > Light Paths > AO distance = 8 mm, so only real
  crevices darken), 256 AO samples, a Gaussian blur done *inside each UV island* (normalised convolution: blur(a*m)/blur(m),
  so island borders never pull in the empty background), margin 16 px against seams, and a softer AO mix (0.55..1).
  Same idea as "bake at higher samples / denoise the bake, then dilate" in Blender baking guides (Blender manual, Render >
  Cycles > Baking: margin and extend; normalised convolution: Knutsson & Westin 1993).
- Presentation renders were also part of the grain: this Blender build has no OpenImageDenoise, so samples were raised.
- Exact side silhouette: every part is boolean-intersected (EXACT solver) with the whole traced outline extruded through
  the gun, so no detail, screw or internal can stick out in the side view; the sight window inset stays in plane
  (inset_region depth 0) because a recess on a finely traced, many-faced front produced spikes.
- Matching metric: the reference is a 590 px JPEG with anti-aliased edges, so pixels on its outline are ambiguous.
  Reported both strict IoU and "mismatch farther than 1 px from the reference outline" (boundary-tolerant, like the
  boundary F-score of Perazzi et al., DAVIS 2016).

## Engraved panel lines (moulding) baked, not modelled (Schrödinger, 2026-12-22)
- Panel lines on hard-surface game assets are normally carried by the normal map and a cavity/AO mask, not by cutting the
  low-poly mesh: cutting adds long thin triangles and shading artefacts and, here, would break the exact silhouette boolean.
  Common practice: "floaters"/decals or height-to-normal baking (Polycount wiki "Normal map" and "Floaters"; Marmoset
  Toolbag baking tutorials; Substance "Normal from height"). Blender equivalent: a Bump node in the material, baked with
  Cycles NORMAL (tangent space) at the asset's texel density (Blender manual, Render > Cycles > Baking).
- Trace: black-hat (grey closing minus image) finds dark features thinner than the 7 px element (engraved grooves);
  Canny on the tone finds steps where panels meet. Skeletonise, walk to polylines, and keep only long, straight lines
  (turning per length < 0.035 rad/px): wiggly ones are shading and reflections, little rings are screw heads.
  (Soille, Morphological Image Analysis, ch. top-hat; Canny 1986.)
- Profile: 1.4 mm wide, 0.6 mm deep, rounded V (Gaussian-blurred line), projected along X onto faces with |n.x| > 0.75 so
  both sides get the same lines and top faces are not streaked. Cavity darkens the groove floor by up to 60 %.
- Groove width vs texel density: at 2 px/mm a 1.4 mm line is about 3 texels, the minimum that still reads as a bevelled
  groove under a moving light without aliasing (rule of thumb from texel-density guides: features >= 2-3 texels).

## Circular bayonet connector as a working nape port (2026-12-22)
The nape port is built as a generic circular bayonet connector so it reads as something a cable plugs into, not a badge:
- Receptacle: metal shell, three bayonet pins spaced 120 deg on its outer face near the end, a keyway in the bore,
  a dielectric insert carrying pin contacts (US 4531802, US 4542952 drawings).
- Plug: matching insert with socket contacts and a key that enters the keyway, so the plug can only go in one way;
  a coupling ring with three helical ramp grooves that pull the plug in as it turns (about 1/3 turn), ending in a detent
  that holds each pin (US 3892458, US 4235498).
- Behind the plug: a backshell / strain relief taper so the cable leaves without a kink.
- Sequence for animation: align the key, push in axially until the pins meet the ramp mouths, turn the ring and draw
  the plug home, detent click; reverse to unplug.
Sources: https://patents.google.com/patent/US3892458A , https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/4531802 ,
https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/4235498

## Shooting stances (gun hold in the viewer, 2026-12-22)
Status: only abstracts and search snippets were read. The full texts were behind hosts this session cannot reach
(ojs.ub.uni-konstanz.de, actabio.pwr.edu.pl, www.ssusa.org).
- Din & Rambely, "Joint angles of standing rifle shooting (M16)", ISBS Proceedings 2012 (ojs.ub.uni-konstanz.de/cpa).
  Right shoulder flexion about 52±7°, left about 32±9°, elbow about 118±8° (110-120°); the posture was consistent across
  shooters. Used for the arm angles and the elbow-drop targets in shoulderStance/clearArm (right 40°, left 65°).
- Dura et al. (Univ. of Valencia), standing air-rifle posture: trunk extension plus lateral bend toward the support side.
- Acta of Bioengineering and Biomechanics (2025): how the handling and the support length affect stability while aiming.
- Villa et al.: narrow vs wide foot stance, and its effect on sway.
- US Army TC 3-22.9 "Rifle and Carbine" (2016): standing, kneeling (traditional and reverse), sitting and prone.
  Head upright, bring the rifle to the eye (not the head to the stock), support elbow under the rifle, elbows down.
- Pistol: Isosceles vs Weaver. Westmoreland (1989): 78.6% of officers ended in an Isosceles under stress. Weaver is
  bladed with push-pull isometric tension: firing arm nearly straight, support elbow bent and pointing down.

## Hoverboard export and tricks (2026-12-23)
- Blender's glTF exporter in animation mode SCENE writes one glTF animation per animated object (Move, Lean, Float, ...).
  three.js GLTFLoader returns them as separate AnimationClips; playing only animations[0] silently drops the others.
  Merge them (they share one timeline): `new AnimationClip('board', -1, gltf.animations.flatMap(a => a.tracks))`.
  Checked by reading the GLB channels directly (Lean rotation quaternion reached (0,0,1,0) at the roll's midpoint).
- Rider + board rotations (flips, corks, rolls) turn about the rider's centre of mass, not the board centre:
  Move.location = COM(t) - Rz(yaw) Rxyz(pitch, roll) (0, 0, k), k = deck top + 0.72 m. The body flies one parabola and
  the board swings around it (the hips throw the rotation; source: standard rigid-body free flight, angular momentum about the COM).
- Board-only flips need the feet out of the board's swept volume: sweep radius about the long axis 0.58 m (wings),
  end over end 0.75 m (99.5 percentile of vertices), so the Rider node lifts the soles 0.59 / 0.76 m mid-flip.

## Rider lean from the board's motion (hoverboard, 2026-12-23)
- A standing rider lines up with the specific force f = a - g (gravito-inertial vector): lean angle = atan(a_h / g),
  load = |f| / g. Turns: the coordinated bank tanθ = v²/(g·r); what the board's own bank does not cover is left for the
  body. Sources: standard rigid-body / vehicle dynamics; snowboard and skateboard biomechanics describe the rider
  "stacking" the COM over the edge along the resultant force (e.g. Vaverka et al., snowboard turn kinetics; Mayagoitia
  2002 on human balance on moving platforms: response latency ~100–150 ms -> first-order lag τ = 0.12 s here).
- Ankle strategy vs hip strategy (Horak & Nashner 1986): small/slow perturbations are taken at the ankles (whole body
  tips as an inverted pendulum), larger/faster ones add hip/trunk flexion -> here 60 % as hips over the ankles, 40 %
  as trunk bend.
- Head stabilisation in roll toward the gravitational vertical (vestibulo-collic / cervico-collic reflexes, Pozzo et
  al. 1990 "head stabilization during locomotion"): half of the world-vertical tilt, faded out past ~35° (inverted
  tricks).
- Implementation: baked per frame in Blender (export_glb.py 'lean' extras: nose, side, load, upNose, upSide); the
  viewer adds it for the frame only, feet kept on the deck with the two-bone leg IK (measured 0 mm sole drift).

## Skateboard physics (2026-12-23), applied to the hoverboard tricks / ride
- Ollie (Burgess, arXiv 2310.11599, read in full): 2D board + point-mass rider, hybrid contact phases. Table I: rider
  65 kg, board 5 kg, wheelbase L 0.50 m, tail w 0.16 m, deck height d 0.10 m, wheel r 0.0275 m, hip height H 0.85 m,
  restitution e 0.8. Phases: weight back until the front reaction R1 -> 0; pivot about the rear axle until the tail
  strikes, r + (d - r)cos(phi) = w sin(phi) (Eq. 6) -> phi = 33.4 deg; kick-off as an inelastic impact,
  phi_dot+ = -e phi_dot- (Eq. 7); airborne, levelled; lands front first, pivot about the front axle, then the back.
  -> build_tricks.py pop_track(): board-only pitch on Trick about the axle (Trick moved so the axle stays put), the
  rider's soles kept above the tilted deck (front foot 0.45 m from the axle).
- Lean-to-steer (HUSKY, arXiv 2602.03205 Eq. 1, 9, 10): tan(sigma) = tan(lambda) sin(gamma), yaw rate
  psi_dot = (v / L) tan(lambda) sin(gamma). Not applied yet: the truck rake lambda is not given in what was read.
- Pumping (Kogelbauer et al., arXiv 2312.17671): the rider raises / lowers the COM (|h_ddot| <= g) at the right phase
  of a ramp to gain amplitude; kinetic friction mu ~ 0.02 measured. Not applied (no ramp in the course).
- Not readable from here: Varszegi et al. 2016 speed-wobble (reflex delay; full text blocked), Hubbard 1979 (abstract
  only: roll mode stabilised above a critical speed), Heinen et al. 2024 ollie optimisation (host not reachable).
- Wind on hair / clothes: relative air speed = rider speed (course) or cruise 6 m/s; spring-bone wind term 0.07 v^2
  (capped), loose cloth (gap to body capsules > 8 mm) displaced downwind up to 2.2 cm with travelling ripples, before
  the capsule push-out so it cannot enter the body. Measured: hair tip 143 deg -> 95 deg from vertical at 6 m/s.

## Natural body control: why it failed and how it is measured now (2026-12-23)
- Comfort of a held posture: Kee & Karwowski 2001, Ergonomics 44(6):614-648, joint angles of isocomfort, sitting and
  standing males, 60 s holds. Discomfort rises with the deviation from neutral as a share of the range. The hip is the
  least tolerant and the elbow the most. LUBA (Kee & Karwowski, Appl Ergon 35:357, 2004) turns this into a postural
  load index. -> window.postureAudit(): worstFrac = deviation / clinical range per joint; > 0.5 strained, > 1.0 past.
- Pose-dependent joint limits: Akhter & Black 2015, CVPR 1446-1455 (PosePrior, gymnasts and martial artists). Limits
  change with the neighbouring joints, so the per-joint ellipse limits of rom.js admit invalid combinations. To do.
- Quiet standing: Duarte & Zatsiorsky 1999, Motor Control 3:12-27 (COP migration, weight shifts from leg to leg);
  Prado, Dinato & Duarte 2011 (young adults shift more than half their body weight about 4x as often as older adults).
- Trigger finger: the pad of the distal phalanx on the trigger is the standard (sport-shooting sensor study, IOS Press
  Technol Health Care, thc219005). Long fingers use the middle phalanx. Instructor sources agree that the pull must go
  straight back.
- Power grasp on cylinders: Irwin & Radwin 2008 (handles 25-76 mm, each segment rotated to contact). DIP/PIP moments
  peak near 31 mm diameter (CDC-hosted simulation). Lee & Zhang 2005 (28 subjects, 45/50 mm handles).
- Baseline (2026-12-23, typical range): stand 0.33, 0 strained; gun 0.95, 20 strained (fingers); ride 0.92, 8
  strained (neck); most action presets sit at 1.0-1.2 (on the edge of or past the clinical range, because the limiter
  allows the record range). Balance margin: stand +71 mm, lunge -654 mm, stalk -250 mm. Hands and knees are not yet
  counted as support.
- Texel audit (blender/check/texel_audit.py), against 2.0 px/mm (3.5 near the head):

| Asset | Density | Status |
|---|---|---|
| earrings | 3.52 | OK |
| nape | 3.52 | OK |
| schrodinger | 2.00 | OK |
| rifle | 2.00 | 40 % untextured |
| handgun | 24.5 | 12x too fine |
| launcher | 0.99 | half |
| c26a weapon | 5.75 | 5 % untextured |
| hoverboard | 5.31 | too fine |
| earring_cross | — | 100 % untextured |

  This is why some equipment looks "pasted on": its pixel grain differs from the skin's.

## Beautiful upright stance: contrapposto by numbers (2026-12-23)
Sources (research/lit.py; full text where reachable, else OpenAlex abstract):
- Pazhoohi et al. 2020, Biol Psychol 156:107842 "Becoming sexy: Contrapposto pose increases attractiveness ratings" (abstract only, publisher blocked).
- Pazhoohi et al. 2023, Visual Cognition, doi:10.1080/13506285.2023.2213904: online gaze tracking, n = 71, contrapposto holds a larger share of gaze than an upright symmetric stand.
- 2024 Empirical Studies of the Arts, doi:10.1177/02762374241268424: on male bodies contrapposto reads less dominant/masculine (feminizing): suits this character.
- Lewis et al. 2015, Evol Hum Behav "Lumbar curvature: a previously undiscovered standard of attractiveness"; Hubner, Lewis et al. 2023, Sci Rep (PMC10011402, full text): bodies near the biomechanical lumbar optimum rated most beautiful, and their back line matches Hogarth's line of beauty (S curve, line 4) by curvature histogram.
- Pazhoohi 2022, Sexes 3:5: lordosis read as a receptivity signal; used only as "a little" anterior pelvic tilt, not exaggerated.
Applied to the Stand preset (src/poses.js, new preset fields pelvis/stance, applied about the stance hip with both feet re-pinned by leg IK):
| measure | before | after | target |
|---|---|---|---|
| pelvis obliquity (deg, free side down) | 0 | -7.1 | 5-8 |
| shoulder line (deg, counter-tilt) | -1.3 | +3.4 | 3-5 opposite to pelvis |
| eye line (deg) | 1.7 | 0.7 | within 2 |
| neck x vs stance ankle x (mm) | 59 | 10 | plumb line over the stance foot |
| free foot forward (mm) | 20 | 93 | ~1/2 foot length |
| free knee (deg) | 10 | 26 | 15-30 |
| balance margin (mm, postureAudit) | 91 | 60 | > 0 |
| worst joint fraction of typical ROM | 0.33 | 0.45 | < 0.5 (no strained joint) |
Also fixed: postureAudit applied presets without the comX slide, so balance for contrapposto poses was measured wrong.

## Gun grip: why the hand never closes on Schrodinger (2026-12-23)
Measured, not guessed (scratchpad gd.js / gsil.js / gsec.js / gunside.py):
- Finger flex sign: on CloneX right MCPs a +Z local turn bends the finger dorsally (Middle2 . palmar normal 0 deg 0.03,
  30 deg -0.37, 60 deg -0.66, 96 deg -0.78). wrapFingers now measures the sign once (Right -1, Left +1).
- Grasp synthesis starts with digits open and the palm on the object, then closes the digits (Turpin et al. 2022,
  Grasp'D, arXiv 2208.12250, A.2): the seat search now ignores the thumb.
- Web space = midpoint of Thumb2 (MCP) and Index1, not Thumb1 (CMC): trigger PIP 117 -> 106 deg, error 23.5 -> 19.8 mm.
- Power grip (Napier 1956, JBJS 38B:902): the handle crosses the palm obliquely, hypothenar -> first web space.
  Tried as the template axis: worse here (strict 6 -> 14/585), reverted - the cause lies elsewhere (below).
- ROOT CAUSE 1: the gun's inside test (Z-column parity) is wrong for this non-watertight mesh: whole slabs fill
  (y -40 solid from z -60 to +56) and real parts read empty (y -20). Majority vote over X/Y/Z parity
  (Nooruddin & Turk 2003, IEEE TVCG 9(2):191) did not repair it either. Next: generalized winding number
  (Jacobson, Kavan, Sorkine-Hornung 2013, ACM TOG 32(4):33) or a closed collision proxy for the grip authored in Blender.
- ROOT CAUSE 2: the grip markers do not sit on the grip. Ortho render (blender/check/gunside.png): Schrodinger's
  "grip" is a thin skeletonised plate with a slanted window; grip_bottom floats ~10 mm below the frame in air.
  Fix in blender/weapon/build_schrodinger.py: put grip_web / grip_bottom on the plate's real grip bar and export a
  closed, simple grip collider (box/capsule chain) for seating and strict checks.
### Fixed (same day)
- The real bug in the inside test: crossings outside the 220 mm test box were dropped, but the gun is 651 mm long, so every
  column along the bore lost a crossing and its even-odd parity flipped (windows read solid, the frame empty). All
  crossings now count; the section matches ref_side.jpg row by row (grip top: body z -6..52, rear window z -6..-60).
- Schrodinger markers re-measured on ref_side.jpg: grip axis parallel to the grip's front edge (rakes back ~31 deg),
  grip_bottom (334,300) px on the frame (was (284,322), forward and in air); trigger on the blade face (256,255).
- Collider: voxel-remeshed union of the shell (Remesh 2 mm, decimate 0.15): 25,090 faces, 0 non-manifold edges.
  Hidden in the viewer; the seat and penetration checks use it.
- Thumb solve switched on (was off because the broken volume made it useless).
Before -> after (right hand, gun preset): trigger error 19.8 -> 10.2 mm, trigger PIP 106 -> 73 deg (DIP 49), hand points
inside the gun 69 (true count with the fixed test, rest thumb in the receiver) -> 10 / 585.

## Power grip on a pistol-grip rifle (2026-12-23)
- Grasp = pre-shape, then closure (Napier 1956, "The prehensile movements of the human hand", J Bone Joint Surg 38B:902;
  GraspIt!, Miller & Allen 2004, IEEE RAM 11(4):110). The path a straight finger sweeps through the object is not a
  constraint: search the final posture (MCP x PIP grid, DIP coupled ~2/3 PIP), keep the clear ones, prefer the most
  links in contact, then the most closure. Sweeping from straight stopped every finger at 2-6 deg on a 35 mm window.
- Finger hinge axes lie across the phalanx, square to the palmar normal (Brand & Hollister, Clinical Mechanics of the
  Hand). The CloneX finger bones' local Z is skewed ~40 deg from that; use axis = phalanx x palmar normal per bone.
- Seat: MCPs of middle/ring/little fingers about one finger radius (9 mm) ahead of the front strap; middle finger
  under the top of the finger window; the thenar (thumb CMC end) counts with the palm for penetration.
- Result (Schrodinger, right hand): strict hand points inside 3/585 -> 0/585; middle 0/16/23 -> 66/32/37 deg (3 links
  in contact), ring 66/40/45 (3 links); little finger still 0/16/23 (only the tip touches).

## Puffer jacket fit (jacket2, 2026-12-23)
- Drop-shoulder down jackets put the sleeve axis well outside the shoulder joint (here ~10 cm vs ~3 cm for a hanging
  arm). If a garment is fitted with the arms out and played with the arms down, linear-blend skinning slides the sleeve
  into the torso and any body collider tears the underarm open. Fit in (or turn the sleeve onto) the pose the garment is
  mostly seen in; the turn is pivoted at the shoulder seam so the junction band stretches instead of shearing.
  (Marvelous Designer docs: "arrangement points / avatar pose for simulation"; Kavan et al. 2008 dual-quaternion skinning
  paper on LBS candy-wrapper and volume loss at large bends.)
- Real down jackets have dark linings, so an underarm opening reads as the jacket's own shadow; a white inner layer
  reads as a hole. Inner shell and lining get a dark navy (≈ sRGB 0.03/0.03/0.09).

## Jacket2 fit from a reference silhouette (2026-12-23)
- Method: measure the reference photo's width profile (normalised to its widest row, sampled on the chin→hem axis) and
  the viewer's front mask render of the jacket the same way; the build is tuned until the mean absolute error is small.
  This replaces knob-by-knob tuning by eye (the cause of the back-and-forth).
- Reference profile: 0.13→0.74, 0.24→0.82, 0.38→0.92, 0.55/0.70→1.00, hem 0.90 (rib band).
- Ease is now a function of position (drop shoulder 8 mm, sleeve ease growing to ~58 mm below the elbow, rib cuff 8 mm,
  hem band 10 mm), the garment-pattern idea of "ease allowance" per region (Aldrich, *Metric Pattern Cutting*, 6th ed.).
- Multi-layer shells must move as one: each down shell takes its nearest base vertex's displacement (a cheap
  Surface-Deform equivalent; Blender manual, Surface Deform modifier). Per-layer pushing let layers separate → blotches.
- Result: mean abs error 0.052 → 0.018 (before hem lengthening); hem 0.978 → 0.915 m.

## Loose trousers: why they looked like leggings, and the fix (2026-12-24)
- Cause: one girth scale (0.654, set by the waist) was applied to the whole garment, so the legs lost the source
  design's wide cut and the clearance push then shrink-wrapped them onto the thigh and calf.
- Pattern-cutting view: trouser ease grows from the waist (a few mm) to the seat and thigh (several cm), and a straight /
  wide leg hangs vertically from the widest point of the seat and the knee, so the calf shape does not show
  (Aldrich, *Metric Pattern Cutting*, trouser blocks; ease tables for "casual / wide trousers").
- Rigging view: tight garments copy the skin weights point by point; loose garments need smoother, wider-sampled weights
  so the cloth averages the limb under it (the usual "weight smoothing for loose clothing" step in game garment
  pipelines; Blender manual, Data Transfer with interpolated face/nearest-face + Smooth Vertex Weights).
- Fix in build_pants2.py: separate leg width scales (thigh 0.80, shin 0.86, waist stays 0.654) and weights sampled from
  16 suit points with a 30 mm softening instead of 6 points / 4 mm.

## Puffer (jacket2): dark specks on the lower front (2026-12-24)
- Measured with viewer ray picks: at every speck the dark Lining_00 lay *between* the translucent down shells
  (between Blue_05 and Blue_04), i.e. in front of the base surface Blue_00. The old tuck compared distances to the
  body; on the hanging lower front the lining's and the base's nearest body points lie in different directions, so it
  missed them. Posed fit: 1,030 lining vertices in front of the base.
- Fix: measure against the base surface itself (BVH nearest point on Blue_00, face normal turned outward) and hold the
  lining 12 mm behind it, never closer to the body than the 6 mm gap. 4 mm was not enough: the viewer's stand pose
  rotates the hips and thighs more than the fit pose, which brought the lining back to 4 mm in front at the hem.
- Tried and rejected (made it worse, reverted):
  - Taubin smoothing of Blue_00 (Taubin 1995, SIGGRAPH): the base is several pieces joined at seams, so the smoothing
    opened holes and grew the patches.
  - Copying the base's skin weights to the lining and shells: at the armpit the nearest base point can be on the other
    part (sleeve vs torso), so the lining took the wrong weights and showed as dark streaks in the walk pose.
- Lesson: check a fix with the viewer picks in the target pose, not only the posed-fit numbers. The bind-pose crossing
  count stayed around 500–630 whatever was changed, so it is not a usable check.

## Gun mass, recoil and centre of mass (2026-12-24)
- Before: every gun recoiled by the same 3.2° chest pitch, and the gun carried no mass (it did not count in the balance centre of mass).
- Method: free recoil from conservation of momentum (SAAMI / NATO free-recoil method):
  - Impulse: J = m_bullet·v_muzzle + m_charge·v_gas. Gas velocity is about 1.2–1.5 km/s for rifle cartridges and about 1.5 × v_muzzle for pistols (Hatcher, *Hatcher's Notebook*, ch. "Recoil").
  - Recoil speed v = J/M; recoil energy E = M·v²/2.
- Masses: real guns of the same class, loaded. Compact 5.56 mm bullpup 3.6 kg, 7.62×51 mm battle rifle 4.5 kg, 9 mm service pistol 0.95 kg, 40 mm one-hand launcher 6.8 kg.
- Result (logged in the viewer):

| Gun | J (N·s) | v (m/s) | E (J) | Kick |
|---|---|---|---|---|
| Carbine | 6.19 | 1.72 | 5.3 | Chest 3.2° (reference) |
| Rifle | 11.51 | 2.56 | 14.7 | Chest 5.9° |
| Pistol | 3.10 | 3.26 | 5.0 | Chest 0.6° + wrist muzzle flip 7.7° (no stock, so the hands take it) |
| Launcher | 14.40 | 2.12 | 15.2 | Chest 2.6° + wrist 5.0° |

- Balance: rig.carried adds the gun's mass at its bounding-box centre into centreOfMass (body 92 kg).
  - The balance layer then pulls the hips back. Measured COM shift in the gun pose: rifle 24–51 mm, carbine 11 mm, launcher 22 mm, pistol 5 mm.
  - Hand–gun penetration (strict) did not get worse: carbine 0/0, launcher 0/0, pistol R 9 (same as before), rifle L 42 (same as before).

## Texel-density audit of the equipment (2026-12-24)
- Measured with blender/check/texel_audit.py: px/mm = √(texture px × UV area / surface mm²).
- Under the standard: launcher 0.99 px/mm. Its PBR atlas covers about 42 % of the UV square, and halving it to 2048 halved the density.
  - Fix: keep the 4096 maps (LAUNCHER_TEX). Now 1.98 px/mm. GLB 6.58 → 8.22 MB.
- Look high but are fine: handgun 24, pants2 14, jacket2 7.1, hoverboard 5.3.
  - These are tiling detail maps with UV area ≫ 1 (repeated hundreds of times). The fine number is repetition, not one coarse bake, so the grain does not read coarser than the skin.
- Left as is: c26a_weapon's large parts are 1.5 px/mm, but they use the kit's own 3072 bake. Upscaling adds no information, so this needs a re-bake from a high-poly source, which we do not have.
- Untextured: ar7_skeleton gets its metal/carbon maps from tex/*.webp in the viewer (ar7_materials.json). The Icosphere meshes are hidden colliders. The *_Clear meshes are clear-coat layers.

## Face cover and fringe interference (2026-12-24)
- Measure: cover vertices (1,770) within 4 mm of a hair vertex, at u = 0.05 .. 1 (scratchpad vh6.js, the same formula as the shaders).
  Before: worst step 159 (u 0.15), all during the 5.5 cm slide-out, because the bangs hang 3.5 cm in front of the eyes.
- Tried and rejected:
  - a longer slide (0.1 m: still 122);
  - turning the fringe chain bones (their roots sit below the cover's top, so the strands turned into the cover);
  - flipping the fringe about the hairline by 1.9 rad (0 contacts, but it read as a flat hat brim);
  - a brief push that falls back (the hair has to cross the cover to return: up to 445 contacts);
  - a wider sector (the side locks stretched into a sheet).
- Adopted (my own choice, not taken from a paper): the bangs rest on the cover as they rest on the forehead.
  - Fringe vertices below the cover's top edge take the cover's own transform. It fades to none at the hairline, in the
    fringe sector only (full to 34 deg, none past 48 deg).
  - Done as a vertex-shader deformation of the existing hair mesh (src/mech.js patchHairFringe); no new geometry.
- Result: worst step 159 → 22. The rest are 4 mm grazes where the cover's side rim passes the temple locks.

## Shirt / pants break check in every pose (2026-12-24)
- Method (my own choice, no outside source): body vertices under the shirt/pants are drawn magenta, other body grey, the
  garments green on the outside and blue on the inside (gl_FrontFacing), background black. 49 presets x 9 views
  (8 azimuths + low), 300 px wide. Magenta areas are split into "seen through an opening" (they touch the garment
  inside or the background) and "poke-through" (enclosed by the garment outside). Black or blue areas enclosed by the
  outside are counted as holes / inside-out patches.
- Result: poke-through at most 20 px a view in standing/walking (the collar edge from behind) and 87 px only in the
  inverted handSplit low view (skin between the shirt and pants layers at a grazing angle). On the CPU skin the
  shirt hem overlaps the pants waist by 38-154 mm all the way round in every pose tested, so no real waist gap.
  Holes: 0 except the gap between the thighs in seiza (background, not a tear). Inside-out: at most 15 px (cuffs).
- Edge stretch at most 1.9x, seam gaps 0 (tee) / constant 2.9 mm at rest (pants).
- Cause found for the crotch poke-through (fallReach, crawlKneel): with the extended joint rig (rigPlus) off it is 0.
  rigPlus moves the body's crotch skin onto the hip mid-joint bones; the pants kept their own blend and lagged.
- Fix (src/clonexModel.js crotchWeights, called before and after rigPlus): the pants vertices within 14 cm of the crotch
  point take the skin weights of the 6 nearest body vertices (full within 8 cm). This is the same idea as Blender's
  Data Transfer modifier copying vertex groups from a body to a separate garment mesh with a nearest-based mapping and a
  mix factor (Blender manual, Data Transfer Modifier: https://docs.blender.org/manual/en/dev/modeling/modifiers/modify/data_transfer.html).
- Tried and dropped: a groin collision capsule (no effect: the skin pokes out at the front of the crotch, outside any
  capsule fitted inside the skin) and 8 mm ease at the crotch (made stand and crawlKneel worse).

## Bob rebuilt in Blender from the turnaround sheet (2026-12-24, task #37)
- Method (my own choice, no external source this cycle; web search MCP was unreachable):
  - I measured the silhouette of assets/ref_sheet.jpg per view in "head units": hair top = 0, chin = 1, plus the eye line.
    That gives the front half-width, the face-opening inner edge, the side front/back extents and the hem per azimuth.
  - I mapped it piecewise through the CloneX hair top, eye line and chin (blender/hair/head.json, hair bind space).
  - The shell is built from superellipse cross-sections (n 2.3) with separate front and back depths.
  - The hair is about 70 lens-section locks in two layers on that shell, plus a two-layer blunt fringe and a dark
    under-layer. The lock ends turn under.
  - Clearance: any vertex within 4 mm of the scalp is pushed out along the scalp normal (BVH).
- Baking:
  - The strand normal and albedo maps come from a procedural Bump + Wave/Noise material on a flat plane,
    baked in Cycles to a 2048 atlas of 8 lock tiles. The result is 7.0 px/mm on the locks, above the 3.5 px/mm head standard.
  - Cycles' AO bake to vertex colours returned zeros in background mode in Blender 4.0, both on this mesh and on a
    test cube (FLOAT/POINT and BYTE/CORNER). So AO is ray-cast per vertex with mathutils BVHTree instead:
    32 cosine-weighted rays, 3 cm reach, head included as occluder. It is multiplied into the gradient vertex colour.
- Viewer:
  - The viewer takes skin weights from the nearest 4 procedural hair vertices (inverse distance), so the spring hair
    bones drive it unchanged.
  - The Blender bob does not receive the shadow map. Otherwise the head's shadow printed through the back of the bob,
    because the sheen kept the far side lit.
- Measurement: silhouette IoU against the sheet (front, two sides, back), procedural 0.746 → Blender 0.766.
  The fringe hem, the crown cap and the face opening were tuned over 4 iterations.

### Bob, round 2: why the Blender bob looked wrong, and the research-led fix (2026-12-24)
- **Correction of the entry above:** the strand maps were NOT baked at 7 px/mm. They came out all black (mean 0), and so did the
  Cycles AO test. Cause: this Blender 4.0 build has no OpenImageDenoise. With `cycles.use_denoising` left on (the factory
  default), a plain render raises "Build without OpenImageDenoiser" and a bake silently returns black. Fix:
  `sc.cycles.use_denoising = False` before every bake (blender/common/texel.py already did this). build_bob.py now asserts that
  each baked map is not black.
- Anime hair structure (CHARM, Control-point-based 3D Anime Hairstyle Auto-Regressive Modeling, arXiv 2509.21114, Sec 3.1–3.2,
  App. B; read 2026-12-24):
  - Anime hairstyles are independent hair cards. Each card is a chain of diamond-section (or triangular) units, with a width and a
    thickness on a Bézier surface.
  - A hairstyle has 25–130 cards (VRoid Hub data); anime styles have fewer cards than realistic hair.
  - Applied:
    - side and back locks go from 19+17 to 12+10 per side, the fringe from 11+13 to 8+9 (61 locks in all, inside that range);
    - lock section changed from a round lens (1−w²)^0.5 to a diamond-leaning ridge (1−|w|^1.5)^0.7, which keeps the clump
      edges and stops the "pleated" ribbing;
    - lock thickness fades in at the crown, and the outer face stays 1.5 mm above the inner face (this was a z-fight disc at the crown).
- Highlight band ("angel ring"):
  - Kajiya-Kay shading uses the strand tangent in place of the normal. Scheuermann, Practical Real-Time Hair Rendering and Shading,
    SIGGRAPH 2004 sketch, shifts the tangent along the normal to place the band. The Unity Toon Shader "Angel Ring" manual describes
    the stylised version: a fixed band of shine across the hair.
  - Applied: Principled Anisotropic 0.75 on the Blender material, rotation 0, so roughness rises across the strands (UV u) and
    the highlight becomes a band across them.
  - The Blender 4.0 glTF exporter has no KHR_materials_anisotropy, so the values are also written as material extras
    (ar7_anisotropy, ar7_roughness, ar7_sheen). The viewer applies them as they are.
  - Tested in the viewer: rotation π/2 gives streaks along the strands, which is wrong; 0 gives the band seen on the sheet.
- The blog tutorials found (CG Cookie, 80.lv, BlenderNation) are blocked by this session's network, so they were not read and are not cited.
- Numbers, silhouette IoU against the turnaround sheet (bobfit):

  | | Mean | Front | Side l | Side r | Back |
  |---|---|---|---|---|---|
  | Before | 0.766 | 0.661 | 0.753 | 0.838 | 0.813 |
  | After | 0.773 | 0.693 | 0.742 | 0.826 | 0.832 |

  Verts 59.9k → 40.9k, GLB 3.6 → 2.9 MB, texel 5.9 px/mm (target ≥ 3.5).

## Bob, round 3 (2026-12-25): what was actually wrong
- Shell: built from the sheet's outline anchored at the chin, so it ignored the CloneX skull (36 mm median clearance = helmet,
  fringe 5 cm off the forehead). Now: rays from the eye-line centre hit the head.json scalp; ear hits are replaced by the
  azimuth-interpolated skull radius (ears stick out ~25 mm); above the eye line an egg (superellipse n 2.2) through the
  eye-line ring and the hair top, never closer than 8 mm to the scalp (my own choice; the CloneX skull top is flat and square).
  Lateral thickness +12..16 mm at the cheekbones; hem tucks 22 % (nape 32 %). Under-layer moved to 1.5 mm under the locks
  and lock-coloured, so gaps read as hair.
- The "shards" on the sides were not geometry: MeshPhysicalMaterial anisotropy without a tangent attribute falls back to
  screen-space UV derivatives, which flip per facet. Fixed by exporting tangents (glTF export_tangents=True).
- Correction of round 2: anisotropy rotation 0 stretched the lobe across the locks. three.js stretches the specular lobe along
  the anisotropy direction, so pi/2 (along UV v = along the lock) gives the sheet's long streaks. Strength 0.5.
- Fringe: pointed, uneven ends (point 0.12/0.3) per the sheet.
- Numbers (silhouette IoU vs the sheet): round 2 0.773 (helmet), round 3 0.759; front-width profile within 0.015 head units
  from v 0.3 to 1.05; clearance p50 36 -> 24 mm. The side depth is deliberately not matched (the sheet's face is deeper).
- Round 3b: the crown knot came from the outer lock layer riding 4.5 mm above the inner one right up to the whorl, where ~40
  roots meet. The layer offset now ramps from 0 at the whorl to full at v 0.15 (starting the locks lower instead left a
  visible ring hole: tried and reverted). Back/side ends: point 0.55, length jitter +-0.02, curl 0.015, so the hem breaks
  into pointed lock ends as on the sheet instead of one ledge.
- Round 3c (silhouette): per-column hem and face-opening measurements against the sheet (scratchpad botprof.py).
  Sheet = A-line: hem 1.12 in front, 1.08 at the side, 0.97 at 140 deg, 0.94 at the nape; face opening ~0.32 head units
  each side below the eyes (ours was 0.26: the curtains covered the cheeks). Opening scale 0.95 at the eyes -> 1.12 at
  v 0.82 (a wider opening at eye level showed the ear through the temple gap). Nape tuck 38 %. Mean IoU 0.738 -> 0.765
  (front 0.737 -> 0.773). The lock and under-layer roots start just off the shell pole: a collapsed row there gave
  zero-area faces, NaN tangents and a bright bloom spot on the crown.

### Bob, round 3d: the temple speck (2026-12-25)
- Symptom: dark speck on the side curtain at eyebrow height in the 45°/315° views.
- Ruled out by hiding meshes one at a time: the eyelash/LINES meshes (still there with them hidden), the earrings (≥24.6 mm away),
  and the body (still there with only the Hair mesh visible). AO bake median filter: no change.
- Cause: the Blender bob gets its skin weights per vertex from the nearest procedural-hair vertices; where two hair bones
  meet, neighbouring vertices of the same lock got different bones, and the idle sway tore the lock open (the back face showed).
- Fix (my own choice): smooth the weights over the mesh's own edges, 8 Laplacian passes, then keep the top 4 bones
  (src/clonexModel.js bobFromBlender). Verified: speck gone with the hair alone and in the full turntable.
- Also kept: AO median-of-neighbours + floor 0.35 in build_bob.py; front tips turned inward (opening scale 0.98 at the hem).

## Gun stance, round 3: the rifle's support hand (2026-12-25)
- Measured: rifle support point 62 cm ahead of the butt; with the butt in the right shoulder pocket the left shoulder was
  75 cm from it, the arm 57 cm long, so the hand stopped 22 cm short and its fingers sank into the magazine well
  (strict Left 31-61/585 points inside the gun, penetration 13.9 mm).
- Fix (step 0 of shoulderStance): turn the upper body toward the firing side, shared over Spine/Spine1/Spine2, and take
  it back at the neck so the head still faces the target; smallest twist in 5 deg steps (cap 40) that brings the support
  point within 95 % of the arm. The 30-45 deg body angle is the commonly taught bladed rifle stance; no single source
  was re-checked in this round, so the numbers are my own choice.
- Then a 3-axis search (±5 cm, 8/4/2/1 mm steps) of the support wrist for least hand-gun penetration.
- The per-frame hold now also keeps the spine twist, and the arm-out-of-trunk push is off while a bladed stance holds
  (it moved the support arm off the gun). A second solve starts from the untwisted spine. One-handed guns are not twisted.
- After: rifle strict 0/585 both hands; carbine (support within reach) twist 0, unchanged; launcher, handgun 0-1/585.

## Endoskeleton-only view went black (2026-12-25)
- Symptom: with "endoskeleton only" on, the whole 3D view (background too) was black; with the bloom pass off the
  skeleton showed. Float render target scan: 198 non-finite channel values in the frame.
- Cause: the frame materials are anisotropic (titanium 0.7, steel 0.8, ...) and textured by box projection, so the parts
  carry no UVs. three.js (r187 normal_fragment_begin) builds the anisotropy tangent frame from UV derivatives
  (getTangentFrame), which are zero without UVs, so the frame was NaN. UnrealBloomPass's blur spreads one NaN pixel
  over every mip, so the composite went black. (Checked in vendor/three/build/three.module.js.)
- Fix (my own choice, frameMaterials.js): for anisotropic frame materials the tangent is the part's own Y axis (along
  its bone) projected onto the surface (X where the surface faces along Y): the brushing runs along the part. Non-finite
  values 198 -> 0. UVs in Blender were tried and dropped (all 195 parts had none; adding them took the GLB 2.6 -> 6.1 MB).
- Second fault: a skeleton part loaded after the view was switched on started hidden; it now takes the current state.
- The GLB in assets predates the exploded-view offsets (extras.explode: 0 of 195 parts), so the exploded view did
  nothing; rebuilding (build_skeleton.py takes over 50 min).

## Pose audit, round 2: self-penetration and shoulder rotation (2026-12-25)

Measured with `selfHit()` (capsule penetration, cm) and `postureAudit()` (fraction of the clinical range) for each pose.
Fixed with a coordinate search in scratchpad/fixhit.js. The cost is the sum of penetrations over 0.5 cm ×10, plus 0.3 × total angle change, to keep each pose near its source.

| Pose | Change | selfHit before → after |
|---|---|---|
| stand | RightArm z 38 → 29 | 2.6 → 0 |
| crawlKneel | LeftUpLeg x −109 → −97 | 2.6 → 1.9 (the rest is the forearm braced on the thigh, which is intended contact) |
| tuckReach | LeftUpLeg [−74,−44,21] → [−78.5,−32,33] | 2.1 → 0.9 |
| skyTuck | LeftLeg [127,0,0] → [139,0,−6] | 4.0 → 0 |
| sfCrossBeam | LeftHand z 0 → 6 (after the twist change) | 1.6 → 0 |

Humeral axial rotation: sfArmFold, sfCrossBeam, sfStance, sfHenshin and handHip twisted the upper arm 94–96°.
That is past the rig's typical limit of 80°. Clinical internal-rotation norms with the arm at the side and the elbow at 90° are 70–90°:
- Healthline: https://www.healthline.com/health/shoulder-range-of-motion
- The PyroTITAN HRA trial protocol: https://cdn.clinicaltrials.gov/large-docs/92/NCT02983292/Prot_000.pdf

Twist −85 → −71 in the preset brings these to 73–74° (over 0). sfKneelCannon stays at −85, my own choice: at −71 or −79 the bracing forearms crossed (2.5 cm), so its 1.2 range fraction is kept as a labelled action pose.
arcLeap lForearm>pelvis 1.0 cm is the hand on the hip, which is intended contact, so it is left as it is.

## Joint inventory: anatomy vs this rig (2026-12-25, task #55)

How many joints does the body have? There is no agreed count. Sources give 250–350, depending on whether every place two bones meet is counted (sutures, teeth sockets and so on):
- Healthline: https://www.healthline.com/health/how-many-joints-in-human-body
- Cleveland Clinic: https://my.clevelandclinic.org/health/body/25137-joints
- A lower-authority summary that also calls the old "360" figure outdated: https://scienceinsights.org/how-many-joints-are-in-the-human-body/

For motion, only the freely movable (synovial / diarthrosis) joints matter.
Counted by measuring the loaded rig in the viewer: 508 bones in total, 235 mapped to anatomical names. That is CloneX/Genesis 8.1 plus helper bones; the body mesh is unchanged.

| Region | Anatomy (movable joints) | Rig | Limited by rom.js |
|---|---|---|---|
| Fingers | 14 per hand (MCP/PIP/DIP ×4, thumb CMC/MCP/IP) | 15 per hand (adds 4 carpal / metacarpal arch bones) | 15 per hand, with conjunct rotation |
| Wrist + forearm | radiocarpal/midcarpal, proximal/distal radioulnar | Hand + ForearmTwist (with helpers) | wrist (2 axes) + forearm rotation ±85 |
| Elbow | humeroulnar hinge | ForearmBend | hinge −4…150 |
| Shoulder girdle | SC, AC, glenohumeral, scapulothoracic | Collar + ShldrBend + ShldrTwist (+ pectoral) | clavicle + shoulder (Lugner/ISB plane-of-elevation table) |
| Hip, knee | hip ball joint, knee hinge (+ rotation) | ThighBend + ThighTwist, Shin | hip with knee-dependent flexion, knee −3…155 |
| Ankle + foot | talocrural, subtalar, midtarsal, MTP ×5, IP ×9 | Foot, Metatarsals, Toe, BigToe ×2, SmallToe ×4×2 | ankle + toes MTP |
| Spine | 24 vertebral motion segments (C1–L5) + atlanto-occipital | 6 segments (abdomen L/U, chest L/U, neck L/U) + head | 7 levels with the summed range per region |
| Jaw / eyes / tongue | TMJ ×2, eyes | jaw, eyes ×2, tongue ×4, 70+ face bones | not limited (expressions) |

Result: every movable joint of the limbs, hands and feet has its own bone and limit.
The one shortfall is the spine: 6 rig segments stand in for 24 vertebral levels. Each segment carries the summed range of the vertebrae it covers (that is how the limits are set).
Splitting it further would need new skin weights on the CloneX mesh. The look itself would stay the same, but that is a body-skin change, so it is my own choice not to do it.

## Photo-match poses: front/back flip (2026-12-25)
- Problem: refs 22, 25–27, 29, 30, 32, 33 show the subject's chest toward the camera, but the fitter returned back-facing bodies.
  2D keypoints alone cannot tell a front view from a mirrored back view (depth ambiguity of a single image).
- Source checked: Hassan, Choutas, Tzionas, Black, "Resolving 3D Human Pose Ambiguities with 3D Scene Constraints"
  (arXiv 1908.06963, ICCV 2019). It states that single-image 3D pose estimation is ambiguous and needs extra constraints.
- Fix (my own choice): a per-photo facing label (chest toward camera = 1), read by eye from the photo (face or chest
  visible). The fitter already penalises a chest normal pointing away from the camera when `facing` is set.
- Skeleton containment: the parts left outside the skin were the distal phalanges (Mid/Index/Ring, about 5,600 points over
  10 poses), Vertebra C5 (1,040) and the floating ribs 11–12 (280). Long parts could only get thinner, so the fingertip
  bones could never get shorter. Fix: the distal phalanx ends at 0.6 of the middle phalanx length (under the nail bed),
  and a long part that is still outside after thinning to 0.8 is shortened from its joint end.
- Round 2 (C5): the cervical bodies sat at 20 % of the neck depth from the back, which left no room for the arch and
  spinous process at the thinnest level (C5). Moved them to 30 % and let the cervical spinous process shrink to 3 mm.
- Mistake caught: the first shortening rule applied to every long part and cut ribs 3–6 to 0.42 of their thickness and
  length although they were only in the margin band, not outside. It is now limited to distal phalanges and floating ribs
  (11–12); the other parts keep the old rule (thinner only, 14 iterations, floor 0.55).
- Result (points outside the skin, sum of 10 test poses): 7,071 → 961 → 79. What is left: scapulae (70) and left humerus (9).

## Support hand on long guns (2026-12-25)
- Cause 1: the support fingers could close only to 1.5x a light cup (MCP/PIP/DIP 52/67/38 deg). On a wide forend that is
  not enough to curl up the far side, so they stayed open in the air. Now the support hand may use the active finger range
  (MCP 90, PIP 100, DIP 70 deg: AAOS joint-motion tables; Hume et al. 1990, J Hand Surg 15A:240 — values as commonly
  cited, my own rounding).
- Cause 2: the support thumb looked for its target round the pistol grip, which is the firing hand's area, about 10 cm away.
  It now looks along the near side of the forend beside the support point. The fingers take the far side, which is the
  usual forend grip in rifle manuals (my own reading, no single source checked this session).
- Finger segments in contact (of 12): carbine 5 -> 9, rifle 7 -> 11. Thumb tip error: 98 -> 13 mm (carbine),
  112 -> 50 mm (rifle). Hand points inside the gun stay at 0/585.
- Rifle firing hand: the supplied rifle's grip is an open surface (3032 boundary edges, measured with bmesh is_boundary).
  The viewer's inside test is even-odd (parity) along columns, so an open sheet flips solid and air. The grip solver then
  pushed the palm 59 mm off the grip and the trigger finger ended straight, 21 mm off the trigger. Fix as on the carbine:
  a hidden 'Collider' = voxel remesh (2 mm) of the union of all sections, which gives one closed manifold. Even-odd and
  ray-parity inside tests are defined only for closed, watertight meshes (the standard point-in-polyhedron condition;
  my own summary).
- Result with the collider (2.5 mm voxels, decimated to 11,720 faces, 0 non-manifold edges): the rifle's final
  trigger-finger error is 6.7 mm (it was 12–21 mm) and 8 firing-hand finger segments touch the gun, with 0/585 hand
  points inside. The file is 7.5 MB (6.6 MB before; the first 2 mm collider made it 11.5 MB).
- Tried and dropped: a rule for deep grips (finger bases on the grip's side). The rifle's grip is 84 mm deep at mid-height.
  The rule made no measurable difference, so it was removed. The solve also varies a few mm between runs, because the
  pose's breathing changes the moment it is solved.

## Internal skeleton rebuilt to the submitted sheets (task #53, 2026-12-26)
- What the sheets show (the 16 cyborg-skeleton sheets of 12/22, read side by side with renders of the old build):
  - A gloss-black skeleton with anatomical bone silhouettes: a real skull with deep orbits, a nasal opening, cheekbones
    and a separate jaw.
  - The pelvis has broad curved iliac wings with a window and a thick crest, the socket, and the obturator ring.
  - Femurs and tibias have flared heads and condyles that blend into the shaft. Red and yellow cables run along the spine.
- Old build: the head was a lathe dome plus struts (it read as a helmet), the pelvis a flat solidified fan plus a
  cone sacrum (it read as a funnel), and the long bones were spheres stuck onto lathe shafts (with visible seams).
- Method (my own choice, using standard Blender modifiers):
  1. Overlapping closed primitives (ellipsoids, tubes, a closed slab for the wing) are joined, then a VOXEL Remesh
     turns them into one closed surface (their union).
  2. Holes (orbits, nasal opening, iliac window, sacral foramina, the hip socket) are cut with EXACT booleans, then the
     part is voxelised again so the cut rims get the same soft edge.
  3. A Smooth modifier relaxes the voxel steps, then Decimate 0.5.
  - This is the procedural form of the sculpt-a-blockout-then-retopologise workflow. Every size is measured from the
    CloneX head and hip (eye pivots, cap size, hip contour), so the shapes fit inside the skin before containment.
- The build script has a fast mode, SKEL_FAST=1: shape preview in about 10 s with no containment. The full build with
  containment in all 10 poses takes about 50 min.
- Containment pitfall found on the first full build: a part that is too big is scaled about its own centroid, so a
  0.77 skull floated off the neck, the 0.63 jaw hung below it, and the hip sockets left the femoral heads.
  - Fix, part 1: measure first. A diagnostic mode, SKEL_DIAG=<regex>, lists for each pose the vertices that are
    outside the skin, with their centroid and depth. Results:
    - The skull base reached below the head mesh into the neck (17 mm).
    - The jaw's tooth arch went into the mouth floor (10 mm).
    - The iliac crest stuck out at the side (9 mm).
  - Fix, part 2: the shapes were resized to the measured skin (5, 4 and 3 mm left).
  - Fix, part 3: jointed parts carry an 'anchor' (skull at the atlas, jaw at the temporal axis, hip bone at the socket,
    sacrum at L5). Containment only scales these parts about their joint and never translates them, so they stay attached.
- Second pass: scaling about the anchor alone shrank the hip bones to 0.54 and the skull to 0.66, because a few
  margin-band points at the acetabulum front and the face drove a uniform shrink.
  - Replaced for anchored parts (skull, jaw, hip bones, sacrum, scapulae) with `soft_fit` (my own choice, based on
    Blender's proportional-editing falloff idea):
    - The outward push of each offending vertex (max over the 10 poses, in the rest frame) is spread over the mesh with
      a Gaussian falloff (sigma 15 mm). It is normalised by max(1, sum of weights) and applied ×1.15.
    - A 22 mm ball around the joint stays fixed (linear 12 mm blend).
    - The low-frequency displacement bends the plate instead of crumpling it like per-vertex pushing did.
  - After the soft fit, a rigid shrink only runs for points that are truly outside (more than 0.5 mm past the skin).
  - Result on the five parts: 0 outside in all 10 poses, at full size (scale 1.0).

## Bob nape line (2026-12-26)
- Seen from behind and below, the back hem read as a row of teeth: the back locks had pointed ends (point 0.55) that also curled under (curl 15 mm).
- The reference sheet's back view (assets/ref_sheet.jpg) shows a blunt one-length hem lying close to the nape.
- Fix (my own choice of numbers, guided by the sheet):
  - back locks get point 0.55→0.80 and curl 15→9 mm, weighted by cos²(azimuth);
  - the shell tucks in more at the nape: 0.16→0.30·back;
  - the under-layer reaches 25 mm further down at the back, so the inside of the hem shows hair, not a hollow.

## Humerus vs armpit crease (2026-12-26)
- In tuckLeap the upper arm is pressed against the torso. The left humerus keeps 3 points 3.9 mm "outside", on the inner shaft about 5 cm below the shoulder.
- Four fixes were tried; all left 3–5 points:
  - anchor at the elbow: rejected, because it shortens the bone;
  - thinning about the axis;
  - soft_fit with 24 iterations and sigma 10 mm;
  - hold 10 mm at the shoulder.
- Likely cause: in the closed armpit crease, the skin's nearest-surface normal flips, so the inside/outside test is ambiguous.
- Accepted as a known limit; it is not visible.
- Lessons for anchored soft_fit:
  - put the anchor at the joint centre, not at a plate corner (Scapula: 30 → 0 points once the anchor moved to Sh);
  - keep `hold` smaller than the distance to the offending area.
- Follow-up (same day): the full build with the humerus anchored at Sh (soft_fit sigma 10 mm, 24 iterations) cut it to 3 points but bent the shaft into a visible S.
  - Reverted: no anchor on long shafts; a straight bone with 5 hidden points is kept.
  - Rule: soft_fit only on plates, blocks and short parts. A narrow Gaussian field over many iterations waves a thin shaft.

## Endoskeleton as a mechanism: joint closure and swept clearance (2026-12-26)
- Audit (blender/check/endo_audit.py, joint list blender/common/joints.py): over the 10 dumped poses, 704 open joints
  (gap > 3 mm, 11.6 m summed) and 218 interpenetrations (> 2 mm, 1.4 m summed). Cause: contain_all() scales and moves
  every part on its own (ShoulderBearing / Carpus / ribs at 0.63, Calcaneus 0.54), so joint surfaces leave their partner;
  sockets are solid, so the femoral neck sits 23 mm inside the hip bone.
- Rule used: a joint is a kinematic pair, and Reuleaux's lower pairs (revolute, spherical) keep surface contact between the
  two members ([Wikipedia: Kinematic pair](https://en.wikipedia.org/wiki/Kinematic_pair)). Real pins have clearance, so
  the contact is on one side only: leave a small clearance (0.6 mm, my own choice) instead of zero.
- Clearance over the range of motion = the partner's swept volume. Exact swept volumes of articulated arms are intractable,
  so planners use sampled or padded hulls ([arXiv 2402.08857](https://arxiv.org/html/2402.08857v1); sphere-swept hulls
  in [Täubig et al. 2012, HUMANOIDS](https://www.dfki.de/fileadmin/user_upload/import/6454_Taubig2012_HUMANOIDS.pdf)).
  Here the swept volume is sampled at the 10 dumped poses, and the larger member is carved by the partner in each pose (the
  socket is the envelope of the head), with a 4 mm relaxed rim (my own choice).
- Closure: in the pose where a joint gapes most, both members are drawn toward each other with a (1-(d/rho)^2)^2 falloff,
  shared in proportion to part size, so the big member grows a boss or neck and the small part keeps its shape (my own choice).

## CG rendering reference: the user's two screen recordings (2026-12-26)
Rendering qualities only; the characters and designs in them are not copied. Frames are kept in scratch only and never go into the artifact.
- Cloth: an oversized drop-shoulder tee hangs under gravity. Its weight sits on the shoulder tops, the sleeves hang off the arm with
  air under them, and long vertical folds run from shoulder to hem. Knits show their real stitch scale and a fibre fuzz.
  The look is simulated drape, not a garment shrink-wrapped to the skin.
- Hair: chunky stylized clumps, each one a solid tapered strand group. There are dark gaps between clumps, the roots are darker
  than the tips, and the tips are pointed. The silhouette is broken into clumps and is not one smooth shell.
- Materials: a matte vinyl-figure finish (subsurface on the skin, roughness about 0.5 to 0.7 on the plastics), wear and paint
  spatter as albedo detail, and metals as small, bright accents.
- Light and camera: a flat, saturated studio backdrop, a soft large key light, a mild bloom, and a macro-like shallow depth of field.

## T-shirt drape by cloth simulation (2026-12-26)
- Problem (measured, scratch teeease.py, stand pose, torso-centred slices): the viewer's clearance pass pushes the tee
  out to ~9 mm everywhere, so the gap was a near-constant offset (chest median 11.9 mm, sleeve 16.7 mm) with boxy
  shoulders and sleeves standing out as tubes: a shrink-wrap, not a drape.
- Fix: blender/tee/drape_tee.py drapes the CloneX tee on the CloneX body with Blender's cloth solver (body = collision
  object, collar pinned within 15 mm of the neck opening, self-collision on, 70 frames), after widening the torso
  horizontally to a target chest ease. The viewer loads assets/tee_drape.json and places each vertex through its own
  skinning (src/clonexModel.js placeWorld). The drape must be computed in the load-time pose with the load-time vertex
  order (3922 vertices before the UV seam split, not 4076): a first try that used a post-split dump tore the shirt.
- Parameters (my own choice, tuned by the measurement; the Blender manual host is not reachable from this session):
  vertex mass 0.02 kg, tension/compression 40, shear 10, bending 0.02, no shrink. A heavy cloth (0.15 per vertex, ~590 kg
  in all) stretched down under gravity and narrowed (chest ease 7.5 -> 5.0 cm); growing the cloth with a negative
  shrink lengthened it too and the hem sagged into lumps.
- Result (stand): chest ease 7.5 -> 8.7 cm, underbust 11.1 -> 13.7 cm; the torso falls straight to the hem, air under the
  sleeves (as in the user's CG reference recordings), no breakage in T-pose, crawlKneel, highKick.
- Ease reference: a regular-fit woven tee is often given 10-15 cm chest ease (seller/pattern blogs, weak sources); knits
  fit closer, so 8-14 cm is taken as the range here.

## Endoskeleton joints: socket cutting and the skin pull-back (2026-12-26)
Goal: no open joints and no interpenetration in all 10 test poses, with every part still inside the skin.
- Booleans that cut a socket (the neighbour's swept volume, or a ball at the pivot) were tried in four variants (jt6 to jt9):
  a voxel remesh after the cut, an acceptance check (volume 0.4-1.005x, bbox not grown, manifold, else revert), ball
  cutters for the hip, knee and thumb, and a pre-remesh. Every variant came out worse than no sockets: open joints
  275/183/216/263 vs 66, penetration 1623/1975/1750/1337 mm vs 1397, 8-19 non-manifold parts. Large-rotation sweeps
  self-intersect, and an EXACT boolean on such a cutter destroys thin parts (lFemur 98 verts, Rib_9_l 8 verts). So
  sockets are off (SKEL_SOCKETS=0). My own conclusion from these runs, no outside source.
- A pull-back of single vertices along the nearest skin normal made it worse on the fingers (outside 1200 -> 1900 per
  pose, penetration 1218 -> 4905 mm): between thin fingers the nearest skin is often the next finger's. Re-containing a
  whole part as a rigid body shrank lHumerus to 0.54x.
- Kept: after the closing rounds, any part that pokes out of the skin goes back to its contained shape (which was
  inside); every other part keeps what the rounds gave it.

## Bob round 5: measured against the sheet (2026-12-26)
- Metric (scratch bob/sil.py): the model's hair raster, depth-tested against the CloneX head, against the sheet's hair
  mask (colour threshold) in head units (hair top 0, chin 1), front and right-profile views, both closed with a 4 px disc;
  IoU plus per-row edge errors. Colour (bob/colcmp.py): mean colour of the hair pixels in 6 height bands, sheet vs viewer.
- Before: front IoU 0.756, side 0.869. The front came out about 0.045 head units (12 mm) too wide on each side at every
  height. Crown render s 0.60 v 0.98 vs sheet s 0.77 v 0.87; ends hue 301-306 vs 315-319.
- Changes: side thickness -10 mm times sin^2(phi) (the sides only, so the profile keeps its depth); hem tuck +0.12;
  17+14 narrower, flatter side locks and 11+12 fringe locks; gradient re-sampled from the sheet's bands; Specular IOR Level
  0.25 (half F0) and sheen 0.04, because the white dielectric reflection washed the crown out.
- After: front IoU 0.849, side 0.862. Band hues 349/345/334/324/322/321 vs sheet 351/346/332/322/319/315.

## Bob round 6: strand texture and straight locks (2026-12-27)
- Metric (scratch bob/strand.py): inside the hair mask, band-pass luminance contrast (Gaussian 1 px minus 6 px, image scaled so
  the head is 274 px as on the sheet) over the local mean, and the half-period of its row autocorrelation.
  Sheet: contrast 0.103-0.106, half-period 7-9 px (bundles about 6 mm). Round 5 render: 0.070, half-period 5-7 px.
- Cause 1: the node bake drew 26 strands per lock (~0.6 mm, below a pixel at viewing distance), and its height went past 1
  and clipped to white, so the albedo only spanned 0.78-0.84 sRGB. Note: Blender's Wave texture runs 20/(2 pi) bands
  per unit of its input, and an Emission bake into an sRGB image stores 0.55 linear as 0.77.
  Fix: one height field written in numpy inside Blender (3 bundles per lock with jittered borders, flat tops and narrow
  gaps, some splitting toward the ends, 34 fine strands, lock edges rolling under). The albedo (grooves 0.20 linear) and
  the tangent normal map both come from it.
- Cause 2: the side locks bent into an S at mid-length, because they switched from their crown azimuth to the
  face-opening path over only v 0.50-0.62 (curtain_phi). Spread over 0.35-0.80 with a smoothstep, the locks run straight,
  as on the sheet. (A lateral sway in the texture, and the inner layer poking through the outer, were also tried as
  causes: thinning the inner layer to 5.2 mm alone did not remove the waves.)
- After: contrast 0.090 (side) / 0.097 (back) vs sheet 0.103 / 0.106; silhouette unchanged (front 0.849, side 0.862).

## Spine cord and cables: cut at the joint pivots, telescoping overlap (2026-12-27)
- Problem: the cord and the four cables are rigid pieces, one per spine bone. They opened up to 34 mm at the bone
  boundaries (worst in sideBend and seiza at neckLower-chestUpper).
- Cause (measured): each piece spanned the vertebrae assigned to its bone, so the cuts sat 75-86 mm below the joint
  pivots. A bend of theta swings a cut at distance d from the pivot by d x theta. Joining the ends at their midpoint
  closed the rest gap but not the bent poses (22 mm in seiza).
- Fix: cut the cord path at the height of each child bone's pivot. The cord runs behind the pivot, roughly level with
  it, so a bend then moves the cut mostly ALONG the cable. Each end runs 35 mm past the cut (a telescoping sleeve) to
  take the slide of a ~0.8 rad trunk bend with the cord ~56 mm behind the pivot. Overlapping cable pieces are exempt
  from the penetration count. When the shape cache is used, the tubes are rebuilt along the cached (contained)
  centreline, because containment had pushed the neck pieces up to 13 mm forward. Routing the cables at the joint axis,
  or with slack that slides, is the usual rule for robot wiring; the sleeve lengths here are my own numbers.
- Result: open joints 82 / 576 mm -> 36 / 194 mm (10 poses); outside the skin still ~0; non-manifold 0; penetration
  1214 -> 1239 mm. Remaining: the chestLower-abdomenUpper cables open 4.5-7 mm, and the femoral heads sit 21 mm in the
  hip sockets in every pose.

## Spine cables as flexible skinned runs (round 8, 2026-12-27)
- Why rigid pieces cannot work: the cord runs about 56 mm behind the trunk pivots. A twist or side bend at a spine joint
  moves that point sideways by d x theta: 10-33 mm across the 10 poses (measured from body.json at the cuts). The
  telescoping sleeve of round 7 still left 4.5-7 mm open at chestLower-abdomenUpper.
- Fix: a real cable is flexible. Each of the five runs (cord plus 2 red and 2 yellow) is one tube along the contained
  centreline, skinned to the 7 spine bones by rest height. It follows bone k from bone k's pivot up, with a smoothstep
  blend of +-25 mm round each pivot. This is plain linear blend skinning; the candy-wrapper loss of LBS is negligible for a
  2-3 mm tube. The blend width (a bending zone, under half the 71-90 mm pivot spacing) is my own choice.
  - Blender authors the mesh and the weight parameters (extras follow 'blend', wb, wy, wh, wr). The viewer only turns them
    into skin weights (src/skeletonGLB.js blendFollow), and endo_audit poses the vertices the same way.
- Canal clearance: after merging, each ring centre is pushed out of the vertebra and disc surfaces it comes within
  radius + 0.6 mm of, then relaxed (10 passes). A wider 1.2 mm clearance was worse (cable penetration 110 mm vs 90 mm),
  because the canal at T7-T8 is narrower than the cord.
- Result (10 poses): open joints 36 / 194 mm -> 11 / 55 mm, with no cable gaps left. Outside the skin: 0 for the cables.
  Non-manifold 0.
  - Cable penetration is 2-3.8 mm deep (90 mm summed). It is now also counted against vertebrae on the same bone, which
    the rigid pieces were exempt from.
  - Other penetration is unchanged at 1210 mm, mostly the femoral heads.

## Layers over the slim bones (round 9: sleeves, tendons, rib wires)
- User direction (2026-12-27): do not thicken the bones; layer information over them, as the submitted sheets do.
- What the 12-22 sheets (01, 02, 07) show, traced, not invented:
  - the gloss-black bones stay slim;
  - dark braided/net sleeves sit where the large muscles are (upper arm front and back, forearm, thigh, calf, shin front);
  - pale flat tendon cables run over the back of the hand and the top of the foot to every digit, with brass clamps;
  - yellow wires follow the ribs.
- Implementation: blender/skeleton/layers.py.
  - Sleeves: a carbon core inside a muscle_mesh net (the hex alpha texture), with brass end bands.
    - Each sleeve is rigid on its bone.
    - It is placed toward the side with the most skin room, measured by ray-casting the rest skin from the bone axis.
    - Its radius is 0.46 of that room, at most 8–18 mm, with a spindle profile sin(πu)^0.6.
  - Tendons: flexible runs skinned along the bone chain.
    - The blend boundaries are planes (point at the joint pivot, normal along the path) instead of rest heights.
    - The half width is 30 % of the shorter neighbouring segment, between 2 and 8 mm.
  - Containment: each ring is shrunk ×0.85 (or ×0.8), together with its neighbours, until no vertex is outside the skin in any of the 10 poses. This is the same OUTSIDE test as the bones.
- Real-world reference for the sleeve look: McKibben pneumatic artificial muscles.
  - A braided sleeve over a bladder contracts when pressurised if its braid angle is below about 54.7°.
  - Sources: [Wikipedia: Pneumatic artificial muscles](https://en.wikipedia.org/wiki/Pneumatic_artificial_muscles); [PMC5424474](https://pmc.ncbi.nlm.nih.gov/articles/PMC5424474) (search summary only, not read in full).
  - So a contracting "muscle" sleeve should show its braid at a shallow angle, under 54.7° to the axis. Not applied yet: the net texture is box-projected, so its direction is not tied to the axis.
- Tendon routing (applied as a rule):
  - A tendon must stay on one side of each joint: dorsal for the extensors.
  - In a simulation the routing side has to be given explicitly, or the moment arm flips sign.
  - Sources: Aero Hand Open, MuJoCo spatial tendons ([arXiv 2608.28578](https://arxiv.org/pdf/2608.28578)); surface-routed cables ([MuJoCable, arXiv 2609.09612](https://arxiv.org/pdf/2609.09612)). Both are search summaries, not read in full.
  - layers.py therefore keeps the dorsal direction consistent from one bone to the next: it flips the direction if it reverses against the previous segment.
  - The extensor hood over the PIP and DIP joints (central slip and lateral bands) is the anatomical counterpart of the single dorsal cable here.
- Round 9 results and the lessons from them (layers.py; measured on the 10 test poses):
  - First pass (skin containment only):
    - Layers 0 outside, but 61 new penetrations / 241 mm.
    - Causes: calf sleeve against the femur in seiza; ring tendon through the radius and ulna; rib wires into the vertebrae.
  - Making every layer keep off every posed bone part dropped 48 of 60.
    - The fixed 3 mm skin margin of the bones was far too much for the thin dorsal skin. Layers now need 0.6 mm (the bones' own rule is only "no vertex outside").
    - The nearest-face normal test called points in the concave corners of the bone parts "inside". It is now replaced by ray parity.
  - Fitting method (my own; it works like a tiny constraint solver):
    - Per ring, take the room in the worst pose: distance from the centre to the skin and to the bones.
    - Relax the ring centres: per ring, the largest correction over the poses, taken back to rest through the dominant bone, then smoothed.
    - Keep the longest run of rings that still has room.
  - Digits:
    - One skinned tendon from the forearm to the fingertip cannot survive a fist: blending gives the chord, which cuts the knuckle. Lifting the run by 1/|(1-w) + w·e^{iθ}| over each joint was not enough on the 2–3 mm dorsal finger skin.
    - Final layout:
      - a flexible run from the sleeve end over the wrist and metacarpals;
      - one rigid cable piece per phalanx with a brass clamp;
      - the gaps over the knuckles.
  - Symmetry: a part whose mirror failed is removed too.
  - Final: 16 sleeves (each a carbon core, hex net and brass bands), 18 runs, 30 phalanx pieces and 12 rib wires.
    - The 10 test poses: layer penetrations 0, outside 0, non-manifold 0.
    - Totals unchanged from the bones-only build: 11 open / 55 mm, 211 pens / 1,299 mm.
- Cable dress, real-world practice (search summaries only, pages not opened):
  - Clamp the protective tube or sleeve to the arm, not the bare cable, which wears through. Source: https://universal-robots.com/articles/ur/actinav/actinav-cable-management-tech-note
    - This matches the brass clamps sitting over the tendons' outer layer.
  - Braided sleeving conforms to irregular shapes, and clamps define the route. Source: https://www.essentracomponents.com/en-gb/news/solutions/wire-cable/correct-cable-management-keeps-robotics-moving
  - A common CG workflow arrays a quad braid section along a curve with a PBR texture. Source: https://cgtrader.com/3d-models/industrial/other/corrugated-and-braid-metal-hose-sleeving
    - Here the braid is a baked triplanar hex net instead, so the geometry stays a 12-sided tube.
- Round 9b: making the sleeves readable (user: the sleeves first).
  - Causes, measured:
    - Contrast: the hex net (albedo 0.03) over a carbon core (0.012) sat on gloss-black bones (0.006), so there was almost no difference to see.
    - Scale: the hex cells were about 11 mm, as big as the sleeve's 16–36 mm diameter, so only 3–4 holes showed around it.
    - Shape: the upper-arm sleeves were relaxed off the ribs of the poses where the arm lies on the chest, which bent their rigid centre line into an S.
  - Fixes:
    - The sleeve is now an opaque steel braid (sleeve_braid: base 0.2, metal 1, roughness 0.2–0.62 from the map).
      - The braid is a 2/2 diamond weave of flat 4-wire carriers, the McKibben sleeve pattern, with a 3 mm pitch.
      - braid_h/braid_r are rendered in blender/mat/make_maps.py; braid_n comes from postprocess.py.
      - The carrier crowns are glossy and the valleys dull, so the weave reads through the specular highlights.
    - The carbon core is dropped, since it is hidden under an opaque braid.
    - Sleeves are no longer relaxed: they stay straight spindles. When one does not fit, all 11 directions round the bone are tried at radius ×1, 0.7 and 0.5.

## Round 10: the hip socket (2026-12-27)
- Cause (measured in lay5.json): FemoralNeck went 18–23 mm into HipBone, and 4–9 mm into Acetabulum, in all 10 poses
  including rest, so this was not motion. The socket cut (radius 22 mm) was smaller than the femoral ball (1.7 × neck radius,
  about 24 mm), and the 28 mm rim body closed round the neck. The acetabulum was a closed lathe solid through which the neck passed.
  The ball also sat 1.5 mm off the pivot, because long_bone centres its head 4 % of the length in.
- Fix (build_skeleton.py):
  - The ball is centred on the pivot.
  - The HipBone cut is the ball + 1.7 mm.
  - The Acetabulum is now a titanium cup liner, 1.2 mm thick, with 0.5 mm running clearance.
  - Both are cut back along the neck's direction in all 10 poses, and half way to each pose from rest. This is the swept
    clearance of the motion: the neck radius × 1.45 + 2 mm.
  - This is the standard ball-and-socket rule: the cup covers less than a hemisphere on the neck side, so the neck has room
    to swing. It is my own application of that geometry; I checked no external source this round.
- Cache: SKEL_CACHE_SKIP=regex rebuilds the named parts from fresh geometry while the rest load from the containment and joint
  caches. Parts whose vertex count changed fall back to fresh geometry automatically.
- Result: hip pairs 565 mm → 0; total pen 1,299 → 734 mm (211 → 171 pairs). Open is unchanged at 11/55 mm. OUTSIDE is unchanged
  (the earlier lHumerus 5 in tuckLeap is still there at the intermediate stage; the final result is 0).

## Round 11: jaw/skull clearance and load weight (2026-12-27)
- Jaw: the Mandible was fused before the Skull, and the Skull gets an exact boolean difference of the final Mandible
  (offset 1.2 mm along the normals) swept about the jaw pivot at 0/8/16/24°. That is a clearance pocket for the whole
  opening arc, not only the rest pose, and the same technique as the hip neck cuts. The temporal bearings are subtracted
  from the Mandible (+0.5 mm). Audit: Mandible–Skull 13 mm → 0, TemporalBearing–Mandible 2.8 → 0, total pen
  734 → 548 mm, NONMANIFOLD 0. Carving at build time instead changed the Skull's vertex count and broke the joint cache;
  carving after joint_pass keeps it.
- Load weight (own measurements, swiftshader, local):
  - EXT_meshopt_compression on every served GLB through blender/pack/pack_glb.mjs. The gltf-transform encoder with
    filter NONE and no quantize() is byte-exact geometry: 56 → 34 MB at startup.
  - The CloneX body is served as a binary GLB instead of base64 JS, 12.9 → 9.7 MB.
  - The skin weights the viewer used to compute on every load are stored once (blender/pack/bake_bob_weights.mjs):
    the bob's nearest-card weights and the foot vertices hidden in the shoes.
  - The guns and the C26A kit load on first use; the skeleton, earrings, nape and necklace load after the first frame.
  - Time to ready: 19.5 s → 6.6 s.

## Round 12: gun stance, grip scoring and duplicate gun loads

- Cause 1 (viewer): equipping a gun from the weapon menu fired both the gun select's change and the gun pose's first
  show. Both called pickGun before either load finished, so two copies of the same GLB hung on the right hand
  (measured: rifle "2 holders, 2 visible"). Fix: one shared load promise per gun, and only the last-asked gun stays
  in the hand (main.js pickGun). Now 1 holder.
- Cause 2 (finger solver, skeletonGLB.js wrapFingers): the posture search ranked "number of links within 3 mm of the
  gun" and then closure. A finger that lies straight along a surface scored as high as one that wraps it, so some
  fingertips stood off the grip (rifle right middle-finger tip 19 mm from the gun surface, ring 14, pinky 13; tip gap
  measured as the distance from the fingertip to the nearest gun triangle, a touching tip reading about 9 mm, the
  finger half-thickness).
  Fix: a power grasp ends with the distal pads pressed on the handle (Napier 1956, "The prehensile movements of the
  human hand", J Bone Joint Surg 38B:902, already cited in Round 7), so the fingertip's gap to the surface now ranks the
  postures first. For the support hand on a long gun, the tip's radial distance from the forend's centre line is also
  penalised, so the fingers curl back round the forend instead of running up along the receiver.
  Result (rifle): R middle/ring/pinky tips 19/14/13 mm -> 9/9-11/9 mm, with strict penetration still 0-1 of 585 samples.

## Round 13: pivot-centred joint faces (why the vertex-push rounds kept reopening joints)

Problem: joint_pass.py pushes vertices apart pose by pose, then endo_audit measures 10 poses afterwards. Each fix moved
the overlap somewhere else (L5-sacrum: lowering the sacrum by 7 mm cut penetration 70.6 -> 39.7 mm but opened the joint
32 mm over the poses). Measured cause: the rig turns the lumbar column about abdomenLower's head, ~5 cm below L5, so flat
L5/sacrum faces slide ~0.3 rad x 5 cm = 15 mm (audit: 16.2 mm open in crawlKneel).

What the literature does (search abstracts and project pages only; full texts were not reachable from this session):
- Bächer, Bickel, James, Pfister 2012, "Fabricating Articulated Characters from Skinned Meshes", ACM TOG 31(4):
  per the abstract and project page (vcg.seas.harvard.edu), joints are placed from the rig's joint locations and made as
  ball-and-socket or hinge friction joints, solved under a non-penetration constraint between the volumetric joints.
- Calì, Calian, Amati, Kleinberger, Steed, Kautz, Weyrich 2012, "3D-printing of non-assembly, articulated models",
  ACM TOG 31(6) (SIGGRAPH Asia): joints are fitted automatically to a rigged model from a template made for a wide range
  of angles with no locking configurations (project page, veiv.cs.ucl.ac.uk).
- Ehrig, Taylor, Duda, Heller 2006, J Biomech 39(15):2798-2809: a survey of sphere-fit and centre-transformation
  methods for finding a joint's centre of rotation from motion. SCoRE (symmetrical CoR estimation) needs the centre to
  stay fixed relative to each segment only; accuracy improves sharply with >20-45 deg range of motion (per the abstract
  and citing papers in PubMed 16293257).

Applied: the centre is found from the rig's 10 poses (least squares of (R-I)P = -t on the relative motion, the
centre-transformation form), and the two members are split along the sphere |v-P| = R +/- 0.6 mm within the joint's
footprint. A sphere about the centre is invariant under any rotation about it, so the gap is constant by construction,
not by pose sampling. sphere_joint() in build_skeleton.py, first applied to Sacrum / Vertebra_L5.

Round 13 results (endo_audit, 10 poses, sums over poses):
- First try, sacrum lowered 7 mm (flat faces): L5-sacrum pen 70.6 -> 39.7 mm but open 0 -> 32.2 mm. Rejected.
- The fitted centre came out at y 1.0285 with a residual, because Vertebra_L5 rode abdomenUpper (nearest head) while
  the sacrum rides pelvis: two rig pivots between them. The rig's pelvis -> abdomenLower motion is a pure rotation
  about abdomenLower's head (0, 0.9937, 0.0545), residual 0.0 mm in all 10 poses (8-25 deg). L5 now rides abdomenLower.
- Sphere split alone (R 56.3 mm): L5-sacrum open 16.8 mm (crawlKneel 9.0, lunge 7.8): the cup slides 24 mm at 25 deg
  and ran off the sacrum. LumbosacralBearing (titanium cap, 3 mm, cap 48.7 deg, in front of the canal) carries the
  sphere over the range: open 16.8 -> 0, pen 70.6 -> 11.5 mm. common/joints.py: the L5 joint is closed by the sacrum OR
  the bearing (one group). Totals 548 -> 464 mm pen, open 11 -> 12 (Disc_L4-L5 4.5 mm in crawlKneel, new).

Gun thumb (src/skeletonGLB.js), measured and left off: limiting the thumb's targets to points within 92 % of its
length brought the rifle's right thumb 69 -> 20 mm from the grip, but 4 mm into the frame (strict samples 1 -> 6/585);
with penetration weighted 20 instead of 3 it backed off to 75 mm. On pistols the two thumbs interact (R/L 44/44 ->
59/30 or 28/59). The thumb search cannot close it: the grip sits too far forward in the palm, so the next fix is the
hand's placement on the grip (the web of the hand against the backstrap), not the thumb.

## Round 14: elbow and knee as pivot ball joints

Measured on sph4 (scratchpad hinge/an.py, geo.py): the relative motion humerus -> forearm and femur -> shin is a pure
rotation about the ForearmBend / Shin head (residual 0.0 mm, 10 poses). The knee fit is rank 2: it is a pure hinge in
these poses, so its fixed points are a line; the bone head is the point of that line used (pinv with the head as the
starting point). The old bearings were solid capped cylinders (lathe closes its ends) on the distal bone, 4-6 mm inside
the humerus / femur in every pose including rest; elbow and knee pairs were ~300 of the 454 mm total penetration, and
lHumerus-lUlna stood 5 mm open (lHumerus had gone back to its contained shape in joint_pass).

Construction, the same as round 13 and the ball-and-socket joints of Bächer et al. 2012 / Calì et al. 2012 (above): a
titanium ball of radius R - g (g = 0.6 mm) about the pivot on the proximal bone, replacing the pin; cup members (ulna,
radius / tibia, fibula) pushed out to R + g along the radius; the proximal end pulled in to R - g. A ball about the
centre is unchanged by any rotation about it, so ball / cup cannot collide or open in any pose. What is left is outside
the ball (shaft against shaft in deep flexion), handled by data, not by guessing:
- proximal vertices that a cup member reaches in some pose move in along their radius only as far as that pose needs;
- the cup rim the proximal shaft still reaches goes down the distal axis, at most 15 mm (the posterior tibial slope),
  to the depth that leaves the fewest poses blocked;
- the patella moves out whole (shape kept) to sit on the ball: pushing its vertices one by one wrapped it into a shell
  round the ball (proto: femur-patella 15-20 mm in every pose);
- meshes are first subdivided round the joint to 2 mm edges: with the 5 mm voxel mesh, faces between moved and unmoved
  vertices cut through the cup rim, and the vertex-only clearance did nothing (21.0 -> 20.9 mm).

Prototype on the sph4 parts (elbow + knee pairs, both orders, 10 poses; R elbow 16 mm, knee 26 mm):
| step | pen sum mm | open |
|---|---|---|
| sph4 as built | ~300 | lHumerus-lUlna 34.6 mm |
| ball + cup + shell, R 14 / 22 | 28.2 | 0 |
| R 18 / 30 | 23.9 | 0 |
| R 16 / 26 + subdivision + patella moved whole + rim slope | 14.0 | 0 |
Left: seiza only (5.2 / 6.4 mm). At 148 deg the femoral and tibial shafts (radii ~12 / 10 mm) both pass through the pivot
32 deg apart, so their centrelines are 2 r sin 16 deg = 0.55 r apart and must overlap for r < ~40 mm: not a shape fault
the joint can remove while the rig's pivot sits on both bone axes.

### Round 14 final build (ball4, replaces the prototype notes above)
- Knee R 22 mm (the patella of R 26 broke through the skin in seiza/tuckLeap), elbow R 16 mm.
- Cups: EXACT boolean DIFFERENCE with a sphere of R+0.6 mm at the pivot. Skipped for parts that never reach the ball
  (fibula), and a result whose bounding box grows is rejected: in ball2 the boolean on lFibula produced a part that
  filled the knee (lFemur-lFibula pen 183 mm, KneeBearing-lFibula 79 mm, toe tendons-lFibula ~20 mm each).
- Patella: radial squeeze keeping its outer face (r' = Rc + (r-r0)(r1n-Rc)/(r1-r0)), so it stays under the skin.
- Proximal refinement subdivides whole faces (all three edges) twice; splitting single edges left mixed patterns that
  went non-manifold on the second pass (lFemur 3 edges in ball2).
- Result (endo_audit, 10 poses): elbow+knee pairs pen 280 mm (sph4) -> 16.5 mm; lHumerus-lUlna open 34.6 mm -> closed.
  TOTAL open 12 -> 5 is unchanged from ball1 (open 5, openSum 25 mm; the rest are rib/disc/scapula, not elbow/knee);
  TOTAL penSum 454 -> 191 mm; skin OUTSIDE 0 except the pre-existing lHumerus 5 vertices in tuckLeap; NONMANIFOLD 0.
- Viewer: parts that load after the endoskeleton view is on now get its render layer (src/main.js).

### Round 15 (r15e): rib 7 cartilage, disc follow chosen by measurement, big-toe MTP
- Rib 7: the last 10 % of the arc (costal cartilage) blends chestLower→chestUpper. Sternum–Rib_7_l open 8.5 mm → 0.
- Discs between two rig bones: each one is posed in the 10 poses following the upper bone, the lower bone, or a smoothstep blend across its mid plane, and gets the lowest pen + (gap − 3 mm). It changes only for a clear gain. Blending every disc put L3 5.7 mm into Disc_L2, so L2 now follows its upper vertebra. Chosen: T11 and L4 blend; C5, T5 and L2 keep the upper bone. Disc_L4–L5 open 4.5 → 0.
- Big-toe MTP: a ball was tried and dropped. Fitting the pivot to the 10 poses gives the Toe head, 28.8 mm behind, with 0.0 mm residual: the rig turns the toe there, not at this joint. The 2.3 mm overlap was the two end caps, so Phalanx1 now starts 0.8 mm past the joint and is contained again.
- Cup booleans are now also rejected if any vertex more than 1 mm outside the sphere leaves the surface (a 5 mm cup removed 465–487).
- Cable obstacles include the ribs (Rib_5_l–Cord_spine 20 mm → 0).
- Result: ball4 open 5 / pen 73 / openSum 25 / penSum 191 → open 2 / pen 49 / openSum 7 / penSum 137. OUTSIDE unchanged (lHumerus 5), NONMANIFOLD 0.
- Left: rMetatarsal1–rPhalanx1 open 3.9 (highKick), Scapula_l–lShoulderBearing open 3.0 (sfKneelCannon), Cord_spine–Disc_T1 11.1, Disc_T5/Vertebra_T5–T6 about 10.

### Round 16 (r16b): vertebrae split at the rig pivots
- A rig bone bends at its head, so a vertebra now belongs to the bone whose segment holds it (the highest head at or below it). By the nearest head the splits fell 3-4 levels away (neckLower turns at 1.357 m, between T1 and T2, but T2-T5 rode it). New splits: C2/C3, T1/T2, T8/T9, T12/L1, L4/L5. The disc choice blends T8, T12 and L4 (scores 8.4→0.1 and 24.3→1.2 mm).
- Ribs 2-7 ride their vertebra's bone (now chestUpper, as the sternum), so rib 7 needs no cartilage blend. Rib 1 stays on chestUpper (on neckLower it opened 3.8 mm at the manubrium and left the skin) and rib 8 on chestLower.
- Result: open 2 / pen 49 / penSum 137 → open 2 / pen 31 / penSum 84 mm. Gone: Disc_T5/Vertebra_T5–T6 (about 19), Cord_spine–Disc_T1 11.1, Vertebra_T5–Rib_4_r 6.4. OUTSIDE unchanged, NONMANIFOLD 0.
- Left: Vertebra_T1–Disc_T1 9.0 total (the neckLower pivot sits inside the T1 body), lShoulderBearing–lClavicle 7.8, knee 5-6.5, C1–Skull 6.1.

### Bob round 7 (r7): measured in the viewer's sheet-matched orthographic views
- Method: the viewer's setMatchView(0..3) cameras (orthographic, no tone mapping, panel-aligned), cropped and scaled to the
  sheet panel's hair box (scratchpad matchview.js + bob/mvcrop.py). Colour is compared in 6 height bands (bob/colcmp.py).
- Cause 1, colour: the front's upper three bands already matched (v 0.87/0.76/0.53 vs sheet 0.87/0.76/0.53). The ends were
  0.10-0.14 too dark (v 0.40/0.37/0.30 vs 0.50/0.49/0.44): the MAG/DEEP stops (9a1462, 82106a) were too dark. The grooves
  (albedo 0.20) also read as harsh black lines. Fix: MAG b8127b, DEEP cc14a1, groove albedo 0.32.
  Result, front bands: 0.89/0.78/0.57/0.49/0.48/0.39 (sheet 0.87/0.76/0.53/0.50/0.49/0.44).
- Cause 2, fringe: 11 narrow locks ending at the brows read as a comb. The sheet's fringe is a few broad locks reaching
  the upper lids. Fix: 7 fringe locks, length 0.645 -> 0.665 head units. 0.69 lowered the front IoU to 0.836 (the tips
  covered the eyes), so it was not used.
- Tried and rejected: fewer or thicker side locks (BOB_NS 11, thicker layers). The lock count across the back at the
  sheet's scale fell from 14.3 to 10.4 against the sheet's 20.9, so it went the wrong way.
- Not solvable in the material: the back view is lit darker than the sheet's back panel (top band v 0.70 vs 0.87). This
  comes from the scene lighting, and brightening the albedo would over-brighten the front.
- IoU front/side/back: r6h 0.849/0.862/0.892 -> r7 0.849/0.864/0.892.

### Round 17 (r17): relief cuts where a neighbour swings through
- Sources checked:
  - J. Biomech. Sci. Eng. 10(4) 15-00452 (2015, J-STAGE): tibiofemoral force is smallest in seiza (0.64 BW). The
    knee angle in seiza and in a heel-rise squat is about the same, and thigh-calf contact carries part of the load.
    So in seiza the shafts really do come together behind the knee: this has to be designed for, not avoided.
  - humanoid.guide "Range of motion in humanoid joints": a humanoid knee (Unitree G1) reaches about 165 deg flexion.
    At the knee the limit is packaging, not torque. Deep flexion is reached by clearance behind the joint.
- Method: a machined relief. The posed neighbour, offset 0.6 mm, is cut out of the part it passes through
  (exact boolean, a difference only), only in the poses where they overlap.

#### r17 results (relief cuts, tried and rejected)
- Prototype: blender/skeleton/relief.py, run as a post pass on r16b (baseline open 2 / pen 31 / penSum 84 mm).
- The cutter is the convex hull of the neighbour's posed vertices within RAD of the penetrating ones, then an EXACT
  boolean, done one loose shell at a time.
- RAD 12 mm: pen 21 / penSum 53, but the projections showed the left tibial plateau and almost the whole left clavicle
  cut away. A hull of a convex condyle covers far more than the contact. The bbox check missed it (the bbox stays the
  same when the inside is removed).
- Added checks: the shell count may not change, and at most 5 % of the volume may go. With those checks, RAD 12 mm was
  all refused.
- RAD 4 mm: cuts stay shallow, so the result is pen 32 / penSum 85, no better than the baseline.
- Exact boolean with self-intersection on parts made of overlapping shells (C1, clavicle with bearing rings) gave
  hundreds of non-manifold edges. Running it per shell avoids that.
- rFemur < rTibia is non-manifold with any solver or offset.
- Conclusion: the knee and clavicle penetrations come from the joint kinematics, not from the shape. A fixed-axis knee
  has no femoral rollback, and the clavicle follows the shoulder bearing. Cutting the shapes only breaks the parts.
- SKEL_RELIEF now defaults to 0, and the build stays at r16b.
- Next: model the knee as a rolling contact (move the tibia's pivot back along the condyle with flexion), and limit
  seiza flexion to the measured range.

### Round 18 (r18): posterior condylar offset at the knee
- Measured on r16b (scratchpad kneepen.py), seiza (knee flexion 148°):
  - 218 right-tibia vertices are inside the femur, up to 6.5 mm deep; the left side has 118 at 5.6 mm.
  - They sit 23–57 mm from the knee ball centre.
  - The femur surface they hit is the shaft 21–56 mm above the ball, on its axis.
  - So the back of the tibia head runs into the femoral shaft. The ball (flexion centre) lies on the shaft axis, which
    leaves almost no posterior condylar offset (PCO).
- This is the impingement that limits deep flexion after knee replacement: the posterior tibia hits the femoral shaft.
  - Bellemans et al. 2002, JBJS Br 84:50, as cited by [BMC Musculoskelet Disord 2021](https://link.springer.com/content/pdf/10.1186/s12891-021-04367-6.pdf):
    every 2 mm of PCO lost reduced maximum flexion by about 12.2°.
  - A modelling study gives about 10° per 3 mm.
- Native PCO, measured from the posterior cortex tangent of the shaft to the posterior condyle:
  - 80 healthy knees on 3D CT ([PMC8157755](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8157755/)): medial 29.2 mm,
    lateral 23.8 mm.
  - Women about 28 mm medial and 25 mm lateral (CORR, [s11999-014-4066-z](https://link.springer.com/doi/10.1007/s11999-014-4066-z)).
- Fix: the femur's distal shaft now ends FEMUR_PCO_MM in front of the ball centre (the condyles stay as the ball).
  - PCO = shift + R_ball - r_shaft.
- r18a (FEMUR_PCO_MM 8): containment pulled the shifted shaft back. Pen got worse (rTibia 6.5 → 7.4 mm), so the
  shift was rejected and the default is 0. Measuring the geometry explained why:
  - The tibia lies wholly behind the knee pivot (z −4 to −62 mm from the ball centre) and only 14 mm wide.
  - At 148° the back of its head lands 17–60 mm above the ball, z −15 to +4, in the femur's frame.
  - Clearing that by shifting the femur would need about 23 mm, which is outside the skin.
- Fix (blender/skeleton/knee_notch.py, called at the end of build_skeleton.py, SKEL_NOTCH=1):
  - The femur's intercondylar notch, made as a clevis slot. The cutter is the convex hull of the tibia's surface
    samples (vertices, edge midpoints and face centres) that come inside the femur in any pose, grown by 2.8 mm and
    swept 60 mm out of the back.
  - The femur is first voxel-remeshed at 0.8 mm. Without that, the folded shell inside the knee ball made the exact
    boolean read the whole femur as outside (100 % lost).
  - After the cut: remesh again (to fix a single non-manifold edge), drop shells under 1 %, then decimate to 1.4× the old
    vertex count.
  - On r16b: lTibia–lFemur 5.2 mm and rTibia–rFemur 6.5 mm both go to none. Total pen 31 → 29, penSum 84 → 72 mm,
    open 2 (unchanged), NONMANIFOLD 0.

### r18b final (installed, artifact version 1798451089-cea1)
- Full build with knee_notch (CLR 2.8 mm): femur volume removed L 5.8 %, R 8.5 %, slot about 22 mm wide, non-manifold 0, 1 shell each.
- endo_audit r16b → r18b: pen 31 → 29, penSum 84 → 72 mm, open 2 → 2 (openSum 7). Knee pens rTibia–rFemur 6.5 mm and lTibia–lFemur 5.2 mm → none.
- Skin OUTSIDE 0 in every pose after the cable merge. Viewer seiza check: the tibia folds into the slot with no visible crossing.
- Next: lClavicle–lShoulderBearing (3.8), C1–Skull (3.8), lClavicle–lHumerus (lunge 4.8), toe open 3.9, scapula open 3.0.

### 2026-12-28: startup freeze on phones (viewer, not geometry)
- User report: the page freezes on open. Reproduced with Playwright iPhone 13 emulation + 4x CPU throttle: ready 15.6 s, one 8.5 s long task.
- CDP profile: prosthesis contain() 4.3 s (its nearest-skin search ran over the procedural frame, which skeletonGLB.js discards a moment later),
  clearGarment 3.4 s (string grid keys), texture upload 1.4 s, shader compile 2.3 s. The r18b skeleton was not the cause (old and new skeleton load the same).
- Fix: contain() runs lazily on first show, in the rest pose, and is skipped when the Blender skeleton replaced the procedural parts; clearGarment uses numeric
  grid keys (same moved counts 2076/6/89). Result: ready 10.4 s, longest task 4.8 s (first render: shader compile + texture upload).
- Still freezing on the user's device after that. Steady state in emulation: JS about 15 ms/frame; the long tasks there are SwiftShader GPU time, so
  the freeze is not reproducible here. Added an on-page load monitor (index.html #bootlog: pending/failed fetches, errors, long-task time; hides when
  ready unless something failed) and fixed adaptive quality ignoring frames over 250 ms (slow devices never stepped down). Artifact 1798454427-5ac8.
