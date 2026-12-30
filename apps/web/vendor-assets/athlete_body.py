"""Swap the capture mannequin for a dressed MakeHuman athlete on the same skeleton.

Needs the MPFB extension enabled and the CC0 MakeHuman asset packs unpacked in one directory.
"""
from __future__ import annotations

from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.kdtree import KDTree

BONES = {
    "pelvis": "Hip", "spine_01": "LowerSpine", "spine_02": "MiddleSpine", "spine_03": "Chest",
    "neck_01": "Neck", "head": "Neck",
}
FINGERS = {"thumb": 0, "index": 1, "middle": 2, "ring": 3, "pinky": 4}
for _side, _long in (("L", "Left"), ("R", "Right")):
    _s = _side.lower()
    BONES |= {
        f"clavicle_{_s}": f"{_side}Clavicle", f"upperarm_{_s}": f"{_side}Shoulder",
        f"lowerarm_{_s}": f"{_side}Forearm", f"hand_{_s}": f"{_side}Hand",
        f"thigh_{_s}": f"{_side}Thigh", f"calf_{_s}": f"{_side}Shin",
        f"foot_{_s}": f"{_side}Foot", f"ball_{_s}": f"{_side}Foot",
    }
    for _finger, _n in FINGERS.items():
        # No clip moves the fingers, so they are posed once and ride with the hand.
        BONES |= {f"{_finger}_0{_joint}_{_s}": f"{_side}Hand" for _joint in (1, 2, 3)}

ATHLETES = {
    "female": {
        "macro": {"gender": 0.0, "age": 0.5, "muscle": 0.72, "weight": 0.42, "height": 0.6,
                  "proportions": 0.8, "cupsize": 0.35, "firmness": 0.7},
        "skin": "young_caucasian_female",
        "top": "toigo_camisole_top",
        "hair": {"ponytail": "ponytail01", "braid": "braid01"},
    },
    "male": {
        "macro": {"gender": 1.0, "age": 0.5, "muscle": 0.72, "weight": 0.42, "height": 0.6,
                  "proportions": 0.8, "cupsize": 0.5, "firmness": 0.5},
        "skin": "young_caucasian_male",
        "top": "namuhekam_male_polo_shirt",
        "bottom": "toigo_wool_pants",
        "hair": {"short": "short02", "crop": "short04", "swept": "short01"},
    },
}
SHOES = "shoes05"
# MakeHuman face units mixed into each morph the player code drives.
EXPRESSIONS = {
    "blink": {"eye-left-closure": 1.0, "eye-right-closure": 1.0},
    # The body has no teeth, so an open mouth looks like a stuck-out tongue. This strains with it shut.
    "effort": {
        "mouth-depression-retraction": 0.4, "mouth-compression": 0.55, "eyebrows-left-down": 0.8, "eyebrows-right-down": 0.8,
        "eye-left-slit": 0.12, "eye-right-slit": 0.12, "nose-compression": 0.6,
    },
}
BROWS = "eyebrows/eyebrow001"
LASHES = "eyelashes/eyelashes01"
FACE = {"athlete_skin": None, "athlete_brows": BROWS, "athlete_lashes": LASHES}
# Bends at the three finger joints: round the racket handle, and hanging loose.
GRIP_CURL = (72, 88, 35)
LOOSE_CURL = (26, 36, 22)
# Where each thumb joint heads, in index-finger lengths: towards the fingertips, out of the palm, across to the pinky.
GRIP_THUMB = ((-1.0, 0.6, -0.35), (-0.5, 1.12, -0.45), (0.15, 0.95, -0.5))
SKIN_TEXELS = 2048
KIT_TEXELS = 1024


def replace_body(armature: bpy.types.Object, gender: str, assets: Path) -> None:
    look = ATHLETES[gender]
    sole = 0.0
    for obj in list(bpy.data.objects):
        if obj.type == "MESH" and any(m.type == "ARMATURE" for m in obj.modifiers):
            sole = min(sole, *((obj.matrix_world @ vertex.co).z for vertex in obj.data.vertices))
            bpy.data.objects.remove(obj, do_unlink=True)
    rig, parts = generate(look, assets)
    moves = fit_transforms(rig, armature)
    faces = express(parts, assets)
    fitted_parts = {name: conform(source, moves, name, faces.get(name)) for name, source in parts.items()}
    tailor(fitted_parts, armature, gender, sole)
    for fitted in fitted_parts.values():
        fitted.parent = armature
        fitted.matrix_parent_inverse = armature.matrix_world.inverted()
        fitted.modifiers.new("Armature", "ARMATURE").object = armature
    for obj in [*parts.values(), rig]:
        bpy.data.objects.remove(obj, do_unlink=True)


def generate(look: dict, assets: Path) -> tuple[bpy.types.Object, dict[str, bpy.types.Object]]:
    from bl_ext.user_default.mpfb.services.humanservice import HumanService
    from bl_ext.user_default.mpfb.services.targetservice import TargetService

    macro = TargetService.get_default_macro_info_dict()
    macro.update(look["macro"])
    macro["race"] = {"asian": 0.0, "caucasian": 1.0, "african": 0.0}
    body = HumanService.create_human(macro_detail_dict=macro)
    rig = HumanService.add_builtin_rig(body, "game_engine")
    parts = {"athlete_skin": body}

    def wear(part: str, folder: str, asset: str, kind: str) -> None:
        clothing = next((assets / folder / asset).glob("*.mhclo"))
        parts[part] = HumanService.add_mhclo_asset(str(clothing), body, asset_type=kind, subdiv_levels=0)

    wear("athlete_eyes", "eyes", "low-poly", "Eyes")
    wear("athlete_brows", "eyebrows", "eyebrow001", "Eyebrows")
    wear("athlete_lashes", "eyelashes", "eyelashes01", "Eyelashes")
    wear("athlete_top", "clothes", look["top"], "Clothes")
    if "bottom" in look:
        wear("athlete_bottom", "clothes", look["bottom"], "Clothes")
    wear("athlete_shoes", "clothes", SHOES, "Clothes")
    for style, asset in look["hair"].items():
        wear(f"athlete_hair_{style}", "hair", asset, "Hair")

    # The hidden-skin mask was cut for full trousers, and these end above the knee.
    if "bottom" in look:
        for modifier in list(body.modifiers):
            if modifier.name == f"Delete.{look['bottom']}":
                body.modifiers.remove(modifier)
    skin = next((assets / "skins" / look["skin"]).glob("*diffuse*.png"))
    paint(parts["athlete_skin"], skin, SKIN_TEXELS, roughness=0.5)
    for part, source in parts.items():
        if part != "athlete_skin":
            texture = base_texture(source)
            size = KIT_TEXELS if part != "athlete_eyes" else 512
            fabric = part in ("athlete_top", "athlete_bottom")
            soft_edge = part.startswith(("athlete_hair", "athlete_brows", "athlete_lashes"))
            brightness = 0.6 if part.startswith(("athlete_hair", "athlete_brows")) else 0.75 if part == "athlete_shoes" else None
            paint(source, None if fabric else texture, size, 0.8 if fabric else 0.6, soft_edge, brightness)
    return rig, parts


def express(parts: dict[str, bpy.types.Object], assets: Path) -> dict[str, dict[str, np.ndarray]]:
    """How far each face vertex travels in each expression, read back after the lashes and brows refit to it."""
    from bl_ext.user_default.mpfb.entities.clothes.mhclo import Mhclo
    from bl_ext.user_default.mpfb.services.clothesservice import ClothesService
    from bl_ext.user_default.mpfb.services.locationservice import LocationService
    from bl_ext.user_default.mpfb.services.targetservice import TargetService

    body = parts["athlete_skin"]
    units = Path(LocationService.get_mpfb_data("targets")) / "expression" / "units" / "caucasian"
    for unit in sorted({unit for mix in EXPRESSIONS.values() for unit in mix}):
        TargetService.load_target(body, str(units / f"{unit}.target.gz"), weight=0.0, name=unit)
    keys = body.data.shape_keys.key_blocks
    fittings = {}
    for name, asset in FACE.items():
        if asset:
            fittings[name] = Mhclo()
            fittings[name].load(str(next((assets / asset).glob("*.mhclo"))))
            fittings[name].clothes = parts[name]

    def pose(mix: dict[str, float]) -> dict[str, np.ndarray]:
        for unit, value in mix.items():
            keys[unit].value = value
        for name, fitting in fittings.items():
            ClothesService.fit_clothes_to_human(parts[name], body, mhclo=fitting, set_parent=False)
        points = {name: rest_points(parts[name]) for name in FACE}
        for unit in mix:
            keys[unit].value = 0.0
        return points

    neutral = pose({})
    faces: dict[str, dict[str, np.ndarray]] = {name: {} for name in FACE}
    for expression, mix in EXPRESSIONS.items():
        for name, points in pose(mix).items():
            faces[name][expression] = points - neutral[name]
    pose({})
    return faces


def rest_points(source: bpy.types.Object) -> np.ndarray:
    mesh = rest_mesh(source)
    points = np.array([vertex.co for vertex in mesh.vertices])
    bpy.data.meshes.remove(mesh)
    return points


def rest_mesh(source: bpy.types.Object) -> bpy.types.Mesh:
    for modifier in source.modifiers:
        if modifier.type in ("ARMATURE", "SUBSURF"):
            modifier.show_viewport = False
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    return bpy.data.meshes.new_from_object(source.evaluated_get(graph), preserve_all_data_layers=True, depsgraph=graph)


def base_texture(obj: bpy.types.Object) -> Path | None:
    for slot in obj.material_slots:
        for node in slot.material.node_tree.nodes:
            if node.type == "TEX_IMAGE" and node.image and "norm" not in node.image.name.lower():
                return Path(bpy.path.abspath(node.image.filepath))
    return None


def bleach(image: bpy.types.Image, mean: float) -> None:
    """Greyscale at a fixed brightness, so the renderer can tint one texture to any colour."""
    pixels = np.empty(len(image.pixels), dtype=np.float32)
    image.pixels.foreach_get(pixels)
    pixels = pixels.reshape(-1, 4)
    grey = pixels[:, :3] @ np.array((0.21, 0.72, 0.07), dtype=np.float32)
    visible = grey[pixels[:, 3] > 0.5]
    # A plain gain would blow dark hair out into stripes, so the contrast is eased as it lifts.
    grey = np.clip(mean * (grey / max(float(visible.mean()), 0.01)) ** 0.5, 0, 1)
    pixels[:, :3] = grey[:, None]
    image.pixels.foreach_set(pixels.ravel())
    image.update()


def paint(
    obj: bpy.types.Object, texture: Path | None, texels: int, roughness: float,
    alpha: bool = False, brightness: float | None = None,
) -> None:
    material = bpy.data.materials.new("part")
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    bsdf = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Base Color"].default_value = (1, 1, 1, 1)
    if texture:
        image = bpy.data.images.load(str(texture))
        if max(image.size) > texels:
            image.scale(texels, round(texels * image.size[1] / image.size[0]))
        if brightness:
            bleach(image, brightness)
        if not alpha:
            # Opaque PNGs made up most of the download.
            path = Path(bpy.app.tempdir) / f"{texture.stem}.jpg"
            image.filepath_raw = str(path)
            image.file_format = "JPEG"
            image.save(quality=88)
            image = bpy.data.images.load(str(path))
        image.pack()
        node = nodes.new("ShaderNodeTexImage")
        node.image = image
        links.new(node.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha:
            links.new(node.outputs["Alpha"], bsdf.inputs["Alpha"])
    obj.data.materials.clear()
    obj.data.materials.append(material)


def tailor(parts: dict[str, bpy.types.Object], armature: bpy.types.Object, gender: str, sole: float) -> None:
    def joint(name: str) -> Vector:
        return armature.matrix_world @ armature.data.bones[name].head_local

    if "athlete_hair_ponytail" in parts:
        parts["athlete_hair_bun"] = bun(parts["athlete_hair_ponytail"])
    parts |= accessories(parts, joint)
    for vertex in parts["athlete_top"].data.vertices:
        vertex.co += vertex.normal * 0.004
    hip, knee, ankle = joint("LThigh"), joint("LShin"), joint("LFoot")
    shoes = parts["athlete_shoes"].data.vertices
    # Footwork is solved for the capture shoe, so the new sole has to sit at the same depth.
    squash = (ankle.z - sole) / (ankle.z - min(vertex.co.z for vertex in shoes))
    for vertex in shoes:
        if vertex.co.z < ankle.z:
            vertex.co.z = ankle.z + (vertex.co.z - ankle.z) * squash

    if gender == "female":
        top = parts["athlete_top"].data.vertices
        hem = min(vertex.co.z for vertex in top)
        centre = sum((vertex.co.y for vertex in top), 0.0) / len(top)
        for vertex in top:
            drop = max(0.0, 1 - (vertex.co.z - hem) / 0.14)
            waist = np.exp(-(((vertex.co.z - hem - 0.1) / 0.09) ** 2))
            vertex.co.x *= 1 - 0.06 * waist
            vertex.co.y = centre + (vertex.co.y - centre) * (1 - (0.24 if vertex.co.y < centre else 0.08) * waist)
            vertex.co.z -= 0.07 * drop
        parts["athlete_undershorts"] = undershorts(parts["athlete_skin"], hip.z - 0.15, hip.z + 0.1)
        parts["athlete_bottom"] = skirt((parts["athlete_skin"], parts["athlete_top"]), hip, hip.z + 0.12, hip.z - 0.19)
        cut(parts["athlete_skin"], lambda point: hip.z < point.z < hip.z + 0.25 and abs(point.x) < 0.3)
        return
    shorts = parts["athlete_bottom"]
    top = parts["athlete_top"].data.vertices
    untucked = min(vertex.co.z for vertex in top)
    centre = sum((vertex.co.y for vertex in top), 0.0) / len(top)
    for vertex in top:
        # Worn loose over the shorts, or the waistband cuts through it when he bends.
        loose = max(0.0, 1 - (vertex.co.z - untucked) / 0.2)
        vertex.co.x *= 1 + 0.12 * loose
        vertex.co.y = centre + (vertex.co.y - centre) * (1 + 0.16 * loose)
        vertex.co.z -= 0.03 * loose
        chest = np.exp(-(((vertex.co.z - joint("Chest").z - 0.14) / 0.09) ** 2))
        if vertex.co.y < centre:
            vertex.co.y = centre + (vertex.co.y - centre) * (1 - 0.08 * chest)
    cut(shorts, lambda point: point.z > untucked + 0.07)
    move_with(parts["athlete_top"], shorts, untucked + 0.02, untucked + 0.12)
    hem = knee.z + 0.1
    edit = bmesh.new()
    edit.from_mesh(shorts.data)
    bmesh.ops.bisect_plane(edit, geom=[*edit.verts, *edit.edges, *edit.faces], plane_co=(0, 0, hem),
                           plane_no=(0, 0, -1), clear_outer=True)
    edit.to_mesh(shorts.data)
    edit.free()
    for vertex in shorts.data.vertices:
        drop = max(0.0, min(1.0, (hip.z - vertex.co.z) / (hip.z - hem)))
        side = 1 if vertex.co.x > 0 else -1
        axis = Vector((side * hip.x, hip.y + 0.01))
        vertex.co.x = axis.x + (vertex.co.x - axis.x) * (1 + 0.28 * drop)
        vertex.co.y = axis.y + (vertex.co.y - axis.y) * (1 + 0.28 * drop)
    cut(parts["athlete_skin"], lambda point: hem + 0.12 < point.z < hip.z + 0.08 and abs(point.x) < 0.3)


def bun(ponytail: bpy.types.Object) -> bpy.types.Object:
    """Coils the ponytail up. Every stock bun has an unclear or attribution licence."""
    points = np.array([vertex.co for vertex in ponytail.data.vertices])
    crown = points[:, 2].max()
    lifted = points[(points[:, 2] > crown - 0.12) & (points[:, 2] < crown - 0.09)]
    tie = Vector((0, lifted[:, 1].max() - 0.012, crown - 0.095))
    image = next(node.image for node in ponytail.data.materials[0].node_tree.nodes if node.type == "TEX_IMAGE")
    left, low, patch = opaque_patch(image)
    around, across = 72, 24
    axis = Vector((0, 0.8, 0.6))
    side, up = Vector((1, 0, 0)), axis.cross(Vector((1, 0, 0)))
    coil = bmesh.new()
    uv = coil.loops.layers.uv.new(ponytail.data.uv_layers.active.name)
    rows = []
    for i in range(around):
        turn = i / around * 2 * np.pi
        outward = side * np.cos(turn) + up * np.sin(turn)
        row = []
        for j in range(across):
            roll = j / across * 2 * np.pi
            strand = 0.021 * (1 + 0.1 * np.cos(3 * roll + 4 * turn) + 0.03 * np.cos(5 * roll - 7 * turn))
            row.append(coil.verts.new(tie + outward * (0.023 + strand * np.cos(roll)) + axis * (strand * np.sin(roll))))
        rows.append(row)
    for i in range(around):
        for j in range(across):
            corners = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            face = coil.faces.new([rows[a % around][b % across] for a, b in corners])
            face.smooth = True
            for loop, (a, b) in zip(face.loops, corners):
                # Folding the patch back on itself hides the seam where the coil closes.
                loop[uv].uv = (left + patch * abs(2 * b / across - 1), low + patch * abs(2 * (a * 2 / around % 1) - 1))
    coil.normal_update()
    obj = ponytail.copy()
    obj.data = ponytail.data.copy()
    obj.name = obj.data.name = "athlete_hair_bun"
    bpy.context.scene.collection.objects.link(obj)
    cut(obj, lambda point: point.z < crown - 0.26 or (point.y > tie.y - 0.03 and point.z < tie.z + 0.012)
        or (point.z < tie.z - 0.05 and point.y > tie.y - 0.045))
    loose = bpy.data.meshes.new("coil")
    coil.to_mesh(loose)
    coil.free()
    joined = bmesh.new()
    joined.from_mesh(obj.data)
    joined.from_mesh(loose)
    joined.to_mesh(obj.data)
    joined.free()
    obj.vertex_groups.clear()
    obj.vertex_groups.new(name="Neck").add(range(len(obj.data.vertices)), 1.0, "REPLACE")
    material = ponytail.data.materials[0].copy()
    material.name = "tennisly_hair_bun"
    obj.data.materials.clear()
    obj.data.materials.append(material)
    return obj


def opaque_patch(image: bpy.types.Image) -> tuple[float, float, float]:
    """Lower-left corner and size, in UV units, of the most solid square of strands."""
    width, height = image.size
    alpha = np.array(image.pixels, dtype=np.float32).reshape(height, width, 4)[:, :, 3]
    size = width // 12
    total = np.pad(alpha.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    solid = total[size:, size:] - total[:-size, size:] - total[size:, :-size] + total[:-size, :-size]
    row, column = np.unravel_index(solid.argmax(), solid.shape)
    return column / width, row / height, size / width


def accessories(parts: dict[str, bpy.types.Object], joint) -> dict[str, bpy.types.Object]:
    skin = [vertex.co.copy() for vertex in parts["athlete_skin"].data.vertices]
    hair = [v.co for name, part in parts.items() if "hair" in name for v in part.data.vertices]
    brow = max(vertex.co.z for vertex in parts["athlete_brows"].data.vertices)
    scalp = [point for point in skin if point.z > brow - 0.02]
    centre = Vector((0, (min(p.y for p in scalp) + max(p.y for p in scalp)) / 2, brow + 0.045))
    # A bun or ponytail sticks out past the band rather than stretching it.
    snug = max(abs(point.x) for point in scalp) + 0.006
    depth = (max(p.y for p in scalp) - min(p.y for p in scalp)) / 2 + 0.006
    head = [point for point in [*scalp, *hair]
            if (point.x / snug) ** 2 + ((point.y - centre.y) / depth) ** 2 < 1]
    tilt = Vector((0, 0.25, 1)).normalized()
    built = {"athlete_headband": band("athlete_headband", head, centre, tilt, 0.036, "Neck")}
    built["athlete_visor"] = band("athlete_visor", head, centre, tilt, 0.034, "Neck", brim=0.085)
    for side in ("L", "R"):
        elbow, wrist = joint(f"{side}Forearm"), joint(f"{side}Hand")
        middle = elbow.lerp(wrist, 0.84)
        arm = [point for point in skin if point.x * wrist.x > 0 and abs(point.x) > abs(elbow.x)]
        name = f"athlete_wristband_{side.lower()}"
        built[name] = band(name, arm, middle, (wrist - elbow).normalized(), 0.065, f"{side}Forearm")
    return built


def band(
    name: str, points: list[Vector], centre: Vector, axis: Vector, width: float, bone: str, brim: float = 0.0,
) -> bpy.types.Object:
    """A strip of fabric pulled round whatever it is worn on, hair included."""
    segments = 48
    front = (Vector((0, -1, 0)) - axis * axis.dot(Vector((0, -1, 0)))).normalized()
    side = axis.cross(front)
    reach = [0.0] * segments
    for point in points:
        offset = point - centre
        if abs(offset.dot(axis)) > width * 0.6:
            continue
        x, y = offset.dot(front), offset.dot(side)
        turn = round(np.arctan2(y, x) / (2 * np.pi) * segments)
        for i in (turn - 1, turn, turn + 1):
            reach[i % segments] = max(reach[i % segments], float(np.hypot(x, y)))
    typical = float(np.median([length for length in reach if length]))
    reach = [min(length or typical, typical * 1.3) for length in reach]
    for _ in range(3):
        reach = [(reach[i - 1] + 2 * reach[i] + reach[(i + 1) % segments]) / 4 for i in range(segments)]

    def ring(height: float, lift: float) -> list[Vector]:
        return [centre + axis * height + (front * np.cos(a) + side * np.sin(a)) * (reach[i] + lift)
                for i, a in enumerate(np.linspace(0, 2 * np.pi, segments, endpoint=False))]

    rows = [ring(-width / 2, 0.002), ring(-width * 0.4, 0.007), ring(0, 0.008), ring(width * 0.4, 0.007), ring(width / 2, 0.002)]
    vertices = [point for row in rows for point in row]
    faces = [(r * segments + i, r * segments + (i + 1) % segments, (r + 1) * segments + (i + 1) % segments, (r + 1) * segments + i)
             for r in range(len(rows) - 1) for i in range(segments)]
    if brim:
        span = segments // 5
        for depth in (0.35, 0.7, 1.0):
            for i in range(-span, span + 1):
                angle = i / segments * 2 * np.pi
                out = brim * depth * np.cos(i / span * np.pi / 2) ** 0.6
                vertices.append(centre + axis * (-width / 2 - out * 0.22) +
                                (front * np.cos(angle) + side * np.sin(angle)) * (reach[i % segments] + 0.004 + out))
        base, count = len(rows) * segments, 2 * span + 1
        for i in range(count - 1):
            inner = (i - span) % segments
            faces.append((inner, (inner + 1) % segments, base + i + 1, base + i))
            for row in (0, 1):
                a = base + row * count + i
                faces.append((a, a + 1, a + count + 1, a + count))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.vertex_groups.new(name=bone).add(range(len(vertices)), 1.0, "REPLACE")
    paint(obj, None, KIT_TEXELS, roughness=0.85)
    mesh.materials[0].name = name.replace("athlete", "tennisly")
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    return obj


def cut(obj: bpy.types.Object, unwanted) -> None:
    edit = bmesh.new()
    edit.from_mesh(obj.data)
    bmesh.ops.delete(edit, geom=[v for v in edit.verts if unwanted(v.co)], context="VERTS")
    edit.to_mesh(obj.data)
    edit.free()


def move_with(garment: bpy.types.Object, under: bpy.types.Object, full: float, none: float) -> None:
    """Hands the lower edge of a garment to whatever it hangs over, so a raised thigh lifts both."""
    tree = KDTree(len(under.data.vertices))
    for vertex in under.data.vertices:
        tree.insert(vertex.co, vertex.index)
    tree.balance()
    for vertex in garment.data.vertices:
        share = min(1.0, (none - vertex.co.z) / (none - full))
        if share <= 0:
            continue
        mixed = {garment.vertex_groups[g.group].name: g.weight * (1 - share) for g in vertex.groups}
        near = tree.find_n(vertex.co, 6)
        closeness = [1 / (distance + 0.01) for _, _, distance in near]
        for (_, index, _), close in zip(near, closeness):
            for g in under.data.vertices[index].groups:
                name = under.vertex_groups[g.group].name
                mixed[name] = mixed.get(name, 0) + g.weight * share * close / sum(closeness)
        for name, weight in mixed.items():
            garment.vertex_groups[name].add([vertex.index], weight, "REPLACE")


def undershorts(skin: bpy.types.Object, low: float, high: float) -> bpy.types.Object:
    shorts = skin.copy()
    shorts.data = skin.data.copy()
    shorts.shape_key_clear()
    shorts.name = shorts.data.name = "athlete_undershorts"
    bpy.context.scene.collection.objects.link(shorts)
    cut(shorts, lambda point: not (low < point.z < high and abs(point.x) < 0.3))
    for vertex in shorts.data.vertices:
        vertex.co += vertex.normal * 0.005
    paint(shorts, None, KIT_TEXELS, roughness=0.8)
    shorts.data.materials[0].name = "tennisly_undershorts"
    return shorts


def skirt(worn_over: tuple[bpy.types.Object, ...], hip: Vector, waist: float, hem: float) -> bpy.types.Object:
    """An A-line skirt with soft pleats. The stock ones tore between the legs in a wide stance."""
    segments, rows, pleats = 168, 14, 21
    body = np.array([vertex.co for obj in worn_over for vertex in obj.data.vertices])
    body = body[(abs(body[:, 0]) < 0.3) & (body[:, 2] > hem - 0.02) & (body[:, 2] < waist + 0.02)]
    angles = np.linspace(0, 2 * np.pi, segments, endpoint=False)
    around = np.stack((np.cos(angles), np.sin(angles)), axis=1)
    middle = np.array((0.0, (body[:, 1].min() + body[:, 1].max()) / 2))
    facing = around @ around.T
    hang = np.zeros(segments)
    vertices, shares = [], []
    for height in np.linspace(waist, hem, rows):
        slice_ = body[abs(body[:, 2] - height) < 0.02][:, :2] - middle
        support = (slice_ @ around.T).max(axis=0)
        hull = np.where(facing > 0.2, support[None, :] / np.maximum(facing, 0.2), np.inf).min(axis=1)
        # Cloth hangs from the widest point above it instead of following the leg back in.
        hang = np.maximum(hang, hull)
        drop = (waist - height) / (waist - hem)
        radius = hang + 0.007 + 0.034 * drop ** 1.5 + 0.007 * drop * np.cos(angles * pleats)
        follow = min(1.0, max(0.0, (hip.z + 0.05 - height) / (hip.z + 0.05 - hem)))
        follow = 0.95 * np.sin(follow * np.pi / 2)
        for x, y in around * radius[:, None] + middle:
            left = min(1.0, max(0.0, x * np.sign(hip.x) / 0.18 + 0.5))
            left = left * left * (3 - 2 * left)
            vertices.append((x, y, height))
            shares.append({"Hip": 1 - follow, "LThigh": follow * left, "RThigh": follow * (1 - left)})
    faces = [(r * segments + i, (r + 1) * segments + i, (r + 1) * segments + (i + 1) % segments, r * segments + (i + 1) % segments)
             for r in range(rows - 1) for i in range(segments)]
    mesh = bpy.data.meshes.new("athlete_bottom")
    mesh.from_pydata(vertices, [], faces)
    obj = bpy.data.objects.new("athlete_bottom", mesh)
    bpy.context.scene.collection.objects.link(obj)
    groups = {bone: obj.vertex_groups.new(name=bone) for bone in ("Hip", "LThigh", "RThigh")}
    for i, share in enumerate(shares):
        for bone, weight in share.items():
            groups[bone].add([i], float(weight), "REPLACE")
    paint(obj, None, KIT_TEXELS, roughness=0.8)
    mesh.materials[0].name = "tennisly_bottom"
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    return obj


def frame(along: Vector, across: Vector) -> Matrix:
    x = along.normalized()
    z = x.cross(across).normalized()
    return Matrix((x, z.cross(x), z)).transposed()


def aim(chain: list[Vector], targets: list[Vector]) -> list[Matrix]:
    """Local bends that point each link of a chain at its own target in turn."""
    pose, bends = Matrix.Identity(4), []
    for i, target in enumerate(targets):
        start, end = pose @ chain[i], pose @ chain[i + 1]
        turn = pose.to_3x3()
        bend = turn.transposed() @ (end - start).rotation_difference(target - start).to_matrix() @ turn
        bends.append(bend)
        pose = pose @ Matrix.Translation(chain[i]) @ bend.to_4x4() @ Matrix.Translation(-chain[i])
    return bends


def fit_transforms(rig: bpy.types.Object, armature: bpy.types.Object) -> dict[str, np.ndarray]:
    """One affine per source bone, taking its rest segment onto the capture skeleton's."""
    def head(name: str) -> Vector:
        return rig.matrix_world @ rig.data.bones[name].head_local

    def goal(name: str) -> Vector:
        return armature.matrix_world @ armature.data.bones[name].head_local

    def middle(point, left: str, right: str) -> Vector:
        return (point(left) + point(right)) / 2

    hips, hips_goal = middle(head, "thigh_l", "thigh_r"), middle(goal, "LThigh", "RThigh")
    neck, neck_goal = middle(head, "upperarm_l", "upperarm_r"), middle(goal, "LShoulder", "RShoulder")
    ankles, ankles_goal = middle(head, "foot_l", "foot_r"), middle(goal, "LFoot", "RFoot")
    size = (neck_goal.z - ankles_goal.z) / (neck.z - ankles.z)

    def segment(start: Vector, end: Vector, start_goal: Vector, end_goal: Vector, turn: Matrix | None = None) -> Matrix:
        """Stretches along the bone only, so a longer forearm does not also become a thicker one."""
        along, along_goal = end - start, end_goal - start_goal
        turn = turn or along.rotation_difference(along_goal).to_matrix()
        axis = along.normalized()
        stretch = along_goal.length / along.length
        shape = Matrix.Identity(3) * size
        for i in range(3):
            for j in range(3):
                shape[i][j] += axis[i] * axis[j] * (stretch - size)
        return Matrix.Translation(start_goal) @ (turn @ shape).to_4x4() @ Matrix.Translation(-start)

    torso_stretch = (neck_goal.z - hips_goal.z) / (neck.z - hips.z)
    torso = Matrix.Translation(hips_goal) @ Matrix.Diagonal((size, size, torso_stretch, 1)) @ Matrix.Translation(-hips)
    collar = torso @ head("neck_01")
    skull = Matrix.Translation(collar) @ Matrix.Scale(size, 4) @ Matrix.Translation(-head("neck_01"))
    moves = {name: torso for name in ("pelvis", "spine_01", "spine_02", "spine_03")}
    moves |= {"neck_01": skull, "head": skull}
    for side, long in (("L", "Left"), ("R", "Right")):
        s = side.lower()
        moves[f"clavicle_{s}"] = segment(
            head(f"clavicle_{s}"), head(f"upperarm_{s}"), torso @ head(f"clavicle_{s}"), goal(f"{side}Shoulder"))
        moves[f"upperarm_{s}"] = segment(
            head(f"upperarm_{s}"), head(f"lowerarm_{s}"), goal(f"{side}Shoulder"), goal(f"{side}Forearm"))
        moves[f"lowerarm_{s}"] = segment(
            head(f"lowerarm_{s}"), head(f"hand_{s}"), goal(f"{side}Forearm"), goal(f"{side}Hand"))
        wrist, wrist_goal = head(f"hand_{s}"), goal(f"{side}Hand")
        palm = frame(head(f"middle_01_{s}") - wrist, head(f"pinky_01_{s}") - head(f"index_01_{s}"))
        palm_goal = frame(goal(f"{long}Finger2") - wrist_goal, goal(f"{long}Finger4") - goal(f"{long}Finger1"))
        moves[f"hand_{s}"] = segment(
            wrist, head(f"middle_01_{s}"), wrist_goal, goal(f"{long}Finger2"), palm_goal @ palm.transposed())
        across = (goal(f"{long}Finger4") - goal(f"{long}Finger1")).normalized()
        out = palm_goal.col[2] * (1 if side == "R" else -1)
        for finger, n in FINGERS.items():
            base, knuckle, tip = (head(f"{finger}_0{i}_{s}") for i in (1, 2, 3))
            base_goal, knuckle_goal = goal(f"{long}Finger{n}"), goal(f"{long}Finger{n}1")
            turn = palm_goal @ palm.transposed()
            bend = (turn @ (knuckle - base)).rotation_difference(knuckle_goal - base_goal).to_matrix()
            moves[f"{finger}_01_{s}"] = segment(base, knuckle, base_goal, knuckle_goal, bend @ turn)
            reach = (knuckle_goal - base_goal).normalized() * (tip - knuckle).length * size
            straighten = (turn @ (tip - knuckle)).rotation_difference(reach).to_matrix()
            moves[f"{finger}_02_{s}"] = segment(knuckle, tip, knuckle_goal, knuckle_goal + reach, straighten @ turn)
            moves[f"{finger}_03_{s}"] = moves[f"{finger}_02_{s}"]
            end = knuckle_goal + reach
            joints = [base_goal, knuckle_goal, end]
            if finger != "thumb":
                axis = palm_goal.col[0].cross(out)
                bends = [Matrix.Rotation(np.radians(angle), 3, axis) for angle in (GRIP_CURL if side == "R" else LOOSE_CURL)]
            elif side == "R":
                last = rig.matrix_world @ rig.data.bones[f"thumb_03_{s}"].tail_local
                index = goal(f"{long}Finger1")
                length = (goal(f"{long}Finger11") - index).length
                targets = [index + (palm_goal.col[0] * a + out * o + across * c) * length for a, o, c in GRIP_THUMB]
                bends = aim([*joints, end + reach.normalized() * (last - tip).length * size], targets)
            else:
                continue
            pose = Matrix.Identity(4)
            for i, (joint, bend) in enumerate(zip(joints, bends), start=1):
                pose = pose @ Matrix.Translation(joint) @ bend.to_4x4() @ Matrix.Translation(-joint)
                moves[f"{finger}_0{i}_{s}"] = pose @ moves[f"{finger}_0{i}_{s}"]
        moves[f"thigh_{s}"] = segment(head(f"thigh_{s}"), head(f"calf_{s}"), goal(f"{side}Thigh"), goal(f"{side}Shin"))
        moves[f"calf_{s}"] = segment(head(f"calf_{s}"), head(f"foot_{s}"), goal(f"{side}Shin"), goal(f"{side}Foot"))
        toes = head(f"ball_{s}") - head(f"foot_{s}")
        straight = Vector((toes.x, toes.y, 0)).rotation_difference(Vector((0, -1, 0))).to_matrix()
        moves[f"foot_{s}"] = moves[f"ball_{s}"] = (
            Matrix.Translation(goal(f"{side}Foot")) @ (straight * size).to_4x4() @ Matrix.Translation(-head(f"foot_{s}")))
    return {name: np.array(move) for name, move in moves.items()}


def conform(
    source: bpy.types.Object, moves: dict[str, np.ndarray], name: str, faces: dict[str, np.ndarray] | None = None,
) -> bpy.types.Object:
    mesh = rest_mesh(source)
    world = np.array(source.matrix_world)
    groups = {group.index: group.name for group in source.vertex_groups if group.name in moves}
    weights: list[dict[str, float]] = []
    for vertex in mesh.vertices:
        shares = {groups[g.group]: g.weight for g in vertex.groups if g.group in groups and g.weight > 0}
        if not shares:
            shares = {"head" if "hair" in name else "pelvis": 1.0}
        total = sum(shares.values())
        for shifts in (faces or {}).values():
            shift = world[:3, :3] @ shifts[vertex.index]
            shifts[vertex.index] = sum((moves[bone][:3, :3] @ shift) * share for bone, share in shares.items()) / total
        point = world @ np.array((*vertex.co, 1.0))
        vertex.co = (sum((moves[bone] @ point) * share for bone, share in shares.items()) / total)[:3]
        merged: dict[str, float] = {}
        for bone, share in shares.items():
            merged[BONES[bone]] = merged.get(BONES[bone], 0) + share / total
        weights.append(merged)
    mesh.name = name
    fitted = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(fitted)
    # Clearing also drops the source weights, so it has to follow the read above.
    fitted.vertex_groups.clear()
    targets = {bone: fitted.vertex_groups.new(name=bone) for bone in dict.fromkeys(BONES.values())}
    for i, shares in enumerate(weights):
        for bone, share in shares.items():
            targets[bone].add([i], share, "REPLACE")
    for slot in mesh.materials:
        slot.name = name.replace("athlete", "tennisly")
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    mesh.update()
    if faces:
        fitted.shape_key_add(name="Basis")
        for expression, shifts in faces.items():
            key = fitted.shape_key_add(name=expression, from_mix=False)
            key.value = 0.0
            for point, shift in zip(key.data, shifts):
                point.co += Vector(shift)
    return fitted
