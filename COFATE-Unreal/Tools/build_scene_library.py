"""Import the authored COFATE layout library into distinct UE 5.7 levels.

Run in the editor with COFATE_PUBLIC_ASSETS pointing to frontend/public/assets.
The compact dormitory keeps its measured collision, lighting, and navigation volume.
"""

import json
import os
from pathlib import Path
import sys

import unreal

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_dormitory import assets, import_geometry, place_mesh, spawn


ROOT = "/Game/COFATE"
OUTDOORS = {
    "campus-square", "civic-square", "housing-block", "industrial-park",
    "market-street", "pocket-plaza", "transit-stop", "urban-garden",
}
RESIDENT_SLOTS = {0: 1, 1: 5, 2: 3, 3: 6, 4: 2, 5: 4, 6: 7, 7: 8}
ARCHITECTURE_REVISION = "FacilitiesV2"
HOUSING_REVISION = "Neighborhood"
ENCLOSED = {"data-center", "metro-station", "production-studio", "lecture-theatre"}


def make_level(scene, level, source, nav, visuals):
    revision = HOUSING_REVISION if scene == "housing-block" else ARCHITECTURE_REVISION
    folder = f"{ROOT}/{revision}/{scene.replace('-', '_')}"
    mesh = import_geometry(source, folder)
    world = unreal.EditorLoadingAndSavingUtils.new_blank_map(False)
    if not world:
        raise RuntimeError(f"Cannot create {level}")
    y0, x0, y1, x1 = (float(metres) * 100 for metres in nav["bounds"])
    depth, width = x1 - x0, y1 - y0
    visual = place_mesh(f"{scene} | layout", mesh, (0, 0, 0), (1, -1, 1),
                        unreal.Rotator(yaw=90))
    _, extent = visual.get_actor_bounds(False)
    if abs(extent.x * 2 - depth) > max(35, depth * .15) or abs(extent.y * 2 - width) > max(35, width * .15):
        raise RuntimeError(f"Unexpected mesh dimensions {extent} for {width} x {depth} cm")

    cube = assets.load_asset("/Engine/BasicShapes/Cube")

    def collider(name, left, back, right, front, bottom, top):
        place_mesh(
            f"Collision | {name}", cube,
            ((back + front) / 2, (left + right) / 2, (bottom + top) / 2),
            ((front - back) / 100, (right - left) / 100, (top - bottom) / 100),
            collide=True,
        )

    collider("floor", y0, x0, y1, x1, -20, 0)
    for key, box in nav["obstacles"].items():
        left, back, right, front = (float(metres) * 100 for metres in box)
        if right > left and front > back:
            collider(key, left, back, right, front, 0, 70)

    for index, (x, z) in enumerate(nav["spawns"][:4]):
        start = spawn(unreal.PlayerStart, f"Resident spawn {index + 1}",
                      (z * 100, x * 100, 87), unreal.Rotator(yaw=25 - index * 35))
        start.set_editor_property("player_start_tag", unreal.Name(f"CofateResident{index}"))
    navigation = spawn(unreal.NavMeshBoundsVolume, "Scene navigation", (0, 0, 100))
    navigation.set_actor_scale3d(unreal.Vector((depth + 30) / 200, (width + 30) / 200, 1.6))

    cls = unreal.load_class(None, "/Script/COFATECore.CofateEnvironment")
    environment = spawn(cls, f"COFATE | {scene}")
    environment.set_editor_property("width_metres", width / 100)
    environment.set_editor_property("depth_metres", depth / 100)
    environment.set_editor_property("scene_asset_id", scene)
    environment.set_editor_property("show_diagnostic_floor", False)
    environment.set_editor_property("resident_visuals", visuals)
    floor = environment.get_component_by_class(unreal.StaticMeshComponent)
    floor.set_visibility(False, True)
    floor.set_collision_profile_name("NoCollision")
    if scene not in OUTDOORS:
        environment.get_component_by_class(unreal.DirectionalLightComponent).set_intensity(
            .45 if scene in ENCLOSED else 1.35
        )
        fill = spawn(unreal.RectLight, "Interior | overhead bounce", (0, 0, 270), unreal.Rotator(pitch=-90))
        light = fill.get_component_by_class(unreal.RectLightComponent)
        light.set_intensity(290 if scene in ENCLOSED else 200)
        light.set_source_width(min(width * .55, 500))
        light.set_source_height(min(depth * .55, 500))
        light.set_attenuation_radius(max(depth, width) * .8 + 350)
        light.set_light_color(unreal.LinearColor(1, .94, .86))
    if not unreal.EditorLoadingAndSavingUtils.save_map(world, level):
        raise RuntimeError(f"Cannot save {level}")


def refresh_level(level, visuals, source=None):
    levels = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    environment_class = unreal.load_class(None, "/Script/COFATECore.CofateEnvironment")
    mesh = import_geometry(source, f"{ROOT}/{ARCHITECTURE_REVISION}/compact_loft_dorm") if source else None
    if not levels.load_level(level):
        raise RuntimeError(f"Cannot load {level}")
    current = actors.get_all_level_actors()
    environment = next(actor for actor in current if actor.get_class() == environment_class)
    environment.set_editor_property("resident_visuals", visuals)
    if mesh:
        layout = next(actor for actor in current if actor.get_actor_label() == "Dormitory | authored layout")
        layout.static_mesh_component.set_static_mesh(mesh)
    if not levels.save_current_level():
        raise RuntimeError(f"Cannot save {level}")


def main():
    public = Path(os.environ["COFATE_PUBLIC_ASSETS"])
    root = public / "v6"
    layouts = {path.stem: (path, path.with_suffix(".nav.json")) for path in sorted((root / "plans").glob("*.glb"))}
    layouts["university-dormitory"] = (public / "dormitory.glb", root / "university-dormitory.nav.json")
    manifest = Path(os.environ["COFATE_SCENE_MANIFEST"])
    selected = os.environ.get("COFATE_SCENE_ONLY")
    completed = {}
    if selected:
        layouts = {selected: layouts[selected]}
        completed = json.loads(manifest.read_text(encoding="utf-8-sig"))
    visuals = {}
    for appearance, slot in RESIDENT_SLOTS.items():
        name = f"MH_Resident{slot:02d}"
        visuals[appearance] = assets.load_blueprint_class(f"{ROOT}/Residents/{name}/BP_{name}")
    if not all(visuals.values()):
        raise RuntimeError("Assemble the eight resident Blueprints before importing levels")

    failed = {}
    for scene, (source, navigation) in layouts.items():
        revision = HOUSING_REVISION if scene == "housing-block" else ARCHITECTURE_REVISION
        level = f"{ROOT}/Maps/{revision}_{scene.replace('-', '_')}"
        try:
            if scene == "compact-loft-dorm":
                level = f"{ROOT}/Maps/Dormitory"
                if not assets.does_asset_exist(level):
                    raise RuntimeError("The handcrafted compact dormitory level is missing")
                refresh_level(level, visuals, source)
            elif not assets.does_asset_exist(level):
                nav = json.loads(navigation.read_text(encoding="utf-8"))
                make_level(scene, level, source, nav, visuals)
            else:
                refresh_level(level, visuals)
            completed[scene] = level
            unreal.log(f"COFATE_SCENE_READY {scene} {level}")
        except Exception as exc:
            failed[scene] = str(exc)
            unreal.log_error(f"COFATE_SCENE_FAILED {scene}: {exc}")
        unreal.SystemLibrary.collect_garbage()
    manifest.write_text(json.dumps(completed, sort_keys=True, indent=2) + "\n", encoding="utf-8")
    unreal.log(f"COFATE_SCENE_LIBRARY_RESULT {len(completed)} ready, {len(failed)} failed")
    if failed:
        raise RuntimeError(f"Failed scenes: {failed}")


if __name__ == "__main__":
    main()
