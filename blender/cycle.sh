#!/bin/bash
# One pass of the build/verify cycle. Everything 3D is authored by the Blender scripts; the viewer only loads the GLBs.
#   blender/cycle.sh [body.json]   -> assets/*.glb + blender/check/out/{pose}.png + report.json
set -e
cd "$(dirname "$0")/.."
BODY=${1:-blender/check/body.json}
OUT=blender/check/out; mkdir -p "$OUT"
blender -b --factory-startup -P blender/skeleton/build_skeleton.py -- "$BODY" assets/ar7_skeleton.glb 2>&1 | grep -E "contain round|OUTSIDE|WROTE|Error|Traceback" || true
blender -b --factory-startup -P blender/check/xray_poses.py -- "$BODY" assets/ar7_skeleton.glb "$OUT" 2>&1 | grep -E "POSE|Error|Traceback" || true
python3 - "$OUT" <<'PY'
import sys, glob
from PIL import Image
fs = sorted(glob.glob(sys.argv[1] + '/*.png')); fs = [f for f in fs if not f.endswith('sheet.png')]
ims = [Image.open(f) for f in fs]; w, h = ims[0].size; n = 5; rows = (len(ims) + n - 1) // n
S = Image.new('RGB', (w * n, h * rows))
for i, im in enumerate(ims): S.paste(im, ((i % n) * w, (i // n) * h))
S.save(sys.argv[1] + '/sheet.png'); print('SHEET', sys.argv[1] + '/sheet.png')
PY
