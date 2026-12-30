# Vendor assets (gitignored)

Licensed 3D assets live here. Never commit binary files — vendor licenses
usually allow commercial use but prohibit redistribution of the source files.

## Stadiums

```
vendor-assets/
  wimbledon/
    TennisStadium.fbx
    Textures/              (extracted textures)
  indoor/
    tennisstadiumv4.glb
```

Convert Wimbledon with:

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --python convert_wimbledon.py -- \
  "$PWD/wimbledon/TennisStadium.fbx" \
  "$PWD/wimbledon/Textures/Textures" \
  "$PWD/../public/models/stadium_grass.glb"
```

Shrink both stadiums before serving them (the indoor bowl goes from 211 MB to
21 MB) and swap the vendor's placeholder boards for ours:

```bash
npm install --no-save --no-package-lock @gltf-transform/core@4 \
  @gltf-transform/extensions@4 @gltf-transform/functions@4 meshoptimizer sharp
node optimise_stadium.mjs indoor/tennisstadiumv4.glb ../public/models/stadium_hard.glb
```

Production serves the same folder from object storage. Set
`NEXT_PUBLIC_MODELS_URL` to its public HTTPS address and allow `GET` and `HEAD`
from the site's origin; until the files are reachable, match pages stay in 2D.

Runtime (also gitignored):

```
public/models/
  stadium_grass.glb
  stadium_hard.glb
```

## Players (Motion Cast — current pipeline)

Mocap pack laid out as:

```
vendor-assets/players/mocap/
  tennisman/                 # and tenniswoman/
    3-IDLE-no root.fbx
    4-Moving from left to right-Speed2-no root.fbx
    8-Service ball-Take1-no root.fbx
    9-Hit 1 Speed1-no root.fbx
    17-Backhand Slice-Take2-no root.fbx   # 12-Hit 4 Speed1 on tenniswoman
    18-Smash-Take1-no root.fbx            # 18-Smash-proxy on tenniswoman
    Blender/tex/{albedo,roughness,normal}.png
```

Any clip FBX works as the base mesh — they all carry the same skeleton.
The converter renames actions to
`idle/jog/serve/forehand/backhand/smash`, and fails if one is missing.

For directional locomotion, stage the following additional Motion Cast files
from the purchased Unity packages:

```text
players/mocap/directional/
  male/
    4-Moving from left to right-Speed2-no root.fbx
    5-Moving up and down-no root.fbx
  female/
    4-Moving from left to right-Speed2-no root.fbx
    5-Moving up and down-Speed2-no root.fbx
```

The converter takes separate stride windows from the outward and return legs
of each capture, keeping the browser's replay coordinates in charge of travel.
It exports them as `shuffle_left`, `shuffle_right`, `run_forward`, and
`recover_back`. Leave out the movement directory to keep the
legacy `jog`-only asset. Keep the FBXs and generated GLBs out of Git.

### Bodies

The capture pack only ships a faceless mannequin. `athlete_body.py` replaces it
with a dressed MakeHuman athlete fitted to the same skeleton, so every clip and
contact frame still applies. The racket hand is modelled closed: no clip moves
the fingers, and `scene/playerRacket.ts` puts the handle where they close.

1. Install the [MPFB](https://static.makehumancommunity.org/mpfb.html) extension in Blender (built with 2.0.18).
2. Unpack these MakeHuman asset packs into one directory: system assets,
   shirts 01 and pants 01. They are not in Git.
3. Pass that directory as the last argument below.

Parts are named `athlete_<part>` and materials `tennisly_<part>`.
`scene/playerKit.ts` relies on those names to colour each kit and to hide the
hair and headwear a player isn't wearing. Looks live in `src/lib/player-looks.ts`:
kit, hair and height only.
Before adding an asset, read the licence in its `.mhclo` header as well as the
pack listing. Several say CC0 on the site and AGPL or CC-BY in the file.

A player's face or a sponsor's logo needs permission.

```bash
cd apps/web/vendor-assets
MAKEHUMAN_ASSETS="$HOME/makehuman-assets"
for g in "tennisman:male" "tenniswoman:female"; do
  src="${g%%:*}"; gender="${g##*:}"
  /Applications/Blender.app/Contents/MacOS/Blender --background --python-exit-code 1 --python convert_players.py -- \
    "$PWD/players/mocap/$src/3-IDLE-no root.fbx" \
    "$PWD/players/mocap/$src" \
    "$PWD/players/mocap/$src/Blender/tex/albedo.png" \
    "$PWD/../public/models/players/player_$gender.glb" \
    "$gender" "$PWD/players/mocap/directional/$gender" "$MAKEHUMAN_ASSETS"
done
```

Verify the clips and material ids actually survived the glTF export:

```bash
python3 -c "
import json,struct
d=open('apps/web/public/models/players/player_male.glb','rb').read()
n=struct.unpack('<I',d[12:16])[0]
j=json.loads(d[20:20+n])
print([a['name'] for a in j['animations']])
print([m['name'] for m in j['materials']])"
```

## Players (Mixamo — superseded)

Download from [mixamo.com](https://www.mixamo.com) (free Adobe account):

1. Pick a character → Download as **FBX Binary**, **T-Pose**, without skin if you plan one mesh — or **With Skin**.
2. With the same character selected, download animations as **FBX** (30 fps, without skin if reusing character mesh):
   - Idle
   - Walking / Jogging
   - Tennis-related if available (or sports plant / swing proxies)
3. Place files here:

```
vendor-assets/
  players/
    home/
      character.fbx          # or .glb if already converted
      idle.fbx
      jog.fbx
      forehand.fbx           # optional v1
      backhand.fbx           # optional v1
      serve.fbx              # optional v1
    away/
      character.fbx
      idle.fbx
      jog.fbx
      ...
```

Then convert each to GLB (Blender pack + glTF export) into:

```
public/models/players/
  home.glb                   # character + embedded clips, or separate files
  away.glb
```

Optional racket:

```
vendor-assets/players/racket.glb
public/models/players/racket.glb
```
