#!/usr/bin/env bash
# Packs the prepared art folder into public/assets. Usage: tools/pack_assets.sh <art dir>
set -euo pipefail
ART=$1; OUT=$(cd "$(dirname "$0")/.." && pwd)/public/assets; GT="$(cd "$(dirname "$0")/.." && pwd)/node_modules/.bin/gltf-transform"
mkdir -p "$OUT"/{characters,props,textures,env} "$ART/tmp"
for c in gambler widow kid player; do "$GT" meshopt "$ART/glb/$c.glb" "$OUT/characters/$c.glb" --level medium; done
for a in m_neutral m_nervous f_neutral; do "$GT" resample "$ART/glb/$a.glb" "$ART/tmp/$a.glb"; "$GT" meshopt "$ART/tmp/$a.glb" "$OUT/characters/$a.glb"; done
# Props keep full-precision positions: quantised ones move the pivots the game turns parts about.
"$GT" quantize "$ART/glb/revolver.glb" "$OUT/props/revolver.glb" --pattern "{NORMAL,TANGENT}"
for m in GreenChair_01 wine_bottles_01 vintage_pocket_watch brass_candleholders vintage_suitcase cigarette_case; do
  "$GT" webp "$ART/ph/$m/$m.gltf" "$ART/tmp/$m.glb" --quality 86
  "$GT" quantize "$ART/tmp/$m.glb" "$OUT/props/$m.glb" --pattern "{NORMAL,TANGENT}"
done
python3 - "$ART" "$OUT" <<'P'
import glob, os, sys
from PIL import Image
for f in glob.glob(sys.argv[1] + '/ph/tex/*.jpg'):
    Image.open(f).convert('RGB').save(f"{sys.argv[2]}/textures/{os.path.basename(f)[:-4]}.webp", quality=84)
P
cp "$ART"/ph/hdri/warm_restaurant_night_1k.hdr "$OUT/env/"

# Slimming: keep only the parts the game uses, shrink textures and the environment map.
for c in gambler widow kid player; do "$GT" optimize "$OUT/characters/$c.glb" "$ART/tmp/$c.glb" --compress meshopt --texture-compress webp --texture-size 1024 --simplify false --weld false --flatten false --join false --instance false --palette false; mv "$ART/tmp/$c.glb" "$OUT/characters/$c.glb"; done
node "$(dirname "$0")/keep_model.mjs" "$OUT/props/brass_candleholders.glb" "$ART/tmp/candle.glb" brass_candleholder_01
node "$(dirname "$0")/keep_model.mjs" "$OUT/props/wine_bottles_01.glb" "$ART/tmp/bottle.glb" wine_bottles_01_bordeaux
node "$(dirname "$0")/keep_model.mjs" "$OUT/props/cigarette_case.glb" "$ART/tmp/cig.glb" cigarette_case
for m in candle bottle cig; do "$GT" resize "$ART/tmp/$m.glb" "$ART/tmp/${m}r.glb" --width 1024 --height 1024; "$GT" webp "$ART/tmp/${m}r.glb" "$ART/tmp/${m}w.glb" --quality 80; "$GT" quantize "$ART/tmp/${m}w.glb" "$ART/tmp/${m}q.glb" --pattern "{NORMAL,TANGENT}"; done
cp "$ART/tmp/candle_q.glb" "$OUT/props/brass_candleholders.glb"; cp "$ART/tmp/bottle_q.glb" "$OUT/props/wine_bottles_01.glb"; cp "$ART/tmp/cig_q.glb" "$OUT/props/cigarette_case.glb"
python3 "$(dirname "$0")/slim_textures.py"
