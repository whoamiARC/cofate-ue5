"""Build the native vertex-colour material used by COFATE's garments."""

import unreal


def main():
    folder, name = "/Game/COFATE/Wardrobe", "M_Fabric"
    path = f"{folder}/{name}"
    assets = unreal.EditorAssetLibrary
    material = assets.load_asset(path) if assets.does_asset_exist(path) else unreal.AssetToolsHelpers.get_asset_tools().create_asset(
        name, folder, unreal.Material, unreal.MaterialFactoryNew()
    )
    nodes = unreal.MaterialEditingLibrary
    nodes.delete_all_material_expressions(material)
    material.set_editor_property("two_sided", False)
    vertex_color = nodes.create_material_expression(material, unreal.MaterialExpressionVertexColor, -280, 0)
    if not nodes.connect_material_property(vertex_color, "", unreal.MaterialProperty.MP_BASE_COLOR):
        raise RuntimeError("Could not attach the vertex RGB output to Base Color")
    for y, value, prop in [
        (120, .94, unreal.MaterialProperty.MP_ROUGHNESS),
        (220, .16, unreal.MaterialProperty.MP_SPECULAR),
    ]:
        value_node = nodes.create_material_expression(material, unreal.MaterialExpressionConstant, -280, y)
        value_node.set_editor_property("r", value)
        if not nodes.connect_material_property(value_node, "", prop):
            raise RuntimeError(f"Could not attach fabric property {prop}")
    nodes.recompile_material(material)
    if not assets.save_loaded_asset(material, False):
        raise RuntimeError(f"Could not save {path}")
    unreal.log(f"COFATE_WARDROBE_READY {path}")

    name = "M_PortraitBackdrop"
    path = f"{folder}/{name}"
    stage = assets.load_asset(path) if assets.does_asset_exist(path) else unreal.AssetToolsHelpers.get_asset_tools().create_asset(
        name, folder, unreal.Material, unreal.MaterialFactoryNew()
    )
    nodes.delete_all_material_expressions(stage)
    stage.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    stage.set_editor_property("two_sided", True)
    tint = nodes.create_material_expression(stage, unreal.MaterialExpressionVertexColor, -280, 0)
    if not nodes.connect_material_property(tint, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR):
        raise RuntimeError("Could not connect the studio backdrop")
    nodes.recompile_material(stage)
    if not assets.save_loaded_asset(stage, False):
        raise RuntimeError(f"Could not save {path}")


main()
