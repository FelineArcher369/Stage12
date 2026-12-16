#!/bin/sh
set -eu
python3 - <<'PY'
import json,pathlib
p=pathlib.Path('.assets/pine_tree_01')
d=json.loads((p/'tree.gltf').read_text())
d['meshes']=[d['meshes'][1]]
d['nodes']=[d['nodes'][1]]
d['nodes'][0]['mesh']=0
d['scenes'][0]['nodes']=[0]
(p/'single.gltf').write_text(json.dumps(d))
PY
Blender -b -t 5 --python-exit-code 1 -P tools/bake.py >.assets/bake.log 2>&1 || { tail -20 .assets/bake.log; exit 1; }
python3 tools/convert.py
