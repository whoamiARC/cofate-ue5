"""Build and register COFATE residents in the UE 5.7 editor with D3D12."""

import os
import unreal


SOURCES = "/Game/COFATE/Characters"
OUTPUT = "/Game/COFATE/Residents"
LEVEL = "/Game/COFATE/Maps/Dormitory"
PRESETS = {0: None, 1: "Mateo", 2: "Aoi", 3: "Zuri", 4: "Bo", 5: "Kelvin", 6: "Aera", 7: "Vivian"}
# Match the four built-in campus profiles in the catalogue.
APPEARANCES = (0, 4, 2, 5, 1, 3, 6, 7)
assets = unreal.EditorAssetLibrary
creator = unreal.get_editor_subsystem(unreal.MetaHumanCharacterEditorSubsystem)


def blueprint_for(slot):
    name = f"MH_Resident{slot + 1:02}"
    path = f"{OUTPUT}/{name}/BP_{name}"
    return assets.load_blueprint_class(path) if assets.does_asset_exist(path) else None


def put_on_default_garment(character):
    collection = character.internal_collection
    instance = collection.default_instance
    if any(str(item.selection.slot_name) == "Outfits" for item in instance.get_slot_selection_data()):
        return
    garment = assets.load_asset("/MetaHumanCharacter/Optional/Clothing/WI_DefaultGarment")
    if not garment:
        raise RuntimeError("Epic's default garment is unavailable")
    key = collection.try_add_item_from_wardrobe_item(slot_name="Outfits", wardrobe_item=garment)
    if key is None or not instance.try_add_slot_selection(
        selection=unreal.MetaHumanPipelineSlotSelection(slot_name="Outfits", selected_item=key)
    ):
        raise RuntimeError(f"Could not dress {character.get_name()}")


def assemble(slot):
    name = f"MH_Resident{slot + 1:02}"
    source = f"{SOURCES}/{name}"
    actor = f"{OUTPUT}/{name}/BP_{name}"
    blueprint = blueprint_for(slot)
    if blueprint:
        return blueprint

    preset = PRESETS[slot]
    if assets.does_asset_exist(source):
        character = assets.load_asset(source)
    elif preset:
        character = assets.duplicate_asset(f"/MetaHumanCharacter/Optional/Presets/{preset}", source)
    else:
        raise RuntimeError(f"Creator asset is missing at {source}")
    if not isinstance(character, unreal.MetaHumanCharacter) or not creator.try_add_object_to_edit(character):
        raise RuntimeError(f"Could not edit {source}")

    try:
        put_on_default_garment(character)
        if not creator.can_build_meta_human(character):
            rig = unreal.MetaHumanCharacterAutoRiggingRequestParams()
            rig.rig_type = unreal.MetaHumanRigType.JOINTS_ONLY
            rig.blocking = True
            rig.report_progress = False
            creator.request_auto_rigging(character, rig)

        if not character.has_high_resolution_textures:
            textures = unreal.MetaHumanCharacterTextureRequestParams()
            textures.blocking = True
            textures.report_progress = False
            creator.request_texture_sources(character, textures)

        # Keep intermediate Creator work so another run can resume a partial request.
        if not assets.save_loaded_asset(character, False):
            raise RuntimeError(f"Failed to save Creator data for {source}")
        if not creator.can_build_meta_human(character, True):
            raise RuntimeError("Epic Creator did not supply the rig and textures needed for assembly")

        build = unreal.MetaHumanCharacterEditorBuildParameters()
        build.pipeline_type = unreal.MetaHumanDefaultPipelineType.OPTIMIZED
        build.pipeline_quality = unreal.MetaHumanQualityLevel.MEDIUM
        build.absolute_build_path = OUTPUT
        build.common_folder_path = f"{OUTPUT}/Common"
        creator.build_meta_human(character, build)
        blueprint = assets.load_blueprint_class(actor)
        if not blueprint:
            raise RuntimeError(f"Assembly did not produce the expected runtime Blueprint at {actor}")
        if not assets.save_directory(OUTPUT):
            raise RuntimeError(f"Failed to save the assembled Blueprint and its dependencies in {OUTPUT}")
        unreal.log(f"COFATE_RESIDENT_ASSEMBLED {actor}")
        return blueprint
    finally:
        creator.remove_object_to_edit(character)


def register(visuals):
    if not assets.does_asset_exist(LEVEL):
        return
    levels = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    editor = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem)
    current_world = editor.get_editor_world()
    current_package = current_world.get_path_name().split(".", 1)[0]
    if current_package != LEVEL and not levels.load_level(LEVEL):
        raise RuntimeError(f"Could not load {LEVEL}")
    actor_tools = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    env_class = unreal.load_class(None, "/Script/COFATECore.CofateEnvironment")
    rooms = [actor for actor in actor_tools.get_all_level_actors() if actor.get_class() == env_class]
    if len(rooms) != 1:
        raise RuntimeError(f"Expected one COFATE environment in {LEVEL}, got {len(rooms)}")
    room = rooms[0]
    current = {} if len(visuals) == len(APPEARANCES) else dict(room.get_editor_property("resident_visuals").items())
    current.update({APPEARANCES[slot]: bp for slot, bp in visuals.items()})
    room.set_editor_property("resident_visuals", current)
    if not levels.save_current_level():
        raise RuntimeError(f"Could not save the resident bindings in {LEVEL}")
    unreal.log(f"COFATE_RESIDENT_BINDINGS {sorted(current)}")


def main():
    slots = [int(slot) for slot in os.getenv("COFATE_RESIDENT_SLOTS", "0").split(",")]
    if os.getenv("COFATE_BIND_RESIDENTS") == "1":
        visuals = {slot: blueprint_for(slot) for slot in slots}
        if not all(visuals.values()):
            raise RuntimeError(f"Missing saved Blueprints for slots {[slot for slot in slots if not visuals[slot]]}")
        register(visuals)
        return
    for slot in slots:
        assemble(slot)
        unreal.SystemLibrary.collect_garbage()


main()
