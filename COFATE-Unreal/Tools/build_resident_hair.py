"""Bind the existing MetaHuman hairstyles to both unstyled resident face meshes."""

import unreal


ROOT = "/Game/COFATE/Residents"
assets = unreal.EditorAssetLibrary


def face(slot):
    name = f"MH_Resident{slot:02d}"
    return assets.load_asset(f"{ROOT}/{name}/Face/SKM_{name}_FaceMesh")


for slot, donor, style in ((1, 2, "Hair_M_SideSweptFringe"), (4, 3, "Hair_S_UpdoBuns")):
    folder = f"{ROOT}/MH_Resident{slot:02d}/Grooms"
    package = f"{folder}/GB_Resident{slot:02d}_Scalp"
    groom = assets.load_asset(f"{ROOT}/MH_Resident{donor:02d}/Grooms/{style}")
    source, target = face(donor), face(slot)
    if not all((groom, source, target)):
        raise RuntimeError(f"Missing MetaHuman resources for {package}")
    binding = assets.load_asset(package) if assets.does_asset_exist(package) else (
        unreal.GroomLibrary.create_new_groom_binding_asset_with_path(package, groom, target, 100, source, 0)
    )
    if not binding or not assets.save_loaded_asset(binding, only_if_is_dirty=False):
        raise RuntimeError(f"Could not bind {style} to {target.get_name()}")
    unreal.log(f"COFATE_RESIDENT_HAIR_READY {binding.get_path_name()}")
