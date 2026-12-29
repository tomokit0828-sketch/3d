# AR-7 character: working rules (read every session)

## Language and reporting
- Reply in Japanese. Say "アーティファクトを更新" (never "published"). Artifact slug 594a4c2c-7cb6-4eda-99b6-04a67c7d35e4.
- Never put README.md, comparison images or the user's reference photos in the artifact.

## Hard rules
- The CloneX body's look is never changed. The rig may be.
- No original designs: shapes come from the user's licensed generic mechanical reference sheets (trace / mash up).
  No franchise characters, text, names or logos.
- Fewer parts beat broken parts. No square grid / box-cell greebles.
- ALL 3D geometry and materials are authored in Blender (blender/**.py, Blender 4.0, `blender -b --factory-startup -P`).
  The three.js viewer only loads the exported GLB/JSON and attaches it to bones. Do not add procedural geometry in src/*.js.
- Materials are Principled BSDF in Blender. Anything procedural (edge wear, AO, machining) is baked to textures before export.

## Research never stops
- Keep researching all the time, not only when stuck: while Blender or the browser runs, search for the know-how the
  next step needs (hard surface, robotics, materials, baking, deployment mechanisms) and add it to
  blender/RESEARCH_mech_cg.md with sources. Apply what is found in the next cycle.

## The cycle (every change, no skipping)
1. Analyse: run `blender/cycle.sh` (build all Blender assets, then check them in every test pose) and look at
   blender/check/out/sheet.png and report.json yourself.
2. Cause: name the concrete cause (part, pose, number) before changing anything.
3. Plan the fix, and research first when the know-how is missing (notes go in blender/RESEARCH_mech_cg.md).
4. Fix it in the Blender script, not in the viewer.
5. Verify: run `blender/cycle.sh` again. The numbers must go down and the sheet must look right. Then check it in the viewer,
   and only then update the artifact. Report the before/after numbers to the user.

## Resolution standard (everything except the CloneX body)
- Measured on the CloneX body (blender/check/body.json + its 2048 maps): head 3.5 px/mm and about 6 mm median edge,
  suit 2.0 px/mm and about 11 mm median edge.
- Every generated asset (accessories, weapons, clothes, skeleton, sockets) is baked in Blender to textures at that texel
  density: 3.5 px/mm on and near the head, 2.0 px/mm elsewhere (blender/common/texel.py). Fine detail goes into the
  baked normal/AO maps at that density, not into razor-sharp geometry or mirror materials. Metals follow the CloneX chain
  (metal 1, roughness about 0.3).

## Test data
- blender/check/body.json: CloneX skin + bone matrices in 10 poses, dumped from the viewer (scratchpad bsk/dump.js).
  Viewer coordinates: metres, Y up. Bone world scale is about 0.01024.
