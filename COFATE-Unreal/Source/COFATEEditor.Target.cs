using UnrealBuildTool;

public class COFATEEditorTarget : TargetRules
{
    public COFATEEditorTarget(TargetInfo Target) : base(Target)
    {
        Type = TargetType.Editor;
        DefaultBuildSettings = BuildSettingsVersion.V6;
        IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_7;
        ExtraModuleNames.Add("COFATECore");
    }
}
