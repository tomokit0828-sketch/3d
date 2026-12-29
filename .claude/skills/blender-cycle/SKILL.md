---
name: blender-cycle
description: Run the AR-7 Blender build/verify cycle (analyse, cause, fix in Blender, verify) for any modelling, material, interference or mech change to the character.
---
1. Run `./blender/cycle.sh` from the project root. Open blender/check/out/sheet.png and report.json yourself.
2. Write down the cause: which part, which pose, how many vertices, how many mm.
3. If you do not know how to fix it, research first (hard surface, robotics, materials) and add the notes to
   blender/RESEARCH_mech_cg.md.
4. Change only the Blender scripts under blender/. Do not add geometry in src/*.js.
5. Run `./blender/cycle.sh` again and compare the numbers and the sheet with step 1. Repeat until they are clean.
6. Load it in the viewer (scratchpad multishot.js), take a screenshot, then update the artifact. Tell the user, in Japanese,
   the before/after numbers.
