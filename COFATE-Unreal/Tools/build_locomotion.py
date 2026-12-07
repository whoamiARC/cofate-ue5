"""Bake the installed UE 5.7 MetaHuman locomotion samples onto COFATE's runtime skeleton."""

import unreal


SOURCE = "/MetaHumanCharacter/Optional/Animation/UEFNAnimPreset/Locomotion"
OUTPUT = "/Game/COFATE/Locomotion"
SKELETON = "/Game/COFATE/Residents/Common/Female/Medium/NormalWeight/Body/metahuman_base_skel"
SAMPLES = {
    "AS_StandIdle": "AS_MH_Neutral_Stand_Idle_Loop",
    "AS_WalkForward": "AS_MH_Neutral_Walk_Loop_F",
}


def load(path):
    return unreal.load_object(None, f"{path}.{path.rsplit('/', 1)[-1]}")


def bake(name, sample, skeleton):
    assets = unreal.EditorAssetLibrary
    asset_path = f"{OUTPUT}/{name}"
    if assets.does_asset_exist(asset_path):
        existing = assets.load_asset(asset_path)
        if not isinstance(existing, unreal.AnimSequence) or existing.get_skeleton() != skeleton:
            raise RuntimeError(f"{asset_path} contains an incompatible asset")
        unreal.log(f"COFATE_LOCOMOTION_READY {asset_path}")
        return

    source = load(f"{SOURCE}/{sample}")
    if not isinstance(source, unreal.AnimSequence):
        raise RuntimeError(f"Missing MetaHuman Core Data sample {sample}")
    library = unreal.AnimationLibrary
    frame_count = library.get_num_frames(source)
    frame_rate = round(frame_count / source.get_play_length())
    bones = list(library.get_animation_track_names(source))
    if not all(name in {str(bone) for bone in bones} for name in ("root", "pelvis", "foot_l", "foot_r")):
        raise RuntimeError(f"{sample} is missing root or leg tracks")

    settings = unreal.AnimPoseEvaluationOptions()
    settings.evaluation_type = unreal.AnimDataEvalType.COMPRESSED
    settings.evaluate_curves = False
    tracks = {bone: ([], [], []) for bone in bones}
    for frame in range(frame_count + 1):
        pose = source.get_anim_pose_at_frame(frame, settings)
        for bone, (locations, rotations, scales) in tracks.items():
            transform = unreal.AnimPoseExtensions.get_bone_pose(pose, bone)
            if str(bone) == "root":
                transform = library.extract_root_track_transform(source, frame / frame_rate)
            locations.append(transform.translation)
            rotations.append(transform.rotation)
            scales.append(transform.scale3d)

    factory = unreal.AnimSequenceFactory()
    factory.target_skeleton = skeleton
    sequence = unreal.AssetToolsHelpers.get_asset_tools().create_asset(
        name, OUTPUT, unreal.AnimSequence, factory
    )
    if not isinstance(sequence, unreal.AnimSequence):
        raise RuntimeError(f"Could not create {asset_path}")
    controller = sequence.controller
    controller.open_bracket("Bake MetaHuman locomotion", False)
    try:
        controller.set_frame_rate(unreal.FrameRate(frame_rate, 1), False)
        controller.set_number_of_frames(unreal.FrameNumber(frame_count), False)
        for bone, (locations, rotations, scales) in tracks.items():
            if not library.does_bone_name_exist(sequence, bone):
                continue
            if not controller.add_bone_curve(bone, False):
                raise RuntimeError(f"Could not add {bone} to {asset_path}")
            if not controller.set_bone_track_keys(bone, locations, rotations, scales, False):
                raise RuntimeError(f"Could not write {bone} in {asset_path}")
    finally:
        controller.close_bracket(False)

    root_positions = tracks[unreal.Name("root")][0]
    travel = root_positions[-1] - root_positions[0]
    moving = source.get_editor_property("enable_root_motion")
    if moving and travel.length() < 100:
        raise RuntimeError(f"{sample} lost its recorded stride distance")
    sequence.set_editor_property("enable_root_motion", moving)
    sequence.set_editor_property("force_root_lock", moving)
    if not assets.save_loaded_asset(sequence, False):
        raise RuntimeError(f"Could not save {asset_path}")
    unreal.log(f"COFATE_LOCOMOTION_READY {asset_path} {frame_count} frames root_delta={travel}")


def main():
    skeleton = load(SKELETON)
    if not isinstance(skeleton, unreal.Skeleton):
        raise RuntimeError(f"Missing COFATE runtime skeleton {SKELETON}")
    for name, sample in SAMPLES.items():
        bake(name, sample, skeleton)


main()
