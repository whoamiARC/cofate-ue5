"""Import and save the first COFATE level in UE 5.7.

Set COFATE_DORM_SOURCE to the compact-loft-dorm GLB; its matching .nav.json
must be beside it. The checked-in mesh is the project's own layout model.
"""

import json
import os
from pathlib import Path

import unreal


LEVEL = "/Game/COFATE/Maps/Dormitory"
IMPORT_DIR = "/Game/COFATE/Dormitory"
SCENE = "compact-loft-dorm"
RESIDENT = "/Game/COFATE/Residents/MH_Resident01/BP_MH_Resident01"
assets = unreal.EditorAssetLibrary
actor_tools = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)


def import_geometry(source, import_dir=IMPORT_DIR):
    meshes = [
        asset for path in assets.list_assets(import_dir, recursive=False)
        if isinstance(asset := assets.load_asset(path), unreal.StaticMesh)
    ] if assets.does_directory_exist(import_dir) else []
    if len(meshes) > 1:
        raise RuntimeError(f"Multiple room meshes in {import_dir}")
    if meshes:
        return meshes[0]

    pipeline = unreal.InterchangeGenericAssetsPipeline()
    pipeline.mesh_pipeline.set_editor_property("combine_static_meshes", True)
    pipeline.common_meshes_properties.set_editor_property("bake_meshes", True)
    pipeline.mesh_pipeline.set_editor_property("collision", False)
    overrides = unreal.InterchangePipelineStackOverride()
    overrides.add_pipeline(pipeline)
    task = unreal.AssetImportTask()
    task.filename = str(source)
    task.destination_path = import_dir
    task.automated = True
    task.options = overrides
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    meshes = [
        obj for obj in task.get_objects()
        if isinstance(obj, unreal.StaticMesh)
    ]
    if len(meshes) != 1 or not meshes[0].get_material(0):
        raise RuntimeError(f"Expected one room mesh with imported materials, got {len(meshes)}")
    update_nanite_materials(import_dir)
    if not assets.save_directory(import_dir, only_if_is_dirty=False):
        raise RuntimeError("The imported room and materials could not be saved")
    return meshes[0]


def spawn(cls, name, location=(0, 0, 0), rotation=None):
    actor = actor_tools.spawn_actor_from_class(
        cls, unreal.Vector(*location), rotation or unreal.Rotator()
    )
    if actor is None:
        raise RuntimeError(f"Could not place {name}")
    actor.set_actor_label(name)
    return actor


def place_mesh(name, mesh, location, scale, rotation=None, collide=False):
    actor = spawn(unreal.StaticMeshActor, name, location, rotation)
    component = actor.static_mesh_component
    component.set_static_mesh(mesh)
    actor.set_actor_scale3d(unreal.Vector(*scale))
    component.set_collision_profile_name("BlockAll" if collide else "NoCollision")
    if collide:
        component.set_hidden_in_game(True)
        component.set_editor_property("cast_shadow", False)
    return actor


def place_room(mesh, nav):
    # Interchange imports GLB [x, y, z] as UE [x, z, y]. The world frame uses
    # [z, x, y], so mirror + rotate the purely visual room. Collision is authored
    # independently in the world-frame coordinates from the same layout data.
    room = place_mesh("Dormitory | authored layout", mesh, (0, 0, 0),
                      (1, -1, 1), unreal.Rotator(yaw=90))
    _, extent = room.get_actor_bounds(False)
    if abs(extent.x - 280) > 15 or abs(extent.y - 190) > 15 or extent.z < 135:
        raise RuntimeError(f"GLB import has incorrect axis, pivot, or metre scale: {extent}")

    cube = assets.load_asset("/Engine/BasicShapes/Cube")

    def collider(name, x0, y0, x1, y1, bottom, top):
        place_mesh(
            f"Collision | {name}", cube,
            ((x0 + x1) / 2, (y0 + y1) / 2, (bottom + top) / 2),
            ((x1 - x0) / 100, (y1 - y0) / 100, (top - bottom) / 100),
            collide=True,
        )

    y0, x0, y1, x1 = [value * 100 for value in nav["bounds"]]
    collider("floor", x0, y0, x1, y1, -22, 0)
    collider("window wall", x0 - 6, y0, x0 + 6, y1, 0, 285)
    collider("left wall", x0, y0 - 6, x1, y0 + 6, 0, 285)
    collider("cutaway right wall", x0, y1 - 6, x1, y1 + 6, 0, 285)
    door = (y1 - y0) * 0.24
    collider("entry wall left", x1 - 6, y0, x1 + 6, door - 45.5, 0, 285)
    collider("entry wall right", x1 - 6, door + 45.5, x1 + 6, y1, 0, 285)
    for key, bounds in nav["obstacles"].items():
        left, back, right, front = [value * 100 for value in bounds]
        collider(key, back, left, front, right, 0, 210)

    for index, (x, z) in enumerate(nav["spawns"][:4]):
        start = spawn(unreal.PlayerStart, f"Dorm floor spawn {index + 1}",
                      (z * 100, x * 100, 87), unreal.Rotator(yaw=25 - index * 35))
        start.set_editor_property("player_start_tag", unreal.Name(f"CofateResident{index}"))
    bounds = spawn(unreal.NavMeshBoundsVolume, "Dormitory navigation", (0, 0, 115))
    bounds.set_actor_scale3d(unreal.Vector(3.0, 2.0, 1.6))


def add_environment():
    env_class = unreal.load_class(None, "/Script/COFATECore.CofateEnvironment")
    env = spawn(env_class, "COFATE | compact-loft-dorm")
    env.set_editor_property("show_diagnostic_floor", False)
    env.set_editor_property("scene_asset_id", SCENE)
    resident = assets.load_blueprint_class(RESIDENT) if assets.does_asset_exist(RESIDENT) else None
    if resident:
        env.set_editor_property("resident_visuals", {0: resident})
    floor = env.get_component_by_class(unreal.StaticMeshComponent)
    floor.set_visibility(False, True)
    floor.set_collision_profile_name("NoCollision")

    window = spawn(unreal.RectLight, "Window | daylight", (-264, 0, 178))
    fill = spawn(unreal.RectLight, "Ceiling | warm bounce", (0, 18, 278), unreal.Rotator(pitch=-90))
    light_room(env, window, fill)


def light_room(env, window, fill):
    env.get_component_by_class(unreal.DirectionalLightComponent).set_intensity(1.2)
    daylight = window.get_component_by_class(unreal.RectLightComponent)
    daylight.set_intensity(160)
    daylight.set_source_width(208)
    daylight.set_source_height(115)
    daylight.set_attenuation_radius(760)
    bounce = fill.get_component_by_class(unreal.RectLightComponent)
    bounce.set_intensity(110)
    bounce.set_source_width(135)
    bounce.set_source_height(35)
    bounce.set_attenuation_radius(620)
    bounce.set_light_color(unreal.LinearColor(1, 0.92, 0.82))


def update_lighting():
    editor = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem)
    world = editor.get_editor_world()
    if world.get_path_name().split(".", 1)[0] != LEVEL:
        raise RuntimeError(f"Open {LEVEL} to update its existing lights")
    actors = {actor.get_actor_label(): actor for actor in actor_tools.get_all_level_actors()}
    light_room(actors["COFATE | compact-loft-dorm"], actors["Window | daylight"], actors["Ceiling | warm bounce"])
    if not unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).save_current_level():
        raise RuntimeError(f"Could not save the updated lights in {LEVEL}")
    unreal.log(f"COFATE_DORMITORY_LIGHTS_SAVED {LEVEL}")


def update_nanite_materials(import_dir=IMPORT_DIR):
    library = unreal.MaterialEditingLibrary
    usage = unreal.MaterialUsage.MATUSAGE_NANITE
    supported_blends = (unreal.BlendMode.BLEND_OPAQUE, unreal.BlendMode.BLEND_MASKED)
    count = 0
    for path in assets.list_assets(import_dir, recursive=False):
        material = assets.load_asset(path)
        if not isinstance(material, unreal.Material) or material.get_editor_property("blend_mode") not in supported_blends:
            continue
        if not library.has_material_usage(material, usage):
            library.set_material_usage(material, usage)
            if not library.has_material_usage(material, usage) or not assets.save_loaded_asset(material, False):
                raise RuntimeError(f"Could not save Nanite material usage for {path}")
        count += 1
    if not count:
        raise RuntimeError(f"No opaque or masked room materials at {import_dir}")
    unreal.log(f"COFATE_DORMITORY_NANITE_READY {count}")


def main():
    if os.getenv("COFATE_UPDATE_DORM_MATERIALS") == "1":
        update_nanite_materials()
        return
    if os.getenv("COFATE_UPDATE_DORM_LIGHTS") == "1":
        update_lighting()
        return
    if assets.does_asset_exist(LEVEL):
        raise RuntimeError(f"{LEVEL} already exists. Edit the saved level in Unreal Editor.")
    source = Path(os.environ["COFATE_DORM_SOURCE"])
    nav = json.loads(source.with_suffix(".nav.json").read_text(encoding="utf-8"))
    mesh = import_geometry(source)
    world = unreal.EditorLoadingAndSavingUtils.new_blank_map(False)
    if not world:
        raise RuntimeError(f"Could not create {LEVEL}")
    place_room(mesh, nav)
    add_environment()
    if not unreal.EditorLoadingAndSavingUtils.save_map(world, LEVEL):
        raise RuntimeError(f"Could not save {LEVEL}")
    unreal.log(f"COFATE_DORMITORY_SAVED {LEVEL}")


if __name__ == "__main__":
    main()
